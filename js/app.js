// =====================================================================================
//  app.js - the app itself. This file wires the buttons on the page to everything else:
//
//    model.js       our own plain description of a tab, and the rules for changing it
//    appearance.js  colours, fonts and button options
//    store.js       the library of saved tabs, kept inside this browser
//    alphaTab       the open-source library that draws the music and plays the sound
//
//  The shape of the app: the tab the user is editing lives in `song` as plain data. Every
//  change edits that data, then the data is turned into alphaTex (alphaTab's text format)
//  and handed to alphaTab to draw. Keeping our own copy is what makes undo, autosave and
//  testing straightforward.
// =====================================================================================

import * as alphaTab from "../vendor/alphatab/alphaTab.min.mjs";   // the music engine
import * as M from "./model.js";                                   // the tab data and its rules
import * as A from "./appearance.js";                              // colours, fonts, sizes
import * as S from "./store.js";                                   // saved tabs in this browser
import { createTutorial } from "./tutorial.js";

// Short helper: $("playBtn") is a lot less noise than document.getElementById("playBtn").
const $ = (id) => document.getElementById(id);

// The scrolling box the music sits in. alphaTab needs it so it can follow the cursor.
const scrollBox = $("scroll");

// Put one line of feedback under the top bar. `long` lets an important message wrap onto
// more lines instead of being cut off on a phone.
// `long` lets the message wrap; `ms`, if given, clears it after that many milliseconds.
// Any newer message cancels that timer, so it can never clear the wrong one.
let statusTimer = null;
const setStatus = (t, long, ms) => {
  clearTimeout(statusTimer);
  $("status").textContent = t;
  $("status").classList.toggle("long", !!long);
  if (ms) statusTimer = setTimeout(() => setStatus(""), ms);
};

// Wait a number of milliseconds. Used to space out downloads so browsers do not drop any.
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- The state of the app ----------
let settings = A.loadSettings();   // the user's look-and-feel choices
let rec = null;                    // the library record that is open (a song, or an opened file)
let song = null;                   // the editable tab data; null when an opened file is on screen
let mode = "play";                 // "play" (practice tools) or "edit" (editing tools)
let cur = { bar: 0, beat: 0 };     // which beat is selected, counting from zero
let labelledTuning = "";           // the tuning the string names on screen belong to
let curString = 5;                 // which string the number pad types on (1 = thinnest)
let curLen = { d: 4, dot: false }; // the note length the pad will use (4 = quarter note)
let plusTens = 0;                  // 0, 10 or 20: added to the next digit, for frets above 9
let lastDigit = { at: 0, key: "", fret: 0 };   // remembers the last digit, to join "1" then "2" into 12
let zoom = 1;                      // the Zoom slider, as a multiplier
let ready = false;                 // true once the instrument sounds have finished loading
let adoptTitle = false;            // true while an opened file may still set its own name
const undoStack = [], redoStack = [];   // snapshots of `song`, saved as text

// Paint the saved settings before anything else, so the first frame is already correct.
A.applyToPage(settings);

// ---------- The techniques offered in the editor ----------
// kind "note": belongs to one note, so it needs a note on the chosen string.
// kind "beat": belongs to the whole beat (every note in it at once).
// code: what model.js stores. tip: shown when tapped and in the help. look: what to expect in the tab.
const TECH = [
  { code: "h",  label: "Hammer / pull", kind: "note", group: "Basics",
    tip: "Hammer-on or pull-off: sound the next note with your finger only, no pick. Put this on the FIRST of two notes on the same string.",
    look: "A curved line between the two numbers, with an H above." },
  { code: "sl", label: "Slide", kind: "note", group: "Basics",
    tip: "Slide your finger along the string to the next note. Put this on the FIRST of two notes on the same string.",
    look: "A line between the two numbers, with “sl.” above." },
  { code: "b",  label: "Bend", kind: "note", group: "Basics",
    tip: "Push the string to raise the note. Tap again to change the size: half step, then full step, then off.",
    look: "An arrow going up, labelled ½ (half step) or full." },
  { code: "v",  label: "Vibrato", kind: "note", group: "Basics",
    tip: "Wobble the note by gently shaking your finger.",
    look: "A wavy line above the note." },
  { code: "pm", label: "Palm mute", kind: "note", group: "Basics",
    tip: "Rest the edge of your picking hand on the strings near the bridge for a short, chunky sound.",
    look: "“P.M.” above the note." },
  { code: "tt", label: "Tapping", kind: "beat", group: "More",
    tip: "Hit the string on the fret with a finger of your picking hand.",
    look: "A T above the note." },
  { code: "nh", label: "Harmonic", kind: "note", group: "More",
    tip: "Touch the string lightly above the fret (do not press down) and pick for a bell-like chime.",
    look: "The number in angle brackets, like <12>, with “N.H.” above." },
  { code: "tp", label: "Tremolo pick", kind: "beat", group: "More",
    tip: "Pick the same note very fast, over and over.",
    look: "A short slash mark on the note." },
  { code: "x",  label: "Dead note", kind: "note", group: "More",
    tip: "Muffle the string so it makes a click instead of a pitch.",
    look: "An x in place of the number." },
  { code: "lr", label: "Let ring", kind: "note", group: "More",
    tip: "Let the note keep sounding.",
    look: "The words “LetRing” above the note." },
  { code: "dive", label: "Dive bomb", kind: "beat", group: "More",
    tip: "Push the whammy bar down so the pitch drops away.",
    look: "A line sloping down, ending in a number such as -3." },
];

// =====================================================================================
//  Starting alphaTab
// =====================================================================================

// Make sure the chosen font is actually loaded before alphaTab measures text with it,
// otherwise the first drawing of the tab can be spaced for the wrong font.
async function loadFonts() {
  const fam = A.FONT_FAMILY_NAME[settings.font];
  try {
    await Promise.all([
      document.fonts.load('16px "' + fam + '"'),
      document.fonts.load('bold 16px "' + fam + '"'),
    ]);
  } catch (e) {
    // Older browsers have no font loading API. The page still works with a fallback font.
  }
}

// The settings alphaTab needs, with the Zoom slider folded in. Printing ignores zoom.
function alphaTabJson(printing) {
  const j = A.alphaTabJson(settings, printing);
  j.display.scale = j.display.scale * (printing ? 1 : zoom);
  return j;
}

await loadFonts();   // top-level await: allowed because this file is a module

// Create the engine. Everything below hangs off this one object.
const api = new alphaTab.AlphaTabApi($("score"), {
  core: {
    fontDirectory: "./vendor/alphatab/font/",       // where the music symbol font lives
  },
  display: Object.assign({
    layoutMode: alphaTab.LayoutMode.Page,           // wrap onto lines like sheet music, not one long strip
    staveProfile: alphaTab.StaveProfile.Tab,        // tab numbers only, no five-line staff
  }, alphaTabJson(false).display),                  // plus our colours, fonts and size
  player: {
    playerMode: alphaTab.PlayerMode.EnabledAutomatic,          // turn the sound on when it can
    soundFont: "./vendor/alphatab/soundfont/sonivox.sf2",      // the bundled instrument sounds
    scrollElement: scrollBox,                                  // what to scroll while playing
    enableCursor: true,                                        // the bar and beat markers
    enableAnimatedBeatCursor: true,                            // the line that glides along
    enableElementHighlighting: true,                           // colour the note being played
    enableSeekToClick: true,                                   // tap the music to jump there
  },
});

api.metronomeVolume = 0;   // metronome off until the user ticks the box
api.countInVolume = 0;     // count-in off too
window.__api = api;        // handy when poking at the app from the browser console

// ---------- Drawing and saving, without doing it on every keypress ----------
let renderTimer = null;    // the pending "redraw soon" timer
let savedScroll = null;    // where the tab was scrolled, so a redraw does not jump to the top

// Push the current settings into alphaTab and redraw.
function applyAlphaTabSettings(printing) {
  api.settings.fillFromJson(alphaTabJson(printing));   // merge our values into alphaTab's settings
  api.updateSettings();                                // tell it they changed
  savedScroll = scrollBox.scrollTop;                   // remember the scroll position
  api.render();                                        // draw again
}

// Turn the song data into alphaTex and hand it to alphaTab. Everything visual goes through here.
function showSong() {
  clearTimeout(renderTimer); renderTimer = null;
  savedScroll = scrollBox.scrollTop;
  api.tex(M.toAlphaTex(song));   // parses straight away, so api.score is correct the moment this returns
}

// Ask for a redraw a moment from now. Typing three notes quickly then draws once, not three times.
function scheduleShow() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { renderTimer = null; showSong(); }, 90);
}

// Draw right now if a redraw was waiting. Called before exporting, so a file can never be
// saved from a stale picture of the song.
function flushShow() { if (renderTimer) showSong(); }

// =====================================================================================
//  Messages from alphaTab
// =====================================================================================

// A score finished loading, whether from our editor, a file, or text.
api.scoreLoaded.on((score) => {
  // An opened file carries its own title. We take it the first time we open that file, but
  // never again afterwards, so a name the user typed is not quietly overwritten.
  if (adoptTitle && rec && rec.kind === "file" && score.title && score.title.trim()) {
    if (rec.title !== score.title.trim()) {
      rec.title = score.title.trim();
      S.writeTabs([rec]).catch(() => {});   // keeps the tab's date; a failure here does not matter
    }
  }
  adoptTitle = false;

  // If the user has renamed an opened file, push that name back into the score so the
  // printed heading and any exported file carry it too.
  const want = currentTitle();
  if (rec && rec.kind === "file" && want && score.title !== want) {
    score.title = want;
    api.render();   // draw again with the new heading (this does not fire scoreLoaded again)
  }

  // This runs before alphaTab prepares the playback, so a file starts with the chosen sound.
  noteFileSound();
  if (!song && rec && M.isSound(rec.sound)) setProgram(M.SOUNDS[rec.sound].program);
  showSound();

  noteTempo(score.tempo);                  // the BPM beside the Speed slider
  showTitle(want || "Untitled tab");       // the top bar
  fillSections(score.masterBars.length);   // the "loop only bars" dropdowns
});

// Drawing has finished and the music is in the page, so the selection box can be measured.
api.postRenderFinished.on(() => {
  if (savedScroll !== null) { scrollBox.scrollTop = savedScroll; savedScroll = null; }
  placeSelection();
});

// Progress while the instrument sound file loads (about 1 MB, so worth showing).
api.soundFontLoad.on((e) => {
  if (!ready && e.total > 0) setStatus("Loading instrument sounds… " + Math.floor((e.loaded / e.total) * 100) + "%");
});

// The sounds are ready, so Play and Stop can be used.
api.playerReady.on(() => {
  ready = true;
  $("playBtn").disabled = false;
  $("stopBtn").disabled = false;
  if ($("status").textContent.startsWith("Loading")) setStatus("Ready.");
});

// The music was converted for playback; re-apply the "loop only bars" range to the new score.
api.midiLoaded.on(() => applySection());

// Playing started, paused or stopped: keep the button symbol honest.
api.playerStateChanged.on((e) => {
  const playing = e.state === alphaTab.synth.PlayerState.Playing;
  $("playBtn").textContent = playing ? "❚❚" : "▶";
  $("playBtn").setAttribute("aria-label", playing ? "Pause" : "Play");
});

// Something went wrong inside alphaTab, usually a file it cannot read.
api.error.on((e) => {
  console.error(e);
  setStatus("Something went wrong: " + (e && e.message ? e.message : "unknown error") +
            ". If this was a file, it may be in a format this app cannot read yet.");
});

// The user tapped a beat in the music. In Edit mode that selects it.
api.beatMouseDown.on((beat) => {
  if (mode !== "edit" || !song) return;                        // only while editing our own tab
  cur = clampPos({ bar: beat.voice.bar.index, beat: beat.index });
  refreshEditUi();
  placeSelection();
});

// =====================================================================================
//  The selection box
// =====================================================================================

// Keep a position inside the song, whatever happened to the bars since it was set.
function clampPos(p) {
  if (!song) return p;
  const bar = Math.max(0, Math.min(song.bars.length - 1, p.bar));
  const beat = Math.max(0, Math.min(song.bars[bar].beats.length - 1, p.beat));
  return { bar, beat };
}

// Draw the coloured box over the selected beat. alphaTab can tell us where it drew each
// beat, so we ask it and position a plain <div> on top.
function placeSelection() {
  const sel = $("sel");
  try {
    // Nothing to show unless we are editing our own song and the music has been drawn.
    if (mode !== "edit" || !song || !api.score || !api.renderer || !api.renderer.boundsLookup) {
      sel.hidden = true; return;
    }
    const bar = api.score.tracks[0].staves[0].bars[cur.bar];
    const beat = bar && bar.voices[0].beats[cur.beat];
    const found = beat && api.renderer.boundsLookup.findBeat(beat);   // where it ended up on screen
    if (!found) { sel.hidden = true; return; }

    const beatBox = found.realBounds;                 // just the note, horizontally
    const barBox = found.barBounds.visualBounds;      // the whole bar, vertically
    const score = $("score");                         // the box everything is measured against

    const x = score.offsetLeft + beatBox.x;
    const w = Math.max(beatBox.w, 18);                // a minimum width so a thin rest is still tappable to see
    const y = score.offsetTop + barBox.y;
    const h = barBox.h;
    Object.assign(sel.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    sel.hidden = false;

    // Scroll the selection into view, but only when it is actually off screen, so the view
    // does not twitch on every keystroke.
    const top = scrollBox.scrollTop, viewHeight = scrollBox.clientHeight;
    if (y < top + 4 || y + h > top + viewHeight - 4) scrollBox.scrollTop = Math.max(0, y - 40);
  } catch (e) {
    // Measuring depends on alphaTab's internals. If anything is not ready, hide the box
    // rather than break the app; the next redraw will place it properly.
    sel.hidden = true;
  }
}

// =====================================================================================
//  Changing the song: undo, redo and autosave
// =====================================================================================

// Save a snapshot before a change. Text is used because it is a cheap deep copy.
function pushUndo() {
  if (!rec.practice) askToKeepStorage();           // the user has now made something worth keeping
  undoStack.push(JSON.stringify(song));
  if (undoStack.length > 100) undoStack.shift();   // keep memory sane on long sessions
  redoStack.length = 0;                            // a fresh change ends the old redo trail
}

// Everything that has to happen after the song data changed.
function afterEdit() {
  cur = clampPos(cur);                             // the beat may have moved or gone
  const bad = M.lengthProblems(song);              // bars that no longer add up
  if (bad.length) {
    setStatus("Bar " + bad.slice(0, 4).join(", ") + (bad.length > 4 ? "…" : "") +
              " does not add up to " + song.ts[0] + "/" + song.ts[1] + ".");
  }
  refreshEditUi();       // buttons show the new state
  updateUndoButtons();   // undo/redo on or off
  scheduleShow();        // redraw shortly
  scheduleSave();        // store shortly
}

// Make one change, with undo recorded around it. `fn` receives the song and edits it.
function edit(fn) {
  if (!song) return;     // opened files are not editable
  pushUndo();
  fn(song);
  afterEdit();
}

function undo() {
  if (!song || !undoStack.length) return;
  redoStack.push(JSON.stringify(song));     // remember where we were, so redo can return
  song = JSON.parse(undoStack.pop());       // step back one snapshot
  rec.song = song;                          // the library record must point at the new object
  afterEdit();
}

function redo() {
  if (!song || !redoStack.length) return;
  undoStack.push(JSON.stringify(song));
  song = JSON.parse(redoStack.pop());
  rec.song = song;
  afterEdit();
}

function updateUndoButtons() {
  $("undoBtn").disabled = !song || !undoStack.length;
  $("redoBtn").disabled = !song || !redoStack.length;
}

// ---------- Asking the browser to keep the library ----------
// Without this a browser may clear stored tabs when the device runs low on space. It is
// asked for only after the user does something, because Firefox shows a question.
let askedToKeep = false;

async function askToKeepStorage() {
  if (askedToKeep) return;
  askedToKeep = true;
  try {
    const st = navigator.storage;
    if (!st || !st.persist) return;
    if (st.persisted && await st.persisted()) return;
    await st.persist();
  } catch (e) {
    // Unsupported or refused: the app works the same either way.
  }
}

// ---------- Autosave ----------
let saveTimer = null;
let unsaved = false;    // true while there are changes not yet written to the library

// Save a moment from now, restarting the clock on every change, so a burst of typing
// results in one write rather than dozens.
function scheduleSave() {
  clearTimeout(saveTimer);
  unsaved = true;
  saveTimer = setTimeout(flushSave, 500);
}

// Save right now. Called before leaving the page and before anything that reads the library.
function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  // Only write real changes. Writing an untouched tab would give it today's date, and a
  // restore would then think it was newer than the backup.
  if (!unsaved) return;
  unsaved = false;
  if (!rec || !song) return;
  if (rec.id === "temp") return;   // storage is unavailable; the warning was shown at startup
  if (rec.practice) return;        // the tutorial's tab is never stored
  rec.song = song;
  rec.title = song.title;   // the library name follows the song's own title
  return S.putTab(rec).catch((e) => { unsaved = true; setStatus("Could not save automatically: " + e.message); });
}

// pagehide fires when the tab is closed or the user navigates away; visibilitychange fires
// when a phone is locked or the app is swiped away. Between them they cover the real cases.
window.addEventListener("pagehide", flushSave);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushSave();
});

// =====================================================================================
//  Editing actions
// =====================================================================================

// Move the selection one beat forwards (+1) or backwards (-1), rolling over bar edges.
function move(delta) {
  if (!song) return;
  let { bar, beat } = cur;
  beat += delta;

  if (beat >= song.bars[bar].beats.length) {
    // Past the end of this bar: go to the next one, adding a bar if there is none.
    if (bar + 1 >= song.bars.length) {
      pushUndo();
      song.bars.push(M.emptyBar(song));
      scheduleShow(); scheduleSave(); updateUndoButtons();
    }
    bar++; beat = 0;
  } else if (beat < 0) {
    // Before the start of this bar: go back to the end of the previous one, or stay put.
    if (bar === 0) beat = 0;
    else { bar--; beat = song.bars[bar].beats.length - 1; }
  }

  cur = { bar, beat };
  refreshEditUi();
  placeSelection();
}

// A key on the number pad, or the matching key on a computer keyboard.
function pressKey(k) {
  if (!song) return;

  // ---- A digit: type a fret number ----
  if (/^\d$/.test(k)) {
    const now = Date.now();
    let fret = Number(k) + plusTens;   // the +10 key adds ten or twenty
    plusTens = 0;                      // and is used up straight away

    // Two digits tapped quickly on the same spot join into one number, so 1 then 2 gives 12.
    const spot = cur.bar + ":" + cur.beat + ":" + curString;
    const sameSpot = lastDigit.key === spot;
    const quick = now - lastDigit.at < 700;
    if (fret < 10 && sameSpot && quick && lastDigit.fret >= 1 && lastDigit.fret <= 2 &&
        lastDigit.fret * 10 + fret <= M.MAX_FRET) {
      fret = lastDigit.fret * 10 + fret;
      // That replaces the single digit rather than adding to it, so drop the undo step the
      // first digit created; otherwise undo would need two taps to clear one number.
      if (undoStack.length) { song = JSON.parse(undoStack.pop()); rec.song = song; }
    }

    if (fret > M.MAX_FRET) { setStatus("The highest fret is " + M.MAX_FRET + "."); refreshEditUi(); return; }

    edit((s) => M.setFret(s, cur, curString, fret, curLen));
    lastDigit = { at: now, key: spot, fret };   // remember it for a possible second digit
    return;
  }

  // ---- Anything else: forget the half-typed number ----
  lastDigit = { at: 0, key: "", fret: 0 };

  switch (k) {
    case "back":                                     // remove the note on the chosen string
      edit((s) => M.clearNote(s, cur, curString)); break;
    case "rest":                                     // make the whole beat silent
      edit((s) => M.makeRest(s, cur)); break;
    case "next": move(1); break;
    case "prev": move(-1); break;
    case "plus":                                     // cycle +10, +20, off
      plusTens = (plusTens + 10) % 30; refreshEditUi(); break;
    case "power": {
      // Try it on a throwaway copy first, so a refusal does not create an undo step.
      const test = M.clone(song);
      const problem = M.powerChord(test, cur, curString);
      if (problem) setStatus(problem);
      else edit((s) => M.powerChord(s, cur, curString));
      break;
    }
  }
}

// Switch a technique on or off for the selected note or beat.
function pressTech(t) {
  if (!song) return;
  $("tip").textContent = t.label + ": " + t.tip;    // explain it, whether or not it can be applied

  const beat = M.beatAt(song, cur);
  // A beat technique needs any note; a note technique needs a note on the chosen string.
  const canApply = t.kind === "beat"
    ? !!(beat && !beat.rest)
    : !!(beat && beat.notes.some((n) => n.s === curString));

  if (!canApply) {
    setStatus(t.kind === "beat"
      ? "Put a note on this beat first."
      : "Type a fret on the chosen string first, then pick a technique.");
    return;
  }

  edit((s) => {
    if (t.kind === "beat") M.toggleBeatFx(s, cur, t.code);
    // "b" is the Bend button; the model stores half bends as b2 and full bends as b4,
    // and toggleNoteFx cycles between them from the b2 starting point.
    else M.toggleNoteFx(s, cur, curString, t.code === "b" ? "b2" : t.code);
  });
}

// =====================================================================================
//  The edit panel
// =====================================================================================

// The string buttons are rebuilt whenever the tuning changes, because their labels
// (e, B, G, D, A, E for standard tuning) come from the tuning.
function buildStringRow() {
  labelledTuning = song ? song.tuning : "standard";
  const labels = M.stringLabels(labelledTuning);
  buildNeck(labels);
  const row = $("stringRow");
  row.innerHTML = "";                       // clear anything from the previous tuning
  labels.forEach((label, i) => {
    const b = document.createElement("button");
    b.type = "button";                      // without this a button inside a form submits it
    b.dataset.s = String(i + 1);            // string number, 1 = thinnest
    b.textContent = (i + 1) + " " + label;  // e.g. "6 E"
    b.setAttribute("aria-label", "String " + (i + 1) + ", " + label);
    b.setAttribute("aria-pressed", String(i + 1 === curString));
    b.addEventListener("click", () => {
      curString = i + 1;
      lastDigit = { at: 0, key: "", fret: 0 };   // a new string starts a new number
      refreshEditUi();
    });
    row.append(b);
  });
}

// The technique buttons, grouped into Basics and More with a small label before each group.
function buildTechRow() {
  const row = $("techRow");
  row.innerHTML = "";
  let group = "";
  for (const t of TECH) {
    if (t.group !== group) {
      group = t.group;
      const l = document.createElement("span");
      l.className = "hint"; l.textContent = group + ":";
      row.append(l);
    }
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.code = t.code;
    b.textContent = t.label;
    b.title = t.tip;                       // hover help on a computer
    b.addEventListener("click", () => pressTech(t));
    row.append(b);
  }
}

// Make every control in the edit panel match the selected beat. Called after any change.
function refreshEditUi() {
  if (!song) return;
  if (song.tuning !== labelledTuning) buildStringRow();   // for example after undoing a new tuning
  // A harmless stand-in keeps the rest of this function simple if the beat has gone.
  const beat = M.beatAt(song, cur) || { notes: [], bfx: [], rest: true };
  const note = beat.notes.find((n) => n.s === curString);   // the note on the chosen string, if any

  // Where we are, and what is already there.
  $("posInfo").textContent = "– bar " + (cur.bar + 1) + ", beat " + (cur.beat + 1) +
    (note ? ", fret " + ((note.fx || []).includes("x") ? "x" : note.f) : "");

  // String buttons: which is chosen, and which already carry a note in this beat.
  for (const b of $("stringRow").children) {
    const n = Number(b.dataset.s);
    b.setAttribute("aria-pressed", String(n === curString));
    b.classList.toggle("has", beat.notes.some((x) => x.s === n));
  }

  refreshNeck(beat);

  // Note length buttons.
  for (const b of $("lengthRow").querySelectorAll("button[data-d]")) {
    b.setAttribute("aria-pressed", String(Number(b.dataset.d) === curLen.d));
  }
  $("dotBtn").setAttribute("aria-pressed", String(curLen.dot));

  // Technique buttons: on or off, and the Bend button also shows its size.
  for (const b of $("techRow").querySelectorAll("button")) {
    const t = TECH.find((x) => x.code === b.dataset.code);
    let on = false, label = t.label;
    if (t.kind === "beat") {
      on = (beat.bfx || []).includes(t.code);
    } else if (note) {
      if (t.code === "b") {
        const bend = (note.fx || []).find((k) => k === "b2" || k === "b4");
        on = !!bend;
        if (bend) label = "Bend " + (bend === "b2" ? "½" : "1");
      } else {
        on = (note.fx || []).includes(t.code);
      }
    }
    b.setAttribute("aria-pressed", String(on));
    b.textContent = label;
  }

  // The +10 key shows what it is about to add.
  $("plusKey").textContent = plusTens ? "+" + plusTens : "+10";
  $("plusKey").classList.toggle("on", plusTens > 0);
  tutorial.update();
}

// Note length buttons change the length used for the next note, and the selected note too
// if there is one, so the effect is visible straight away.
for (const b of $("lengthRow").querySelectorAll("button[data-d]")) {
  b.addEventListener("click", () => { curLen.d = Number(b.dataset.d); applyLengthToBeat(); });
}
$("dotBtn").addEventListener("click", () => { curLen.dot = !curLen.dot; applyLengthToBeat(); });

function applyLengthToBeat() {
  if (song) {
    const beat = M.beatAt(song, cur);
    // Only an actual note is re-timed. On a rest the choice is simply remembered for the
    // next number typed, which is what makes "pick 8th, then type" work.
    if (beat && !beat.rest) {
      edit((s) => {
        if (!M.setLength(s, cur, curLen.d, curLen.dot)) setStatus("That note is too long for this bar.");
      });
    }
  }
  refreshEditUi();
}

// One listener for the whole pad instead of sixteen. closest() finds the button that was
// tapped even if the tap landed on something inside it.
// ---------- The fretboard ----------
// Shown instead of the number keys when chosen. A position holds one <div> acting as a
// button: there are 150 of them, so they are left out of the Tab key order. The keyboard has
// the number and arrow keys for the same job.
const INLAYS = { 3: 1, 5: 1, 7: 1, 9: 1, 12: 2, 15: 1, 17: 1, 19: 1, 21: 1, 24: 2 };   // fret: how many dots

function buildNeck(labels) {
  const neck = $("neck");
  neck.innerHTML = "";
  const add = (cls, col, row, text) => {
    const el = document.createElement("div");
    el.className = cls;
    el.style.gridColumn = col; el.style.gridRow = row;
    if (text !== undefined) el.textContent = text;
    neck.append(el);
    return el;
  };
  add("name", 1, 1, "").setAttribute("aria-hidden", "true");
  for (let f = 0; f <= M.MAX_FRET; f++) add("num", f + 2, 1, f).setAttribute("aria-hidden", "true");
  labels.forEach((label, i) => {
    add("name", 1, i + 2, label).dataset.s = i + 1;
    for (let f = 0; f <= M.MAX_FRET; f++) {
      const c = add("spot" + (f ? "" : " open"), f + 2, i + 2);
      c.dataset.s = i + 1; c.dataset.f = f;
      c.setAttribute("role", "button");
      c.setAttribute("aria-label", "String " + (i + 1) + ", " + label + ", " + (f ? "fret " + f : "open"));
      c.append(document.createElement("span"));   // the marker, shown when there is a note here
    }
  });
  for (const f of Object.keys(INLAYS)) {
    for (const row of INLAYS[f] === 2 ? ["3 / 5", "5 / 7"] : ["4 / 6"]) add("inlay", Number(f) + 2, row);
  }
}

// Mark the notes of the selected beat. The chosen one gets the highlight colour.
let neckBeat = "";      // the beat last shown, to notice when the selection moves
function refreshNeck(beat) {
  for (const c of $("neck").querySelectorAll(".spot")) {
    const s = Number(c.dataset.s);
    const note = beat.notes.find((n) => n.s === s && n.f === Number(c.dataset.f));
    c.classList.toggle("has", !!note);
    c.classList.toggle("on", !!note && s === curString);
    c.setAttribute("aria-pressed", String(!!note));
    c.firstChild.textContent = !note ? "" : (note.fx || []).includes("x") ? "x" : note.f;
  }
  for (const n of $("neck").querySelectorAll(".name[data-s]")) n.classList.toggle("on", Number(n.dataset.s) === curString);
  const here = rec.id + ":" + cur.bar + ":" + cur.beat;
  if (here !== neckBeat) { neckBeat = here; revealNeck(); }
}

// Slide the neck so the notes of the selected beat can be seen. It stays put if one already is,
// so the neck does not move under the user's finger.
function revealNeck() {
  const neck = $("neck"), box = neck.getBoundingClientRect();
  const notes = [...neck.querySelectorAll(".spot.has")];
  if (!box.width || !notes.length) return;
  const name = neck.querySelector(".name").offsetWidth, left = settings.hand === "left";
  const from = box.left + (left ? 0 : name), to = box.right - (left ? name : 0);   // clear of the string names
  if (notes.some((c) => { const r = c.getBoundingClientRect(); return r.left >= from - 1 && r.right <= to + 1; })) return;
  const r = (notes.find((c) => c.classList.contains("on")) || notes[0]).getBoundingClientRect();
  neck.scrollLeft += (r.left + r.right) / 2 - (from + to) / 2;
}

// A tap on the neck: add or move a note, choose one that is there, or remove the chosen one.
function tapNeck(string, fret) {
  if (!song) return;
  lastDigit = { at: 0, key: "", fret: 0 };
  const beat = M.beatAt(song, cur);
  const note = beat && beat.notes.find((n) => n.s === string && n.f === fret);
  if (note && string === curString) { edit((s) => M.clearNote(s, cur, string)); return; }
  curString = string;
  if (note) { refreshEditUi(); hearNote(string, fret); return; }
  edit((s) => M.setFret(s, cur, string, fret, curLen));
  // Handing over the changed music silences the player, so redraw now and sound the note after.
  hearNext = [string, fret];
  flushShow();
}
let hearNext = null;
api.midiLoaded.on(() => {
  if (!hearNext) return;
  const [string, fret] = hearNext;
  hearNext = null;
  if (song) hearNote(string, fret);
});

// Sound one note in the tab's own guitar sound and tuning.
function hearNote(string, fret) {
  if (!ready || api.playerState === alphaTab.synth.PlayerState.Playing) return;
  try {
    const one = Object.assign(M.newSong(""), { tuning: song.tuning, sound: song.sound });
    one.bars = [{ beats: [{ d: 2, dot: false, rest: false, bfx: [], notes: [{ s: string, f: fret, fx: [] }] }] }];
    const importer = new alphaTab.importer.AlphaTexImporter();
    importer.initFromString(M.toAlphaTex(one), api.settings);
    const score = importer.readScore();
    score.finish(api.settings);
    api.playNote(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0]);
  } catch (e) {
    console.warn("Could not sound the note:", e);   // the note itself is in the tab
  }
}

$("neck").addEventListener("click", (e) => {
  const c = e.target.closest(".spot");
  if (c) tapNeck(Number(c.dataset.s), Number(c.dataset.f));
});

// The button names what you would switch to.
function showEntry() { $("entryBtn").textContent = settings.entry === "frets" ? A.ENTRY.pad : A.ENTRY.frets; }
$("entryBtn").addEventListener("click", () => {
  settings.entry = settings.entry === "frets" ? "pad" : "frets";
  plusTens = 0;
  A.saveSettings(settings);
  A.applyToPage(settings);
  showEntry();
  refreshEditUi();
  revealNeck();
  setTimeout(placeSelection, 50);   // the tab may have changed height
});

$("pad").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-k]");
  if (b) pressKey(b.dataset.k);
});

// Bar and beat tools.
$("addBar").addEventListener("click", () => edit((s) => { M.addBarAfter(s, cur.bar); cur = { bar: cur.bar + 1, beat: 0 }; }));
$("dupBar").addEventListener("click", () => edit((s) => { M.duplicateBar(s, cur.bar); cur = { bar: cur.bar + 1, beat: 0 }; }));
$("delBar").addEventListener("click", () => {
  if (!song || song.bars.length < 2) { setStatus("A tab needs at least one bar."); return; }
  confirmBox("Delete bar " + (cur.bar + 1) + "?",
             "The notes in this bar will be removed. You can undo this with the ↶ button.",
             () => edit((s) => M.deleteBar(s, cur.bar)));
});
$("insBeat").addEventListener("click", () => edit((s) => { if (!M.insertBeat(s, cur)) setStatus("The bar is now too long."); }));
$("delBeat").addEventListener("click", () => edit((s) => M.deleteBeat(s, cur)));

// =====================================================================================
//  Switching between Edit and Practice
// =====================================================================================
function setMode(m) {
  if (m === "edit") {
    // Opened files cannot be edited in place, so offer to copy them instead.
    if (!song) { openCopyDialog(); return; }
    // Editing while the music plays is confusing, so pause first.
    if (api.playerState === alphaTab.synth.PlayerState.Playing) api.pause();
  }
  mode = m;
  document.body.dataset.mode = m;                       // the stylesheet shows the right panel
  $("modeEdit").setAttribute("aria-pressed", String(m === "edit"));
  $("modePlay").setAttribute("aria-pressed", String(m === "play"));
  $("undoBtn").hidden = $("redoBtn").hidden = m !== "edit";   // undo only makes sense while editing
  if (m === "edit") { refreshEditUi(); revealNeck(); }
  tutorial.update();
  // The panels have just changed size, so wait for the layout to settle before measuring.
  setTimeout(placeSelection, 50);
}
$("modeEdit").addEventListener("click", () => setMode("edit"));
$("modePlay").addEventListener("click", () => setMode("play"));
$("undoBtn").addEventListener("click", undo);
$("redoBtn").addEventListener("click", redo);

// =====================================================================================
//  Keyboard shortcuts (computers)
// =====================================================================================
document.addEventListener("keydown", (e) => {
  const tag = (e.target.tagName || "").toLowerCase();
  // Never steal keys from a text box, and never while a blocking dialog is open. The
  // Settings sheet is not blocking, so it is excluded from that check.
  if (tag === "input" || tag === "select" || tag === "textarea") return;
  if (document.querySelector("dialog[open]:not(.sheet-live)")) return;

  // Undo and redo first, because they use a modifier key.
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;   // leave every other shortcut to the browser

  // Space plays and pauses, except when a button has focus, where Space presses the button.
  if (e.key === " " && tag !== "button") { e.preventDefault(); if (ready) api.playPause(); return; }

  if (mode !== "edit" || !song) return;             // the rest are editing keys

  if (/^\d$/.test(e.key)) { e.preventDefault(); pressKey(e.key); }
  else if (e.key === "ArrowRight") { e.preventDefault(); move(1); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); curString = Math.max(1, curString - 1); refreshEditUi(); }
  else if (e.key === "ArrowDown") { e.preventDefault(); curString = Math.min(6, curString + 1); refreshEditUi(); }
  else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); pressKey("back"); }
  else if (e.key.toLowerCase() === "r") pressKey("rest");
});

// =====================================================================================
//  Opening and loading tabs
// =====================================================================================

// Formats that are plain text rather than packed binary files.
const TEXT_EXT = /\.(alphatex|atex|txt)$/i;

// The name of whatever is open, wherever it is kept.
function currentTitle() {
  if (song) return song.title || "";
  return rec ? (rec.title || "") : "";
}

// Put a name in the top bar and in the browser tab.
function showTitle(name) {
  $("songTitleText").textContent = name;
  document.title = name + " - Taboratory";
}

// Open a library record: either one of our editable songs, or a file kept as it arrived.
async function loadRecord(r) {
  flushSave();                       // never lose unsaved changes to the previous tab
  if (!r.practice && tutorial.running) { tutorial.stop(); leaveTutorialLook(); }   // another tab was opened
  rec = r;
  if (!r.practice) S.setLastId(r.id);   // remember it, so a reload reopens the same tab
  undoStack.length = 0; redoStack.length = 0;   // undo history belongs to one tab
  cur = { bar: 0, beat: 0 };

  if (r.kind === "song") {
    song = r.song;
    adoptTitle = false;              // our own songs always keep their stored title
    $("copyEditBtn").hidden = true;
    buildStringRow(); buildTechRow();
    showSong();
  } else {
    song = null;                     // nothing editable while a file is on screen
    // Take the file's own title the first time we see it, never after a rename.
    adoptTitle = !r.renamed;
    if (mode === "edit") setMode("play");
    $("copyEditBtn").hidden = false;
    api.stop();
    if (TEXT_EXT.test(r.name || "")) api.tex(new TextDecoder().decode(r.bytes));
    else api.load(new Uint8Array(r.bytes));
  }

  showTitle(r.title || "Untitled tab");
  refreshEditUi(); updateUndoButtons();
  setStatus(r.kind === "song" ? "Opened “" + r.title + "”."
                              : "Opened “" + r.title + "” (view and play only).");
}

// Throws if alphaTab cannot read the file, with a message fit to show the user.
function checkReadable(name, bytes) {
  const unreadable = "It may be damaged, or a kind of file this app cannot read.";
  let text = null;
  if (TEXT_EXT.test(name)) {
    text = new TextDecoder().decode(bytes);
    if (M.looksLikeTextTab(text)) {
      throw new Error("Text tabs from websites are not supported yet. Try a Guitar Pro file.");
    }
    if (!text.trim()) throw new Error("The file is empty.");
  }
  try {
    if (text === null) {
      alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(bytes), api.settings);
    } else {
      const importer = new alphaTab.importer.AlphaTexImporter();
      importer.initFromString(text, api.settings);
      importer.readScore();
    }
  } catch (e) {
    console.error(e);
    throw new Error(unreadable);
  }
}

// Restore a backup file. The whole file is checked before anything is written.
let restoring = false;

async function restore(file) {
  if (restoring) return;
  restoring = true;
  try {
    const { records, noSample } = S.readBackup(await file.text());
    await flushSave();                 // a waiting change counts when deciding what is newer
    const plan = await S.planRestore(records);
    let write = plan.write, kept = 0;
    if (plan.newer.size && !await askReplaceNewer(plan.newer.size)) {
      write = write.filter((r) => !plan.newer.has(r.id));
      kept = plan.newer.size;
    }

    // If the open tab is about to be replaced, let go of it first, so that autosave cannot
    // write the old version over the restored one.
    const open = rec && write.some((r) => r.id === rec.id) ? rec : null;
    const oldSong = song;
    if (open) { await flushSave(); clearTimeout(saveTimer); saveTimer = null; unsaved = false; rec = null; song = null; }
    try {
      await S.writeTabs(write);
    } catch (e) {
      if (open) { rec = open; song = oldSong; }   // nothing was written: carry on as before
      throw e;
    }
    if (noSample) S.setSampleGone();
    const touched = await tidySample();
    // Show the restored version of the open tab. If the open tab was a sample that has just
    // been removed, open the most recent tab instead.
    const id = open ? open.id : rec && touched.has(rec.id) ? rec.id : null;
    if (id) {
      rec = null; song = null;
      const now = await S.getTab(id);
      if (now) await loadRecord(now); else await startup(true);
    }

    setStatus("Restored " + write.length + " tab" + (write.length === 1 ? "" : "s") + " from the backup." +
              (kept ? " Kept " + kept + " newer tab" + (kept === 1 ? "" : "s") + " on this device." : ""), true);
  } finally {
    restoring = false;
  }
}

// Keep at most one untouched sample, in its current version, and none if the user deleted it
// or has an edited one. Tabs the user has changed are never touched. Returns the ids of the
// records that were changed or removed.
async function tidySample() {
  const touched = new Set();
  const all = await S.allTabs();
  const untouched = all.filter(M.isUntouchedSample);
  const wanted = !S.isSampleGone() && !all.some((t) => t.sample === "edited");
  const keep = wanted ? untouched.find((t) => rec && t.id === rec.id) || untouched[0] : null;
  for (const t of untouched) {
    if (t === keep) continue;
    await S.deleteTab(t.id, true);
    touched.add(t.id);
  }
  if (keep) {
    const latest = M.sampleSong();
    if (keep.sample !== true || JSON.stringify(keep.song) !== JSON.stringify(latest)) {
      await S.writeTabs([Object.assign({}, keep, { song: latest, sample: true })]);
      touched.add(keep.id);
    }
  }
  return touched;
}

// One question for the whole restore. Resolves to true only for "Replace with backup";
// closing the question any other way keeps the newer tabs.
function askReplaceNewer(count) {
  const dlg = $("restoreDlg");
  $("restoreText").textContent = (count === 1 ? "1 tab on this device is" : count + " tabs on this device are") +
    " newer than in the backup.";
  dlg.returnValue = "";
  return new Promise((resolve) => {
    dlg.addEventListener("close", () => resolve(dlg.returnValue === "replace"), { once: true });
    dlg.showModal();
  });
}
$("restoreKeep").addEventListener("click", () => $("restoreDlg").close("keep"));
$("restoreReplace").addEventListener("click", () => $("restoreDlg").close("replace"));

// Handle a file the user picked or dropped.
async function openFile(file) {
  const name = file.name;
  closeDlg($("libDlg"));               // otherwise My tabs would stay over the opened tab
  setStatus("Opening " + name + "…");
  try {
    // A .json file is one of our own backups, not a tab.
    if (/\.json$/i.test(name)) {
      await restore(file);
      askToKeepStorage();
      return;
    }
    // Keep the original bytes exactly as they came, so nothing is lost in translation.
    const r = {
      id: S.newId(),
      kind: "file",
      title: name.replace(/\.[^.]+$/, ""),   // the file name without its ending, until the file says otherwise
      name,
      bytes: await file.arrayBuffer(),
    };
    checkReadable(name, r.bytes);      // before saving, so a bad file never reaches the library
    await S.putTab(r);
    askToKeepStorage();
    await loadRecord(r);
  } catch (err) {
    console.error(err);
    setStatus("Could not open " + name + ". " + (err && err.message ? err.message : ""), true);
  }
}

function pickFile() { $("fileInput").click(); }

$("fileInput").addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) openFile(file);
  e.target.value = "";    // clear it, so picking the same file twice in a row still fires
});

// Dropping a file anywhere on the page opens it. The dragover handler is required: without
// it the browser refuses the drop.
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) openFile(file);
});

// Start a brand new, empty tab.
async function newTab() {
  const r = { id: S.newId(), kind: "song", title: "My new tab", song: M.newSong("My new tab") };
  await S.putTab(r);
  askToKeepStorage();
  await loadRecord(r);
  closeDlg($("libDlg"));
  setMode("edit");
  // Offer to name it right away, which is friendlier than discovering "My new tab" on a printout.
  openRename(null, "Name your new tab");
}

// ---------- "Edit a copy" of an opened file ----------
let pendingCopy = null;   // the converted song, waiting for the user to confirm

function openCopyDialog() {
  if (!api.score) return;
  try {
    pendingCopy = M.fromScore(alphaTab, api.score);   // convert, and collect what was lost
  } catch (e) {
    console.error(e);
    setStatus("This file could not be copied into the editor.");
    return;
  }
  const ul = $("copyLost");
  ul.innerHTML = "";
  for (const t of pendingCopy.lost) {
    const li = document.createElement("li");
    li.textContent = t;
    ul.append(li);
  }
  $("copyDlg").showModal();
}
$("copyEditBtn").addEventListener("click", openCopyDialog);
$("copyNo").addEventListener("click", () => closeDlg($("copyDlg")));
$("copyGo").addEventListener("click", async () => {
  if (!pendingCopy) return;
  const copy = pendingCopy.song;
  copy.title = (copy.title || "Imported tab") + " (copy)";
  const r = { id: S.newId(), kind: "song", title: copy.title, song: copy };
  await S.putTab(r);
  askToKeepStorage();
  closeDlg($("copyDlg"));
  await loadRecord(r);
  setMode("edit");
});

// =====================================================================================
//  Renaming
// =====================================================================================
// One dialog serves both the title in the top bar and the Rename button in the library.
// `renameTarget` is null for whatever is currently open, or a library record otherwise.
let renameTarget = null;

function openRename(target, heading) {
  const r = target || rec;
  if (!r) return;
  renameTarget = target;
  $("nameHead").textContent = heading || "Rename this tab";
  $("fName").value = target ? (target.title || "") : currentTitle();
  // "More details…" leads to tempo, tuning and the rest, which only our own songs have.
  $("nameMore").hidden = !!target || !song;
  $("nameDlg").showModal();
  // Select the text so typing replaces it instead of adding to it.
  $("fName").focus();
  $("fName").select();
}

// Store a new name, in the right place for the kind of record it is.
async function applyRename(name) {
  name = (name || "").trim().slice(0, 80);
  if (!name) { setStatus("Please type a name."); return false; }

  // Renaming a tab in the library that is not the one on screen.
  if (renameTarget && (!rec || renameTarget.id !== rec.id)) {
    renameTarget.title = name;
    renameTarget.renamed = true;
    if (renameTarget.song) renameTarget.song.title = name;
    await S.putTab(renameTarget);
    return true;
  }

  if (song) {
    // Our own tab: the title lives in the song data, so it flows into the drawing, the
    // printed heading and every exported file automatically.
    edit((s) => { s.title = name; });
    showTitle(name);
  } else if (rec) {
    // An opened file: keep the original bytes untouched, but remember the new name and put
    // it into the score in memory so the heading and exports use it too.
    rec.title = name;
    rec.renamed = true;              // stops the file's own title being adopted again
    if (api.score) { api.score.title = name; api.render(); }
    showTitle(name);
    await S.putTab(rec);
    askToKeepStorage();
  }
  return true;
}

$("songTitle").addEventListener("click", () => openRename(null));
$("nameCancel").addEventListener("click", () => closeDlg($("nameDlg")));
$("nameOk").addEventListener("click", async () => {
  if (await applyRename($("fName").value)) {
    closeDlg($("nameDlg"));
    if ($("libDlg").open) refreshLibrary();   // the list behind it may now be out of date
    setStatus("Renamed.");
  }
});
// Enter in the name box is the same as tapping Save name.
$("fName").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("nameOk").click(); } });
// Step from renaming to the full details dialog.
$("nameMore").addEventListener("click", async () => {
  if (!await applyRename($("fName").value)) return;
  closeDlg($("nameDlg"));
  openSongDialog();
});

// =====================================================================================
//  Dialog helpers
// =====================================================================================
function closeDlg(d) { if (d.open) d.close(); }

// Tapping the dimmed area outside a dialog closes it. The Settings sheet is excluded
// because it is deliberately not blocking.
for (const d of document.querySelectorAll("dialog.sheet:not(.sheet-live)")) {
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
}

// A reusable "are you sure?". The action to run is held until the user answers.
let confirmAction = null;
function confirmBox(title, text, onYes) {
  $("confirmTitle").textContent = title;
  $("confirmText").textContent = text;
  confirmAction = onYes;
  $("confirmDlg").showModal();
}
$("confirmYes").addEventListener("click", () => {
  closeDlg($("confirmDlg"));
  const f = confirmAction; confirmAction = null;   // clear it first, so it cannot run twice
  if (f) f();
});
$("confirmNo").addEventListener("click", () => closeDlg($("confirmDlg")));

// =====================================================================================
//  The library
// =====================================================================================
async function refreshLibrary() {
  showLastBackup();
  const list = $("libList");
  list.innerHTML = "";

  let tabs = [];
  try {
    tabs = await S.allTabs();
  } catch (e) {
    list.textContent = "Could not read the library: " + e.message;
    return;
  }

  if (!tabs.length) {
    const li = document.createElement("li");
    li.textContent = "Nothing saved yet.";
    list.append(li);
  }

  for (const t of tabs) {
    const li = document.createElement("li");
    if (rec && rec.id === t.id) li.className = "current";   // marks the open tab

    // The big part of the row opens the tab.
    const open = document.createElement("button");
    open.type = "button"; open.className = "grow";
    const name = document.createElement("b");
    name.textContent = t.title || "Untitled";
    const sub = document.createElement("small");
    sub.textContent = (t.kind === "song" ? "Editable tab" : "Opened file (" + (t.name || "").split(".").pop() + ")") +
                      " · " + new Date(t.updated).toLocaleDateString();
    open.append(name, sub);
    open.addEventListener("click", async () => {
      closeDlg($("libDlg"));
      // If this is the tab already open, pass the in-memory record, which may hold changes
      // that have not been written yet.
      await loadRecord(rec && t.id === rec.id ? rec : t);
    });

    // Small buttons on the right.
    const acts = document.createElement("div");
    acts.className = "acts";

    const ren = document.createElement("button");
    ren.type = "button"; ren.className = "btn"; ren.textContent = "Rename";
    ren.addEventListener("click", () => openRename(rec && t.id === rec.id ? null : t));

    const dup = document.createElement("button");
    dup.type = "button"; dup.className = "btn"; dup.textContent = "Duplicate";
    dup.addEventListener("click", async () => {
      // Copy everything except the raw bytes, which JSON cannot carry, then copy those
      // separately with slice(0), which makes an independent copy of the buffer.
      const copy = M.clone(Object.assign({}, t, { bytes: undefined }));
      if (t.kind === "file") copy.bytes = t.bytes.slice(0);
      copy.id = S.newId();
      delete copy.sample;             // a copy is the user's own tab
      copy.title = (t.title || "Untitled") + " (copy)";
      if (copy.song) copy.song.title = copy.title;
      await S.putTab(copy);
      askToKeepStorage();
      refreshLibrary();
    });

    const del = document.createElement("button");
    del.type = "button"; del.className = "btn danger"; del.textContent = "Delete";
    del.addEventListener("click", () => {
      // The confirmation is itself a dialog, so this one has to step aside first.
      $("libDlg").close();
      confirmBox("Delete “" + (t.title || "Untitled") + "”?",
        "This removes it from this device. If you want to keep it, use “Back up all” or “Save a copy” first.",
        async () => {
          // Let go of the open tab first, otherwise autosave would write it back after the delete.
          const wasOpen = rec && rec.id === t.id;
          const oldRec = rec, oldSong = song;
          if (wasOpen) { clearTimeout(saveTimer); saveTimer = null; rec = null; song = null; }
          try {
            await S.deleteTab(t.id);
          } catch (e) {
            // Nothing was deleted, so pick the tab up again exactly where it was.
            if (wasOpen) { rec = oldRec; song = oldSong; scheduleSave(); }
            setStatus("Could not delete the tab: " + e.message);
            return;
          }
          if (t.sample || M.isUntouchedSample(t)) S.setSampleGone();
          if (wasOpen) await startup(true);   // the open tab just vanished: open another
          await refreshLibrary();
          $("libDlg").showModal();
        });
    });

    acts.append(ren, dup, del);
    li.append(open, acts);
    list.append(li);
  }
}

// The quiet reminder line in My tabs.
function showLastBackup() {
  const when = S.lastBackup();
  $("backupInfo").textContent = when ? "Last backup: " + new Date(when).toLocaleDateString() : "No backup yet";
}

$("libBtn").addEventListener("click", async () => { flushSave(); await refreshLibrary(); $("libDlg").showModal(); });
$("libClose").addEventListener("click", () => closeDlg($("libDlg")));
$("newTab").addEventListener("click", newTab);
$("libOpen").addEventListener("click", pickFile);

$("backupAll").addEventListener("click", () => { closeDlg($("libDlg")); saveBackup(); });

// ---------- The backup reminder ----------
// A page cannot act when the browser is closing, and cannot see whether a download was
// kept. So the reminder shows while the app is in use, and the date of the last backup is
// recorded only once the user says the file is there.
let answeredAt = S.remindedAt();    // when the reminder was last answered, also on an earlier visit
let answeredNow = false;            // answered since the app was opened
let madeAt = 0;                     // set while waiting for "is the file there?"
let remindTimer = null;

// Milliseconds until the reminder may show again; 0 means now.
function remindWait() {
  if (settings.remind === "never") return Infinity;
  const minutes = A.REMIND[settings.remind][1];
  if (minutes === null) return answeredNow ? Infinity : 0;
  const passed = Date.now() - answeredAt;
  return passed < 0 ? 0 : Math.max(0, minutes * 60000 - passed);   // below 0: the clock was changed
}

function reminderAnswered() {
  answeredAt = Date.now();
  answeredNow = true;
  S.setRemindedAt(answeredAt);
}

function updateSaveBar() {
  const asking = madeAt > 0;
  const waitMs = remindWait();
  const show = asking || (waitMs === 0 && !tutorial.running && S.notBackedUp());
  clearTimeout(remindTimer);
  if (waitMs > 0 && waitMs !== Infinity) remindTimer = setTimeout(updateSaveBar, waitMs + 50);
  $("saveBar").hidden = !show;
  if (!show) return;
  $("saveBarText").textContent = asking ? "Is the backup in Downloads?" : "Not saved to a file yet.";
  $("saveBarYes").textContent = asking ? "Yes" : "Save now";
  $("saveBarNo").textContent = asking ? "No" : "Not now";
}

async function saveBackup() {
  try {
    await flushSave();
    const now = new Date();
    const two = (n) => String(n).padStart(2, "0");
    const stamp = now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate()) +
                  " " + two(now.getHours()) + "-" + two(now.getMinutes());
    const made = Date.now();
    const text = await S.makeBackup();
    downloadBlob(new Blob([text], { type: "application/json" }), "Taboratory backup " + stamp + ".json");
    madeAt = made;
    updateSaveBar();
  } catch (e) {
    setStatus("Could not make a backup: " + e.message, true);
  }
}

$("saveBarYes").addEventListener("click", () => {
  if (!madeAt) { saveBackup(); return; }
  S.setLastBackup(madeAt);
  madeAt = 0;
  reminderAnswered();      // the next reminder is counted from here
  showLastBackup();
  updateSaveBar();
  setStatus("Backup done. To restore it, use My tabs, Open file… and pick that file.", true, 8000);
});
$("saveBarNo").addEventListener("click", () => {
  if (madeAt) { madeAt = 0; setStatus("Not counted as backed up. You can try again."); }
  else reminderAnswered();
  updateSaveBar();
});
S.onChange(updateSaveBar);

// =====================================================================================
//  Song details
// =====================================================================================

// Fill the time signature dropdown: the usual ones, plus the song's own one if it is not
// among them (e.g. 11/8 from an opened file). Done each time the dialog opens, because the
// extra one belongs to that song only.
function fillTimeSignatures(own) {
  const list = M.TS_CHOICES.slice();
  if (M.validTimeSignature(own) && !list.some((c) => c[0] === own[0] && c[1] === own[1])) list.push(own);
  $("fTs").innerHTML = "";
  for (const [n, d] of list) {
    const o = document.createElement("option");
    o.value = n + "/" + d; o.textContent = n + "/" + d;
    $("fTs").append(o);
  }
}

// Fill the tuning dropdown once, from the list in model.js.
for (const k of Object.keys(M.TUNINGS)) {
  const o = document.createElement("option");
  o.value = k; o.textContent = M.TUNINGS[k].name;
  $("fTuning").append(o);
}

function openSongDialog() {
  if (!song) { openRename(null); return; }   // opened files have no editable details
  $("fTitle").value = song.title;
  $("fArtist").value = song.artist || "";
  $("fTempo").value = song.tempo;
  fillTimeSignatures(song.ts);               // must come before choosing the value
  $("fTs").value = song.ts[0] + "/" + song.ts[1];
  $("fTuning").value = song.tuning;
  $("songDlg").showModal();
}
$("songBtn").addEventListener("click", openSongDialog);
$("songCancel").addEventListener("click", () => closeDlg($("songDlg")));
$("songOk").addEventListener("click", () => {
  // Read and sanity-check everything before touching the song.
  const title = $("fTitle").value.trim() || "My new tab";
  const artist = $("fArtist").value.trim();
  const tempo = Math.max(20, Math.min(300, Number($("fTempo").value) || 100));
  const ts = $("fTs").value.split("/").map(Number);
  const tuning = $("fTuning").value;
  closeDlg($("songDlg"));

  edit((s) => {
    s.title = title; s.artist = artist; s.tempo = tempo; s.tuning = tuning;
    // Only re-flow the bars if the time signature is usable and really changed; it is a big
    // rearrangement, and a blank choice must never touch the song.
    if (M.validTimeSignature(ts) && (ts[0] !== s.ts[0] || ts[1] !== s.ts[1])) M.changeTimeSignature(s, ts);
  });

  showTitle(title);
  buildStringRow();   // the tuning may have changed the string labels
  refreshEditUi();
});

// =====================================================================================
//  Saving and exporting
// =====================================================================================

// Make a name safe for a file. Letters of any language and digits are kept, along with
// spaces, dots, underscores and hyphens; everything else is dropped.
function safeName(title) {
  const cleaned = (title || "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim();
  return cleaned || "tab";
}

// Hand a file to the browser, which puts it in Downloads.
function downloadBlob(blob, fileName) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);   // a temporary address pointing at the data
  link.download = fileName;                // tells the browser to save rather than open it
  document.body.append(link);              // Firefox needs the link to be in the page
  link.click();
  link.remove();
  // Free the memory behind the temporary address once the download has surely started.
  setTimeout(() => URL.revokeObjectURL(link.href), 15000);
}

// Build one exported file. Call flushShow() before this so the score matches the edits.
function makeFile(format, baseName) {
  if (!api.score) throw new Error("Nothing to save yet.");
  if (format === "gp") {
    // Guitar Pro 7 format: a real .gp that other tab apps can open.
    const bytes = new alphaTab.exporter.Gp7Exporter().export(api.score, api.settings);
    return { name: baseName + ".gp", blob: new Blob([bytes], { type: "application/octet-stream" }) };
  }
  if (format === "tex") {
    // alphaTex: plain readable text, useful for keeping in version control or editing by hand.
    const text = new alphaTab.exporter.AlphaTexExporter().exportToString(api.score, api.settings);
    return { name: baseName + ".alphatex", blob: new Blob([text], { type: "text/plain" }) };
  }
  throw new Error("Unknown format");
}

// Open the save dialog, with the file name already filled in from the tab's name.
$("saveBtn").addEventListener("click", () => {
  flushShow();                                        // make sure the score is up to date
  $("fileName").value = safeName(currentTitle());     // suggest the tab's own name
  // Sharing files is a phone feature; hide the button where it does not exist.
  $("shareGo").hidden = !(navigator.share && navigator.canShare);
  $("saveDlg").showModal();
});
$("saveClose").addEventListener("click", () => closeDlg($("saveDlg")));

// What the user typed in the save box, cleaned up. An empty box falls back to the tab's
// own name, and that falls back to "tab" so there is always something to call the file.
function chosenFileName() {
  const typed = ($("fileName").value || "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim();
  return typed || safeName(currentTitle());
}

$("saveGo").addEventListener("click", async () => {
  flushShow();
  const base = chosenFileName();
  closeDlg($("saveDlg"));
  const done = [];
  try {
    // Each download is spaced out slightly: browsers can silently drop several at once.
    if ($("fmtGp").checked)  { const f = makeFile("gp", base);  downloadBlob(f.blob, f.name); done.push(f.name); await wait(300); }
    if ($("fmtTex").checked) { const f = makeFile("tex", base); downloadBlob(f.blob, f.name); done.push(f.name); await wait(300); }
    if ($("fmtMid").checked) { api.downloadMidi();              done.push("the MIDI file"); await wait(300); }
    if ($("fmtPdf").checked) { await printPdf();                done.push("PDF (print window)"); }
    setStatus(done.length ? "Saved: " + done.join(", ") + ". Look in your Downloads folder."
                          : "Nothing was ticked, so nothing was saved.");
  } catch (err) {
    console.error(err);
    setStatus("Could not save: " + (err && err.message ? err.message : err));
  }
});

$("shareGo").addEventListener("click", async () => {
  flushShow();
  const base = chosenFileName();
  try {
    const files = [];
    if ($("fmtGp").checked)  { const f = makeFile("gp", base);  files.push(new File([f.blob], f.name)); }
    if ($("fmtTex").checked) { const f = makeFile("tex", base); files.push(new File([f.blob], f.name)); }
    if (!files.length) { setStatus("Tick Guitar Pro or Text to share a file."); return; }
    if (!navigator.canShare({ files })) { setStatus("Sharing files is not supported here. Use Save instead."); return; }
    await navigator.share({ files, title: currentTitle() || "Guitar tab" });
    closeDlg($("saveDlg"));
  } catch (err) {
    // The user closing the share sheet throws AbortError, which is not a problem.
    if (err && err.name !== "AbortError") setStatus("Could not share: " + err.message);
  }
});

// ---------- Printing and PDF ----------
// alphaTab cannot write a PDF, so we use the browser's own print window: it can "Save as
// PDF" on every platform. Before opening it we redraw the tab black-on-white at a page
// width, and hide everything that is not music.
let printing = false;

async function preparePrint() {
  printing = true;
  document.body.classList.add("printing");
  api.stop();                                       // no cursor in a printout
  api.settings.fillFromJson(alphaTabJson(true));    // true = printing: plain black on white
  api.settings.core.enableLazyLoading = false;      // draw every line, not only those on screen
  api.updateSettings();

  // Wait for the redraw to finish, but never for ever: if the event does not arrive within
  // six seconds we carry on rather than leave the user staring at a changed page.
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    api.postRenderFinished.on(finish);
    api.render();
    setTimeout(finish, 6000);
  });
  await wait(100);   // one more moment for the browser to lay the page out
}

function finishPrint() {
  if (!printing) return;          // only undo what we actually did
  printing = false;
  document.body.classList.remove("printing");
  api.settings.core.enableLazyLoading = true;       // back to drawing lines as they scroll into view
  applyAlphaTabSettings(false);   // back to the user's colours and zoom
  placeSelection();
}

async function printPdf() {
  await preparePrint();
  window.print();
  // Some browsers never tell us the print window closed, so restore after a short delay
  // as well as on the afterprint event below.
  setTimeout(finishPrint, 1500);
}
window.addEventListener("afterprint", finishPrint);

// Exposed so the automated tests can check the print layout without opening a print window.
window.__preparePrint = preparePrint;
window.__finishPrint = finishPrint;

// =====================================================================================
//  Practice controls
// =====================================================================================
$("playBtn").addEventListener("click", () => { if (ready) api.playPause(); });
$("stopBtn").addEventListener("click", () => api.stop());

// Speed is a multiplier inside alphaTab. On screen it is beats per minute (BPM).
let tempo = 0;   // the music's own tempo where the player is now; 0 until something is open
function showSpeed() {
  const pct = Number($("speed").value);
  $("speedOut").textContent = tempo ? Math.round(tempo * pct / 100) + " BPM" : pct + "%";
}
// Some songs change tempo on the way, so the number follows the playing position.
function noteTempo(bpm) {
  if (!(bpm > 0) || bpm === tempo) return;
  tempo = bpm;
  showSpeed();
}
function setSpeed(pct) {
  pct = Math.max(25, Math.min(150, Math.round(pct)));
  api.playbackSpeed = pct / 100;
  $("speed").value = String(pct);
  showSpeed();
}
$("speed").addEventListener("input", (e) => setSpeed(Number(e.target.value)));

// Zoom redraws the whole tab, so wait until the slider stops moving.
let zoomTimer = null;
$("zoom").addEventListener("input", (e) => {
  zoom = Number(e.target.value) / 100;
  $("zoomOut").textContent = e.target.value + "%";
  clearTimeout(zoomTimer);
  zoomTimer = setTimeout(() => applyAlphaTabSettings(false), 150);
});

// ---------- Guitar sound ----------
// Our own songs keep their sound in the song. For an opened file it is kept beside the file,
// and applied only to the copy of the music in memory: the file's bytes never change.
let fileSound = null;      // what the part on screen said before we touched it

for (const k of ["", ...Object.keys(M.SOUNDS)]) {
  const o = document.createElement("option");
  o.value = k; o.textContent = k ? M.SOUNDS[k].name : "As in the file";
  $("sound").append(o);
}

// The part on screen, which is the only one whose sound we change.
function shownTrack() { return api.score ? api.tracks[0] || api.score.tracks[0] : null; }

// Every place in a part where the music itself switches to another instrument.
function instrumentChanges(track) {
  const T = alphaTab.model.AutomationType, out = [];
  for (const staff of track.staves) for (const bar of staff.bars) for (const voice of bar.voices)
    for (const beat of voice.beats) for (const a of beat.automations)
      if (a.type === T.Instrument || a.type === T.Bank) out.push(a);
  return out;
}

// Remember a part's own sounds, so that "As in the file" can put them back.
function noteFileSound() {
  const track = shownTrack();
  fileSound = track && {
    track,
    program: track.playbackInfo.program,
    bank: track.playbackInfo.bank,
    changes: instrumentChanges(track).map((a) => [a, a.value]),
  };
}

// Play the part on screen with one instrument throughout, or with its own when given null.
function setProgram(program) {
  if (!fileSound) return;
  const { track, changes } = fileSound, own = program === null;
  track.playbackInfo.program = own ? fileSound.program : program;
  track.playbackInfo.bank = own ? fileSound.bank : 0;
  for (const [a, value] of changes) {
    a.value = own ? value : a.type === alphaTab.model.AutomationType.Bank ? 0 : program;
  }
}

// Make the dropdown match the open tab. Drums have no guitar sound to choose.
function showSound() {
  const track = shownTrack();
  $("soundRow").hidden = !track || track.isPercussion || track.staves.some((s) => s.isPercussion);
  $("sound").options[0].hidden = $("sound").options[0].disabled = !!song;
  $("sound").value = song ? M.songSound(song) : rec && M.isSound(rec.sound) ? rec.sound : "";
}

// Give the player the changed music, carrying on from the same place.
let resumeAt = null;
function reloadSound() {
  resumeAt = { tick: api.tickPosition, playing: api.playerState === alphaTab.synth.PlayerState.Playing };
  api.loadMidiForScore();
}
api.midiLoaded.on(() => {
  if (!resumeAt) return;
  const { tick, playing } = resumeAt;
  resumeAt = null;
  api.tickPosition = tick;
  if (playing) api.play();
});

$("sound").addEventListener("change", async (e) => {
  const key = e.target.value;
  flushShow();                       // a waiting redraw would replace the music we are about to change
  if (song) {
    pushUndo();
    if (key === "steel") delete song.sound; else song.sound = key;
    updateUndoButtons();
    scheduleSave();
    setProgram(M.SOUNDS[key].program);
  } else if (rec) {
    if (key) rec.sound = key; else delete rec.sound;
    setProgram(key ? M.SOUNDS[key].program : null);
  }
  reloadSound();
  setStatus("Sound: " + e.target.selectedOptions[0].textContent + ".");
  if (!song && rec) {
    try { await S.putTab(rec); askToKeepStorage(); }
    catch (err) { setStatus("Could not save the sound: " + err.message); }
  }
});

$("metronome").addEventListener("change", (e) => { api.metronomeVolume = e.target.checked ? 1 : 0; });
$("countIn").addEventListener("change", (e) => { api.countInVolume = e.target.checked ? 1 : 0; });
$("loop").addEventListener("change", (e) => { api.isLooping = e.target.checked; });

// ---------- Loop only some bars ----------
// Refill the two dropdowns for a song of n bars, keeping the user's choice where possible.
function fillSections(n) {
  for (const id of ["secFrom", "secTo"]) {
    const sel = $(id);
    const previous = Number(sel.value) || (id === "secFrom" ? 1 : n);
    sel.innerHTML = "";
    for (let i = 1; i <= n; i++) {
      const o = document.createElement("option");
      o.value = String(i); o.textContent = String(i);
      sel.append(o);
    }
    sel.value = String(Math.min(previous, n));
  }
}

// Tell alphaTab which slice of the music to play, measured in its own time units (ticks).
function applySection() {
  try {
    if (!api.score) return;
    if (!$("sectionOn").checked) { api.playbackRange = null; return; }   // null means the whole song

    let a = Number($("secFrom").value) || 1;
    let b = Number($("secTo").value) || a;
    if (b < a) [a, b] = [b, a];                      // tolerate "from 8 to 3"

    const bars = api.score.masterBars;
    const from = bars[Math.min(a, bars.length) - 1];
    const to = bars[Math.min(b, bars.length) - 1];
    api.playbackRange = { startTick: from.start, endTick: to.start + to.calculateDuration() };

    // Looping a section with Loop switched off would play it once and stop, which is
    // almost never what someone wants, so switch Loop on too.
    $("loop").checked = true;
    api.isLooping = true;
  } catch (e) {
    console.error(e);
  }
}
for (const id of ["sectionOn", "secFrom", "secTo"]) $(id).addEventListener("change", applySection);

// ---------- Speed trainer ----------
// Each time the playing position jumps backwards, the loop has started again, so nudge the
// speed up a little until it reaches full speed.
let lastTick = 0;
api.playerPositionChanged.on((e) => {
  if ($("trainer").checked && api.isLooping && e.currentTick + 200 < lastTick) {
    const step = Math.max(1, Number($("trStep").value) || 5);
    const now = Math.round(api.playbackSpeed * 100);
    if (now < 100) {
      setSpeed(Math.min(100, now + step));
      setStatus("Speed trainer: now " + $("speed").value + "%");
    }
  }
  lastTick = e.currentTick;
  noteTempo(e.originalTempo);
});
$("trainer").addEventListener("change", (e) => {
  if (!e.target.checked) return;
  setSpeed(Number($("trStart").value) || 60);
  if (!$("loop").checked) { $("loop").checked = true; api.isLooping = true; }
  setStatus("Speed trainer on: starts at " + $("speed").value + "% and gets faster every loop.");
});

// =====================================================================================
//  The tutorial
// =====================================================================================
let before = null;   // what the user had open, to put back afterwards

const tutorial = createTutorial(
  () => ({
    song, cur, curString, mode, entry: settings.entry,
    playing: api.playerState === alphaTab.synth.PlayerState.Playing,
  }),
  endTutorial,
);
api.playerStateChanged.on(() => tutorial.update());

async function startTutorial(kind) {
  closeDlg($("helpDlg"));
  api.stop();
  await flushSave();
  // Starting again from inside the tutorial must not forget the user's real tab.
  if (!tutorial.running) before = { rec, mode, cur: { ...cur }, entry: settings.entry };
  tutorial.stop();
  settings.entry = "pad";          // not saved: the user's own choice comes back afterwards
  A.applyToPage(settings);
  showEntry();
  curString = 5;
  curLen = { d: 4, dot: false };
  plusTens = 0;
  lastDigit = { at: 0, key: "", fret: 0 };
  await loadRecord({ id: "tutorial", practice: true, kind: "song", title: "Practice tab", song: M.newSong("Practice tab") });
  setMode("edit");
  tutorial.begin(kind);
  updateSaveBar();
  setStatus("Practice tab: your own tabs are not touched.");
}

// Put the number pad / fretboard choice back as it was.
function leaveTutorialLook() {
  settings.entry = before.entry;
  A.saveSettings(settings);
  A.applyToPage(settings);
  showEntry();
  setTimeout(updateSaveBar, 0);
}

async function endTutorial() {
  api.stop();
  leaveTutorialLook();
  const back = before;
  // A tab that exists only in memory (storage switched off) is handed straight back.
  const r = back.rec.id === "temp" ? back.rec : await S.getTab(back.rec.id);
  if (!r) { rec = null; song = null; await startup(false); return; }   // it was deleted meanwhile
  await loadRecord(r);
  cur = clampPos(back.cur);
  if (back.mode === "edit" && song) setMode("edit");
  else { setMode("play"); }
  refreshEditUi();
}
$("tutorialPad").addEventListener("click", () => startTutorial("pad"));
$("tutorialFrets").addEventListener("click", () => startTutorial("frets"));

// =====================================================================================
//  Help
// =====================================================================================
function buildGuide() {
  const dl = $("techGuide");
  dl.innerHTML = "";
  for (const t of TECH) {
    const dt = document.createElement("dt"); dt.textContent = t.label;
    const dd = document.createElement("dd"); dd.textContent = t.tip + " In the tab: " + t.look;
    dl.append(dt, dd);
  }
  const dt = document.createElement("dt"); dt.textContent = "Power chord";
  const dd = document.createElement("dd");
  dd.textContent = "Type the root note on one of the three thickest strings, then press Power. " +
                   "The app adds the fifth and the octave on the next two strings.";
  dl.append(dt, dd);
}
$("helpBtn").addEventListener("click", () => $("helpDlg").showModal());
$("helpClose").addEventListener("click", () => closeDlg($("helpDlg")));

// =====================================================================================
//  Settings
// =====================================================================================

// Build one row of choose-one buttons and keep it in step with the settings.
// id: the element to fill. map: the choices. key: which setting it sets.
// labelOf: how to get a button label out of a choice. redraw: what needs redrawing after.
function buildSeg(id, map, key, labelOf, redraw) {
  const el = $(id);
  el.innerHTML = "";
  for (const k of Object.keys(map)) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = labelOf(map[k], k);
    b.setAttribute("aria-pressed", String(settings[key] === k));
    b.addEventListener("click", () => { settings[key] = k; changed(redraw); });
    el.append(b);
  }
}

function buildSettings() {
  buildSeg("fontSeg", A.FONTS, "font", (v) => v.label, "font");
  buildSeg("textSeg", A.TEXT_SIZES, "text", (v) => v[0], null);
  buildSeg("fretSeg", A.FRET_SIZES, "fret", (v) => v[0], "tab");
  buildSeg("tabSeg", A.TAB_SIZES, "tab", (v) => v[0], "tab");
  buildSeg("sizeSeg", A.BTN_SIZES, "btnSize", (v) => v[0], null);
  buildSeg("styleSeg", A.BTN_STYLES, "btnStyle", (v) => v, null);
  buildSeg("cornerSeg", A.CORNERS, "corners", (v) => v[0], null);
  buildSeg("padSeg", A.PAD_POS, "pad", (v) => v, null);
  buildSeg("handSeg", A.HANDS, "hand", (v) => v, null);
  showEntry();           // Reset puts the number pad back
  revealNeck();          // turning the neck round moves everything on it
  $("fretBold").checked = settings.fretBold;
  $("printBrand").checked = settings.printBrand;
  buildSeg("remindSeg", A.REMIND, "remind", (v) => v[0], null);
  updateSaveBar();       // the choice may have just changed
  for (const b of document.querySelectorAll("[data-theme]")) {
    b.setAttribute("aria-pressed", String(settings.mode === b.dataset.theme));
  }
  buildSwatches();
}

// The six colour pickers, for whichever mode is in force.
function buildSwatches() {
  const m = A.effectiveMode(settings);
  const c = A.colours(settings, m);
  $("colourFor").textContent = "You are changing the colours for " + (m === "dark" ? "Dark" : "Light") + " mode.";

  const box = $("swatches");
  box.innerHTML = "";
  for (const [key, label] of A.COLOUR_KEYS) {
    const wrap = document.createElement("label");
    wrap.className = "swatch";
    const input = document.createElement("input");
    input.type = "color";                 // the browser's own colour picker
    input.value = c[key];
    input.setAttribute("aria-label", label + " colour");
    input.addEventListener("input", () => {
      settings.colours[m][key] = input.value.toUpperCase();
      changed("colour", true);            // true: do not rebuild the swatches under the user's finger
    });
    const span = document.createElement("span");
    span.textContent = label;
    wrap.append(input, span);
    box.append(wrap);
  }
  showContrast();
}

// Show the notes about the user's colours, with a button that undoes the ones involved.
function showContrast() {
  const m = A.effectiveMode(settings);
  const issues = A.contrastIssues(A.colours(settings, m));
  const w = $("contrastWarn");
  if (!issues.length) { w.hidden = true; return; }

  w.hidden = false;
  w.innerHTML = "";
  const head = document.createElement("p");
  head.innerHTML = "<b>⚠ About your colours</b>";
  w.append(head);
  for (const i of issues) {
    const p = document.createElement("p");
    p.textContent = i.text;
    w.append(p);
  }
  const fix = document.createElement("button");
  fix.type = "button"; fix.className = "btn"; fix.textContent = "Put these colours back";
  fix.addEventListener("click", () => {
    // Forget the user's choice for each colour involved, which returns it to the default.
    for (const i of issues) for (const k of i.keys) delete settings.colours[m][k];
    changed("colour");
    buildSwatches();
  });
  w.append(fix);
}

// Save the settings, repaint the page, and redraw the tab if the change affects it.
// what: null (page only), "colour", "tab", or "font". keepSwatches: leave the pickers alone.
let alphaTimer = null;
function changed(what, keepSwatches) {
  A.saveSettings(settings);
  A.applyToPage(settings);

  if (what === "font") {
    // The new font has to be loaded before alphaTab measures text with it.
    loadFonts().then(() => applyAlphaTabSettings(false));
  } else if (what === "tab" || what === "colour") {
    // Redrawing the tab is slow, so wait a moment in case more changes are coming.
    clearTimeout(alphaTimer);
    alphaTimer = setTimeout(() => applyAlphaTabSettings(false), 120);
  }

  if (keepSwatches) showContrast();   // only the warning needs refreshing
  else buildSettings();               // rebuild the whole sheet so every button is in step

  setTimeout(placeSelection, 200);    // sizes may have changed, so re-measure the selection
}

// Light / Dark / Match device.
for (const b of document.querySelectorAll("[data-theme]")) {
  b.addEventListener("click", () => { settings.mode = b.dataset.theme; changed("colour"); });
}
$("fretBold").addEventListener("change", (e) => { settings.fretBold = e.target.checked; changed("tab"); });
$("printBrand").addEventListener("change", (e) => { settings.printBrand = e.target.checked; changed(null); });

// The tabs inside the Settings sheet.
for (const b of document.querySelectorAll("[data-tab]")) {
  b.addEventListener("click", () => {
    for (const x of document.querySelectorAll("[data-tab]")) x.setAttribute("aria-pressed", String(x === b));
    for (const p of document.querySelectorAll("[data-pane]")) p.hidden = p.dataset.pane !== b.dataset.tab;
  });
}

// show() rather than showModal(): the page stays live behind the sheet so colour changes
// can be seen as they are made.
$("settingsBtn").addEventListener("click", () => { buildSettings(); $("setDlg").show(); });
$("setClose").addEventListener("click", () => closeDlg($("setDlg")));

// Reset asks for a second tap instead of a dialog, so it is hard to hit by accident but
// still quick. The armed state lapses after four seconds.
let resetArmed = null;
$("resetAll").addEventListener("click", () => {
  if (!resetArmed) {
    $("resetAll").textContent = "Tap again to reset everything";
    resetArmed = setTimeout(() => { resetArmed = null; $("resetAll").textContent = "Reset all settings"; }, 4000);
    return;
  }
  clearTimeout(resetArmed); resetArmed = null;
  $("resetAll").textContent = "Reset all settings";
  settings = A.defaults();
  changed("font");                 // reloads the font and redraws the tab
  applyAlphaTabSettings(false);
  setStatus("Settings reset.");
});

// Follow the device if the user chose "Match device" and they change it while the app is open.
if (window.matchMedia) {
  const watcher = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystemChange = () => { if (settings.mode === "auto") changed("colour"); };
  // addEventListener is the modern way; addListener keeps older Safari working.
  if (watcher.addEventListener) watcher.addEventListener("change", onSystemChange);
  else if (watcher.addListener) watcher.addListener(onSystemChange);
}

// =====================================================================================
//  Starting up
// =====================================================================================
// Open the tab that was open last time; failing that the most recent one; failing that a
// sample or a blank tab, so there is always something open. forceOther skips the remembered one, which is
// what we need after the open tab has been deleted.
async function startup(forceOther) {
  let r = null;
  try {
    if (!forceOther) await tidySample();
    const id = forceOther ? null : S.lastId();
    if (id) r = await S.getTab(id);
    if (!r) { const all = await S.allTabs(); r = all[0] || null; }
    if (!r) {
      // Nothing saved. The sample greets a first visit; once the user has emptied the library
      // themselves they get a blank tab instead. Neither is the user's own work yet.
      if (forceOther) S.setSampleGone();
      r = S.isSampleGone()
        ? { id: S.newId(), kind: "song", title: "My new tab", song: M.newSong("My new tab") }
        : { id: S.newId(), kind: "song", title: "Sample riff", song: M.sampleSong(), sample: true };
      await S.putTab(r, true);
    }
  } catch (e) {
    console.error(e);
    setStatus("This browser would not let the app store tabs (private window?). You can still use it, but nothing is saved.");
    r = { id: "temp", kind: "song", title: "Sample riff", song: M.sampleSong() };
  }
  await loadRecord(r);
}

buildGuide();        // the technique list in the help dialog
buildStringRow();    // placeholder string buttons until a tab is loaded
buildTechRow();
showEntry();
setMode("play");
setStatus("Loading…");
await startup(false);
updateSaveBar();     // changes from an earlier visit may still need a backup

// Register the service worker, which keeps a copy of the app for offline use and makes it
// installable. Browsers only allow this over https or on localhost, so check first and
// avoid a pointless error in the console when the app is opened some other way.
if ("serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Offline mode not available:", e));
}

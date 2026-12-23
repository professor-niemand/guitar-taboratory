// =====================================================================================
//  Guitar Tab - the app. This file connects the buttons on the page to:
//    model.js       (our simple description of a tab, and how to change it)
//    appearance.js  (colours, fonts, button options)
//    store.js       (the library of saved tabs, kept in this browser)
//    alphaTab       (open-source library that draws the tab and plays the sound)
// =====================================================================================

import * as alphaTab from "../vendor/alphatab/alphaTab.min.mjs";
import * as M from "./model.js";
import * as A from "./appearance.js";
import * as S from "./store.js";

const $ = (id) => document.getElementById(id);
const scrollBox = $("scroll");
const setStatus = (t) => { $("status").textContent = t; };

// ---------- State ----------
let settings = A.loadSettings();
let rec = null;               // the library record that is open
let song = null;              // the editable song (null when an opened file is shown)
let mode = "play";            // "play" or "edit"
let cur = { bar: 0, beat: 0 };
let curString = 5;
let curLen = { d: 4, dot: false };
let plusTens = 0;
let lastDigit = { at: 0, key: "", fret: 0 };
let zoom = 1;
let ready = false;
const undoStack = [], redoStack = [];

A.applyToPage(settings);

// ---------- Techniques ----------
// kind "note": applies to the note on the chosen string.  kind "beat": applies to the whole beat.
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
    tip: "Wobble the note by gently shaking your finger.", look: "A wavy line above the note." },
  { code: "pm", label: "Palm mute", kind: "note", group: "Basics",
    tip: "Rest the edge of your picking hand on the strings near the bridge for a short, chunky sound.", look: "“P.M.” above the note." },
  { code: "tt", label: "Tapping", kind: "beat", group: "More",
    tip: "Hit the string on the fret with a finger of your picking hand.", look: "A T above the note." },
  { code: "nh", label: "Harmonic", kind: "note", group: "More",
    tip: "Touch the string lightly above the fret (do not press down) and pick for a bell-like chime.", look: "The number in angle brackets, like <12>, with “N.H.” above." },
  { code: "tp", label: "Tremolo pick", kind: "beat", group: "More",
    tip: "Pick the same note very fast, over and over.", look: "A short slash mark on the note." },
  { code: "x",  label: "Dead note", kind: "note", group: "More",
    tip: "Muffle the string so it makes a click instead of a pitch.", look: "An x in place of the number." },
  { code: "lr", label: "Let ring", kind: "note", group: "More",
    tip: "Let the note keep sounding.", look: "The words “LetRing” above the note." },
  { code: "dive", label: "Dive bomb", kind: "beat", group: "More",
    tip: "Push the whammy bar down so the pitch drops away.", look: "A line sloping down, ending in a number such as -3." },
];

// ---------- alphaTab ----------
async function loadFonts() {
  const fam = A.FONT_FAMILY_NAME[settings.font];
  try {
    await Promise.all([document.fonts.load('16px "' + fam + '"'), document.fonts.load('bold 16px "' + fam + '"')]);
  } catch (e) { /* the page still works with a fallback font */ }
}

function alphaTabJson(printing) {
  const j = A.alphaTabJson(settings, printing);
  j.display.scale = j.display.scale * (printing ? 1 : zoom);
  return j;
}

await loadFonts();

const base = alphaTabJson(false);
const api = new alphaTab.AlphaTabApi($("score"), {
  core: { fontDirectory: "./vendor/alphatab/font/" },
  display: Object.assign({
    layoutMode: alphaTab.LayoutMode.Page,
    staveProfile: alphaTab.StaveProfile.Tab,
  }, base.display),
  player: {
    playerMode: alphaTab.PlayerMode.EnabledAutomatic,
    soundFont: "./vendor/alphatab/soundfont/sonivox.sf2",
    scrollElement: scrollBox,
    enableCursor: true,
    enableAnimatedBeatCursor: true,
    enableElementHighlighting: true,
    enableSeekToClick: true,
  },
});
api.metronomeVolume = 0;
api.countInVolume = 0;
window.__api = api;   // handy for testing in the browser console

let renderTimer = null, savedScroll = null;

function applyAlphaTabSettings(printing) {
  api.settings.fillFromJson(alphaTabJson(printing));
  api.updateSettings();
  savedScroll = scrollBox.scrollTop;
  api.render();
}

// Show the editable song. Everything goes through here.
function showSong() {
  clearTimeout(renderTimer); renderTimer = null;
  savedScroll = scrollBox.scrollTop;
  api.tex(M.toAlphaTex(song));
}
function scheduleShow() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { renderTimer = null; showSong(); }, 90);
}
function flushShow() { if (renderTimer) showSong(); }

api.scoreLoaded.on((score) => {
  const title = score.title && score.title.trim() ? score.title : "Untitled tab";
  $("songTitle").textContent = title;
  document.title = title + " - Guitar Tab";
  fillSections(score.masterBars.length);
  if (rec && rec.kind === "file" && rec.title !== title && score.title) { rec.title = title; S.putTab(rec).catch(() => {}); }
});

api.renderFinished.on(() => {
  if (savedScroll !== null) { scrollBox.scrollTop = savedScroll; savedScroll = null; }
  placeSelection();
});

api.soundFontLoad.on((e) => {
  if (!ready && e.total > 0) setStatus("Loading instrument sounds… " + Math.floor((e.loaded / e.total) * 100) + "%");
});
api.playerReady.on(() => {
  ready = true;
  $("playBtn").disabled = false; $("stopBtn").disabled = false;
  if ($("status").textContent.startsWith("Loading")) setStatus("Ready.");
});
api.midiLoaded.on(() => applySection());
api.playerStateChanged.on((e) => {
  const playing = e.state === alphaTab.synth.PlayerState.Playing;
  $("playBtn").textContent = playing ? "❚❚" : "▶";
  $("playBtn").setAttribute("aria-label", playing ? "Pause" : "Play");
});
api.error.on((e) => {
  console.error(e);
  setStatus("Something went wrong: " + (e && e.message ? e.message : "unknown error") + ". If this was a file, it may be in a format this app cannot read yet.");
});

// ---------- Selecting a beat on the tab ----------
api.beatMouseDown.on((beat) => {
  if (mode !== "edit" || !song) return;
  cur = clampPos({ bar: beat.voice.bar.index, beat: beat.index });
  refreshEditUi(); placeSelection();
});

function clampPos(p) {
  if (!song) return p;
  const bar = Math.max(0, Math.min(song.bars.length - 1, p.bar));
  const beat = Math.max(0, Math.min(song.bars[bar].beats.length - 1, p.beat));
  return { bar, beat };
}

function placeSelection() {
  const sel = $("sel");
  try {
    if (mode !== "edit" || !song || !api.score || !api.renderer || !api.renderer.boundsLookup) { sel.hidden = true; return; }
    const bar = api.score.tracks[0].staves[0].bars[cur.bar];
    const beat = bar && bar.voices[0].beats[cur.beat];
    const bb = beat && api.renderer.boundsLookup.findBeat(beat);
    if (!bb) { sel.hidden = true; return; }
    const r = bb.realBounds, bar2 = bb.barBounds.visualBounds;
    const score = $("score");
    const x = score.offsetLeft + r.x, w = Math.max(r.w, 18);
    const y = score.offsetTop + bar2.y, h = bar2.h;
    Object.assign(sel.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    sel.hidden = false;
    // Keep the selected beat in view (only when it is clearly outside).
    const top = scrollBox.scrollTop, vh = scrollBox.clientHeight;
    if (y < top + 4 || y + h > top + vh - 4) scrollBox.scrollTop = Math.max(0, y - 40);
  } catch (e) { sel.hidden = true; }
}

// ---------- Editing ----------
function pushUndo() {
  undoStack.push(JSON.stringify(song));
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}
function afterEdit() {
  cur = clampPos(cur);
  const bad = M.lengthProblems(song);
  if (bad.length) setStatus("Bar " + bad.slice(0, 4).join(", ") + (bad.length > 4 ? "…" : "") + " does not add up to " + song.ts[0] + "/" + song.ts[1] + ".");
  refreshEditUi(); updateUndoButtons();
  scheduleShow(); scheduleSave();
}
function edit(fn) {
  if (!song) return;
  pushUndo(); fn(song); afterEdit();
}
function undo() {
  if (!song || !undoStack.length) return;
  redoStack.push(JSON.stringify(song)); song = JSON.parse(undoStack.pop()); rec.song = song; afterEdit();
}
function redo() {
  if (!song || !redoStack.length) return;
  undoStack.push(JSON.stringify(song)); song = JSON.parse(redoStack.pop()); rec.song = song; afterEdit();
}
function updateUndoButtons() {
  $("undoBtn").disabled = !song || !undoStack.length;
  $("redoBtn").disabled = !song || !redoStack.length;
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 500);
}
function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  if (rec && song) { rec.song = song; rec.title = song.title; S.putTab(rec).catch((e) => setStatus("Could not save automatically: " + e.message)); }
}
window.addEventListener("pagehide", flushSave);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSave(); });

function move(delta) {
  if (!song) return;
  let { bar, beat } = cur;
  beat += delta;
  if (beat >= song.bars[bar].beats.length) {
    if (bar + 1 >= song.bars.length) { pushUndo(); song.bars.push(M.emptyBar(song)); scheduleShow(); scheduleSave(); updateUndoButtons(); }
    bar++; beat = 0;
  } else if (beat < 0) {
    if (bar === 0) { beat = 0; } else { bar--; beat = song.bars[bar].beats.length - 1; }
  }
  cur = { bar, beat };
  refreshEditUi(); placeSelection();
}

function pressKey(k) {
  if (!song) return;
  if (/^\d$/.test(k)) {
    const now = Date.now();
    let fret = Number(k) + plusTens; plusTens = 0;
    // Two digits typed quickly on the same spot make one number (1 then 2 = 12).
    const sameSpot = lastDigit.key === cur.bar + ":" + cur.beat + ":" + curString;
    if (!fret || fret < 10) {
      if (sameSpot && now - lastDigit.at < 700 && lastDigit.fret >= 1 && lastDigit.fret <= 2 && lastDigit.fret * 10 + fret <= M.MAX_FRET) fret = lastDigit.fret * 10 + fret;
    }
    if (fret > M.MAX_FRET) { setStatus("The highest fret is " + M.MAX_FRET + "."); refreshEditUi(); return; }
    const spot = cur.bar + ":" + cur.beat + ":" + curString;
    // If this replaces a quick first digit, don't add a second undo step.
    if (sameSpot && now - lastDigit.at < 700 && fret >= 10 && undoStack.length) {
      song = JSON.parse(undoStack.pop()); rec.song = song;
    }
    edit((s) => M.setFret(s, cur, curString, fret, curLen));
    lastDigit = { at: now, key: spot, fret };
    return;
  }
  lastDigit = { at: 0, key: "", fret: 0 };
  switch (k) {
    case "back": edit((s) => M.clearNote(s, cur, curString)); break;
    case "rest": edit((s) => M.makeRest(s, cur)); break;
    case "next": move(1); break;
    case "prev": move(-1); break;
    case "plus": plusTens = (plusTens + 10) % 30; refreshEditUi(); break;
    case "power": {
      const test = M.clone(song);
      const msg = M.powerChord(test, cur, curString);
      if (msg) setStatus(msg); else edit((s) => M.powerChord(s, cur, curString));
      break;
    }
  }
}

// ---------- Edit panel UI ----------
const STRING_NAMES = ["e", "B", "G", "D", "A", "E"];
function buildStringRow() {
  const labels = M.stringLabels(song ? song.tuning : "standard");
  $("stringRow").innerHTML = "";
  labels.forEach((lab, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.s = String(i + 1);
    b.textContent = (i + 1) + " " + lab;
    b.setAttribute("aria-label", "String " + (i + 1) + ", " + lab);
    b.setAttribute("aria-pressed", String(i + 1 === curString));
    b.addEventListener("click", () => { curString = i + 1; lastDigit = { at: 0, key: "", fret: 0 }; refreshEditUi(); });
    $("stringRow").append(b);
  });
}

function buildTechRow() {
  const row = $("techRow"); row.innerHTML = "";
  let group = "";
  for (const t of TECH) {
    if (t.group !== group) {
      group = t.group;
      const l = document.createElement("span"); l.className = "hint"; l.textContent = group + ":"; row.append(l);
    }
    const b = document.createElement("button");
    b.type = "button"; b.dataset.code = t.code; b.textContent = t.label;
    b.addEventListener("click", () => pressTech(t));
    row.append(b);
  }
}

function pressTech(t) {
  if (!song) return;
  $("tip").textContent = t.label + ": " + t.tip;
  const beat = M.beatAt(song, cur);
  const ok = t.kind === "beat" ? beat && !beat.rest
                               : beat && beat.notes.some((n) => n.s === curString);
  if (!ok) { setStatus(t.kind === "beat" ? "Put a note on this beat first." : "Type a fret on the chosen string first, then pick a technique."); return; }
  edit((s) => { t.kind === "beat" ? M.toggleBeatFx(s, cur, t.code) : M.toggleNoteFx(s, cur, curString, t.code === "b" ? "b2" : t.code); });
}

function refreshEditUi() {
  if (!song) return;
  const beat = M.beatAt(song, cur) || { notes: [], bfx: [], rest: true };
  const note = beat.notes.find((n) => n.s === curString);
  $("posInfo").textContent = "– bar " + (cur.bar + 1) + ", beat " + (cur.beat + 1) + (note ? ", fret " + (note.fx && note.fx.includes("x") ? "x" : note.f) : "");
  for (const b of $("stringRow").children) {
    b.setAttribute("aria-pressed", String(Number(b.dataset.s) === curString));
    b.classList.toggle("has", beat.notes.some((n) => n.s === Number(b.dataset.s)));
  }
  for (const b of $("lengthRow").querySelectorAll("button[data-d]")) b.setAttribute("aria-pressed", String(Number(b.dataset.d) === curLen.d));
  $("dotBtn").setAttribute("aria-pressed", String(curLen.dot));
  for (const b of $("techRow").querySelectorAll("button")) {
    const t = TECH.find((x) => x.code === b.dataset.code);
    let on = false, label = t.label;
    if (t.kind === "beat") on = (beat.bfx || []).includes(t.code);
    else if (note) {
      if (t.code === "b") { const bend = (note.fx || []).find((k) => k === "b2" || k === "b4"); on = !!bend; if (bend) label = "Bend " + (bend === "b2" ? "½" : "1"); }
      else on = (note.fx || []).includes(t.code);
    }
    b.setAttribute("aria-pressed", String(on));
    b.textContent = label;
  }
  $("plusKey").textContent = plusTens ? "+" + plusTens : "+10";
  $("plusKey").classList.toggle("on", plusTens > 0);
}

// Note length buttons: change the chosen length, and the selected beat too.
for (const b of $("lengthRow").querySelectorAll("button[data-d]")) {
  b.addEventListener("click", () => {
    curLen.d = Number(b.dataset.d);
    applyLengthToBeat();
  });
}
$("dotBtn").addEventListener("click", () => { curLen.dot = !curLen.dot; applyLengthToBeat(); });
function applyLengthToBeat() {
  if (song) {
    const beat = M.beatAt(song, cur);
    if (beat && !beat.rest) edit((s) => { if (!M.setLength(s, cur, curLen.d, curLen.dot)) setStatus("That note is too long for this bar."); });
  }
  refreshEditUi();
}

$("pad").addEventListener("click", (e) => { const b = e.target.closest("button[data-k]"); if (b) pressKey(b.dataset.k); });
$("addBar").addEventListener("click", () => edit((s) => { M.addBarAfter(s, cur.bar); cur = { bar: cur.bar + 1, beat: 0 }; }));
$("dupBar").addEventListener("click", () => edit((s) => { M.duplicateBar(s, cur.bar); cur = { bar: cur.bar + 1, beat: 0 }; }));
$("delBar").addEventListener("click", () => {
  if (!song || song.bars.length < 2) { setStatus("A tab needs at least one bar."); return; }
  confirmBox("Delete bar " + (cur.bar + 1) + "?", "The notes in this bar will be removed. You can undo this with the ↶ button.", () => edit((s) => M.deleteBar(s, cur.bar)));
});
$("insBeat").addEventListener("click", () => edit((s) => { if (!M.insertBeat(s, cur)) setStatus("The bar is now too long."); }));
$("delBeat").addEventListener("click", () => edit((s) => M.deleteBeat(s, cur)));

// ---------- Mode: Edit / Play ----------
function setMode(m) {
  if (m === "edit") {
    if (!song) { openCopyDialog(); return; }
    if (api.playerState === 1) api.pause();
  }
  mode = m;
  document.body.dataset.mode = m;
  $("modeEdit").setAttribute("aria-pressed", String(m === "edit"));
  $("modePlay").setAttribute("aria-pressed", String(m === "play"));
  $("undoBtn").hidden = $("redoBtn").hidden = m !== "edit";
  if (m === "edit") refreshEditUi();
  setTimeout(placeSelection, 50);
}
$("modeEdit").addEventListener("click", () => setMode("edit"));
$("modePlay").addEventListener("click", () => setMode("play"));
$("undoBtn").addEventListener("click", undo);
$("redoBtn").addEventListener("click", redo);

// ---------- Keyboard (computers) ----------
document.addEventListener("keydown", (e) => {
  const tag = (e.target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "select" || tag === "textarea" || document.querySelector("dialog[open]:not(.sheet-live)")) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === " " && tag !== "button") { e.preventDefault(); if (ready) api.playPause(); return; }
  if (mode !== "edit" || !song) return;
  if (/^\d$/.test(e.key)) { e.preventDefault(); pressKey(e.key); }
  else if (e.key === "ArrowRight") { e.preventDefault(); move(1); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); curString = Math.max(1, curString - 1); refreshEditUi(); }
  else if (e.key === "ArrowDown") { e.preventDefault(); curString = Math.min(6, curString + 1); refreshEditUi(); }
  else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); pressKey("back"); }
  else if (e.key.toLowerCase() === "r") pressKey("rest");
});

// ---------- Loading tabs ----------
const TEXT_EXT = /\.(alphatex|atex|txt)$/i;

async function loadRecord(r) {
  flushSave();
  rec = r; S.setLastId(r.id);
  undoStack.length = 0; redoStack.length = 0; cur = { bar: 0, beat: 0 };
  if (r.kind === "song") {
    song = r.song;
    $("copyEditBtn").hidden = true;
    buildStringRow(); buildTechRow(); refreshEditUi(); updateUndoButtons();
    showSong();
  } else {
    song = null;
    if (mode === "edit") setMode("play");
    $("copyEditBtn").hidden = false;
    api.stop();
    if (TEXT_EXT.test(r.name || "")) api.tex(new TextDecoder().decode(r.bytes));
    else api.load(new Uint8Array(r.bytes));
  }
  updateUndoButtons();
  setStatus(r.kind === "song" ? "Opened “" + r.title + "”." : "Opened “" + r.title + "” (view and play only).");
}

async function openFile(file) {
  const name = file.name;
  setStatus("Opening " + name + "…");
  try {
    if (/\.json$/i.test(name)) {
      const n = await S.restoreBackup(await file.text());
      setStatus("Restored " + n + " tab" + (n === 1 ? "" : "s") + " from the backup.");
      await refreshLibrary();
      return;
    }
    const r = { id: S.newId(), kind: "file", title: name.replace(/\.[^.]+$/, ""), name, bytes: await file.arrayBuffer() };
    await S.putTab(r);
    await loadRecord(r);
  } catch (err) {
    console.error(err);
    setStatus("Could not open " + name + ". " + (err && err.message ? err.message : ""));
  }
}

function pickFile() { $("fileInput").click(); }
$("fileInput").addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) openFile(file);
  e.target.value = "";
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) openFile(file);
});

async function newTab() {
  const r = { id: S.newId(), kind: "song", title: "My new tab", song: M.newSong("My new tab") };
  await S.putTab(r);
  await loadRecord(r);
  closeDlg($("libDlg"));
  setMode("edit");
  setStatus("New tab. Pick a string and a note length, then tap a fret number.");
}

// "Edit a copy" of an opened file
let pendingCopy = null;
function openCopyDialog() {
  if (!api.score) return;
  try {
    pendingCopy = M.fromScore(alphaTab, api.score);
  } catch (e) { console.error(e); setStatus("This file could not be copied into the editor."); return; }
  const ul = $("copyLost"); ul.innerHTML = "";
  for (const t of pendingCopy.lost) { const li = document.createElement("li"); li.textContent = t; ul.append(li); }
  $("copyDlg").showModal();
}
$("copyEditBtn").addEventListener("click", openCopyDialog);
$("copyNo").addEventListener("click", () => closeDlg($("copyDlg")));
$("copyGo").addEventListener("click", async () => {
  if (!pendingCopy) return;
  const song2 = pendingCopy.song; song2.title = (song2.title || "Imported tab") + " (copy)";
  const r = { id: S.newId(), kind: "song", title: song2.title, song: song2 };
  await S.putTab(r);
  closeDlg($("copyDlg"));
  await loadRecord(r);
  setMode("edit");
});

// ---------- Dialog helpers ----------
function closeDlg(d) { if (d.open) d.close(); }
for (const d of document.querySelectorAll("dialog.sheet:not(.sheet-live)")) {
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });   // tap outside to close
}
let confirmAction = null;
function confirmBox(title, text, onYes) {
  $("confirmTitle").textContent = title; $("confirmText").textContent = text;
  confirmAction = onYes; $("confirmDlg").showModal();
}
$("confirmYes").addEventListener("click", () => { closeDlg($("confirmDlg")); const f = confirmAction; confirmAction = null; if (f) f(); });
$("confirmNo").addEventListener("click", () => closeDlg($("confirmDlg")));

// ---------- Library ----------
async function refreshLibrary() {
  const list = $("libList"); list.innerHTML = "";
  let tabs = [];
  try { tabs = await S.allTabs(); } catch (e) { list.textContent = "Could not read the library: " + e.message; return; }
  if (!tabs.length) { const li = document.createElement("li"); li.textContent = "Nothing saved yet."; list.append(li); }
  for (const t of tabs) {
    const li = document.createElement("li");
    if (rec && rec.id === t.id) li.className = "current";
    const open = document.createElement("button"); open.type = "button"; open.className = "grow";
    const b = document.createElement("b"); b.textContent = t.title || "Untitled";
    const sm = document.createElement("small");
    sm.textContent = (t.kind === "song" ? "Editable tab" : "Opened file (" + (t.name.split(".").pop() || "?") + ")") + " · " + new Date(t.updated).toLocaleDateString();
    open.append(b, sm);
    open.addEventListener("click", async () => { closeDlg($("libDlg")); await loadRecord(t.id === (rec && rec.id) ? rec : t); });
    const dup = document.createElement("button"); dup.type = "button"; dup.className = "btn"; dup.textContent = "Copy";
    dup.addEventListener("click", async () => {
      const c = M.clone(Object.assign({}, t, { bytes: undefined }));
      if (t.kind === "file") c.bytes = t.bytes.slice(0);
      c.id = S.newId(); c.title = (t.title || "Untitled") + " (copy)";
      if (c.song) c.song.title = c.title;
      await S.putTab(c); refreshLibrary();
    });
    const del = document.createElement("button"); del.type = "button"; del.className = "btn danger"; del.textContent = "Delete";
    del.addEventListener("click", () => {
      $("libDlg").close();
      confirmBox("Delete “" + (t.title || "Untitled") + "”?", "This removes it from this device. If you want to keep it, use “Back up all” or “Save a copy” first.", async () => {
        // Let go of the open tab first, otherwise autosave would write it back after the delete.
        const wasOpen = rec && rec.id === t.id;
        const oldRec = rec, oldSong = song;
        if (wasOpen) { clearTimeout(saveTimer); saveTimer = null; rec = null; song = null; }
        try {
          await S.deleteTab(t.id);
        } catch (e) {
          if (wasOpen) { rec = oldRec; song = oldSong; scheduleSave(); }
          setStatus("Could not delete the tab: " + e.message);
          return;
        }
        if (wasOpen) await startup(true);
        await refreshLibrary(); $("libDlg").showModal();
      });
    });
    li.append(open, dup, del);
    list.append(li);
  }
}
$("libBtn").addEventListener("click", async () => { flushSave(); await refreshLibrary(); $("libDlg").showModal(); });
$("libClose").addEventListener("click", () => closeDlg($("libDlg")));
$("newTab").addEventListener("click", newTab);
$("libOpen").addEventListener("click", pickFile);
$("backupAll").addEventListener("click", async () => {
  flushSave();
  try {
    const text = await S.makeBackup();
    downloadBlob(new Blob([text], { type: "application/json" }), "Guitar Tab backup " + new Date().toISOString().slice(0, 10) + ".json");
    setStatus("Backup saved to your Downloads folder. To restore it, use Open file… and pick that file.");
  } catch (e) { setStatus("Could not make a backup: " + e.message); }
});

// ---------- Song details ----------
$("songBtn").addEventListener("click", openSongDialog);
$("songTitle").addEventListener("click", () => { if (song) openSongDialog(); else setStatus("This is an opened file. Tap “Edit a copy” to change its details."); });
// The usual time signatures, plus the song's own one if it is not among them (e.g. 11/8 from an opened file).
function fillTimeSignatures(own) {
  const list = M.TS_CHOICES.slice();
  if (M.validTimeSignature(own) && !list.some((c) => c[0] === own[0] && c[1] === own[1])) list.push(own);
  $("fTs").innerHTML = "";
  for (const [n, d] of list) { const o = document.createElement("option"); o.value = n + "/" + d; o.textContent = n + "/" + d; $("fTs").append(o); }
}
for (const k of Object.keys(M.TUNINGS)) { const o = document.createElement("option"); o.value = k; o.textContent = M.TUNINGS[k].name; $("fTuning").append(o); }
function openSongDialog() {
  if (!song) return;
  $("fTitle").value = song.title; $("fArtist").value = song.artist || ""; $("fTempo").value = song.tempo;
  fillTimeSignatures(song.ts);
  $("fTs").value = song.ts[0] + "/" + song.ts[1]; $("fTuning").value = song.tuning;
  $("songDlg").showModal();
}
$("songOk").addEventListener("click", () => {
  const title = $("fTitle").value.trim() || "My new tab";
  const tempo = Math.max(20, Math.min(300, Number($("fTempo").value) || 100));
  const ts = $("fTs").value.split("/").map(Number);
  const tuning = $("fTuning").value;
  closeDlg($("songDlg"));
  edit((s) => {
    s.title = title; s.artist = $("fArtist").value.trim(); s.tempo = tempo; s.tuning = tuning;
    if (M.validTimeSignature(ts) && (ts[0] !== s.ts[0] || ts[1] !== s.ts[1])) M.changeTimeSignature(s, ts);
  });
  buildStringRow(); refreshEditUi();
});

// ---------- Saving / exporting ----------
function safeName(title) {
  const cleaned = (title || "tab").replace(/[^\p{L}\p{N} ._-]/gu, "").trim();
  return cleaned || "tab";
}
function downloadBlob(blob, fileName) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob); link.download = fileName;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 15000);
}
function makeFile(format) {
  if (!api.score) throw new Error("Nothing to save yet.");
  const base = safeName(api.score.title);
  if (format === "gp") {
    const bytes = new alphaTab.exporter.Gp7Exporter().export(api.score, api.settings);
    return { name: base + ".gp", blob: new Blob([bytes], { type: "application/octet-stream" }) };
  }
  if (format === "tex") {
    const text = new alphaTab.exporter.AlphaTexExporter().exportToString(api.score, api.settings);
    return { name: base + ".alphatex", blob: new Blob([text], { type: "text/plain" }) };
  }
  throw new Error("Unknown format");
}

$("saveBtn").addEventListener("click", () => {
  flushShow();
  $("shareGo").hidden = !(navigator.share && navigator.canShare);
  $("saveDlg").showModal();
});
$("saveClose").addEventListener("click", () => closeDlg($("saveDlg")));
$("saveGo").addEventListener("click", async () => {
  flushShow();
  closeDlg($("saveDlg"));
  const done = [];
  try {
    if ($("fmtGp").checked) { const f = makeFile("gp"); downloadBlob(f.blob, f.name); done.push(".gp"); await wait(300); }
    if ($("fmtTex").checked) { const f = makeFile("tex"); downloadBlob(f.blob, f.name); done.push(".alphatex"); await wait(300); }
    if ($("fmtMid").checked) { api.downloadMidi(); done.push(".mid"); await wait(300); }
    if ($("fmtPdf").checked) { await printPdf(); done.push("PDF (print window)"); }
    setStatus(done.length ? "Saved: " + done.join(", ") + ". Look in your Downloads folder." : "Nothing was ticked.");
  } catch (err) {
    console.error(err); setStatus("Could not save: " + (err && err.message ? err.message : err));
  }
});
$("shareGo").addEventListener("click", async () => {
  flushShow();
  try {
    const files = [];
    if ($("fmtGp").checked) { const f = makeFile("gp"); files.push(new File([f.blob], f.name)); }
    if ($("fmtTex").checked) { const f = makeFile("tex"); files.push(new File([f.blob], f.name)); }
    if (!files.length) { setStatus("Tick Guitar Pro or Text to share a file."); return; }
    if (!navigator.canShare({ files })) { setStatus("Sharing files is not supported here. Use Save instead."); return; }
    await navigator.share({ files, title: api.score.title || "Guitar tab" });
  } catch (err) { if (err && err.name !== "AbortError") setStatus("Could not share: " + err.message); }
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Print / PDF ----------
// The tab is redrawn in black on white, at a page-like width, then the browser's print window opens.
let printing = false;
export async function preparePrint() {
  printing = true;
  document.body.classList.add("printing");
  api.stop();
  api.settings.fillFromJson(alphaTabJson(true));
  api.updateSettings();
  await new Promise((resolve) => {
    let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
    api.postRenderFinished.on(fin);
    api.render();
    setTimeout(fin, 6000);
  });
  await wait(100);
}
export function finishPrint() {
  if (!printing) return;
  printing = false;
  document.body.classList.remove("printing");
  applyAlphaTabSettings(false);
  placeSelection();
}
async function printPdf() {
  await preparePrint();
  window.print();
  setTimeout(finishPrint, 1500);   // some browsers do not tell us when printing ends
}
window.addEventListener("afterprint", finishPrint);
window.__preparePrint = preparePrint; window.__finishPrint = finishPrint;

// ---------- Playback controls ----------
$("playBtn").addEventListener("click", () => { if (ready) api.playPause(); });
$("stopBtn").addEventListener("click", () => api.stop());
$("speed").addEventListener("input", (e) => setSpeed(Number(e.target.value)));
function setSpeed(pct) {
  pct = Math.max(25, Math.min(150, Math.round(pct)));
  api.playbackSpeed = pct / 100;
  $("speed").value = String(pct); $("speedOut").textContent = pct + "%";
}
$("zoom").addEventListener("input", (e) => {
  zoom = Number(e.target.value) / 100; $("zoomOut").textContent = e.target.value + "%";
  clearTimeout(zoomTimer); zoomTimer = setTimeout(() => applyAlphaTabSettings(false), 150);
});
let zoomTimer = null;
$("metronome").addEventListener("change", (e) => { api.metronomeVolume = e.target.checked ? 1 : 0; });
$("countIn").addEventListener("change", (e) => { api.countInVolume = e.target.checked ? 1 : 0; });
$("loop").addEventListener("change", (e) => { api.isLooping = e.target.checked; });

// Loop only some bars
function fillSections(n) {
  for (const id of ["secFrom", "secTo"]) {
    const sel = $(id); const old = Number(sel.value) || (id === "secFrom" ? 1 : n);
    sel.innerHTML = "";
    for (let i = 1; i <= n; i++) { const o = document.createElement("option"); o.value = String(i); o.textContent = String(i); sel.append(o); }
    sel.value = String(Math.min(old, n));
  }
}
function applySection() {
  try {
    if (!api.score) return;
    if (!$("sectionOn").checked) { api.playbackRange = null; return; }
    let a = Number($("secFrom").value) || 1, b = Number($("secTo").value) || a;
    if (b < a) [a, b] = [b, a];
    const mbs = api.score.masterBars;
    const from = mbs[Math.min(a, mbs.length) - 1], to = mbs[Math.min(b, mbs.length) - 1];
    api.playbackRange = { startTick: from.start, endTick: to.start + to.calculateDuration() };
    $("loop").checked = true; api.isLooping = true;
  } catch (e) { console.error(e); }
}
for (const id of ["sectionOn", "secFrom", "secTo"]) $(id).addEventListener("change", applySection);

// Speed trainer: every time the loop starts again, play a little faster.
let lastTick = 0;
api.playerPositionChanged.on((e) => {
  if ($("trainer").checked && api.isLooping && e.currentTick + 200 < lastTick) {
    const step = Math.max(1, Number($("trStep").value) || 5);
    const now = Math.round(api.playbackSpeed * 100);
    if (now < 100) { setSpeed(Math.min(100, now + step)); setStatus("Speed trainer: now " + $("speed").value + "%"); }
  }
  lastTick = e.currentTick;
});
$("trainer").addEventListener("change", (e) => {
  if (e.target.checked) {
    setSpeed(Number($("trStart").value) || 60);
    if (!$("loop").checked) { $("loop").checked = true; api.isLooping = true; }
    setStatus("Speed trainer on: starts at " + $("speed").value + "% and gets faster every loop.");
  }
});

// ---------- Help ----------
function buildGuide() {
  const dl = $("techGuide"); dl.innerHTML = "";
  for (const t of TECH) {
    const dt = document.createElement("dt"); dt.textContent = t.label;
    const dd = document.createElement("dd"); dd.textContent = t.tip + " In the tab: " + t.look;
    dl.append(dt, dd);
  }
  const dt = document.createElement("dt"); dt.textContent = "Power chord";
  const dd = document.createElement("dd"); dd.textContent = "Type the root note on one of the three thickest strings, then press Power. The app adds the fifth and the octave on the next two strings.";
  dl.append(dt, dd);
}
$("helpBtn").addEventListener("click", () => $("helpDlg").showModal());
$("helpClose").addEventListener("click", () => closeDlg($("helpDlg")));

// ---------- Settings sheet ----------
let setTab = "colours";
function buildSettings() {
  const seg = (id, map, key, labelOf, onChange) => {
    const el = $(id); el.innerHTML = "";
    for (const k of Object.keys(map)) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = labelOf(map[k], k);
      b.setAttribute("aria-pressed", String(settings[key] === k));
      b.addEventListener("click", () => { settings[key] = k; changed(onChange); });
      el.append(b);
    }
  };
  seg("fontSeg", A.FONTS, "font", (v) => v.label, "font");
  seg("textSeg", A.TEXT_SIZES, "text", (v) => v[0]);
  seg("fretSeg", A.FRET_SIZES, "fret", (v) => v[0], "tab");
  seg("tabSeg", A.TAB_SIZES, "tab", (v) => v[0], "tab");
  seg("sizeSeg", A.BTN_SIZES, "btnSize", (v) => v[0]);
  seg("styleSeg", A.BTN_STYLES, "btnStyle", (v) => v);
  seg("cornerSeg", A.CORNERS, "corners", (v) => v[0]);
  seg("padSeg", A.PAD_POS, "pad", (v) => v);
  $("fretBold").checked = settings.fretBold;
  for (const b of document.querySelectorAll("[data-theme]")) b.setAttribute("aria-pressed", String(settings.mode === b.dataset.theme));
  buildSwatches();
}

function buildSwatches() {
  const m = A.effectiveMode(settings);
  const c = A.colours(settings, m);
  $("colourFor").textContent = "You are changing the colours for " + (m === "dark" ? "Dark" : "Light") + " mode.";
  const box = $("swatches"); box.innerHTML = "";
  for (const [key, label] of A.COLOUR_KEYS) {
    const lab = document.createElement("label"); lab.className = "swatch";
    const inp = document.createElement("input"); inp.type = "color"; inp.value = c[key]; inp.setAttribute("aria-label", label + " colour");
    inp.addEventListener("input", () => { settings.colours[m][key] = inp.value.toUpperCase(); changed("colour", true); });
    const sp = document.createElement("span"); sp.textContent = label;
    lab.append(inp, sp); box.append(lab);
  }
  showContrast();
}

function showContrast() {
  const m = A.effectiveMode(settings);
  const issues = A.contrastIssues(A.colours(settings, m));
  const w = $("contrastWarn");
  if (!issues.length) { w.hidden = true; return; }
  w.hidden = false; w.innerHTML = "";
  const h = document.createElement("p"); h.innerHTML = "<b>⚠ Some colours may be hard to see.</b>"; w.append(h);
  for (const i of issues) { const p = document.createElement("p"); p.textContent = i.text; w.append(p); }
  const fix = document.createElement("button"); fix.type = "button"; fix.className = "btn"; fix.textContent = "Fix these colours";
  fix.addEventListener("click", () => {
    for (const i of issues) for (const k of i.keys) delete settings.colours[m][k];
    changed("colour");
    buildSwatches();
  });
  w.append(fix);
}

let aTimer = null;
function changed(what, keepSwatches) {
  A.saveSettings(settings);
  A.applyToPage(settings);
  if (what === "font") loadFonts().then(() => applyAlphaTabSettings(false));
  else if (what === "tab" || what === "colour" || what === "font") { clearTimeout(aTimer); aTimer = setTimeout(() => applyAlphaTabSettings(false), 120); }
  if (!keepSwatches) buildSettings(); else showContrast();
  setTimeout(placeSelection, 200);
}

for (const b of document.querySelectorAll("[data-theme]")) {
  b.addEventListener("click", () => { settings.mode = b.dataset.theme; changed("colour"); });
}
$("fretBold").addEventListener("change", (e) => { settings.fretBold = e.target.checked; changed("tab"); });
for (const b of document.querySelectorAll("[data-tab]")) {
  b.addEventListener("click", () => {
    setTab = b.dataset.tab;
    for (const x of document.querySelectorAll("[data-tab]")) x.setAttribute("aria-pressed", String(x === b));
    for (const p of document.querySelectorAll("[data-pane]")) p.hidden = p.dataset.pane !== setTab;
  });
}
$("settingsBtn").addEventListener("click", () => { buildSettings(); $("setDlg").show(); });   // show() = not blocking
$("setClose").addEventListener("click", () => closeDlg($("setDlg")));
let resetArmed = null;
$("resetAll").addEventListener("click", () => {
  if (!resetArmed) {
    $("resetAll").textContent = "Tap again to reset everything";
    resetArmed = setTimeout(() => { resetArmed = null; $("resetAll").textContent = "Reset all settings"; }, 4000);
    return;
  }
  clearTimeout(resetArmed); resetArmed = null; $("resetAll").textContent = "Reset all settings";
  settings = A.defaults(); changed("font"); applyAlphaTabSettings(false);
});

// ---------- Start ----------
async function startup(forceOther) {
  let r = null;
  try {
    const id = forceOther ? null : S.lastId();
    if (id) r = await S.getTab(id);
    if (!r) { const all = await S.allTabs(); r = all[0] || null; }
    if (!r) {
      r = { id: S.newId(), kind: "song", title: "Sample riff", song: M.sampleSong() };
      await S.putTab(r);
    }
  } catch (e) {
    console.error(e);
    setStatus("This browser would not let the app store tabs (private window?). You can still use it, but nothing is saved.");
    r = { id: "temp", kind: "song", title: "Sample riff", song: M.sampleSong() };
  }
  await loadRecord(r);
}

buildGuide();
buildStringRow(); buildTechRow();
setMode("play");
setStatus("Loading…");
await startup(false);

// Make it installable and usable offline.
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Offline mode not available:", e));
}

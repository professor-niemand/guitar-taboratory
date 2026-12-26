// =====================================================================================
//  model.js - what a tab IS, and the rules for changing it.
//
//  alphaTab is excellent at drawing music and playing it, but it has no editor, so this
//  file holds the app's own description of a tab as plain data:
//
//      song
//        .title .artist .tempo .ts .tuning
//        .sound             a key of SOUNDS; missing means steel
//        .bars[]            one per bar of music
//          .beats[]         one per moment in time within the bar
//            .d             note length: 1 whole, 2 half, 4 quarter, 8, 16, 32
//            .dot           true for a dotted note (half as long again)
//            .rest          true for silence
//            .notes[]       the notes sounding together at this moment (a chord)
//              .s           string, 1 = thinnest (high e) to 6 = thickest (low E)
//              .f           fret number
//              .fx[]        techniques on this note, e.g. ["pm", "v"]
//            .bfx[]         techniques on the whole beat, e.g. ["tp"]
//
//  Plain data like this is easy to copy (which is how undo works), easy to store, and
//  easy to test without a browser. The app turns it into alphaTex - alphaTab's text
//  format - whenever the music needs drawing.
//
//  Time is counted in "ticks", where a whole note is 128. That makes every note length
//  a whole number, so bars always add up exactly with no rounding drift.
// =====================================================================================

// Guitars run out of neck. 24 covers everything short of a few unusual instruments.
export const MAX_FRET = 24;

// ---------- Tunings ----------
// Each tuning lists the open-string pitches as MIDI note numbers, thinnest string first.
// MIDI numbering: 60 is middle C, and every step of 1 is one fret.
export const TUNINGS = {
  standard: { name: "Standard (E A D G B e)", midi: [64, 59, 55, 50, 45, 40] },
  dropD:    { name: "Drop D (D A D G B e)",   midi: [64, 59, 55, 50, 45, 38] },
  halfDown: { name: "Half step down (Eb)",    midi: [63, 58, 54, 49, 44, 39] },
  fullDown: { name: "Full step down (D)",     midi: [62, 57, 53, 48, 43, 38] },
  dropC:    { name: "Drop C (C G C F A D)",   midi: [62, 57, 53, 48, 43, 36] },
  dadgad:   { name: "DADGAD",                 midi: [62, 57, 55, 50, 45, 38] },
  openG:    { name: "Open G (D G D G B D)",   midi: [62, 59, 55, 50, 43, 38] },
  openD:    { name: "Open D (D A D F# A D)",  midi: [62, 57, 54, 50, 45, 38] },
};

// ---------- Guitar sounds ----------
// The guitars in the bundled sound file. `program` is their General MIDI number, the same
// numbering Guitar Pro and MIDI files use.
export const SOUNDS = {
  nylon:      { name: "Nylon",          program: 24 },
  steel:      { name: "Steel",          program: 25 },
  jazz:       { name: "Jazz",           program: 26 },
  clean:      { name: "Clean electric", program: 27 },
  muted:      { name: "Muted electric", program: 28 },
  overdrive:  { name: "Overdrive",      program: 29 },
  distortion: { name: "Distortion",     program: 30 },
};

// Is this one of our sounds? Backups can hold anything, so nothing is taken on trust.
export function isSound(key) { return typeof key === "string" && Object.hasOwn(SOUNDS, key); }

// The sound of one of our own songs. Songs from before sounds existed have none: steel.
export function songSound(song) { return isSound(song.sound) ? song.sound : "steel"; }

// The twelve notes, in the spelling alphaTex expects.
const NOTE_NAMES = ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"];

// MIDI number to a name alphaTex understands, e.g. 40 -> "e2".
// The remainder after dividing by 12 picks the note; the whole part gives the octave,
// and MIDI octaves start at -1, hence the subtraction.
export function midiToName(m) { return NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1); }

// Names used on the string buttons. Flats rather than sharps, because tunings are
// normally written that way, and the thinnest string is lower case by convention.
const LETTERS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
export function stringLabels(tuningKey) {
  const t = TUNINGS[tuningKey] || TUNINGS.standard;
  return t.midi.map((m, i) => {
    const n = LETTERS[m % 12];
    return i === 0 ? n.toLowerCase() : n;
  });
}

// ---------- Time ----------
// The time signatures offered in Song details.
export const TS_CHOICES = [[4, 4], [3, 4], [2, 4], [6, 8], [5, 4], [12, 8], [7, 8], [9, 8], [6, 4], [7, 4]];

// A usable time signature: two whole numbers above zero, the second one 1, 2, 4, 8, 16...
export function validTimeSignature(ts) {
  return Array.isArray(ts) && ts.length === 2 && ts.every((n) => Number.isInteger(n) && n > 0) && (ts[1] & (ts[1] - 1)) === 0;
}

// The note lengths the editor can write, longest first. The order matters: restsFor
// below relies on it to fill a gap with as few rests as possible.
export const LENGTHS = [1, 2, 4, 8, 16, 32];

// How long one beat lasts, in ticks. A dot adds half as much again.
export function beatTicks(b) { const t = 128 / b.d; return b.dot ? t * 1.5 : t; }

// How long a bar currently is, in ticks.
export function barTicks(bar) { return bar.beats.reduce((n, b) => n + beatTicks(b), 0); }

// How long a bar SHOULD be. In 3/4 that is three quarter notes: 3 x (128/4) = 96 ticks.
export function capacity(song) { return song.ts[0] * (128 / song.ts[1]); }

// Fill a gap with rests, starting `offset` ticks into the bar.
//
// Rests are not simply packed longest-first: a rest should line up with the beat it
// starts on, or the music becomes hard to read. So at each step this picks the longest
// rest that both fits in the gap AND starts on a boundary of its own length. After a
// quarter note in 4/4 that gives a quarter rest then a half rest - what a musician
// would write - rather than a half rest straddling the middle of the bar.
function restsFor(ticks, offset) {
  const out = [];
  let pos = offset || 0;
  while (ticks > 0) {
    let chosen = 0;
    for (const d of LENGTHS) {          // LENGTHS runs longest first
      const t = 128 / d;
      if (t <= ticks && pos % t === 0) { chosen = t; break; }
    }
    if (!chosen) chosen = 128 / 32;     // nothing lined up: fall back to the shortest rest
    out.push({ d: 128 / chosen, dot: false, rest: true, notes: [], bfx: [] });
    pos += chosen;
    ticks -= chosen;
  }
  return out;
}

// Keep a bar exactly the right length. This runs after any change that could alter the
// timing, which is what guarantees the tab always stays readable music.
// Returns false if the bar is still too long, which the app reports to the user.
export function normalizeBar(song, bar) {
  const cap = capacity(song);

  // A note longer than the whole bar cannot fit at all (a whole note in a 3/4 bar, say),
  // so shorten it to the longest length that does fit.
  for (const b of bar.beats) {
    if (beatTicks(b) > cap) {
      b.dot = false;
      b.d = LENGTHS.find((d) => 128 / d <= cap) || 32;
    }
  }

  // Too long: drop rests from the end. Notes are never thrown away, only silence.
  let total = barTicks(bar);
  while (total > cap && bar.beats.length > 1 && bar.beats[bar.beats.length - 1].rest) {
    total -= beatTicks(bar.beats.pop());
  }

  // Too short: pad the remainder with rests.
  if (total < cap) bar.beats.push(...restsFor(cap - total, total));

  return barTicks(bar) === cap;
}

// A bar of silence, the right length for this song's time signature.
export function emptyBar(song) {
  const bar = { beats: [] };
  normalizeBar(song, bar);
  return bar;
}

// A brand new, empty tab: two bars, so there is somewhere to go after the first.
export function newSong(title) {
  const song = {
    v: 1,                 // version of this data shape, in case the format ever changes
    title: title || "My new tab",
    artist: "",
    tempo: 100,           // beats per minute
    ts: [4, 4],           // time signature
    tuning: "standard",
    bars: [],
  };
  song.bars.push(emptyBar(song), emptyBar(song));
  return song;
}

// The song shown on a first visit, so the app is never an empty page. It uses every
// technique the editor offers, plus power chords, as an example of each.
export function sampleSong() {
  const s = newSong("Sample riff");
  // Two small helpers to keep the bars below readable. n is string, fret, techniques.
  const mk = (d, notes, bfx) => ({ d, dot: false, rest: false, notes, bfx: bfx || [] });
  const n = (st, f, fx) => ({ s: st, f, fx: fx || [] });
  const chug = () => mk(8, [n(6, 0, ["pm"])]);
  const click = () => mk(8, [n(6, 0, ["x"]), n(5, 0, ["x"])]);
  s.bars = [
    // Palm mute
    { beats: [chug(), chug(), mk(8, [n(6, 3)]), chug(), chug(), mk(8, [n(6, 5)]), chug(), chug()] },
    // Power chords
    { beats: [mk(2, [n(6, 3), n(5, 5), n(4, 5)]), mk(2, [n(6, 5), n(5, 7), n(4, 7)])] },
    // Hammer-ons, a slide and vibrato
    { beats: [mk(8, [n(5, 5, ["h"])]), mk(8, [n(5, 7)]), mk(8, [n(4, 5, ["h"])]), mk(8, [n(4, 7)]),
              mk(4, [n(3, 7, ["sl"])]), mk(4, [n(3, 9, ["v"])])] },
    // Dead notes
    { beats: [click(), click(), mk(8, [n(6, 3)]), click(), click(), mk(8, [n(6, 5)]), mk(4, [n(6, 0)])] },
    // Bends: a full step, then a half step
    { beats: [mk(4, [n(3, 7, ["b4"])]), mk(4, [n(3, 8, ["b2"])]), mk(2, [n(2, 8, ["v"])])] },
    // Tapping, with pull-offs
    { beats: [mk(8, [n(2, 12, ["h"])], ["tt"]), mk(8, [n(2, 8, ["h"])]), mk(8, [n(2, 5)]),
              mk(8, [n(2, 12, ["h"])], ["tt"]), mk(8, [n(2, 8, ["h"])]), mk(8, [n(2, 5)]), mk(4, [n(3, 9)])] },
    // Tremolo picking, then harmonics
    { beats: [mk(2, [n(1, 12)], ["tp"]), mk(4, [n(3, 12, ["nh"])]), mk(4, [n(2, 12, ["nh"])])] },
    // Let ring, then a dive bomb
    { beats: [mk(8, [n(6, 0, ["lr"])]), mk(8, [n(4, 2, ["lr"])]), mk(8, [n(3, 0, ["lr"])]), mk(8, [n(2, 0, ["lr"])]),
              mk(2, [n(6, 0)], ["dive"])] },
  ];
  s.subtitle = "Press Play, or tap Edit to change it";
  return s;
}

// Is this library record the sample exactly as the app made it? Records from before
// 26 December 2026 have no mark, so those are recognised by a checksum of the old sample.
export function isUntouchedSample(rec) {
  if (rec.kind !== "song") return false;
  if (rec.sample) return rec.sample === true;
  if (rec.title !== "Sample riff") return false;
  let sum = 0x811c9dc5;
  for (const c of JSON.stringify(rec.song)) sum = Math.imul(sum ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return sum === 3973992121;
}

// =====================================================================================
//  Turning the song into alphaTex
//
//  alphaTex is alphaTab's text format. A note is written fret.string, a beat's length
//  follows a dot, techniques go in braces, and a bar ends with a vertical bar. So
//  "(3.6 5.5).4 { d }" is a two-note chord lasting a dotted quarter note.
// =====================================================================================

// Our technique codes mapped to alphaTex's. Anything missing is simply not written.
const NOTE_FX = { h: "h", sl: "sl", v: "v", pm: "pm", nh: "nh", lr: "lr" };
const BEAT_FX = { tp: "tp 1", tt: "tt", dive: "tb (0 -12)" };   // tb is the whammy bar, -12 is a full dive

// One note, e.g. "5.3{ pm v }".
function noteTex(n) {
  const fx = [];
  for (const k of n.fx || []) {
    if (NOTE_FX[k]) fx.push(NOTE_FX[k]);
    // Bends are written as a list of points. (0 2) means "from here, rise a half step".
    else if (k === "b2") fx.push("b (0 2)");
    else if (k === "b4") fx.push("b (0 4)");
  }
  const dead = (n.fx || []).includes("x");   // a dead note shows an x instead of a number
  return (dead ? "x" : String(n.f)) + "." + n.s + (fx.length ? "{ " + fx.join(" ") + " }" : "");
}

// One beat: either a rest or a group of notes, then its length, then any beat techniques.
function beatTex(b) {
  const fx = [];
  if (b.dot) fx.push("d");                                   // "d" is alphaTex for dotted
  for (const k of b.bfx || []) if (BEAT_FX[k]) fx.push(BEAT_FX[k]);
  const tail = fx.length ? " { " + fx.join(" ") + " }" : "";

  if (b.rest || !b.notes.length) return "r." + b.d + tail;   // r is a rest

  // Sorted thinnest-string-first purely so the generated text is tidy and predictable,
  // which makes it far easier to read while testing.
  const notes = b.notes.slice().sort((a, c) => a.s - c.s).map(noteTex).join(" ");
  return "(" + notes + ")." + b.d + tail;
}

// Titles go inside quotes in alphaTex, so quotes, backslashes and line breaks in a user's
// title would break the text. Replacing them with spaces is enough and keeps it readable.
const esc = (t) => String(t || "").replace(/[\\"\r\n]/g, " ");

// The whole song as alphaTex: a header of settings, a full stop on its own, then the music.
export function toAlphaTex(song) {
  const t = TUNINGS[song.tuning] || TUNINGS.standard;
  const head = [
    '\\title "' + esc(song.title) + '"',
    song.subtitle ? '\\subtitle "' + esc(song.subtitle) + '"' : "",
    song.artist ? '\\artist "' + esc(song.artist) + '"' : "",
    "\\tempo " + Math.max(20, Math.min(300, Math.round(song.tempo || 100))),
    "\\tuning (" + t.midi.map(midiToName).join(" ") + ")",
    "\\ts (" + song.ts[0] + " " + song.ts[1] + ")",
    "\\instrument " + SOUNDS[songSound(song)].program,
  ].filter(Boolean);                       // drop the empty strings for missing fields

  const bars = song.bars.map((bar) => bar.beats.map(beatTex).join(" ")).join(" |\n");
  return head.join("\n") + "\n.\n" + bars + " |\n";
}

// =====================================================================================
//  Changing the song
//  Every function here edits the song it is given. The app wraps them so that undo is
//  recorded and the screen is refreshed afterwards.
// =====================================================================================

// A deep copy, via text. Slower than copying by hand but impossible to get wrong, and the
// data here is small enough that the difference never shows.
export function clone(o) { return JSON.parse(JSON.stringify(o)); }

// The beat at a position, or undefined if that position no longer exists.
export function beatAt(song, pos) { const bar = song.bars[pos.bar]; return bar && bar.beats[pos.beat]; }

// Put a fret number on a string. `length` is the note length the user has chosen; it is
// only used when the beat was silent, so typing over an existing note keeps its timing.
export function setFret(song, pos, string, fret, length) {
  const bar = song.bars[pos.bar];
  const b = bar && bar.beats[pos.beat];
  if (!b) return;

  const wasRest = b.rest || !b.notes.length;
  if (wasRest && length) { b.d = length.d; b.dot = !!length.dot; }
  b.rest = false;

  const existing = b.notes.find((n) => n.s === string);
  if (existing) {
    existing.f = fret;
    // Typing a number over a dead note means the user wants a real note again.
    if ((existing.fx || []).includes("x")) existing.fx = existing.fx.filter((k) => k !== "x");
  } else {
    b.notes.push({ s: string, f: fret, fx: [] });
  }

  // The beat may have changed length, so put the bar back in order.
  if (wasRest && length) normalizeBar(song, bar);
}

// Remove the note on one string. A beat with nothing left becomes a rest.
export function clearNote(song, pos, string) {
  const b = beatAt(song, pos);
  if (!b) return;
  b.notes = b.notes.filter((n) => n.s !== string);
  if (!b.notes.length) { b.rest = true; b.bfx = []; }
}

// Make the whole beat silent.
export function makeRest(song, pos) {
  const b = beatAt(song, pos);
  if (!b) return;
  b.notes = []; b.rest = true; b.bfx = [];
}

// Change how long a beat lasts. The bar is re-balanced with rests afterwards.
// Returns false if the bar could not be made to fit.
export function setLength(song, pos, d, dot) {
  const bar = song.bars[pos.bar];
  const b = bar && bar.beats[pos.beat];
  if (!b) return true;
  b.d = d;
  b.dot = !!dot;
  return normalizeBar(song, bar);
}

// Switch a technique on or off for one note. Returns false if there is no note there.
export function toggleNoteFx(song, pos, string, code) {
  const b = beatAt(song, pos);
  if (!b) return false;
  const n = b.notes.find((x) => x.s === string);
  if (!n) return false;
  n.fx = n.fx || [];

  // Bends are a special case: one button cycles off -> half step -> full step -> off,
  // because those are the two sizes that cover almost all guitar music.
  const bends = ["b2", "b4"];
  if (bends.includes(code)) {
    const current = n.fx.find((k) => bends.includes(k));
    n.fx = n.fx.filter((k) => !bends.includes(k));
    if (!current) n.fx.push("b2");
    else if (current === "b2") n.fx.push("b4");
    return true;
  }

  // Everything else is a simple on/off.
  const i = n.fx.indexOf(code);
  if (i >= 0) n.fx.splice(i, 1);
  else n.fx.push(code);
  return true;
}

// Switch a technique on or off for a whole beat. Returns false on a rest.
export function toggleBeatFx(song, pos, code) {
  const b = beatAt(song, pos);
  if (!b || b.rest) return false;
  b.bfx = b.bfx || [];
  const i = b.bfx.indexOf(code);
  if (i >= 0) b.bfx.splice(i, 1);
  else b.bfx.push(code);
  return true;
}

// Build a power chord from the note already on `string`: the root, the fifth one string
// up, and the octave one string above that.
//
// It works through pitches rather than fixed fret shapes, so it is still correct in Drop D,
// DADGAD and the rest, where the usual "two frets up" shape would be wrong.
// Returns "" on success, or a sentence explaining why not.
export function powerChord(song, pos, string) {
  const b = beatAt(song, pos);
  if (!b) return "Pick a spot first.";

  const root = b.notes.find((n) => n.s === string);
  if (!root) return "Type the root fret on this string first, then press Power chord.";

  // Two strings above the root are needed, so the root must be on string 4, 5 or 6.
  if (string < 3) return "Power chords need one of the three thickest strings. Pick string 4, 5 or 6.";

  const open = (TUNINGS[song.tuning] || TUNINGS.standard).midi;   // open-string pitches
  const pitch = open[string - 1] + root.f;                        // the pitch of the root note
  // A fifth is 7 semitones up, an octave is 12. Subtracting the open pitch of the string
  // we are putting them on turns a pitch back into a fret number.
  const five = pitch + 7 - open[string - 2];
  const oct = pitch + 12 - open[string - 3];

  if (five < 0 || five > MAX_FRET || oct < 0 || oct > MAX_FRET) {
    return "That power chord would go past the end of the neck.";
  }

  setFret(song, pos, string - 1, five);
  setFret(song, pos, string - 2, oct);
  return "";
}

// ---------- Bars and beats ----------
export function addBarAfter(song, i) { song.bars.splice(i + 1, 0, emptyBar(song)); }
export function duplicateBar(song, i) { song.bars.splice(i + 1, 0, clone(song.bars[i])); }
export function deleteBar(song, i) { if (song.bars.length > 1) song.bars.splice(i, 1); }

// Insert a silent beat before the current one, pushing the rest along.
export function insertBeat(song, pos) {
  const bar = song.bars[pos.bar];
  if (!bar) return true;
  bar.beats.splice(pos.beat, 0, { d: 4, dot: false, rest: true, notes: [], bfx: [] });
  return normalizeBar(song, bar);
}

// Remove a beat. The last beat in a bar becomes a rest instead, because a bar cannot be empty.
export function deleteBeat(song, pos) {
  const bar = song.bars[pos.bar];
  if (!bar || bar.beats.length < 2) { makeRest(song, pos); return true; }
  bar.beats.splice(pos.beat, 1);
  return normalizeBar(song, bar);
}

// Change the time signature. Every beat keeps its length and its order, and the bars are
// re-drawn around them, so 4/4 music becomes the same music written in 3/4.
export function changeTimeSignature(song, ts) {
  if (!validTimeSignature(ts)) return;   // blank or damaged choice: leave the song alone

  // Pull every beat out into one long line.
  const beats = [];
  for (const bar of song.bars) for (const b of bar.beats) beats.push(b);

  song.ts = ts;
  const cap = capacity(song);

  // Deal them back out, starting a new bar whenever the next beat would overflow.
  const bars = [];
  let current = { beats: [] };
  let used = 0;
  for (const b of beats) {
    const t = beatTicks(b);
    if (used + t > cap && current.beats.length) {
      bars.push(current);
      current = { beats: [] };
      used = 0;
    }
    current.beats.push(b);
    used += t;
  }
  if (current.beats.length) bars.push(current);
  if (!bars.length) bars.push({ beats: [] });

  bars.forEach((bar) => normalizeBar(song, bar));   // top the last bar up with rests
  song.bars = bars;
}

// Which bars do not add up to a full bar. Normally none; it can happen with music brought
// in from a file. Returns bar numbers counting from 1, ready to show to the user.
export function lengthProblems(song) {
  const cap = capacity(song);
  const bad = [];
  song.bars.forEach((bar, i) => { if (barTicks(bar) !== cap) bad.push(i + 1); });
  return bad;
}

// Is this an ordinary text tab, the kind websites show, with a row of dashes per string?
// alphaTab cannot read those. Four such rows together are enough to say so. Comments are
// removed first, so a row of dashes in a real alphaTex file does not count.
export function looksLikeTextTab(text) {
  let rows = 0;
  for (const line of String(text).replace(/\/\*[\s\S]*?\*\//g, "").split(/\r\n|\r|\n/)) {
    const m = /^\s*(?:[A-Ga-g][#b]?)?\s*[|:\]]*([-–—0-9hpbrtsvxXPM\/\\~^=().*<>|]{8,})/.exec(line);
    const isRow = !!m && !line.trim().startsWith("//") && (m[1].match(/[-–—]/g) || []).length >= 4;
    rows = isRow ? rows + 1 : 0;
    if (rows >= 4) return true;
  }
  return false;
}

// =====================================================================================
//  Bringing an opened file into the editor
//
//  This converts alphaTab's own score object into our simpler data. Only what this editor
//  understands is copied, and anything dropped is listed so the user is told rather than
//  left to discover it. The original file is never changed.
// =====================================================================================
export function fromScore(alphaTab, score) {
  const lost = [];                     // plain sentences about what did not survive
  const tracks = score.tracks;

  // Prefer the first real stringed, non-drum track.
  const trackIndex = Math.max(0, tracks.findIndex((t) =>
    t.staves[0] && !t.isPercussion && t.staves[0].tuning && t.staves[0].tuning.length > 0));
  const track = tracks[trackIndex];
  if (tracks.length > 1) lost.push("Only the first guitar track was copied (" + tracks.length + " tracks in the file).");

  const staff = track.staves[0];
  const tuning = staff.tuning.slice();

  // Match the file's tuning against the ones we offer; fall back to standard.
  let tuningKey = "standard";
  if (tuning.length === 6) {
    const found = Object.keys(TUNINGS).find((k) => TUNINGS[k].midi.every((m, i) => m === tuning[i]));
    if (found) tuningKey = found;
    else lost.push("The tuning is unusual, so it was changed to Standard tuning.");
  } else {
    lost.push("This is not a 6-string part, so strings were squeezed into 6.");
  }

  // The time signature of the first bar is used for the whole tab, since the editor
  // supports only one.
  const firstBar = score.masterBars[0];
  const ts = firstBar ? [firstBar.timeSignatureNumerator, firstBar.timeSignatureDenominator] : [4, 4];

  const song = {
    v: 1,
    title: score.title || "Imported tab",
    artist: score.artist || "",
    tempo: Math.round(score.tempo || 100),
    ts,
    tuning: tuningKey,
    bars: [],
  };
  // Keep the guitar sound if it is one of ours; anything else plays as steel.
  const sound = Object.keys(SOUNDS).find((k) => SOUNDS[k].program === track.playbackInfo.program);
  if (sound && sound !== "steel") song.sound = sound;
  if (!TS_CHOICES.some((c) => c[0] === ts[0] && c[1] === ts[1])) {
    lost.push("The time signature " + ts[0] + "/" + ts[1] + " is not in the list but was kept.");
  }

  // Flags for things noticed while converting, reported once at the end rather than
  // once per bar.
  let tupletSeen = false, otherTs = false, longNote = false;
  const stringCount = tuning.length || 6;

  score.masterBars.forEach((mb, i) => {
    if (mb.timeSignatureNumerator !== ts[0] || mb.timeSignatureDenominator !== ts[1]) otherTs = true;

    const bar = staff.bars[i];
    const voice = bar && bar.voices[0];   // only the first voice; a second one would be a separate part
    const out = { beats: [] };

    if (voice) {
      for (const beat of voice.beats) {
        let d = beat.duration;
        if (d < 1) d = 1;                        // longer than a whole note: clamp
        if (d > 32) { d = 32; longNote = true; } // shorter than a 32nd: clamp and report

        // A tuplet is three notes in the time of two and similar; we cannot write those yet.
        if (beat.tupletNumerator > 1 && beat.tupletDenominator !== beat.tupletNumerator) tupletSeen = true;

        const b = {
          d,
          dot: beat.dots > 0,
          rest: beat.isRest || beat.notes.length === 0,
          notes: [],
          bfx: [],
        };
        if (beat.tap) b.bfx.push("tt");
        if (beat.isTremolo) b.bfx.push("tp");
        if (beat.hasWhammyBar) b.bfx.push("dive");

        for (const n of beat.notes) {
          // alphaTab numbers strings from the thickest, we number from the thinnest,
          // so the count is flipped.
          const s = Math.min(6, Math.max(1, stringCount - n.string + 1));
          const fx = [];
          if (n.isDead) fx.push("x");
          if (n.vibrato) fx.push("v");
          if (n.isPalmMute) fx.push("pm");
          if (n.isLetRing) fx.push("lr");
          if (n.harmonicType) fx.push("nh");
          if (n.isHammerPullOrigin) fx.push("h");
          if (n.slideOutType === 1 || n.slideOutType === 2) fx.push("sl");
          if (n.hasBend) {
            // Bends can have many points; we keep only the highest and round it to the
            // nearest size we can write. 4 is a full step in alphaTab's units.
            const top = Math.max.apply(null, n.bendPoints.map((p) => p.value));
            fx.push(top >= 4 ? "b4" : "b2");
          }
          b.notes.push({ s, f: Math.max(0, Math.min(MAX_FRET, n.fret)), fx });
        }
        out.beats.push(b);
      }
    }

    // A bar with nothing in it still needs something, or the tab would have a hole.
    if (!out.beats.length) out.beats.push({ d: 1, dot: false, rest: true, notes: [], bfx: [] });
    song.bars.push(out);
  });

  if (tupletSeen) lost.push("Triplets and other tuplets are not supported yet and were written as normal notes.");
  if (otherTs) lost.push("Bars with a different time signature were treated as " + ts[0] + "/" + ts[1] + ".");
  if (longNote) lost.push("Very short notes were rounded to 32nd notes.");
  lost.push("Anything this editor does not know yet (for example lyrics, text and some effects) is not copied.");

  return { song, lost };
}

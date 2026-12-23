// =====================================================================================
//  The "song model": our own simple description of a tab, plus the code that turns it
//  into alphaTex (the text format alphaTab understands) and back.
//
//  Why our own model? alphaTab is excellent at drawing and playing, but it has no editor.
//  We keep the tab as plain data (bars -> beats -> notes), change that data when the user
//  taps buttons, and then ask alphaTab to draw the new version. Plain data also makes
//  undo, autosave and tests very simple.
//
//  Numbers used here:
//    string  s : 1 = thinnest (high e) ... 6 = thickest (low E)   (same as alphaTex)
//    length  d : 1 whole, 2 half, 4 quarter, 8 eighth, 16 sixteenth, 32 thirty-second
//    time are counted in "ticks": a whole note = 128 ticks.
// =====================================================================================

export const MAX_FRET = 24;

// ---------- Tunings (MIDI note numbers, thinnest string first) ----------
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

const NOTE_NAMES = ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"];
export function midiToName(m) { return NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1); }

// Short labels for the string buttons (thinnest first), e.g. ["e","B","G","D","A","E"].
const LETTERS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
export function stringLabels(tuningKey) {
  const t = TUNINGS[tuningKey] || TUNINGS.standard;
  return t.midi.map((m, i) => {
    const n = LETTERS[m % 12];
    return i === 0 ? n.toLowerCase() : n;
  });
}

// ---------- Time maths ----------
export const TS_CHOICES = [[4, 4], [3, 4], [2, 4], [6, 8], [5, 4], [12, 8], [7, 8], [9, 8], [6, 4], [7, 4]];
// A usable time signature: two whole numbers above zero, the second one 1, 2, 4, 8, 16...
export function validTimeSignature(ts) {
  return Array.isArray(ts) && ts.length === 2 && ts.every((n) => Number.isInteger(n) && n > 0) && (ts[1] & (ts[1] - 1)) === 0;
}
export const LENGTHS = [1, 2, 4, 8, 16, 32];

export function beatTicks(b) { const t = 128 / b.d; return b.dot ? t * 1.5 : t; }
export function barTicks(bar) { return bar.beats.reduce((n, b) => n + beatTicks(b), 0); }
export function capacity(song) { return song.ts[0] * (128 / song.ts[1]); }

// Fill an amount of ticks with rests, biggest first (no dots, keeps it simple to read).
function restsFor(ticks) {
  const out = [];
  for (const d of LENGTHS) {
    const t = 128 / d;
    while (ticks >= t) { out.push({ d, dot: false, rest: true, notes: [], bfx: [] }); ticks -= t; }
  }
  return out;
}

// Keep a bar the right length: shorten beats that are longer than the bar, drop trailing rests
// if the bar is long, add rests if it is short. Returns false if the bar is still too long.
export function normalizeBar(song, bar) {
  const cap = capacity(song);
  for (const b of bar.beats) {
    if (beatTicks(b) > cap) {            // e.g. a whole note in a 3/4 bar: use the biggest length that fits
      b.dot = false;
      b.d = LENGTHS.find((d) => 128 / d <= cap) || 32;
    }
  }
  let total = barTicks(bar);
  while (total > cap && bar.beats.length > 1 && bar.beats[bar.beats.length - 1].rest) {
    total -= beatTicks(bar.beats.pop());
  }
  if (total < cap) bar.beats.push(...restsFor(cap - total));
  return barTicks(bar) === cap;
}

export function emptyBar(song) {
  const bar = { beats: [] };
  normalizeBar(song, bar);
  return bar;
}

export function newSong(title) {
  const song = { v: 1, title: title || "My new tab", artist: "", tempo: 100, ts: [4, 4], tuning: "standard", bars: [] };
  song.bars.push(emptyBar(song), emptyBar(song));
  return song;
}

// A song shown in the sample at first start.
export function sampleSong() {
  const s = newSong("Sample riff");
  const mk = (d, notes, extra) => Object.assign({ d, dot: false, rest: false, notes, bfx: [] }, extra || {});
  const n = (st, f, fx) => ({ s: st, f, fx: fx || [] });
  s.bars = [
    { beats: [mk(4, [n(5, 0, ["pm"])]), mk(4, [n(4, 2)]), mk(4, [n(3, 2)]), mk(4, [n(2, 3)])] },
    { beats: [mk(4, [n(4, 2)]), mk(4, [n(3, 5, ["h"])]), mk(4, [n(3, 7)]), mk(4, [n(1, 0, ["v"])])] },
    { beats: [mk(8, [n(6, 0, ["pm"])]), mk(8, [n(6, 0, ["pm"])]), mk(8, [n(6, 3)]), mk(8, [n(6, 0, ["pm"])]),
              mk(8, [n(6, 0, ["pm"])]), mk(8, [n(6, 5)]), mk(8, [n(6, 0, ["pm"])]), mk(8, [n(6, 0, ["pm"])])] },
    { beats: [mk(2, [n(6, 5), n(5, 7), n(4, 7)]), mk(2, [n(6, 3), n(5, 5), n(4, 5)])] },
  ];
  s.subtitle = "Press Play, or tap Edit to change it";
  return s;
}

// ---------- Song model -> alphaTex text ----------
const NOTE_FX = { h: "h", sl: "sl", v: "v", pm: "pm", nh: "nh", lr: "lr" };
const BEAT_FX = { tp: "tp 1", tt: "tt", dive: "tb (0 -12)" };

function noteTex(n) {
  const fx = [];
  for (const k of n.fx || []) {
    if (NOTE_FX[k]) fx.push(NOTE_FX[k]);
    else if (k === "b2") fx.push("b (0 2)");
    else if (k === "b4") fx.push("b (0 4)");
  }
  const dead = (n.fx || []).includes("x");
  return (dead ? "x" : String(n.f)) + "." + n.s + (fx.length ? "{ " + fx.join(" ") + " }" : "");
}

function beatTex(b) {
  const fx = [];
  if (b.dot) fx.push("d");
  for (const k of b.bfx || []) if (BEAT_FX[k]) fx.push(BEAT_FX[k]);
  const tail = fx.length ? " { " + fx.join(" ") + " }" : "";
  if (b.rest || !b.notes.length) return "r." + b.d + tail;
  const notes = b.notes.slice().sort((a, c) => a.s - c.s).map(noteTex).join(" ");
  return "(" + notes + ")." + b.d + tail;
}

const esc = (t) => String(t || "").replace(/[\\"\r\n]/g, " ");

export function toAlphaTex(song) {
  const t = TUNINGS[song.tuning] || TUNINGS.standard;
  const head = [
    '\\title "' + esc(song.title) + '"',
    song.subtitle ? '\\subtitle "' + esc(song.subtitle) + '"' : "",
    song.artist ? '\\artist "' + esc(song.artist) + '"' : "",
    "\\tempo " + Math.max(20, Math.min(300, Math.round(song.tempo || 100))),
    "\\tuning (" + t.midi.map(midiToName).join(" ") + ")",
    "\\ts (" + song.ts[0] + " " + song.ts[1] + ")",
  ].filter(Boolean);
  const bars = song.bars.map((bar) => bar.beats.map(beatTex).join(" ")).join(" |\n");
  return head.join("\n") + "\n.\n" + bars + " |\n";
}

// ---------- Editing helpers (all work on the song object directly) ----------
export function clone(o) { return JSON.parse(JSON.stringify(o)); }

export function beatAt(song, pos) { const bar = song.bars[pos.bar]; return bar && bar.beats[pos.beat]; }

export function setFret(song, pos, string, fret, length) {
  const bar = song.bars[pos.bar]; const b = bar && bar.beats[pos.beat]; if (!b) return;
  const wasRest = b.rest || !b.notes.length;
  if (wasRest && length) { b.d = length.d; b.dot = !!length.dot; }   // a rest takes the chosen note length
  b.rest = false;
  const old = b.notes.find((n) => n.s === string);
  if (old) { old.f = fret; if ((old.fx || []).includes("x")) old.fx = old.fx.filter((k) => k !== "x"); }
  else b.notes.push({ s: string, f: fret, fx: [] });
  if (wasRest && length) normalizeBar(song, bar);
}

// Remove the note on a string; a beat with no notes left becomes a rest.
export function clearNote(song, pos, string) {
  const b = beatAt(song, pos); if (!b) return;
  b.notes = b.notes.filter((n) => n.s !== string);
  if (!b.notes.length) { b.rest = true; b.bfx = []; }
}

export function makeRest(song, pos) {
  const b = beatAt(song, pos); if (!b) return;
  b.notes = []; b.rest = true; b.bfx = [];
}

// Change the length of a beat; the bar is re-balanced with rests. Returns false if the bar is now too long.
export function setLength(song, pos, d, dot) {
  const bar = song.bars[pos.bar]; const b = bar && bar.beats[pos.beat]; if (!b) return true;
  b.d = d; b.dot = !!dot;
  return normalizeBar(song, bar);
}

export function toggleNoteFx(song, pos, string, code) {
  const b = beatAt(song, pos); if (!b) return false;
  const n = b.notes.find((x) => x.s === string); if (!n) return false;
  n.fx = n.fx || [];
  const bends = ["b2", "b4"];
  if (bends.includes(code)) {       // bend cycles: none -> half -> full -> none
    const cur = n.fx.find((k) => bends.includes(k));
    n.fx = n.fx.filter((k) => !bends.includes(k));
    if (!cur) n.fx.push("b2"); else if (cur === "b2") n.fx.push("b4");
    return true;
  }
  const i = n.fx.indexOf(code);
  if (i >= 0) n.fx.splice(i, 1); else n.fx.push(code);
  return true;
}

export function toggleBeatFx(song, pos, code) {
  const b = beatAt(song, pos); if (!b || b.rest) return false;
  b.bfx = b.bfx || [];
  const i = b.bfx.indexOf(code);
  if (i >= 0) b.bfx.splice(i, 1); else b.bfx.push(code);
  return true;
}

// Power chord: root on this string, the fifth one string up, the octave one more string up.
// Uses the tuning, so it also works in Drop D, DADGAD and so on. Returns a message if it can't.
export function powerChord(song, pos, string) {
  const b = beatAt(song, pos); if (!b) return "Pick a spot first.";
  const root = b.notes.find((n) => n.s === string);
  if (!root) return "Type the root fret on this string first, then press Power chord.";
  const open = (TUNINGS[song.tuning] || TUNINGS.standard).midi;
  if (string < 3) return "Power chords need one of the three thickest strings. Pick string 4, 5 or 6.";
  const pitch = open[string - 1] + root.f;
  const five = pitch + 7 - open[string - 2];
  const oct = pitch + 12 - open[string - 3];
  if (five < 0 || five > MAX_FRET || oct < 0 || oct > MAX_FRET) return "That power chord would go past the end of the neck.";
  setFret(song, pos, string - 1, five);
  setFret(song, pos, string - 2, oct);
  return "";
}

export function addBarAfter(song, i) { song.bars.splice(i + 1, 0, emptyBar(song)); }
export function duplicateBar(song, i) { song.bars.splice(i + 1, 0, clone(song.bars[i])); }
export function deleteBar(song, i) { if (song.bars.length > 1) song.bars.splice(i, 1); }
export function insertBeat(song, pos) {
  const bar = song.bars[pos.bar]; if (!bar) return true;
  bar.beats.splice(pos.beat, 0, { d: 4, dot: false, rest: true, notes: [], bfx: [] });
  return normalizeBar(song, bar);
}
export function deleteBeat(song, pos) {
  const bar = song.bars[pos.bar]; if (!bar || bar.beats.length < 2) { makeRest(song, pos); return true; }
  bar.beats.splice(pos.beat, 1);
  return normalizeBar(song, bar);
}

// Change time signature: every bar is rebuilt so notes keep their order, spilling into new bars if needed.
export function changeTimeSignature(song, ts) {
  if (!validTimeSignature(ts)) return;   // blank or damaged choice: leave the song alone
  const beats = [];
  for (const bar of song.bars) for (const b of bar.beats) beats.push(b);
  song.ts = ts;
  const cap = capacity(song);
  const bars = []; let cur = { beats: [] }; let used = 0;
  for (const b of beats) {
    const t = beatTicks(b);
    if (used + t > cap && cur.beats.length) { bars.push(cur); cur = { beats: [] }; used = 0; }
    cur.beats.push(b); used += t;
  }
  if (cur.beats.length) bars.push(cur);
  if (!bars.length) bars.push({ beats: [] });
  bars.forEach((bar) => normalizeBar(song, bar));
  song.bars = bars;
}

// A short sentence if any bar has the wrong length (only possible with imported or odd files).
export function lengthProblems(song) {
  const cap = capacity(song);
  const bad = [];
  song.bars.forEach((bar, i) => { if (barTicks(bar) !== cap) bad.push(i + 1); });
  return bad;
}

// ---------- alphaTab score -> song model (used to "Edit a copy" of an opened file) ----------
// We only copy what this editor understands. The result says if anything was left out.
export function fromScore(alphaTab, score) {
  const lost = [];
  const tracks = score.tracks;
  const trackIndex = Math.max(0, tracks.findIndex((t) => t.staves[0] && !t.isPercussion && t.staves[0].tuning && t.staves[0].tuning.length > 0));
  const track = tracks[trackIndex];
  if (tracks.length > 1) lost.push("Only the first guitar track was copied (" + tracks.length + " tracks in the file).");
  const staff = track.staves[0];
  const tuning = staff.tuning.slice();
  let tuningKey = "standard";
  if (tuning.length === 6) {
    const found = Object.keys(TUNINGS).find((k) => TUNINGS[k].midi.every((m, i) => m === tuning[i]));
    if (found) tuningKey = found; else lost.push("The tuning is unusual, so it was changed to Standard tuning.");
  } else {
    lost.push("This is not a 6-string part, so strings were squeezed into 6.");
  }
  const mb0 = score.masterBars[0];
  const ts = mb0 ? [mb0.timeSignatureNumerator, mb0.timeSignatureDenominator] : [4, 4];
  const song = { v: 1, title: score.title || "Imported tab", artist: score.artist || "", tempo: Math.round(score.tempo || 100), ts, tuning: tuningKey, bars: [] };
  if (!TS_CHOICES.some((c) => c[0] === ts[0] && c[1] === ts[1])) lost.push("The time signature " + ts[0] + "/" + ts[1] + " is not in the list but was kept.");

  let tupletSeen = false, otherTs = false, longNote = false;
  const nStr = tuning.length || 6;
  score.masterBars.forEach((mb, i) => {
    if (mb.timeSignatureNumerator !== ts[0] || mb.timeSignatureDenominator !== ts[1]) otherTs = true;
    const bar = staff.bars[i]; const voice = bar && bar.voices[0];
    const out = { beats: [] };
    if (voice) {
      for (const beat of voice.beats) {
        let d = beat.duration; if (d < 1) d = 1; if (d > 32) { d = 32; longNote = true; }
        if (beat.tupletNumerator > 1 && beat.tupletDenominator !== beat.tupletNumerator) tupletSeen = true;
        const b = { d, dot: beat.dots > 0, rest: beat.isRest || beat.notes.length === 0, notes: [], bfx: [] };
        if (beat.tap) b.bfx.push("tt");
        if (beat.isTremolo) b.bfx.push("tp");
        if (beat.hasWhammyBar) b.bfx.push("dive");
        for (const n of beat.notes) {
          const s = Math.min(6, Math.max(1, nStr - n.string + 1));   // alphaTab counts strings from the thickest
          const fx = [];
          if (n.isDead) fx.push("x");
          if (n.vibrato) fx.push("v");
          if (n.isPalmMute) fx.push("pm");
          if (n.isLetRing) fx.push("lr");
          if (n.harmonicType) fx.push("nh");
          if (n.isHammerPullOrigin) fx.push("h");
          if (n.slideOutType === 1 || n.slideOutType === 2) fx.push("sl");
          if (n.hasBend) {
            const top = Math.max.apply(null, n.bendPoints.map((p) => p.value));
            fx.push(top >= 4 ? "b4" : "b2");
          }
          b.notes.push({ s, f: Math.max(0, Math.min(MAX_FRET, n.fret)), fx });
        }
        out.beats.push(b);
      }
    }
    if (!out.beats.length) out.beats.push({ d: 1, dot: false, rest: true, notes: [], bfx: [] });
    song.bars.push(out);
  });
  if (tupletSeen) lost.push("Triplets and other tuplets are not supported yet and were written as normal notes.");
  if (otherTs) lost.push("Bars with a different time signature were treated as " + ts[0] + "/" + ts[1] + ".");
  if (longNote) lost.push("Very short notes were rounded to 32nd notes.");
  lost.push("Anything this editor does not know yet (for example lyrics, text and some effects) is not copied.");
  return { song, lost };
}

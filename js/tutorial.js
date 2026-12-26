// The guided tutorial. It runs on a practice tab that is never stored, and moves on when the
// player has really done the step. Nothing here is sent anywhere.
//
// Each step has:
//   text    what the card says
//   target  CSS selector of the thing to tap, or a function returning one (it gets the state)
//   done    function of the state, true once the step has been done

const $ = (id) => document.getElementById(id);

// Small questions about the practice song. `s` is the state app.js hands over.
const beats = (s) => s.song.bars.flatMap((b) => b.beats);
const notes = (s) => beats(s).flatMap((b) => b.notes || []);
const here = (s) => (s.song.bars[s.cur.bar].beats[s.cur.beat].notes || []);
const first = (s) => (s.song.bars[0].beats[0].notes || []);
const moved = (s) => s.cur.bar > 0 || s.cur.beat > 0;

const spot = (string, fret) => '.neck .spot[data-s="' + string + '"][data-f="' + fret + '"]';
const play = { text: "Press ▶ to hear what you made.", target: "#playBtn", done: (s) => s.playing };

const STEPS = {
  pad: [
    { text: "The bottom line of a tab is the thickest string. Tap 6 E.",
      target: '#stringRow button[data-s="6"]', done: (s) => s.curString === 6 },
    { text: "Now tap 3. That means: press the 3rd fret. It appears in the tab.",
      target: '.pad button[data-k="3"]', done: (s) => first(s).length > 0 },
    { text: "Tap Next ›, then a number for the next note, for example 5.",
      target: (s) => moved(s) ? '.pad button[data-k="5"]' : '.pad button[data-k="next"]',
      done: (s) => moved(s) && here(s).length > 0 },
    { text: "Tap 8th. That note now lasts half as long.",
      target: '#lengthRow button[data-d="8"]', done: (s) => beats(s).some((b) => !b.rest && b.d === 8) },
    { text: "Tap Power. It adds two notes, making a power chord. (It works on the three thickest strings.)",
      target: '.pad button[data-k="power"]', done: (s) => beats(s).some((b) => (b.notes || []).length >= 3) },
    { text: "Tap Palm mute: rest the side of your picking hand on the strings, by the bridge.",
      target: '#techRow button[data-code="pm"]', done: (s) => notes(s).some((n) => (n.fx || []).includes("pm")) },
    play,
  ],
  frets: [
    { text: "Tap Fretboard to get a guitar neck in place of the numbers.",
      target: "#entryBtn", done: (s) => s.entry === "frets" },
    { text: "The bottom string is the thickest. Tap it at fret 3, where your finger would press.",
      target: spot(6, 3), done: (s) => first(s).length > 0 },
    { text: "Make a chord: tap fret 5 on the string above.",
      target: spot(5, 5), done: (s) => first(s).length >= 2 },
    { text: "Tap Next ›, then any spot, for the next note.",
      target: (s) => moved(s) ? spot(6, 5) : '.pad button[data-k="next"]',
      done: (s) => moved(s) && here(s).length > 0 },
    { text: "Take a note off: tap the highlighted note once more.",
      target: ".neck .spot.on", done: (s, start) => notes(s).length < start },
    { text: "Tap ‹ Back to return to your chord, then Palm mute. (Choose one of its notes first if asked.)",
      target: (s) => here(s).length ? '#techRow button[data-code="pm"]' : '.pad button[data-k="prev"]',
      done: (s) => notes(s).some((n) => (n.fx || []).includes("pm")) },
    play,
  ],
};

// `getState` describes the app right now; `onExit` puts the user's own tab back.
export function createTutorial(getState, onExit) {
  let steps = null, at = 0, start = 0, canPass = false, marked = null, timer = null;

  function unmark() {
    if (marked) marked.classList.remove("tut-target");
    marked = null;
  }

  // Outline the thing to tap, and bring it into view if something is covering it.
  function mark(el) {
    if (el === marked) return;
    unmark();
    if (!el) return;
    el.classList.add("tut-target");
    marked = el;
    // The neck sits at the top of the tools, so show it from the top: no string stays hidden.
    if (el.closest(".neck")) document.querySelector(".panel").scrollTop = 0;
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (r.width && !(top && el.contains(top))) el.scrollIntoView({ block: "center", inline: "nearest" });
  }

  function show() {
    const step = steps[at];
    $("tutorialStep").textContent = step ? "Step " + (at + 1) + " of " + steps.length : "Finished";
    $("tutorialText").textContent = step ? step.text
      : "Well done, you made a riff. Finish to return to your own tab; this practice one is thrown away.";
    $("tutorialBack").hidden = at === 0;
    $("tutorialSkip").hidden = !step;
    $("tutorialSkip").textContent = canPass ? "Next step" : "Skip";
    $("tutorialExit").textContent = step ? "Exit" : "Finish";
    $("tutorialExit").classList.toggle("primary", !step);
  }

  function go(n) {
    at = n;
    const s = getState();
    start = s.song ? notes(s).length : 0;
    const step = steps[at];
    // A step that is already done (after Back) waits for a tap instead of jumping on.
    canPass = !!(step && s.song && step.done(s, start));
    show();
    check();
  }

  // Look at the app again: move on if the step is done, and put the outline in the right place.
  function check() {
    if (!steps) return;
    const s = getState();
    if (!s.song) return;
    const step = steps[at];
    if (!step) { mark($("tutorialExit")); return; }
    if (!canPass && step.done(s, start)) { go(at + 1); return; }
    let sel = typeof step.target === "function" ? step.target(s) : step.target;
    // If the player has wandered off, point the way back first.
    if (step !== play && s.mode !== "edit") sel = "#modeEdit";
    else if (step !== play && steps === STEPS.pad && s.entry === "frets") sel = "#entryBtn";
    else if (steps === STEPS.frets && at > 0 && s.entry !== "frets") sel = "#entryBtn";
    mark(document.querySelector(sel));
  }

  // Called after anything changes. Waiting a moment lets the screen finish updating first.
  function update() {
    if (!steps) return;
    clearTimeout(timer);
    timer = setTimeout(check, 60);
  }

  function stop() {
    steps = null;
    clearTimeout(timer);
    unmark();
    $("tutorial").hidden = true;
    delete document.body.dataset.tutorial;
  }

  $("tutorialBack").addEventListener("click", () => go(Math.max(0, at - 1)));
  $("tutorialSkip").addEventListener("click", () => go(at + 1));
  $("tutorialExit").addEventListener("click", () => { stop(); onExit(); });

  return {
    begin(kind) {
      steps = STEPS[kind];
      $("tutorial").hidden = false;
      document.body.dataset.tutorial = kind;
      go(0);
    },
    update,
    stop,
    get running() { return !!steps; },
  };
}

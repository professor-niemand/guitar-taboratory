// =====================================================================================
//  appearance.js - everything about how the app LOOKS.
//
//  Colours, fonts and button options live here. The user changes them in the Settings
//  sheet; this file turns those choices into CSS variables that the stylesheet reads,
//  and into the settings object that alphaTab needs for drawing the tab itself.
//
//  The important rule in this file: the user picks a "Text" colour for the page and the
//  tab, and every BUTTON works out its own readable label colour from the colour it is
//  sitting on. That way no single colour choice can make buttons unreadable.
// =====================================================================================

// The six colours the user can change, with the label shown next to each swatch.
export const COLOUR_KEYS = [
  ["bg", "Background"],        // the page behind everything
  ["paper", "Tab paper"],      // the panel the tab is drawn on
  ["text", "Text"],            // page writing and the fret numbers in the tab
  ["toolbar", "Toolbar"],      // the bar across the top
  ["buttons", "Buttons"],      // the fill colour of buttons
  ["highlight", "Highlight"],  // the playing cursor, the selected beat, "on" buttons
];

// Starting colours for each mode. The user's changes are stored separately and layered
// on top of these, so "Reset all" just throws the changes away.
export const PALETTES = {
  light: { bg: "#F4F1EA", paper: "#FFFFFF", text: "#1F2430", toolbar: "#2B3079", buttons: "#2B3079", highlight: "#C8401B" },
  dark:  { bg: "#14161C", paper: "#1E212B", text: "#F2F2F4", toolbar: "#0B0D12", buttons: "#5B6BD6", highlight: "#FF7A45" },
};

// The four fonts bundled with the app. "css" is what goes into the CSS font-family rule;
// the fallbacks after each name are used while the font file is still loading.
export const FONTS = {
  clean:    { label: "Clean",    css: '"Atkinson Hyperlegible", system-ui, sans-serif' },
  friendly: { label: "Friendly", css: '"Nunito", system-ui, sans-serif' },
  bold:     { label: "Bold",     css: '"Archivo Black", system-ui, sans-serif' },
  mono:     { label: "Mono",     css: '"JetBrains Mono", ui-monospace, monospace' },
};

// alphaTab draws the tab itself and needs the plain family name, without fallbacks.
export const FONT_FAMILY_NAME = { clean: "Atkinson Hyperlegible", friendly: "Nunito", bold: "Archivo Black", mono: "JetBrains Mono" };

// Size choices. Each entry is [label shown on the button, the value used].
export const TEXT_SIZES = { s: ["Small", 14], m: ["Normal", 16], l: ["Large", 19], xl: ["Huge", 22] };   // page text, in pixels
export const FRET_SIZES = { s: ["Small", 11], m: ["Normal", 13], l: ["Large", 17], xl: ["Huge", 22] };   // fret numbers in the tab, in pixels
export const TAB_SIZES  = { s: ["Small", 0.8], m: ["Normal", 1], l: ["Large", 1.3], xl: ["Huge", 1.7] }; // whole tab, as a multiplier
export const BTN_SIZES  = { compact: ["Compact", 38], normal: ["Normal", 46], large: ["Large", 58], huge: ["Huge", 72] }; // button height in pixels
export const BTN_STYLES = { filled: "Filled", outline: "Outline", soft: "Soft" };                        // how buttons are painted
export const CORNERS    = { sharp: ["Sharp", "3px"], soft: ["Soft", "10px"], round: ["Round", "999px"] }; // corner rounding
export const PAD_POS    = { left: "Left", bottom: "Bottom", right: "Right" };                            // where the number pad sits

export const HANDS      = { right: "Right-handed", left: "Left-handed" };                                // which way round the fretboard is
export const ENTRY      = { pad: "Number pad", frets: "Fretboard" };                                     // how notes are typed in

// How often to remind about backups: [label, minutes]. null = once each time the app is opened.
export const REMIND = { never: ["Never", 0], visit: ["Once per visit", null], half: ["Every 30 minutes", 30], hour: ["Every hour", 60] };

// The settings a brand-new install starts with. "Reset all settings" returns to exactly this.
export function defaults() {
  return {
    mode: "auto",                       // "auto" follows the device, or force "light" / "dark"
    colours: { light: {}, dark: {} },   // only the colours the user actually changed, per mode
    font: "clean",                      // which of FONTS
    text: "m",                          // which of TEXT_SIZES
    fret: "m",                          // which of FRET_SIZES
    fretBold: false,                    // thicker fret numbers in the tab
    tab: "m",                           // which of TAB_SIZES
    btnSize: "normal",                  // which of BTN_SIZES
    btnStyle: "filled",                 // which of BTN_STYLES
    corners: "soft",                    // which of CORNERS
    pad: "bottom",                      // which of PAD_POS
    entry: "pad",                       // which of ENTRY
    hand: "right",                      // which of HANDS
    remind: "half",                     // which of REMIND
    printBrand: true,                   // print "Made with Taboratory" under the tab
  };
}

// The name under which settings are stored in this browser.
const KEY = "tabapp.settings";

// Read the saved settings, falling back to the defaults for anything missing or damaged.
export function loadSettings() {
  const s = defaults();                                        // start from a clean set
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");  // may be null on a first visit
    if (saved && typeof saved === "object") {
      for (const k of Object.keys(s)) if (saved[k] !== undefined) s[k] = saved[k];   // copy over anything saved
      // Colours are rebuilt by hand so a half-written value cannot leave the object in a broken shape.
      s.colours = {
        light: Object.assign({}, saved.colours && saved.colours.light),
        dark: Object.assign({}, saved.colours && saved.colours.dark),
      };
    }
  } catch (e) {
    // Storage can be switched off (private window) or the saved text can be damaged.
    // Either way the defaults above are perfectly usable, so there is nothing to do.
  }
  // Guard every choice against values from an older version or a hand-edited store.
  if (!FONTS[s.font]) s.font = "clean";
  if (!TEXT_SIZES[s.text]) s.text = "m";
  if (!FRET_SIZES[s.fret]) s.fret = "m";
  if (!TAB_SIZES[s.tab]) s.tab = "m";
  if (!BTN_SIZES[s.btnSize]) s.btnSize = "normal";
  if (!BTN_STYLES[s.btnStyle]) s.btnStyle = "filled";
  if (!CORNERS[s.corners]) s.corners = "soft";
  if (!PAD_POS[s.pad]) s.pad = "bottom";
  if (!["auto", "light", "dark"].includes(s.mode)) s.mode = "auto";
  s.fretBold = !!s.fretBold;                                   // force a true/false value
  s.printBrand = !!s.printBrand;
  if (!Object.hasOwn(REMIND, s.remind)) s.remind = "half";
  if (!Object.hasOwn(ENTRY, s.entry)) s.entry = "pad";
  if (!Object.hasOwn(HANDS, s.hand)) s.hand = "right";
  return s;
}

// Write the settings back to this browser. Failure is harmless: the app keeps working,
// the choices just will not survive a reload.
export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage unavailable */ }
}

// What the device itself is set to, when the user chose "Match device".
export function systemMode() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

// Which mode is actually in force right now.
export function effectiveMode(s) { return s.mode === "auto" ? systemMode() : s.mode; }

// The full set of colours for a mode: the starting palette with the user's changes on top.
export function colours(s, mode) { return Object.assign({}, PALETTES[mode], s.colours[mode] || {}); }

// ---------- Colour arithmetic ----------
// Browsers give us colours as "#RRGGBB" text, so these helpers convert to numbers and back.

// "#2B3079" -> [43, 48, 121]. Anything unreadable becomes black, which is a safe fallback.
function hex2rgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || "");       // accept with or without the leading #
  const n = parseInt(m ? m[1] : "000000", 16);        // one number holding all three channels
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];  // pull out red, green and blue
}

// [43, 48, 121] -> "#2b3079", clamping anything out of range.
function rgb2hex(r) {
  return "#" + r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}

// Blend two colours. t = 0 gives all of a, t = 1 gives all of b, 0.5 gives halfway.
// Used for borders, muted text and the "soft" button fill, so they follow the chosen colours.
export function mix(a, b, t) {
  const x = hex2rgb(a), y = hex2rgb(b);
  return rgb2hex(x.map((v, i) => v * (1 - t) + y[i] * t));
}

// How bright a colour looks to the human eye, 0 (black) to 1 (white).
// The odd-looking maths is the standard formula used by accessibility guidelines: it
// undoes the brightness curve built into screens, then weights green most and blue least,
// because our eyes are most sensitive to green.
function lum(h) {
  const [r, g, b] = hex2rgb(h).map((v) => {
    v /= 255;                                                     // 0-255 becomes 0-1
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// How different two colours are, from 1 (identical) to 21 (black on white).
// The usual minimum for comfortable reading is 4.5.
export function contrast(a, b) {
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// Black or white, whichever is easier to read on top of the given colour.
export function readable(bg) {
  return contrast(bg, "#FFFFFF") >= contrast(bg, "#111111") ? "#FFFFFF" : "#111111";
}

// A quieter version of `ink` for hints, dates and the status line: faded towards the
// background, but only as far as it can go while still being comfortable to read. Without
// the check, a mid-grey Text colour would leave hint text almost invisible.
export function fadeButReadable(ink, bg, maxFade) {
  for (let f = maxFade; f > 0; f -= 0.05) {
    const c = mix(ink, bg, f);
    if (contrast(c, bg) >= 4.5) return c;
  }
  return ink;   // no fading at all is possible, so use the full-strength colour
}

// The label colour for something sitting on `surface`.
// It keeps the user's preferred colour when that is comfortably readable, and quietly
// falls back to black or white when it is not. This is what stops a dark "Text" choice
// from making the toolbar buttons invisible, and a light one from hiding the tab numbers.
export function labelOn(surface, preferred) {
  return contrast(surface, preferred) >= 4.5 ? preferred : readable(surface);
}

// Notes about the user's colour choices, as plain sentences.
//
// Two different things are reported here. The first two lines say the app has stepped in:
// the chosen Text colour was too close to a surface to read, so black or white is being
// used there instead. The last two are real problems the app cannot paper over, because
// they are about shapes rather than writing.
//
// Button labels are never listed, because they always sort themselves out via labelOn.
export function contrastIssues(c) {
  const out = [];
  if (contrast(c.text, c.bg) < 4.5) out.push({ keys: ["text", "bg"], text: "Your Text colour is too close to the Background, so page writing is being shown in black or white instead." });
  if (contrast(c.text, c.paper) < 4.5) out.push({ keys: ["text", "paper"], text: "Your Text colour is too close to the Tab paper, so the tab is being drawn in black or white instead." });
  if (contrast(c.buttons, c.bg) < 2.2 && contrast(c.buttons, c.paper) < 2.2) out.push({ keys: ["buttons"], text: "Buttons are hard to tell apart from the background." });
  if (contrast(c.highlight, c.paper) < 2.2) out.push({ keys: ["highlight"], text: "The highlight (playing note and selected beat) is hard to see on the tab paper." });
  return out;
}

// ---------- Putting the settings onto the page ----------
// Everything in style.css is written in terms of CSS variables, so changing the look is
// just a matter of writing new values for those variables onto the <html> element.
export function applyToPage(s) {
  const mode = effectiveMode(s);                 // light or dark right now
  const c = colours(s, mode);                    // the six colours in force
  const root = document.documentElement;         // the <html> element
  const set = (k, v) => root.style.setProperty(k, v);   // short helper for writing one variable

  // The surfaces the user picked.
  set("--bg", c.bg);                             // page background
  set("--paper", c.paper);                       // behind the tab
  set("--toolbar", c.toolbar);                   // the top bar
  set("--btn", c.buttons);                       // button fill
  set("--hl", c.highlight);                      // highlight / selection

  // The user's text colour, kept when it reads well on the background and quietly swapped
  // for black or white when it does not. Everything else derives from the result, so the
  // page can never end up with writing the same colour as what is behind it.
  const ink = labelOn(c.bg, c.text);
  set("--text", ink);
  set("--sub", fadeButReadable(ink, c.bg, 0.35)); // quieter text, but never too quiet to read
  set("--border", mix(ink, c.bg, 0.72));         // lines and outlines: mostly background

  // A soft button fill: the button colour faded most of the way into the background.
  const soft = mix(c.buttons, c.bg, 0.82);
  set("--soft", soft);

  // Label colours, worked out rather than chosen, so nothing can end up unreadable.
  set("--on-bg", labelOn(c.bg, c.text));         // on the page background (outline buttons)
  set("--on-paper", labelOn(c.paper, c.text));   // on the tab paper (dialogs, text boxes)
  set("--on-soft", labelOn(soft, c.text));       // on a soft button
  set("--on-btn", readable(c.buttons));          // on a filled button
  set("--on-toolbar", readable(c.toolbar));      // on the top bar
  set("--on-hl", readable(c.highlight));         // on a highlighted button

  // Fonts and sizes.
  set("--font", FONTS[s.font].css);
  set("--fs", TEXT_SIZES[s.text][1] + "px");     // base text size; the rest of the CSS scales from it
  set("--ctl", BTN_SIZES[s.btnSize][1] + "px");  // the height every button and text box uses
  set("--radius", CORNERS[s.corners][1]);        // corner rounding

  // Flags the stylesheet switches layouts on.
  root.dataset.mode = mode;                      // html[data-mode="dark"]
  root.dataset.btnstyle = s.btnStyle;            // html[data-btnstyle="outline"]
  document.body.dataset.pad = s.pad;             // body[data-pad="left"]
  document.body.dataset.entry = s.entry;         // body[data-entry="frets"]
  document.body.dataset.hand = s.hand;           // body[data-hand="left"]
  root.dataset.printBrand = s.printBrand ? "on" : "off";   // html[data-print-brand="off"]

  // The colour the phone paints around the app when it is installed.
  const tc = document.querySelector('meta[name="theme-color"]');
  if (tc) tc.setAttribute("content", c.toolbar);
}

// ---------- The settings alphaTab needs ----------
// alphaTab draws the tab on its own, so it needs to be told the colours, the font and the
// size separately. When `printing` is true we force plain black on white, because a dark
// theme would waste ink and look wrong on paper.
export function alphaTabJson(s, printing) {
  const mode = printing ? "light" : effectiveMode(s);
  const c = printing ? PALETTES.light : colours(s, mode);
  const fam = FONT_FAMILY_NAME[s.font];                 // alphaTab wants the bare family name
  const size = FRET_SIZES[s.fret][1];                   // fret number size in pixels
  // alphaTab describes a font as an object rather than a CSS string.
  const font = (px, weight) => ({ families: [fam, "sans-serif"], size: px, style: "Plain", weight: weight || "Regular" });

  // When printing we use the plain text colour; on screen the tab sits on the paper
  // colour, so the numbers use the self-correcting label colour for that surface.
  const ink = printing ? c.text : labelOn(c.paper, c.text);

  return {
    display: {
      scale: TAB_SIZES[s.tab][1],                       // how big the whole tab is drawn
      resources: {
        staffLineColor: mix(ink, c.paper, 0.45),        // the six horizontal string lines
        barSeparatorColor: ink,                         // the vertical lines between bars
        barNumberColor: mix(ink, c.paper, 0.25),        // the small bar numbers
        mainGlyphColor: ink,                            // fret numbers and most symbols
        secondaryGlyphColor: mix(ink, c.paper, 0.2),    // rests, stems and similar
        scoreInfoColor: ink,                            // title and artist above the tab
        tablatureFont: font(size, s.fretBold ? "Bold" : "Regular"),
        titleFont: font(32, "Bold"),
        subTitleFont: font(20),
        wordsFont: font(15),
        barNumberFont: font(11),
      },
    },
  };
}

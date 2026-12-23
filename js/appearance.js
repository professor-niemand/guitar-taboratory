// =====================================================================================
//  Appearance: colours, fonts, button options, and the contrast check.
//  Settings are kept in localStorage on this device. "Reset all" puts everything back.
// =====================================================================================

export const COLOUR_KEYS = [
  ["bg", "Background"], ["paper", "Tab paper"], ["text", "Text"],
  ["toolbar", "Toolbar"], ["buttons", "Buttons"], ["highlight", "Highlight"],
];

export const PALETTES = {
  light: { bg: "#F4F1EA", paper: "#FFFFFF", text: "#1F2430", toolbar: "#2B3079", buttons: "#2B3079", highlight: "#C8401B" },
  dark:  { bg: "#14161C", paper: "#1E212B", text: "#F2F2F4", toolbar: "#0B0D12", buttons: "#5B6BD6", highlight: "#FF7A45" },
};

export const FONTS = {
  clean:    { label: "Clean",    css: '"Atkinson Hyperlegible", system-ui, sans-serif' },
  friendly: { label: "Friendly", css: '"Nunito", system-ui, sans-serif' },
  bold:     { label: "Bold",     css: '"Archivo Black", system-ui, sans-serif' },
  mono:     { label: "Mono",     css: '"JetBrains Mono", ui-monospace, monospace' },
};
export const FONT_FAMILY_NAME = { clean: "Atkinson Hyperlegible", friendly: "Nunito", bold: "Archivo Black", mono: "JetBrains Mono" };

export const TEXT_SIZES = { s: ["Small", 14], m: ["Normal", 16], l: ["Large", 19], xl: ["Huge", 22] };
export const FRET_SIZES = { s: ["Small", 11], m: ["Normal", 13], l: ["Large", 17], xl: ["Huge", 22] };
export const TAB_SIZES  = { s: ["Small", 0.8], m: ["Normal", 1], l: ["Large", 1.3], xl: ["Huge", 1.7] };
export const BTN_SIZES  = { compact: ["Compact", 38], normal: ["Normal", 46], large: ["Large", 58], huge: ["Huge", 72] };
export const BTN_STYLES = { filled: "Filled", outline: "Outline", soft: "Soft" };
export const CORNERS    = { sharp: ["Sharp", "3px"], soft: ["Soft", "10px"], round: ["Round", "999px"] };
export const PAD_POS    = { left: "Left", bottom: "Bottom", right: "Right" };

export function defaults() {
  return {
    mode: "auto",                       // auto | light | dark
    colours: { light: {}, dark: {} },   // only the colours the user changed
    font: "clean", text: "m", fret: "m", fretBold: false, tab: "m",
    btnSize: "normal", btnStyle: "filled", corners: "soft", pad: "bottom",
  };
}

const KEY = "tabapp.settings";
export function loadSettings() {
  const s = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && typeof saved === "object") {
      for (const k of Object.keys(s)) if (saved[k] !== undefined) s[k] = saved[k];
      s.colours = { light: Object.assign({}, saved.colours && saved.colours.light), dark: Object.assign({}, saved.colours && saved.colours.dark) };
    }
  } catch (e) { /* storage blocked or damaged: use defaults */ }
  // Guard against old or hand-edited values.
  if (!FONTS[s.font]) s.font = "clean";
  if (!TEXT_SIZES[s.text]) s.text = "m";
  if (!FRET_SIZES[s.fret]) s.fret = "m";
  if (!TAB_SIZES[s.tab]) s.tab = "m";
  if (!BTN_SIZES[s.btnSize]) s.btnSize = "normal";
  if (!BTN_STYLES[s.btnStyle]) s.btnStyle = "filled";
  if (!CORNERS[s.corners]) s.corners = "soft";
  if (!PAD_POS[s.pad]) s.pad = "bottom";
  if (!["auto", "light", "dark"].includes(s.mode)) s.mode = "auto";
  return s;
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }

export function systemMode() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
export function effectiveMode(s) { return s.mode === "auto" ? systemMode() : s.mode; }

export function colours(s, mode) {
  return Object.assign({}, PALETTES[mode], s.colours[mode] || {});
}

// ---------- Colour maths ----------
function hex2rgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || "");
  const n = parseInt(m ? m[1] : "000000", 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgb2hex(r) { return "#" + r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join(""); }
export function mix(a, b, t) { const x = hex2rgb(a), y = hex2rgb(b); return rgb2hex(x.map((v, i) => v * (1 - t) + y[i] * t)); }
function lum(h) {
  const [r, g, b] = hex2rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// WCAG contrast ratio: 1 (same) to 21 (black on white). 4.5 is the usual minimum for text.
export function contrast(a, b) { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
export function readable(bg) { return contrast(bg, "#FFFFFF") >= contrast(bg, "#111111") ? "#FFFFFF" : "#111111"; }

// What is hard to see? Returns [{keys:[...], text:"..."}]
export function contrastIssues(c) {
  const out = [];
  if (contrast(c.text, c.bg) < 4.5) out.push({ keys: ["text", "bg"], text: "Text is hard to read on the background." });
  if (contrast(c.text, c.paper) < 4.5) out.push({ keys: ["text", "paper"], text: "The tab (numbers and lines) is hard to read on the tab paper." });
  if (contrast(c.buttons, c.bg) < 2.2 && contrast(c.buttons, c.paper) < 2.2) out.push({ keys: ["buttons"], text: "Buttons are hard to tell apart from the background." });
  if (contrast(c.highlight, c.paper) < 2.2) out.push({ keys: ["highlight"], text: "The highlight (playing note and selected beat) is hard to see on the tab paper." });
  return out;
}

// ---------- Apply to the page ----------
export function applyToPage(s) {
  const mode = effectiveMode(s);
  const c = colours(s, mode);
  const root = document.documentElement;
  const set = (k, v) => root.style.setProperty(k, v);
  set("--bg", c.bg); set("--paper", c.paper); set("--text", c.text);
  set("--sub", mix(c.text, c.bg, 0.35));
  set("--border", mix(c.text, c.bg, 0.72));
  set("--toolbar", c.toolbar); set("--on-toolbar", readable(c.toolbar));
  set("--btn", c.buttons); set("--on-btn", readable(c.buttons));
  set("--soft", mix(c.buttons, c.bg, 0.82));
  set("--hl", c.highlight); set("--on-hl", readable(c.highlight));
  set("--hl-soft", mix(c.highlight, c.paper, 0.78));
  set("--font", FONTS[s.font].css);
  set("--fs", TEXT_SIZES[s.text][1] + "px");
  set("--ctl", BTN_SIZES[s.btnSize][1] + "px");
  set("--radius", CORNERS[s.corners][1]);
  root.dataset.mode = mode;
  root.dataset.btnstyle = s.btnStyle;
  document.body.dataset.pad = s.pad;
  const tc = document.querySelector('meta[name="theme-color"]');
  if (tc) tc.setAttribute("content", c.toolbar);
}

// ---------- What alphaTab needs (it draws the tab itself) ----------
export function alphaTabJson(s, printing) {
  const mode = printing ? "light" : effectiveMode(s);
  const c = printing ? PALETTES.light : colours(s, mode);
  const fam = FONT_FAMILY_NAME[s.font];
  const size = FRET_SIZES[s.fret][1];
  const font = (px, weight) => ({ families: [fam, "sans-serif"], size: px, style: "Plain", weight: weight || "Regular" });
  return {
    display: {
      scale: TAB_SIZES[s.tab][1],
      resources: {
        staffLineColor: mix(c.text, c.paper, 0.45),
        barSeparatorColor: c.text,
        barNumberColor: mix(c.text, c.paper, 0.25),
        mainGlyphColor: c.text,
        secondaryGlyphColor: mix(c.text, c.paper, 0.2),
        scoreInfoColor: c.text,
        tablatureFont: font(size, s.fretBold ? "Bold" : "Regular"),
        titleFont: font(32, "Bold"),
        subTitleFont: font(20),
        wordsFont: font(15),
        barNumberFont: font(11),
      },
    },
  };
}

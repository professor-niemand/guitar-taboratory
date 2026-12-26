// =====================================================================================
//  store.js - the library of saved tabs.
//
//  Everything is kept inside this browser, on this device, using IndexedDB. Nothing is
//  ever uploaded. IndexedDB is used rather than localStorage because an opened Guitar Pro
//  file is binary data of a few hundred kilobytes, which localStorage cannot hold well.
//
//  A record is one of two shapes:
//    { kind: "song", id, title, updated, song }                 made with the editor
//    { kind: "file", id, title, updated, name, bytes, renamed, sound } a file the user opened
//
//  `bytes` is the file exactly as it arrived, so nothing is lost by storing it.
//  `renamed` means the user has given it their own name, which must not be overwritten
//  by the title stored inside the file.
//  `sound` is the guitar sound chosen for a file; without it the file's own sounds play.
// =====================================================================================

const DB_NAME = "tabapp";    // the database, one per site
const STORE = "tabs";        // the table inside it
let dbPromise = null;        // opened once and reused

// Open the database, creating the table on first use. The same promise is handed out
// every time, so the database is only ever opened once.
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("This browser cannot store tabs.")); return; }
      const req = indexedDB.open(DB_NAME, 1);   // 1 is the version of our table layout
      // Runs on a first visit, or if the version number above is ever raised.
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id" }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

// Run one piece of work against the table and wait for it to be written to disk.
// IndexedDB uses callbacks; this wraps them so the rest of the app can use await.
function run(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);       // "readonly" or "readwrite"
    const out = fn(tx.objectStore(STORE));       // the request object, which carries .result
    // oncomplete rather than onsuccess: the data is only really saved once the whole
    // transaction completes.
    tx.oncomplete = () => resolve(out && out.result !== undefined ? out.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

// A short identifier that will not clash: the time in base 36, plus a few random letters.
export function newId() {
  return "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Save or replace a record, stamping it with the time so the list can be sorted.
// `quiet` is for writes the user did not make (the first-visit sample), which should not
// bring up the backup reminder.
export function putTab(rec, quiet) {
  const when = rec.updated = Date.now();
  if (!quiet && rec.sample) rec.sample = "edited";   // now the user's own work, so it is backed up
  return run("readwrite", (s) => s.put(rec)).then((r) => { if (!quiet) noteChange(when); return r; });
}

export function getTab(id) { return run("readonly", (s) => s.get(id)); }
// `quiet` as above. A tab the user deletes counts as a change: until the next backup, the
// last one would bring it back.
export function deleteTab(id, quiet) {
  const when = Date.now();
  return run("readwrite", (s) => s.delete(id)).then((r) => { if (!quiet) noteChange(when); return r; });
}

// Every record, most recently changed first.
export function allTabs() {
  return run("readonly", (s) => s.getAll()).then((r) => (r || []).sort((a, b) => b.updated - a.updated));
}

// ---------- Has the user deleted the sample? ----------
// Also written into backups, so the sample stays away after the browser's data was wiped.
let sampleGone = false;
export function isSampleGone() {
  try { return sampleGone || localStorage.getItem("tabapp.noSample") === "1"; } catch (e) { return sampleGone; }
}
export function setSampleGone() {
  sampleGone = true;
  try { localStorage.setItem("tabapp.noSample", "1"); } catch (e) { /* storage unavailable */ }
}

// ---------- Which tab was open last ----------
// This is one short string, so localStorage is the simpler home for it. Both calls are
// wrapped because storage can be switched off, in which case the app just forgets.
export function lastId() {
  try { return localStorage.getItem("tabapp.current"); } catch (e) { return null; }
}
export function setLastId(id) {
  try { localStorage.setItem("tabapp.current", id); } catch (e) { /* storage unavailable */ }
}

// =====================================================================================
//  Backup and restore
//  Everything is written into one .json file the user can keep somewhere safe. Binary
//  file data cannot go into JSON directly, so it is turned into text with base64.
// =====================================================================================

// Raw bytes to base64 text.
function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  // Done in blocks: passing a whole large array to String.fromCharCode at once can
  // overflow the call stack on big files.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

// Base64 text back to raw bytes.
function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

// Everything in the library as one block of JSON text. An untouched sample is left out: the
// app makes a new one in an empty library, so restoring it would add another each time.
export async function makeBackup() {
  const tabs = (await allTabs()).filter((t) => t.sample !== true);
  return JSON.stringify({
    tabappBackup: 1,                       // lets restore recognise its own format
    made: new Date().toISOString(),
    noSample: isSampleGone(),
    tabs: tabs.map((t) => t.kind === "file" ? Object.assign({}, t, { bytes: toB64(t.bytes) }) : t),
  });
}

// Is this a record the app can safely store and open again?
function goodRecord(t) {
  const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
  if (!isObj(t) || typeof t.id !== "string" || !t.id) return false;
  if (t.updated !== undefined && !Number.isFinite(t.updated)) return false;
  if (t.title !== undefined && typeof t.title !== "string") return false;
  if (t.kind === "file") return typeof t.bytes === "string";
  const s = t.song;
  return t.kind === "song" && isObj(s) && typeof s.tuning === "string" &&
    Array.isArray(s.ts) && s.ts.length === 2 && s.ts.every((n) => n > 0) &&
    Array.isArray(s.bars) && s.bars.length > 0 &&
    s.bars.every((bar) => isObj(bar) && Array.isArray(bar.beats) && bar.beats.length > 0 &&
      bar.beats.every((b) => isObj(b) && b.d > 0 && Array.isArray(b.notes) &&
        b.notes.every((n) => isObj(n) && Number.isFinite(n.s) && Number.isFinite(n.f))));
}

// Check a whole backup file and turn it into library records. Nothing is written here:
// if anything at all is wrong this throws, and the library is left as it was.
export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error("The backup file is damaged. Nothing was changed."); }
  if (!data || data.tabappBackup !== 1 || !Array.isArray(data.tabs)) {
    throw new Error("Not a backup file from this app. Nothing was changed.");
  }
  const records = data.tabs.map((t) => {
    if (!goodRecord(t)) throw new Error("The backup file is damaged. Nothing was changed.");
    const rec = Object.assign({}, t);
    if (rec.updated === undefined) rec.updated = Date.now();
    if (rec.kind === "file") {
      try { rec.bytes = fromB64(rec.bytes); }
      catch (e) { throw new Error("The backup file is damaged. Nothing was changed."); }
    }
    return rec;
  });
  // Older backups do not say whether the sample was deleted, so nothing is assumed there.
  return { records, noSample: data.noSample === true };
}

// A record's contents as text, ignoring its date and the order of its fields.
function contents(rec) {
  const r = Object.assign({}, rec, { updated: undefined });
  if (r.kind === "file") r.bytes = toB64(r.bytes);
  return JSON.stringify(r, (k, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v);
}

// Compare a backup with the library. `write` is what restoring would change, and `newer`
// holds the ids of those where the copy on this device is the more recent one.
export async function planRestore(records) {
  const here = new Map((await allTabs()).map((t) => [t.id, t]));
  const write = records.filter((r) => !here.has(r.id) || contents(here.get(r.id)) !== contents(r));
  const newer = new Set(write.filter((r) => here.has(r.id) && here.get(r.id).updated > r.updated).map((r) => r.id));
  return { write, newer };
}

// Store records with the dates they already have, all in one go: either every one is
// written or none is.
export function writeTabs(records) {
  return run("readwrite", (s) => { for (const r of records) s.put(r); });
}

// ---------- Changes not yet in a backup file ----------
let changedAt = 0;            // kept in memory too, in case localStorage is switched off
let changeListener = null;
export function onChange(fn) { changeListener = fn; }
function noteChange(when) {
  changedAt = when;
  try { localStorage.setItem("tabapp.changed", String(changedAt)); } catch (e) { /* storage unavailable */ }
  if (changeListener) changeListener();
}
export function notBackedUp() {
  let saved = 0;
  try { saved = Number(localStorage.getItem("tabapp.changed")) || 0; } catch (e) { /* storage unavailable */ }
  return Math.max(saved, changedAt) > lastBackup();
}

// ---------- When the backup reminder was last answered ----------
// Remembered between visits, so reopening the app does not bring the reminder back early.
export function remindedAt() {
  try { return Number(localStorage.getItem("tabapp.reminded")) || 0; } catch (e) { return 0; }
}
export function setRemindedAt(time) {
  try { localStorage.setItem("tabapp.reminded", String(time)); } catch (e) { /* storage unavailable */ }
}

// ---------- When a backup file was last confirmed as saved ----------
export function lastBackup() {
  try { return Number(localStorage.getItem("tabapp.lastBackup")) || 0; } catch (e) { return 0; }
}
export function setLastBackup(time) {
  try { localStorage.setItem("tabapp.lastBackup", String(time)); } catch (e) { /* storage unavailable */ }
}

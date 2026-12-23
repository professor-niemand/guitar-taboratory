// =====================================================================================
//  store.js - the library of saved tabs.
//
//  Everything is kept inside this browser, on this device, using IndexedDB. Nothing is
//  ever uploaded. IndexedDB is used rather than localStorage because an opened Guitar Pro
//  file is binary data of a few hundred kilobytes, which localStorage cannot hold well.
//
//  A record is one of two shapes:
//    { kind: "song", id, title, updated, song }                 made with the editor
//    { kind: "file", id, title, updated, name, bytes, renamed } a file the user opened
//
//  `bytes` is the file exactly as it arrived, so nothing is lost by storing it.
//  `renamed` means the user has given it their own name, which must not be overwritten
//  by the title stored inside the file.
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
export function putTab(rec) {
  rec.updated = Date.now();
  return run("readwrite", (s) => s.put(rec));
}

export function getTab(id) { return run("readonly", (s) => s.get(id)); }
export function deleteTab(id) { return run("readwrite", (s) => s.delete(id)); }

// Every record, most recently changed first.
export function allTabs() {
  return run("readonly", (s) => s.getAll()).then((r) => (r || []).sort((a, b) => b.updated - a.updated));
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

// Everything in the library as one block of JSON text.
export async function makeBackup() {
  const tabs = await allTabs();
  return JSON.stringify({
    tabappBackup: 1,                       // lets restore recognise its own format
    made: new Date().toISOString(),
    tabs: tabs.map((t) => t.kind === "file" ? Object.assign({}, t, { bytes: toB64(t.bytes) }) : t),
  });
}

// Read a backup back in. Records with an id already in the library replace it, so
// restoring the same backup twice does not create duplicates.
// Returns how many tabs were restored.
export async function restoreBackup(text) {
  const data = JSON.parse(text);
  if (!data || data.tabappBackup !== 1 || !Array.isArray(data.tabs)) {
    throw new Error("Not a backup file from this app.");
  }
  let n = 0;
  for (const t of data.tabs) {
    if (!t || !t.id || !t.kind) continue;       // skip anything damaged rather than fail the lot
    const rec = Object.assign({}, t);
    if (rec.kind === "file") rec.bytes = fromB64(rec.bytes);
    const originalDate = rec.updated;           // putTab stamps "now", which would lose the real date
    await putTab(rec);
    rec.updated = originalDate;
    await run("readwrite", (s) => s.put(rec));  // write it again with the date it really had
    n++;
  }
  return n;
}

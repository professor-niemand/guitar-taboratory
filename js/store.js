// =====================================================================================
//  Library storage: every tab is kept in this browser (IndexedDB), nothing is uploaded.
//
//  A record is either
//    { kind: "song", id, title, updated, song }                  made with the editor
//    { kind: "file", id, title, updated, name, ext, bytes }       an opened file, kept as it came
// =====================================================================================

const DB_NAME = "tabapp";
const STORE = "tabs";
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("This browser cannot store tabs.")); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id" }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function run(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(out && out.result !== undefined ? out.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export function newId() {
  return "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function putTab(rec) { rec.updated = Date.now(); return run("readwrite", (s) => s.put(rec)); }
export function getTab(id) { return run("readonly", (s) => s.get(id)); }
export function deleteTab(id) { return run("readwrite", (s) => s.delete(id)); }
export function allTabs() { return run("readonly", (s) => s.getAll()).then((r) => (r || []).sort((a, b) => b.updated - a.updated)); }

// ---------- Which tab was open last ----------
export function lastId() { try { return localStorage.getItem("tabapp.current"); } catch (e) { return null; } }
export function setLastId(id) { try { localStorage.setItem("tabapp.current", id); } catch (e) { /* ignore */ } }

// ---------- Backup: everything in one JSON file ----------
function toB64(buf) {
  const bytes = new Uint8Array(buf); let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64) {
  const s = atob(b64); const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

export async function makeBackup() {
  const tabs = await allTabs();
  return JSON.stringify({
    tabappBackup: 1,
    made: new Date().toISOString(),
    tabs: tabs.map((t) => t.kind === "file" ? Object.assign({}, t, { bytes: toB64(t.bytes) }) : t),
  });
}

// Returns how many tabs were restored. Existing tabs with the same id are replaced.
export async function restoreBackup(text) {
  const data = JSON.parse(text);
  if (!data || data.tabappBackup !== 1 || !Array.isArray(data.tabs)) throw new Error("Not a backup file from this app.");
  let n = 0;
  for (const t of data.tabs) {
    if (!t || !t.id || !t.kind) continue;
    const rec = Object.assign({}, t);
    if (rec.kind === "file") rec.bytes = fromB64(rec.bytes);
    await putTab(rec);
    n++;
  }
  return n;
}

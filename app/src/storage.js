// IndexedDB-backed key/value storage, the Read Later pattern: thumbnails and
// clip lists are small, but IDB keeps us clear of the 5MB localStorage cap
// and gives the sync engine a durable home for its bookkeeping.

const DB_NAME = "mutoscope";
const STORE = "kv";

const CLIPS_KEY = "mu_clips";
const CATS_KEY = "mu_categories";

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function loadList(key) {
  try {
    const list = await idbGet(key);
    if (Array.isArray(list)) return list;
  } catch { /* fall through */ }
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch { return []; }
}

async function saveList(key, list) {
  try {
    await idbSet(key, list);
  } catch {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage unavailable */ }
  }
}

export const loadClips = () => loadList(CLIPS_KEY);
export const saveClips = (clips) => saveList(CLIPS_KEY, clips);

// Categories: null means "never customized" — the app seeds its defaults.
export async function loadCategories() {
  try {
    const cats = await idbGet(CATS_KEY);
    if (Array.isArray(cats)) return cats;
  } catch { /* fall through */ }
  try {
    const raw = localStorage.getItem(CATS_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* storage unavailable */ }
  return null;
}

export async function saveCategories(cats) {
  try {
    await idbSet(CATS_KEY, cats);
  } catch {
    try { localStorage.setItem(CATS_KEY, JSON.stringify(cats)); } catch { /* storage unavailable */ }
  }
}

// Generic key/value access for small app metadata — the sync engine's
// fingerprints + last-pull cursor live here.
export async function loadKV(key) {
  try {
    const v = await idbGet(key);
    if (v !== undefined) return v;
  } catch { /* fall through */ }
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export async function saveKV(key, value) {
  try {
    await idbSet(key, value);
  } catch {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  }
}

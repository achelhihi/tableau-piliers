// =============================================================
// db.js — Stockage local (IndexedDB, la base de données du navigateur).
// Les données ne quittent jamais l'appareil.
// Données et copies de sécurité sont dans des espaces (stores) séparés.
// =============================================================
import { DEFAULT_SETTINGS, SCHEMA_VERSION, seedIndicators, journeeFor, entryKey } from './model.js';
import { summarize } from './backup.js';

const DB_NAME = 'tableau-piliers';
const DB_VERSION = 1;
const MAX_SNAPSHOTS = 3;

let dbPromise = null;

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction annulée'));
  });
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('indicators')) db.createObjectStore('indicators', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('entries')) {
        const s = db.createObjectStore('entries', { keyPath: 'key' });
        s.createIndex('day', 'day');
      }
      if (!db.objectStoreNames.contains('sundays')) db.createObjectStore('sundays', { keyPath: 'week' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function getAll(store) {
  const db = await openDB();
  return promisify(db.transaction(store).objectStore(store).getAll());
}

async function getKV(k) {
  const db = await openDB();
  const row = await promisify(db.transaction('kv').objectStore('kv').get(k));
  return row ? row.v : undefined;
}

async function putKV(k, v) {
  const db = await openDB();
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put({ k, v });
  return txDone(tx);
}

// Demande au navigateur de ne pas effacer les données (si possible).
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (_) { /* non supporté */ }
  return false;
}

// Premier lancement : piliers, indicateurs de départ, réglages.
export async function initIfEmpty() {
  const meta = await getKV('meta');
  if (meta) return false;
  const db = await openDB();
  const tx = db.transaction(['indicators', 'kv'], 'readwrite');
  const today = journeeFor(new Date(), DEFAULT_SETTINGS.dayStartHour);
  for (const ind of seedIndicators(today)) tx.objectStore('indicators').put(ind);
  tx.objectStore('kv').put({ k: 'settings', v: { ...DEFAULT_SETTINGS } });
  tx.objectStore('kv').put({ k: 'meta', v: { schemaVersion: SCHEMA_VERSION, createdAt: new Date().toISOString() } });
  await txDone(tx);
  return true;
}

export async function loadAll() {
  const [indicators, entries, sundays, settings] = await Promise.all([
    getAll('indicators'), getAll('entries'), getAll('sundays'), getKV('settings'),
  ]);
  indicators.sort((a, b) => a.order - b.order);
  return { indicators, entries, sundays, settings: { ...DEFAULT_SETTINGS, ...(settings || {}) } };
}

// value = null pour effacer la saisie (retour à « non renseigné »).
export async function setEntry(day, indicatorId, value) {
  const db = await openDB();
  const tx = db.transaction('entries', 'readwrite');
  const key = entryKey(day, indicatorId);
  let entry = null;
  if (value === null || value === undefined) tx.objectStore('entries').delete(key);
  else {
    entry = { key, day, indicatorId, value, updatedAt: new Date().toISOString() };
    tx.objectStore('entries').put(entry);
  }
  await txDone(tx);
  return entry;
}

export async function saveSettings(settings) {
  await putKV('settings', settings);
}

export async function putIndicator(ind) {
  const db = await openDB();
  const tx = db.transaction('indicators', 'readwrite');
  tx.objectStore('indicators').put(ind);
  return txDone(tx);
}

export async function deleteIndicator(id) {
  const db = await openDB();
  const tx = db.transaction(['indicators', 'entries'], 'readwrite');
  tx.objectStore('indicators').delete(id);
  const store = tx.objectStore('entries');
  const req = store.openCursor();
  req.onsuccess = () => {
    const c = req.result;
    if (!c) return;
    if (c.value.indicatorId === id) c.delete();
    c.continue();
  };
  return txDone(tx);
}

export async function putSunday(s) {
  const db = await openDB();
  const tx = db.transaction('sundays', 'readwrite');
  tx.objectStore('sundays').put({ ...s, updatedAt: new Date().toISOString() });
  return txDone(tx);
}

// Remplace TOUTES les données en une seule transaction (tout ou rien).
export async function replaceAll(data) {
  const db = await openDB();
  const tx = db.transaction(['indicators', 'entries', 'sundays', 'kv'], 'readwrite');
  for (const name of ['indicators', 'entries', 'sundays']) tx.objectStore(name).clear();
  for (const ind of data.indicators) tx.objectStore('indicators').put(ind);
  for (const e of data.entries) tx.objectStore('entries').put(e);
  for (const s of data.sundays) tx.objectStore('sundays').put(s);
  tx.objectStore('kv').put({ k: 'settings', v: data.settings });
  return txDone(tx);
}

// --- Copies de sécurité ---------------------------------------------------
export async function createSnapshot(cause) {
  const data = await loadAll();
  const snap = {
    id: `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    cause,
    summary: summarize(data),
    data,
  };
  const db = await openDB();
  const tx = db.transaction('snapshots', 'readwrite');
  tx.objectStore('snapshots').put(snap);
  await txDone(tx);
  await pruneSnapshots();
  return snap;
}

async function pruneSnapshots() {
  const all = await listSnapshots();
  if (all.length <= MAX_SNAPSHOTS) return;
  const db = await openDB();
  const tx = db.transaction('snapshots', 'readwrite');
  for (const s of all.slice(MAX_SNAPSHOTS)) tx.objectStore('snapshots').delete(s.id);
  await txDone(tx);
}

// Les plus récentes en premier.
export async function listSnapshots() {
  const all = await getAll('snapshots');
  return all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function getSnapshot(id) {
  const db = await openDB();
  return promisify(db.transaction('snapshots').objectStore('snapshots').get(id));
}

// Restaure une copie. L'état actuel est d'abord copié : la restauration se défait toujours.
export async function restoreSnapshot(id) {
  const snap = await getSnapshot(id);
  if (!snap) throw new Error('Copie introuvable.');
  const data = snap.data;
  await createSnapshot('avant restauration');
  await replaceAll(data);
}

// Remplace les données par un import validé, après une copie de sécurité.
export async function importData(data) {
  await createSnapshot('avant import');
  await replaceAll(data);
}

// =============================================================
// db.js — Stockage local (IndexedDB, la base de données du navigateur).
// Les données ne quittent jamais l'appareil.
// Données et copies de sécurité sont dans des espaces (stores) séparés.
// =============================================================
import { DEFAULT_SETTINGS, SCHEMA_VERSION, journeeFor, entryKey } from './model.js';
import { freshData, migrate } from './catalog.js';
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

export async function putKV(k, v) {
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

function currentDay(settings) {
  return journeeFor(new Date(), settings?.dayStartHour ?? DEFAULT_SETTINGS.dayStartHour);
}

// Premier lancement : données de départ. Données d'une ancienne version : copie de sécurité, puis conversion.
export async function prepareData() {
  const run = async () => {
    const meta = await getKV('meta');
    if (!meta) return replaceAll(freshData(currentDay()));
    if (meta.schemaVersion >= SCHEMA_VERSION) return;
    const data = await loadAll();
    await createSnapshot('avant mise à jour', meta.schemaVersion);
    await replaceAll(migrate(data, meta.schemaVersion, currentDay(data.settings)));
  };
  // Verrou : deux fenêtres ouvertes ensemble ne doivent pas convertir deux fois.
  return navigator.locks ? navigator.locks.request('piliers-preparation', run) : run();
}

export async function loadAll() {
  const [indicators, entries, sundays, settings, categories] = await Promise.all([
    getAll('indicators'), getAll('entries'), getAll('sundays'), getKV('settings'), getKV('categories'),
  ]);
  indicators.sort((a, b) => a.order - b.order);
  return { categories: categories || [], indicators, entries, sundays, settings: { ...DEFAULT_SETTINGS, ...(settings || {}) } };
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

export async function putIndicators(...inds) {
  const db = await openDB();
  const tx = db.transaction('indicators', 'readwrite');
  for (const ind of inds) tx.objectStore('indicators').put(ind);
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
  tx.objectStore('sundays').put(s);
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
  tx.objectStore('kv').put({ k: 'categories', v: data.categories });
  tx.objectStore('kv').put({ k: 'meta', v: { schemaVersion: SCHEMA_VERSION, updatedAt: new Date().toISOString() } });
  return txDone(tx);
}

// --- Copies de sécurité ---------------------------------------------------
export async function createSnapshot(cause, schemaVersion = SCHEMA_VERSION) {
  const data = await loadAll();
  const snap = {
    id: `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    cause,
    schemaVersion,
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
  const snap = await promisify(db.transaction('snapshots').objectStore('snapshots').get(id));
  // Une copie faite avant une mise à jour est convertie à la lecture ; l'original reste intact.
  return snap && { ...snap, data: migrate(snap.data, snap.schemaVersion || 1, currentDay(snap.data.settings)) };
}

// Restaure une copie. L'état actuel est d'abord copié : la restauration se défait toujours.
export async function restoreSnapshot(id) {
  const snap = await getSnapshot(id);
  if (!snap) throw new Error('Copie introuvable.');
  const data = snap.data;
  await createSnapshot('avant restauration');
  await replaceAll(data);
}

// Remplace toutes les données (import validé, réinitialisation), après une copie de sécurité.
export async function replaceWithBackup(data, cause) {
  await createSnapshot(cause);
  await replaceAll(data);
}

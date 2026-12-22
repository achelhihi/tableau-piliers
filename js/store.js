// =============================================================
// store.js — État de l'application en mémoire, partagé par tous les écrans.
// =============================================================
import { journeeFor, entryKey, addDays, weekStart } from './model.js';
import * as db from './db.js';

export const state = {
  data: null,            // { categories, indicators, sundays, settings }
  entries: new Map(),    // clé 'jour|indicateur' -> saisie (seule source pour les saisies)
  day: null,             // journée affichée dans Aujourd'hui
  tab: 'today',
  week: null,            // lundi de la semaine affichée dans Dimanche
  progress: { period: '30', offset: 0, pillar: 'all', ind: null },
  settings: null,        // null = fermé, sinon { page: 'home' | 'manage' | 'edit', … }
  persisted: false,
  preparedExport: null,  // fichier prêt à partager (iPhone : le partage doit suivre l'appui immédiatement)
  render: () => {},      // branché par app.js
};

export const today = () => journeeFor(new Date(), state.data.settings.dayStartHour);

export function valueOf(day, id) {
  const e = state.entries.get(entryKey(day, id));
  return e ? e.value : null;
}

// Contexte attendu par stats.js.
export const statsContext = () => ({
  indicators: state.data.indicators, settings: state.data.settings, get: valueOf, today: today(),
});

export const allData = () => ({ ...state.data, entries: [...state.entries.values()] });
export const findIndicator = id => state.data.indicators.find(i => i.id === id);
export const categoriesOf = pillar => state.data.categories.filter(c => c.pillar === pillar);
export const hasEntries = id => [...state.entries.values()].some(e => e.indicatorId === id);
export const reviewOf = week => state.data.sundays.find(s => s.week === week);
export const priorityFor = week => (reviewOf(addDays(week, -7))?.priority || '').trim();

export async function reload() {
  const { entries, ...data } = await db.loadAll();
  state.data = data;
  state.entries = new Map(entries.map(e => [e.key, e]));
  state.day = today();
  state.week = weekStart(state.day);
  state.progress.ind = null;
}

export async function saveEntry(day, id, value) {
  const entry = await db.setEntry(day, id, value);
  const key = entryKey(day, id);
  if (entry) state.entries.set(key, entry); else state.entries.delete(key);
}

export async function saveSettings(patch) {
  state.data.settings = { ...state.data.settings, ...patch };
  await db.putKV('settings', state.data.settings);
}

export async function saveCategories(categories) {
  await db.putKV('categories', categories);
  state.data.categories = categories;
}

export async function saveIndicators(...inds) {
  const updatedAt = new Date().toISOString();
  const stamped = inds.map(i => ({ ...i, updatedAt }));
  await db.putIndicators(...stamped);
  for (const ind of stamped) {
    const at = state.data.indicators.findIndex(i => i.id === ind.id);
    if (at < 0) state.data.indicators.push(ind); else state.data.indicators[at] = ind;
  }
}

export async function saveReview(week, patch) {
  const review = { ...(reviewOf(week) || { week }), ...patch, updatedAt: new Date().toISOString() };
  state.data.sundays = [...state.data.sundays.filter(s => s.week !== week), review];
  await db.putSunday(review);
}

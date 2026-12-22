// =============================================================
// backup.js — Format d'export, validation d'import, résumés.
// Logique pure (sans navigateur) : testable avec Node.
// =============================================================
import {
  APP_VERSION, SCHEMA_VERSION, FORMAT_ID, DEFAULT_SETTINGS,
  validateIndicator, validateValue, isValidDay, entryKey, currentState, weekStart,
} from './model.js';
import { migrate, validateCategory } from './catalog.js';

// Champs du bilan du dimanche (tous facultatifs).
export const REVIEW_FIELDS = ['helped', 'improve', 'win', 'difficulty', 'priority', 'decision', 'tzControl', 'tzReactions', 'tzCommitments', 'tzRepairs', 'tzPatience'];

// data = { categories, indicators, entries, sundays, settings }
export function buildExport(data, device = 'inconnu', nowIso = new Date().toISOString()) {
  return {
    format: FORMAT_ID,
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: nowIso,
    device,
    data: {
      categories: data.categories,
      indicators: data.indicators,
      entries: data.entries,
      sundays: data.sundays,
      settings: data.settings,
    },
  };
}

export function exportFileName(nowIso = new Date().toISOString()) {
  return `tableau-piliers-${nowIso.slice(0, 10)}.json`;
}

export function lastModified(data) {
  let max = null;
  for (const e of data.entries || []) if (e.updatedAt && (!max || e.updatedAt > max)) max = e.updatedAt;
  for (const s of data.sundays || []) if (s.updatedAt && (!max || s.updatedAt > max)) max = s.updatedAt;
  for (const i of data.indicators || []) if (i.updatedAt && (!max || i.updatedAt > max)) max = i.updatedAt;
  return max;
}

export function summarize(data) {
  const indicators = data.indicators || [];
  const entries = data.entries || [];
  const byState = { active: 0, paused: 0, archived: 0 };
  for (const i of indicators) byState[currentState(i)] += 1;
  let first = null, last = null;
  for (const e of entries) {
    if (!first || e.day < first) first = e.day;
    if (!last || e.day > last) last = e.day;
  }
  return {
    indicators: indicators.length,
    active: byState.active, paused: byState.paused, archived: byState.archived,
    entries: entries.length,
    sundays: (data.sundays || []).length,
    firstDay: first, lastDay: last,
    lastModified: lastModified(data),
  };
}

// Vérifie un fichier importé, puis le convertit au format actuel s'il est plus ancien.
// today : journée utilisée pour dater les indicateurs ajoutés par la conversion.
// Retour : { ok: true, data, summary, exportedAt } ou { ok: false, errors: [...] }
export function validateImport(obj, today) {
  const errors = [];
  const fail = msg => { errors.push(msg); return { ok: false, errors }; };

  if (!obj || typeof obj !== 'object') return fail('Ce fichier n\'est pas un export du Tableau des piliers.');
  if (obj.format !== FORMAT_ID) return fail('Ce fichier n\'est pas un export du Tableau des piliers.');
  if (!Number.isInteger(obj.schemaVersion) || obj.schemaVersion < 1) return fail('Version du format absente.');
  if (obj.schemaVersion > SCHEMA_VERSION) {
    return fail(`Ce fichier vient d'une version plus récente de l'application (format ${obj.schemaVersion}). Mets l'application à jour avant de l'importer.`);
  }
  const d = obj.data;
  if (!d || typeof d !== 'object') return fail('Données absentes.');
  for (const key of ['indicators', 'entries', 'sundays', ...(obj.schemaVersion >= 2 ? ['categories'] : [])]) {
    if (!Array.isArray(d[key])) return fail(`Section « ${key} » absente ou mal formée.`);
  }
  if (!d.settings || typeof d.settings !== 'object') return fail('Réglages absents.');

  // Sous-catégories (absentes des fichiers V1)
  const categories = new Map();
  for (const c of d.categories || []) {
    const err = validateCategory(c);
    if (err) errors.push(err);
    else if (categories.has(c.id)) errors.push(`Sous-catégorie en double : ${c.id}.`);
    else categories.set(c.id, c);
  }

  // Indicateurs
  const ids = new Map();
  const invalidIds = new Set(); // indicateurs déjà signalés : on n'en tire pas d'erreurs en cascade
  for (const ind of d.indicators) {
    const err = validateIndicator(ind);
    const id = ind && typeof ind.id === 'string' ? ind.id : null;
    if (id && (ids.has(id) || invalidIds.has(id))) { errors.push(`Identifiant d'indicateur en double : ${id}.`); continue; }
    if (err) { errors.push(err); if (id) invalidIds.add(id); continue; }
    ids.set(id, ind);
    if (ind.category != null && categories.get(ind.category)?.pillar !== ind.pillar) errors.push(`« ${ind.name} » : sous-catégorie inconnue.`);
  }

  // Saisies
  const keys = new Set();
  for (const e of d.entries) {
    if (!e || typeof e !== 'object') { errors.push('Saisie mal formée.'); continue; }
    if (!isValidDay(e.day)) { errors.push(`Saisie avec une date invalide : ${e.day}.`); continue; }
    if (invalidIds.has(e.indicatorId)) continue; // l'indicateur est déjà signalé comme invalide
    const ind = ids.get(e.indicatorId);
    if (!ind) { errors.push(`Saisie liée à un indicateur inconnu (${e.indicatorId}).`); continue; }
    if (!validateValue(ind.type, e.value)) { errors.push(`Valeur invalide pour « ${ind.name} » le ${e.day}.`); continue; }
    if (e.key !== entryKey(e.day, e.indicatorId)) { errors.push(`Clé de saisie incohérente (${e.key}).`); continue; }
    if (keys.has(e.key)) { errors.push(`Saisie en double : ${e.key}.`); continue; }
    keys.add(e.key);
  }

  // Points du dimanche
  for (const s of d.sundays) {
    if (!s || !isValidDay(s.week) || weekStart(s.week) !== s.week) errors.push('Point du dimanche avec une semaine invalide.');
    else if (REVIEW_FIELDS.some(f => s[f] !== undefined && typeof s[f] !== 'string')) errors.push(`Bilan mal formé pour la semaine du ${s.week}.`);
  }

  // Réglages
  const st = d.settings;
  if (!Number.isInteger(st.dayStartHour) || st.dayStartHour < 0 || st.dayStartHour > 6) errors.push('Réglage « heure de changement de journée » invalide.');
  if (!Number.isInteger(st.minDaysPerWeek) || st.minDaysPerWeek < 1 || st.minDaysPerWeek > 7) errors.push('Réglage « jours par semaine » invalide.');
  if (!Number.isInteger(st.weeksRequired) || st.weeksRequired < 1 || st.weeksRequired > 12) errors.push('Réglage « semaines requises » invalide.');

  if (st.theme !== undefined && !['auto', 'light', 'dark'].includes(st.theme)) errors.push('Réglage « thème » invalide.');
  if (st.collapsed !== undefined && !Array.isArray(st.collapsed)) errors.push('Réglage « sections repliées » invalide.');

  if (errors.length) return { ok: false, errors };

  const data = migrate({
    ...(d.categories ? { categories: d.categories } : {}),
    indicators: d.indicators,
    entries: d.entries,
    sundays: d.sundays,
    settings: { ...DEFAULT_SETTINGS, ...st },
  }, obj.schemaVersion, today);
  return { ok: true, data, summary: summarize(data), exportedAt: obj.exportedAt || null, device: obj.device || null };
}

// Le fichier est-il plus ancien que les données de l'appareil ?
export function isOlderThanLocal(importSummary, localSummary) {
  if (!localSummary.lastModified) return false;
  if (!importSummary.lastModified) return localSummary.entries > 0;
  return importSummary.lastModified < localSummary.lastModified;
}

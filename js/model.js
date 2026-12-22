// =============================================================
// model.js — Le cœur logique du Tableau des piliers.
// Aucune dépendance au navigateur : tout ici est testable avec Node.
// =============================================================

export const APP_VERSION = '2.0.0';
export const SCHEMA_VERSION = 2;
export const FORMAT_ID = 'tableau-piliers';

// --- Les 7 piliers (définitifs) ------------------------------
export const PILLARS = [
  { id: 'din',      name: 'Dīn',      label: 'La religion',               ar: 'دين' },
  { id: 'nafs',     name: 'Nafs',     label: 'La vie, le corps',          ar: 'نفس' },
  { id: 'aql',      name: "'Aql",     label: "L'intelligence, le savoir", ar: 'عقل' },
  { id: 'nasl',     name: 'Nasl',     label: 'La famille, les relations', ar: 'نسل' },
  { id: 'mal',      name: 'Māl',      label: 'Les biens, l\'argent',      ar: 'مال' },
  { id: 'tazkiya',  name: 'Tazkiya',  label: 'La maîtrise de soi',        ar: 'تزكية' },
  { id: 'mission',  name: 'Mission',  label: 'Être utile aux gens',       ar: 'رسالة' },
];
export const PILLAR_IDS = PILLARS.map(p => p.id);

// --- Types d'indicateurs et opérateurs autorisés --------------
export const TYPES = ['bool', 'number', 'time', 'scale'];
export const TYPE_LABELS = { bool: 'Oui / non', number: 'Nombre', time: 'Heure', scale: 'Échelle de 1 à 5' };
export const OPERATORS_BY_TYPE = {
  bool:   ['='],
  number: ['>=', '<=', '='],
  time:   ['<=', '>='],
  scale:  ['>=', '<=', '='],
};
export const STATES = ['active', 'paused', 'archived'];

// Fréquence : 'daily' (chaque jour), 'weekly' (une fois par semaine), 'monthly' (par mois).
// Absente (données V1) = 'daily'.
export const FREQUENCIES = ['daily', 'weekly', 'monthly'];
export const FREQUENCY_LABELS = { daily: 'Chaque jour', weekly: 'Par semaine', monthly: 'Par mois' };

export const DEFAULT_SETTINGS = {
  dayStartHour: 4, minDaysPerWeek: 5, weeksRequired: 3, lastBackupAt: null,
  theme: 'auto', textSize: 'normal', collapsed: [],
};

// --- Dates : "journée" et semaines ----------------------------
// Une journée est une chaîne 'AAAA-MM-JJ'. Elle change à dayStartHour (4 h par défaut) :
// à 1 h du matin, on est encore sur la journée de la veille.

function pad(n) { return String(n).padStart(2, '0'); }

export function toDayString(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0); // midi : évite les pièges des changements d'heure
}

export function journeeFor(date = new Date(), dayStartHour = 4) {
  const d = new Date(date.getTime());
  if (d.getHours() < dayStartHour) d.setDate(d.getDate() - 1);
  return toDayString(d);
}

export function addDays(day, n) {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return toDayString(d);
}

export function isValidDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  return toDayString(parseDay(day)) === day;
}

// Lundi de la semaine qui contient cette journée.
export function weekStart(day) {
  const d = parseDay(day);
  const dow = (d.getDay() + 6) % 7; // lundi = 0 … dimanche = 6
  d.setDate(d.getDate() - dow);
  return toDayString(d);
}

// Semaine (lundi → dimanche) ou mois qui contient cette journée : [premier jour, dernier jour].
export function periodBounds(frequency, day) {
  if (frequency === 'weekly') { const s = weekStart(day); return [s, addDays(s, 6)]; }
  if (frequency === 'monthly') {
    const d = parseDay(day);
    return [toDayString(new Date(d.getFullYear(), d.getMonth(), 1, 12)), toDayString(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12))];
  }
  return [day, day];
}

const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export function formatDayLong(day) {
  const d = parseDay(day);
  const name = DAY_NAMES[d.getDay()];
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

// --- Heures ----------------------------------------------------
export function isValidTime(t) {
  return typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

// Minutes depuis minuit ; une heure avant dayStartHour compte comme "après 23:59".
export function timeToComparableMinutes(t, dayStartHour = 4) {
  const [h, m] = t.split(':').map(Number);
  let minutes = h * 60 + m;
  if (h < dayStartHour) minutes += 24 * 60;
  return minutes;
}

export function minutesToTime(minutes) {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

// Nombre ≥ 0, deux décimales au plus (euros, kilos).
function isValidNumber(n) {
  return Number.isFinite(n) && n >= 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
}

// --- Objectifs ---------------------------------------------------
// objective = null (observation) ou { op: '>=' | '<=' | '=', target }

export function validateObjective(type, objective) {
  if (objective === null || objective === undefined) return null; // observation : valide
  if (typeof objective !== 'object') return 'Objectif mal formé.';
  const { op, target } = objective;
  if (!OPERATORS_BY_TYPE[type] || !OPERATORS_BY_TYPE[type].includes(op)) {
    return `Opérateur « ${op} » non autorisé pour le type ${TYPE_LABELS[type] || type}.`;
  }
  switch (type) {
    case 'bool':   return typeof target === 'boolean' ? null : 'La valeur cible doit être Oui ou Non.';
    case 'number': return isValidNumber(target) ? null : 'La valeur cible doit être un nombre positif (2 décimales au plus).';
    case 'time':   return isValidTime(target) ? null : 'La valeur cible doit être une heure HH:MM.';
    case 'scale':  return Number.isInteger(target) && target >= 1 && target <= 5 ? null : 'La valeur cible doit être entre 1 et 5.';
    default:       return 'Type inconnu.';
  }
}

export function validateValue(type, value) {
  switch (type) {
    case 'bool':   return typeof value === 'boolean';
    case 'number': return isValidNumber(value);
    case 'time':   return isValidTime(value);
    case 'scale':  return Number.isInteger(value) && value >= 1 && value <= 5;
    default:       return false;
  }
}

function compare(a, op, b) {
  if (op === '>=') return a >= b;
  if (op === '<=') return a <= b;
  return a === b;
}

// Résultat d'une journée : 'success' | 'fail' | 'empty' (non renseigné) | null (observation)
export function evaluate(indicator, value, dayStartHour = 4) {
  const obj = indicator.objective;
  if (!obj) return null;
  if (value === undefined || value === null) return 'empty';
  if (indicator.type === 'time') {
    const ok = compare(timeToComparableMinutes(value, dayStartHour), obj.op, timeToComparableMinutes(obj.target, dayStartHour));
    return ok ? 'success' : 'fail';
  }
  return compare(value, obj.op, obj.target) ? 'success' : 'fail';
}

export function formatObjective(indicator) {
  const obj = indicator.objective;
  if (!obj) return 'Observation';
  const freq = indicator.frequency || 'daily';
  if (indicator.type === 'bool') {
    if (freq === 'daily') return obj.target ? 'Oui' : 'Non';
    const span = freq === 'weekly' ? 'semaine' : 'mois';
    return obj.target ? `Oui, une fois par ${span}` : `Non, de ${freq === 'weekly' ? 'toute la semaine' : 'tout le mois'}`;
  }
  const words = indicator.type === 'time'
    ? { '<=': 'au plus tard', '>=': 'au plus tôt' }
    : { '>=': 'au moins', '<=': 'au plus', '=': 'exactement' };
  const suffix = { daily: '', weekly: ' par semaine', monthly: ' par mois' }[freq];
  return `${words[obj.op]} ${formatValue(indicator, obj.target)}${suffix}`;
}

export function formatNumber(n) {
  return n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
}

export function formatValue(indicator, value) {
  if (value === undefined || value === null) return '—';
  if (indicator.type === 'bool') return value ? 'Oui' : 'Non';
  if (indicator.type === 'scale') return `${formatNumber(value)}/5`;
  if (indicator.type === 'number') return formatNumber(value) + (indicator.unit ? `\u00a0${indicator.unit}` : '');
  return String(value);
}

// --- Historique des états -----------------------------------------
// states = [{ state, from: 'AAAA-MM-JJ', to: 'AAAA-MM-JJ' | null }]
// 'from' est inclus, 'to' est exclu (c'est le 'from' de la période suivante).

export function currentState(indicator) {
  return indicator.states[indicator.states.length - 1].state;
}

export function stateOn(indicator, day) {
  for (const p of indicator.states) {
    if (day >= p.from && (p.to === null || day < p.to)) return p.state;
  }
  return null; // l'indicateur n'existait pas encore ce jour-là
}

// Retourne un NOUVEL historique avec le changement d'état appliqué à partir de 'day'.
export function changeState(states, newState, day) {
  if (!STATES.includes(newState)) throw new Error('État inconnu : ' + newState);
  const s = states.map(p => ({ ...p }));
  const last = s[s.length - 1];
  if (last.state === newState) return s;
  if (day < last.from) throw new Error('Un changement d\'état ne peut pas précéder la période en cours.');
  if (last.from === day) {
    // Deuxième changement le même jour : on remplace l'état de la période du jour.
    last.state = newState;
    const prev = s[s.length - 2];
    if (prev && prev.state === newState) { // fusion avec la période précédente
      s.pop();
      prev.to = null;
    }
    return s;
  }
  last.to = day;
  s.push({ state: newState, from: day, to: null });
  return s;
}

export function validateStates(states) {
  if (!Array.isArray(states) || states.length === 0) return 'Historique des états vide.';
  for (let i = 0; i < states.length; i++) {
    const p = states[i];
    if (!STATES.includes(p.state)) return `État inconnu : ${p.state}.`;
    if (!isValidDay(p.from)) return `Date de début invalide : ${p.from}.`;
    const isLast = i === states.length - 1;
    if (isLast) {
      if (p.to !== null) return 'La dernière période doit être ouverte (date de fin vide).';
    } else {
      if (!isValidDay(p.to)) return `Date de fin invalide : ${p.to}.`;
      if (p.to <= p.from) return 'Période de durée nulle ou inversée.';
      if (states[i + 1].from !== p.to) return 'Périodes avec un chevauchement ou un trou.';
    }
  }
  return null;
}

// --- Données de départ de la V1 (la V2 les complète dans catalog.js) ----------------------------------------------
let idCounter = 0;
export function newId(prefix = 'ind') {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// [pilier, nom, type, objectif, actif ?]
const SEED = [
  ['din',     'Fajr à l\'heure',                  'bool',   { op: '=', target: true },  true],
  ['din',     'Dhuhr à la mosquée',               'bool',   { op: '=', target: true },  true],
  ['nafs',    'Heure de lever',                   'time',   null,                       true],
  ['nafs',    'Sieste',                           'bool',   { op: '=', target: false }, true],
  ['nafs',    'Humeur',                           'scale',  null,                       true],
  ['nafs',    'Heure de coucher',                 'time',   null,                       true],
  ['tazkiya', 'Téléphone hors de la chambre',     'bool',   { op: '=', target: true },  true],
  // Catalogue fourni en pause
  ['din',     'Prières à l\'heure (sur 5)',       'number', { op: '>=', target: 5 },    false],
  ['din',     'Prières à la mosquée',             'number', null,                       false],
  ['din',     'Coran lu (pages)',                 'number', { op: '>=', target: 1 },    false],
  ['din',     'Leçon d\'arabe',                   'bool',   { op: '=', target: true },  false],
  ['din',     'Invocations du matin et du soir',  'bool',   { op: '=', target: true },  false],
  ['nafs',    'Lumière du jour',                  'bool',   { op: '=', target: true },  false],
  ['nafs',    'Marche (minutes)',                 'number', { op: '>=', target: 30 },   false],
  ['nafs',    'Sport (minutes)',                  'number', null,                       false],
  ['nafs',    'Repas sains',                      'number', null,                       false],
  ['nafs',    'Fast-food',                        'bool',   { op: '=', target: false }, false],
  ['aql',     'Pages lues',                       'number', { op: '>=', target: 10 },   false],
  ['aql',     'Temps d\'apprentissage (minutes)', 'number', null,                       false],
  ['nasl',    'Fajr avec mon allié',              'bool',   { op: '=', target: true },  false],
  ['nasl',    'Vrai échange avec ma mère',        'bool',   { op: '=', target: true },  false],
  ['mal',     'Dépenses (€)',                     'number', null,                       false],
  ['mal',     'Temps sur un projet (minutes)',    'number', null,                       false],
  ['tazkiya', 'TikTok (minutes)',                 'number', null,                       false],
  ['tazkiya', 'Jeux vidéo (minutes)',             'number', null,                       false],
  ['tazkiya', 'Malbouffe',                        'bool',   { op: '=', target: false }, false],
  ['mission', 'Une bonne action',                 'bool',   { op: '=', target: true },  false],
];

export function seedIndicators(today, nowIso = new Date().toISOString()) {
  return SEED.map(([pillar, name, type, objective, active], i) => ({
    id: newId(),
    pillar, name, type,
    objective: objective ? { ...objective } : null,
    order: i,
    createdAt: nowIso,
    states: [{ state: active ? 'active' : 'paused', from: today, to: null }],
  }));
}

// --- Validation d'un indicateur complet --------------------------------
export function validateIndicator(ind) {
  if (!ind || typeof ind !== 'object') return 'Indicateur mal formé.';
  if (typeof ind.id !== 'string' || !ind.id) return 'Identifiant manquant.';
  if (!PILLAR_IDS.includes(ind.pillar)) return `Pilier inconnu : ${ind.pillar}.`;
  if (typeof ind.name !== 'string' || !ind.name.trim()) return 'Nom manquant.';
  if (!TYPES.includes(ind.type)) return `Type inconnu : ${ind.type}.`;
  if (ind.frequency !== undefined && !FREQUENCIES.includes(ind.frequency)) return `« ${ind.name} » : fréquence inconnue.`;
  if (ind.unit !== undefined && typeof ind.unit !== 'string') return `« ${ind.name} » : unité invalide.`;
  const objErr = validateObjective(ind.type, ind.objective);
  if (objErr) return `« ${ind.name} » : ${objErr}`;
  const stErr = validateStates(ind.states);
  if (stErr) return `« ${ind.name} » : ${stErr}`;
  return null;
}

export function entryKey(day, indicatorId) { return `${day}|${indicatorId}`; }

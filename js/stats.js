// =============================================================
// stats.js — Tous les calculs. Logique pure (sans navigateur) : testable avec Node.
//
// Règles : un jour non renseigné n'est JAMAIS un échec. On distingue
//   renseignement = saisies faites ÷ saisies attendues
//   réussite      = objectifs atteints ÷ saisies qui avaient un objectif
// Les périodes en pause ou archivées sont exclues partout.
//
// ctx = { indicators, settings, get(jour, idIndicateur), today }
// =============================================================
import {
  addDays, parseDay, toDayString, weekStart, periodBounds, stateOn, currentState, evaluate,
  timeToComparableMinutes, PILLARS,
} from './model.js';

export function daysBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const frequencyOf = ind => ind.frequency || 'daily';

// Saisies faites pendant que l'indicateur était actif.
export function entriesOf(ctx, ind, from, to) {
  const start = from > ind.states[0].from ? from : ind.states[0].from;
  const out = [];
  for (const day of daysBetween(start, to < ctx.today ? to : ctx.today)) {
    if (stateOn(ind, day) !== 'active') continue;
    const value = ctx.get(day, ind.id);
    if (value !== null) out.push({ day, value });
  }
  return out;
}

// Valeur d'une période : Oui s'il y a au moins un Oui, somme des nombres, dernière valeur sinon.
export function aggregate(ind, entries) {
  if (!entries.length) return null;
  if (ind.type === 'bool') return entries.some(e => e.value);
  if (ind.type === 'number') return Math.round(entries.reduce((s, e) => s + e.value, 0) * 100) / 100;
  return entries[entries.length - 1].value;
}

// Une « unité » = ce qui est attendu : un jour, ou une semaine / un mois TERMINÉ.
// La journée en cours (pending) peut déjà compter comme réussie ou manquée, mais n'entre pas
// dans le renseignement : elle n'est pas finie.
export function unitsOf(ctx, ind, from, to) {
  const dsh = ctx.settings.dayStartHour;
  const start = from > ind.states[0].from ? from : ind.states[0].from;
  const end = to < ctx.today ? to : ctx.today;
  const units = [];
  const freq = frequencyOf(ind);
  if (freq === 'daily') {
    for (const day of daysBetween(start, end)) {
      if (stateOn(ind, day) !== 'active') continue;
      const value = ctx.get(day, ind.id);
      if (day === ctx.today && value === null) continue;
      units.push({ day, value, outcome: evaluate(ind, value, dsh), ...(day === ctx.today ? { pending: true } : {}) });
    }
    return units;
  }
  for (let [s, e] = periodBounds(freq, start); e <= end; [s, e] = periodBounds(freq, addDays(e, 1))) {
    if (e < from || e >= ctx.today) continue;
    if (!daysBetween(s, e).some(d => stateOn(ind, d) === 'active')) continue;
    const value = aggregate(ind, entriesOf(ctx, ind, s, e));
    units.push({ day: e, value, outcome: evaluate(ind, value, dsh) });
  }
  return units;
}

const emptyTally = () => ({ expected: 0, filled: 0, evaluated: 0, success: 0 });
function addUnit(t, u) {
  if (!u.pending) {
    t.expected += 1;
    if (u.value !== null) t.filled += 1;
  }
  if (u.outcome === 'success' || u.outcome === 'fail') t.evaluated += 1;
  if (u.outcome === 'success') t.success += 1;
}

export function tally(ctx, from, to, inds = ctx.indicators) {
  const t = emptyTally();
  for (const ind of inds) for (const u of unitsOf(ctx, ind, from, to)) addUnit(t, u);
  return t;
}

// Pourcentage entier, ou null s'il n'y a rien à mesurer.
export const percent = (n, total) => (total ? Math.round((n / total) * 100) : null);
export const fillRate = t => percent(t.filled, t.expected);
export const successRate = t => percent(t.success, t.evaluated);

// Un point par jour, indicateurs quotidiens uniquement.
export function daySeries(ctx, from, to, inds = ctx.indicators) {
  const byDay = new Map(daysBetween(from, to).map(d => [d, emptyTally()]));
  for (const ind of inds) {
    if (frequencyOf(ind) !== 'daily') continue;
    for (const u of unitsOf(ctx, ind, from, to)) addUnit(byDay.get(u.day), u);
  }
  return [...byDay].map(([day, t]) => ({ day, ...t }));
}

// Un point par semaine (du lundi au dimanche), la plus ancienne en premier.
export function weekSeries(ctx, count, inds = ctx.indicators) {
  const current = weekStart(ctx.today);
  return Array.from({ length: count }, (_, i) => {
    const week = addDays(current, -7 * (count - 1 - i));
    return { week, ...tally(ctx, week, addDays(week, 6), inds) };
  });
}

// --- Périodes et comparaisons --------------------------------------------
// Rend la période demandée et la précédente, au même stade d'avancement
// (mercredi soir se compare au lundi → mercredi d'avant, pas à une semaine entière).
export function periodRange(kind, offset, today) {
  if (kind === 'week') {
    const from = addDays(weekStart(today), -7 * offset);
    const to = offset ? addDays(from, 6) : today;
    return { from, to, prevFrom: addDays(from, -7), prevTo: addDays(to, -7) };
  }
  if (kind === 'month') {
    const d = parseDay(today);
    const first = n => toDayString(new Date(d.getFullYear(), d.getMonth() - n, 1, 12));
    const from = first(offset);
    const to = offset ? addDays(first(offset - 1), -1) : today;
    const prevFrom = first(offset + 1), prevEnd = addDays(from, -1);
    const sameStage = addDays(prevFrom, parseDay(to).getDate() - 1);
    return { from, to, prevFrom, prevTo: offset || sameStage > prevEnd ? prevEnd : sameStage };
  }
  const n = Number(kind);
  const to = addDays(today, -n * offset);
  const from = addDays(to, 1 - n);
  return { from, to, prevFrom: addDays(from, -n), prevTo: addDays(from, -1) };
}

// --- Valeurs d'un indicateur -------------------------------------------------
export function toNumber(ind, value, dsh) {
  if (ind.type === 'bool') return value ? 1 : 0;
  return ind.type === 'time' ? timeToComparableMinutes(value, dsh) : value;
}

// { count, average (nombre, minutes ou part de Oui), sum } ou null sans saisie.
export function describeValues(ctx, ind, from, to) {
  const values = entriesOf(ctx, ind, from, to).map(e => toNumber(ind, e.value, ctx.settings.dayStartHour));
  if (!values.length) return null;
  const sum = Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;
  return { count: values.length, average: sum / values.length, sum };
}

// Reprise : un jour réussi alors que le dernier jour renseigné était manqué.
export function countResumptions(ctx, from, to, inds = ctx.indicators) {
  let n = 0;
  for (const ind of inds) {
    if (frequencyOf(ind) !== 'daily' || !ind.objective) continue;
    let last = null;
    for (const u of unitsOf(ctx, ind, from, to)) {
      if (u.outcome === 'empty') continue;
      if (last === 'fail' && u.outcome === 'success') n += 1;
      last = u.outcome;
    }
  }
  return n;
}

// Durée de la nuit qui se termine par le lever du jour, en minutes, ou null.
export function sleepMinutes(ctx, day) {
  const bed = ctx.indicators.find(i => i.role === 'bedtime');
  const wake = ctx.indicators.find(i => i.role === 'wake');
  const w = wake && ctx.get(day, wake.id);
  if (!bed || !w) return null;
  const dsh = ctx.settings.dayStartHour;
  const up = timeToComparableMinutes(w, dsh);
  const sameDay = ctx.get(day, bed.id); // couché le matin, levé l'après-midi
  const before = ctx.get(addDays(day, -1), bed.id);
  let d = null;
  if (sameDay && timeToComparableMinutes(sameDay, dsh) < up) d = up - timeToComparableMinutes(sameDay, dsh);
  else if (before) d = up + 1440 - timeToComparableMinutes(before, dsh);
  return d !== null && d > 0 && d <= 16 * 60 ? d : null;
}

export function formatDuration(min) {
  const m = Math.round(min);
  return `${Math.floor(m / 60)}\u00a0h\u00a0${String(m % 60).padStart(2, '0')}`;
}

// --- Régularité : 5 jours sur 7 pendant 3 semaines (réglable) ------------------------
// État d'un indicateur sur une semaine TERMINÉE :
//   'kept'     objectif tenu
//   'missed'   même en complétant les jours vides, il ne pouvait plus l'être
//   'unknown'  pas assez de saisies ou suivi une partie de la semaine : on ne conclut pas
//   null       hors suivi, sans objectif, ou indicateur mensuel
export function weekStatus(ctx, ind, week) {
  const freq = frequencyOf(ind);
  if (!ind.objective || freq === 'monthly') return null;
  const end = addDays(week, 6);
  const activeDays = daysBetween(week, end).filter(d => stateOn(ind, d) === 'active').length;
  if (!activeDays) return null;
  if (activeDays < 7) return 'unknown';
  const units = unitsOf(ctx, ind, week, end);
  if (freq === 'weekly') return { success: 'kept', fail: 'missed' }[units[0]?.outcome] || 'unknown';
  const success = units.filter(u => u.outcome === 'success').length;
  const fail = units.filter(u => u.outcome === 'fail').length;
  const min = ctx.settings.minDaysPerWeek;
  if (success >= min) return 'kept';
  return 7 - fail < min ? 'missed' : 'unknown';
}

// Critère global. Les semaines sans conclusion sont ignorées : elles ne valident et ne détruisent rien.
export function regularity(ctx) {
  const evaluable = ctx.indicators.some(i => currentState(i) === 'active' && i.objective && frequencyOf(i) !== 'monthly');
  const required = ctx.settings.weeksRequired;
  const weeks = [];
  const withObjective = ctx.indicators.filter(i => i.objective);
  const first = withObjective.reduce((m, i) => (!m || i.states[0].from < m ? i.states[0].from : m), null);
  for (let w = addDays(weekStart(ctx.today), -7); first && addDays(w, 6) >= first && weeks.length < required; w = addDays(w, -7)) {
    const statuses = withObjective.map(i => weekStatus(ctx, i, w)).filter(Boolean);
    if (!statuses.length || statuses.includes('unknown')) continue;
    weeks.unshift({ week: w, kept: statuses.every(s => s === 'kept') });
  }
  return { evaluable, required, weeks, met: evaluable && weeks.length === required && weeks.every(w => w.kept) };
}

// --- Observations -----------------------------------------------------------------
// Constats simples sur les 28 derniers jours. Aucune cause n'est avancée.
const MIN_UNITS = 7;      // en dessous, on ne dit rien
const NOTABLE_GAP = 20;   // points d'écart entre les deux dernières quinzaines

export function observations(ctx) {
  const from = addDays(ctx.today, -27), mid = addDays(ctx.today, -14);
  const active = ctx.indicators.filter(i => currentState(i) === 'active' && frequencyOf(i) === 'daily');
  const rows = active.map(ind => {
    const all = tally(ctx, from, ctx.today, [ind]);
    const old = tally(ctx, from, mid, [ind]);
    const recent = tally(ctx, addDays(mid, 1), ctx.today, [ind]);
    const gap = old.evaluated >= 5 && recent.evaluated >= 5 ? successRate(recent) - successRate(old) : null;
    return { ind, all, old, recent, gap };
  });
  const best = (list, score) => list.reduce((m, r) => (!m || score(r) > score(m) ? r : m), null);
  const out = [];
  const regular = best(rows.filter(r => r.all.evaluated >= MIN_UNITS), r => r.all.success / r.all.evaluated);
  if (regular && successRate(regular.all) >= 50) {
    out.push({ title: 'Le plus régulier', ind: regular.ind, text: `${regular.all.success} réussites sur ${regular.all.evaluated} jours renseignés.` });
  }
  const least = best(rows.filter(r => r.all.expected >= MIN_UNITS), r => 1 - r.all.filled / r.all.expected);
  if (least && fillRate(least.all) < 80) {
    out.push({ title: 'Le moins renseigné', ind: least.ind, text: `${least.all.filled} saisies sur ${least.all.expected} jours suivis.` });
  }
  const gapText = r => `${successRate(r.old)}\u00a0% de réussite, puis ${successRate(r.recent)}\u00a0% sur les 14 derniers jours.`;
  const up = best(rows.filter(r => r.gap >= NOTABLE_GAP && r.gap !== null), r => r.gap);
  if (up) out.push({ title: 'En progrès', ind: up.ind, text: gapText(up) });
  const down = best(rows.filter(r => r.gap !== null && r.gap <= -NOTABLE_GAP), r => -r.gap);
  if (down) out.push({ title: 'En recul', ind: down.ind, text: gapText(down) });
  for (const p of PILLARS) {
    const t = tally(ctx, from, ctx.today, active.filter(i => i.pillar === p.id));
    if (t.expected >= MIN_UNITS && fillRate(t) < 50) {
      out.push({ title: 'Pilier à regarder', pillar: p, text: `Renseigné à ${fillRate(t)}\u00a0% seulement : difficile d'en dire plus.` });
    } else if (t.evaluated >= MIN_UNITS && successRate(t) < 50) {
      out.push({ title: 'Pilier à regarder', pillar: p, text: `${t.success} objectifs atteints sur ${t.evaluated} évalués.` });
    }
  }
  return out;
}


// =============================================================
// today.js — Écran Aujourd'hui : la saisie quotidienne.
// =============================================================
import {
  PILLARS, addDays, formatDayLong, stateOn, evaluate, formatObjective, formatValue,
  validateValue, periodBounds, weekStart,
} from './model.js';
import { aggregate, entriesOf, frequencyOf, sleepMinutes, formatDuration } from './stats.js';
import { state, today, valueOf, statsContext, findIndicator, categoriesOf, saveEntry, saveSettings, priorityFor } from './store.js';
import { $, esc, toast } from './ui.js';

const activeOn = day => state.data.indicators.filter(i => stateOn(i, day) === 'active');

// Saisies de la semaine ou du mois en cours pour un indicateur non quotidien.
function periodSoFar(ind, day) {
  const [from, to] = periodBounds(frequencyOf(ind), day);
  return entriesOf(statsContext(), ind, from, to);
}
const isFilled = (ind, day) =>
  (frequencyOf(ind) === 'daily' ? valueOf(day, ind.id) !== null : periodSoFar(ind, day).length > 0);

function control(ind, value) {
  const id = esc(ind.id), name = esc(ind.name);
  const outcome = evaluate(ind, value, state.data.settings.dayStartHour);
  const choice = (v, label) => `<button class="seg ${value === v ? `on ${frequencyOf(ind) === 'daily' ? outcome || '' : ''}` : ''}"
    data-action="set" data-id="${id}" data-v="${v}" aria-pressed="${value === v}" aria-label="${name} : ${label}">${label}</button>`;
  switch (ind.type) {
    case 'bool': return choice(true, 'Oui') + choice(false, 'Non');
    case 'scale': return [1, 2, 3, 4, 5].map(n => choice(n, n)).join('');
    case 'number': return `
      <button class="seg" data-action="step" data-id="${id}" data-v="-1" aria-label="${name} : retirer 1">−</button>
      <input type="number" inputmode="decimal" min="0" step="any" data-input="entry" data-id="${id}" value="${value ?? ''}" placeholder="–" aria-label="${name}">
      <button class="seg" data-action="step" data-id="${id}" data-v="1" aria-label="${name} : ajouter 1">+</button>`;
    case 'time': return `
      <input type="time" data-input="entry" data-id="${id}" value="${value ?? ''}" aria-label="${name}">
      <span data-live="clear-${id}">${value === null
        ? `<button class="seg" data-action="now" data-id="${id}" aria-label="${name} : maintenant">Maint.</button>`
        : `<button class="seg" data-action="clear" data-id="${id}" aria-label="${name} : effacer">Effacer</button>`}</span>`;
    default: return '';
  }
}

function hint(ind, value) {
  const freq = frequencyOf(ind);
  if (freq !== 'daily') {
    const soFar = aggregate(ind, periodSoFar(ind, state.day));
    const label = freq === 'weekly' ? 'Cette semaine' : 'Ce mois';
    return `${label} : ${esc(formatValue(ind, soFar))}${ind.objective ? ` · ${esc(formatObjective(ind))}` : ''}`;
  }
  if (!ind.objective) return ind.unit ? esc(ind.unit) : '';
  const mark = { success: '<b class="good">✓ atteint</b> · ', fail: '<b class="bad">✗ manqué</b> · ' }[evaluate(ind, value, state.data.settings.dayStartHour)] || '';
  return `${mark}Objectif : ${esc(formatObjective(ind))}`;
}

function indicatorRow(ind) {
  const value = valueOf(state.day, ind.id);
  return `<div class="ind ${ind.type}" data-ind="${esc(ind.id)}">
    <div class="ind-text">
      <button class="ind-name" data-action="show-indicator" data-id="${esc(ind.id)}">${esc(ind.name)}</button>
      <div class="ind-hint" data-live="hint-${esc(ind.id)}">${hint(ind, value)}</div>
    </div>
    <div class="ctrl">${control(ind, value)}</div>
  </div>`;
}

function categoryBlock(cat, inds) {
  const day = state.day;
  const open = !state.data.settings.collapsed.includes(cat.id);
  const sleep = cat.id === 'nafs.sommeil' ? sleepMinutes(statsContext(), day) : null;
  return `<section class="cat">
    <button class="cat-head" data-action="toggle-category" data-id="${esc(cat.id)}" aria-expanded="${open}">
      <span>${esc(cat.name)}</span>
      <span class="count" data-live="cat-${esc(cat.id)}">${sleep ? `${formatDuration(sleep)} de sommeil · ` : ''}${inds.filter(i => isFilled(i, day)).length}/${inds.length}</span>
    </button>
    ${open ? inds.map(indicatorRow).join('') : ''}
  </section>`;
}

function pillarBlock(p, active) {
  const inds = active.filter(i => i.pillar === p.id);
  const groups = [...categoriesOf(p.id), { id: `${p.id}.autres`, name: 'Sans sous-catégorie' }]
    .map(c => [c, inds.filter(i => (i.category ?? `${p.id}.autres`) === c.id)]);
  const used = groups.filter(([, list]) => list.length);
  const idle = groups.filter(([c, list]) => !list.length && c.id !== `${p.id}.autres`).map(([c]) => c.name);
  return `<article class="pillar ${inds.length ? '' : 'waiting'}">
    <header class="pillar-head">
      <h2>${esc(p.name)}</h2><span class="ar" lang="ar" dir="rtl">${p.ar}</span><span class="label">${esc(p.label)}</span>
      <span class="count" data-live="pillar-${p.id}">${inds.length ? `${inds.filter(i => isFilled(i, state.day)).length}/${inds.length}` : 'en attente'}</span>
    </header>
    ${used.map(([c, list]) => categoryBlock(c, list)).join('')}
    ${idle.length ? `<button class="idle" data-action="manage-pillar" data-id="${p.id}">
      <span>${inds.length ? 'Sans indicateur actif : ' : ''}${esc(idle.join(', '))}</span><span class="link">Choisir</span></button>` : ''}
  </article>`;
}

export function renderToday() {
  const day = state.day;
  const isToday = day === today();
  const active = activeOn(day);
  const priority = priorityFor(weekStart(day));
  return `
    <section class="daybar">
      <button class="nav" data-action="day" data-v="-1" aria-label="Jour précédent">‹</button>
      <div class="center">
        <h1>${esc(formatDayLong(day).replace(` ${today().slice(0, 4)}`, ''))}</h1>
        <div class="sub"><span data-live="count">${active.filter(i => isFilled(i, day)).length} sur ${active.length} renseignés</span>${isToday ? '' : ' · <button class="link" data-action="go-today">revenir à aujourd\'hui</button>'}</div>
      </div>
      <button class="nav" data-action="day" data-v="1" aria-label="Jour suivant" ${isToday ? 'disabled' : ''}>›</button>
    </section>
    ${priority ? `<p class="priority"><span>Priorité de la semaine</span>${esc(priority)}</p>` : ''}
    ${active.length ? '' : '<p class="empty">Aucun indicateur n\'était suivi ce jour-là.</p>'}
    <div class="pillar-list">${PILLARS.map(p => pillarBlock(p, active)).join('')}</div>`;
}

async function setValue(id, value) {
  await saveEntry(state.day, id, value);
  state.render();
}

// Saisie au clavier ou à la molette de l'iPhone : on enregistre sans reconstruire l'écran,
// sinon le sélecteur d'heure se fermerait à chaque cran.
export async function saveInput(el) {
  const ind = findIndicator(el.dataset.id);
  if (el.validity.badInput) { toast('Valeur non reconnue.'); return; }
  const value = el.value === '' ? null : ind.type === 'number' ? Number(el.value) : el.value;
  if (value !== null && !validateValue(ind.type, value)) {
    toast('Nombre positif, deux décimales au plus.');
    el.value = valueOf(state.day, ind.id) ?? '';
    return;
  }
  await saveEntry(state.day, ind.id, value);
  const fresh = document.createElement('template');
  fresh.innerHTML = renderToday();
  for (const part of fresh.content.querySelectorAll('[data-live]')) {
    const old = $(`#screen [data-live="${CSS.escape(part.dataset.live)}"]`);
    if (old && old.innerHTML !== part.innerHTML) old.innerHTML = part.innerHTML;
  }
}

export const todayActions = {
  day(el) {
    const next = addDays(state.day, Number(el.dataset.v));
    if (next <= today()) { state.day = next; state.render(); }
  },
  'go-today'() { state.day = today(); state.render(); },
  async set(el) {
    const { id, v } = el.dataset;
    const value = findIndicator(id).type === 'bool' ? v === 'true' : Number(v);
    await setValue(id, valueOf(state.day, id) === value ? null : value); // 2e appui = effacer
  },
  async step(el) {
    const { id, v } = el.dataset;
    const next = Math.round(((valueOf(state.day, id) ?? 0) + Number(v)) * 100) / 100;
    await setValue(id, Math.max(0, next));
  },
  now: el => setValue(el.dataset.id, new Date().toTimeString().slice(0, 5)),
  clear: el => setValue(el.dataset.id, null),
  async 'toggle-category'(el) {
    const { id } = el.dataset, { collapsed } = state.data.settings;
    await saveSettings({ collapsed: collapsed.includes(id) ? collapsed.filter(c => c !== id) : [...collapsed, id] });
    state.render();
  },
  'show-indicator'(el) {
    state.settings = null;
    state.tab = 'progress';
    state.progress.ind = el.dataset.id;
    state.render(true);
  },
};

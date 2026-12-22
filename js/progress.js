// =============================================================
// progress.js — Écran Progression : tableau de bord, pilier, indicateur.
// =============================================================
import {
  PILLARS, FREQUENCY_LABELS, TYPE_LABELS, addDays, weekStart, periodBounds, currentState, stateOn,
  evaluate, formatObjective, formatValue, formatNumber, minutesToTime,
} from './model.js';
import * as S from './stats.js';
import { state, today, statsContext, findIndicator, categoriesOf } from './store.js';
import { esc, fmtDay, fmtShort, fmtWeekday, fmtMonth, pct, plural, deltaText, fmtAverage, fmtAverageDelta } from './ui.js';
import { chart, niceTicks } from './charts.js';

const PERIODS = [['7', '7 j'], ['30', '30 j'], ['90', '90 j'], ['week', 'Semaine'], ['month', 'Mois']];
export const STATE_LABELS = { active: 'Actif', paused: 'En pause', archived: 'Archivé' };
const PERCENT_AXIS = { min: 0, max: 100, ticks: [0, 50, 100].map(v => ({ v, label: `${v} %` })) };
const pillarOf = id => PILLARS.find(p => p.id === id);
const selected = value => (value ? 'aria-pressed="true"' : 'aria-pressed="false"');

function periodBar(range) {
  const { period, offset } = state.progress;
  const label = period === 'month' ? fmtMonth(range.from) : `${fmtShort(range.from)} – ${fmtDay(range.to)}`;
  return `<div class="chips" role="group" aria-label="Période">
      ${PERIODS.map(([v, l]) => `<button data-action="period" data-v="${v}" ${selected(v === period)}>${l}</button>`).join('')}
    </div>
    <div class="range">
      <button class="nav" data-action="shift-period" data-v="1" aria-label="Période précédente">‹</button>
      <span>${esc(label)}</span>
      <button class="nav" data-action="shift-period" data-v="-1" aria-label="Période suivante" ${offset ? '' : 'disabled'}>›</button>
    </div>`;
}

function figure(label, value, detail, delta) {
  return `<div class="figure"><dt>${label}</dt><dd>${value}</dd><p>${detail}${delta ? `<br><span class="delta">${delta}</span>` : ''}</p></div>`;
}

function figures(ctx, range, inds) {
  const now = S.tally(ctx, range.from, range.to, inds), before = S.tally(ctx, range.prevFrom, range.prevTo, inds);
  const vs = (a, b) => (deltaText(a, b) ? `${deltaText(a, b)} par rapport à avant` : '');
  const active = inds.filter(i => currentState(i) === 'active');
  return `<dl class="figures">
    ${figure('Réussite', pct(S.successRate(now)), now.evaluated ? `${now.success} objectifs atteints sur ${now.evaluated} évalués` : 'Aucun objectif évalué sur cette période', vs(S.successRate(now), S.successRate(before)))}
    ${figure('Renseignement', pct(S.fillRate(now)), now.expected ? `${now.filled} saisies sur ${now.expected} attendues` : 'Rien d\'attendu sur cette période', vs(S.fillRate(now), S.fillRate(before)))}
    ${figure('Indicateurs actifs', active.length, `dont ${active.filter(i => i.objective).length} avec objectif`)}
    ${figure('Reprises', S.countResumptions(ctx, range.from, range.to, inds), 'réussir après un jour manqué')}
  </dl>
  <p class="note">Un jour non renseigné n'est pas un échec : il compte dans le renseignement, jamais dans la réussite. La journée en cours n'entre dans le renseignement qu'une fois finie. « Avant » désigne la période précédente de même durée (${fmtShort(range.prevFrom)} – ${fmtShort(range.prevTo)}).</p>`;
}

function dailyCharts(ctx, range, inds) {
  const days = S.daySeries(ctx, range.from, range.to, inds);
  return chart({
    id: 'day-success', title: 'Objectifs atteints, jour par jour', ...PERCENT_AXIS,
    points: days.map(d => ({ label: fmtShort(d.day), y: S.successRate(d), tip: `${fmtWeekday(d.day)} : ${d.evaluated ? `${pct(S.successRate(d))} (${d.success} sur ${d.evaluated})` : 'rien d\'évalué'}` })),
  }) + chart({
    id: 'day-fill', title: 'Saisies faites, jour par jour', kind: 'bars', height: 110, quiet: true, ...PERCENT_AXIS,
    points: days.map(d => ({ label: fmtShort(d.day), y: S.fillRate(d), tip: `${fmtWeekday(d.day)} : ${d.expected ? `${pct(S.fillRate(d))} (${d.filled} sur ${d.expected})` : d.day === ctx.today ? 'journée en cours' : 'aucun suivi'}` })),
  });
}

function weeklyChart(ctx, inds) {
  const weeks = S.weekSeries(ctx, 8, inds);
  const max = Math.max(4, ...weeks.map(w => w.success));
  const ticks = niceTicks(0, max, 3);
  return chart({
    id: 'week-success', title: 'Objectifs atteints, sur 8 semaines', kind: 'bars', height: 140, min: 0, max: ticks.at(-1),
    ticks: ticks.map(v => ({ v, label: formatNumber(v) })),
    points: weeks.map((w, i) => ({
      label: fmtShort(w.week).replace('.', ''), y: w.evaluated ? w.success : null,
      tip: `Semaine du ${fmtShort(w.week)}${i === 7 ? ' (en cours)' : ''} : ${w.evaluated ? `${w.success} atteints sur ${w.evaluated} évalués` : 'rien d\'évalué'}`,
    })),
  });
}

const meter = (label, rate, detail, cls) => `<div class="meter ${cls}"><span>${label}</span>
  <i><b style="width:${rate ?? 0}%"></b></i><span class="num">${pct(rate)}<small>${detail}</small></span></div>`;

function pillarComparison(ctx, range) {
  return `<section class="block"><h2>Les sept piliers</h2>
    ${PILLARS.map(p => {
      const inds = ctx.indicators.filter(i => i.pillar === p.id);
      const now = S.tally(ctx, range.from, range.to, inds), before = S.tally(ctx, range.prevFrom, range.prevTo, inds);
      const delta = deltaText(S.successRate(now), S.successRate(before));
      return `<button class="pillar-row" data-action="pick-pillar" data-id="${p.id}">
        <span class="pillar-title">${esc(p.name)}<span class="delta">${delta ? `réussite ${delta}` : ''}</span></span>
        ${now.expected || now.evaluated
          ? meter('Réussite', S.successRate(now), `${now.success}/${now.evaluated}`, 'main') + meter('Renseigné', S.fillRate(now), `${now.filled}/${now.expected}`, 'quiet')
          : '<span class="muted">Aucun suivi sur cette période</span>'}
      </button>`;
    }).join('')}
  </section>`;
}

function observationsBlock(ctx, pillarId) {
  const list = S.observations(ctx).filter(o => pillarId === 'all' || (o.ind || {}).pillar === pillarId || (o.pillar || {}).id === pillarId);
  return `<section class="block"><h2>Ce que montrent les 28 derniers jours</h2>
    ${list.length ? `<ul class="obs">${list.map(o => `<li><span class="kicker">${o.title}</span>
      <button class="link" data-action="${o.ind ? 'show-indicator' : 'pick-pillar'}" data-id="${esc(o.ind ? o.ind.id : o.pillar.id)}">${esc(o.ind ? o.ind.name : o.pillar.name)}</button>
      <span>${esc(o.text)}</span></li>`).join('')}</ul><p class="note">De simples constats sur tes saisies. Ils ne disent rien des causes.</p>`
      : '<p class="empty">Rien de marquant pour l\'instant. Il faut au moins 7 jours de suivi sur un indicateur pour en dire quelque chose.</p>'}
  </section>`;
}

function indicatorLine(ctx, ind, range) {
  const now = S.describeValues(ctx, ind, range.from, range.to);
  const before = S.describeValues(ctx, ind, range.prevFrom, range.prevTo);
  const t = S.tally(ctx, range.from, range.to, [ind]);
  const st = currentState(ind);
  const summary = !now ? 'aucune saisie'
    : t.evaluated ? `${t.success} sur ${t.evaluated} atteints`
      : `${ind.type === 'bool' ? '' : 'moyenne '}${fmtAverage(ind, now.average)}`;
  const trend = now && before ? fmtAverageDelta(ind, now.average, before.average) : '';
  return `<button class="line-item" data-action="show-indicator" data-id="${esc(ind.id)}">
    <span>${esc(ind.name)}<small>${st === 'active' ? esc(formatObjective(ind)) : STATE_LABELS[st]}</small></span>
    <span class="right">${esc(summary)}<small>${esc(trend)}</small></span></button>`;
}

function pillarDetail(ctx, range, pillarId) {
  const all = ctx.indicators.filter(i => i.pillar === pillarId);
  // En pause ou archivé : montré seulement s'il a un passé à consulter.
  const shown = all.filter(i => currentState(i) === 'active' || S.entriesOf(ctx, i, '2000-01-01', ctx.today).length);
  const groups = [...categoriesOf(pillarId), { id: null, name: 'Sans sous-catégorie' }];
  return `<section class="block"><h2>Sous-catégories</h2>
    ${groups.map(c => [c, shown.filter(i => (i.category ?? null) === c.id)])
      .filter(([c, list]) => c.id || list.length)
      .map(([c, list]) => `<h3>${esc(c.name)}</h3>${list.length ? list.map(i => indicatorLine(ctx, i, range)).join('') : '<p class="muted small">Aucun indicateur actif</p>'}`).join('')}
    <button class="btn" data-action="manage-pillar" data-id="${pillarId}">Choisir les indicateurs de ce pilier</button>
  </section>`;
}

// --- Un indicateur -----------------------------------------------------------
function dayGrid(ctx, ind, range) {
  const first = weekStart(range.from), last = addDays(weekStart(range.to), 6);
  const cells = S.daysBetween(first, last).map(day => {
    const inside = day >= range.from && day <= range.to;
    const followed = inside && stateOn(ind, day) === 'active' && day <= ctx.today;
    const value = followed ? ctx.get(day, ind.id) : null;
    const outcome = S.frequencyOf(ind) === 'daily' ? evaluate(ind, value, ctx.settings.dayStartHour) : null;
    const text = !followed ? 'hors suivi' : value === null ? 'non renseigné' : formatValue(ind, value);
    const mark = !followed ? '' : value === null ? '·' : outcome === 'success' ? '✓' : outcome === 'fail' ? '✗' : value ? 'Oui' : 'Non';
    return `<button class="cell ${followed ? (value === null ? 'void' : outcome || 'seen') : 'off'}" ${followed ? `data-action="open-day" data-v="${day}"` : 'disabled'} aria-label="${fmtWeekday(day)} : ${text}">
      <small>${inside ? Number(day.slice(8)) : ''}</small>${mark}</button>`;
  });
  return `<figure class="chart"><figcaption>Jour par jour</figcaption>
    <div class="grid7" aria-hidden="true">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(l => `<span>${l}</span>`).join('')}</div>
    <div class="grid7">${cells.join('')}</div>
    <p class="legend">${ind.objective ? '✓ atteint &nbsp; ✗ manqué &nbsp; ' : ''}· non renseigné &nbsp; case vide : hors suivi</p></figure>`;
}

function valueChart(ctx, ind, range) {
  const dsh = ctx.settings.dayStartHour;
  const show = v => (ind.type === 'time' ? minutesToTime(v) : ind.type === 'scale' ? `${v}` : formatNumber(v));
  const obj = ind.objective;
  const target = obj && obj.target !== undefined ? { v: S.toNumber(ind, obj.target, dsh), label: `Objectif : ${formatObjective(ind)}` } : null;
  const freq = S.frequencyOf(ind);
  let points, title = ind.type === 'number' ? `Valeurs saisies${ind.unit ? ` (${ind.unit})` : ''}` : 'Valeurs saisies';

  if (ind.type === 'number' && freq !== 'daily' && obj) { // l'objectif porte sur le total de la période
    title = `Total par ${freq === 'weekly' ? 'semaine' : 'mois'}${ind.unit ? ` (${ind.unit})` : ''}`;
    points = [];
    for (let [s, e] = periodBounds(freq, range.from); s <= range.to; [s, e] = periodBounds(freq, addDays(e, 1))) {
      const v = S.aggregate(ind, S.entriesOf(ctx, ind, s, e));
      points.push({ label: fmtShort(s), y: v, tip: `${freq === 'weekly' ? `Semaine du ${fmtShort(s)}` : fmtMonth(s)}${e >= ctx.today ? ' (en cours)' : ''} : ${v === null ? 'non renseigné' : formatValue(ind, v)}` });
    }
  } else {
    const values = new Map(S.entriesOf(ctx, ind, range.from, range.to).map(e => [e.day, e.value]));
    points = S.daysBetween(range.from, range.to).map(day => {
      const v = values.get(day) ?? null;
      return { label: fmtShort(day), y: v === null ? null : S.toNumber(ind, v, dsh), tip: `${fmtWeekday(day)} : ${v === null ? 'pas de saisie' : formatValue(ind, v)}` };
    });
  }
  const ys = points.map(p => p.y).filter(v => v !== null);
  if (!ys.length) return chart({ title, points });
  const all = target ? [...ys, target.v] : ys;
  const lo = Math.min(...all), hi = Math.max(...all);
  if (ind.type === 'scale') return chart({ id: 'value', title, points, target, min: 1, max: 5, ticks: [1, 2, 3, 4, 5].map(v => ({ v, label: String(v) })) });
  if (ind.type === 'time') {
    const step = hi - lo > 480 ? 240 : hi - lo > 180 ? 120 : 60;
    const min = Math.floor(lo / step) * step, max = Math.max(min + step, Math.ceil(hi / step) * step);
    const ticks = [];
    for (let v = min; v <= max; v += step) ticks.push({ v, label: show(v) });
    return chart({ id: 'value', title, points, target, min, max, ticks });
  }
  // Quantités : barres depuis zéro. Valeurs groupées loin de zéro (un poids) : ligne, échelle affichée.
  const far = lo > hi * 0.6 && ys.length > 1 && freq !== 'daily' && !obj;
  const ticks = niceTicks(far ? lo : 0, hi || 1);
  return chart({ id: 'value', title, points, target, kind: far ? 'line' : 'bars', min: ticks[0], max: ticks.at(-1), ticks: ticks.map(v => ({ v, label: show(v) })) });
}

function weeksStrip(ctx, ind) {
  const n = Math.max(4, ctx.settings.weeksRequired);
  const weeks = Array.from({ length: n }, (_, i) => addDays(weekStart(ctx.today), -7 * (n - i)));
  const text = { kept: 'tenue', missed: 'manquée', unknown: 'pas assez suivie' };
  if (S.weekStatus(ctx, { ...ind, states: [{ state: 'active', from: '2000-01-01', to: null }] }, weeks[0]) === null) return '';
  return `<section class="block"><h2>Régularité</h2>
    <p class="note">${S.frequencyOf(ind) === 'daily' ? `Une semaine est tenue avec ${ctx.settings.minDaysPerWeek} jours réussis sur 7.` : 'Une semaine est tenue si l\'objectif hebdomadaire est atteint.'}</p>
    <ul class="weeks">${weeks.map(w => { const s = S.weekStatus(ctx, ind, w); return `<li class="${s || ''}"><span>${fmtShort(w)}</span><b>${text[s] || 'hors suivi'}</b></li>`; }).join('')}</ul>
  </section>`;
}

function indicatorDetail(ctx, ind) {
  const range = S.periodRange(state.progress.period, state.progress.offset, ctx.today);
  const now = S.describeValues(ctx, ind, range.from, range.to), before = S.describeValues(ctx, ind, range.prevFrom, range.prevTo);
  const t = S.tally(ctx, range.from, range.to, [ind]);
  const entries = S.entriesOf(ctx, ind, '2000-01-01', ctx.today).reverse();
  const cat = state.data.categories.find(c => c.id === ind.category);
  return `<button class="back" data-action="close-indicator">‹ Tableau de bord</button>
    <header class="screen-head"><p class="kicker">${esc(pillarOf(ind.pillar).name)}${cat ? ` · ${esc(cat.name)}` : ''}</p><h1>${esc(ind.name)}</h1>
      <p class="sub">${TYPE_LABELS[ind.type]} · ${FREQUENCY_LABELS[S.frequencyOf(ind)]} · ${STATE_LABELS[currentState(ind)]} · ${ind.objective ? `Objectif : ${esc(formatObjective(ind))}` : 'En observation'}</p>
      <button class="link" data-action="edit-indicator" data-id="${esc(ind.id)}">Modifier</button></header>
    ${periodBar(range)}
    <dl class="figures">
      ${figure('Réussite', pct(S.successRate(t)), t.evaluated ? `${t.success} sur ${t.evaluated}` : ind.objective ? 'rien d\'évalué' : 'sans objectif')}
      ${figure('Renseignement', pct(S.fillRate(t)), t.expected ? `${t.filled} sur ${t.expected}` : 'rien d\'attendu')}
      ${ind.type === 'bool' && ind.objective ? figure('Reprises', S.countResumptions(ctx, range.from, range.to, [ind]), 'réussir après un jour manqué')
        : figure(ind.type === 'bool' ? 'Part de Oui' : 'Moyenne', now ? esc(fmtAverage(ind, now.average).replace(' de Oui', '')) : '—', now ? plural(now.count, 'saisie') : 'aucune saisie', now && before ? fmtAverageDelta(ind, now.average, before.average) : '')}
      ${ind.type === 'number' ? figure('Total', now ? esc(formatValue(ind, now.sum)) : '—', 'sur la période') : ''}
    </dl>
    ${ind.type === 'bool' ? dayGrid(ctx, ind, range) : valueChart(ctx, ind, range)}
    ${weeksStrip(ctx, ind)}
    <section class="block"><h2>Historique</h2>
      ${entries.length ? `<details class="table" data-keep="entries"><summary>${plural(entries.length, 'saisie')}</summary><ul>${entries.map(e => `<li><button class="link" data-action="open-day" data-v="${e.day}">${fmtDay(e.day)}</button> : ${esc(formatValue(ind, e.value))}</li>`).join('')}</ul></details>` : '<p class="muted">Aucune saisie pour l\'instant.</p>'}
      <ul class="plain">${[...ind.states].reverse().map(p => `<li>${STATE_LABELS[p.state]} ${p.to ? `du ${fmtDay(p.from)} au ${fmtDay(addDays(p.to, -1))}` : `depuis le ${fmtDay(p.from)}`}</li>`).join('')}</ul>
    </section>`;
}

export function renderProgress() {
  const ctx = statsContext();
  const { period, offset, pillar, ind } = state.progress;
  if (ind && findIndicator(ind)) return indicatorDetail(ctx, findIndicator(ind));
  const range = S.periodRange(period, offset, today());
  const inds = pillar === 'all' ? ctx.indicators : ctx.indicators.filter(i => i.pillar === pillar);
  return `
    <header class="screen-head"><h1>${pillar === 'all' ? 'Progression' : esc(pillarOf(pillar).name)}</h1>${pillar === 'all' ? '' : `<p class="sub">${esc(pillarOf(pillar).label)}</p>`}</header>
    <div class="chips pillars" role="group" aria-label="Pilier">
      <button data-action="pick-pillar" data-id="all" ${selected(pillar === 'all')}>Tous</button>
      ${PILLARS.map(p => `<button data-action="pick-pillar" data-id="${p.id}" ${selected(p.id === pillar)}>${esc(p.name)}</button>`).join('')}
    </div>
    ${periodBar(range)}
    ${figures(ctx, range, inds)}
    ${dailyCharts(ctx, range, inds)}
    ${pillar === 'all' ? pillarComparison(ctx, range) : pillarDetail(ctx, range, pillar)}
    ${weeklyChart(ctx, inds)}
    ${observationsBlock(ctx, pillar)}`;
}

export const progressActions = {
  period(el) { Object.assign(state.progress, { period: el.dataset.v, offset: 0 }); state.render(); },
  'shift-period'(el) { state.progress.offset = Math.max(0, state.progress.offset + Number(el.dataset.v)); state.render(); },
  'pick-pillar'(el) { Object.assign(state.progress, { pillar: el.dataset.id, ind: null }); state.render(true); },
  'close-indicator'() { state.progress.ind = null; state.render(true); },
  'open-day'(el) { state.day = el.dataset.v; state.tab = 'today'; state.render(true); },
};

// =============================================================
// sunday.js — Écran Dimanche : le bilan de la semaine.
// =============================================================
import { PILLARS, addDays, weekStart, evaluate, stateOn, formatObjective, formatValue } from './model.js';
import * as S from './stats.js';
import { REVIEW_FIELDS } from './backup.js';
import { state, statsContext, reviewOf, priorityFor, saveReview } from './store.js';
import { esc, fmtShort, fmtDay, fmtWeekday, pct, plural, deltaText, fmtAverage, fmtAverageDelta } from './ui.js';

const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DECISIONS = [['', 'Pas de décision'], ['continue', 'Continuer tel quel'], ['add', 'Ajouter un objectif'], ['lighten', 'Alléger'], ['restart', 'Reprendre plus simplement']];
const TAZKIYA = [
  ['tzControl', 'La maîtrise de soi', 'À quel moment ai-je tenu bon ?'],
  ['tzReactions', 'Mes réactions impulsives', 'Laquelle, et qu\'est-ce qui l\'a déclenchée ?'],
  ['tzCommitments', 'Mes engagements', 'Lesquels ai-je tenus ?'],
  ['tzRepairs', 'Mes erreurs', 'Laquelle ai-je reconnue ou réparée ?'],
  ['tzPatience', 'Patience et discipline', 'Où ai-je fait un effort ?'],
];
const isWritten = r => REVIEW_FIELDS.some(f => (r[f] || '').trim());

function daysStrip(ctx, ind, days) {
  return `<span class="strip" role="img" aria-label="${days.map(d => {
    const v = stateOn(ind, d) === 'active' && d <= ctx.today ? ctx.get(d, ind.id) : null;
    return `${fmtWeekday(d)} ${v === null ? 'non renseigné' : formatValue(ind, v)}`;
  }).join(', ')}">${days.map(d => {
    if (d > ctx.today || stateOn(ind, d) !== 'active') return '<i class="off">–</i>';
    const v = ctx.get(d, ind.id);
    const o = evaluate(ind, v, ctx.settings.dayStartHour);
    return v === null ? '<i class="void">·</i>' : o === 'success' ? '<i class="success">✓</i>' : '<i class="fail">✗</i>';
  }).join('')}</span>`;
}

function objectivesBlock(ctx, week, days) {
  const running = days[6] >= ctx.today;
  const inds = ctx.indicators.filter(i => i.objective && S.frequencyOf(i) !== 'monthly' && days.some(d => stateOn(i, d) === 'active'));
  if (!inds.length) return '<section class="block"><h2>Objectifs</h2><p class="empty">Aucun objectif suivi cette semaine. C\'est toi qui décides d\'en fixer un, dans Réglages.</p></section>';
  const min = ctx.settings.minDaysPerWeek;
  const rows = inds.map(ind => {
    const daily = S.frequencyOf(ind) === 'daily';
    const units = S.unitsOf(ctx, ind, week, days[6]);
    const success = units.filter(u => u.outcome === 'success').length;
    let status = running ? null : S.weekStatus(ctx, ind, week);
    if (running && daily && success >= min) status = 'kept';
    const soFar = S.aggregate(ind, S.entriesOf(ctx, ind, week, days[6]));
    return { ind, status: status || 'running', html: `<li><span>${esc(ind.name)}<small>Objectif : ${esc(formatObjective(ind))}</small></span>
      ${daily ? `${daysStrip(ctx, ind, days)}<b class="num">${success}/7</b>` : `<b class="num">${esc(formatValue(ind, soFar))}</b>`}</li>` };
  });
  const group = (status, title) => {
    const list = rows.filter(r => r.status === status);
    return list.length ? `<h3>${title}</h3><ul class="objectives">${list.map(r => r.html).join('')}</ul>` : '';
  };
  return `<section class="block"><h2>Objectifs</h2>
    <div class="objectives-head" aria-hidden="true"><span class="strip">${DAY_LETTERS.map(l => `<i>${l}</i>`).join('')}</span></div>
    ${group('kept', 'Réalisés')}${group('missed', 'Non réalisés')}${group('running', 'En cours')}${group('unknown', 'Pas assez renseignés pour conclure')}
    <p class="note">Un objectif quotidien est réalisé avec ${min} jours réussis sur 7. Un point (·) signifie non renseigné, pas manqué.</p></section>`;
}

function observedBlock(ctx, range) {
  const rows = ctx.indicators
    .filter(i => !i.objective)
    .map(ind => ({ ind, now: S.describeValues(ctx, ind, range.from, range.to), before: S.describeValues(ctx, ind, range.prevFrom, range.prevTo) }))
    .filter(r => r.now);
  if (!rows.length) return '';
  return `<section class="block"><h2>En observation</h2><ul class="objectives">${rows.map(({ ind, now, before }) => `<li>
    <span>${esc(ind.name)}<small>${plural(now.count, 'saisie')}</small></span>
    <span class="right">${ind.type === 'bool' ? `Oui ${now.sum} fois` : esc(fmtAverage(ind, now.average))}<small>${before ? esc(fmtAverageDelta(ind, now.average, before.average)) : ''}</small></span></li>`).join('')}</ul></section>`;
}

const field = (review, name, label, placeholder = '', rows = 1) => `<label class="field"><span>${label}</span>
  <textarea data-input="review" data-field="${name}" rows="${rows}" placeholder="${esc(placeholder)}">${esc(review[name] || '')}</textarea></label>`;

function regularityBlock(ctx, review) {
  const r = S.regularity(ctx);
  const kept = r.weeks.filter(w => w.kept).length;
  const text = !r.evaluable ? 'Aucun indicateur avec objectif n\'est actif : le critère n\'est pas évaluable.'
    : r.met ? `Critère atteint : tes objectifs ont été tenus ${ctx.settings.minDaysPerWeek} jours sur 7 pendant ${r.required} semaines. Tu peux ajouter un objectif si tu le souhaites.`
      : !r.weeks.length ? 'Aucune semaine n\'est encore assez renseignée pour conclure.'
        : `${kept} semaine${kept > 1 ? 's' : ''} tenue${kept > 1 ? 's' : ''} sur les ${r.required} dernières semaines assez renseignées.`;
  return `<section class="block"><h2>Régularité</h2>
    <ul class="weeks">${Array.from({ length: r.required }, (_, i) => { const w = r.weeks[i]; return `<li class="${w ? (w.kept ? 'kept' : 'missed') : ''}"><span>${w ? fmtShort(w.week) : 'à venir'}</span><b>${w ? (w.kept ? 'tenue' : 'manquée') : '·'}</b></li>`; }).join('')}</ul>
    <p>${text}</p>
    <label class="field"><span>Ma décision pour la suite</span><select data-input="review" data-field="decision">
      ${DECISIONS.map(([v, l]) => `<option value="${v}" ${(review.decision || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="note">L'application signale, toi seul décides. Une semaine trop peu renseignée est ignorée : elle ne valide rien et ne fait rien perdre.</p></section>`;
}

export function renderSunday() {
  const ctx = statsContext();
  const week = state.week, current = weekStart(ctx.today);
  const days = S.daysBetween(week, addDays(week, 6));
  const range = S.periodRange('week', (S.daysBetween(week, current).length - 1) / 7, ctx.today);
  const now = S.tally(ctx, range.from, range.to), before = S.tally(ctx, range.prevFrom, range.prevTo);
  const filledDays = days.filter(d => d <= ctx.today && ctx.indicators.some(i => stateOn(i, d) === 'active' && ctx.get(d, i.id) !== null)).length;
  const review = reviewOf(week) || {};
  const chosen = priorityFor(week);
  const past = state.data.sundays.filter(r => r.week !== week && isWritten(r)).sort((a, b) => (a.week < b.week ? 1 : -1));
  const delta = (a, b) => (deltaText(a, b) ? ` <span class="delta">${deltaText(a, b)}</span>` : '');
  const rows = PILLARS.map(p => {
    const inds = ctx.indicators.filter(i => i.pillar === p.id);
    return { p, now: S.tally(ctx, range.from, range.to, inds), before: S.tally(ctx, range.prevFrom, range.prevTo, inds) };
  }).filter(r => r.now.expected || r.now.evaluated);

  return `
    <section class="daybar">
      <button class="nav" data-action="week" data-v="-7" aria-label="Semaine précédente">‹</button>
      <div class="center"><h1>Bilan de la semaine</h1><div class="sub">${fmtShort(week)} – ${fmtDay(days[6])}${week === current ? ' · en cours' : ''}</div></div>
      <button class="nav" data-action="week" data-v="7" aria-label="Semaine suivante" ${week === current ? 'disabled' : ''}>›</button>
    </section>
    ${chosen ? `<p class="priority"><span>Priorité que tu avais choisie</span>${esc(chosen)}</p>` : ''}
    <section class="block"><h2>En bref</h2>
      <ul class="brief">
        <li><b>${filledDays} jour${filledDays > 1 ? 's' : ''} sur 7</b> avec au moins une saisie.</li>
        <li><b>${pct(S.fillRate(now))}</b> de renseignement (${now.filled} sur ${now.expected})${delta(S.fillRate(now), S.fillRate(before))}</li>
        <li><b>${pct(S.successRate(now))}</b> de réussite (${now.success} sur ${now.evaluated} évalués)${delta(S.successRate(now), S.successRate(before))}</li>
      </ul>
      ${rows.length ? `<table class="pillars-table"><thead><tr><th>Pilier</th><th>Renseigné</th><th>Réussite</th></tr></thead><tbody>
        ${rows.map(r => `<tr><th scope="row">${esc(r.p.name)}</th><td>${r.now.filled}/${r.now.expected}</td><td>${r.now.evaluated ? `${r.now.success}/${r.now.evaluated}${delta(S.successRate(r.now), S.successRate(r.before))}` : '—'}</td></tr>`).join('')}
      </tbody></table>` : ''}
      <p class="note">Écarts mesurés avec la semaine d'avant${week === current ? ', au même jour. La journée en cours entrera dans le renseignement une fois finie' : ''}.</p>
    </section>
    ${objectivesBlock(ctx, week, days)}
    ${observedBlock(ctx, range)}
    <section class="block"><h2>Ce que j'en retiens</h2><p class="note">Tout est facultatif et s'enregistre pendant que tu écris.</p>
      ${field(review, 'helped', 'Qu\'est-ce qui a bien fonctionné cette semaine ?', '', 3)}
      ${field(review, 'improve', 'Qu\'est-ce que je dois améliorer la semaine prochaine ?', '', 3)}
      ${field(review, 'win', 'Une réussite importante')}
      ${field(review, 'difficulty', 'Une difficulté qui revient')}
    </section>
    <section class="block"><details data-keep="tazkiya" ${TAZKIYA.some(([f]) => review[f]) ? 'open' : ''}><summary><h2>Tazkiya</h2></summary>
      <p class="note">Une réflexion, sans score.</p>${TAZKIYA.map(([f, l, p]) => field(review, f, l, p, 2)).join('')}</details></section>
    ${regularityBlock(ctx, review)}
    <section class="block"><h2>La semaine suivante</h2>
      ${field(review, 'priority', 'Ma priorité, une seule et concrète', 'Exemple : être couché avant 23 h du lundi au jeudi', 2)}
      <p class="note">Elle s'affichera en haut d'Aujourd'hui à partir du ${fmtDay(addDays(week, 7))}.</p></section>
    <section class="block"><h2>Bilans précédents</h2>
      ${past.length ? past.map(r => `<button class="line-item" data-action="go-week" data-v="${r.week}"><span>Semaine du ${fmtDay(r.week)}<small>${esc((r.win || r.helped || r.priority || r.improve || r.difficulty || 'Bilan écrit').slice(0, 90))}</small></span><span class="right">›</span></button>`).join('') : '<p class="muted">Tes prochains bilans écrits apparaîtront ici.</p>'}
    </section>`;
}

export const saveReviewInput = el => saveReview(state.week, { [el.dataset.field]: el.value });

export const sundayActions = {
  week(el) {
    const next = addDays(state.week, Number(el.dataset.v));
    if (next <= statsContext().today) { state.week = next; state.render(true); }
  },
  'go-week'(el) { state.week = el.dataset.v; state.render(true); },
};

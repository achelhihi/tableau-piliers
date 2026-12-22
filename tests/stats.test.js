import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/stats.js';
import { DEFAULT_SETTINGS, addDays, minutesToTime } from '../js/model.js';

// Lundi 4 janvier 2027. ctx construit à partir de { idIndicateur: { jour: valeur } }.
const MON = '2027-01-04';
const d = n => addDays(MON, n);
const YES = { op: '=', target: true };
const ind = (id, extra = {}) => ({
  id, name: id, pillar: 'din', type: 'bool', frequency: 'daily', objective: YES,
  states: [{ state: 'active', from: MON, to: null }], ...extra,
});
const ctx = (indicators, values, today, settings = {}) => ({
  indicators, today, settings: { ...DEFAULT_SETTINGS, ...settings },
  get: (day, id) => values[id]?.[day] ?? null,
});
// '1' = Oui, '0' = Non, '.' = non renseigné
const days = (pattern, start = 0) => Object.fromEntries([...pattern].map((c, i) => [d(start + i), c === '.' ? null : c === '1']));

test('un jour vide baisse le renseignement, jamais la réussite', () => {
  const c = ctx([ind('a')], { a: days('11.0...') }, d(7));
  const t = S.tally(c, MON, d(6));
  assert.deepEqual(t, { expected: 7, filled: 3, evaluated: 3, success: 2 });
  assert.equal(S.fillRate(t), 43);
  assert.equal(S.successRate(t), 67);
});

test('sans donnée, les taux sont inconnus et non égaux à zéro', () => {
  const t = S.tally(ctx([], {}, d(7)), MON, d(6));
  assert.equal(S.fillRate(t), null);
  assert.equal(S.successRate(t), null);
});

test('la journée en cours : réussite comptée, renseignement pas encore', () => {
  assert.equal(S.tally(ctx([ind('a')], {}, MON), MON, d(6)).expected, 0);
  assert.deepEqual(S.tally(ctx([ind('a')], { a: days('1') }, MON), MON, d(6)), { expected: 0, filled: 0, evaluated: 1, success: 1 });
});

test('observation : compte dans le renseignement, pas dans la réussite', () => {
  const t = S.tally(ctx([ind('a', { objective: null })], { a: days('0000000') }, d(7)), MON, d(6));
  assert.deepEqual(t, { expected: 7, filled: 7, evaluated: 0, success: 0 });
});

test('pause et archivage sont exclus, même avec des saisies', () => {
  const states = [{ state: 'active', from: MON, to: d(2) }, { state: 'paused', from: d(2), to: d(5) }, { state: 'archived', from: d(5), to: null }];
  const t = S.tally(ctx([ind('a', { states })], { a: days('1100000') }, d(7)), MON, d(6));
  assert.deepEqual(t, { expected: 2, filled: 2, evaluated: 2, success: 2 });
});

test('hebdomadaire : une seule unité par semaine terminée, les nombres s\'additionnent', () => {
  const sport = ind('s', { type: 'number', frequency: 'weekly', objective: { op: '>=', target: 90 } });
  const values = { s: { [d(1)]: 45, [d(4)]: 50, [d(8)]: 10 } };
  assert.deepEqual(S.unitsOf(ctx([sport], values, d(9)), sport, MON, d(13)), [{ day: d(6), value: 95, outcome: 'success' }]);
  assert.equal(S.unitsOf(ctx([sport], values, d(6)), sport, MON, d(6)).length, 0); // dimanche : semaine en cours
  assert.equal(S.unitsOf(ctx([sport], values, d(14)), sport, MON, d(13)).at(-1).outcome, 'fail');
});

test('mensuel : le mois entier forme une unité', () => {
  const save = ind('e', { type: 'number', frequency: 'monthly', objective: { op: '>=', target: 100 } });
  const c = ctx([save], { e: { '2027-01-10': 60.5, '2027-01-31': 40 } }, '2027-02-02');
  assert.deepEqual(S.unitsOf(c, save, '2027-01-01', '2027-02-02'), [{ day: '2027-01-31', value: 100.5, outcome: 'success' }]);
});

test('hebdomadaire Non : un seul Oui suffit à manquer, aucune saisie ne conclut rien', () => {
  const no = ind('n', { frequency: 'weekly', objective: { op: '=', target: false } });
  assert.equal(S.weekStatus(ctx([no], { n: days('0100000') }, d(7)), no, MON), 'missed');
  assert.equal(S.weekStatus(ctx([no], { n: days('0......') }, d(7)), no, MON), 'kept');
  assert.equal(S.weekStatus(ctx([no], {}, d(7)), no, MON), 'unknown');
});

test('régularité sur une semaine : tenue, manquée, ou sans conclusion', () => {
  const a = ind('a');
  const status = p => S.weekStatus(ctx([a], { a: days(p) }, d(7)), a, MON);
  assert.equal(status('1111100'), 'kept');
  assert.equal(status('11111..'), 'kept');
  assert.equal(status('1111000'), 'missed');
  assert.equal(status('1111..0'), 'unknown'); // aurait pu atteindre 5
  assert.equal(status('.......'), 'unknown');
  const late = ind('b', { states: [{ state: 'active', from: d(2), to: null }] });
  assert.equal(S.weekStatus(ctx([late], { b: days('0011111') }, d(7)), late, MON), 'unknown'); // semaine partielle
});

test('critère : 3 semaines tenues, une semaine sans conclusion est ignorée', () => {
  const a = ind('a');
  const c = ctx([a], { a: { ...days('1111100'), ...days('1......', 7), ...days('1111111', 14), ...days('1111110', 21) } }, d(28));
  const r = S.regularity(c);
  assert.equal(r.met, true);
  assert.deepEqual(r.weeks.map(w => w.week), [MON, d(14), d(21)]);
});

test('critère : une semaine manquée l\'empêche ; sans objectif actif il n\'est pas évaluable', () => {
  const a = ind('a');
  assert.equal(S.regularity(ctx([a], { a: { ...days('1111111'), ...days('0001111', 7), ...days('1111111', 14) } }, d(21))).met, false);
  assert.equal(S.regularity(ctx([ind('a', { objective: null })], {}, d(21))).evaluable, false);
  assert.equal(S.regularity(ctx([], {}, d(21))).met, false);
});

test('critère : la semaine en cours n\'est pas jugée', () => {
  assert.equal(S.regularity(ctx([ind('a')], { a: days('0000000') }, d(6))).weeks.length, 0);
});

test('reprise : réussir après un jour manqué, même avec un jour vide entre les deux', () => {
  assert.equal(S.countResumptions(ctx([ind('a')], { a: days('10.1011') }, d(7)), MON, d(6)), 2);
});

test('comparaisons au même stade : semaine, mois, jours glissants', () => {
  assert.deepEqual(S.periodRange('week', 0, '2027-01-13'), { from: '2027-01-11', to: '2027-01-13', prevFrom: '2027-01-04', prevTo: '2027-01-06' });
  assert.deepEqual(S.periodRange('week', 1, '2027-01-13'), { from: '2027-01-04', to: '2027-01-10', prevFrom: '2026-12-28', prevTo: '2027-01-03' });
  assert.deepEqual(S.periodRange('month', 0, '2027-03-31'), { from: '2027-03-01', to: '2027-03-31', prevFrom: '2027-02-01', prevTo: '2027-02-28' });
  assert.deepEqual(S.periodRange('month', 0, '2027-03-10'), { from: '2027-03-01', to: '2027-03-10', prevFrom: '2027-02-01', prevTo: '2027-02-10' });
  assert.deepEqual(S.periodRange('month', 1, '2027-01-13'), { from: '2026-12-01', to: '2026-12-31', prevFrom: '2026-11-01', prevTo: '2026-11-30' });
  assert.deepEqual(S.periodRange('30', 0, '2027-01-31'), { from: '2027-01-02', to: '2027-01-31', prevFrom: '2026-12-03', prevTo: '2027-01-01' });
});

test('sommeil : nuit normale, coucher après minuit, rythme inversé, données absentes', () => {
  const bed = ind('bed', { type: 'time', objective: null, role: 'bedtime' });
  const wake = ind('wake', { type: 'time', objective: null, role: 'wake' });
  const sleep = (b, w) => S.sleepMinutes(ctx([bed, wake], { bed: b, wake: w }, d(9)), d(1));
  assert.equal(sleep({ [d(0)]: '23:00', [d(1)]: '23:30' }, { [d(1)]: '07:00' }), 480);
  assert.equal(sleep({ [d(0)]: '00:30' }, { [d(1)]: '07:00' }), 390);
  assert.equal(sleep({ [d(1)]: '08:30' }, { [d(1)]: '17:30' }), 540);
  assert.equal(sleep({}, { [d(1)]: '07:00' }), null);
  assert.equal(sleep({ [d(0)]: '08:30' }, { [d(1)]: '17:30' }), null); // 33 h : incohérent
  assert.equal(S.formatDuration(485), '8\u00a0h\u00a005');
});

test('moyenne des heures : 23:30 et 00:30 donnent minuit', () => {
  const bed = ind('bed', { type: 'time', objective: null });
  const r = S.describeValues(ctx([bed], { bed: { [d(0)]: '23:30', [d(1)]: '00:30' } }, d(3)), bed, MON, d(6));
  assert.equal(minutesToTime(r.average), '00:00');
  assert.equal(r.count, 2);
});

test('observations : silence sans données, progrès et recul détectés', () => {
  assert.deepEqual(S.observations(ctx([ind('a')], {}, d(2))), []);
  const c = ctx([ind('up'), ind('down')], { up: { ...days('00000001111111', 0), ...days('11111111111111', 14) }, down: { ...days('11111111111111'), ...days('00000000000000', 14) } }, d(27));
  const o = S.observations(c);
  assert.equal(o.find(x => x.title === 'En progrès').ind.id, 'up');
  assert.equal(o.find(x => x.title === 'En recul').ind.id, 'down');
});

test('courbe : les jours sans saisie restent vides', () => {
  const s = S.daySeries(ctx([ind('a')], { a: days('1.0') }, d(7)), MON, d(2));
  assert.deepEqual(s.map(x => S.successRate(x)), [100, null, 0]);
});

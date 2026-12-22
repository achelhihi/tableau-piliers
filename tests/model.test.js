import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  journeeFor, addDays, weekStart, isValidDay, timeToComparableMinutes,
  validateObjective, validateValue, evaluate, formatObjective,
  stateOn, changeState, validateStates, seedIndicators, validateIndicator, currentState, PILLARS,
} from '../js/model.js';

test('la journée change à 4 h : 23 h et 1 h du matin sont la même journée', () => {
  assert.equal(journeeFor(new Date(2027, 0, 1, 23, 0)), '2027-01-01');
  assert.equal(journeeFor(new Date(2027, 0, 2, 1, 0)), '2027-01-01');
  assert.equal(journeeFor(new Date(2027, 0, 2, 3, 59)), '2027-01-01');
  assert.equal(journeeFor(new Date(2027, 0, 2, 4, 0)), '2027-01-02');
});

test('la journée suit un réglage différent', () => {
  assert.equal(journeeFor(new Date(2027, 0, 2, 2, 0), 2), '2027-01-02');
  assert.equal(journeeFor(new Date(2027, 0, 2, 1, 0), 2), '2027-01-01');
});

test('dates : ajout de jours, changement de mois et d\'année, lundi de la semaine', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
  assert.equal(weekStart('2027-01-01'), '2026-12-28'); // vendredi -> lundi 28
  assert.equal(weekStart('2027-01-04'), '2027-01-04'); // lundi
  assert.equal(weekStart('2027-01-10'), '2027-01-04'); // dimanche
  assert.ok(isValidDay('2027-02-28'));
  assert.ok(!isValidDay('2027-02-30'));
  assert.ok(!isValidDay('27-1-1'));
});

test('heures après minuit comptent comme après 23:59', () => {
  assert.ok(timeToComparableMinutes('00:30') > timeToComparableMinutes('23:00'));
  assert.ok(timeToComparableMinutes('05:00') < timeToComparableMinutes('23:00'));
});

test('objectifs : seuls les opérateurs compatibles avec le type sont acceptés', () => {
  assert.equal(validateObjective('bool', { op: '=', target: true }), null);
  assert.ok(validateObjective('bool', { op: '>=', target: true }));
  assert.ok(validateObjective('time', { op: '=', target: '07:30' }));
  assert.equal(validateObjective('time', { op: '<=', target: '07:30' }), null);
  assert.ok(validateObjective('time', { op: '<=', target: '7h30' }));
  assert.equal(validateObjective('number', { op: '>=', target: 10 }), null);
  assert.ok(validateObjective('number', { op: '>=', target: -1 }));
  assert.equal(validateObjective('number', { op: '<=', target: 12.5 }), null); // euros, kilos
  assert.ok(validateObjective('number', { op: '>=', target: 2.555 }));
  assert.equal(validateObjective('scale', { op: '>=', target: 4 }), null);
  assert.ok(validateObjective('scale', { op: '>=', target: 6 }));
  assert.equal(validateObjective('scale', null), null); // observation
});

test('valeurs saisies : contrôle par type', () => {
  assert.ok(validateValue('bool', false));
  assert.ok(!validateValue('bool', 'oui'));
  assert.ok(validateValue('number', 0));
  assert.ok(validateValue('number', 72.45));
  assert.ok(!validateValue('number', -3));
  assert.ok(!validateValue('number', NaN));
  assert.ok(validateValue('time', '06:50'));
  assert.ok(!validateValue('time', '24:00'));
  assert.ok(validateValue('scale', 5));
  assert.ok(!validateValue('scale', 0));
});

test('évaluation : réussi, manqué, non renseigné, observation', () => {
  const sieste = { type: 'bool', objective: { op: '=', target: false } };
  assert.equal(evaluate(sieste, false), 'success');
  assert.equal(evaluate(sieste, true), 'fail');
  assert.equal(evaluate(sieste, undefined), 'empty');
  const humeur = { type: 'scale', objective: null };
  assert.equal(evaluate(humeur, 3), null);
  const pages = { type: 'number', objective: { op: '>=', target: 10 } };
  assert.equal(evaluate(pages, 10), 'success');
  assert.equal(evaluate(pages, 9), 'fail');
});

test('recette 24 : Coucher ≤ 23:00 → 22:45 réussi, 00:30 manqué', () => {
  const coucher = { type: 'time', objective: { op: '<=', target: '23:00' } };
  assert.equal(evaluate(coucher, '22:45'), 'success');
  assert.equal(evaluate(coucher, '00:30'), 'fail');
  assert.equal(formatObjective(coucher), 'au plus tard 23:00');
});

test('recette 25 : Sieste = Non, la valeur Non est réussie', () => {
  const sieste = { type: 'bool', objective: { op: '=', target: false } };
  assert.equal(evaluate(sieste, false), 'success');
  assert.equal(formatObjective(sieste), 'Non');
});

test('historique des états : pause puis réactivation', () => {
  let s = [{ state: 'active', from: '2027-01-01', to: null }];
  s = changeState(s, 'paused', '2027-01-05');
  s = changeState(s, 'active', '2027-01-12');
  assert.deepEqual(s, [
    { state: 'active', from: '2027-01-01', to: '2027-01-05' },
    { state: 'paused', from: '2027-01-05', to: '2027-01-12' },
    { state: 'active', from: '2027-01-12', to: null },
  ]);
  assert.equal(validateStates(s), null);
  const ind = { states: s };
  assert.equal(stateOn(ind, '2026-12-31'), null);
  assert.equal(stateOn(ind, '2027-01-04'), 'active');
  assert.equal(stateOn(ind, '2027-01-05'), 'paused');
  assert.equal(stateOn(ind, '2027-01-11'), 'paused');
  assert.equal(stateOn(ind, '2027-01-12'), 'active');
});

test('historique des états : deux changements le même jour se fusionnent', () => {
  let s = [{ state: 'active', from: '2027-01-01', to: null }];
  s = changeState(s, 'paused', '2027-01-05');
  s = changeState(s, 'active', '2027-01-05'); // annulation le jour même
  assert.deepEqual(s, [{ state: 'active', from: '2027-01-01', to: null }]);
  s = changeState(s, 'paused', '2027-01-05');
  s = changeState(s, 'archived', '2027-01-05');
  assert.deepEqual(s.at(-1), { state: 'archived', from: '2027-01-05', to: null });
  assert.equal(validateStates(s), null);
});

test('historique des états : chevauchements et trous refusés', () => {
  assert.ok(validateStates([
    { state: 'active', from: '2027-01-01', to: '2027-01-05' },
    { state: 'paused', from: '2027-01-04', to: null },
  ]));
  assert.ok(validateStates([
    { state: 'active', from: '2027-01-01', to: '2027-01-05' },
    { state: 'paused', from: '2027-01-06', to: null },
  ]));
  assert.ok(validateStates([{ state: 'active', from: '2027-01-01', to: '2027-01-03' }]));
  assert.ok(validateStates([]));
});

test('données de départ : 7 indicateurs actifs, catalogue en pause, tous valides', () => {
  const inds = seedIndicators('2026-12-21');
  const active = inds.filter(i => currentState(i) === 'active');
  assert.equal(active.length, 7);
  assert.deepEqual(active.map(i => i.name), [
    'Fajr à l\'heure', 'Dhuhr à la mosquée', 'Heure de lever', 'Sieste', 'Humeur', 'Heure de coucher', 'Téléphone hors de la chambre',
  ]);
  for (const i of inds) assert.equal(validateIndicator(i), null, i.name);
  assert.equal(new Set(inds.map(i => i.id)).size, inds.length);
  assert.equal(PILLARS.length, 7);
});

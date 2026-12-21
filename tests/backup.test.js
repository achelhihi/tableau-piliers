import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, validateImport, summarize, isOlderThanLocal } from '../js/backup.js';
import { seedIndicators, DEFAULT_SETTINGS, entryKey, changeState } from '../js/model.js';

function sampleData() {
  const indicators = seedIndicators('2027-01-01', '2027-01-01T08:00:00.000Z');
  const fajr = indicators[0], humeur = indicators[4], coucher = indicators[5];
  indicators[3].states = changeState(indicators[3].states, 'archived', '2027-01-03');
  const entries = [
    { key: entryKey('2027-01-01', fajr.id), day: '2027-01-01', indicatorId: fajr.id, value: true, updatedAt: '2027-01-01T07:00:00.000Z' },
    { key: entryKey('2027-01-01', humeur.id), day: '2027-01-01', indicatorId: humeur.id, value: 2, updatedAt: '2027-01-01T07:01:00.000Z' },
    { key: entryKey('2027-01-02', coucher.id), day: '2027-01-02', indicatorId: coucher.id, value: '00:30', updatedAt: '2027-01-03T00:31:00.000Z' },
  ];
  const sundays = [{ week: '2026-12-28', helped: 'La mosquée', broke: 'Le téléphone', updatedAt: '2027-01-03T18:00:00.000Z' }];
  return { indicators, entries, sundays, settings: { ...DEFAULT_SETTINGS } };
}

test('recette 8 et 26 : export puis import redonne exactement les mêmes données', () => {
  const data = sampleData();
  const file = JSON.parse(JSON.stringify(buildExport(data, 'iPhone')));
  const res = validateImport(file);
  assert.equal(res.ok, true, (res.errors || []).join(' / '));
  assert.deepEqual(res.data, JSON.parse(JSON.stringify(data)));
  assert.equal(res.summary.entries, 3);
  assert.equal(res.summary.archived, 1);
  assert.equal(res.summary.firstDay, '2027-01-01');
  assert.equal(res.summary.lastDay, '2027-01-02');
});

test('recette 9 : fichiers invalides refusés avec une explication', () => {
  assert.equal(validateImport(null).ok, false);
  assert.equal(validateImport({ hello: 'world' }).ok, false);
  const future = buildExport(sampleData());
  future.schemaVersion = 99;
  const r = validateImport(future);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /plus récente/);
});

test('recette 27 : périodes qui se chevauchent refusées', () => {
  const f = JSON.parse(JSON.stringify(buildExport(sampleData())));
  f.data.indicators[0].states = [
    { state: 'active', from: '2027-01-01', to: '2027-01-05' },
    { state: 'paused', from: '2027-01-03', to: null },
  ];
  const r = validateImport(f);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /chevauchement/);
});

test('un indicateur invalide ne provoque pas d\'erreurs en cascade sur ses saisies', () => {
  const f = JSON.parse(JSON.stringify(buildExport(sampleData())));
  f.data.indicators[0].states = [{ state: 'active', from: '2027-01-01', to: '2027-01-02' }]; // dernière période fermée
  const r = validateImport(f);
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 1, r.errors.join(' / '));
});

test('recette 27 : objectif incompatible avec le type refusé', () => {
  const f = JSON.parse(JSON.stringify(buildExport(sampleData())));
  f.data.indicators[2].objective = { op: '=', target: '07:00' }; // heure avec "="
  const r = validateImport(f);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /non autorisé/);
});

test('saisies incohérentes refusées (indicateur inconnu, valeur invalide, doublon)', () => {
  const base = JSON.parse(JSON.stringify(buildExport(sampleData())));
  const a = JSON.parse(JSON.stringify(base));
  a.data.entries[0].indicatorId = 'inconnu';
  a.data.entries[0].key = entryKey(a.data.entries[0].day, 'inconnu');
  assert.equal(validateImport(a).ok, false);
  const b = JSON.parse(JSON.stringify(base));
  b.data.entries[1].value = 9; // humeur hors échelle
  assert.equal(validateImport(b).ok, false);
  const c = JSON.parse(JSON.stringify(base));
  c.data.entries.push({ ...c.data.entries[0] });
  assert.equal(validateImport(c).ok, false);
});

test('alerte si le fichier est plus ancien que les données de l\'appareil', () => {
  const data = sampleData();
  const older = { ...data, entries: data.entries.slice(0, 2), sundays: [] };
  assert.equal(isOlderThanLocal(summarize(older), summarize(data)), true);
  assert.equal(isOlderThanLocal(summarize(data), summarize(older)), false);
  assert.equal(isOlderThanLocal(summarize(data), summarize({ indicators: [], entries: [], sundays: [] })), false);
});

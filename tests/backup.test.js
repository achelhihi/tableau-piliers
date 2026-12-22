import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, validateImport, summarize, isOlderThanLocal } from '../js/backup.js';
import { seedIndicators, DEFAULT_SETTINGS, entryKey, changeState, currentState, validateIndicator, PILLARS } from '../js/model.js';
import { freshData, migrateV1 } from '../js/catalog.js';

const TODAY = '2027-01-10';

// Données telles que la V1 (0.2.2) les enregistrait.
function v1Data() {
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

const sampleData = () => migrateV1(v1Data(), TODAY);

test('recette 8 et 26 : export puis import redonne exactement les mêmes données', () => {
  const data = sampleData();
  const file = JSON.parse(JSON.stringify(buildExport(data, 'iPhone')));
  const res = validateImport(file, TODAY);
  assert.equal(res.ok, true, (res.errors || []).join(' / '));
  assert.deepEqual(res.data, JSON.parse(JSON.stringify(data)));
  assert.equal(res.summary.entries, 3);
  assert.equal(res.summary.archived, 3); // 1 par l'utilisateur, 2 remplacés lors de la migration
  assert.equal(res.summary.firstDay, '2027-01-01');
  assert.equal(res.summary.lastDay, '2027-01-02');
});

test('recette 9 : fichiers invalides refusés avec une explication', () => {
  assert.equal(validateImport(null, TODAY).ok, false);
  assert.equal(validateImport({ hello: 'world' }).ok, false);
  const future = buildExport(sampleData());
  future.schemaVersion = 99;
  const r = validateImport(future, TODAY);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /plus récente/);
});

test('recette 27 : périodes qui se chevauchent refusées', () => {
  const f = JSON.parse(JSON.stringify(buildExport(sampleData())));
  f.data.indicators[0].states = [
    { state: 'active', from: '2027-01-01', to: '2027-01-05' },
    { state: 'paused', from: '2027-01-03', to: null },
  ];
  const r = validateImport(f, TODAY);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /chevauchement/);
});

test('un indicateur invalide ne provoque pas d\'erreurs en cascade sur ses saisies', () => {
  const f = JSON.parse(JSON.stringify(buildExport(sampleData())));
  f.data.indicators.find(i => i.name === "Fajr à l'heure").states = [{ state: 'active', from: '2027-01-01', to: '2027-01-02' }]; // dernière période fermée
  const r = validateImport(f, TODAY);
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 1, r.errors.join(' / '));
});

test('recette 27 : objectif incompatible avec le type refusé', () => {
  const f = JSON.parse(JSON.stringify(buildExport(sampleData())));
  f.data.indicators.find(i => i.type === 'time').objective = { op: '=', target: '07:00' }; // heure avec "="
  const r = validateImport(f, TODAY);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /non autorisé/);
});

test('saisies incohérentes refusées (indicateur inconnu, valeur invalide, doublon)', () => {
  const base = JSON.parse(JSON.stringify(buildExport(sampleData())));
  const a = JSON.parse(JSON.stringify(base));
  a.data.entries[0].indicatorId = 'inconnu';
  a.data.entries[0].key = entryKey(a.data.entries[0].day, 'inconnu');
  assert.equal(validateImport(a, TODAY).ok, false);
  const b = JSON.parse(JSON.stringify(base));
  b.data.entries[1].value = 9; // humeur hors échelle
  assert.equal(validateImport(b, TODAY).ok, false);
  const c = JSON.parse(JSON.stringify(base));
  c.data.entries.push({ ...c.data.entries[0] });
  assert.equal(validateImport(c, TODAY).ok, false);
});

test('alerte si le fichier est plus ancien que les données de l\'appareil', () => {
  const data = sampleData();
  const older = { ...data, entries: data.entries.slice(0, 2), sundays: [] };
  assert.equal(isOlderThanLocal(summarize(older), summarize(data)), true);
  assert.equal(isOlderThanLocal(summarize(data), summarize(older)), false);
  assert.equal(isOlderThanLocal(summarize(data), summarize({ indicators: [], entries: [], sundays: [] })), false);
});

// --- Migration V1 → V2 ---
test('migration : saisies, bilans, identifiants, objectifs et historiques intacts', () => {
  const before = v1Data();
  const copy = JSON.parse(JSON.stringify(before));
  const after = migrateV1(before, TODAY);
  assert.deepEqual(before, copy, 'les données d\'origine ne sont pas modifiées');
  assert.deepEqual(after.entries, before.entries);
  assert.deepEqual(after.sundays, before.sundays);
  for (const old of before.indicators) {
    const now = after.indicators.find(i => i.id === old.id);
    assert.ok(now, old.name);
    assert.equal(now.type, old.type);
    assert.deepEqual(now.objective, old.objective);
    assert.deepEqual(now.states.slice(0, old.states.length - 1), old.states.slice(0, -1));
    if (currentState(old) === 'active') assert.equal(currentState(now), 'active');
  }
});

test('migration : réglages personnels gardés, cinq prières séparées, tout est rangé et valide', () => {
  const v1 = v1Data();
  v1.settings.dayStartHour = 2;
  const after = migrateV1(v1, TODAY);
  assert.equal(after.settings.dayStartHour, 2);
  const prayers = after.indicators.slice(0, 5);
  assert.deepEqual(prayers.map(i => i.name), ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']);
  assert.ok(prayers.every(i => currentState(i) === 'active' && i.objective === null && i.category === 'din.prieres'));
  assert.ok(after.indicators.some(i => i.name === "Fajr à l'heure"));
  const cats = new Map(after.categories.map(c => [c.id, c]));
  for (const i of after.indicators) {
    assert.equal(validateIndicator(i), null, i.name);
    assert.equal(cats.get(i.category)?.pillar, i.pillar, i.name);
  }
  for (const p of PILLARS) assert.ok(after.categories.some(c => c.pillar === p.id), p.id);
  assert.equal(new Set(after.indicators.map(i => i.id)).size, after.indicators.length);
});

test('un fichier exporté par la V1 est converti à l\'import, sans perte', () => {
  const v1 = v1Data();
  const file = JSON.parse(JSON.stringify({ format: 'tableau-piliers', schemaVersion: 1, appVersion: '0.2.2', exportedAt: '2027-01-03T18:00:00.000Z', device: 'iPhone', data: v1 }));
  const r = validateImport(file, TODAY);
  assert.equal(r.ok, true, (r.errors || []).join(' / '));
  assert.deepEqual(r.data.entries, v1.entries);
  assert.deepEqual(r.data.sundays, v1.sundays);
  assert.equal(r.data.categories.length, 27);
});

test('import V2 : sous-catégorie inconnue et bilan mal formé refusés', () => {
  const f = JSON.parse(JSON.stringify(buildExport(freshData(TODAY))));
  assert.equal(validateImport(f, TODAY).ok, true);
  f.data.indicators[0].category = 'inconnue';
  f.data.sundays.push({ week: '2027-01-04', helped: { x: 1 } });
  assert.equal(validateImport(f, TODAY).errors.length, 2);
});

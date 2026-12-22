import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { APP_VERSION } from '../js/model.js';

const root = new URL('..', import.meta.url);
const modules = readdirSync(new URL('js', root)).map(f => `js/${f}`);
const read = p => readFileSync(new URL(p, root), 'utf8');

test('la version du service worker est identique à celle de l\'application', () => {
  const m = read('sw.js').match(/const VERSION = '([^']+)'/);
  assert.ok(m, 'VERSION introuvable dans sw.js');
  assert.equal(m[1], APP_VERSION);
});

test('chaque fichier mis en cache pour le hors-ligne existe', () => {
  const list = [...read('sw.js').matchAll(/'\.\/([^']*)'/g)].map(m => m[1]).filter(Boolean);
  assert.ok(list.length >= 10);
  for (const f of list) assert.ok(existsSync(new URL(f, root)), `fichier manquant : ${f}`);
});

test('chaque module JavaScript importé est mis en cache', () => {
  const sw = read('sw.js');
  for (const f of modules) assert.ok(sw.includes(`'./${f}'`), f);
});

test('aucune ressource externe (confidentialité : aucun appel hors du site)', () => {
  for (const f of ['index.html', 'css/app.css', ...modules, 'sw.js', 'manifest.webmanifest']) {
    assert.ok(!/https?:\/\//.test(read(f)), `URL externe trouvée dans ${f}`);
  }
});

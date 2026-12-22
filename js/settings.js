// =============================================================
// settings.js — Réglages : indicateurs, sous-catégories, sauvegarde, préférences.
// =============================================================
import {
  PILLARS, APP_VERSION, TYPES, TYPE_LABELS, FREQUENCIES, FREQUENCY_LABELS, OPERATORS_BY_TYPE, STATES,
  currentState, changeState, formatObjective, validateObjective, newId,
} from './model.js';
import { freshData } from './catalog.js';
import { buildExport, exportFileName, validateImport, summarize, isOlderThanLocal } from './backup.js';
import { frequencyOf } from './stats.js';
import * as db from './db.js';
import {
  state, today, allData, findIndicator, categoriesOf, hasEntries, reload, saveSettings, saveCategories, saveIndicators,
} from './store.js';
import { STATE_LABELS } from './progress.js';
import { $, esc, toast, confirmModal, fmtDay, fmtDateTime, plural } from './ui.js';

const MANY_OBJECTIVES = 8;
const OPERATOR_WORDS = { number: { '>=': 'Au moins', '<=': 'Au plus', '=': 'Exactement' }, scale: { '>=': 'Au moins', '<=': 'Au plus', '=': 'Exactement' }, time: { '<=': 'Au plus tard', '>=': 'Au plus tôt' } };
const PRESET = { bool: { op: '=', target: true }, number: { op: '>=', target: 1 }, scale: { op: '>=', target: 4 }, time: { op: '<=', target: '23:00' } };

const options = (list, current) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(current) ? 'selected' : ''}>${esc(l)}</option>`).join('');
const setting = (name, label, list) => `<label class="field inline"><span>${label}</span><select data-input="setting" data-field="${name}">${options(list, state.data.settings[name])}</select></label>`;
const pageHead = (title, back) => `<header class="topbar"><button class="link" data-action="${back}">‹ ${back === 'close-settings' ? 'Fermer' : 'Retour'}</button><h1>${esc(title)}</h1><span></span></header>`;

// --- Accueil des réglages -----------------------------------------------------
async function homePage() {
  const snaps = await db.listSnapshots();
  const { settings } = state.data;
  const days = settings.lastBackupAt ? Math.floor((Date.now() - new Date(settings.lastBackupAt).getTime()) / 86400000) : null;
  const usage = await navigator.storage?.estimate?.().catch(() => null);
  const s = summarize(allData());
  return `${pageHead('Réglages', 'close-settings')}<div class="content">
    <section class="block"><h2>Mon suivi</h2>
      <button class="line-item" data-action="open-manage"><span>Piliers, sous-catégories et indicateurs<small>${s.active} actifs, ${s.paused} en pause, ${s.archived} archivés</small></span><span class="right">›</span></button>
    </section>
    <section class="block"><h2>Sauvegarde</h2>
      <p class="${days === null || days > 7 ? 'warn' : ''}">Dernière sauvegarde : ${days === null ? 'jamais' : days === 0 ? 'aujourd\'hui' : `il y a ${plural(days, 'jour')}`}</p>
      <p class="note">L'export crée un fichier avec toutes tes données. Range-le hors de ce téléphone : c'est ta vraie protection.</p>
      <div class="row"><button class="btn primary" data-action="export">Exporter mes données</button><button class="btn" data-action="import">Importer un fichier</button></div>
    </section>
    <section class="block"><h2>Copies de sécurité</h2>
      <p class="note">Créées avant chaque import, restauration, mise à jour des données, suppression ou réinitialisation. Les 3 dernières sont gardées, sur cet appareil.</p>
      ${snaps.length ? snaps.map(c => `<div class="snap"><p>${esc(fmtDateTime(c.createdAt))}, ${esc(c.cause)}<small>${plural(c.summary.indicators, 'indicateur')}, ${plural(c.summary.entries, 'saisie')}</small></p>
        <div class="row"><button class="btn" data-action="restore-snap" data-id="${esc(c.id)}">Restaurer</button><button class="btn" data-action="export-snap" data-id="${esc(c.id)}">Exporter</button></div></div>`).join('') : '<p class="muted">Aucune copie pour l\'instant.</p>'}
    </section>
    <section class="block"><h2>Journée et régularité</h2>
      ${setting('dayStartHour', 'La journée change à', [0, 1, 2, 3, 4, 5, 6].map(h => [h, `${h} h`]))}
      ${setting('minDaysPerWeek', 'Jours réussis par semaine', [1, 2, 3, 4, 5, 6, 7].map(n => [n, `${n} sur 7`]))}
      ${setting('weeksRequired', 'Pendant', [1, 2, 3, 4, 5, 6, 8, 12].map(n => [n, plural(n, 'semaine')]))}
    </section>
    <section class="block"><h2>Affichage</h2>
      ${setting('theme', 'Thème', [['auto', 'Comme l\'appareil'], ['light', 'Clair'], ['dark', 'Sombre']])}
      ${setting('textSize', 'Taille du texte', [['normal', 'Normale'], ['large', 'Grande']])}
    </section>
    <section class="block"><h2>Stockage</h2>
      <p>${plural(s.entries, 'saisie')}${s.firstDay ? `, du ${fmtDay(s.firstDay)} au ${fmtDay(s.lastDay)}` : ''}. ${plural(s.sundays, 'bilan')}.${usage?.usage ? ` Environ ${Math.max(1, Math.round(usage.usage / 1024)).toLocaleString('fr-FR')} Ko utilisés.` : ''}</p>
      <p class="note">Tout reste sur cet appareil, rien n'est envoyé. Les données et les fichiers exportés ne sont pas chiffrés par l'application. ${state.persisted ? 'Le navigateur s\'est engagé à ne pas les effacer de lui-même.' : 'Le navigateur ne garantit pas de les conserver : exporte régulièrement.'}</p>
      <button class="btn danger" data-action="reset">Réinitialiser l'application</button>
    </section>
    <p class="note version">Version ${APP_VERSION}</p></div>`;
}

// --- Piliers, sous-catégories, indicateurs ------------------------------------------
function managePage() {
  const { pillar: focus } = state.settings;
  const order = { active: 0, paused: 1, archived: 2 };
  const row = i => `<button class="line-item ${currentState(i)}" data-action="edit-indicator" data-id="${esc(i.id)}">
    <span>${esc(i.name)}<small>${esc(formatObjective(i))} · ${FREQUENCY_LABELS[frequencyOf(i)].toLowerCase()}</small></span><span class="right">${STATE_LABELS[currentState(i)]}</span></button>`;
  return `${pageHead('Mes indicateurs', 'settings-home')}<div class="content">
    <p class="note">Les sept piliers sont fixes. Active seulement ce qui t'aide vraiment : le reste attend en pause, sans rien fausser.</p>
    ${PILLARS.map(p => {
      const inds = state.data.indicators.filter(i => i.pillar === p.id);
      const groups = [...categoriesOf(p.id), { id: null, name: 'Sans sous-catégorie' }];
      return `<details class="block" data-keep="manage-${p.id}" ${focus === p.id ? 'open' : ''}><summary><h2>${esc(p.name)}</h2><span class="count">${inds.filter(i => currentState(i) === 'active').length} actifs sur ${inds.length}</span></summary>
        ${groups.map(c => [c, inds.filter(i => (i.category ?? null) === c.id).sort((a, b) => order[currentState(a)] - order[currentState(b)] || a.order - b.order)])
          .filter(([c, list]) => c.id || list.length)
          .map(([c, list]) => `<div class="group"><div class="group-head"><h3>${esc(c.name)}</h3>${c.id ? `<button class="link" data-action="edit-category" data-id="${esc(c.id)}">Renommer</button><button class="link" data-action="delete-category" data-id="${esc(c.id)}">Supprimer</button>` : ''}</div>
            ${list.map(row).join('')}
            <button class="link add" data-action="new-indicator" data-id="${p.id}" data-v="${esc(c.id ?? '')}">+ Indicateur</button></div>`).join('')}
        <button class="btn" data-action="new-category" data-id="${p.id}">Ajouter une sous-catégorie</button>
      </details>`;
    }).join('')}</div>`;
}

function categoryPage() {
  const { id, pillar } = state.settings;
  const cat = state.data.categories.find(c => c.id === id);
  return `${pageHead(cat ? 'Renommer' : 'Nouvelle sous-catégorie', 'open-manage')}<div class="content"><form class="block" data-action="save-category">
    <label class="field"><span>Nom de la sous-catégorie (${esc(PILLARS.find(p => p.id === (cat?.pillar || pillar)).name)})</span><input name="name" maxlength="60" required value="${esc(cat?.name || '')}"></label>
    <button class="btn primary">Enregistrer</button></form></div>`;
}

function editPage() {
  const d = state.settings.draft;
  const ind = d.id && findIndicator(d.id);
  const objective = d.mode === 'objective';
  const target = d.type === 'bool'
    ? `<select name="target">${options([['true', 'Oui'], ['false', 'Non']], d.target)}</select>`
    : `<div class="row"><select name="op" aria-label="Comparaison">${options(OPERATORS_BY_TYPE[d.type].map(o => [o, OPERATOR_WORDS[d.type][o]]), d.op)}</select>
       <input name="target" aria-label="Valeur visée" ${d.type === 'time' ? 'type="time"' : `type="number" inputmode="decimal" min="${d.type === 'scale' ? 1 : 0}" ${d.type === 'scale' ? 'max="5" step="1"' : 'step="any"'}`} value="${esc(d.target)}"></div>`;
  return `${pageHead(ind ? 'Modifier' : 'Nouvel indicateur', 'open-manage')}<div class="content"><form class="block" data-action="save-indicator" novalidate>
    <label class="field"><span>Nom</span><input name="name" maxlength="80" value="${esc(d.name)}"></label>
    <label class="field"><span>Pilier et sous-catégorie</span><select name="place">${PILLARS.map(p => `<optgroup label="${esc(p.name)}">${options([...categoriesOf(p.id).map(c => [`${p.id}|${c.id}`, c.name]), [`${p.id}|`, 'Sans sous-catégorie']], d.place)}</optgroup>`).join('')}</select></label>
    <div class="row"><label class="field"><span>Type de réponse</span><select name="type" data-input="draft">${options(TYPES.map(t => [t, TYPE_LABELS[t]]), d.type)}</select></label>
    <label class="field"><span>Fréquence</span><select name="frequency">${options(FREQUENCIES.map(f => [f, FREQUENCY_LABELS[f]]), d.frequency)}</select></label></div>
    ${d.type === 'number' ? `<label class="field"><span>Unité (facultatif)</span><input name="unit" maxlength="12" placeholder="min, €, pages" value="${esc(d.unit)}"></label>` : ''}
    <label class="field"><span>Suivi</span><select name="mode" data-input="draft">${options([['observation', 'En observation : je note, sans but'], ['objective', 'Avec un objectif']], d.mode)}</select></label>
    ${objective ? `<div class="field"><span>Objectif${d.type === 'number' ? ' (additionné sur la semaine ou le mois si ce n\'est pas quotidien)' : ''}</span>${target}</div>
      ${ind && hasEntries(ind.id) ? '<p class="note">Si tu changes l\'objectif, les jours passés sont réévalués avec le nouveau. Tes saisies ne changent pas.</p>' : ''}` : ''}
    <label class="field"><span>État</span><select name="state">${options(STATES.map(s => [s, STATE_LABELS[s]]), d.state)}</select></label>
    <p class="note">En pause ou archivé, il disparaît d'Aujourd'hui et des statistiques à partir d'aujourd'hui. Son historique reste.</p>
    <button class="btn primary">Enregistrer</button></form>
    ${ind ? `<div class="block"><button class="btn" data-action="show-indicator" data-id="${esc(ind.id)}">Voir l'historique</button>
      ${!hasEntries(ind.id) || currentState(ind) === 'archived' ? `<button class="btn danger" data-action="delete-indicator" data-id="${esc(ind.id)}">Supprimer définitivement</button>` : '<p class="note">Pour le supprimer définitivement, archive-le d\'abord.</p>'}</div>` : ''}</div>`;
}

export async function renderSettings() {
  const panel = $('#settings');
  panel.hidden = !state.settings;
  document.body.classList.toggle('locked', !!state.settings);
  if (!state.settings) { panel.innerHTML = ''; return; }
  const pages = { home: homePage, manage: managePage, category: categoryPage, edit: editPage };
  const { page } = state.settings;
  const html = await pages[page]();
  if (state.settings?.page !== page) return; // une autre page a été ouverte entre-temps
  panel.innerHTML = html;
  if (page === 'home') prepareExport();
}

function openPage(settings) { state.settings = settings; state.render(true); }

function draftFrom(ind) {
  const objective = ind.objective || PRESET[ind.type];
  return {
    id: ind.id, name: ind.name || '', place: `${ind.pillar}|${ind.category ?? ''}`, type: ind.type, frequency: frequencyOf(ind), unit: ind.unit || '',
    mode: ind.objective ? 'objective' : 'observation', op: objective.op, target: String(objective.target), state: ind.states ? currentState(ind) : 'active',
  };
}

const readForm = form => ({ ...state.settings.draft, ...Object.fromEntries(new FormData(form)) });

// Changer le type ou le mode change les champs affichés : on garde ce qui est déjà saisi.
export function updateDraft(el) {
  const draft = readForm(el.form);
  if (el.name === 'type') Object.assign(draft, { op: PRESET[draft.type].op, target: String(PRESET[draft.type].target) });
  state.settings.draft = draft;
  state.render();
}

function parseTarget(type, raw) {
  if (type === 'bool') return raw === 'true';
  if (type === 'time') return raw;
  return raw === '' ? NaN : Number(raw);
}

async function saveIndicatorForm(form) {
  const d = readForm(form);
  const old = d.id ? findIndicator(d.id) : null;
  const name = d.name.trim();
  if (!name) { toast('Donne un nom à l\'indicateur.'); form.elements.name.focus(); return; }
  const [pillar, category] = d.place.split('|');
  const objective = d.mode === 'objective' ? { op: d.type === 'bool' ? '=' : d.op, target: parseTarget(d.type, d.target) } : null;
  const error = validateObjective(d.type, objective);
  if (error) { toast(error); return; }
  const day = today();
  const fields = { name, pillar, category: category || null, type: d.type, frequency: d.frequency, unit: d.type === 'number' ? (d.unit || '').trim() : '', objective };
  const create = () => ({
    id: newId(), ...fields, order: Math.max(-1, ...state.data.indicators.map(i => i.order)) + 1,
    createdAt: new Date().toISOString(), states: [{ state: d.state, from: day, to: null }],
  });
  try {
    if (!old) await saveIndicators(create());
    else if (old.type !== d.type && hasEntries(old.id)) {
      // Les anciennes saisies n'ont pas de sens dans le nouveau type : on garde l'ancien, archivé.
      const ok = await confirmModal({
        title: 'Changer le type de réponse ?',
        html: `<p>« ${esc(old.name)} » a déjà des saisies de type « ${TYPE_LABELS[old.type]} ». Il sera archivé avec tout son historique, et un nouvel indicateur prendra la suite à partir d'aujourd'hui.</p>`,
        confirmLabel: 'Changer le type',
      });
      if (!ok) return;
      await saveIndicators({ ...old, states: changeState(old.states, 'archived', day) }, { ...create(), order: old.order });
    } else await saveIndicators({ ...old, ...fields, ...(old.type !== d.type ? { role: undefined } : {}), states: changeState(old.states, d.state, day) });
  } catch (err) { console.error(err); toast(`Non enregistré : ${err.message}`); return; }
  const count = state.data.indicators.filter(i => i.objective && currentState(i) === 'active').length;
  toast(objective && d.state === 'active' && count > MANY_OBJECTIVES ? `Enregistré. ${count} objectifs actifs, c'est beaucoup à tenir en même temps.` : 'Enregistré.');
  openPage({ page: 'manage', pillar });
}

async function saveCategoryForm(form) {
  const name = new FormData(form).get('name').trim();
  if (!name) { toast('Donne un nom à la sous-catégorie.'); return; }
  const { id, pillar } = state.settings;
  const list = state.data.categories;
  const cat = list.find(c => c.id === id);
  await saveCategories(cat ? list.map(c => (c.id === id ? { ...c, name } : c)) : [...list, { id: newId('cat'), pillar, name, order: list.length }]);
  openPage({ page: 'manage', pillar: cat?.pillar || pillar });
}

export const submitForm = form => (form.dataset.action === 'save-indicator' ? saveIndicatorForm(form) : saveCategoryForm(form));

// --- Sauvegarde ------------------------------------------------------------------------
function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'iPhone';
  return /Windows/.test(ua) ? 'PC Windows' : 'navigateur';
}

function prepareExport() {
  const json = JSON.stringify(buildExport(allData(), deviceLabel()), null, 2);
  const name = exportFileName();
  state.preparedExport = { json, name, file: new File([json], name, { type: 'application/json' }) };
}

function downloadFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function markBackup() {
  await saveSettings({ lastBackupAt: new Date().toISOString() });
  state.render();
}

function doExport() {
  const prep = state.preparedExport;
  // iPhone : feuille de partage (Enregistrer dans Fichiers, AirDrop, mail…)
  if (navigator.canShare && navigator.canShare({ files: [prep.file] })) {
    navigator.share({ files: [prep.file], title: prep.name })
      .then(() => { markBackup(); toast('Export effectué.'); })
      .catch(err => {
        if (err && err.name === 'AbortError') toast('Export annulé.');
        else { downloadFile(prep.name, prep.json); markBackup(); toast('Fichier téléchargé.'); }
      });
    return;
  }
  downloadFile(prep.name, prep.json);
  markBackup();
  toast('Fichier téléchargé.');
}

const describe = s => `${plural(s.indicators, 'indicateur')} (${s.active} actifs), ${plural(s.entries, 'saisie')}${s.firstDay ? `, du ${fmtDay(s.firstDay)} au ${fmtDay(s.lastDay)}` : ''}, ${plural(s.sundays, 'bilan')}.<br>Dernière modification : ${esc(fmtDateTime(s.lastModified))}.`;

export async function handleImportFile(file) {
  const refuse = html => confirmModal({ title: 'Import refusé', html: `<p>Tes données n'ont pas été modifiées.</p>${html}`, confirmLabel: 'Fermer', confirmOnly: true });
  let obj;
  try { obj = JSON.parse(await file.text()); } catch (_) { return refuse('<p>Ce fichier n\'est pas lisible.</p>'); }
  const res = validateImport(obj, today());
  if (!res.ok) {
    return refuse(`<ul>${res.errors.slice(0, 8).map(e => `<li>${esc(e)}</li>`).join('')}</ul>${res.errors.length > 8 ? `<p>Et ${plural(res.errors.length - 8, 'autre problème')}.</p>` : ''}`);
  }
  const local = summarize(allData());
  const older = isOlderThanLocal(res.summary, local);
  const ok = await confirmModal({
    title: 'Importer ce fichier ?',
    html: `<p><b>Le fichier</b>, exporté le ${esc(fmtDateTime(res.exportedAt))}${res.device ? ` depuis ${esc(res.device)}` : ''}<br>${describe(res.summary)}</p>
      <p><b>Cet appareil</b><br>${describe(local)}</p>
      ${older ? '<p class="warn">Ce fichier est plus ancien que les données de cet appareil. Tu risques de perdre des saisies récentes.</p>' : ''}
      <p>Les données de cet appareil seront entièrement remplacées. Une copie de sécurité est créée avant.</p>`,
    confirmLabel: 'Remplacer mes données', danger: older,
  });
  if (!ok) { toast('Import annulé. Rien n\'a changé.'); return; }
  await db.replaceWithBackup(res.data, 'avant import');
  await reload();
  state.render();
  toast('Import terminé. Copie de sécurité créée.');
}

const manage = pillar => openPage({ page: 'manage', pillar });

export const settingsActions = {
  'open-settings': () => openPage({ page: 'home' }),
  'settings-home': () => openPage({ page: 'home' }),
  'close-settings'() { state.settings = null; state.render(); },
  'open-manage': () => manage(state.settings?.pillar),
  'manage-pillar': el => manage(el.dataset.id),
  'edit-indicator'(el) {
    const ind = findIndicator(el.dataset.id);
    openPage({ page: 'edit', pillar: ind.pillar, draft: draftFrom(ind) });
  },
  'new-indicator': el => openPage({ page: 'edit', pillar: el.dataset.id, draft: draftFrom({ pillar: el.dataset.id, category: el.dataset.v || null, type: 'bool' }) }),
  'new-category': el => openPage({ page: 'category', pillar: el.dataset.id }),
  'edit-category'(el) { openPage({ page: 'category', id: el.dataset.id, pillar: state.data.categories.find(c => c.id === el.dataset.id).pillar }); },
  async 'delete-category'(el) {
    const cat = state.data.categories.find(c => c.id === el.dataset.id);
    const inside = state.data.indicators.filter(i => i.category === cat.id);
    const ok = await confirmModal({
      title: `Supprimer « ${cat.name} » ?`,
      html: `<p>${inside.length ? `Ses indicateurs (${inside.length}) passent dans « Sans sous-catégorie ». Aucune saisie n'est perdue.` : 'Cette sous-catégorie est vide.'}</p>`,
      confirmLabel: 'Supprimer', danger: true,
    });
    if (!ok) return;
    if (inside.length) await saveIndicators(...inside.map(i => ({ ...i, category: null })));
    await saveCategories(state.data.categories.filter(c => c !== cat));
    manage(cat.pillar);
  },
  async 'delete-indicator'(el) {
    const ind = findIndicator(el.dataset.id);
    const used = hasEntries(ind.id);
    const ok = await confirmModal({
      title: `Supprimer « ${ind.name} » ?`,
      html: `<p>${used ? 'Toutes ses saisies seront supprimées avec lui. Une copie de sécurité est créée avant.' : 'Il n\'a aucune saisie.'}</p>`,
      confirmLabel: 'Supprimer', danger: true, typed: used ? 'SUPPRIMER' : null,
    });
    if (!ok) return;
    if (used) await db.createSnapshot('avant suppression');
    await db.deleteIndicator(ind.id);
    await reload();
    manage(ind.pillar);
    toast('Indicateur supprimé.');
  },
  export: doExport,
  import: () => $('#import-file').click(),
  async 'restore-snap'(el) {
    const snap = await db.getSnapshot(el.dataset.id);
    if (!snap) { toast('Copie introuvable.'); return; }
    const ok = await confirmModal({
      title: 'Restaurer cette copie ?',
      html: `<p>Copie du ${esc(fmtDateTime(snap.createdAt))}, ${esc(snap.cause)} : ${plural(snap.summary.entries, 'saisie')}.</p><p>Tes données actuelles seront remplacées. Elles sont copiées avant : tu pourras revenir en arrière.</p>`,
      confirmLabel: 'Restaurer',
    });
    if (!ok) return;
    await db.restoreSnapshot(snap.id);
    await reload();
    state.render();
    toast('Copie restaurée. L\'état précédent a été copié.');
  },
  async 'export-snap'(el) {
    const snap = await db.getSnapshot(el.dataset.id);
    if (snap) downloadFile(`tableau-piliers-copie-${snap.createdAt.slice(0, 10)}.json`, JSON.stringify(buildExport(snap.data, `${deviceLabel()} (copie de sécurité)`), null, 2));
  },
  async reset() {
    const s = summarize(allData());
    const ok = await confirmModal({
      title: 'Tout réinitialiser ?',
      html: `<p>${plural(s.entries, 'saisie')}, ${plural(s.sundays, 'bilan')} et tes indicateurs personnels seront effacés de l'écran.</p><p>Une copie de sécurité est créée avant, mais exporte d'abord tes données pour être tranquille.</p>`,
      confirmLabel: 'Tout réinitialiser', danger: true, typed: 'EFFACER',
    });
    if (!ok) return;
    await db.replaceWithBackup(freshData(today()), 'avant réinitialisation');
    await reload();
    state.render();
    toast('Application réinitialisée. L\'ancien état est dans les copies de sécurité.');
  },
};

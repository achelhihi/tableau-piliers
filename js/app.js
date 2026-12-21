// =============================================================
// app.js — L'interface : écrans, saisie, réglages, sauvegarde.
// =============================================================
import {
  PILLARS, APP_VERSION, journeeFor, addDays, formatDayLong, stateOn,
  evaluate, formatObjective, entryKey, isValidTime, parseDay,
} from './model.js';
import { buildExport, exportFileName, validateImport, summarize, isOlderThanLocal } from './backup.js';
import * as db from './db.js';

const state = {
  data: null,          // { indicators, entries, sundays, settings }
  entries: new Map(),  // clé 'jour|indicateur' -> saisie
  day: null,           // journée affichée
  tab: 'today',
  persisted: false,
  preparedExport: null, // fichier prêt à partager (iPhone : le partage doit suivre l'appui immédiatement)
};

// --- Utilitaires -----------------------------------------------------
const $ = sel => document.querySelector(sel);
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function today() { return journeeFor(new Date(), state.data.settings.dayStartHour); }
function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtDay(day) {
  if (!day) return '—';
  return parseDay(day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}
function daysSince(iso) {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}
function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'iPhone';
  if (/Windows/.test(ua)) return 'PC Windows';
  return 'navigateur';
}

let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

// Fenêtre de confirmation. Résout true (confirmé) ou false (annulé).
function confirmModal({ title, html, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false, confirmOnly = false }) {
  return new Promise(resolve => {
    const root = $('#modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" role="dialog" aria-modal="true">
        <div class="modal">
          <h3>${esc(title)}</h3>
          <div>${html}</div>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-m="ok">${esc(confirmLabel)}</button>
          ${confirmOnly ? '' : `<button class="btn" data-m="cancel">${esc(cancelLabel)}</button>`}
        </div>
      </div>`;
    root.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => {
      root.innerHTML = '';
      resolve(b.dataset.m === 'ok');
    }));
  });
}

// --- Données ------------------------------------------------------------
async function reload() {
  state.data = await db.loadAll();
  state.entries = new Map(state.data.entries.map(e => [e.key, e]));
}

function valueOf(day, id) {
  const e = state.entries.get(entryKey(day, id));
  return e ? e.value : null;
}

function activeIndicatorsOn(day) {
  return state.data.indicators.filter(i => stateOn(i, day) === 'active');
}

async function setValue(id, value) {
  const entry = await db.setEntry(state.day, id, value);
  const key = entryKey(state.day, id);
  if (entry) state.entries.set(key, entry); else state.entries.delete(key);
  renderScreen();
}

// --- Écran : Aujourd'hui ---------------------------------------------------
function renderControl(ind, value) {
  const id = esc(ind.id);
  switch (ind.type) {
    case 'bool':
      return `<div class="ctrl">
        <button class="seg ${value === true ? 'on' : ''}" data-action="set" data-id="${id}" data-v="true">Oui</button>
        <button class="seg ${value === false ? 'on' : ''}" data-action="set" data-id="${id}" data-v="false">Non</button>
      </div>`;
    case 'scale':
      return `<div class="ctrl scale">${[1, 2, 3, 4, 5].map(n =>
        `<button class="seg ${value === n ? 'on' : ''}" data-action="set" data-id="${id}" data-v="${n}">${n}</button>`).join('')}
      </div>`;
    case 'number':
      return `<div class="ctrl">
        <button class="seg" data-action="dec" data-id="${id}" aria-label="Moins">−</button>
        <input type="number" inputmode="numeric" min="0" step="1" data-input="number" data-id="${id}" value="${value ?? ''}" placeholder="—">
        <button class="seg" data-action="inc" data-id="${id}" aria-label="Plus">+</button>
      </div>`;
    case 'time':
      return `<div class="ctrl">
        <input type="time" data-input="time" data-id="${id}" value="${value ?? ''}">
        <button class="small-btn" data-action="now" data-id="${id}">Maintenant</button>
        ${value ? `<button class="small-btn" data-action="clear" data-id="${id}">Effacer</button>` : ''}
      </div>`;
    default: return '';
  }
}

function renderToday() {
  const day = state.day;
  const isToday = day === today();
  const active = activeIndicatorsOn(day);
  const filled = active.filter(i => valueOf(day, i.id) !== null).length;

  let html = `
    <section class="daybar">
      <button class="nav" data-action="prev" aria-label="Jour précédent">‹</button>
      <div class="center">
        <div class="dayname">${esc(formatDayLong(day))}</div>
        <div class="daysub">${isToday ? "Aujourd'hui · " : ''}${filled} / ${active.length} renseignés</div>
      </div>
      <button class="nav" data-action="next" aria-label="Jour suivant" ${isToday ? 'disabled' : ''}>›</button>
    </section>
    ${isToday ? '' : `<button class="back-today" data-action="go-today">Revenir à aujourd'hui</button>`}`;

  for (const p of PILLARS) {
    const inds = active.filter(i => i.pillar === p.id);
    if (!inds.length) {
      html += `<article class="pillar waiting"><div class="pillar-head"><span class="emoji">${p.emoji}</span><span class="name">${esc(p.name)}</span><span class="label">${esc(p.label)}</span></div></article>`;
      continue;
    }
    html += `<article class="pillar"><div class="pillar-head"><span class="emoji">${p.emoji}</span><span class="name">${esc(p.name)}</span><span class="label">${esc(p.label)}</span></div>`;
    for (const ind of inds) {
      const v = valueOf(day, ind.id);
      const ev = evaluate(ind, v, state.data.settings.dayStartHour);
      const badge = ev === 'success' ? '<span class="badge success">✔︎ réussi</span>'
        : ev === 'fail' ? '<span class="badge fail">✘ manqué</span>' : '';
      html += `<div class="ind">
        <div class="ind-head"><span class="ind-name">${esc(ind.name)}</span>${badge}</div>
        <div class="ind-obj">${ind.objective ? 'Objectif ' + esc(formatObjective(ind)) : 'Observation'}</div>
        ${renderControl(ind, v)}
      </div>`;
    }
    html += `</article>`;
  }
  return html;
}

function renderPlaceholder(title, text) {
  return `<div class="placeholder"><h2>${esc(title)}</h2><p>${esc(text)}</p></div>`;
}

function renderScreen() {
  const screen = $('#screen');
  if (state.tab === 'today') screen.innerHTML = renderToday();
  else if (state.tab === 'progress') screen.innerHTML = renderPlaceholder('Progression', 'Écran en construction (étape 3) : grilles des 7 jours, taux sur 4 semaines, reprises et critère de phase.');
  else screen.innerHTML = renderPlaceholder('Dimanche', 'Écran en construction (étape 3) : bilan de la semaine et décision de phase. En attendant, la sauvegarde est dans les Réglages ⚙︎.');
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
}

// --- Réglages ---------------------------------------------------------------
async function prepareExport() {
  const data = await db.loadAll();
  const json = JSON.stringify(buildExport(data, deviceLabel()), null, 2);
  const name = exportFileName();
  state.preparedExport = { json, name, file: new File([json], name, { type: 'application/json' }) };
}

function snapshotText(s) {
  const sum = s.summary;
  return `${sum.indicators} indicateurs, ${sum.entries} saisies${sum.firstDay ? `, du ${fmtDay(sum.firstDay)} au ${fmtDay(sum.lastDay)}` : ''}`;
}

async function renderSettings() {
  const panel = $('#settings');
  const snaps = await db.listSnapshots();
  const last = state.data.settings.lastBackupAt;
  const since = daysSince(last);
  const backupLine = last
    ? `Dernière sauvegarde : ${since === 0 ? "aujourd'hui" : `il y a ${since} jour${since > 1 ? 's' : ''}`}`
    : 'Dernière sauvegarde : jamais';
  const backupWarn = !last || since > 7;

  panel.innerHTML = `
    <header class="topbar">
      <h1>Réglages</h1>
      <button class="icon-btn" data-action="close-settings" aria-label="Fermer">✕</button>
    </header>
    <div class="content">
      <section class="section">
        <h2>💾 Sauvegarde</h2>
        <p class="${backupWarn ? 'warn' : ''}">${backupLine}</p>
        <p class="muted">L'export crée un fichier avec toutes tes données. Range-le en lieu sûr : c'est ta vraie protection.</p>
        <button class="btn primary" data-action="export">Exporter mes données</button>
        <button class="btn" data-action="import">Importer un fichier…</button>
      </section>

      <section class="section">
        <h2>🛟 Copies de sécurité</h2>
        <p class="muted">Créées automatiquement avant chaque import ou restauration. Les 3 dernières sont gardées, sur cet appareil uniquement.</p>
        ${snaps.length ? snaps.map(s => `
          <div class="snap">
            <div><strong>${esc(fmtDateTime(s.createdAt))}</strong> · ${esc(s.cause)}</div>
            <div class="muted">${esc(snapshotText(s))}</div>
            <div class="row">
              <button class="btn" data-action="restore-snap" data-id="${esc(s.id)}">Restaurer</button>
              <button class="btn" data-action="export-snap" data-id="${esc(s.id)}">Exporter</button>
            </div>
          </div>`).join('') : '<p class="muted">Aucune copie pour l\'instant.</p>'}
      </section>

      <section class="section">
        <h2>📋 Indicateurs</h2>
        <p class="muted">Ajout, modification, pause et archivage : en construction (étape 3).</p>
      </section>

      <section class="section">
        <h2>🔒 Confidentialité</h2>
        <p>Tes données sont stockées uniquement sur cet appareil. Elles ne sont envoyées nulle part.</p>
        <p class="muted">Elles ne sont pas chiffrées par l'application. Les fichiers exportés sont lisibles par quiconque y a accès.</p>
        <p class="muted">Stockage persistant : ${state.persisted ? 'accordé' : 'non accordé par le navigateur'}.</p>
      </section>

      <p class="muted" style="text-align:center">Version ${APP_VERSION}</p>
    </div>`;
  prepareExport();
}

async function openSettings() {
  const panel = $('#settings');
  panel.hidden = false;
  await renderSettings();
}

function closeSettings() { $('#settings').hidden = true; renderScreen(); }

function downloadFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function markBackup() {
  state.data.settings = { ...state.data.settings, lastBackupAt: new Date().toISOString() };
  await db.saveSettings(state.data.settings);
  await renderSettings();
}

function doExport() {
  const prep = state.preparedExport;
  if (!prep) { toast('Préparation de l\'export… réessaie dans une seconde.'); prepareExport(); return; }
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

async function handleImportFile(file) {
  let obj;
  try {
    obj = JSON.parse(await file.text());
  } catch (_) {
    await confirmModal({ title: 'Import refusé', html: '<p>Ce fichier n\'est pas lisible (JSON invalide). Tes données n\'ont pas été modifiées.</p>', confirmLabel: 'OK', confirmOnly: true });
    return;
  }
  const res = validateImport(obj);
  if (!res.ok) {
    const list = res.errors.slice(0, 8).map(e => `<li>${esc(e)}</li>`).join('');
    await confirmModal({ title: 'Import refusé', html: `<p>Tes données n'ont pas été modifiées.</p><ul>${list}</ul>${res.errors.length > 8 ? `<p class="muted">… et ${res.errors.length - 8} autre(s) problème(s).</p>` : ''}`, confirmLabel: 'OK', confirmOnly: true });
    return;
  }
  const local = summarize(state.data);
  const f = res.summary;
  const older = isOlderThanLocal(f, local);
  const html = `
    <p><strong>Fichier</strong> (exporté le ${esc(fmtDateTime(res.exportedAt))}${res.device ? ', depuis ' + esc(res.device) : ''}) :<br>
    ${f.indicators} indicateurs (${f.active} actifs), ${f.entries} saisies${f.firstDay ? `, du ${esc(fmtDay(f.firstDay))} au ${esc(fmtDay(f.lastDay))}` : ''}.<br>
    Dernière modification : ${esc(fmtDateTime(f.lastModified))}.</p>
    <p><strong>Cet appareil</strong> :<br>
    ${local.indicators} indicateurs (${local.active} actifs), ${local.entries} saisies${local.firstDay ? `, du ${esc(fmtDay(local.firstDay))} au ${esc(fmtDay(local.lastDay))}` : ''}.<br>
    Dernière modification : ${esc(fmtDateTime(local.lastModified))}.</p>
    ${older ? '<p class="warn">⚠️ Ce fichier est plus ancien que les données de cet appareil. Tu risques de perdre des saisies récentes.</p>' : ''}
    <p>Les données de cet appareil seront <strong>entièrement remplacées</strong>. Une copie de sécurité sera créée avant, restaurable depuis les Réglages.</p>`;
  const ok = await confirmModal({ title: 'Importer ce fichier ?', html, confirmLabel: 'Remplacer mes données', danger: older });
  if (!ok) { toast('Import annulé. Rien n\'a changé.'); return; }
  await db.importData(res.data);
  await reload();
  state.day = today();
  await renderSettings();
  toast('Import terminé. Copie de sécurité créée.');
}

async function restoreSnap(id) {
  const snap = await db.getSnapshot(id);
  if (!snap) { toast('Copie introuvable.'); return; }
  const ok = await confirmModal({
    title: 'Restaurer cette copie ?',
    html: `<p>Copie du ${esc(fmtDateTime(snap.createdAt))} (${esc(snap.cause)}) :<br>${esc(snapshotText(snap))}.</p>
      <p>Tes données actuelles seront remplacées. Elles seront d'abord copiées : tu pourras revenir en arrière.</p>`,
    confirmLabel: 'Restaurer',
  });
  if (!ok) return;
  await db.restoreSnapshot(id);
  await reload();
  state.day = today();
  await renderSettings();
  toast('Copie restaurée. L\'état précédent a été copié.');
}

async function exportSnap(id) {
  const snap = await db.getSnapshot(id);
  if (!snap) return;
  const json = JSON.stringify(buildExport(snap.data, deviceLabel() + ' (copie de sécurité)'), null, 2);
  downloadFile(`tableau-piliers-copie-${snap.createdAt.slice(0, 10)}.json`, json);
}

// --- Événements -------------------------------------------------------------
function findIndicator(id) { return state.data.indicators.find(i => i.id === id); }

document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const { action, id } = el.dataset;
  switch (action) {
    case 'tab': state.tab = el.dataset.tab; renderScreen(); break;
    case 'prev': state.day = addDays(state.day, -1); renderScreen(); break;
    case 'next': if (state.day < today()) { state.day = addDays(state.day, 1); renderScreen(); } break;
    case 'go-today': state.day = today(); renderScreen(); break;
    case 'set': {
      const ind = findIndicator(id);
      const v = ind.type === 'bool' ? el.dataset.v === 'true' : Number(el.dataset.v);
      await setValue(id, valueOf(state.day, id) === v ? null : v); // 2e appui = effacer
      break;
    }
    case 'inc': await setValue(id, (valueOf(state.day, id) ?? 0) + 1); break;
    case 'dec': await setValue(id, Math.max(0, (valueOf(state.day, id) ?? 1) - 1)); break;
    case 'now': await setValue(id, nowHHMM()); break;
    case 'clear': await setValue(id, null); break;
    case 'open-settings': await openSettings(); break;
    case 'close-settings': closeSettings(); break;
    case 'export': doExport(); break;
    case 'import': $('#import-file').click(); break;
    case 'restore-snap': await restoreSnap(id); break;
    case 'export-snap': await exportSnap(id); break;
    case 'apply-update': applyUpdate(); break;
  }
});

// --- Hors ligne et mises à jour (service worker) ---------------------------------
let waitingWorker = null;
let updateRequested = false; // on ne recharge que si TU as demandé la mise à jour
function showUpdateBanner(worker) {
  waitingWorker = worker;
  $('#update-banner').hidden = false;
}
function applyUpdate() {
  if (!waitingWorker) return;
  updateRequested = true;
  $('#update-banner').hidden = true;
  waitingWorker.postMessage('SKIP_WAITING');
}
async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        // Une nouvelle version est prête, et une ancienne tourne déjà : on te demande.
        if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner(w);
      });
    });
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Premier lancement : le service worker prend la main sans recharger la page.
      if (reloading || !updateRequested) return;
      reloading = true;
      location.reload();
    });
    // Vérifie s'il existe une nouvelle version à chaque retour au premier plan.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  } catch (err) {
    console.warn('Service worker non enregistré :', err);
  }
}

document.addEventListener('change', async ev => {
  const el = ev.target;
  if (el.id === 'import-file') {
    const file = el.files && el.files[0];
    el.value = '';
    if (file) await handleImportFile(file);
    return;
  }
  if (!el.dataset.input) return;
  const id = el.dataset.id;
  if (el.dataset.input === 'number') {
    if (el.value === '') return setValue(id, null);
    const n = Number(el.value);
    if (Number.isInteger(n) && n >= 0) return setValue(id, n);
    toast('Nombre entier positif uniquement.');
    renderScreen();
  } else if (el.dataset.input === 'time') {
    if (el.value === '') return setValue(id, null);
    if (isValidTime(el.value)) return setValue(id, el.value);
  }
});

// Retour au premier plan : si la journée a changé, on affiche la nouvelle.
let lastToday = null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.data) return;
  const t = today();
  if (lastToday && t !== lastToday && state.day === lastToday) { state.day = t; renderScreen(); }
  lastToday = t;
});

// --- Démarrage -----------------------------------------------------------------
async function start() {
  try {
    await db.openDB();
    await db.initIfEmpty();
    state.persisted = await db.requestPersistence();
    await reload();
    state.day = today();
    lastToday = state.day;
    renderScreen();
    registerServiceWorker();
  } catch (err) {
    console.error(err);
    $('#screen').innerHTML = `<div class="placeholder"><h2>Erreur au démarrage</h2><p>${esc(err && err.message || err)}</p></div>`;
  }
}
start();

// =============================================================
// app.js — Démarrage, affichage, événements, mises à jour.
// Chaque écran a son fichier : today.js, progress.js, sunday.js, settings.js.
// =============================================================
import { weekStart } from './model.js';
import * as db from './db.js';
import { state, today, reload, saveSettings } from './store.js';
import { $, esc, toast } from './ui.js';
import { renderToday, saveInput, todayActions } from './today.js';
import { renderProgress, progressActions } from './progress.js';
import { renderSunday, saveReviewInput, sundayActions } from './sunday.js';
import { renderSettings, submitForm, updateDraft, handleImportFile, settingsActions } from './settings.js';

const screens = { today: renderToday, progress: renderProgress, sunday: renderSunday };

const actions = {
  ...todayActions, ...progressActions, ...sundayActions, ...settingsActions,
  tab(el) {
    // Rappuyer sur Progression depuis un indicateur ramène au tableau de bord.
    state.progress.ind = null;
    state.tab = el.dataset.tab;
    state.render(true);
  },
  'apply-update': applyUpdate,
};

// --- Affichage ---------------------------------------------------------------
const darkMode = matchMedia('(prefers-color-scheme: dark)');
function applyDisplaySettings() {
  const { theme, textSize } = state.data.settings;
  const root = document.documentElement;
  root.dataset.theme = theme === 'auto' ? (darkMode.matches ? 'dark' : 'light') : theme;
  root.dataset.text = textSize;
  $('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
}
darkMode.addEventListener('change', () => state.data && applyDisplaySettings());

// Reconstruit l'écran en gardant les sections ouvertes et le focus clavier.
state.render = async function render(toTop = false) {
  const open = new Map([...document.querySelectorAll('details[data-keep]')].map(d => [d.dataset.keep, d.open]));
  const focused = document.activeElement?.closest?.('[data-action]')?.dataset;
  const focusSelector = focused && Object.entries(focused).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join('');

  applyDisplaySettings();
  $('#screen').innerHTML = screens[state.tab]();
  document.body.dataset.tab = state.tab;
  document.querySelectorAll('.tabbar [data-tab]').forEach(b => {
    if (b.dataset.tab === state.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  await renderSettings();

  if (toTop) { scrollTo(0, 0); $('#settings').scrollTop = 0; return; }
  document.querySelectorAll('details[data-keep]').forEach(d => { if (open.has(d.dataset.keep)) d.open = open.get(d.dataset.keep); });
  if (focusSelector) document.querySelector(focusSelector)?.focus({ preventScroll: true });
};

// --- Événements ----------------------------------------------------------------
// Une écriture qui échoue (stockage plein…) doit se voir, jamais passer inaperçue.
async function guard(work) {
  try { await work(); } catch (err) {
    console.error(err);
    toast('Non enregistré. Exporte tes données depuis Réglages, puis réessaie.');
  }
}

document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-action]');
  const action = el && actions[el.dataset.action];
  if (action) guard(() => action(el));
});

document.addEventListener('submit', ev => {
  ev.preventDefault();
  guard(() => submitForm(ev.target));
});

document.addEventListener('change', ev => {
  const el = ev.target;
  if (el.id === 'import-file') {
    const file = el.files && el.files[0];
    if (file) guard(async () => { await handleImportFile(file); el.value = ''; });
  } else if (el.dataset.input === 'entry') guard(() => saveInput(el));
  else if (el.dataset.input === 'draft') updateDraft(el);
  else if (el.dataset.input === 'setting') {
    const { field } = el.dataset;
    const text = field === 'theme' || field === 'textSize';
    guard(async () => { await saveSettings({ [field]: text ? el.value : Number(el.value) }); state.render(); });
  }
});

document.addEventListener('input', ev => {
  if (ev.target.dataset.input === 'review') guard(() => saveReviewInput(ev.target));
});

// Les graphiques sont dessinés à la largeur de l'écran.
let lastWidth = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === lastWidth || !state.data || state.tab !== 'progress') return;
  lastWidth = innerWidth;
  state.render();
});

// Retour au premier plan : si la journée a changé, on affiche la nouvelle.
let lastToday = null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.data) return;
  const t = today();
  if (t !== lastToday) {
    if (state.day === lastToday) state.day = t;
    if (state.week === weekStart(lastToday)) state.week = weekStart(t);
    lastToday = t;
    if (!state.settings) state.render();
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

// --- Démarrage -----------------------------------------------------------------
async function start() {
  try {
    await db.openDB();
    await db.prepareData();
    state.persisted = await db.requestPersistence();
    await reload();
    lastToday = state.day;
    await state.render();
  } catch (err) {
    console.error(err);
    $('#screen').innerHTML = `<h1>L'application n'a pas pu ouvrir tes données</h1>
      <p>Rien n'a été effacé. Ferme-la complètement, puis rouvre-la. Si cela continue, envoie ce message : ${esc(err && err.message || err)}</p>`;
  }
  registerServiceWorker(); // même en cas d'erreur : une correction doit pouvoir arriver
}
start();

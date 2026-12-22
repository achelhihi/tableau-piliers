// =============================================================
// ui.js — Petits outils d'affichage communs à tous les écrans.
// =============================================================
import { formatDuration } from './stats.js';
import { parseDay, minutesToTime, formatNumber, formatValue } from './model.js';

export const $ = sel => document.querySelector(sel);

export function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const dateFormat = options => day => (day ? parseDay(day).toLocaleDateString('fr-FR', options) : '—');
export const fmtDay = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });
export const fmtShort = dateFormat({ day: 'numeric', month: 'short' });
export const fmtWeekday = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' });
export const fmtMonth = dateFormat({ month: 'long', year: 'numeric' });

export function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const plural = (n, word) => `${n}\u00a0${word}${n > 1 ? 's' : ''}`;
export const pct = n => (n === null ? '—' : `${n}\u00a0%`);

// Écart en points entre deux taux, ou texte vide si l'un des deux est inconnu.
export function deltaText(now, before) {
  if (now === null || before === null) return '';
  const d = now - before;
  return d === 0 ? 'stable' : `${d > 0 ? '+' : '−'}${Math.abs(d)}\u00a0pts`;
}

// Moyenne lisible selon le type (voir describeValues dans stats.js).
export function fmtAverage(ind, average) {
  if (ind.type === 'bool') return `${Math.round(average * 100)}\u00a0% de Oui`;
  if (ind.type === 'time') return minutesToTime(average);
  return formatValue(ind, Math.round(average * 10) / 10);
}

export function fmtAverageDelta(ind, now, before) {
  const d = now - before;
  const sign = d > 0 ? '+' : '−';
  if (ind.type === 'bool') return Math.round(d * 100) ? `${sign}${Math.abs(Math.round(d * 100))}\u00a0pts` : 'stable';
  if (ind.type === 'time') {
    const m = Math.abs(Math.round(d));
    return m ? `${m < 60 ? `${m}\u00a0min` : formatDuration(m)} plus ${d > 0 ? 'tard' : 'tôt'}` : 'stable';
  }
  const rounded = Math.round(Math.abs(d) * 10) / 10;
  return rounded ? `${sign}${formatNumber(rounded)}` : 'stable';
}

let toastTimer = null;
export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

// Fenêtre de confirmation. Résout true (confirmé) ou false (annulé, Échap).
// typed : mot à recopier pour débloquer la confirmation (actions irréversibles).
export function confirmModal({ title, html, confirmLabel = 'Confirmer', danger = false, confirmOnly = false, typed = null }) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal';
    dialog.setAttribute('aria-labelledby', 'modal-title');
    dialog.innerHTML = `
      <h2 id="modal-title">${esc(title)}</h2>
      ${html}
      ${typed ? `<label class="field"><span>Écris ${esc(typed)} pour confirmer</span><input data-typed autocomplete="off" autocapitalize="characters"></label>` : ''}
      <div class="row">
        ${confirmOnly ? '' : '<button class="btn" data-m="cancel">Annuler</button>'}
        <button class="btn ${danger ? 'danger' : 'primary'}" data-m="ok" ${typed ? 'disabled' : ''}>${esc(confirmLabel)}</button>
      </div>`;
    const close = ok => { dialog.remove(); resolve(ok); };
    dialog.addEventListener('cancel', e => { e.preventDefault(); close(false); });
    dialog.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => close(b.dataset.m === 'ok')));
    dialog.querySelector('[data-typed]')?.addEventListener('input', e => {
      dialog.querySelector('[data-m="ok"]').disabled = e.target.value.trim().toUpperCase() !== typed;
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

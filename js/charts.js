// =============================================================
// charts.js — Graphiques SVG faits main. Un jour sans donnée reste un vide :
// la ligne s'interrompt, rien n'est inventé ni relié par-dessus un trou.
//
// points = [{ label (axe), tip (valeur exacte en clair), y (nombre ou null) }]
// Toucher, survoler ou utiliser ← → affiche la valeur exacte ; un tableau la répète.
// =============================================================
import { esc } from './ui.js';

const PAD = { top: 14, right: 12, bottom: 22, left: 40 };

function linePath(points, x, y) {
  let d = '', pen = false;
  points.forEach((p, i) => {
    if (p.y === null) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`;
    pen = true;
  });
  return d;
}

function barPath(cx, w, top, base) {
  const r = Math.min(4, w / 2, base - top);
  const l = cx - w / 2, e = cx + w / 2;
  return `M${l} ${base}V${top + r}Q${l} ${top} ${l + r} ${top}H${e - r}Q${e} ${top} ${e} ${top + r}V${base}Z`;
}

// kind : 'line' | 'bars'. ticks : [{ v, label }]. target : { v, label } ou null.
export function chart({ id, title, kind = 'line', points, min, max, ticks, target = null, height = 170, quiet = false }) {
  const filled = points.map((p, i) => (p.y === null ? -1 : i)).filter(i => i >= 0);
  const head = `<figcaption>${esc(title)}</figcaption>`;
  if (!filled.length) return `<figure class="chart">${head}<p class="empty">Aucune donnée sur cette période.</p></figure>`;

  const width = Math.min(document.documentElement.clientWidth - 32, 688);
  const plotW = width - PAD.left - PAD.right, base = height - PAD.bottom;
  const slot = plotW / points.length;
  const x = i => PAD.left + slot * (i + 0.5);
  const y = v => base - ((v - min) / (max - min || 1)) * (base - PAD.top);
  const last = filled[filled.length - 1];
  const labelled = [...new Set(points.length <= 8 ? points.map((_, i) => i) : [0, Math.floor((points.length - 1) / 2), points.length - 1])];
  const anchor = i => (points.length > 8 && i === 0 ? 'start' : points.length > 8 && i === points.length - 1 ? 'end' : 'middle');
  const barW = Math.max(1.5, Math.min(24, slot - 2));

  const marks = kind === 'bars'
    ? filled.map(i => `<path class="bar" d="${barPath(x(i), barW, Math.min(y(points[i].y), base - 1), base)}"/>`).join('')
    : `<path class="line" d="${linePath(points, x, y)}"/>${filled
      .filter(i => points.length <= 31 || (points[i - 1]?.y ?? null) === null && (points[i + 1]?.y ?? null) === null)
      .map(i => `<circle class="dot" cx="${x(i)}" cy="${y(points[i].y)}" r="${points.length <= 31 ? 4 : 3}"/>`).join('')}`;

  const data = { x0: PAD.left, slot, xs: points.map((_, i) => x(i)), ys: points.map(p => (p.y === null ? null : y(p.y))), tips: points.map(p => p.tip) };
  return `<figure class="chart ${quiet ? 'quiet' : ''}" data-chart='${esc(JSON.stringify(data))}'>
    ${head}
    <output class="readout">${esc(points[last].tip)}</output>
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" tabindex="0" role="img" aria-label="${esc(title)}. Flèches gauche et droite pour lire les valeurs.">
      ${ticks.map(t => `<line class="grid" x1="${PAD.left}" x2="${width - PAD.right}" y1="${y(t.v)}" y2="${y(t.v)}"/>
        <text x="${PAD.left - 6}" y="${y(t.v) + 4}" text-anchor="end">${esc(t.label)}</text>`).join('')}
      ${marks}
      ${target ? `<line class="target" x1="${PAD.left}" x2="${width - PAD.right}" y1="${y(target.v)}" y2="${y(target.v)}"/>` : ''}
      ${labelled.map(i => `<text x="${anchor(i) === 'start' ? PAD.left : anchor(i) === 'end' ? width - PAD.right : x(i)}" y="${height - 5}" text-anchor="${anchor(i)}">${esc(points[i].label)}</text>`).join('')}
      <line class="cursor" x1="${x(last)}" x2="${x(last)}" y1="${PAD.top}" y2="${base}"/>
      <circle class="cursor-dot" cx="${x(last)}" cy="${y(points[last].y)}" r="5"/>
    </svg>
    ${target ? `<p class="legend"><i class="dash"></i>${esc(target.label)}</p>` : ''}
    <details class="table" data-keep="${esc(id)}"><summary>Voir les valeurs</summary><ul>${points.map(p => `<li>${esc(p.tip)}</li>`).join('')}</ul></details>
  </figure>`;
}

function moveCursor(figure, i) {
  const d = JSON.parse(figure.dataset.chart);
  const at = Math.max(0, Math.min(d.tips.length - 1, i));
  figure.dataset.at = at;
  figure.querySelector('.readout').textContent = d.tips[at];
  const line = figure.querySelector('.cursor'), dot = figure.querySelector('.cursor-dot');
  line.setAttribute('x1', d.xs[at]); line.setAttribute('x2', d.xs[at]);
  dot.style.display = d.ys[at] === null ? 'none' : '';
  if (d.ys[at] !== null) { dot.setAttribute('cx', d.xs[at]); dot.setAttribute('cy', d.ys[at]); }
}

function onPointer(ev) {
  const svg = ev.target.closest?.('[data-chart] svg');
  if (!svg) return;
  const figure = svg.closest('[data-chart]');
  const { x0, slot } = JSON.parse(figure.dataset.chart);
  moveCursor(figure, Math.floor((ev.clientX - svg.getBoundingClientRect().left - x0) / slot));
}
document.addEventListener('pointerdown', onPointer);
document.addEventListener('pointermove', onPointer);
document.addEventListener('keydown', ev => {
  const figure = ev.target.closest?.('[data-chart]');
  if (!figure || ev.target.tagName !== 'svg' || !['ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
  ev.preventDefault();
  const at = Number(figure.dataset.at ?? JSON.parse(figure.dataset.chart).tips.length - 1);
  moveCursor(figure, at + (ev.key === 'ArrowLeft' ? -1 : 1));
});

// Graduations rondes entre min et max.
export function niceTicks(min, max, count = 4) {
  const raw = (max - min || 1) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw);
  const from = Math.floor(min / step) * step;
  const out = [];
  for (let k = 0; ; k++) {
    const v = Math.round((from + k * step) * 1000) / 1000;
    out.push(v);
    if (v >= max) return out;
  }
}

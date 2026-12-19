// Gráfico del detalle de un prop: barras partido a partido con la línea superpuesta y arrastrable, pestañas de
// ventana (L5, L10, L20, temporada, vs rival, local, visitante, temporada anterior) con su % de acierto, y la
// probabilidad del modelo recalculada para la línea que el usuario elija. Las cuentas son las de betmath.js
// (splitGames, hitRate, summarize, propOver, price): aquí solo se ordenan para pintarlas.
// Arriba, la lógica pura (con tests en test/prop-chart.test.mjs); abajo, el componente del DOM.
import * as bm from './betmath.js';
import { esc } from './ui/html.js';

// ======================= lógica pura =======================
export const TABS = [
  { id: 'l5', label: 'L5', title: 'Últimos 5 partidos' },
  { id: 'l10', label: 'L10', title: 'Últimos 10 partidos' },
  { id: 'l20', label: 'L20', title: 'Últimos 20 partidos' },
  { id: 'season', label: 'Temporada', title: 'Temporada actual' },
  { id: 'h2h', label: 'vs rival', title: 'Contra este rival' },
  { id: 'home', label: 'Local', title: 'De local esta temporada' },
  { id: 'away', label: 'Visitante', title: 'De visitante esta temporada' },
  { id: 'prev', label: 'Temp. ant.', title: 'Temporada anterior' },
];
export const DEFAULT_TAB = 'l10';
const WINDOW = { l5: { window: 'l5' }, l10: { window: 'l10' }, l20: { window: 'l20' }, season: { window: 'season' }, h2h: { window: 'h2h' }, home: { window: 'season', location: 'home' }, away: { window: 'season', location: 'away' }, prev: { window: 'prev' } };
// Pestaña que viene en la URL (?w=…): si no es válida, la de por defecto.
export const tabFromParam = (v) => (TABS.some((t) => t.id === v) ? v : DEFAULT_TAB);

// Partidos de una pestaña (del más reciente al más antiguo). base: los demás filtros del detalle (descanso, compañero…).
export const tabGames = (games, tab, { oppId = null, base = {} } = {}) => bm.splitGames(games ?? [], { ...base, ...(WINDOW[tab] ?? WINDOW[DEFAULT_TAB]), oppId });

// Acierto sobre la línea: n = partidos decididos (sin empates con la línea), como el pct de betmath.hitRate.
export function hitsAt(values, line, side = 'Over') {
  const r = bm.hitRate(values, line, side);
  return { hits: r.hits, n: r.n - r.pushes, pushes: r.pushes, games: r.n, pct: r.pct };
}

const fin = (xs) => xs.filter(Number.isFinite);
// Una entrada por pestaña con su acierto para esa línea. Sin datos no se inventa nada: disabled + reason.
export function tabsModel({ games, valueOf, line, side = 'Over', oppId = null, oppAbbr = '', base = {}, venue = null } = {}) {
  return TABS.map((t) => {
    const values = fin(tabGames(games, t.id, { oppId, base }).map(valueOf));
    const label = t.id === 'h2h' && oppAbbr ? `vs ${oppAbbr}` : t.label;
    const title = t.id === 'h2h' && oppAbbr ? `Contra ${oppAbbr}` : t.title;
    let reason = null;
    if (t.id === 'h2h' && oppId == null) reason = 'Sin partido próximo: no se sabe el rival.';
    else if (!values.length) {
      reason = t.id === 'h2h' ? `No hay partidos contra ${oppAbbr || 'este rival'} en su historial.`
        : t.id === 'prev' ? 'Sin partidos de la temporada anterior.'
        : t.id === 'home' ? 'Sin partidos de local esta temporada.'
        : t.id === 'away' ? 'Sin partidos de visitante esta temporada.'
        : 'Sin partidos con estos filtros.';
    }
    return { id: t.id, label, title, ...hitsAt(values, line, side), disabled: reason != null, reason, today: venue != null && venue === t.id };
  });
}

// Probabilidad del modelo para otra línea, con la media y la varianza del prop del servidor (bm.propOver, la misma
// cuenta que lib/props.mjs) y su cuota justa. model: { kind, mean, variance } | null.
export function modelAt(model, line, side = 'Over') {
  if (!model || !Number.isFinite(model.mean) || !Number.isFinite(model.variance) || !Number.isFinite(line)) return null;
  const over = bm.propOver(model.kind, model.mean, model.variance, line);
  const p = side === 'Under' ? 1 - over : over;
  return { p, fair: bm.price(p).fair };
}

// Rango de la línea: de 0.5 a un poco más que el mejor partido (o la línea de la casa), en pasos de 0.5.
export function lineBounds(values, houseLine) {
  const top = Math.max(0, ...fin(values), Number.isFinite(houseLine) ? houseLine : 0);
  return { min: 0.5, max: Math.max(1.5, Math.ceil(top) + 0.5), step: 0.5 };
}
export const snapLine = (v, { min = 0.5, max = Infinity, step = 0.5 } = {}) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v / step) * step)) : min);

// Escala vertical: geo = { top, plot, max } (píxeles desde arriba; max = valor en el borde superior).
export const scaleMax = (values, ...refs) => Math.max(1, ...fin(values), ...fin(refs)) * 1.1;
export const yOf = (v, { top, plot, max }) => top + plot - (Math.min(Math.max(v, 0), max) / max) * plot;
export const lineAtY = (y, { top, plot, max }, bounds) => snapLine(((top + plot - y) / plot) * max, bounds);

// 'pos' acierta, 'neg' falla, 'push' empata con la línea (según el lado elegido).
export const outcome = (v, line, side = 'Over') => (v === line ? 'push' : (side === 'Under' ? v < line : v > line) ? 'pos' : 'neg');

// Etiquetas del margen: cada una en su y si caben; si chocan, las de menos prioridad (las últimas) se apartan.
export function spreadLabels(items, gap = 16, lo = 0, hi = Infinity) {
  const placed = [];
  const clash = (y) => placed.find((p) => Math.abs(p.y - y) < gap);
  for (const it of items) {
    const start = Math.min(hi, Math.max(lo, it.y));
    let y = start, hit = clash(y), dir = hit && start < hit.y ? -1 : 1;
    for (let turn = 0; hit && turn < 2; turn++) {
      for (y = start; (hit = clash(y)) && y >= lo && y <= hi;) y = hit.y + dir * gap;
      if (y < lo || y > hi) { hit = true; dir = -dir; } // no cabe hacia ese lado: se prueba el otro
    }
    placed.push({ ...it, y: Math.min(hi, Math.max(lo, y)) });
  }
  return placed;
}

const num = (x) => (Number.isFinite(x) ? String(Math.round(x * 10) / 10) : '—');
export const pctText = (p) => (p == null ? '—' : `${Math.round(p * 100)}%`);
const SIDE_VERB = { Over: 'superó', Under: 'quedó por debajo de' };
// Resumen en una frase, para todos y para el lector de pantalla.
export function summaryText({ title, hits, n, pushes = 0, pct, line, side = 'Over', stat = '', avg, median }) {
  if (!n && !pushes) return `${title}: sin partidos.`;
  const push = pushes ? ` (${pushes} ${pushes === 1 ? 'empate' : 'empates'} con la línea, no ${pushes === 1 ? 'cuenta' : 'cuentan'})` : '';
  return `${title}: ${SIDE_VERB[side] ?? SIDE_VERB.Over} ${line} ${stat} en ${hits} de ${n} ${n === 1 ? 'partido' : 'partidos'}${pct == null ? '' : ` (${pctText(pct)})`}${push}. Promedio ${num(avg)}, mediana ${num(median)}.`;
}

// ======================= componente =======================
const GEO = { height: 248, top: 20, bottom: 38 };
const SLOT_MIN = 34; // ancho mínimo de cada barra con su etiqueta: con muchos partidos el gráfico se desplaza
const day = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : `${d.getDate()}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
const r2 = (x) => Math.round(x * 100) / 100;
const tone = (pct) => (pct == null ? 'na' : pct >= 0.65 ? 'pos' : pct >= 0.45 ? 'mid' : 'neg');
const RES = { pos: 'Acierta', neg: 'Falla', push: 'Empata con la línea' };
const SIDE = { Over: 'Más de', Under: 'Menos de' };

// createPropChart({ onTab(id), onLine(línea) }) → { el, update(datos) }.
// datos: { games, valueOf(g), stat (nombre de la estadística), side, line, houseLine, houseLabel, oppId, oppAbbr,
//          venue ('home'|'away'|null), base (filtros de splitGames), model ({ kind, mean, variance }|null), modelWhy,
//          tab, fixedLine (true: estadística 0/1, la línea no se mueve) }
export function createPropChart({ onTab, onLine } = {}) {
  const el = document.createElement('section');
  el.className = 'pc';
  el.setAttribute('aria-label', 'Historial partido a partido');
  el.innerHTML = `
    <div class="pc-tabs" role="tablist" aria-label="Ventana de partidos">${TABS.map((t) => `<button type="button" role="tab" class="pc-tab" id="pc-tab-${t.id}" data-tab="${t.id}" aria-controls="pc-panel"><span class="pc-tab-l"></span><b class="pc-tab-p num"></b><small class="pc-tab-n num"></small></button>`).join('')}</div>
    <p class="pc-why" data-why hidden></p>
    <div class="pc-panel" id="pc-panel" role="tabpanel" tabindex="-1">
      <p class="pc-sum" data-sum></p>
      <div class="pc-ctl" role="group" aria-label="Línea">
        <button type="button" class="pc-step" data-step="-1" aria-label="Bajar la línea medio punto">−</button>
        <label class="pc-slider"><span class="sr-only">Línea</span><input type="range" data-range></label>
        <button type="button" class="pc-step" data-step="1" aria-label="Subir la línea medio punto">+</button>
        <output class="pc-line num" data-out></output>
        <button type="button" class="pc-reset" data-reset hidden></button>
      </div>
      <p class="pc-model" data-model aria-live="polite"></p>
      <div class="pc-plot" data-plot>
        <div class="pc-scroll" data-scroll></div>
        <div class="pc-gutter" data-gutter aria-hidden="true"></div>
        <div class="pc-tip" data-tip aria-hidden="true" hidden></div>
      </div>
      <ul class="pc-legend" aria-hidden="true"><li><i class="pc-k pc-k-pos"></i>Acierta</li><li><i class="pc-k pc-k-neg"></i>Falla</li><li><i class="pc-k pc-k-line"></i>Línea</li><li><i class="pc-k pc-k-avg"></i>Promedio</li><li><i class="pc-k pc-k-med"></i>Mediana</li><li>@ = de visitante</li></ul>
      <details class="pc-table"><summary>Ver como tabla</summary><div data-table></div></details>
    </div>`;
  const $ = (s) => el.querySelector(s);
  const range = $('[data-range]'), scroll = $('[data-scroll]'), gutter = $('[data-gutter]'), tip = $('[data-tip]'), plot = $('[data-plot]');
  let d = null, line = null, tabs = [], rows = [], geo = null, bounds = lineBounds([]), sig = '', dragging = false, active = 0;

  const rowsOf = () => [...tabGames(d.games, d.tab, d)].reverse().map((g) => ({ g, v: d.valueOf(g) })).filter((x) => Number.isFinite(x.v)); // cronológico
  const setLine = (v, commit) => {
    const next = snapLine(v, bounds);
    if (next !== line) { line = next; applyLine(); }
    if (commit && line !== d.line) onLine?.(line);
  };

  // Todo lo que depende de la línea, sin reconstruir el gráfico (así se puede arrastrar sin perder el puntero ni el foco).
  function applyLine() {
    tabs = tabsModel({ ...d, line });
    for (const t of tabs) {
      const b = $(`[data-tab="${t.id}"]`);
      b.querySelector('.pc-tab-l').textContent = t.label;
      b.querySelector('.pc-tab-p').textContent = t.disabled ? '—' : pctText(t.pct);
      b.querySelector('.pc-tab-n').textContent = t.disabled ? 'sin datos' : `${t.hits}/${t.n}`;
      b.dataset.tone = t.disabled ? 'na' : tone(t.pct);
      b.setAttribute('aria-selected', String(t.id === d.tab));
      b.setAttribute('aria-disabled', String(t.disabled));
      b.tabIndex = t.id === d.tab ? 0 : -1;
      b.classList.toggle('pc-today', t.today);
      b.title = t.disabled ? t.reason : t.title;
      b.setAttribute('aria-label', t.disabled ? `${t.title}: sin datos. ${t.reason}` : `${t.title}: ${pctText(t.pct)} de acierto, ${t.hits} de ${t.n}${t.today ? '. Sede del próximo partido' : ''}`);
    }
    const off = tabs.filter((t) => t.disabled && t.id !== d.tab), why = $('[data-why]');
    why.hidden = !off.length;
    why.textContent = off.map((t) => `${t.label}: ${t.reason}`).join(' ');
    const cur = tabs.find((t) => t.id === d.tab) ?? tabs[0];
    $('#pc-panel').setAttribute('aria-labelledby', `pc-tab-${cur.id}`);
    const sm = bm.summarize(rows.map((x) => x.v));
    $('[data-sum]').textContent = cur.disabled ? cur.reason : summaryText({ ...cur, line, side: d.side, stat: d.stat, avg: sm.avg, median: sm.median });

    range.value = String(line);
    range.setAttribute('aria-valuetext', `${SIDE[d.side] ?? ''} ${line} ${d.stat}: ${cur.label} ${pctText(cur.pct)}`);
    $('[data-out]').textContent = `${SIDE[d.side] ?? ''} ${line}`;
    const reset = $('[data-reset]'), house = Number.isFinite(d.houseLine);
    reset.hidden = !house || line === d.houseLine;
    reset.textContent = house ? `Volver a la línea de ${d.houseLabel ?? 'la casa'} (${d.houseLine})` : '';
    const m = modelAt(d.model, line, d.side), mEl = $('[data-model]');
    mEl.innerHTML = m
      ? `Modelo Oddsy para ${esc((SIDE[d.side] ?? '').toLowerCase())} ${esc(line)}: <b class="num">${esc((m.p * 100).toFixed(1))}%</b> · cuota justa <b class="num">${esc(m.fair.toFixed(2))}</b>`
      : `<span class="pc-muted">${esc(d.modelWhy ?? 'El modelo no tiene probabilidad para esta estadística.')}</span>`;

    if (!geo) return;
    for (const r of scroll.querySelectorAll('[data-i]')) r.dataset.o = outcome(rows[+r.dataset.i].v, line, d.side);
    const y = r2(yOf(line, geo));
    for (const l of scroll.querySelectorAll('[data-ly]')) { l.setAttribute('y1', y); l.setAttribute('y2', y); }
    paintGutter(sm);
    paintTable();
    if (!tip.hidden) showTip(active);
  }

  function paintGutter(sm) {
    const items = [{ k: 'line', y: yOf(line, geo), text: String(line) }];
    if (rows.length) items.push({ k: 'avg', y: yOf(sm.avg, geo), text: `Prom ${num(sm.avg)}` }, { k: 'med', y: yOf(sm.median, geo), text: `Med ${num(sm.median)}` });
    gutter.innerHTML = spreadLabels(items, 18, 9, geo.top + geo.plot).map((it) => (it.k === 'line'
      ? `<span class="pc-g pc-g-line num" data-grip style="top:${r2(it.y)}px">${esc(it.text)}</span>`
      : `<span class="pc-g pc-g-${it.k} num" style="top:${r2(it.y)}px">${esc(it.text)}</span>`)).join('');
  }

  function paintTable() {
    const body = rows.map(({ g, v }) => `<tr><td>${esc(day(g.date))}</td><td>${esc(`${g.home ? 'vs' : '@'} ${g.opp?.abbr ?? '—'}`)}</td><td>${g.home ? 'Local' : 'Visitante'}</td><td class="num">${esc(num(v))}</td><td>${RES[outcome(v, line, d.side)]}</td></tr>`).reverse().join('');
    $('[data-table]').innerHTML = rows.length
      ? `<div class="table-wrap"><table class="tbl"><caption class="sr-only">${esc(`${d.stat} por partido frente a la línea ${line}, del más reciente al más antiguo`)}</caption><thead><tr><th scope="col">Fecha</th><th scope="col">Rival</th><th scope="col">Sede</th><th scope="col">${esc(d.stat)}</th><th scope="col">${esc(`${SIDE[d.side] ?? ''} ${line}`)}</th></tr></thead><tbody>${body}</tbody></table></div>`
      : '<p class="pc-muted">Sin partidos.</p>';
  }

  // Reconstruye el SVG: solo cuando cambian los partidos de la pestaña o la escala.
  function paintChart() {
    const n = rows.length;
    hideTip();
    $('.pc-legend').hidden = $('.pc-table').hidden = !n;
    if (!n) { geo = null; scroll.innerHTML = ''; gutter.innerHTML = ''; plot.hidden = true; return; }
    plot.hidden = false;
    const vals = rows.map((x) => x.v), sm = bm.summarize(vals);
    geo = { top: GEO.top, plot: GEO.height - GEO.top - GEO.bottom, max: scaleMax(vals, line, d.houseLine) };
    const base = geo.top + geo.plot, slot = 100 / n, pad = Math.min(slot * 0.18, 4);
    const showVals = n <= 20;
    const bars = rows.map(({ g, v }, i) => {
      const hgt = r2(Math.max(base - yOf(v, geo), 2)), cx = `${r2((i + 0.5) * slot)}%`;
      return `<rect class="pc-bar" data-i="${i}" x="${r2(i * slot + pad)}%" y="${r2(base - hgt)}" width="${r2(slot - 2 * pad)}%" height="${hgt}" rx="3"></rect>
        <text class="pc-lab" x="${cx}" y="${base + 14}" text-anchor="middle"><tspan x="${cx}">${esc(day(g.date))}</tspan><tspan x="${cx}" dy="12">${esc(`${g.home ? '' : '@'}${g.opp?.abbr ?? ''}`)}</tspan></text>`;
    }).join('');
    // Encima de las líneas de referencia: los valores (con halo del fondo) y las zonas de toque y foco de cada partido.
    const tops = rows.map(({ g, v }, i) => {
      const hgt = r2(Math.max(base - yOf(v, geo), 2)), cx = `${r2((i + 0.5) * slot)}%`;
      const lab = `${day(g.date)}, ${g.home ? 'contra' : 'en casa de'} ${g.opp?.abbr ?? 'rival'}: ${num(v)} ${d.stat}`;
      return `${showVals ? `<text class="pc-val" x="${cx}" y="${r2(base - hgt - 5)}" text-anchor="middle">${esc(num(v))}</text>` : ''}
        <rect class="pc-hit" data-h="${i}" x="${r2(i * slot)}%" y="0" width="${r2(slot)}%" height="${GEO.height}" tabindex="${i === n - 1 ? 0 : -1}" role="img" aria-label="${esc(lab)}"></rect>`;
    }).join('');
    const ref = (cls, v) => { const y = r2(yOf(v, geo)); return `<line class="${cls}" x1="0" x2="100%" y1="${y}" y2="${y}"></line>`; };
    const yl = r2(yOf(line, geo));
    scroll.innerHTML = `<svg class="pc-svg" width="100%" height="${GEO.height}" style="min-width:${n * SLOT_MIN}px" role="group" aria-label="${esc(`${d.stat} por partido, del más antiguo al más reciente. Flechas izquierda y derecha para recorrer los partidos.`)}">
      <line class="pc-axis" x1="0" x2="100%" y1="${base}" y2="${base}"></line>
      ${bars}
      ${ref('pc-avg', sm.avg)}${ref('pc-med', sm.median)}
      <line class="pc-ref" data-ly x1="0" x2="100%" y1="${yl}" y2="${yl}"></line>
      ${tops}
      ${d.fixedLine ? '' : `<line class="pc-drag" data-ly data-grip x1="0" x2="100%" y1="${yl}" y2="${yl}"></line>`}
    </svg>`;
    active = n - 1;
    scroll.scrollLeft = scroll.scrollWidth; // lo más reciente a la vista
    plot.classList.toggle('pc-fixed', !!d.fixedLine);
  }

  // --- burbuja con el valor del partido (al pasar, tocar o enfocar) ---
  function showTip(i) {
    const x = rows[i];
    if (!x || !geo) return hideTip();
    active = i;
    const o = outcome(x.v, line, d.side), diff = Math.round(Math.abs(x.v - line) * 10) / 10;
    const extra = [x.g.result === 'W' ? 'Ganó' : x.g.result === 'L' ? 'Perdió' : '', Number.isFinite(x.g.minutes) ? `${Math.round(x.g.minutes)} min` : ''].filter(Boolean).join(' · ');
    tip.innerHTML = `<b class="num">${esc(num(x.v))} ${esc(d.stat)}</b><span>${esc(day(x.g.date))} · ${esc(`${x.g.home ? 'vs' : '@'} ${x.g.opp?.abbr ?? ''}`)}</span><span class="pc-tip-${o}">${RES[o]}${o === 'push' ? '' : ` por ${esc(diff)}`}</span>${extra ? `<span>${esc(extra)}</span>` : ''}`;
    tip.hidden = false;
    for (const b of scroll.querySelectorAll('.pc-bar')) b.classList.toggle('pc-on', +b.dataset.i === i);
    const bar = scroll.querySelector(`.pc-bar[data-i="${i}"]`).getBoundingClientRect(), box = plot.getBoundingClientRect();
    const w = tip.offsetWidth, left = Math.min(Math.max(bar.left + bar.width / 2 - box.left - w / 2, 0), box.width - w);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(bar.top - box.top - tip.offsetHeight - 6, 0)}px`;
  }
  function hideTip() {
    tip.hidden = true;
    for (const b of scroll.querySelectorAll('.pc-on')) b.classList.remove('pc-on');
  }
  const hitOf = (e) => e.target.closest?.('[data-h]');
  scroll.addEventListener('pointermove', (e) => { const t = hitOf(e); if (t && !dragging) showTip(+t.dataset.h); });
  scroll.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !scroll.contains(document.activeElement)) hideTip(); });
  scroll.addEventListener('click', (e) => { const t = hitOf(e); if (t) showTip(+t.dataset.h); });
  scroll.addEventListener('focusin', (e) => { const t = hitOf(e); if (t) showTip(+t.dataset.h); });
  scroll.addEventListener('focusout', hideTip);
  scroll.addEventListener('scroll', hideTip, { passive: true });
  scroll.addEventListener('keydown', (e) => {
    const t = hitOf(e);
    if (!t) return;
    const i = +t.dataset.h, to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : e.key === 'Escape' ? -2 : null;
    if (to === -2) return hideTip();
    if (to == null || to < 0 || to >= rows.length) return;
    e.preventDefault();
    t.tabIndex = -1;
    const next = scroll.querySelector(`[data-h="${to}"]`);
    next.tabIndex = 0;
    next.focus();
    next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });

  // --- arrastre de la línea (sobre la propia línea o su etiqueta del margen) ---
  plot.addEventListener('pointerdown', (e) => {
    if (!e.target.closest?.('[data-grip]') || !geo || d.fixedLine) return;
    e.preventDefault();
    dragging = true;
    hideTip();
    plot.classList.add('pc-dragging');
    plot.setPointerCapture?.(e.pointerId);
  });
  plot.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    setLine(lineAtY(e.clientY - scroll.getBoundingClientRect().top, geo, bounds), false);
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    plot.classList.remove('pc-dragging');
    plot.releasePointerCapture?.(e.pointerId);
    if (line !== d.line) onLine?.(line);
  };
  plot.addEventListener('pointerup', endDrag);
  plot.addEventListener('pointercancel', endDrag);

  // --- control deslizante y botones ± ---
  range.addEventListener('input', () => setLine(parseFloat(range.value), false));
  range.addEventListener('change', () => setLine(parseFloat(range.value), true));
  el.addEventListener('click', (e) => {
    const step = e.target.closest?.('[data-step]'), tab = e.target.closest?.('[data-tab]');
    if (step) setLine(line + Number(step.dataset.step) * bounds.step, true);
    else if (e.target.closest?.('[data-reset]')) { setLine(d.houseLine, true); range.focus(); }
    else if (tab && tab.dataset.tab !== d.tab && tab.getAttribute('aria-disabled') !== 'true') onTab?.(tab.dataset.tab);
  });
  // Pestañas: flechas, Inicio y Fin mueven el foco; Enter o espacio (clic) eligen.
  $('.pc-tabs').addEventListener('keydown', (e) => {
    const list = [...el.querySelectorAll('[data-tab]')], i = list.indexOf(e.target.closest('[data-tab]'));
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : null;
    if (i < 0 || to == null) return;
    e.preventDefault();
    list[(to + list.length) % list.length].focus();
  });

  function update(data) {
    d = { side: 'Over', base: {}, ...data, tab: tabFromParam(data.tab) };
    el.hidden = !d.games?.length;
    if (el.hidden) return;
    rows = rowsOf();
    bounds = lineBounds((d.games ?? []).map(d.valueOf), Math.max(d.houseLine ?? 0, d.line ?? 0));
    line = Number.isFinite(d.line) ? d.line : bounds.min; // la línea de la URL manda aunque no caiga en medio punto
    Object.assign(range, { min: bounds.min, max: bounds.max, step: bounds.step, disabled: !!d.fixedLine });
    for (const b of el.querySelectorAll('[data-step]')) b.disabled = !!d.fixedLine;
    // Misma pestaña, mismos partidos y la línea dentro de la escala: basta con mover la línea.
    const next = `${d.tab}|${d.stat}|${rows.map((x) => `${x.g.eventId ?? x.g.date}:${x.v}`).join(',')}|${d.houseLine}|${!!d.fixedLine}`;
    if (next !== sig || !geo || geo.max !== scaleMax(rows.map((x) => x.v), line, d.houseLine)) { sig = next; paintChart(); }
    applyLine();
  }

  return { el, update };
}

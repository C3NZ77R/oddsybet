// Componentes base del sistema de diseño (se reexportan desde ui.js: impórtalos de ahí).
// - Los "de texto" (card, badge, skeleton, emptyState, errorState, meter, progressBar, sparkBars, dataTable, infoTip)
//   devuelven HTML seguro (Safe): van dentro de h`...` o en el.innerHTML.
// - Los interactivos (chipGroup, tabs) devuelven un HTMLElement: se insertan con append().
// Estilos: css/ui.css. Firmas y ejemplos: docs/architecture.md, «Sistema de diseño».
import { h, raw, esc, uid, node, isSafe } from './html.js';

const TONES = ['neutral', 'accent', 'pos', 'neg', 'warn'];
const toneOf = (t) => (TONES.includes(t) ? t : 'neutral');
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const r2 = (x) => Math.round(x * 100) / 100;
const cls = (...parts) => parts.filter(Boolean).join(' ');

// ---------- tarjeta ----------
// card(cuerpo, { title, sub, actions, footer, tag, className }). cuerpo, actions y footer: h`...` o texto (se escapa).
export function card(body, { title = '', sub = '', actions = '', footer = '', tag = 'section', className = '' } = {}) {
  const t = /^(section|article|div|li|aside)$/.test(tag) ? tag : 'section';
  const head = title || sub || actions
    ? h`<header class="ui-card-head"><div class="ui-card-titles">${title ? h`<h2 class="ui-card-title">${title}</h2>` : ''}${sub ? h`<p class="ui-card-sub">${sub}</p>` : ''}</div>${actions ? h`<div class="ui-card-actions">${actions}</div>` : ''}</header>`
    : '';
  return h`<${raw(t)} class="${cls('card ui-card', className)}">${head}<div class="ui-card-body">${body}</div>${footer ? h`<footer class="ui-card-foot">${footer}</footer>` : ''}</${raw(t)}>`;
}

// ---------- insignia ----------
// badge('En vivo', { tone: 'neg', dot: true }). tone: neutral | accent | pos | neg | warn.
export function badge(text, { tone = 'neutral', dot = false, title = '' } = {}) {
  return h`<span class="${cls('ui-badge', `ui-tone-${toneOf(tone)}`, dot && 'ui-badge-dot')}"${title ? raw(` title="${esc(title)}"`) : ''}>${text}</span>`;
}

// ---------- esqueleto de carga ----------
// skeleton('rows' | 'cards' | 'text' | 'table' | 'chart', n). El lector de pantalla oye «Cargando…».
const BAR_H = [55, 80, 40, 95, 65, 30, 75, 50, 90, 60, 45, 85];
export function skeleton(kind = 'rows', n = 5) {
  const k = ['rows', 'cards', 'text', 'table', 'chart'].includes(kind) ? kind : 'rows';
  const count = Math.max(1, Math.min(40, Math.round(n) || 1));
  const items = Array.from({ length: count }, (_, i) => (k === 'chart' ? `<i style="--h:${BAR_H[i % BAR_H.length]}%"></i>` : k === 'text' ? `<i style="--w:${[100, 92, 97, 70][i % 4]}%"></i>` : '<i></i>')).join('');
  return raw(`<div class="skeleton sk-${k}" role="status"><span class="sr-only">Cargando…</span>${items}</div>`);
}

// ---------- estado vacío y de error ----------
// emptyState({ title, text, icon, action }). action: { label, href } (enlace) o un h`...` propio. icon: un carácter o h`<svg…>`.
export function emptyState({ title = 'Nada por aquí', text = '', icon = '', action = null } = {}) {
  const act = isSafe(action) ? action : action?.label ? h`<a class="btn" href="${safeHref(action.href)}">${action.label}</a>` : '';
  return h`<div class="ui-state">${icon ? h`<span class="ui-state-icon" aria-hidden="true">${icon}</span>` : ''}<p class="ui-state-title">${title}</p>${text ? h`<p class="ui-state-text">${text}</p>` : ''}${act}</div>`;
}
// errorState(err, { title, retry }). El botón Reintentar lleva data-retry: app.js vuelve a montar la vista.
export function errorState(err, { title = 'No se pudo cargar', retry = true } = {}) {
  const msg = err?.message ?? String(err ?? 'Error desconocido');
  return h`<div class="ui-state ui-state-error" role="alert"><span class="ui-state-icon" aria-hidden="true">!</span><p class="ui-state-title">${title}</p><p class="ui-state-text">${msg}</p>${retry ? raw('<button type="button" class="btn" data-retry>Reintentar</button>') : ''}</div>`;
}
// Solo rutas de la app (#/…, /…) o http(s): nada de javascript:.
const safeHref = (u) => (typeof u === 'string' && /^(#|\/(?!\/)|https?:\/\/)/i.test(u) ? u : '#');

// ---------- medidor y barra de progreso ----------
// meter(0.62, { label: 'Probabilidad', tone: 'pos', text: '62%', mark: 0.5 }). value y mark van de min a max (0 a 1 por defecto).
export function meter(value, { min = 0, max = 1, label = '', tone = 'accent', text = null, mark = null, role = 'meter' } = {}) {
  const span = max - min || 1;
  const ok = Number.isFinite(Number(value)) && value !== null && value !== '';
  const p = ok ? clamp01((Number(value) - min) / span) : 0;
  const shown = text ?? (ok ? `${Math.round(p * 100)}%` : '—');
  const m = Number.isFinite(mark) ? clamp01((mark - min) / span) : null;
  const aria = ok ? raw(` aria-valuemin="${esc(min)}" aria-valuemax="${esc(max)}" aria-valuenow="${esc(Number(value))}" aria-valuetext="${esc(shown)}"`) : '';
  return h`<span class="${cls('ui-meter', `ui-tone-${toneOf(tone)}`, !ok && role === 'progressbar' && 'ui-meter-busy')}" role="${role === 'progressbar' ? 'progressbar' : 'meter'}" aria-label="${label || (role === 'progressbar' ? 'Progreso' : 'Medidor')}"${aria}><span class="ui-meter-track"><i style="--p:${r2(p)}"></i>${m == null ? '' : h`<b style="--m:${r2(m)}"></b>`}</span>${text === false ? '' : h`<span class="ui-meter-val">${shown}</span>`}</span>`;
}
// progressBar(0.4, { label: 'Leyendo el boleto' }); sin valor (null) queda indeterminada.
export const progressBar = (value, opts = {}) => meter(value, { text: false, ...opts, role: 'progressbar' });

// ---------- mini gráfico de barras (para celdas y tarjetas de props) ----------
// sparkBars([12, 18, 9, 22], { line: 15.5, title: 'Puntos, últimos 4' }): barras verdes por encima de la línea, rojas por debajo,
// grises si empatan, y la línea de referencia punteada. Sin line, todas del color de acento. Para el gráfico grande, barChart.
export function sparkBars(values = [], { line = null, width = 120, height = 32, max = null, title = 'Últimos resultados', format = (v) => String(Math.round(v * 10) / 10) } = {}) {
  const nums = values.map((v) => (Number.isFinite(v) ? v : null));
  const n = nums.length;
  if (!n) return h`<span class="ui-spark ui-spark-empty" role="img" aria-label="${title}: sin datos">—</span>`;
  const hasLine = Number.isFinite(line);
  const top = Math.max(Number.isFinite(max) ? max : 0, ...nums.map((v) => v ?? 0), hasLine ? line : 0, 1e-9) * (hasLine ? 1.08 : 1);
  const slot = width / n, gap = Math.min(2, slot * 0.18);
  const y = (v) => height - (Math.max(v, 0) / top) * (height - 1);
  const kind = (v) => (v == null ? 'none' : !hasLine ? 'acc' : v > line ? 'pos' : v < line ? 'neg' : 'push');
  const bars = nums.map((v, i) => {
    const hgt = v == null ? 2 : Math.max(height - y(v), 2);
    return `<rect class="sb-${kind(v)}" x="${r2(i * slot + gap)}" y="${r2(height - hgt)}" width="${r2(Math.max(slot - 2 * gap, 1))}" height="${r2(hgt)}" rx="1.5"></rect>`;
  }).join('');
  const hits = hasLine ? nums.filter((v) => v != null && v > line).length : null;
  const desc = `${title}: ${nums.map((v) => (v == null ? 'sin dato' : format(v))).join(', ')}${hasLine ? `. Línea ${line}: ${hits} de ${nums.filter((v) => v != null).length} por encima` : ''}`;
  return h`<svg class="ui-spark" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${desc}">${raw(bars)}${hasLine ? raw(`<line class="sb-line" x1="0" x2="${width}" y1="${r2(y(line))}" y2="${r2(y(line))}" stroke-dasharray="3 3"></line>`) : ''}</svg>`;
}

// ---------- tabla estática con cabecera y primera columna fijas ----------
// dataTable({ columns: [{ key, label, align?, render?(fila) }], rows, caption, pinFirst }). Para ordenar por columna: sortableTable.
export function dataTable({ columns = [], rows = [], caption = '', pinFirst = true, emptyText = 'No hay resultados.', className = '' } = {}) {
  const c = (col) => cls(col.className, col.align && `al-${col.align}`);
  const cell = (col, r) => { const v = col.render ? col.render(r) : r?.[col.key]; return v == null || v === '' ? '—' : v; };
  return h`<div class="table-wrap"><table class="${cls('tbl', pinFirst && 'tbl-pin', pinFirst === 2 && 'tbl-pin2', className)}">${caption ? h`<caption class="sr-only">${caption}</caption>` : ''}
    <thead><tr>${columns.map((col) => h`<th scope="col" class="${c(col)}">${col.label}</th>`)}</tr></thead>
    <tbody>${rows.length
      ? rows.map((r) => h`<tr>${columns.map((col, i) => (i === (pinFirst === 2 ? 1 : 0) && pinFirst ? h`<th scope="row" class="${c(col)}">${cell(col, r)}</th>` : h`<td class="${c(col)}">${cell(col, r)}</td>`))}</tr>`)
      : h`<tr><td colspan="${columns.length}" class="tbl-empty">${emptyText}</td></tr>`}</tbody></table></div>`;
}

// ---------- ayuda (tooltip) ----------
// infoTip('Cuota mínima: por debajo de esto la apuesta no vale la pena.') → botón «i»; la burbuja la abre ui/overlays.js
// con mouse, foco o toque. Cualquier otro elemento puede llevar data-tip="texto" y se comporta igual.
export const infoTip = (text, { label = 'Más información' } = {}) => h`<button type="button" class="ui-info" data-tip="${text}" aria-label="${label}">i</button>`;

// ---------- chips conmutables ----------
const norm = (o) => (o && typeof o === 'object'
  ? { value: o.value ?? o.id ?? o.key, label: o.label ?? o.title ?? o.name ?? String(o.value ?? o.id ?? o.key), count: o.count, title: o.title && o.label ? o.title : '' }
  : { value: o, label: String(o) });
// Estado puro de un grupo de chips. Una sola elección: tocar otro lo cambia; tocar el elegido lo quita solo con allowEmpty.
// multi: sel es un array y cada toque pone o quita.
export function toggleValue(sel, v, { multi = false, allowEmpty = false } = {}) {
  if (multi) {
    const cur = Array.isArray(sel) ? sel : sel == null ? [] : [sel];
    return cur.some((x) => String(x) === String(v)) ? cur.filter((x) => String(x) !== String(v)) : [...cur, v];
  }
  return String(sel) === String(v) && sel != null ? (allowEmpty ? null : sel) : v;
}
// chipGroup({ options: ['Todos', { value: 'pts', label: 'Puntos', count: 12 }], value, multi, allowEmpty, label, onChange })
// → <div class="chips ui-chips" role="group"> con botones aria-pressed. .value lee la elección; .setValue(v) la cambia sin avisar.
export function chipGroup({ options = [], value = null, multi = false, allowEmpty = false, label = '', onChange, className = '' } = {}) {
  const opts = options.map(norm);
  let sel = multi ? [].concat(value ?? []) : value;
  const root = node('div', cls('chips ui-chips', className));
  root.setAttribute('role', 'group');
  if (label) root.setAttribute('aria-label', label);
  const on = (o) => (multi ? sel.some((x) => String(x) === String(o.value)) : sel != null && String(sel) === String(o.value));
  const paint = () => {
    root.innerHTML = h`${opts.map((o, i) => h`<button type="button" data-i="${i}" aria-pressed="${on(o)}"${o.title ? raw(` title="${esc(o.title)}"`) : ''}>${o.label}${o.count == null ? '' : h` <span class="ui-chip-n">${o.count}</span>`}</button>`)}`;
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b || !root.contains(b)) return;
    const i = +b.dataset.i, next = toggleValue(sel, opts[i].value, { multi, allowEmpty });
    if (next === sel) return;
    sel = next;
    paint();
    root.querySelector(`button[data-i="${i}"]`)?.focus();
    onChange?.(sel);
  });
  Object.defineProperty(root, 'value', { get: () => (multi ? [...sel] : sel) });
  root.setValue = (v) => { sel = multi ? [].concat(v ?? []) : v; paint(); };
  paint();
  return root;
}

// ---------- pestañas ----------
// Tecla → índice de la pestaña que recibe el foco (y se activa), o null si la tecla no es de pestañas.
export function nextTabIndex(key, i, n, { rtl = false } = {}) {
  if (n <= 0) return null;
  const step = rtl ? -1 : 1;
  switch (key) {
    case 'ArrowRight': return (i + step + n) % n;
    case 'ArrowLeft': return (i - step + n) % n;
    case 'Home': return 0;
    case 'End': return n - 1;
    default: return null;
  }
}
// tabs({ items: [{ id, label, count? }], value, label, onChange(id), render(id, panel) })
// → <div class="ui-tabs"> con role=tablist (flechas, Inicio y Fin mueven y activan; solo la activa está en el orden de Tab).
// Con render, debajo va el panel (role=tabpanel): render devuelve h`...`, un Node o nada si llenó el panel él mismo.
// .value: la pestaña activa; .select(id): la cambia (avisa a onChange); .panel: el panel o null.
export function tabs({ items = [], value = null, label = '', onChange, render, className = '' } = {}) {
  const list = items.map((t) => (t && typeof t === 'object' ? { id: t.id ?? t.value, label: t.label ?? String(t.id ?? t.value), count: t.count } : { id: t, label: String(t) }));
  const base = uid('tabs');
  let cur = list.some((t) => String(t.id) === String(value)) ? value : list[0]?.id ?? null;
  const root = node('div', cls('ui-tabs', className));
  const bar = node('div', 'ui-tablist');
  bar.setAttribute('role', 'tablist');
  if (label) bar.setAttribute('aria-label', label);
  root.append(bar);
  const panel = render ? node('div', 'ui-tabpanel') : null;
  if (panel) {
    panel.id = `${base}-panel`;
    panel.setAttribute('role', 'tabpanel');
    panel.tabIndex = 0;
    root.append(panel);
  }
  const idx = () => list.findIndex((t) => String(t.id) === String(cur));
  const paintBar = () => {
    bar.innerHTML = h`${list.map((t, i) => { const on = String(t.id) === String(cur); return h`<button type="button" role="tab" id="${base}-${i}" data-i="${i}" aria-selected="${on}" tabindex="${on ? 0 : -1}"${panel ? raw(` aria-controls="${base}-panel"`) : ''}>${t.label}${t.count == null ? '' : h` <span class="ui-chip-n">${t.count}</span>`}</button>`; })}`;
  };
  const paintPanel = () => {
    if (!panel) return;
    panel.setAttribute('aria-labelledby', `${base}-${Math.max(idx(), 0)}`);
    panel.replaceChildren();
    const out = render(cur, panel);
    if (out instanceof Node) panel.replaceChildren(out);
    else if (out != null) panel.innerHTML = esc(out);
  };
  function select(id, { focus = false, silent = false } = {}) {
    if (!list.some((t) => String(t.id) === String(id))) return;
    const changed = String(id) !== String(cur);
    cur = list.find((t) => String(t.id) === String(id)).id;
    paintBar();
    if (focus) { const b = bar.querySelector('[aria-selected="true"]'); b?.focus(); b?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }
    if (changed) { paintPanel(); if (!silent) onChange?.(cur); }
  }
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[role="tab"]');
    if (b && bar.contains(b)) select(list[+b.dataset.i].id, { focus: true });
  });
  bar.addEventListener('keydown', (e) => {
    const b = e.target.closest?.('[role="tab"]');
    if (!b) return;
    const to = nextTabIndex(e.key, +b.dataset.i, list.length, { rtl: getComputedStyle(bar).direction === 'rtl' });
    if (to == null) return;
    e.preventDefault();
    select(list[to].id, { focus: true });
  });
  Object.defineProperty(root, 'value', { get: () => cur });
  root.select = (id) => select(id);
  root.panel = panel;
  paintBar();
  paintPanel();
  return root;
}

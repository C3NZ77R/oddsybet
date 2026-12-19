// Esqueletos de carga con la forma del contenido que viene (estilos en css/nav.css).
// skeleton('games') → tarjetas de partido; 'game' → detalle de un partido; 'picks' → Mejores apuestas;
// 'props' → tabla de props; 'prop' → detalle de un prop; y piezas sueltas: 'card', 'rows', 'table', 'chips', 'text'.
// Devuelve HTML seguro (sirve dentro de h`…` y en plantillas normales). No lleva texto de la API ni del usuario.
import { raw } from './ui.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(n)) || lo));
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
// Un bloque gris: w/h en CSS (%, px…); r = redondo.
const b = (w, h = '12px', cls = '') => `<i class="sk-b${cls ? ` ${cls}` : ''}" style="--w:${w};--h:${h}"></i>`;
const dot = (size = 24) => b(`${size}px`, `${size}px`, 'sk-dot');
// Anchos que se repiten con otro ritmo en cada fila: no parece una rejilla copiada.
const W = [62, 48, 70, 54, 66, 44];
const w = (i, k = 1) => `${Math.round(W[i % W.length] * k)}%`;

// Tarjeta de partido: estado arriba, dos equipos con su % y cuota, barra de reparto y pie.
const gameCard = (i) => `<div class="sk-card sk-game">
  <div class="sk-line">${b('72px', '11px')}${b('96px', '11px')}</div>
  ${times(2, (j) => `<div class="sk-row">${dot(24)}<span class="sk-col">${b(w(i + j, 0.7), '13px')}${b(w(i + j + 2, 0.4), '10px')}</span>${b('34px', '13px')}${b('58px', '32px', 'sk-pill')}</div>`)}
  ${b('100%', '6px', 'sk-pill')}
  <div class="sk-line">${b('132px', '12px')}${b('84px', '10px')}</div>
</div>`;

// Tarjeta de pick: partido, selección grande, barra de probabilidad y botón.
const pickCard = (i) => `<div class="sk-card sk-pick">
  <div class="sk-line">${b(w(i, 0.8), '11px')}${b('44px', '11px')}</div>
  ${b(w(i + 1), '18px')}
  ${b(w(i + 3, 0.7), '12px')}
  ${b('100%', '8px', 'sk-pill')}
  <div class="sk-line">${b('88px', '12px')}${b('72px', '36px', 'sk-pill')}</div>
</div>`;

const row = (i, avatar = true) => `<div class="sk-row sk-trow">${avatar ? dot(32) : ''}<span class="sk-col">${b(w(i), '13px')}${b(w(i + 2, 0.5), '10px')}</span>${b('46px', '13px')}${b('58px', '32px', 'sk-pill')}</div>`;
const chips = (n) => `<div class="sk-chips">${times(n, (i) => b(`${[64, 84, 72, 96, 60][i % 5]}px`, '36px', 'sk-pill'))}</div>`;
const head = () => `<div class="sk-line sk-head">${b('min(60%, 260px)', '24px')}${b('76px', '20px', 'sk-pill')}</div>`;

const gameBody = () => `<div class="sk-card sk-hero">
    <div class="sk-hrow">${times(2, (i) => `<span class="sk-row">${dot(40)}<span class="sk-col">${b(w(i, 1.1), '15px')}${b(w(i + 3, 0.7), '11px')}</span></span>`)}</div>
    ${b('40%', '12px', 'sk-center')}
  </div>
  <div class="sk-cols"><div class="sk-stack">${chips(4)}${times(4, (i) => `<div class="sk-card sk-acc"><div class="sk-line">${b(w(i, 0.6), '15px')}${b('104px', '13px')}</div>${i ? '' : times(3, (j) => row(j, false))}</div>`)}</div>
  <div class="sk-stack sk-side">${chips(3)}<div class="sk-card">${times(5, (i) => `<div class="sk-line">${b(w(i, 0.6), '12px')}${b('40px', '12px')}${b('40px', '12px')}</div>`)}</div></div></div>`;

const KINDS = {
  // Solo las tarjetas: dentro de .gm-list ocupan sus columnas (display: contents).
  games: (n) => times(n, gameCard),
  // Vista de Partidos entera (lo que pinta app.js antes de que cargue la vista).
  'games-view': (n) => `${head()}${chips(4)}${chips(6)}<div class="sk-grid sk-grid-wide">${times(n, gameCard)}</div>`,
  // Detalle de un partido; 'game-body' es lo mismo sin el enlace de volver (games.js ya lo pinta).
  game: () => `${b('92px', '14px')}${gameBody()}`,
  'game-body': () => gameBody(),
  picks: (n) => `${head()}<div class="sk-card sk-record"><div class="sk-line">${b('40%', '14px')}${b('64px', '14px')}</div><div class="sk-line">${times(3, () => `<span class="sk-col">${b('56px', '22px')}${b('72px', '10px')}</span>`)}</div></div>
    <div class="sk-grid">${times(n, pickCard)}</div>`,
  props: (n) => `${chips(5)}<div class="sk-card sk-table">${times(n, (i) => row(i))}</div>`,
  prop: () => `${b('120px', '14px')}
    <div class="sk-card"><div class="sk-row">${dot(56)}<span class="sk-col">${b('55%', '18px')}${b('35%', '12px')}</span>${b('64px', '36px', 'sk-pill')}</div></div>
    ${chips(5)}
    <div class="sk-card sk-chart">${times(10, (i) => b('100%', `${[62, 38, 80, 54, 92, 46, 70, 30, 84, 58][i]}%`))}</div>
    <div class="sk-card sk-table">${times(4, (i) => row(i, false))}</div>`,
  card: (n) => times(n, (i) => `<div class="sk-card">${b(w(i), '15px')}${b(w(i + 1, 1.2), '12px')}${b(w(i + 2, 0.8), '12px')}</div>`),
  rows: (n) => `<div class="sk-card sk-table">${times(n, (i) => row(i))}</div>`,
  table: (n) => `<div class="sk-card sk-table">${times(n, (i) => row(i, false))}</div>`,
  chips: (n) => chips(n),
  text: (n) => `<div class="sk-stack">${times(n, (i) => b(w(i, 1.3), '12px'))}</div>`,
};
const COUNT = { games: 4, 'games-view': 4, picks: 6, props: 8, card: 3, rows: 5, table: 5, chips: 5, text: 3 };

// kind: una clave de KINDS (otra cosa cae en 'rows'). count: cuántas piezas repetidas (tarjetas, filas…).
// label: lo que oye un lector de pantalla.
export function skeleton(kind = 'rows', { count, label = 'Cargando…' } = {}) {
  const k = Object.hasOwn(KINDS, kind) ? kind : 'rows';
  const n = clamp(count ?? COUNT[k] ?? 1, 1, 24);
  return raw(`<div class="sk sk-${k}" role="status" aria-busy="true"><span class="sk-sr">${String(label).replace(/[&<>"']/g, '')}</span>${KINDS[k](n)}</div>`);
}

// Qué esqueleto le toca a una ruta de app.js mientras llega su vista.
export const skeletonFor = (view, hasId = false) => ({
  games: hasId ? 'game' : 'games-view', live: 'games-view', picks: 'picks', hoy: 'picks', props: hasId ? 'prop' : 'props',
  insights: 'card', popular: 'rows', 'tennis-rankings': 'table', 'tennis-player': 'prop',
}[view] ?? 'rows');

export const SKELETON_KINDS = Object.keys(KINDS);
export default skeleton;

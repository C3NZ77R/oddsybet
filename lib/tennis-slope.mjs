// Pendiente móvil del tenis: la c de calibrate(p, c) que aplana (o afila) la P(gana) del Elo de cada liga. Antes se
// ajustaba una vez en un tramo viejo y quedaba fija; con el año encima empeoraba tres de las cuatro ligas. Ahora se
// reajusta con los últimos WIN_DAYS de partidos y solo se guarda si, ajustada sin la cola, le gana a la p cruda en esa
// cola reservada (los últimos TAIL_DAYS); si no, 1. La escriben scripts/backtest.mjs (atp, challenger) y
// scripts/tennis-backtest.mjs (wta, wta125) en docs/accuracy.json → slope; la lee tennisMarkets (lib/markets.mjs).
// preds: [{ p, y (1 si ganó A) u outcome ('H'|'A'), t (ms) }], la p cruda del Elo antes de cada partido.
import { calibrate } from './challenger.mjs';

const DAY = 86_400_000;
export const WIN_DAYS = 183, TAIL_DAYS = 45, STEP_DAYS = 7;
const MIN_HEAD = 200, MIN_TAIL = 100; // con menos partidos la pendiente es ruido: 1
export const SLOPES = Array.from({ length: 51 }, (_, i) => Math.round((0.4 + i / 50) * 100) / 100); // 0.4 a 1.4, la única rejilla

const won = (r) => (r.y != null ? r.y === 1 : r.outcome === 'H');
const loss = (preds, c) => preds.reduce((s, r) => {
  const q = calibrate(r.p, c);
  return s - Math.log(Math.max(1e-12, won(r) ? q : 1 - q));
}, 0);

// La pendiente de menor log-loss en la rejilla.
export const bestSlope = (preds) => SLOPES.reduce((a, c) => (loss(preds, c) < loss(preds, a) ? c : a));

// La pendiente que se publicaría en `asOf` (ms; por defecto, justo después del último partido): solo ve lo anterior.
export function rollingSlope(preds, asOf = Math.max(...preds.map((r) => r.t)) + 1) {
  const win = preds.filter((r) => r.t < asOf && r.t >= asOf - WIN_DAYS * DAY);
  const cut = asOf - TAIL_DAYS * DAY;
  const head = win.filter((r) => r.t < cut), tail = win.filter((r) => r.t >= cut);
  if (head.length < MIN_HEAD || tail.length < MIN_TAIL) return 1;
  return loss(tail, bestSlope(head)) < loss(tail, 1) ? bestSlope(win) : 1;
}

// Como en producción: los partidos desde `from` (ms), cada uno con la pendiente que había al empezar su semana (el
// trabajo semanal la refresca). Devuelve las mismas filas con p ya calibrada y `raw`, la cruda.
export function walkSlope(preds, from) {
  const slopes = new Map();
  return preds.filter((r) => r.t >= from).map((r) => {
    const k = Math.floor((r.t - from) / (STEP_DAYS * DAY));
    if (!slopes.has(k)) slopes.set(k, rollingSlope(preds, from + k * STEP_DAYS * DAY));
    return { ...r, raw: r.p, p: calibrate(r.p, slopes.get(k)) };
  });
}

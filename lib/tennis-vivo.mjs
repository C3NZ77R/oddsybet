// Tenis en vivo: la probabilidad de ganar con el marcador de ahora. Es la misma cadena de saque de antes del partido (lib/tennis.mjs), pero
// arranca en los sets y juegos que van. No hace falta saber quién saca (ESPN no lo dice): se pesan los dos casos.
//
// Lo que ya se jugó también dice cómo está cada uno hoy. La forma del día (DAY_FORM: d ~ N(d0, sigma²), tres nodos) ya venía en la cuenta de
// antes; aquí cada nodo se vuelve a pesar por lo bien que explica los sets jugados (Bayes). Un 6-1 mueve más que un 7-6.
// Medido al acabar cada set con la probabilidad que publicaba la app antes del partido (scripts/live-tenis-lab.mjs, 2026): log-loss ATP
// 0.514 y WTA 0.499, contra 0.638 y 0.629 de quedarse con la de antes. Que los sets cambien el resto suma en la WTA (error de calibración
// de 3,7 a 1,4 puntos, z −1,4) y en la ATP da igual (z 0): va porque es la misma forma del día que ya usamos, no por un ajuste nuevo.
import { holdP, tiebreakP, shapeOf, setDone } from './tennis.mjs';

const RAIZ3 = 1.7320508, NODOS = [[0, 2 / 3], [RAIZ3, 1 / 6], [-RAIZ3, 1 / 6]]; // los de matchDistFrom
const tope = (x) => Math.min(0.99, Math.max(0.01, x));

/** Un set con saques sa y sb. gana(i, j, aSaca): P(A gana el set desde i-j) · llega(i, j): P(pasar por i-j) según quién abrió. */
function cadena(sa, sb) {
  const ha = holdP(sa), hb = holdP(sb), tb = [tiebreakP(sa, sb, 7), 1 - tiebreakP(sb, sa, 7)], memo = new Map(); // tb[0]: abre A
  const fin = (i, j) => (Math.max(i, j) === 7 || (Math.max(i, j) === 6 && Math.abs(i - j) >= 2) ? i > j : null);
  // abre: quién sacó el primer juego; el turno sale de la suma de juegos.
  const de = (i, j, abreA) => (abreA === ((i + j) % 2 === 0) ? ha : 1 - hb);
  const gana = (i, j, abreA) => {
    const f = fin(i, j); if (f != null) return f ? 1 : 0;
    if (i === 6 && j === 6) return tb[abreA ? 0 : 1];
    const k = i * 16 + j * 2 + (abreA ? 1 : 0); if (memo.has(k)) return memo.get(k);
    const p = de(i, j, abreA), v = p * gana(i + 1, j, abreA) + (1 - p) * gana(i, j + 1, abreA);
    memo.set(k, v); return v;
  };
  const llega = (x, y) => [true, false].map((abreA) => {
    const m = new Map([['0,0', 1]]);
    for (let n = 0; n < x + y; n++) for (let i = 0; i <= Math.min(n, 7); i++) {
      const j = n - i, v = m.get(i + ',' + j); if (!v || fin(i, j) != null) continue;
      const p = i === 6 && j === 6 ? tb[abreA ? 0 : 1] : de(i, j, abreA);
      m.set((i + 1) + ',' + j, (m.get((i + 1) + ',' + j) ?? 0) + v * p); m.set(i + ',' + (j + 1), (m.get(i + ',' + (j + 1)) ?? 0) + v * (1 - p));
    }
    return m.get(x + ',' + y) ?? 0;
  });
  return { gana, llega, q: (gana(0, 0, true) + gana(0, 0, false)) / 2 };
}
/** P(ganar el partido) si faltan a sets para ganarlo y b para perderlo, con q en cada uno y s en el que se está jugando. */
const faltan = (a, b, q, s = q) => (a === 0 ? 1 : b === 0 ? 0 : s * faltan(a - 1, b, q) + (1 - s) * faltan(a, b - 1, q));

const centros = new Map(); // la brecha de saque de cada p: la búsqueda se hace una vez por partido
function brecha(p, need, { c, sigma }) {
  const k = [p, need, c, sigma].join('|'); if (centros.has(k)) return centros.get(k);
  let lo = -0.3, hi = 0.3;
  for (let i = 0; i < 20; i++) { const d = (lo + hi) / 2; if (NODOS.reduce((s, [z, w]) => s + w * faltan(need, need, cadena(tope(c + d + sigma * z), tope(c - d - sigma * z)).q), 0) < p) lo = d; else hi = d; }
  if (centros.size > 2000) centros.clear();
  centros.set(k, (lo + hi) / 2); return (lo + hi) / 2;
}
/**
 * p: lo publicado antes del partido para A · sets: [[6, 4], [2, 1]] (A primero; el último puede ir a medias) → { p, set } con la P de ganar el
 * partido y la del set que se juega (null entre sets), o null si no se puede (sets cortos, marcador raro, partido acabado).
 */
export function probEnVivo(p, { sets = [], bestOf = 3, league = 'atp', forma = shapeOf(league, bestOf) } = {}) { // forma: con sigma 0, los sets jugados no cambian el resto (solo para medir)
  if (!(p > 0 && p < 1) || ![3, 5].includes(bestOf) || !sets.every((s) => [s[0], s[1]].every((x) => Number.isInteger(x) && x >= 0 && x <= 7))) return null;
  const need = (bestOf + 1) / 2, listos = sets.filter((s) => setDone(s)), va = sets.length > listos.length ? sets.at(-1) : null;
  if (sets.slice(0, -1).some((s) => !setDone(s))) return null; // un set a medias en la mitad: el marcador llegó mal
  const a = listos.filter((s) => s[0] > s[1]).length, b = listos.length - a; if (a >= need || b >= need) return null;
  const q = Math.round(p * 1000) / 1000, d0 = brecha(Math.min(0.99, Math.max(0.01, q)), need, forma);
  let W = 0, partido = 0, set = 0;
  for (const [z, w] of NODOS) {
    const k = cadena(tope(forma.c + d0 + forma.sigma * z), tope(forma.c - d0 - forma.sigma * z)), media = (xs) => (xs[0] + xs[1]) / 2;
    let peso = w * listos.reduce((s, [x, y]) => s * media(k.llega(x, y)), 1), s = k.q;
    if (va) { const l = k.llega(va[0], va[1]), t = l[0] + l[1]; if (!t) return null; s = (l[0] * k.gana(va[0], va[1], true) + l[1] * k.gana(va[0], va[1], false)) / t; peso *= t / 2; }
    W += peso; partido += peso * faltan(need - a, need - b, k.q, s); set += peso * s;
  }
  return W > 0 ? { p: partido / W, set: va ? set / W : null } : null;
}

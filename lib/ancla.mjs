// El tenis se cotiza con la cuota de Betano como ancla, igual que la NBA y el fútbol con la línea de ESPN (lib/book.mjs).
// Medido con scripts/ancla-lab.mjs en 208 partidos del registro (6–27 dic 2026, Challenger y WTA 125) con una lectura de
// antes de empezar: el log-loss del ganador baja 0.074 ± 0.022 contra el Elo solo, el del primer set 0.083 ± 0.018, el del
// hándicap de games 0.081 ± 0.023 y el del total de games 0.031 ± 0.012, en las dos mitades del periodo; el favorito
// acertó 69.7 % contra 64.9 %. El peso se eligió con la primera mitad (0: el modelo no suma nada) y se comprobó en la segunda.
import { gameFor } from '../public/betano.js';
import { fair, fairPower } from './book.mjs';

const HOUR = 3_600_000;
// peso: el del Elo en la mezcla, en logit (0 = solo la cuota). edad: una lectura de hace horas sigue siendo mucho mejor que el
// Elo (con más de 6 h, igual que con menos), así que aquí vale hasta 24 h; para comparar precios manda freshness (lib/markets.mjs).
export const ANCLA = { on: true, peso: 0, edad: 24 * HOUR };

const palabras = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
const parecido = (a, b) => { const y = palabras(b); return palabras(a).filter((w) => y.some((v) => v.startsWith(w) || w.startsWith(v))).length; };
const sinMargen = (a, b) => (a > 1 && b > 1 ? (1 / a) / (1 / a + 1 / b) : null); // P(el primero) de dos cuotas

/** ¿Las cuotas de Betano son del lado que creemos? public/betano.js empareja el partido por nombres, pero el ganador, el
 *  hándicap y el primer set los toma por posición. → 'todo' (no se sabe quién es quién) · 'posicion' (el orden no cuadra
 *  con lo demás) · null (todo en orden). q: nuestra P(local) contra P(visitante), sin empate. */
export function dudaBetano(hit, juego, q = null) {
  if (!hit) return null;
  const { g, flip } = hit, [a, b] = g.teams, L = juego.home?.name, V = juego.away?.name;
  const derecho = Math.min(parecido(a, L), parecido(b, V)) * 10 + parecido(a, L) + parecido(b, V), cruzado = Math.min(parecido(a, V), parecido(b, L)) * 10 + parecido(a, V) + parecido(b, L);
  if (derecho === cruzado || cruzado > derecho !== flip) return 'todo';
  const m = sinMargen(g.ml?.[0], g.ml?.at(-1)); // P(equipo 1 de Betano) según su ganador
  if (m == null) return null;
  // El doble oportunidad y los hándicaps de goles o juegos sí se leen por nombre: si señalan a otro favorito, el orden está mal.
  const hcp = [...(g.gh ?? []), ...(g.ah ?? [])].filter((r) => r[1] > 1 && r[2] > 1).sort((x, y) => Math.abs(sinMargen(x[1], x[2]) - 0.5) - Math.abs(sinMargen(y[1], y[2]) - 0.5))[0]?.[0];
  const favorito = [g.dc?.[0] && g.dc?.[1] ? sinMargen(g.dc[0], g.dc[1]) - 0.5 : 0, -(hcp ?? 0), -(g.spread?.[0] ?? 0)];
  if (Math.abs(m - 0.5) > 0.1 && favorito.some((f) => Math.abs(f) > 0.05 && Math.sign(f) !== Math.sign(m - 0.5))) return 'posicion';
  const s1 = sinMargen(...(g.s1 ?? [])); // quien es claro favorito al partido lo es al primer set
  if (s1 != null && Math.abs(m - 0.5) > 0.1 && Math.abs(s1 - 0.5) > 0.05 && Math.sign(s1 - 0.5) !== Math.sign(m - 0.5)) return 'posicion';
  if (q != null) { const x = flip ? 1 - q : q; if (Math.abs(x - m) > 0.2 && Math.abs(x - (1 - m)) < 0.1) return 'posicion'; }
  return null;
}

/** La línea de Betano de un partido de básquet con la forma de lib/book.mjs ({ ml, spread, total, pow }, del local y del Más), para
 *  las ligas que ESPN no cotiza (Euroliga y EuroCup: hoy salen del modelo solo). null si no hay lectura de antes de empezar, es
 *  vieja o no está claro quién es quién. Apagada: Betano no se lee en esas ligas (falta su ruta en scripts/betano-reader.mjs) y sin
 *  lecturas no se puede medir. Leída así en 37 partidos de la NBA dio el mismo favorito que ESPN en 35, a 3.9 puntos de probabilidad y
 *  1.3 puntos en el total. Para prenderla: 80 partidos de Euroliga con lectura, y que el log-loss del ganador le gane al modelo solo. */
export const ANCLA_BASQUET = { on: false };
export function lineaBetano(hit, d, now, { on = ANCLA_BASQUET.on, edad = ANCLA.edad } = {}) {
  const start = Date.parse(d.start), g = hit?.g;
  if (!on || !g || !(g.at < start) || now - g.at > edad || (d.status?.state ?? 'pre') !== 'pre' || dudaBetano(hit, d)) return null;
  const ok = (...o) => o.every((x) => x > 1), giro = ([a, b]) => (hit.flip ? [b, a] : [a, b]);
  const con = (f) => {
    const s = g.spread, o = (g.ou ?? []).filter((r) => ok(r[1], r[2])).sort((x, y) => Math.abs(1 / x[1] - 1 / x[2]) - Math.abs(1 / y[1] - 1 / y[2]))[0];
    return { ...(g.ml?.length === 2 && ok(...g.ml) && { ml: giro(f(g.ml)) }), ...(s && ok(s[1], s[2]) && { spread: { line: hit.flip ? -s[0] : s[0], p: giro(f([s[1], s[2]]))[0] } }), ...(o && { total: { line: o[0], p: f([o[1], o[2]])[0] } }) };
  };
  const line = con(fair);
  return line.ml || line.spread ? { ...line, pow: con(fairPower) } : null;
}

const logit = (p) => Math.log(p / (1 - p));
/** P(gana el primero) anclada a la cuota de Betano, o null: sin lectura de antes de empezar, muy vieja, sin las dos cuotas, con
 *  el partido ya en juego o terminado, o si no está claro de quién es cada una (dudaBetano). d: { start, status, home, away }; p: la del Elo. */
export function anclaTenis(book, d, p, now, { on, peso, edad } = ANCLA) {
  const start = Date.parse(d.start);
  if (!on || !book?.games?.length || (d.status?.state ?? 'pre') !== 'pre' || !(p > 0 && p < 1)) return null;
  const hit = gameFor(book, d), at = hit?.g.at;
  if (!Number.isFinite(at) || at >= start || now - at > edad || hit.g.ml?.length !== 2 || !hit.g.ml.every((o) => o > 1) || dudaBetano(hit, d, p)) return null;
  const [a, b] = fair(hit.g.ml), q = hit.flip ? b : a;
  return { p: Math.round(1e4 / (1 + Math.exp(-(peso * logit(p) + (1 - peso) * logit(q))))) / 1e4, at };
}

// Combinadas del mismo partido. Multiplicar está mal: si gana el local es más fácil que haya muchos goles. Aquí se cuenta sobre
// todos los finales posibles del partido y se suman los que cumplen todo a la vez.
//   celdas: finales posibles con su probabilidad. Fútbol [goles local, goles visita, p]; básquet [margen del local, puntos, p];
//     tenis [sets A, sets B, games, games A − games B, ganó A el primer set, p].
//   jugada: { key, lado, linea, nombre, p }: key y linea como en lib/markets.mjs, lado = la posición de la opción en su mercado.
import { RHO, scoreGrid } from './pricing.mjs';
import { coverAt, impliedPoisson } from './book.mjs';
import { normCdf, normalOver } from '../public/betmath.js';
import { SIGMA, SIGMA_T } from './ratings.mjs';
import { serviciosDe, setDist, shapeOf } from './tennis.mjs';

// Medido en temporadas ya jugadas (scripts/combinadas-lab.mjs), lo que dijimos → lo que salió, y lo que daba multiplicar:
//   fútbol, 3.503 partidos de cinco ligas: local y Más 2.5 26.4 → 27.0 (22.3); Más 2.5 y ambos marcan 41.4 → 42.6 (28.7).
//   tenis ATP, 6.417: gana en 2 sets y Menos 21.5 33.0 → 31.6 (21.0); primer set y partido 53.6 → 52.6 (40.0).
// Cuánto van juntos el margen del local y el total de puntos: NBA −0.01 y +0.04 ± 0.03 en dos temporadas (2.462 partidos), WNBA
// −0.02 ± 0.05 dos veces; con la línea de la casa, 0.04 ± 0.03 y 0.02 ± 0.06. No se distingue de cero, así que en básquet ganador y total se multiplican, y se dice.
export const RHO_MT = {};

export const celdasFutbol = (lh, la, rho = RHO) => scoreGrid(lh, la, { rho }).flatMap((f, i) => f.map((p, j) => [i, j, p]));

export function celdasBasket({ mu, sigma, total, sigmaT }, rho = 0) {
  const out = [], s = sigmaT * Math.sqrt(1 - rho * rho); let suma = 0;
  for (let m = Math.floor(mu - 5 * sigma); m <= mu + 5 * sigma; m++) {
    if (m === 0) continue; // no hay empate
    const z = (m - mu) / sigma, c = total + rho * sigmaT * z;
    for (let t = Math.floor(total - 5 * sigmaT); t <= total + 5 * sigmaT; t++) { const p = Math.exp(-0.5 * (z * z + ((t - c) / s) ** 2)); out.push([m, t, p]); suma += p; }
  }
  for (const c of out) c[2] /= suma;
  return out;
}

export function celdasTenis(p, bestOf = 3, { c, sigma } = {}) {
  const need = Math.ceil(bestOf / 2), fin = new Map();
  for (const [sa, sb, w] of serviciosDe(p, bestOf, { c, sigma })) {
    const memo = new Map(), sets = (a, ult) => { const k = `${a}${ult}`; return memo.get(k) ?? memo.set(k, setDist(sa, sb, a, ult && bestOf === 5 ? 10 : 7)).get(k); };
    let ahora = new Map([true, false].map((a) => [`0,0,0,0,,${a}`, [0, 0, 0, 0, null, a, w / 2]]));
    while (ahora.size) {
      const sigue = new Map();
      for (const [a, b, g, d, primero, saca, q] of ahora.values()) for (const [x, y, ps, saca2] of sets(saca, a === need - 1 && b === need - 1)) {
        const v = [a + (x > y ? 1 : 0), b + (y > x ? 1 : 0), g + x + y, d + x - y, primero ?? x > y], fuera = v[0] === need || v[1] === need;
        const k = fuera ? v.join() : `${v.join()},${saca2}`, donde = fuera ? fin : sigue, ya = donde.get(k);
        if (ya) ya[ya.length - 1] += q * ps; else donde.set(k, fuera ? [...v, q * ps] : [...v, saca2, q * ps]);
      }
      ahora = sigue;
    }
  }
  return [...fin.values()];
}

const LADOS = { '1x2': ['Local', 'Empate', 'Visitante'], dc: ['Local o empate', 'Local o visitante', 'Empate o visitante'] };
/** La posición de una opción en su mercado. Por nombre donde puede faltar una (la doble oportunidad casi segura no se publica). */
export const ladoDe = (key, nombre, k) => (LADOS[key] ? LADOS[key].indexOf(nombre) : k);
const signo = (x) => (x === 0 ? null : x > 0); // null: devuelve la plata
const total = (n, { lado, linea }) => signo(lado === 0 ? n - linea : linea - n);
const FUTBOL = {
  '1x2': ({ lado }) => (a, b) => [a > b, a === b, a < b][lado],
  dc: ({ lado }) => (a, b) => [a >= b, a !== b, a <= b][lado],
  dnb: ({ lado }) => (a, b) => signo(lado ? b - a : a - b),
  ou: (j) => (a, b) => total(a + b, j), ou_home: (j) => (a) => total(a, j), ou_away: (j) => (a, b) => total(b, j),
  btts: ({ lado }) => (a, b) => (a > 0 && b > 0) === (lado === 0),
  ah: ({ lado, linea }) => (a, b) => signo((lado ? b - a : a - b) + linea),
  aou: (j) => (a, b) => total(a + b, j),
  wtn_home: ({ lado }) => (a, b) => (a > b && b === 0) === (lado === 0), wtn_away: ({ lado }) => (a, b) => (b > a && a === 0) === (lado === 0),
  cs: ({ nombre }) => (/^\d+-\d+$/.test(nombre) ? (a, b) => `${a}-${b}` === nombre : null), // «Otro» no dice cuál
};
const BASKET = { ml: ({ lado }) => (m) => m > 0 === (lado === 0), spread: ({ lado, linea }) => (m) => signo((lado ? -m : m) + linea), ou: (j) => (m, t) => total(t, j) };
const TENIS = {
  ml: ({ lado }) => (a, b) => a > b === (lado === 0),
  sets: ({ nombre }) => (a, b) => `${a}-${b}` === nombre,
  ou_sets: (j) => (a, b) => total(a + b, j), ou_games: (j) => (a, b, g) => total(g, j),
  games_hcp: ({ lado, linea }) => (a, b, g, d) => signo((lado ? -d : d) + linea),
  first_set: ({ lado }) => (a, b, g, d, primero) => primero === (lado === 0),
};
const REGLA = { soccer: FUTBOL, basketball: BASKET, tennis: TENIS };

// Cuánto va un jugador con el total de puntos y con que su equipo gane (correlación de la campana que hay detrás de cada uno), en la NBA. Escogido con
// 12.014 partidos de jugador de 2025-26 y probado en 5.365 de 2026-27 (scripts/junto-lab.mjs), donde volvió a salir casi igual: puntos 0.12 y
// 0.12, rebotes −0.07 y 0.07, asistencias 0.10 y 0.10. Contra multiplicar, log-loss de los dos juntos z −8,5 y en la prueba −4,5. Dos jugadores
// solo se mueven juntos por el partido: compañeros −0.01 y rivales 0.00 de más. No se jugó posesión por posesión: esto da lo mismo que se pedía.
export const JUNTO = { nba: { pts: [0.15, 0.13], reb: [-0.06, 0.09], ast: [0.11, 0.09] } };
const JUGADOR = (j) => (JUNTO[j.liga]?.[j.stat] && j.p > 0 && j.p < 1 ? j : null);
/** P(el jugador cumple) en cada final posible, sin mover la p que ya publicamos de él. */
function enCada(j, celdas, q) {
  const [conTotal, conGanar] = JUNTO[j.liga][j.stat], s = Math.sqrt(1 - conTotal ** 2 - conGanar ** 2), n = q.reduce((a, b) => a + b, 0);
  const z = (de) => { const m = celdas.reduce((a, c, i) => a + q[i] * c[de], 0) / n, d = Math.sqrt(celdas.reduce((a, c, i) => a + q[i] * (c[de] - m) ** 2, 0) / n); return (c) => (c[de] - m) / d; }, gana = z(0), puntos = z(1);
  const va = celdas.map((c) => conTotal * puntos(c) + conGanar * (j.local ? 1 : -1) * gana(c)), pMas = j.lado === 0 ? j.p : 1 - j.p;
  const corte = cruza((h) => va.reduce((a, v, i) => a + q[i] * normCdf((v + h) / s), 0) / n, pMas, -6, 6);
  return va.map((v) => { const p = normCdf((v + corte) / s); return j.lado === 0 ? p : 1 - p; });
}

/** P(se dan todas) contando los finales, y el producto de las sueltas. Con j.p, los finales se acomodan primero para que cada jugada
 *  sola valga lo que publicamos (reparto proporcional iterado). Una línea entera que cae justo devuelve: p va sin esos casos.
 *  null: algún mercado que no sale del marcador final (córners, primer tiempo) o una línea de cuarto.
 *  Un jugador de la NBA va como { key: 'jugador', liga, quien, stat, local, lado, p }; dos estadísticas del mismo no se juntan: no está medido. */
export function conjunta(deporte, celdas, todas) {
  const deJugador = todas.filter((j) => j.key === 'jugador'), jugadas = todas.filter((j) => j.key !== 'jugador');
  if (deJugador.length && (deporte !== 'basketball' || !deJugador.every(JUGADOR) || new Set(deJugador.map((j) => j.quien)).size < deJugador.length)) return null;
  const reglas = jugadas.map((j) => (j.linea != null && (j.linea * 2) % 1 ? null : REGLA[deporte]?.[j.key]?.(j)));
  if (!celdas.length || reglas.some((r) => !r)) return null;
  const q = celdas.map((c) => c.at(-1)), si = reglas.map((r) => celdas.map((c) => r(...c)));
  const sueltas = si.map((s) => { let g = 0, n = 0; s.forEach((v, i) => { if (v != null) { n += q[i]; if (v) g += q[i]; } }); return g / n; });
  const meta = jugadas.map((j, k) => j.p ?? sueltas[k]);
  for (let v = 0; v < 30; v++) {
    let falta = 0;
    si.forEach((s, k) => {
      let g = 0, n = 0; for (let i = 0; i < q.length; i++) if (s[i] != null) { n += q[i]; if (s[i]) g += q[i]; }
      const p = g / n; falta = Math.max(falta, Math.abs(p - meta[k])); if (!(p > 0 && p < 1)) return;
      const [a, b] = [meta[k] / p, (1 - meta[k]) / (1 - p)]; for (let i = 0; i < q.length; i++) if (s[i] != null) q[i] *= s[i] ? a : b;
    });
    if (falta < 1e-6) break;
  }
  const suyas = deJugador.map((j) => enCada(j, celdas, q));
  let g = 0, n = 0; for (let i = 0; i < q.length; i++) if (si.every((s) => s[i] != null)) { n += q[i]; if (si.every((s) => s[i])) g += suyas.reduce((p, s) => p * s[i], q[i]); }
  return n > 0 ? { p: g / n, producto: deJugador.reduce((a, j) => a * j.p, meta.reduce((a, b) => a * b, 1)) } : null;
}

/** Cómo se cuenta en una frase lo que cambia una jugada a la otra. */
export const notaDe = (p, producto) => (p / producto > 1.02 ? 'Van juntas: si se da una, la otra es más fácil. Por eso vale menos que multiplicar las cuotas.'
  : p / producto < 0.98 ? 'Se estorban: si se da una, la otra es más difícil. Por eso debería pagar más que multiplicar las cuotas.'
  : 'Casi no se afectan: aquí multiplicar las cuotas da lo mismo.');

// La media y el desvío del margen del local y del total que dan el ganador y el total publicados en básquet. null sin ganador.
const cruza = (f, y, a, b) => { for (let i = 0; i < 40; i++) { const x = (a + b) / 2; if (f(x) < y) a = x; else b = x; } return (a + b) / 2; };
function normalDe(liga, mercados) {
  const de = (k) => mercados.find((x) => x.key === k)?.opciones, g = de('ml'), t = de('ou')?.[0]; if (g?.length !== 2) return null;
  const sigma = SIGMA[liga] ?? SIGMA.basketball, sigmaT = SIGMA_T[liga] ?? SIGMA_T.basketball;
  return { mu: cruza((x) => coverAt(x, sigma, 0), g[0].p, -60, 60), sigma, total: t ? cruza((x) => normalOver(x, sigmaT, t.linea), t.p, t.linea - 80, t.linea + 80) : null, sigmaT };
}

// «8 de cada 10 partidos así terminan entre…» En básquet, lo que se alejó de la cuenta el 80 % de los partidos (predicción conforme, sin
// suponer una campana: con la campana el margen cubría 75 % en la NBA). Medido con lo publicado en 2026-27: margen 81 % de 255 partidos
// y total 82 % de 159. Con la línea de la casa, el ancho de 2025-26 (17.5 y 23.5 en 1.229) cubrió 80 y 85 % de los 278 de esta temporada.
// WNBA: lo que se alejó en 2026 (354 partidos, modelo solo). Euroliga y EuroCup: van 20 con pronóstico, todavía no se dice.
export const RANGO = { nba: { margen: 18.5, total: 23.5 }, wnba: { margen: 17, total: 23 } };
/** → { total: { desde, hasta, p }, margen?: { desde, hasta, p } } (margen del local, negativo si gana la visita) o null. En fútbol (goles) y
 *  tenis (juegos) es el tramo más corto con 80 % o más, y p dice cuánto tiene: 85 % dicho y 86 % salido en 175 de fútbol, 82 y 83 en 995 de tenis. */
export function rangoDe(deporte, liga, mercados) {
  if (deporte === 'basketball') {
    const a = RANGO[liga], n = a && normalDe(liga, mercados); if (!n) return null;
    const r = (c, w) => ({ desde: Math.round(c - w), hasta: Math.round(c + w), p: 0.8 });
    return { margen: r(n.mu, a.margen), ...(n.total != null && { total: r(n.total, a.total) }) };
  }
  const celdas = celdasDe(deporte, liga, mercados); if (!celdas.length) return null;
  const pmf = []; for (const c of celdas) { const k = deporte === 'soccer' ? c[0] + c[1] : c[2]; pmf[k] = (pmf[k] ?? 0) + c.at(-1); }
  let mejor = null;
  for (let i = 0; i < pmf.length; i++) for (let j = i, s = 0; j < pmf.length; j++) { s += pmf[j] ?? 0; if (s >= 0.8) { if (!mejor || j - i < mejor.hasta - mejor.desde || (j - i === mejor.hasta - mejor.desde && s > mejor.p)) mejor = { desde: i, hasta: j, p: s }; break; } }
  return mejor && { total: { ...mejor, p: Math.round(mejor.p * 100) / 100 } };
}

/** Los finales posibles que corresponden a los mercados que publicamos (los de un partido de la cartelera): se deshace la cuenta
 *  desde el ganador y el total, y así sirve igual con la línea de la casa, con Betano o con el modelo solo. */
export function celdasDe(deporte, liga, mercados) {
  const m = (key) => mercados.filter((x) => x.key === key), par = (k) => k?.opciones.map((o) => o.p);
  const pareja = (xs) => xs.reduce((a, b) => (!a || Math.abs(b.opciones[0].p - 0.5) < Math.abs(a.opciones[0].p - 0.5) ? b : a), null);
  if (deporte === 'soccer') {
    const r = par(m('1x2')[0]), t = pareja(m('ou').filter((x) => x.opciones[0].linea % 1)); if (r?.length !== 3 || !t) return [];
    const { lh, la } = impliedPoisson({ ml: r, total: { line: t.opciones[0].linea, p: t.opciones[0].p } }); return celdasFutbol(lh, la);
  }
  if (deporte === 'basketball') { const n = normalDe(liga, mercados); return n ? celdasBasket({ ...n, total: n.total ?? 200 }, RHO_MT[liga] ?? 0) : []; }
  if (deporte === 'tennis') { const g = par(m('ml')[0]); return g?.length === 2 ? celdasTenis(g[0], m('sets')[0]?.opciones.some((o) => o.nombre === '3-0') ? 5 : 3, shapeOf(liga, 3)) : []; }
  return [];
}

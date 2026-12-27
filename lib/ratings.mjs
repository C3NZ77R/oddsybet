// Fuerza de equipos a partir de resultados: ataque (gf) y defensa (ga) por partido ajustados por rival y por
// localía, con shrink a la media de liga. Deportes 'normal': modelo aditivo, E[pf] = gf + ga_rival − m ± HFA/2.
// Deportes 'poisson': multiplicativo, E[pf] = media_sede · (gf/m) · (ga_rival/m). m = media por equipo y partido.
export const SPORT_MODEL = { soccer: 'poisson', basketball: 'normal' };
// Modelo normal, calibrado en la primera mitad de la última temporada con scripts/backtest.mjs.
// MU_SHRINK: regresión a la media de mu, que sin ella sale sobreconfiado; SIGMA_T: desvío de los totales.
// euroliga y eurocup: ajuste con 2024-25 y medido en 2025-26 y 2026-27 (899 y 531 partidos, ratings de antes de cada
// partido): encogimiento ~1, log-loss del ganador 0.631 y 0.613 fuera de muestra (0.633 y 0.615 con las constantes de la NBA).
export const SIGMA = { basketball: 12.5, wnba: 12, euroliga: 11.6, eurocup: 13.8 };
export const MU_SHRINK = { basketball: 0.83, euroliga: 1, eurocup: 1 };
// Encogimiento según los partidos de la temporada (gpNow del equipo con menos): k0 al empezar y k1 desde G partidos, en
// línea recta. Con 0.83 fijo el modelo salía sobreconfiado al inicio y subconfiado al final (2ª mitad: dijo 74.7 %, acertó
// 87.0 %). Walk-forward (ajuste con todo lo anterior a cada temporada, k0 y k1 comunes y σ por liga) contra 0.83 y 12.5:
// log-loss del ganador WNBA 2024–2026 0.6140 → 0.6078 (n 928, ±0.0032), NBA 2024-25 a 2026-27 0.6116 → 0.6100 (n 3 042,
// ±0.0015). Valores finales: ajuste con todas esas temporadas. Sin liga en la tabla (o sin league), MU_SHRINK.
// Solo la WNBA (con su σ 12): en la NBA la mejora es de un error estándar y sale peor en 2 de 3 temporadas (2024-25
// +0.0009, 2026-27 +0.0011), así que sigue con 0.83 y 12.5. GP_SHRINK_OFF: lo medido para la NBA, apagado; para
// encenderlo, pasar la rampa a GP_SHRINK y sigma a SIGMA.nba.
export const GP_SHRINK = { wnba: { k0: 0.75, k1: 1.3, G: 44 } };
export const GP_SHRINK_OFF = { nba: { k0: 0.75, k1: 1.3, G: 82, sigma: 13 } };
export function shrinkOf(sport, league, gp = 0) {
  const r = GP_SHRINK[league];
  return r ? r.k0 + (r.k1 - r.k0) * Math.min(1, Math.max(0, gp) / r.G) : MU_SHRINK[league] ?? MU_SHRINK[sport];
}
// Por liga antes que por deporte: la WNBA anota menos (16.4 = fitNormal sobre la WNBA 2025 completa en .cache/espn).
export const SIGMA_T = { basketball: 19.1, wnba: 16.4, euroliga: 17.8, eurocup: 17.7 };

// Medias de respaldo [local, visita] cuando la liga aún no tiene partidos (ni de la temporada anterior).
const DEFAULT_AVG = { soccer: [1.5, 1.2], basketball: [114, 111] };
// Vida media en días del peso de un partido (0.5^(antigüedad/vida media)); sin valor, todos pesan igual.
export const HALF_LIFE = { soccer: 365, basketball: 365 }; // básquet: laboratorio 2026-12-07 (B1), entra en desarrollo y sellado
// Prior de un equipo nuevo (menos de la mitad de los partidos medianos: recién ascendido, o sin partidos), en
// múltiplos de la media de liga. col.1 2024–2026: los ascendidos hacen 0.74× y reciben 1.09× en sus primeros 10.
export const NEWCOMER = { soccer: { gf: 0.8, ga: 1.1 } }; // backtest col.1: Brier 2025 0.6090 → 0.6085, 2026 0.6168 → 0.6162 // col.1: mejor Brier que sin peso en 2025 (0.6090 vs 0.6097) y 2026 (0.6168 vs 0.6179)
// Nivel entre ligas que comparten equipos (Euroliga y EuroCup, with en public/leagues.js): margen por partido del equipo
// medio de la otra liga contra el medio de la propia. Los resultados de la otra liga llegan marcados con from (lib/markets.mjs).
// Con eso un equipo que cambia de competición llega con lo que hizo en la otra, corrido por el nivel, y no como equipo medio.
// 10 = el de menor log-loss en la Euroliga 2022-23 y 2023-24 (la EuroCup de esos años no distingue); medido después, en
// 2024-25 a 2026-27 con las constantes de siempre: Euroliga 0.6256 → 0.6249 (n 912, ±0.0016), EuroCup 0.6116 → 0.6102
// (n 551, ±0.0010). Unir sin nivel empeora (+0.0035 y +0.0043). Una prior de recién llegado (NEWCOMER) no mejoró: sin ella.
export const LEVEL = { euroliga: { eurocup: -10 }, eurocup: { euroliga: 10 } };
const DAY = 86_400_000;
// Parón que separa una temporada de la siguiente: gpNow cuenta los partidos de un equipo desde el último (lib/learn.mjs,
// "pocos partidos"). No depende de cuándo ESPN cambia de temporada; las pausas de selecciones duran menos.
export const SEASON_GAP = 45 * DAY;
const TOL = 1e-9;
const MAX_ITERS = 500;

const modelOf = (sport) => {
  const m = SPORT_MODEL[sport];
  if (!m) throw new TypeError(`Deporte sin modelo: ${sport}`);
  return m;
};
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);

// Centro de la prior de un equipo cuyo último partido fue en otra liga (g.from): la media de esa liga vista desde la
// propia, level[from] puntos de margen por partido. Sin level o con el último partido en la liga propia, null.
function levelCenter(gs, level, avg) {
  if (!level) return null;
  const d = level[gs.reduce((a, g) => (g.t > a.t ? g : a)).from];
  return Number.isFinite(d) ? { gf: 1 + d / (2 * avg), ga: 1 - d / (2 * avg) } : null;
}

// centers(id) → { gf, ga, w } o nada: prior propio de un equipo (múltiplos de la media) con su peso w en partidos; lo usa
// lib/pool.mjs para los equipos de copa que no juegan en la liga asociada.
export function ratingsFromResults(results, { sport, asOf = Infinity, prior: priorAll = 5, halfLife = HALF_LIFE[sport] ?? Infinity, league, level = LEVEL[league], newcomer = NEWCOMER[league] ?? NEWCOMER[sport], centers, now = Date.now() } = {}) {
  const mult = modelOf(sport) === 'poisson';
  const cut = typeof asOf === 'string' ? Date.parse(asOf) : Number(asOf);
  if (Number.isNaN(cut)) throw new TypeError('asOf inválido');
  const kept = results.filter((r) => Date.parse(r.date) < cut);
  // Peso por antigüedad contra el corte; sin corte (partido por jugar), contra now como el laboratorio, que cuenta desde el
  // día del partido: en pretemporada el último terminado es de meses atrás. Nunca antes del último partido (peso ≤ 1).
  // La prior sigue en partidos enteros.
  const ref = Number.isFinite(cut) ? cut : kept.reduce((m, r) => Math.max(m, Date.parse(r.date)), now);
  const rs = kept.map((r) => ({ ...r, w: 0.5 ** ((ref - Date.parse(r.date)) / (halfLife * DAY)) }));
  // La ventaja local sale solo de partidos con sede; los neutrales cuentan para la fuerza de cada equipo.
  // Con nivel entre ligas (level), las medias y la localía salen solo de los partidos de la liga propia.
  const own = level && rs.some((r) => !r.from) ? rs.filter((r) => !r.from) : rs;
  const venue = own.filter((r) => !r.neutral);
  const all = sum(own, (r) => r.w * (r.homeScore + r.awayScore)) / (2 * sum(own, (r) => r.w) || 1);
  const avgHome = venue.length ? sum(venue, (r) => r.w * r.homeScore) / sum(venue, (r) => r.w) : all;
  const avgAway = venue.length ? sum(venue, (r) => r.w * r.awayScore) / sum(venue, (r) => r.w) : all;
  const avg = (avgHome + avgAway) / 2;
  const teams = new Map();
  if (!(avg > 0)) return { teams, avgHome, avgAway };

  // Cada partido visto desde cada equipo: rival, a favor, en contra y efecto de sede propio (v) y del rival (vo).
  const [vH, vA, v0] = mult ? [avgHome / avg, avgAway / avg, 1] : [avgHome - avg, avgAway - avg, 0];
  const sides = new Map();
  const add = (id, g) => (sides.get(id) ?? sides.set(id, []).get(id)).push(g);
  for (const r of rs) {
    const [vh, va] = r.neutral ? [v0, v0] : [vH, vA];
    const t = Date.parse(r.date);
    add(r.homeId, { opp: r.awayId, pf: r.homeScore, pa: r.awayScore, v: vh, vo: va, w: r.w, t, from: r.from });
    add(r.awayId, { opp: r.homeId, pf: r.awayScore, pa: r.homeScore, v: va, vo: vh, w: r.w, t, from: r.from });
  }

  // Punto fijo: cada rating es la media (con prior partidos en la media de liga) de lo que el equipo habría hecho
  // contra un rival medio en campo neutral. Jacobi amortiguado: sin amortiguar, el nivel total oscila.
  const gps = [...sides.values()].map((gs) => gs.length).sort((x, y) => x - y);
  const half = (gps[Math.floor(gps.length / 2)] ?? 0) / 2;
  const center = new Map([...sides].map(([id, gs]) => [id, centers?.(id) ?? levelCenter(gs, level, avg) ?? (newcomer && gs.length < half ? newcomer : { gf: 1, ga: 1 })]));
  let t = new Map([...sides.keys()].map((id) => [id, { gf: avg, ga: avg }]));
  for (let k = 0, delta = Infinity; k < MAX_ITERS && delta > TOL; k++) {
    const next = new Map();
    delta = 0;
    for (const [id, gs] of sides) {
      const opp = (g) => t.get(g.opp);
      const c = center.get(id);
      const prior = c.w ?? priorAll;
      const [f, a] = mult
        ? [(sum(gs, (g) => g.w * g.pf) + prior * avg * c.gf) / (sum(gs, (g) => (g.w * g.v * opp(g).ga) / avg) + prior),
          (sum(gs, (g) => g.w * g.pa) + prior * avg * c.ga) / (sum(gs, (g) => (g.w * g.vo * opp(g).gf) / avg) + prior)]
        : [(sum(gs, (g) => g.w * (g.pf - opp(g).ga + avg - g.v)) + prior * avg * c.gf) / (sum(gs, (g) => g.w) + prior),
          (sum(gs, (g) => g.w * (g.pa - opp(g).gf + avg - g.vo)) + prior * avg * c.ga) / (sum(gs, (g) => g.w) + prior)];
      const o = t.get(id);
      const n = { gf: (o.gf + f) / 2, ga: (o.ga + a) / 2 };
      delta = Math.max(delta, Math.abs(n.gf - o.gf), Math.abs(n.ga - o.ga));
      next.set(id, n);
    }
    t = next;
  }
  // gpNow: partidos desde el último parón de SEASON_GAP antes del corte (sin corte, antes de now).
  const since = (gs) => {
    let n = 0, last = Number.isFinite(cut) ? cut : now;
    for (const g of [...gs].sort((x, y) => y.t - x.t)) {
      if (last - g.t >= SEASON_GAP) break;
      n++, last = g.t;
    }
    return n;
  };
  for (const [id, gs] of sides) teams.set(id, { ...t.get(id), gp: gs.length, gpNow: since(gs) });
  return { teams, avgHome, avgAway };
}

// Espera de goles (poisson) o de margen y total (normal). Equipo desconocido = media de liga.
// neutral: sin ventaja local (ambos lados con la media de liga). league: para el σ_T propio de la liga.
// rest: días desde el partido anterior de cada lado (null = primero de la temporada); b2b: puntos de mu que pierde el
// lado que juega en noche seguida (días = 1). Solo básquet.
export function expected(sport, ratings, homeId, awayId, { neutral = false, league, rest, b2b = 0 } = {}) {
  const model = modelOf(sport);
  const d = DEFAULT_AVG[sport];
  const ok = ratings.avgHome > 0 && ratings.avgAway > 0;
  const avg = ok ? (ratings.avgHome + ratings.avgAway) / 2 : (d[0] + d[1]) / 2;
  const [avgHome, avgAway] = neutral ? [avg, avg] : ok ? [ratings.avgHome, ratings.avgAway] : d;
  const nc = ratings.unknown ?? NEWCOMER[sport] ?? { gf: 1, ga: 1 }; // equipo sin partidos: recién llegado a la liga (copas: lib/pool.mjs)
  const T = (id) => ratings.teams.get(id) ?? { gf: avg * nc.gf, ga: avg * nc.ga, gp: 0 };
  const [h, a] = [T(homeId), T(awayId)];
  if (model === 'normal') {
    return {
      kind: 'normal',
      mu: shrinkOf(sport, league, Math.min(h.gpNow ?? 0, a.gpNow ?? 0)) * (h.gf - h.ga - (a.gf - a.ga) + (avgHome - avgAway)) + b2b * ((rest?.away === 1) - (rest?.home === 1)),
      sigma: SIGMA[league] ?? SIGMA[sport],
      total: h.gf + a.ga + a.gf + h.ga - 2 * avg,
      sigmaT: SIGMA_T[league] ?? SIGMA_T[sport],
    };
  }
  // hf/ha: localía propia del equipo (lib/pool.mjs, homeEdge); sin ella valen 1. En campo neutral no aplica.
  const [ef, ea] = neutral ? [1, 1] : [(h.hf ?? 1) / (a.ha ?? 1), (h.ha ?? 1) / (a.hf ?? 1)];
  // avgT: goles por partido de la liga, a donde se encoge la suma sin línea (lib/soccer-tune.mjs).
  return { kind: 'poisson', lh: avgHome * (h.gf / avg) * (a.ga / avg) * ef, la: avgAway * (a.gf / avg) * (h.ga / avg) * ea, avgT: avgHome + avgAway };
}

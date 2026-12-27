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
// Por liga antes que por deporte: la WNBA anota menos. 17.3 = el desvío junto de 2024, 2025 y 2026 (15.8, 16.4 y 19.1; 928
// partidos). Con el 16.4 de la 2025 sola, en la 2026 los totales se salían más de lo dicho: el desvío real fue 1.16 veces ese.
// Seguirlo partido a partido (últimos 400) no mejoró en la NBA (CRPS +0.0008 ± 0.0025) ni con claridad en la WNBA (−0.015 ± 0.015).
export const SIGMA_T = { basketball: 19.1, wnba: 17.3, euroliga: 17.8, eurocup: 17.7 };

// Puntos de cada equipo y de los tramos (1ª mitad y primer cuarto) desde el mismo margen y total del partido: qué parte del total y
// del margen cae ahí y su desvío. Salen de la NBA 2025 contra la línea de cierre y se comprobaron en la 2026, la 2027 y la WNBA 2025 y
// 2026 (3 592 partidos, líneas por cuartos de ESPN): el margen le gana al «mitad y mitad» en las cinco temporadas (CRPS −0.37 a −0.65 en
// la mitad, z ≤ −2.8) y las p por decil salen a 0.01–0.025 de lo ocurrido. En la mitad cae más de la mitad del margen porque al
// final los suplentes la recortan. Los puntos de un equipo: desvío √(σ² + σ_T²)/2 = 11.4, y salió 11.1, 11.5 y 11.3.
// Liga sin medir (Euroliga y EuroCup: no hay cuartos guardados) = sin estos mercados.
export const TRAMOS = {
  nba: { h1: { total: 0.501, sdT: 11.7, margen: 0.55, sdM: 10.9 }, q1: { total: 0.251, sdT: 8.1, margen: 0.3, sdM: 8.3 } },
  wnba: { h1: { total: 0.502, sdT: 10.6, margen: 0.55, sdM: 9.9 }, q1: { total: 0.254, sdT: 7.4, margen: 0.3, sdM: 7.2 } },
};

// Medias de respaldo [local, visita] cuando la liga aún no tiene partidos (ni de la temporada anterior).
const DEFAULT_AVG = { soccer: [1.5, 1.2], basketball: [114, 111] };
// Vida media en días del peso de un partido (0.5^(antigüedad/vida media)); sin valor, todos pesan igual.
export const HALF_LIFE = { soccer: 365, basketball: 365 }; // básquet: laboratorio 2026-12-07 (B1), entra en desarrollo y sellado
// El total cambia más rápido que la diferencia entre equipos (ritmo, arbitraje, lesiones): en la NBA sale de una segunda pasada con
// vida media de 60 días. CRPS del total con error por semana: ajuste 2024-25 −0.086 ± 0.027; prueba 2025-26 y 2026-27 −0.150 ± 0.044
// (z −3.4, 1 697 partidos), y con 45 o 90 días también mejora. El margen y el ganador siguen con 365: con 60 no ganan nada. La WNBA
// no mejora (+0.033 ± 0.082 y +0.034 ± 0.046). Solo se nota sin línea de la casa: con ella el total es el de la casa.
// Encima de esto ya no hizo falta corregir el nivel de la liga con sus últimos 150 partidos (−0.029 ± 0.018, z −1.6).
// PENDIENTE, sin aplicar: en las eliminatorias de la NBA el total sale alto (12.3, 8.7 y 9.8 puntos en 2024, 2025 y 2026; el Más de nuestra
// línea salió 20, 30 y 29 de cada 100). Restar lo que sobró en las eliminatorias anteriores da −0.084 ± 0.035 de log-loss en 2025 y 2026
// (z −2.4 con error por semana; la puerta pide −2.5). Por serie sería −2.7, y restando menos también pasaría, pero eso ya es escoger mirando
// la prueba. Repetir con las de 2027. La localía y el margen de eliminatorias no necesitan nada distinto.
export const HALF_LIFE_T = { nba: 60 };
// Prior de un equipo nuevo (menos de la mitad de los partidos medianos: recién ascendido, o sin partidos), en
// múltiplos de la media de liga. col.1 2024–2026: los ascendidos hacen 0.74× y reciben 1.09× en sus primeros 10.
export const NEWCOMER = { soccer: { gf: 0.8, ga: 1.1 } }; // backtest col.1: Brier 2025 0.6090 → 0.6085, 2026 0.6168 → 0.6162 // col.1: mejor Brier que sin peso en 2025 (0.6090 vs 0.6097) y 2026 (0.6168 vs 0.6179)
// Nivel entre ligas que comparten equipos (Euroliga y EuroCup, with en public/leagues.js): margen por partido del equipo
// medio de la otra liga contra el medio de la propia. Los resultados de la otra liga llegan marcados con from (lib/markets.mjs).
// Con eso un equipo que cambia de competición llega con lo que hizo en la otra, corrido por el nivel, y no como equipo medio.
// 10 = el de menor log-loss en la Euroliga 2022-23 y 2023-24 (la EuroCup de esos años no distingue); medido después, en
// 2024-25 a 2026-27 con las constantes de siempre: Euroliga 0.6256 → 0.6249 (n 912, ±0.0016), EuroCup 0.6116 → 0.6102
// (n 551, ±0.0010). Unir sin nivel empeora (+0.0035 y +0.0043). Una prior de recién llegado (NEWCOMER) no mejoró: sin ella.
// Tampoco entraron, con las mismas temporadas: una ventaja propia por cancha (la de un equipo no se repite de un año a otro: correlación
// 0.11 y −0.03; log-loss −0.0012 ± 0.0028 en la Euroliga y +0.0007 ± 0.0025 en la EuroCup) ni descontar la semana doble cuando
// solo uno viene de jugar hace 72 horas o menos (−1.4 ± 1.3 puntos, 21 partidos en la prueba).
export const LEVEL = { euroliga: { eurocup: -10 }, eurocup: { euroliga: 10 } };
// NBA: contra un equipo que ya no puede llegar al puesto 10 de su conferencia (el último del play-in), el que sigue vivo gana por más de
// lo que dicen los ratings: +5.3 ± 1.1 en 2023-24 y 2024-25 (158 partidos) y +7.4 ± 1.3 en 2025-26 (88). Se suman 4 puntos: log-loss de
// esos partidos −0.017 ± 0.018 y −0.067 ± 0.017 en la prueba (z −3.9), hándicap CRPS −0.51 ± 0.19 y −0.96 ± 0.23. Hasta la línea de cierre se
// quedaba corta (+1.8 ± 0.9 en 2025-26). Con esto puesto, creerle más al margen al final de la temporada ya no suma (idea 10: +0.0014 ± 0.0012
// en 2023-24). En la WNBA no se ve (+0.9 ± 2.7 y +3.7 ± 1.9). Con línea de la casa no cambia nada: el margen es el suyo.
export const SIN_NADA = { nba: { puntos: 4, juegos: 82, entran: 10, este: new Set(['1', '2', '4', '5', '8', '11', '14', '15', '17', '18', '19', '20', '27', '28', '30']) } };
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

// Equipos que ya no alcanzan el puesto `entran` de su conferencia ni ganando todo lo que les falta. rs: resultados ya cortados; solo
// cuenta la temporada en curso (desde el último SEASON_GAP).
export function eliminados(rs, ref, { juegos, entran, este }) {
  const xs = [...rs].sort((a, b) => b.date.localeCompare(a.date)), van = new Map();
  let antes = ref; // el día del partido: en el estreno, lo último jugado es de la temporada pasada y no cuenta
  for (const r of xs) {
    const t = Date.parse(r.date); if (antes - t >= SEASON_GAP) break; antes = t;
    for (const [id, gano] of [[r.homeId, r.homeScore > r.awayScore], [r.awayId, r.awayScore > r.homeScore]]) { const v = van.get(id) ?? { g: 0, n: 0 }; v.g += gano; v.n++; van.set(id, v); }
  }
  const fuera = new Set();
  for (const lado of [true, false]) {
    const eq = [...van].filter(([id]) => este.has(String(id)) === lado).sort((a, b) => b[1].g - a[1].g), corte = eq[entran - 1]?.[1].g;
    if (corte != null) for (const [id, v] of eq) if (v.g + Math.max(0, juegos - v.n) < corte) fuera.add(id);
  }
  return fuera;
}

// centers(id) → { gf, ga, w } o nada: prior propio de un equipo (múltiplos de la media) con su peso w en partidos; lo usa
// lib/pool.mjs para los equipos de copa que no juegan en la liga asociada.
export function ratingsFromResults(results, { sport, asOf = Infinity, prior: priorAll = 5, halfLife = HALF_LIFE[sport] ?? Infinity, league, halfLifeT = HALF_LIFE_T[league], level = LEVEL[league], newcomer = NEWCOMER[league] ?? NEWCOMER[sport], centers, now = Date.now() } = {}) {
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
  const total = halfLifeT && halfLifeT !== halfLife ? ratingsFromResults(results, { sport, asOf, prior: priorAll, halfLife: halfLifeT, league, halfLifeT: null, level, newcomer, centers, now }) : null;
  const fuera = SIN_NADA[league] && eliminados(kept, ref, SIN_NADA[league]);
  return { teams, avgHome, avgAway, ...(total && { total }), ...(fuera?.size && { fuera }) };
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
    if (ratings.total) return { ...expected(sport, { ...ratings, total: null }, homeId, awayId, { neutral, league, rest, b2b }), total: expected(sport, { ...ratings.total, total: null }, homeId, awayId, { neutral, league }).total };
    return {
      kind: 'normal',
      mu: shrinkOf(sport, league, Math.min(h.gpNow ?? 0, a.gpNow ?? 0)) * (h.gf - h.ga - (a.gf - a.ga) + (avgHome - avgAway)) + b2b * ((rest?.away === 1) - (rest?.home === 1))
        + (ratings.fuera ? (SIN_NADA[league]?.puntos ?? 0) * (ratings.fuera.has(awayId) - ratings.fuera.has(homeId)) : 0),
      sigma: SIGMA[league] ?? SIGMA[sport],
      total: h.gf + a.ga + a.gf + h.ga - 2 * avg,
      sigmaT: SIGMA_T[league] ?? SIGMA_T[sport],
      ...(TRAMOS[league] && { tramos: TRAMOS[league] }),
    };
  }
  // hf/ha: localía propia del equipo (lib/pool.mjs, homeEdge); sin ella valen 1. En campo neutral no aplica.
  const [ef, ea] = neutral ? [1, 1] : [(h.hf ?? 1) / (a.ha ?? 1), (h.ha ?? 1) / (a.hf ?? 1)];
  // avgT: goles por partido de la liga, a donde se encoge la suma sin línea (lib/soccer-tune.mjs).
  return { kind: 'poisson', lh: avgHome * (h.gf / avg) * (a.ga / avg) * ef, la: avgAway * (a.gf / avg) * (h.ga / avg) * ea, avgT: avgHome + avgAway };
}

// Mercados por deporte desde el modelo de expected(): cada selección con su p, cuota justa y cuota Oddsy.
import { price, scoreGrid, RHO, normalOver, halfLine, countOver, publishable, MAX_P } from './pricing.mjs';
import { readFileSync } from 'node:fs';
import { SPORT_MODEL, expected } from './ratings.mjs';
import { ligapro, setsDe } from './ligapro.mjs';
import { poolRatings } from './pool.mjs';
import { puntoDePartida } from './soccer-prior.mjs';
import { pasaLocal, ventajaDeIda } from './llave.mjs';
import { getEvent, getGames, getLines, getSeasonResults, httpError, mapLimit } from './espn.mjs';
import { miraEntradas } from './entradas.mjs';
import { anchor, powOf, coverAt, modelSpread, twoWay } from './book.mjs';
import { pinnacleLines } from './pinnacle.mjs';
import { anclaTenis, lineaBetano } from './ancla.mjs';
import { leagueById } from '../public/leagues.js';
import { getToday, getHistory, getEloHistory, getRankings, getForm, lastMatches, nameKeys, eloStep, matchProb, serveFromMatchProb, matchDist, setLengthFrom, firstSetGames, setDone, shortSets, finished, uniqueById, nuevoElo, actividad, ratingOf } from './tennis.mjs';
import { getChallengerToday, getChallengerHistory, getWta125Today, getWta125History, getCircuitForm, calibrate, mergedHistory, challengerForAtp, ratingIdOf, espnIdOf, rankSeed, debutantes } from './challenger.mjs';
import { centroDe, matchDistFrom, shapeOf } from './tennis.mjs'; // la distribución del partido con la forma del día
import { statMarketsFor } from './corners.mjs';
import { ABSENCE, absenceDeltas } from './absences.mjs';
import { PRIMER_TIEMPO, shrinkBtts, tuneSoccer } from './soccer-tune.mjs';
import { restFor } from './rest.mjs';
import { fewOf, applyModel, applyLine, inUse, lineInUse, versionOf, LEARN } from './learn.mjs';
import { gameFor, overOf, priceFor, edge } from '../public/betano.js';

const sel = (name, p, line) => ({ name, ...(line !== undefined && { line }), ...price(p) });
const market = (key, label, selections) => ({ key, label, selections });
const sumGrid = (g, f) => g.reduce((s, row, i) => s + row.reduce((t, v, j) => (f(i, j) ? t + v : t), 0), 0);
const fmt = (x) => (x > 0 ? `+${x}` : `${x}`);
// Línea asiática → p equivalente (cuota justa 1/p). part(x) = [P(gana), P(devuelve)] en la línea x; las de cuarto se parten en dos.
const asian = (part, l) => {
  const ps = ((l * 4) % 2 ? [l - 0.25, l + 0.25] : [l]).map(part);
  const w = ps.reduce((s, [p]) => s + p, 0) / ps.length, q = ps.reduce((s, [, p]) => s + p, 0) / ps.length;
  return q < 1 ? w / (1 - q) : 0.5;
};

// p1x2: el 1X2 de la línea de la casa sin margen (lib/book.mjs → anchor). Con él, 1X2, doble oportunidad, empate no
// válido y los hándicaps asiáticos entre −0.5 y +0.5 salen del mercado; las λ, que no clavan su empate, cotizan el resto.
// t1: parte de los goles que cae en el primer tiempo (PRIMER_TIEMPO de lib/soccer-tune.mjs); sin ella no se cotiza.
// llave: { liga, ventaja } en un partido de vuelta (lib/llave.mjs).
function soccer({ lh, la, rho, p1x2, btts: shrink, t1, llave }) {
  const g = scoreGrid(lh, la, { rho: rho ?? RHO });
  const [H, D, A] = p1x2 ?? [sumGrid(g, (i, j) => i > j), sumGrid(g, (i, j) => i === j), sumGrid(g, (i, j) => i < j)];
  const dnb = H + A > 0 ? H / (H + A) : 0.5; // sin goles no hay ganador: reparto parejo
  // shrink: solo el modelo sin línea (lib/soccer-tune.mjs). Encogido hacia la tasa de la liga podía quedar por encima de la
  // probabilidad de que marque uno solo (4 goles contra 0,2: 42 % ambos y 18 % la visita): nunca más que el que menos marca.
  const [mL, mV] = [sumGrid(g, (i) => i > 0), sumGrid(g, (i, j) => j > 0)], btts = Math.min(mL, mV, Math.max(mL + mV - 1, shrinkBtts(sumGrid(g, (i, j) => i > 0 && j > 0), shrink)));
  const cells = g.flatMap((row, i) => row.map((p, j) => ({ name: `${i}-${j}`, p }))).sort((a, b) => b.p - a.p).slice(0, 10);
  return [
    market('1x2', 'Resultado (1X2)', [sel('Local', H), sel('Empate', D), sel('Visitante', A)]),
    market('dc', 'Doble oportunidad', [sel('Local o empate', H + D), sel('Local o visitante', H + A), sel('Empate o visitante', D + A)]),
    market('dnb', 'Empate no válido', [sel('Local', dnb), sel('Visitante', 1 - dnb)]),
    ...[0.5, 1.5, 2.5, 3.5, 4.5, 5.5].map((l) => {
      const over = sumGrid(g, (i, j) => i + j > l);
      return market('ou', `Total de goles ${l}`, [sel('Más', over, l), sel('Menos', 1 - over, l)]);
    }),
    ...[['home', 'Local', (i) => i], ['away', 'Visitante', (i, j) => j]].flatMap(([k, n, f]) => [0.5, 1.5, 2.5, 3.5].map((l) => {
      const over = sumGrid(g, (i, j) => f(i, j) > l);
      return market(`ou_${k}`, `Goles ${n.toLowerCase()} ${l}`, [sel('Más', over, l), sel('Menos', 1 - over, l)]);
    })),
    market('btts', 'Ambos marcan', [sel('Sí', btts), sel('No', 1 - btts)]),
    // Gana sin que le marquen: 2022–2026, siete torneos (n 10 766), local dijo 23.9 % y pasó 24.2 %, visitante 15.9 y 15.6.
    // Del mismo tablero no salen bien, y por eso no están: el margen exacto (gana por 1 dijo 19.9 % y pasó 22.4 %) ni par o
    // impar (dijo 47.5 % de impares y pasó 49.7 %, peor que decir la mitad).
    ...[['home', 'Local', (i, j) => i > j && j === 0], ['away', 'Visitante', (i, j) => j > i && i === 0]].map(([k, n, f]) => {
      const p = sumGrid(g, f);
      return market(`wtn_${k}`, `${n} gana sin que le marquen`, [sel('Sí', p), sel('No', 1 - p)]);
    }),
    // Quién marca primero: solo con la línea de la casa. Con ella todos los tramos quedan a menos de 2 errores estándar
    // (2025 y 2026, n 1 251); con el modelo solo, el local de 60–70 % marcaba primero más de lo que decía (z 2.7).
    ...(p1x2 ? [market('first_goal', 'Quién marca primero', [sel('Local', (lh / (lh + la)) * (1 - g[0][0])), sel('Ninguno', g[0][0]), sel('Visitante', (la / (lh + la)) * (1 - g[0][0]))])] : []),
    ...(llave ? [pasaLocal(lh, la, llave.ventaja, llave.liga, rho)].map((p) => market('qualify', 'Quién pasa la llave', [sel('Local', p), sel('Visitante', 1 - p)])) : []),
    ...(t1 ? [0.5, 1.5] : []).map((l) => {
      const m = t1 * (lh + la), under = Math.exp(-m) * (l > 1 ? 1 + m : 1);
      return market('ou_t1', `Goles del primer tiempo ${l}`, [sel('Más', 1 - under, l), sel('Menos', under, l)]);
    }),
    // Líneas de Betano.co. Entera: si empata con la línea devuelve. De cuarto: media apuesta en cada línea vecina.
    ...[-1, -0.75, -0.5, -0.25, 0.25, 0.5, 0.75, 1].map((l) => {
      const home = asian((x) => (p1x2 && Math.abs(x) <= 0.5 ? [x > 0 ? H + D : H, x === 0 ? D : 0]
        : [sumGrid(g, (i, j) => i - j + x > 0), sumGrid(g, (i, j) => i - j + x === 0)]), l);
      return market('ah', `Hándicap asiático local ${fmt(l)}`, [sel('Local', home, l), sel('Visitante', 1 - home, -l)]);
    }),
    ...[-0.5, -0.25, 0.25, 0.5].map((d) => halfLine(lh + la) + d).filter((l) => l > 0).map((l) => {
      const over = asian((x) => [sumGrid(g, (i, j) => i + j > x), sumGrid(g, (i, j) => i + j === x)], l);
      return market('aou', `Total asiático de goles ${l}`, [sel('Más', over, l), sel('Menos', 1 - over, l)]);
    }),
    market('cs', 'Marcador exacto', [...cells.map((c) => sel(c.name, c.p)), sel('Otro', Math.max(0, 1 - cells.reduce((s, c) => s + c.p, 0)))]),
  ];
}

// book: líneas de la casa para cotizar ahí (hándicap del local y total); sin ellas, la más cercana al 50 % del modelo.
function normal({ mu, sigma, total, sigmaT, pWin, tramos }, book = {}) {
  const [over, under] = [normalOver(mu, sigma, 0), normalOver(-mu, sigma, 0)];
  const ml = pWin ?? over / (over + under); // sin push: el empate se excluye y se renormaliza. pWin: lib/book.mjs (ML_BLEND)
  const l = book.spread ?? modelSpread(mu);
  const cover = coverAt(mu, sigma, l); // sin empate, como el ganador; en línea entera, sin la devolución
  const t = book.total ?? halfLine(total);
  const ou = twoWay(total, sigmaT, t); // en línea entera, sin la devolución (como el hándicap): antes el empate con la línea contaba como Menos
  return [
    market('ml', 'Ganador', [sel('Local', ml), sel('Visitante', 1 - ml)]),
    market('spread', `Hándicap local ${fmt(l)}`, [sel('Local', cover, l), sel('Visitante', 1 - cover, -l)]),
    market('ou', `Total de puntos ${t}`, [sel('Más', ou, t), sel('Menos', 1 - ou, t)]),
    ...(tramos ? derivados(mu, sigma, total, sigmaT, tramos) : []),
  ];
}
// Puntos de cada equipo, 1ª mitad y primer cuarto (TRAMOS de lib/ratings.mjs), en su línea más pareja: Betano no nos los trae.
// No son jugada del partido (PICKABLE): se muestran, y el que quiera los compara con su casa.
function derivados(mu, sigma, total, sigmaT, tramos) {
  const mas = (m, s) => { const l = halfLine(m), p = normalOver(m, s, l); return [l, [sel('Más', p, l), sel('Menos', 1 - p, l)]]; };
  const [lh, home] = mas((total + mu) / 2, Math.hypot(sigma, sigmaT) / 2), [la, away] = mas((total - mu) / 2, Math.hypot(sigma, sigmaT) / 2);
  return [market('pts_home', `Puntos del local ${lh}`, home), market('pts_away', `Puntos del visitante ${la}`, away),
    ...[['h1', 'de la primera mitad'], ['q1', 'del primer cuarto']].flatMap(([k, de]) => {
      const t = tramos[k], m = mu * t.margen, a = normalOver(m, t.sdM, 0), b = normalOver(-m, t.sdM, 0), l = modelSpread(m), c = coverAt(m, t.sdM, l), [lt, tot] = mas(total * t.total, t.sdT);
      return [market(`${k}_ml`, `Ganador ${de}`, [sel('Local', a / (a + b)), sel('Visitante', b / (a + b))]), // si empatan, se devuelve
        market(`${k}_spread`, `Hándicap ${de}: local ${fmt(l)}`, [sel('Local', c, l), sel('Visitante', 1 - c, -l)]),
        market(`${k}_ou`, `Puntos ${de} ${lt}`, tot)];
    })];
}

// Tenis: todo sale de matchDist (lib/tennis.mjs); A es el primer jugador del partido y B el segundo. set1 (opcional):
// P[k] de k games en el primer set, de firstSetGames. lines: líneas del total de games (las de Betano); sin ellas, la del modelo.
// book: líneas de Betano ({ games: totales, hcp: hándicaps de A }); se cotiza en las más parejas (o las más cercanas a la
// media, según LINE_BY). book.lineBy y book.hcpSlope: los de la liga (LINE_BY_LEAGUE, HCP_SLOPE).
const MAX_GAME_LINES = 3; // Betano trae ~18 totales de games por partido (visto el 2026-11-16): con las 3 centrales basta
const nearest = (xs, to, n) => [...xs].sort((a, b) => Math.abs(a - to) - Math.abs(b - to)).slice(0, n).sort((a, b) => a - b);
// Las n líneas más parejas: las que dejan pOf(línea) más cerca del 50 % (la mediana, no la media); en empate, la más
// cercana a `to` (la media). Los games de un partido son bimodales (2 sets contra 3) y la media queda sobre la mediana
// (p = 0.5: media 23.9, mediana 22, P(más de 23.5) = 0.43): con la línea en la media el pick era «Menos» por construcción
// (0 «Más» en ~14.000 partidos del backtest).
const evenest = (xs, pOf, to, n) => xs.map((x) => [x, Math.round(Math.abs(pOf(x) - 0.5) * 1e9)])
  .sort((a, b) => a[1] - b[1] || Math.abs(a[0] - to) - Math.abs(b[0] - to) || a[0] - b[0]).slice(0, n).map(([x]) => x).sort((a, b) => a - b);
// LINE_BY: cómo se elige la línea del total y del hándicap de games: 'median' (la más pareja) o 'mean' (lo de antes,
// la media línea bajo la media). Medido en scripts/tennis-lines-lab.mjs (ATP y WTA 2026, Challenger y WTA 125 desde mayo):
//  · total: con la mediana sale «Más» en 31 % de los picks de la ATP y cumple (dijo 51.8 %, acertó 52.5 %, n 1153).
//    En las otras tres ligas el modelo cuenta games de más y el «Más» pierde (WTA dijo 52.1 % y acertó 43.8 %, n 1833;
//    Challenger 52.1 → 46.5 %, n 970; WTA 125 52.5 → 37.7 %, n 138): siguen en la media (LINE_BY_LEAGUE) hasta que se
//    corrija el nivel de games de esas ligas.
//    Corregido con el centro del saque por liga (MATCH_SHAPE de lib/tennis.mjs): con la mediana, fuera de muestra, el
//    «Más» dijo 51.5 % y acertó 51.9 % en la WTA (n 4082), 51.8 → 51.8 % en el Challenger (n 3885) y 51.5 → 52.6 % en el
//    WTA 125 (n 610), y el «Menos» 51.5 → 51.7 % (n 2208), 51.4 → 50.3 % (n 1022) y 51.5 → 54.2 % (n 410): todas dentro
//    de 2 errores estándar. Las tres pasan a la mediana y LINE_BY_LEAGUE queda vacío.
//  · hándicap: no tiene ese sesgo (el lado A sale 51–55 % con la media) y con la mediana el pick queda en moneda al aire
//    (ATP dijo 51.8 %, acertó 51.2 %; con la media 57.0 → 58.8 %): se queda en la media.
export const LINE_BY = { games: 'median', hcp: 'mean' };
export const LINE_BY_LEAGUE = {};
// Pendiente del hándicap de games por liga: logit(p') = k · logit(p) sobre la p de cubrir; ausente o 1 = apagado. Se
// ajusta en el periodo anterior y se evalúa en el de prueba (scripts/tennis-lines-lab.mjs); solo se adopta si mejora:
//  · WTA 1.24 (ajuste 2025, n 5590): en 2026 (n 6290) dijo 57.3 → 58.9 % contra 59.5 % cumplido, log-loss 0.6678 → 0.6660
//    (Δ −0.0018 ± 0.0005). ATP y WTA 125 ajustan 1 (nada que corregir) y el Challenger 0.8, que empeora (0.6811 → 0.6818).
//  · Con el centro del saque de la WTA (MATCH_SHAPE) el hándicap ya sale calibrado (2026, n 6290: dijo 57.9 %, acertó
//    57.7 %) y la pendiente que ajusta 2025 es 0.84, que en 2026 empeora (Δ +0.0004 ± 0.0004): el 1.24 corregía el
//    nivel de games, no el hándicap. Apagada.
export const HCP_SLOPE = {};
const stretch = (p, k) => (k && k !== 1 && p > 0 && p < 1 ? 1 / (1 + ((1 - p) / p) ** k) : p);
function tennis({ pA, firstSet, sets, games, margin, set1 }, book = {}) {
  const won = (f) => Object.entries(sets).reduce((s, [k, p]) => (f(...k.split('-').map(Number)) ? s + p : s), 0);
  const fiveSets = '3-0' in sets;
  const ds = Object.entries(margin).map(([d, p]) => [Number(d), p]); // d = games de A − games de B
  const lm = -ds.reduce((s, [d, p]) => s + d * p, 0), mean = games.reduce((s, p, k) => s + p * k, 0);
  const by = { ...LINE_BY, ...book.lineBy };
  const coverAt = (x) => ds.reduce((s, [d, p]) => (d + x > 0 ? s + p : s), 0);
  const l = by.hcp === 'median'
    ? evenest(book.hcp?.length ? book.hcp : ds.flatMap(([d]) => [-d - 0.5, -d + 0.5]), coverAt, book.hcp?.length ? lm : halfLine(lm), 1)[0]
    : book.hcp?.length ? nearest(book.hcp, lm, 1)[0] : halfLine(lm);
  const cover = stretch(coverAt(l), book.hcpSlope);
  const gameLines = by.games === 'median'
    ? evenest(book.games?.length ? book.games : games.map((_, k) => k + 0.5), (g) => countOver(games, g), book.games?.length ? mean : halfLine(mean), book.games?.length ? MAX_GAME_LINES : 1)
    : book.games?.length ? nearest(book.games, mean, MAX_GAME_LINES) : [halfLine(mean)];
  return [
    market('ml', 'Ganador', [sel('A', pA), sel('B', 1 - pA)]),
    market('sets', 'Resultado exacto en sets', Object.entries(sets).map(([k, p]) => sel(k, p))),
    ...(fiveSets ? [3.5, 4.5] : [2.5]).map((t) => {
      const over = won((a, b) => a + b > t);
      return market('ou_sets', `Total de sets ${t}`, [sel('Más', over, t), sel('Menos', 1 - over, t)]);
    }),
    ...gameLines.map((g) => {
      const over = countOver(games, g);
      return market('ou_games', `Total de games ${g}`, [sel('Más', over, g), sel('Menos', 1 - over, g)]);
    }),
    market('games_hcp', `Hándicap de games A ${fmt(l)}`, [sel('A', cover, l), sel('B', 1 - cover, -l)]),
    ...[['A', (a) => a > 0], ['B', (a, b) => b > 0]].map(([n, f]) => {
      const p = won(f);
      return market('win_set', `${n} gana al menos un set`, [sel('Sí', p), sel('No', 1 - p)]);
    }),
    market('first_set', 'Ganador del primer set', [sel('A', firstSet), sel('B', 1 - firstSet)]),
    ...(set1 ? [8.5, 9.5, 10.5, 12.5] : []).map((t) => {
      const over = countOver(set1, t);
      return market('ou_set1', `Total de games del 1er set ${t}`, [sel('Más', over, t), sel('Menos', 1 - over, t)]);
    }),
  ];
}

// Mercados anclados a la línea, y en cada selección qué decía el modelo solo (pModel) y la línea de apertura (pOpen),
// cuando el mismo mercado existe en los dos: el porqué de Mejores apuestas.
function compared(sport, base, line, open, over) {
  const index = (ms) => new Map(ms.flatMap((m) => m.selections.map((s) => [`${m.key}|${m.label}|${s.name}`, s.p])));
  const [plain, opened] = [index(marketsFor(sport, base, over)), open ? index(marketsFor(sport, anchor(sport, base, open), over)) : new Map()];
  // pPow: la p con el margen de la línea quitado por potencias; solo baja la cuota mínima del no favorito (pickOf).
  const pw = powOf(line), pow = pw ? index(marketsFor(sport, anchor(sport, base, pw), over)) : new Map();
  return marketsFor(sport, anchor(sport, base, line), over).map((m) => ({ ...m, selections: m.selections.map((s) => {
    const k = `${m.key}|${m.label}|${s.name}`;
    return { ...s, ...(plain.has(k) && { pModel: plain.get(k) }), ...(opened.has(k) && { pOpen: opened.get(k) }), ...(pow.has(k) && { pPow: pow.get(k) }) };
  }) }));
}

export function marketsFor(sport, model, over) {
  const kind = sport === 'tennis' ? 'tennis' : SPORT_MODEL[sport];
  if (!kind) throw new TypeError(`Deporte sin modelo: ${sport}`);
  if (model?.kind !== kind) throw new TypeError(`Modelo ${model?.kind} no sirve para ${sport}`);
  if (kind === 'tennis') return tennis(model.dist, over);
  if (kind === 'normal') return normal(model, over);
  return soccer(model);
}

// ---------- servicio: mercados de partidos reales de ESPN ----------
const ACCURACY = JSON.parse(readFileSync(new URL('../docs/accuracy.json', import.meta.url), 'utf8'));
export const accuracyOf = (league) => ACCURACY[league] ?? null;
export const getAccuracy = () => ACCURACY;

const RATINGS_TTL = 30 * 60_000;
const RATINGS_FAIL_TTL = 60_000; // ESPN en 403: sin recordar el error, cada pedido volvía a disparar ~60 calendarios
const RATINGS_MAX = 100;
const DAY = 86_400_000;
const ratingsMemo = new Map(); // liga|corte -> { at, ttl, promise }
// cut (ms): ratings con lo jugado antes; Infinity = todo lo terminado.
export function ratingsFor(lg, cut = Infinity) {
  const key = `${lg.id}|${cut}`;
  const hit = ratingsMemo.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.promise;
  // Copas (lg.with): se suman los resultados de la liga del país, que es donde sus equipos juegan casi todo; si esa
  // liga falla, la copa sola.
  // from: de qué liga viene cada resultado añadido, para el nivel entre ligas (LEVEL en lib/ratings.mjs; las copas no lo usan).
  const extra = (lg.with ?? []).map((id) => getSeasonResults(id).then((rs) => rs.map((r) => ({ ...r, from: id }))).catch(() => []));
  const promise = Promise.all([getSeasonResults(lg.id), ...extra]).then((all) => {
    if (cut === Infinity) miraEntradas(lg.id, all[0]);
    const centers = puntoDePartida(lg.id, all[0]); // de dónde arranca cada equipo (lib/soccer-prior.mjs)
    return poolRatings(lg, all, { league: lg.id, asOf: cut, ...(centers && { centers }) }); // lib/pool.mjs: en fútbol, prior de categoría inferior y fuerza de liga
  });
  const entry = { at: Date.now(), ttl: RATINGS_TTL, promise };
  ratingsMemo.set(key, entry);
  if (ratingsMemo.size > RATINGS_MAX) ratingsMemo.delete(ratingsMemo.keys().next().value);
  promise.catch(() => Object.assign(entry, { at: Date.now(), ttl: RATINGS_FAIL_TTL }));
  return promise;
}

// Terminado: corte de scripts/backtest.mjs (cutOf, día UTC de 6 h antes), sin su resultado y un ajuste por liga y día.
// "Otro" del marcador exacto cuenta para repartir el margen pero no se publica: Betano solo lista marcadores.
const offered = (markets) => markets.map((m) => (m.key === 'cs' ? { ...m, selections: m.selections.filter((s) => s.name !== 'Otro') } : m));
const isHalf = (x) => Number.isFinite(x) && Math.abs(x % 1) === 0.5;
// Dónde cotizar hándicap y total en deportes de puntos: en la línea de la casa (la que encuentra el apostador), no en la
// del modelo; over (la de Betano) gana.
// shortcut: solo medias líneas, normal() no devuelve la apuesta en una entera; si la casa trae entera, la del modelo.
export const bookLines = (line, over = {}) => ({ ...(isHalf(line?.spread?.line) && { spread: line.spread.line }), ...(isHalf(line?.total?.line) && { total: line.total.line }), ...over });

// Lo que entró en la cuenta de un partido, para poder repetirla después y saber si falló el dato o la cuenta. Sale solo para el registro, que la
// guarda en x.in de un solo pick por partido (lib/picklog.mjs): m el modelo (con las bajas ya dentro de mu), d cuánto movieron las bajas, l y o la línea y la de
// apertura, h la hora de la línea, at las líneas pedidas y c el código. En tenis: p, sets, centro del saque y el primer set.
const corta = (v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : Array.isArray(v) ? v.map(corta) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).map(([k, x]) => [k, corta(x)])) : v);
const linea3 = (l) => (l ? { ml: l.ml, spread: l.spread, total: l.total } : null);
const entro = (o) => corta({ ...o, c: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) });
/** Repite la cuenta de un pick guardado con lo que entró. row: { sport, league, market, side, line } → la p del modelo (la pRaw del registro), o null si no se puede. */
export function rehace({ sport, league, market: key, side, line = null }, entradas) {
  if (!entradas?.m && !entradas?.t) return null;
  const { m, t, l, o, at } = entradas, ms = t ? tennis({ ...tennisDist(t.p, t.bo, t.slam ?? false, league, t.c), ...(t.s1 && { set1: t.s1 }) }, { lineBy: LINE_BY_LEAGUE[league], hcpSlope: HCP_SLOPE[league], games: line == null ? [] : [line], hcp: line == null ? [] : [side ? -line : line] })
    : l ? compared(sport, m, l, o, at) : marketsFor(sport, tuneSoccer(m, league), at);
  for (const k of publishable(ms)) if (k.key === key) { const s = k.selections[key === 'dc' ? k.selections.findIndex((x) => x.name === DC[side]) : side]; if (s && (s.line ?? null) === line) return s.p; }
  return null;
}

// ---------- lectura de Betano (book = { games } de gamesOf en public/betano.js, cada partido con at = cuándo se leyó) ----------
const HOUR = 3_600_000;
// Fresca: leída hace menos de 6 h, o de 1 h si el partido empieza en menos de 3 h (ahí la línea se mueve). Sin lectura, null.
export const freshness = (at, start, now) => (Number.isFinite(at) ? now - at < (start - now < 3 * HOUR ? HOUR : 6 * HOUR) : null);
const SUSPECT_EDGE = 0.25; // una ventaja así es más probable un mal emparejamiento que un regalo
// Con la p anclada a la línea del mercado el corte baja: 10 % sobre una casa afilada casi nunca es un regalo. Sin medir
// (no hay registro a mano): es un corte de qué se señala, no cambia ninguna probabilidad.
const SUSPECT_EDGE_LINE = 0.10;
// Valor contra Betano solo si la línea y la lectura son de la misma hora: con horas de diferencia la "ventaja" es la
// línea que se movió. La de ESPN es de ahora (caché de 5 min); la de Pinnacle puede llevar 12–24 h en caché.
export const VALUE_GAP_MS = HOUR, LINE_MAX_AGE_MS = 6 * HOUR;
export const inSync = (lineAt, readAt, now) => Number.isFinite(lineAt) && Number.isFinite(readAt) && Math.abs(lineAt - readAt) <= VALUE_GAP_MS && now - lineAt <= LINE_MAX_AGE_MS;
// d: partido de Oddsy ({ start, home, away }). hit solo si la lectura es fresca: una vieja ni filtra líneas ni da cuotas.
function betanoOf(book, d, now) {
  const hit = gameFor(book, d);
  const fresh = freshness(hit?.g.at, Date.parse(d.start), now);
  return { hit: fresh ? hit : null, betano: fresh == null ? null : { at: hit.g.at, fresh } };
}
const halves = (rows) => (rows ?? []).map((r) => r[0]).filter(isHalf);
// Fútbol: líneas que Betano ofrece por mercado (en la orientación de Oddsy); null = no lo leyó, no se filtra.
function ladders(hit) {
  if (!hit) return {};
  const { g, flip } = hit, lines = (rows, f = (x) => x) => (rows?.length ? rows.map((r) => f(r[0])) : null);
  return { ou: lines(halves(g.ou).map((l) => [l])), aou: lines(g.aou), ah: lines(g.ah, (x) => (flip ? -x : x)), ou_home: lines(halves(flip ? g.tt2 : g.tt1).map((l) => [l])), ou_away: lines(halves(flip ? g.tt1 : g.tt2).map((l) => [l])) };
}
const withBetano = (hit, markets) => (!hit ? markets : markets.map((m) => ({ ...m, selections: m.selections.map((s) => {
  const betano = priceFor(hit, m, s);
  if (betano == null) return s;
  const e = edge(s.p, betano);
  return { ...s, betano, edge: e, ...(e > SUSPECT_EDGE && { suspect: true }) };
}) })));
const cutOf = (g) => (g.status?.state === 'post' && g.start ? Math.floor((Date.parse(g.start) - 6 * 3_600_000) / DAY) * DAY : Infinity);

// Con game: mercados de ese partido. Sin game: de todos los partidos de date (YYYYMMDD; por defecto hoy).
// over: { spread, total } de la casa (solo con game y en deportes de puntos): cotiza en esas líneas para poder compararlas.
// book: lectura de Betano; con ella cada partido sale con betano: { at, fresh } | null (ver betanoOf).
export async function getMarkets(league, { game = null, date = null, over = {}, book = null, now = Date.now(), entradas = false } = {}) { // entradas: con lo que entró en cada cuenta (entro)
  const lg = leagueById(league);
  if (lg?.sport === 'tennis') return tennisMarkets(lg.id, game, date, book, now, entradas);
  if (lg?.sport === 'tabletennis') return mesaMarkets(lg.id, game, date, now);
  if (!lg || !SPORT_MODEL[lg.sport]) throw httpError(400, 'Liga sin modelo de cuotas');
  const current = ratingsFor(lg); // en paralelo con los partidos (memo compartido: casi siempre ya está)
  const games = game ? [await getEvent(lg.id, game)] : await getGames(lg.id, date);
  // Tarjetas, córners, remates y faltas: solo los mercados que pasan la puerta de data/stats-gate.json (scripts/stats-backtest.mjs).
  const statMk = lg.sport === 'soccer' ? await statMarketsFor(lg.id).catch(() => null) : null;
  // Bajas del reporte de lesiones en los partidos por venir (NBA); si ESPN falla, sin ajuste. La línea de la casa
  // (lib/book.mjs), igual: si falla, el modelo solo.
  const [deltas, lines] = await Promise.all([ABSENCE[lg.id] ? absenceDeltas(lg.id, games).catch(() => ({})) : {}, getLines(lg.id, { date, game }).catch(() => new Map())]);
  // Sin línea de ESPN (días de más adelante, ligas que no cubre), la de Pinnacle: lib/pinnacle.mjs.
  // El tablero de ESPN deja de traer cuotas cuando empieza el partido, pero el resumen conserva el cierre: sin esto la lista
  // pasaba al modelo solo y el detalle no (27 dic 2026, mismo partido: 68 % y 92 %).
  if (!game) await mapLimit(games.filter((g) => g.status?.state === 'in' && !lines.get(g.id)?.close), 2, async (g) => {
    const l = (await getLines(lg.id, { game: g.id }).catch(() => null))?.get(String(g.id));
    if (l?.close) lines.set(g.id, l);
  });
  const missing = games.filter((g) => g.status?.state === 'pre' && !lines.get(g.id)?.close);
  const pin = missing.length ? await pinnacleLines(lg.id, missing).catch(() => new Map()) : new Map();
  // Vueltas: la ida sale de los resultados de la temporada, que ya están en memoria por los ratings.
  const idas = lg.sport === 'soccer' && games.some((g) => g.leg === 2) ? await getSeasonResults(lg.id).catch(() => []) : [];
  const restOf = await restFor(lg.id); // descanso (lib/rest.mjs): sin ajuste adoptado no pide nada y devuelve {}
  const data = await Promise.all(games.filter((g) => g.home?.id && g.away?.id).map(async (g) => {
    const cut = cutOf(g);
    const ratings = await (cut === Infinity ? current : ratingsFor(lg, cut));
    const ventaja = ventajaDeIda(g, idas);
    const model = { ...expected(lg.sport, ratings, g.home.id, g.away.id, { neutral: g.neutral, league: lg.id, ...restOf(g) }), ...(PRIMER_TIEMPO[lg.id] && { t1: PRIMER_TIEMPO[lg.id] }), ...(ventaja != null && { llave: { liga: lg.id, ventaja } }) };
    // Un terminado va sin la línea: su "close" del summary a veces ya es la cuota en vivo (4 de 1 609 en .cache/espn/).
    const { hit, betano } = betanoOf(book, g, now);
    // Euroliga y EuroCup (src): sin línea de ESPN, la de Betano (lib/ancla.mjs, hoy apagada).
    const bk = lg.src ? lineaBetano(hit, g, now) : null;
    const line = g.status?.state === 'post' ? null : lines.get(g.id)?.close ?? pin.get(g.id)?.close ?? bk;
    const base = deltas[g.id] ? { ...model, mu: model.mu + deltas[g.id] } : model;
    // Línea de Betano leída por el servidor (solo medias, como bookLines); la que pide el cliente (over) gana.
    const at = bookLines(line, { ...Object.fromEntries(Object.entries(overOf(hit) ?? {}).filter(([, v]) => isHalf(v))), ...over });
    const all = offered(publishable(line ? compared(lg.sport, base, line, lines.get(g.id)?.open, at) : marketsFor(lg.sport, tuneSoccer(base, lg.id), at)));
    // Fútbol: del total de goles, solo las líneas que Betano trae.
    const read = lg.sport === 'soccer' ? ladders(hit) : {};
    const markets = withBetano(hit, all.filter((m) => !read[m.key] || read[m.key].includes(m.selections[0].line)));
    // Ventaja del local en goles sobre la de un partido medio: el que domina saca más córners y remates (DOMINIO).
    if (statMk) markets.push(...statMk(cut, g.home.id, g.away.id, model.lh - model.la - (ratings.avgHome - ratings.avgAway)));
    // Señales del aprendizaje (lib/learn.mjs): pocos partidos en la temporada y tamaño del ajuste por bajas.
    const gpNow = Math.min(...[g.home.id, g.away.id].map((id) => ratings.teams.get(id)?.gpNow ?? 0));
    // mkt: cotizado con la línea de la casa (lo aprendido no se aplica: corrige al modelo solo, ver picksOf). pin: la
    // línea es la de Pinnacle y no la de ESPN, para poder medir cada fuente por separado en el registro.
    const fromPin = line && !lines.get(g.id)?.close ? pin.get(g.id) : null;
    // cg: cuánto se aparta el consenso de casas de Pinnacle en el local (para medir cuál predice mejor).
    const cg = fromPin?.consensus?.ml && fromPin.pin?.ml ? Math.round((fromPin.consensus.ml[0] - fromPin.pin.ml[0]) * 1e4) / 1e4 : null;
    // gap: el moneyline y el hándicap de la línea difieren en más de ML_GAP sobre el ganador (lib/book.mjs).
    // Una línea que solo trae el total no cotiza el partido: el ganador sigue siendo del modelo y no lleva mkt.
    const src = (line?.ml || line?.spread) && { mkt: 1, ...(line === bk && { bk: 1 }), ...(fromPin && { pin: 1 }), ...(cg != null && { cg }), ...(anchor(lg.sport, base, line).gap && { gap: 1 }) };
    const lineAt = !src ? null : fromPin ? fromPin.at ?? null : line === bk ? hit.g.at : now; // de cuándo es la línea (inSync)
    const con = entradas && entro({ m: base, d: deltas[g.id] || null, l: linea3(line), o: line ? linea3(lines.get(g.id)?.open) : null, h: lineAt, at: Object.keys(at).length ? at : null });
    return { gameId: g.id, x: { few: fewOf(lg.sport, gpNow), abs: Math.round(Math.min(1, Math.abs(deltas[g.id] ?? 0) / 5) * 1e4) / 1e4, ...src }, markets, ...(con && { entradas: con }), ...(lineAt != null && { lineAt }), ...(book && { betano }), ...(g.status?.state === 'post' && { fin: true }) };
  }));
  return { source: 'oddsy', accuracy: accuracyOf(lg.id), data: game ? data[0] ?? null : data };
}

// ---------- servicio: tenis (ATP y WTA de ESPN; Challenger y WTA 125 de LiveScore, en lib/challenger.mjs) ----------
// Elo de cada circuito con su historia (ATP: desde 2018 con getEloHistory; Challenger: el año de LiveScore, con el
// circuito ATP de LiveScore en la misma escala): se recalcula solo cuando cambia el historial. En la misma pasada,
// pre = P(gana a) de cada partido con el Elo de antes de jugarlo: un terminado se cotiza sin su resultado. history: los
// partidos con los que se ajusta el largo del set y se encuentra un terminado por id.
// ESPN mete los WTA 125 en su feed de WTA sin marcarlos: de la liga WTA se quitan los torneos cuyos partidos del día
// están (por nombre de las jugadoras) en el «WTA Challenger» de LiveScore. Si LiveScore falla, se dejan todos.
// El nombre sin orden (nameKeys): ESPN escribe «Zhang Shuai» y LiveScore «Shuai Zhang», y así el torneo se quedaba en las dos ligas.
export function dropWta125(day, ls) {
  const in125 = new Set(ls.flatMap((m) => [...nameKeys(m.a.name), ...nameKeys(m.b.name)]));
  const known = (name) => nameKeys(name).some((k) => in125.has(k));
  const n = new Map(); // torneo → [partidos que también están en el 125, partidos]
  for (const m of day) {
    const t = n.get(m.tournament) ?? n.set(m.tournament, [0, 0]).get(m.tournament);
    t[1]++;
    if (known(m.a.name) && known(m.b.name)) t[0]++;
  }
  return day.filter((m) => n.get(m.tournament)[0] * 2 <= n.get(m.tournament)[1]);
}
async function wtaToday(date) {
  const [day, ls] = await Promise.all([getToday(date, 'wta'), getWta125Today(date ?? null).catch(() => [])]);
  return dropWta125(day, ls);
}
// tour/circuit: el circuito en ESPN y en LiveScore; src: de cuál de los dos salen los partidos (y los ids) de la liga.
const TENNIS = {
  // El Elo ATP también ve el Challenger: quien sube llega con su rating (log-loss ATP ene–sep 2026 0.6276 → 0.6215,
  // scripts/tennis-lab.mjs unido). Si LiveScore falla o tarda más de 3 s, el snapshot.
  atp: { src: 'espn', tour: 'atp', circuit: 'men', today: getToday, history: getHistory,
    long: async () => finished(uniqueById(mergedHistory(await getEloHistory(), await challengerForAtp()))) },
  wta: { src: 'espn', tour: 'wta', circuit: 'women', today: wtaToday, history: () => getHistory(24, new Date(), 'wta'), long: () => getEloHistory('wta') },
  challenger: { src: 'livescore', tour: 'atp', circuit: 'men', today: getChallengerToday, history: getChallengerHistory, long: getChallengerHistory,
    seed: (long) => rankSeed('men', debutantes(long)) }, // arranque por ranking (lib/challenger.mjs: SEED)
  // El WTA 125 se cotiza con el Elo de la WTA (ESPN desde 2018, que ya trae casi todos los 125) más los 125 que solo tiene
  // LiveScore: log-loss may–ago 2026 0.6549 → 0.6254 (scripts/tennis-lab.mjs --identidad). Las jugadoras se buscan por nombre.
  wta125: { src: 'livescore', tour: 'wta', circuit: 'women', today: getWta125Today, history: getWta125History, rid: espnIdOf,
    long: async () => finished(uniqueById(mergedHistory(await getEloHistory('wta'), await getWta125History(), { level: 'wta125', dedupe: true }))) },
};
export const tennisSource = (league) => TENNIS[league]?.src ?? 'espn';
// Resultados de un día de la liga (para calificar picks): todos los partidos de la fuente, sin el filtro de wtaToday.
export const tennisDay = (league, date) => (league === 'wta' ? getToday(date, 'wta') : TENNIS[league].today(date));
const elos = new Map(); // liga -> { key, history, ratings, pre, preN, preP }
// El favorito que viene más parado que su rival (ln(1 + días sin jugar) mayor en más de 1: casi el triple de días) rinde menos
// de lo que dice el Elo del Challenger, que no ve la actividad: de mayo a diciembre de 2026 dijo 65,4 % y acertó 54,3 % (328
// partidos); cuando el favorito venía jugando, 72,6 % y 73,3 %. Mientras la actividad no pase su examen (scripts/tenis-examen.json),
// sin cuota de Betano no se recomienda. → 'a' | 'b' (cuál es) o null. Solo en ligas sin `act`: en las otras ya va en la p.
const PARADO = { ligas: new Set(['challenger']), brecha: 1 };
function favoritoParado(league, elo, a, b, p, t) {
  if (!PARADO.ligas.has(league) || !Number.isFinite(t)) return null;
  const d = actividad(ratingOf(elo, a), t)[0] - actividad(ratingOf(elo, b), t)[0];
  return p > 0.5 && d > PARADO.brecha ? 'a' : p < 0.5 && -d > PARADO.brecha ? 'b' : null;
}
async function tennisElo(league) {
  const t = TENNIS[league];
  const [history, long] = await Promise.all([t.history(), t.long()]);
  const key = `${long.length}:${long.at(-1)?.id}`;
  if (elos.get(league)?.key !== key) {
    // preN: partidos en la historia del que tiene menos, antes de este (con los de hoy, el relleno sabría el futuro).
    const ratings = nuevoElo(league, { seed: t.seed?.(long) }), pre = new Map(), preN = new Map(), preP = new Map();
    const nOf = (id) => ratings.get(id)?.n ?? 0;
    for (const m of long) {
      const p = matchProb(ratings, m.a.id, m.b.id, m.surface, Date.parse(m.date)), n = Math.min(nOf(m.a.id), nOf(m.b.id));
      pre.set(m.id, p), preN.set(m.id, n), preP.set(m.id, favoritoParado(league, ratings, m.a.id, m.b.id, p, Date.parse(m.date)));
      if (m.ls) pre.set(m.ls, m.lsSwap ? 1 - p : p), preN.set(m.ls, n); // el mismo partido con su id de LiveScore (mergedHistory, dedupe)
      eloStep(ratings, m);
    }
    // rid: el id del rating de un jugador del día (el de LiveScore para quien llega del Challenger; solo en ligas de ESPN).
    elos.set(league, { key, history, ratings, pre, preN, preP, rid: t.rid ? t.rid(long) : t.src === 'espn' ? ratingIdOf(long, ratings) : (p) => p.id,
      deLs: () => (t.rid || t.src === 'espn' ? espnIdOf(long) : (p) => p.id) });
  }
  return elos.get(league);
}
export const atpElo = () => tennisElo('atp');
// El Elo de una liga con sus jugadores buscados desde LiveScore (el cuadro: lib/tennis-cuadro.mjs): { ratings, rid(jugador) }.
export const eloDe = async (league) => { const { ratings, deLs } = await tennisElo(league); return { ratings, rid: deLs() }; };
export const tourElo = (tour) => tennisElo(tour === 'wta' ? 'wta' : 'atp'); // ranking y ficha de jugador (server.mjs)

// Largo del set (setLengthFrom, unas décimas de segundo) una vez por día y solo al cotizar: el ranking y la ficha del jugador no lo usan.
const setLens = new Map(); // liga -> { day, fit }
function setLength(league, history) {
  const day = new Date().toISOString().slice(0, 10);
  if (setLens.get(league)?.day !== day) setLens.set(league, { day, fit: setLengthFrom(history) });
  return setLens.get(league).fit;
}

// Lo que decora cada lado de un partido: ranking y foto (ESPN, top 150 del circuito; las ligas de LiveScore, sin) y las
// fuentes de sus últimos partidos. Nada de esto tumba la lista: si ESPN falla, salen sin ranking y con el snapshot.
// Últimos partidos: ESPN cubre el circuito grande y los Grand Slam, LiveScore además el Challenger o el WTA 125. La liga
// de ESPN busca primero por id en ESPN y completa por nombre con LiveScore (el que bajó a un Challenger); la de LiveScore
// ya tiene todos los niveles en su fuente.
async function tennisDeco(league) {
  const t = TENNIS[league];
  const espn = t.src === 'espn';
  const [rows, own, ls] = await Promise.all([
    espn ? getRankings(t.tour).catch(() => []) : [],
    espn ? getForm(t.tour).catch(() => getForm(t.tour, { offline: true })) : null,
    getCircuitForm(t.circuit).catch(() => getCircuitForm(t.circuit, { offline: true })),
  ]);
  return {
    ranks: new Map(rows.map((r) => [r.player.id, r.rank])),
    photos: new Map(rows.filter((r) => r.player.photo).map((r) => [r.player.id, r.player.photo])),
    sources: espn ? [{ ...own, by: 'id' }, { ...ls, by: 'name' }] : [{ ...ls, by: 'id' }],
  };
}
const isoDay = (d) => (d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : undefined); // YYYYMMDD → YYYY-MM-DD
const setTxt = (s) => `${s[0]}-${s[1]}${s.length > 2 ? `(${Math.min(s[2], s[3])})` : ''}`;

// Match → forma de Game para reusar la lista de partidos: home = a, away = b, logo = bandera, record = rank, score = sets.
// photo: la foto del jugador si ESPN la da (si no, null y la interfaz la busca por nombre en /api/photo). last5: sus
// últimos partidos antes de este, del más reciente al más viejo (contrato en lib/tennis.mjs:formRow).
export function tennisGame(m, ranks = new Map(), league = 'atp', { photos = new Map(), sources = [] } = {}) {
  const before = Date.parse(m.date) || Infinity;
  const side = (p, i) => ({
    id: p.id,
    abbr: p.short,
    name: p.name,
    logo: p.flag ?? null,
    photo: p.photo ?? photos.get(p.id) ?? null,
    record: ranks.has(p.id) ? `#${ranks.get(p.id)}` : null,
    score: m.state === 'pre' ? null : m.sets.filter((s) => setDone(s, { short: shortSets(m) }) && s[i] > s[1 - i]).length,
    color: null,
    last5: lastMatches(p, sources, { before }),
  });
  const score = m.sets.map(setTxt).join(' ');
  return {
    id: m.id,
    league,
    start: m.date,
    status: { state: m.state ?? 'pre', detail: score ? `${score}${m.retired ? ' (ret.)' : ''}` : null },
    home: side(m.a, 0),
    away: side(m.b, 1),
    tournament: m.tournament,
    round: m.round,
    surface: m.surface,
    bestOf: m.bestOf,
    ...(m.horaPorConfirmar && { horaPorConfirmar: true }),
  };
}

export async function getTennisGames(league, date) {
  const [day, deco] = await Promise.all([TENNIS[league].today(isoDay(date)), tennisDeco(league)]);
  return day.map((m) => tennisGame(m, deco.ranks, league, deco));
}

// matchDistFrom cuesta unos milisegundos por partido (bisección de 20 pasos sobre tres nodos): memo por p y formato.
const dists = new Map();
function tennisDist(p, bestOf, slam, league, centro) { // centro: el de estos dos jugadores (centroDe), si lo hay
  const forma = shapeOf(league, bestOf), c = centro ?? forma.c, key = `${p}|${bestOf}|${slam}|${league}|${c}`;
  if (!dists.has(key)) {
    if (dists.size > 2000) dists.clear();
    dists.set(key, matchDistFrom(p, bestOf, { slam, ...forma, c })); // centro y forma del día de la liga
  }
  return dists.get(key);
}

// marketsFor('tennis') nombra a los jugadores A y B: se cambian por sus nombres cortos.
function named(markets, a, b) {
  const n = { A: a.short ?? a.name ?? 'A', B: b.short ?? b.name ?? 'B' };
  const sub = (s) => s.replace(/\b[AB]\b/g, (k) => n[k]);
  return markets.map((m) => ({
    ...m,
    label: m.key === 'sets' ? `${m.label} (${n.A} primero)` : sub(m.label),
    selections: m.selections.map((s) => ({ ...s, name: sub(s.name) })),
  }));
}

// Mercados que el modelo sabe cotizar pero Betano.co no ofrece (ninguno de 12 partidos de tenis, 2026-11-16): no se publican.
const NOT_AT_BETANO = new Set(['ou_sets', 'ou_set1']);

// Con game: ese partido (del día pedido o, si no está, del historial). Sin game: todos los del día (YYYYMMDD; hoy en Bogotá).
async function tennisMarkets(league, game, date, book = null, now = Date.now(), entradas = false) {
  const [day, { history, ratings, pre, preN, preP, rid }, deco] = await Promise.all([TENNIS[league].today(isoDay(date)), tennisElo(league), tennisDeco(league)]);
  const found = game && (day.find((m) => m.id === game) ?? history.find((m) => m.id === game));
  if (game && !found) throw httpError(404, 'Partido no encontrado');
  const data = (game ? [found] : day).map((m) => {
    // slope: la pendiente móvil de la liga (lib/tennis-slope.mjs, la refresca el trabajo semanal); 1 o sin ella, la p del Elo.
    const solo = Math.round(calibrate(pre.get(m.id) ?? matchProb(ratings, rid(m.a), rid(m.b), m.surface, Date.parse(m.date)), accuracyOf(league)?.slope) * 1e4) / 1e4;
    const tg = tennisGame(m, deco.ranks, league, deco), anc = anclaTenis(book, tg, solo, now), p = anc?.p ?? solo;
    // Sin una probabilidad de verdad no hay mercados (un NaN tumbaría la liga o saldría como casi un hecho).
    if (!(p > 0 && p < 1)) return { gameId: m.id, game: tg, x: { few: 1, abs: 0 }, markets: [] };
    const parado = anc ? null : pre.has(m.id) ? preP.get(m.id) : favoritoParado(league, ratings, rid(m.a), rid(m.b), p, Date.parse(m.date));
    const largo = setLength(league, history), centro = centroDe(league, largo, m), dist = { ...tennisDist(p, m.bestOf, m.slam, league, centro), set1: firstSetGames(largo, m, p) };
    const short = shortSets(m); // Next Gen: sets a 4 y a 5 sets; la cadena de games no aplica, solo el ganador
    const { hit, betano } = betanoOf(book, tg, now);
    const markets = withBetano(hit, publishable(marketsFor('tennis', { kind: 'tennis', dist }, { games: halves(hit?.g.gou ?? hit?.g.ou), hcp: halves((hit?.g.gh ?? []).map((r) => [hit.flip ? -r[0] : r[0]])), lineBy: LINE_BY_LEAGUE[league], hcpSlope: HCP_SLOPE[league] })).filter((k) => !NOT_AT_BETANO.has(k.key) && (!short || k.key === 'ml')));
    const n = preN.get(m.id) ?? Math.min(ratings.get(rid(m.a))?.n ?? 0, ratings.get(rid(m.b))?.n ?? 0);
    // Con ancla: mkt, como con la línea de ESPN (lo aprendido no se aplica), y bk: la línea es la de Betano. pModel, solo en el
    // ganador: lo que decía el Elo. Sin lineAt: contra la misma casa que da la p no hay «errores de cuota» que señalar.
    if (anc) for (const k of markets) if (k.key === 'ml') k.selections = k.selections.map((s, i) => ({ ...s, pModel: i ? Math.round((1 - solo) * 1e4) / 1e4 : solo }));
    return { gameId: m.id, game: tg, x: { few: fewOf('tennis', n), abs: 0, ...(anc && { mkt: 1, bk: 1 }), ...(parado && { parado }) }, markets: named(markets, m.a, m.b), ...(entradas && { entradas: entro({ t: { p, bo: m.bestOf, slam: m.slam || null, c: centro, s1: dist.set1 }, elo: solo === p ? null : solo }) }), ...(book && { betano }) };
  });
  return { source: 'oddsy', accuracy: accuracyOf(league), data: game ? data[0] : data };
}

// ---------- servicio: tenis de mesa (lib/ligapro.mjs) ----------
// Todo sale del precio de las casas sin su ganancia: quién gana y, con la misma probabilidad en cada set, cómo termina. Un partido
// sin precio va sin mercados. mkt: la p es la del mercado (lo aprendido no se aplica) y no hay modelo propio con qué compararla.
export function mesaDe(p) {
  const s = setsDe(p), suma = (f) => Object.entries(s).reduce((t, [k, x]) => t + (f(+k[0], +k[2]) ? x : 0), 0);
  return publishable([
    market('ml', 'Ganador', [sel('Local', p), sel('Visitante', 1 - p)]),
    market('sets', 'Resultado exacto en sets', Object.entries(s).map(([k, x]) => sel(k, x))),
    ...[3.5, 4.5].map((t) => { const mas = suma((a, b) => a + b > t); return market('ou_sets', `Total de sets ${t}`, [sel('Más', mas, t), sel('Menos', 1 - mas, t)]); }),
    ...[['Local', (a) => a > 0], ['Visitante', (a, b) => b > 0]].map(([n, f]) => { const x = suma(f); return market('win_set', `${n} gana al menos un set`, [sel('Sí', x), sel('No', 1 - x)]); }),
  ]);
}
async function mesaMarkets(league, game, date, now) {
  const juegos = game ? [await getEvent(league, game)] : await getGames(league, date), precios = juegos.length ? await ligapro.precios(now) : {};
  const data = juegos.map((g) => { const x = precios[g.id]; return { gameId: g.id, game: g, x: { few: 0, abs: 0, ...(x?.p && { mkt: 1, bk: 1, casas: x.n }) }, markets: x?.p ? mesaDe(x.p) : [], ...(g.status.state === 'post' && { fin: true }) }; });
  return { source: 'oddsy', accuracy: null, data: game ? data[0] : data };
}

// ---------- mejores apuestas ----------
// Por partido, una selección por mercado (la más probable) con p ≥ min: la escalera del resultado (directa, sin empate,
// doble oportunidad), hándicap, la línea principal de cada total con varias líneas (la más pareja) y ambos marcan. Los
// totales extremos (Menos de 5.5 goles al 97%) no se apuestan y quedan fuera. Cada una con la cuota mínima a la que vale
// la pena (justa más 5% de colchón por el error del modelo) y cuánto se cumplió ese mercado en ese tramo de p en el
// backtest.
const PICKABLE = new Set(['1x2', 'dnb', 'dc', 'ml', 'spread', 'rl', 'games_hcp', 'first_set', 'btts', 'ou', 'ou_home', 'ou_away', 'ou_sets', 'ou_games', 'ou_set1']);
const MAIN_LINE = new Set(['ou', 'ou_home', 'ou_away', 'ou_sets', 'ou_set1', 'ou_games']); // totales con varias líneas: solo se apuesta la más pareja
export const minOdds = (p) => Math.ceil(Math.round(10500 / p) / 100) / 100;
// Cuota más baja que se publica (pedido 2026-11-20): la que leyó Betano o, sin lectura, la del modelo (oddsy). Si la
// selección más probable de un mercado paga menos, ese mercado no sale: no se cambia por la contraria.
export const MIN_ODDS = 1.25;
const recordOf = (bins, p, minN = 20) => bins?.find((b) => b.from === Math.min(90, Math.floor(p * 10) * 10) && b.n >= minN) ?? null;
// Ambos marcan solo sale como pick con la línea de la casa: con el modelo solo prometió 57 % y cumplió 49 % en 452 picks
// del registro (Wilson 44–54 %), por debajo en las cinco ligas (docs/auditoria-modelos-2026-12-05.md). Con línea, 55 % de 57 %.
// Los goles de un solo equipo, igual: con la línea (Premier, LaLiga y Colombia, 2025 y 2026) el local dijo 61.5 % y cumplió
// 64.3 % (920 jugadas) y el visitante 62.1 y 64.9 % (970).
const NEEDS_LINE = new Set(['btts', 'ou_home', 'ou_away']);
// Con la línea de la casa, bajo LINE_MIN la selección es una moneda al aire: la p es la del mercado y a cuota 1.90 un 51 %
// pierde plata. En básquet esos picks prometieron 51 % y cumplieron 44 % (373, registro de diciembre de 2026). No sale
// como pick. Antes entraba si Betano la pagaba a la cuota mínima o más: selección adversa (nuestra p es la del mercado,
// así que solo entraban los partidos donde Betano discrepaba; bajo 60 % esos picks dijeron 56.1 % y cumplieron 42.6 %,
// 61 del registro). Esa cuota sigue saliendo aparte, en valueOf ("errores de cuota"), sin contar como pick.
export const LINE_MIN = 0.55;
// La doble oportunidad cubre dos de tres resultados: su moneda al aire es 2/3, no 1/2. Con el mismo 10 % del camino hasta la
// certeza, el piso es 0,70 (con 0,55 nunca filtraba nada).
export const LINE_MIN_DC = 2 / 3 + (LINE_MIN - 0.5) * 2 / 3;
const worthIt = (pick, x) => !x.mkt || pick.p >= (pick.market === 'dc' ? LINE_MIN_DC : LINE_MIN) - 1e-9;
// Cuota contra la que se mide MIN_ODDS. Con línea, la nuestra: con la de Betano, cerca del corte (p ~0.76–0.80) solo
// pasaban los partidos donde Betano paga más de lo que implica la línea, otra vez por desacuerdo.
const cutOdds = (s, x) => (x.mkt ? s.oddsy : s.betano ?? s.oddsy);
const evenness = (m) => Math.abs(m.selections[0].p - 0.5);
// publishable quita las de doble oportunidad sobre MAX_P y corre las posiciones: ahí la posición sale del nombre.
const DC = ['Local o empate', 'Local o visitante', 'Empate o visitante'];
// Pick del partido: la apuesta de mayor probabilidad de cada partido, la que cuenta en el registro (lib/picklog.mjs). Todo
// partido con alguna apuesta visible (p ≥ 0.5, el corte de la vista) tiene la suya: antes pedía 0.70 y los partidos parejos
// quedaban sin pick y fuera del "acierto de ayer".
export const FEATURED_MIN = 0.5;

// Las p de un mercado con lo aprendido, en el orden de sus selecciones. El ajuste va selección por selección: con tres o más
// salidas que se excluyen (1X2, marcador en sets) se vuelve a repartir para que sumen lo de antes. La usan los picks y las
// pantallas (lib/app2/cartelera.mjs), así dicen el mismo número.
// Euroliga y EuroCup (src): lo aprendido y el acierto del registro salen de la NBA y la WNBA, con otras constantes; no
// se les aplican hasta que el registro tenga los suyos.
export function ajustadas(sport, m, { model = null, league = null, x = {} } = {}) {
  if (leagueById(league)?.src) model = null;
  // Con línea (x.mkt) va el ajuste aparte de lib/learn.mjs (applyLine), hoy apagado: devuelve la misma p.
  const ps = m.selections.map((s, i) => {
    const q = { sport, league, market: m.key, side: m.key === 'dc' ? DC.indexOf(s.name) : i, p: s.p, x };
    return x.mkt ? applyLine(model, { ...q, pModel: s.pModel }) : applyModel(model, q);
  });
  const antes = m.selections.reduce((t, s) => t + s.p, 0), suma = ps.reduce((t, p) => t + p, 0);
  return ps.length < 3 || m.key === 'dc' || !(suma > 0) || Math.abs(suma - antes) < 1e-9 ? ps : ps.map((p) => Math.min(MAX_P, Math.round((p * antes / suma) * 1e4) / 1e4));
}

// raw = p del modelo; p = la que se muestra, con lo aprendido (lib/learn.mjs; sin modelo, la misma). El corte de min es
// sobre raw: el registro guarda también los que el ajuste dejó bajo el 50 % y la vista no los muestra.
function pickOf(sport, m, s, { model = null, league = null, x = {} } = {}) {
  const side = m.key === 'dc' ? DC.indexOf(s.name) : m.selections.indexOf(s);
  if (leagueById(league)?.src) model = null;
  const p = ajustadas(sport, m, { model, league, x })[m.selections.indexOf(s)];
  // Ventaja contra Betano con la p que se muestra, no la cruda de la selección. value: Betano paga más que lo justo.
  const e = s.betano == null ? null : edge(p, s.betano);
  // Acierto histórico: el del registro de picks (model.bins, lo que de verdad pasó con los picks publicados a esa p), si
  // el tramo ya junta LEARN.minBin; si no, el del backtest.
  // El del backtest es del modelo solo: no vale para un pick anclado a la línea de la casa (x.mkt), que lleva otra p. La
  // doble oportunidad tiene sus tramos por selección (dc_0, dc_1, dc_2).
  const record = leagueById(league)?.src ? null : recordOf(model?.bins?.[sport]?.[m.key], p, LEARN.minBin)
    ?? (x.mkt ? null : recordOf((ACCURACY._bins?.[league] ?? ACCURACY._bins?.[sport])?.[m.key === 'dc' ? `dc_${side}` : m.key], s.p));
  return { market: m.key, label: m.label, name: s.name, line: s.line ?? null, side,
    raw: s.p, p, fair: p === s.p ? s.fair : price(p).fair,
    // La cuota mínima sale de la p más baja entre la publicada y la de potencias (pPow): con la proporcional el 5 % de
    // colchón no cubría el margen del no favorito (1.25/6.5/11: mínima 12.07 contra una justa de 12.98).
    minOdds: minOdds(Math.min(p, s.pPow ?? p)), record,
    ...(s.pModel != null && { pModel: s.pModel }), ...(s.pOpen != null && { pOpen: s.pOpen }),
    ...(e != null && { betano: s.betano, edge: e, value: e > 0 }), ...(e > (x.mkt ? SUSPECT_EDGE_LINE : SUSPECT_EDGE) && { suspect: true }) };
}

// x.parado (tennisMarkets): el lado del favorito que viene parado; sus jugadas no se recomiendan. todas: también esas (el
// registro las guarda sin destacar, para medir si la regla sirve).
const DEL_FAVORITO = new Set(['ml', 'first_set', 'games_hcp']);
const deParado = (m, s, x) => Boolean(x.parado) && DEL_FAVORITO.has(m.key) && m.selections.indexOf(s) === (x.parado === 'a' ? 0 : 1);
export function picksOf(sport, markets, { min = 0.5, model = null, league = null, x = {}, todas = false } = {}) {
  const main = new Map(); // la más pareja de cada total con varias líneas; en empate, la primera
  for (const m of markets) if (MAIN_LINE.has(m.key) && !(main.has(m.key) && evenness(main.get(m.key)) <= evenness(m))) main.set(m.key, m);
  // Con un ajuste aprendido en uso, el lado del pick es el más probable después del ajuste, no antes: en el registro,
  // 136 picks de Más games que el ajuste dejó en 36 % se escondieron y el Menos de esos partidos se cumplió 71 %.
  const learned = x.mkt ? lineInUse(model, sport) : inUse(model, sport);
  return markets.filter((m) => PICKABLE.has(m.key) && (!MAIN_LINE.has(m.key) || main.get(m.key) === m) && (!NEEDS_LINE.has(m.key) || x.mkt))
    .map((m) => (learned ? m.selections : [m.selections.reduce((a, b) => (b.p > a.p ? b : a))])
      .map((s) => [s, pickOf(sport, m, s, { model, league, x })]).reduce((a, b) => (b[1].p > a[1].p ? b : a)))
    .filter(([s, pick]) => Math.max(pick.raw, pick.p) >= min && cutOdds(s, x) >= MIN_ODDS && worthIt(pick, x))
    .flatMap(([s, pick]) => { const quieto = markets.some((m) => m.selections.includes(s) && deParado(m, s, x)); return !quieto ? [pick] : todas ? [{ ...pick, parado: true }] : []; })
    .sort((a, b) => b.p - a.p);
}

// Errores de cuota: toda selección de esos mercados (no solo la más probable, y en cada línea que Betano ofrece) que
// Betano paga a la cuota mínima o más, desde MIN_ODDS. Sin las sospechosas. De mayor a menor ventaja.
// Solo en partidos cotizados con la línea del mercado (x.mkt): contra el modelo solo, la diferencia es casi siempre error
// nuestro (2026-11-20, Challenger: 40 de 136 cuotas de Betano salían "con ventaja", casi todas Más games).
// shortcut: no mira hándicap asiático (sin calificación de pick); sumarlo a PICKABLE si se pide.
// opts.stale: la línea y la lectura de Betano no son de la misma hora (inSync); ahí no se marca nada.
export const valueOf = (sport, markets, opts = {}) => (!opts.x?.mkt || opts.stale ? [] : markets.filter((m) => PICKABLE.has(m.key))
  .flatMap((m) => m.selections.filter((s) => s.betano >= MIN_ODDS).map((s) => pickOf(sport, m, s, opts)))
  .filter((p) => !p.suspect && p.betano >= p.minOdds)
  .sort((a, b) => b.edge - a.edge));

// model: el que aprendió el registro (currentModel en server.mjs); sin él, la p del modelo base (tests, relleno).
export async function getPicks(league, { date = null, model = null, book = null, now = Date.now() } = {}) {
  const r = await getMarkets(league, { date, book, now, entradas: true });
  const { sport } = leagueById(league);
  return { ...r, data: r.data.map((g) => {
    const picks = picksOf(sport, g.markets, { model, league, x: g.x, todas: true });
    // El más probable que no huela a mal emparejamiento (suspect). Uno que Betano paga menos de lo justo sí puede ser
    // el destacado: es la predicción del partido, y la vista lo marca "sin valor" (con el margen de la casa casi
    // todos lo son; excluirlos dejaría casi todos los partidos sin pick).
    const i = picks.findIndex((p) => !p.suspect && !p.parado);
    if (picks[i]?.p >= FEATURED_MIN) picks[i] = { ...picks[i], featured: true };
    // x.v: la versión del modelo base que hizo el pick (lib/learn.mjs, MODEL_V); la 1 no se escribe.
    const x = versionOf(sport) > 1 ? { ...g.x, v: versionOf(sport) } : g.x;
    // fin: el partido terminó y esto es un recálculo sin la línea, no lo que se dijo (conLoDicho en lib/picklog.mjs).
    return { gameId: g.gameId, x, picks, entradas: g.entradas, ...((g.fin ?? g.game?.status?.state === 'post') && { fin: true }), ...(book && { betano: g.betano, value: valueOf(sport, g.markets, { model, league, x: g.x, stale: !inSync(g.lineAt, g.betano?.at, now) }) }) };
  }) };
}

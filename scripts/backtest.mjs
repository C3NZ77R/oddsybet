// Backtest del modelo en la última temporada completa de cada liga: Brier y log-loss de la p del ganador (fútbol:
// 1X2 de 3 resultados) contra la referencia de las frecuencias de la temporada anterior. La temporada se parte por
// fecha: en la primera mitad se calibra el modelo normal (k, σ y σ_T) y en la segunda se mide; n, brier, logloss y
// baseline son de esa segunda mitad y calibration trae la primera. Escribe docs/accuracy.json mezclando con lo que ya
// tenía. Uso: node --env-file-if-exists=.env scripts/backtest.mjs [liga…] (sin ligas: todas menos las universitarias;
// el k, σ y σ_T que imprime valen para copiar a lib/ratings.mjs solo si corrieron todas las ligas del deporte).
// Cada JSON de ESPN que responde bien queda en .cache/espn/: una corrida cortada reanuda sin volver a pedirlo
// (temporadas ya jugadas; borrar la carpeta para refrescar la vigente).
// atp: sin red; los partidos salen de data/atp-elo.json (desde 2018) y data/atp-history.json (24 meses).
// publish: la mejora de Brier contra la referencia, pareada partido a partido, tiene que pasar de 2 errores estándar
// (gate); cada entrada guarda se (el de esa diferencia) y at (el día de la corrida).
// _bins: una fila por partido y mercado (binRows); las cuentas de cada liga quedan en docs/accuracy-bins.json y el
// deporte es la suma de sus ligas, así que correr un subconjunto no pisa lo de las demás.
// euroliga y eurocup: de la API de la Euroleague (una petición por temporada), con sus constantes de lib/ratings.mjs
// (ajustadas en 2024-25: no se recalibran aquí) y bins aparte (_bins.euroleague).
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEAGUES, leagueById } from '../public/leagues.js';
import { normResults, seasonOf } from '../lib/euroleague.mjs';
import { getPastSeason, thinSeason, uniqueById } from '../lib/espn.mjs';
import { ratingsFromResults, expected, SPORT_MODEL, SIGMA, SIGMA_T, MU_SHRINK } from '../lib/ratings.mjs';
import { poolRatings } from '../lib/pool.mjs';
import { puntoDePartida } from '../lib/soccer-prior.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { tuneSoccer } from '../lib/soccer-tune.mjs';
import { finished, matchProb, eloStep, eloSnapshot, nuevoElo, resurface } from '../lib/tennis.mjs';
import { challengerSnapshot, calibrate, mergedHistory, circuitElo } from '../lib/challenger.mjs';
import { bestSlope, rollingSlope, walkSlope } from '../lib/tennis-slope.mjs';

export const LAG = 6 * 3_600_000;
const DAY = 86_400_000;
export const SIGMAS = Array.from({ length: 33 }, (_, i) => 8 + i / 2);
const EPS = 1e-12; // log(0) sería Infinity, que JSON guarda como null
const OUT = new URL('../docs/accuracy.json', import.meta.url);
const BINS = new URL('../docs/accuracy-bins.json', import.meta.url);
const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url));

// fetch educado con ESPN: caché en disco, a lo sumo inFlight peticiones a la vez con una pausa entre ellas y, ante
// 403/429, espera exponencial hasta tries intentos. Si se agotan queda bloqueado (blocked = status) y lo que no esté en
// disco falla sin pedir más. El signal de quien llama se ignora: su timeout correría mientras espera turno.
export function politeFetch(inner, { dir, inFlight = 2, delayMs = 300, tries = 4, backoffMs = 5_000, timeoutMs = 8_000,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let active = 0;
  let tmp = 0;
  const queue = [];
  const take = () => (active < inFlight ? (active++, Promise.resolve()) : new Promise((r) => queue.push(r)));
  const give = () => (queue.length ? queue.shift()() : active--);
  const json = (text) => new Response(text, { headers: { 'content-type': 'application/json' } });
  const self = async (url, init = {}) => {
    const file = join(dir, `${createHash('sha256').update(String(url)).digest('hex')}.json`);
    const hit = await readFile(file, 'utf8').catch((err) => {
      if (err.code !== 'ENOENT') throw err;
      return null;
    });
    if (hit !== null) return json(hit);
    if (self.blocked) return new Response('{}', { status: self.blocked });
    await take();
    try {
      for (let k = 1; ; k++) {
        if (self.blocked) return new Response('{}', { status: self.blocked }); // otro en vuelo o en cola agotó los intentos
        const res = await inner(url, { headers: init.headers, signal: AbortSignal.timeout(timeoutMs) });
        if (res.ok) {
          const text = await res.text();
          try {
            JSON.parse(text);
          } catch {
            return json(text); // no es JSON: fetchJson lo rechaza y no se guarda
          }
          const part = `${file}.${process.pid}.${++tmp}.tmp`; // escribir y renombrar: un corte no deja JSON a medias
          await writeFile(part, text);
          await rename(part, file);
          return json(text);
        }
        if (res.status !== 403 && res.status !== 429) return res;
        if (k === tries) {
          self.blocked = res.status;
          return res;
        }
        await res.body?.cancel(); // libera la conexión antes de esperar
        await sleep(backoffMs * 2 ** (k - 1));
      }
    } finally {
      await sleep(delayMs);
      give();
    }
  };
  self.blocked = null;
  return self;
}

// Los ratings de un partido usan lo que empezó al menos 6 h antes (ya terminó: sin fuga del resultado), con el
// corte bajado al día UTC para calcular los ratings una vez por jornada.
export const cutOf = (date) => Math.floor((Date.parse(date) - LAG) / DAY) * DAY;
const outcomeOf = (r) => (r.homeScore > r.awayScore ? 'H' : r.homeScore < r.awayScore ? 'A' : 'D');
const binary = (sport) => sport !== 'soccer'; // en los demás deportes el ganador no tiene empate: se ignoran
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);

// Igual que en vivo (getSeasonResults): la temporada evaluada hasta el corte, más la anterior (fútbol siempre; el resto
// solo mientras la vigente sea corta, thinSeason) y expected() con la sede.
// lg y extra: como ratingsFor en vivo (lib/markets.mjs), los resultados de las ligas de lg.with (una lista por liga, con
// las dos temporadas) entran al pool; asOf deja fuera lo posterior al corte. lg.id elige además los ajustes del fútbol sin
// línea (lib/soccer-tune.mjs); sin id, la base por defecto.
export function predict(sport, prev, games, { lg = { sport }, extra = [] } = {}) {
  const teams = [...new Set(games.flatMap((g) => [g.homeId, g.awayId]))];
  const out = [];
  const centers = sport === 'soccer' ? puntoDePartida(lg.id, prev.length ? prev : games) : null;
  let cut = null;
  let ratings;
  for (const g of [...games].sort((a, b) => a.date.localeCompare(b.date))) {
    const outcome = outcomeOf(g);
    if (binary(sport) && outcome === 'D') continue;
    const c = cutOf(g.date);
    if (c !== cut) {
      const done = games.filter((r) => Date.parse(r.date) < c);
      [cut, ratings] = [c, poolRatings(lg, [sport === 'soccer' || thinSeason(done, teams) ? [...prev, ...done] : done, ...extra], { asOf: c, league: lg.id, ...(centers && { centers }) })];
    }
    out.push({ id: g.id, outcome, homeScore: g.homeScore, awayScore: g.awayScore, margin: g.homeScore - g.awayScore, points: g.homeScore + g.awayScore,
      model: tuneSoccer(expected(sport, ratings, g.homeId, g.awayId, { neutral: g.neutral, league: lg.id }), lg.id) }); // league: la WNBA tiene su σ y su encogimiento
  }
  return out;
}

// ¿Ganó la selección con el marcador final? true, false o null (devolución); undefined = mercado sin liquidación directa
// (asiáticos de cuarto, marcador exacto), que queda fuera del registro de aciertos.
export function settle(key, s, { homeScore: h, awayScore: a }) {
  const m = h - a;
  const side = s.name === 'Visitante' ? -1 : 1;
  const over = (x) => (x === s.line ? null : (x > s.line) === (s.name === 'Más'));
  switch (key) {
    case '1x2': return s.name === 'Empate' ? m === 0 : side * m > 0;
    case 'ml': return side * m > 0;
    case 'dnb': return m === 0 ? null : side * m > 0;
    case 'dc': return { 'Local o empate': m >= 0, 'Local o visitante': m !== 0, 'Empate o visitante': m <= 0 }[s.name];
    case 'spread': case 'rl': return side * m + s.line === 0 ? null : side * m + s.line > 0;
    case 'ou': return over(h + a);
    case 'ou_home': case 'pts_home': return over(h);
    case 'ou_away': case 'pts_away': return over(a);
    case 'btts': return (h > 0 && a > 0) === (s.name === 'Sí');
    default: return undefined;
  }
}

// Filas del registro de aciertos de un partido: una por mercado, la selección más probable de la línea principal (la más
// pareja de las que se liquidan, como el pick de picksOf). Antes entraban los dos lados de cada mercado y las ~6 líneas
// de cada total: el n salía inflado varias veces y las filas del mismo partido no son independientes. La doble
// oportunidad va por selección (dc_0 local o empate, dc_1 local o visitante, dc_2 empate o visitante): juntas mezclaban
// tres apuestas distintas en el mismo tramo. Las devoluciones no cuentan.
const DC = ['Local o empate', 'Local o visitante', 'Empate o visitante'];
export function binRows(sport, pr) {
  const rows = [];
  const main = new Map(); // mercado -> [selección, qué tan pareja es su línea]
  for (const mk of marketsFor(sport, pr.model)) {
    if (mk.key === 'dc') {
      for (const s of mk.selections) rows.push({ key: `dc_${DC.indexOf(s.name)}`, p: s.p, won: settle('dc', s, pr) });
      continue;
    }
    const fav = mk.selections.reduce((x, y) => (y.p > x.p ? y : x));
    const won = settle(mk.key, fav, pr);
    if (won == null) continue;
    const even = Math.abs(mk.selections[0].p - 0.5);
    if (!main.has(mk.key) || even < main.get(mk.key).even) main.set(mk.key, { even, row: { key: mk.key, p: fav.p, won } });
  }
  return [...rows, ...[...main.values()].map((m) => m.row)];
}

// Cuentas crudas por mercado y tramo de 10 en 10 ({ mercado: { tramo: [n, Σp, aciertos] } }): se suman entre ligas.
export function binCounts(sport, preds) {
  const c = {};
  for (const pr of preds) for (const r of binRows(sport, pr)) {
    const b = ((c[r.key] ??= {})[Math.min(9, Math.floor(r.p * 10))] ??= [0, 0, 0]);
    b[0]++, (b[1] += r.p), (b[2] += r.won ? 1 : 0);
  }
  for (const bs of Object.values(c)) for (const b of Object.values(bs)) b[1] = r4(b[1]);
  return c;
}
export function addCounts(list) {
  const c = {};
  for (const one of list) for (const [k, bs] of Object.entries(one ?? {})) for (const [i, b] of Object.entries(bs)) {
    const t = ((c[k] ??= {})[i] ??= [0, 0, 0]);
    b.forEach((x, j) => (t[j] += x));
  }
  return c;
}
// Intervalo de Wilson del 95 % de k aciertos en n.
export function wilson(k, n, z = 1.96) {
  const ph = k / n, d = 1 + z * z / n, mid = ph + z * z / (2 * n), half = z * Math.sqrt(ph * (1 - ph) / n + z * z / (4 * n * n));
  return [Math.max(0, (mid - half) / d), Math.min(1, (mid + half) / d)];
}
// Forma publicada: cuántas veces el modelo dijo ~p (said, promedio), en qué fracción se cumplió (hit) y entre qué
// valores cabe ese acierto con ese n (lo, hi).
export const binsFrom = (counts) => Object.fromEntries(Object.entries(counts).sort(([x], [y]) => x.localeCompare(y)).map(([k, bs]) => [k, Object.entries(bs)
  .map(([i, [n, said, hit]]) => ({ from: Number(i) * 10, n, said: r4(said / n), hit: r4(hit / n), lo: r4(wilson(hit, n)[0]), hi: r4(wilson(hit, n)[1]) }))]));
export const hitBins = (sport, preds) => binsFrom(binCounts(sport, preds));

// Puerta de publicación: la mejora de Brier contra la referencia, pareada partido a partido (d = referencia − modelo),
// tiene que pasar de 2 errores estándar de su media. Antes bastaba brier < baseline: con 74 partidos una diferencia
// así sale por azar la mitad de las veces.
export function gate(model, base) {
  const n = model.length;
  if (n < 2 || base.length !== n) return { diff: NaN, se: NaN, publish: false, measured: false };
  const d = model.map((x, i) => base[i] - x);
  const diff = sum(d, (x) => x) / n;
  const se = Math.sqrt(sum(d, (x) => (x - diff) ** 2) / (n - 1) / n);
  // publish (se muestra): le gana a la referencia. measured: además pasa de 2 errores estándar; con muestras de 74 a 190
  // partidos casi ninguna liga de fútbol llega, y ocultarlas por eso quitaba LaLiga y la Premier de la vista.
  return { diff, se, publish: diff > 0, measured: diff > 2 * se };
}
const today = () => new Date().toISOString().slice(0, 10);

export const halves = (xs) => [xs.slice(0, Math.floor(xs.length / 2)), xs.slice(Math.floor(xs.length / 2))];

// p de cada resultado con los mismos mercados que ve el usuario.
function probs(sport, model) {
  const ms = marketsFor(sport, model);
  const p = (key, name) => ms.find((m) => m.key === key).selections.find((s) => s.name === name).p;
  return binary(sport) ? { H: p('ml', 'Local'), D: 0, A: p('ml', 'Visitante') } : { H: p('1x2', 'Local'), D: p('1x2', 'Empate'), A: p('1x2', 'Visitante') };
}

// Brier binario (p_local − o)² o de 3 clases (suma sobre H/D/A); log-loss = −ln p del resultado.
function metrics(sport, rows) {
  if (!rows.length) throw new Error('sin partidos terminados para medir');
  const ks = binary(sport) ? ['H'] : ['H', 'D', 'A'];
  let brier = 0;
  let logloss = 0;
  const each = []; // Brier de cada fila, para la diferencia pareada de gate
  for (const { p, outcome } of rows) {
    const b = sum(ks, (k) => (p[k] - (k === outcome)) ** 2);
    each.push(b);
    brier += b;
    logloss -= Math.log(Math.max(p[outcome], EPS));
  }
  const out = { n: rows.length, brier: brier / rows.length, logloss: logloss / rows.length };
  return Object.defineProperty(out, 'each', { value: each }); // no enumerable: no sale en JSON ni en los ...spread
}

export const score = (sport, preds) => metrics(sport, preds.map(({ model, outcome }) => ({ outcome, p: probs(sport, model) })));

// Referencia: siempre las frecuencias de la temporada anterior (binario: tasa de victorias local sin empates).
export function baseline(sport, prev, preds) {
  const os = prev.map(outcomeOf).filter((o) => !binary(sport) || o !== 'D');
  if (!os.length) throw new Error('sin temporada anterior para la referencia');
  const f = Object.fromEntries(['H', 'D', 'A'].map((k) => [k, os.filter((o) => o === k).length / os.length]));
  const m = metrics(sport, preds.map(({ outcome }) => ({ outcome, p: f })));
  return Object.defineProperty({ brier: m.brier, logloss: m.logloss }, 'each', { value: m.each });
}

// Euroliga y EuroCup como en vivo (getSeasonResults de lib/euroleague.mjs): siempre la temporada anterior más la evaluada
// hasta el corte, y expected() con las constantes de la liga.
export function predictEuro(league, prev, games) {
  const out = [];
  let cut = null;
  let ratings;
  for (const g of [...games].sort((a, b) => a.date.localeCompare(b.date))) {
    if (g.homeScore === g.awayScore) continue;
    const c = cutOf(g.date);
    if (c !== cut) [cut, ratings] = [c, ratingsFromResults([...prev, ...games.filter((r) => Date.parse(r.date) < c)], { sport: 'basketball', asOf: c })];
    out.push({ id: g.id, outcome: outcomeOf(g), homeScore: g.homeScore, awayScore: g.awayScore, margin: g.homeScore - g.awayScore, points: g.homeScore + g.awayScore,
      model: expected('basketball', ratings, g.homeId, g.awayId, { neutral: g.neutral, league }) });
  }
  return out;
}
const EURO = 'https://api-live.euroleague.net/v2/competitions';
async function euroSeason(lg, year) {
  const res = await fetch(`${EURO}/${lg.code}/seasons/${lg.code}${year}/games?limit=1000`);
  if (!res.ok) throw new Error(`la Euroleague respondió ${res.status} en ${lg.code}${year}`);
  const rows = normResults((await res.json())?.data);
  if (!rows.length) throw new Error(`sin partidos en ${lg.code}${year}`);
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

// Modelo normal con la calibración aplicada; kRel es relativo al MU_SHRINK con el que se predijo.
export const adjust = (preds, { kRel, sigma, sigmaT }) => preds.map((p) => ({ ...p, model: { ...p.model, mu: p.model.mu * kRel, sigma, sigmaT } }));

// Calibración del modelo normal sobre los partidos de calibración de todas las ligas del deporte (las constantes son
// por deporte). k: mínimos cuadrados del margen sobre mu sin intercepto (mu ya trae la localía); k < 1 = mu
// sobreconfiado. σ: el de menor log-loss de la grilla con k aplicado; debe quedar cerca de residualSd, el desvío
// real de margen − k·mu. σ_T: desvío real de los totales.
export function fitNormal(sport, preds) {
  const den = sum(preds, (p) => p.model.mu ** 2);
  const kRel = den > 0 ? sum(preds, (p) => p.margin * p.model.mu) / den : 1;
  const rms = (f) => Math.sqrt(sum(preds, (p) => f(p) ** 2) / preds.length);
  const sigmaT = rms((p) => p.points - p.model.total);
  const loss = SIGMAS.map((sigma) => score(sport, adjust(preds, { kRel, sigma, sigmaT })).logloss);
  const sigma = SIGMAS[loss.indexOf(Math.min(...loss))]; // empate = el menor
  return { k: MU_SHRINK[sport] * kRel, kRel, sigma, residualSd: rms((p) => p.margin - kRel * p.model.mu), sigmaT };
}

// ---------- atp ----------
const ATP_SEASON = 2026;
const ATP = new URL('../data/atp-history.json', import.meta.url);

export { eloStep }; // el test comprueba que la pasada incremental deja lo mismo que eloFrom

// Una pasada cronológica: cada partido de la temporada se predice con el Elo de ese momento y después lo actualiza.
// El Elo de un jugador solo cambia con sus partidos, así que no hay fuga. Los retiros no se miden (eloFrom los ignora).
// season: el año o un filtro de partidos (Challenger: los de su circuito tras la quema del Elo).
const yearIs = (season) => (typeof season === 'function' ? season : (m) => new Date(m.date).getUTCFullYear() === season);
export function predictAtp(matches, season, elo = new Map()) {
  const inTest = yearIs(season);
  const out = [];
  for (const m of finished(matches)) {
    if (!m.retired && inTest(m)) {
      out.push({ id: m.id, a: m.a.id, b: m.b.id, outcome: m.winner === 'a' ? 'H' : 'A', p: matchProb(elo, m.a.id, m.b.id, m.surface, Date.parse(m.date)), t: Date.parse(m.date) });
    }
    eloStep(elo, m);
  }
  return out;
}

// p = P(gana A), igual al ml de marketsFor('tennis'): serveFromMatchProb la reproduce en matchDist.
export const scoreAtp = (preds) => metrics('tennis', preds.map(({ p, outcome }) => ({ outcome, p: { H: p, A: 1 - p } })));

// Referencia: la forma, sin fuga. q = (victorias + 1) / (partidos + 2) de cada jugador en las 52 semanas previas y
// P(gana A) = logística de c·(logit qa − logit qb), con c el de menor log-loss en la temporada anterior (o en fit).
export function formBaseline(matches, season, { test = yearIs(season), fit = yearIs(season - 1) } = {}) {
  const ms = finished(matches).filter((m) => !m.retired);
  const recent = new Map(); // id -> [[t, ganó]]
  const rows = [];
  for (const m of ms) {
    const t = Date.parse(m.date), y = new Date(t).getUTCFullYear();
    const q = (id) => {
      const r = (recent.get(id) ?? []).filter(([d]) => t - d < 364 * DAY);
      recent.set(id, r);
      return (r.filter(([, w]) => w).length + 1) / (r.length + 2);
    };
    if (test(m) || fit(m)) rows.push({ y: test(m) ? 'test' : 'fit', x: Math.log(q(m.a.id) / (1 - q(m.a.id))) - Math.log(q(m.b.id) / (1 - q(m.b.id))), outcome: m.winner === 'a' ? 'H' : 'A' });
    for (const [id, w] of [[m.a.id, m.winner === 'a'], [m.b.id, m.winner === 'b']]) (recent.get(id) ?? recent.set(id, []).get(id)).push([t, w]);
  }
  const at = (c, rs) => metrics('tennis', rs.map(({ x, outcome }) => ({ outcome, p: { H: 1 / (1 + Math.exp(-c * x)), A: 1 - 1 / (1 + Math.exp(-c * x)) } })));
  const fitRows = rows.filter((r) => r.y === 'fit');
  const c = Array.from({ length: 31 }, (_, i) => i / 20).reduce((a, b) => (at(b, fitRows).logloss < at(a, fitRows).logloss ? b : a));
  const m = at(c, rows.filter((r) => r.y === 'test'));
  return Object.defineProperty({ c, ...m }, 'each', { value: m.each });
}

// Con el Challenger, como en producción (lib/markets.mjs): predictAtp solo mide los partidos ATP (level ≠ challenger).
const atpMatches = async () => mergedHistory(uniqueById([...eloSnapshot(), ...resurface(JSON.parse(await readFile(ATP, 'utf8')).matches)]), challengerSnapshot());

// Pendiente que aplana la P del Elo (calibrate de lib/challenger.mjs; la usa tennisMarkets): la de menor log-loss, en la
// rejilla común de lib/tennis-slope.mjs (0.4 a 1.4).
export const slopeOf = bestSlope;

// Pendiente móvil (lib/tennis-slope.mjs): slope es la de hoy, la que publica tennisMarkets; las métricas son las de
// ATP_SEASON con la pendiente que había cada semana (raw = sin pendiente). La fija de 2025 (0.82) empeoraba 2026.
async function atpEntry() {
  const matches = finished(uniqueById(await atpMatches()));
  const all = predictAtp(matches, (m) => m.level !== 'challenger' && new Date(m.date).getUTCFullYear() >= ATP_SEASON - 1, nuevoElo('atp'));
  const preds = walkSlope(all, Date.UTC(ATP_SEASON, 0, 1));
  const slope = rollingSlope(all);
  const m = scoreAtp(preds), raw = scoreAtp(preds.map((x) => ({ ...x, p: x.raw })));
  const b = formBaseline(matches.filter((x) => x.level !== 'challenger'), ATP_SEASON);
  const out = { season: ATP_SEASON, n: m.n, brier: r4(m.brier), logloss: r4(m.logloss), slope: r2(slope), raw: { brier: r4(raw.brier), logloss: r4(raw.logloss) },
    baseline: { brier: r4(b.brier), logloss: r4(b.logloss) } };
  return { ...out, se: r4(gate(m.each, b.each).se), publish: gate(m.each, b.each).publish, measured: gate(m.each, b.each).measured, at: today(),
    note: 'La referencia es la forma: victorias de cada jugador en las 52 semanas previas, convertidas en probabilidad con lo ajustado en la temporada anterior.' };
}

// Challenger (data/challenger-elo.json, LiveScore desde octubre de 2025): se mide desde CH_TEST, con 7 meses de quema del
// Elo, solo en partidos del Challenger. La pendiente que aplana la P del Elo es móvil, como la de la ATP (slope, la de
// hoy; las métricas, con la de cada semana); el c de la forma se ajusta en los tres meses previos.
const CH_TEST = '2026-05-01', CH_FIT = '2026-02-01';
async function challengerEntry() {
  const matches = finished(uniqueById(challengerSnapshot()));
  const ch = (m) => m.level === 'challenger';
  const test = (m) => ch(m) && m.date >= CH_TEST, fit = (m) => ch(m) && m.date >= CH_FIT && m.date < CH_TEST;
  const all = predictAtp(matches, (m) => ch(m) && m.date >= CH_FIT, circuitElo('men', matches)); // con la siembra por ranking, como producción
  const slope = rollingSlope(all);
  const m = scoreAtp(walkSlope(all, Date.parse(CH_TEST)));
  const b = formBaseline(matches, null, { test, fit });
  const out = { season: Number(CH_TEST.slice(0, 4)), from: CH_TEST, n: m.n, brier: r4(m.brier), logloss: r4(m.logloss), slope: r2(slope), baseline: { brier: r4(b.brier), logloss: r4(b.logloss) } };
  return { ...out, se: r4(gate(m.each, b.each).se), publish: gate(m.each, b.each).publish, measured: gate(m.each, b.each).measured, at: today(),
    note: 'Partidos del Challenger desde mayo de 2026. La referencia es la forma: victorias de cada jugador en las 52 semanas previas.' };
}

const r2 = (x) => Math.round(x * 100) / 100;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const r1 = (x) => Math.round(x * 10) / 10;

async function main(args) {
  const valid = LEAGUES.map((l) => l.id);
  const ids = args.length ? args : valid;
  const bad = ids.filter((id) => !valid.includes(id));
  if (bad.length) {
    console.error(`Sin backtest: ${bad.join(', ')}. Ligas válidas: ${valid.join(' ')}`);
    process.exitCode = 2;
    return;
  }
  await mkdir(CACHE, { recursive: true });
  // BACKTEST_INFLIGHT=1: en serie, para no competir con otros procesos que también le piden a ESPN.
  const espn = politeFetch(globalThis.fetch, { dir: CACHE, inFlight: Number(process.env.BACKTEST_INFLIGHT) || 2 });
  globalThis.fetch = espn; // lib/espn.mjs pide con el fetch global
  const runs = [];
  for (const id of ids.filter((x) => leagueById(x).sport !== 'tennis')) {
    try {
      const { sport, src } = leagueById(id);
      if (src === 'euroleague') { // la última temporada completa es la anterior a la vigente
        const year = seasonOf() - 1;
        const [games, prev] = [await euroSeason(leagueById(id), year), await euroSeason(leagueById(id), year - 1)];
        runs.push({ id, sport, group: src, season: year, prev, preds: predictEuro(id, prev, games) });
        continue;
      }
      const [test, prev] = [await getPastSeason(id, 1), await getPastSeason(id, 2)];
      const lg = leagueById(id);
      const extra = [];
      for (const w of sport === 'soccer' ? lg.with ?? [] : []) extra.push([...(await getPastSeason(w, 2)).results, ...(await getPastSeason(w, 1)).results]);
      const run = { id, sport, group: sport, season: test.season, prev: prev.results, preds: predict(sport, prev.results, test.results, { lg, extra }) };
      // Básquet: el acierto histórico sale también de la temporada anterior entera (con la de antes como historia).
      if (sport === 'basketball') {
        const antes = await getPastSeason(id, 3).catch(() => null);
        if (antes?.results.length) run.old = { season: prev.season, preds: predict(sport, antes.results, prev.results, { lg }) };
      }
      runs.push(run);
    } catch (err) {
      console.error(`${id}: ${err.message}`);
      process.exitCode = 1;
    }
  }
  if (espn.blocked) {
    console.error(`ESPN respondió ${espn.blocked} tras 4 intentos: se detuvo sin pedir más. Lo bajado quedó en .cache/espn/;`
      + ' volver a correr más tarde reanuda desde ahí.');
  }
  // La calibración que saldría hoy: solo se imprime. Antes el básquet se medía con ella y la WNBA con la de la NBA, así que lo
  // publicado en docs/accuracy.json no era lo que dice la app.
  const fits = {};
  for (const sport of new Set(runs.filter((r) => r.group === r.sport).map((r) => r.sport).filter((s) => SPORT_MODEL[s] === 'normal'))) {
    const f = fitNormal(sport, runs.filter((r) => r.group === sport).flatMap((r) => halves(r.preds)[0]));
    fits[sport] = f;
    console.log(`${sport}: k ${r2(f.k)}, σ ${f.sigma} (desvío real ${r2(f.residualSd)}), σ_T ${r1(f.sigmaT)}`
      + ` → lib/ratings.mjs tiene k ${MU_SHRINK[sport]}, σ ${SIGMA[sport]}, σ_T ${SIGMA_T[sport]}`);
    if (f.sigma === SIGMAS[0] || f.sigma === SIGMAS.at(-1) || Math.abs(f.sigma - f.residualSd) > 0.15 * f.residualSd) {
      console.warn(`${sport}: σ en el borde de la grilla o lejos del desvío real: revisar el modelo de mu antes de publicar`);
    }
  }
  const fresh = {};
  const counts = {}; // liga -> cuentas de aciertos de su mitad de prueba
  for (const run of runs) {
    const { id, sport, group, season, prev, preds } = run;
    const basket = group === 'basketball';
    const f = group === 'euroleague' ? fits[group] : null;
    // Básquet: la temporada entera con las constantes publicadas (aquí no se ajusta nada, no hay mitad que apartar). La segunda
    // mitad sola daba el hándicap en 61.7 % cuando en la temporada fue 55.4 %.
    const [cal, hold] = basket ? [null, preds] : halves(f ? adjust(preds, f) : preds);
    counts[id] = basket ? addCounts([binCounts(sport, preds), run.old && binCounts(sport, run.old.preds)]) : binCounts(sport, hold);
    const half = (ps) => {
      const m = score(sport, ps);
      const b = baseline(sport, prev, ps);
      return { n: m.n, brier: r4(m.brier), logloss: r4(m.logloss), baseline: { brier: r4(b.brier), logloss: r4(b.logloss) } };
    };
    const out = half(hold);
    const g = gate(score(sport, hold).each, baseline(sport, prev, hold).each);
    const publish = g.publish;
    fresh[id] = { season, ...out, se: r4(g.se), publish, measured: g.measured, at: today(), ...(cal && { calibration: half(cal) }), ...(run.old && { before: { season: run.old.season, n: run.old.preds.length, logloss: r4(score(sport, run.old.preds).logloss) } }),
      ...(f && { k: r2(f.k), sigma: f.sigma, residualSd: r2(f.residualSd), sigmaT: r1(f.sigmaT) }) };
    console.log(`${id} ${season}: ${out.n} partidos de prueba, Brier ${out.brier} (referencia ${out.baseline.brier}, mejora ${r4(g.diff)} ± ${r4(g.se)}), log-loss`
      + ` ${out.logloss} (referencia ${out.baseline.logloss}) → ${publish ? 'se publica' : 'NO se publica'}`);
  }
  if (ids.includes('atp')) {
    try {
      const a = (fresh.atp = await atpEntry());
      console.log(`atp ${a.season}: ${a.n} partidos, Brier ${a.brier} (referencia ${a.baseline.brier}), log-loss ${a.logloss}`
        + ` (referencia ${a.baseline.logloss}) → ${a.publish ? 'se publica' : 'NO se publica'}`);
    } catch (err) {
      console.error(`atp: ${err.message}`);
      process.exitCode = 1;
    }
  }
  if (ids.includes('challenger')) {
    const a = (fresh.challenger = await challengerEntry());
    console.log(`challenger desde ${a.from}: ${a.n} partidos, Brier ${a.brier} (referencia ${a.baseline.brier}), log-loss ${a.logloss}`
      + ` (referencia ${a.baseline.logloss}) → ${a.publish ? 'se publica' : 'NO se publica'}`);
  }
  if (!Object.keys(fresh).length) return;
  let old = {};
  try {
    old = JSON.parse(await readFile(OUT, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  // Aciertos por deporte: la suma de las mitades de prueba de sus ligas (más casos por tramo que liga por liga). Las
  // cuentas de cada liga se guardan aparte: una corrida de un subconjunto cambia las suyas y deja las de las demás.
  let byLeague = {};
  try {
    byLeague = JSON.parse(await readFile(BINS, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  byLeague = { ...byLeague, ...counts };
  const groupOf = (id) => leagueById(id)?.src ?? leagueById(id)?.sport;
  const bins = {};
  for (const group of new Set(runs.map((r) => r.group))) {
    bins[group] = binsFrom(addCounts(Object.entries(byLeague).filter(([id]) => groupOf(id) === group).map(([, c]) => c)));
  }
  // NBA y WNBA además por separado: no aciertan lo mismo.
  for (const r of runs) if (r.group === 'basketball') bins[r.id] = binsFrom(counts[r.id]);
  if (runs.length) await writeFile(BINS, `{\n${Object.entries(byLeague).map(([id, c]) => `${JSON.stringify(id)}: ${JSON.stringify(c)}`).join(',\n')}\n}\n`);
  // Cada liga se mezcla con lo que ya tenía: otros scripts le cuelgan sus medidas (atp.set1, atp.markets, nba.absences).
  const merged = Object.fromEntries(Object.entries(fresh).map(([k, v]) => { const { calibration, k: k0, sigma, residualSd, sigmaT, ...keep } = old[k] ?? {}; return [k, { ...keep, ...v }]; }));
  await writeFile(OUT, `${JSON.stringify({ ...old, ...merged, _bins: { ...old._bins, ...bins } }, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));

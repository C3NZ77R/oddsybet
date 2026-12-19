// Córners y tarjetas de fútbol: estadísticas por partido desde el summary de ESPN, tasas por equipo (a favor y en
// contra, relativas a la media de liga por localía, con shrink) y mercados con binomial negativa.
// Las tarjetas cuentan amarillas + rojas, una cada una.
import { readFileSync } from 'node:fs';
import { fetchJson, getTeamSchedule, mapLimit, validIds, SCHED_LIMIT } from './espn.mjs';
import { leagueById } from '../public/leagues.js';
import { price, halfLine, negBinPmf, countOver, MAX_P, publishable } from './pricing.mjs';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const str = (v) => (v == null ? null : String(v));
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// ---------- normalizador ----------
// summary → { id, date, homeId, awayId, corners: [h, a], cards: [h, a], ref }; null si no terminó o faltan datos.
// ref: nombre del árbitro central (gameInfo.officials, order 1) o null si ESPN no lo trae.
export function normMatchStats(json) {
  const comp = json?.header?.competitions?.[0];
  if (comp?.status?.type?.completed !== true) return null;
  const teams = json?.boxscore?.teams ?? [];
  const side = (ha) => teams.find((t) => t.homeAway === ha);
  const stat = (t, name) => num(t?.statistics?.find((s) => s.name === name)?.displayValue);
  const [h, a] = [side('home'), side('away')];
  const corners = [stat(h, 'wonCorners'), stat(a, 'wonCorners')];
  const yellow = [stat(h, 'yellowCards'), stat(a, 'yellowCards')];
  const red = [stat(h, 'redCards'), stat(a, 'redCards')];
  if ([...corners, ...yellow, ...red].some((v) => v == null)) return null;
  const id = str(json?.header?.id ?? comp.id);
  const [homeId, awayId] = [str(h?.team?.id), str(a?.team?.id)];
  const date = str(comp.date);
  if (!id || !homeId || !awayId || !date) return null;
  const offs = json?.gameInfo?.officials ?? [];
  const ref = str((offs.find((o) => o?.order === 1) ?? offs[0])?.fullName)?.trim() || null;
  return { id, date, homeId, awayId, corners, cards: [yellow[0] + red[0], yellow[1] + red[1]], ref };
}

// ---------- datos ----------
const base = (league) => {
  const lg = leagueById(league);
  if (!lg || lg.sport !== 'soccer') throw Object.assign(new Error('Liga de fútbol no encontrada'), { status: 404 });
  return `${SITE}/soccer/${lg.espn}`;
};

export const getMatchStats = async (league, id) => normMatchStats(await fetchJson(`${base(league)}/summary?event=${id}`, 0));

// Partidos terminados de la temporada (o season=N) según los calendarios de todos los equipos.
export async function leagueMatchIds(league, query = '') {
  const teams = (await fetchJson(`${base(league)}/teams`))?.sports?.[0]?.leagues?.[0]?.teams ?? [];
  const ids = validIds(teams.map((t) => t?.team?.id));
  const lists = await mapLimit(ids, SCHED_LIMIT, (id) => getTeamSchedule(league, id, query).catch(() => []));
  return [...new Map(lists.flat().map((r) => [r.id, r.date])).entries()].map(([id, date]) => ({ id, date }));
}

// Pide summaries con concurrencia acotada; los que fallan se saltan.
export async function pullStats(league, ids, concurrency = 8) {
  const rows = await mapLimit(ids, concurrency, (id) => getMatchStats(league, id).catch(() => null));
  return rows.filter(Boolean).sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
}

const snapshots = new Map();
const loadSnapshot = (league) => {
  if (!snapshots.has(league)) {
    let rows = [];
    try {
      rows = JSON.parse(readFileSync(new URL(`../data/stats-${league}.json`, import.meta.url), 'utf8')).rows ?? [];
    } catch {}
    snapshots.set(league, rows);
  }
  return snapshots.get(league);
};

// Partidos faltantes que se piden en vivo, los más nuevos primero. Era 40 y el snapshot llegó a tener dos meses de
// atraso: lo que no cabía quedaba como hueco sin avisar. Ahora 150 (unos tres meses de liga) con pocas peticiones a la
// vez, y si aun así no alcanza se avisa en el log. El arreglo de fondo es regenerar: node scripts/stats-snapshot.mjs
// (incremental: solo pide lo que falta).
export const LIVE_MAX = 150;
const LIVE_CONCURRENCY = 3;
const memo = new Map(); // league -> { at, promise }

// Snapshot (scripts/stats-snapshot.mjs) + los partidos terminados que le falten, pedidos en vivo.
export function getStatsHistory(league) {
  const hit = memo.get(league);
  if (hit && Date.now() - hit.at < 6 * 3_600_000) return hit.promise;
  const promise = (async () => {
    const snap = loadSnapshot(league);
    const have = new Set(snap.map((r) => r.id));
    const missing = (await leagueMatchIds(league)).filter((m) => !have.has(m.id)).sort((x, y) => y.date.localeCompare(x.date));
    if (missing.length > LIVE_MAX) console.warn(`[stats] ${league}: al snapshot le faltan ${missing.length} partidos y solo se piden ${LIVE_MAX}; regenerar con scripts/stats-snapshot.mjs`);
    const live = await pullStats(league, missing.slice(0, LIVE_MAX).map((m) => m.id), LIVE_CONCURRENCY);
    return [...snap, ...live].sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
  })();
  memo.set(league, { at: Date.now(), promise });
  promise.catch(() => memo.delete(league));
  return promise;
}

// ---------- modelo ----------
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);
const variance = (xs) => {
  const m = mean(xs);
  return xs.length > 1 ? xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) : m;
};

// stat: 'corners' | 'cards'. Fuerzas multiplicativas: for = cuánto genera el equipo, against = cuánto le generan.
// prior: partidos ficticios en la media de liga (shrink para equipos con poca muestra o recién ascendidos); Infinity
// deja a todos en la media de liga (la línea base del backtest).
// refPrior: shrink del árbitro (partidos ficticios en la media); Infinity = sin efecto de árbitro (por defecto: apagado,
// ver scripts/stats-backtest.mjs). El factor del árbitro es (Σ total/media de liga + refPrior) / (n + refPrior).
// Medición reproducible (walk-forward, diferencia pareada y error estándar): scripts/stats-backtest.mjs.
// minDisp: piso de varianza/media por lado. 1 (por defecto) recorta a Poisson; < 1 deja pasar la infradispersión medida.
export function statRates(rows, stat, { asOf = Infinity, prior = 48, refPrior = Infinity, minDisp = 1 } = {}) {
  const rs = rows.filter((r) => Date.parse(r.date) < asOf);
  const home = rs.map((r) => r[stat][0]);
  const away = rs.map((r) => r[stat][1]);
  const lg = { home: mean(home) || 1, away: mean(away) || 1, dispHome: Math.max(minDisp, variance(home) / (mean(home) || 1)), dispAway: Math.max(minDisp, variance(away) / (mean(away) || 1)), n: rs.length };
  const shrunk = (sum, n) => (prior === Infinity ? 1 : (sum + prior) / (n + prior));
  const acc = new Map();
  const add = (id, key, ratio) => {
    const t = acc.get(id) ?? acc.set(id, { for: 0, against: 0, n: 0 }).get(id);
    t[key] += ratio;
  };
  const racc = new Map();
  for (const r of rs) {
    const [h, a] = r[stat];
    add(r.homeId, 'for', h / lg.home), add(r.homeId, 'against', a / lg.away);
    add(r.awayId, 'for', a / lg.away), add(r.awayId, 'against', h / lg.home);
    acc.get(r.homeId).n++, acc.get(r.awayId).n++;
    if (r.ref && refPrior !== Infinity) {
      const t = racc.get(r.ref) ?? racc.set(r.ref, { sum: 0, n: 0 }).get(r.ref);
      t.sum += (h + a) / (lg.home + lg.away), t.n++;
    }
  }
  const teams = new Map([...acc].map(([id, t]) => [id, { for: shrunk(t.for, t.n), against: shrunk(t.against, t.n), n: t.n }]));
  const refs = new Map([...racc].map(([name, t]) => [name, { k: (t.sum + refPrior) / (t.n + refPrior), n: t.n }]));
  return { league: lg, teams, refs };
}

const AVG = { for: 1, against: 1, n: 0 };
// Medias esperadas del partido (local, visita) y dispersión por lado. ref: nombre del árbitro (si rates trae refs y se
// conoce antes del partido) escala los dos lados. shape: { theta } de la conjunta (ver jointGrid); sin ella, lados
// independientes.
export function expectedStat(rates, homeId, awayId, { ref = null, shape = null } = {}) {
  const h = rates.teams.get(homeId) ?? AVG;
  const a = rates.teams.get(awayId) ?? AVG;
  const k = (ref && rates.refs?.get(ref)?.k) || 1;
  const { league: lg } = rates;
  return { home: lg.home * h.for * a.against * k, away: lg.away * a.for * h.against * k, dispHome: lg.dispHome, dispAway: lg.dispAway, ...(shape && { shape }) };
}

// pmf truncada en max y renormalizada.
// disp < 1 (menos varianza que una Poisson; solo llega aquí si statRates se llamó con minDisp < 1): binomial con
// n = m / (1 − disp), que da varianza ≈ m·disp. La binomial negativa no puede bajar de la Poisson.
const binomPmf = (m, disp, max) => {
  const n = Math.min(max, Math.max(Math.ceil(m) + 1, Math.round(m / (1 - disp)))), p = Math.min(1 - 1e-9, m / n);
  let c = 1;
  return Array.from({ length: max + 1 }, (_, k) => {
    if (k > n) return 0;
    if (k > 0) c *= (n - k + 1) / k;
    return c * p ** k * (1 - p) ** (n - k);
  });
};
const pmf = (m, disp, max) => {
  const ps = disp < 1 - 1e-9 ? binomPmf(m, disp, max) : Array.from({ length: max + 1 }, (_, k) => negBinPmf(k, m, m * disp));
  const s = ps.reduce((x, y) => x + y, 0);
  return ps.map((p) => p / s);
};
const sel = (name, p, line) => ({ name, ...(line != null && { line }), ...price(p) });
// Cada línea es un mercado de dos lados: si uno pasa de MAX_P, cae la línea entera.
const ouSelections = (ps, lines) => lines.map((l) => [sel('Más', countOver(ps, l), l), sel('Menos', 1 - countOver(ps, l), l)])
  .filter((pair) => pair.every((s) => s.p <= MAX_P)).flat();
const linesAround = (m, w = 1) => [...new Set(Array.from({ length: 2 * w + 1 }, (_, k) => halfLine(m) + k - w))].filter((l) => l > 0);

// ---------- conjunta local/visita ----------
// Los dos lados de un partido no son independientes: en la Liga BetPlay las tarjetas de local y visita correlacionan
// +0.27 (partido caliente o árbitro: suben las dos) y los córners −0.21 (quien domina se los lleva). Con lados
// independientes el «empate» de tarjetas salía en 16.7 % contra 23.1 % real y el total de córners demasiado ancho
// (varianza 14.6 contra 11.5). La conjunta une las dos marginales (las mismas binomiales negativas de antes, así que
// los mercados por equipo no cambian) con una cópula de Frank:
//   C(u, v) = −ln(1 + (e^(−θu) − 1)(e^(−θv) − 1) / (e^(−θ) − 1)) / θ
// θ > 0: los lados suben juntos; θ < 0: lo que gana uno lo pierde el otro; θ = 0: independientes.
const frank = (u, v, t) => -Math.log1p((Math.expm1(-t * u) * Math.expm1(-t * v)) / Math.expm1(-t)) / t;
export function jointGrid(h, a, theta = 0) {
  if (Math.abs(theta) < 1e-6) return h.map((ph) => a.map((pa) => ph * pa));
  const cdf = (ps) => {
    let s = 0;
    const out = ps.map((p) => Math.min(1, (s += p)));
    out[out.length - 1] = 1;
    return out;
  };
  const [F, G] = [cdf(h), cdf(a)];
  const C = (i, j) => (i < 0 || j < 0 ? 0 : frank(F[i], G[j], theta));
  const g = h.map((_, i) => a.map((_, j) => Math.max(0, C(i, j) - C(i - 1, j) - C(i, j - 1) + C(i - 1, j - 1))));
  const s = g.reduce((t, row) => t + row.reduce((x, y) => x + y, 0), 0);
  return g.map((row) => row.map((p) => p / s));
}

// θ por máxima verosimilitud en una rejilla, con todos los partidos en la media de liga. Devuelve { theta }.
export function fitShape(rows, stat, max = 15, minDisp = 1) {
  if (rows.length < 30) return { theta: 0 };
  const xs = [0, 1].map((k) => rows.map((r) => r[stat][k]));
  const [h, a] = xs.map((x) => pmf(mean(x), Math.max(minDisp, variance(x) / (mean(x) || 1)), max));
  const counts = new Map();
  for (const r of rows) {
    const key = `${Math.min(max, r[stat][0])},${Math.min(max, r[stat][1])}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best = { theta: 0, ll: -Infinity };
  for (let k = -32; k <= 32; k++) {
    const theta = k / 4, g = jointGrid(h, a, theta);
    let ll = 0;
    for (const [key, n] of counts) {
      const [i, j] = key.split(',').map(Number);
      ll += n * Math.log(Math.max(g[i][j], 1e-12));
    }
    if (ll > best.ll) best = { theta, ll };
  }
  return { theta: best.theta };
}

// Distribuciones del partido: grid[i][j] conjunta, por equipo y total. exp.shape = { theta } une los lados con la
// cópula; sin shape, lados independientes.
export function statDist(exp, max) {
  const grid = jointGrid(pmf(exp.home, exp.dispHome, max), pmf(exp.away, exp.dispAway, max), exp.shape?.theta ?? 0);
  const home = grid.map((row) => row.reduce((s, p) => s + p, 0));
  const away = grid[0].map((_, j) => grid.reduce((s, row) => s + row[j], 0));
  const total = new Array(2 * max + 1).fill(0);
  grid.forEach((row, i) => row.forEach((p, j) => (total[i + j] += p)));
  return { home, away, total, grid };
}

// P(local saca más), P(igual), P(visita saca más) de una conjunta.
export function sidesOf(grid) {
  let pH = 0, pD = 0;
  grid.forEach((row, i) => row.forEach((p, j) => (i > j ? (pH += p) : i === j ? (pD += p) : 0)));
  return [pH, pD, 1 - pH - pD];
}

function marketsOf(prefix, label, exp, max) {
  const d = statDist(exp, max);
  const [pH, pD, pA] = sidesOf(d.grid);
  return publishable([
    { key: `${prefix}_ou`, label: `${label}: total`, selections: ouSelections(d.total, linesAround(exp.home + exp.away)) },
    { key: `${prefix}_home_ou`, label: `${label}: local`, selections: ouSelections(d.home, linesAround(exp.home)) },
    { key: `${prefix}_away_ou`, label: `${label}: visita`, selections: ouSelections(d.away, linesAround(exp.away)) },
    { key: `${prefix}_1x2`, label: `Más ${label.toLowerCase()}`, selections: [sel('Local', pH), sel('Empate', pD), sel('Visita', pA)] },
  ]);
}

export const STAT_MAX = { cards: 15, corners: 25 };
export const cardsMarkets = (exp) => marketsOf('cards', 'Tarjetas', exp, STAT_MAX.cards);
export const cornersMarkets = (exp) => marketsOf('corners', 'Córners', exp, STAT_MAX.corners);

// ---------- puerta de publicación ----------
// data/stats-gate.json lo escribe scripts/stats-backtest.mjs --write: por liga y estadística, los mercados que le
// ganan a la media de liga por más de 2 errores estándar fuera de muestra (publish) y los parámetros medidos. Sin
// archivo o sin la liga no se publica nada: el mercado tiene que ganarse el sitio, como el de primer tiempo.
let gates = null;
const loadGates = () => {
  if (!gates) {
    try { gates = JSON.parse(readFileSync(new URL('../data/stats-gate.json', import.meta.url), 'utf8')); } catch { gates = {}; }
  }
  return gates;
};
// HELD: cerrados a mano aunque pasen la puerta. Córners: visita y 1X2 pasaron (3.2 y 2.8 EE en 418 partidos de una liga),
// pero el local no; se espera a tener más muestra antes de abrir un mercado nuevo.
export const HELD = new Set(['corners']);
const STATS = [['cards', cardsMarkets], ['corners', cornersMarkets]];
export const statConfig = (league, all = loadGates(), held = HELD) => STATS.map(([stat, build]) => ({ stat, build, ...all?.[league]?.[stat] }))
  .filter((c) => c.publish?.length && !held.has(c.stat));

// null si la liga no tiene nada que publicar (y entonces no se pide nada a ESPN); si no, una función
// (corte, local, visita) → mercados de las estadísticas que pasaron la puerta, solo con las claves aprobadas.
export async function statMarketsFor(league, { config = statConfig(league), history = null } = {}) {
  if (!config.length) return null;
  const rows = history ?? await getStatsHistory(league);
  if (!rows?.length) return null;
  const memoRates = new Map(); // estadística|corte -> tasas: una vez por corte, no por partido
  return (cut, homeId, awayId) => config.flatMap((c) => {
    const key = `${c.stat}|${cut}`;
    const rates = memoRates.get(key) ?? memoRates.set(key, statRates(rows, c.stat, { asOf: cut, prior: c.prior ?? 48, refPrior: c.refPrior ?? Infinity, minDisp: c.minDisp ?? 1 })).get(key);
    return c.build(expectedStat(rates, homeId, awayId, { shape: c.shape ?? null })).filter((m) => c.publish.includes(m.key));
  });
}

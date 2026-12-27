// Conteos de fútbol por equipo (córners, tarjetas, remates, remates al arco, faltas y atajadas): estadísticas por partido del marcador
// de ESPN, tasas por equipo (a favor y en contra, relativas a la media de liga por localía, con shrink) y mercados con
// binomial negativa.
import { readFileSync } from 'node:fs';
import { fetchJson } from './espn.mjs';
import { leagueById } from '../public/leagues.js';
import { price, halfLine, negBinPmf, countOver, MAX_P, publishable } from './pricing.mjs';

const str = (v) => (v == null ? null : String(v));
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// ---------- normalizador ----------
// Tarjetas como las paga Betano en Colombia: amarilla 1 y roja 2, la segunda amarilla no suma (tope de 3 por jugador) y el
// cuerpo técnico (sin jugador en ESPN) no cuenta. ESPN no distingue al suplente que no había entrado.
function tarjetas(comp, ids) {
  const porJugador = new Map();
  for (const d of comp.details ?? []) {
    const quien = d.athletesInvolved?.[0]?.id, lado = ids.indexOf(str(d.team?.id));
    if (!(d.yellowCard || d.redCard) || !quien || lado < 0) continue;
    const j = porJugador.get(quien) ?? porJugador.set(quien, { lado }).get(quien);
    j[d.redCard ? 'roja' : 'amarilla'] = true;
  }
  const out = [0, 0];
  for (const j of porJugador.values()) out[j.lado] += (j.amarilla ? 1 : 0) + (j.roja ? 2 : 0);
  return out;
}
const EN_ESPN = { corners: 'wonCorners', shots: 'totalShots', sot: 'shotsOnTarget', fouls: 'foulsCommitted' };
export const CONTEOS = ['corners', 'cards', 'shots', 'sot', 'fouls', 'saves'];

// Partidos terminados de un marcador de ESPN → filas { id, date, season, homeId, awayId, homeScore, awayScore, aet, corners,
// cards, shots, sot, fouls, saves } con [local, visita]; null en lo que ESPN no trajo (los dos en cero es que no lo contó). aet: se
// fue a prórroga, así que sus números son de 120 minutos. saves: lo que ataja cada arquero, los remates al arco del rival menos
// sus goles (ESPN no las da por equipo; iguales a las del arquero en 5 214 de 6 330 casos y a una de distancia en 97 de 100).
export function filasDe(json) {
  return (json?.events ?? []).flatMap((ev) => {
    const comp = ev?.competitions?.[0];
    if (comp?.status?.type?.completed !== true) return [];
    const lados = ['home', 'away'].map((ha) => comp.competitors?.find((c) => c.homeAway === ha));
    const ids = lados.map((t) => str(t?.team?.id)), goles = lados.map((t) => num(t?.score)), fecha = Date.parse(comp.date ?? ev.date);
    if (!ev.id || ids.some((x) => !x) || goles.some((x) => x == null) || !Number.isFinite(fecha)) return [];
    const stat = (name) => {
      const v = lados.map((t) => num(t.statistics?.find((x) => x.name === name)?.displayValue));
      return v.some((x) => x == null) || v[0] + v[1] === 0 ? null : v;
    };
    const directo = comp.status.type.name === 'STATUS_FINAL_PEN' && num(comp.status.clock) <= 6300; // penales sin prórroga
    const cs = Object.fromEntries(Object.entries(EN_ESPN).map(([k, name]) => [k, stat(name)]));
    return [{ id: str(ev.id), date: new Date(fecha).toISOString(), season: num(ev.season?.year), homeId: ids[0], awayId: ids[1], homeScore: goles[0], awayScore: goles[1],
      aet: num(comp.status.period) > 2 && !directo, ...cs, cards: cs.fouls || comp.details?.length ? tarjetas(comp, ids) : null,
      saves: cs.sot && [Math.max(0, cs.sot[1] - goles[1]), Math.max(0, cs.sot[0] - goles[0])] }];
  });
}

// ---------- datos ----------
// data/stats-<liga>.json va compacto: equipos en una lista y cada partido en una fila de números (CONTEOS en orden).
export function empacar(rows, at) {
  const teams = [...new Set(rows.flatMap((r) => [r.homeId, r.awayId]))];
  return { at, teams, rows: rows.map((r) => [r.id, Date.parse(r.date) / 60_000, teams.indexOf(r.homeId), teams.indexOf(r.awayId), ...CONTEOS.flatMap((k) => r[k] ?? [null, null])]) };
}
export const desempacar = ({ teams = [], rows = [] } = {}) => rows.map(([id, min, h, a, ...v]) => ({ id, date: new Date(min * 60_000).toISOString(), homeId: teams[h], awayId: teams[a],
  ...Object.fromEntries(CONTEOS.map((k, i) => [k, v[2 * i] == null ? null : [v[2 * i], v[2 * i + 1]]])) }));

// Ligas con foto (scripts/soccer-snapshot.mjs).
export const STAT_LEAGUES = ['epl', 'laliga', 'seriea', 'bundesliga', 'ligue1', 'colombia', 'ucl', 'libertadores', 'sudamericana'];
const snapshots = new Map();
const loadSnapshot = (league) => {
  if (!snapshots.has(league)) {
    let snap = { at: null, rows: [] };
    try {
      const j = JSON.parse(readFileSync(new URL(`../data/stats-${league}.json`, import.meta.url), 'utf8'));
      snap = { at: j.at, rows: desempacar(j) };
    } catch {}
    snapshots.set(league, snap);
  }
  return snapshots.get(league);
};

// Lo jugado desde la foto se pide en vivo por meses (ESPN no acepta rangos; cada mes pesa menos de 1 MB). Con la foto más
// vieja que MESES_VIVO queda un hueco y se avisa: hay que correr scripts/soccer-snapshot.mjs.
export const MESES_VIVO = 4;
export function mesesDesde(at, now = Date.now()) {
  const out = [], fin = new Date(now);
  for (let d = new Date(Date.UTC(new Date(at).getUTCFullYear(), new Date(at).getUTCMonth(), 1)); d <= fin; d.setUTCMonth(d.getUTCMonth() + 1)) out.push(d.toISOString().slice(0, 7).replace('-', ''));
  return out;
}
const memo = new Map(); // league -> { at, promise }
export function getStatsHistory(league) {
  const hit = memo.get(league);
  if (hit && Date.now() - hit.at < 6 * 3_600_000) return hit.promise;
  const promise = (async () => {
    const lg = leagueById(league), snap = loadSnapshot(league);
    if (!snap.rows.length) return [];
    const meses = mesesDesde(snap.at);
    if (meses.length > MESES_VIVO) console.warn(`[stats] ${league}: la foto es de ${snap.at.slice(0, 10)}; regenerar con scripts/soccer-snapshot.mjs`);
    const rows = new Map(snap.rows.map((r) => [r.id, r]));
    // En serie: son pocas y ESPN corta las ráfagas. Un mes que falle no tumba lo demás: queda la foto.
    for (const m of meses.slice(-MESES_VIVO)) {
      const json = await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.espn}/scoreboard?dates=${m}&limit=1000`, 0).catch(() => null);
      for (const r of filasDe(json)) if (!r.aet && r.corners) rows.set(r.id, r);
    }
    return [...rows.values()].sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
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

// stat: uno de CONTEOS. Fuerzas multiplicativas: for = cuánto genera el equipo, against = cuánto le generan.
// prior: partidos ficticios en la media de liga (shrink para equipos con poca muestra o recién ascendidos); Infinity
// deja a todos en la media de liga (la línea base del backtest).
// refPrior: shrink del árbitro (partidos ficticios en la media); Infinity = sin efecto de árbitro (por defecto: apagado,
// ver scripts/stats-backtest.mjs). El factor del árbitro es (Σ total/media de liga + refPrior) / (n + refPrior).
// Medición reproducible (walk-forward, diferencia pareada y error estándar): scripts/stats-backtest.mjs.
// minDisp: piso de varianza/media por lado. 1 (por defecto) recorta a Poisson; < 1 deja pasar la infradispersión medida.
export function statRates(rows, stat, { asOf = Infinity, prior = 48, refPrior = Infinity, minDisp = 1 } = {}) {
  const cut = typeof asOf === 'string' ? Date.parse(asOf) : Number(asOf); // con una fecha en texto, «<» daba siempre falso: 0 partidos
  if (Number.isNaN(cut)) throw new TypeError('asOf inválido');
  const rs = rows.filter((r) => r[stat] && Date.parse(r.date) < cut);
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
// independientes. mul y dif: el que domina saca más (ver DOMINIO); dif es la ventaja en goles esperados del local sobre la
// de un partido medio de la liga.
export function expectedStat(rates, homeId, awayId, { ref = null, shape = null, mul = 0, dif = 0 } = {}) {
  const h = rates.teams.get(homeId) ?? AVG;
  const a = rates.teams.get(awayId) ?? AVG;
  const k = (ref && rates.refs?.get(ref)?.k) || 1;
  const { league: lg } = rates;
  const f = mul && Number.isFinite(dif) ? Math.exp(mul * dif / 2) : 1;
  return { home: lg.home * h.for * a.against * k * f, away: lg.away * a.for * h.against * k / f, dispHome: lg.dispHome, dispAway: lg.dispAway, ...(shape && { shape }) };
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
export function jointGrid(h, a, t0 = 0) {
  const theta = Math.max(-20, Math.min(20, t0)); // más allá la cópula ya es casi perfecta y e^(−θ) se desborda (NaN)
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

// Tope de la distribución por equipo. Tarjetas en 20: con la roja valiendo 2 hay noches de 15.
export const STAT_MAX = { cards: 20, corners: 25, shots: 45, sot: 20, fouls: 35, saves: 15 };
export const cardsMarkets = (exp) => marketsOf('cards', 'Tarjetas', exp, STAT_MAX.cards);
export const cornersMarkets = (exp) => marketsOf('corners', 'Córners', exp, STAT_MAX.corners);
const shotsMarkets = (exp) => marketsOf('shots', 'Remates', exp, STAT_MAX.shots);
const sotMarkets = (exp) => marketsOf('sot', 'Remates al arco', exp, STAT_MAX.sot);
const foulsMarkets = (exp) => marketsOf('fouls', 'Faltas', exp, STAT_MAX.fouls);
const savesMarkets = (exp) => marketsOf('saves', 'Atajadas', exp, STAT_MAX.saves);

// Dominio: cuánto cambia el reparto por cada gol de ventaja esperada (e^(±mul·dif/2) a cada lado). Las tasas de córners del
// equipo no saben contra quién juega hoy; los goles esperados sí. Elegido en 2018-2021 y medido en 2022-2023, 9 torneos y
// unos 5 000 partidos, log-loss sumado de los cuatro mercados: córners −0,031 ± 0,005 (y −0,039 y −0,042 en 2024-25 y
// 2026); al arco −0,052 ± 0,008; tarjetas, al revés y poquito: el favorito ve menos (−0,005 ± 0,001);
// atajadas, también al revés: ataja más el arquero del que sufre (−0,022 ± 0,004).
export const DOMINIO = { corners: 0.2, cards: -0.05, shots: 0.2, sot: 0.25, fouls: 0, saves: -0.2 };

// ---------- puerta de publicación ----------
// data/stats-gate.json lo escribe scripts/stats-backtest.mjs --write: por liga y estadística, los mercados que le
// ganan a la media de liga en las tres ventanas y pasan Holm entre todos los medidos (publish), con sus parámetros. Sin
// archivo o sin la liga no se publica nada: el mercado tiene que ganarse el sitio, como el de primer tiempo.
let gates = null;
const loadGates = () => {
  if (!gates) {
    try { gates = JSON.parse(readFileSync(new URL('../data/stats-gate.json', import.meta.url), 'utf8')); } catch { gates = {}; }
  }
  return gates;
};
// HELD: cerrados a mano aunque pasen la puerta. Vacío: los córners esperaban más muestra (había una liga y 418 partidos) y
// ahora se miden en 9 torneos desde 2018.
export const HELD = new Set();
const STATS = [['cards', cardsMarkets], ['corners', cornersMarkets], ['shots', shotsMarkets], ['sot', sotMarkets], ['fouls', foulsMarkets], ['saves', savesMarkets]];
export const statConfig = (league, all = loadGates(), held = HELD) => STATS.map(([stat, build]) => ({ stat, build, ...all?.[league]?.[stat] }))
  .filter((c) => c.publish?.length && !held.has(c.stat));

// null si la liga no tiene nada que publicar (y entonces no se pide nada a ESPN); si no, una función
// (corte, local, visita, dif) → mercados de las estadísticas que pasaron la puerta, solo con las claves aprobadas.
export async function statMarketsFor(league, { config = statConfig(league), history = null } = {}) {
  if (!config.length) return null;
  const rows = history ?? await getStatsHistory(league);
  if (!rows?.length) return null;
  const memoRates = new Map(); // estadística|corte -> tasas: una vez por corte, no por partido
  return (cut, homeId, awayId, dif = 0) => config.flatMap((c) => {
    const key = `${c.stat}|${cut}`;
    const rates = memoRates.get(key) ?? memoRates.set(key, statRates(rows, c.stat, { asOf: cut, prior: c.prior ?? 48, refPrior: c.refPrior ?? Infinity, minDisp: c.minDisp ?? 1 })).get(key);
    return c.build(expectedStat(rates, homeId, awayId, { shape: c.shape ?? null, mul: c.mul ?? 0, dif })).filter((m) => c.publish.includes(m.key));
  });
}

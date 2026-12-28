// Laboratorio de fútbol y básquet (docs/superpowers/plans/2026-12-07-futbol-basquet-laboratorio.md): el modelo publicado
// contra una variante sobre los mismos partidos, con la regla de entrada declarada en el plan. Lee las temporadas solo de
// .cache/espn/ (sin red: ESPN bloquea las ráfagas locales). Tramos: básquet por temporada (ajuste, desarrollo, sellado);
// fútbol, la temporada 2025 de cada liga partida por fecha 50/30/20. El sellado se abre solo con --sellado.
// Uso: node scripts/team-lab.mjs <soccer|basketball> <variante> [--ajustar] [--sellado] | node scripts/team-lab.mjs reproducir | goles
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEAGUES } from '../public/leagues.js';
import { ratingsFromResults, expected } from '../lib/ratings.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { RHO, scoreGrid } from '../lib/pricing.mjs';
import { puntoDePartida } from '../lib/soccer-prior.mjs';
import { tuneSoccer } from '../lib/soccer-tune.mjs';
import { thinSeason } from '../lib/espn.mjs';
import { cutOf, fitNormal, adjust, halves } from './backtest.mjs';

const DAY = 86_400_000, WEEK = 7 * DAY, EPS = 1e-12;
const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url));

// fetch que solo lee la caché de scripts/backtest.mjs (sha256 de la URL); lo que no está devuelve 404 sin tocar la red (con un 5xx, lib/espn.mjs daba la fuente por caída y botaba temporadas que sí estaban).
export function cacheOnlyFetch({ dir = CACHE } = {}) {
  return async (url) => {
    const file = join(dir, `${createHash('sha256').update(String(url)).digest('hex')}.json`);
    const text = await readFile(file, 'utf8').catch(() => null);
    return text === null ? new Response('{}', { status: 404 }) : new Response(text, { headers: { 'content-type': 'application/json' } });
  };
}

// ---------- datos ----------
// { id, seasons: { año: results } } de cada liga del deporte, con todas las temporadas que haya en caché.
export async function loadSport(sport) {
  globalThis.fetch = cacheOnlyFetch();
  const { getPastSeason } = await import('../lib/espn.mjs');
  const out = [];
  for (const lg of LEAGUES.filter((l) => l.sport === sport)) {
    const seasons = {};
    for (let back = 1; back <= 5; back++) {
      try {
        const s = await getPastSeason(lg.id, back);
        if (s.results.length) seasons[s.season] = s.results;
      } catch { break; } // la primera que falta corta: las más viejas tampoco están
    }
    if (Object.keys(seasons).length) out.push({ id: lg.id, seasons }); // Euroliga y EuroCup no salen de ESPN: sin temporadas tumbaban `reproducir`
  }
  return out;
}

const outcomeOf = (r) => (r.homeScore > r.awayScore ? 'H' : r.homeScore < r.awayScore ? 'A' : 'D');

// Como predict de scripts/backtest.mjs, con la variante: o.halfLife y o.prior van a ratingsFromResults, o.rho al modelo
// de fútbol, o.b2b (puntos por noche seguida) a mu del básquet. Fútbol sin línea (lib/soccer-tune.mjs): o.ratioK, o.bttsK,
// o.totalK, o.bttsBase ({ liga: tasa, _: resto }) y o.leagueRho ({ liga: ρ }) pisan sus constantes; sin ellos, lo publicado.
// o.centers: null apaga el punto de partida propio de cada equipo (lib/soccer-prior.mjs).
export function predictWith(sport, prev, games, o = {}) {
  const teams = [...new Set(games.flatMap((g) => [g.homeId, g.awayId]))];
  const out = [];
  const last = new Map(); // equipo → fecha de su partido anterior (para el descanso)
  let cut = null, ratings;
  const centers = sport !== 'soccer' || o.centers === null ? null : puntoDePartida(games[0]?.league, prev.length ? prev : games);
  const sorted = [...games].sort((a, b) => a.date.localeCompare(b.date));
  for (const g of sorted) {
    const outcome = outcomeOf(g);
    const t = Date.parse(g.date);
    const restOf = (id) => (last.has(id) ? Math.round((t - last.get(id)) / DAY) : null);
    const rest = { home: restOf(g.homeId), away: restOf(g.awayId) };
    last.set(g.homeId, t), last.set(g.awayId, t);
    if (sport !== 'soccer' && outcome === 'D') continue;
    const c = cutOf(g.date);
    if (c !== cut) {
      const done = games.filter((r) => Date.parse(r.date) < c);
      const opts = { sport, asOf: c, ...(sport === 'basketball' && { league: g.league }), ...(o.halfLife != null && { halfLife: o.halfLife }), ...(o.prior != null && { prior: o.prior }), ...(centers && { centers }) };
      [cut, ratings] = [c, ratingsFromResults(sport === 'soccer' || thinSeason(done, teams) ? [...prev, ...done] : done, opts)];
    }
    const model = expected(sport, ratings, g.homeId, g.awayId, { neutral: g.neutral, league: g.league, ...(o.b2b != null && { rest, b2b: o.b2b }) });
    out.push({ id: g.id, t, league: g.league, outcome, homeScore: g.homeScore, awayScore: g.awayScore, margin: g.homeScore - g.awayScore,
      points: g.homeScore + g.awayScore, rest,
      model: tuneSoccer(o.rho != null ? { ...model, rho: o.rho } : model, g.league, { ratioK: o.ratioK, totalK: o.totalK, bttsK: o.bttsK, bttsBase: o.bttsBase, rho: o.leagueRho }) });
  }
  return out;
}

// ---------- métricas ----------
const ll = (p) => -Math.log(Math.max(EPS, p));
// Pérdida por partido de cada mercado medido, con la p que usan los bins de ECE (la del local o la de Más/Sí).
export function lossesOf(sport, pr) {
  const ms = marketsFor(sport, pr.model);
  const sel = (key, name, line) => ms.find((m) => m.key === key && (line == null || m.selections[0].line === line)).selections.find((s) => s.name === name).p;
  const pts = pr.homeScore + pr.awayScore;
  if (sport === 'soccer') {
    const p = { H: sel('1x2', 'Local'), D: sel('1x2', 'Empate'), A: sel('1x2', 'Visitante') };
    const yes = sel('btts', 'Sí'), [hs, as] = [pr.homeScore, pr.awayScore];
    const total = (line) => { const p = sel('ou', 'Más', line), y = pts > line ? 1 : 0; return { l: ll(y ? p : 1 - p), p, y }; };
    // Marcador exacto: la pérdida es la del marcador que salió; p e y (para la calibración), las del 0-0. rps: el 1X2 en orden,
    // que castiga menos fallar por un empate que fallar al otro lado.
    const g = scoreGrid(pr.model.lh, pr.model.la, { rho: pr.model.rho ?? RHO }), tope = g.length - 1;
    const h = pr.outcome === 'H' ? 1 : 0, noA = pr.outcome === 'A' ? 0 : 1;
    const both = pr.homeScore > 0 && pr.awayScore > 0;
    const tie = pr.outcome === 'D'; // draw: log-loss binario del empate (objetivo de S5)
    return { main: { l: ll(p[pr.outcome]), p: p.H, y: pr.outcome === 'H' ? 1 : 0 }, draw: { l: ll(tie ? p.D : 1 - p.D), p: p.D, y: tie ? 1 : 0 }, ou: total(2.5), ou15: total(1.5), ou35: total(3.5),
      marcador: { l: ll(g[Math.min(tope, hs)][Math.min(tope, as)]), p: g[0][0], y: pts === 0 ? 1 : 0 }, rps: { l: ((p.H - h) ** 2 + (1 - p.A - noA) ** 2) / 2, p: p.H, y: h },
      btts: { l: ll(both ? yes : 1 - yes), p: yes, y: both ? 1 : 0 } };
  }
  const home = sel('ml', 'Local');
  const ouM = ms.find((m) => m.key === 'ou');
  const t = ouM.selections[0].line, over = ouM.selections[0].p;
  return { main: { l: ll(pr.outcome === 'H' ? home : 1 - home), p: home, y: pr.outcome === 'H' ? 1 : 0 }, ou: { l: ll(pts > t ? over : 1 - over), p: over, y: pts > t ? 1 : 0 } };
}

// Calibración de «Más de line» según el total esperado: así se vio que los totales estaban exagerados (donde se esperaban
// pocos goles decía 59.6 % de «Menos de 2.5» y pasó 54.5 %; hoy se encogen, TOTAL_SHRINK). preds de predictWith.
export function porTotal(preds, line = 2.5, cortes = [2.25, 2.5, 2.75, 3]) {
  const filas = [...cortes, Infinity].map((hasta, i) => ({ desde: i ? cortes[i - 1] : 0, hasta, n: 0, p: 0, y: 0 }));
  for (const pr of preds) {
    const t = pr.model.lh + pr.model.la, f = filas.find((x) => t < x.hasta), m = marketsFor('soccer', pr.model).find((x) => x.key === 'ou' && x.selections[0].line === line);
    f.n++, f.p += m.selections[0].p, f.y += pr.homeScore + pr.awayScore > line ? 1 : 0;
  }
  return filas.filter((f) => f.n).map(({ desde, hasta, n, p, y }) => ({ desde, hasta, n, dijo: p / n, paso: y / n, z: (y - p) / Math.sqrt((n * (p / n)) * (1 - p / n)) }));
}

// ECE en 10 bins iguales de p.
const eceOf = (rs) => {
  const bins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, y: 0 }));
  for (const r of rs) {
    const b = bins[Math.min(9, Math.floor(r.p * 10))];
    b.n++, b.p += r.p, b.y += r.y;
  }
  return bins.reduce((s, b) => s + (b.n ? Math.abs(b.p - b.y) : 0), 0) / rs.length;
};

// PRNG con semilla (mulberry32), como scripts/tennis-lab.mjs.
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Diferencia de pérdida media B − A con intervalo 95 %, remuestreando semanas enteras. Filas { id, t, l }, emparejadas por id.
export function bootLoss(a, b, n = 1000, seed = 1) {
  const byId = new Map(b.map((r) => [r.id, r]));
  const weeks = new Map();
  for (const r of a) {
    const s = byId.get(r.id);
    if (!s) continue;
    const w = Math.floor(r.t / WEEK);
    const c = weeks.get(w) ?? weeks.set(w, { d: 0, n: 0 }).get(w);
    c.d += s.l - r.l, c.n++;
  }
  const cells = [...weeks.values()];
  if (cells.every((c) => c.d === 0)) return { mean: 0, lo: 0, hi: 0 };
  const tot = (xs) => xs.reduce((s, c) => s + c.d, 0) / xs.reduce((s, c) => s + c.n, 0);
  const r = rng(seed), stats = [];
  for (let i = 0; i < n; i++) stats.push(tot(Array.from(cells, () => cells[Math.floor(r() * cells.length)])));
  stats.sort((x, y) => x - y);
  return { mean: tot(cells), lo: stats[Math.floor(0.025 * n)], hi: stats[Math.ceil(0.975 * n) - 1] };
}

// Placebo: copias de la variante con su señal barajada entre los partidos (el mismo tamaño de cambio, puesto donde no va). Si alguna
// mejora tanto como la de verdad, la mejora era azar. Devuelve cuántas de `n` quedan igual de bien o mejor. A y B: predicciones
// emparejadas, publicada y variante; en goles el cambio es un factor, en puntos una suma.
export function placebo(sport, A, B, key = 'main', n = 20, seed = 7) {
  const campos = sport === 'basketball' ? ['mu', 'total'] : ['lh', 'la'], r = rng(seed), junto = sport === 'basketball' ? (x, d) => x + d : (x, d) => x * d;
  const cambio = A.map((a, i) => campos.map((k) => (sport === 'basketball' ? B[i].model[k] - a.model[k] : B[i].model[k] / a.model[k])));
  const total = (de) => A.reduce((s, a, i) => s + lossesOf(sport, { ...a, model: { ...B[i].model, ...Object.fromEntries(campos.map((k, j) => [k, junto(a.model[k], cambio[de(i)][j])])) } })[key].l, 0) / A.length;
  const real = total((i) => i), copias = [];
  for (let c = 0; c < n; c++) {
    const orden = A.map((_, i) => i);
    for (let i = orden.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [orden[i], orden[j]] = [orden[j], orden[i]]; }
    copias.push(total((i) => orden[i]));
  }
  return { n, igualan: copias.filter((x) => x <= real + 1e-12).length, real, mejor: Math.min(...copias) };
}

// Regla de entrada del plan. r = { main, sec: { mercado: … } }, cada uno { diff, lo, hi, eceOld, eceNew }.
// target: la excepción declarada para una variante de un mercado secundario (S1 → 'btts'). r.placebo: ninguna copia barajada la iguala.
export function passes(r, { target } = {}) {
  const goal = target ? r.sec[target] : r.main;
  if (!(goal.diff <= -0.001 && goal.hi < 0) || r.placebo?.igualan > 0) return false;
  // draw es parte del principal (1X2): solo cuenta cuando es el objetivo, para no cambiar la regla de S1–S3.
  const sec = Object.entries(r.sec).filter(([k]) => k !== target && k !== 'draw').map(([, v]) => v);
  const others = target ? [r.main, ...sec] : sec;
  if (others.some((x) => x.diff > 0.001)) return false;
  return r.main.eceNew - r.main.eceOld <= 0.005;
}

// ---------- tramos ----------
// Predicciones del deporte por tramo: { fit, dev, sealed }, cada uno lista de predicciones de todas las ligas.
export function windows(sport, data, o) {
  const out = { fit: [], dev: [], sealed: [] };
  for (const lg of data) {
    const years = Object.keys(lg.seasons).map(Number).sort((x, y) => x - y);
    const pr = (y) => predictWith(sport, lg.seasons[y - 1] ?? [], lg.seasons[y].map((g) => ({ ...g, league: lg.id })), o);
    if (sport === 'soccer') {
      const ps = pr(years.at(-1)); // 2025, con 2024 de historia
      const a = Math.floor(ps.length * 0.5), b = Math.floor(ps.length * 0.8);
      out.fit.push(...ps.slice(0, a)), out.dev.push(...ps.slice(a, b)), out.sealed.push(...ps.slice(b));
    } else {
      const [f, d, s] = years.slice(-3);
      out.fit.push(...pr(f)), out.dev.push(...pr(d)), out.sealed.push(...pr(s));
    }
  }
  return out;
}

// Tramos por temporada entera (S4–S6 del fútbol): ajuste en la penúltima (con la anterior de historia) y desarrollo en la
// última. Sin sellado: no hay una cuarta temporada. Las ligas con menos de tres temporadas en caché no entran.
export function seasonWindows(sport, data, o) {
  const out = { fit: [], dev: [], sealed: [] };
  for (const lg of data) {
    const years = Object.keys(lg.seasons).map(Number).sort((x, y) => x - y).slice(-3);
    if (years.length < 3) continue;
    const pr = (y) => predictWith(sport, lg.seasons[y - 1] ?? [], lg.seasons[y].map((g) => ({ ...g, league: lg.id })), o);
    out.fit.push(...pr(years[1])), out.dev.push(...pr(years[2]));
  }
  return out;
}

// Pérdidas por mercado de un tramo (básquet: con la calibración normal ajustada en el tramo de ajuste del mismo brazo).
const ajustadas = (sport, w, which) => (sport === 'basketball' ? adjust(w[which], fitNormal(sport, w.fit)) : w[which]);
const perdidas = (sport, ps) => ps.map((pr) => ({ id: `${pr.league}:${pr.id}`, t: pr.t, ...lossesOf(sport, pr) }));
const armLosses = (sport, w, which) => perdidas(sport, ajustadas(sport, w, which));

const meanL = (rs, k) => rs.reduce((s, r) => s + r[k].l, 0) / rs.length;

// Compara el publicado (o = {}) con la variante en el tramo: { n, main, sec } con diff, intervalo y ECE de cada mercado.
// ref: opciones del brazo de referencia (S4: bttsK 1, el modelo sin encoger); win: windows o seasonWindows.
export function compare(sport, data, variant, which = 'dev', { ref = {}, win = windows, target = 'main' } = {}) {
  const [a, b] = [ajustadas(sport, win(sport, data, ref), which), ajustadas(sport, win(sport, data, variant), which)], [A, B] = [a, b].map((ps) => perdidas(sport, ps));
  const one = (k) => {
    const pick = (rs) => rs.map((r) => ({ id: r.id, t: r.t, l: r[k].l }));
    const bt = bootLoss(pick(A), pick(B));
    return { old: meanL(A, k), neu: meanL(B, k), diff: bt.mean, lo: bt.lo, hi: bt.hi, eceOld: eceOf(A.map((r) => r[k])), eceNew: eceOf(B.map((r) => r[k])) };
  };
  const keys = Object.keys(A[0]).filter((k) => !['id', 't', 'main'].includes(k));
  const copias = a.length === b.length && a.every((x, i) => x.id === b[i].id) ? placebo(sport, a, b, target) : undefined;
  return { n: A.length, main: one('main'), sec: Object.fromEntries(keys.map((k) => [k, one(k)])), placebo: copias };
}

// Suma de pérdida del mercado principal (u objetivo) en el tramo de ajuste: para elegir parámetros sin mirar desarrollo.
export function fitLoss(sport, data, variant, key = 'main', win = windows) {
  const w = win(sport, data, variant);
  const rs = armLosses(sport, w, 'fit');
  return meanL(rs, key);
}

// B2: puntos por noche seguida por mínimos cuadrados, sin intercepto, del residuo del margen (margen − mu) sobre
// x = (visita en b2b) − (local en b2b), redondeado a 0.1. n: partidos con x ≠ 0.
export function b2bCoef(preds) {
  let sxr = 0, n = 0;
  for (const p of preds) {
    const x = (p.rest?.away === 1) - (p.rest?.home === 1);
    if (x) sxr += x * (p.margin - p.model.mu), n++;
  }
  return { coef: n ? Math.round((10 * sxr) / n) / 10 : 0, n };
}

// S4: tasa de «ambos marcan» por liga en unas predicciones ({ liga: tasa, _: la de todas }).
export function bttsBases(preds) {
  const rate = (ps) => ps.filter((p) => p.homeScore > 0 && p.awayScore > 0).length / ps.length;
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  return { ...Object.fromEntries([...new Set(preds.map((p) => p.league))].map((id) => [id, r4(rate(preds.filter((p) => p.league === id)))])), _: r4(rate(preds)) };
}
// S5: el ρ de cada liga con menor log-loss del empate en unas predicciones (empate = el más cercano al publicado).
export const RHOS = [-0.25, -0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1];
export function leagueRhos(preds) {
  const loss = (ps, rho) => ps.reduce((s, pr) => s + lossesOf('soccer', { ...pr, model: { ...pr.model, rho } }).draw.l, 0);
  return Object.fromEntries([...new Set(preds.map((p) => p.league))].map((id) => {
    const ps = preds.filter((p) => p.league === id);
    return [id, RHOS.reduce((a, r) => (loss(ps, r) < loss(ps, a) - 1e-9 ? r : a), -0.1)];
  }));
}

// ---------- variantes (S1–S3 y B1–B3 declaradas en el plan; S4–S6, ideas 2, 5 y 6 del fútbol sin línea) ----------
export const VARIANTS = {
  soccer: {
    S1: { grid: { rho: [-0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1] }, target: 'btts' },
    S2: { grid: { halfLife: [120, 180, 270, 365, 540, 730] } },
    S3: { grid: { prior: [2, 3, 5, 8, 12] } },
    // Por temporada entera (seasonWindows). ref: el brazo contra el que se mide; prep: lo que sale del tramo de ajuste.
    S4: { grid: { bttsK: [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1] }, target: 'btts', seasons: true, ref: { bttsK: 1 }, prep: (fit) => ({ bttsBase: bttsBases(fit) }) },
    S5: { grid: { leagueRho: null }, target: 'draw', seasons: true, ref: { bttsK: 1 }, prep: (fit) => ({ bttsK: 1, leagueRho: leagueRhos(fit) }) },
    S6: { grid: { ratioK: [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05] }, seasons: true, ref: { ratioK: 1 } },
    // Las dos de goles que ya entraron (diciembre de 2026): se dejan para volver a medirlas contra el modelo sin ellas.
    S7: { grid: { totalK: [0, 0.3, 0.5, 0.7, 1] }, target: 'ou', seasons: true, ref: { totalK: 1 } },
    S8: { grid: { centers: null }, target: 'marcador', seasons: true, ref: { centers: null }, prep: () => ({ centers: undefined }) },
  },
  basketball: {
    B1: { grid: { halfLife: [30, 60, 90, 120, 180, 365] } },
    B2: { grid: { b2b: null } }, // sin grilla: b2bCoef en el tramo de ajuste del publicado, ya calibrado
    B3: { grid: { prior: [2, 3, 5, 8, 12] } },
  },
};

// Reproduce scripts/backtest.mjs (segunda mitad de la última temporada, calibración del básquet con las primeras mitades
// de todas sus ligas) para comprobar que el laboratorio mide lo mismo que lo publicado.
export function reproduce(sport, data) {
  const runs = data.map((lg) => {
    const ys = Object.keys(lg.seasons).map(Number).sort((x, y) => x - y);
    const [prev, test] = [lg.seasons[ys.at(-2)] ?? [], lg.seasons[ys.at(-1)]];
    return { id: lg.id, preds: predictWith(sport, prev, test) };
  });
  const f = sport === 'basketball' ? fitNormal(sport, runs.flatMap((r) => halves(r.preds)[0])) : null;
  return runs.map(({ id, preds }) => {
    const hold = halves(f ? adjust(preds, f) : preds)[1];
    return { id, n: hold.length, logloss: hold.reduce((s, pr) => s + lossesOf(sport, pr).main.l, 0) / hold.length };
  });
}

async function main(args) {
  const f4 = (x) => x.toFixed(4);
  if (args[0] === 'reproducir') {
    for (const sport of ['basketball', 'soccer']) for (const r of reproduce(sport, await loadSport(sport))) console.log(`${r.id.padEnd(13)} n=${r.n} log-loss ${f4(r.logloss)}`);
    return;
  }
  if (args[0] === 'goles') { // calibración de los goles según el total esperado, con lo publicado y sin encogerlo
    const data = await loadSport('soccer');
    for (const [nombre, o] of [['publicado', {}], ['sin encoger', { totalK: 1 }]]) for (const f of porTotal(seasonWindows('soccer', data, o).dev)) {
      console.log(`${nombre.padEnd(12)} ${f.desde}–${f.hasta} goles esperados  n=${f.n}  Más de 2.5: dijo ${(100 * f.dijo).toFixed(1)} %, pasó ${(100 * f.paso).toFixed(1)} % (z ${f.z.toFixed(1)})`);
    }
    return;
  }
  const [sport, name] = args;
  const v = VARIANTS[sport]?.[name];
  if (!v) throw new Error(`Variante desconocida: ${sport} ${name}`);
  const data = await loadSport(sport);
  const win = v.seasons ? seasonWindows : windows;
  const ref = v.ref ?? {};
  // Lo que la variante saca del tramo de ajuste del brazo de referencia (bases de S4, ρ por liga de S5).
  const extra = v.prep ? v.prep(win(sport, data, ref).fit) : {};
  if (args.includes('--bases')) return console.log('tasa de ambos marcan en la última temporada:', JSON.stringify(bttsBases(win(sport, data, ref).dev)));
  if (v.prep) console.log(`del tramo de ajuste: ${JSON.stringify(extra)}`);
  if (args.includes('--ajustar')) {
    const [[k, vals]] = Object.entries(v.grid);
    if (!vals && sport === 'basketball') {
      const w = windows(sport, data, {});
      const { coef, n } = b2bCoef(adjust(w.fit, fitNormal(sport, w.fit)));
      console.log(`ajuste ${name} ${k}=${coef} (mínimos cuadrados, n=${n} con back-to-back de ${w.fit.length}): ${f4(fitLoss(sport, data, { [k]: coef }))}`);
    }
    for (const x of vals ?? []) console.log(`ajuste ${name} ${k}=${x}: ${f4(fitLoss(sport, data, { ...ref, ...extra, [k]: x }, v.target ?? 'main', win))}`);
    if (!vals && v.prep) console.log(`ajuste ${name}: ${f4(fitLoss(sport, data, { ...ref, ...extra }, v.target ?? 'main', win))}`);
    console.log(`${v.ref ? 'referencia' : 'publicado'}: ${f4(fitLoss(sport, data, ref, v.target ?? 'main', win))}`);
    return;
  }
  const value = args.find((a) => a.startsWith('--valor='))?.slice(8);
  const [[k, vals]] = Object.entries(v.grid);
  if (value == null && vals) throw new Error('Falta --valor=<el elegido en --ajustar>');
  const which = args.includes('--sellado') ? 'sealed' : 'dev';
  if (which === 'sealed' && v.seasons) throw new Error('S4–S6 miden por temporada entera: no tienen tramo sellado');
  const r = compare(sport, data, { ...ref, ...extra, ...(value != null && { [k]: Number(value) }) }, which, { ref, win, target: v.target });
  console.log(`${sport} ${name} ${value != null ? `${k}=${value}` : k} · ${which} · n=${r.n}`);
  for (const [m, x] of [['principal', r.main], ...Object.entries(r.sec)]) {
    console.log(`  ${m.padEnd(10)} log-loss ${f4(x.old)} → ${f4(x.neu)} (Δ ${f4(x.diff)} [${f4(x.lo)}, ${f4(x.hi)}])  ECE ${f4(x.eceOld)} → ${f4(x.eceNew)}`);
  }
  if (r.placebo) console.log(`  placebo    ${r.placebo.igualan} de ${r.placebo.n} copias con la señal barajada la igualan (la mejor, ${f4(r.placebo.mejor)}; la de verdad, ${f4(r.placebo.real)})`);
  console.log(passes(r, { target: v.target }) ? 'ENTRA: cumple la regla de entrada.' : 'NO ENTRA: no cumple la regla de entrada.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });

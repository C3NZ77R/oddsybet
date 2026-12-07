// Laboratorio de fútbol y básquet (docs/superpowers/plans/2026-12-07-futbol-basquet-laboratorio.md): el modelo publicado
// contra una variante sobre los mismos partidos, con la regla de entrada declarada en el plan. Lee las temporadas solo de
// .cache/espn/ (sin red: ESPN bloquea las ráfagas locales). Tramos: básquet por temporada (ajuste, desarrollo, sellado);
// fútbol, la temporada 2025 de cada liga partida por fecha 50/30/20. El sellado se abre solo con --sellado.
// Uso: node scripts/team-lab.mjs <soccer|basketball> <variante> [--ajustar] [--sellado] | node scripts/team-lab.mjs reproducir
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEAGUES } from '../public/leagues.js';
import { ratingsFromResults, expected } from '../lib/ratings.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { thinSeason } from '../lib/espn.mjs';
import { cutOf, fitNormal, adjust, halves } from './backtest.mjs';

const DAY = 86_400_000, WEEK = 7 * DAY, EPS = 1e-12;
const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url));

// fetch que solo lee la caché de scripts/backtest.mjs (sha256 de la URL); lo que no está devuelve 599 sin tocar la red.
export function cacheOnlyFetch({ dir = CACHE } = {}) {
  return async (url) => {
    const file = join(dir, `${createHash('sha256').update(String(url)).digest('hex')}.json`);
    const text = await readFile(file, 'utf8').catch(() => null);
    return text === null ? new Response('{}', { status: 599 }) : new Response(text, { headers: { 'content-type': 'application/json' } });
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
    out.push({ id: lg.id, seasons });
  }
  return out;
}

const outcomeOf = (r) => (r.homeScore > r.awayScore ? 'H' : r.homeScore < r.awayScore ? 'A' : 'D');

// Como predict de scripts/backtest.mjs, con la variante: o.halfLife y o.prior van a ratingsFromResults, o.rho al modelo
// de fútbol, o.b2b (puntos por noche seguida) a mu del básquet.
export function predictWith(sport, prev, games, o = {}) {
  const teams = [...new Set(games.flatMap((g) => [g.homeId, g.awayId]))];
  const out = [];
  const last = new Map(); // equipo → fecha de su partido anterior (para el descanso)
  let cut = null, ratings;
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
      const opts = { sport, asOf: c, ...(o.halfLife != null && { halfLife: o.halfLife }), ...(o.prior != null && { prior: o.prior }) };
      [cut, ratings] = [c, ratingsFromResults(sport === 'soccer' || thinSeason(done, teams) ? [...prev, ...done] : done, opts)];
    }
    const model = expected(sport, ratings, g.homeId, g.awayId, { neutral: g.neutral, ...(o.b2b != null && { rest, b2b: o.b2b }) });
    out.push({ id: g.id, t, league: g.league, outcome, homeScore: g.homeScore, awayScore: g.awayScore, margin: g.homeScore - g.awayScore,
      points: g.homeScore + g.awayScore, rest, model: o.rho != null ? { ...model, rho: o.rho } : model });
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
    const over = sel('ou', 'Más', 2.5), yes = sel('btts', 'Sí');
    const both = pr.homeScore > 0 && pr.awayScore > 0;
    return { main: { l: ll(p[pr.outcome]), p: p.H, y: pr.outcome === 'H' ? 1 : 0 }, ou: { l: ll(pts > 2.5 ? over : 1 - over), p: over, y: pts > 2.5 ? 1 : 0 },
      btts: { l: ll(both ? yes : 1 - yes), p: yes, y: both ? 1 : 0 } };
  }
  const home = sel('ml', 'Local');
  const ouM = ms.find((m) => m.key === 'ou');
  const t = ouM.selections[0].line, over = ouM.selections[0].p;
  return { main: { l: ll(pr.outcome === 'H' ? home : 1 - home), p: home, y: pr.outcome === 'H' ? 1 : 0 }, ou: { l: ll(pts > t ? over : 1 - over), p: over, y: pts > t ? 1 : 0 } };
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

// Regla de entrada del plan. r = { main, sec: { mercado: … } }, cada uno { diff, lo, hi, eceOld, eceNew }.
// target: la excepción declarada para una variante de un mercado secundario (S1 → 'btts').
export function passes(r, { target } = {}) {
  const goal = target ? r.sec[target] : r.main;
  if (!(goal.diff <= -0.001 && goal.hi < 0)) return false;
  const others = target ? [r.main, ...Object.entries(r.sec).filter(([k]) => k !== target).map(([, v]) => v)] : Object.values(r.sec);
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

// Pérdidas por mercado de un tramo (básquet: con la calibración normal ajustada en el tramo de ajuste del mismo brazo).
function armLosses(sport, w, which) {
  const ps = sport === 'basketball' ? adjust(w[which], fitNormal(sport, w.fit)) : w[which];
  return ps.map((pr) => ({ id: `${pr.league}:${pr.id}`, t: pr.t, ...lossesOf(sport, pr) }));
}

const meanL = (rs, k) => rs.reduce((s, r) => s + r[k].l, 0) / rs.length;

// Compara el publicado (o = {}) con la variante en el tramo: { n, main, sec } con diff, intervalo y ECE de cada mercado.
export function compare(sport, data, variant, which = 'dev') {
  const [A, B] = [armLosses(sport, windows(sport, data, {}), which), armLosses(sport, windows(sport, data, variant), which)];
  const one = (k) => {
    const pick = (rs) => rs.map((r) => ({ id: r.id, t: r.t, l: r[k].l }));
    const bt = bootLoss(pick(A), pick(B));
    return { old: meanL(A, k), neu: meanL(B, k), diff: bt.mean, lo: bt.lo, hi: bt.hi, eceOld: eceOf(A.map((r) => r[k])), eceNew: eceOf(B.map((r) => r[k])) };
  };
  const keys = Object.keys(A[0]).filter((k) => !['id', 't', 'main'].includes(k));
  return { n: A.length, main: one('main'), sec: Object.fromEntries(keys.map((k) => [k, one(k)])) };
}

// Suma de pérdida del mercado principal (u objetivo) en el tramo de ajuste: para elegir parámetros sin mirar desarrollo.
export function fitLoss(sport, data, variant, key = 'main') {
  const w = windows(sport, data, variant);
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

// ---------- variantes (todas declaradas en el plan) ----------
export const VARIANTS = {
  soccer: {
    S1: { grid: { rho: [-0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1] }, target: 'btts' },
    S2: { grid: { halfLife: [120, 180, 270, 365, 540, 730] } },
    S3: { grid: { prior: [2, 3, 5, 8, 12] } },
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
  const [sport, name] = args;
  const v = VARIANTS[sport]?.[name];
  if (!v) throw new Error(`Variante desconocida: ${sport} ${name}`);
  const data = await loadSport(sport);
  if (args.includes('--ajustar')) {
    const [[k, vals]] = Object.entries(v.grid);
    if (!vals) {
      const w = windows(sport, data, {});
      const { coef, n } = b2bCoef(adjust(w.fit, fitNormal(sport, w.fit)));
      console.log(`ajuste ${name} ${k}=${coef} (mínimos cuadrados, n=${n} con back-to-back de ${w.fit.length}): ${f4(fitLoss(sport, data, { [k]: coef }))}`);
    }
    for (const x of vals ?? []) console.log(`ajuste ${name} ${k}=${x}: ${f4(fitLoss(sport, data, { [k]: x }, v.target ?? 'main'))}`);
    console.log(`publicado: ${f4(fitLoss(sport, data, {}, v.target ?? 'main'))}`);
    return;
  }
  const value = args.find((a) => a.startsWith('--valor='))?.slice(8);
  if (value == null) throw new Error('Falta --valor=<el elegido en --ajustar>');
  const [[k]] = Object.entries(v.grid);
  const which = args.includes('--sellado') ? 'sealed' : 'dev';
  const r = compare(sport, data, { [k]: Number(value) }, which);
  console.log(`${sport} ${name} ${k}=${value} · ${which} · n=${r.n}`);
  for (const [m, x] of [['principal', r.main], ...Object.entries(r.sec)]) {
    console.log(`  ${m.padEnd(10)} log-loss ${f4(x.old)} → ${f4(x.neu)} (Δ ${f4(x.diff)} [${f4(x.lo)}, ${f4(x.hi)}])  ECE ${f4(x.eceOld)} → ${f4(x.eceNew)}`);
  }
  console.log(passes(r, { target: v.target }) ? 'ENTRA: cumple la regla de entrada.' : 'NO ENTRA: no cumple la regla de entrada.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });

// Señales al estilo Outlier en los props de la NBA (docs/outlier-models.md: lo que Outlier muestra en cada prop): defensa
// rival en los combos y en las demás estadísticas, defensa contra la posición (DvP), pesos de las ventanas L5/L10/L20/
// temporada, historial del jugador contra ese rival (H2H), su local/visita y la tasa de acierto de la línea en sus últimos
// partidos (la barra L10). Reconstruye cada partido sin fuga, como scripts/props-context-backtest.mjs, pero con la línea y
// la p de producción: propLine con la varianza de PROP_VAR, el factor del rival de OPP con lo permitido hasta el día
// anterior y la línea recentrada en esa media. Cada señal se ajusta en la temporada anterior y se mide en la vigente con
// log-loss pareado por partido contra producción, en la línea de producción. Se adopta solo lo que mejora en la prueba por
// más de 2 errores estándar y en el ajuste por más de 1.
// Uso: node scripts/props-outlier-backtest.mjs [--red]. Sin --red solo lee .cache/espn/. Escribe docs/accuracy.json →
// props.nbaOutlier.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchJson, getGamelog, getRoster, mapLimit } from '../lib/espn.mjs';
import { propLine, NORMAL, OPP, oppFactor } from '../lib/props.mjs';
import { propOver, bookLine, propMean, PROP_MIX, PROP_BIAS, MAX_P } from '../public/betmath.js';
import { politeFetch } from './backtest.mjs';
import { gamesFrom, paired } from './props-context-backtest.mjs';

const OUT = new URL('../docs/accuracy.json', import.meta.url);
const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url));
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const avg = (xs) => sum(xs) / xs.length;
const r4 = (x) => Math.round(x * 1e5) / 1e5;
const day = (d) => d.slice(0, 10);
const E_GAMES = 20, E_MIN = 8; // la expectativa de cada partido: media de los 20 previos, con al menos 8 (como oppEvents)
const HALF_LIVES = [30, 45, 60, 90, 120]; // días: lo permitido por el rival pesa la mitad cada tanto
export const WEEKLY_H = 45; // la foto semanal de producción (data/opp-nba.json, los lunes): solo con esta vida media

// La base contra la que se mide: el modelo de producción hasta el 2026-12-21 (la media de siempre y el rival de antes:
// w 0.75, k 40, dos temporadas por igual, solo pts, reb, ast y 3pm). CURRENT, más abajo, es el de ahora.
export const OLD_OPP = { w: 0.75, k: 40, stats: ['pts', 'reb', 'ast', '3pm'] };
export const COMBOS = ['pra', 'pr', 'pa', 'ra'];
export const OTHER = ['stl', 'blk', 'sb', 'to', 'fgm', 'ftm', 'fta'];
export const STATS = [...OLD_OPP.stats, ...COMBOS, ...OTHER];
const kindOf = (s) => (NORMAL.has(s) ? 'normal' : 'count');

// La línea de producción: la media ya ajustada por el rival y la línea .5 más cercana al 50 % (recenter de lib/props.mjs).
const scaledRaw = (kind, m, v, f) => [m * f, v * (kind === 'normal' ? f * f : f)];

// Por jugador: partidos jugados (del más reciente al más viejo), el valor de cada estadística y su expectativa previa.
function playerTables(games, byId) {
  const played = games.filter((g) => g.minutes > 0 && byId.has(g.eventId));
  const vals = {}, exp = {};
  for (const s of STATS) {
    const v = played.map((g) => g.stats[s] ?? null);
    const e = v.map((_, i) => {
      const prev = [];
      for (let j = i + 1; j < v.length && prev.length < E_GAMES; j++) if (v[j] != null) prev.push(v[j]);
      return prev.length >= E_MIN ? avg(prev) : null;
    });
    vals[s] = v;
    exp[s] = e;
  }
  return { played, vals, exp };
}

// Minutos medios de los últimos 3, 5, 10 y 20 partidos y producción por minuto de los últimos 20 y de todos, solo con lo
// anterior al partido i: { m3, m5, m10, m20, r20, rall }.
export function minuteTable(played, vals, i) {
  const ps = [];
  for (let j = i + 1; j < played.length; j++) if (vals[j] != null && played[j].minutes > 0) ps.push([vals[j], played[j].minutes]);
  const tot = (n, k) => { let s = 0; for (let j = 0; j < Math.min(n, ps.length); j++) s += ps[j][k]; return s; };
  const mins = (n) => tot(n, 1) / Math.min(n, ps.length), rate = (n) => tot(n, 0) / tot(n, 1);
  return ps.length ? { m3: mins(3), m5: mins(5), m10: mins(10), m20: mins(20), r20: rate(20), rall: rate(Infinity) } : null;
}

// Filas en orden de fecha, una por jugador de rotación, partido y estadística, con todo lo que cada variante necesita.
export function outlierRows(logs, pos) {
  const games = gamesFrom(logs), byId = new Map(games.map((g) => [g.id, g]));
  const T = new Map([...logs].map(([pid, gs]) => [pid, playerTables(gs, byId)]));
  const lineups = new Map(); // eventId → [{ pid, i }]
  for (const [pid, t] of T) t.played.forEach((g, i) => (lineups.get(g.eventId) ?? lineups.set(g.eventId, []).get(g.eventId)).push({ pid, i }));
  const team = {}, byPos = {}; // lo permitido por cada rival hasta ayer: [rival][stat] y [rival][posición][stat] → { v, e }
  const bySeason = {}, decayed = Object.fromEntries(HALF_LIVES.map((h) => [h, {}])); // solo la temporada; con vida media en días
  const cell = (o, s) => (o[s] ??= { v: 0, e: 0 });
  const fade = (c, h, t) => { const k = 0.5 ** ((t - c.at) / (h * 86_400_000)); c.v *= k; c.e *= k; c.at = t; return c; };
  const rows = [];
  let gi = 0, weekly = null; // { day, cells: [rival][stat] → { v, e } } con la vida media WEEKLY_H, como la foto del lunes
  while (gi < games.length) {
    const d = day(games[gi].date), today = [];
    for (; gi < games.length && day(games[gi].date) === d; gi++) today.push(games[gi]);
    if (!weekly || (new Date(`${d}T12:00:00Z`).getUTCDay() === 1 && weekly.day !== d)) {
      const at = Date.parse(`${d}T11:17:00Z`), cells = {};
      for (const [o, byStat] of Object.entries(decayed[WEEKLY_H])) for (const [st, c] of Object.entries(byStat)) (cells[o] ??= {})[st] = { ...fade(c, WEEKLY_H, at) };
      weekly = { day: d, cells };
    }
    for (const e of today) {
      for (const { pid, i } of lineups.get(e.id) ?? []) {
        const { played, vals, exp } = T.get(pid), g = played[i], opp = String(g.opp.id), p = pos.get(pid) ?? null;
        const mins = played.slice(i + 1, i + 11).map((x) => x.minutes ?? 0);
        if (played.length - i - 1 < 10 || avg(mins) < 20) continue; // titulares y rotación, como el backtest de contexto
        for (const s of STATS) {
          const final = vals[s][i];
          if (final == null) continue;
          const kind = kindOf(s);
          const before = vals[s].slice(i + 1), values = before.filter((v) => v != null);
          const r = values.some((v) => v > 0) && propLine(values, kind, 'basketball'); // la varianza (PROP_VAR) y el mínimo de partidos
          if (!r) continue;
          const m0 = propMean(values, kind), m20 = avg(values.slice(0, 20)); // m0: la media de antes, sin los pesos del baloncesto
          const tot = team[opp]?.[s] ? { ...team[opp][s] } : null, t = Date.parse(e.date);
          const now = bySeason[g.season]?.[opp]?.[s] ? { ...bySeason[g.season][opp][s] } : null;
          const dec = Object.fromEntries(HALF_LIVES.map((h) => { const c = decayed[h][opp]?.[s]; return [h, c ? { ...fade(c, h, t) } : null]; }));
          const f0 = OLD_OPP.stats.includes(s) ? oppFactor(tot, m20, OLD_OPP) : 1;
          const [m1, v1] = scaledRaw(kind, m0, r.variance, f0);
          const L = bookLine(kind, m1, v1), pProd = propOver(kind, m1, v1, L);
          if (pProd < 1 - MAX_P || pProd > MAX_P) continue; // producción no lo publica
          const h2h = { v: 0, e: 0, n: 0 }, loc = { v: 0, e: 0, n: 0 };
          for (let j = i + 1; j < played.length; j++) {
            const v = vals[s][j], x = exp[s][j];
            if (v == null || x == null) continue;
            if (String(played[j].opp.id) === opp) { h2h.v += v; h2h.e += x; h2h.n++; }
            if (played[j].home === g.home) { loc.v += v; loc.e += x; loc.n++; }
          }
          const over = (n) => values.slice(0, n).filter((v) => v > L).length;
          rows.push({
            game: e.id, date: e.date, season: g.season, stat: s, kind, pos: p, L, m0, v0: r.variance, f0, m20,
            a5: avg(values.slice(0, 5)), a10: avg(values.slice(0, 10)), a20: avg(values.slice(0, 20)), aall: avg(values),
            team: tot, now, dec, week: weekly.cells[opp]?.[s] ? { ...weekly.cells[opp][s] } : null, posTot: p && byPos[opp]?.[p]?.[s] ? { ...byPos[opp][p][s] } : null, h2h, loc,
            hits: { 10: [over(10), Math.min(10, values.length)], 20: [over(20), Math.min(20, values.length)], 40: [over(40), Math.min(40, values.length)], all: [over(values.length), values.length] },
            mn: minuteTable(played, vals[s], i), // minutos y tasas por minuto de antes del partido (scripts/props-minutes-backtest.mjs)
            final, won: final > L, p: pProd,
          });
        }
      }
    }
    // Lo de hoy cuenta desde mañana: cada estadística de cada jugador frente a su expectativa previa.
    for (const e of today) {
      for (const { pid, i } of lineups.get(e.id) ?? []) {
        const { played, vals, exp } = T.get(pid), opp = String(played[i].opp.id), p = pos.get(pid);
        for (const s of STATS) {
          const v = vals[s][i], x = exp[s][i];
          if (v == null || x == null) continue;
          const a = cell(team[opp] ??= {}, s), b0 = cell((bySeason[played[i].season] ??= {})[opp] ??= {}, s), t = Date.parse(e.date);
          a.v += v; a.e += x; b0.v += v; b0.e += x;
          for (const h of HALF_LIVES) { const c = fade(((decayed[h][opp] ??= {})[s] ??= { v: 0, e: 0, at: t }), h, t); c.v += v; c.e += x; }
          if (p) { const b = cell((byPos[opp] ??= {})[p] ??= {}, s); b.v += v; b.e += x; }
        }
      }
    }
  }
  return { rows, games: games.length };
}

// ---------- variantes ----------
const pAt = (r, f, mean = r.m0) => { const [m, v] = scaledRaw(r.kind, mean, r.v0, f); return propOver(r.kind, m, v, r.L); };
const ratio = (h, m20, k, w) => (h.n && m20 > 0 ? ((h.v + k * m20) / (h.e + k * m20)) ** w : 1);
const grid = (axes) => Object.entries(axes).reduce((acc, [k, vs]) => acc.flatMap((a) => vs.map((v) => ({ ...a, [k]: v }))), [{}]);
const simplex = (step) => {
  const n = Math.round(1 / step), out = [];
  for (let a = 0; a <= n; a++) for (let b = 0; a + b <= n; b++) for (let c = 0; a + b + c <= n; c++) out.push({ w5: a / n, w10: b / n, w20: c / n, wall: (n - a - b - c) / n });
  return out;
};

const OPP_GRID = grid({ w: [0.5, 0.75, 1], k: [10, 20, 40, 80] });
const DECAY_GRID = grid({ h: HALF_LIVES, w: [0.5, 0.75, 1], k: [10, 20, 40, 80] });
const CORE = OLD_OPP.stats;
export const VARIANTS = {
  // ¿Sirve todavía el factor del rival de producción? Sin él (f = 1) en pts, reb, ast y 3pm.
  noOpp: { stats: CORE, cands: [{}], p: (r) => pAt(r, 1) },
  // El rival con solo lo de esta temporada (Outlier ordena las defensas de la temporada), o con más peso a lo reciente.
  oppNow: { stats: CORE, cands: OPP_GRID, p: (r, c) => pAt(r, oppFactor(r.now, r.m20, c)) },
  oppDecay: { stats: CORE, cands: DECAY_GRID, p: (r, c) => pAt(r, oppFactor(r.dec[c.h], r.m20, c)) },
  oppCombosNow: { stats: COMBOS, cands: OPP_GRID, p: (r, c) => pAt(r, oppFactor(r.now, r.m20, c)) },
  oppCombosDecay: { stats: COMBOS, cands: DECAY_GRID, p: (r, c) => pAt(r, oppFactor(r.dec[c.h], r.m20, c)) },
  oppOtherNow: { stats: OTHER, cands: OPP_GRID, p: (r, c) => pAt(r, oppFactor(r.now, r.m20, c)) },
  oppOtherDecay: { stats: OTHER, cands: DECAY_GRID, p: (r, c) => pAt(r, oppFactor(r.dec[c.h], r.m20, c)) },
  // Defensa rival en los combos (lo permitido en PTS+REB+AST, etc.), con su propio peso y encogimiento.
  oppCombos: { stats: COMBOS, cands: grid({ w: [0.5, 0.75, 1], k: [20, 40, 80] }), p: (r, c) => pAt(r, oppFactor(r.team, r.m20, c)) },
  // Defensa rival en robos, tapones, pérdidas, tiros de campo y tiros libres.
  oppOther: { stats: OTHER, cands: grid({ w: [0.5, 0.75, 1], k: [20, 40, 80] }), p: (r, c) => pAt(r, oppFactor(r.team, r.m20, c)) },
  // Defensa contra la posición (G, F, C): mezcla geométrica del factor del equipo y el de la posición.
  dvp: { stats: CORE, cands: grid({ lambda: [0.25, 0.5, 0.75, 1], k: [10, 20, 40, 80] }),
    p: (r, c) => pAt(r, r.f0 ** (1 - c.lambda) * oppFactor(r.posTot, r.m20, { w: OLD_OPP.w, k: c.k }) ** c.lambda) },
  // Pesos de las ventanas de la media (producción: L5 0.2, L10 0.5, temporada 0.3).
  windows: { stats: STATS, cands: simplex(0.1), p: (r, c) => pAt(r, r.f0, c.w5 * r.a5 + c.w10 * r.a10 + c.w20 * r.a20 + c.wall * r.aall) },
  // Lo que hizo el jugador contra este rival frente a lo que se esperaba de él, encogido.
  h2h: { stats: STATS, cands: grid({ k: [5, 10, 20, 40, 80], w: [0.5, 1] }), p: (r, c) => pAt(r, r.f0 * ratio(r.h2h, r.m20, c.k, c.w)) },
  // Lo mismo como local o como visitante.
  split: { stats: STATS, cands: grid({ k: [5, 10, 20, 40, 80], w: [0.5, 1] }), p: (r, c) => pAt(r, r.f0 * ratio(r.loc, r.m20, c.k, c.w)) },
  // La tasa de acierto de la línea en sus últimos N (la barra L10 de Outlier), mezclada con la p del modelo.
  hitRate: { stats: STATS, cands: grid({ n: [10, 20, 'all'], beta: [0.05, 0.1, 0.2, 0.3] }),
    p: (r, c) => { const [h, n] = r.hits[c.n]; return (1 - c.beta) * r.p + c.beta * (h + 1) / (n + 2); } },
};

// El mejor candidato en train y su resultado en test (todas sus estadísticas y cada una). adopt: test > 2 SE y train > 1 SE.
export function fitVariant(v, train, test) {
  const [tr, te] = [train.filter((r) => v.stats.includes(r.stat)), test.filter((r) => v.stats.includes(r.stat))];
  const prod = (r) => r.p;
  let best = null;
  for (const c of v.cands) {
    const fit = paired(tr, (r) => v.p(r, c), prod);
    if (!best || fit.diff < best.train.diff) best = { params: c, train: fit };
  }
  const t = paired(te, (r) => v.p(r, best.params), prod);
  const stats = Object.fromEntries(v.stats.map((s) => [s, paired(te.filter((r) => r.stat === s), (r) => v.p(r, best.params), prod)]));
  return { ...best, test: t, stats, adopt: -t.diff > 2 * t.se && -best.train.diff > best.train.se };
}

// ---------- el modelo completo, ajustado en cadena en train y medido una vez en test ----------
// M: { opp: { h, w, k } | null (el de producción), mix: { normal, count } (pesos de L5, L10, L20, todo) | null, vf: { normal, count }
// (factor de la varianza; null = PROP_VAR), blend: { n, beta } | null (tasa de acierto de la línea en sus últimos n) }.
const PROD_VF = { normal: 1, count: 0.7 };
const mixOf = (r, w) => w.w5 * r.a5 + w.w10 * r.a10 + w.w20 * r.a20 + w.wall * r.aall;
export function pModel(r, M) {
  const mean = (M.mix ? mixOf(r, M.mix[r.kind]) : r.m0) * (M.bias?.[r.kind] ?? 1);
  const variance = M.vf ? r.v0 / PROD_VF[r.kind] * M.vf[r.kind] : r.v0;
  const f = M.opp ? oppFactor(M.weekly ? r.week : r.dec[M.opp.h], r.m20, M.opp) : r.f0;
  const [m, v] = scaledRaw(r.kind, mean, variance, f);
  // skew: la normal corrida c desviaciones hacia abajo (la mediana de los puntos queda bajo la media); nb: binomial negativa.
  const p = r.kind === 'normal' && M.nb ? propOver('count', m, v * M.nb, r.L)
    : propOver(r.kind, r.kind === 'normal' && M.skew ? m - M.skew * Math.sqrt(v) : m, v, r.L);
  if (!M.blend?.beta) return p;
  const [h, n] = r.hits[M.blend.n];
  return (1 - M.blend.beta) * p + M.blend.beta * (h + 1) / (n + 2);
}
// El modelo que quedó en producción, con sus constantes de verdad (lib/props.mjs → OPP, public/betmath.js → PROP_MIX y PROP_BIAS).
const toMix = ([w5, w10, w20, wall]) => ({ w5, w10, w20, wall });
export const CURRENT = { opp: { h: OPP.nba.h, w: OPP.nba.w, k: OPP.nba.k }, mix: { normal: toMix(PROP_MIX.basketball.normal), count: toMix(PROP_MIX.basketball.count) },
  bias: PROP_BIAS.basketball, vf: null, blend: null };
// Lo que dice y lo que sale en la línea que publicaría M (la .5 más cercana al 50 % de su media), por estadística.
export function published(rows, M) {
  return Object.fromEntries(STATS.map((s) => {
    const rs = rows.filter((r) => r.stat === s);
    let said = 0, over = 0;
    for (const r of rs) {
      const mean = (M.mix ? mixOf(r, M.mix[r.kind]) : r.m0) * (M.bias?.[r.kind] ?? 1);
      const [m, v] = scaledRaw(r.kind, mean, r.v0, M.opp ? oppFactor(M.weekly ? r.week : r.dec[M.opp.h], r.m20, M.opp) : r.f0);
      const L = bookLine(r.kind, m, v);
      said += propOver(r.kind, m, v, L);
      over += r.final > L ? 1 : 0;
    }
    return [s, { n: rs.length, said: r4(said / rs.length), over: r4(over / rs.length) }];
  }));
}
const bestOf = (rows, cands, M, put) => {
  let best = null;
  for (const c of cands) {
    const fit = paired(rows, (r) => pModel(r, put(M, c)), (r) => r.p);
    if (!best || fit.diff < best.fit.diff) best = { c, fit };
  }
  return best.c;
};
export function fitStack(train, test) {
  const M0 = { opp: null, mix: null, vf: null, blend: null };
  const steps = [];
  let M = M0;
  // A. el rival con vida media, en las 15 estadísticas
  M = { ...M, opp: bestOf(train, grid({ h: HALF_LIVES, w: [0.75, 1, 1.25, 1.5, 2], k: [40, 80, 160, 320] }), M, (m, c) => ({ ...m, opp: c })) };
  steps.push(['opp', M]);
  // B. pesos de las ventanas, por forma (normal: pts y combos de puntos; conteo: el resto)
  const mix = {};
  for (const kind of ['normal', 'count']) mix[kind] = bestOf(train.filter((r) => r.kind === kind), simplex(0.1), M, (m, c) => ({ ...m, mix: { normal: c, count: c } }));
  M = { ...M, mix };
  steps.push(['mix', M]);
  // B2. sesgo: la media por un factor, por forma; y para la normal, la asimetría (corrida o binomial negativa)
  const bias = {};
  for (const kind of ['normal', 'count']) bias[kind] = bestOf(train.filter((r) => r.kind === kind), [1, 0.99, 0.98, 0.97, 0.96, 0.95, 0.94, 0.93, 0.92].map((x) => ({ x })), M, (m, c) => ({ ...m, bias: { normal: c.x, count: c.x } })).x;
  const Mb = { ...M, bias };
  const normal = train.filter((r) => r.kind === 'normal');
  const skew = bestOf(normal, [0, 0.03, 0.06, 0.09, 0.12, 0.15, 0.2].map((x) => ({ x })), M, (m, c) => ({ ...m, skew: c.x })).x;
  const nb = bestOf(normal, [0.6, 0.8, 1, 1.2, 1.5].map((x) => ({ x })), M, (m, c) => ({ ...m, nb: c.x })).x;
  const shapes = [['bias', Mb], ['skew', { ...M, skew, bias: { normal: 1, count: bias.count } }], ['nb', { ...M, nb, bias: { normal: 1, count: bias.count } }]];
  const fits = shapes.map(([k, m]) => [k, m, paired(train, (r) => pModel(r, m), (r) => pModel(r, M))]);
  for (const [k, , x] of fits) console.log(`  forma ${k}: train ${x.diff} ± ${x.se}`);
  const [shapeName, Ms] = fits.sort((a, b) => a[2].diff - b[2].diff)[0];
  M = Ms;
  steps.push([shapeName, M]);
  // C. factor de la varianza, por forma
  const vf = {};
  for (const kind of ['normal', 'count']) vf[kind] = bestOf(train.filter((r) => r.kind === kind), (kind === 'normal' ? [0.8, 0.9, 1, 1.1, 1.2] : [0.5, 0.6, 0.7, 0.8, 0.9, 1]).map((x) => ({ x })), M, (m, c) => ({ ...m, vf: { normal: c.x, count: c.x } })).x;
  M = { ...M, vf };
  steps.push(['vf', M]);
  // D. mezcla con la tasa de acierto de la línea
  M = { ...M, blend: bestOf(train, grid({ n: [10, 20, 40, 'all'], beta: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6] }), M, (m, c) => ({ ...m, blend: c })) };
  steps.push(['blend', M]);
  const half = test[Math.floor(test.length / 2)]?.date ?? '';
  const report = (A, B) => {
    const pa = (r) => pModel(r, A), pb = B ? (r) => pModel(r, B) : (r) => r.p;
    return { train: paired(train, pa, pb), test: paired(test, pa, pb), testFirst: paired(test.filter((r) => r.date < half), pa, pb),
      testSecond: paired(test.filter((r) => r.date >= half), pa, pb) };
  };
  const out = { steps: [], half: day(half) };
  let prev = null;
  for (const [name, m] of steps) {
    const x = report(m, prev);
    out.steps.push({ name, model: m, ...x, adopt: -x.test.diff > 2 * x.test.se && -x.train.diff > x.train.se });
    prev = m;
  }
  const full = steps.at(-1)[1];
  out.full = { model: full, ...report(full, null), stats: Object.fromEntries(STATS.map((s) => [s, paired(test.filter((r) => r.stat === s), (r) => pModel(r, full), (r) => r.p)])) };
  // Como en producción: el rival de la foto del lunes (si la vida media elegida es la de la foto).
  if (full.opp?.h === WEEKLY_H) {
    const weeklyM = { ...full, weekly: true };
    out.weekly = { test: paired(test, (r) => pModel(r, weeklyM), (r) => r.p), vsDaily: paired(test, (r) => pModel(r, weeklyM), (r) => pModel(r, full)) };
  }
  // Las constantes de producción, de punta a punta, contra el modelo de antes; y lo que dirían en su propia línea.
  out.current = { model: CURRENT, ...report(CURRENT, null), published: { before: published(test, { opp: null, mix: null }), now: published(test, CURRENT) } };
  out.trainCalibration = Object.fromEntries(['normal', 'count'].map((k) => { const rs = train.filter((r) => r.kind === k);
    return [k, { n: rs.length, prod: r4(avg(rs.map((r) => r.p))), model: r4(avg(rs.map((r) => pModel(r, full)))), over: r4(avg(rs.map((r) => (r.won ? 1 : 0)))) }]; }));
  out.calibration = Object.fromEntries(STATS.map((s) => {
    const rs = test.filter((r) => r.stat === s), pn = rs.map((r) => pModel(r, full));
    return [s, { n: rs.length, prod: r4(avg(rs.map((r) => r.p))), model: r4(avg(pn)), over: r4(avg(rs.map((r) => (r.won ? 1 : 0)))) }];
  }));
  return out;
}

// Prometido contra salido de producción por estadística, para leer el resto.
const calib = (rows) => Object.fromEntries(STATS.map((s) => {
  const rs = rows.filter((r) => r.stat === s);
  return [s, { n: rs.length, said: r4(avg(rs.map((r) => r.p))), over: r4(avg(rs.map((r) => (r.won ? 1 : 0)))),
    logloss: r4(avg(rs.map((r) => -Math.log(r.won ? r.p : 1 - r.p)))) }];
}));

export async function loadLogs(net) {
  await mkdir(CACHE, { recursive: true });
  const inner = net ? globalThis.fetch : async () => new Response('{}', { status: 504 });
  const polite = politeFetch(inner, { dir: CACHE, timeoutMs: 20_000 });
  globalThis.fetch = async (u, i) => { for (let k = 1; ; k++) { try { return await polite(u, i); } catch (err) { if (k === 3) throw err; } } };
  const teams = (await fetchJson('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams'))?.sports?.[0]?.leagues?.[0]?.teams ?? [];
  const athletes = (await mapLimit(teams, 2, (t) => getRoster('nba', t.team.id).catch(() => []))).flat();
  const logs = new Map(), pos = new Map();
  await mapLimit(athletes, 2, async (a) => {
    const l = await getGamelog('nba', a.id, null, { athlete: a }).catch(() => null);
    if (!l) return;
    logs.set(String(a.id), l.games);
    if (a.pos) pos.set(String(a.id), a.pos);
  });
  return { logs, pos };
}

async function main(args) {
  const t0 = Date.now();
  const { logs, pos } = await loadLogs(args.includes('--red'));
  if (logs.size < 300) return console.error(`Solo ${logs.size} game logs en .cache/espn/: correr con --red`);
  const { rows, games } = outlierRows(logs, pos);
  const season = rows.reduce((m, r) => Math.max(m, r.season), 0);
  const train = rows.filter((r) => r.season < season), test = rows.filter((r) => r.season === season);
  console.log(`nba: ${logs.size} jugadores, ${games} partidos; train ${season - 1} ${train.length} líneas, test ${season} ${test.length} líneas (${Math.round((Date.now() - t0) / 1000)} s)`);
  const only = args.find((a) => a.startsWith('--solo='))?.slice(7).split(',');
  const variants = {};
  for (const [name, v] of Object.entries(VARIANTS)) {
    if ((only && !only.includes(name)) || args.includes('--cadena')) continue;
    const f = variants[name] = fitVariant(v, train, test);
    console.log(`${name} ${JSON.stringify(f.params)}: train ${f.train.diff} ± ${f.train.se} (${f.train.n}), test ${f.test.diff} ± ${f.test.se} (${f.test.n} en ${f.test.games} partidos)${f.adopt ? ' → ADOPTAR' : ''}`
      + ` | ${Object.entries(f.stats).map(([s, x]) => `${s} ${x.diff} ± ${x.se}`).join(', ')} (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  if (only) return;
  const stack = fitStack(train, test);
  for (const st of stack.steps) console.log(`${st.name} ${JSON.stringify(st.model[st.name])}: train ${st.train.diff} ± ${st.train.se}, test ${st.test.diff} ± ${st.test.se} (1.ª mitad ${st.testFirst.diff} ± ${st.testFirst.se}, 2.ª ${st.testSecond.diff} ± ${st.testSecond.se})${st.adopt ? ' → ADOPTAR' : ''}`);
  console.log(`completo vs producción: train ${stack.full.train.diff} ± ${stack.full.train.se}, test ${stack.full.test.diff} ± ${stack.full.test.se} (1.ª mitad ${stack.full.testFirst.diff}, 2.ª ${stack.full.testSecond.diff}) | ${Object.entries(stack.full.stats).map(([k, x]) => `${k} ${x.diff} ± ${x.se}`).join(', ')}`);
  const c = stack.current;
  console.log(`PRODUCCIÓN NUEVA vs anterior: train ${c.train.diff} ± ${c.train.se}, test ${c.test.diff} ± ${c.test.se} (1.ª mitad ${c.testFirst.diff} ± ${c.testFirst.se}, 2.ª ${c.testSecond.diff} ± ${c.testSecond.se})`);
  console.log(`en su propia línea, test (dijo/salió) antes → ahora: ${STATS.map((s) => `${s} ${c.published.before[s].said}/${c.published.before[s].over} → ${c.published.now[s].said}/${c.published.now[s].over}`).join(', ')}`);
  if (stack.weekly) console.log(`con la foto semanal: test ${stack.weekly.test.diff} ± ${stack.weekly.test.se} frente a producción; ${stack.weekly.vsDaily.diff} ± ${stack.weekly.vsDaily.se} frente a la diaria`);
  console.log(`calibración train (prod / nuevo / salió): ${Object.entries(stack.trainCalibration).map(([k, x]) => `${k} ${x.prod}/${x.model}/${x.over} (${x.n})`).join(', ')}`);
  console.log(`calibración test (prod / nuevo / salió): ${Object.entries(stack.calibration).map(([k, x]) => `${k} ${x.prod}/${x.model}/${x.over}`).join(', ')}`);
  const e = { at: new Date().toISOString().slice(0, 10), players: logs.size, games, trainSeason: season - 1, testSeason: season,
    through: day(test.at(-1)?.date ?? ''), n: { train: train.length, test: test.length }, production: { test: calib(test) }, variants, stack };
  const old = JSON.parse(await readFile(OUT, 'utf8'));
  await writeFile(OUT, `${JSON.stringify({ ...old, props: { ...old.props, nbaOutlier: e } }, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));

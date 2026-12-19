// Calibración previa de los props (lib/props.mjs) en la NBA con el esquema de línea de producción: bookLine sobre la media
// y la varianza del modelo vigente (PROD = propLine de hoy, sin el factor rival, que mide scripts/props-opp-backtest.mjs).
// Muestra: los 240 jugadores con más minutos de la temporada pasada, cada partido suyo con el game log previo (las dos
// temporadas, como getGamelog en producción; sin fuga). Entran los que promedian ≥ 20 min en sus últimos 10.
// Tres periodos en orden: ajuste (primera mitad de la temporada pasada), prueba (segunda mitad) y reserva (lo que va de la
// temporada actual). Cada variante cambia una sola cosa de PROD y se compara con log-loss pareado por partido en la
// línea de producción y en una escalera de líneas a ±u y ±2u (u ≈ medio desvío): en la línea propia P(Más) ≈ 50 % casi no
// depende de la varianza; la varianza decide cuando la línea es de otro (la de Betano, una personalizada).
// Uso: node scripts/props-backtest.mjs [jugadores=240]. Pide a ESPN en serie y guarda en .cache/espn/ (volver a correr
// reanuda y, con todo en la caché, no usa la red). Escribe docs/accuracy.json → props.nba (conserva .opp y .share).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { propOver, bookLine, MIN_GAMES, NORMAL, PROP_VAR, PROP_CENTER } from '../public/betmath.js';
import { STATS, statOf } from '../public/stats.js';
import { getGamelog } from '../lib/espn.mjs';
import { played, minutesMean } from '../lib/props.mjs';
import { politeFetch } from './backtest.mjs';
import { calibration } from './live-backtest.mjs';

const OUT = new URL('../docs/accuracy.json', import.meta.url);
const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url));
const TOP = (season, n) => `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?season=${season}&seasontype=2&limit=${n}&sort=general.avgMinutes%3Adesc`;
const EPS = 1e-12;
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const avg = (xs) => sum(xs) / xs.length;
const loss = (p, won) => -Math.log(Math.max(won ? p : 1 - p, EPS));
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const blend = (v) => 0.5 * avg(v.slice(0, 10)) + 0.3 * avg(v) + 0.2 * avg(v.slice(0, 5));

export const KEYS = ['pts', 'pra', 'reb', 'ast', '3pm', 'stl', 'blk', 'to'];
export const kindOf = (stat) => (NORMAL.has(stat) ? 'normal' : 'count');
// Una variante: zero (cuenta los partidos de 0 minutos, el bug viejo), center (la varianza alrededor de la media de todos
// los partidos, 'all', o de la media mezclada, 'blend'), factor (× varianza), mean ('blend' o un modelo de minutos de
// MINUTES) y scale (× media). PROD reproduce propLine + playerProps de hoy (test/props-backtest.test.mjs lo comprueba).
export const PROD = Object.fromEntries(['normal', 'count'].map((k) => [k, { zero: false, center: PROP_CENTER, factor: PROP_VAR.basketball[k], mean: 'blend', scale: 1 }]));
// Antes de este backtest: con los partidos de 0 minutos, varianza alrededor de la media de todos y sin factor.
export const BEFORE = { zero: true, center: 'all', factor: 1, mean: 'blend', scale: 1 };

// Modelos de minutos: minutos esperados × tasa por minuto. La tasa mezcla las mismas ventanas que la media (10, todos, 5).
const rate = (ps) => sum(ps.map((p) => p[0])) / sum(ps.map((p) => p[1]));
const rates = (ps) => 0.5 * rate(ps.slice(0, 10)) + 0.3 * rate(ps) + 0.2 * rate(ps.slice(0, 5));
const mins = (ps, n) => avg(ps.slice(0, n).map((p) => p[1]));
export const MINUTES = {
  min5: (ps) => mins(ps, 5) * rates(ps), // minutos de los últimos 5
  min10: (ps) => mins(ps, 10) * rates(ps),
  min5x10: minutesMean, // el de lib/props.mjs (MINUTES_MIX): mitad los últimos 5, mitad los últimos 10
};

// Lo que cada variante necesita del game log previo (games: del más reciente al más viejo) para una estadística.
export function base(games, stat, zero) {
  const gs = zero ? games : games.filter(played);
  const values = gs.map((g) => statOf('basketball', stat, g.stats)).filter((v) => v != null);
  if (values.length < MIN_GAMES || !values.some((v) => v > 0)) return null;
  const all = avg(values), mix = blend(values), ss = (c) => sum(values.map((x) => (x - c) ** 2)) / (values.length - 1);
  const ps = gs.map((g) => [statOf('basketball', stat, g.stats), g.minutes]).filter((p) => p[0] != null && p[1] > 0);
  const out = { blend: mix, all: ss(all), mix: ss(mix) };
  for (const [k, f] of Object.entries(MINUTES)) out[k] = ps.length >= MIN_GAMES ? f(ps) : mix;
  return out;
}
export const moments = (b, spec) => {
  const m = spec.mean === 'blend' ? b.blend : spec.mean.startsWith('half:') ? 0.5 * b.blend + 0.5 * b[spec.mean.slice(5)] : b[spec.mean];
  return { mean: m * spec.scale, variance: spec.factor * (spec.center === 'blend' ? b.mix : b.all) };
};

// Filas: cada partido jugado de la temporada season de cada jugador, por estadística, con su línea de producción y la
// escalera. logs: Map id → partidos de todas las temporadas, del más reciente al más viejo.
// shortcut: sin el boxscore, "los 8 de cada equipo con más minutos" se aproxima con ≥ 20 min en los últimos 10.
export function logRows(logs, season, keys = KEYS) {
  const rows = [];
  for (const [player, all] of logs) {
    for (const g of all) {
      if (g.season !== season || !(g.minutes > 0)) continue;
      const before = all.filter((x) => x.date < g.date);
      if (!before.length || avg(before.slice(0, 10).map((x) => x.minutes ?? 0)) < 20) continue;
      for (const stat of keys) {
        const kind = kindOf(stat), final = statOf('basketball', stat, g.stats);
        const b = final != null && { true: base(before, stat, true), false: base(before, stat, false) };
        if (!b || !b.true || !b.false) continue;
        const { mean, variance } = moments(b.false, PROD[kind]), line = bookLine(kind, mean, variance), p = propOver(kind, mean, variance, line);
        if (p < 0.03 || p > 0.97) continue; // como playerProps
        const u = Math.max(1, Math.round(Math.sqrt(variance) / 2));
        rows.push({ game: g.eventId, date: g.date, player, stat, kind, b, final, line, lines: [-2, -1, 1, 2].map((k) => line + k * u).filter((l) => l > 0) });
      }
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

export const pAt = (row, spec, line = row.line) => {
  const { mean, variance } = moments(row.b[spec.zero], spec);
  return propOver(row.kind, mean, variance, line);
};
// where: 'line' (la de producción) o 'ladder' (la de producción y la escalera). Devuelve [{ game, p, won }].
export const bets = (rows, spec, where) => rows.flatMap((r) => (where === 'line' ? [r.line] : [r.line, ...r.lines])
  .map((l) => ({ game: r.game, p: pAt(r, spec, l), won: r.final > l })));

// Log-loss de a menos b, promedio por partido, con el error estándar entre partidos. Negativo: a es mejor.
export function paired(a, b) {
  const by = new Map();
  a.forEach((x, i) => {
    const g = by.get(x.game) ?? by.set(x.game, { s: 0, n: 0 }).get(x.game);
    g.s += loss(x.p, x.won) - loss(b[i].p, x.won);
    g.n++;
  });
  const d = [...by.values()].map((g) => g.s / g.n), m = avg(d);
  return { diff: m, se: Math.sqrt(sum(d.map((x) => (x - m) ** 2)) / (d.length - 1) / d.length) };
}
const versus = (rows, spec, ref) => Object.fromEntries(['line', 'ladder'].map((w) => [w, paired(bets(rows, spec, w), bets(rows, ref, w))]));

// Variantes de una forma (normal o count): cada una cambia un solo factor de su PROD.
export const FACTORS = { all: [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8], blend: [0.7, 0.8, 0.9, 1, 1.2] };
export function variants(kind) {
  const cur = PROD[kind], out = { before: BEFORE };
  for (const c of ['all', 'blend']) for (const f of FACTORS[c]) out[`var:${c}×${f}`] = { ...cur, center: c, factor: f };
  for (const m of [...Object.keys(MINUTES), ...Object.keys(MINUTES).map((k) => `half:${k}`)]) out[`mean:${m}`] = { ...cur, mean: m };
  for (const s of [0.96, 0.97, 0.98, 0.99, 1.01]) out[`scale:${s}`] = { ...cur, scale: s };
  out['zero:true'] = { ...cur, zero: true };
  return Object.fromEntries(Object.entries(out).filter(([, s]) => JSON.stringify(s) !== JSON.stringify(cur)));
}

// periods: { fit, test, hold } → filas de una estadística. Lo que dice y lo que sale con PROD, y cada variante contra PROD.
export function statEntry(periods) {
  const kind = Object.values(periods).find((rs) => rs.length)[0].kind, cur = PROD[kind];
  const per = (f) => Object.fromEntries(Object.entries(periods).filter(([, rs]) => rs.length).map(([k, rs]) => [k, f(rs)]));
  const now = per((rs) => {
    const line = bets(rs, cur, 'line'), ladder = bets(rs, cur, 'ladder');
    return { n: rs.length, games: new Set(rs.map((r) => r.game)).size, over: avg(line.map((x) => x.won)), said: avg(line.map((x) => x.p)),
      logloss: calibration(line).logloss, ladder: { n: ladder.length, logloss: calibration(ladder).logloss, bins: calibration(ladder).bins } };
  });
  const vs = Object.fromEntries(Object.entries(variants(kind)).map(([name, spec]) => [name, per((rs) => versus(rs, spec, cur))]));
  return { kind, current: cur, ...now, variants: vs };
}

// Corte por partidos (no por filas): los de la primera mitad de la temporada al ajuste y el resto a la prueba.
export function split(rows) {
  const games = [...new Set(rows.map((r) => r.game))], early = new Set(games.slice(0, games.length >> 1));
  return { fit: rows.filter((r) => early.has(r.game)), test: rows.filter((r) => !early.has(r.game)) };
}

export function entry(past, cur, season) {
  const { fit, test } = split(past), all = { fit, test, hold: cur };
  const of = (pick) => Object.fromEntries(Object.entries(all).map(([k, rs]) => [k, rs.filter(pick)]));
  const kinds = Object.fromEntries(['normal', 'count'].map((k) => [k, statEntry(of((r) => r.kind === k))]));
  const stats = Object.fromEntries(KEYS.filter((s) => past.some((r) => r.stat === s)).map((s) => {
    const { variants: _, current: __, ...e } = statEntry(of((r) => r.stat === s));
    return [s, e];
  }));
  const span = (rs) => (rs.length ? { from: rs[0].date.slice(0, 10), to: rs.at(-1).date.slice(0, 10), n: rs.length, games: new Set(rs.map((r) => r.game)).size } : null);
  return { season, scheme: 'bookLine', periods: { fit: span(fit), test: span(test), hold: span(cur) }, kinds, stats };
}

const round = (x) => JSON.parse(JSON.stringify(x, (k, v) => (typeof v === 'number' ? r4(v) : v)));
const pm = (x) => (x ? `${x.diff} ± ${x.se}` : '—');

function report(e) {
  for (const [s, x] of Object.entries(e.stats)) {
    console.log(`${s} (${x.kind}): ` + ['fit', 'test', 'hold'].filter((k) => x[k]).map((k) => `${k} n ${x[k].n}, dice ${x[k].said}, sale ${x[k].over}, ll ${x[k].logloss}`).join(' | '));
  }
  for (const [k, x] of Object.entries(e.kinds)) {
    console.log(`\n${k}: PROD ${JSON.stringify(x.current)}; ` + ['fit', 'test', 'hold'].filter((p) => x[p]).map((p) => `${p} n ${x[p].n}, dice ${x[p].said}, sale ${x[p].over}, escalera ll ${x[p].ladder.logloss}`).join(' | '));
    console.log(`  escalera (prueba): ${x.test.ladder.bins.map((b) => `${b.from}% ${b.said}→${b.hit}`).join(', ')}`);
    for (const [name, v] of Object.entries(x.variants)) {
      console.log(`  ${name.padEnd(18)} línea ${['fit', 'test', 'hold'].map((p) => pm(v[p]?.line)).join(' | ')}  escalera ${['fit', 'test', 'hold'].map((p) => pm(v[p]?.ladder)).join(' | ')}`);
    }
  }
}

// Game logs de las tres temporadas de los n con más minutos de la pasada. null si ESPN cortó.
export async function loadLogs(n, season) {
  await mkdir(CACHE, { recursive: true });
  const polite = politeFetch(globalThis.fetch, { dir: CACHE, inFlight: 1, delayMs: 350, timeoutMs: 15_000 });
  globalThis.fetch = polite; // lib/espn.mjs pide con el fetch global
  const top = await (await polite(TOP(season, n))).json();
  const logs = new Map();
  for (const id of (top.athletes ?? []).map((a) => String(a.athlete.id))) {
    const ls = [];
    for (const s of [season, season - 1, season + 1]) ls.push(await getGamelog('nba', id, s, { athlete: { id } }).then((l) => l.games, () => []));
    if (polite.blocked) return null;
    logs.set(id, [...new Map(ls.flat().map((g) => [g.eventId, g])).values()].sort((a, b) => b.date.localeCompare(a.date)));
  }
  return logs;
}

async function main([n = '240', season = '2026']) {
  const logs = await loadLogs(Number(n), Number(season));
  if (!logs) {
    console.error('ESPN cortó; lo bajado quedó en .cache/espn/ y volver a correr reanuda.');
    process.exitCode = 1;
    return;
  }
  const games = [...logs.values()].flat();
  const zero = games.filter((g) => g.minutes === 0).length;
  const e = round({ ...entry(logRows(logs, Number(season)), logRows(logs, Number(season) + 1), Number(season)), players: logs.size, zeroMinuteGames: { n: zero, of: games.length } });
  console.log(`nba ${e.season}: ${e.players} jugadores; partidos de 0 minutos en los game logs: ${zero} de ${games.length}. Periodos: ${JSON.stringify(e.periods)}`);
  report(e);
  const old = JSON.parse(await readFile(OUT, 'utf8')); // releer justo antes: otros scripts escriben el mismo archivo
  const keep = Object.fromEntries(['share', 'opp'].filter((k) => old.props?.nba?.[k]).map((k) => [k, old.props.nba[k]])); // de otros backtests
  await writeFile(OUT, `${JSON.stringify({ ...old, props: { ...old.props, nba: { ...e, ...keep } } }, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));

// Contexto del partido en los props de la NBA (CONTEXT y SHRINK en lib/props.mjs): ritmo esperado (puntos del equipo),
// paliza esperada, noches seguidas, local/visita, subida de uso por titulares ausentes y encogimiento de los binarios
// (doble-doble). Con los game logs de todas las plantillas (temporada vigente y anterior) reconstruye cada partido sin
// fuga: la línea y la media de propLine con lo anterior al partido, el factor del rival con lo permitido hasta el día
// anterior (como scripts/props-opp-backtest.mjs) y encima cada factor de contexto. El parámetro de cada factor se ajusta
// en la temporada anterior y se evalúa en la vigente (posterior), con log-loss pareado por partido.
// El total y el hándicap esperados salen de un rating simple de puntos a favor y en contra de los últimos 20 partidos de
// cada equipo (sin las líneas históricas de las casas: en producción vendrían de getLines).
// Uso: node scripts/props-context-backtest.mjs [--red]. Sin --red solo lee .cache/espn/. Escribe docs/accuracy.json → props.nbaContext.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchJson, getGamelog, getRoster, mapLimit } from '../lib/espn.mjs';
import { ABSENCE } from '../lib/absences.mjs';
import { propLine, NORMAL, OPP, CONTEXT, SHRINK, oppEvents, oppFactor, withOpp, contextFactor, absentMate } from '../lib/props.mjs';
import { propOver, MAX_P } from '../public/betmath.js';
import { politeFetch } from './backtest.mjs';

const OUT = new URL('../docs/accuracy.json', import.meta.url);
const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url));
const EPS = 1e-12;
const loss = (p, won) => -Math.log(Math.max(won ? p : 1 - p, EPS));
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const avg = (xs) => sum(xs) / xs.length;
const r4 = (x) => Math.round(x * 1e5) / 1e5; // 5 decimales: los efectos son de 1e-4
const day = (d) => d.slice(0, 10);
const HCA = 2.4; // ventaja de local en puntos (margen), para el hándicap esperado
const RATING_GAMES = 20;
const MEMBER_DAYS = 45; // un jugador sigue en el equipo de su último partido hasta este plazo

export const GRID = {
  pace: { key: 'a', values: [0.25, 0.5, 0.75, 1, 1.5] },
  blowout: { key: 'b', values: [0.002, 0.004, 0.006, 0.01], extra: [{ from: 6 }, { from: 9 }, { from: 12 }] },
  b2b: { key: 'c', values: [-0.02, -0.01, 0.01, 0.02, 0.03, 0.05] },
  home: { key: 'h', values: [-0.02, -0.01, 0.01, 0.02, 0.03] },
  usage: { key: 'u', values: [0.25, 0.5, 0.75, 1, 1.5] },
};
export const SHRINK_K = [1, 2, 4, 8, 16];

// Partidos { id, date, homeId, awayId, homePts, awayPts } a partir de los game logs: el equipo de cada lado es el rival
// de los jugadores del otro lado.
export function gamesFrom(logs) {
  const by = new Map();
  for (const games of logs.values()) {
    for (const g of games) {
      if (!g.eventId || g.opp?.id == null || g.teamScore == null || g.oppScore == null) continue;
      const e = by.get(g.eventId) ?? by.set(g.eventId, { id: g.eventId, date: g.date }).get(g.eventId);
      if (g.home) Object.assign(e, { awayId: String(g.opp.id), homePts: g.teamScore, awayPts: g.oppScore });
      else Object.assign(e, { homeId: String(g.opp.id), homePts: g.oppScore, awayPts: g.teamScore });
    }
  }
  return [...by.values()].filter((e) => e.homeId && e.awayId).sort((a, b) => a.date.localeCompare(b.date));
}

// Filas en orden de fecha: { game, date, season, stat, kind, r (propLine), f0 (factor del rival), before (game log previo),
// c (contexto para contextFactor), final, won } y, para el doble-doble, binarias { m, n, won }.
export function contextRows(logs, opp = OPP.nba, abs = ABSENCE.nba) {
  const games = gamesFrom(logs), byId = new Map(games.map((g) => [g.id, g]));
  const played = new Map([...logs].map(([pid, gs]) => [pid, gs.filter((g) => g.minutes > 0 && byId.has(g.eventId))])); // del más reciente al más viejo
  const teamOf = (g) => { const e = byId.get(g.eventId); return g.home ? e.homeId : e.awayId; };
  const events = [...logs.values()].flatMap((gs) => oppEvents(gs, opp.stats)).sort((a, b) => a.date.localeCompare(b.date));
  const lineups = new Map(); // eventId → [{ pid, i (índice en played), g }]
  for (const [pid, gs] of played) gs.forEach((g, i) => (lineups.get(g.eventId) ?? lineups.set(g.eventId, []).get(g.eventId)).push({ pid, i, g }));
  const acc = {}, hist = {}, lastGame = {}, member = new Map(); // member: pid → { team, date }
  const rate = (t) => {
    const h = (hist[t] ?? []).slice(-RATING_GAMES);
    return h.length >= 5 ? { f: avg(h.map((x) => x.f)), a: avg(h.map((x) => x.a)) } : null;
  };
  const rows = [], binary = [];
  let k = 0, gi = 0;
  while (gi < games.length) {
    const d = day(games[gi].date);
    const today = [];
    for (; gi < games.length && day(games[gi].date) === d; gi++) today.push(games[gi]);
    for (; k < events.length && day(events[k].date) < d; k++) {
      const x = events[k], o = ((acc[x.opp] ??= {})[x.stat] ??= { v: 0, e: 0 });
      o.v += x.v;
      o.e += x.e;
    }
    for (const e of today) {
      const [rh, ra] = [rate(e.homeId), rate(e.awayId)];
      const exp = rh && ra ? { home: (rh.f + ra.a) / 2 + HCA / 2, away: (ra.f + rh.a) / 2 - HCA / 2 } : null;
      const line = lineups.get(e.id) ?? [];
      for (const side of [true, false]) {
        const team = side ? e.homeId : e.awayId, here = new Set(line.filter((x) => x.g.home === side).map((x) => x.pid));
        const absent = [];
        for (const [pid, m] of member) {
          if (m.team !== team || here.has(pid) || Date.parse(e.date) - Date.parse(m.date) > MEMBER_DAYS * 86_400_000) continue;
          const x = absentMate(played.get(pid).filter((g) => g.date < e.date), opp.stats, abs);
          if (x) absent.push(x);
        }
        const prev = lastGame[team];
        const c = { teamPts: exp ? (side ? exp.home : exp.away) : null, margin: exp ? (side ? 1 : -1) * (exp.home - exp.away) : null,
          b2b: !!prev && Date.parse(e.date) - Date.parse(prev) < 36 * 3_600_000, home: side, absent };
        for (const { pid, i, g } of line) {
          if (g.home !== side) continue;
          const before = played.get(pid).slice(i + 1);
          if (before.length < 10 || avg(before.slice(0, 10).map((x) => x.minutes ?? 0)) < 20) continue; // titulares y rotación
          for (const s of opp.stats) {
            const values = before.map((x) => x.stats[s]).filter((v) => v != null), final = g.stats[s], kind = NORMAL.has(s) ? 'normal' : 'count';
            const r = final != null && values.some((v) => v > 0) && propLine(values, kind);
            if (!r || r.pOver < 0.03 || r.pOver > 0.97) continue;
            rows.push({ game: e.id, date: e.date, season: g.season, stat: s, kind, r, f0: oppFactor(acc[String(g.opp.id)]?.[s], avg(values.slice(0, 20)), opp), before, c, final, won: final > r.line });
          }
          const dd = before.map((x) => x.stats.dd).filter((v) => v != null);
          const m = dd.length >= 8 ? propLine(dd, 'binary').mean : null;
          // Solo lo que se publica (playerProps): fuera de [1 − MAX_P, MAX_P] no sale cuota y ahí cualquier encogimiento "gana".
          if (g.stats.dd != null && m >= 1 - MAX_P && m <= MAX_P) binary.push({ game: e.id, date: e.date, season: g.season, m, n: dd.length, won: g.stats.dd > 0 });
        }
      }
    }
    for (const e of today) {
      (hist[e.homeId] ??= []).push({ f: e.homePts, a: e.awayPts });
      (hist[e.awayId] ??= []).push({ f: e.awayPts, a: e.homePts });
      lastGame[e.homeId] = lastGame[e.awayId] = e.date;
      for (const { pid, g } of lineups.get(e.id) ?? []) member.set(pid, { team: teamOf(g), date: e.date });
    }
  }
  return { rows, binary, games: games.length };
}

const base = (r) => withOpp(r.r, r.kind, r.f0).pOver;
export const pWith = (r, cfg) => withOpp(r.r, r.kind, r.f0 * contextFactor(r.stat, r.before, r.c, cfg)).pOver;

// Log-loss de a menos b, promedio por partido, con su error estándar. Negativo: a es mejor.
export function paired(rows, pa, pb) {
  const by = new Map();
  for (const r of rows) {
    const g = by.get(r.game) ?? by.set(r.game, { s: 0, n: 0 }).get(r.game);
    g.s += loss(pa(r), r.won) - loss(pb(r), r.won);
    g.n++;
  }
  const d = [...by.values()].map((g) => g.s / g.n), m = avg(d);
  return { games: d.length, n: rows.length, diff: r4(m), se: r4(Math.sqrt(sum(d.map((x) => (x - m) ** 2)) / (d.length - 1) / d.length)) };
}

const only = (name, params) => ({ ...CONTEXT.nba, ...Object.fromEntries(Object.keys(GRID).map((k) => [k, { ...CONTEXT.nba[k], on: false }])), [name]: { ...CONTEXT.nba[name], ...params, on: true } });

// Un factor: el mejor parámetro en train y su resultado en test (todas las estadísticas y cada una).
// adopt: mejora en test por más de 2 errores estándar y en train por más de 1.
export function fitFactor(name, train, test) {
  const g = GRID[name];
  const cands = g.values.flatMap((v) => (g.extra ?? [{}]).map((x) => ({ [g.key]: v, ...x })));
  let best = null;
  for (const params of cands) {
    const cfg = only(name, params), fit = paired(train, (r) => pWith(r, cfg), base);
    if (!best || fit.diff < best.train.diff) best = { params, train: fit };
  }
  const cfg = only(name, best.params);
  const stats = Object.fromEntries(CONTEXT.nba.stats.map((s) => [s, paired(test.filter((r) => r.stat === s), (r) => pWith(r, cfg), base)]));
  const test_ = paired(test, (r) => pWith(r, cfg), base);
  return { ...best, test: test_, stats, adopt: -test_.diff > 2 * test_.se && -best.train.diff > best.train.se }; // también tiene que verse en train: son 5 factores y varias rejillas
}

// Binarios: p = (n·m + k·base) / (n + k) contra m (acotados a [0.01, 0.99] como propOver). base: la de SHRINK (la tasa
// de todos los jugadores de rotación, no solo la de las líneas publicadas).
export function fitShrink(train, test) {
  const b = SHRINK.basketball.dd.base;
  const p = (kk) => (r) => propOver('binary', (r.n * r.m + kk * b) / (r.n + kk), 0, 0.5);
  let best = null;
  for (const kk of SHRINK_K) {
    const fit = paired(train, p(kk), p(0));
    if (!best || fit.diff < best.train.diff) best = { k: kk, train: fit };
  }
  const t = paired(test, p(best.k), p(0));
  return { base: b, said: [r4(avg(train.map((r) => r.m))), r4(avg(test.map((r) => r.m)))], hit: [r4(avg(train.map((r) => (r.won ? 1 : 0)))), r4(avg(test.map((r) => (r.won ? 1 : 0))))], ...best,
    test: t, adopt: -t.diff > 2 * t.se && -best.train.diff > best.train.se };
}

async function loadLogs(net) {
  await mkdir(CACHE, { recursive: true });
  const inner = net ? globalThis.fetch : async () => new Response('{}', { status: 504 });
  const polite = politeFetch(inner, { dir: CACHE, timeoutMs: 20_000 });
  globalThis.fetch = async (u, i) => { for (let k = 1; ; k++) { try { return await polite(u, i); } catch (err) { if (k === 3) throw err; } } };
  const teams = (await fetchJson('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams'))?.sports?.[0]?.leagues?.[0]?.teams ?? [];
  const athletes = (await mapLimit(teams, 2, (t) => getRoster('nba', t.team.id).catch(() => []))).flat();
  const logs = new Map();
  await mapLimit(athletes, 2, async (a) => {
    const l = await getGamelog('nba', a.id, null, { athlete: a }).catch(() => null);
    if (l) logs.set(String(a.id), l.games);
  });
  return logs;
}

async function main(args) {
  const logs = await loadLogs(args.includes('--red'));
  if (logs.size < 300) return console.error(`Solo ${logs.size} game logs en .cache/espn/: correr con --red`);
  const { rows, binary, games } = contextRows(logs);
  const season = Math.max(...rows.map((r) => r.season));
  const split = (xs) => [xs.filter((r) => r.season < season), xs.filter((r) => r.season === season)];
  const [train, test] = split(rows), [btrain, btest] = split(binary);
  const factors = Object.fromEntries(Object.keys(GRID).map((k) => [k, fitFactor(k, train, test)]));
  const dd = fitShrink(btrain, btest);
  const e = { at: new Date().toISOString().slice(0, 10), players: logs.size, games, trainSeason: season - 1, testSeason: season,
    n: { train: train.length, test: test.length }, absentShare: r4(avg(test.map((r) => (r.c.absent.length ? 1 : 0)))), factors, binary: { dd } };
  console.log(`nba: ${logs.size} jugadores, ${games} partidos; train ${season - 1} ${train.length} líneas, test ${season} ${test.length} líneas`);
  for (const [k, f] of Object.entries(factors)) {
    console.log(`${k} ${JSON.stringify(f.params)}: train ${f.train.diff} ± ${f.train.se}, test ${f.test.diff} ± ${f.test.se} (${f.test.games} partidos)${f.adopt ? ' → ADOPTAR' : ''}`
      + ` | ${Object.entries(f.stats).map(([s, x]) => `${s} ${x.diff} ± ${x.se}`).join(', ')}`);
  }
  console.log(`dd (líneas publicables): dijo ${dd.said.join(' / ')}, salió ${dd.hit.join(' / ')}; base ${dd.base}, k ${dd.k}: train ${dd.train.diff} ± ${dd.train.se} (${dd.train.n}), test ${dd.test.diff} ± ${dd.test.se} (${dd.test.n})${dd.adopt ? ' → ADOPTAR' : ''}`);
  const old = JSON.parse(await readFile(OUT, 'utf8'));
  await writeFile(OUT, `${JSON.stringify({ ...old, props: { ...old.props, nbaContext: e } }, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));

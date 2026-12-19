// Props de jugador con línea y cuotas propias: el game log de ESPN de cada jugador da su distribución por estadística.
// Conteos: binomial negativa (Poisson si no hay sobredispersión). Volúmenes altos (puntos): normal.
import { leagueById } from '../public/leagues.js';
import { STATS, statOf } from '../public/stats.js';
import { getEvent, getGames, getGamelog, getInjuries, getRoster, httpError, mapLimit } from './espn.mjs';
import { price, MAX_P } from './pricing.mjs';
import { propOver, propLine, bookLine, MIN_GAMES, NORMAL } from '../public/betmath.js';
import { readFileSync } from 'node:fs';

export { propLine, MIN_GAMES, NORMAL }; // en public/betmath.js: el detalle del navegador calcula la misma línea
export const PER_TEAM = 8; // jugadores por equipo con más minutos (o más partidos)
const NEXT_GAMES = 3; // sin partido: los próximos de la liga (cada partido son ~2 plantillas + 30 game logs)
const IN_FLIGHT = 4; // peticiones a ESPN a la vez (Ruling 12): una ráfaga de cientos acaba en 403
const SITS_OUT = new Set(['Out', 'Suspension']); // del reporte de lesiones: no juega. Day-To-Day puede jugar y sigue
const MAX_FAILED = 0.1; // más plantillas o game logs caídos que esto dejaría la lista a medias en la CDN: mejor un error

// Rival: lo que permitió en cada estadística frente a lo que esperaban los jugadores que lo enfrentaron (la media de sus
// 20 partidos previos). Media del prop × ((v + k·m20) / (e + k·m20))^w. scripts/props-opp-backtest.mjs, NBA 2025-26,
// mitad de prueba: log-loss −0.0018 ± 0.0003 por partido en pts, reb, ast y 3pm (el ajuste local/visita no sumó).
export const OPP = { nba: { w: 0.75, k: 40, stats: ['pts', 'reb', 'ast', '3pm'] } };
const OPP_MIN_PRIOR = 8;

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

// Cada partido jugado del game log (del más reciente al más viejo) como { opp, date, stat, v, e }: v lo que hizo, e su media
// de los 20 previos. Sin OPP_MIN_PRIOR partidos previos con esa estadística no hay expectativa y no cuenta.
export function oppEvents(games, stats) {
  const played = games.filter((g) => g.minutes > 0);
  const out = [];
  played.forEach((g, i) => {
    for (const s of stats) {
      const prev = played.slice(i + 1).map((x) => x.stats[s]).filter((v) => v != null);
      if (g.stats[s] == null || prev.length < OPP_MIN_PRIOR || g.opp?.id == null) continue;
      out.push({ opp: String(g.opp.id), date: g.date, stat: s, v: g.stats[s], e: mean(prev.slice(0, 20)) });
    }
  });
  return out;
}

// { [equipo]: { [stat]: { v, e } } } con los eventos de todos los game logs.
export function oppTotals(events) {
  const t = {};
  for (const x of events) {
    const o = ((t[x.opp] ??= {})[x.stat] ??= { v: 0, e: 0 });
    o.v += x.v;
    o.e += x.e;
  }
  return t;
}

// shortcut: snapshot de scripts/opp-snapshot.mjs (data/opp-<liga>.json), refrescado a mano; sin archivo, factor 1.
const oppSnaps = new Map();
export function oppSnapshot(league) {
  if (!oppSnaps.has(league)) {
    let teams = null;
    try {
      teams = JSON.parse(readFileSync(new URL(`../data/opp-${league}.json`, import.meta.url), 'utf8')).teams ?? null;
    } catch {}
    oppSnaps.set(league, teams);
  }
  return oppSnaps.get(league);
}

export const oppFactor = (tot, m20, { w, k }) => (tot && m20 > 0 ? ((tot.v + k * m20) / (tot.e + k * m20)) ** w : 1);
// Media y varianza escaladas por el factor del rival (conteo: la varianza escala como la media; normal: al cuadrado).
export function withOpp(r, kind, f) {
  if (!r || f === 1 || kind === 'binary') return r;
  const [m, variance] = [r.mean * f, r.variance * (kind === 'normal' ? f * f : f)];
  return { ...r, mean: m, variance, pOver: propOver(kind, m, variance, r.line) };
}

// La línea sale de la media ya ajustada por el rival, como la de Betano (2026-11-04: 100 de 187 líneas iguales, sin el
// rival 93). withOpp no la mueve porque el backtest compara las dos medias en la misma línea.
const recenter = (r, kind) => {
  if (!r || kind === 'binary') return r;
  const line = bookLine(kind, r.mean, r.variance);
  return { ...r, line, pOver: propOver(kind, r.mean, r.variance, line) };
};

// Un partido de 0 minutos (convocado que no entró) no es una muestra de lo que hace el jugador: bajaba la media y la
// línea. Sin el dato de minutos (null) el partido cuenta.
export const played = (g) => g.minutes !== 0;

// Modelo de minutos: minutos esperados (mitad los últimos 5, mitad los últimos 10) × tasa por minuto (mezclada como la
// media: 10, todos, 5). pairs: [valor, minutos] de los partidos jugados, del más reciente al más viejo. La media del prop
// pasa a (1 − MINUTES_MIX)·mezcla + MINUTES_MIX·este. Apagado (0): en scripts/props-backtest.mjs, solo, pierde; mitad y
// mitad gana poco (−0.0004 ± 0.0001 de log-loss en los conteos de la prueba, −0.0005 ± 0.0004 en la normal: no pasa dos
// errores en las dos formas) y fue la mejor de seis variantes probadas (docs/accuracy.json → props.nba).
export const MINUTES_MIX = 0;
export function minutesMean(pairs) {
  if (pairs.length < MIN_GAMES) return null;
  const tot = (ps, i) => ps.reduce((s, p) => s + p[i], 0);
  const rate = (ps) => tot(ps, 0) / tot(ps, 1), mins = (n) => tot(pairs.slice(0, n), 1) / Math.min(n, pairs.length);
  return (0.5 * mins(5) + 0.5 * mins(10)) * (0.5 * rate(pairs.slice(0, 10)) + 0.3 * rate(pairs) + 0.2 * rate(pairs.slice(0, 5)));
}
const withMinutes = (r, games, value, mix) => {
  const m = r && mix > 0 ? minutesMean(games.map((g) => [value(g), g.minutes]).filter((p) => p[0] != null && p[1] > 0)) : null;
  return m == null ? r : { ...r, mean: (1 - mix) * r.mean + mix * m };
};

// Enganche de los factores de contexto (compañero ausente, etc.): ctx.factors = [(stat, log, ctx) => multiplicador de la
// media]. Se multiplican con el del rival y escalan media y varianza como él (withOpp). Sin factores, 1.
export const contextFactor = (ctx, stat, log) => (ctx.factors ?? []).reduce((f, fn) => f * (fn(stat, log, ctx) || 1), 1);

// Props de un jugador a partir de su game log normalizado (lib/espn.mjs → buildGameLog).
// ctx.oppStats: { cfg: OPP[liga], totals: oppTotals del rival } (opcional). ctx.factors: ver contextFactor (opcional).
export function playerProps(log, sport, ctx) {
  const out = [];
  for (const d of STATS[sport] ?? []) {
    if (!d.market) continue;
    const games = log.games.filter(played), value = (g) => statOf(sport, d.key, g.stats);
    const values = games.map(value).filter((v) => v != null);
    if (!values.some((v) => v > 0)) continue;
    const kind = NORMAL.has(d.key) ? 'normal' : d.binary ? 'binary' : 'count'; // binary: 0/1 por partido, solo la línea 0.5
    const o = ctx.oppStats;
    const f = o?.cfg.stats.includes(d.key) ? oppFactor(o.totals?.[d.key], values.length ? mean(values.slice(0, 20)) : 0, o.cfg) : 1;
    const base = kind === 'binary' ? propLine(values, kind) : withMinutes(propLine(values, kind, sport), games, value, ctx.minutesMix ?? MINUTES_MIX);
    const r = recenter(withOpp(base, kind, f * contextFactor(ctx, d.key, log)), kind);
    if (!r || r.pOver < 1 - MAX_P || r.pOver > MAX_P) continue; // casi seguro (p. ej. Under 0.5 tapones): la cuota toca 1.01 y pierde el margen
    for (const [side, p] of [['Over', r.pOver], ['Under', 1 - r.pOver]]) {
      const pr = price(p);
      out.push({
        id: `${ctx.gameId}|${d.market}|${log.athlete.id}|${r.line}|${side}`, league: ctx.league, gameId: ctx.gameId, eventId: ctx.gameId,
        start: ctx.start, player: log.athlete.name ?? ctx.name, athleteId: log.athlete.id, team: ctx.team, opp: ctx.opp,
        market: d.market, stat: d.key, line: r.line, side, p, fair: pr.fair, mean: r.mean, variance: r.variance, kind, n: values.length,
        books: [{ key: 'oddsy', title: 'Oddsy', price: pr.oddsy }],
      });
    }
  }
  return out;
}

export const activity = (log) => {
  const mins = log.games.map((g) => g.minutes).filter(Number.isFinite);
  return mins.length ? mean(mins.slice(0, 10)) : log.games.length;
};

// null = ESPN falló; un 404 (jugador sin game log) queda en undefined y no cuenta como caída.
const gone = (err) => (err?.status === 404 ? undefined : null);
const failed = (xs) => xs.filter((x) => x === null).length > xs.length * MAX_FAILED;
const pre = (games) => games.filter((g) => g.status?.state === 'pre').slice(0, NEXT_GAMES);
// Día siguiente (YYYYMMDD) al último partido del tablero de hoy, o a hoy si está vacío, en Nueva York: ESPN cambia de día
// por la hora de EE. UU.
const nextDay = (games) => {
  const starts = games.map((g) => Date.parse(g.start)).filter(Number.isFinite);
  const day = new Date(starts.length ? Math.max(...starts) : Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  return new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
};
// Los próximos de hoy; de noche, cuando ya empezaron todos, los de mañana (un tablero más).
async function nextGames(league) {
  const today = await getGames(league);
  return pre(today).length ? pre(today) : pre(await getGames(league, nextDay(today)));
}

export async function getProps(league, gameId = null) {
  const lg = leagueById(league);
  if (!lg) throw httpError(400, 'Liga inválida');
  // shortcut: sin partido solo se cubren los próximos NEXT_GAMES de hoy (o de mañana si ya empezaron todos); para más, pedir por partido.
  const games = gameId ? [await getEvent(lg.id, gameId)] : await nextGames(lg.id);
  // Plantillas y después una lista plana de game logs, siempre con a lo sumo IN_FLIGHT pedidos a ESPN.
  const sides = games.flatMap((g) => [[g, g.home, g.away], [g, g.away, g.home]]);
  const rosters = await mapLimit(sides, IN_FLIGHT, ([, t]) => getRoster(lg.id, t.id).catch(gone));
  if (failed(rosters)) throw httpError(502, 'ESPN no devolvió las plantillas');
  // Sin props para quien no juega; el siguiente con más minutos toma su cupo. Si el reporte falla, salen todos.
  const injuries = await getInjuries(lg.id).catch(() => []);
  const out = new Set(injuries.filter((i) => SITS_OUT.has(i.status)).map((i) => String(i.athlete?.id)));
  const jobs = sides.flatMap((_, i) => (rosters[i] ?? []).filter((a) => !out.has(String(a.id))).map((a) => [i, a]));
  const logs = await mapLimit(jobs, IN_FLIGHT, ([, a]) => getGamelog(lg.id, a.id, null, { athlete: a }).catch(gone));
  if (failed(logs)) throw httpError(502, 'ESPN no devolvió los game logs de los jugadores');
  const bySide = sides.map(() => []);
  jobs.forEach(([i], k) => { if (logs[k]?.games.length >= MIN_GAMES) bySide[i].push(logs[k]); });
  const [cfg, snap] = [OPP[lg.id], OPP[lg.id] && oppSnapshot(lg.id)];
  const data = bySide.flatMap((ls, i) => {
    const [g, t, o] = sides[i];
    const oppStats = snap ? { cfg, totals: snap[String(o.id)] } : undefined;
    return ls.sort((a, b) => activity(b) - activity(a)).slice(0, PER_TEAM)
      .flatMap((l) => playerProps(l, lg.sport, { league: lg.id, gameId: g.id, start: g.start, team: t.abbr, opp: o.abbr, oppStats }));
  });
  return { source: 'oddsy', data };
}

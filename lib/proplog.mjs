// Registro de props: congela la línea Oddsy de cada jugador antes de su partido y la cierra con el boxscore de ESPN, para
// medir en producción lo que scripts/props-backtest.mjs mide con game logs. No cabe en pick_log: su id es un pick por
// mercado y partido, dropMissing borraría los props pendientes en cada foto, settle los anularía ("Mercado sin
// calificación") y runLearn los mezclaría con los picks de partido. Va en su tabla, prop_log
// (supabase/migrations/20261219000000_proplog.sql). Sin la tabla o sin Supabase no hace nada: { skipped }.
// POST /api/picklog/props (mismo secreto que el tick); el cron va aparte, como los demás.
import { getGames, getLiveGame } from './espn.mjs';
import { getProps, PROP_V } from './props.mjs';
import { loadReads, withLines } from './betano-read.mjs';
import { getCaja } from './alineacion.mjs';
import { statOf } from '../public/stats.js';
import { leagueById } from '../public/leagues.js';
import { FREEZE_MS, SETTLE_AFTER_MS, VOID_AFTER_MS } from './picklog.mjs';

// Fútbol: las tres ligas donde se midieron los props de jugador. Un partido son unos 60 pedidos a ESPN (100 en frío) y en una
// última fecha hay diez a la misma hora: se congela en los últimos 75 min, cuando ya salió la alineación, y de a POR_TICK por
// liga, turnándose. Son 5 ticks de 15 min: hasta con 15 partidos a la vez cada uno alcanza a quedar.
export const PROP_LEAGUES = ['nba', 'epl', 'laliga', 'colombia'];
const CONGELA = { soccer: 75 * 60_000 }, POR_TICK = { soccer: 3 }, TICK = 15 * 60_000;
export function turno(due, sport, now) {
  const n = POR_TICK[sport] ?? Infinity;
  if (due.length <= n) return due;
  const grupos = Math.ceil(due.length / n), g = Math.floor(now / TICK) % grupos;
  return [...due].sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(g * n, (g + 1) * n);
}
const r4 = (x) => Math.round(x * 1e4) / 1e4;

// Una fila por jugador y estadística (el lado Más de getProps; Menos es 1 − p_over). Todas con las mismas claves.
// v: qué cuenta la hizo (PROP_V), para no juzgar una con las filas de otra. casa: lo que Betano ofrecía al congelar,
// [línea, Más, Menos], o null: sin eso no hay con qué medir cuánto pesar nuestro número (PESO_NUESTRO en lib/app2/jugadores.mjs).
export const propRows = (props, league, casa = []) => props.filter((p) => p.side === 'Over').map((p) => ({
  id: `${league}:${p.gameId}:${p.athleteId}:${p.stat}`, league, gameId: p.gameId, gameStart: p.start, athleteId: String(p.athleteId), player: p.player ?? null,
  team: p.team ?? null, opp: p.opp ?? null, market: p.market, stat: p.stat, kind: p.kind, line: p.line, pOver: r4(p.p), mean: r4(p.mean), variance: r4(p.variance),
  n: p.n, status: 'pendiente', final: null, settledAt: null, v: PROP_V, casa: casaDe(casa, p),
}));
function casaDe(casa, p) {
  const de = (side) => casa.find((x) => x.side === side && x.athleteId === p.athleteId && x.stat === p.stat && x.betano > 1), [mas, menos] = [de('Over'), de('Under')];
  return mas && menos ? [mas.line, mas.betano, menos.betano] : null;
}
// Las columnas v y casa son de supabase/migrations/20261228000200_proplog_v.sql: mientras no esté aplicada, la fila se guarda sin ellas.
async function guarda(db, rows) {
  try { await db.upsertProps(rows); } catch { await db.upsertProps(rows.map(({ v, casa, ...r }) => r)); }
}

// players: boxPlayers del summary, o cajaDe en fútbol. Quien no jugó (sin fila o 0 minutos) anula la apuesta. status: mas | menos | nula.
export function gradeProp(row, players, sport = 'basketball') {
  const pl = players.find((x) => String(x.id) === String(row.athleteId));
  const final = pl && pl.stats.min !== 0 ? statOf(sport, row.stat, pl.stats) : null;
  if (final == null) return { status: 'nula', final: null };
  return { status: final === Number(row.line) ? 'nula' : final > Number(row.line) ? 'mas' : 'menos', final };
}

// Lo prometido contra lo que salió, por estadística: { stat, n, said, over, logloss }.
export function propRecord(rows) {
  const by = new Map();
  for (const r of rows.filter((x) => x.status === 'mas' || x.status === 'menos')) (by.get(r.stat) ?? by.set(r.stat, []).get(r.stat)).push(r);
  return [...by].map(([stat, rs]) => {
    const won = rs.map((r) => r.status === 'mas'), p = rs.map((r) => Number(r.pOver));
    return { stat, n: rs.length, said: r4(p.reduce((s, x) => s + x, 0) / rs.length), over: r4(won.filter(Boolean).length / rs.length),
      logloss: r4(-rs.reduce((s, _, i) => s + Math.log(Math.max(won[i] ? p[i] : 1 - p[i], 1e-12)), 0) / rs.length) };
  });
}

// deps: { db: { upsertProps, pendingProps }, games(league), props(league, gameId), box(league, gameId) → { state, players } }.
export async function runPropsTick(deps, { now = Date.now(), leagues = PROP_LEAGUES } = {}) {
  if (!deps.db?.upsertProps || !deps.db?.pendingProps) return { skipped: 'sin base de datos' };
  let pending;
  try {
    pending = await deps.db.pendingProps(new Date(now - SETTLE_AFTER_MS).toISOString());
  } catch {
    return { skipped: 'sin la tabla prop_log' };
  }
  let frozen = 0, settled = 0;
  for (const league of leagues) {
    const sport = leagueById(league)?.sport, antes = CONGELA[sport] ?? FREEZE_MS;
    const due = turno((await deps.games(league).catch(() => [])).filter((g) => g.status?.state === 'pre' && Date.parse(g.start) > now && Date.parse(g.start) - now <= antes), sport, now);
    for (const g of due) {
      try {
        const data = (await deps.props(league, g.id)).data ?? [], libro = await deps.libro?.().catch(() => null);
        const rows = propRows(data, league, libro ? withLines(data, libro, now) : []);
        await guarda(deps.db, rows);
        frozen += rows.length;
      } catch (err) {
        console.error('proplog: no se congeló', league, g.id, err.message);
      }
    }
  }
  const byGame = new Map();
  for (const r of pending) (byGame.get(`${r.league}|${r.gameId}`) ?? byGame.set(`${r.league}|${r.gameId}`, []).get(`${r.league}|${r.gameId}`)).push(r);
  for (const rows of byGame.values()) {
    const at = new Date(now).toISOString(), late = now - Date.parse(rows[0].gameStart) > VOID_AFTER_MS;
    const box = await deps.box(rows[0].league, rows[0].gameId).catch(() => null);
    const done = box?.state === 'post' ? rows.map((r) => ({ ...r, ...gradeProp(r, box.players, leagueById(r.league)?.sport), settledAt: at }))
      : late ? rows.map((r) => ({ ...r, status: 'nula', final: null, settledAt: at })) : []; // ESPN caído no anula: se reintenta
    if (done.length) await guarda(deps.db, done);
    settled += done.length;
  }
  return { frozen, settled };
}

export const proplogDeps = (db) => ({
  db,
  games: (league) => getGames(league),
  props: (league, gameId) => getProps(league, gameId),
  libro: () => loadReads(db),
  box: async (league, gameId) => {
    if (leagueById(league)?.sport === 'soccer') return getCaja(league, gameId);
    const g = await getLiveGame(league, gameId);
    return { state: g.status?.state, players: g.players ?? [] };
  },
});

// Valor contra el cierre (CLV) de las apuestas que sigue la persona: su cuota contra la última de Betano antes del inicio
// (betano_history, lo mismo que usa el registro de picks). clv = cuota tomada / cierre − 1: positivo si apostó más caro
// de lo que cerró el mercado, la mejor señal de largo plazo de que se apuesta bien aunque se pierda. Basta el cierre: la
// cuota que tomó la persona ya se sabe. Solo ganador,
// hándicap y total de la NBA con cuota propia de la selección; props no (Betano no guarda su historial).
import { closeAt } from './picklog.mjs';

const HOUR = 3_600_000;
const MARKET = { ml: 'ml', spread: 'spread', total: 'ou' };
const NAME = { home: 'Local', away: 'Visitante', Over: 'Más', Under: 'Menos' };
const r4 = (x) => Math.round(x * 1e4) / 1e4;

/** La selección como fila del registro de picks (la forma que entiende closing), o null si no aplica. */
export function rowOf(sel, game) {
  if (!MARKET[sel?.market] || !(Number(sel.odds) > 1) || !game?.home?.name || !game?.away?.name) return null;
  const name = NAME[sel.side];
  if (!name) return null;
  return { gameStart: sel.gameStart ?? game.start, home: game.home.name, away: game.away.name, market: MARKET[sel.market], name, line: sel.market === 'ml' ? null : Number(sel.line), sport: 'basketball' };
}

/** clv de una selección con el historial ya leído; null sin cierre conocido. */
export function selectionClv(sel, game, history, reads = []) {
  const row = rowOf(sel, game);
  const close = row && closeAt(row, history, reads)?.odds;
  return close > 1 ? { close, clv: r4(Number(sel.odds) / close - 1) } : null;
}

/**
 * Agrega close y clv a las selecciones de partidos ya empezados. games: Map id → partido (nombres de los equipos).
 * Un historial caído no rompe la lista: las selecciones quedan como venían.
 */
export async function withBetClv(bets, games, db, now = Date.now()) {
  const sels = bets.flatMap((b) => b.selections ?? []).filter((s) => rowOf(s, games.get(String(s.gameId))) && Date.parse(s.gameStart) < now);
  if (!sels.length || !db?.betanoCloses) return bets;
  const t = sels.map((s) => Date.parse(s.gameStart));
  const desde = new Date(Math.min(...t) - 12 * HOUR).toISOString(), hasta = new Date(Math.max(...t) + HOUR).toISOString();
  const [history, reads] = await Promise.all([db.betanoCloses(desde, hasta, new Date(Math.max(...t)).toISOString()).catch(() => null), db.betanoReads?.(desde, hasta).catch(() => []) ?? []]);
  if (!history?.length) return bets;
  return bets.map((b) => ({ ...b, selections: (b.selections ?? []).map((s) => {
    const c = sels.includes(s) ? selectionClv(s, games.get(String(s.gameId)), history, reads) : null;
    return c ? { ...s, ...c } : s;
  }) }));
}

// Euroliga y EuroCup desde la API pública de la Euroleague (api-live.euroleague.net, sin llave): ESPN no las cubre.
// Una sola petición trae la temporada entera (partidos jugados y por jugar), así que de aquí salen el calendario, los
// resultados para los ratings y el marcador final para calificar los picks. No hay cuotas de casas, plantillas ni
// estadísticas de jugador: la liga sale solo con Partidos y Mejores apuestas (viewsOf en public/app.js).
import { leagueById } from '../public/leagues.js';
import { fetchJson, httpError, TTL } from './espn.mjs';

const API = 'https://api-live.euroleague.net/v2/competitions';
const HOUR = 3_600_000;
const LIVE_MS = 4 * HOUR; // sin marcador final pasado este rato, ya no se muestra «en juego»
const BOGOTA_MS = 5 * HOUR;
const str = (x) => (x == null ? null : String(x));

const L = (league) => {
  const lg = leagueById(league);
  if (lg?.src !== 'euroleague') throw httpError(400, 'Liga sin datos de la Euroleague');
  return lg;
};
// La temporada 2026-27 es E2026 y arranca en julio.
export const seasonOf = (now = Date.now()) => { const d = new Date(now); return d.getUTCFullYear() - (d.getUTCMonth() < 6 ? 1 : 0); };
// Id solo con dígitos (lo validan las rutas): año y código del partido, único dentro de cada competición.
export const gameId = (g) => `${g.season?.year}${String(g.gameCode).padStart(4, '0')}`;
const startOf = (g) => { const t = Date.parse(g.utcDate ?? ''); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const finalOf = (g) => g.played === true && Number.isFinite(g.local?.score) && Number.isFinite(g.road?.score);

function statusOf(g, now) {
  const t = Date.parse(startOf(g) ?? '');
  if (finalOf(g)) return { state: 'post', detail: Object.keys(g.local?.partials?.extraPeriods ?? {}).length ? 'Final (prórroga)' : 'Final', name: 'STATUS_FINAL' };
  if (/postpon|cancel|suspend/i.test(g.gameStatus ?? '')) return { state: 'post', detail: 'Aplazado', name: 'STATUS_POSTPONED' };
  if (!(t <= now)) return { state: 'pre', detail: null, name: 'STATUS_SCHEDULED' };
  // La API no da el marcador en vivo de forma fiable: «en juego» sin puntos hasta que llegue el final.
  return now - t < LIVE_MS ? { state: 'in', detail: 'En juego', name: 'STATUS_IN_PROGRESS' } : { state: 'post', detail: 'Sin resultado', name: 'STATUS_UNKNOWN' };
}

const teamOf = (side, final) => ({
  id: str(side?.club?.code),
  abbr: side?.club?.tvCode ?? side?.club?.code ?? null,
  name: side?.club?.name ?? null,
  logo: /^https:\/\//.test(side?.club?.images?.crest ?? '') ? side.club.images.crest : null,
  record: null,
  score: final ? side.score : null,
  color: null,
});

export function normGame(g, league, now = Date.now()) {
  const status = statusOf(g, now), final = status.name === 'STATUS_FINAL';
  return { id: gameId(g), league, start: startOf(g), status, home: teamOf(g.local, final), away: teamOf(g.road, final), neutral: g.isNeutralVenue === true };
}

// Resultados con la forma de normSchedule (lib/espn.mjs): lo que lee ratingsFromResults.
export const normResults = (rows) => (rows ?? []).filter((g) => finalOf(g) && startOf(g) && g.local?.club?.code && g.road?.club?.code).map((g) => ({
  id: gameId(g), date: startOf(g), homeId: str(g.local.club.code), awayId: str(g.road.club.code), homeScore: g.local.score, awayScore: g.road.score, neutral: g.isNeutralVenue === true,
}));

const near = (rows) => rows.some((g) => { const d = Date.now() - Date.parse(g.utcDate ?? ''); return !finalOf(g) && d > -HOUR && d < LIVE_MS; });
async function season(lg, year, ttl) {
  const json = await fetchJson(`${API}/${lg.code}/seasons/${lg.code}${year}/games?limit=1000`, ttl ?? ((b) => (near(b?.data ?? []) ? TTL.live * 4 : TTL.board)));
  return Array.isArray(json?.data) ? json.data : [];
}
// La temporada vigente; en el receso (julio a septiembre) la nueva puede no estar publicada: la anterior.
async function current(lg, now) {
  const year = seasonOf(now);
  const rows = await season(lg, year).catch(() => []);
  return rows.length ? { year, rows } : { year: year - 1, rows: await season(lg, year - 1) };
}

const bogotaDay = (ms) => new Date(ms - BOGOTA_MS).toISOString().slice(0, 10).replaceAll('-', '');
// date: YYYYMMDD en día de Colombia; sin fecha, hoy.
export async function getGames(league, date, now = Date.now()) {
  const lg = L(league), day = date ?? bogotaDay(now);
  const { rows } = await current(lg, now);
  return rows.filter((g) => startOf(g) && bogotaDay(Date.parse(startOf(g))) === day).map((g) => normGame(g, lg.id, now))
    .sort((a, b) => a.start.localeCompare(b.start));
}

async function rawGame(lg, id, now) {
  const year = Number(String(id).slice(0, 4));
  const rows = year === seasonOf(now) ? (await current(lg, now)).rows : await season(lg, year, TTL.sched).catch(() => []);
  const g = rows.find((x) => gameId(x) === String(id));
  if (!g) throw httpError(404, 'Partido no encontrado en la Euroleague');
  return g;
}
export async function getEvent(league, id, now = Date.now()) {
  const lg = L(league);
  return normGame(await rawGame(lg, id, now), lg.id, now);
}

// La temporada vigente y la anterior: a mitad de temporada, la vigente sola deja ratings ruidosos.
export async function getSeasonResults(league, now = Date.now()) {
  const lg = L(league);
  const { year, rows } = await current(lg, now);
  const prev = await season(lg, year - 1, TTL.sched).catch(() => []);
  return [...normResults(prev), ...normResults(rows)];
}

// Detalle mínimo del partido para la vista (misma forma que normSummary en lo que hay): los últimos 5 de cada lado.
export async function getGame(league, id, now = Date.now()) {
  const lg = L(league);
  const [game, results] = [normGame(await rawGame(lg, id, now), lg.id, now), await getSeasonResults(lg.id, now)];
  const before = results.filter((r) => r.date < game.start).sort((a, b) => b.date.localeCompare(a.date));
  const last = (tid) => before.filter((r) => r.homeId === tid || r.awayId === tid).slice(0, 5).map((r) => {
    const home = r.homeId === tid, pf = home ? r.homeScore : r.awayScore, pa = home ? r.awayScore : r.homeScore;
    return { eventId: r.id, date: r.date, opp: { id: home ? r.awayId : r.homeId, abbr: home ? r.awayId : r.homeId, logo: null }, home, score: `${pf}-${pa}`, result: pf > pa ? 'W' : 'L' };
  });
  const none = { home: [], away: [] };
  return { ...game, injuries: [], rosters: none, starters: null, teamStats: none, teamStatsSeason: null, records: none, ats: null,
    lastFive: { home: last(game.home.id), away: last(game.away.id) }, predictor: null, publicBetting: null };
}

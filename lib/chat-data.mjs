// De dónde saca los datos el asistente. En producción (host = VERCEL_PROJECT_PRODUCTION_URL) le pide al API propio por
// el CDN con las mismas URL que las vistas: sale de la caché compartida, son los números que la gente ve en pantalla y
// una liga fría queda calentándose para la próxima pregunta (igual que servedPicks en lib/picklog.mjs). En local, sin
// host, llama a las funciones directas. No escribe en ninguna parte.
import { leagueById } from '../public/leagues.js';
import { getGames, getInjuries } from './espn.mjs';
import { getMarkets, getPicks, getTennisGames, atpElo } from './markets.mjs';
import { getRankings, getPlayer } from './tennis.mjs';
import { dbFromEnv } from './db.mjs';
import { rutas as app } from './app2/cartelera.mjs';
import { rutas as deJugadores } from './app2/jugadores.mjs';
import { estrellasPorJugar, sinEstrella } from './cuenta/oculta.mjs';

const TIMEOUT_MS = 15_000;

const deApp = (ruta, params) => ({ ...app, ...deJugadores })[ruta].armar({ q: (k) => params[k] ?? null, db: dbFromEnv(), now: Date.now() });

// Las mismas respuestas que las rutas de server.mjs, sin pasar por HTTP. learned y book: el modelo aprendido y la
// lectura de Betano con los que se cotizan los picks.
export const directSource = ({ learned = null, book = null } = {}) => ({
  picks: async (league, date) => sinEstrella(await getPicks(league, { date, model: learned, book }), league, await estrellasPorJugar(dbFromEnv())), // como /api/picks
  games: (league, date) => (leagueById(league)?.sport === 'tennis' ? getTennisGames(league, date) : getGames(league, date)),
  markets: async (league, game, date) => (await getMarkets(league, { game, date, book })).data,
  live: async (liga, id) => (await deApp('partido', { liga, id })).vivo?.enVivo ?? null,
  partido: (liga, id) => deApp('partido', { liga, id }),
  combina: (liga, id, jugadas) => deApp('combina', { liga, id, jugadas }),
  lineas: (liga, partido) => deApp('lineas', { liga, partido }), // las de los jugadores de un partido
  injuries: (league) => getInjuries(league),
  rankings: async () => {
    const [rows, { ratings }] = await Promise.all([getRankings(), atpElo()]);
    return rows.map((r) => ({ ...r, elo: ratings.get(r.player.id)?.all ?? null }));
  },
  tennisPlayer: async (id) => {
    const [p, rows, { ratings }] = await Promise.all([getPlayer(id), getRankings(), atpElo()]);
    return { ...p, points: rows.find((r) => r.player.id === id)?.points ?? null, elo: ratings.get(id) ?? null };
  },
});

// picks devuelve el cuerpo entero ({ data, accuracy }), como getPicks; las demás, solo data.
export function createSource({ host = null, fetch = globalThis.fetch, direct = {}, timeoutMs = TIMEOUT_MS } = {}) {
  if (!host) return { served: false, ...direct };
  const get = async (path, params = {}) => {
    const qs = String(new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')));
    const res = await fetch(`https://${host}${path}${qs ? `?${qs}` : ''}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`${path} respondió ${res.status}`);
    return res.json();
  };
  const data = async (path, params) => (await get(path, params))?.data ?? null;
  return {
    served: true,
    picks: (league, date) => get('/api/picks', { league, date }),
    games: async (league, date) => (await data('/api/games', { league, date })) ?? [],
    markets: (league, game, date) => data('/api/markets', { league, game, date }),
    live: async (liga, id) => (await data('/api/app/partido', { liga, id }))?.vivo?.enVivo ?? null, // lib/en-vivo.mjs
    partido: (liga, id) => data('/api/app/partido', { liga, id }),
    combina: (liga, id, jugadas) => data('/api/app/combina', { liga, id, jugadas }),
    lineas: (liga, partido) => data('/api/app/lineas', { liga, partido }),
    injuries: async (league) => (await data('/api/injuries', { league })) ?? [],
    rankings: async () => (await data('/api/tennis/rankings')) ?? [],
    tennisPlayer: (id) => data('/api/tennis/player', { id }),
    digest: () => data('/api/chat'), // el resumen ya armado por otra instancia (lib/chat-context.mjs)
  };
}

// Picks cerrados del registro (solo lectura, con la consulta paginada que ya tiene lib/db.mjs); sin base, null.
const RECORD_COLS = 'league,sport,market,label,name,line,p,featured,status,score,home,away,game_start';
export const recordRows = (db = dbFromEnv()) => (db ? (since) => db.rowsSince({ since, source: 'live', settled: true, select: RECORD_COLS }) : null);

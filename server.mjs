// Servidor de Oddsy Bet: sirve public/ y hace de proxy a ESPN (partidos, game logs, lesiones, plantillas; sin clave).
// Las cuotas son propias (lib/markets.mjs y lib/props.mjs). Caché en memoria por URL en lib/espn.mjs.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEAGUES, leagueById } from './public/leagues.js';
import { pack, packLog } from './public/stats.js';
import * as espn from './lib/espn.mjs';
import { getProps } from './lib/props.mjs';
import { getMarkets, getPicks, getAccuracy, getTennisGames, tourElo, tennisSource } from './lib/markets.mjs';
import { getRankings, getPlayer } from './lib/tennis.mjs';
import { trackFromEnv } from './lib/track-routes.mjs';
import { currentModel, modelDegraded } from './lib/learn.mjs';
import { picklogFromEnv, sameSecret } from './lib/picklog.mjs';
import { runPropsTick, proplogDeps } from './lib/proplog.mjs';
import { parseBody, rateOk } from './lib/chat.mjs';
import { chatFromEnv } from './lib/chat-service.mjs';
import { dbFromEnv } from './lib/db.mjs';
import { getPhoto, SPORTS as PHOTO_SPORTS } from './lib/photos.mjs';
import { ingest as betanoIngest, loadReads } from './lib/betano-read.mjs';
import { telegramFromEnv } from './lib/telegram.mjs';
import { getMicro } from './lib/micro.mjs';
import { authFromEnv } from './lib/auth.mjs';
import { createGate, SECURITY_HEADERS } from './lib/gate.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

// ---------- validación de parámetros ----------
const RX = {
  // Fecha real: 20261399 cumple \d{8} y ESPN respondería 502.
  date: { test: (v) => /^(19|20)\d{6}$/.test(v) && new Date(Date.UTC(v.slice(0, 4), v.slice(4, 6) - 1, v.slice(6))).toISOString().slice(0, 10).replaceAll('-', '') === v },
  id: /^\d{1,12}$/,
  num: /^-?\d{1,3}(\.\d{1,2})?$/,
  game: /^(ls)?\d{1,12}$/, // ls: partidos del Challenger y del WTA 125 (LiveScore, lib/challenger.mjs)
  ids: /^\d{1,12}(,\d{1,12}){0,39}$/,
  season: /^(19|20)\d\d$/,
  q: /^[\p{L}\p{M}0-9 .'’-]{2,40}$/u,
  name: /^[\p{L}\p{M}0-9 .'’&-]{2,60}$/u, // /api/photo: un nombre de persona o de club
};
const bad = (msg) => espn.httpError(400, msg);
function param(url, name, rx, required = false) {
  const v = url.searchParams.get(name)?.trim(); // antes de validar: q=%20%20 llegaba a ESPN como query=
  if (v == null || v === '') {
    if (required) throw bad(`Falta el parámetro ${name}`);
    return null;
  }
  if (!rx.test(v)) throw bad(`Parámetro inválido: ${name}`);
  return v;
}
function leagueParam(url) {
  const lg = leagueById(url.searchParams.get('league') ?? '');
  if (!lg) throw bad(`Liga inválida. Opciones: ${LEAGUES.map((l) => l.id).join(', ')}`);
  return lg.id;
}
const isTennis = (id) => leagueById(id).sport === 'tennis';
function tourParam(url) {
  const t = url.searchParams.get('tour') ?? 'atp';
  if (t !== 'atp' && t !== 'wta') throw bad('Parámetro inválido: tour (atp o wta)');
  return t;
}
// ?pack=1: respuesta compacta (pack / packLog de public/stats.js). Sin él sale la de siempre, para pestañas con el JS viejo.
const packed = (url) => url.searchParams.get('pack') === '1';
// Rutas de equipos y jugadores de ESPN: no existen para tenis.
function teamLeague(url) {
  const id = leagueParam(url);
  if (isTennis(id)) throw bad('Ruta no disponible para tenis');
  if (leagueById(id).src) throw bad('Ruta no disponible para esta liga');
  return id;
}

// Líneas de la casa (spread = hándicap del local) para cotizar ahí; solo en el detalle de un partido.
const overOf = (url) => {
  const [spread, total] = ['spread', 'total'].map((k) => param(url, k, RX.num));
  return url.searchParams.get('game') ? { ...(spread != null && { spread: Number(spread) }), ...(total != null && { total: Number(total) }) } : {};
};

// Respuesta armada con la base caída (sin Betano o sin lo aprendido): 60 s en la CDN en vez de 30 min. Un Symbol no sale
// en el JSON.
const SHORT = Symbol('caché corta');
const SHORT_S = 60;
const short = (body, bad) => (bad ? { ...body, [SHORT]: true } : body);
// La lectura de Betano guardada (lib/betano-read.mjs) para cotizar en sus líneas; sin base configurada, null.
const betanoBook = async () => { const db = dbFromEnv(); return db ? loadReads(db) : null; };

const ROUTES = {
  '/api/leagues': async () => ({ source: 'espn', data: LEAGUES }),
  '/api/markets': async (url) => {
    const league = leagueParam(url), book = await betanoBook();
    return short(await getMarkets(league, { game: param(url, 'game', RX.game), date: param(url, 'date', RX.date), over: overOf(url), book }), book?.failed);
  },
  '/api/picks': async (url) => {
    const league = leagueParam(url), date = param(url, 'date', RX.date);
    const [model, book] = [await currentModel(), await betanoBook()]; // con lo que aprendió el registro de picks
    return short(await getPicks(league, { date, model, book }), book?.failed || modelDegraded());
  },
  '/api/accuracy': async () => ({ source: 'oddsy', data: getAccuracy() }),
  // Registro de picks de la liga (lib/picklog.mjs); sin Supabase, data null y la vista no lo muestra.
  '/api/record': async (url) => {
    const league = leagueParam(url);
    return { source: 'oddsy', data: picklog() ? await picklog().record(league) : null };
  },
  '/api/games': async (url) => {
    const lg = leagueParam(url);
    const date = param(url, 'date', RX.date);
    return { source: isTennis(lg) ? tennisSource(lg) : leagueById(lg).src ?? 'espn', data: await (isTennis(lg) ? getTennisGames(lg, date) : espn.getGames(lg, date)) };
  },
  '/api/game': async (url) => {
    const lg = leagueParam(url), id = param(url, 'id', RX.id, true); // Euroliga y EuroCup: detalle mínimo de lib/euroleague.mjs
    return leagueById(lg).src ? { source: leagueById(lg).src, data: await espn.getGame(lg, id) } : { source: 'espn', data: await espn.getGame(teamLeague(url), id) };
  },
  '/api/live': async (url) => ({ source: 'espn', data: await espn.getLive(teamLeague(url)) }),
  '/api/plays': async (url) => ({ source: 'espn', data: await espn.getPlays(teamLeague(url), param(url, 'id', RX.id, true)) }),
  // Detalles finos de los dos equipos (lib/micro.mjs): goles por tramo de 15 min o puntos por cuarto en sus últimos partidos.
  '/api/micro': async (url) => ({ source: 'espn', data: await getMicro(teamLeague(url), param(url, 'id', RX.id, true)) }),
  '/api/gamelog': async (url) => ({
    source: 'espn',
    data: await espn.getGamelog(teamLeague(url), param(url, 'athlete', RX.id, true), param(url, 'season', RX.season)),
  }),
  // Varios game logs en una petición: insights y props pedían ~50 por separado. Un jugador que falla queda en null.
  '/api/gamelogs': async (url) => {
    const league = teamLeague(url);
    const ids = [...new Set(param(url, 'ids', RX.ids, true).split(','))];
    const logs = await espn.mapLimit(ids, 2, (id) => espn.getGamelog(league, id).catch(() => null));
    const sport = packed(url) && leagueById(league).sport;
    return { source: 'espn', data: Object.fromEntries(ids.map((id, i) => [id, sport ? packLog(logs[i], sport) : logs[i]])) };
  },
  '/api/roster': async (url) => ({ source: 'espn', data: await espn.getRoster(teamLeague(url), param(url, 'team', RX.id, true)) }),
  '/api/injuries': async (url) => ({ source: 'espn', data: await espn.getInjuries(teamLeague(url)) }),
  '/api/search': async (url) => ({ source: 'espn', data: await espn.searchAthletes(teamLeague(url), param(url, 'q', RX.q, true)) }),
  '/api/props': async (url) => {
    const lg = leagueParam(url);
    const game = param(url, 'game', RX.id);
    if (isTennis(lg) || leagueById(lg).src) return { source: 'oddsy', data: [] }; // sin modelo de props de tenis ni datos de jugador de la Euroleague
    const body = await getProps(lg, game);
    return packed(url) ? { ...body, data: pack(body.data) } : body;
  },
  // Ranking y ficha de jugador de ESPN: ?tour=atp (por defecto) o wta.
  '/api/tennis/rankings': async (url) => {
    const tour = tourParam(url);
    const [rows, { ratings }] = await Promise.all([getRankings(tour), tourElo(tour)]);
    return { source: 'espn', data: rows.map((r) => ({ ...r, elo: ratings.get(r.player.id)?.all ?? null })) };
  },
  '/api/tennis/player': async (url) => {
    const id = param(url, 'id', RX.id, true), tour = tourParam(url);
    const [p, rows, { ratings }] = await Promise.all([getPlayer(id, tour), getRankings(tour), tourElo(tour)]);
    if (!p.player) throw espn.httpError(404, 'Jugador no encontrado');
    return { source: 'espn', data: { ...p, points: rows.find((r) => r.player.id === id)?.points ?? null, elo: ratings.get(id) ?? null } };
  },
};

// Caché compartida en la CDN de Vercel (la memoria de cada instancia no se comparte): los ratings piden un calendario por equipo.
const EDGE_S = { '/api/live': 10, '/api/plays': 10, '/api/games': 15, '/api/game': 15, '/api/markets': 1800, '/api/picks': 1800, '/api/record': 300, '/api/props': 1800, '/api/accuracy': 86400, '/api/tennis/rankings': 3600, '/api/tennis/player': 1800, '/api/micro': 1800 };
const json = (res, status, body, edge = 0) => res.writeHead(status, {
  'content-type': 'application/json; charset=utf-8',
  'x-content-type-options': 'nosniff',
  'cache-control': edge ? `public, max-age=0, s-maxage=${edge}, stale-while-revalidate=${edge * 4}` : 'no-store',
}).end(JSON.stringify(body));

// Seguimiento de apuestas: rutas con POST y cuerpo JSON, siempre no-store. Sin variables de entorno → 503.
let track;
const MAX_BODY = 3 * 1024 * 1024;
export async function readBody(req) {
  if (req.method !== 'POST') return null;
  if (req.body !== undefined) { // Vercel ya lo parseó (y su getter lanza si el JSON es inválido)
    try {
      const b = req.body;
      return typeof b === 'string' || Buffer.isBuffer(b) ? JSON.parse(String(b) || 'null') : b;
    } catch {
      throw espn.httpError(400, 'JSON inválido');
    }
  }
  if (!String(req.headers?.['content-type'] ?? '').includes('application/json')) throw espn.httpError(415, 'Manda el cuerpo en JSON');
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw espn.httpError(413, 'El archivo es muy pesado');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
  } catch {
    throw espn.httpError(400, 'JSON inválido');
  }
}
async function trackRoute(req, res, url) {
  track ??= trackFromEnv() ?? false;
  if (!track) throw espn.httpError(503, 'El seguimiento de apuestas no está configurado');
  const r = await track.handle({ method: req.method, path: url.pathname.slice('/api/track/'.length), query: url.searchParams, headers: req.headers ?? {}, body: await readBody(req) });
  if (r.status === 204) res.writeHead(204, { 'cache-control': 'no-store' }).end();
  else json(res, r.status, r.body);
}

// Registro de picks: el tick (cada 15 min) y el aprendizaje (diario) los dispara pg_cron con el secreto del seguimiento.
let picklogMemo;
const picklog = () => (picklogMemo ??= picklogFromEnv() ?? false);
async function picklogRoute(req, res, url) {
  if (req.method !== 'POST') throw espn.httpError(405, 'Método no permitido');
  if (!picklog()) throw espn.httpError(503, 'El registro de picks no está configurado');
  if (!sameSecret(req.headers?.['x-tick-secret'], picklog().secret)) throw espn.httpError(401, 'Secreto inválido');
  const job = url.pathname.slice('/api/picklog/'.length);
  if (job === 'telegram') { // el canal (lib/telegram.mjs) reusa el secreto del cron del registro
    const tg = telegramFromEnv();
    if (!tg) throw espn.httpError(503, 'El canal de Telegram no está configurado');
    return json(res, 200, await tg.run());
  }
  if (job === 'props') return json(res, 200, await runPropsTick(proplogDeps(dbFromEnv()))); // registro de props (lib/proplog.mjs)
  if (job !== 'tick' && job !== 'learn') throw espn.httpError(404, 'No encontrado');
  json(res, 200, await picklog()[job]());
}

// Foto por nombre (lib/photos.mjs) para cuando los datos no traen imagen: 302 a la imagen en Wikimedia, o 404. Las dos
// respuestas se guardan en el navegador (1 día) y en la CDN; un fallo de Wikidata (corta las ráfagas) sale 404 sin caché
// para que se vuelva a intentar. kind=team busca el escudo de un club en vez de un jugador.
async function photoRoute(res, url) {
  const name = param(url, 'name', RX.name, true);
  const sport = url.searchParams.get('sport'), kind = url.searchParams.get('kind') ?? 'player';
  if (!Object.hasOwn(PHOTO_SPORTS, sport ?? '') || !Object.hasOwn(PHOTO_SPORTS[sport], kind)) throw bad('Parámetro inválido: sport (soccer, basketball o tennis) o kind (player o team)');
  let found;
  try {
    found = await getPhoto(name, sport, kind);
  } catch {
    return json(res, 404, { error: 'No pudimos buscar la foto' });
  }
  const head = (edge) => ({ 'cache-control': `public, max-age=86400, s-maxage=${edge}`, 'x-content-type-options': 'nosniff' });
  if (!found) return res.writeHead(404, { ...head(3 * 86400), 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'Sin foto' }));
  res.writeHead(302, { ...head(30 * 86400), location: found }).end();
}

// Lecturas de Betano: las manda el script lector con el secreto del seguimiento (lib/betano-read.mjs).
async function betanoRoute(req, res, url) {
  if (req.method !== 'POST') throw espn.httpError(405, 'Método no permitido');
  const db = dbFromEnv();
  if (!db || !process.env.TRACK_TICK_SECRET) throw espn.httpError(503, 'Las lecturas de Betano no están configuradas');
  if (!sameSecret(req.headers?.['x-tick-secret'], process.env.TRACK_TICK_SECRET)) throw espn.httpError(401, 'Secreto inválido');
  if (url.pathname !== '/api/betano/ingest') throw espn.httpError(404, 'No encontrado');
  json(res, 200, await betanoIngest(db, (await readBody(req))?.events));
}

// Cuentas (lib/auth.mjs): siempre no-store; las cookies de sesión van en set-cookie.
const clientIp = (req) => String(req.headers?.['x-real-ip'] ?? req.headers?.['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '').split(',')[0].trim();
async function authRoute(req, res, url) {
  const auth = authFromEnv();
  if (!auth) throw espn.httpError(503, 'El inicio de sesión no está configurado');
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') throw espn.httpError(405, 'Método no permitido');
  const r = await auth.handle({ method: req.method, path: url.pathname.slice('/api/auth/'.length), query: url.searchParams, headers: req.headers ?? {}, body: await readBody(req), ip: clientIp(req) });
  const head = { 'cache-control': 'no-store', ...(r.cookies?.length && { 'set-cookie': r.cookies }) };
  if (r.location) return res.writeHead(r.status, { ...head, location: r.location }).end();
  res.writeHead(r.status, {
    ...head,
    'content-type': 'application/json; charset=utf-8',
    ...(r.download && { 'content-disposition': `attachment; filename="${r.download}"` }),
  }).end(JSON.stringify(r.body));
}

export async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/auth/')) return await authRoute(req, res, url);
    if (url.pathname.startsWith('/api/track/')) return await trackRoute(req, res, url);
    if (url.pathname.startsWith('/api/picklog/')) return await picklogRoute(req, res, url);
    if (url.pathname.startsWith('/api/betano/')) return await betanoRoute(req, res, url);
    if (url.pathname === '/api/chat') {
      if (req.method === 'GET' || req.method === 'HEAD') { // el resumen del día: lo leen el chat (por la CDN) y las sugerencias de la burbuja
        const data = await chatFromEnv().digest();
        return json(res, 200, { source: 'oddsy', data }, data?.text ? 600 : 0); // uno vacío (base caída) no se guarda
      }
      if (req.method !== 'POST') throw espn.httpError(405, 'Método no permitido');
      const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress).split(',')[0].trim();
      if (!rateOk(ip)) throw espn.httpError(429, 'Demasiados mensajes seguidos. Espera un minuto.');
      let raw = '';
      req.setEncoding('utf8'); // sin esto, un carácter multibyte partido entre trozos se corrompe
      for await (const c of req) if ((raw += c).length > 20_000) throw espn.httpError(413, 'Mensaje muy largo');
      json(res, 200, await chatFromEnv().reply(parseBody(raw)));
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw espn.httpError(405, 'Método no permitido');
      if (url.pathname === '/api/photo') return await photoRoute(res, url);
      const route = ROUTES[url.pathname];
      if (!route) throw espn.httpError(404, 'No encontrado');
      const body = await route(url);
      json(res, 200, body, body?.[SHORT] ? SHORT_S : EDGE_S[url.pathname] ?? 300);
      return;
    }
    const file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC + path.sep)) throw Object.assign(new Error('Prohibido'), { status: 403 });
    const content = await readFile(file).catch(() => {
      throw Object.assign(new Error('No encontrado'), { status: 404 });
    });
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'public, max-age=0, must-revalidate',
      'x-content-type-options': 'nosniff',
    }).end(content);
  } catch (err) {
    const status = err.status || (err instanceof URIError ? 400 : 502);
    json(res, status, { error: err.status ? err.message : status === 400 ? 'Ruta inválida' : 'Error al consultar los datos' });
    if (status >= 500) console.error(`${url.pathname} → ${status}:`, err.status ? err.message : err); // sin la query: solo ruta y mensaje
  }
}

// Lo que sirve Vercel (api/**) y el servidor local: el candado de sesión (lib/gate.mjs) delante de handler y las
// cabeceras de seguridad en toda respuesta. En Vercel el mismo candado corre antes en middleware.js; aquí es la segunda
// barrera. Los tests llaman a handler directo.
let gate;
const toHeaders = (h = {}) => new Headers(Object.entries(h).filter(([, v]) => v != null).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v)]));
export async function app(req, res) {
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (status, headers = {}) => writeHead(status, { ...SECURITY_HEADERS, ...headers });
  gate ??= createGate();
  const url = new URL(req.url, 'http://localhost');
  const denied = await gate({ method: req.method, pathname: url.pathname, headers: toHeaders(req.headers) });
  if (denied) return res.writeHead(denied.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(denied.body));
  return handler(req, res);
}

// En Vercel solo se importa app (api/[...path].mjs); en local se levanta el servidor.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) http.createServer(app).listen(PORT, '127.0.0.1', () => {
  console.log(`Oddsy Bet en http://localhost:${PORT} — partidos y estadísticas: ESPN · cuotas y props: modelo propio`);
});

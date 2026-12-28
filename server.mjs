// Servidor de Oddsy Bet: sirve public/ y hace de proxy a ESPN (partidos, game logs, lesiones, plantillas; sin clave).
// Las cuotas son propias (lib/markets.mjs y lib/props.mjs). Caché en memoria por URL en lib/espn.mjs.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants as Z } from 'node:zlib';
import { LEAGUES, leagueById } from './public/leagues.js';
import { pack, packLog } from './public/stats.js';
import * as espn from './lib/espn.mjs';
import { getProps } from './lib/props.mjs';
import { getMarkets, getPicks, getAccuracy, getTennisGames, tourElo, tennisSource } from './lib/markets.mjs';
import { getRankings, getPlayer } from './lib/tennis.mjs';
import { trackFromEnv } from './lib/track-routes.mjs';
import { currentModel, modelDegraded } from './lib/learn.mjs';
import { runShadowTick, getShadowReport, shadowDeps } from './lib/shadow.mjs';
import { runVigia, ultimaVigia, vigiaDeps } from './lib/vigia.mjs';
import { conLoDicho, picklogFromEnv, sameSecret } from './lib/picklog.mjs';
import { runPropsTick, proplogDeps } from './lib/proplog.mjs';
import { parseBody } from './lib/chat.mjs';
import { rateOk } from './lib/ratelimit.mjs';
import { flags } from './lib/flags.mjs';
import { chatFromEnv } from './lib/chat-service.mjs';
import { dbFromEnv } from './lib/db.mjs';
import { getPhoto, SPORTS as PHOTO_SPORTS } from './lib/photos.mjs';
import { ingest as betanoIngest, loadReads, withLines } from './lib/betano-read.mjs';
import { telegramFromEnv } from './lib/telegram.mjs';
import { getMicro } from './lib/micro.mjs';
import { authFromEnv } from './lib/auth.mjs';
import { createGate, headersFor } from './lib/gate.mjs';
import { getCalibration } from './lib/calibration.mjs';
import { pedir as pedirApp } from './lib/app2/index.mjs';
import { ES_WEB, rutaWeb, seCayo } from './lib/web/index.mjs';
import { cuentaFromEnv } from './lib/cuenta/index.mjs';
import { estrellasPorJugar, sinEstrella } from './lib/cuenta/oculta.mjs';
import { tickJuego, tickCalor } from './lib/cuenta/tick.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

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
    const r = await getPicks(league, { date, model, book }), db = dbFromEnv();
    // Lo ya jugado muestra lo que se dijo ese día; si el registro no carga, esos partidos salen sin pronóstico, no con otro.
    const data = db ? await conLoDicho(db, league, r.data).catch(() => null) : r.data;
    return short({ ...r, data: data ?? r.data.map((g) => (g.fin ? { ...g, picks: [] } : g)) }, book?.failed || modelDegraded() || !data);
  },
  '/api/accuracy': async () => ({ source: 'oddsy', data: getAccuracy() }),
  // «Cuando Oddsy dice X %, acertó Y %»: deciles del backtest publicado (docs/accuracy-bins.json); null sin datos de la liga.
  '/api/calibration': async (url) => ({ source: 'oddsy', data: await getCalibration(leagueParam(url)) }),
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
    const [body, book] = await Promise.all([getProps(lg, game), betanoBook()]);
    const data = withLines(body.data, book);
    return short({ ...body, data: packed(url) ? pack(data) : data }, book?.failed);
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
const EDGE_S = { '/api/live': 10, '/api/plays': 10, '/api/games': 15, '/api/game': 15, '/api/markets': 1800, '/api/picks': 1800, '/api/record': 300, '/api/props': 1800, '/api/accuracy': 86400, '/api/calibration': 86400, '/api/tennis/rankings': 3600, '/api/tennis/player': 1800, '/api/micro': 1800 };
// ETag débil del cuerpo: el navegador (y el service worker) vuelve con If-None-Match y recibe un 304 sin cuerpo si nada
// cambió (las listas de partidos pesan cientos de KB y se piden cada 15 s).
const etagOf = (text) => `W/"${createHash('sha1').update(text).digest('base64url').slice(0, 27)}"`;
const json = (res, status, body, edge = 0, req = null) => {
  const text = JSON.stringify(body);
  const head = {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'cache-control': edge ? `public, max-age=0, s-maxage=${edge}, stale-while-revalidate=${edge * 4}` : 'no-store',
  };
  if (status === 200 && edge) {
    head.etag = etagOf(text);
    if (req?.headers?.['if-none-match'] === head.etag) return res.writeHead(304, head).end();
  }
  res.writeHead(status, head).end(text);
};

// Caché compartida en Supabase (api_cache) para lo que más cuesta armar: una instancia recién arrancada (sin la memoria de
// lib/espn.mjs) la lee en vez de recalcular, y el precalentado la deja lista. Solo respuestas completas (sin SHORT).
// La clave solo lleva los parámetros que esa ruta lee, codificados: con ?x=basura no se guardan copias nuevas y un nombre
// raro no puede escribir en la clave de otro pedido.
const L2 = { '/api/picks': ['date', 'league'], '/api/markets': ['date', 'game', 'league', 'spread', 'total'], '/api/props': ['game', 'league'] };
const l2Key = (url) => `${url.pathname}?${L2[url.pathname].map((k) => [k, url.searchParams.get(k)?.trim()]).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}${url.searchParams.get('pack') === '1' ? '&pack=1' : ''}`;
async function cached(url, compute) {
  const db = Object.hasOwn(L2, url.pathname) ? dbFromEnv() : null;
  if (!db) return compute();
  const key = l2Key(url);
  const hit = await db.cacheGet(key).catch(() => null);
  if (hit) return hit;
  const body = await compute();
  if (!body?.[SHORT]) db.cacheSet(key, body, EDGE_S[url.pathname] ?? 300).catch(() => {}); // sin esperar: no frena la respuesta
  return body;
}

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
  if (job === 'shadow') return json(res, 200, await runShadowTick(shadowDeps(dbFromEnv(), { key: process.env.GEMINI_API_KEY, enabled: () => flags().get('ai_shadow') }))); // señales en sombra (lib/shadow.mjs)
  if (job === 'shadow-report') return json(res, 200, await getShadowReport(dbFromEnv()));
  const t0 = Date.now(), left = () => Date.now() - t0 < 50_000; // contra los 60 s de Vercel
  if (job === 'warm') { const w = await warm(); return json(res, 200, { ...w, v2: await tickCalor({ db: dbFromEnv(), left }) }); } // precalentado (cron cada 30 min)
  if (job !== 'tick' && job !== 'learn') throw espn.httpError(404, 'No encontrado');
  const r = await picklog()[job]();
  json(res, 200, job === 'tick' ? { ...r, v2: await tickJuego({ db: dbFromEnv(), left }), vigia: left() ? await runVigia(vigiaDeps(dbFromEnv())).catch((err) => ({ error: err.message })) : null } : r);
}

// Oddsy 2.0: datos públicos (/api/app/*, lib/app2) y lo de cada persona (/api/cuenta/*, lib/cuenta; siempre no-store).
async function appRoute(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw espn.httpError(405, 'Método no permitido');
  const { cuerpo, cdn } = await pedirApp(url, { ip: clientIp(req) });
  json(res, 200, cuerpo, cdn, req);
}
async function cuentaRoute(req, res, url) {
  const cuenta = cuentaFromEnv();
  if (!cuenta) throw Object.assign(espn.httpError(503, 'Las cuentas no están configuradas'), { code: 'sin-auth' });
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') throw espn.httpError(405, 'Método no permitido');
  const r = await cuenta.handle({ method: req.method, path: url.pathname.slice('/api/cuenta/'.length), query: url.searchParams, headers: req.headers ?? {}, body: await readBody(req), ip: clientIp(req) });
  res.writeHead(r.status, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', ...(r.cookies?.length && { 'set-cookie': r.cookies }) }).end(JSON.stringify(r.body));
}

// Precalentado: arma los picks de hoy de las ligas de warm_leagues (flag remoto) y los deja en la caché compartida, para
// que la primera persona de la mañana no espere a que se calculen. De a dos ligas: ESPN bloquea las ráfagas.
async function warm() {
  const leagues = (await flags().get('warm_leagues')).filter((id) => leagueById(id));
  const out = { leagues: leagues.length, ok: 0, failed: [] };
  await espn.mapLimit(leagues, 2, async (league) => {
    const url = new URL(`http://localhost/api/picks?league=${league}`);
    try {
      const db = dbFromEnv();
      const body = await ROUTES['/api/picks'](url);
      if (db && !body?.[SHORT]) await db.cacheSet(l2Key(url), body, EDGE_S['/api/picks']);
      out.ok++;
    } catch (err) {
      out.failed.push(`${league}: ${err.message}`);
    }
  });
  espn.logEvent('warm', out);
  return out;
}

// ---------- telemetría del cliente (public/vitals.js) ----------
const int = (v, max) => (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= max ? Math.round(Number(v)) : null);
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
async function telemetryRoute(req, res, url) {
  if (req.method !== 'POST') throw espn.httpError(405, 'Método no permitido');
  const ip = String(req.headers?.['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '').split(',')[0].trim();
  if (!(await rateOk(`tel:${ip}`, { max: 30, windowS: 300 }))) return res.writeHead(204).end();
  const b = (await readBody(req)) ?? {};
  const db = dbFromEnv();
  const base = { route: text(b.route, 80) || '#/', standalone: b.standalone === true };
  if (db) {
    const row = url.pathname === '/api/rum'
      ? { ...base, net: text(b.net, 10) || null, width: int(b.w, 10000), lcp: int(b.lcp, 120000), cls: Number.isFinite(Number(b.cls)) ? Math.min(10, Math.max(0, Number(b.cls))) : null, inp: int(b.inp, 60000), ttfb: int(b.ttfb, 120000) }
      : { ...base, message: text(b.message, 300) || '(sin mensaje)', stack: text(b.stack, 1500) || null };
    await (url.pathname === '/api/rum' ? db.insertRum(row) : db.insertError(row)).catch(() => {});
  } else if (url.pathname === '/api/errors') espn.logEvent('client_error', { route: base.route, message: text(b.message, 300) });
  res.writeHead(204, { 'cache-control': 'no-store' }).end();
}

// ---------- salud: fuentes, base y modelo ----------
async function health() {
  const db = dbFromEnv();
  const t0 = Date.now();
  const dbOk = db ? await db.ping().then(() => true, () => false) : null;
  const sources = Object.fromEntries([...espn.sources].map(([host, s]) => [host, { ok: s.ok, fail: s.fail, open: espn.sourceOpen(host), lastMs: s.lastMs, lastError: s.lastError, lastAt: s.lastAt && new Date(s.lastAt).toISOString() }]));
  const degraded = modelDegraded() || dbOk === false || Object.values(sources).some((s) => s.open);
  return {
    status: degraded ? 'degraded' : 'ok',
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'local',
    region: process.env.VERCEL_REGION ?? null,
    db: dbOk === null ? 'sin configurar' : dbOk ? 'ok' : 'caída',
    dbMs: db ? Date.now() - t0 : null,
    model: modelDegraded() ? 'sin lo aprendido (valores por defecto)' : 'ok',
    vigia: await ultimaVigia(db), // formato de ESPN y mercados que dejaron de cumplir (lib/vigia.mjs); no cambia status
    sources,
  };
}

// ---------- En vivo por SSE ----------
// Una conexión abierta hasta ~50 s (Vercel corta a los 60): manda los partidos en juego cada 10 s, solo si cambiaron.
// EventSource se reconecta solo al cerrarse; con el flag live_sse apagado, responde 204 y la vista vuelve a preguntar.
const SSE_TICK_MS = 10_000, SSE_LIFE_MS = 50_000;
async function liveStream(req, res, url) {
  const league = teamLeague(url);
  if (!(await flags().get('live_sse'))) return res.writeHead(204, { 'cache-control': 'no-store' }).end();
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' });
  let last = '', closed = false;
  req.on?.('close', () => { closed = true; });
  const started = Date.now();
  res.write(`retry: 3000\n\n`);
  while (!closed && Date.now() - started < SSE_LIFE_MS) {
    try {
      const data = JSON.stringify({ source: 'espn', data: await espn.getLive(league) });
      if (data !== last) { res.write(`event: live\ndata: ${data}\n\n`); last = data; } else res.write('event: ping\ndata: 1\n\n'); // sin cambios: la vista sabe que la conexión sigue viva
    } catch (err) {
      res.write(`event: problem\ndata: ${JSON.stringify({ error: err.status ? err.message : 'Error al consultar los datos' })}\n\n`);
    }
    await new Promise((r) => setTimeout(r, SSE_TICK_MS));
  }
  res.end();
}

// ---------- vista previa de enlaces compartidos (/p/<liga>/<vista>) ----------
// WhatsApp y Telegram no ejecutan JavaScript ni leen el #: esta página trae título, descripción e imagen (Open Graph) y
// manda a la persona a la vista real de la app. vercel.json reescribe /p/* aquí.
const VIEW_TITLES = { picks: 'Mejores apuestas', games: 'Partidos', live: 'En vivo', props: 'Props', insights: 'Tendencias', popular: 'Populares' };
const escHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function sharePage(res, url) {
  const [lgId, view, id] = (url.searchParams.get('path') ?? url.pathname.replace(/^\/p\//, '')).split('/').filter(Boolean);
  const lg = leagueById(lgId ?? '');
  if (lgId && !lg) return res.writeHead(302, { location: '/', 'cache-control': 'public, max-age=300' }).end(); // una liga que no existe: a la portada
  const v = Object.hasOwn(VIEW_TITLES, view ?? '') ? view : 'picks';
  const hash = lg ? `#/${lg.id}/${v}${id && /^\d{1,12}$/.test(id) ? `/${id}` : ''}` : '#/nba/picks';
  const title = lg ? `${VIEW_TITLES[v]} · ${lg.title} | Oddsy Bet` : 'Oddsy Bet';
  const desc = 'Estadísticas reales, cuotas propias y las mejores apuestas del día. +18, juega con responsabilidad.';
  const origin = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'oddsybet.vercel.app'}`;
  const html = `<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><title>${escHtml(title)}</title>
<meta name="description" content="${escHtml(desc)}"><meta property="og:type" content="website"><meta property="og:site_name" content="Oddsy Bet">
<meta property="og:title" content="${escHtml(title)}"><meta property="og:description" content="${escHtml(desc)}">
<meta property="og:image" content="${origin}/icons/compartir.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:url" content="${origin}/p/${escHtml(lg?.id ?? 'nba')}/${v}">
<meta name="twitter:card" content="summary_large_image"><meta http-equiv="refresh" content="0;url=/clasica.html${escHtml(hash)}"><link rel="canonical" href="${origin}/clasica.html${escHtml(hash)}">
</head><body><a href="/clasica.html${escHtml(hash)}">Abrir ${escHtml(title)}</a></body></html>`;
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300, s-maxage=86400', 'x-content-type-options': 'nosniff' }).end(html);
}

// ---------- páginas para buscadores (/pronosticos, /partido, /guias…, /sitemap.xml) ----------
// HTML completo hecho aquí (lib/web/): lo leen Google y las IA sin ejecutar JavaScript. vercel.json las reescribe a /api/web.
async function webRoute(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw espn.httpError(405, 'Método no permitido');
  const ruta = url.pathname === '/api/web' ? url.searchParams.get('ruta') ?? '/' : url.pathname;
  const r = await rutaWeb(ruta, { ip: clientIp(req) }).catch((e) => { console.error('web →', e.status ?? '', e.message); return seCayo(e); });
  const head = { 'cache-control': r.cdn ? `public, max-age=0, s-maxage=${r.cdn}, stale-while-revalidate=${r.cdn < 60 ? 60 : 3600}` : 'no-store', 'x-content-type-options': 'nosniff' };
  if (r.location) return res.writeHead(r.status, { ...head, location: r.location }).end();
  res.writeHead(r.status, { ...head, ...(r.status >= 429 && { 'retry-after': '60' }), 'content-type': r.xml ? 'application/xml; charset=utf-8' : 'text/html; charset=utf-8' }).end(r.xml ?? r.html);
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

const SLOW_REQ_MS = 3000;
// Cuentas (lib/auth.mjs): siempre no-store; las cookies de sesión van en set-cookie. Sin configurar: 503 con
// code 'sin-auth', y la app esconde «Mi cuenta» (session.js).
const clientIp = (req) => String(req.headers?.['x-real-ip'] ?? req.headers?.['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '').split(',')[0].trim();
async function authRoute(req, res, url) {
  const auth = authFromEnv();
  if (!auth) throw Object.assign(espn.httpError(503, 'El inicio de sesión no está configurado'), { code: 'sin-auth' });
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

// La dirección pedida, o null si no se entiende («//», «http://[»): sin esto, una sola petición así tumbaba el servidor.
const urlDe = (req) => { try { return new URL(req.url, 'http://localhost'); } catch { return null; } };
const urlMala = (res) => json(res, 400, { error: 'Dirección inválida' });
export async function handler(req, res) {
  const url = urlDe(req);
  if (!url) return urlMala(res);
  url.searchParams.delete('...path'); // lo agrega Vercel por el nombre api/[...path].mjs: con él, la caché compartida nunca coincidía con lo precalentado
  const t0 = Date.now();
  // Log estructurado de las rutas lentas (sin query: puede traer nombres o ids): se ven y se filtran en los logs de Vercel.
  res.once?.('finish', () => { const ms = Date.now() - t0; if (ms > SLOW_REQ_MS && url.pathname !== '/api/live/stream') espn.logEvent('slow_request', { path: url.pathname, status: res.statusCode, ms }); });
  // /api/v2/*: la misma API con la respuesta compacta (pack) por defecto, en vez del parámetro ?pack=1 de compatibilidad.
  if (url.pathname.startsWith('/api/v2/')) {
    url.pathname = `/api/${url.pathname.slice('/api/v2/'.length)}`;
    if (!url.searchParams.has('pack')) url.searchParams.set('pack', '1');
  }
  try {
    if (url.pathname.startsWith('/api/auth/')) return await authRoute(req, res, url);
    if (url.pathname.startsWith('/api/cuenta/')) return await cuentaRoute(req, res, url);
    if (url.pathname.startsWith('/api/app/')) return await appRoute(req, res, url);
    if (url.pathname === '/api/rum' || url.pathname === '/api/errors') return await telemetryRoute(req, res, url);
    if (url.pathname === '/api/health') { const h = await health(); return json(res, h.status === 'ok' ? 200 : 503, h); }
    // Lo que la app necesita saber de los flags remotos (sin exponer los demás).
    if (url.pathname === '/api/config') { const f = await flags().all(); return json(res, 200, { source: 'oddsy', data: { liveSse: !!f.live_sse, rumSample: Number(f.rum_sample) || 0 } }, 60, req); }
    if (url.pathname === '/api/live/stream') return await liveStream(req, res, url);
    if (url.pathname.startsWith('/p/') || url.pathname === '/api/og') return sharePage(res, url);
    if (url.pathname === '/api/web' || ES_WEB.test(url.pathname)) return await webRoute(req, res, url);
    if (url.pathname.startsWith('/api/track/')) return await trackRoute(req, res, url);
    if (url.pathname.startsWith('/api/picklog/')) return await picklogRoute(req, res, url);
    if (url.pathname.startsWith('/api/betano/')) return await betanoRoute(req, res, url);
    if (url.pathname === '/api/chat') {
      if (req.method === 'GET' || req.method === 'HEAD') { // el resumen del día: lo leen el chat (por la CDN) y las sugerencias de la burbuja
        const db = dbFromEnv(), data = await db?.cacheGet('chat:resumen').catch(() => null) ?? await chatFromEnv().digest();
        if (db && data?.text) db.cacheSet('chat:resumen', data, 600).catch(() => {}); // armarlo en frío tarda más de 3 s
        return json(res, 200, { source: 'oddsy', data }, data?.text ? 600 : 0); // uno vacío (base caída) no se guarda
      }
      if (req.method !== 'POST') throw espn.httpError(405, 'Método no permitido');
      const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress).split(',')[0].trim();
      if (!(await rateOk(`chat:${ip}`))) throw espn.httpError(429, 'Demasiados mensajes seguidos. Espera un minuto.');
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
      let body = await cached(url, () => route(url));
      if (url.pathname === '/api/picks') { // el registro pide todas (todo=1 con el secreto); a los demás no les llega la jugada estrella
        if (url.searchParams.has('todo') && sameSecret(req.headers?.['x-tick-secret'], process.env.TRACK_TICK_SECRET)) return json(res, 200, body);
        body = sinEstrella(body, leagueParam(url), await estrellasPorJugar(dbFromEnv()));
        body = { ...body, data: body.data?.map(({ entradas, ...g }) => (g.x?.in ? { ...g, x: { ...g.x, in: undefined } } : g)) ?? null }; // lo que entró en la cuenta es solo para el registro
      }
      json(res, 200, body, body?.[SHORT] ? SHORT_S : EDGE_S[url.pathname] ?? 300, req);
      return;
    }
    const file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC + path.sep)) throw Object.assign(new Error('Prohibido'), { status: 403 });
    const content = await readFile(file).catch(() => {
      throw Object.assign(new Error('No encontrado'), { status: 404 });
    });
    // Los archivos solo los sirve este servidor en local y en la CI (en Vercel, la CDN, que ya comprime): comprimidos, Lighthouse
    // mide lo que de verdad viaja.
    const type = TYPES[path.extname(file)] || 'application/octet-stream', br = /^text\/|json|svg/.test(type) && /\bbr\b/.test(String(req.headers?.['accept-encoding'] ?? ''));
    res.writeHead(200, { 'content-type': type, 'cache-control': 'public, max-age=0, must-revalidate', 'x-content-type-options': 'nosniff', ...(br && { 'content-encoding': 'br', vary: 'accept-encoding' }) })
      .end(br ? await promisify(brotliCompress)(content, { params: { [Z.BROTLI_PARAM_QUALITY]: 4 } }) : content);
  } catch (err) {
    const status = err.status || (err instanceof URIError ? 400 : 502);
    json(res, status, { error: err.status ? err.message : status === 400 ? 'Ruta inválida' : 'Error al consultar los datos', ...(err.status && typeof err.code === 'string' && { code: err.code }) });
    if (status >= 500) console.error(`${url.pathname} → ${status}:`, err.status ? err.message : err); // sin la query: solo ruta y mensaje
  }
}

// Lo que sirve Vercel (api/**) y el servidor local: el candado (lib/gate.mjs: control de origen de los POST siempre; la
// sesión solo con REQUIRE_LOGIN=1) delante de handler, y las cabeceras de seguridad en toda respuesta. Los tests
// llaman a handler directo.
let gate;
const toHeaders = (h = {}) => new Headers(Object.entries(h).filter(([, v]) => v != null).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v)]));
export async function app(req, res) {
  const writeHead = res.writeHead.bind(res), url = urlDe(req);
  if (!url) return urlMala(res);
  res.writeHead = (status, headers = {}) => writeHead(status, { ...headersFor(url.pathname), ...headers });
  gate ??= createGate();
  const denied = await gate({ method: req.method, pathname: url.pathname, headers: toHeaders(req.headers) });
  if (denied) return res.writeHead(denied.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(denied.body));
  return handler(req, res);
}

// En Vercel solo se importa app (api/[...path].mjs); en local se levanta el servidor.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) http.createServer(app).listen(PORT, '127.0.0.1', () => {
  console.log(`Oddsy Bet en http://localhost:${PORT} — partidos y estadísticas: ESPN · cuotas y props: modelo propio`);
});

// Plataforma: ajustes y juego responsable (public/prefs.js), avisos (public/quiet.js y el tick), calibración, CLV de las
// apuestas, build, flags, límite de peticiones, telemetría y las rutas nuevas del servidor. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normSettings, american, formatOdds, kellyStake, pausedFor, stakedToday, overLimit, dataSaverOn, exportBackup, parseBackup, cop } from '../public/prefs.js';
import { fraccion, repartir } from '../public/betmath.js';
import { inQuiet, normNotify, shouldNotify } from '../public/quiet.js';
import { calibrationOf } from '../lib/calibration.mjs';
import { rowOf, selectionClv } from '../lib/bet-clv.mjs';
import { bundleCss, stampSw, splitSheets, linkSheets } from '../scripts/build.mjs';
import { createFlags, DEFAULTS } from '../lib/flags.mjs';
import { rateOk } from '../lib/ratelimit.mjs';
import { routeOf, inpOf } from '../public/vitals.js';
import { wrap } from '../public/sharecard.js';
import { runTick } from '../lib/tick.mjs';
import { ACTIVE } from '../lib/track.mjs';
import { dbFromEnv } from '../lib/db.mjs';
import { createTrack } from '../lib/track-routes.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// ---------- ajustes ----------
test('normSettings: rellena lo que falta y descarta lo inválido', () => {
  const d = normSettings(undefined);
  assert.equal(d.oddsFormat, 'decimal');
  assert.equal(d.theme, 'dark');
  assert.equal(d.bankroll, null);
  assert.deepEqual(d.notify, { start: true, progress: true, final: true, quietFrom: null, quietTo: null });
  const s = normSettings({ oddsFormat: 'fraccional', theme: 'light', bankroll: '500000', kelly: 3, dailyLimit: -5, sessionMins: 9999, favorites: ['nba', 'nba', '<x>', 7], notify: { progress: false, quietFrom: '23', quietTo: 30 } });
  assert.equal(s.oddsFormat, 'decimal');
  assert.equal(s.theme, 'light');
  assert.equal(s.bankroll, 500000);
  assert.equal(s.kelly, 0.25);
  assert.equal(s.dailyLimit, null);
  assert.equal(s.sessionMins, 60);
  assert.deepEqual(s.favorites, ['nba']);
  assert.deepEqual(s.notify, { start: true, progress: false, final: true, quietFrom: 23, quietTo: null });
});

test('cuota americana y formato', () => {
  assert.equal(american(2.5), '+150');
  assert.equal(american(2), '+100');
  assert.equal(american(1.8), '-125');
  assert.equal(american(1), '—');
  assert.equal(formatOdds(1.857), '1.86');
  assert.equal(formatOdds(1.857, 'american'), '-117');
  assert.equal(formatOdds(null, 'american'), '—');
  assert.match(cop(150000), /150\.000/);
});

test('kellyStake: fracción de Kelly con tope del 2 % y solo con ventaja', () => {
  assert.equal(kellyStake({ p: 0.5, odds: 1.9, bankroll: 1e6 }), null); // sin ventaja
  // Antes 20.000 y 15.000: Kelly tomaba nuestra p como exacta. Ahora se encoge por lo que la p se equivoca (3 puntos).
  const k = kellyStake({ p: 0.55, odds: 2.0, bankroll: 1e6, frac: 0.25 }); // ventaja 0.10, ¼ → tope 0.02 × 0.01/(0.01 + 0.0036)
  assert.ok(Math.abs(k.fraction - 0.02 * 0.01 / 0.0136) < 1e-9);
  assert.equal(k.stake, 14700);
  const small = kellyStake({ p: 0.53, odds: 2.0, bankroll: 1e6, frac: 0.25 }); // ventaja 0.06 = el error (0.03 × 2): la mitad de 0.015
  assert.equal(small.stake, 7500);
  assert.equal(kellyStake({ p: 0.6, odds: 2, bankroll: 0 }), null);
});

test('repartir: las del mismo partido no pasan del tope de una sola y las del día, del 5 % del banco', () => {
  const j = (partido, p = 0.7) => ({ p, odds: 2, partido }), suma = (xs) => xs.reduce((s, x) => s + x, 0), una = fraccion(0.7, 2);
  assert.ok(una > 0.019 && una <= 0.02); // ventaja muy grande: casi no se encoge
  assert.deepEqual(repartir([j('a')]), [una]); // una sola: igual que sin repartir
  assert.ok(Math.abs(suma(repartir([j('a'), j('a'), j('a')])) - una) < 1e-12);
  assert.ok(Math.abs(suma(repartir(['a', 'b', 'c', 'd'].map((g) => j(g)))) - 0.05) < 1e-12);
  assert.deepEqual(repartir([j('a'), j('b', 0.4)]), [una, 0]); // sin ventaja: nada
  assert.deepEqual(repartir([]), []);
});

test('juego responsable: pausa, lo apostado hoy y el tope', () => {
  const now = Date.parse('2026-12-20T15:00:00Z');
  assert.equal(pausedFor(now, {}), 0);
  assert.equal(pausedFor(now, { pausedUntil: '2026-12-21T15:00:00Z' }), 86_400_000);
  assert.equal(pausedFor(now, { pausedUntil: '2026-12-19T15:00:00Z' }), 0);
  const r = { staked: { '2026-12-20': 40000, '2026-12-19': 99999 } };
  assert.equal(stakedToday(now, r), 40000);
  assert.equal(overLimit(10000, { limit: 50000, now, r }), false);
  assert.equal(overLimit(10001, { limit: 50000, now, r }), true);
  assert.equal(overLimit(1e9, { limit: null, now, r }), false);
});

test('ahorro de datos: el ajuste manda; en automático, Save-Data o 2G', () => {
  const s = (dataSaver) => normSettings({ dataSaver });
  assert.equal(dataSaverOn(s('on'), {}), true);
  assert.equal(dataSaverOn(s('off'), { connection: { saveData: true } }), false);
  assert.equal(dataSaverOn(s('auto'), { connection: { saveData: true } }), true);
  assert.equal(dataSaverOn(s('auto'), { connection: { effectiveType: 'slow-2g' } }), true);
  assert.equal(dataSaverOn(s('auto'), { connection: { effectiveType: '4g' } }), false);
});

test('respaldo: exporta sin el secreto de los avisos y valida al restaurar', () => {
  const data = { picks: [{ id: 'a' }], league: 'nba', settings: { theme: 'light' }, track: { deviceId: 'x', secret: 's' } };
  const b = exportBackup((k) => data[k], Date.parse('2026-12-20T00:00:00Z'));
  assert.equal(b.app, 'oddsy');
  assert.ok(!('track' in b.data));
  const back = parseBackup(JSON.stringify(b));
  assert.deepEqual(back.picks, [{ id: 'a' }]);
  assert.equal(back.settings.theme, 'light');
  assert.equal(back.settings.oddsFormat, 'decimal'); // normalizado
  assert.throws(() => parseBackup('{"app":"otra"}'), /no es un respaldo/);
  assert.throws(() => parseBackup('no json'), /no es un respaldo/);
  assert.deepEqual(parseBackup({ app: 'oddsy', version: 1, data: { picks: 'x', league: 5 } }), {});
});

// ---------- avisos ----------
test('inQuiet: franjas normales y que cruzan la medianoche', () => {
  assert.equal(inQuiet(3, null, 7), false);
  assert.equal(inQuiet(3, 7, 7), false);
  assert.equal(inQuiet(23, 23, 7), true);
  assert.equal(inQuiet(6, 23, 7), true);
  assert.equal(inQuiet(7, 23, 7), false);
  assert.equal(inQuiet(14, 13, 15), true);
  assert.equal(inQuiet(15, 13, 15), false);
});

test('shouldNotify: tipos apagados, silencio en la zona horaria del celular y el final siempre pasa', () => {
  const at = Date.parse('2026-12-20T05:00:00Z'); // 00:00 en Bogotá, 06:00 en Madrid
  const quiet = { quietFrom: 23, quietTo: 7, tz: 'America/Bogota' };
  assert.equal(shouldNotify(quiet, 'progress', at), false);
  assert.equal(shouldNotify(quiet, 'final', at), true);
  assert.equal(shouldNotify({ ...quiet, tz: 'Europe/Madrid' }, 'progress', at), false); // 06:00: aún en silencio
  assert.equal(shouldNotify({ ...quiet, tz: 'Asia/Tokyo' }, 'progress', at), true); // 14:00
  assert.equal(shouldNotify({ start: false }, 'start', at), false);
  assert.equal(shouldNotify({ final: false }, 'final', at), false);
  assert.equal(shouldNotify(null, 'progress', at), true);
  assert.equal(normNotify({ tz: 'Nada/Inventada' }).tz, 'America/Bogota');
  assert.equal(normNotify({ tz: 'x"; drop' }).tz, 'America/Bogota');
});

// El tick con una base en memoria: silenciada, horas de silencio y el número del ícono.
const live = (id, state = 'in') => ({ id, league: 'nba', start: '2026-11-03T02:00:00Z', status: { state, detail: null, name: null },
  home: { id: '1', abbr: 'DEN', name: 'Denver Nuggets', score: state === 'post' ? 110 : 100 }, away: { id: '2', abbr: 'LAL', name: 'Los Angeles Lakers', score: 95 },
  period: 4, clock: state === 'post' ? 0 : 372, progress: state === 'post' ? 1 : 0.87, winProb: null, players: [{ id: '9', name: 'Nikola Jokić', teamId: '1', stats: { min: 30, pf: 1, pts: state === 'post' ? 30 : 24 } }] });
const bet = (id, o = {}) => ({ id, status: 'en_juego', notified: { start: true }, device: { id: 'd1', subscription: { endpoint: 'https://fcm.googleapis.com/x' }, prefs: {} },
  selections: [{ id: `s-${id}`, betId: id, gameId: 'g1', gameStart: '2026-11-03T02:00:00Z', market: 'prop', stat: 'pts', athleteId: '9', athleteName: 'Nikola Jokić',
    side: 'Over', line: 24.5, odds: null, label: 'Jokić · Más de 24.5 puntos', prior: null, status: 'en_juego', current: 18, state: {} }], ...o });
function memDb(bets) {
  const store = new Map(bets.map((b) => [b.id, structuredClone(b)]));
  return { takeLease: async () => true, releaseLease: async () => {}, activeBets: async () => [...store.values()].filter((b) => ACTIVE.has(b.status)).map((b) => structuredClone(b)),
    saveSelections: async () => {}, saveBet: async ({ id, status, notified }) => Object.assign(store.get(id), { status, notified }), deleteDevice: async () => {} };
}
const pusher = () => { const sent = []; return { sent, send: async (_, msg) => { sent.push(msg); return { ok: true }; } }; };
const NOW = Date.parse('2026-11-03T04:00:00Z'); // 23:00 en Bogotá

test('tick: avance con silencio de 22 a 7 no sale; el final sí, con bet, final y el número del ícono', async () => {
  const prefs = { quietFrom: 22, quietTo: 7, tz: 'America/Bogota' };
  const push = pusher();
  const r = await runTick({ db: memDb([bet('b1', { device: { id: 'd1', subscription: {}, prefs } })]), push, liveGame: async () => live('g1'), now: NOW });
  assert.equal(push.sent.length, 0);
  assert.equal(r.quiet, 1);
  const push2 = pusher();
  await runTick({ db: memDb([bet('b1', { device: { id: 'd1', subscription: {}, prefs } }), bet('b2', { selections: [] , status: 'pendiente' })]), push: push2, liveGame: async () => live('g1', 'post'), now: NOW });
  assert.equal(push2.sent.length, 1);
  assert.equal(push2.sent[0].kind, 'final');
  assert.equal(push2.sent[0].final, true);
  assert.equal(push2.sent[0].bet, 'b1');
  assert.equal(push2.sent[0].active, 1); // queda b2 en juego en ese celular
});

test('tick: una apuesta silenciada no avisa del avance pero sí del final', async () => {
  const push = pusher();
  await runTick({ db: memDb([bet('b1', { notified: { start: true, muted: true } })]), push, liveGame: async () => live('g1'), now: NOW });
  assert.equal(push.sent.length, 0);
  await runTick({ db: memDb([bet('b1', { notified: { start: true, muted: true } })]), push, liveGame: async () => live('g1', 'post'), now: NOW });
  assert.equal(push.sent.length, 1);
});

test('rutas: POST mute y POST prefs con la autenticación del celular', async () => {
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  const calls = [];
  const db = {
    getDevice: async (id) => (id === 'dev' ? { id, secretHash: sha('sec'), lastSeenAt: new Date().toISOString() } : null),
    touchDevice: async () => {},
    muteBet: async (dev, id) => { calls.push(['mute', dev, id]); return id === 'b1'; },
    savePrefs: async (dev, prefs) => { calls.push(['prefs', dev, prefs]); },
  };
  const t = createTrack({ db, push: {}, readTicket: null, nba: {}, limits: {} });
  const headers = { 'x-device-id': 'dev', 'x-device-secret': 'sec' };
  assert.equal((await t.handle({ method: 'POST', path: 'mute', headers, body: { id: 'b1' } })).status, 204);
  assert.equal((await t.handle({ method: 'POST', path: 'mute', headers, body: { id: 'b9' } })).status, 404);
  assert.equal((await t.handle({ method: 'POST', path: 'mute', headers: { ...headers, 'x-device-secret': 'otro' }, body: { id: 'b1' } })).status, 401);
  const r = await t.handle({ method: 'POST', path: 'prefs', headers, body: { notify: { progress: false, quietFrom: 22, quietTo: 7, tz: 'America/Bogota', extra: 'x' } } });
  assert.equal(r.status, 200);
  assert.deepEqual(calls.at(-1), ['prefs', 'dev', { start: true, progress: false, final: true, quietFrom: 22, quietTo: 7, tz: 'America/Bogota' }]);
});

// ---------- calibración y CLV ----------
test('calibrationOf: junta los mercados por decil y deja fuera los deciles chicos', () => {
  const rows = calibrationOf({ ml: { 5: [100, 55, 60], 9: [3, 2.8, 3] }, ou: { 5: [100, 52, 50], 6: [40, 26, 28] } });
  assert.deepEqual(rows.map((r) => [r.from, r.n]), [[0.5, 200], [0.6, 40]]);
  assert.equal(rows[0].predicted, 107 / 200);
  assert.equal(rows[0].actual, 110 / 200);
  assert.deepEqual(calibrationOf(null), []);
});

test('CLV de una apuesta: su cuota contra la última lectura de Betano antes del inicio', () => {
  const game = { id: '401', start: '2026-11-03T02:00:00Z', home: { name: 'Denver Nuggets' }, away: { name: 'Los Angeles Lakers' } };
  const sel = { market: 'ml', side: 'home', odds: 1.9, gameId: '401', gameStart: game.start };
  assert.deepEqual(rowOf(sel, game), { gameStart: game.start, home: 'Denver Nuggets', away: 'Los Angeles Lakers', market: 'ml', name: 'Local', line: null, sport: 'basketball' });
  assert.equal(rowOf({ ...sel, market: 'prop' }, game), null);
  assert.equal(rowOf({ ...sel, odds: null }, game), null);
  const g = (ml) => ({ start: Date.parse(game.start), teams: ['Denver Nuggets', 'Los Angeles Lakers'], ml });
  const history = [
    { key: 'k', readAt: '2026-11-02T20:00:00Z', game: g([2.0, 1.85]) }, // la toma (3 h antes)
    { key: 'k', readAt: '2026-11-03T01:30:00Z', game: g([1.8, 2.05]) }, // el cierre
  ];
  const c = selectionClv(sel, game, history);
  assert.ok(c, 'encuentra el cierre');
  assert.equal(c.close, 1.8);
  assert.equal(c.clv, Math.round((1.9 / 1.8 - 1) * 1e4) / 1e4);
});

// ---------- build ----------
test('build: junta las hojas en orden, reescribe las url() y estampa el service worker', () => {
  const html = '<head>\n  <link rel="stylesheet" href="css/fonts.css" />\n  <link rel="stylesheet" href="styles.css" />\n  <link rel="manifest" href="m" />\n</head>';
  const files = { 'css/fonts.css': '@font-face{src:url(../fonts/a.woff2)}', 'styles.css': 'body{background:url("img/x.png")} a{background:url(data:image/png;base64,AA)}' };
  const b = bundleCss(html, (f) => files[f], () => 'css/bundle.x.css');
  assert.deepEqual(b.hrefs, ['css/fonts.css', 'styles.css']);
  assert.equal((b.html.match(/stylesheet/g) ?? []).length, 1);
  assert.match(b.html, /href="css\/bundle\.x\.css"/);
  assert.match(b.html, /rel="manifest"/);
  assert.ok(b.css.indexOf('font-face') < b.css.indexOf('body'));
  assert.match(b.css, /url\(\.\.\/fonts\/a\.woff2\)/);
  assert.match(b.css, /url\("\.\.\/img\/x\.png"\)/);
  assert.match(b.css, /url\(data:image\/png;base64,AA\)/);
  const sw = "const VERSION = 'dev';\nconst PRECACHE = ['/', '/offline.html'];\n";
  assert.equal(stampSw(sw, 'abc', ['app.js', 'offline.html']), "const VERSION = 'abc';\nconst PRECACHE = [\"/\",\"/app.js\",\"/offline.html\"];\n");
});

test('build: las hojas de las vistas van aparte sin cambiar la cascada, y no bloquean el primer pintado', () => {
  const hrefs = ['css/fonts.css', 'styles.css', 'css/props.css', 'css/games.css', 'css/app.css'];
  const { core, views } = splitSheets(hrefs, (h) => h === 'css/props.css' || h === 'css/games.css');
  assert.deepEqual(core, ['css/fonts.css', 'styles.css', 'css/app.css']);
  assert.deepEqual(views, ['css/props.css', 'css/games.css', 'css/app.css']); // app.css pisaba a las vistas: sigue al final
  assert.deepEqual(splitSheets(['a.css', 'b.css'], () => false), { core: ['a.css', 'b.css'], views: [] });
  const html = '<head>\n  <link rel="stylesheet" href="styles.css" />\n  <link rel="stylesheet" href="css/props.css" />\n</head>';
  const out = linkSheets(html, 'css/bundle.a.css', 'css/views.b.css');
  assert.match(out, /<link rel="stylesheet" href="css\/bundle\.a\.css" \/>/);
  assert.match(out, /<link rel="preload" href="css\/views\.b\.css" as="style" \/>/);
  assert.match(out, /<link rel="stylesheet" href="css\/views\.b\.css" media="print" data-views \/>/);
  assert.equal((out.match(/rel="stylesheet"/g) ?? []).length, 2);
});

test('el service worker trae los marcadores que estampa el build', async () => {
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /^const VERSION = '[^']*';$/m);
  assert.match(sw, /^const PRECACHE = \[[^\]]*\];$/m);
});

// ---------- flags y límite de peticiones ----------
test('flags: valores de la base sobre los por defecto, un minuto de memoria y la base caída no rompe', async () => {
  let t = 0, loads = 0, fail = false;
  const f = createFlags({ load: async () => { loads++; if (fail) throw new Error('caída'); return { live_sse: false }; }, now: () => t });
  assert.equal(await f.get('live_sse'), false);
  assert.equal(await f.get('rum_sample'), DEFAULTS.rum_sample);
  t = 30_000; await f.get('live_sse');
  assert.equal(loads, 1);
  t = 61_000; fail = true;
  assert.equal(await f.get('live_sse'), false); // lo último leído
  assert.equal(await createFlags().get('warm_leagues'), DEFAULTS.warm_leagues);
});

test('rateOk: usa la base si está; si falla, el límite en memoria', async () => {
  const keys = [];
  assert.equal(await rateOk('chat:1', { db: { rateHit: async (k) => { keys.push(k); return false; } } }), false);
  assert.deepEqual(keys, ['chat:1']);
  assert.equal(await rateOk('chat:2', { db: { rateHit: async () => { throw new Error('x'); } } }), true);
  assert.equal(await rateOk('chat:3', { db: null }), true);
});

// ---------- telemetría y tarjeta ----------
test('vitals: ruta sin datos e INP de las interacciones', () => {
  assert.equal(routeOf('#/nba/props/123?x=1'), '#/nba/props');
  assert.equal(routeOf('#/ajustes'), '#/ajustes');
  assert.equal(routeOf(''), '#/');
  assert.equal(inpOf([]), null);
  assert.equal(inpOf([40, 200, 80]), 200);
  assert.equal(inpOf(Array.from({ length: 100 }, (_, i) => i)), 97); // p98 con muchas
});

test('tarjeta para compartir: parte el texto y corta con …', () => {
  const ctx = { measureText: (s) => ({ width: s.length * 10 }) };
  assert.deepEqual(wrap(ctx, 'uno dos tres cuatro', 80), ['uno dos', 'tres', 'cuatro']);
  assert.deepEqual(wrap(ctx, 'a b c d e f g h', 30, 2), ['a b', 'c…']);
  assert.deepEqual(wrap(ctx, '', 50), []);
});

// ---------- servidor ----------
async function call(path, { method = 'GET', headers = {}, body } = {}) {
  const { handler } = await import('../server.mjs');
  let status, head, out = '';
  const req = { url: path, method, headers, ...(body !== undefined && { body }), socket: { remoteAddress: '1.1.1.1' }, on() {} };
  await handler(req, { writeHead(s, h) { status = s; head = h ?? {}; return this; }, write(c) { out += c; }, end(c) { if (c) out += c; }, once() {} });
  return { status, head, body: out };
}

test('servidor: health, config, calibración, v2 y la vista previa de los enlaces', async () => {
  const h = await call('/api/health');
  assert.equal(h.status, 200);
  assert.equal(JSON.parse(h.body).status, 'ok');
  const c = JSON.parse((await call('/api/config')).body);
  assert.deepEqual(c.data, { liveSse: true, rumSample: 0.2 });
  const cal = JSON.parse((await call('/api/calibration?league=nba')).body);
  assert.ok(cal.data.rows.length > 0);
  assert.equal((await call('/api/calibration?league=xx')).status, 400);
  assert.equal((await call('/api/v2/leagues')).status, 200);
  const og = await call('/p/nba/props');
  assert.equal(og.status, 200);
  assert.match(og.body, /og:title" content="Props · NBA \| Oddsy Bet"/);
  assert.match(og.body, /url=\/(clasica\.html)?#\/nba\/props"/); // las rutas #/liga/vista viven en la versión clásica (/ también las manda allá)
  assert.match(og.body, /og:image" content="[^"]*\/icons\/compartir\.png"/); assert.match(og.body, /twitter:card" content="summary_large_image"/); // la tarjeta grande, no el ícono
  const evil = await call('/p/%3Cscript%3E/x');
  assert.equal(evil.status, 302); assert.equal(evil.head.location, '/'); // una liga que no existe: a la portada, sin copiar nada de la dirección
  assert.match((await call('/p/nba')).body, /#\/nba\/picks/);
});

test('servidor: ETag y 304 cuando nada cambió', async () => {
  const a = await call('/api/leagues');
  assert.ok(a.head.etag);
  const b = await call('/api/leagues', { headers: { 'if-none-match': a.head.etag } });
  assert.equal(b.status, 304);
  assert.equal(b.body, '');
});

test('las pruebas corren sin la base real: en Vercel llegaban a escribir mediciones falsas', () => {
  assert.equal(dbFromEnv(), null, 'quita SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY antes de correr las pruebas');
  assert.match(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'), /env -u SUPABASE_URL -u SUPABASE_SERVICE_ROLE_KEY node --test"/);
});

test('servidor: telemetría sin base responde 204 y solo acepta POST', async () => {
  assert.equal((await call('/api/rum', { method: 'POST', body: { route: '#/nba/picks', lcp: 1200 } })).status, 204);
  assert.equal((await call('/api/errors', { method: 'POST', body: { message: 'x' } })).status, 204);
  assert.equal((await call('/api/rum')).status, 405);
});

test('service worker: picks recientes salen de la copia y se renuevan por detrás; viejos o con «Actualizar», de la red', async () => {
  const vm = await import('node:vm');
  const stores = new Map();
  const caches = { open: async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return { put: async (k, r) => { m.set(typeof k === 'string' ? k : k.url, r); }, match: async (k) => m.get(typeof k === 'string' ? k : k.url)?.clone(), keys: async () => [...m.keys()], delete: async (k) => m.delete(k) };
  } };
  const listeners = {}, fetched = [];
  const fetch = async (req) => { fetched.push(req.url ?? req); return new Response('"red"', { headers: { date: new Date().toUTCString() } }); };
  const self = { addEventListener: (type, fn) => { listeners[type] = fn; }, location: { origin: 'https://oddsybet.vercel.app' } };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches, URL, Response, Request, Headers, fetch, Date });
  const fire = async (url, init) => {
    let res; const waits = [];
    listeners.fetch({ request: new Request(url, init), respondWith: (p) => { res = p; }, waitUntil: (p) => waits.push(p) });
    const out = await (await res).text();
    await Promise.all(waits);
    return out;
  };
  const url = 'https://oddsybet.vercel.app/api/picks?league=nba&date=20261220';
  const api = await caches.open('oddsy-api-2');
  await api.put(url, new Response('"copia"', { headers: { date: new Date(Date.now() - 60_000).toUTCString() } }));
  assert.equal(await fire(url), '"copia"'); // un minuto: al instante…
  assert.equal(fetched.length, 1); // …y se pidió de nuevo por detrás
  assert.equal(await fire(url, { cache: 'no-cache' }), '"red"'); // «Actualizar»: siempre la red
  await api.put(url, new Response('"vieja"', { headers: { date: new Date(Date.now() - 3_600_000).toUTCString() } }));
  assert.equal(await fire(url), '"red"'); // una hora: como antes, red primero
});

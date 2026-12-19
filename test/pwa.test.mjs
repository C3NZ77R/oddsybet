// Oddsy como app: service worker con caché (public/sw.js), su sello de versión (lib/sw-stamp.mjs), la lógica de
// public/pwa.js (estado de los datos, instalar) y el presupuesto de rendimiento (scripts/perf-budget.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { stamp, stampedSw, shellFiles, versionOf } from '../lib/sw-stamp.mjs';
import { cacheControl, etagOf, notModified } from '../lib/static.mjs';
import { agoText, createDataStatus, statusText, autoApply, installOffer, isIosSafari, SNOOZE_MS } from '../public/pwa.js';
import { summarize, overBudget, BUDGET, BASELINE } from '../scripts/perf-budget.mjs';

const PUBLIC = new URL('../public/', import.meta.url).pathname;
const SW = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://oddsybet.vercel.app';

// ---------- sello ----------
test('sw.js en git va sin sellar: red primero y solo «/» en el cascarón', () => {
  assert.match(SW, /^const BUILD = \{ version: 'sin-sellar', dev: true, files: \['\/'\] \}; \/\/ @@BUILD@@$/m);
});

test('sello: lista el cascarón de public/, sin sw.js, y la versión cambia con el contenido', async () => {
  const files = await shellFiles(PUBLIC);
  for (const f of ['/', '/app.js', '/pwa.js', '/styles.css', '/css/pwa.css', '/views/picks.js', '/manifest.webmanifest', '/icons/icon-192.png']) assert.ok(files.includes(f), f);
  assert.ok(!files.includes('/sw.js') && !files.includes('/index.html'));
  const html = readFileSync(new URL('index.html', `file://${PUBLIC}`), 'utf8');
  for (const [, href] of html.matchAll(/<link rel="(?:stylesheet|modulepreload)" href="(?!https:)([^"]+)"/g)) assert.ok(files.includes(`/${href}`), `index.html enlaza ${href}`);

  const out = await stampedSw(PUBLIC);
  const build = JSON.parse(out.match(/^const BUILD = (.*); \/\/ @@BUILD@@$/m)[1]);
  assert.deepEqual(build.files, files);
  assert.equal(build.dev, false);
  assert.match(build.version, /^[0-9a-f]{12}$/);
  assert.equal(stamp(out, build), out); // sellar lo ya sellado no cambia nada
  assert.equal((await stampedSw(PUBLIC, { dev: true })).includes(`"version":"${build.version}","dev":true`), true);
  assert.notEqual(versionOf([['/a.js', 'x']]), versionOf([['/a.js', 'y']]));
  assert.notEqual(versionOf([['/a.js', 'x']]), versionOf([['/b.js', 'x']]));
  assert.throws(() => stamp('const x = 1;', build), /@@BUILD@@/);
  new vm.Script(out); // el sellado sigue siendo JS válido
});

test('vercel.json: el build sella el service worker después de los tests', () => {
  const v = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(v.buildCommand, 'node --test && node scripts/sw-stamp.mjs');
  const head = (src) => v.headers.find((h) => h.source === src)?.headers.find((h) => h.key === 'Cache-Control')?.value;
  assert.equal(head('/sw.js'), cacheControl('/sw.js'));
  assert.equal(head('/icons/(.*)'), cacheControl('/icons/icon-192.png'));
  assert.equal(head('/manifest.webmanifest'), cacheControl('/manifest.webmanifest'));
});

test('estáticos en local: sw.js sale sellado, con ETag y 304 si no cambió', async () => {
  const { handler } = await import('../server.mjs');
  const call = async (url, headers = {}) => {
    const out = {};
    await handler({ url, method: 'GET', headers }, { writeHead(s, h) { Object.assign(out, { status: s, headers: h }); return this; }, end(b) { out.body = b; } });
    return out;
  };
  const sw = await call('/sw.js');
  assert.equal(sw.status, 200);
  assert.match(String(sw.body), /^const BUILD = \{"version":"[0-9a-f]{12}","dev":true,/m);
  assert.equal(sw.headers['cache-control'], 'public, max-age=0, must-revalidate');
  const again = await call('/sw.js', { 'if-none-match': sw.headers.etag });
  assert.equal(again.status, 304);
  assert.equal((await call('/icons/icon-192.png')).headers['cache-control'], 'public, max-age=604800');
  assert.equal(notModified({ headers: { 'if-none-match': `W/${etagOf('a')}` } }, etagOf('a')), true);
  assert.equal(notModified({}, etagOf('a')), false);
});

// ---------- service worker ----------
// Corre sw.js (sellado o no) con Cache Storage, red y clientes falsos.
function swHarness({ build } = {}) {
  const stores = new Map();
  const keyOf = (k) => new URL(typeof k === 'string' ? k : k.url, ORIGIN).href;
  const caches = {
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return {
        put: async (k, r) => { m.set(keyOf(k), r); },
        match: async (k) => m.get(keyOf(k))?.clone(),
        delete: async (k) => m.delete(keyOf(k)),
        keys: async () => [...m.keys()].map((url) => ({ url })),
        addAll: async (reqs) => { for (const r of reqs) m.set(keyOf(r), new Response(`shell ${keyOf(r)}`)); },
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  };
  const listeners = {}, messages = [], net = { calls: [], reply: () => new Response('{}') };
  const self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    location: { origin: ORIGIN },
    skipWaiting: async () => { self.skipped = true; },
    clients: { claim: async () => {}, get: async () => ({ postMessage: (m) => messages.push(JSON.parse(JSON.stringify(m))) }) },
  };
  const fetch = async (req) => { net.calls.push(typeof req === 'string' ? req : req.url); return net.reply(req); };
  const src = build ? stamp(SW, build) : SW;
  const Req = class extends Request { constructor(u, init) { super(typeof u === 'string' ? new URL(u, ORIGIN) : u, init); } }; // en el navegador las rutas relativas valen
  vm.runInNewContext(src, { self, caches, fetch, URL, Response, Request: Req, File, Date, Promise, setTimeout, clearTimeout, Map, Set, Object, Number, String, Math });
  const pending = [];
  const fire = (request) => { let res; listeners.fetch({ request, clientId: 'c1', respondWith: (p) => { res = p; }, waitUntil: (p) => pending.push(p) }); return res; };
  const settle = async () => { while (pending.length) await pending.shift(); };
  const lifecycle = async (type) => { let p; listeners[type]({ waitUntil: (x) => { p = x; } }); await p; };
  return { fire, settle, lifecycle, listeners, net, messages, stores, self };
}
const get = (path, init) => new Request(ORIGIN + path, init);
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('sw: nada personal ni de escritura pasa por la caché', () => {
  const { fire } = swHarness();
  for (const path of ['/api/track/bets', '/api/track/vapid', '/api/picklog/tick', '/api/betano/ingest', '/api/search?league=nba&q=le', '/api/photo?name=x&sport=soccer']) assert.equal(fire(get(path)), undefined, path);
  for (const path of ['/api/picks?league=nba', '/api/track/bets', '/api/chat']) assert.equal(fire(get(path, { method: 'POST', body: '{}' })), undefined, `POST ${path}`);
  assert.equal(fire(get('/api/track/bets?id=1', { method: 'DELETE' })), undefined);
  assert.equal(fire(new Request('https://a.espncdn.com/logo.png')), undefined); // otros orígenes: a la red
});

test('sw: datos al instante desde la caché, refresco detrás y aviso de lo que pasó', async () => {
  const t = swHarness();
  t.net.reply = () => json({ data: [1] });
  const first = await t.fire(get('/api/picks?league=nba'));
  assert.deepEqual(await first.json(), { data: [1] });
  assert.equal(first.headers.get('x-oddsy-cached-at'), null); // vino de la red
  const api = t.stores.get('oddsy-api-v1');
  const key = `${ORIGIN}/api/picks?league=nba`;
  assert.match(api.get(key).headers.get('x-oddsy-cached-at'), /^\d{13}$/);

  // Guardado hace un momento: sale de la caché y no se vuelve a pedir.
  const second = await t.fire(get('/api/picks?league=nba'));
  assert.ok(Number(second.headers.get('x-oddsy-cached-at')) > 0);
  assert.equal(t.net.calls.length, 1);

  // Guardado hace 2 horas y la red trae otra cosa: sale lo viejo ya y la página recibe «updated».
  const old = Date.now() - 2 * 3600_000;
  const age = (body) => api.set(key, new Response(JSON.stringify(body), { headers: { 'x-oddsy-cached-at': String(old) } }));
  age({ data: [1] });
  t.net.reply = () => json({ data: [2] });
  assert.deepEqual(await (await t.fire(get('/api/picks?league=nba'))).json(), { data: [1] });
  await t.settle();
  assert.deepEqual(t.messages.pop(), { type: 'oddsy-data', state: 'updated', url: '/api/picks?league=nba', cachedAt: old });
  assert.deepEqual(await api.get(key).clone().json(), { data: [2] });

  // Igual a lo guardado: «current».
  age({ data: [2] });
  await t.fire(get('/api/picks?league=nba'));
  await t.settle();
  assert.equal(t.messages.pop().state, 'current');

  // La red falla (o el servidor responde 502): sale lo guardado, se conserva, y la página recibe «offline» con su hora.
  for (const reply of [() => { throw new TypeError('sin red'); }, () => json({ error: 'x' }, 502)]) {
    age({ data: [2] });
    t.net.reply = reply;
    assert.deepEqual(await (await t.fire(get('/api/picks?league=nba'))).json(), { data: [2] });
    await t.settle();
    assert.deepEqual(t.messages.pop(), { type: 'oddsy-data', state: 'offline', url: '/api/picks?league=nba', cachedAt: old });
    assert.deepEqual(await api.get(key).clone().json(), { data: [2] });
  }
});

test('sw: en vivo y { fresh: true } van con red primero; la caché solo si la red falla', async () => {
  const t = swHarness();
  const old = Date.now() - 60_000;
  const seed = (path, body) => t.stores.get('oddsy-api-v1').set(ORIGIN + path, new Response(JSON.stringify(body), { headers: { 'x-oddsy-cached-at': String(old) } }));
  await t.fire(get('/api/leagues')); // abre la caché
  for (const [path, init] of [['/api/live?league=nba', undefined], ['/api/games?league=nba', { cache: 'reload' }]]) {
    seed(path, { data: 'viejo' });
    t.net.reply = () => json({ data: 'nuevo' });
    assert.deepEqual(await (await t.fire(get(path, init))).json(), { data: 'nuevo' }, path);
    seed(path, { data: 'viejo' });
    t.net.reply = () => { throw new TypeError('sin red'); };
    assert.deepEqual(await (await t.fire(get(path, init))).json(), { data: 'viejo' }, path);
    await t.settle();
    assert.equal(t.messages.pop().state, 'offline');
  }
  // Sin copia y sin red: el error llega a la página (api.js muestra su mensaje).
  await assert.rejects(t.fire(get('/api/live?league=wnba')));
  // Copia reciente (no se refresca): la página igual se entera de cuándo es el dato.
  const recent = Date.now() - 5_000;
  t.stores.get('oddsy-api-v1').set(`${ORIGIN}/api/record?league=nba`, new Response('{}', { headers: { 'x-oddsy-cached-at': String(recent) } }));
  await t.fire(get('/api/record?league=nba'));
  await t.settle();
  assert.deepEqual(t.messages.pop(), { type: 'oddsy-data', state: 'cached', url: '/api/record?league=nba', cachedAt: recent });
});

test('sw sellado: precachea el cascarón, lo sirve sin red y la versión nueva espera hasta «Actualizar»', async () => {
  const build = { version: 'aaa', dev: false, files: ['/', '/app.js'] };
  const t = swHarness({ build });
  await t.lifecycle('install');
  assert.deepEqual([...t.stores.get('oddsy-shell-aaa').keys()], [`${ORIGIN}/`, `${ORIGIN}/app.js`]);
  assert.equal(t.self.skipped, true); // primera versión con caché: toma el control ya
  t.net.reply = () => { throw new TypeError('sin red'); };
  assert.equal(await (await t.fire(get('/app.js'))).text(), `shell ${ORIGIN}/app.js`);
  for (const path of ['/', '/?utm=1', '/index.html']) assert.equal(await (await t.fire(get(path))).text(), `shell ${ORIGIN}/`, path);
  assert.equal(t.net.calls.length, 0);
  assert.equal(t.fire(get('/no-esta-en-el-cascaron.js')), undefined);

  // Despliegue nuevo con la vieja activa: se instala al lado y espera; al activarse borra la caché vieja y nada más.
  const next = swHarness({ build: { ...build, version: 'bbb' } });
  for (const [k, v] of t.stores) next.stores.set(k, v);
  next.stores.set('oddsy-share', new Map());
  next.stores.set('oddsy-api-v1', new Map());
  await next.lifecycle('install');
  assert.equal(next.self.skipped, undefined);
  next.listeners.message({ data: { type: 'skip-waiting' } }); // la persona tocó «Actualizar»
  assert.equal(next.self.skipped, true);
  await next.lifecycle('activate');
  assert.deepEqual([...next.stores.keys()].sort(), ['oddsy-api-v1', 'oddsy-share', 'oddsy-shell-bbb']);
});

test('sw sin sellar o en desarrollo: cascarón con red primero y caché de respaldo', async () => {
  const t = swHarness({ build: { version: 'dev1', dev: true, files: ['/', '/app.js'] } });
  await t.lifecycle('install');
  t.net.reply = () => new Response('editado');
  assert.equal(await (await t.fire(get('/app.js'))).text(), 'editado');
  t.net.reply = () => { throw new TypeError('sin red'); };
  assert.equal(await (await t.fire(get('/app.js'))).text(), 'editado');
});

// ---------- pwa.js ----------
test('agoText: cuánto tiene un dato guardado', () => {
  assert.equal(agoText(20_000), 'hace un momento');
  assert.equal(agoText(5 * 60_000 + 59_000), 'hace 5 min');
  assert.equal(agoText(3 * 3600_000), 'hace 3 h');
  assert.equal(agoText(26 * 3600_000), 'hace 1 día');
  assert.equal(agoText(3 * 86400_000), 'hace 3 días');
  assert.equal(agoText(NaN), 'hace un momento');
});

test('estado de los datos: sin conexión con la hora del dato más viejo, datos nuevos y vuelta de la red', () => {
  const now = 1_800_000_000_000, s = createDataStatus();
  assert.deepEqual(s.summary(), { kind: null, cachedAt: null });
  assert.equal(statusText(s.summary({ online: false }), now), 'Sin conexión');
  s.note({ state: 'cached', url: '/api/leagues', cachedAt: now - 8 * 60_000 }); // recién guardado: no pinta nada con red
  assert.equal(s.summary().kind, null);
  assert.equal(statusText(s.summary({ online: false }), now), 'Sin conexión · datos de hace 8 min');
  s.reset();
  s.note({ state: 'offline', url: '/api/picks?league=nba', cachedAt: now - 5 * 60_000 });
  s.note({ state: 'offline', url: '/api/games?league=nba', cachedAt: now - 2 * 3600_000 });
  s.note({ state: 'updated', url: '/api/record?league=nba', cachedAt: now - 60_000 });
  assert.equal(statusText(s.summary(), now), 'Sin conexión · datos de hace 2 h');
  s.note({ state: 'current', url: '/api/games?league=nba' }); // ese dato ya se refrescó
  assert.equal(statusText(s.summary(), now), 'Sin conexión · datos de hace 5 min');
  s.backOnline();
  assert.equal(s.summary().kind, 'updated');
  assert.equal(statusText(s.summary(), now), 'Hay datos más recientes');
  assert.deepEqual(s.urls('updated').sort(), ['/api/picks?league=nba', '/api/record?league=nba']);
  s.reset();
  assert.equal(statusText(s.summary(), now), '');
});

test('refresco automático: solo con datos viejos, sin haber tocado la vista y con la pestaña a la vista', () => {
  const now = 1_800_000_000_000, old = now - 10 * 60_000;
  assert.equal(autoApply({ cachedAt: old, touched: false, hidden: false }, now), true);
  assert.equal(autoApply({ cachedAt: old, touched: true, hidden: false }, now), false);
  assert.equal(autoApply({ cachedAt: old, touched: false, hidden: true }, now), false);
  assert.equal(autoApply({ cachedAt: now - 20_000, touched: false, hidden: false }, now), false);
  assert.equal(autoApply({ cachedAt: null, touched: false, hidden: false }, now), false);
});

test('instalar: nunca en la primera visita, ni instalada, ni tras «No mostrar más»; «✕» la pospone dos semanas', () => {
  const now = 1_800_000_000_000, can = { canPrompt: true };
  assert.equal(installOffer({ prefs: { visits: 1 }, ...can }, now), null);
  assert.equal(installOffer({ prefs: { visits: 2 }, ...can }, now), 'prompt');
  assert.equal(installOffer({ prefs: { visits: 9 }, standalone: true, ...can }, now), null);
  assert.equal(installOffer({ prefs: { visits: 9, installNever: true }, ...can }, now), null);
  assert.equal(installOffer({ prefs: { visits: 9, installLater: now - 86400_000 }, ...can }, now), null);
  assert.equal(installOffer({ prefs: { visits: 9, installLater: now - SNOOZE_MS - 1 }, ...can }, now), 'prompt');
  assert.equal(installOffer({ prefs: { visits: 2 }, ios: true }, now), 'ios'); // iOS no avisa: instrucciones
  assert.equal(installOffer({ prefs: { visits: 2 } }, now), null); // navegador que no instala
  assert.equal(installOffer({}, now), null);
  assert.equal(isIosSafari('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'), true);
  assert.equal(isIosSafari('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1'), false);
  assert.equal(isIosSafari('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', 5), true); // iPad
  assert.equal(isIosSafari('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'), false);
});

test('manifiesto: íconos «any» y «maskable» aparte, atajos con ícono de 96 px y nada que no exista en disco', () => {
  const m = JSON.parse(readFileSync(new URL('manifest.webmanifest', `file://${PUBLIC}`), 'utf8'));
  const size = (src) => { const png = readFileSync(new URL(src.replace(/^\//, ''), `file://${PUBLIC}`)); return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`; };
  for (const purpose of ['any', 'maskable']) for (const px of ['192x192', '512x512']) assert.ok(m.icons.some((i) => i.purpose === purpose && i.sizes === px), `${purpose} ${px}`);
  for (const i of [...m.icons, ...m.shortcuts.flatMap((s) => s.icons)]) assert.equal(size(i.src), i.sizes, i.src);
  assert.deepEqual(m.shortcuts.map((s) => s.url), ['/#/nba/picks', '/#/nba/live', '/#/mis-apuestas']);
  for (const s of m.shortcuts) assert.equal(s.icons[0].sizes, '96x96');
  assert.equal(m.display, 'standalone');
  const html = readFileSync(new URL('index.html', `file://${PUBLIC}`), 'utf8');
  for (const meta of ['apple-mobile-web-app-capable', 'apple-mobile-web-app-status-bar-style', 'apple-mobile-web-app-title', 'theme-color']) assert.match(html, new RegExp(`<meta name="${meta}"`));
  assert.match(html, /<script type="module" src="pwa\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="css\/pwa\.css"/);
});

// ---------- presupuesto de rendimiento ----------
test('perf-budget: resume una carga y marca lo que se pasa del presupuesto', () => {
  const reqs = [
    { type: 'Script', bytes: 102_400, gzip: 30_720 }, { type: 'Script', bytes: 51_200, gzip: 10_240, fromSW: true },
    { type: 'Stylesheet', bytes: 20_480, gzip: 5_120 }, { type: 'Fetch', bytes: 1_024 }, { type: 'Image', bytes: 0, fromCache: true },
  ];
  const s = summarize(reqs, { dcl: 900, fcp: 700, partidos: 1500 });
  assert.deepEqual({ js: s.jsKB, jsGz: s.jsGzipKB, css: s.cssKB, n: s.peticiones, red: s.peticionesRed, dcl: s.dcl }, { js: 150, jsGz: 40, css: 20, n: 5, red: 3, dcl: 900 });
  assert.deepEqual(overBudget(s, { jsKB: 200, peticiones: 10 }), []);
  assert.deepEqual(overBudget(s, { jsKB: 100, peticiones: 4, dcl: 900 }), ['jsKB: 150 > 100', 'peticiones: 5 > 4']);
  // La línea base «después» cabe en el presupuesto: si no, el presupuesto nace roto.
  for (const k of ['primera', 'segunda']) assert.deepEqual(overBudget(BASELINE.despues[k], BUDGET[k]), [], k);
});

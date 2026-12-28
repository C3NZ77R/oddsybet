// Oddsy 2.0 como app instalable: service worker, las dos páginas, enlaces viejos, build, Vercel y textos legales.
// Corre con public/ tal cual y también con public/ ya armado: en Vercel el build va antes que las pruebas.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ES_WEB } from '../lib/web/index.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url)), O = 'https://oddsybet.vercel.app';
const lee = (f) => readFileSync(path.join(RAIZ, f), 'utf8').replace(/\r\n/g, '\n');

// ---------- service worker ----------
/** sw.js de verdad con caché, red y ventanas de mentira. red(url, req) → Response | lanza. rapido: el reloj de 2,5 s vence ya. */
function montaSw({ version = 'v9', red = async () => new Response('red'), activo = false, ventanas = [], rapido = false } = {}) {
  const cajas = new Map(), dicho = [], abiertas = [], avisos = [], log = { saltos: 0, red: [] };
  const url = (k) => new URL(typeof k === 'string' ? k : k.url, O).href, pelada = (u) => u.split('?')[0];
  const fetchFalso = async (req) => { const u = url(req); log.red.push(u); return red(u, req); };
  const caja = (n) => { if (!cajas.has(n)) cajas.set(n, new Map()); const m = cajas.get(n);
    const c = { put: async (k, r) => { m.set(url(k), r); }, match: async (k, o) => (m.get(url(k)) ?? (o?.ignoreSearch ? [...m].find(([u]) => pelada(u) === pelada(url(k)))?.[1] : null))?.clone(),
      keys: async () => [...m.keys()].map((u) => new Request(u)), delete: async (k) => m.delete(url(k)),
      add: async (k) => { const r = await fetchFalso(k); if (!r.ok) throw new TypeError('no bajó'); await c.put(k, r); }, addAll: async (l) => { const rs = await Promise.all(l.map(fetchFalso)); if (rs.some((r) => !r.ok)) throw new TypeError('no bajó'); for (const [i, k] of l.entries()) await c.put(k, rs[i]); } };
    return c; };
  const caches = { open: async (n) => caja(n), keys: async () => [...cajas.keys()], delete: async (n) => cajas.delete(n) };
  const oyen = {};
  const self = { addEventListener: (t, f) => { oyen[t] = f; }, location: { origin: O }, skipWaiting: async () => { log.saltos++; }, navigator: {},
    registration: { active: activo ? {} : null, showNotification: async (t, o) => { avisos.push({ t, ...o }); } },
    clients: { claim: async () => {}, get: async (id) => ({ url: O + (id === 'clasica' ? '/clasica.html#/nba/picks' : id === 'anuncio' ? '/anuncio.html' : '/#hoy'), postMessage: (m) => dicho.push({ id, ...m }) }), matchAll: async () => ventanas, openWindow: async (u) => { abiertas.push(u); } } };
  class Pedido extends Request { constructor(u, o) { super(typeof u === 'string' ? new URL(u, O) : u, o); } } // como en el navegador: acepta rutas
  vm.runInNewContext(lee('public/sw.js').replace(/^const VERSION = '[^']*';$/m, `const VERSION = '${version}';`).replace(/^const PRECACHE = \[[^\]]*\];$/m, "const PRECACHE = ['/', '/betmath.js', '/offline.html', '/v2/js/app.js'];"),
    { self, caches, URL, URLSearchParams, Response, Request: Pedido, Headers, File, Date, fetch: fetchFalso, console, setTimeout: (f, ms, ...a) => setTimeout(f, rapido ? 0 : ms, ...a), clearTimeout });
  const evento = async (tipo, x) => { let r, contesto = false; const w = []; oyen[tipo]({ ...x, respondWith: (p) => { contesto = true; r = p; }, waitUntil: (p) => w.push(p) }); const res = await r; await Promise.all(w); return { res, contesto }; };
  const pide = async (ruta, { modo, de = 'c1', ...init } = {}) => { const request = new Request(new URL(ruta, O), init); if (modo) Object.defineProperty(request, 'mode', { value: modo }); return evento('fetch', { request, clientId: de }); };
  return { caches, evento, pide, dicho, abiertas, avisos, log, navega: async (ruta) => (await pide(ruta, { modo: 'navigate' })).res };
}
const texto = async (r) => (await r).text();
const sinRed = async () => { throw new TypeError('sin red'); };

test('sw: la 2.0 sale entera de la copia de su versión; la clásica y lo demás, de la red', async () => {
  const s = montaSw({ red: async (u) => new Response(`red ${new URL(u).pathname}`) }), js = async (ruta, de) => texto((await s.pide(ruta, { de })).res);
  const c = await s.caches.open('oddsy-static-v9'); for (const [k, v] of [['/', 'nueva'], ['/offline.html', 'sin conexión'], ['/v2/js/app.js', 'app guardada'], ['/betmath.js', 'betmath guardado']]) await c.put(k, new Response(v));
  assert.equal(await texto(s.navega('/')), 'nueva'); assert.equal(await texto(s.navega('/?utm=x')), 'nueva'); assert.equal(await texto(s.navega('/index.html')), 'nueva'); assert.equal(await js('/v2/js/app.js'), 'app guardada'); assert.equal(await js('/betmath.js'), 'betmath guardado');
  assert.equal(s.log.red.length, 0, 'el HTML va con los módulos de su versión: no se mezcla con uno recién publicado');
  assert.equal(await texto(s.navega('/clasica.html')), 'red /clasica.html'); assert.equal(await js('/app.js', 'clasica'), 'red /app.js');
  assert.equal(await js('/betmath.js', 'clasica'), 'red /betmath.js', 'el módulo que comparten también le llega de la red: nunca de otra versión'); assert.equal(await js('/v2/js/app.js', 'anuncio'), 'red /v2/js/app.js');
  assert.equal(await texto(s.navega('/legal/cookies.html')), 'red /legal/cookies.html'); assert.equal(await texto(s.navega('/p/nba/props')), 'red /p/nba/props');
});
test('sw: las hojas con huella no se vuelven a pedir, tampoco las de la clásica', async () => {
  const s = montaSw({ red: async (u) => new Response(`red ${s.log.red.length}`) }); // la primera vez de la red; después, la misma
  for (const [u, de] of [['/css/v2-partido.0123456789.css'], ['/css/bundle.0123456789.css', 'clasica']]) { const uno = await texto((await s.pide(u, { de })).res); assert.equal(await texto((await s.pide(u, { de })).res), uno, u); }
  assert.equal(s.log.red.length, 2);
});

test('sw: sin red cada página abre la suya; lo que no se guardó, la página sin conexión', async () => {
  for (const version of ['v9', 'dev']) {
    let hay = true; const s = montaSw({ version, red: async (u) => (hay ? new Response(u.endsWith('clasica.html') ? 'clásica' : 'cookies') : sinRed()) }), c = await s.caches.open(`oddsy-static-${version}`);
    await c.put('/', new Response('nueva')); await c.put('/offline.html', new Response('sin conexión')); await s.navega('/clasica.html'); await s.navega('/legal/cookies.html?x=1'); await s.pide('/app.js', { de: 'clasica' }); hay = false; // abiertas una vez con señal
    assert.equal(await texto((await s.pide('/app.js', { de: 'clasica' })).res), 'cookies', version); assert.equal(await texto(s.navega('/')), 'nueva', version); assert.equal(await texto(s.navega('/clasica.html')), 'clásica', version); assert.equal(await texto(s.navega('/legal/cookies.html')), 'cookies', version); assert.equal(await texto(s.navega('/p/nba/props')), 'sin conexión', version);
  }
});

test('sw: los videos y lo que se pide por trozos no pasan por el service worker; la cuenta y los marcadores nunca se guardan', async () => {
  const s = montaSw();
  for (const [ruta, init] of [['/v2/video/futbol-90.mp4'], ['/v2/video/futbol-90.jpg'], ['/otro.mp4', { headers: { range: 'bytes=0-' } }], ['/api/auth/me'], ['/api/cuenta/gemas'], ['/api/app/marcadores'], ['/api/track/avisos'], ['/api/cuenta/predecir', { method: 'POST', body: '{}' }]]) assert.equal((await s.pide(ruta, init)).contesto, false, ruta);
  assert.equal((await s.pide('/api/app/jugadas')).contesto, true);
});

test('sw: /api/app va a la red y, si falla o el servidor se cae, sirve lo guardado y le avisa a la página', async () => {
  let modo = 'bien'; const at = 'Sat, 26 Dec 2026 20:00:00 GMT';
  const s = montaSw({ red: async () => { if (modo === 'sin') return sinRed(); return modo === 'bien' ? new Response('hoy', { headers: { date: at } }) : new Response('caído', { status: 500 }); } });
  assert.equal(await texto((await s.pide('/api/app/jugadas')).res), 'hoy'); assert.equal(s.dicho.length, 0);
  for (const m of ['mal', 'sin']) { modo = m; const { res } = await s.pide('/api/app/jugadas'); assert.equal(res.headers.get('x-oddsy-offline'), at); assert.equal(await res.text(), 'hoy'); await new Promise((r) => setImmediate(r)); assert.deepEqual({ ...s.dicho.at(-1) }, { id: 'c1', type: 'copia', at }); }
  modo = 'mal'; assert.equal((await s.pide('/api/app/rachas')).res.status, 500, 'sin copia, el error del servidor llega tal cual');
  modo = 'sin'; await assert.rejects(s.pide('/api/app/rachas'));
});

test('sw: con mala señal, lo guardado sale a los 2,5 s y la red sigue por detrás; recargar y lo muy viejo esperan a la red', async () => {
  let suelta; const lenta = () => new Promise((ok) => { suelta = () => ok(new Response('fresco', { headers: { date: new Date().toUTCString() } })); }), hace = (min) => new Date(Date.now() - min * 60_000).toUTCString();
  const con = async (ruta, min) => { const s = montaSw({ red: lenta, rapido: true }), c = await s.caches.open('oddsy-api-2'); await c.put(ruta, new Response('guardado', { headers: { date: hace(min) } })); return { s, c }; };
  const pidiendo = async (s, ruta, init) => { let r; const p = s.pide(ruta, init).then((x) => { r = x.res; }); await new Promise((ok) => setTimeout(ok, 30)); return { ya: () => r, p }; };
  for (const [ruta, min] of [['/api/app/jugadas', 60], ['/api/app/partidos?liga=epl', 170], ['/api/app/lineas', 60], ['/api/app/tenis', 60], ['/api/app/partido?liga=epl&id=1', 20], ['/api/app/resumen', 1200], ['/api/app/rachas', 1200], ['/api/app/registro?p=2', 1200]]) {
    const { s, c } = await con(ruta, min), { p } = await pidiendo(s, ruta); await new Promise((r) => setImmediate(r));
    assert.deepEqual({ ...s.dicho[0] }, { id: 'c1', type: 'copia', at: (await c.match(ruta)).headers.get('date') }, `${ruta}: avisa que es una copia, y una sola vez`); assert.equal(s.dicho.length, 1);
    suelta(); await p; assert.equal(await texto(c.match(ruta)), 'fresco', `${ruta}: la copia queda al día`);
  }
  for (const [ruta, min, init] of [['/api/app/jugadas', 60, { cache: 'no-cache' }], ['/api/app/jugadas', 200], ['/api/app/partido?liga=epl&id=1', 45], ['/api/app/jugador?id=1', 1]]) { const { s } = await con(ruta, min), q = await pidiendo(s, ruta, init); assert.equal(q.ya(), undefined, ruta); suelta(); await q.p; assert.equal(await texto(q.ya()), 'fresco', ruta); assert.equal(s.dicho.length, 0); }
  const { s, c } = await con('/api/app/marcadores', 0); assert.equal((await s.pide('/api/app/marcadores')).contesto, false); assert.ok(c);
});
test('sw: con buena señal gana la red, y la clásica guardada de una versión no llega a la siguiente', async () => {
  const s = montaSw({ activo: true, red: async () => new Response('fresco', { headers: { date: new Date().toUTCString() } }) }), c = await s.caches.open('oddsy-api-2'); await c.put('/api/app/jugadas', new Response('guardado', { headers: { date: new Date().toUTCString() } }));
  assert.equal(await texto((await s.pide('/api/app/jugadas')).res), 'fresco'); assert.equal(s.dicho.length, 0);
  await s.navega('/clasica.html'); await s.pide('/app.js', { de: 'clasica' }); assert.equal((await (await s.caches.open('oddsy-copias')).keys()).length, 2); await s.evento('install', {}); assert.ok(!(await s.caches.keys()).includes('oddsy-copias'));
});

test('sw: una versión nueva entra completa o no entra, y espera a que la acepten; la primera entra de una', async () => {
  const media = async (u) => (u.endsWith('/v2/js/app.js') ? new Response('', { status: 404 }) : new Response('ok'));
  const nueva = montaSw({ activo: true }); await nueva.evento('install', {}); assert.equal(nueva.log.saltos, 0); assert.equal((await (await nueva.caches.open('oddsy-static-v9')).keys()).length, 4);
  await nueva.evento('message', { data: { type: 'SKIP_WAITING' } }); assert.equal(nueva.log.saltos, 1);
  await assert.rejects(montaSw({ activo: true, red: media }).evento('install', {}), 'a medias no reemplaza a la que sirve');
  const primera = montaSw({ red: media }); await primera.evento('install', {}); assert.equal(primera.log.saltos, 1);
  await primera.caches.open('oddsy-api'); await primera.caches.open('oddsy-static-v8'); await primera.caches.open('oddsy-share'); await primera.caches.open('oddsy-copias'); await primera.evento('activate', {});
  assert.deepEqual((await primera.caches.keys()).sort(), ['oddsy-copias', 'oddsy-share', 'oddsy-static-v9'], 'se va lo de la versión anterior, con lo personal que pudo guardar');
});

test('sw: un aviso abre lo que trae, solo en este sitio; sin dirección, Mis apuestas de la clásica', async () => {
  const s = montaSw(), llega = async (m) => { await s.evento('push', { data: { json: () => m } }); return s.avisos.at(-1); };
  assert.equal((await llega({ title: 'x' })).data.url, `${O}/clasica.html#/mis-apuestas`);
  assert.equal((await llega({ url: '/#avisos' })).data.url, `${O}/#avisos`);
  assert.equal((await llega({ url: '/#/mis-apuestas', bet: 'b1' })).data.url, `${O}/clasica.html#/mis-apuestas`, 'los avisos de siempre');
  for (const url of ['https://otro.example/x', '//otro.example', 'javascript:alert(1)', 'http://[mal']) assert.equal((await llega({ url })).data.url, `${O}/clasica.html#/mis-apuestas`, url);
  const botones = async (m) => [...(await llega(m)).actions].map((a) => a.title); assert.deepEqual(await botones({ url: '/#avisos' }), ['Abrir']); assert.deepEqual(await botones({ bet: 'b1' }), ['Ver apuesta', 'Silenciar']); assert.deepEqual(await botones({ bet: 'b1', final: true }), ['Ver apuesta']);
});

test('sw: tocar el aviso usa la ventana de esa página; si no se deja mover, no la deja en la que no es', async () => {
  const toca = async (urls, url, mueve = true) => { const hechos = [], ventanas = urls.map((u, i) => ({ url: O + u, focus: async () => hechos.push(`foco ${i}`), navigate: async (a) => { if (!mueve) throw new TypeError(); hechos.push(`va ${i} ${a.slice(O.length)}`); }, postMessage: (m) => hechos.push(`dice ${i} ${m.type}`) }));
    const s = montaSw({ ventanas }); await s.evento('notificationclick', { action: '', notification: { close() {}, data: { url } } }); return [...hechos, ...s.abiertas.map((u) => `abre ${u.slice(O.length)}`)]; };
  assert.deepEqual(await toca([], '/#avisos'), ['abre /#avisos']);
  assert.deepEqual(await toca(['/clasica.html#/nba/picks', '/#hoy'], '/#avisos'), ['foco 1', 'va 1 /#avisos']);
  assert.deepEqual(await toca(['/#hoy'], '/#/mis-apuestas'), ['foco 0', 'va 0 /clasica.html#/mis-apuestas']);
  assert.deepEqual(await toca(['/#hoy'], '/#avisos', false), ['foco 0', 'dice 0 open']);
  assert.deepEqual(await toca(['/#hoy'], null, false), ['foco 0', 'abre /clasica.html#/mis-apuestas']);
});

// ---------- enlaces viejos ----------
function entra(hash, { instalada = false, guardado = {} } = {}) {
  const ls = new Map(Object.entries(guardado).map(([k, v]) => [k, JSON.stringify(v)])), idas = [], oyen = {};
  const location = { hash, replace(u) { idas.push(u); if (u.startsWith('/#')) location.hash = u.slice(1); } }, raiz = { dataset: {} }, meta = { setAttribute: (_, v) => { meta.v = v; } };
  const self = {}; vm.runInNewContext(lee('public/v2/js/entrada.js'), { self, location, navigator: {}, console, Event, dispatchEvent() {}, matchMedia: (q) => ({ matches: q.includes('standalone') ? instalada : false, addEventListener() {} }), addEventListener: (t, f) => { oyen[t] = f; },
    localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) }, document: { documentElement: raiz, querySelector: () => meta } });
  return { idas, self, raiz, meta, oyen, location, ls: (k) => JSON.parse(ls.get(k) ?? 'null') };
}
test('enlaces de antes: #/liga/vista abre la clásica; la cuenta y el ícono de la app instalada, la 2.0', () => {
  for (const h of ['#/nba/picks', '#/share?p=abc', '#/mis-apuestas', '#/betano?d=xyz', '#/col.1/games', '#/ajustes']) assert.deepEqual(entra(h).idas, [`/clasica.html${h}`]);
  for (const [h, a] of [['#/entrar?aviso=google', '/#entrar'], ['#/registro', '/#entrar-crear'], ['#/recuperar', '/#entrar-olvide'], ['#/cuenta', '/#cuenta'], ['#/cuenta/perfil', '/#entrar-datos'], ['#/cuenta/nueva-clave', '/#entrar-nueva'], ['#/', '/#hoy']]) assert.deepEqual(entra(h).idas, [a], h);
  assert.deepEqual(entra('#/nba/picks', { instalada: true }).idas, ['/#hoy'], 'el ícono de quien ya la tenía instalada'); assert.deepEqual(entra('#/mis-apuestas', { instalada: true }).idas, ['/clasica.html#/mis-apuestas']);
  for (const h of ['', '#hoy', '#partido-epl-740123', '#entrar-listo']) assert.deepEqual(entra(h).idas, [], h);
});
test('entrada: recuerda a dónde iba, el tema, y a quien ya dijo en la clásica que es mayor de 18', () => {
  const e = entra('#partido-epl-1'); assert.equal(e.self.oddsyDestino, '#partido-epl-1'); e.location.hash = '#bienvenida'; e.oyen.hashchange(); assert.equal(e.self.oddsyDestino, '#partido-epl-1');
  assert.equal(entra('#bienvenida').self.oddsyDestino, undefined);
  assert.equal(entra('', { guardado: { 'oddsy.rg': { adult: '2026-12-01T00:00:00Z' }, oddsy2: { deportes: ['tenis'] } } }).ls('oddsy2').mayor, true); assert.equal(entra('', { guardado: { 'oddsy.rg': {} } }).ls('oddsy2'), null);
  const t = entra('', { guardado: { oddsy2: { tema: 'dark' } } }); assert.equal(t.raiz.dataset.theme, 'dark'); assert.equal(t.meta.v, '#000000'); t.self.oddsyTema(null); assert.equal(t.raiz.dataset.theme, undefined); assert.equal(t.meta.v, '#f4f6f8');
});

test('pausa voluntaria: se comparte con la clásica, se alarga y nunca se acorta', async () => {
  const antes = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), m = new Map([['oddsy.rg', '{"adult":"x","staked":{"d":1}}']]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } });
  try {
    const { pausar, hastaPausa } = await import('../public/v2/js/pausa.js'), t = Date.parse('2026-12-26T12:00:00Z'), D = 864e5;
    assert.equal(hastaPausa(t), 0); pausar(7, t); assert.equal(hastaPausa(t), t + 7 * D); pausar(1, t + D); assert.equal(hastaPausa(t), t + 7 * D); pausar(30, t + D); assert.equal(hastaPausa(t), t + 31 * D); assert.equal(hastaPausa(t + 32 * D), 0);
    assert.deepEqual(Object.keys(JSON.parse(m.get('oddsy.rg'))).sort(), ['adult', 'pausedUntil', 'staked']);
  } finally { if (antes) Object.defineProperty(globalThis, 'localStorage', antes); else delete globalThis.localStorage; }
});

// ---------- páginas, manifiesto y build ----------
test('las dos páginas: cada una lleva a la otra y todo lo que enlazan existe', () => {
  const nueva = lee('public/index.html'), clasica = lee('public/clasica.html');
  assert.match(clasica, /<meta name="robots" content="noindex" \/>/); assert.match(clasica, /<title>[^<]*versión clásica<\/title>/); assert.match(clasica, /<a href="\/#hoy">Ir a Oddsy 2\.0<\/a>/); assert.doesNotMatch(nueva, /noindex/);
  for (const [n, html] of [['index', nueva], ['clasica', clasica], ['anuncio', lee('public/anuncio.html')], ['anuncio-marco', lee('public/anuncio-marco.html')]]) {
    for (const [, u] of html.matchAll(/(?:href|src)="(?!https?:|#|data:|\/#)([^"]+)"/g)) assert.ok(ES_WEB.test(u) || existsSync(path.join(RAIZ, 'public', u)), `${n}: ${u}`); // las de lib/web las abre test/web.test.mjs
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)(?! type="application\/ld\+json">)/, 'la CSP no deja scripts en línea (los datos estructurados no son código)');
  }
});
test('contador de visitas: solo en la web publicada, y manda la página sin lo que va después de ? o #', () => {
  const abre = (hostname, userAgent = 'Mozilla/5.0') => {
    const puestos = [], self = {}; vm.runInNewContext(lee('public/contador.js'), { self, location: { hostname }, navigator: { userAgent }, document: { createElement: (tag) => ({ tag }), head: { append: (s) => puestos.push(s) } } });
    return { puestos, cola: (self.vaq ?? []).map((a) => [...a]) };
  };
  for (const h of ['localhost', '127.0.0.1', '[::1]', 'oddsy.test']) assert.deepEqual(abre(h), { puestos: [], cola: [] }, h);
  assert.deepEqual(abre('oddsybet.vercel.app', 'Mozilla/5.0 (Linux; Android 15) OddsyApp/1'), { puestos: [], cola: [] }, 'dentro de la app de Android');
  const { puestos, cola } = abre('oddsybet.vercel.app');
  assert.deepEqual(puestos.map((s) => [s.tag, s.src, s.defer]), [['script', '/_vercel/insights/script.js', true]]);
  assert.equal(cola[0][0], 'beforeSend');
  for (const u of ['https://oddsybet.vercel.app/?code=secreto#entrar', 'https://oddsybet.vercel.app/#access_token=x', 'https://oddsybet.vercel.app/']) assert.equal(cola[0][1]({ type: 'pageview', url: u }).url, 'https://oddsybet.vercel.app/');
  for (const f of ['public/index.html', 'public/clasica.html']) assert.equal(lee(f).match(/<script src="\/contador\.js" defer><\/script>/g)?.length, 1, f);
});
test('anuncio: lo de otra empresa solo se carga en su marco aislado y solo al tocar el botón', async () => {
  const fuera = /https?:\/\/(?!oddsybet\.vercel\.app|www\.w3\.org|www\.sic\.gov\.co)/, js = readdirSync(path.join(RAIZ, 'public/v2/js'), { recursive: true }).filter((f) => f.endsWith('.js')), de = (rx) => js.filter((f) => rx.test(lee(`public/v2/js/${f.replaceAll('\\', '/')}`)));
  assert.deepEqual(de(/cdn\.ayet\.io|AyetVideoSdk/), ['anuncio-marco.js'], 'su programa'); assert.deepEqual(de(/ayet/i).sort(), ['anuncio-marco.js', 'anuncio.js']); assert.deepEqual(de(/src\s*=\s*["']\/anuncio-marco\.html/), ['anuncio.js']);
  for (const f of ['anuncio', 'anuncio-marco']) assert.doesNotMatch(lee(`public/${f}.html`), fuera); assert.doesNotMatch(lee('public/index.html'), /anuncio(-marco)?\.js|ayet/i); assert.doesNotMatch(lee('public/anuncio.html'), /<iframe|anuncio-marco\.js/);
  const { AD_CSP, AD_FRAME, AD_FRAME_CSP, AD_FRAME_JS, CSP, headersFor } = await import('../lib/gate.mjs'), d = (csp, k) => csp.split('; ').find((x) => x.startsWith(`${k} `))?.slice(k.length + 1);
  // La página que tiene la sesión: nada de afuera, salvo abrir un marco propio. El marco: todo lo de afuera, sin ser Oddsy.
  assert.doesNotMatch(AD_CSP, /https:|unsafe-eval/); assert.equal(d(AD_CSP, 'frame-src'), "'self'"); assert.equal(d(AD_CSP, 'script-src'), "'self'"); assert.equal(d(CSP, 'frame-src'), undefined);
  assert.equal(d(AD_FRAME_CSP, 'sandbox'), 'allow-scripts allow-popups allow-popups-to-escape-sandbox'); assert.equal(d(AD_FRAME_CSP, 'frame-ancestors'), "'self'"); assert.doesNotMatch(AD_FRAME_CSP, /allow-same-origin|allow-top-navigation|unsafe-eval/);
  assert.equal(/setAttribute\('sandbox', '([^']+)'\)/.exec(lee('public/v2/js/anuncio.js'))?.[1] ?? /setAttribute\("sandbox",\s*"([^"]+)"\)/.exec(lee('public/v2/js/anuncio.js'))?.[1], d(AD_FRAME_CSP, 'sandbox'), 'el mismo aislamiento en el iframe y en la cabecera');
  for (const p of [AD_FRAME, AD_FRAME_JS]) { const v = vercel.headers.filter((x) => new RegExp(`^${x.source}$`).test(p)).flatMap((x) => x.headers).filter((x) => x.key !== 'X-Robots-Tag'); assert.deepEqual(Object.fromEntries(v.map((x) => [x.key.toLowerCase(), x.value])), headersFor(p), p); }
});
/** anuncio.js o su marco con ventanas de mentira: qué se dicen y qué ignoran. */
test('anuncio: el marco y la página solo le hacen caso a su pareja', async () => {
  const dichos = [], oye = {}, padre = { postMessage: (m, a) => dichos.push([m.anuncio, m.m, a]) }, pedidos = []; let sdk;
  const ventana = { parent: padre }, nodo = {}, document = { createElement: () => nodo, head: { append: (s) => { pedidos.push(s.src); ventana.AyetVideoSdk = sdk = { init: async (...a) => { sdk.con = a; }, requestAd: (e, ok) => { sdk.espacio = e; ok(); }, playFullsizeAd: () => { sdk.salio = true; } }; s.onload(); } } };
  vm.runInNewContext(lee('public/v2/js/anuncio-marco.js'), { window: ventana, document, location: { origin: O }, setTimeout: () => 0, addEventListener: (t, f) => { oye[t] = f; } });
  const llega = (data, source = padre, origin = O) => { oye.message({ data, source, origin }); return new Promise((r) => setImmediate(r)); };
  assert.deepEqual(dichos, [['aqui', undefined, O]]); assert.equal(pedidos.length, 0, 'nada de afuera hasta que la página lo pida');
  const pide = { anuncio: 'pide', lugar: 77, persona: 'p-1', espacio: 'gemas' }; await llega(pide, {}); await llega(pide, padre, 'https://otro.example'); assert.equal(pedidos.length, 0, 'ni otra ventana ni otro sitio');
  await llega(pide); await llega(pide); assert.deepEqual(pedidos, ['https://cdn.ayet.io/offerwall/js/ayetvideosdk.min.js']); assert.deepEqual([...sdk.con], [77, 'p-1', null]); assert.equal(dichos.at(-1)[0], 'hay'); assert.ok(!sdk.salio);
  await llega({ anuncio: 'muestra' }); assert.ok(sdk.salio); sdk.callbackComplete(); assert.equal(dichos.at(-1)[0], 'visto'); sdk.callbackError(new Error('No fill')); assert.deepEqual(dichos.at(-1), ['falla', 'No fill', O]);
  const sola = {}; sola.parent = sola; assert.doesNotThrow(() => vm.runInNewContext(lee('public/v2/js/anuncio-marco.js'), { window: sola, document, location: { origin: O }, addEventListener() { throw new Error('no debía oír'); } }), 'abierta sola no hace nada');
  const p = lee('public/v2/js/anuncio.js'); assert.match(p, /\.source\s*===\s*\w+\.contentWindow/); assert.match(p, /\.origin\s*===\s*['"]null['"]/);
});
test('manifiesto: la entrada y los atajos abren pantallas que existen en la 2.0', () => {
  const m = JSON.parse(lee('public/manifest.webmanifest'));
  for (const u of [m.start_url, ...m.shortcuts.map((s) => s.url)]) { const n = /^\/#([a-z]+)$/.exec(u)?.[1]; assert.ok(n && existsSync(path.join(RAIZ, `public/v2/js/pantallas/${n}.js`)), u); }
  assert.equal(m.id, '/');
  // Las capturas son de la app de verdad: el tamaño dicho es el del archivo (si no, el navegador las descarta) y hay de celular y de computador.
  for (const c of m.screenshots) { const b = readFileSync(path.join(RAIZ, 'public', c.src)), an = b.readUInt32BE(16), al = b.readUInt32BE(20); assert.equal(c.sizes, `${an}x${al}`); assert.ok(Math.max(an, al) <= 2.3 * Math.min(an, al) && c.label); assert.equal(c.form_factor, an > al ? 'wide' : 'narrow'); }
  assert.deepEqual(new Set(m.screenshots.map((c) => c.form_factor)), new Set(['narrow', 'wide']));
});
test('build: una hoja núcleo para la 2.0, dos para la clásica, y en el precache solo lo de la 2.0', async () => {
  const { PAGES, SKIP, splitSheets, linkSheets } = await import('../scripts/build.mjs');
  assert.deepEqual(PAGES.map((p) => p.html), ['index.html', 'clasica.html']);
  for (const f of ['v2/video/futbol-90.mp4', 'v2/video/futbol-90.jpg', 'sw.js', '.well-known/assetlinks.json', 'anuncio.html', 'anuncio-marco.html', 'v2/js/anuncio-marco.js', 'ads.txt', 'app.json', 'abrir-app.html', 'abrir-app.js']) assert.match(f, SKIP); for (const f of ['v2/js/pantallas/video.js', 'clasica.html', 'v2/js/app.js']) assert.doesNotMatch(f, SKIP);
  const html = lee('public/index.html'), hojas = [...html.matchAll(/^\s*<link rel="stylesheet" href="([^"]+\.css)" \/>\s*$/gm)].map((m) => m[1]);
  assert.ok(hojas.length); assert.deepEqual(splitSheets(hojas), { core: hojas, views: [] });
  assert.equal((linkSheets(html, 'css/v2.abc.css', null).match(/rel="stylesheet"/g) ?? []).length, 1);
  const sw = lee('public/sw.js'), pre = JSON.parse(/^const PRECACHE = (\[[^\]]*\]);$/m.exec(sw)[1].replaceAll("'", '"'));
  assert.ok(pre.includes('/') && pre.includes('/offline.html') && !pre.some((u) => /\/v2\/video\/|clasica|\/legal\/|latin-ext|anuncio/.test(u)));
  if (!/^const VERSION = 'dev';$/m.test(sw)) for (const f of readdirSync(path.join(RAIZ, 'public/v2/js/pantallas'))) assert.ok(pre.includes(`/v2/js/pantallas/${f}`), f); // ya armado: todas las pantallas abren sin red
});

// ---------- Vercel ----------
const vercel = JSON.parse(lee('vercel.json'));
test('vercel: viaja todo lo que el servidor importa de public/, y caben las funciones del plan', () => {
  const lleva = Object.values(vercel.functions)[0].includeFiles.slice(1, -1).split(','), vistos = new Set();
  const sigue = (f) => { if (vistos.has(f)) return; vistos.add(f); for (const [, r] of lee(f).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g)) { const t = path.posix.join(path.posix.dirname(f), r); if (existsSync(path.join(RAIZ, t))) sigue(t); } };
  sigue('server.mjs'); for (const f of readdirSync(path.join(RAIZ, 'api'), { recursive: true })) if (f.endsWith('.mjs')) sigue(`api/${f.replaceAll('\\', '/')}`);
  const fuera = [...vistos].filter((f) => f.startsWith('public/')); assert.ok(fuera.length); for (const f of fuera) assert.ok(lleva.includes(f), `falta ${f} en includeFiles`); assert.ok(lleva.includes('lib/**') && lleva.includes('data/**'));
  assert.ok(readdirSync(path.join(RAIZ, 'api'), { recursive: true }).filter((f) => f.endsWith('.mjs')).length <= 12);
});
test('vercel: los videos se guardan en caché, las hojas con huella para siempre, y la CSP deja reproducir solo lo propio', () => {
  const de = (ruta, k) => vercel.headers.filter((h) => new RegExp(`^${h.source}$`).test(ruta)).flatMap((h) => h.headers).filter((x) => x.key.toLowerCase() === k).at(-1)?.value;
  assert.match(de('/v2/video/futbol-90.mp4', 'cache-control'), /max-age=\d{6}/); assert.match(de('/css/v2.0123456789.css', 'cache-control'), /immutable/); assert.match(de('/css/bundle.0123456789.css', 'cache-control'), /immutable/); assert.match(de('/sw.js', 'cache-control'), /max-age=0/);
  const csp = Object.fromEntries(de('/', 'content-security-policy').split(';').map((d) => { const [k, ...v] = d.trim().split(/\s+/); return [k, v.join(' ')]; }));
  assert.equal(csp['media-src'] ?? csp['default-src'], "'self'"); assert.equal(csp['script-src'], "'self'");
});

// ---------- portada ----------
test('portada: con las tres tarjetas a la vez, el aro y la cuota se miden por su tarjeta y no por la ventana (se cortaba la cuota)', () => {
  const reglas = lee('public/v2/css/hoy.css').match(/\.p-hoy \.todos \.(?:disco|precio)[^{]*\{[^}]*\}/g).join('\n');
  assert.match(reglas, /\.disco\{--d:[^}]*cqi/); assert.match(reglas, /\.precio b\{font-size:[^}]*cqi/); assert.doesNotMatch(reglas, /\dvw/);
  assert.match(lee('public/v2/css/hoy.css'), /\.todos \.medidor\{[^}]*container-type:inline-size/);
});

// ---------- textos legales ----------
test('legales: completos, sin espacios por llenar, con la versión vigente y lo que de verdad se guarda', async () => {
  const { TERMS_VERSION, PRIVACY_VERSION } = await import('../lib/legal.mjs'), doc = (f) => lee(`public/legal/${f}.html`);
  for (const f of ['terminos', 'privacidad', 'cookies', 'juego-responsable']) { const d = doc(f); assert.doesNotMatch(d, /\[|class="todo"|Google Fonts|\/#\//, f); assert.match(d, /href="\/#mas-contacto"/, f); }
  assert.match(doc('terminos'), new RegExp(`Versión ${TERMS_VERSION}`)); assert.match(doc('privacidad'), new RegExp(`Versión ${PRIVACY_VERSION}`));
  const p = doc('privacidad'); for (const t of ['Usuario, apodo', 'Nombre', 'Fecha de nacimiento', 'foto', 'Predicciones', 'Gemas', 'tabla de rachas es opcional', 'Supabase', 'Google', 'Vercel', '15 días hábiles']) assert.ok(p.includes(t), t);
  // public/ads.txt solo existe con los anuncios prendidos (docs/anuncios.md): entonces la política lo tiene que decir, y si no, prometer que no hay.
  if (existsSync(path.join(RAIZ, 'public/ads.txt'))) { assert.match(p, /id="anuncios"/); assert.match(p, /ayeT-Studios/); } else assert.match(p, /ni ponemos publicidad de terceros/);
  assert.match(doc('terminos'), /gemas no son dinero/); assert.match(doc('juego-responsable'), /Línea 192/);
});

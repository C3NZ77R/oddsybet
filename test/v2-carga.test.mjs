// Cómo carga Oddsy 2.0: qué se adelanta, qué hoja lleva cada pantalla, qué va en el precache y qué se mide.
// Corre con public/ tal cual y también con public/ ya armado (en Vercel el build va antes que las pruebas).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
import { NUCLEO, PIEZAS, SKIP, grafo, hojasDe, piezas, ponHojas, precarga } from '../scripts/build.mjs';
import { routeOf, sinDatos } from '../public/vitals.js';

const PUB = path.join(fileURLToPath(new URL('..', import.meta.url)), 'public'), lee = (f) => readFileSync(path.join(PUB, f), 'utf8').replace(/\r\n/g, '\n');
const PANTALLAS = readdirSync(path.join(PUB, 'v2/js/pantallas')).map((f) => f.slice(0, -3)), ARMADO = !/^const VERSION = 'dev';$/m.test(lee('sw.js')), turno = () => new Promise((r) => setImmediate(r));

// ---------- grafo y precarga ----------
test('grafo: sigue lo que se importa al arrancar; lo de después, solo si se pide', () => {
  const F = { 'a/app.js': "import { x } from './b.js';\nimport './c.js';\nexport { y } from '../d.js'; const p = (n) => import(`./p/${n}.js`), v = () => import('./tarde.js');", 'a/b.js': "import{z}from'./c.js'", 'a/c.js': '', 'd.js': '', 'a/tarde.js': "import '../e.js'", 'e.js': '', 'a/p/uno.js': "import '../b.js'" }, lee_ = (f) => F[f] ?? assert.fail(f);
  assert.deepEqual(grafo('a/app.js', lee_), ['a/app.js', 'a/b.js', 'a/c.js', 'd.js']);
  assert.deepEqual(grafo('a/app.js', lee_, { todo: true, dir: (d) => (assert.equal(d, 'a/p/'), ['a/p/uno.js']) }).sort(), Object.keys(F).sort());
  const html = '<x>\n  <link rel="modulepreload" href="/viejo.js" />\n  <link rel="modulepreload" href="/otro.js" />\n<y>'; assert.equal(precarga(html, ['v2/a.js', 'v2/b.js']), '<x>\n  <link rel="modulepreload" href="/v2/a.js" />\n  <link rel="modulepreload" href="/v2/b.js" />\n<y>'); assert.throws(() => precarga('<x>', ['a.js']));
});
test('todo lo que app.js importa existe, y nada de la 2.0 trae módulos de la clásica por descuido', () => {
  const todos = ['v2/js/entrada.js', 'v2/js/app.js'].flatMap((f) => grafo(f, lee, { todo: true, dir: (d) => readdirSync(path.join(PUB, d)).map((x) => d + x) }));
  assert.deepEqual([...new Set(todos.filter((f) => !f.startsWith('v2/')))].sort(), ['betmath.js', 'vitals.js']); for (const n of PANTALLAS) assert.ok(todos.includes(`v2/js/pantallas/${n}.js`), n);
});

// ---------- css por pantalla ----------
const HOJAS_CSS = Object.fromEntries(await Promise.all(readdirSync(path.join(PUB, 'v2/css')).filter((f) => f !== 'anuncio.css').map(async (f) => [f.slice(0, -4), (await transform(lee(`v2/css/${f}`), { loader: 'css' })).code])));
const clases = (css) => new Set([...css.replace(/\{[^{}]*\}/g, '{}').matchAll(/\.(-?[a-z][\w-]*)/gi)].map((m) => m[1]));
test('piezas: saca del css solo lo que cumple, con sus @media y sus animaciones, y nada más', async () => {
  const css = (await transform('.a{color:red}.a-x,.b .a{color:blue}@media (width>1px){.a{top:0}.c{top:0}}@media print{.c{top:0}}@keyframes gira{to{rotate:1turn}}@keyframes otra{to{top:0}}.a i{animation:gira 1s}.c{animation:otra 1s}', { loader: 'css' })).code, p = piezas(css, /^\.a(?![\w-])/);
  assert.match(p, /color: red/); assert.doesNotMatch(p, /blue|\.c|print|otra/); assert.match(p, /@media[^{]*\{\n[\s\S]*top: 0/); assert.match(p, /@keyframes gira/);
  for (const [n, rx] of Object.entries(PIEZAS)) assert.ok(piezas(HOJAS_CSS[n], rx).length > 100, `${n}: la pieza que va en el núcleo cambió de nombre`);
});
test('cada pantalla lleva su css: ninguna clase que use un módulo se queda sin su hoja', () => {
  const nucleo = clases([...NUCLEO].map((n) => HOJAS_CSS[n]).concat(Object.entries(PIEZAS).map(([n, rx]) => piezas(HOJAS_CSS[n], rx))).join('\n'));
  // La armadura (app.js y lo que trae) solo puede usar lo del núcleo. voto.js, avisos.js y version.js salen en cualquier pantalla.
  const usa = (fs_) => new Set(fs_.flatMap((f) => lee(f).match(/\bp-[a-z]+(?:-[a-z\d]+)+\b/g) ?? [])), falta = (c, hs) => !nucleo.has(c) && Object.keys(HOJAS_CSS).some((n) => clases(HOJAS_CSS[n]).has(c)) && !hs.some((n) => clases(HOJAS_CSS[n]).has(c));
  for (const c of usa([...grafo('v2/js/app.js', lee), 'v2/js/version.js'])) assert.ok(!falta(c, []), `la app usa .${c} y no está en el núcleo`);
  for (const n of PANTALLAS) { const hs = hojasDe(n, lee); for (const h of hs) assert.ok(HOJAS_CSS[h], `${n} pide ${h}.css, que no existe`); for (const c of usa(grafo(`v2/js/pantallas/${n}.js`, lee))) assert.ok(!falta(c, hs), `${n} usa .${c} y no carga su hoja (ESTILA en scripts/build.mjs)`); }
  // Las que se mezclan entre pantallas.
  const de = (n) => hojasDe(n, lee).sort(); assert.deepEqual(de('casas'), ['casas', 'mias']); assert.deepEqual(de('mias'), ['casas', 'mias']); assert.deepEqual(de('partido'), ['mias', 'partido']); assert.deepEqual(de('cuenta'), ['cuenta', 'entrar']); assert.deepEqual(de('pausa'), ['mas']); assert.deepEqual(de('video'), ['gemas']); assert.deepEqual(de('hoy'), []); assert.deepEqual(de('bienvenida'), []);
});
test('cada hoja se queda en su pantalla: sin reglas sueltas que cambien las demás según por dónde se pasó', () => {
  const LIBRES = { casas: /^(\.hoja )?\.elige/, estrella: /^(dialog)?\.revela|^\.estrella-[dt]/, gemas: /^\.(tapa|p-video|gema-d|mas-g|vuelo)/, mas: /^\.(p-pausa|franjas)/, cuenta: /^\.p-entrar/ };
  const partes = (sel) => { let n = 0, x = ''; const out = []; for (const c of sel) { if (c === '(' || c === '[') n++; if (c === ')' || c === ']') n--; if (c === ',' && !n) { out.push(x.trim()); x = ''; } else x += c; } return [...out, x.trim()]; };
  for (const [n, css] of Object.entries(HOJAS_CSS)) { if (NUCLEO.has(n)) continue;
    for (const [, sel] of css.matchAll(/^ *([^@{}\s][^{}]*)\{/gm)) for (const s of partes(sel)) assert.ok(new RegExp(`\\.p-${n}(?![a-z])`).test(s) || LIBRES[n]?.test(s) || /^(from|to|\d+(\.\d+)?%)$/.test(s), `${n}.css: «${s}» no dice de qué pantalla es`); }
});

/** estilos.js con una página de mentira. baja(href) → true si llega. */
function montaEstilos(hojas, baja) {
  const links = [], pedidas = [], document = { createElement: () => { const l = { dataset: {}, remove() { links.splice(links.indexOf(l), 1); }, before(x) { links.splice(links.indexOf(l), 0, x); sale(x); } }; return l; }, head: { append: (l) => { links.push(l); sale(l); }, querySelectorAll: () => links } };
  const sale = (l) => { pedidas.push(l.href); queueMicrotask(() => (baja(l.href) ? l.onload() : l.onerror())); }, caja = { document, Map, Promise, Object, Error };
  const src = ARMADO ? lee('v2/js/estilos.js').replace(/(const [\w$]+=)\{"\/css\/.*?\]\}/, `$1${JSON.stringify(hojas)}`) : ponHojas(lee('v2/js/estilos.js'), hojas);
  vm.runInNewContext(`${src.replace(/export const estilo\s*=/, 'globalThis.estilo =')}`, caja); return { estilo: caja.estilo, links, pedidas };
}
test('estilo(): pone las hojas de la pantalla en el orden de la cascada, una sola vez, y avisa si no bajan', async () => {
  const H = { '/css/v2-partido.aaaaaaaaaa.css': ['partido'], '/css/v2-casas.bbbbbbbbbb.css': ['casas', 'mias'], '/css/v2-mias.cccccccccc.css': ['casas', 'mias', 'partido'] }; let hay = () => true;
  const e = montaEstilos(H, (u) => hay(u)); await e.estilo('hoy'); assert.equal(e.pedidas.length, 0, 'lo del núcleo resuelve ya');
  await e.estilo('mias'); await e.estilo('partido'); await e.estilo('casas'); assert.deepEqual(e.links.map((l) => l.href), Object.keys(H)); assert.equal(e.pedidas.length, 3);
  const vieja = montaEstilos(H, (u) => u.startsWith('/v2/css/')); await vieja.estilo('partido'); assert.deepEqual(vieja.links.map((l) => l.href).sort(), ['/v2/css/mias.css', '/v2/css/partido.css'], 'una pestaña de antes de publicar usa la suelta'); assert.ok(existsSync(path.join(PUB, 'v2/css/partido.css')));
  const sin = montaEstilos(H, (u) => hay(u)); hay = () => false; await assert.rejects(sin.estilo('partido'), (x) => x.red === true && /internet/.test(x.message)); assert.equal(sin.links.length, 0); hay = () => true; await sin.estilo('partido'); assert.equal(sin.links.length, 2, 'al reintentar, baja');
});
if (!ARMADO) test('en desarrollo no hay hojas aparte: estilo() resuelve de inmediato', async () => { const { estilo } = await import('../public/v2/js/estilos.js'); await Promise.all(PANTALLAS.map((n) => estilo(n))); });

// ---------- ya armado: lo que sale del build ----------
if (ARMADO) test('armado: todo lo del precache existe y es solo de la 2.0; cada pantalla encuentra su hoja y app.js precarga su grafo', () => {
  const pre = JSON.parse(/^const PRECACHE = (\[[^\]]*\]);$/m.exec(lee('sw.js'))[1]), html = lee('index.html'), hojas = JSON.parse(/const [\w$]+=(\{"\/css\/.*?\]\})/.exec(lee('v2/js/estilos.js'))[1]);
  for (const u of pre) assert.ok(existsSync(path.join(PUB, u === '/' ? 'index.html' : u)), u); assert.equal(new Set(pre).size, pre.length); assert.ok(pre.length < 80, `${pre.length} archivos`);
  assert.ok(!pre.some((u) => /clasica|\/legal\/|latin-ext|icon-512|maskable|\/views\/|^\/app\.js$/.test(u))); for (const u of pre) if (u !== '/') assert.doesNotMatch(u.slice(1), SKIP);
  for (const n of PANTALLAS) for (const h of hojasDe(n, lee)) { const u = Object.keys(hojas).find((x) => x.startsWith(`/css/v2-${h}.`)); assert.ok(u && hojas[u].includes(n), `${n} → ${h}`); assert.ok(pre.includes(u), u); }
  assert.deepEqual([...html.matchAll(/rel="modulepreload" href="\/([^"]+)"/g)].map((m) => m[1]), grafo('v2/js/app.js', lee)); assert.equal(html.match(/rel="stylesheet"/g).length, 1);
});

// ---------- entrada.js: lo que se adelanta ----------
function entra(hash, { guardado = {}, pathname = '/', libre = true, red = async (u) => new Response(u) } = {}) {
  const ls = new Map(Object.entries(guardado).map(([k, v]) => [k, JSON.stringify(v)])), precarga_ = [], pedidos = [], registros = [], oyen = {}, relojes = [], ratos = [];
  const self = { ...(libre && { requestIdleCallback: true }) }, sw = { register: async (u) => { registros.push(u); return { reg: 1 }; }, addEventListener() {} };
  vm.runInNewContext(lee('v2/js/entrada.js').replace(/import\((['"])\.\.\/\.\.\/vitals\.js\1\)/, 'traeVitals()'), { self, location: { hash, pathname, search: '', replace() {} }, navigator: { serviceWorker: sw }, console, Event, dispatchEvent: (e) => { for (const f of [...(oyen[e.type] ?? [])]) f(e); }, matchMedia: () => ({ matches: false, addEventListener() {} }), traeVitals: async () => self.vitals ?? { initVitals() {} },
    addEventListener: (t, f) => (oyen[t] ??= new Set()).add(f), removeEventListener: (t, f) => oyen[t]?.delete(f), requestIdleCallback: (f) => ratos.push(f), setTimeout: (f, ms) => { relojes.push([f, ms]); }, fetch: (u, o) => { pedidos.push(u); assert.ok(o?.signal || u === '/api/config'); return red(u); }, AbortSignal, Promise, Date, URL,
    localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) }, document: { documentElement: { dataset: {} }, querySelector: () => null, createElement: () => ({}), head: { append: (l) => precarga_.push(l.href) } } });
  return { self, precarga: precarga_, pedidos, registros, relojes, ratos, oye: (t, e) => { for (const f of [...(oyen[t] ?? [])]) f(e); } };
}
const MAYOR = { oddsy2: { mayor: true } }, TRES = ['/api/app/jugadas', '/api/app/partidos', '/api/app/resumen'], ESTRELLAS = '/api/cuenta/estrellas', PIDE = [...TRES, ESTRELLAS];
test('entrada: con la edad confirmada adelanta Hoy y sus cuatro pedidos; sin confirmarla, la bienvenida; nunca lo que no se va a usar', async () => {
  for (const h of ['', '#hoy']) { const e = entra(h, { guardado: MAYOR }); assert.deepEqual(e.precarga, ['/v2/js/pantallas/hoy.js', '/v2/js/gemas.js']); assert.deepEqual(e.pedidos, PIDE); assert.deepEqual(Object.keys(e.self.oddsyAdelanto), PIDE); assert.equal(await (await e.self.oddsyAdelanto[TRES[0]]).text(), TRES[0]); }
  const clasica = entra('', { guardado: { 'oddsy.rg': { adult: '2026-12-01T00:00:00Z' } } }); assert.deepEqual(clasica.pedidos, PIDE, 'ya la confirmó en la clásica');
  for (const h of ['', '#hoy', '#partido-epl-1', '#gemas']) { const e = entra(h); assert.deepEqual(e.precarga, ['/v2/js/pantallas/bienvenida.js'], h); assert.equal(e.pedidos.length, 0); }
  const pausa = { ...MAYOR, 'oddsy.rg': { pausedUntil: new Date(Date.now() + 864e5).toISOString() } };
  for (const [h, o] of [['#partido-epl-1', { guardado: MAYOR }], ['#hoyo', { guardado: MAYOR }], ['', { guardado: pausa }], ['#entrar'], ['#entrar-crear'], ['#cuenta'], ['#mas-contacto'], ['#pausa'], ['', { guardado: MAYOR, pathname: '/anuncio.html' }]]) { const e = entra(h, o); assert.deepEqual([e.precarga, e.pedidos], [[], []], h); assert.equal(e.self.oddsyAdelanto, undefined); }
});
test('entrada: las direcciones adelantadas son las que pide Hoy, y un adelanto que falla no revienta ni se queda viejo', async () => {
  const hoy = lee('v2/js/pantallas/hoy.js'); for (const u of TRES) assert.match(hoy, new RegExp(`\\(\\s*["']${u.split('/').pop()}["']\\s*,\\s*null`), u); assert.match(hoy, /import\(["']\.\.\/gemas\.js["']\)/); assert.match(hoy, /[\w$]+\(["']estrellas["']\)/, 'armado, trae() queda con otro nombre');
  const sueltas = []; const oye = (e) => sueltas.push(e); process.on('unhandledRejection', oye);
  const e = entra('', { guardado: MAYOR, red: async () => { throw new TypeError('sin red'); } }); await new Promise((r) => setTimeout(r, 20)); process.off('unhandledRejection', oye); assert.equal(sueltas.length, 0); await assert.rejects(e.self.oddsyAdelanto[TRES[0]]);
  const [vacia, ms] = e.relojes.find(([, t]) => t >= 20_000); assert.ok(ms <= 60_000); vacia(); assert.equal(Object.keys(e.self.oddsyAdelanto).length, 0);
});
test('entrada: el service worker y la medición esperan a que cargue la página y haya un rato libre', async () => {
  for (const libre of [true, false]) { const e = entra('', { guardado: MAYOR, libre }); await turno(); assert.equal(e.registros.length, 0); e.oye('load'); await turno(); assert.equal(e.registros.length, 0, 'todavía no: falta el rato libre');
    (libre ? e.ratos : e.relojes.filter(([, ms]) => ms === 2000).map(([f]) => f)).forEach((f) => f()); await turno(); assert.deepEqual(e.registros, ['/sw.js']); assert.deepEqual({ ...await e.self.oddsyRegistro }, { reg: 1 }); }
});
test('entrada: una falla del arranque, antes de que llegue vitals.js, también se cuenta', async () => {
  class Falla { constructor(type, o) { this.type = type; this.message = o.message; } } const e = entra('', { guardado: MAYOR }), vistas = []; let muestra;
  e.self.vitals = { initVitals: (o) => { muestra = o.sample; } }; e.oye('error', new Falla('error', { message: 'se cayó app.js' }));
  // vitals.js escucha «error»: aquí, un oyente de mentira que se pone cuando arranca.
  const pon = e.self.vitals.initVitals; e.self.vitals.initVitals = (o) => { pon(o); vistas.push('lista'); }; e.oye('load'); await turno(); e.ratos.forEach((f) => f()); await turno(); await turno();
  assert.deepEqual(vistas, ['lista']); assert.equal(typeof muestra, 'function');
});

// ---------- lo que se mide ----------
test('vitals: de la 2.0 viaja solo el nombre de la pantalla, y de una falla nada que diga de quién es', () => {
  for (const [h, r] of [['#hoy', '#hoy'], ['#partido-epl-740123', '#partido'], ['#preguntar-Mi correo es ana@correo.com', '#preguntar'], ['#jugador-nba-1966?x=1', '#jugador'], ['#%3Cscript', '#otra'], ['#Ana', '#otra'], ['#/nba/props/123?x=1', '#/nba/props'], ['', '#/']]) assert.equal(routeOf(h), r, h);
  assert.equal(sinDatos('No existe ana.perez@correo.com.co en https://oddsybet.vercel.app/?token=abc#entrar-x:3:1'), 'No existe (correo) en https://oddsybet.vercel.app/?…:3:1'); assert.equal(sinDatos(null), '');
  assert.match(lee('legal/privacidad.html'), /Fallas y velocidad de la app/); // la política ya lo cuenta: si se quita de allá, se apaga aquí
});
test('Lighthouse: mide una página del servidor, los pronósticos y Hoy con la edad confirmada; el css tiene un tope que sí falla', () => {
  const c = JSON.parse(readFileSync(path.join(PUB, '../lighthouserc.json'), 'utf8')).ci, urls = c.collect.url.map((u) => u.replace(/^http:\/\/127\.0\.0\.1:\d+/, '')); for (const u of ['/guias/que-es-una-cuota', '/pronosticos', '/#hoy']) assert.ok(urls.includes(u), u);
  assert.ok(c.assert.assertMatrix.some((x) => x.assertions['resource-summary:stylesheet:size']?.[0] === 'error')); assert.ok(existsSync(path.join(PUB, '..', c.collect.puppeteerScript))); assert.match(readFileSync(path.join(PUB, '..', c.collect.puppeteerScript), 'utf8'), /oddsy2/);
});

// Las piezas comunes de la app (public/v2/js/base.js, estado.js, sesion.js, base.css) y lo que el servidor hace para ellas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pedir } from '../lib/app2/index.mjs';
import { createCuenta } from '../lib/cuenta/index.mjs';

// Lo mínimo de navegador. Dos pestañas comparten localStorage: cada import con ?x carga otra copia del módulo.
const guardado = new Map(), oyentes = [];
globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => { guardado.set(k, String(v)); }, removeItem: (k) => { guardado.delete(k); } };
globalThis.addEventListener = (t, f) => { oyentes.push([t, f]); };
globalThis.location ??= { hash: '#hoy' };
const B = await import('../public/v2/js/base.js');
const espera = () => new Promise((r) => setTimeout(r, 5)), nombre = (e) => Object.assign(new Error('x'), { name: e });

test('datos: sin red o muy lenta se dice con palabras y con red: true; la próxima vez se vuelve a pedir', async () => {
  let n = 0; globalThis.fetch = async (_, o) => { n++; assert.ok(o.signal instanceof AbortSignal, 'todo pedido tiene límite'); throw nombre(n === 1 ? 'TimeoutError' : 'TypeError'); };
  await assert.rejects(B.datos('a1'), (e) => e.red === true && /muy lenta/.test(e.message));
  await assert.rejects(B.datos('a1'), (e) => e.red === true && /Sin conexión/.test(e.message));
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({ error: 'Vuelve en un rato.' }) });
  await assert.rejects(B.datos('a1'), (e) => e.status === 503 && !e.red && e.message === 'Vuelve en un rato.');
  globalThis.fetch = async () => ({ ok: false, status: 502, json: async () => ({ error: 'ESPN respondió 500' }) });
  await assert.rejects(B.datos('a1'), (e) => e.status === 502 && !/ESPN|500/.test(e.message), 'un código de error no le dice nada a nadie');
});
test('datos: lo que se pidió antes de cargar los módulos se usa una vez; si falló, se pide de nuevo', async () => {
  let n = 0; globalThis.fetch = async () => { n++; return { ok: true, status: 200, json: async () => ({ data: 'red' }) }; };
  globalThis.oddsyAdelanto = { '/api/app/b1': Promise.resolve({ ok: true, json: async () => ({ data: 'adelanto' }) }), '/api/app/b2': Promise.reject(nombre('TypeError')) };
  assert.equal(await B.datos('b1'), 'adelanto'); assert.equal(n, 0);
  assert.equal(await B.datos('b1', null, { fresco: true }), 'red'); assert.equal(n, 1);
  assert.equal(await B.datos('b2'), 'red'); assert.equal(n, 2);
  delete globalThis.oddsyAdelanto;
});
test('fechas: un solo formateador por formato, en hora de Colombia', () => {
  assert.equal(B.formato({ weekday: 'long' }), B.formato({ weekday: 'long' }));
  assert.notEqual(B.formato({ weekday: 'long' }), B.formato({ weekday: 'short' }));
  assert.equal(B.diaISO('2026-12-28T03:00:00Z'), '2026-12-27');
});
test('fechas y números a mano: iguales a Intl en todas las horas del año; una fecha que no se entiende no se pinta', () => {
  const pon = (o, i = 'es-CO') => { const f = new Intl.DateTimeFormat(i, { timeZone: 'America/Bogota', ...o }); return (t) => f.format(new Date(t)); };
  const H = pon({ hour: 'numeric', minute: '2-digit', hour12: true }), F = pon({ day: 'numeric', month: 'short' }), D = pon({}, 'en-CA'), L = pon({ weekday: 'long', day: 'numeric', month: 'short' });
  for (let t = Date.UTC(2026, 11, 20, 0, 7), i = 0; i < 24 * 367; i++, t += 36e5) {
    assert.equal(B.hora(t), H(t).replace(/\s/g, '\u00a0')); assert.equal(B.fecha(new Date(t).toISOString()), F(t)); assert.equal(B.diaISO(t), D(t));
    if (Math.abs(t - Date.now()) > 3 * 864e5) assert.equal(B.cuando(t), `${L(t)}, ${B.hora(t)}`);
  }
  for (const x of [0, 7, 999, 1000, 12345, 1234567, -1234, 0.5, 1234.5]) for (const d of [0, 2]) assert.equal(B.num(x, d), x.toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d }));
  for (const f of [B.hora, B.fecha, B.diaISO, B.cuando]) assert.throws(() => f('mañana'), RangeError);
});
test('regla: escala fija; un precio mejor siempre queda más a la derecha y el que se sale lleva flecha', () => {
  const a = B.enRegla(2), b = B.enRegla(1.5);
  assert.equal(a(2).x.toFixed(6), b(1.5).x.toFixed(6), 'lo que vale cae siempre en el mismo sitio');
  assert.ok(a(1.8).x < a(2).x && a(2).x < a(2.2).x);
  assert.deepEqual([a(1.2), a(9)], [{ x: 3, fuera: -1 }, { x: 97, fuera: 1 }]);
  assert.match(String(B.conFlecha('Betano 9.00', 1)), /→/); assert.equal(B.conFlecha('Betano 2.00', 0), 'Betano 2.00');
});
test('veredicto: tres respuestas, siempre las mismas, y la frase no se contradice con ellas', () => {
  const j = { vale: 1.8, desde: 1.9 };
  assert.deepEqual([1.95, 1.85, 1.5].map((p) => B.veredicto(p, j).texto), ['Vale la pena', 'Paga lo justo', 'No vale la pena']);
  assert.match(B.porque(null, j), /si te pagan 1\.90 o más/); assert.match(B.porque(1.5, j), /menos de los 1\.80/); assert.match(B.porque(1.85, j), /desde 1\.90/);
});
test('Dijimos / Pasó: se lee como una frase', () => {
  const s = String(B.dijimosPaso(0.61, 0.58)); assert.match(s, /aria-label="Dijimos 61\u00a0% y pasó 58\u00a0%"/); assert.match(s, /--w:61%/); assert.match(s, /class="real" style="--w:58/);
});

test('dos pestañas: guardar en una no borra lo que se anotó en la otra', async () => {
  const [{ estado: una }, { estado: otra }] = [await import('../public/v2/js/estado.js?una'), await import('../public/v2/js/estado.js?otra')], dicho = [];
  una.set('apuestas', [{ id: 1 }]); otra.set('tema', 'dark');
  assert.deepEqual([otra.get('apuestas'), JSON.parse(guardado.get('oddsy2')).apuestas], [[{ id: 1 }], [{ id: 1 }]]);
  una.al((k, v) => dicho.push([k, v])); for (const [t, f] of oyentes) if (t === 'storage') f({ key: 'oddsy2' });
  assert.deepEqual(dicho, [['tema', 'dark']], 'y la otra se entera');
});
test('sin espacio para guardar, la app sigue con lo que hay en memoria', async () => {
  const { estado } = await import('../public/v2/js/estado.js?llena'), pon = localStorage.setItem; localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  estado.set('banco', 50000); estado.set('tema', 'light'); localStorage.setItem = pon; assert.deepEqual([estado.get('banco'), estado.get('tema')], [50000, 'light']);
});

test('sesión: cerrar sin red no dice que cerró; una vencida se renueva sola y lo público se sigue viendo', async () => {
  const { sesion, trae } = await import('../public/v2/js/sesion.js?nucleo'), pide = [], r = (status, cuerpo = {}) => ({ ok: status < 400, status, json: async () => cuerpo });
  const con = (f) => { globalThis.fetch = async (u, o) => { pide.push([u, o.headers['x-oddsy-sesion'] ?? null]); return f(u, o); }; };
  con(() => r(200, { username: 'ana', completo: true })); await sesion.carga(); assert.equal(pide[0][1], null, 'todavía no sabe quién es');
  con(() => { throw new TypeError('x'); }); await assert.rejects(sesion.sal(), (e) => e.red === true); assert.equal(sesion.entro, true);
  con(() => r(502)); await assert.rejects(sesion.sal()); assert.equal(sesion.entro, true);
  let vencio = true; con((u) => (u === '/api/auth/refresh' ? (vencio = false, r(200)) : vencio ? r(401, { code: 'sesion' }) : r(200, { abierta: true })));
  pide.length = 0; assert.deepEqual(await trae('estrellas'), { abierta: true }); assert.equal(pide[0][1], '1'); assert.equal(sesion.entro, true);
  await espera(); con((u) => { if (u === '/api/auth/refresh') return r(503); return r(401, { code: 'sesion' }); });
  await assert.rejects(trae('estrellas')); assert.equal(sesion.entro, true, 'el servidor caído no cierra la sesión');
  await espera(); con((u, o) => (u === '/api/auth/refresh' ? r(401) : o.headers['x-oddsy-sesion'] ? r(401, { code: 'sesion' }) : r(200, { abierta: false })));
  assert.deepEqual(await trae('estrellas'), { abierta: false }); assert.equal(sesion.entro, false);
});
test('servidor: una ruta pública con sesión vencida pide renovarla; a un visitante le contesta', async () => {
  const c = createCuenta({ db: { rest: async () => [] }, auth: { vivo: async () => false, verify: async () => null } });
  const pide = (headers) => c.handle({ method: 'GET', path: 'estrellas', query: new URLSearchParams(), headers });
  await assert.rejects(pide({ 'x-oddsy-sesion': '1' }), (e) => e.status === 401 && e.code === 'sesion');
  assert.equal((await pide({}).catch((e) => e)).code === 'sesion', false);
});
test('servidor: un partido se guarda según cómo vaya; andando nunca, y la copia de la previa muere al empezar', async () => {
  const T0 = Date.parse('2026-12-27T15:00:00Z'), m = new Map(), db = { cacheGet: async (k) => m.get(k) ?? null, cacheSet: async (k, v) => { m.set(k, v); } }, url = new URL('http://x/api/app/x?id=1');
  let estado = 'previa', n = 0; const rutas = { x: { params: ['id'], cdn: 30, l2: 90, vida: (p, now) => (p.estado === 'previa' ? { fresca: 90, sirve: Math.max(0, (Date.parse(p.inicio) - now) / 1000) } : { fresca: 0, sirve: 0 }), armar: async () => ({ estado, inicio: '2026-12-27T15:05:00Z', n: ++n }) } };
  const va = async (s) => (await pedir(url, { db, rutas, now: T0 + s * 1000 })).cuerpo.data.n;
  assert.deepEqual([await va(0), await va(60)], [1, 1]); assert.equal(await va(100), 1); await espera(); assert.equal(n, 2, 'vieja pero sirve: se rehace por detrás');
  estado = 'vivo'; assert.equal(await va(301), 3, 'ya empezó: la previa no se muestra más'); assert.equal(await va(302), 4);
});

test('colores: texto AA y bordes 3:1 sobre los tres fondos, de día y de noche', async () => {
  const css = await readFile(new URL('../public/v2/css/base.css', import.meta.url), 'utf8');
  const de = (t) => { const x = new RegExp(`--${t}:light-dark\\((#[0-9a-f]{3,6}),(#[0-9a-f]{3,6})\\)`).exec(css); assert.ok(x, `falta --${t}`); return [x[1], x[2]].map((c) => (c.length === 4 ? `#${[...c.slice(1)].map((d) => d + d).join('')}` : c)); };
  const luz = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contra = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const m of [0, 1]) for (const f of ['bg', 'panel', 'panel2']) {
    for (const t of ['ink', 'muted', 'si', 'justo', 'no', 'basket', 'futbol', 'tenis']) assert.ok(contra(de(t)[m], de(f)[m]) >= 4.5, `--${t} sobre --${f} (${m ? 'noche' : 'día'}): ${contra(de(t)[m], de(f)[m]).toFixed(2)}`);
    assert.ok(contra(de('borde')[m], de(f)[m]) >= 3, `--borde sobre --${f} (${m ? 'noche' : 'día'}): ${contra(de('borde')[m], de(f)[m]).toFixed(2)}`);
  }
});

test('avisos: el que se quita mientras se sincroniza no vuelve a aparecer', async () => {
  const pone = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  pone('navigator', { userAgent: 'Android', platform: 'Linux', maxTouchPoints: 5, serviceWorker: { ready: new Promise(() => {}) } }); pone('Notification', { permission: 'granted' }); pone('PushManager', {}); pone('window', globalThis);
  guardado.set('oddsy.track', JSON.stringify({ deviceId: 'd', secret: 's' }));
  const { estado } = await import('../public/v2/js/estado.js'), { sincroniza, quitaAviso } = await import('../public/v2/js/avisos.js');
  const a = { clave: 'epl-1|1x2|Local', partido: 'epl-1', mercado: '1x2', seleccion: 'Local', local: 'A', visitante: 'B', texto: 'Gana A', cuota: 1.9, inicio: new Date(Date.now() + 36e5).toISOString(), creado: new Date().toISOString(), estado: 'activo', servidor: true };
  estado.set('avisos', [a]); let suelta; const quitadas = [], r = (d) => ({ ok: true, status: 200, json: async () => d });
  globalThis.fetch = async (u, o) => { if (/avisos-quitar/.test(u)) { quitadas.push(JSON.parse(o.body).clave); return r({}); } await new Promise((ok) => { suelta = ok; }); return r({ avisos: [a], prefs: {} }); };
  const va = sincroniza(); await espera(); await quitaAviso(a.clave); suelta(); await va;
  assert.deepEqual(estado.get('avisos'), []); assert.deepEqual(quitadas, [a.clave]);
});

test('campana: cuenta solo los avisos que llegaron, no se han visto y todavía sirven', async () => {
  const { porVer } = await import('../public/v2/js/avisos.js'), en = (h) => new Date(Date.now() + h * 36e5).toISOString(), a = (estado, inicio, avisado) => ({ estado, inicio, avisado });
  const l = [a('activo', en(3)), a('avisado', en(3), en(-1)), a('avisado', en(3), en(-5)), a('avisado', en(-1), en(-2)), a('vencido', en(-9))];
  assert.equal(porVer(l).length, 2); assert.equal(porVer(l, Date.now() - 2 * 36e5).length, 1); assert.equal(porVer(l, Date.now()).length, 0); assert.equal(porVer(undefined).length, 0);
});

test('letra: el tamaño general es 1rem y ningún texto fijo queda en px', async () => {
  const { readdirSync, readFileSync } = await import('node:fs'), D = new URL('../public/v2/css/', import.meta.url);
  assert.match(readFileSync(new URL('base.css', D), 'utf8'), /\bbody\{[^}]*font:1rem\/1\.5 Inter/); // un cambio en serie lo dejó una vez en 1.375rem y agrandaba todo lo que no dice su tamaño
  for (const f of readdirSync(D)) for (const [, px] of readFileSync(new URL(f, D), 'utf8').matchAll(/font(?:-size)?:(?:\d{3} )?(\d+(?:\.\d+)?)px/g)) assert.ok(Number(px) > 34, `${f}: ${px}px no crece con la letra de la persona; usa rem`);
});

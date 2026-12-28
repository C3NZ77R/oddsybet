// Lo que se arregló en cuenta, apuestas, avisos, gemas, estrella, tabla, «Más» y la bienvenida, para que no vuelva.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Estas pruebas leen el código como se escribió: armado para publicar queda comprimido (Vercel arma y después prueba; el CI prueba antes y después).
const ARMADO = !/^const VERSION = 'dev';$/m.test(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'));

// Lo mínimo de navegador que tocan estos módulos al cargar.
const guardado = new Map();
globalThis.localStorage ??= { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => { guardado.set(k, String(v)); }, removeItem: (k) => { guardado.delete(k); } };
const nodo = () => ({ classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, dataset: {}, append() {}, remove() {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
globalThis.document ??= { documentElement: nodo(), body: nodo(), createElement: nodo, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
globalThis.location ??= { hash: '#hoy' };
const { sesion } = await import('../public/v2/js/sesion.js');
const { RESULTADO, sepaQuien, siCambiaQuien, reintenta } = await import('../public/v2/js/gemas.js');
const { porQueNo } = await import('../public/v2/js/pantallas/estrella.js');
const { AVATARES, dibujo } = await import('../public/v2/js/avatares.js');

const V2 = new URL('../public/v2/', import.meta.url), lee = (f) => readFileSync(new URL(f, V2), 'utf8').replace(/\r\n/g, '\n');
const PANTALLAS = ['entrar', 'cuenta', 'mias', 'avisos', 'gemas', 'video', 'estrella', 'ranking', 'mas', 'bienvenida'];
const JS = [...PANTALLAS.map((p) => `js/pantallas/${p}.js`), 'js/apuestas.js', 'js/gemas.js', 'js/calificar.js', 'js/dispositivo.js'];
const CSS = ['entrar', 'cuenta', 'mias', 'avisos', 'gemas', 'estrella', 'ranking', 'mas', 'bienvenida'].map((p) => `css/${p}.css`);
const responde = (status, cuerpo) => { globalThis.fetch = async () => ({ ok: status < 400, status, json: async () => cuerpo }); };
const sinRed = () => { globalThis.fetch = async () => { throw new TypeError('sin red'); }; };

test('estrella: «Hoy no hay partidos» solo cuando de verdad no hay', () => {
  assert.equal(porQueNo(null), 'Hoy no hay estrella.', 'sin datos no se afirma nada de los partidos');
  assert.equal(porQueNo({ hoy: 0 }), 'Hoy no hay partidos.');
  assert.match(porQueNo({ hoy: 0, proximo: { inicio: '2030-01-05T20:00:00Z', ligaNombre: 'NBA' } }), /^Hoy no hay partidos\. El próximo: .+, NBA\.$/);
  assert.equal(porQueNo({ hoy: 1 }), 'Hoy hay un partido, pero ninguna jugada nos convenció.');
  assert.equal(porQueNo({ hoy: 7 }), 'Hoy hay 7 partidos, pero ninguna jugada nos convenció.');
  assert.equal(porQueNo({}), 'Hoy ninguna jugada nos convenció.', 'si no vino la cuenta, no se dice que no hay');
});

test('estrella: «Por cerrar» no es un resultado', () => {
  assert.deepEqual(Object.keys(RESULTADO).sort(), ['ganada', 'nula', 'perdida']); assert.equal(RESULTADO.ganada, 'Se cumplió'); assert.equal(RESULTADO.perdida, 'No se cumplió');
});

test('gemas: sin red no se sabe quién es, y eso no es «no tienes cuenta»', async () => {
  sinRed(); await assert.rejects(sepaQuien()); assert.equal(sesion.sabida, false);
  let veces = 0; const cambia = siCambiaQuien(() => { veces++; });
  await assert.rejects(cambia.sepa()); assert.equal(veces, 0);
  responde(200, { username: 'ana', completo: true, gemas: { saldo: 10 } }); await sesion.carga(); assert.equal(veces, 1, 'al saberse quién es, la pantalla se repinta sola');
  sesion.saldo(30); assert.equal(veces, 1, 'cambiar el saldo no repinta toda la pantalla');
  responde(401, { code: 'sesion' }); await cambia.sepa(); await sesion.carga({ fresco: true }); assert.equal(veces, 2, 'salió: se repinta');
  cambia.deja(); responde(200, { username: 'beto', completo: true }); await sesion.carga({ fresco: true }); assert.equal(veces, 2, 'al dejar la pantalla ya no pinta');
});

test('gemas: lo que cambia mientras la pantalla ya está preguntando no la pinta dos veces', async () => {
  // Otra persona entró desde otra pestaña y la sesión todavía no se sabía.
  sinRed(); responde(401, { code: 'sesion' }); await sesion.carga({ fresco: true });
  let veces = 0; const cambia = siCambiaQuien(() => { veces++; }); responde(200, { username: 'ana', completo: true });
  await cambia.sepa(); assert.equal(veces, 0); cambia.deja();
});

test('Reintentar: dice que carga, no se dispara dos veces y vuelve a su texto', async () => {
  const at = new Map(), b = { textContent: 'Reintentar', isConnected: true, hasAttribute: (k) => at.has(k), setAttribute: (k, v) => at.set(k, v), removeAttribute: (k) => at.delete(k) };
  let suelta, veces = 0; const va = reintenta(b, null, () => { veces++; return new Promise((r) => { suelta = r; }); });
  assert.equal(b.textContent, 'Cargando…'); assert.equal(at.get('aria-busy'), 'true'); await reintenta(b, null, () => { veces++; }); assert.equal(veces, 1);
  suelta(); await va; assert.equal(b.textContent, 'Reintentar'); assert.equal(at.has('aria-busy'), false);
});

if (!ARMADO) test('cuenta: si no se pudo cerrar la sesión lo dice, y al borrar la cuenta no pide cerrarla', () => {
  const s = lee('js/pantallas/cuenta.js'), salir = s.slice(s.indexOf("'Cerrando…'")).split('\n')[0];
  assert.match(salir, /try \{ await sesion\.sal\(\); .*\} catch \{ brindis\('No pudimos cerrar la sesión\. Revisa tu internet e intenta de nuevo\.', \{ mal: true \}\)/);
  assert.match(s, /auth\('delete'.*sesion\.sal\(\{ ya: true \}\)/);
});

if (!ARMADO) test('las pantallas con reloj repintan por partes: no cierran lo abierto ni sueltan el foco', () => {
  for (const p of ['mias', 'avisos']) { const s = lee(`js/pantallas/${p}.js`); assert.match(s, /repinta\(/, p); assert.match(s, /solo/, p); }
  assert.match(lee('js/pantallas/avisos.js'), /class="viejos"/);
});

if (!ARMADO) test('mis apuestas: «Deshacer» no se va solo', () => {
  const s = lee('js/pantallas/mias.js'); assert.match(s, /data-deshacer/); assert.deepEqual(s.match(/setTimeout\([^;]*;/g), ['setTimeout(() => URL.revokeObjectURL(u), 4000);'], 'el único reloj es el de la copia que se descarga');
});

test('un campo sin error no lleva aria-invalid vacío', () => {
  for (const f of JS) assert.doesNotMatch(lee(f), /toggleAttribute\('aria-invalid'/, f);
});

test('entrar: el error se anuncia y la foto también se mueve con botones', async () => {
  const s = lee('js/pantallas/entrar.js'); assert.match(s, /role="alert"/); assert.match(s, /data-mueve/); assert.match(s, /Mover la foto hacia/);
});

if (!ARMADO) test('cada pantalla con su nombre de siempre', () => {
  for (const f of JS) { const s = lee(f); assert.doesNotMatch(s, /\bMías\b|Tabla de rachas/, f); }
  const mas = lee('js/pantallas/mas.js'); for (const n of ['Aciertos y fallos', '¿Vale la pena?', 'Rachas de equipos', 'Duelo de tenistas', 'Tabla de la gente', 'Mis avisos']) assert.ok(mas.includes(n), n);
  assert.match(lee('js/pantallas/mias.js'), /titulo: 'Mis apuestas'/); assert.match(lee('js/pantallas/ranking.js'), /titulo: 'Tabla de la gente'/);
});

test('bienvenida: el título dice qué es, la pregunta va debajo y el botón confirma la edad', () => {
  const s = lee('js/pantallas/bienvenida.js'), h1 = s.indexOf('<h1>Predicciones de fútbol, básquet y tenis</h1>'), h2 = s.indexOf('¿Qué deportes sigues?</h2>');
  assert.ok(h1 > 0 && h2 > h1); assert.match(s, /aria-labelledby="b-dep"/); assert.match(s, /Tengo 18 años o más, entrar/); assert.match(s, /Al entrar aceptas/);
});

test('los colores de un deporte no visten lo que no es de un deporte', () => {
  for (const [f, cual] of [['css/ranking.css', 'estreno'], ['css/avisos.css', 'suena']]) for (const l of lee(f).split('}')) if (l.includes(`.${cual}`)) assert.doesNotMatch(l, /--campo-(futbol|basket|tenis)/, `${f}: ${l.trim()}`);
  const mas = lee('js/pantallas/mas.js'); for (const a of ['#casas', '#rachas']) assert.match(mas, new RegExp(`<a href="${a}"><h2>`), `${a}: una puerta neutra, sin dep-…`);
});

test('«@usuario» se lee sobre los doce dibujos', () => {
  const css = lee('css/entrar.css'); for (const r of css.match(/[^{}]*\.arroba[^{}]*\{[^}]*\}/g) ?? []) if (!/\.falta\{/.test(r)) assert.doesNotMatch(r, /opacity/, r.trim());
  const luz = (hex) => { const n = hex.length === 4 ? hex.replace(/[^#]/g, '$&$&') : hex, [r, g, b] = [1, 3, 5].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const a of AVATARES) { const d = dibujo(a), [x, y] = [luz(d.tinta), luz(d.fondo)].sort((p, q) => q - p), r = (x + 0.05) / (y + 0.05); assert.ok(r >= 4.5, `${a}: ${r.toFixed(2)}`); }
});

test('letra de 13 px o más en estas pantallas', () => {
  for (const f of CSS) for (const [t, n] of lee(f).matchAll(/font-size:(\d+(?:\.\d+)?)px/g)) assert.ok(Number(n) >= 13, `${f}: ${t}`);
});

test('todas las pantallas cargan y tienen un título propio', async () => {
  const t = await Promise.all(PANTALLAS.map(async (p) => { const { titulo } = (await import(`../public/v2/js/pantallas/${p}.js`)).default; return typeof titulo === 'function' ? titulo('') : titulo; }));
  assert.ok(t.every(Boolean), t.join()); assert.equal(new Set(t).size, t.length, t.join());
});

// Hoy, Partido, Predice y Tenis: lo que se corrigió en la auditoría y no debe volver. Sin red ni navegador: cuentas puras y el texto de los archivos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CADA, proximaVuelta, seFueron, sinJugada } from '../public/v2/js/pantallas/hoy.js';
import { enlace, grupos } from '../public/v2/js/pantallas/partido.js';
import { PALABRA, junta } from '../public/v2/js/pantallas/predice.js';
// Estas pruebas leen el código como se escribió: armado para publicar queda comprimido (Vercel arma y después prueba; el CI prueba antes y después).
const ARMADO = !/^const VERSION = 'dev';$/m.test(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'));

const lee = (f) => readFileSync(new URL(`../public/v2/${f}`, import.meta.url), 'utf8');
const MIAS = ['hoy', 'partido', 'predice', 'tenis'], js = Object.fromEntries(MIAS.map((n) => [n, lee(`js/pantallas/${n}.js`)])), css = Object.fromEntries([...MIAS, 'voto'].map((n) => [n, lee(`css/${n}.css`)]));
const T = Date.parse('2026-12-27T15:00:00Z'), en = (min) => new Date(T + min * 6e4).toISOString();
const g = (clave, estado, min = 0, x = {}) => ({ clave, estado, inicio: en(min), deporte: 'futbol', local: { nombre: 'Chelsea', corto: 'Chelsea' }, visitante: { nombre: 'Arsenal', corto: 'Arsenal' }, ...x });

test('lo que ya no sale en los marcadores acabó, salvo que la lista venga incompleta', () => {
  const l = [g('a', 'vivo'), g('b', 'vivo'), g('c', 'previa', 30)], m = { vivos: { a: { estado: 'vivo' } } };
  assert.deepEqual(seFueron(l, m).map((x) => x.clave), ['b']);
  assert.deepEqual(seFueron(l, { ...m, parcial: true }), [], 'una liga que no respondió no quiere decir que su partido acabó');
  assert.deepEqual(seFueron(l, null), []);
});
test('el reloj mira cada 20 s con algo en juego, espera al siguiente si no, y se apaga cuando todo acabó', () => {
  assert.equal(proximaVuelta([g('a', 'final'), g('b', 'vivo')], T), CADA);
  assert.equal(proximaVuelta([g('a', 'previa', 30), g('b', 'previa', 90)], T), 30 * 6e4);
  assert.equal(proximaVuelta([g('a', 'previa', -5)], T), CADA, 'ya debió empezar: se pregunta de una vez');
  assert.equal(proximaVuelta([g('a', 'final')], T), null); assert.equal(proximaVuelta([], T), null);
});
test('un deporte sin jugada dice primero lo que se está jugando', () => {
  assert.equal(sinJugada('futbol', { vivos: 2, falta: false, hoy: 3, quedan: 0 }).texto, 'Se juegan 2 partidos ahora');
  assert.equal(sinJugada('futbol', { vivos: 1, falta: true, hoy: null, quedan: null }).texto, 'Se juega un partido ahora');
  assert.equal(sinJugada('basket', { vivos: 0, falta: false, hoy: 0, quedan: 0 }).fase, 'no'); assert.equal(sinJugada('tenis', { vivos: 0, falta: false, hoy: 4, quedan: 0 }).fase, 'fin');
});
test('compartir un partido manda la dirección que se puede leer sin la app', () => {
  assert.equal(enlace({ clave: 'epl-401' }, 'https://ejemplo.co'), 'https://ejemplo.co/partido/epl-401');
  assert.ok(!/#partido-\$\{g\.clave\}[^"]*`,\s*(text|title)/.test(js.partido));
});
test('el hándicap se nombra en palabras de la calle', () => {
  const op = (nombre, linea) => ({ nombre, texto: nombre, p: 0.5, vale: 2, desde: 2.1, betano: null, linea });
  const l = grupos(g('a', 'previa', 60, { mercados: [{ key: 'ah', label: 'h', nombre: 'h', linea: -0.5, opciones: [op('Chelsea', -0.5), op('Arsenal', 0.5)] }] }));
  assert.ok(JSON.stringify(l).includes('ventaja'), JSON.stringify(l).slice(0, 300));
});
test('las predicciones de la persona se llaman igual en todas partes', () => {
  assert.deepEqual(PALABRA, { ganada: 'Acertaste', perdida: 'Fallaste', nula: 'Anulada', pendiente: 'Por jugarse' });
  assert.ok(!/'(Ganadas|Perdidas|Nulas|Pendientes)'/.test(js.predice));
  assert.ok(lee('js/voto.js').includes('Anulada. Ibas'));
});
test('al refrescar «Mis predicciones» no se pierden las páginas que ya se bajaron', () => {
  const f = (...n) => n.map((partido) => ({ partido })), vieja = { filas: f(1, 2, 3, 4), sigue: 'x4' };
  assert.deepEqual(junta({ filas: f(0, 1), sigue: 'x1' }, vieja), { filas: f(0, 1, 2, 3, 4), sigue: 'x4' });
  assert.deepEqual(junta({ filas: f(1, 2), sigue: null }, undefined), { filas: f(1, 2), sigue: null });
  assert.deepEqual(junta({ filas: f(9), sigue: null }, { filas: f(1), sigue: 'x' }), { filas: f(9), sigue: null });
});
test('la cancha de tenis dibuja cada lado con su medida exacta', () => {
  assert.ok(!/min-width:\d+px[^}]*}/.test(css.tenis.split('/* ── cancha ── */')[1].split('.sups')[0].replace(/@media[^{]*/g, '')), 'un ancho mínimo hace que 75 y 95 se vean iguales');
  assert.match(css.tenis, /\.dibujo \.a\{left:0;width:calc\(var\(--p\)\*100%\)/); assert.match(css.tenis, /\.dibujo \.b\{right:0;width:calc\(\(1 - var\(--p\)\)\*100%\)/); assert.match(css.tenis, /\.red\{left:calc\(var\(--p\)\*100%\)/);
  assert.ok(!/\.p-tenis \.dos\{/.test(css.tenis), '«dos» también es una clase de los botones del voto: sin .seccion> los parte a la mitad');
});
if (!ARMADO) test('reglas de la casa en las cuatro pantallas', () => {
  for (const [n, t] of Object.entries(js)) {
    assert.ok(!/new Intl\.DateTimeFormat|toLocaleString|toLocaleDateString/.test(t), `${n}: las fechas salen de formato()`);
    assert.ok(!/Ver el registro|registro completo|tabla de rachas/i.test(t), `${n}: los enlaces dicen el nombre de la pantalla`);
    assert.ok(!/No leímos|>Todavía no\.?</.test(t), `${n}: textos viejos`);
    assert.ok(!/'Todo'|>Todo</.test(t), `${n}: el filtro es «Todos»`);
    assert.ok(!/(Cemento|Arcilla|Césped)'/.test(t), `${n}: las superficies salen de SUPERFICIE`);
    assert.ok(!/<(section|ul|ol|table)[^>]*aria-live/.test(t), `${n}: una lista no se lee entera cada vez que cambia; se anuncia con anuncia()`);
  }
  assert.equal(js.tenis.match(/<h1/g).length, 1, 'tenis: un solo h1');
  assert.ok(js.tenis.includes("titulo: 'Duelo de tenistas'"));
  for (const [n, t] of Object.entries(css)) assert.ok(!/outline:none/.test(t), `${n}: nadie se queda sin ver el foco`);
});

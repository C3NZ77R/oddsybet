// Piezas puras de las pantallas de gemas, video y estrella. Sin red, sin navegador, sin hora real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { camino, carasDe, CARAS, dura } from '../public/v2/js/gemas.js';

const JS = ['gemas.js', 'pantallas/gemas.js', 'pantallas/video.js', 'pantallas/estrella.js'], lee = (f) => readFileSync(new URL(`../public/v2/js/${f}`, import.meta.url), 'utf8');
const datos = (o = {}) => ({ saldo: 25, infinitas: false, costoEstrella: 40, hoy: { videos: 1, tope: 5 }, premios: { video: 10, acierto: 5 },
  videos: Array.from({ length: 6 }, (_, i) => ({ id: `futbol-${i}`, deporte: 'futbol', segundos: 24, visto: i < 1 })), ...o });

test('la gema se llena por caras y nunca se pasa', () => {
  assert.deepEqual([0, 4, 5, 25, 39, 40, 500].map((n) => carasDe(n, 40)), [0, 0, 1, 5, 7, CARAS, CARAS]);
  assert.equal(carasDe(-5, 40), 0);
});

test('el camino más corto: videos primero, aciertos si no alcanza', () => {
  const a = camino(datos());
  assert.deepEqual([a.faltan, a.ver.length, a.segundos, a.aciertos, a.sigue.id], [15, 2, 48, 0, 'futbol-1']);
  assert.equal(camino(datos({ saldo: 40 })).faltan, 0);
  assert.equal(camino(datos({ saldo: 0, infinitas: true })).faltan, 0); // el creador no gasta
  const tope = camino(datos({ hoy: { videos: 5, tope: 5 } })); // ya no hay videos que sumen hoy
  assert.deepEqual([tope.ver.length, tope.aciertos], [0, 3]);
  const mixto = camino(datos({ saldo: 0, hoy: { videos: 3, tope: 5 } })); // 2 videos dan 20 y faltan 20 más
  assert.deepEqual([mixto.ver.length, mixto.aciertos], [2, 4]);
});

test('la duración se lee en segundos o minutos', () => {
  assert.deepEqual([dura(24), dura(60), dura(72)].map((s) => s.replaceAll('\u00a0', ' ')), ['24 s', '1 min', '1 min 12 s']);
});

test('no se promete que una estrella va a cumplirse', () => {
  for (const f of JS) assert.doesNotMatch(lee(f).replace(/^\s*\/\/.*$/gm, ''), /\b(segur[ao]s?|fij[ao]s?|ganadoras?|garantizad[ao]s?)\b/i, f);
});

test('el reproductor no usa data-otra: version.js pulsa ese botón al volver la red', () => {
  assert.doesNotMatch(lee('pantallas/video.js'), /data-otra\b/);
});

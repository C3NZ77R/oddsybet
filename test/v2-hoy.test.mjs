// La portada de Oddsy 2.0 (public/v2/js/pantallas/hoy.js): las cuentas puras. Sin red, sin pantalla y con la hora puesta a mano.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRES, alterna, enOrden, faltanDias, mejores, partes, ponMarcadores } from '../public/v2/js/pantallas/hoy.js';

const T = Date.parse('2026-12-27T03:00:00Z'); // 10 p. m. del 26 en Bogotá
const jugada = (deporte, id, p, betano, inicio = '2026-12-27T20:00:00Z') => ({ id, deporte, p, vale: 1 / p, desde: 1.05 / p, casas: { betano }, inicio });

test('las preferencias ordenan los deportes, nunca esconden uno', () => {
  assert.deepEqual(enOrden(['tenis']), ['tenis', 'futbol', 'basket']);
  assert.deepEqual(enOrden(null), TRES);
  assert.deepEqual(enOrden(['voley', 'basket', 'basket']), ['basket', 'futbol', 'tenis']);
});
test('la mejor es la más cerca de valer la pena; sin precio van después, por probabilidad', () => {
  const l = [jugada('basket', 'segura', 0.85, null), jugada('basket', 'cara', 0.6, 1.8), jugada('futbol', 'lejos', 0.7, 1.3), jugada('tenis', 'media', 0.6, null)];
  assert.deepEqual(mejores(l, T).map((j) => j.id), ['cara', 'lejos', 'segura', 'media']);
});
test('una jugada que ya empezó no se recomienda', () => {
  assert.deepEqual(mejores([jugada('futbol', 'ya', 0.7, 1.5, '2026-12-27T02:59:00Z'), null, { id: 'rota' }], T), []);
  assert.deepEqual(mejores(undefined, T), []);
});
test('«Todos» alterna deportes aunque uno tenga muchas más', () => {
  assert.deepEqual(alterna([['f1'], ['b1', 'b2', 'b3'], ['t1', 't2']]), ['f1', 'b1', 't1', 'b2', 't2', 'b3']);
  assert.deepEqual(alterna([[], [], []]), []);
});
test('los días que faltan se cuentan en Bogotá', () => {
  assert.equal(faltanDias('2026-12-27T04:30:00Z', T), 0); // 11:30 p. m. del 26
  assert.equal(faltanDias('2026-12-27T14:00:00Z', T), 1);
  assert.equal(faltanDias('2027-01-03T05:00:00Z', T), 8);
});
test('la condición de la jugada se separa del titular, no se pierde', () => {
  assert.deepEqual(partes('Gana Chelsea (si empatan, te devuelven)'), ['Gana Chelsea', 'si empatan, te devuelven']);
  assert.deepEqual(partes('Más de 2.5 goles'), ['Más de 2.5 goles', '']);
  assert.deepEqual(partes(null), ['', '']);
});
test('los marcadores entran solo donde cambian y no borran lo que no traen', () => {
  const g = (clave, x) => ({ clave, estado: 'vivo', detalle: 'Set 1', local: { puntos: 0 }, visitante: { puntos: 0 }, gana: { local: 0.5, visitante: 0.5 }, ...x });
  const l = [g('atp-1'), g('nba-2', { detalle: null, local: { puntos: 90 }, visitante: { puntos: 88 } }), g('epl-3')];
  assert.deepEqual(ponMarcadores(l, { 'atp-1': { estado: 'vivo', detalle: 'Set 2', local: 1, visitante: 0, sets: [[6, 4], [1, 0]] }, 'nba-2': { estado: 'vivo', detalle: null, local: 90, visitante: 88 } }), ['atp-1']);
  assert.equal(l[0].local.puntos, 1); assert.deepEqual(l[0].sets, [[6, 4], [1, 0]]); assert.deepEqual(l[0].gana, { local: 0.5, visitante: 0.5 });
  assert.deepEqual(ponMarcadores(l, null), []);
});

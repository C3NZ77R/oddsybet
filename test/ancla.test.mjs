// El ancla del tenis a la cuota de Betano (lib/ancla.mjs): cuándo se usa, cuándo no, y cómo llega a los mercados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ANCLA, anclaTenis } from '../lib/ancla.mjs';

const H = 3_600_000, T = Date.parse('2026-12-20T18:00:00Z'), NOW = T - 5 * H;
const D = { start: '2026-12-20T18:00:00Z', status: { state: 'pre' }, home: { name: 'Federico Coria' }, away: { name: 'Ivan Dreycopp' } };
const libro = (g = {}) => ({ games: [{ t: T, teams: ['Federico Coria', 'Ivan Dreycopp'], ou: [], gou: [], ml: [1.5, 2.6], at: NOW - H, ...g }] });
const P = 2.6 / (1.5 + 2.6); // P(el primero) de 1.50 y 2.60 sin margen

test('ancla: con el peso en 0 la p es la de Betano sin margen, en el orden de Oddsy', () => {
  assert.ok(Math.abs(anclaTenis(libro(), D, 0.55, NOW).p - P) < 1e-4);
  assert.equal(anclaTenis(libro(), D, 0.55, NOW).at, NOW - H);
  const alReves = libro({ teams: ['Ivan Dreycopp', 'Federico Coria'], ml: [2.6, 1.5] });
  assert.ok(Math.abs(anclaTenis(alReves, D, 0.55, NOW).p - P) < 1e-4, 'Betano los lista al revés');
  const mitad = anclaTenis(libro(), D, 0.5, NOW, { ...ANCLA, peso: 0.5 }).p;
  assert.ok(mitad > 0.5 && mitad < P, 'con peso, queda entre las dos');
});

test('ancla: una lectura de hace 20 h sirve; una de más de 24 h, de después de empezar o de otro partido, no', () => {
  assert.ok(anclaTenis(libro({ at: NOW - 20 * H }), D, 0.55, NOW));
  assert.equal(anclaTenis(libro({ at: NOW - 25 * H }), D, 0.55, NOW), null);
  assert.equal(anclaTenis(libro({ at: T + 1 }), D, 0.55, T + 2), null, 'en juego la cuota ya sabe cómo va');
  assert.equal(anclaTenis(libro({ teams: ['Otro Jugador', 'Alguien Más'] }), D, 0.55, NOW), null);
  for (const b of [null, { games: [] }, libro({ ml: null }), libro({ ml: [1.5, 4, 2.6] }), libro({ ml: [1.5, 1] })]) assert.equal(anclaTenis(b, D, 0.55, NOW), null);
});

test('ancla: en juego, terminado o apagada no se usa', () => {
  for (const state of ['in', 'post']) assert.equal(anclaTenis(libro(), { ...D, status: { state } }, 0.55, NOW), null);
  assert.equal(anclaTenis(libro(), D, 0.55, NOW, { ...ANCLA, on: false }), null);
  assert.equal(anclaTenis(libro(), D, null, NOW), null);
});

test('ancla: con el orden de las cuotas en duda no se usa (una p al revés es peor que ninguna)', () => {
  assert.equal(anclaTenis(libro({ ml: [1.3, 3.5], gh: [[4.5, 1.9, 1.85]] }), D, 0.5, NOW), null, 'el hándicap señala al otro favorito');
  assert.equal(anclaTenis(libro({ ml: [1.3, 3.5] }), D, 0.27, NOW), null, 'el Elo cuadra solo si se cruzan');
});

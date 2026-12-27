// El ancla del tenis a la cuota de Betano (lib/ancla.mjs): cuándo se usa, cuándo no, y cómo llega a los mercados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ANCLA, ANCLA_BASQUET, anclaTenis, lineaBetano } from '../lib/ancla.mjs';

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

test('línea de Betano en básquet: con la forma de la casa, del local y del Más; apagada, vieja, en juego o sin saber de quién es, null', () => {
  const E = { start: D.start, status: { state: 'pre' }, home: { name: 'Real Madrid' }, away: { name: 'Olympiacos' } }, on = { on: true };
  const hit = (g = {}, flip = false) => ({ flip, g: { t: T, at: NOW - H, teams: flip ? ['Olympiacos', 'Real Madrid'] : ['Real Madrid', 'Olympiacos'], ml: [1.5, 2.6], spread: [-4.5, 1.9, 1.9], ou: [[160.5, 1.6, 2.2], [164.5, 1.9, 1.9]], ...g } });
  const l = lineaBetano(hit(), E, NOW, on);
  assert.ok(Math.abs(l.ml[0] - P) < 1e-9 && Math.abs(l.ml[0] + l.ml[1] - 1) < 1e-9);
  assert.deepEqual([l.spread, l.total], [{ line: -4.5, p: 0.5 }, { line: 164.5, p: 0.5 }]); // del total, la más pareja
  assert.ok(l.pow.ml[0] > l.ml[0]); // por potencias el favorito carga menos margen
  const r = lineaBetano(hit({ ml: [2.6, 1.5], spread: [4.5, 1.8, 2] }, true), E, NOW, on); // Betano los lista al revés
  assert.ok(Math.abs(r.ml[0] - P) < 1e-9 && r.spread.line === -4.5 && r.spread.p < 0.5);
  assert.equal(ANCLA_BASQUET.on, false);
  assert.equal(lineaBetano(hit(), E, NOW), null);
  for (const [h, d, now] of [[hit(), E, NOW + 30 * H], [hit(), { ...E, status: { state: 'in' } }, NOW], [hit({ at: NOW - 25 * H }), E, NOW], [hit({ teams: ['Otro', 'Alguien'] }), E, NOW], [null, E, NOW], [hit({ ml: null, spread: null }), E, NOW]]) assert.equal(lineaBetano(h, d, now, on), null);
});

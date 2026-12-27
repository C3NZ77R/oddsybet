// lib/entradas.mjs: lo raro en los resultados que alimentan los ratings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { entradasRaras, esCopa, miraEntradas, rarezas } from '../lib/entradas.mjs';

const now = Date.parse('2026-12-27T12:00:00Z'), DIA = 864e5;
// 20 equipos, 10 partidos cada 4 días; los marcadores rotan entre los más comunes.
const goles = [[1, 0], [1, 1], [2, 1], [0, 0], [3, 1], [0, 2], [2, 2], [1, 2], [2, 0], [0, 1]];
const temporada = (f = (r) => r) => Array.from({ length: 300 }, (_, i) => ({ id: String(i), date: new Date(now - (Math.floor(i / 10) * 4 + 1) * DIA).toISOString(), homeId: 'e' + (i % 20), awayId: 'e' + ((i * 7 + 3 + Math.floor(i / 20)) % 20), homeScore: goles[(i * 3) % 10][0], awayScore: goles[(i * 3) % 10][1] }))
  .map((r) => (now - Date.parse(r.date) < 7 * DIA ? f(r) : r));
const mira = (f, o = {}) => entradasRaras(temporada(f), { sport: 'soccer', now, ...o });

test('entradasRaras: una temporada normal no dice nada; goles dobles, liga cambiada, marcador vacío, imposible, futuro y repetidos sí', () => {
  assert.deepEqual(mira(), []);
  assert.match(mira((r) => ({ ...r, homeScore: r.homeScore * 2, awayScore: r.awayScore * 2 })).join(), /por partido se anotaba 2\.2 y esta semana 4\.4/);
  const cambiada = (r) => ({ ...r, homeId: 'x' + r.homeId, awayId: 'x' + r.awayId });
  assert.match(mira(cambiada).join(), /no estaban en la liga/);
  assert.deepEqual(mira(cambiada, { copa: true }), []);
  assert.match(mira((r) => ({ ...r, homeScore: undefined })).join(), /sin marcador/);
  assert.match(mira((r) => ({ ...r, homeScore: 30 })).join(), /imposibles/);
  assert.match(entradasRaras([...temporada(), { ...temporada()[0], date: '2027-02-01T00:00:00Z' }], { sport: 'soccer', now }).join(), /futura/);
  assert.match(entradasRaras([...temporada(), ...temporada().slice(0, 3)], { sport: 'soccer', now }).join(), /3 partidos repetidos/);
  assert.deepEqual(entradasRaras(temporada().slice(0, 20), { sport: 'soccer', now }), []); // con pocos partidos no opina
  assert.deepEqual(entradasRaras(temporada(), { sport: 'tennis', now }), []);
});

test('miraEntradas guarda lo raro de la liga para el vigía y nunca tumba el cálculo', () => {
  miraEntradas('epl', temporada().map((r) => ({ ...r, homeScore: 30 })));
  assert.match(rarezas().join(), /^epl: 300 marcadores imposibles/);
  miraEntradas('epl', temporada());
  miraEntradas('epl', null);
  assert.deepEqual([esCopa('europa'), esCopa('ucl'), esCopa('sudamericana'), esCopa('epl'), esCopa('nba'), esCopa('euroliga')], [true, true, true, false, false, false]);
});

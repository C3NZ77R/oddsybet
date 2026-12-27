// Proyección de la tabla (lib/temporada.mjs y /api/app/tabla): cuentas, simulación con semilla y qué falta por jugar. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getProyeccion, idaYVuelta, proyecta, semestre, tablaDe } from '../lib/temporada.mjs';
import { crear } from '../lib/app2/tabla.mjs';

const p = (homeId, awayId, homeScore, awayScore, date = '2026-09-01T15:00Z') => ({ id: `${homeId}-${awayId}`, date, homeId, awayId, homeScore, awayScore });
const cerca = (a, b, e = 0.03) => assert.ok(Math.abs(a - b) < e, `${a} contra ${b}`);

test('tablaDe y proyecta: puntos, diferencia y puestos; sin nada por jugar el puesto es el de la tabla', () => {
  const jugados = [p('a', 'b', 2, 0), p('b', 'c', 1, 1), p('c', 'a', 0, 1)];
  assert.deepEqual(tablaDe(jugados).get('a'), { pj: 2, pts: 6, dg: 3, gf: 3 });
  const t = proyecta(jugados, [], { n: 50 });
  assert.deepEqual(t.map((x) => [x.id, x.puntos, x.puestos.indexOf(1)]), [['a', 6, 0], ['c', 1, 1], ['b', 1, 2]], 'c y b empatan en puntos y decide la diferencia');
});

test('proyecta: cada puesto suma 1, dos iguales quedan parejos, el fuerte manda y la semilla repite los números', () => {
  const parejo = proyecta([], [{ homeId: 'a', awayId: 'b', lh: 1.3, la: 1.3 }, { homeId: 'b', awayId: 'a', lh: 1.3, la: 1.3 }], { n: 20000 });
  for (const x of parejo) cerca(x.puestos[0], 0.5, 0.015);
  cerca(parejo[0].puestos[0] + parejo[1].puestos[0], 1, 1e-9);
  const f = [{ homeId: 'a', awayId: 'b', lh: 3, la: 0.4 }], t = proyecta([], f, { n: 5000 });
  assert.ok(t[0].id === 'a' && t[0].puestos[0] > 0.85);
  assert.deepEqual(proyecta([], f, { n: 500, semilla: 7 }), proyecta([], f, { n: 500, semilla: 7 }));
});

test('proyecta: los marcadores siguen la cuenta de la app (empates cortos de Dixon-Coles)', async () => {
  const { scoreGrid } = await import('../lib/pricing.mjs');
  const g = scoreGrid(1.4, 1.1), empate = g.reduce((s, r, i) => s + r[i], 0), local = g.reduce((s, r, i) => s + r.reduce((a, x, j) => a + (i > j ? x : 0), 0), 0);
  const t = proyecta([], [{ homeId: 'a', awayId: 'b', lh: 1.4, la: 1.1 }], { n: 60000, ruido: 0 });
  cerca(t.find((x) => x.id === 'a').puntos, 3 * local + empate, 0.03);
  cerca(t.find((x) => x.id === 'b').puntos, 3 * (1 - local - empate) + empate, 0.03);
});

const equipos = ['1', '2', '3', '4', '5', '6'], now = Date.parse('2026-12-27T12:00Z');
const todos = equipos.flatMap((h) => equipos.filter((a) => a !== h).map((a) => p(h, a, h < a ? 2 : 0, h < a ? 0 : 1)));
test('idaYVuelta: falta cada pareja sin jugar desde julio; ni la temporada pasada ni el rival de una promoción cuentan', () => {
  const vieja = todos.map((r) => ({ ...r, id: `v${r.id}`, date: '2026-03-01T15:00Z' })), r = idaYVuelta([...vieja, ...todos.slice(0, 26), p('1', '99', 1, 1)], now);
  assert.equal(r.jugados.length, 26);
  assert.deepEqual(r.faltan, todos.slice(26).map(({ homeId, awayId }) => ({ homeId, awayId })));
});

test('semestre: en Colombia toma el torneo que se está jugando y deja por fuera las finales', () => {
  const e = (slug, date, state, h, a, hs, as) => ({ season: { slug }, date, status: { type: { state, completed: state === 'post' } }, competitions: [{ competitors: [{ homeAway: 'home', team: { id: h }, score: hs }, { homeAway: 'away', team: { id: a }, score: as }] }] });
  const json = { events: [e('apertura', '2026-03-01T00:00Z', 'post', '1', '2', '3', '0'), e('clausura', '2026-08-01T00:00Z', 'post', '1', '2', '1', '0'), e('clausura', '2026-10-01T00:00Z', 'pre', '2', '3', '0', '0'), e('playoffs---finals', '2026-12-10T00:00Z', 'pre', '1', '3', '0', '0')] };
  const t = semestre(json, Date.parse('2026-09-01'));
  assert.deepEqual([t.torneo, t.jugados.length, t.faltan.length, t.faltan[0].homeId], ['clausura', 1, 1, '2']);
  assert.deepEqual(semestre(json, now), { torneo: null, jugados: [], faltan: [] });
});

const ratings = { teams: new Map(equipos.map((id, i) => [id, { gf: 1.6 - i * 0.1, ga: 1.1 + i * 0.1 }])), avgHome: 1.5, avgAway: 1.2 };
test('getProyeccion: con pocos partidos o con todo jugado lo dice y no inventa una tabla', async () => {
  const con = (n) => getProyeccion('epl', { now, n: 300, fuentes: { resultados: async () => todos.slice(0, n), ratings: async () => ratings } });
  assert.deepEqual([(await con(30)).motivo, (await con(30)).equipos], ['terminado', []]);
  const t = await con(26);
  assert.equal(t.equipos.length, 6);
  cerca(t.equipos.reduce((s, x) => s + x.campeon, 0), 1, 1e-9);
  cerca(t.equipos.reduce((s, x) => s + x.arriba, 0), 4, 1e-9);
  cerca(t.equipos.reduce((s, x) => s + x.abajo, 0), 3, 1e-9);
  await assert.rejects(getProyeccion('ucl', { now }), { status: 400 });
});

test('/api/app/tabla: nombres y opciones por equipo; si falta un nombre no muestra media tabla', async () => {
  const proyeccion = async () => ({ torneo: null, jugados: 10, faltan: 2, arriba: 4, abajo: 3, equipos: [{ id: '1', pj: 5, pts: 9, dg: 3, puntos: 12.345, campeon: 0.61234, arriba: 1, abajo: 0 }] });
  const q = () => 'epl', de = (xs) => crear({ proyeccion, equipos: async () => xs }).tabla.armar({ q, now });
  const d = await de([{ id: '1', displayName: 'Arsenal', abbreviation: 'ARS', color: 'e20520' }]);
  assert.deepEqual([d.filas[0].equipo.nombre, d.filas[0].final, d.filas[0].campeon, d.parcial], ['Arsenal', 12.35, 0.612, undefined]);
  const s = await de([]);
  assert.deepEqual([s.filas, s.parcial], [[], true]);
});

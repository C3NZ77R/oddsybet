// Registro de props (lib/proplog.mjs): filas, calificación con el boxscore y el tick con dependencias simuladas. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROP_LEAGUES, propRows, gradeProp, propRecord, runPropsTick, turno } from '../lib/proplog.mjs';
import { cajaDe } from '../lib/alineacion.mjs';

const now = Date.parse('2026-12-19T23:00:00Z');
const prop = (side, p) => ({ gameId: 'g1', start: '2026-12-20T00:00:00.000Z', athleteId: 7, player: 'Uno', team: 'BOS', opp: 'DET', market: 'player_points',
  stat: 'pts', kind: 'normal', line: 20.5, side, p, mean: 21.03456, variance: 40, n: 30 });

test('propRows y gradeProp: una fila por jugador y estadística; quien no jugó queda nula', () => {
  const rows = propRows([prop('Over', 0.52), prop('Under', 0.48)], 'nba');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].id, rows[0].pOver, rows[0].mean, rows[0].status], ['nba:g1:7:pts', 0.52, 21.0346, 'pendiente']);
  const box = (pts, min = 30) => [{ id: '7', stats: { pts, min } }];
  assert.deepEqual(gradeProp(rows[0], box(21)), { status: 'mas', final: 21 });
  assert.deepEqual(gradeProp(rows[0], box(20)), { status: 'menos', final: 20 });
  assert.deepEqual(gradeProp(rows[0], box(0, 0)), { status: 'nula', final: null });
  assert.deepEqual(gradeProp(rows[0], []), { status: 'nula', final: null });
  assert.deepEqual(gradeProp({ ...rows[0], line: 20 }, box(20)), { status: 'nula', final: 20 });
  assert.deepEqual(propRecord([{ stat: 'pts', status: 'mas', pOver: 0.5 }, { stat: 'pts', status: 'menos', pOver: 0.5 }, { stat: 'pts', status: 'nula', pOver: 0.9 }]),
    [{ stat: 'pts', n: 2, said: 0.5, over: 0.5, logloss: 0.6931 }]);
});

test('runPropsTick: congela los partidos a menos de 3 h, cierra los terminados y se salta sin base o sin tabla', async () => {
  assert.deepEqual(await runPropsTick({ db: null }), { skipped: 'sin base de datos' });
  const noTable = { upsertProps: async () => null, pendingProps: async () => { throw new Error('404'); } };
  assert.deepEqual(await runPropsTick({ db: noTable }, { now }), { skipped: 'sin la tabla prop_log' });
  const saved = [];
  const old = { ...propRows([prop('Over', 0.52)], 'nba')[0], id: 'nba:g0:7:pts', gameId: 'g0', gameStart: '2026-12-19T00:00:00.000Z' };
  const live = { ...old, id: 'nba:g9:7:pts', gameId: 'g9' };
  const deps = {
    db: { upsertProps: async (rows) => saved.push(...rows), pendingProps: async () => [old, live] },
    games: async (league) => league !== 'nba' ? [] : [{ id: 'g1', start: '2026-12-20T00:00:00.000Z', status: { state: 'pre' } }, { id: 'g2', start: '2026-12-20T05:00:00.000Z', status: { state: 'pre' } }],
    props: async (league, id) => ({ data: [prop('Over', 0.52), prop('Under', 0.48)].map((p) => ({ ...p, gameId: id })) }),
    box: async (league, id) => (id === 'g0' ? { state: 'post', players: [{ id: '7', stats: { pts: 30, min: 33 } }] } : { state: 'in', players: [] }),
  };
  assert.deepEqual(await runPropsTick(deps, { now }), { frozen: 1, settled: 1 });
  assert.deepEqual(saved.map((r) => [r.id, r.status, r.final]), [['nba:g1:7:pts', 'pendiente', null], ['nba:g0:7:pts', 'mas', 30]]);
});

test('fútbol: la caja sale de las alineaciones del resumen y quien no entró anula, aunque tenga ceros', async () => {
  const st = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
  const json = { rosters: [{ team: { id: '9' }, roster: [
    { starter: true, athlete: { id: '1', displayName: 'Uno' }, stats: st({ totalShots: 3, shotsOnTarget: 0, totalGoals: 0, foulsCommitted: 2, saves: 0 }) },
    { starter: false, subbedIn: false, athlete: { id: '2', displayName: 'Dos' }, stats: st({ totalShots: 0, appearances: 0 }) },
    { starter: false, subbedIn: { didSub: true }, athlete: { id: '3', displayName: 'Tres' }, stats: st({ totalShots: 0 }) }] }] };
  const caja = cajaDe(json), fila = (athleteId, stat = 'shots') => ({ athleteId, stat, line: 0.5 });
  assert.deepEqual(caja[0], { id: '1', name: 'Uno', teamId: '9', stats: { shots: 3, sot: 0, goals: 0, fc: 2 } });
  assert.deepEqual([gradeProp(fila('1'), caja, 'soccer'), gradeProp(fila('2'), caja, 'soccer'), gradeProp(fila('3'), caja, 'soccer'), gradeProp(fila('4'), caja, 'soccer')],
    [{ status: 'mas', final: 3 }, { status: 'nula', final: null }, { status: 'menos', final: 0 }, { status: 'nula', final: null }]);
  assert.equal(gradeProp(fila('1', 'yc'), caja, 'soccer').status, 'nula', 'sin el dato no se inventa un cero');
  assert.deepEqual(cajaDe({}), []);
});

test('fútbol: se congela en los últimos 75 min y de a 3 por tick; en 5 ticks alcanzan 15 partidos a la vez', async () => {
  assert.ok(['epl', 'laliga', 'colombia'].every((l) => PROP_LEAGUES.includes(l)));
  const M = 60_000, saque = now + 75 * M, due = Array.from({ length: 15 }, (_, i) => ({ id: `m${i}`, start: new Date(saque).toISOString(), status: { state: 'pre' } }));
  const vistos = new Set();
  for (let t = now; t < saque; t += 15 * M) { const de = turno(due, 'soccer', t); assert.ok(de.length <= 3); de.forEach((g) => vistos.add(g.id)); }
  assert.equal(vistos.size, 15);
  assert.equal(turno(due, 'basketball', now).length, 15);
  const pedidos = [], deps = { db: { upsertProps: async () => null, pendingProps: async () => [] }, games: async () => [due[0], { ...due[1], start: new Date(now + 80 * M).toISOString() }],
    props: async (l, id) => { pedidos.push(id); return { data: [] }; } };
  await runPropsTick(deps, { now, leagues: ['epl'] });
  assert.deepEqual(pedidos, ['m0']);
});

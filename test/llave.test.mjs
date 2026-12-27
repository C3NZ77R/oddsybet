// Quién pasa la llave en ida y vuelta (lib/llave.mjs). Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PASA, pasaLocal, ventajaDeIda } from '../lib/llave.mjs';
import { normEvent } from '../lib/espn.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { textoJugada } from '../lib/app2/comun.mjs';

const ida = (o = {}) => ({ id: '1', date: '2026-02-18T20:00:00.000Z', homeId: 'B', awayId: 'A', homeScore: 2, awayScore: 1, ...o });
const vuelta = (o = {}) => ({ id: '2', start: '2026-03-11T20:00:00.000Z', leg: 2, home: { id: 'A' }, away: { id: 'B' }, ...o });

test('ventajaDeIda: los goles con los que llega el local de hoy, solo si es la vuelta y la ida es de este cruce', () => {
  assert.equal(ventajaDeIda(vuelta(), [ida()]), -1); // perdió 2-1 afuera
  assert.equal(ventajaDeIda(vuelta(), [ida({ homeScore: 0, awayScore: 3 })]), 3);
  assert.equal(ventajaDeIda(vuelta({ leg: 1 }), [ida()]), null);
  assert.equal(ventajaDeIda(vuelta(), []), null); // sin la ida no se inventa
  assert.equal(ventajaDeIda(vuelta(), [ida({ date: '2025-10-01T20:00:00.000Z' })]), null); // fue en la fase de grupos
  assert.equal(ventajaDeIda(vuelta(), [ida({ homeId: 'A', awayId: 'B' })]), null);
});

test('pasaLocal: sube con la ventaja, con todo parejo es la mitad, y el que viene perdiendo no está muerto', () => {
  const p = (v, l = 'ucl') => pasaLocal(1.4, 1.4, v, l), justa = 1 / (1 + Math.exp(-PASA.a));
  for (const l of ['ucl', 'libertadores']) assert.ok(Math.abs(p(0, l) - justa) < 1e-9, l);
  assert.ok(p(-2) < p(-1) && p(-1) < p(0) && p(0) < p(1) && p(1) < p(3));
  assert.ok(p(-2) > 0.08 && p(3) < 0.98, `${p(-2)} ${p(3)}`);
  assert.ok(pasaLocal(2, 0.8, 0, 'ucl') > pasaLocal(2, 0.8, 0, 'libertadores')); // la prórroga ayuda al mejor; los penales no
});

test('la vuelta trae el mercado con los dos lados, y ESPN dice cuál partido es la vuelta', () => {
  const model = { kind: 'poisson', lh: 1.8, la: 1 }, de = (m) => marketsFor('soccer', m).find((x) => x.key === 'qualify');
  assert.equal(de(model), undefined);
  const m = de({ ...model, llave: { liga: 'ucl', ventaja: -1 } });
  assert.deepEqual(m.selections.map((s) => s.name), ['Local', 'Visitante']);
  assert.ok(Math.abs(m.selections[0].p + m.selections[1].p - 1) < 1e-3 && m.selections[0].p < marketsFor('soccer', model).find((x) => x.key === '1x2').selections[0].p);
  assert.equal(textoJugada({ liga: 'ucl', key: 'qualify', nombre: 'Visitante', local: 'Arsenal', visitante: 'Bayern Munich' }), 'Pasa Bayern Munich');
  const ev = (leg) => normEvent({ id: '9', season: { slug: 'semifinals' }, status: { type: { state: 'pre' } }, competitions: [{ date: '2027-01-13T20:00Z', ...(leg && { leg: { value: leg } }), competitors: ['home', 'away'].map((homeAway, i) => ({ homeAway, team: { id: String(i + 1), displayName: 'X' } })) }] }, 'ucl');
  assert.deepEqual([ev(2).leg, 'leg' in ev(0)], [2, false]);
});

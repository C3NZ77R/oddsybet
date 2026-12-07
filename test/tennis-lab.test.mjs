import test from 'node:test';
import assert from 'node:assert/strict';
import { score, bootDiff, passes, window } from '../scripts/tennis-lab.mjs';

const DAY = 86_400_000;
const row = (id, p, y, t = 0) => ({ id, p, y, t });

test('score: log-loss de una moneda es ln 2', () => {
  assert.ok(Math.abs(score([row(1, 0.5, 1), row(2, 0.5, 0)], 1).logloss - Math.log(2)) < 1e-9);
});

test('score: ECE casi 0 con predicciones bien calibradas', () => {
  const rs = Array.from({ length: 100 }, (_, i) => row(i, 0.7, i < 70 ? 1 : 0));
  assert.ok(score(rs, 1).ece < 0.01);
});

test('bootDiff: listas idénticas dan 0 y la semilla lo hace repetible', () => {
  const a = Array.from({ length: 50 }, (_, i) => row(i, 0.3 + (i % 5) / 10, i % 2, i * DAY));
  assert.deepEqual(bootDiff(a, a), { mean: 0, lo: 0, hi: 0 });
  const b = a.map((r) => ({ ...r, p: Math.min(0.95, r.p + 0.05) }));
  assert.deepEqual(bootDiff(a, b, 200, 7), bootDiff(a, b, 200, 7));
});

test('bootDiff: remuestrea por semana (los partidos de una semana entran o salen juntos)', () => {
  // dos semanas: en la 0 B es peor, en la 1 B es igual. Si se remuestreara por partido saldrían medias intermedias raras;
  // por semana, cada remuestreo da exactamente 0, d o 2d por semana elegida → la media cae en {0, d/2·k}.
  const a = [row(1, 0.5, 1, 0), row(2, 0.5, 1, DAY), row(3, 0.5, 1, 8 * DAY), row(4, 0.5, 1, 9 * DAY)];
  const b = [row(1, 0.4, 1, 0), row(2, 0.4, 1, DAY), row(3, 0.5, 1, 8 * DAY), row(4, 0.5, 1, 9 * DAY)];
  const d = Math.log(0.5) - Math.log(0.4); // diferencia por partido en la semana 0
  const r = bootDiff(a, b, 300, 3);
  for (const x of [r.lo, r.hi]) assert.ok([0, d / 2, d].some((v) => Math.abs(x - v) < 1e-9), `valor ${x} no es de remuestreo por semana`);
});

const ok = { diff: -0.002, lo: -0.003, hi: -0.001, slopeOld: 0.8, slopeNew: 0.85 };
test('passes: exige ATP y Challenger, mínimo 0.001 y la WTA sin empeorar', () => {
  assert.equal(passes({ atp: ok, challenger: ok, wta: { ...ok, diff: 0.0003 } }), true);
  assert.equal(passes({ atp: ok, challenger: { ...ok, diff: 0.0005, lo: 0.0001, hi: 0.001 }, wta: ok }), false);
  assert.equal(passes({ atp: { ...ok, diff: -0.0007 }, challenger: { ...ok, diff: -0.0007 }, wta: ok }), false);
  assert.equal(passes({ atp: ok, challenger: ok, wta: { ...ok, diff: 0.0008 } }), false);
  const wide = { ...ok, lo: -0.004, hi: 0.0005 };
  assert.equal(passes({ atp: wide, challenger: wide, wta: wide }), false);
  assert.equal(passes({ atp: { ...ok, slopeNew: 0.7 }, challenger: ok, wta: ok }), false);
});

test('window: el tramo sellado no se abre sin la bandera', () => {
  assert.throws(() => window('atp', 'sealed'));
  assert.equal(window('atp', 'sealed', { sealed: true })({ date: '2026-10-15', level: 'atp' }), true);
  assert.equal(window('atp', 'dev')({ date: '2026-10-15' }), false);
  assert.equal(window('challenger', 'dev')({ date: '2026-06-01', level: 'atp' }), false);
});

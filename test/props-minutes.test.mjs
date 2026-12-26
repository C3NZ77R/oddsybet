// Props en dos pasos (scripts/props-minutes-backtest.mjs): minutos y tasas sin fuga, y mix 0 = producción. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minuteTable, pModel, CURRENT } from '../scripts/props-outlier-backtest.mjs';
import { pMinutes, GRID } from '../scripts/props-minutes-backtest.mjs';

test('minuteTable: solo partidos anteriores y con dato', () => {
  const played = [40, 20, 30, 10].map((minutes) => ({ minutes }));
  const t = minuteTable(played, [99, 10, null, 5], 0); // el partido 0 (99 en 40 min) no se ve
  assert.deepEqual([t.m3, t.m20, t.r20, t.rall], [15, 15, 0.5, 0.5]);
  assert.equal(minuteTable(played, [1, 2, 3, 4], 3), null);
});

test('pMinutes: mix 0 o sin minutos es producción; más minutos sube el Más', () => {
  const r = { kind: 'normal', stat: 'pts', a5: 20, a10: 20, a20: 20, aall: 20, m0: 20, v0: 40, m20: 20, f0: 1, dec: {}, L: 19.5, mn: { m3: 36, m5: 36, m10: 33, m20: 30, r20: 0.66, rall: 0.66 } };
  assert.equal(pMinutes(r, null), pModel(r, CURRENT));
  assert.equal(pMinutes({ ...r, mn: null }, GRID[0]), pModel(r, CURRENT));
  assert.ok(pMinutes(r, { mix: 1, n: 'm5', q: 1, rate: 'r20' }) > pModel(r, CURRENT));
});

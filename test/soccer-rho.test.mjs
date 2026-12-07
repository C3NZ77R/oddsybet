// ρ de Dixon-Coles (Task 2 del plan 2026-12-07 de fútbol y básquet).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreGrid, RHO } from '../lib/pricing.mjs';
import { marketsFor } from '../lib/markets.mjs';

test('ρ por defecto: los mercados de fútbol son los de siempre', () => {
  assert.equal(RHO, -0.1);
  assert.deepEqual(marketsFor('soccer', { kind: 'poisson', lh: 1.4, la: 1.1 }), marketsFor('soccer', { kind: 'poisson', lh: 1.4, la: 1.1, rho: -0.1 }));
});

test('ρ del modelo cambia Ambos marcan y la grilla sigue sumando 1 sin negativos', () => {
  const btts = (rho) => marketsFor('soccer', { kind: 'poisson', lh: 1.4, la: 1.1, rho }).find((m) => m.key === 'btts').selections[0].p;
  assert.notEqual(btts(0), btts(-0.1));
  for (const rho of [-0.2, 0.1]) for (const [lh, la] of [[0.3, 0.3], [3.5, 3], [1.4, 1.1]]) {
    const g = scoreGrid(lh, la, { rho });
    assert.ok(Math.abs(g.flat().reduce((s, x) => s + x, 0) - 1) < 1e-9 && g.flat().every((x) => x >= 0), `${rho} ${lh} ${la}`);
  }
});

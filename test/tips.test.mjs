// Burbujas táctiles: dónde se ubica la burbuja respecto al elemento tocado (public/tips.js). Sin DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tipPos } from '../public/tips.js';

const VW = 375, VH = 812, W = 200, H = 40;
const rect = (left, top, width = 40, height = 20) => ({ left, top, width, height });
// ¿La burbuja pisa el elemento?
const overlaps = (p, r) => p.top < r.top + r.height && p.top + H > r.top && p.left < r.left + r.width && p.left + W > r.left;

test('tipPos: centrada encima del elemento cuando hay espacio', () => {
  assert.deepEqual(tipPos(rect(160, 400), W, H, VW, VH), { left: 80, top: 354 });
});

test('tipPos: sin espacio arriba va debajo', () => {
  assert.deepEqual(tipPos(rect(160, 20), W, H, VW, VH), { left: 80, top: 46 });
});

test('tipPos: respeta 8 px de margen en los bordes laterales', () => {
  assert.equal(tipPos(rect(0, 400), W, H, VW, VH).left, 8);
  assert.equal(tipPos(rect(350, 400, 25), W, H, VW, VH).left, VW - W - 8);
});

test('tipPos: nunca sale del viewport ni tapa el elemento', () => {
  for (const r of [rect(0, 0), rect(335, 0), rect(0, 700), rect(335, 760), rect(170, 30), rect(170, 400), rect(-20, 300, 500, 30)]) {
    const p = tipPos(r, W, H, VW, VH);
    assert.ok(p.left >= 8 && p.left + W <= VW - 8, `left ${p.left}`);
    assert.ok(p.top >= 8 && p.top + H <= VH - 8, `top ${p.top}`);
    assert.equal(overlaps(p, r), false);
  }
});

// Pista de scroll lateral: hacia qué lados queda contenido escondido (public/scrollhint.js). Sin DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { edges } from '../public/scrollhint.js';

test('edges: solo marca el lado que esconde contenido', () => {
  assert.deepEqual(edges(0, 326, 952), { left: false, right: true }); // tabla de Props al inicio
  assert.deepEqual(edges(300, 326, 952), { left: true, right: true }); // a medio camino
  assert.deepEqual(edges(626, 326, 952), { left: true, right: false }); // al final
  assert.deepEqual(edges(625.5, 326, 952), { left: true, right: false }); // final con medio píxel de redondeo
  assert.deepEqual(edges(0.5, 326, 952), { left: false, right: true }); // inicio con redondeo
  assert.deepEqual(edges(0, 360, 360), { left: false, right: false }); // todo cabe
  assert.deepEqual(edges(0, 360, 361), { left: false, right: false }); // un píxel de más no cuenta
});

// Botones flotantes: cuándo se esconden al hacer scroll (public/fabs.js). Sin DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fabsHidden } from '../public/fabs.js';

test('fabsHidden: baja esconde, sube muestra, inicio y final siempre muestran', () => {
  const max = 2000;
  assert.equal(fabsHidden(false, 300, 200, max), true); // bajando
  assert.equal(fabsHidden(true, 250, 300, max), false); // subiendo
  assert.equal(fabsHidden(true, 303, 300, max), true); // temblor: se queda como estaba
  assert.equal(fabsHidden(false, 297, 300, max), false);
  assert.equal(fabsHidden(true, 60, 10, max), false); // cerca del inicio
  assert.equal(fabsHidden(true, 1995, 1900, max), false); // al final
  assert.equal(fabsHidden(true, 50, 0, 60), false); // página corta
});

// Examen de la mezcla de córners y tarjetas con la casa (scripts/stats-line-lab.mjs). Datos de juguete, sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { examen, mezcla } from '../scripts/stats-line-lab.mjs';

// Casa con la p verdadera y un modelo corrido: la mezcla le tiene que ganar al modelo.
const filas = (n, { modelo, casa }) => Array.from({ length: n }, (_, i) => {
  const real = 0.3 + 0.4 * ((i * 7919) % n) / n, u = ((i * 104729) % n) / n, p = (x) => 1 / (1 + Math.exp(-(Math.log(real / (1 - real)) + x * (i % 2 ? 1 : -1))));
  return { game: `epl:${i}`, stat: 'corners', line: 9.5, over: 1 / p(casa), under: 1 / (1 - p(casa)), p: p(modelo), total: u < real ? 11 : 8 };
});

test('mezcla: en los extremos es cada uno y a la mitad queda entre los dos', () => {
  assert.ok(Math.abs(mezcla(0.6, 0.4, 0) - 0.6) < 1e-12 && Math.abs(mezcla(0.6, 0.4, 1) - 0.4) < 1e-12);
  assert.ok(Math.abs(mezcla(0.6, 0.4) - 0.5) < 1e-12);
});

test('examen: con 200 partidos no alcanza si no gana claro, con menos no se decide, y justo en la línea no cuenta', () => {
  const [bueno] = examen(filas(2000, { modelo: 1.2, casa: 0 }));
  assert.ok(bueno.contraModelo.z < -2.5 && bueno.mezcla < bueno.modelo && bueno.casa < bueno.mezcla);
  assert.equal(bueno.entra, false, 'si la casa sola es mejor, se usa la casa');
  const [dos] = examen(filas(2000, { modelo: 0.8, casa: -0.8 }));
  assert.equal(dos.entra, true, 'dos fuentes con errores distintos: juntas ganan');
  assert.equal(examen(filas(150, { modelo: 0.8, casa: -0.8 }))[0].entra, false);
  assert.deepEqual(examen([{ game: 'a', stat: 'cards', line: 5, over: 1.9, under: 1.9, p: 0.5, total: 5 }]), []);
});

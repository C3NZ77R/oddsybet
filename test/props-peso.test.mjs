import test from 'node:test';
import assert from 'node:assert/strict';
import { calificadas, corrimientos, haciaAdelante, pesoDe } from '../scripts/props-peso.mjs';
import { curva } from '../scripts/jugadores-lab.mjs';
import { propOver } from '../public/betmath.js';

let k = 5; const r = () => (k = (k * 16807) % 2147483647) / 2147483647, n = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
const fila = (i, o) => ({ game_id: `g${Math.floor(i / 10)}`, game_start: new Date(Date.UTC(2026, 10, 1 + Math.floor(i / 100), 20)).toISOString(), stat: 'pts', kind: 'normal', line: 20.5, p_over: 0.5, mean: 20.5, variance: 36, status: 'mas', final: 25, v: 3, ...o });

test('registro de jugadores: solo filas calificadas, de la versión pedida, en orden', () => {
  const rs = calificadas([fila(200), fila(0, { status: 'menos' }), fila(1, { status: 'nula' }), fila(2, { status: 'pendiente' }), fila(3, { v: 2 })], 3);
  assert.deepEqual(rs.map((x) => x.y), [0, 1]);
  assert.equal(calificadas([fila(3, { v: 2 }), fila(4)]).length, 2);
});

test('corregir con el registro: aprende un sesgo de verdad con freno y no usa lo del mismo día', () => {
  const rs = calificadas(Array.from({ length: 3000 }, (_, i) => fila(i, { status: r() < 0.4 ? 'mas' : 'menos' })));
  const c = corrimientos(rs).pts, sinFreno = corrimientos(rs, 0).pts;
  assert.ok(c < -0.2 && c > sinFreno, `${c} ${sinFreno}`);
  assert.ok(haciaAdelante(rs).d < 0);
  assert.equal(haciaAdelante(rs.filter((x) => x.t === rs[0].t)), null); // un solo día: no hay con qué corregirlo
});

test('peso contra la casa: 0 si la casa ya lo sabe todo, alto si el que sabe es nuestro número, y sin cuotas lo dice', () => {
  const arma = (casaSabe) => calificadas(Array.from({ length: 4000 }, (_, i) => {
    const media = 20.5 + 4 * n(), final = Math.round(media + 6 * n()), p = propOver('normal', media, 36, 20.5), otro = propOver('normal', 20.5 + 4 * n(), 36, 20.5), casa = casaSabe ? p : otro;
    return fila(i, { mean: casaSabe ? 20.5 + 4 * n() : media, final, status: final > 20.5 ? 'mas' : 'menos', casa: [20.5, 0.93 / casa, 0.93 / (1 - casa)] });
  }));
  assert.equal(pesoDe(arma(true)).peso, 0);
  const w = pesoDe(arma(false));
  assert.ok(w.peso >= 0.75 && w.prueba.z < -2, JSON.stringify(w));
  assert.deepEqual(pesoDe(calificadas([fila(1)])), { n: 0, falta: true });
});

test('curva: con la distribución correcta los diez cajones quedan parejos; una más angosta los carga en las puntas', () => {
  const rs = Array.from({ length: 6000 }, () => ({ kind: 'normal', M: 25, V: 49, y: Math.max(0, Math.round(25 + 7 * n())) }));
  const bien = curva(rs, (x, L) => propOver('normal', x.M, x.V, L)), mal = curva(rs, (x, L) => propOver('normal', x.M, x.V / 4, L));
  assert.ok(bien.cajas.every((c) => Math.abs(c - 0.1) < 0.02), JSON.stringify(bien.cajas));
  assert.ok(mal.cajas[0] > 0.15 && mal.cajas[9] > 0.15 && mal.crps > bien.crps);
});

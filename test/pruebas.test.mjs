// lib/pruebas.mjs: que las pruebas se equivoquen lo que dicen que se equivocan. Simulado con semilla, sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { azar, dosVentanas, paraSaber, pareada, puerta, spa, suerteDelMejor } from '../lib/pruebas.mjs';
import { anota } from '../scripts/examen.mjs';

const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

test('pareada: cuatro jugadas del mismo partido no son cuatro pruebas', () => {
  const r = azar(1), g = Array.from({ length: 100 }, () => normal(r)), juntas = g.flatMap((d, i) => Array.from({ length: 4 }, () => ({ g: i, d }))), sueltas = juntas.map((f, i) => ({ ...f, g: i }));
  const a = pareada(juntas), b = pareada(sueltas);
  assert.equal(a.d, b.d); assert.ok(a.se > 1.9 * b.se && a.se < 2.1 * b.se); assert.deepEqual([a.n, a.grupos], [400, 100]);
  assert.deepEqual(pareada([]), { n: 0, grupos: 0, d: 0, se: 0, z: 0 });
});

test('spa: con 50 variantes inútiles adopta alguna 5 de cada 100 veces o menos; a una buena de verdad la encuentra', () => {
  const r = azar(5), corre = (buena) => { const comun = Array.from({ length: 300 }, () => normal(r)); return spa(comun.map((c, g) => ({ g, d: Array.from({ length: 50 }, (_, k) => 0.7 * c + 0.7 * normal(r) - (k === 7 ? buena : 0)) })), { veces: 200, semilla: 9 }); };
  let falsas = 0, halla = 0;
  for (let i = 0; i < 60; i++) { falsas += corre(0).p <= 0.05; const x = corre(0.35); halla += x.p <= 0.05 && x.mejor === 7; }
  assert.ok(falsas <= 7, `falsas ${falsas} de 60`); assert.ok(halla >= 48, `halladas ${halla} de 60`);
  assert.deepEqual(spa([]), { p: 1, mejor: -1, z: 0 });
});

test('puerta: exige las dos ventanas, z ≤ −2.5 y que Holm la deje pasar entre todas', () => {
  const v = (a, z) => ({ ajuste: { d: a }, prueba: { d: Math.sign(z) * 0.01, z } });
  assert.deepEqual(puerta([v(-0.01, -4), v(0.01, -4), v(-0.01, -2.4), v(-0.01, 4)]), [true, false, false, false]);
  assert.deepEqual(puerta([v(-0.01, -2.6)]), [true]);
  assert.deepEqual(puerta([v(-0.01, -2.6), ...Array.from({ length: 20 }, () => v(0.01, 0.5))]).includes(true), false, 'la misma, entre 21 intentos, ya no');
  assert.deepEqual(dosVentanas([{ g: 1, d: -1, t: 1 }, { g: 2, d: 3, t: 5 }], 5).prueba.d, 3);
});

test('paraSaber y suerteDelMejor: los números de siempre', () => {
  assert.equal(paraSaber(0.65, 0.03), 2042); assert.equal(paraSaber(0.65, 0.05), 735);
  assert.ok(Math.abs(suerteDelMejor(1.645, 1) - 0.05) < 1e-4); assert.ok(Math.abs(suerteDelMejor(1.645, 20) - (1 - 0.95 ** 20)) < 1e-3); assert.ok(suerteDelMejor(-1, 1) > 0.8);
});

test('anota: repetir un laboratorio reemplaza su medida, no la cuenta dos veces', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'variantes-')), url = pathToFileURL(`${dir}/`), v = (d) => ({ idea: 3, que: 'x', mercado: 'ml', ajuste: { d }, prueba: { d, z: 0 } });
  await anota('prueba', [v(1), { ...v(5), que: 'y' }], url); await anota('prueba', [v(2)], url);
  const xs = (await readFile(join(dir, 'prueba.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l).ajuste.d);
  await rm(dir, { recursive: true, force: true });
  assert.deepEqual(xs.sort(), [2, 5]);
});

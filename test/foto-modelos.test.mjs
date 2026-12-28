// La foto fija de los modelos (scripts/foto-modelos.mjs): 40 partidos de los tres deportes, sin red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calcula, diferencias, FOTO } from '../scripts/foto-modelos.mjs';

const { entradas, salidas } = JSON.parse(readFileSync(FOTO, 'utf8'));
test('ninguna probabilidad se movió más de un punto sin avisar', () => {
  const ahora = calcula(entradas), partidos = Object.keys(ahora).filter((k) => !k.startsWith('jugador'));
  assert.equal(partidos.length, 40);
  const ds = diferencias(salidas, ahora);
  assert.equal(ds.length, 0, ds.length + ' números cambiaron:\n' + ds.slice(0, 15).join('\n') + '\nSi el cambio es a propósito: node scripts/foto-modelos.mjs --renueva');
});
test('la foto se da cuenta: un número movido, un mercado que falta o uno nuevo', () => {
  const [k] = Object.keys(salidas), [m] = Object.keys(salidas[k]), con = (p) => ({ ...salidas, [k]: { ...salidas[k], [m]: p } });
  assert.equal(diferencias(salidas, con(salidas[k][m] + 0.02)).length, 1);
  assert.equal(diferencias(salidas, con(salidas[k][m] + 0.005)).length, 0);
  assert.equal(diferencias(salidas, con(undefined)).length, 1);
  assert.equal(diferencias(salidas, { ...salidas, nuevo: { x: 0.5 } }).length, 1);
});

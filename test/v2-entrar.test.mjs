// Entrar y Mi cuenta, lo que se puede probar sin navegador: edad, clave, usuario y los 12 dibujos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordProblem } from '../lib/auth.mjs';
import { problemaUsername } from '../lib/cuenta/nombres.mjs';
import { AVATARES, avatar, dibujo } from '../public/v2/js/avatares.js';
import { CORREO, USUARIO, comoUsuario, leeFecha, revisaClave } from '../public/v2/js/pantallas/entrar.js';

const HOY = '2026-12-26';

test('la fecha dice la edad y frena a los menores justo hasta el día que cumplen 18', () => {
  assert.equal(leeFecha('26', '12', '2008', HOY).estado, 'ok');
  assert.equal(leeFecha('26', '12', '2008', HOY).edad, 18);
  const m = leeFecha('27', '12', '2008', HOY);
  assert.deepEqual([m.estado, m.edad], ['menor', 17]);
  assert.match(m.texto, /27 de diciembre de 2026/);
  assert.equal(leeFecha('5', '3', '1994', HOY).iso, '1994-03-05');
  assert.match(leeFecha('29', '2', '2012', HOY).texto, /1 de marzo de 2030/); // 2030 no es bisiesto
});

test('la fecha rechaza lo que no existe y espera a que esté completa', () => {
  for (const [d, m, a] of [['31', '2', '1990'], ['29', '2', '1991'], ['0', '5', '1990'], ['10', '13', '1990'], ['1', '1', '1850'], ['1', '1', '2027']]) assert.equal(leeFecha(d, m, a, HOY).estado, 'mal', `${d}/${m}/${a}`);
  for (const [d, m, a] of [['', '', ''], ['1', '1', '199'], ['1', '', '1990']]) assert.equal(leeFecha(d, m, a, HOY).estado, 'falta');
});

test('la clave se juzga igual que en el servidor', () => {
  const correo = 'mariana@example.com';
  for (const p of ['corta1', 'solamenteletras', '12345678901234', 'password123', 'aaaaaaaaaaaa', 'mariana2026x', 'claveBuena123', 'una frase larga con 7 palabras', 'ñandú-verde-88', `a1${'x'.repeat(80)}`]) assert.equal(revisaClave(p, correo).ok, !passwordProblem(p, correo), p);
  assert.ok(revisaClave('Una-Frase.Larga 2026').lleno > revisaClave('clavebuen4').lleno);
});

test('el usuario sugerido sirve en el servidor', () => {
  assert.equal(comoUsuario('José Ñandú 10'), 'jose_nandu_10');
  assert.equal(comoUsuario('  María  del Mar.G '), 'maria_del_mar_g');
  assert.equal(comoUsuario('👾'), '');
  for (const n of ['José Ñandú 10', 'Caro', 'Juan-Pablo Rodríguez de la Espriella']) { const u = comoUsuario(n); assert.match(u, USUARIO); assert.equal(problemaUsername(u), null, u); }
  assert.ok(CORREO.test('ana.p+oddsy@correo.com.co') && !CORREO.test('ana@correo') && !CORREO.test('ana correo@x.com'));
});

test('los 12 dibujos se reparten por igual entre los tres deportes', () => {
  assert.deepEqual(AVATARES, Array.from({ length: 12 }, (_, i) => `a${i + 1}`));
  const n = {}; for (const a of AVATARES) { const d = dibujo(a); n[d.deporte] = (n[d.deporte] ?? 0) + 1; assert.ok(d.nombre && d.fondo && d.tinta); assert.match(String(avatar({ avatar: a }, 28)), /^<svg class="avatar" width="28" height="28" viewBox="0 0 64 64"/); }
  assert.deepEqual(n, { futbol: 4, basket: 4, tenis: 4 });
});

test('la foto y el apodo se escapan', () => {
  assert.doesNotMatch(String(avatar({ foto: 'https://x.co/a.webp"onerror="alert(1)', avatar: 'a1' }, 40)), /"onerror="/);
  assert.doesNotMatch(String(avatar({ apodo: '<img src=x>' }, 40)), /<img src=x/);
});

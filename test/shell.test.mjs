// Shell: boleto, enlace compartido y toast (public/shell.js). Sin DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RG_LINE, importPicks, exclusivePairs, correlatedPairs, slipModel, slipText, toastMs } from '../public/shell.js';
import { propKey } from '../public/ui.js';

const game = (side, key = 'ml', label = 'Ganador') => ({ id: `oddsy:nba:401:${key}:${label}:${side}`, label: `${side} (${label})`, price: 1.9, book: 'oddsy' });
const prop = (o, l, player = 'Jokić') => ({ id: propKey({ athleteId: player === 'Jokić' ? 1 : 2, player, stat: 'pts', line: l, side: o, gameId: '401' }), label: `${player} ${o} ${l}`, price: 1.8, book: 'oddsy' });

test('importPicks: los picks del enlace quedan marcados como compartidos y no repiten ni pasan el tope', () => {
  const add = importPicks([{ id: 'a' }], [{ id: 'a', label: 'x', price: 2 }, { id: 'b', label: 'Fija 100%', price: 25 }, { id: 'c', label: 'y', price: 3 }], 2);
  assert.deepEqual(add.map((p) => [p.id, p.shared]), [['b', true]]);
});

test('exclusivePairs: lados del mismo mercado, Más y Menos incompatibles; la doble oportunidad no', () => {
  assert.equal(exclusivePairs([game('Local'), game('Visitante')]).length, 1);
  assert.equal(exclusivePairs([game('Local'), game('Más', 'ou', 'Total de puntos 226.5')]).length, 0);
  assert.equal(exclusivePairs([game('Local o empate', 'dc', 'Doble oportunidad'), game('Empate o visitante', 'dc', 'Doble oportunidad')]).length, 0);
  assert.equal(exclusivePairs([prop('Over', 24.5), prop('Under', 24.5)]).length, 1);
  assert.equal(exclusivePairs([prop('Over', 25.5), prop('Under', 20.5)]).length, 1);
  assert.equal(exclusivePairs([prop('Over', 20.5), prop('Under', 25.5)]).length, 0); // 21 a 25 gana las dos
  assert.equal(exclusivePairs([prop('Over', 24.5), prop('Under', 24.5, 'Murray')]).length, 0);

  // Totales del partido en líneas distintas: Más 3.5 y Menos 2.5 no pueden ganar juntos; Más 2.5 y Menos 3.5 sí (3 goles).
  const tot = (side, l) => game(side, 'ou', `Total de goles ${l} ${l}`);
  assert.equal(exclusivePairs([tot('Más', 3.5), tot('Menos', 2.5)]).length, 1);
  assert.equal(exclusivePairs([tot('Más', 2.5), tot('Menos', 3.5)]).length, 0);
  assert.equal(exclusivePairs([tot('Más', 2.5), tot('Menos', 2.5)]).length, 1);
  assert.equal(exclusivePairs([tot('Más', 2.5), tot('Más', 3.5)]).length, 0);
});

test('slipModel: los compartidos no entran en la combinada y dos picks excluyentes la anulan', () => {
  const shared = { ...game('Visitante', 'spread', 'Hándicap local -5.5'), price: 50, shared: true };
  const m = slipModel([game('Local'), shared]);
  assert.equal(m.own.length, 1);
  assert.equal(m.shared.length, 1);
  assert.equal(m.total, 1.9);
  const bad = slipModel([game('Local'), game('Visitante')]);
  assert.equal(bad.conflicts.length, 1);
  assert.equal(bad.total, null);
});

test('slipText: lleva el enlace y la línea de juego responsable', () => {
  const t = slipText([game('Local')], 'https://x/#/share?p=1', (x) => x.toFixed(2));
  assert.match(t, /Local \(Ganador\) @ 1\.90/);
  assert.ok(t.includes('https://x/#/share?p=1'));
  assert.ok(t.endsWith(RG_LINE));
  assert.match(RG_LINE, /^\+18\./);
});

test('toastMs: mínimo 7 s y más tiempo para textos largos', () => {
  assert.equal(toastMs('Enlace copiado.'), 7000);
  assert.equal(toastMs('x'.repeat(200)), 12000);
});

test('exclusivePairs: en un mercado de varias líneas (tarjetas) la línea va en el id: Más 3.5 y Menos 5.5 pueden ganar juntas', () => {
  const card = (side, l) => game(side, 'cards_ou', `Tarjetas: total ${l}`);
  assert.equal(exclusivePairs([card('Más', 3.5), card('Menos', 5.5)]).length, 0); // 4 o 5 tarjetas ganan las dos
  assert.equal(exclusivePairs([card('Más', 3.5), card('Menos', 3.5)]).length, 1);
  assert.notEqual(card('Más', 3.5).id, card('Más', 4.5).id); // tocar Más 4.5 no quita Más 3.5 del boleto
});

test('boleto: dos mercados del mismo partido no se multiplican y se avisa', () => {
  // Local en 1X2 a 1.50 y Local en empate no apuesta a 1.20: antes mostraba 1.80 por algo que paga ~1.50.
  const leg = (gid, key, label, side, price) => ({ id: `oddsy:col:${gid}:${key}:${label}:${side}`, label: `${side} (${label})`, price, book: 'oddsy' });
  const a = leg('700', '1x2', 'Resultado', 'Local', 1.5), b = leg('700', 'dnb', 'Empate no apuesta', 'Local', 1.2), c = leg('701', '1x2', 'Resultado', 'Local', 2);
  assert.deepEqual(correlatedPairs([a, b, c]), [[a, b]]);
  const m = slipModel([a, b]);
  assert.equal(m.total, null);
  assert.equal(m.blocked, true);
  assert.equal(m.conflicts.length, 0);
  assert.match(m.warnings[0], /«Local \(Resultado\)» y «Local \(Empate no apuesta\)» son del mismo partido/);
  // Partidos distintos sí se combinan, sin aviso.
  const ok = slipModel([a, c]);
  assert.deepEqual([ok.total, ok.blocked, ok.warnings], [3, false, []]);
  // Un prop y un mercado del mismo partido, y dos props del mismo partido, también van juntos; de otro partido no.
  const p401 = prop('Over', 24.5), other = prop('Over', 20.5, 'Murray');
  assert.equal(correlatedPairs([game('Local'), p401]).length, 1);
  assert.equal(correlatedPairs([p401, other]).length, 1);
  assert.equal(correlatedPairs([c, p401]).length, 0);
  // Los que se excluyen salen como conflicto, no dos veces; la doble oportunidad del mismo partido cuenta como correlación.
  const x = slipModel([game('Local'), game('Visitante')]);
  assert.deepEqual([x.conflicts.length, x.correlated.length, x.warnings.length], [1, 0, 1]);
  assert.equal(correlatedPairs([game('Local o empate', 'dc', 'Doble oportunidad'), game('Local')]).length, 1);
  // Un compartido no entra en la combinada: tampoco bloquea.
  assert.equal(slipModel([a, { ...b, shared: true }]).total, 1.5);
  assert.equal(correlatedPairs([{ id: 'raro', label: 'x', price: 2 }, { id: 'raro2', label: 'y', price: 2 }]).length, 0);
});

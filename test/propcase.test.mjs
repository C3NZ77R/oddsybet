import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propCase, CASE } from '../public/propcase.js';

const keys = (list) => list.map((r) => r.key);

test('propCase: sin línea o sin datos no inventa razones', () => {
  assert.deepEqual(propCase({ vals: [10, 20], line: NaN, side: 'Over' }), { pro: [], con: [], notes: [], score: 0, lean: 'none' });
  const c = propCase({ vals: [], line: 20.5, side: 'Over' });
  assert.equal(c.lean, 'none');
  assert.equal(c.pro.length + c.con.length, 0);
});

test('propCase: forma de los últimos 10 a favor del Más, con promedio y racha', () => {
  // 8 de 10 por encima de 20.5; los 3 más recientes seguidos.
  const vals = [25, 24, 22, 18, 23, 26, 21, 19, 27, 30, 10, 12, 11, 9, 8];
  const c = propCase({ vals, line: 20.5, side: 'Over', stat: 'puntos' });
  const form = c.pro.find((r) => r.key === 'form');
  assert.ok(form, 'la forma va a favor');
  assert.equal(form.text, 'Superó 20.5 en 8 de sus últimos 10 (promedio 23.5), y viene de 3 seguidos');
  assert.ok(Math.abs(form.w - 0.6) < 1e-9); // |0.8 − 0.5| × 2
  assert.equal(c.notes.length, 0); // 15 partidos: no es muestra corta
});

test('propCase: la misma forma es una razón en contra del Menos', () => {
  const vals = [25, 24, 22, 18, 23, 26, 21, 19, 27, 30];
  const c = propCase({ vals, line: 20.5, side: 'Under' });
  const form = c.con.find((r) => r.key === 'form');
  assert.ok(form);
  assert.match(form.text, /^Solo quedó por debajo de 20.5 en 2 de sus últimos 10/);
  assert.match(form.text, /falló los últimos 3$/);
  assert.equal(c.lean, 'con');
  assert.match(c.notes[0], /Muestra corta: 10 partidos/);
});

test('propCase: un 50 % no es señal (zona neutra)', () => {
  const vals = [25, 15, 25, 15, 25, 15, 25, 15, 25, 15];
  const c = propCase({ vals, line: 20.5, side: 'Over' });
  assert.ok(!keys(c.pro).includes('form') && !keys(c.con).includes('form'));
  assert.equal(c.lean, 'none');
});

test('propCase: los push no cuentan como decididos', () => {
  // 5 por encima, 5 iguales a la línea: 5 de 5 decididos = 100 %.
  const c = propCase({ vals: [21, 20, 21, 20, 21, 20, 21, 20, 21, 20], line: 20, side: 'Over' });
  assert.ok(keys(c.pro).includes('form'));
  // Con menos de 5 decididos no hay razón.
  const d = propCase({ vals: [21, 20, 20, 20, 20, 20, 20, 21, 20, 20], line: 20, side: 'Over' });
  assert.ok(!keys(d.pro).includes('form'));
});

test('propCase: temporada, rival y local/visita con su muestra mínima', () => {
  const season = [22, 23, 25, 19, 24, 26, 18, 27, 25, 24, 21, 22];
  const c = propCase({ vals: season, line: 20.5, side: 'Over', season, h2h: { abbr: 'BOS', vals: [25, 28, 30] }, loc: { where: 'home', vals: [25, 26, 24, 27, 22] } });
  assert.match(c.pro.find((r) => r.key === 'season').text, /^En la temporada la superó en 10 de 12 \(83%\)$/);
  const h2h = c.pro.find((r) => r.key === 'h2h');
  assert.equal(h2h.text, 'Contra BOS la superó en 3 de 3 (promedio 27.7)');
  assert.ok(Math.abs(h2h.w - 0.6) < 1e-9); // 100 % × (3 de 5 partidos de peso)
  assert.equal(c.pro.find((r) => r.key === 'loc').text, 'De local la superó en 5 de sus últimos 5');
  // Un solo partido contra el rival no alcanza.
  const d = propCase({ vals: season, line: 20.5, side: 'Over', h2h: { abbr: 'BOS', vals: [30] } });
  assert.ok(!keys(d.pro).includes('h2h'));
});

test('propCase: defensa rival favorable o desfavorable según su clase, con más peso en los extremos', () => {
  const vals = [20, 21, 20, 21, 20, 21, 20, 21, 20, 21];
  const good = propCase({ vals, line: 20.5, side: 'Over', stat: 'puntos', opp: { rank: 30, of: 30, ratio: 1.08, cls: 'favorable', abbr: 'WAS' } });
  assert.deepEqual(good.pro.find((r) => r.key === 'opp'), { key: 'opp', text: 'WAS permite 8% más puntos de lo esperado (30° de 30 defensas)', w: 1 });
  const bad = propCase({ vals, line: 20.5, side: 'Over', stat: 'puntos', opp: { rank: 2, of: 30, ratio: 0.93, cls: 'desfavorable', abbr: 'OKC' } });
  assert.match(bad.con.find((r) => r.key === 'opp').text, /^OKC permite 7% menos puntos de lo esperado \(2° de 30 defensas\)$/);
  // Neutral: no es razón. Sin cociente (ranking de ESPN): solo el puesto y la fuente.
  assert.equal(propCase({ vals, line: 20.5, side: 'Over', opp: { rank: 15, of: 30, cls: 'neutral' } }).pro.length, 0);
  const espn = propCase({ vals, line: 20.5, side: 'Over', stat: 'goles', opp: { rank: 18, of: 20, cls: 'favorable', abbr: 'GET', src: 'ESPN' } });
  assert.equal(espn.pro[0].text, 'GET es la 18° de 20 defensas según ESPN en goles');
});

test('propCase: minutos en alza ayudan al Más y estorban al Menos', () => {
  const vals = [20, 21, 20, 21, 20, 21, 20, 21, 20, 21];
  const minutes = [36, 35, 37, 34, 36, 30, 29, 31, 30, 28, 30, null, 31];
  const over = propCase({ vals, line: 20.5, side: 'Over', minutes });
  const m = over.pro.find((r) => r.key === 'minutes');
  assert.equal(m.text, 'Sus minutos suben: 35.6 en los últimos 5, frente a 29.9 en los 7 anteriores');
  assert.ok(propCase({ vals, line: 20.5, side: 'Under', minutes }).con.some((r) => r.key === 'minutes'));
  // Cambio chico (menos de 2.5 minutos o del 10 %): nada.
  assert.equal(propCase({ vals, line: 20.5, side: 'Over', minutes: [31, 31, 31, 31, 31, 30, 30, 30, 30, 30] }).pro.length, 0);
});

test('propCase: compañeros fuera solo cuentan si no juegan y hay muestra con y sin él', () => {
  const vals = [20, 21, 20, 21, 20, 21, 20, 21, 20, 21];
  const mate = { name: 'Tatum', status: 'Out', label: 'Fuera', with: { n: 30, pct: 0.45 }, without: { n: 10, pct: 0.7 } };
  const c = propCase({ vals, line: 20.5, side: 'Over', mates: [mate] });
  const r = c.pro.find((x) => x.key === 'mate:Tatum');
  assert.equal(r.text, 'Sin Tatum (fuera): 70% de acierto en 10 partidos, frente a 45% con él');
  assert.ok(Math.abs(r.w - 0.5) < 1e-9); // (0.70 − 0.45) × 2 × (10 de 10 partidos de peso)
  assert.equal(propCase({ vals, line: 20.5, side: 'Over', mates: [{ ...mate, status: 'Questionable' }] }).pro.length, 0); // en duda: puede jugar
  assert.equal(propCase({ vals, line: 20.5, side: 'Over', mates: [{ ...mate, without: { n: 3, pct: 1 } }] }).pro.length, 0); // muy pocos sin él
  assert.ok(propCase({ vals, line: 20.5, side: 'Over', mates: [{ ...mate, without: { n: 10, pct: 0.2 } }] }).con.some((r) => r.key === 'mate:Tatum'));
});

test('propCase: la probabilidad del modelo solo cuenta lejos del 50 %', () => {
  const vals = [20, 21, 20, 21, 20, 21, 20, 21, 20, 21];
  assert.equal(propCase({ vals, line: 20.5, side: 'Over', p: 0.52 }).pro.length, 0);
  assert.equal(propCase({ vals, line: 20.5, side: 'Over', p: 0.66 }).pro[0].text, 'El modelo de Oddsy le da 66% a esta línea');
  assert.equal(propCase({ vals, line: 20.5, side: 'Over', p: 0.3 }).con[0].key, 'model');
});

test('propCase: la inclinación suma pesos y queda dividida si se compensan', () => {
  const vals = [25, 24, 22, 23, 26, 21, 27, 30, 18, 19]; // 8 de 10 a favor: +0.6
  const split = propCase({ vals, line: 20.5, side: 'Over', p: 0.3, opp: { rank: 1, of: 30, ratio: 0.9, cls: 'desfavorable' } }); // −0.4 − 1
  assert.equal(split.lean, 'con');
  const even = propCase({ vals, line: 20.5, side: 'Over', p: 0.3 }); // +0.6 − 0.4 = 0.2
  assert.equal(even.lean, 'split');
  assert.ok(Math.abs(even.score - 0.2) < 1e-9);
  const pro = propCase({ vals, line: 20.5, side: 'Over', p: 0.7 });
  assert.equal(pro.lean, 'pro');
  assert.deepEqual(keys(pro.pro), ['form', 'model']); // de más a menos peso
  assert.ok(CASE.lean > 0);
});

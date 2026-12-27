// El examen cerrado del tenis y las reglas con que se decide si un cambio entra (scripts/tennis-examen.mjs, tennis-lab, ancla-lab).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compara, conCopas, datos, EXAMEN, listo, pasada } from '../scripts/tennis-examen.mjs';
import { passes, slopeSe } from '../scripts/tennis-lab.mjs';
import { partidos, porEdad } from '../scripts/ancla-lab.mjs';

const DIA = 86_400_000, T0 = Date.UTC(2026, 0, 1), J = (id) => ({ id, name: id });
const m = (i, a, b, winner, x = {}) => ({ id: `m${i}`, date: new Date(T0 + i * DIA).toISOString(), surface: 'hard', a: J(a), b: J(b), winner, sets: [[6, 4], [6, 4]], ...x });

test('examen cerrado: antes de abril de 2027, o sin los datos completos, se niega', () => {
  const v = EXAMEN.ventanas.cerrado;
  assert.match(listo(v, '2027-02-01T00:00Z', Date.parse('2027-02-02')), /mirarlo antes lo daña/);
  assert.match(listo(v, '2027-03-02T00:00Z', Date.parse('2027-04-02')), /refresca/);
  assert.equal(listo(v, '2027-03-31T20:00Z', Date.parse('2027-04-02')), null);
  assert.deepEqual(EXAMEN.congelado.challenger, { ret: 1, sets: 0.5, mov: 0.4, newDrop: 200, act: [-0.25, 0.026], edad: -0.0217 }, 'lo congelado no se mueve: es lo que juzga el examen');
});

test('compara: por partido, agrupado por semana y con el signo de quien mejora', () => {
  const A = Array.from({ length: 40 }, (_, i) => ({ id: i, t: T0 + i * DIA, y: i % 3 ? 1 : 0, p: 0.6 })), B = A.map((r) => ({ ...r, p: r.y ? 0.65 : 0.58 }));
  const c = compara(A, B); assert.equal(c.n, 40); assert.ok(c.d < 0 && c.z < -2.5 && c.p < 0.02); assert.ok(Math.abs(compara(B, A).d + c.d) < 1e-12);
  assert.equal(compara(A, A).z, 0); assert.equal(compara(A, B.slice(0, 10)).n, 10, 'solo los partidos que tienen los dos');
  assert.ok(c.semanas >= 6 && c.semanas <= 7);
});

test('pasada: mira antes de aprender, no mide los retiros y solo los cuenta si se le pide', () => {
  const ms = [m(0, 'a', 'b', 'a'), m(1, 'a', 'b', 'a', { retired: true, sets: [[6, 1], [3, 0]] }), m(2, 'a', 'b', 'a', { retired: true, sets: [] }), m(3, 'a', 'b', 'b')];
  const sin = pasada(ms, () => true), con = pasada(ms, () => true, { ret: 1 });
  assert.deepEqual(sin.map((r) => r.id), ['m0', 'm3']); assert.equal(sin[0].p, 0.5); assert.ok(con[1].p > sin[1].p, 'el retiro con sets jugados suma; el que no se jugó, no');
  assert.equal(pasada(ms.slice(0, 2).concat(ms[3]), () => true, { ret: 1 })[1].p, con[1].p);
});

test('las copas entran a la historia sin superficie y en orden, y no se miden como partidos de la liga', () => {
  const d = datos('wta', true), c = conCopas(d.matches, 'wta'), nuevas = c.filter((x) => x.level === 'team');
  assert.ok(nuevas.length > 50); assert.ok(nuevas.every((x) => x.surface === null && !d.mide(x)));
  assert.equal(c.length, d.matches.length + nuevas.length); for (let i = 1; i < c.length; i++) assert.ok(c[i].date >= c[i - 1].date || Date.parse(c[i].date) >= Date.parse(c[i - 1].date));
  const ch = [{ level: 'challenger' }]; assert.equal(conCopas(ch, 'challenger'), ch);
});

test('regla de entrada: la pendiente puede alejarse de 1 hasta su error, no más', () => {
  const r = (slopeNew, se) => ({ diff: -0.003, lo: -0.005, hi: -0.001, slopeOld: 0.99, slopeNew, slopeSe: se });
  assert.equal(passes({ atp: r(1.04, 0.05), challenger: r(1, 0.05) }), true, '0,99 → 1,04 con error de 0,05 es azar'); assert.equal(passes({ atp: r(1.04, 0.02), challenger: r(1, 0.05) }), false);
  assert.equal(passes({ atp: { ...r(1, 0.05), diff: -0.0005 }, challenger: r(1, 0.05) }), false);
  const ps = (n) => Array.from({ length: n }, (_, i) => ({ p: i % 2 ? 0.7 : 0.35 })); assert.ok(Math.abs(slopeSe(ps(400), 1) / slopeSe(ps(1600), 1) - 2) < 1e-9, 'cuatro veces los partidos, la mitad del error');
});

test('cuota vieja: agrupa por horas de la lectura y no decide sin 600 partidos', () => {
  const fila = (i, h, si) => ({ start: T0, horas: h, elo: 0.55, cuota: 0.7, picks: [{ market: 'ml', side: 0, status: si ? 'ganada' : 'perdida' }] });
  const corto = porEdad([fila(1, 1, true), fila(2, 5, false), fila(3, 24, true)]); assert.deepEqual(corto.filas.map((f) => f.n), [1, 1, 1]); assert.equal(corto.cambia, null);
  const muchos = (acierta) => [...Array.from({ length: 300 }, (_, i) => fila(i, 1, i % 10 < 7)), ...Array.from({ length: 300 }, (_, i) => fila(i, 20, i % 10 < acierta))];
  assert.equal(porEdad(muchos(7)).cambia, false); assert.equal(porEdad(muchos(5)).cambia, true);
  // la hora sale de la última lectura de antes de empezar
  const start = new Date(T0 + 12 * 3_600_000).toISOString(), g = { t: Date.parse(start), teams: ['Ana Uno', 'Bea Dos'], ou: [], gou: [], ml: [1.5, 2.6] };
  const ps = partidos([{ id: 'wta:1:ml', league: 'wta', gameStart: start, home: 'Ana Uno', away: 'Bea Dos', market: 'ml', side: 0, pRaw: 0.6, status: 'ganada' }], [9, 4].map((h) => ({ key: 'k', startAt: start, readAt: new Date(Date.parse(start) - h * 3_600_000).toISOString(), game: g })));
  assert.equal(ps.length, 1); assert.equal(ps[0].horas, 4);
});

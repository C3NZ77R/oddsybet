import test from 'node:test';
import assert from 'node:assert/strict';
import { bestSlope, rollingSlope, walkSlope, SLOPES, WIN_DAYS } from '../lib/tennis-slope.mjs';
import { calibrate } from '../lib/challenger.mjs';
import { eloStep, eloFrom } from '../lib/tennis.mjs';

const DAY = 86_400_000;
// PRNG con semilla: los partidos sintéticos salen iguales cada vez.
const rng = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
// n partidos repartidos en `days` días hasta t1; el Elo dice p y la verdad es calibrate(p, trueSlope).
function synth(n, trueSlope, { t1 = 400 * DAY, days = 200, seed = 1 } = {}) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const p = 0.5 + 0.45 * r();
    return { p, y: r() < calibrate(p, trueSlope) ? 1 : 0, t: t1 - days * DAY + (i * days * DAY) / n };
  });
}

test('rejilla única de 0.4 a 1.4 con paso 0.02', () => {
  assert.equal(SLOPES[0], 0.4);
  assert.equal(SLOPES.at(-1), 1.4);
  assert.equal(SLOPES.length, 51);
  assert.ok(SLOPES.includes(1));
});

test('bestSlope: encuentra un Elo sobreconfiado, también por debajo de 0.6', () => {
  const c = bestSlope(synth(6000, 0.5));
  assert.ok(Math.abs(c - 0.5) <= 0.08, `pendiente ${c}`);
});

test('rollingSlope: guarda la pendiente si le gana a la cruda en la cola, y 1 si el Elo ya está calibrado o faltan datos', () => {
  const over = rollingSlope(synth(4000, 0.6));
  assert.ok(over > 0.5 && over < 0.75, `pendiente ${over}`);
  // Sobreconfiado solo antes de la cola: lo ajustado ahí pierde contra la cruda en la cola → 1.
  const head = synth(3000, 0.6, { t1: 400 * DAY - 45 * DAY, days: 130 });
  const tail = synth(1500, 1.3, { days: 45, seed: 5 });
  assert.equal(rollingSlope([...head, ...tail], 400 * DAY), 1);
  assert.equal(rollingSlope(synth(150, 0.6)), 1);
});

test('rollingSlope: solo mira los últimos WIN_DAYS antes de asOf', () => {
  const old = synth(4000, 0.5, { t1: 400 * DAY - (WIN_DAYS + 10) * DAY, days: 150 });
  const recent = synth(4000, 1, { days: WIN_DAYS, seed: 9 });
  const c = rollingSlope([...old, ...recent], 400 * DAY);
  assert.ok(c >= 0.9, `pendiente ${c}: lo viejo no cuenta`);
  // asOf en el pasado no ve el futuro: da lo mismo con o sin lo posterior.
  const asOf = 400 * DAY - WIN_DAYS * DAY;
  assert.equal(rollingSlope([...old, ...recent], asOf), rollingSlope(old, asOf));
});

test('walkSlope: cada partido lleva la pendiente de su semana, sin ver el futuro, y conserva la cruda', () => {
  const preds = synth(6000, 0.6, { days: 300 });
  const from = 400 * DAY - 60 * DAY;
  const out = walkSlope(preds, from);
  assert.equal(out.length, preds.filter((r) => r.t >= from).length);
  const first = out[0];
  assert.equal(first.p, calibrate(first.raw, rollingSlope(preds, from)));
  // Cambiar los resultados posteriores a la primera semana no cambia la p de la primera semana.
  const flipped = preds.map((r) => (r.t >= from + 7 * DAY ? { ...r, y: 1 - r.y } : r));
  assert.equal(walkSlope(flipped, from)[0].p, first.p);
});

// ---------- variantes del Elo (apagadas por defecto) ----------
const m = (id, date, a, b, winner, sets = [[6, 4], [6, 4]]) => ({ id, date, surface: 'hard', winner, sets, a: { id: a }, b: { id: b } });

test('eloStep: sin opciones no cambia el modelo publicado ni carga campos de más', () => {
  const ms = [m(1, '2026-01-01', 'x', 'y', 'a'), m(2, '2026-06-01', 'x', 'z', 'b'), m(3, '2026-06-02', 'y', 'z', 'a')];
  const a = eloFrom(ms), b = new Map();
  for (const x of ms) eloStep(b, x, {});
  assert.deepEqual([...a], [...b]);
  assert.deepEqual(Object.keys(a.get('x')).sort(), ['all', 'clay', 'grass', 'hard', 'n', 'ns']);
});

test('eloStep idleK: quien vuelve tras el parón se mueve más; el rival y los partidos seguidos, igual', () => {
  const base = [m(1, '2026-01-01', 'x', 'y', 'a'), m(2, '2026-01-02', 'z', 'w', 'a')];
  const back = m(3, '2026-06-01', 'x', 'z', 'b'); // x vuelve tras 5 meses; z también lleva 5 meses
  const soon = m(3, '2026-01-10', 'x', 'z', 'b');
  const run = (last, opts) => {
    const e = new Map();
    for (const x of [...base, last]) eloStep(e, x, opts);
    return e;
  };
  const off = run(back), on = run(back, { idleK: 2, idleN: 1, idleDays: 60 });
  const d = (e, id, ref) => Math.abs(e.get(id).all - ref.get(id).all);
  const before = run(m(9, '2026-01-03', 'q', 'r', 'a'));
  assert.ok(Math.abs(d(on, 'x', before) - 2 * d(off, 'x', before)) < 1e-9);
  assert.deepEqual(run(soon, { idleK: 2 }).get('x').all, run(soon).get('x').all);
});

test('eloStep movElo: el favorito que gana suma menos y el que da la sorpresa, más', () => {
  const warm = Array.from({ length: 8 }, (_, i) => m(i, `2026-01-0${i + 1}`, 'fav', `r${i}`, 'a'));
  const run = (last, opts) => {
    const e = new Map();
    for (const x of warm) eloStep(e, x);
    const pre = e.get('fav').all;
    e.get('dog') ?? eloStep(e, m(50, '2026-01-10', 'dog', 'r0', 'a'));
    eloStep(e, last, opts);
    return e.get('fav').all - pre;
  };
  const favWins = m(99, '2026-02-01', 'fav', 'dog', 'a'), upset = m(99, '2026-02-01', 'fav', 'dog', 'b');
  assert.ok(run(favWins, { movElo: 0.004 }) < run(favWins));
  assert.ok(run(favWins, { movElo: 0.004 }) > 0);
  assert.ok(run(upset, { movElo: 0.004 }) < run(upset)); // pierde más (delta más negativo)
});

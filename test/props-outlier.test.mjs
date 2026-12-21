// Backtest de las señales de Outlier (scripts/props-outlier-backtest.mjs): filas sin fuga con la línea y la p del modelo de
// antes, lo permitido por el rival solo hasta ayer (acumulado, por temporada, con vida media y en la foto del lunes), el
// criterio de adopción y el modelo de producción con sus constantes. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outlierRows, pModel, fitVariant, CURRENT, OLD_OPP, WEEKLY_H } from '../scripts/props-outlier-backtest.mjs';
import { OPP, oppFactor } from '../lib/props.mjs';
import { propOver, bookLine, propMean, PROP_MIX, PROP_BIAS } from '../public/betmath.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const DAY = 86_400_000, t0 = Date.parse('2025-11-03T00:00:00Z'); // un lunes
const iso = (i) => new Date(t0 + i * DAY).toISOString();
const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
// 30 partidos entre los equipos 1 y 2, uno por día; un jugador por lado (a, base; b, pívot). Los últimos 10 son de la
// temporada siguiente. Como getGamelog: del más reciente al más viejo.
function logs() {
  const mk = (team, k) => Array.from({ length: 30 }, (_, i) => ({
    eventId: `e${i}`, date: iso(i), season: i < 20 ? 2026 : 2027, opp: { id: team === 1 ? 2 : 1 }, home: (i % 2 === 0) === (team === 1),
    teamScore: 100 + k + (i % 7), oppScore: 98 + (i % 5), minutes: 30, stats: { pts: 10 + ((i * k) % 13), reb: 2 + ((i + k) % 6) },
  })).reverse();
  return new Map([['a', mk(1, 3)], ['b', mk(2, 5)]]);
}
const POS = new Map([['a', 'G'], ['b', 'C']]);
const ptsOf = (L, i) => L.find((g) => g.eventId === `e${i}`).stats.pts;
const before = (L, i, s = 'pts') => L.filter((g) => g.date < iso(i)).map((g) => g.stats[s]); // del más reciente al más viejo

test('outlierRows: cada fila usa solo lo anterior al partido, con la línea y la p del modelo de antes', () => {
  const L = logs(), A = L.get('a'), { rows, games } = outlierRows(L, POS);
  assert.equal(games, 30);
  assert.ok(rows.length > 0 && rows.every((r) => ['pts', 'reb'].includes(r.stat)));
  assert.ok(rows.every((r) => Number(r.game.slice(1)) >= 10), 'hacen falta 10 partidos previos');
  const r = rows.find((x) => x.game === 'e20' && x.stat === 'pts' && x.pos === 'G');
  assert.equal(r.m0, propMean(before(A, 20), 'normal')); // la media de antes, sin los pesos del baloncesto
  assert.equal(r.final, ptsOf(A, 20));
  assert.equal(r.f0, oppFactor(r.team, r.m20, OLD_OPP));
  assert.equal(r.L, bookLine('normal', r.m0 * r.f0, r.v0 * (r.f0 * r.f0)));
  assert.equal(r.p, propOver('normal', r.m0 * r.f0, r.v0 * (r.f0 * r.f0), r.L));
  assert.equal(r.won, r.final > r.L);
  assert.equal(pModel(r, { opp: null, mix: null, vf: null, blend: null }), r.p); // sin cambios, el modelo de antes
  // Lo permitido por el rival 2 antes del e10: lo de a en e8 y e9 (antes no tenía 8 previos) frente a su media previa.
  const r10 = rows.find((x) => x.game === 'e10' && x.stat === 'pts' && x.pos === 'G');
  near(r10.team.v, ptsOf(A, 8) + ptsOf(A, 9));
  near(r10.team.e, avg(before(A, 8)) + avg(before(A, 9)));
  // Con vida media: e9 pesa 0.5^(1/h) y e8 0.5^(2/h) el día del e10; lo del propio e10 todavía no.
  for (const h of [30, WEEKLY_H, 120]) near(r10.dec[h].v, ptsOf(A, 8) * 0.5 ** (2 / h) + ptsOf(A, 9) * 0.5 ** (1 / h));
});

test('outlierRows: la temporada vigente arranca de cero; la foto del lunes no cambia en la semana', () => {
  const A = logs().get('a'), rows = outlierRows(logs(), POS).rows.filter((r) => r.stat === 'pts' && r.pos === 'G');
  const at = (i) => rows.find((r) => r.game === `e${i}`);
  assert.ok(at(19).now.e > 0);
  assert.equal(at(20).now, null, 'la 2027 empieza sin lo de la 2026');
  near(at(21).now.v, ptsOf(A, 20));
  // e14 y e21 son lunes: del e14 al e20 la foto es la misma; el e21 trae la nueva, con lo de la semana.
  assert.deepEqual(at(14).week, at(20).week);
  assert.notDeepEqual(at(20).week, at(21).week);
  assert.ok(at(21).week.v > at(20).week.v);
  assert.ok(rows.every((r) => r.dec[WEEKLY_H].e < r.team.e), 'con vida media, lo viejo pesa menos');
});

test('fitVariant: elige en el ajuste y adopta solo si también mejora en la prueba', () => {
  const v = { stats: ['pts'], cands: [{ q: 0.5 }, { q: 0.8 }], p: (r, c) => c.q };
  const mk = (won) => Array.from({ length: 40 }, (_, i) => ({ game: `g${i % 10}`, stat: 'pts', won, p: 0.6 }));
  const a = fitVariant(v, mk(true), mk(true));
  assert.deepEqual(a.params, { q: 0.8 });
  assert.ok(a.test.diff < 0 && a.adopt);
  const b = fitVariant(v, mk(true), mk(false)); // lo elegido en el ajuste empeora en la prueba
  assert.ok(b.test.diff > 0 && !b.adopt);
});

test('CURRENT es el modelo de producción: pesos y sesgo de public/betmath.js, rival con vida media de lib/props.mjs', () => {
  const A = logs().get('a'), rows = outlierRows(logs(), POS).rows.filter((r) => r.pos === 'G');
  assert.deepEqual(CURRENT.opp, { h: OPP.nba.h, w: OPP.nba.w, k: OPP.nba.k });
  for (const kind of ['normal', 'count']) assert.deepEqual(Object.values(CURRENT.mix[kind]), PROP_MIX.basketball[kind]);
  assert.equal(CURRENT.bias, PROP_BIAS.basketball);
  assert.ok(rows.some((r) => r.kind === 'normal') && rows.some((r) => r.kind === 'count'));
  for (const r of rows) {
    const f = oppFactor(r.dec[OPP.nba.h], r.m20, OPP.nba), m = propMean(before(A, Number(r.game.slice(1)), r.stat), r.kind, 'basketball') * f;
    near(pModel(r, CURRENT), propOver(r.kind, m, r.v0 * (r.kind === 'normal' ? f * f : f), r.L), 1e-12);
  }
});

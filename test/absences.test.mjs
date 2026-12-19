import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ABSENCE, ABSENCE_LAB, STATUS_WEIGHT, absenceDeltas, gameScore, lastTeamIs } from '../lib/absences.mjs';
import { B2B, restDays, restFor } from '../lib/rest.mjs';
import { ratingsFromResults, expected } from '../lib/ratings.mjs';
import { restCoef, withRest } from '../scripts/rest-backtest.mjs';

const day = (d, h = 0) => new Date(Date.UTC(2026, 10, d, h)).toISOString();
// 12 partidos del equipo 1 (local) contra el 2, del 1 al 12 de noviembre; el 9 jugó además un 3 vs 4.
const results = [
  ...Array.from({ length: 12 }, (_, i) => ({ id: `e${i + 1}`, date: day(i + 1), homeId: '1', awayId: '2', homeScore: 110, awayScore: 100 })),
  { id: 'x9', date: day(9), homeId: '3', awayId: '4', homeScore: 100, awayScore: 90 },
];
const stats = { pts: 20, reb: 5, ast: 5 };
// Game log de alguien que jugó de local los 12 (equipo 1) o que jugó el último (x9) de visita con el 4.
const log = (last) => ({ games: [...(last ? [{ eventId: 'x9', date: day(12, 5), home: false, minutes: 30, stats }] : []),
  ...Array.from({ length: 12 }, (_, i) => ({ eventId: `e${12 - i}`, date: day(12 - i), home: true, minutes: 30, stats }))] });
const game = { id: 'g1', status: { state: 'pre' }, home: { id: '1' }, away: { id: '2' } };
const inj = (id, status, teamId = '1') => ({ teamId, status, athlete: { id } });
const api = (injuries, logs) => ({ getInjuries: async () => injuries, getSeasonResults: async () => results, getGamelog: async (_l, id) => logs[id] });

test('bajas: lastTeamIs mira con qué equipo jugó su último partido', () => {
  const byEvent = new Map(results.map((r) => [r.id, r]));
  assert.equal(lastTeamIs(log().games, '1', byEvent), true);
  assert.equal(lastTeamIs(log(true).games, '1', byEvent), false); // el último fue con el 4
  assert.equal(lastTeamIs(log(true).games, '4', byEvent), true);
  assert.equal(lastTeamIs([{ eventId: 'otro', home: true }], '1', byEvent), false); // no se puede comprobar
});

test('bajas: una baja Out resta su valor; un recién traspasado no le resta nada a su equipo nuevo', async () => {
  const v = ABSENCE.nba.beta * gameScore(stats);
  const own = await absenceDeltas('nba', [game], { api: api([inj('a', 'Out')], { a: log() }) });
  assert.ok(Math.abs(own.g1 + v) < 1e-9); // baja del local: mu baja
  const traded = await absenceDeltas('nba', [game], { api: api([inj('a', 'Out')], { a: log(true) }) });
  assert.equal(traded.g1, 0);
});

test('bajas: Doubtful, Questionable y Day-To-Day están apagados; con peso cuentan esa fracción', async () => {
  assert.deepEqual(STATUS_WEIGHT, { Out: 1, Doubtful: 0, Questionable: 0, 'Day-To-Day': 0 });
  const logs = { a: log(), b: log() };
  const injuries = [inj('a', 'Questionable'), inj('b', 'Day-To-Day'), inj('b', 'Raro')];
  let asked = 0;
  const a = api(injuries, logs), counted = { ...a, getGamelog: async (...xs) => (asked++, a.getGamelog(...xs)) };
  assert.equal((await absenceDeltas('nba', [game], { api: counted })).g1, 0);
  assert.equal(asked, 0); // ni se pide el game log
  const half = await absenceDeltas('nba', [game], { api: a, weights: { ...STATUS_WEIGHT, Questionable: 0.5 } });
  assert.ok(Math.abs(half.g1 + 0.5 * ABSENCE.nba.beta * gameScore(stats)) < 1e-9);
});

test('bajas: la WNBA queda fuera de ABSENCE (apagada) y funciona si se le pasa su configuración', async () => {
  assert.equal(ABSENCE.wnba, undefined);
  assert.deepEqual(await absenceDeltas('wnba', [game], { api: api([inj('a', 'Out')], { a: log() }) }), {});
  const on = await absenceDeltas('wnba', [game], { cfg: ABSENCE_LAB.wnba, api: api([inj('a', 'Out')], { a: log() }) });
  assert.ok(on.g1 < 0);
});

test('descanso: restDays cuenta los días desde el partido anterior del equipo', () => {
  assert.equal(restDays(results, '1', day(13, 1)), 1); // noche seguida
  assert.equal(restDays(results, '3', day(13)), 4);
  assert.equal(restDays(results, '3', day(9)), null); // el de ese mismo instante no es anterior
  assert.equal(restDays(results, '9', day(13)), null);
});

test('descanso: restFor está apagado sin coeficiente y, con él, expected() resta los puntos al lado en noche seguida', async () => {
  assert.deepEqual(B2B, {});
  const off = await restFor('nba', { results });
  assert.deepEqual(off({ start: day(13), home: { id: '1' }, away: { id: '3' } }), {});
  const on = await restFor('nba', { b2b: 3, results });
  const o = on({ start: day(13, 1), home: { id: '1' }, away: { id: '3' } });
  assert.deepEqual(o, { rest: { home: 1, away: 4 }, b2b: 3 });
  const ratings = ratingsFromResults(results, { sport: 'basketball' });
  const mu = (opts) => expected('basketball', ratings, '1', '3', opts).mu;
  assert.ok(Math.abs(mu(o) - (mu({}) - 3)) < 1e-9);
  assert.ok(Math.abs(mu(off({})) - mu({})) < 1e-12);
});

test('descanso: restCoef recupera el efecto y withRest lo suma a mu', () => {
  const p = (home, away, margin) => ({ rest: { home, away }, margin, model: { mu: 2 } });
  const preds = [p(1, 3, -1), p(3, 1, 5), p(2, 2, 2), p(1, 1, 2)]; // local en noche seguida: −3; visita: +3
  assert.deepEqual(restCoef(preds), { coef: 3, n: 2 });
  assert.deepEqual(withRest(preds, 3).map((x) => x.model.mu), [-1, 5, 2, 2]);
});

// Ratings con varias fuentes (lib/pool.mjs): prior de categoría inferior en copas, fuerza de liga y localía propia. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ratingsFromResults, expected } from '../lib/ratings.mjs';
import { poolRatings, originOf, leagueStrength, homeEdges, OUTSIDER, STRENGTH, HOME_EDGE } from '../lib/pool.mjs';
import { LEAGUES, leagueById } from '../public/leagues.js';
import { predict } from '../scripts/backtest.mjs';

const R = (id, date, homeId, awayId, homeScore, awayScore, neutral = false) => ({ id, date, homeId, awayId, homeScore, awayScore, neutral });
const day = (d) => new Date(Date.UTC(2026, 0, 1 + d)).toISOString();
// Doble round robin: score(local, visita) → [goles local, goles visita].
const league = (ids, score, tag = '') => {
  const rs = [];
  let d = 0;
  for (const h of ids) for (const a of ids) if (h !== a) rs.push(R(`${tag}${h}-${a}`, day(d++ % 300), h, a, ...score(h, a)));
  return rs;
};
const liga = league(['1', '2', '3', '4', '5', '6'], (h, a) => [Number(h) % 3 + 1, Number(a) % 2 + 1]);
const CUP = { id: 'copadelrey', sport: 'soccer', with: ['laliga'] };
// X (cuarta) le ganó 3-0 a otro de cuarta y ahora recibe al 3, de primera.
const copa = [R('c1', day(310), 'X', 'Y', 3, 0)];

test('pool: un equipo de cuarta con un 3-0 en la copa no sale favorito ante uno de primera', () => {
  const antes = expected('soccer', ratingsFromResults([...copa, ...liga], { sport: 'soccer' }), 'X', '3');
  assert.ok(antes.lh > antes.la, 'el fallo: sin prior de categoría, X era favorito');
  const r = poolRatings(CUP, [copa, liga]);
  const m = expected('soccer', r, 'X', '3');
  assert.ok(m.lh < m.la, `X ${m.lh} vs primera ${m.la}`);
  // El perdedor de ese partido queda todavía más abajo, y los de primera no cambian de prior.
  assert.ok(r.teams.get('Y').gf < r.teams.get('X').gf);
  assert.ok(r.teams.get('X').ga > r.teams.get('3').ga);
});

test('pool: el equipo sin ningún partido en una copa entra con el prior de categoría inferior, no con el de recién ascendido', () => {
  const r = poolRatings(CUP, [copa, liga]);
  const avg = (r.avgHome + r.avgAway) / 2;
  const [z, t3] = [expected('soccer', r, 'Z', '3'), r.teams.get('3')];
  assert.ok(Math.abs(z.lh - r.avgHome * OUTSIDER.copadelrey.gf * (t3.ga / avg)) < 1e-9);
  assert.ok(Math.abs(z.la - r.avgAway * (t3.gf / avg) * OUTSIDER.copadelrey.ga) < 1e-9);
});

test('pool: sin la liga asociada (falló o vacía) o en una liga sin with, son los ratings de siempre', () => {
  assert.deepEqual(poolRatings(CUP, [copa, []], { now: 0 }), ratingsFromResults(copa, { sport: 'soccer', now: 0 }));
  assert.deepEqual(poolRatings({ id: 'laliga', sport: 'soccer' }, [liga], { now: 0 }), ratingsFromResults(liga, { sport: 'soccer', now: 0 }));
  const nba = [R('n1', day(1), 'a', 'b', 110, 100), R('n2', day(2), 'b', 'a', 105, 99)];
  assert.deepEqual(poolRatings({ id: 'nba', sport: 'basketball' }, [nba], { now: 0 }), ratingsFromResults(nba, { sport: 'basketball', now: 0 }));
});

test('pool: el corte deja fuera lo posterior también para decidir quién juega en la liga', () => {
  const r = poolRatings(CUP, [copa, liga], { asOf: day(0) }); // antes de todo
  assert.equal(r.teams.size, 0);
  assert.equal(r.unknown, undefined);
});

test('pool: originOf asigna a cada equipo la liga donde más jugó', () => {
  const o = originOf([[R('a', day(1), '1', '2', 1, 0), R('b', day(2), '1', '2', 1, 0)], [R('c', day(3), '1', '9', 1, 0)]]);
  assert.deepEqual([o.get('1'), o.get('2'), o.get('9'), o.get('X')], [0, 0, 1, undefined]);
});

test('pool: la liga que gana los cruces sale con fuerza > 1 y la otra < 1; más pseudo-goles, más cerca de 1', () => {
  const A = league(['a1', 'a2', 'a3', 'a4'], () => [1, 1], 'A'), B = league(['b1', 'b2', 'b3', 'b4'], () => [1, 1], 'B');
  const cross = ['1', '2', '3', '4'].flatMap((i) => [R(`x${i}`, day(301), `a${i}`, `b${i}`, 0, 2), R(`y${i}`, day(302), `b${i}`, `a${i}`, 3, 1)]);
  const lists = [cross, A, B];
  const base = ratingsFromResults(lists.flat(), { sport: 'soccer' });
  const origin = originOf([A, B]);
  const s = leagueStrength(base, lists.flat(), origin, 5, 2);
  assert.ok(s[0] < 1 && s[1] > 1, String(s));
  const flojo = leagueStrength(base, lists.flat(), origin, 500, 2);
  assert.ok(Math.abs(flojo[1] - 1) < Math.abs(s[1] - 1));
  const lg = { id: 'x', sport: 'soccer' };
  const [con, sin] = [poolRatings(lg, lists, { strength: 5, now: 0 }), poolRatings(lg, lists, { now: 0 })];
  assert.ok(con.teams.get('b1').gf > sin.teams.get('b1').gf && con.teams.get('a1').ga > sin.teams.get('a1').ga);
  // Entre equipos de la misma liga la fuerza se cancela.
  const [m1, m0] = [expected('soccer', con, 'a1', 'a2'), expected('soccer', sin, 'a1', 'a2')];
  assert.ok(Math.abs(m1.lh - m0.lh) < 1e-9 && Math.abs(m1.la - m0.la) < 1e-9);
});

test('pool: localía propia — el que solo rinde en casa sube en casa, baja fuera y no cambia en neutral', () => {
  const ids = ['1', '2', '3', '4', '5', '6'];
  const rs = league(ids, (h, a) => (h === '1' ? [4, 0] : a === '1' ? [2, 0] : [1, 1]));
  const lg = { id: 'x', sport: 'soccer' };
  const [con, sin] = [poolRatings(lg, [rs], { homeEdge: 10, now: 0 }), poolRatings(lg, [rs], { now: 0 })];
  const e = homeEdges(sin, rs, 10).get('1');
  assert.ok(e.hf > 1 && e.ha < 1);
  assert.equal(sin.teams.get('1').hf, undefined);
  assert.ok(expected('soccer', con, '1', '2').lh > expected('soccer', sin, '1', '2').lh);
  assert.ok(expected('soccer', con, '2', '1').la < expected('soccer', sin, '2', '1').la);
  const [n1, n0] = [expected('soccer', con, '1', '2', { neutral: true }), expected('soccer', sin, '1', '2', { neutral: true })];
  assert.deepEqual(n1, n0);
});

test('pool: centers da prior y peso propios por equipo en ratingsFromResults', () => {
  const rs = [...liga, ...copa];
  const r = (w) => ratingsFromResults(rs, { sport: 'soccer', centers: (id) => (id === 'X' ? { gf: 0.5, ga: 1.6, w } : undefined) }).teams.get('X');
  assert.ok(r(50).gf < r(2).gf && r(50).ga > r(2).ga); // más peso, más cerca del prior bajo pese al 3-0
});

test('pool: las constantes apuntan a ligas reales y with solo nombra ligas de fútbol existentes', () => {
  for (const id of [...Object.keys(OUTSIDER), ...Object.keys(STRENGTH)]) assert.ok(leagueById(id)?.sport === 'soccer' && leagueById(id).with?.length, id);
  for (const id of Object.keys(HOME_EDGE)) assert.equal(leagueById(id)?.sport, 'soccer');
  for (const lg of LEAGUES) for (const w of lg.with ?? []) assert.equal(leagueById(w)?.sport, lg.sport, `${lg.id} → ${w}`);
  assert.deepEqual(leagueById('europa').with, ['laliga', 'epl', 'seriea', 'bundesliga', 'ligue1']);
  for (const id of ['ucl', 'libertadores', 'sudamericana']) assert.equal(leagueById(id).with, undefined); // medido: no mejora
});

test('pool: el backtest fusiona las ligas de with como en vivo', () => {
  const games = [R('g1', day(320), 'X', '3', 0, 2)];
  const [sola, fusion] = [predict('soccer', copa, games), predict('soccer', copa, games, { lg: CUP, extra: [liga] })];
  assert.ok(sola[0].model.lh > fusion[0].model.lh);
  assert.ok(fusion[0].model.lh < fusion[0].model.la);
});

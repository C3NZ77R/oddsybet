import test from 'node:test';
import assert from 'node:assert/strict';
import { shrinkBtts, shrinkRatio, shrinkTotal, tuneSoccer, BTTS_K, BTTS_BASE, BTTS_BASE_DEFAULT, RATIO_SHRINK, LEAGUE_RHO, TOTAL_SHRINK } from '../lib/soccer-tune.mjs';
import { CONSERVA, puntoDePartida } from '../lib/soccer-prior.mjs';
import { ratingsFromResults } from '../lib/ratings.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { predict } from '../scripts/backtest.mjs';
import { bttsBases, leagueRhos, lossesOf, passes, seasonWindows } from '../scripts/team-lab.mjs';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const M = { kind: 'poisson', lh: 1.9, la: 0.8 };
const yes = (model) => marketsFor('soccer', model).find((m) => m.key === 'btts').selections[0].p;

test('shrinkBtts: p encogida hacia la base; sin ajuste o con k = 1 queda igual', () => {
  near(shrinkBtts(0.63, { base: 0.5, k: 0.4 }), 0.552);
  near(shrinkBtts(0.3, { base: 0.5, k: 0 }), 0.5);
  assert.equal(shrinkBtts(0.63, undefined), 0.63);
  assert.equal(shrinkBtts(0.63, { base: 0.5, k: 1 }), 0.63);
});

test('shrinkRatio: multiplica el log de la razón por k y conserva la suma de goles', () => {
  const [lh, la] = shrinkRatio(1.9, 0.8, 0.9);
  near(lh + la, 2.7);
  near(Math.log(lh / la), 0.9 * Math.log(1.9 / 0.8));
  assert.deepEqual(shrinkRatio(1.9, 0.8, 1), [1.9, 0.8]);
  assert.deepEqual(shrinkRatio(1.9, 0, 0.9), [1.9, 0]);
});

test('constantes: lo que no mejoró fuera de muestra está apagado', () => {
  assert.equal(RATIO_SHRINK, 1);
  assert.deepEqual(LEAGUE_RHO, {});
  assert.ok(BTTS_K > 0 && BTTS_K < 1);
});

test('total encogido: la suma va a mitad de camino hacia la media de la liga y la razón de goles no cambia', () => {
  assert.equal(TOTAL_SHRINK, 0.5);
  near(shrinkTotal(3.5, 2.7), 3.1);
  assert.equal(shrinkTotal(3.5, undefined), 3.5); // sin media de liga no hay a dónde encoger
  const t = tuneSoccer({ ...M, avgT: 2.3 }, 'epl');
  near(t.lh + t.la, 2.5);
  near(t.lh / t.la, 1.9 / 0.8);
  near(tuneSoccer({ ...M, avgT: 2.3 }, 'epl', { totalK: 1 }).lh, 1.9);
});

test('puntoDePartida: el nivel terminado justo antes del historial, a la mitad; sin nivel que sirva, null', () => {
  const niveles = { epl: [{ y: 2023, hasta: '2024-05-19T15:00Z', teams: { A: [1.6, 0.6], B: [0.7, 1.4] } }, { y: 2024, hasta: '2025-05-25T15:00Z', teams: { A: [9, 9] } }] };
  const rs = [{ id: '1', date: '2024-08-16T19:00Z', homeId: 'A', awayId: 'B', homeScore: 1, awayScore: 1 }, { id: '2', date: '2025-08-16T19:00Z', homeId: 'B', awayId: 'C', homeScore: 0, awayScore: 0 }];
  const c = puntoDePartida('epl', rs, niveles);
  near(c('A').gf, 1 + CONSERVA * 0.6), near(c('A').ga, 1 - CONSERVA * 0.4);
  assert.equal(c('C'), undefined); // recién llegado: sigue como antes
  assert.equal(puntoDePartida('laliga', rs, niveles), null);
  assert.equal(puntoDePartida('epl', rs.map((r) => ({ ...r, date: '2027-08-16T19:00Z' })), niveles), null); // archivo viejo
  const de = (centers) => ratingsFromResults(rs, { sport: 'soccer', league: 'epl', asOf: Date.parse('2025-09-01'), ...(centers && { centers }) }).teams.get('A').gf;
  assert.ok(de(c) > de(null) * 1.1);
});

test('tuneSoccer: solo toca el modelo de fútbol; base de la liga o la de respaldo', () => {
  const n = { kind: 'normal', mu: 3 };
  assert.equal(tuneSoccer(n, 'nba'), n);
  const t = tuneSoccer(M, 'colombia');
  assert.deepEqual([t.lh, t.la, t.rho], [1.9, 0.8, undefined]); // razón y ρ apagados: λ y ρ intactos
  assert.deepEqual(t.btts, { base: BTTS_BASE.colombia, k: BTTS_K });
  assert.equal(tuneSoccer(M, 'ucl').btts.base, BTTS_BASE_DEFAULT);
  assert.equal(tuneSoccer(M, 'epl', { bttsK: 1 }).btts, undefined);
  assert.equal(tuneSoccer(M, 'epl', { bttsBase: { _: 0.5 } }).btts.base, 0.5);
  assert.equal(tuneSoccer(M, 'epl', { rho: { epl: -0.15 } }).rho, -0.15);
  assert.equal(tuneSoccer({ ...M, rho: 0 }, 'epl', { rho: { epl: -0.15 } }).rho, 0); // el ρ explícito del modelo manda
  near(tuneSoccer(M, 'epl', { ratioK: 0.9 }).lh + tuneSoccer(M, 'epl', { ratioK: 0.9 }).la, 2.7);
});

test('marketsFor: con el ajuste solo cambia «ambos marcan», y sigue sumando 1', () => {
  const [a, b] = [marketsFor('soccer', M), marketsFor('soccer', tuneSoccer(M, 'epl'))];
  for (let i = 0; i < a.length; i++) {
    if (a[i].key === 'btts') continue;
    assert.deepEqual(b[i], a[i]);
  }
  const base = BTTS_BASE.epl;
  near(yes(tuneSoccer(M, 'epl')), base + BTTS_K * (yes(M) - base));
  const m = b.find((x) => x.key === 'btts');
  near(m.selections[0].p + m.selections[1].p, 1);
});

test('predict del backtest: fútbol con el ajuste de la liga; básquet sin tocar', () => {
  const games = [{ id: '1', date: '2025-01-10T20:00Z', homeId: 'a', awayId: 'b', homeScore: 2, awayScore: 1 }];
  const prev = [{ id: '0', date: '2024-05-10T20:00Z', homeId: 'a', awayId: 'b', homeScore: 1, awayScore: 1 }];
  assert.deepEqual(predict('soccer', prev, games, { lg: { id: 'colombia', sport: 'soccer' } })[0].model.btts, { base: BTTS_BASE.colombia, k: BTTS_K });
  assert.equal(predict('basketball', prev, games, { lg: { id: 'nba', sport: 'basketball' } })[0].model.btts, undefined);
});

test('laboratorio: bases de ambos marcan, ρ por liga, pérdida del empate y tramos por temporada', () => {
  const g = (league, h, a) => ({ league, homeScore: h, awayScore: a, outcome: h > a ? 'H' : h < a ? 'A' : 'D', model: M });
  assert.deepEqual(bttsBases([g('x', 1, 1), g('x', 2, 0), g('y', 3, 1), g('y', 1, 2)]), { x: 0.5, y: 1, _: 0.75 });
  // Todo empates 1-1: el ρ más negativo (más 1-1) es el de menor pérdida del empate; todo 2-0, el más positivo.
  assert.deepEqual(leagueRhos([g('x', 1, 1), g('x', 1, 1), g('y', 2, 0)]), { x: -0.25, y: 0.1 });
  const l = lossesOf('soccer', g('x', 1, 1));
  const pD = marketsFor('soccer', M).find((m) => m.key === '1x2').selections[1].p;
  near(l.draw.l, -Math.log(pD));
  near(lossesOf('soccer', g('x', 2, 0)).draw.l, -Math.log(1 - pD));
  // draw solo cuenta en la regla cuando es el objetivo.
  const ok = { diff: -0.002, lo: -0.004, hi: -0.0005, eceOld: 0.02, eceNew: 0.02 }, flat = { diff: 0, lo: 0, hi: 0, eceOld: 0.02, eceNew: 0.02 };
  assert.equal(passes({ main: ok, sec: { ou: flat, btts: flat, draw: { ...flat, diff: 0.002 } } }), true);
  assert.equal(passes({ main: flat, sec: { ou: flat, btts: flat, draw: ok } }, { target: 'draw' }), true);
  // Tres temporadas: ajuste en la segunda, desarrollo en la tercera; con menos, la liga no entra.
  const season = (y) => [1, 2, 3, 4].map((d) => ({ id: `${y}-${d}`, date: `${y}-03-0${d}T20:00Z`, homeId: d % 2 ? 'a' : 'b', awayId: d % 2 ? 'b' : 'a', homeScore: d % 3, awayScore: 1 }));
  const w = seasonWindows('soccer', [{ id: 'x', seasons: { 2023: season(2023), 2024: season(2024), 2025: season(2025) } }, { id: 'y', seasons: { 2025: season(2025) } }], {});
  assert.deepEqual([w.fit.length, w.dev.length, w.sealed.length], [4, 4, 0]);
  assert.ok(w.fit.every((p) => p.id.startsWith('2024') && p.league === 'x') && w.dev.every((p) => p.id.startsWith('2025')));
});

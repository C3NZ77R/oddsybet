import test from 'node:test';
import assert from 'node:assert/strict';
import { bootLoss, passes, placebo, cacheOnlyFetch, b2bCoef, lossesOf, porTotal } from '../scripts/team-lab.mjs';

const DAY = 86_400_000;
const rows = (ls, t0 = 0) => ls.map((l, i) => ({ id: i, t: t0 + i * DAY, l }));

test('bootLoss: iguales da 0 y es repetible con la semilla', () => {
  const a = rows([0.6, 0.7, 0.5, 0.9, 0.4, 0.8, 0.6, 0.7, 0.5, 0.6]);
  assert.deepEqual(bootLoss(a, a), { mean: 0, lo: 0, hi: 0 });
  const b = a.map((r) => ({ ...r, l: r.l - 0.01 * (r.id % 3) }));
  assert.deepEqual(bootLoss(a, b, 200, 5), bootLoss(a, b, 200, 5));
  assert.ok(bootLoss(a, b).mean < 0);
});

const main = (diff, lo, hi, ece = 0) => ({ diff, lo, hi, eceOld: 0.02, eceNew: 0.02 + ece });
test('passes: principal ≥ 0.001 con intervalo bajo 0, secundarios y ECE sin empeorar', () => {
  const sec = { ou: main(0, 0, 0), btts: main(0.0005, -0.001, 0.002) };
  assert.equal(passes({ main: main(-0.002, -0.004, -0.0005), sec }), true);
  assert.equal(passes({ main: main(-0.0008, -0.002, -0.0001), sec }), false);
  assert.equal(passes({ main: main(-0.002, -0.004, 0.0002), sec }), false);
  assert.equal(passes({ main: main(-0.002, -0.004, -0.0005), sec: { ...sec, ou: main(0.002, 0, 0.004) } }), false);
  assert.equal(passes({ main: main(-0.002, -0.004, -0.0005, 0.006), sec }), false);
});

test('placebo: una señal de verdad le gana a sus copias barajadas; una inventada, no', () => {
  // El margen de verdad depende de s; la variante buena lo sabe y la mala suma el mismo tamaño de cambio al azar.
  let k = 9; const r = () => (k = (k * 16807) % 2147483647) / 2147483647, n = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
  const base = Array.from({ length: 600 }, (_, i) => { const s = 8 * n(), margin = Math.round(s + 10 * n()) || 1; return { id: String(i), s, league: 'nba', homeScore: 110 + margin, awayScore: 110, outcome: margin > 0 ? 'H' : 'A', model: { kind: 'normal', mu: 0, sigma: 12, total: 220, sigmaT: 19 } }; });
  const con = (f) => base.map((p) => ({ ...p, model: { ...p.model, mu: f(p) } }));
  assert.equal(placebo('basketball', base, con((p) => p.s)).igualan, 0);
  assert.ok(placebo('basketball', base, con(() => 8 * n())).igualan > 0);
  const main = { diff: -0.002, lo: -0.004, hi: -0.0005, eceOld: 0.02, eceNew: 0.02 };
  assert.deepEqual([passes({ main, sec: {}, placebo: { igualan: 0 } }), passes({ main, sec: {}, placebo: { igualan: 1 } })], [true, false]);
});

test('passes: excepción declarada para una variante de un mercado secundario (S1, Ambos marcan)', () => {
  const r = { main: main(0.0005, -0.001, 0.002), sec: { ou: main(0, 0, 0), btts: main(-0.004, -0.007, -0.001) } };
  assert.equal(passes(r, { target: 'btts' }), true);
  assert.equal(passes({ ...r, main: main(0.002, 0.0005, 0.004) }, { target: 'btts' }), false);
});

test('cacheOnlyFetch: lo que no está en caché falla sin pedir a la red', async () => {
  let called = false;
  const real = globalThis.fetch;
  globalThis.fetch = async () => { called = true; return new Response('{}'); };
  const f = cacheOnlyFetch({ dir: '/tmp/no-existe-oddsy-cache/' });
  const res = await f('https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/teams/zzz');
  assert.equal(called, false);
  assert.equal(res.ok, false);
  globalThis.fetch = real;
});

test('b2bCoef: mínimos cuadrados del residuo del margen sobre (visita en b2b − local en b2b), redondeado a 0.1', () => {
  const g = (margin, mu, home, away) => ({ margin, model: { mu }, rest: { home, away } });
  const ps = [g(0, 2, 1, 2), g(1, 2, 1, 3), g(5, 1, 2, 1), g(10, 10, 2, 2), g(4, 4, null, 1), g(0, 0, 1, 1)];
  // x: −1 (r −2), −1 (r −1), +1 (r 4), 0, +1 (r 0), 0 → Σx·r = 2 + 1 + 4 + 0 = 7, Σx² = 4 → 1.75 → 1.8
  assert.deepEqual(b2bCoef(ps), { coef: 1.8, n: 4 });
  assert.deepEqual(b2bCoef([g(3, 1, 2, 2)]), { coef: 0, n: 0 });
});

test('fútbol: el laboratorio mide también los goles (1.5 y 3.5), el marcador exacto y el 1X2 en orden', () => {
  const model = { kind: 'poisson', lh: 1.6, la: 1.1 }, de = (homeScore, awayScore) => lossesOf('soccer', { model, homeScore, awayScore, outcome: homeScore > awayScore ? 'H' : homeScore < awayScore ? 'A' : 'D' });
  const a = de(2, 0), b = de(0, 0);
  assert.deepEqual(Object.keys(a), ['main', 'draw', 'ou', 'ou15', 'ou35', 'marcador', 'rps', 'btts']);
  assert.ok(a.ou15.p > a.ou.p && a.ou.p > a.ou35.p);
  assert.deepEqual([a.ou15.y, a.ou.y, a.ou35.y], [1, 0, 0]);
  assert.ok(Math.abs(b.marcador.l + Math.log(b.marcador.p)) < 1e-12, 'con 0-0, la pérdida del marcador es la de su propia p');
  assert.ok(de(0, 1).rps.l > 2 * de(1, 1).rps.l, 'fallar por un empate cuesta menos que fallar al otro lado');
});

test('porTotal: agrupa por goles esperados y compara lo dicho con lo que pasó', () => {
  const p = (lh, la, h, a) => ({ model: { kind: 'poisson', lh, la }, homeScore: h, awayScore: a });
  const f = porTotal([p(1, 1, 0, 0), p(1, 1, 2, 1), p(2, 1.5, 3, 1)]);
  assert.deepEqual(f.map((x) => [x.desde, x.hasta, x.n, x.paso]), [[0, 2.25, 2, 0.5], [3, Infinity, 1, 1]]);
  assert.ok(f[0].dijo < f[1].dijo && f[0].z > 0);
});

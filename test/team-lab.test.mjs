import test from 'node:test';
import assert from 'node:assert/strict';
import { bootLoss, passes, cacheOnlyFetch } from '../scripts/team-lab.mjs';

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

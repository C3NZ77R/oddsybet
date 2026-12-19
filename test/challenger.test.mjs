// ATP Challenger de LiveScore (lib/challenger.mjs): normalizador del día y cotización con su propio Elo, sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normDay, surfaceOf, liveDays, MAX_LIVE_DAYS, calibrate, NEW_DROP } from '../lib/challenger.mjs';
import { eloStep, ratingOf } from '../lib/tennis.mjs';
import { mergeRows } from '../scripts/challenger-snapshot.mjs';
import { finished } from '../lib/tennis.mjs';

const fx = () => JSON.parse(readFileSync(new URL('./fixtures/livescore-tennis.json', import.meta.url), 'utf8'));

test('challenger: solo singles del Challenger (sin dobles, WTA ni ATP salvo que se pidan), con la forma de lib/tennis.mjs', () => {
  const ms = normDay(fx());
  assert.equal(ms.length, 7);
  assert.ok(ms.every((m) => m.level === 'challenger' && m.id.startsWith('ls') && m.a.id.startsWith('ls')));
  assert.equal(normDay(fx(), { atp: true }).filter((m) => m.level === 'atp').length, 1); // Estocolmo; la WTA nunca
  const tomic = ms.find((m) => m.id === 'ls1916573');
  assert.deepEqual({ ...tomic, a: tomic.a.name, b: tomic.b.short }, {
    id: 'ls1916573', date: '2026-11-09T08:50:00.000Z', tournament: 'Brisbane 3', surface: 'hard', round: null, bestOf: 3, slam: false,
    state: 'post', a: 'Bernard Tomic', b: 'B. Ellis', winner: 'a', sets: [[6, 3], [4, 6], [7, 5]], retired: false, level: 'challenger',
  });
  assert.deepEqual(ms.find((m) => m.id === 'ls1916574').sets[0], [6, 7, 3, 7]); // tiebreak como en ESPN
});

test('challenger: estados por partido; cancelado y retiro', () => {
  const by = Object.fromEntries(normDay(fx()).map((m) => [m.id, m]));
  assert.equal(by.ls1916903.state, 'pre');
  assert.equal(by.ls1916903.winner, null);
  assert.equal(by.ls9000001.state, 'in');
  assert.equal(by.ls9000002.state, 'post');
  assert.equal(by.ls9000002.winner, null); // cancelado: no entra al Elo ni se califica
  assert.deepEqual([by.ls9000003.state, by.ls9000003.winner, by.ls9000003.retired], ['post', 'a', true]);
  assert.deepEqual(finished(Object.values(by)).map((m) => m.id).sort(), ['ls1916573', 'ls1916574', 'ls9000003']);
});

test('challenger: superficie por la sede', () => {
  assert.equal(surfaceOf('Lima, Peru'), 'clay');
  assert.equal(surfaceOf('Knoxville, USA'), 'hard');
  assert.equal(surfaceOf('Orleans, France'), 'hard');
});

test('challenger: getMarkets cotiza los del día con el Elo del Challenger y la precisión publicada', async () => {
  const { getMarkets, getTennisGames } = await import('../lib/markets.mjs');
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => new Response(JSON.stringify(String(url).includes('/20261109/') ? fx() : { Stages: [] }), { status: 200 });
  try {
    const { data, accuracy } = await getMarkets('challenger', { date: '20261109' });
    assert.equal(accuracy.publish, true);
    assert.equal(data.length, 7);
    const pre = data.find((x) => x.gameId === 'ls1916903');
    assert.equal(pre.game.league, 'challenger');
    const ml = pre.markets.find((m) => m.key === 'ml');
    assert.ok(Math.abs(ml.selections[0].p + ml.selections[1].p - 1) < 1e-9);
    assert.ok(!pre.markets.some((m) => m.key === 'ou_set1' || m.key === 'ou_sets'), 'Betano no ofrece total de sets ni games del primer set');
    const games = await getTennisGames('challenger', '20261109');
    assert.deepEqual(games.map((g) => g.id).sort(), data.map((x) => x.gameId).sort());
    assert.equal(games.find((g) => g.id === 'ls1916573').status.detail, '6-3 4-6 7-5');
  } finally {
    globalThis.fetch = real;
  }
});

test('challenger: los días en vivo van desde dos antes del último del snapshot hasta hoy, con tope', () => {
  const now = Date.parse('2026-11-10T15:00:00Z');
  assert.deepEqual(liveDays([{ date: '2026-11-08T20:00:00Z' }], now), ['20261106', '20261107', '20261108', '20261109', '20261110']);
  const old = liveDays([{ date: '2026-01-01T00:00:00Z' }], now);
  assert.equal(old.length, MAX_LIVE_DAYS + 1); // workflow caído: no más que el tope
  assert.equal(old.at(-1), '20261110');
  assert.equal(liveDays([], now).length, MAX_LIVE_DAYS + 1); // sin snapshot
});

test('challenger: el snapshot suma sin borrar; la fila nueva gana y queda por fecha', () => {
  const old = [['ls1', '2026-01-02', 'h'], ['ls2', '2026-01-01', 'h']];
  assert.deepEqual(mergeRows(old, [['ls1', '2026-01-02', 'c'], ['ls3', '2026-01-03', 'h']]), [['ls2', '2026-01-01', 'h'], ['ls1', '2026-01-02', 'c'], ['ls3', '2026-01-03', 'h']]);
});

test('challenger: la pendiente aplana la P hacia 0.5 sin cambiar el favorito; sin pendiente, igual', () => {
  for (const p of [0.2, 0.5, 0.74]) assert.ok(Math.abs(calibrate(p) - p) < 1e-12);
  assert.ok(Math.abs(calibrate(0.74, 0.7) - 0.6753) < 1e-3); // σ(0.7·logit 0.74)
  assert.ok(Math.abs(calibrate(0.26, 0.7) + calibrate(0.74, 0.7) - 1) < 1e-12); // simétrica
});

test('challenger: pasada la quema, un jugador nuevo arranca NEW_DROP abajo (la ATP sigue con 100)', () => {
  const m = (date) => ({ date, state: 'post', winner: 'a', retired: false, surface: 'hard', a: { id: 'x' }, b: { id: 'y' }, sets: [[6, 4], [6, 4]] });
  const ch = Object.assign(new Map(), { newDrop: NEW_DROP }), atp = new Map();
  for (const e of [ch, atp]) eloStep(e, m('2026-01-01T00:00:00Z')), eloStep(e, m('2026-09-01T00:00:00Z'));
  assert.equal(ratingOf(ch, 'nuevo').all, 1500 - NEW_DROP);
  assert.equal(ratingOf(atp, 'nuevo').all, 1400);
});

// ---------- mergedHistory (plan 2026-12-07, Task 4) ----------
import { mergedHistory } from '../lib/challenger.mjs';
const espn = (id, date, a, b) => ({ id, date, state: 'post', winner: 'a', a, b, sets: [[6, 4], [6, 4]], surface: 'hard' });
const ls = (id, date, a, b, level = 'challenger') => ({ id, date, state: 'post', winner: 'a', a, b, sets: [[6, 4], [6, 4]], surface: 'clay', level });

test('mergedHistory: une por nombre completo, no confunde hermanos ni nombres repetidos', () => {
  const atp = [
    espn('e1', '2026-01-10', { id: '10', name: 'Juan Manuel Cerúndolo' }, { id: '11', name: 'Francisco Cerúndolo' }),
    espn('e2', '2026-01-11', { id: '20', name: 'Carlos Pérez' }, { id: '21', name: 'Carlos Pérez' }),
  ];
  const ch = [
    ls('c1', '2026-01-05', { id: 'ls915', name: 'Juan Manuel Cerundolo' }, { id: 'ls1225', name: 'Francisco Cerundolo' }),
    ls('c2', '2026-01-06', { id: 'ls5', name: 'Carlos Perez' }, { id: 'ls6', name: 'Nadie Nuevo' }),
    ls('c3', '2026-01-07', { id: 'ls915', name: 'Juan Manuel Cerundolo' }, { id: 'ls6', name: 'Nadie Nuevo' }, 'atp'),
  ];
  const out = mergedHistory(atp, ch);
  assert.deepEqual(out.map((m) => m.id), ['c1', 'c2', 'e1', 'e2']); // por fecha; el partido ATP de LiveScore no se duplica
  const c1 = out.find((m) => m.id === 'c1'), c2 = out.find((m) => m.id === 'c2');
  assert.deepEqual([c1.a.id, c1.b.id], ['10', '11']);
  assert.deepEqual([c2.a.id, c2.b.id], ['ls5', 'ls6']); // "Carlos Pérez" es ambiguo en ESPN: no se une
  assert.equal(c1.level, 'challenger');
});

import { challengerForAtp } from '../lib/challenger.mjs';
test('challengerForAtp: si LiveScore se cuelga o falla, el snapshot a tiempo', async () => {
  const t0 = Date.now();
  const hung = await challengerForAtp({ get: () => new Promise(() => {}), ms: 50 });
  assert.ok(Date.now() - t0 < 1000 && Array.isArray(hung));
  assert.deepEqual(await challengerForAtp({ get: () => Promise.reject(new Error('caída')), ms: 50 }), hung);
  assert.deepEqual(await challengerForAtp({ get: async () => [{ id: 'x' }], ms: 50 }), [{ id: 'x' }]);
});

// ---------- revisión del tenis 2026-12-07 ----------
test('mergedHistory: une aunque una fuente escriba el apellido primero o el guion distinto', () => {
  const atp = [espn('e1', '2026-01-10', { id: '10', name: 'Zhang Zhizhen' }, { id: '11', name: 'SoonWoo Kwon' }),
    espn('e2', '2026-01-11', { id: '12', name: 'Felix Auger-Aliassime' }, { id: '13', name: 'Otro Uno' })];
  const ch = [ls('c1', '2026-01-05', { id: 'ls1', name: 'Zhizhen Zhang' }, { id: 'ls2', name: 'Soon-Woo Kwon' }),
    ls('c2', '2026-01-06', { id: 'ls3', name: 'Felix Auger Aliassime' }, { id: 'ls4', name: 'Nadie Nuevo' })];
  const out = mergedHistory(atp, ch);
  assert.deepEqual(out.filter((m) => m.level).flatMap((m) => [m.a.id, m.b.id]), ['10', '11', '12', 'ls4']);
});


import { ratingIdOf } from '../lib/challenger.mjs';
import { eloFrom } from '../lib/tennis.mjs';
test('ratingIdOf: quien sube del Challenger llega a su primer partido de ESPN con el rating de LiveScore', () => {
  const atp = [espn('e1', '2026-01-10', { id: '20', name: 'Carlos Pérez' }, { id: '21', name: 'Carlos Pérez' }),
    espn('e2', '2026-01-11', { id: '30', name: 'Juan Equis' }, { id: '31', name: 'Otro Uno' })];
  const ch = [ls('c1', '2026-01-05', { id: 'ls7', name: 'Zhizhen Zhang' }, { id: 'ls8', name: 'Otro Dos' }),
    ls('c2', '2026-01-06', { id: 'ls5', name: 'Carlos Perez' }, { id: 'ls8', name: 'Otro Dos' }),
    ls('c3', '2026-01-07', { id: 'ls6', name: 'Juan Equis' }, { id: 'ls8', name: 'Otro Dos' })];
  const long = mergedHistory(atp, ch);
  const rid = ratingIdOf(long, eloFrom(long));
  assert.equal(rid({ id: '99', name: 'Zhang Zhizhen' }), 'ls7');
  assert.equal(rid({ id: '22', name: 'Carlos Pérez' }), '22'); // en ESPN el nombre es de dos ids: no se une
  assert.equal(rid({ id: '32', name: 'Juan Equis' }), '32'); // en ESPN ese nombre ya es de otro id
  assert.equal(rid({ id: '20', name: 'Carlos Pérez' }), '20'); // ya tiene rating
  assert.equal(rid({ id: '98', name: 'Nadie' }), '98');
});

// ---------- identidad de jugadores entre ESPN y LiveScore (ideas 18, 22 y 23) ----------
import { joinByName, espnIdOf, rankSeed, circuitElo, SEED } from '../lib/challenger.mjs';
test('joinByName: une por subconjunto de palabras (mismo primer y último nombre) y por alias', () => {
  const espnPs = [
    { id: '1', name: 'Tomas Martin Etcheverry' }, { id: '2', name: 'Daniel Elahi Galan' }, { id: '3', name: 'Facundo Diaz Acosta' },
    { id: '4', name: 'J.J. Wolf' }, { id: '5', name: 'Chak Lam Coleman Wong' }, { id: '6', name: 'Aleksandr Shevchenko' }, { id: '7', name: 'Diego Dedura' },
    { id: '8', name: 'Zhang Zhizhen' },
  ];
  const id = joinByName(espnPs);
  assert.deepEqual(['Tomas Etcheverry', 'Daniel Galan', 'Facundo Acosta', 'Jeffrey John Wolf', 'Chak Wong', 'Alexander Shevchenko', 'Diego Dedura-Palomero'].map(id),
    ['1', '2', '3', '4', '5', '6', '7']);
  assert.equal(id('Zhizhen Zhang'), '8'); // lo exacto sigue igual
  assert.equal(id('Tomas Machac'), undefined); // mismo nombre de pila, otro apellido
  assert.equal(id('Martin Etcheverry'), undefined); // no empieza igual
  assert.equal(id('Etcheverry'), undefined); // una sola palabra no alcanza
});

test('joinByName: si dos candidatos casan, no une a ninguno', () => {
  const id = joinByName([{ id: '1', name: 'Juan Pablo Perez' }, { id: '2', name: 'Juan Manuel Perez' }, { id: '3', name: 'Otro Uno' }]);
  assert.equal(id('Juan Perez'), null);
  assert.equal(id('Juan Pablo Perez'), '1'); // el nombre completo no es ambiguo
  // El mismo jugador escrito de dos formas en la lista no es ambigüedad.
  assert.equal(joinByName([{ id: '1', name: 'Juan Pablo Perez' }, { id: '1', name: 'Juan P. Perez' }])('Juan Perez'), '1');
});

test('mergedHistory: une por subconjunto, y dos de LiveScore que caerían en el mismo id de ESPN no se unen por aproximación', () => {
  const atp = [espn('e1', '2026-01-10', { id: '10', name: 'Tomas Martin Etcheverry' }, { id: '11', name: 'Juan Pablo Perez' })];
  const ch = [ls('c1', '2026-01-05', { id: 'ls1', name: 'Tomas Etcheverry' }, { id: 'ls2', name: 'Juan Perez' }),
    ls('c2', '2026-01-06', { id: 'ls3', name: 'Juan Pablo Perez' }, { id: 'ls4', name: 'Juan Pablo Luis Perez' })];
  const out = mergedHistory(atp, ch).filter((m) => m.level);
  assert.deepEqual(out.flatMap((m) => [m.a.id, m.b.id]), ['10', 'ls2', '11', 'ls4']); // el exacto (ls3) gana; los aproximados quedan aparte
});

test('mergedHistory con dedupe: el partido que ESPN ya trae no se repite y queda con el id de LiveScore', () => {
  const wta = [espn('e1', '2026-01-10T15:00Z', { id: '10', name: 'Ana Uno' }, { id: '11', name: 'Bea Dos' }), espn('e2', '2026-02-10T15:00Z', { id: '10', name: 'Ana Uno' }, { id: '11', name: 'Bea Dos' })];
  const w125 = [ls('c1', '2026-01-10T20:00Z', { id: 'ls2', name: 'Bea Dos' }, { id: 'ls1', name: 'Ana Uno' }, 'wta125'),
    ls('c2', '2026-01-20T20:00Z', { id: 'ls1', name: 'Ana Uno' }, { id: 'ls3', name: 'Cata Tres' }, 'wta125'),
    ls('c3', '2026-01-21T20:00Z', { id: 'ls1', name: 'Ana Uno' }, { id: 'ls3', name: 'Cata Tres' }, 'wta')];
  const out = mergedHistory(wta, w125, { level: 'wta125', dedupe: true });
  assert.deepEqual(out.map((m) => m.id), ['e1', 'c2', 'e2']);
  assert.deepEqual([out[0].ls, out[0].lsSwap, out[2].ls], ['c1', true, undefined]);
  assert.deepEqual([out[1].a.id, out[1].b.id], ['10', 'ls3']);
  const rid = espnIdOf(out);
  assert.deepEqual([rid({ id: 'ls1', name: 'Ana Uno' }), rid({ id: 'ls3', name: 'Cata Tres' }), rid({ id: 'ls9' })], ['10', 'ls3', 'ls9']);
});

test('rankSeed: los del top 150 arrancan arriba según su ranking; apagada no siembra a nadie', () => {
  const ranked = ['Uno Primero', 'Tomas Martin Etcheverry', ...Array.from({ length: 148 }, (_, i) => `Relleno ${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'abcdefghijklmnopqrstuvwxyz'[Math.floor(i / 26)]} Final`)];
  const ps = [{ id: 'ls1', name: 'Uno Primero' }, { id: 'ls2', name: 'Tomas Etcheverry' }, { id: 'ls3', name: 'Nadie Nuevo' }, { id: 'ls4' }];
  const seed = rankSeed('men', ps, { base: 300, gain: 200 }, ranked);
  assert.deepEqual([...seed.keys()], ['ls1', 'ls2']);
  assert.ok(seed.get('ls1') > seed.get('ls2') && seed.get('ls2') > 1800);
  assert.equal(Math.round(seed.get('ls1')), Math.round(1800 + 200 * Math.log(151)));
  assert.equal(rankSeed('men', ps, { base: 0, gain: 0 }, ranked).size, 0);
  // El Elo usa la siembra solo para quien está en ella.
  const elo = Object.assign(new Map(), { seed });
  eloStep(elo, { date: '2026-01-01', winner: 'a', a: { id: 'ls3' }, b: { id: 'ls2' }, sets: [[6, 4], [6, 4]], surface: 'hard' });
  assert.ok(elo.get('ls2').all > 1700 && elo.get('ls3').all < 1700);
  assert.equal(ratingOf(elo, 'ls1').all, seed.get('ls1'));
  assert.equal(ratingOf(elo, 'otro').all, 1500);
});

test('circuitElo: el Challenger arranca con su caída de nuevos y la siembra del archivo', () => {
  const elo = circuitElo('men', [{ a: { id: 'ls1', name: 'Jannik Sinner' }, b: { id: 'ls2', name: 'Nadie Nuevo' } }]);
  assert.equal(elo.newDrop, NEW_DROP);
  assert.equal(elo.seed.has('ls1'), Boolean(SEED.base || SEED.gain));
  assert.equal(elo.seed.has('ls2'), false);
});

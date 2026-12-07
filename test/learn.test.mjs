// Aprendizaje del registro de picks (lib/learn.mjs): señales por partido, el ajuste logístico y su validación. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fewOf } from '../lib/learn.mjs';

test('fewOf: 1 sin partidos, 0 desde FEW_N (10 en fútbol y básquet, 20 en tenis)', () => {
  assert.equal(fewOf('soccer', 0), 1);
  assert.equal(fewOf('soccer', 5), 0.5);
  assert.equal(fewOf('basketball', 12), 0);
  assert.equal(fewOf('tennis', 10), 0.5);
  assert.equal(fewOf('soccer', undefined), 1);
});

import { applyModel, parseModel, fitSport, learnModel, currentModel, binsOf, inUse, versionOf, sameVersion, MODEL_V, LEARN } from '../lib/learn.mjs';
import { MAX_P } from '../lib/pricing.mjs';

const NOW = Date.parse('2026-11-03T09:20:00Z');
const logit = (p) => Math.log(p / (1 - p));
const sig = (z) => 1 / (1 + Math.exp(-z));
// PRNG con semilla: los datos sintéticos salen iguales en cada corrida.
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// n filas en 60 días hasta NOW; truth(pRaw, row) = la p real de ganar.
function rows(n, { seed = 1, market = 'dc', league = 'laliga', few = () => 0, truth = (p) => p } = {}) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const pRaw = 0.55 + 0.35 * r();
    const row = { league: typeof league === 'function' ? league(i) : league, market, pRaw, x: { few: few(i), abs: 0 }, gameStart: new Date(NOW - (60 * 864e5 * (i + 0.5)) / n).toISOString() };
    return { ...row, won: r() < truth(pRaw, row) };
  });
}
const used = (sport, params) => ({ version: 1, sports: { [sport]: { status: 'en_uso', ...params } } });

test('applyModel: sin ajuste en uso devuelve p tal cual', () => {
  const q = { sport: 'soccer', league: 'laliga', market: 'dc', p: 0.8, x: {} };
  assert.equal(applyModel(null, q), 0.8);
  assert.equal(applyModel({ sports: { soccer: { status: 'sin_mejora', markets: { dc: { a: -3, b: 1 } } } } }, q), 0.8);
  assert.equal(applyModel(used('basketball', { markets: { dc: { a: -3, b: 1 } } }), q), 0.8); // otro deporte
});

test('applyModel: a y b del mercado, c de la liga, w de las señales; tope de ±1 en logit y MAX_P', () => {
  const q = { sport: 'soccer', league: 'laliga', market: 'dc', p: 0.8, x: { few: 1, abs: 0 } };
  assert.ok(Math.abs(applyModel(used('soccer', { markets: { dc: { a: 0, b: 0.5 } } }), q) - sig(0.5 * logit(0.8))) < 1e-4);
  assert.ok(Math.abs(applyModel(used('soccer', { leagues: { laliga: -0.4 }, w: { few: -0.3 } }), q) - sig(logit(0.8) - 0.7)) < 1e-4);
  assert.ok(Math.abs(applyModel(used('soccer', { markets: { dc: { a: 5, b: 1 } } }), { ...q, p: 0.7 }) - sig(logit(0.7) + 1)) < 1e-4);
  assert.ok(Math.abs(applyModel(used('soccer', { markets: { dc: { a: -5, b: 1 } } }), { ...q, p: 0.7 }) - sig(logit(0.7) - 1)) < 1e-4);
  assert.equal(applyModel(used('soccer', { markets: { dc: { a: 5, b: 1 } } }), { ...q, p: 0.93 }), MAX_P);
});

test('parseModel: rechaza basura, acepta lo que guarda learnModel', () => {
  for (const bad of [null, 'x', 7, {}, { sports: { soccer: { status: 'x' } } }, used('soccer', { markets: { dc: { a: 0, b: NaN } } }),
    used('soccer', { leagues: { ucl: 'mucho' } }), used('soccer', { w: { few: Infinity } }), used('soccer', { markets: { dc: { a: 1 } } })]) {
    assert.equal(parseModel(bad), null, JSON.stringify(bad));
  }
  const m = learnModel({ soccer: rows(50) }, { now: NOW });
  assert.deepEqual(parseModel(m), m);
});

test('fitSport: con pocas filas no ajusta (pocos_datos)', () => {
  const r = fitSport(rows(50), { now: NOW });
  assert.equal(r.status, 'pocos_datos');
  assert.equal(r.n, 50);
});

test('fitSport: un modelo sobreconfiado (dice 80 %, sale ~70 %) aprende b < 1 y se usa porque acierta mejor en la prueba', () => {
  const r = fitSport(rows(2000, { truth: (p) => sig(0.5 * logit(p)) }), { now: NOW });
  assert.equal(r.status, 'en_uso');
  assert.ok(r.markets.dc.b < 0.8, `b = ${r.markets.dc.b}`);
  assert.ok(r.llModel < r.llBase);
  assert.ok(r.nTest > 400 && r.nTest < 550); // 14 de 60 días
  const p = applyModel({ sports: { soccer: r } }, { sport: 'soccer', league: 'laliga', market: 'dc', p: 0.8, x: {} });
  assert.ok(p > 0.62 && p < 0.74, `p = ${p}`);
});

test('fitSport: un modelo bien calibrado casi no cambia', () => {
  const r = fitSport(rows(2000, { seed: 7 }), { now: NOW });
  if (r.status === 'en_uso') {
    assert.ok(Math.abs(r.markets.dc.b - 1) < 0.25 && Math.abs(r.markets.dc.a) < 0.25, JSON.stringify(r.markets.dc));
  } else assert.equal(r.status, 'sin_mejora');
});

test('fitSport: si con pocos partidos pierde más, w.few < 0; si una liga falla más, su c < 0', () => {
  const few = fitSport(rows(2000, { seed: 3, few: (i) => (i % 3 === 0 ? 1 : 0), truth: (p, row) => sig(logit(p) - 1.2 * row.x.few) }), { now: NOW });
  assert.equal(few.status, 'en_uso');
  assert.ok(few.w.few < -0.6, `w.few = ${few.w.few}`);
  const lg = fitSport(rows(2000, { seed: 5, league: (i) => (i % 4 === 0 ? 'ucl' : 'laliga'), truth: (p, row) => sig(logit(p) - (row.league === 'ucl' ? 1 : 0)) }), { now: NOW });
  assert.equal(lg.status, 'en_uso');
  assert.ok(lg.leagues.ucl < -0.4, `c.ucl = ${lg.leagues.ucl}`);
});

test('fitSport: un mercado con menos de 30 filas no lleva a ni b propios', () => {
  const r = fitSport([...rows(2000, { truth: (p) => sig(0.5 * logit(p)) }), ...rows(20, { seed: 9, market: 'btts' })], { now: NOW });
  assert.equal(r.markets.btts, undefined);
});

test('currentModel: sin base → null; guarda en memoria 10 min; ante error o basura queda el último bueno', async () => {
  assert.equal(await currentModel({ db: null, now: NOW }), null);
  const good = learnModel({ soccer: rows(50) }, { now: NOW });
  let calls = 0, answer = good;
  const db = { latestModel: async () => (calls++, typeof answer === 'function' ? answer() : answer) };
  assert.deepEqual(await currentModel({ db, now: NOW }), good);
  await currentModel({ db, now: NOW + 60_000 });
  assert.equal(calls, 1);
  answer = { sports: { soccer: { status: 'roto' } } };
  assert.deepEqual(await currentModel({ db, now: NOW + 11 * 60_000 }), good);
  answer = () => { throw new Error('caído'); };
  assert.deepEqual(await currentModel({ db, now: NOW + 22 * 60_000 }), good);
});

test('currentModel: dos visitas a la vez en una instancia nueva esperan la misma carga (ninguna recibe null)', async () => {
  const good = learnModel({ soccer: rows(50) }, { now: NOW });
  let calls = 0, release;
  const db = { latestModel: () => (calls++, new Promise((ok) => { release = () => ok(good); })) };
  const at = NOW + 60 * 60_000; // fuera de la ventana de 10 min de la prueba anterior
  const a = currentModel({ db, now: at }), b = currentModel({ db, now: at + 50 });
  release();
  assert.deepEqual(await Promise.all([a, b]), [good, good]);
  assert.equal(calls, 1);
});

test('modelDegraded: instancia nueva con la base caída → true (la CDN no guarda 30 min picks sin lo aprendido)', async () => {
  const fresh = await import('../lib/learn.mjs?degraded'); // módulo aparte: memo vacío
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(fresh.modelDegraded(), false);
    assert.equal(await fresh.currentModel({ db: { latestModel: async () => { throw new Error('caído'); } }, now: NOW }), null);
    assert.equal(fresh.modelDegraded(), true);
    const good = learnModel({ soccer: rows(50) }, { now: NOW });
    await fresh.currentModel({ db: { latestModel: async () => good }, now: NOW + 11 * 60_000 });
    assert.equal(fresh.modelDegraded(), false);
  } finally { console.error = err; }
});

test('fitSport: aprende el sesgo de un lado (el Menos sale más de lo prometido y el Más menos) y lo aplica por lado', async () => {
  const { sideSign } = await import('../lib/learn.mjs');
  assert.deepEqual([sideSign('ou_games', 0), sideSign('ou_games', 1), sideSign('1x2', 1), sideSign('1x2', 2), sideSign('dc', 0)], [1, -1, 0, -1, 1]);
  const r = rng(7);
  const data = Array.from({ length: 900 }, (_, i) => {
    const side = i % 3 ? 1 : 0, pRaw = 0.5 + 0.08 * r();
    return { league: 'atp', market: 'ou_games', side, pRaw, x: {}, gameStart: new Date(NOW - (60 * 864e5 * (i + 0.5)) / 900).toISOString(), won: r() < pRaw + (side ? 0.12 : -0.13) };
  });
  const s = fitSport(data, { now: NOW });
  assert.equal(s.status, 'en_uso');
  assert.ok(s.markets.ou_games.s < -0.2, `s = ${s.markets.ou_games.s}`);
  const model = { sports: { tennis: { ...s, v: MODEL_V.tennis } } };
  const q = { sport: 'tennis', league: 'atp', market: 'ou_games', p: 0.53, x: {} };
  assert.ok(applyModel(model, { ...q, side: 1 }) > 0.6);
  assert.ok(applyModel(model, { ...q, side: 0 }) < 0.45);
  assert.ok(parseModel(learnModel({ tennis: data }, { now: NOW })), 'lo guardado con s se vuelve a leer');
});

test('versión del modelo base: un ajuste de otra versión no se aplica y learnModel sella la vigente', () => {
  assert.ok(MODEL_V.tennis >= 2);
  assert.deepEqual([versionOf('soccer'), versionOf('tennis')], [1, MODEL_V.tennis]);
  assert.deepEqual([sameVersion('soccer', undefined), sameVersion('tennis', undefined), sameVersion('tennis', MODEL_V.tennis)], [true, false, true]);
  const q = { sport: 'tennis', league: 'atp', market: 'ml', side: 0, p: 0.7, x: {} };
  const old = used('tennis', { markets: { ml: { a: -1, b: 1 } } }); // sin v: aprendido del modelo de antes
  assert.equal(inUse(old, 'tennis'), false);
  assert.equal(applyModel(old, q), 0.7);
  const fresh = used('tennis', { v: MODEL_V.tennis, markets: { ml: { a: -1, b: 1 } } });
  assert.equal(inUse(fresh, 'tennis'), true);
  assert.ok(applyModel(fresh, q) < 0.5);
  const m = learnModel({ soccer: rows(50), tennis: rows(50, { league: 'atp', market: 'ml' }) }, { now: NOW });
  assert.deepEqual([m.sports.soccer.v, m.sports.tennis.v], [1, MODEL_V.tennis]);
});

test('binsOf: acierto del registro por mercado y tramo de 10 puntos de la p mostrada; parseModel lo conserva y descarta los rotos sin tumbar el ajuste', () => {
  assert.equal(LEARN.minBin, 100);
  const picks = [...Array.from({ length: 4 }, (_, i) => ({ market: 'ml', p: 0.62, won: i < 3 })), { market: 'ml', p: 0.71, won: false }, { market: 'ou', p: 0.55, won: true }, { market: 'ou', p: null, won: true }];
  const bins = binsOf(picks);
  assert.deepEqual(bins, { ml: [{ from: 60, n: 4, said: 0.62, hit: 0.75 }, { from: 70, n: 1, said: 0.71, hit: 0 }], ou: [{ from: 50, n: 1, said: 0.55, hit: 1 }] });
  const model = learnModel({ soccer: rows(50) }, { now: NOW, bins: { soccer: bins } });
  assert.deepEqual(parseModel(JSON.parse(JSON.stringify(model))).bins, { soccer: bins });
  const broken = parseModel({ ...model, bins: { soccer: { ml: [{ from: 'x', n: 1, hit: 1 }] } } });
  assert.ok(broken && !('bins' in broken));
  assert.ok(!('bins' in learnModel({ soccer: rows(50) }, { now: NOW })));
});

test('isoFit: escalera creciente, encogida hacia la p_raw de cada escalón; isoLookup pasa del último al último', async () => {
  const { isoFit, isoLookup } = await import('../lib/learn.mjs');
  const steps = isoFit([[0.5, 1], [0.6, 0], [0.7, 1], [0.8, 1]], 0);
  assert.deepEqual(steps, [[0.6, 0.5], [0.8, 1]]);
  assert.ok(isoFit([[0.6, 1]], 10)[0][1] < 0.7, 'un solo pick no salta a 100 %');
  assert.equal(isoLookup(steps, 0.55), 0.5);
  assert.equal(isoLookup(steps, 0.95), 1);
  assert.equal(isoLookup(undefined, 0.42), 0.42);
});

test('fitSport: el retador isotónico reemplaza al logístico solo si le gana por minGain en la prueba, y se guarda y se aplica', () => {
  // Forma que una recta en logit no copia: un escalón, 50 % bajo 72 % y 85 % encima.
  const truth = (p) => (p < 0.72 ? 0.5 : 0.85);
  const data = rows(3000, { seed: 3, truth });
  const s = fitSport(data, { now: NOW });
  assert.equal(s.status, 'en_uso');
  assert.equal(s.method, 'iso', JSON.stringify({ llLogit: s.llLogit, llIso: s.llIso }));
  assert.ok(s.llIso < s.llLogit - LEARN.minGain);
  const m = learnModel({ soccer: data }, { now: NOW });
  assert.deepEqual(parseModel(m), m);
  const q = { sport: 'soccer', league: 'laliga', market: 'dc', side: 0, x: {} };
  assert.ok(Math.abs(applyModel(m, { ...q, p: 0.85 }) - 0.85) < 0.06, String(applyModel(m, { ...q, p: 0.85 })));
  // Bien calibrado: ni uno ni otro ganan por el margen, y el isotónico no se cuela.
  assert.notEqual(fitSport(rows(3000, { seed: 4 }), { now: NOW }).method, 'iso');
});

test('parseModel: una escalera rota descarta el ajuste', () => {
  assert.equal(parseModel(used('soccer', { method: 'iso', iso: { 'dc|1': [[0.6, 1]] } })), null);
  assert.equal(parseModel(used('soccer', { method: 'iso', iso: {} })), null);
  assert.equal(parseModel(used('soccer', { method: 'otro' })), null);
  assert.ok(parseModel(used('soccer', { method: 'iso', iso: { 'dc|1': [[0.6, 0.55], [0.9, 0.7]] } })));
});

test('isoFit: el encogimiento no rompe la escalera (un escalón chico no queda por debajo del anterior)', async () => {
  const { isoFit } = await import('../lib/learn.mjs');
  // 20 picks a 30 % que acertaron 12 y uno a 31 % que acertó: en crudo 60 % < 100 %, encogidos 50 % > 37 %.
  const pts = [...Array.from({ length: 20 }, (_, i) => [0.3, i < 12 ? 1 : 0]), [0.31, 1]];
  const ps = isoFit(pts, 10).map(([, p]) => p);
  assert.ok(ps.every((p, i) => i === 0 || p > ps[i - 1]), JSON.stringify(isoFit(pts, 10)));
});

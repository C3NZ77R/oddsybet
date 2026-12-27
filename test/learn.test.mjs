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
const used = (sport, params) => ({ version: 1, sports: { [sport]: { status: 'en_uso', ...(sport === 'soccer' && { v: MODEL_V.soccer }), ...params } } });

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
  assert.ok(r.nTest > 880 && r.nTest < 990); // 28 de 60 días, en 4 tramos
  assert.equal(r.folds, 4);
  assert.ok(r.gainLo > 0 && r.gainLo < r.gain);
  const p = applyModel({ sports: { soccer: { ...r, v: MODEL_V.soccer } } }, { sport: 'soccer', league: 'laliga', market: 'dc', p: 0.8, x: {} });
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
  const data = Array.from({ length: 2700 }, (_, i) => {
    const side = i % 3 ? 1 : 0, pRaw = 0.5 + 0.08 * r();
    return { league: 'atp', market: 'ou_games', side, pRaw, x: {}, gameStart: new Date(NOW - (60 * 864e5 * (i + 0.5)) / 2700).toISOString(), won: r() < pRaw + (side ? 0.12 : -0.13) };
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
  assert.deepEqual([versionOf('soccer'), versionOf('tennis'), versionOf('otro')], [MODEL_V.soccer, MODEL_V.tennis, 1]);
  assert.deepEqual([sameVersion('otro', undefined), sameVersion('tennis', undefined), sameVersion('tennis', MODEL_V.tennis)], [true, false, true]);
  const q = { sport: 'tennis', league: 'atp', market: 'ml', side: 0, p: 0.7, x: {} };
  const old = used('tennis', { markets: { ml: { a: -1, b: 1 } } }); // sin v: aprendido del modelo de antes
  assert.equal(inUse(old, 'tennis'), false);
  assert.equal(applyModel(old, q), 0.7);
  const fresh = used('tennis', { v: MODEL_V.tennis, markets: { ml: { a: -1, b: 1 } } });
  assert.equal(inUse(fresh, 'tennis'), true);
  assert.ok(applyModel(fresh, q) < 0.5);
  const m = learnModel({ soccer: rows(50), tennis: rows(50, { league: 'atp', market: 'ml' }) }, { now: NOW });
  assert.deepEqual([m.sports.soccer.v, m.sports.tennis.v], [MODEL_V.soccer, MODEL_V.tennis]);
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

test('isoFit: curva creciente, encogida hacia la p_raw de cada tramo; isoLookup interpola entre tramos y fuera del rango va en línea recta a 0 y a 1', async () => {
  const { isoFit, isoLookup } = await import('../lib/learn.mjs');
  const steps = isoFit([[0.5, 1], [0.6, 0], [0.7, 1], [0.8, 1]], 0);
  assert.deepEqual(steps, [[0.5, 0.5], [0.6, 0.5], [0.7, 1], [0.8, 1]]); // cada tramo plano con sus dos extremos
  assert.ok(isoFit([[0.6, 1]], 10)[0][1] < 0.7, 'un solo pick no salta a 100 %');
  assert.equal(isoLookup(steps, 0.55), 0.5);
  assert.ok(Math.abs(isoLookup(steps, 0.65) - 0.75) < 1e-9, 'entre tramos, línea recta');
  assert.equal(isoLookup(steps, 0.75), 1);
  assert.ok(Math.abs(isoLookup([[0.5, 0.5], [0.8, 0.7]], 0.9) - 0.85) < 1e-9 && isoLookup([[0.5, 0.5], [0.8, 0.7]], 1) === 1, 'sobre el último, sin salto en el borde');
  assert.equal(isoLookup(steps, 0.45), 0.45);
  assert.equal(isoLookup(undefined, 0.42), 0.42);
  // El caso del registro: bajo el primer escalón ya no recibe el valor del primero (0.45 pasaba a 0.60, por encima de su 0.55).
  const t = [[0.55, 0.6], [0.7, 0.68]];
  assert.ok(Math.abs(isoLookup(t, 0.45) - 0.6 * 0.45 / 0.55) < 1e-9);
  assert.ok(isoLookup(t, 0.45) < isoLookup(t, 0.55));
  assert.equal(isoLookup([[0.6, 0.5]], 0.6), 0.5);
});

test('isoFit: con p empatadas el resultado no depende del orden de las filas', async () => {
  const { isoFit } = await import('../lib/learn.mjs');
  const r = rng(11);
  const pts = Array.from({ length: 300 }, () => { const x = Math.round((0.5 + 0.1 * r()) * 100) / 100; return [x, r() < x ? 1 : 0]; });
  const ref = isoFit(pts);
  assert.deepEqual(isoFit([...pts].reverse()), ref);
  assert.deepEqual(isoFit([...pts].sort((a, b) => b[1] - a[1])), ref);
  assert.deepEqual(isoFit([...pts].sort((a, b) => a[1] - b[1])), ref);
  assert.ok(ref.every(([x, v], i) => i === 0 || (x > ref[i - 1][0] && v >= ref[i - 1][1])), JSON.stringify(ref));
  // Tres picks a la misma p: un solo punto con su media, llegue como llegue.
  assert.deepEqual(isoFit([[0.6, 1], [0.6, 0], [0.6, 0]], 0), isoFit([[0.6, 0], [0.6, 0], [0.6, 1]], 0));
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
  assert.ok(ps.every((p, i) => i === 0 || p >= ps[i - 1]), JSON.stringify(isoFit(pts, 10)));
});

// ---------- simetría, validación por partido y picks con línea ----------
const TWO = ['ml', 'spread', 'ou', 'btts'];
// Partidos en 120 días con 4 mercados cada uno; los dos primeros salen juntos (comparten el azar del partido).
function games(n, { seed = 1, truth = (p) => p } = {}) {
  const r = rng(seed), out = [];
  for (let g = 0; g < n; g++) {
    const gameStart = new Date(NOW - 120 * 864e5 * r()).toISOString(), u = r();
    TWO.forEach((market, j) => {
      const pRaw = Math.round((0.5 + 0.35 * r()) * 1e4) / 1e4, side = r() < 0.5 ? 0 : 1;
      out.push({ league: `l${g % 3}`, gameId: `g${g}`, market, side, pRaw, x: { few: 0, abs: 0 }, gameStart, won: (j < 2 ? u : r()) < truth(pRaw, side) });
    });
  }
  return out;
}

test('ajuste simétrico: los dos lados de un mercado suman 1, con el logístico y con el isotónico', () => {
  // Sesgo de lado y exceso de confianza a la vez, con liga y señales.
  const r = rng(5);
  const data = games(1500, { seed: 21, truth: (p, side) => sig(0.7 * logit(p) + (side ? 0.3 : -0.3)) }).map((d) => ({ ...d, x: { few: r() < 0.3 ? 1 : 0, abs: r() } }));
  const s = fitSport(data, { now: NOW });
  assert.equal(s.status, 'en_uso');
  assert.equal(s.sym, 1);
  assert.ok(s.markets.ml.s < -0.1 && s.markets.ml.a === 0, JSON.stringify(s.markets.ml));
  const sum = (model, market, p, x = {}) => applyModel(model, { sport: 'soccer', league: 'l1', market, side: 0, p, x }) + applyModel(model, { sport: 'soccer', league: 'l1', market, side: 1, p: 1 - p, x });
  const check = (model) => {
    for (const market of TWO) for (const p of [0.12, 0.3, 0.48, 0.52, 0.6, 0.75, 0.88]) for (const x of [{}, { few: 1, abs: 0.7 }]) {
      assert.ok(Math.abs(sum(model, market, p, x) - 1) < 2.1e-4, `${market} ${p}: ${sum(model, market, p, x)}`);
    }
  };
  check({ sports: { soccer: { ...s, v: MODEL_V.soccer } } });
  check(used('soccer', { sym: 1, markets: { ml: { a: 0, b: 1, s: 0.3 } }, leagues: { l1: -0.2 }, w: { few: -0.3, abs: 0.1 } }));
  const model = used('soccer', { sym: 1, markets: { ml: { a: 0, b: 1, s: 0.3 } } });
  const q = { sport: 'soccer', league: 'l1', market: 'ml', x: {} };
  assert.ok(Math.abs(applyModel(model, { ...q, side: 0, p: 0.52 }) - sig(logit(0.52) + 0.3)) < 1e-4);
  assert.ok(Math.abs(applyModel(model, { ...q, side: 1, p: 0.48 }) - sig(logit(0.48) - 0.3)) < 1e-4);
  // Isotónico: una sola tabla por mercado de dos lados; el otro lado se mira al revés.
  const iso = used('soccer', { sym: 1, method: 'iso', iso: Object.fromEntries(TWO.map((m) => [`${m}|1`, [[0.2, 0.3], [0.5, 0.42], [0.8, 0.66]]])) });
  check(iso);
  assert.ok(Math.abs(applyModel(iso, { ...q, side: 1, p: 0.5 }) - 0.58) < 1e-4);
  // Un modelo guardado antes (sin sym) se sigue leyendo como se entrenó: a se suma a los dos lados.
  const legacy = used('soccer', { markets: { ml: { a: 0.3, b: 1 } } });
  assert.ok(sum(legacy, 'ml', 0.52) > 1.1);
});

test('fitSport: valida por partido en varios tramos y solo activa con el límite inferior de la ganancia sobre 0', async () => {
  const { rollingCheck } = await import('../lib/learn.mjs');
  const data = games(400, { seed: 3 });
  const v = rollingCheck(data, { igual: () => (r) => r.pRaw, peor: () => (r) => sig(2 * logit(r.pRaw)) }, { now: NOW });
  assert.equal(v.folds, LEARN.folds);
  assert.ok(v.games < v.nTest && v.nTest <= v.games * 4, `${v.games} partidos, ${v.nTest} filas`);
  assert.deepEqual([v.by.igual.gain, v.by.igual.lo], [0, 0]);
  assert.ok(v.by.peor.gain < 0 && v.by.peor.lo < v.by.peor.gain);
  assert.ok(v.loDiff('igual', 'peor') > 0);
  assert.equal(rollingCheck(data.slice(0, 60), { igual: () => (r) => r.pRaw }, { now: NOW }), null);
  // Sin gameId, el partido es liga + hora de inicio.
  const noId = rollingCheck(data.map(({ gameId, ...r }) => r), { igual: () => (r) => r.pRaw }, { now: NOW });
  assert.equal(noId.games, v.games);
  // Mismo registro, mismo veredicto (bootstrap con semilla fija).
  assert.deepEqual(fitSport(data, { now: NOW }), fitSport(data, { now: NOW }));
});

test('fitSport: con el modelo base bien calibrado casi nunca se activa (antes, en 4 de cada 10 registros)', () => {
  const RUNS = 40;
  let on = 0;
  for (let i = 1; i <= RUNS; i++) if (fitSport(games(250, { seed: i * 7919 }), { now: NOW }).status === 'en_uso') on++;
  assert.ok(on / RUNS < 0.1, `activación falsa: ${on} de ${RUNS}`);
});

test('picks con línea: fitLineSport aprende cuánto pesa el modelo solo junto al mercado; apagado no cambia nada', async () => {
  const { fitLineSport, applyLine, lineInUse, LINE } = await import('../lib/learn.mjs');
  assert.equal(LINE.on, false);
  // La verdad mezcla 70 % mercado y 30 % modelo (en logit); lo publicado (pRaw) es el mercado.
  const r = rng(9);
  const data = games(1500, { seed: 31 }).map((d) => {
    const pModel = Math.round(sig(logit(d.pRaw) + 1.2 * (r() - 0.5)) * 1e4) / 1e4;
    return { ...d, x: { mkt: 1 }, pModel, won: r() < sig(0.7 * logit(d.pRaw) + 0.6 * logit(pModel)) };
  });
  const s = fitLineSport(data, { now: NOW });
  assert.equal(s.status, 'en_uso');
  assert.ok(s.gainLo > 0 && s.llModel < s.llBase);
  assert.ok(s.markets.ml.b2 > 0.3 && s.markets.ml.b1 < 0.95, JSON.stringify(s.markets.ml));
  // Si el modelo no aporta nada sobre el mercado, no se activa.
  const none = fitLineSport(games(1500, { seed: 32 }).map((d) => ({ ...d, pModel: Math.round((0.3 + 0.4 * r()) * 1e4) / 1e4 })), { now: NOW });
  assert.equal(none.status, 'sin_mejora');
  assert.equal(fitLineSport(data.map(({ pModel, ...d }) => d), { now: NOW }).status, 'pocos_datos'); // sin la columna
  const model = learnModel({ soccer: [] }, { now: NOW, lines: { soccer: data } });
  assert.deepEqual(parseModel(JSON.parse(JSON.stringify(model))), model);
  const broken = parseModel({ ...model, lines: { soccer: { status: 'en_uso', markets: { ml: { s: 0, b1: 'x', b2: 0 } } } } });
  assert.ok(broken && !('lines' in broken));
  const q = { sport: 'soccer', league: 'l1', market: 'ml', p: 0.6, pModel: 0.75, x: { mkt: 1 } };
  assert.equal(lineInUse(model, 'soccer'), false);
  assert.equal(applyLine(model, { ...q, side: 0 }), 0.6); // apagado
  LINE.on = true;
  try {
    assert.equal(lineInUse(model, 'soccer'), true);
    const p0 = applyLine(model, { ...q, side: 0 }), p1 = applyLine(model, { ...q, side: 1, p: 0.4, pModel: 0.25 });
    assert.ok(p0 > 0.61 && p0 < 0.8, String(p0));
    assert.ok(Math.abs(p0 + p1 - 1) < 2.1e-4, `${p0} + ${p1}`);
    assert.equal(applyLine(model, { ...q, side: 0, pModel: undefined }), 0.6); // sin p del modelo solo, la publicada
    assert.equal(applyLine(model, { ...q, sport: 'tennis', side: 0 }), 0.6);
  } finally { LINE.on = false; }
});

test('la ficha: con la p bien puesta no llega a 20 aunque se mire cada noche; con una p que exagera, sí, y sin ella un ajuste no se prende', async () => {
  const { vigila, VIGIA } = await import('../lib/learn.mjs'), DIA = 86_400_000;
  const noches = (data) => { let st = null; for (let k = 40; k >= 0; k -= 4) { const now = NOW - k * DIA; st = vigila(st, data.filter((r) => Date.parse(r.gameStart) < now), 'soccer', { now }); } return st; };
  const bien = [51, 52, 53].map((seed) => noches(games(700, { seed })));
  assert.ok(bien.every((s) => s.tope < VIGIA.prende && s.juegos > 100), JSON.stringify(bien.map((s) => [s.tope, s.juegos])));
  const exagera = games(1500, { seed: 54, truth: (p) => sig(0.4 * logit(p)) }), ficha = noches(exagera);
  assert.ok(ficha.tope >= VIGIA.prende, String(ficha.tope));
  // La primera noche no se juzga nada, y repetir la misma noche no cuenta dos veces los partidos.
  const una = vigila(null, exagera, 'soccer', { now: NOW });
  assert.deepEqual([una.e, una.juegos], [1, 0]);
  assert.equal(vigila(ficha, exagera, 'soccer', { now: NOW }).juegos, ficha.juegos);
  assert.equal(vigila({ ...ficha, v: 99 }, exagera, 'soccer', { now: NOW }).juegos, 0); // otra versión del modelo: de cero
  const con = (vigia) => learnModel({ soccer: exagera }, { now: NOW, vigia }).sports.soccer;
  assert.equal(learnModel({ soccer: exagera }, { now: NOW }).sports.soccer.status, 'en_uso');
  assert.deepEqual([con({}).status, con({}).falta], ['sin_mejora', 'ficha']);
  assert.equal(con({ soccer: ficha }).status, 'en_uso');
  const m = learnModel({ soccer: exagera }, { now: NOW, vigia: { soccer: ficha } });
  assert.deepEqual(parseModel(JSON.parse(JSON.stringify(m))), m); // el estado viaja con el modelo
});

test('juez cierre: el mismo cambio se mide con mucho menos error que contra el marcador, y frena lo que se aleja del cierre', async () => {
  const { rollingCheck } = await import('../lib/learn.mjs');
  const r = rng(61), data = games(1500, { seed: 60, truth: (p) => sig(0.4 * logit(p)) }), cierre = (f) => data.map((d) => ({ ...d, pCierre: sig(f(logit(d.pRaw)) + 0.2 * (r() - 0.5)) }));
  const sale = { x: () => (d) => sig(0.4 * logit(d.pRaw)) }, buenos = cierre((z) => 0.4 * z);
  const a = rollingCheck(buenos, sale, { now: NOW }).by.x, b = rollingCheck(buenos, sale, { now: NOW, juez: 'cierre' }).by.x;
  assert.ok(b.lo > 0 && (a.gain - a.lo) / (b.gain - b.lo) > 3, `${a.gain - a.lo} ${b.gain - b.lo}`);
  assert.equal(rollingCheck(data, sale, { now: NOW, juez: 'cierre' }), null); // sin cierres no hay juez
  const ok = fitSport(buenos, { now: NOW }), no = fitSport(cierre((z) => 1.4 * z), { now: NOW });
  assert.ok(ok.status === 'en_uso' && ok.cierreGain > 0, JSON.stringify(ok));
  assert.ok(no.status === 'sin_mejora' && no.gainLo > 0 && no.cierreGain < 0, JSON.stringify(no));
});

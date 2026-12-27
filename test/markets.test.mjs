// Mercados por deporte desde el modelo de expected(): sumas, identidades entre mercados y casos límite. getMarkets con
// ESPN simulado (sin red).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { marketsFor, getMarkets, dropWta125, picksOf } from '../lib/markets.mjs';
import { scoreGrid, normalOver, halfLine, MAX_P, publishable, marginOf } from '../lib/pricing.mjs';
import { matchDist, matchDistFrom, setGames, getHistory, getEloHistory, eloFrom, nuevoElo, matchProb, finished, uniqueById } from '../lib/tennis.mjs';
import { calibrate, mergedHistory, challengerForAtp } from '../lib/challenger.mjs';
import { getSeasonResults, sources } from '../lib/espn.mjs';
import { ratingsFromResults, expected } from '../lib/ratings.mjs';
import { tuneSoccer } from '../lib/soccer-tune.mjs';
import { versionOf } from '../lib/learn.mjs';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const sumP = (m) => m.selections.reduce((s, x) => s + x.p, 0);
const pick = (ms, key, line) => ms.find((m) => m.key === key && (line === undefined || m.selections[0].line === line));
const sel = (m, name) => m.selections.find((s) => s.name === name);

const SOCCER = { kind: 'poisson', lh: 1.4, la: 1.1 };
const NBA = { kind: 'normal', mu: 5.2, sigma: 12, total: 226.3, sigmaT: 13.2 };
const BO3 = { kind: 'tennis', dist: matchDist(0.67, 0.62, 3) };
const BO5 = { kind: 'tennis', dist: matchDist(0.67, 0.62, 5, { slam: true }) };
const CASES = [['soccer', SOCCER], ['basketball', NBA], ['tennis', BO3], ['tennis', BO5]];

test('markets: 1x2 suma 1', () => {
  close(sumP(pick(marketsFor('soccer', SOCCER), '1x2')), 1);
});

test('markets: cada mercado suma 1 (doble oportunidad suma 2: cada selección cubre dos resultados)', () => {
  for (const [sport, model] of CASES) {
    for (const m of marketsFor(sport, model)) close(sumP(m), m.key === 'dc' ? 2 : 1);
  }
});

test('markets: cada selección trae p, fair y oddsy, con oddsy < fair', () => {
  for (const [sport, model] of CASES) {
    for (const m of marketsFor(sport, model)) {
      assert.ok(m.key && m.label && m.selections.length >= 2, `${sport} ${m.key}`);
      for (const s of m.selections) {
        assert.ok(s.name && s.p >= 0 && s.p <= 1, `${sport} ${m.key} ${s.name}`);
        assert.ok(s.oddsy < s.fair, `${sport} ${m.key} ${s.name}: ${s.oddsy} ≥ ${s.fair}`);
      }
    }
  }
});

test('markets: fútbol trae todos los mercados y líneas del brief', () => {
  const ms = marketsFor('soccer', SOCCER);
  assert.deepEqual([...new Set(ms.map((m) => m.key))], ['1x2', 'dc', 'dnb', 'ou', 'ou_home', 'ou_away', 'btts', 'wtn_home', 'wtn_away', 'ah', 'aou', 'cs']);
  assert.deepEqual(ms.filter((m) => m.key === 'ou').map((m) => m.selections[0].line), [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
  assert.deepEqual(ms.filter((m) => m.key === 'ah').map((m) => m.selections[0].line), [-1, -0.75, -0.5, -0.25, 0.25, 0.5, 0.75, 1]); // líneas de Betano.co
});

test('markets: gana sin que le marquen, quién marca primero y primer tiempo salen de los mismos goles', () => {
  const ms = marketsFor('soccer', { ...SOCCER, t1: 0.45 }), p = (k, n, l) => sel(ms.find((m) => m.key === k && (l == null || m.selections[0].line === l)), n).p;
  const cs = scoreGrid(SOCCER.lh, SOCCER.la, { rho: SOCCER.rho });
  assert.ok(Math.abs(p('wtn_home', 'Sí') - cs.slice(1).reduce((s, r) => s + r[0], 0)) < 1e-3);
  assert.ok(p('wtn_home', 'Sí') < p('1x2', 'Local') && p('wtn_away', 'Sí') < p('1x2', 'Visitante'));
  assert.ok(Math.abs(p('ou_t1', 'Más', 0.5) - (1 - Math.exp(-0.45 * (SOCCER.lh + SOCCER.la)))) < 1e-3);
  assert.ok(p('ou_t1', 'Más', 1.5) < p('ou_t1', 'Más', 0.5) && p('ou_t1', 'Más', 0.5) < p('ou', 'Más', 0.5));
  assert.ok(!ms.some((m) => m.key === 'first_goal')); // sin la línea de la casa no se cumple: no se publica
  assert.ok(!marketsFor('soccer', SOCCER).some((m) => m.key === 'ou_t1')); // torneo sin la parte medida
  const uno = pick(marketsFor('soccer', { ...SOCCER, p1x2: [0.5, 0.27, 0.23] }), 'first_goal').selections;
  assert.deepEqual(uno.map((s) => s.name), ['Local', 'Ninguno', 'Visitante']);
  assert.ok(Math.abs(uno.reduce((s, x) => s + x.p, 0) - 1) < 1e-3 && Math.abs(uno[0].p / uno[2].p - SOCCER.lh / SOCCER.la) < 0.02);
});

test('picksOf: los goles de un equipo son jugada solo con la línea de la casa, y en su línea más pareja', () => {
  const ms = marketsFor('soccer', { kind: 'poisson', lh: 1.9, la: 0.8, p1x2: [0.62, 0.23, 0.15] }), de = (x) => picksOf('soccer', ms, { x }).filter((p) => /^ou_(home|away)$/.test(p.market));
  assert.deepEqual(de({}), []);
  const con = de({ mkt: 1 });
  assert.ok(con.length && con.every((p) => p.p >= 0.55 && p.p < 0.8), JSON.stringify(con));
  assert.equal(new Set(con.map((p) => p.market)).size, con.length);
});

test('markets: btts.Sí con lh = la = 0 es 0 y nada sale NaN', () => {
  const ms = marketsFor('soccer', { kind: 'poisson', lh: 0, la: 0 });
  assert.equal(sel(pick(ms, 'btts'), 'Sí').p, 0);
  for (const m of ms) for (const s of m.selections) assert.ok(Number.isFinite(s.p) && Number.isFinite(s.fair) && Number.isFinite(s.oddsy), `${m.key} ${s.name}`);
  assert.equal(sel(pick(ms, 'dnb'), 'Local').p, 0.5); // sin goles no hay ganador: reparto parejo
});

test('markets: identidades entre mercados de fútbol', () => {
  const ms = marketsFor('soccer', SOCCER);
  const x = pick(ms, '1x2');
  const [H, D, A] = ['Local', 'Empate', 'Visitante'].map((n) => sel(x, n).p);
  close(sel(pick(ms, 'ah', -0.5), 'Local').p, H); // −0.5 = ganar
  close(sel(pick(ms, 'ah', 0.5), 'Local').p, H + D); // +0.5 = no perder
  close(sel(pick(ms, 'dc'), 'Local o empate').p, H + D);
  close(sel(pick(ms, 'dnb'), 'Local').p, H / (H + A));
  assert.equal(sel(pick(ms, 'ah', -1), 'Visitante').line, 1);
  const g1 = scoreGrid(SOCCER.lh, SOCCER.la), by = (f) => g1.reduce((s, row, i) => s + row.reduce((t, v, j) => (f(i - j) ? t + v : t), 0), 0);
  close(sel(pick(ms, 'ah', -1), 'Local').p, by((d) => d > 1) / (1 - by((d) => d === 1))); // ganar por 1 devuelve
  // −0.25 = media a 0 (empate devuelve) y media a −0.5: p = (H + H) / 2 / (1 − D / 2)
  close(sel(pick(ms, 'ah', -0.25), 'Local').p, H / (1 - D / 2));
  close(sel(pick(ms, 'aou', 2.25), 'Más').p, sel(pick(ms, 'ou', 2.5), 'Más').p / (1 - (g1[0][2] + g1[1][1] + g1[2][0]) / 2)); // media a 2 (2 goles devuelve) y media a 2.5
  close(sel(pick(ms, 'ou_home', 0.5), 'Menos').p, g1[0].reduce((s, v) => s + v, 0));
  const g = scoreGrid(SOCCER.lh, SOCCER.la);
  close(sel(pick(ms, 'ou', 2.5), 'Menos').p, g[0][0] + g[0][1] + g[1][0] + g[1][1] + g[0][2] + g[2][0]);
  close(sel(pick(ms, 'btts'), 'No').p, g.reduce((s, row, i) => s + row.reduce((t, v, j) => (i && j ? t : t + v), 0), 0));
});

test('markets: marcador exacto = los 10 más probables en orden, más "Otro"', () => {
  const cs = pick(marketsFor('soccer', SOCCER), 'cs');
  assert.equal(cs.selections.length, 11);
  assert.equal(cs.selections.at(-1).name, 'Otro');
  const top = cs.selections.slice(0, 10).map((s) => s.p);
  assert.deepEqual(top, [...top].sort((a, b) => b - a));
  const g = scoreGrid(SOCCER.lh, SOCCER.la);
  assert.equal(cs.selections[0].name, '1-1');
  close(cs.selections[0].p, g[1][1]);
  close(top.at(-1), g.flat().sort((a, b) => b - a)[9]);
});

test('markets: normal con mu = 0 y línea 0 da ml 0.5', () => {
  const ml = pick(marketsFor('basketball', { ...NBA, mu: 0 }), 'ml');
  close(sel(ml, 'Local').p, 0.5);
  close(sel(ml, 'Visitante').p, 0.5);
});

test('markets: spread en halfLine(-mu) para el local y total en halfLine(total)', () => {
  const ms = marketsFor('basketball', NBA);
  assert.deepEqual([...new Set(ms.map((m) => m.key))], ['ml', 'spread', 'ou']);
  const sp = pick(ms, 'spread');
  assert.equal(sel(sp, 'Local').line, -5.5);
  assert.equal(sel(sp, 'Visitante').line, 5.5);
  const tie = 1 - normalOver(5.2, 12, 0) - normalOver(-5.2, 12, 0); // margen 0 excluido, como en el ganador
  close(sel(sp, 'Local').p, normalOver(5.2, 12, 5.5) / (1 - tie));
  const ou = pick(ms, 'ou');
  assert.equal(ou.selections[0].line, 226.5);
  close(sel(ou, 'Más').p, normalOver(226.3, 13.2, 226.5));
  // ml sin push: empate excluido y renormalizado.
  const [over, under] = [normalOver(5.2, 12, 0), normalOver(-5.2, 12, 0)];
  close(sel(pick(ms, 'ml'), 'Local').p, over / (over + under));
});

test('markets: deporte o modelo desconocido es un error', () => {
  assert.throws(() => marketsFor('curling', SOCCER), TypeError);
  assert.throws(() => marketsFor('soccer', NBA), TypeError);
  assert.throws(() => marketsFor('basketball', SOCCER), TypeError);
});

test('markets: tenis trae ml, sets, totales, hándicap de games, gana un set y primer set', () => {
  const ms = marketsFor('tennis', BO3);
  assert.deepEqual(ms.map((m) => m.key), ['ml', 'sets', 'ou_sets', 'ou_games', 'games_hcp', 'win_set', 'win_set', 'first_set']);
  const d = BO3.dist;
  close(sel(pick(ms, 'ml'), 'A').p, d.pA);
  assert.deepEqual(pick(ms, 'sets').selections.map((s) => [s.name, s.p]), Object.entries(d.sets));
  const ous = pick(ms, 'ou_sets');
  assert.equal(ous.selections[0].line, 2.5);
  close(sel(ous, 'Más').p, d.sets['2-1'] + d.sets['1-2']);
  const [a, b] = ms.filter((m) => m.key === 'win_set');
  close(sel(a, 'Sí').p, 1 - d.sets['0-2']);
  close(sel(b, 'Sí').p, 1 - d.sets['2-0']);
  close(sel(pick(ms, 'first_set'), 'A').p, d.firstSet);
});

test('markets: con set1, total de games del 1er set en 8.5, 9.5, 10.5 y 12.5; mejores apuestas solo la línea más pareja', async () => {
  const { picksOf } = await import('../lib/markets.mjs');
  const set1 = setGames(0.66, 0.62);
  const ms = marketsFor('tennis', { ...BO3, dist: { ...BO3.dist, set1 } });
  const s1 = ms.filter((m) => m.key === 'ou_set1');
  assert.deepEqual(s1.map((m) => m.selections[0].line), [8.5, 9.5, 10.5, 12.5]);
  close(sel(s1[3], 'Más').p, set1[13]); // más de 12.5 = tiebreak
  close(sel(s1[1], 'Menos').p, set1.slice(0, 10).reduce((s, p) => s + p, 0));
  for (let i = 1; i < s1.length; i++) assert.ok(sel(s1[i], 'Más').p < sel(s1[i - 1], 'Más').p);
  const even = s1.reduce((a, b) => (Math.abs(b.selections[0].p - 0.5) < Math.abs(a.selections[0].p - 0.5) ? b : a));
  const ps = picksOf('tennis', ms).filter((x) => x.market === 'ou_set1');
  assert.equal(ps.length, 1);
  assert.equal(ps[0].label, even.label);
  assert.ok(!marketsFor('tennis', BO3).some((m) => m.key === 'ou_set1')); // sin set1 (sets cortos) no hay mercado
});

test('markets: tenis a 5 sets ofrece totales de sets 3.5 y 4.5', () => {
  const ms = marketsFor('tennis', BO5);
  const d = BO5.dist;
  assert.deepEqual(ms.filter((m) => m.key === 'ou_sets').map((m) => m.selections[0].line), [3.5, 4.5]);
  close(sel(pick(ms, 'ou_sets', 4.5), 'Más').p, d.sets['3-2'] + d.sets['2-3']);
  close(sel(pick(ms, 'ou_sets', 3.5), 'Menos').p, d.sets['3-0'] + d.sets['0-3']);
});

test('mejores apuestas: a 5 sets, un solo total de sets (la línea más pareja)', async () => {
  const { picksOf } = await import('../lib/markets.mjs');
  const ms = marketsFor('tennis', BO5);
  const ps = picksOf('tennis', ms).filter((x) => x.market === 'ou_sets');
  assert.equal(ps.length, 1);
  const even = ms.filter((m) => m.key === 'ou_sets').reduce((a, b) => (Math.abs(b.selections[0].p - 0.5) < Math.abs(a.selections[0].p - 0.5) ? b : a));
  assert.equal(ps[0].label, even.label);
});

test('markets: total de games en la línea más pareja (mediana) y hándicap en halfLine(−margen medio)', () => {
  const ms = marketsFor('tennis', BO3);
  const d = BO3.dist;
  const over = (l) => d.games.reduce((s, p, k) => (k > l ? s + p : s), 0);
  const ou = pick(ms, 'ou_games');
  const line = ou.selections[0].line;
  for (let k = 0; k < d.games.length; k++) assert.ok(Math.abs(over(line) - 0.5) <= Math.abs(over(k + 0.5) - 0.5) + 1e-9, `${k + 0.5} es más pareja que ${line}`);
  close(sel(ou, 'Más').p, over(line));
  const D = Object.entries(d.margin).map(([k, p]) => [Number(k), p]);
  const l = halfLine(-D.reduce((s, [k, p]) => s + k * p, 0));
  const hcp = pick(ms, 'games_hcp');
  assert.ok(l < 0, 'A es favorito: da games');
  assert.equal(sel(hcp, 'A').line, l);
  assert.equal(sel(hcp, 'B').line, -l);
  close(sel(hcp, 'A').p, D.reduce((s, [k, p]) => (k + l > 0 ? s + p : s), 0));
  // lineBy 'mean': lo de antes, la media línea bajo la media (las ligas de LINE_BY_LEAGUE).
  const mean = d.games.reduce((s, p, k) => s + p * k, 0);
  assert.equal(pick(marketsFor('tennis', BO3, { lineBy: { games: 'mean' } }), 'ou_games').selections[0].line, halfLine(mean));
});

test('markets: partido parejo, total propio en 22.5 con los dos lados cerca del 50 %; con la media era «Menos» por construcción', async () => {
  const { picksOf } = await import('../lib/markets.mjs');
  const even = { kind: 'tennis', dist: matchDistFrom(0.5, 3) };
  const ou = pick(marketsFor('tennis', even), 'ou_games');
  assert.equal(ou.selections[0].line, 22.5);
  for (const s of ou.selections) assert.ok(Math.abs(s.p - 0.5) < 0.05, `${s.name} ${s.p}`);
  const old = pick(marketsFor('tennis', even, { lineBy: { games: 'mean' } }), 'ou_games');
  assert.equal(old.selections[0].line, 23.5);
  assert.ok(sel(old, 'Más').p < 0.45);
  // Existe el pick «Más»: en alguna p del favorito el lado más probable de la línea propia es el de arriba.
  const sides = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85].map((p) => picksOf('tennis', marketsFor('tennis', { kind: 'tennis', dist: matchDistFrom(p, 3) }), { min: 0 }).find((k) => k.market === 'ou_games').name);
  assert.ok(sides.includes('Más'), sides.join(' '));
  assert.ok(sides.includes('Menos'), sides.join(' '));
});

test('markets: con la escalera de Betano se puntúan todas las líneas y salen las 3 más parejas, en orden; el hándicap por mediana es opcional', () => {
  const d = BO3.dist, ladder = Array.from({ length: 18 }, (_, i) => 15.5 + i);
  const over = (l) => d.games.reduce((s, p, k) => (k > l ? s + p : s), 0);
  const ou = marketsFor('tennis', BO3, { games: ladder }).filter((m) => m.key === 'ou_games');
  const lines = ou.map((m) => m.selections[0].line);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines, [...lines].sort((a, b) => a - b));
  const worst = Math.max(...lines.map((l) => Math.abs(over(l) - 0.5)));
  for (const l of ladder) if (!lines.includes(l)) assert.ok(Math.abs(over(l) - 0.5) >= worst - 1e-9, `${l} quedó fuera siendo más pareja`);
  assert.ok(lines.includes(ladder.reduce((x, y) => (Math.abs(over(y) - 0.5) < Math.abs(over(x) - 0.5) ? y : x))));
  // Con la escalera corrida hacia abajo el lado más probable es «Más»: ya no hay un lado fijo.
  assert.ok(marketsFor('tennis', BO3, { games: [19.5, 20.5, 21.5, 22.5] }).filter((m) => m.key === 'ou_games').every((m) => sel(m, 'Más').p > 0.5));
  // Hándicap por mediana (apagado por defecto): la línea que deja a A más cerca del 50 %.
  const D = Object.entries(d.margin).map(([k, p]) => [Number(k), p]);
  const cover = (l) => D.reduce((s, [k, p]) => (k + l > 0 ? s + p : s), 0);
  const med = pick(marketsFor('tennis', BO3, { lineBy: { hcp: 'median' } }), 'games_hcp');
  const lm = sel(med, 'A').line;
  for (const [k] of D) for (const x of [-k - 0.5, -k + 0.5]) assert.ok(Math.abs(cover(lm) - 0.5) <= Math.abs(cover(x) - 0.5) + 1e-9);
  assert.ok(Math.abs(sel(med, 'A').p - 0.5) <= Math.abs(sel(pick(marketsFor('tennis', BO3), 'games_hcp'), 'A').p - 0.5) + 1e-9);
});

test('markets: pendiente del hándicap de games (HCP_SLOPE): estira la p de cubrir sin cambiar la línea ni el lado; 1 o ausente no toca nada', async () => {
  const { HCP_SLOPE, LINE_BY, LINE_BY_LEAGUE } = await import('../lib/markets.mjs');
  const base = pick(marketsFor('tennis', BO3), 'games_hcp'), up = pick(marketsFor('tennis', BO3, { hcpSlope: 1.24 }), 'games_hcp');
  assert.equal(up.label, base.label);
  const [p, q] = [sel(base, 'A').p, sel(up, 'A').p];
  close(Math.log(q / (1 - q)), 1.24 * Math.log(p / (1 - p)));
  close(sumP(up), 1);
  assert.deepEqual(pick(marketsFor('tennis', BO3, { hcpSlope: 1 }), 'games_hcp'), base);
  assert.deepEqual(pick(marketsFor('tennis', BO3, { hcpSlope: undefined, lineBy: undefined }), 'games_hcp'), base);
  // Lo adoptado: ninguna liga con pendiente ni con la línea en la media; el total, por la mediana en las cuatro.
  assert.deepEqual(HCP_SLOPE, {}); // la de la WTA (1.24) se apagó con el centro del saque por liga
  assert.deepEqual(LINE_BY, { games: 'median', hcp: 'mean' });
  assert.deepEqual(Object.keys(LINE_BY_LEAGUE), []); // con el centro por liga, las cuatro van por la mediana
});

test('markets: tenis exige un modelo de tenis', () => {
  assert.throws(() => marketsFor('tennis', SOCCER), TypeError);
  assert.throws(() => marketsFor('soccer', BO3), TypeError);
});

test('mejores apuestas: una por mercado, escalera del resultado y solo la línea principal de goles', async () => {
  const { picksOf, minOdds } = await import('../lib/markets.mjs');
  assert.equal(minOdds(0.5), 2.1);
  assert.equal(minOdds(0.8), 1.32); // 1.3125 redondeado hacia arriba: nunca por debajo de la justa + 5%
  assert.equal(minOdds(0.7), 1.5); // 105/0.7 = 150.0000…02 en coma flotante: no debe subir a 1.51
  // Favorito claro: sin empate (1.08) y doble oportunidad (1.05) pagan menos de MIN_ODDS y no salen; el 1X2 (1.34) sí.
  const fav = picksOf('soccer', marketsFor('soccer', { kind: 'poisson', lh: 2.2, la: 0.7 })).map((p) => p.market);
  assert.ok(fav.includes('1x2') && !fav.includes('dnb') && !fav.includes('dc'), String(fav));
  const ps = picksOf('soccer', marketsFor('soccer', { kind: 'poisson', lh: 1.85, la: 1.25 }));
  const keys = ps.map((p) => p.market);
  assert.equal(new Set(keys).size, keys.length);
  for (const k of ['1x2', 'dnb', 'dc']) assert.ok(keys.includes(k), k);
  assert.ok(!keys.includes('ou_home') && !keys.includes('cs') && !keys.includes('ah'));
  assert.equal(keys.filter((k) => k === 'ou').length, 1);
  const p = (k) => ps.find((x) => x.market === k).p;
  assert.ok(p('dc') > p('dnb') && p('dnb') > p('1x2')); // blindar sube la probabilidad
  for (let i = 0; i < ps.length; i++) {
    assert.ok(ps[i].p >= 0.5 && ps[i].minOdds >= 1.05 / ps[i].p - 1e-9);
    if (i) assert.ok(ps[i - 1].p >= ps[i].p);
  }
});

test('mercados publicados: nada por encima de MAX_P (con dos lados cae el mercado; con más, solo la selección)', () => {
  for (const model of [{ kind: 'poisson', lh: 1.6, la: 0.8 }, { kind: 'poisson', lh: 2.6, la: 0.4 }]) {
    const all = marketsFor('soccer', model);
    const ms = publishable(all);
    assert.ok(all.some((m) => m.selections.some((s) => s.p > MAX_P)), 'el caso tiene selecciones que topan en 1.01');
    for (const m of ms) {
      assert.ok(m.selections.length >= 2, m.label);
      for (const s of m.selections) assert.ok(s.p <= MAX_P && s.p * s.oddsy < 1, `${m.label} ${s.name} ${s.p}`);
      // Cada mercado lleva su margen (la doble oportunidad no suma 1); truncar a centésimos solo lo sube un poco.
      const over = m.selections.reduce((t, s) => t + 1 / s.oddsy, 0) - 1;
      if (m.key !== 'dc') assert.ok(over >= marginOf(m.key) - 1e-9 && over < marginOf(m.key) + 0.03, `${m.label}: ${over}`);
      const full = all.find((x) => x.label === m.label);
      if (full.selections.length === 2) assert.equal(m.selections.length, 2, m.label);
    }
    assert.ok(!ms.some((m) => m.label === 'Goles visitante 3.5')); // Menos 3.5 al 99%: cuota 1.01 sin margen
  }
  const ms = publishable(marketsFor('soccer', { kind: 'poisson', lh: 2.6, la: 0.4 }));
  assert.deepEqual(pick(ms, 'dc').selections.map((s) => s.name), ['Local o visitante', 'Empate o visitante']); // Local o empate al 97%
  assert.ok(!pick(ms, 'dnb') && pick(ms, '1x2').selections.length === 3);
  // Un 1X2 suma 1: sin la Local al 98% quedaría incompleto, así que cae entero (la doble oportunidad no suma 1 y se filtra).
  assert.ok(!pick(publishable(marketsFor('soccer', { kind: 'poisson', lh: 4.5, la: 0.2 })), '1x2'));
});

// ---------- getMarkets con ESPN simulado ----------
const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
async function withEspn(route, fn) {
  const real = globalThis.fetch;
  sources.clear(); // los 403 de otra prueba no dejan a ESPN en pausa para esta
  globalThis.fetch = async (url) => {
    const body = await route(new URL(url));
    return typeof body === 'number' ? new Response('{}', { status: body }) : new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
  };
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}
const ev = (id, date, homeId, awayId, hs, as, state = 'post') => ({
  id, date, seasonType: { type: 2 },
  competitions: [{ id, date, neutralSite: false, status: { period: 2, type: { state, completed: state === 'post' } },
    competitors: [{ homeAway: 'home', id: homeId, team: { id: homeId }, score: { value: hs } }, { homeAway: 'away', id: awayId, team: { id: awayId }, score: { value: as } }] }],
});
// Ruta de una liga simulada: lista de equipos, calendario de cada equipo con sus partidos y scoreboard/summary.
const leagueRoute = (espn, events, board) => (u) => {
  const path = u.pathname.replace(/^\/apis\/site\/v2\/sports\/[a-z]+\//, '');
  if (path === `${espn}/teams`) return { sports: [{ leagues: [{ teams: [...new Set(events.flatMap((e) => e.competitions[0].competitors.map((c) => c.id)))].map((id) => ({ team: { id } })) }] }] };
  const team = new RegExp(`^${espn}/teams/(\\d+)/schedule$`).exec(path)?.[1];
  if (team) return { events: events.filter((e) => e.competitions[0].competitors.some((c) => c.id === team)) };
  if (path === `${espn}/scoreboard`) return { events: board };
  if (path === `${espn}/summary`) {
    const e = board.find((x) => x.id === u.searchParams.get('event'));
    return e && { header: { id: e.id, competitions: [{ ...e.competitions[0], status: { type: e.competitions[0].status.type } }] } };
  }
  return null;
};

test('mercados: un partido terminado se cotiza con los ratings de antes de jugarlo (lista y detalle)', async () => {
  const day = (d) => new Date(Date.UTC(2026, 0, 3 + 7 * d, 19)).toISOString();
  const ids = ['1', '2', '3', '4'];
  const events = [];
  let k = 0;
  for (const h of ids) for (const a of ids) if (h !== a) events.push(ev(`r${k}`, day(k++), h, a, h === '2' ? 2 : 1, a === '2' ? 2 : 1));
  const g = ev('g', '2026-04-11T19:00:00.000Z', '1', '2', 5, 1); // terminado 5-1, como LaLiga 748515
  await withEspn(leagueRoute('esp.1', [...events, g], [g]), async () => {
    const results = await getSeasonResults('laliga');
    assert.ok(results.some((r) => r.id === 'g'));
    const p = (opts) => sel(pick(marketsFor('soccer', tuneSoccer(expected('soccer', ratingsFromResults(results, { sport: 'soccer', ...opts }), '1', '2'), 'laliga')), '1x2'), 'Local').p; // sin línea, con el total encogido
    const list = await getMarkets('laliga', { date: '20260411' });
    assert.deepEqual(list.data[0].x, { few: 0.4, abs: 0 }); // 6 partidos sin parón antes del corte: 1 − 6/10
    const local = sel(pick(list.data[0].markets, '1x2'), 'Local').p;
    close(local, p({ asOf: Date.parse(g.date) }), 1e-4);
    assert.ok(p({}) - local > 0.01, 'sin su propio 5-1');
    const one = await getMarkets('laliga', { game: 'g' });
    assert.equal(sel(pick(one.data.markets, '1x2'), 'Local').p, local);
    for (const m of one.data.markets) for (const s of m.selections) assert.ok(s.p <= MAX_P, `${m.label} ${s.name}`);
    const cs = pick(one.data.markets, 'cs'); // Betano solo lista marcadores: "Otro" no se publica
    assert.ok(cs.selections.length >= 2 && cs.selections.every((s) => /^\d+-\d+$/.test(s.name)));
  });
});

test('mercados: un partido de tenis terminado se cotiza con el Elo de antes de jugarlo', () => withEspn(
  (u) => (/\/rankings$/.test(u.pathname) ? fx('atp-rankings.json') : /\/scoreboard$/.test(u.pathname) ? fx('atp-month.json') : null),
  async () => {
    const { data } = await getMarkets('atp', { game: '182677', date: '20260913' });
    // el Elo ATP usa la historia larga (data/atp-elo.json), la de 24 meses y el Challenger (como lib/markets.mjs)
    const history = finished(uniqueById(mergedHistory(await getEloHistory(), await challengerForAtp())));
    const m = history.find((x) => x.id === '182677');
    const p = (o = {}) => matchProb(eloFrom(history, { ...o, elo: nuevoElo('atp') }), m.a.id, m.b.id, m.surface, Date.parse(m.date));
    const ml = sel(pick(data.markets, 'ml'), 'A. Zverev').p; // la de matchDistFrom: reproduce p a 1e-4
    const { slope } = JSON.parse(readFileSync(new URL('../docs/accuracy.json', import.meta.url), 'utf8')).atp; // la pendiente de la ATP (scripts/backtest.mjs)
    assert.ok(slope >= 0.4 && slope <= 1.4, `pendiente de la ATP: ${slope}`); // móvil (lib/tennis-slope.mjs): puede quedar en 1
    close(ml, calibrate(p({ asOf: Date.parse(m.date) }), slope), 1e-4);
    assert.ok(p() - ml > 0.005); // con la final ganada, Zverev subía
    assert.deepEqual(data.x, { few: 0, abs: 0 }); // los dos con más de 20 partidos en la historia Elo
  },
));

test('mercados: los ratings se piden en paralelo con los partidos', async () => {
  let board = 0, other = 0, overlap = false;
  const route = leagueRoute('uefa.champions', [ev('a', '2026-03-01T19:00:00.000Z', '7', '8', 1, 0)], [ev('b', '2026-11-01T19:00:00.000Z', '7', '8', 0, 0, 'pre')]);
  await withEspn(async (u) => {
    const isBoard = u.pathname.endsWith('/scoreboard');
    isBoard ? board++ : other++;
    overlap ||= board > 0 && other > 0;
    await new Promise((r) => setTimeout(r, 5));
    isBoard ? board-- : other--;
    return route(u);
  }, async () => {
    const { data } = await getMarkets('ucl', { date: '20261101' });
    assert.equal(data.length, 1);
  });
  assert.ok(overlap);
});

test('mercados: si ESPN corta los calendarios, el error se recuerda 60 s antes de volver a pedirlos', async () => {
  let schedules = 0;
  const ok = leagueRoute('eng.1', [ev('a', '2026-03-01T19:00:00.000Z', '7', '8', 1, 0)], [ev('b', '2026-11-01T19:00:00.000Z', '7', '8', 0, 0, 'pre')]);
  const realNow = Date.now;
  await withEspn((u) => (u.pathname.endsWith('/schedule') ? (schedules++, 403) : ok(u)), async () => {
    await assert.rejects(getMarkets('epl', { date: '20261101' }), { status: 502 });
    const n = schedules;
    assert.ok(n > 0);
    await assert.rejects(getMarkets('epl', { date: '20261101' }), { status: 502 });
    assert.equal(schedules, n, 'dentro de los 60 s no se vuelve a pedir a ESPN');
    Date.now = () => realNow() + 61_000;
    try {
      await assert.rejects(getMarkets('epl', { date: '20261101' }), { status: 502 });
    } finally {
      Date.now = realNow;
    }
    assert.ok(schedules > n, 'pasados 60 s se reintenta');
  });
});

// ---------- mejores apuestas con lo aprendido (registro de picks) ----------
test('mejores apuestas: sin modelo, p = raw; con uno que encoge dc, la p y la cuota mínima salen de la ajustada', async () => {
  const { picksOf, minOdds } = await import('../lib/markets.mjs');
  const ms = marketsFor('soccer', { kind: 'poisson', lh: 1.85, la: 1.25 }); // parejo: la doble oportunidad paga 1.26
  for (const p of picksOf('soccer', ms)) assert.equal(p.p, p.raw);
  const model = { sports: { soccer: { status: 'en_uso', v: versionOf('soccer'), markets: { dc: { a: 0, b: 0.5, n: 100 } } } } };
  const dc = picksOf('soccer', ms, { model, league: 'laliga', x: {} }).find((p) => p.market === 'dc');
  assert.ok(dc.p < dc.raw - 0.05, `${dc.p} vs ${dc.raw}`);
  assert.equal(dc.minOdds, minOdds(dc.p));
  assert.equal(dc.fair, Math.round((1 / dc.p) * 100) / 100);
});

test('mejores apuestas: side es la posición en el mercado completo, aunque publishable quite una doble oportunidad', async () => {
  const { picksOf } = await import('../lib/markets.mjs');
  const { publishable } = await import('../lib/pricing.mjs');
  const ms = publishable(marketsFor('soccer', { kind: 'poisson', lh: 1.2, la: 0.15 })); // "Local o visitante" paga 1.34
  assert.ok(!pick(ms, 'dc').selections.some((s) => s.name === 'Local o empate')); // sobre MAX_P: fuera
  const dc = picksOf('soccer', ms).find((p) => p.market === 'dc');
  assert.equal(dc.name, 'Local o visitante');
  assert.equal(dc.side, 1);
  const away = picksOf('soccer', marketsFor('soccer', { kind: 'poisson', lh: 0.9, la: 1.9 })).find((p) => p.market === '1x2');
  assert.equal(away.name, 'Visitante');
  assert.equal(away.side, 2);
});

test('mejores apuestas: getPicks marca como pick del partido la de mayor probabilidad (≥ 50 %) y devuelve también los que el ajuste dejó bajo 50 %', async () => {
  const { getPicks, FEATURED_MIN } = await import('../lib/markets.mjs');
  assert.equal(FEATURED_MIN, 0.5);
  const day = (d) => new Date(Date.UTC(2026, 0, 3 + 7 * d, 19)).toISOString();
  const ids = ['1', '2', '3', '4'];
  const events = [];
  let k = 0;
  for (const h of ids) for (const a of ids) if (h !== a) events.push(ev(`r${k}`, day(k++), h, a, h === '1' ? 3 : 1, a === '1' ? 2 : 1));
  const g = ev('g', '2026-04-11T19:00:00.000Z', '1', '2', 0, 0, 'pre');
  const shift = (c) => ({ sports: { soccer: { status: 'en_uso', v: versionOf('soccer'), leagues: { libertadores: c } } } });
  // Liga propia: la caché de ratings (30 min) es por liga y otro test ya calculó la de LaLiga.
  await withEspn(leagueRoute('conmebol.libertadores', events, [g]), async () => {
    const plain = (await getPicks('libertadores', { date: '20260411' })).data[0];
    assert.deepEqual(plain.x, { few: 1, abs: 0, v: versionOf('soccer') }); // en pre, contra hoy: el último partido de la liga fue hace meses
    for (const c of [1, -0.45]) { // −0.45 deja el 1X2 en 51 % y el total en 49 %; con −1 ninguno queda sobre 50 % y el partido sale sin ★
      const { picks } = (await getPicks('libertadores', { date: '20260411', model: shift(c) })).data[0];
      assert.equal(Boolean(picks[0].featured), picks[0].p >= FEATURED_MIN, `c = ${c}: ${picks[0].p}`);
      assert.ok(picks[0].p >= FEATURED_MIN, 'el partido tiene pick del partido'); // un partido con apuestas visibles nunca queda sin ★
      assert.ok(picks.slice(1).every((p) => !p.featured));
      for (let i = 1; i < picks.length; i++) assert.ok(picks[i].p <= picks[i - 1].p);
      if (c < 0) assert.ok(picks.some((p) => p.p < 0.5 && p.raw >= 0.5));
    }
  });
});

test('básquet: con la línea en ±0.5 el hándicap es el mismo mercado que el ganador (sin empate en los dos)', () => {
  for (const mu of [0.3, -0.6, 0.45]) {
    const ms = marketsFor('basketball', { kind: 'normal', mu, sigma: 12, total: 220, sigmaT: 18 });
    const ml = ms.find((m) => m.key === 'ml').selections[0].p, sp = ms.find((m) => m.key === 'spread').selections[0];
    assert.equal(Math.abs(sp.line), 0.5);
    assert.ok(Math.abs(sp.p - ml) < 1e-12, `mu ${mu}: hándicap ${sp.p} contra ganador ${ml}`);
  }
});

test('mercados: un partido por jugar con la línea de la casa en el scoreboard se cotiza con ella (x.mkt), sin lo aprendido; terminado, sin ella', async () => {
  const { getPicks } = await import('../lib/markets.mjs');
  const day = (d) => new Date(Date.UTC(2026, 0, 3 + 7 * d, 19)).toISOString();
  const ids = ['1', '2', '3', '4'];
  const events = [];
  let k = 0;
  for (const h of ids) for (const a of ids) if (h !== a) events.push(ev(`r${k}`, day(k++), h, a, 1, 1)); // todos iguales: el modelo ve un partido parejo
  const odds = [{ provider: { name: 'DraftKings' }, moneyline: { home: { close: { odds: '-250' } }, draw: { close: { odds: '+350' } }, away: { close: { odds: '+700' } } },
    total: { over: { close: { line: 'o2.5', odds: '-120' } }, under: { close: { line: 'u2.5', odds: '+100' } } } }];
  const g = ev('g', '2026-04-11T19:00:00.000Z', '1', '2', 0, 0, 'pre');
  g.competitions[0].odds = odds;
  const done = ev('h', '2026-04-11T17:00:00.000Z', '3', '4', 2, 0);
  done.competitions[0].odds = odds;
  await withEspn(leagueRoute('col.1', events, [g, done]), async () => {
    const { data } = await getMarkets('colombia', { date: '20260411' });
    const [pre, post] = ['g', 'h'].map((id) => data.find((x) => x.gameId === id));
    assert.equal(pre.x.mkt, 1);
    const q = [-250, 350, 700].map((a) => 1 / (a > 0 ? 1 + a / 100 : 1 + 100 / -a));
    close(sel(pick(pre.markets, '1x2'), 'Local').p, q[0] / (q[0] + q[1] + q[2]), 0.01);
    assert.equal(post.x.mkt, undefined);
    assert.ok(sel(pick(post.markets, '1x2'), 'Local').p < 0.5, 'el terminado va con el modelo (parejo)');
    // Lo aprendido no toca al cotizado con la línea.
    const shift = { sports: { soccer: { status: 'en_uso', leagues: { colombia: 1 } } } };
    const [a, b] = await Promise.all([getPicks('colombia', { date: '20260411' }), getPicks('colombia', { date: '20260411', model: shift })]);
    assert.deepEqual(a.data.find((x) => x.gameId === 'g').picks, b.data.find((x) => x.gameId === 'g').picks);
  });
});

test('básquet: hándicap y total se cotizan en la media línea de la casa; la de Betano gana y una entera se ignora', async () => {
  const { bookLines } = await import('../lib/markets.mjs');
  const line = { spread: { line: -6.5, p: 0.5 }, total: { line: 221.5, p: 0.5 } };
  assert.deepEqual(bookLines(line), { spread: -6.5, total: 221.5 });
  assert.deepEqual(bookLines(line, { total: 219.5 }), { spread: -6.5, total: 219.5 });
  assert.deepEqual(bookLines({ spread: { line: -7, p: 0.5 } }), {});
  assert.deepEqual(bookLines(null), {});
  const ms = marketsFor('basketball', NBA, bookLines(line));
  assert.equal(pick(ms, 'spread').label, 'Hándicap local -6.5');
  assert.equal(pick(ms, 'ou').selections[0].line, 221.5);
});

test('WTA: un torneo que LiveScore trae como WTA 125 sale de la liga WTA aunque una fuente escriba el apellido primero', () => {
  const m = (tournament, a, b) => ({ tournament, a: { name: a }, b: { name: b } });
  const espn = [m('Open Angers', 'Aliona Falei', 'Zhang Shuai'), m('Open Angers', 'Clara Burel', 'Teodora Kostovic'), m('WTA Finals', 'Iga Swiatek', 'Coco Gauff')];
  const ls = [m('Angers, France', 'Aliona Falei', 'Shuai Zhang'), m('Angers, France', 'Clara Burel', 'Teodora Kostovic')];
  assert.deepEqual(dropWta125(espn, ls).map((x) => x.tournament), ['WTA Finals']);
  assert.equal(dropWta125(espn, []).length, 3); // LiveScore caído: se dejan todos
});

// ---------- revisión del tenis 2026-12-07 ----------
import { normName } from '../lib/tennis.mjs';
// Un partido del scoreboard de ESPN del día: a y b = [id, nombre]; sin sets = por jugar. Cada test usa otro día: el
// scoreboard del día queda en la caché de fetchJson.
const espnMatch = (id, name, a, b, sets = [], date = '2026-12-01T18:00Z') => ({ name, major: false, groupings: [{ grouping: { slug: 'mens-singles' }, competitions: [{
  id, date, status: { type: { name: sets.length ? 'STATUS_FINAL' : 'STATUS_SCHEDULED', state: sets.length ? 'post' : 'pre' } }, round: { displayName: 'Round 1' },
  competitors: [a, b].map(([pid, n], k) => ({ id: pid, order: k + 1, winner: sets.length > 0 && k === 0, athlete: { displayName: n }, linescores: sets.map((s) => ({ value: s[k] })) })) }] }] });
// ESPN simulado con ese día (scoreboard?dates=AAAAMMDD) y el mes del fixture para la historia.
const dayRoute = (events) => (u) => (/\/rankings$/.test(u.pathname) ? fx('atp-rankings.json') : /^\d{8}$/.test(u.searchParams.get('dates')) ? { events } : fx('atp-month.json'));

test('tenis: quien sube del Challenger cotiza su primer partido de ESPN con su rating de LiveScore', async () => {
  const history = finished(uniqueById(mergedHistory(await getEloHistory(), await challengerForAtp())));
  const elo = eloFrom(history, { elo: nuevoElo('atp') });
  // El jugador de LiveScore con mejor rating que ESPN nunca tuvo (ni con otro orden o guion): llega con un id de ESPN nuevo.
  const keys = (n) => [n, n.replace(/-/g, '')].map((x) => normName(x).split(' ').sort().join(' '));
  const inEspn = new Set(history.flatMap((m) => [m.a, m.b]).filter((p) => p.name && !p.id.startsWith('ls')).flatMap((p) => keys(p.name)));
  const [lsId, lsName] = [...new Map(history.flatMap((m) => [m.a, m.b]).filter((p) => p.id.startsWith('ls') && p.name).map((p) => [p.id, p.name]))]
    .filter(([id, n]) => elo.get(id)?.n >= 20 && !keys(n).some((k) => inEspn.has(k))).sort(([x], [y]) => elo.get(y).all - elo.get(x).all)[0];
  await withEspn(dayRoute([espnMatch('900001', 'Some ATP 250', ['990001', lsName], ['990002', 'Nuevo Jugador'])]), async () => {
    const { data } = await getMarkets('atp', { date: '20261201' });
    const { slope } = JSON.parse(readFileSync(new URL('../docs/accuracy.json', import.meta.url), 'utf8')).atp;
    const want = calibrate(matchProb(elo, lsId, '990002', data[0].game.surface, Date.parse(data[0].game.start)), slope);
    assert.ok(want > 0.6, `${lsName}: ${want}`);
    close(pick(data[0].markets, 'ml').selections[0].p, want, 1e-4);
  });
});

test('tenis: Next Gen (sets a 4) solo publica el ganador y cuenta bien los sets ganados', () => withEspn(dayRoute([
  espnMatch('900002', 'Next Gen ATP Finals', ['990003', 'Uno Ng'], ['990004', 'Dos Ng'], [], '2026-12-02T18:00Z'),
  espnMatch('900003', 'Next Gen ATP Finals', ['990003', 'Uno Ng'], ['990004', 'Dos Ng'], [[4, 2], [4, 1], [4, 3]], '2026-12-02T15:00Z')]), async () => {
  const by = Object.fromEntries((await getMarkets('atp', { date: '20261202' })).data.map((x) => [x.gameId, x]));
  assert.deepEqual(by['900002'].markets.map((m) => m.key), ['ml']); // sets a 4 y a 5 sets: el modelo solo sabe el ganador
  assert.deepEqual([by['900003'].game.home.score, by['900003'].game.away.score], [3, 0]);
}));

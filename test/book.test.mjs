// La línea de la casa como insumo del modelo (lib/book.mjs): lectura de las odds de ESPN, parámetros implícitos y mezcla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lineOf, lineFrom, impliedNormal, impliedPoisson, anchor, MODEL_WEIGHT, QUARTER_TOTALS, totalOk, coverAt, modelSpread, ML_BLEND } from '../lib/book.mjs';
import { normalOver, scoreGrid, spreadCover } from '../lib/pricing.mjs';
import { marketsFor } from '../lib/markets.mjs';

const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const dec = (am) => (am > 0 ? 1 + am / 100 : 1 + 100 / -am);
const fair2 = (a, b) => (1 / dec(a)) / (1 / dec(a) + 1 / dec(b));

test('lineOf: scoreboard de la NBA (solo open/close anidados) y summary con campos planos', () => {
  const board = lineFrom(fx('scoreboard-nba.json').events[0].competitions[0].odds);
  close(board.ml[0], fair2(-108, -112));
  assert.equal(board.spread.line, 1.5); // del local
  close(board.spread.p, fair2(-118, -102));
  assert.equal(board.total.line, 222.5);
  close(board.total.p, fair2(-105, -115));
  const open = lineFrom(fx('scoreboard-nba.json').events[0].competitions[0].odds, { open: true });
  assert.equal(open.spread.line, -2.5); // abrió con el local favorito
  const sum = lineFrom(fx('summary-nba-post.json').pickcenter);
  close(sum.ml[0], fair2(-192, 160));
  assert.equal(sum.spread.line, -4.5);
});

test('lineOf: fútbol con empate; en juego usa la última previa, nunca la cuota en vivo (current)', () => {
  const live = lineFrom(fx('scoreboard-laliga.json').events[0].competitions[0].odds);
  assert.equal(live.ml.length, 3);
  const [h, d, a] = [120, 210, 265].map((x) => 1 / dec(x)); // close; current es −20000 / +1900 / +9000
  close(live.ml[0], h / (h + d + a));
  close(live.ml[1], d / (h + d + a));
  close(live.total.p, fair2(150, -185));
  assert.equal(lineFrom(fx('summary-laliga.json').pickcenter).ml.length, 3);
});

test('lineOf: sin cuotas o con basura, null', () => {
  assert.equal(lineOf(null), null);
  assert.equal(lineOf({ details: 'BOS -1.5' }), null);
  assert.equal(lineOf({ homeTeamOdds: { moneyLine: 'x' }, awayTeamOdds: { moneyLine: -110 } }), null);
  assert.equal(lineFrom(undefined), null);
});

test('lineOf: líneas de cuarto (2.75, -0.25) se descartan, como en Pinnacle; antes 2.75 se ajustaba como 2.5', () => {
  const o = (total, spread) => ({ homeTeamOdds: { moneyLine: -150, spreadOdds: -110 }, awayTeamOdds: { moneyLine: 130, spreadOdds: -110 }, overUnder: total, overOdds: -110, underOdds: -110, spread });
  assert.equal(lineOf(o(2.75, -0.5)).total, undefined);
  assert.equal(lineOf(o(2.5, -0.25)).spread, undefined);
  assert.deepEqual([lineOf(o(2.5, -0.5)).total.line, lineOf(o(3, -1)).total.line, lineOf(o(2.5, -0.5)).spread.line], [2.5, 3, -0.5]);
});

test('anchor sin peso del modelo publica el hándicap de la casa tal cual (sumaba ~1.5 puntos al favorito)', () => {
  const model = { kind: 'normal', mu: 1, sigma: 12.5, total: 220, sigmaT: 19.1 };
  for (const [l, p] of [[-5.5, 0.5], [3.5, 0.5], [-1.5, 0.5], [-9.5, 0.52], [-3.5, 0.535]]) {
    const m = anchor('basketball', model, { spread: { line: l, p }, total: { line: 224.5, p: 0.5 } }, { mu: 0, total: 0 });
    const spread = marketsFor('basketball', m, { spread: l, total: 224.5 }).find((x) => x.key === 'spread');
    close(spread.selections[0].p, p, 1e-4);
  }
});

test('impliedNormal: el mu y el total que salen reproducen la línea', () => {
  const line = { spread: { line: -6.5, p: 0.52 }, total: { line: 221.5, p: 0.47 } };
  const { mu, total } = impliedNormal(line, { sigma: 12.5, sigmaT: 19.2 });
  close(spreadCover(mu, 12.5, -6.5), 0.52); // la p del hándicap como la publica normal(), sin empate
  close(normalOver(total, 19.2, 221.5), 0.47);
  assert.ok(mu > 6 && mu < 8 && total > 220 && total < 222);
  // Sin hándicap, del ganador; sin nada, null.
  // Línea entera: la devolución no cuenta, como en la cuota sin margen (sin empate en el ganador, ±7 con push en 7 y sin el margen 0).
  const ml = impliedNormal({ ml: [0.7, 0.3] }, { sigma: 12.5, sigmaT: 19.2 });
  const [o, u] = [normalOver(ml.mu, 12.5, 0), 1 - normalOver(ml.mu, 12.5, -1)];
  close(o / (o + u), 0.7);
  // −7 parejo queda en la mitad entre −6.5 y −7.5, no pegado a −7.5 (el margen 0 no existe en básquet).
  const de = (l) => impliedNormal({ spread: { line: l, p: 0.5 } }, { sigma: 12.5, sigmaT: 19.2 }).mu;
  close(de(-7), (de(-6.5) + de(-7.5)) / 2, 0.02);
  close(de(7), -de(-7), 1e-6);
  assert.deepEqual(impliedNormal({}, { sigma: 12.5, sigmaT: 19.2 }), { mu: null, total: null });
});

test('impliedPoisson sin total: el 1X2 dice poco de cuántos goles habrá, así que se queda cerca de los del modelo', () => {
  const g = (lh, la) => { const m = marketsFor('soccer', { kind: 'poisson', lh, la }).find((x) => x.key === '1x2').selections.map((s) => s.p); return { ml: m }; };
  const de = (goals0) => { const r = impliedPoisson(g(1.6, 1.1), undefined, goals0); return r.lh + r.la; };
  assert.ok(Math.abs(de(2.7) - 2.7) < 0.05 && de(3.4) > de(2.7) + 0.1 && de(2.1) < de(2.7) - 0.1, [de(2.1), de(2.7), de(3.4)].join());
});

test('impliedPoisson: recupera las λ de una grilla de Dixon-Coles desde su 1X2 y su total', () => {
  const g = scoreGrid(1.7, 0.9);
  let H = 0, D = 0, over = 0;
  g.forEach((row, i) => row.forEach((p, j) => { if (i > j) H += p; else if (i === j) D += p; if (i + j > 2.5) over += p; }));
  const { lh, la } = impliedPoisson({ ml: [H, D, 1 - H - D], total: { line: 2.5, p: over } });
  close(lh, 1.7, 0.01);
  close(la, 0.9, 0.01);
  assert.equal(impliedPoisson({ ml: [0.6, 0.4] }), null); // sin empate no es fútbol
});

test('anchor: peso 0 = la línea, peso 1 = el modelo; sin línea, el modelo', () => {
  const nba = { kind: 'normal', mu: 2, sigma: 12.5, total: 230, sigmaT: 19.2 };
  const line = { spread: { line: -7, p: 0.5 }, total: { line: 220, p: 0.5 } };
  const m0 = anchor('basketball', nba, line, { mu: 0, total: 0 });
  close(coverAt(m0.mu, 12.5, -7), 0.5, 1e-6);
  close(m0.total, 220, 1e-3);
  assert.deepEqual(anchor('basketball', nba, line, { mu: 1, total: 1 }), nba);
  close(anchor('basketball', nba, line, { mu: 0.5, total: 0.2 }).total, 0.2 * 230 + 0.8 * 220, 1e-3);
  assert.equal(anchor('basketball', nba, null), nba);
  // Por defecto (MODEL_WEIGHT) el básquet es la línea sola, también en el total: el 0.2 de antes no aguantó fuera de muestra.
  assert.deepEqual(MODEL_WEIGHT.basketball, { mu: 0, total: 0 });
  close(anchor('basketball', nba, line).total, 220, 1e-3);
  // Fútbol: con peso 0 el 1X2 publicado es el de la línea sin margen.
  const soc = anchor('soccer', { kind: 'poisson', lh: 1.1, la: 1.1 }, { ml: [0.55, 0.25, 0.2], total: { line: 2.5, p: 0.55 } }, 0);
  const x = marketsFor('soccer', soc).find((m) => m.key === '1x2').selections.map((s) => s.p);
  close(x[0], 0.55, 0.01);
  close(x[2], 0.2, 0.01);
});

// El 1X2 de la casa se publica tal cual: con ρ fijo las dos λ no clavan su empate (0.274 contra 0.29 en la pareja;
// 0.160 contra 0.147 en el favorito) y la doble oportunidad salía hasta 0.016 lejos del mercado.
test('anchor de fútbol: 1X2, doble oportunidad y empate no válido son los del mercado; las λ cotizan el resto', () => {
  const model = { kind: 'poisson', lh: 1.3, la: 1.2 };
  for (const [H, D, A] of [[0.45, 0.29, 0.26], [0.766, 0.147, 0.087]]) {
    const anchored = anchor('soccer', model, { ml: [H, D, A], total: { line: 2.5, p: 0.52 } });
    const ms = marketsFor('soccer', anchored);
    const ps = (key, label) => ms.find((m) => m.key === key && (!label || m.label === label)).selections.map((s) => s.p);
    const x = ps('1x2'), dc = ps('dc'), dnb = ps('dnb');
    [H, D, A].forEach((p, i) => close(x[i], p, 0.002));
    close(x[0] + x[1] + x[2], 1, 1e-9);
    [H + D, H + A, D + A].forEach((p, i) => close(dc[i], p, 0.002));
    close(dnb[0], H / (H + A), 0.002);
    close(dnb[0] + dnb[1], 1, 1e-9);
    // Los hándicaps asiáticos que son el mismo resultado dicen lo mismo que el 1X2.
    close(ps('ah', 'Hándicap asiático local -0.5')[0], H, 1e-9);
    close(ps('ah', 'Hándicap asiático local +0.5')[0], H + D, 1e-9);
    close(ps('ah', 'Hándicap asiático local -0.25')[0], H / (1 - D / 2), 1e-9); // media en −0.5 y media en 0, que devuelve con empate
    // Los derivados siguen saliendo de las λ: el total de la casa se reproduce y cada mercado suma 1.
    const ou = ps('ou', 'Total de goles 2.5');
    close(ou[0], 0.52, 0.01);
    close(ou[0] + ou[1], 1, 1e-9);
    close(ps('cs').reduce((s, p) => s + p, 0), 1, 1e-9);
    // El modelo solo (sin línea) no cambia: su 1X2 sale de la grilla.
    assert.equal(anchored.p1x2.length, 3);
    assert.equal(anchor('soccer', model, null).p1x2, undefined);
  }
});

test('anchor de fútbol: con peso intermedio el 1X2 queda entre el modelo y la línea y suma 1; con peso 1, el modelo', () => {
  const model = { kind: 'poisson', lh: 1.3, la: 1.2 }, line = { ml: [0.766, 0.147, 0.087], total: { line: 2.5, p: 0.52 } };
  const own = marketsFor('soccer', model).find((m) => m.key === '1x2').selections.map((s) => s.p);
  const half = anchor('soccer', model, line, 0.5).p1x2;
  close(half.reduce((s, p) => s + p, 0), 1, 1e-9);
  assert.ok(half[0] > own[0] && half[0] < 0.766);
  const one = anchor('soccer', model, line, 1);
  assert.equal(one.p1x2, undefined);
  close(one.lh, 1.3, 1e-9);
});

test('total de goles de cuarto: lineOf lo acepta con 1X2 de tres salidas e impliedPoisson recupera las λ', () => {
  assert.equal(QUARTER_TOTALS, false); // apagado hasta medirlo: la de cuarto se descarta como antes
  assert.ok(!totalOk(2.75, [0.4, 0.3, 0.3]) && !totalOk(2.25, [0.4, 0.3, 0.3]) && totalOk(3, [0.5, 0.5]));
  assert.ok(!totalOk(2.75, [0.5, 0.5]) && !totalOk(2.75, undefined) && !totalOk(2.6, [0.4, 0.3, 0.3]) && !totalOk(null, [0.4, 0.3, 0.3]));
  const o = { homeTeamOdds: { moneyLine: -150 }, drawOdds: { moneyLine: 280 }, awayTeamOdds: { moneyLine: 400 }, overUnder: 2.75, overOdds: -105, underOdds: -115 };
  assert.equal(lineOf(o).total, undefined);
  // Cuota justa de la línea de cuarto: media apuesta en 2.5 y media en 3 (que devuelve con 3 goles).
  for (const [lh0, la0, t] of [[1.7, 0.9, 2.75], [1.2, 1.1, 2.25]]) {
    const g = scoreGrid(lh0, la0);
    let H = 0, D = 0, lo = 0, eq = 0, hi = 0;
    const [a, b] = t === 2.75 ? [2.5, 3] : [2, 2.5]; // la entera es b en 2.75 y a en 2.25
    const n = Number.isInteger(a) ? a : b;
    g.forEach((row, i) => row.forEach((p, j) => { if (i > j) H += p; else if (i === j) D += p; if (i + j < n) lo += p; else if (i + j === n) eq += p; else hi += p; }));
    // Más gana con > n en la entera y con > la media en la otra; Menos, al revés.
    const over = Number.isInteger(b) ? (hi + eq + hi) / 2 : (hi + hi) / 2, under = Number.isInteger(b) ? (lo + lo) / 2 : (lo + lo + eq) / 2;
    const { lh, la } = impliedPoisson({ ml: [H, D, 1 - H - D], total: { line: t, p: over / (over + under) } });
    close(lh, lh0, 0.01);
    close(la, la0, 0.01);
  }
});

test('coverAt: media línea como spreadCover; entera sin la devolución, y el ancla reproduce la línea entera', () => {
  close(coverAt(5, 12.5, -5.5), spreadCover(5, 12.5, -5.5));
  const tie = 1 - normalOver(5, 12.5, 0) - normalOver(-5, 12.5, 0), [o, u] = [normalOver(5, 12.5, 6), 1 - normalOver(5, 12.5, 5) - tie];
  close(coverAt(5, 12.5, -6), o / (o + u));
  // Cubrir es más difícil con cada medio punto, también al pasar por las líneas enteras.
  for (const x of [-9, -2.5, 0, 4, 11]) for (let l = -14; l < 14; l += 0.5) assert.ok(coverAt(x, 12.5, l + 0.5) >= coverAt(x, 12.5, l) - 1e-9, `mu ${x}, línea ${l}`);
  close(coverAt(5, 12.5, -6) + coverAt(-5, 12.5, 6), 1);
  const model = { kind: 'normal', mu: 1, sigma: 12.5, total: 220, sigmaT: 19.1 };
  const m = anchor('basketball', model, { spread: { line: -6, p: 0.53 } }, { mu: 0, total: 0 });
  close(marketsFor('basketball', m, { spread: -6 }).find((x) => x.key === 'spread').selections[0].p, 0.53, 1e-4);
});

test('modelSpread: simétrico, el favorito da el medio punto (halfLine(-mu) se lo daba al local con mu entero)', () => {
  assert.deepEqual([5.2, -5.2, 5.7, -5.7, 5, -5, 0.3, -0.3].map(modelSpread), [-5.5, 5.5, -5.5, 5.5, -5.5, 5.5, -0.5, 0.5]);
  for (const mu of [5, 2.4, 11]) assert.equal(modelSpread(mu), -modelSpread(-mu));
  const sp = (mu) => marketsFor('basketball', { kind: 'normal', mu, sigma: 12.5, total: 220, sigmaT: 19.1 }).find((x) => x.key === 'spread').selections;
  assert.equal(sp(5)[0].line, -5.5);
  assert.equal(sp(-5)[0].line, 5.5);
  close(sp(5)[0].p, sp(-5)[1].p);
});

test('impliedNormal: mezcla del ganador (moneyline y hándicap) apagada por defecto, y bandera gap a más de 3 puntos', () => {
  const s = { sigma: 12.5, sigmaT: 19.1 };
  const line = { ml: [0.75, 0.25], spread: { line: -6.5, p: 0.5 } };
  const off = impliedNormal(line, s);
  assert.equal(ML_BLEND, 0);
  assert.equal(off.pWin, undefined);
  assert.equal(off.gap, true); // el hándicap implica ~0.69
  const [o, u] = [normalOver(off.mu, 12.5, 0), normalOver(-off.mu, 12.5, 0)];
  const on = impliedNormal(line, s, 0.5);
  close(on.pWin, (0.75 + o / (o + u)) / 2);
  close(on.mu, off.mu);
  assert.equal(impliedNormal({ ml: [0.7, 0.3], spread: { line: -6.5, p: 0.5 } }, s).gap, undefined);
  assert.equal(impliedNormal({ spread: { line: -6.5, p: 0.5 } }, s, 0.5).pWin, undefined); // sin moneyline no hay mezcla
  // El ancla lleva la bandera y, con mezcla, normal() publica pWin en el ganador sin mover el hándicap.
  const model = { kind: 'normal', mu: 1, sigma: 12.5, total: 220, sigmaT: 19.1 };
  const a = anchor('basketball', model, line);
  assert.equal(a.gap, true);
  assert.equal(a.pWin, undefined);
  const ms = marketsFor('basketball', { ...a, pWin: on.pWin }, { spread: -6.5 });
  close(ms.find((x) => x.key === 'ml').selections[0].p, on.pWin);
  close(ms.find((x) => x.key === 'spread').selections[0].p, 0.5, 1e-4);
});

test('margenEscalera: con tres peldaños recupera la media y el margen; con dos no se ve', async () => {
  const { margenEscalera } = await import('../lib/book.mjs'), { propOver } = await import('../public/betmath.js');
  const over = (media, l) => propOver('normal', media, 36, l), cuota = (l, media, margen) => 1 / (over(media, l) * (1 + margen));
  const escalera = [18.5, 20.5, 24.5, 29.5].map((l) => [l, cuota(l, 22.3, 0.07)]), r = margenEscalera(escalera, over, [5, 45]);
  assert.ok(Math.abs(r.media - 22.3) < 0.1 && Math.abs(r.margen - 0.07) < 0.005 && r.error < 1e-3, JSON.stringify(r));
  const redondas = margenEscalera(escalera.map(([l, o]) => [l, Math.round(o * 100) / 100]), over, [5, 45]);
  assert.ok(Math.abs(redondas.margen - 0.07) < 0.02, JSON.stringify(redondas));
  assert.equal(margenEscalera(escalera.slice(0, 2), over, [5, 45]), null);
});

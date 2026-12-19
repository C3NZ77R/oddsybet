// La línea de la casa como insumo del modelo (lib/book.mjs): lectura de las odds de ESPN, parámetros implícitos y mezcla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lineOf, lineFrom, impliedNormal, impliedPoisson, anchor, MODEL_WEIGHT, coverAt, modelSpread, ML_BLEND } from '../lib/book.mjs';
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
  // Línea entera: la devolución no cuenta, como en la cuota sin margen (sin empate en el ganador, ±7 con push en 7).
  const ml = impliedNormal({ ml: [0.7, 0.3] }, { sigma: 12.5, sigmaT: 19.2 });
  const [o, u] = [normalOver(ml.mu, 12.5, 0), 1 - normalOver(ml.mu, 12.5, -1)];
  close(o / (o + u), 0.7);
  close(impliedNormal({ spread: { line: -7, p: 0.5 } }, { sigma: 12.5, sigmaT: 19.2 }).mu, 7, 1e-6);
  assert.deepEqual(impliedNormal({}, { sigma: 12.5, sigmaT: 19.2 }), { mu: null, total: null });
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
  close(m0.mu, 7, 1e-3);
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

test('coverAt: media línea como spreadCover; entera sin la devolución, y el ancla reproduce la línea entera', () => {
  close(coverAt(5, 12.5, -5.5), spreadCover(5, 12.5, -5.5));
  const [o, u] = [normalOver(5, 12.5, 6), 1 - normalOver(5, 12.5, 5)];
  close(coverAt(5, 12.5, -6), o / (o + u));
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

// Backtest reproducible de tarjetas y córners (data/stats-<liga>.json, sin red). Reemplaza la medición «a mano» que
// justificaba prior = 48 en lib/corners.mjs.
// Protocolo fuera de muestra: el snapshot se parte por fecha en SPLIT. Con lo anterior (ajuste) se eligen el shrink de
// equipo (prior), el del árbitro (refPrior) y la dependencia entre lados (θ de jointGrid); con lo posterior
// (evaluación) se mide, siempre walk-forward: cada partido se predice con lo jugado antes de su corte (día de inicio −
// 6 h, el mismo de lib/markets.mjs). Nada de lo que se reporta se ajustó sobre los partidos en que se reporta.
// Por mercado (total, local, visita, quién saca más) se compara el log-loss del modelo de equipos con la línea base
// (todos en la media de liga, misma forma) como diferencia pareada por partido con su error estándar.
// Puerta: un mercado solo se publica si el modelo le gana a la línea base por más de GATE_SE errores estándar.
// Uso: node scripts/stats-backtest.mjs [colombia] [--write]   (--write guarda data/stats-gate.json, que lee
// lib/corners.mjs; sin él solo imprime).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { statRates, expectedStat, statDist, sidesOf, fitShape, STAT_MAX } from '../lib/corners.mjs';

export const GATE_SE = 2;
export const SPLIT = '2026-01-01';
export const BURN = 150; // partidos del ajuste que solo sirven de historia
export const PRIORS = [8, 16, 24, 48, 96, 200];
export const REF_PRIORS = [5, 10, 20, 40, 80];
export const MIN_DISPS = [1, 0.6]; // 1: varianza por lado recortada a Poisson (lo de siempre); 0.6: deja pasar la infradispersión
export const MARKETS = ['ou', 'home_ou', 'away_ou', '1x2'];
const DAY = 86_400_000;
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const mean = (xs) => sum(xs) / (xs.length || 1);
const r4 = (x) => Math.round(x * 1e4) / 1e4;
export const cutOf = (date) => Math.floor((Date.parse(date) - 6 * 3_600_000) / DAY) * DAY;

// Diferencia pareada a − b (negativa: a predice mejor) con su error estándar y z = diff / se.
export function paired(a, b) {
  const d = a.map((x, i) => x - b[i]);
  const m = mean(d);
  const se = d.length > 1 ? Math.sqrt(sum(d.map((x) => (x - m) ** 2)) / (d.length - 1) / d.length) : Infinity;
  return { n: d.length, a: r4(mean(a)), b: r4(mean(b)), diff: r4(m), se: r4(se), z: se > 0 && se < Infinity ? Math.round((m / se) * 100) / 100 : 0 };
}

// Log-loss por partido y mercado de una variante, walk-forward sobre test (history: todas las filas).
// opts: prior, refPrior (Infinity = apagados), shape (null = lados independientes), minDisp (piso de varianza/media).
export function scores(history, test, stat, { prior = Infinity, refPrior = Infinity, shape = null, minDisp = 1 } = {}) {
  const max = STAT_MAX[stat];
  const rates = new Map();
  const out = { ou: [], home_ou: [], away_ou: [], '1x2': [], pTie: [], varTotal: [] };
  const nl = (p) => -Math.log(Math.max(p, 1e-12));
  for (const r of test) {
    const cut = cutOf(r.date);
    const rt = rates.get(cut) ?? rates.set(cut, statRates(history, stat, { asOf: cut, prior, refPrior, minDisp })).get(cut);
    const d = statDist(expectedStat(rt, r.homeId, r.awayId, { ref: r.ref, shape }), max);
    const [h, a] = r[stat].map((v) => Math.min(max, v));
    const sides = sidesOf(d.grid);
    out.ou.push(nl(d.total[h + a]));
    out.home_ou.push(nl(d.home[h]));
    out.away_ou.push(nl(d.away[a]));
    out['1x2'].push(nl(sides[h > a ? 0 : h === a ? 1 : 2]));
    out.pTie.push(sides[1]);
    const mt = sum(d.total.map((p, k) => p * k));
    out.varTotal.push(sum(d.total.map((p, k) => p * (k - mt) ** 2)));
  }
  return out;
}

const all = (s) => MARKETS.map((m) => mean(s[m])).reduce((x, y) => x + y, 0);
const variance = (xs) => sum(xs.map((x) => (x - mean(xs)) ** 2)) / (xs.length - 1);

// rows en orden de fecha. Devuelve lo elegido en el ajuste y las comparaciones pareadas en la evaluación.
export function evaluate(rows, stat, { split = SPLIT, burn = BURN, gateSe = GATE_SE } = {}) {
  const at = Date.parse(split);
  const fit = rows.filter((r) => Date.parse(r.date) < at);
  const test = rows.filter((r) => Date.parse(r.date) >= at);
  // --- ajuste (solo filas anteriores a split) ---
  const tune = fit.slice(burn);
  const pick = (grid, opts) => grid.map((v) => ({ v, loss: all(scores(fit, tune, stat, opts(v))) })).sort((x, y) => x.loss - y.loss)[0].v;
  const shapeOf = (minDisp) => fitShape(fit, stat, STAT_MAX[stat], minDisp);
  const minDisp = tune.length ? pick(MIN_DISPS, (v) => ({ prior: 48, shape: shapeOf(v), minDisp: v })) : 1;
  const shape = shapeOf(minDisp);
  const prior = tune.length ? pick(PRIORS, (v) => ({ prior: v, shape, minDisp })) : 48;
  const refPrior = tune.length ? pick(REF_PRIORS, (v) => ({ prior, refPrior: v, shape, minDisp })) : 20;
  // --- evaluación (filas desde split; la historia incluye las de la propia evaluación anteriores al corte) ---
  const base = scores(rows, test, stat, { shape, minDisp });
  const team = scores(rows, test, stat, { prior, shape, minDisp });
  const ref = scores(rows, test, stat, { prior, refPrior, shape, minDisp });
  const refOnly = scores(rows, test, stat, { refPrior, shape, minDisp });
  const old = scores(rows, test, stat, { prior: 48 }); // lo que estaba en producción: prior 48, lados independientes
  const teamIndep = scores(rows, test, stat, { prior, minDisp });
  const cmp = (a, b) => Object.fromEntries(MARKETS.map((m) => [m, paired(a[m], b[m])]));
  const vsBase = cmp(team, base);
  const passed = (c) => MARKETS.filter((m) => c[m].diff < 0 && -c[m].z > gateSe);
  const [h, a] = [test.map((r) => r[stat][0]), test.map((r) => r[stat][1])];
  return {
    stat, split, n: { fit: fit.length, tune: tune.length, test: test.length, testRef: test.filter((r) => r.ref).length },
    chosen: { prior, refPrior, minDisp, shape },
    teamVsBase: vsBase, // la puerta
    refVsTeam: cmp(ref, team), // ¿suma el árbitro al modelo de equipos?
    refOnlyVsBase: cmp(refOnly, base), // ¿y solo, contra la media de liga?
    jointVsIndep: cmp(team, teamIndep), // ¿la conjunta mejora a lados independientes con las mismas medias?
    teamVsOld: cmp(team, old),
    shapeCheck: {
      tie: { real: r4(mean(test.map((r) => (r[stat][0] === r[stat][1] ? 1 : 0)))), joint: r4(mean(team.pTie)), indep: r4(mean(teamIndep.pTie)) },
      // La varianza real del total incluye la de las medias entre partidos; la del modelo es la media de las condicionales.
      varTotal: { real: r4(variance(test.map((r) => r[stat][0] + r[stat][1]))), joint: r4(mean(team.varTotal)), indep: r4(mean(teamIndep.varTotal)) },
      corr: r4(sum(h.map((x, i) => (x - mean(h)) * (a[i] - mean(a)))) / Math.sqrt(sum(h.map((x) => (x - mean(h)) ** 2)) * sum(a.map((x) => (x - mean(a)) ** 2)))),
    },
    // La conjunta se adopta si, sumando los cuatro mercados, mejora a lados independientes en la evaluación.
    jointOn: sum(MARKETS.map((m) => mean(team[m]) - mean(teamIndep[m]))) < 0,
    publish: passed(vsBase).map((m) => `${stat}_${m}`),
    refOn: passed(cmp(ref, team)).length > 0,
  };
}

const fmt = (c) => MARKETS.map((m) => `  ${m.padEnd(8)} ${c[m].a} contra ${c[m].b}  dif ${c[m].diff} ± ${c[m].se}  (${-c[m].z} EE a favor)`).join('\n');

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const league = args.find((a) => !a.startsWith('--')) ?? 'colombia';
  const snap = JSON.parse(readFileSync(new URL(`../data/stats-${league}.json`, import.meta.url), 'utf8'));
  const rows = snap.rows.sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
  const gate = { at: new Date().toISOString(), snapshot: snap.at, split: SPLIT, gateSe: GATE_SE };
  for (const stat of ['cards', 'corners']) {
    const e = evaluate(rows, stat);
    console.log(`\n===== ${stat} (${league}) — ajuste ${e.n.fit} partidos (${e.n.tune} para elegir), evaluación ${e.n.test} (${e.n.testRef} con árbitro)`);
    console.log('elegido en el ajuste:', JSON.stringify(e.chosen));
    console.log(`log-loss, equipos contra media de liga (PUERTA: > ${GATE_SE} EE):\n${fmt(e.teamVsBase)}`);
    console.log(`equipos + árbitro contra equipos:\n${fmt(e.refVsTeam)}`);
    console.log(`solo árbitro contra media de liga:\n${fmt(e.refOnlyVsBase)}`);
    console.log(`conjunta contra lados independientes (mismas medias):\n${fmt(e.jointVsIndep)}`);
    console.log(`modelo nuevo contra el anterior (prior 48, independientes):\n${fmt(e.teamVsOld)}`);
    console.log('forma:', JSON.stringify(e.shapeCheck));
    console.log('conjunta:', e.jointOn ? 'adoptada' : 'apagada (no mejora a lados independientes en la evaluación)');
    console.log('pasan la puerta:', e.publish.length ? e.publish.join(', ') : 'ninguno → no se publica');
    // Producción: forma reajustada con todo el snapshot; prior y árbitro, los elegidos en el ajuste.
    gate[stat] = { n: e.n.test, prior: e.chosen.prior, refPrior: e.refOn ? e.chosen.refPrior : null, minDisp: e.chosen.minDisp, shape: e.jointOn ? fitShape(rows, stat, STAT_MAX[stat], e.chosen.minDisp) : null, publish: e.publish,
      vsBase: Object.fromEntries(MARKETS.map((m) => [m, { diff: e.teamVsBase[m].diff, se: e.teamVsBase[m].se }])) };
  }
  if (args.includes('--write')) {
    const file = new URL('../data/stats-gate.json', import.meta.url);
    let allGates = {};
    try { allGates = JSON.parse(readFileSync(file, 'utf8')); } catch {}
    writeFileSync(file, `${JSON.stringify({ ...allGates, [league]: gate }, null, 1)}\n`);
    console.log('\nescrito data/stats-gate.json');
  }
}

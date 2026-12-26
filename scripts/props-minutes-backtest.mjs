// Props de la NBA en dos pasos (ideas 4 y 27): primero los minutos esperados y después la producción por minuto. Contra el
// modelo de producción de hoy (CURRENT de scripts/props-outlier-backtest.mjs: ventanas, sesgo y rival del día), no contra el
// de antes: la versión anterior (minutesMean de lib/props.mjs) se midió con
// los pesos viejos de las ventanas. Lo que salió de aquí es MINUTES_MIX y twoStepMean, en lib/props.mjs.
//   media = (1 − mix)·producción + mix·minutos·tasa, con minutos = q·(últimos n) + (1 − q)·(últimos 20)
// La tasa sale de una ventana larga (es estable) y los minutos de una corta (cambian con el rol). El mejor candidato se
// elige en la temporada anterior, por forma, y se mide UNA vez en la vigente con log-loss pareado por partido. Se adopta si
// mejora en la prueba por más de 2 errores estándar, en el ajuste por más de 1 y en las dos mitades de la prueba.
// Uso: node scripts/props-minutes-backtest.mjs [--red]. Sin --red solo lee .cache/espn/. Escribe docs/accuracy.json → props.nbaMinutes.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { oppFactor } from '../lib/props.mjs';
import { propOver } from '../public/betmath.js';
import { paired } from './props-context-backtest.mjs';
import { CURRENT, STATS, loadLogs, outlierRows, pModel } from './props-outlier-backtest.mjs';

const OUT = new URL('../docs/accuracy.json', import.meta.url);
export const GRID = [];
for (const mix of [0.25, 0.5, 0.75, 1]) for (const n of ['m3', 'm5', 'm10']) for (const q of [0.25, 0.5, 0.75, 1]) for (const rate of ['r20', 'rall']) GRID.push({ mix, n, q, rate });

const prodMean = (r) => { const w = CURRENT.mix[r.kind]; return w.w5 * r.a5 + w.w10 * r.a10 + w.w20 * r.a20 + w.wall * r.aall; };
// p del Más en la línea de producción con la media en dos pasos. mix 0 = producción exacta.
export function pMinutes(r, c) {
  if (!c?.mix || !r.mn) return pModel(r, CURRENT);
  const two = (c.q * r.mn[c.n] + (1 - c.q) * r.mn.m20) * r.mn[c.rate];
  const f = oppFactor(r.dec[CURRENT.opp.h], r.m20, CURRENT.opp);
  const m = ((1 - c.mix) * prodMean(r) + c.mix * two) * CURRENT.bias[r.kind] * f;
  return propOver(r.kind, m, r.v0 * (r.kind === 'normal' ? f * f : f), r.L);
}

export function fitMinutes(train, test) {
  const base = (r) => pModel(r, CURRENT), half = test[Math.floor(test.length / 2)]?.date ?? '';
  const adopt = (x) => -x.test.diff > 2 * x.test.se && -x.train.diff > x.train.se && x.first.diff < 0 && x.second.diff < 0;
  return Object.fromEntries(['normal', 'count'].map((kind) => {
    const tr = train.filter((r) => r.kind === kind), te = test.filter((r) => r.kind === kind);
    let best = null;
    for (const c of GRID) {
      const fit = paired(tr, (r) => pMinutes(r, c), base);
      if (!best || fit.diff < best.train.diff) best = { params: c, train: fit };
    }
    const at = (rs) => paired(rs, (r) => pMinutes(r, best.params), base);
    const out = { ...best, test: at(te), first: at(te.filter((r) => r.date < half)), second: at(te.filter((r) => r.date >= half)),
      stats: Object.fromEntries(STATS.filter((s) => te.some((r) => r.stat === s)).map((s) => [s, at(te.filter((r) => r.stat === s))])) };
    return [kind, { ...out, adopt: adopt(out) }];
  }));
}

async function main(args) {
  const { logs, pos } = await loadLogs(args.includes('--red'));
  if (logs.size < 300) return console.error(`Solo ${logs.size} game logs en .cache/espn/: correr con --red`);
  const { rows, games } = outlierRows(logs, pos);
  const season = rows.reduce((m, r) => Math.max(m, r.season), 0);
  const train = rows.filter((r) => r.season < season), test = rows.filter((r) => r.season === season);
  const res = fitMinutes(train, test);
  for (const [k, x] of Object.entries(res)) {
    console.log(`${k} ${JSON.stringify(x.params)}: ajuste ${x.train.diff} ± ${x.train.se}, prueba ${x.test.diff} ± ${x.test.se} (mitades ${x.first.diff} / ${x.second.diff})${x.adopt ? ' → ADOPTAR' : ''} | ${Object.entries(x.stats).map(([s, y]) => `${s} ${y.diff} ± ${y.se}`).join(', ')}`);
  }
  const e = { at: new Date().toISOString().slice(0, 10), players: logs.size, games, through: test.at(-1)?.date.slice(0, 10), n: { train: train.length, test: test.length }, ...res };
  const old = JSON.parse(await readFile(OUT, 'utf8'));
  await writeFile(OUT, `${JSON.stringify({ ...old, props: { ...old.props, nbaMinutes: e } }, null, 2)}\n`);
  console.log(`${logs.size} jugadores, ${games} partidos, ajuste ${train.length}, prueba ${test.length}, hasta ${e.through}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));

// Calibración publicada: de docs/accuracy-bins.json (scripts/backtest.mjs: por liga, mercado y decil de probabilidad,
// [partidos, aciertos esperados = suma de p, aciertos reales]) a la tabla «cuando Oddsy dice X %, acertó Y %».
import { readFile } from 'node:fs/promises';

const BINS = new URL('../docs/accuracy-bins.json', import.meta.url);
const MIN_N = 20; // deciles con menos partidos no se muestran: el porcentaje sería ruido

/** Junta los mercados de una liga por decil: [{ from, to, n, predicted, actual }] de menor a mayor probabilidad. */
export function calibrationOf(markets) {
  const acc = new Map();
  for (const deciles of Object.values(markets ?? {})) {
    for (const [d, row] of Object.entries(deciles ?? {})) {
      const [n, expected, hits] = Array.isArray(row) ? row.map(Number) : [];
      if (!(n > 0) || !Number.isFinite(expected) || !Number.isFinite(hits)) continue;
      const a = acc.get(d) ?? { n: 0, expected: 0, hits: 0 };
      acc.set(d, { n: a.n + n, expected: a.expected + expected, hits: a.hits + hits });
    }
  }
  return [...acc].map(([d, a]) => ({ from: Number(d) / 10, to: (Number(d) + 1) / 10, n: a.n, predicted: a.expected / a.n, actual: a.hits / a.n }))
    .filter((r) => Number.isFinite(r.from) && r.n >= MIN_N).sort((a, b) => a.from - b.from);
}

let memo;
export async function getCalibration(league) {
  memo ??= readFile(BINS, 'utf8').then(JSON.parse).catch(() => ({}));
  const all = await memo;
  if (!Object.hasOwn(all, league)) return null;
  const rows = calibrationOf(all[league]);
  const n = rows.reduce((t, r) => t + r.n, 0);
  return { league, n, rows };
}

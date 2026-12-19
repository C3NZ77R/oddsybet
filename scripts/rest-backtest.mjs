// Descanso en la NBA (B2B en lib/rest.mjs; variante B2 de docs/auditoria-modelos-2026-12-05.md, reintento declarado):
// puntos de mu que pierde el lado en noche seguida, sumados DESPUÉS de la calibración (las unidades de producción).
// Ajuste: las temporadas de ajuste, con fitNormal sin descanso y el coeficiente por mínimos cuadrados del residuo del
// margen. Medida: las temporadas siguientes (nunca vistas para esta variante), log-loss del ganador con y sin el
// coeficiente, intervalo 95 % remuestreando semanas (bootLoss). Entra si Δ < 0 y el intervalo no toca 0.
// Uso: node scripts/rest-backtest.mjs [nba]. Sin red: solo .cache/espn/. Escribe docs/accuracy.json → <liga>.rest.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { fitNormal, adjust } from './backtest.mjs';
import { cacheOnlyFetch, predictWith, lossesOf, bootLoss } from './team-lab.mjs';

const OUT = new URL('../docs/accuracy.json', import.meta.url);
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const xOf = (p) => (p.rest?.away === 1) - (p.rest?.home === 1);

// Coeficiente por mínimos cuadrados sin intercepto del residuo (margen − mu ya calibrado) sobre x, redondeado a 0.1.
export function restCoef(preds) {
  let sxr = 0, sxx = 0;
  for (const p of preds) {
    const x = xOf(p);
    sxr += x * (p.margin - p.model.mu), sxx += x * x;
  }
  return { coef: sxx ? Math.round((10 * sxr) / sxx) / 10 : 0, n: preds.filter((p) => xOf(p)).length };
}

export const withRest = (preds, coef) => preds.map((p) => ({ ...p, model: { ...p.model, mu: p.model.mu + coef * xOf(p) } }));

// fit, test: predicciones sin calibrar (predictWith). Devuelve el coeficiente y la comparación en test.
export function measure(fit, test) {
  const f = fitNormal('basketball', fit);
  const { coef, n: fitB2b } = restCoef(adjust(fit, f));
  const base = adjust(test, f), arm = withRest(base, coef);
  const rows = (ps) => ps.map((p) => ({ id: p.id, t: p.t, l: lossesOf('basketball', p).main.l }));
  const [A, B] = [rows(base), rows(arm)];
  const mean = (rs) => rs.reduce((s, r) => s + r.l, 0) / rs.length;
  const bt = bootLoss(A, B);
  const hit = base.map((p, i) => ({ x: xOf(p), a: A[i].l, b: B[i].l })).filter((r) => r.x);
  return { coef, fitN: fit.length, fitB2b, n: test.length, b2b: hit.length, without: r4(mean(A)), logloss: r4(mean(B)),
    diff: r4(bt.mean), lo: r4(bt.lo), hi: r4(bt.hi), b2bDiff: hit.length ? r4(hit.reduce((s, r) => s + r.b - r.a, 0) / hit.length) : 0,
    adopt: bt.mean < 0 && bt.hi < 0 };
}

async function main([league = 'nba']) {
  globalThis.fetch = cacheOnlyFetch();
  const { getPastSeason, getSeasonResults } = await import('../lib/espn.mjs');
  const seasons = {};
  for (let back = 1; back <= 4; back++) {
    const s = await getPastSeason(league, back);
    seasons[s.season] = s.results;
  }
  const years = Object.keys(seasons).map(Number).sort((a, b) => a - b); // la más vieja solo da los ratings iniciales
  const last = years.at(-1);
  // Vigente: lo jugado hasta la descarga, sin lo que ya está en la anterior (getSeasonResults la suma si la vigente es corta).
  const old = new Set(seasons[last].map((r) => r.id));
  seasons[last + 1] = (await getSeasonResults(league)).filter((r) => !old.has(r.id));
  const pr = (y) => predictWith('basketball', seasons[y - 1], seasons[y].map((g) => ({ ...g, league }))).map((p) => ({ ...p, id: `${y}:${p.id}` }));
  const fitYears = years.slice(1, 3), testYears = [last, last + 1];
  const fit = fitYears.flatMap(pr);
  const per = Object.fromEntries(testYears.map((y) => [y, measure(fit, pr(y))]));
  const all = measure(fit, testYears.flatMap(pr));
  const e = { fit: fitYears, test: testYears, ...all, seasons: per };
  for (const [y, m] of [...Object.entries(per), ['juntas', all]]) {
    console.log(`${league} ${y}: coef ${m.coef} (ajuste ${fitYears.join('+')}, ${m.fitB2b} de ${m.fitN} con noche seguida); n=${m.n} (${m.b2b} con noche seguida) `
      + `log-loss ${m.without} → ${m.logloss} (Δ ${m.diff} [${m.lo}, ${m.hi}]; solo en esos partidos Δ ${m.b2bDiff})`);
  }
  console.log(all.adopt ? `entra: B2B.${league} = ${all.coef}` : 'no entra');
  const acc = JSON.parse(await readFile(OUT, 'utf8'));
  await writeFile(OUT, `${JSON.stringify({ ...acc, [league]: { ...acc[league], rest: e } }, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));

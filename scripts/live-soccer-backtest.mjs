// Curva de goles del fútbol en vivo (GOAL_CURVE de public/live.js): ¿el ritmo por minuto le gana al lineal?
// Uso: NODE_USE_ENV_PROXY=1 node scripts/live-soccer-backtest.mjs [dir-de-caché]
// Datos: scoreboard de ESPN por año natural (`?dates=2025&limit=1000`, una petición por liga y año), que trae el
// minuto de cada gol en `details`. Ajusta la curva con 2024 y 2025 y la prueba en 2026 (fuera de muestra): P(Más) del
// total con `remaining` + `liveOver` en los minutos 15, 30, 45 (descanso), 60 y 75, líneas 1.5/2.5/3.5, con la misma
// media previa (la de los años de ajuste) en los dos brazos. Compara el log-loss lineal contra el de la curva, pareado
// por partido.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { remaining, liveOver, PRIOR } from '../public/live.js';

const LEAGUES = { epl: 'eng.1', esp: 'esp.1' }, FIT = [2024, 2025], TEST = [2026];
const dir = process.argv[2] ?? '.cache/live-soccer';
const MARKS = [15, 30, 45, 60, 75], LINES = [1.5, 2.5, 3.5];

async function load(key, year) {
  const file = `${dir}/${key}${year}.json`;
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { /* sin caché: a ESPN */ }
  const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${LEAGUES[key]}/scoreboard?dates=${year}&limit=1000`);
  if (!res.ok) throw new Error(`ESPN ${res.status} ${key} ${year}`);
  const json = await res.json();
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(json));
  return json;
}
// Partido terminado en 90' → segundos de cada gol (el añadido viene topado en 2700 / 5400, como el reloj en vivo).
const goalsOf = (json) => (json.events ?? []).map((e) => e.competitions?.[0]).filter((c) => c?.status?.type?.completed && c.status.period <= 2)
  .map((c) => ({ total: c.competitors.reduce((t, x) => t + Number(x.score), 0), secs: (c.details ?? []).filter((d) => d.scoringPlay).map((d) => Number(d.clock?.value)) }))
  .filter((m) => m.secs.length === m.total && m.secs.every(Number.isFinite)); // sin goles que no cuadren con el marcador

// Parte acumulada de los goles al minuto 15, 30, 45 (con el añadido del 1.er tiempo), 60, 75 y 90:00 (sin el añadido final).
function curveOf(ms) {
  const all = ms.flatMap((m) => m.secs);
  return [900, 1800, 2700, 3600, 4500].map((s) => all.filter((x) => x <= s).length / all.length).concat(all.filter((x) => x < 5400).length / all.length);
}
const share = (curve, f) => { const pts = [0, ...curve], n = curve.length, i = Math.min(n - 1, Math.floor(f * n)); return pts[i] + (pts[i + 1] - pts[i]) * (f * n - i); };
const ll = (p, y) => -Math.log(y ? p : 1 - p);

const fit = [], test = [];
for (const key of Object.keys(LEAGUES)) {
  for (const y of FIT) fit.push(...goalsOf(await load(key, y)));
  for (const y of TEST) test.push(...goalsOf(await load(key, y)));
}
const curve = curveOf(fit), mean = fit.reduce((t, m) => t + m.total, 0) / fit.length;
const diffs = [], by = new Map();
let lin = 0, cur = 0, n = 0;
for (const m of test) {
  let d = 0;
  for (const mark of MARKS) {
    const f = mark / 90, current = m.secs.filter((s) => s <= mark * 60).length;
    for (const line of LINES) {
      const y = m.total > line;
      const p = (w) => liveOver('count', current, remaining({ current, progress: w, mean, variance: mean, prior: PRIOR.total }), line);
      const a = ll(p(f), y), b = ll(p(share(curve, f)), y);
      lin += a; cur += b; n++; d += a - b;
      const k = by.get(mark) ?? [0, 0, 0]; k[0] += a; k[1] += b; k[2]++; by.set(mark, k);
    }
  }
  diffs.push(d / (MARKS.length * LINES.length));
}
const md = diffs.reduce((t, x) => t + x, 0) / diffs.length;
const se = Math.sqrt(diffs.reduce((t, x) => t + (x - md) ** 2, 0) / (diffs.length - 1) / diffs.length);
const r = (x, d = 4) => Number(x.toFixed(d));
console.log(JSON.stringify({ fit: fit.length, test: test.length, mean: r(mean, 3), curve: curve.map((x) => r(x, 3)), testCurve: curveOf(test).map((x) => r(x, 3)),
  rows: n, logLoss: { linear: r(lin / n), curve: r(cur / n) }, paired: { diff: r(md), se: r(se) },
  byMinute: Object.fromEntries([...by].map(([k, v]) => [k, { linear: r(v[0] / v[2]), curve: r(v[1] / v[2]) }])) }, null, 1));

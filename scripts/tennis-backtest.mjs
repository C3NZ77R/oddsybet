// Backtest de las ligas de tenis de mujeres: escribe las claves `wta` y `wta125` de docs/accuracy.json (las demás no se
// tocan; ATP y Challenger los mide scripts/backtest.mjs, de donde salen predictAtp, scoreAtp y formBaseline).
// Uso: node scripts/tennis-backtest.mjs [wta] [wta125] (sin argumentos, las dos). Sin red: solo lee data/.
//   wta: el Elo recorre la historia de ESPN desde 2018 y se mide en 2026, igual que el ATP. ESPN mezcla los WTA 125 en su
//     feed: la medida los incluye y, aparte, se informa la del circuito grande solo (tour), cruzando con LiveScore.
//   wta125: con el Elo de la WTA más los 125 que solo trae LiveScore (como producción: lib/markets.mjs); se mide desde
//     mayo de 2026 solo en partidos del WTA 125.
// La pendiente (slope) que aplana la P del Elo es móvil (lib/tennis-slope.mjs): se reajusta con los últimos ~6 meses y
// queda en 1 si no le gana a la p cruda en una cola reservada. slope es la de hoy; las métricas, con la de cada semana.
// El trabajo semanal corre este script y `backtest.mjs atp challenger`: las cuatro ligas refrescan su pendiente.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { predictAtp, scoreAtp, formBaseline } from './backtest.mjs';
import { eloSnapshot, finished, uniqueById, normName, nuevoElo, resurface } from '../lib/tennis.mjs';
import { circuitSnapshot, mergedHistory } from '../lib/challenger.mjs';
import { rollingSlope, walkSlope } from '../lib/tennis-slope.mjs';

const OUT = new URL('../docs/accuracy.json', import.meta.url);
const SEASON = 2026, TEST = '2026-05-01', FIT = '2026-02-01';
const DAY = 86_400_000;
const r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 1e4) / 1e4;
const NOTE = 'La referencia es la forma: victorias de cada jugadora en las 52 semanas previas.';
const entry = (m, b, extra) => {
  const out = { ...extra, n: m.n, brier: r4(m.brier), logloss: r4(m.logloss), baseline: { brier: r4(b.brier), logloss: r4(b.logloss) } };
  return { ...out, publish: out.brier < out.baseline.brier };
};
const yearOf = (m) => new Date(m.date).getUTCFullYear();

// Partidos del WTA 125 según LiveScore, para reconocerlos en el feed de ESPN: día (±1) y apellidos de las dos jugadoras.
function in125() {
  const last = (n) => normName(n).split(' ').at(-1);
  const keys = new Set();
  for (const m of circuitSnapshot('women').rows) {
    if (m.level !== 'wta125' || !m.a.name || !m.b.name) continue;
    const d = Math.floor(Date.parse(m.date) / DAY), pair = [last(m.a.name), last(m.b.name)].sort().join('|');
    for (const k of [d - 1, d, d + 1]) keys.add(`${k}|${pair}`);
  }
  return (m) => keys.has(`${Math.floor(Date.parse(m.date) / DAY)}|${[last(m.a.name), last(m.b.name)].sort().join('|')}`);
}

export async function wtaEntry() {
  const full = resurface(JSON.parse(await readFile(new URL('../data/wta-history.json', import.meta.url), 'utf8')).matches, 'wta');
  const matches = finished(uniqueById([...eloSnapshot('wta'), ...full]));
  const all = predictAtp(matches, (x) => yearOf(x) >= SEASON - 1, nuevoElo('wta'));
  const slope = rollingSlope(all), preds = walkSlope(all, Date.UTC(SEASON, 0, 1)); // cada semana, la pendiente que había
  const m = scoreAtp(preds), b = formBaseline(matches, SEASON);
  // Solo el circuito grande: los partidos de 2026 que no están en el WTA 125 de LiveScore (su snapshot cubre el año).
  const is125 = in125(), byId = new Map(full.map((x) => [x.id, x]));
  const tour = scoreAtp(preds.filter((p) => byId.has(p.id) && !is125(byId.get(p.id))));
  return { ...entry(m, b, { season: SEASON, slope: r2(slope) }), tour: { n: tour.n, brier: r4(tour.brier), logloss: r4(tour.logloss) },
    note: `Partidos de 2026 del feed de WTA de ESPN (incluye WTA 125). ${NOTE}` };
}

export async function wta125Entry() {
  const full = resurface(JSON.parse(await readFile(new URL('../data/wta-history.json', import.meta.url), 'utf8')).matches, 'wta');
  const matches = finished(uniqueById(mergedHistory(finished(uniqueById([...eloSnapshot('wta'), ...full])), circuitSnapshot('women').rows, { level: 'wta125', dedupe: true })));
  const main = (m) => m.level === 'wta125' || m.ls != null; // ls: el partido de ESPN que LiveScore tiene como WTA 125
  const test = (m) => main(m) && m.date >= TEST, fit = (m) => main(m) && m.date >= FIT && m.date < TEST;
  const all = predictAtp(matches, (m) => main(m) && m.date >= FIT, nuevoElo('wta125'));
  const slope = rollingSlope(all);
  return { ...entry(scoreAtp(walkSlope(all, Date.parse(TEST))), formBaseline(matches, null, { test, fit }), { season: SEASON, from: TEST, slope: r2(slope) }),
    note: `Partidos del WTA 125 desde mayo de 2026. ${NOTE}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ids = process.argv.length > 2 ? process.argv.slice(2) : ['wta', 'wta125'];
  const fresh = {};
  if (ids.includes('wta')) fresh.wta = await wtaEntry();
  if (ids.includes('wta125')) fresh.wta125 = await wta125Entry();
  for (const [id, a] of Object.entries(fresh)) {
    console.log(`${id}: ${a.n} partidos, Brier ${a.brier} (referencia ${a.baseline.brier}), log-loss ${a.logloss} (referencia ${a.baseline.logloss}), pendiente ${a.slope ?? 1}`
      + `${a.tour ? `, solo circuito grande ${a.tour.n} partidos con Brier ${a.tour.brier}` : ''} → ${a.publish ? 'se publica' : 'NO se publica'}`);
  }
  const old = JSON.parse(await readFile(OUT, 'utf8'));
  // Como scripts/backtest.mjs: cada liga se mezcla con lo que ya tenía (wta.markets es de scripts/tennis-markets-backtest.mjs).
  const merged = Object.fromEntries(Object.entries(fresh).map(([k, v]) => [k, { ...old[k], ...v }]));
  await writeFile(OUT, `${JSON.stringify({ ...old, ...merged }, null, 2)}\n`);
}

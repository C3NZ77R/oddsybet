// Apertura y cierre de la casa de ESPN en partidos ya jugados, para los laboratorios de mercado. Una petición por partido a la API de
// cuotas (7–40 KB), a lo sumo dos a la vez y guardada en .cache/espn: una corrida cortada sigue donde iba, y con 403 o 429 para.
// Uso: node scripts/lineas-fetch.mjs salida.json [registro.json] [liga…]   (ligas: su última temporada completa)
// Salida: { "<liga>:<id>": { t, h, a, home, away, close, open } } con las líneas sin margen (lib/book.mjs) y el marcador.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { leagueById } from '../public/leagues.js';
import { getPastSeason, mapLimit } from '../lib/espn.mjs';
import { lineFrom } from '../lib/book.mjs';
import { politeFetch } from './backtest.mjs';

const [salida, ...resto] = process.argv.slice(2), registro = resto[0]?.endsWith('.json') ? resto.shift() : null;
if (!salida) throw new Error('Uso: node scripts/lineas-fetch.mjs salida.json [registro.json] [liga…]');
const espn = politeFetch(globalThis.fetch, { dir: fileURLToPath(new URL('../.cache/espn/', import.meta.url)) });
globalThis.fetch = espn;
const juegos = new Map();
for (const r of registro ? JSON.parse(await readFile(registro, 'utf8')) : []) {
  const [id, source, liga, sport, inicio, , , , , , , , , , , x, , score] = r;
  if (source !== 'live' || sport === 'tennis' || !x?.mkt || !/^\d+-\d+$/.test(score ?? '')) continue;
  const [h, a] = score.split('-').map(Number); juegos.set(id.split(':').slice(0, 2).join(':'), { t: Number(inicio), h, a });
}
for (const liga of resto) for (const g of (await getPastSeason(liga, 1)).results) juegos.set(`${liga}:${g.id}`, { t: Date.parse(g.date) / 1000, h: g.homeScore, a: g.awayScore, home: g.homeId, away: g.awayId, neutral: g.neutral });
console.log(`${juegos.size} partidos`);
// La API de cuotas trae apertura y cierre con otra forma que el summary: se pasa a la de lineFrom.
const lado = (t) => { const de = (x) => x && { odds: x.moneyLine?.american }, h = (x) => x && { line: x.pointSpread?.american, odds: x.spread?.american }; return { ml: { open: de(t?.open), close: de(t?.close) }, sp: { open: h(t?.open), close: h(t?.close) } }; };
function comoSummary(o) {
  const [h, a] = [lado(o.homeTeamOdds), lado(o.awayTeamOdds)], tot = (k) => Object.fromEntries(['open', 'close'].map((m) => [m, o[m] && { line: o[m].total?.american, odds: o[m][k]?.american }])), emp = Object.fromEntries(['open', 'close'].map((m) => [m, o[m]?.draw && { odds: o[m].draw.american }]));
  return { ...o, moneyline: { home: h.ml, away: a.ml, ...(emp.close || emp.open ? { draw: emp } : {}) }, pointSpread: { home: h.sp, away: a.sp }, total: { over: tot('over'), under: tot('under') } };
}
const out = {}; let fallas = 0;
await mapLimit([...juegos], 2, async ([k, g]) => {
  const [liga, id] = k.split(':'), { sport, espn: slug } = leagueById(liga);
  for (let i = 0; i < 3 && !espn.blocked; i++) {
    try {
      const res = await fetch(`https://sports.core.api.espn.com/v2/sports/${sport}/leagues/${slug}/events/${id}/competitions/${id}/odds`);
      if (!res.ok) break;
      const items = ((await res.json()).items ?? []).filter((o) => !/live/i.test(o.provider?.name ?? '')).map(comoSummary), close = lineFrom(items), open = lineFrom(items, { open: true });
      if (close) out[k] = { ...g, close, open };
      return;
    } catch { await new Promise((r) => setTimeout(r, 4000)); } // se cayó la red un momento
  }
  fallas++;
});
await writeFile(salida, JSON.stringify(out));
console.log(`${Object.keys(out).length} con línea, ${fallas} sin respuesta${espn.blocked ? `; ESPN respondió ${espn.blocked} y se paró` : ''}`);

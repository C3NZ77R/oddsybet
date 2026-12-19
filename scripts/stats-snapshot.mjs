// Genera data/stats-<liga>.json con córners, tarjetas y árbitro por partido (summary de ESPN) de la temporada vigente
// y la anterior. Uso: node scripts/stats-snapshot.mjs [colombia] [--full]
// Incremental: conserva las filas que ya tiene y solo pide los partidos que faltan (o, con --full, todos). Una fila
// sin el campo ref (snapshot viejo) se vuelve a pedir. Los summaries van EN SERIE y con pausa: ESPN (Akamai) bloquea
// ráfagas. Se refresca a mano; getStatsHistory completa en vivo los partidos nuevos (ver LIVE_MAX en lib/corners.mjs).
import { readFileSync, writeFileSync } from 'node:fs';
import { leagueMatchIds, getMatchStats } from '../lib/corners.mjs';

const PAUSE_MS = 350;
const args = process.argv.slice(2);
const league = args.find((a) => !a.startsWith('--')) ?? 'colombia';
const full = args.includes('--full');
const file = new URL(`../data/stats-${league}.json`, import.meta.url);
let old = [];
try { old = JSON.parse(readFileSync(file, 'utf8')).rows ?? []; } catch {}
const kept = new Map(old.map((r) => [r.id, r]));

const year = new Date().getUTCFullYear();
const ids = new Map();
for (const q of [`season=${year - 1}`, '']) {
  const ms = await leagueMatchIds(league, q);
  console.log(q || 'vigente', ms.length);
  for (const m of ms) ids.set(m.id, m.date);
}
const todo = [...new Set([...ids.keys(), ...kept.keys()])].filter((id) => full || !kept.has(id) || !('ref' in kept.get(id)));
console.log('en snapshot', kept.size, 'por pedir', todo.length);
let ok = 0, fail = 0;
for (const id of todo) {
  const row = await getMatchStats(league, id).catch(() => undefined);
  if (row) kept.set(id, row), ok++;
  else if (row === undefined) fail++; // null: sin terminar o sin estadísticas; undefined: falló la petición
  await new Promise((r) => setTimeout(r, PAUSE_MS));
}
// Con muchas peticiones caídas el snapshot quedaría con huecos: mejor no escribir.
if (fail > Math.max(5, todo.length * 0.1)) throw new Error(`Fallaron ${fail} de ${todo.length} summaries: ESPN falló, no se escribe el snapshot`);
const rows = [...kept.values()].sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), rows }));
console.log('partidos', ids.size, 'pedidos bien', ok, 'fallidos', fail, 'filas', rows.length, 'con árbitro', rows.filter((r) => r.ref).length, rows[0]?.date, rows.at(-1)?.date);

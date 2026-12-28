// Genera data/titulares-<liga>.json: los diez titulares de cada partido, de los últimos 20 de cada equipo. El game log de ESPN no dice
// si un jugador salió de titular, y lib/props.mjs lo necesita (titularFactor). Uso: node scripts/titulares-snapshot.mjs [nba]
// Lo corre cada día .github/workflows/challenger.yml (trabajo opp). Sin
// refrescar, el último quinteto deja de usarse al día siguiente y el confirmado en unas dos semanas; la cuenta sigue, sin ese factor.
// Solo pide lo que falta en el archivo (dos páginas por partido nuevo, unas 30 al día), de a 2 y con espera ante 403/429
// (politeFetch). ESPN_CACHE=carpeta reusa lo ya bajado. Un partido sin sus dos quintetos completos se deja por fuera y se vuelve a pedir al día siguiente; si falla más del 10 %, sale con error y no toca el archivo.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getQuinteto, getSeasonResults, mapLimit } from '../lib/espn.mjs';
import { politeFetch } from './backtest.mjs';

export const POR_EQUIPO = 20; // el jugador necesita sus últimos 10 jugados: con 20 del equipo alcanza aunque se haya perdido varios

/** Los partidos que hay que tener: los últimos `n` de cada equipo, del más viejo al más nuevo. */
export function queHaceFalta(resultados, n = POR_EQUIPO) {
  const van = new Map(), ids = new Set(), orden = [...resultados].sort((a, b) => b.date.localeCompare(a.date));
  for (const r of orden) for (const t of [r.homeId, r.awayId]) { const k = van.get(t) ?? 0; if (k < n) { ids.add(String(r.id)); van.set(t, k + 1); } }
  return orden.filter((r) => ids.has(String(r.id))).reverse();
}

async function main(liga) {
  const polite = politeFetch(globalThis.fetch, { dir: process.env.ESPN_CACHE || mkdtempSync(join(tmpdir(), 'espn-')), timeoutMs: 20_000 });
  globalThis.fetch = polite;
  const archivo = new URL(`../data/titulares-${liga}.json`, import.meta.url);
  let ya = {};
  try { ya = JSON.parse(readFileSync(archivo, 'utf8')).juegos ?? {}; } catch {}
  const partidos = queHaceFalta(await getSeasonResults(liga)), faltan = partidos.filter((r) => !ya[r.id]);
  if (!partidos.length) throw new Error('ESPN no devolvió partidos');
  const nuevos = await mapLimit(faltan, 1, (r) => Promise.all([r.homeId, r.awayId].map((t) => getQuinteto(liga, r.id, t).catch(() => null))));
  const juegos = {}; let sin = 0;
  for (const r of partidos) { const q = ya[r.id] ?? nuevos[faltan.indexOf(r)]; if (Array.isArray(q) && q.length === 10) juegos[r.id] = q; else if (q?.[0] && q[1]) juegos[r.id] = [...q[0], ...q[1]].map(Number); else sin++; }
  if (sin > partidos.length * 0.1) throw new Error(`Sin quinteto en ${sin} de ${partidos.length} partidos`);
  const antes = Object.keys(ya), ahora = Object.keys(juegos);
  if (antes.length === ahora.length && ahora.every((id) => ya[id])) return console.log(`${liga}: sin partidos nuevos`);
  writeFileSync(archivo, `${JSON.stringify({ at: new Date().toISOString(), juegos })}\n`);
  console.log(`${liga}: ${ahora.length} partidos, ${faltan.length} pedidos, ${sin} sin quinteto`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv[2] ?? 'nba');

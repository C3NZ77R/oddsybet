// Cuándo nació cada tenista de la ATP y la WTA, para el término de edad del Elo (ELO.edad en lib/tennis.mjs). Sale de la ficha
// pública de ESPN, una petición por jugador y una sola vez: cada corrida pide solo a los que faltan, de a uno y con pausa.
// Escribe data/tenis-edades.json: { at, atp: { id: 'aaaa-mm-dd' | null }, wta }. null: ESPN no dice la fecha.
// Uso: node scripts/tennis-edades.mjs [cuántos=200]   (lo corre los lunes .github/workflows/challenger.yml)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { politeFetch } from './backtest.mjs';

const OUT = new URL('../data/tenis-edades.json', import.meta.url), J = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
/** Los que jugaron y aún no tienen ficha, primero los que más partidos llevan. */
export function faltan(partidos, ya = {}) {
  const n = new Map();
  for (const m of partidos) for (const p of [m.a, m.b]) if (/^\d+$/.test(p?.id ?? '') && !(p.id in ya)) n.set(p.id, (n.get(p.id) ?? 0) + 1);
  return [...n].sort((x, y) => y[1] - x[1]).map(([id]) => id);
}
/** La fecha de la ficha, o null si no viene o no es de alguien que pueda estar jugando (12 a 60 años). */
export function nacio(ficha, ahora = Date.now()) {
  const t = Date.parse(ficha?.dateOfBirth), anos = (ahora - t) / (365.25 * 86_400_000);
  return anos >= 12 && anos <= 60 ? new Date(t).toISOString().slice(0, 10) : null;
}
export async function completa(viejo, historia, pide, { max = 200, ahora = new Date() } = {}) {
  const out = { at: ahora.toISOString(), atp: { ...viejo.atp }, wta: { ...viejo.wta } };
  let quedan = max;
  for (const tour of ['atp', 'wta']) for (const id of faltan(historia[tour], out[tour]).slice(0, Math.max(0, quedan))) {
    quedan--;
    const r = await pide(`https://sports.core.api.espn.com/v2/sports/tennis/leagues/${tour}/athletes/${id}`);
    if (r.status === 404) { out[tour][id] = null; continue; }
    if (!r.ok) return { out, corte: r.status }; // 403 o 429: se guarda lo que haya y se sigue otro día
    out[tour][id] = nacio(await r.json(), +ahora);
  }
  return { out, corte: null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let viejo = {};
  try { viejo = J('../data/tenis-edades.json'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const pide = politeFetch(globalThis.fetch, { dir: fileURLToPath(new URL('../.cache/espn/', import.meta.url)), inFlight: 1, delayMs: 400 });
  const { out, corte } = await completa(viejo, { atp: J('../data/atp-history.json').matches, wta: J('../data/wta-history.json').matches }, pide, { max: Number(process.argv[2]) || 200 });
  writeFileSync(OUT, JSON.stringify(out));
  for (const t of ['atp', 'wta']) console.log(`${t}: ${Object.keys(out[t]).length} tenistas, ${Object.keys(out[t]).length - Object.keys(viejo[t] ?? {}).length} nuevos, ${Object.values(out[t]).filter((x) => !x).length} sin fecha`);
  if (corte) { console.error(`ESPN respondió ${corte}: se detuvo sin pedir más`); process.exitCode = 1; }
}

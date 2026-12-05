// Actualiza data/<circuito>-history.json (atp o wta): los partidos de singles terminados de los últimos 24 meses, con
// nombres, torneo y superficie, y los dobles de los últimos 120 días (para completar los «últimos 5» de un jugador).
// Es incremental: conserva lo que ya tenía el archivo y pide a ESPN solo desde el mes de su último partido hasta hoy; sin
// archivo, los 24 meses. Lo que aún falte lo trae getHistory en vivo.
// Uso: node scripts/tennis-snapshot.mjs [atp|wta …] (sin argumentos, los dos). Lo corre .github/workflows/challenger.yml
// cada lunes.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { TOURS, getMonth, getMonthDoubles, uniqueById, finished } from '../lib/tennis.mjs';
import { installPacedFetch } from './tennis-fetch.mjs';

const DAY = 86_400_000;
const DOUBLES_DAYS = 120;
const ym = (t) => new Date(t).toISOString().slice(0, 7).replace('-', '');
// Sin banderas ni fotos para achicar el archivo: la lista las toma del scoreboard y del ranking.
const slim = ({ a, b, ...m }) => ({ ...m, a: { ...a, flag: undefined, photo: undefined }, b: { ...b, flag: undefined, photo: undefined } });

// Une lo viejo con lo nuevo por id (gana lo nuevo), en orden de fecha y sin lo anterior a `from` (ms).
export const mergeMatches = (old, fresh, from) => finished(uniqueById([...old, ...fresh])).filter((m) => Date.parse(m.date) >= from);

export async function snapshot(tour, now = new Date()) {
  const out = new URL(`../data/${TOURS[tour].history}`, import.meta.url);
  let old = { matches: [], doubles: [] };
  try {
    old = JSON.parse(readFileSync(out, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // un archivo roto no se pisa: se arregla a mano
  }
  const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 23, 1);
  const last = Date.parse(old.matches?.at(-1)?.date) || from;
  const singles = [], doubles = [];
  for (let d = new Date(Date.UTC(new Date(Math.max(from, last)).getUTCFullYear(), new Date(Math.max(from, last)).getUTCMonth(), 1)); d <= now; d.setUTCMonth(d.getUTCMonth() + 1)) {
    const k = ym(d);
    const ms = await getMonth(k, tour);
    singles.push(...ms);
    if (now - Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) < DOUBLES_DAYS * DAY) doubles.push(...(await getMonthDoubles(k, tour)));
    console.log(tour, k, ms.length);
  }
  const matches = mergeMatches(old.matches ?? [], singles.map(slim), from);
  const pairs = mergeMatches(old.doubles ?? [], doubles, now - DOUBLES_DAYS * DAY);
  writeFileSync(out, JSON.stringify({ at: now.toISOString(), matches, doubles: pairs }));
  console.log(`${tour}: ${matches.length} partidos (${matches.length - (old.matches?.length ?? 0)} más que antes), ${pairs.length} dobles`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const net = installPacedFetch();
  for (const tour of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(TOURS)) {
    if (!TOURS[tour]) throw new Error(`Circuito desconocido: ${tour}`);
    try {
      await snapshot(tour);
    } catch (err) {
      console.error(`${tour}: ${err.message}${net.blocked() ? ` (ESPN respondió ${net.blocked()}: se detuvo sin pedir más)` : ''}`);
      process.exitCode = 1;
      if (net.blocked()) break;
    }
  }
}

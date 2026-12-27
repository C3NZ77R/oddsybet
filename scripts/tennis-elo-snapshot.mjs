// Genera data/<circuito>-elo.json (atp o wta): partidos de singles terminados desde 2018 hasta hace dos meses, en forma
// compacta y solo con lo que usa el Elo: [id, fecha, superficie, id A, id B, ganador 'a'|'b', sets "6-4 7-6", retiro 0|1,
// torneo, clasificación 0|1]. El torneo es la posición en `torneos` ([nombre, Grand Slam 0|1]): con él la superficie se
// recalcula al leer con la tabla de hoy (lib/surfaces.mjs) y no queda la que se adivinó el día que se bajó.
// Se solapa con data/<circuito>-history.json (24 meses, completo); getEloHistory deduplica por id.
// Uso: node scripts/tennis-elo-snapshot.mjs [atp|wta] (por defecto atp). Va de lo más reciente a lo más viejo, de a una
// petición con pausa y con cada mes guardado en .cache/espn/: si ESPN corta, lo bajado queda y otra corrida reanuda.
// shortcut: se refresca a mano; los meses nuevos los cubren el snapshot de 24 meses y getHistory en vivo.
import { writeFileSync } from 'node:fs';
import { TOURS, getMonth, uniqueById, finished } from '../lib/tennis.mjs';
import { installPacedFetch } from './tennis-fetch.mjs';

const tour = process.argv[2] ?? 'atp';
if (!TOURS[tour]) throw new Error(`Circuito desconocido: ${tour}`);
const FROM = Date.UTC(2018, 0, 1), FIRST = '201801';
const net = installPacedFetch();
const now = new Date();
const all = [];
let oldest = null;
for (let d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)); d >= FROM; d.setUTCMonth(d.getUTCMonth() - 1)) {
  const yyyymm = d.toISOString().slice(0, 7).replace('-', '');
  try {
    const ms = await getMonth(yyyymm, tour);
    console.log(tour, yyyymm, ms.length);
    all.push(...ms);
    oldest = yyyymm;
  } catch (err) {
    console.error(`${tour} ${yyyymm}: ${err.message}${net.blocked() ? ` (ESPN respondió ${net.blocked()})` : ''}`);
    process.exitCode = 1;
    break; // un hueco dañaría el Elo y una historia cortada también: el archivo solo se escribe completo
  }
}
const S = { hard: 'h', clay: 'c', grass: 'g' };
const torneos = [], sitio = new Map();
const torneoDe = (m) => { const k = `${m.tournament}|${m.slam}`; if (!sitio.has(k)) sitio.set(k, torneos.push([m.tournament, m.slam ? 1 : 0]) - 1); return sitio.get(k); };
const rows = finished(uniqueById(all)).map((m) => [m.id, m.date, S[m.surface], m.a.id, m.b.id, m.winner, m.sets.map((s) => `${s[0]}-${s[1]}`).join(' '), m.retired ? 1 : 0, torneoDe(m), /qualif/i.test(m.round ?? '') ? 1 : 0]);
if (oldest !== FIRST) console.error(`${tour}: faltan meses, no se escribe (otra corrida sigue desde lo guardado)`);
else if (rows.length) writeFileSync(new URL(`../data/${TOURS[tour].elo}`, import.meta.url), `${JSON.stringify({ at: now.toISOString(), from: oldest, torneos, rows })}\n`);
console.log(`${tour}: ${rows.length} partidos desde ${oldest}`);

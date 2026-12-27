// Actualiza los snapshots de LiveScore: data/challenger-elo.json (hombres: ATP Challenger y circuito ATP) y
// data/wta125-elo.json (mujeres: WTA 125, circuito WTA y Grand Slam). A lo que ya tiene cada archivo le suma los partidos
// terminados desde una semana antes de su último partido (por si LiveScore completó tarde algún día) hasta ayer. Nunca
// borra singles: LiveScore guarda ~1 año y lo más viejo solo vive aquí. Cada archivo trae:
//   rows    los singles que entran al Elo: [id, fecha, superficie, id A, id B, ganador, sets, retiro, torneo, nivel, ronda]
//           (la ronda, letra de RONDAS y puesto en el cuadro, «4.12»: lib/challenger.mjs; las de antes de diciembre de 2026 no la traen)
//   extra   singles que solo cuentan para los «últimos 5» (Grand Slam de hombres: el Elo del Challenger se calibró sin ellos)
//   doubles los dobles de los últimos 120 días, [id, fecha, superficie, [ids A], [ids B], ganador, sets, retiro, torneo]
//   names   id → nombre de cada jugador que aparece arriba
// Uso: node scripts/challenger-snapshot.mjs [men|women …] [--all] (sin circuito, los dos; --all rehace desde FROM, para
// llenar campos nuevos con los días que ya están en .cache/espn/). Lo corre .github/workflows/challenger.yml cada lunes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CIRCUITS, getCircuitDay, letterOf, roundLetter } from '../lib/challenger.mjs';
import { finished, uniqueById } from '../lib/tennis.mjs';
import { politeFetch } from './backtest.mjs';

const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url));
const FROM = Date.UTC(2025, 9, 1);
const DAY = 86_400_000;
const DOUBLES_DAYS = 120;
const S = { hard: 'h', clay: 'c', grass: 'g' };
const bogota = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).replaceAll('-', '');
const setsTxt = (m) => m.sets.map((s) => `${s[0]}-${s[1]}`).join(' ');

// Une las filas viejas con las nuevas por id (gana la nueva) y las ordena por fecha.
export const mergeRows = (old, fresh) => [...new Map([...old, ...fresh].map((r) => [r[0], r])).values()].sort((a, b) => a[1].localeCompare(b[1]));
const single = (m) => [m.id, m.date, S[m.surface], m.a.id, m.b.id, m.winner, setsTxt(m), m.retired ? 1 : 0, m.tournament, letterOf(m.level), ...(roundLetter(m) ? [roundLetter(m)] : [])];
const pair = (m) => [m.id, m.date, S[m.surface], m.a.ids, m.b.ids, m.winner, setsTxt(m), m.retired ? 1 : 0, m.tournament];

// Filas del snapshot a partir de lo viejo y de los días nuevos ({ singles, doubles } de getCircuitDay). now: para el corte de los dobles.
export function buildSnapshot(circuit, old, days, now = Date.now()) {
  const c = CIRCUITS[circuit];
  const singles = finished(uniqueById(days.flatMap((d) => d.singles))), doubles = finished(uniqueById(days.flatMap((d) => d.doubles)));
  const rows = mergeRows(old.rows ?? [], singles.filter((m) => c.elo.includes(m.level)).map(single));
  const extra = mergeRows(old.extra ?? [], singles.filter((m) => !c.elo.includes(m.level)).map(single));
  const cut = new Date(now - DOUBLES_DAYS * DAY).toISOString();
  const pairs = mergeRows(old.doubles ?? [], doubles.map(pair)).filter((r) => r[1] >= cut);
  const fresh = Object.fromEntries([...singles.flatMap((m) => [m.a, m.b]).map((p) => [p.id, p.name]),
    ...doubles.flatMap((m) => [m.a, m.b]).flatMap((p) => p.ids.map((id, i) => [id, p.name.split(' / ')[i]]))].filter(([, n]) => n));
  const used = new Set([...rows, ...extra].flatMap((r) => [r[3], r[4]]).concat(pairs.flatMap((r) => [...r[3], ...r[4]])));
  const names = Object.fromEntries(Object.entries({ ...old.names, ...fresh }).filter(([id]) => used.has(id)).sort(([a], [b]) => a.localeCompare(b)));
  return { rows, extra, doubles: pairs, names };
}

async function main(args) {
  const all = args.includes('--all');
  const circuits = args.filter((a) => !a.startsWith('--'));
  mkdirSync(CACHE, { recursive: true });
  globalThis.fetch = politeFetch(globalThis.fetch, { dir: CACHE });
  const now = Date.now();
  for (const circuit of circuits.length ? circuits : Object.keys(CIRCUITS)) {
    if (!CIRCUITS[circuit]) throw new Error(`Circuito desconocido: ${circuit}`);
    const out = new URL(`../data/${CIRCUITS[circuit].file}`, import.meta.url);
    let old = {};
    try {
      old = JSON.parse(readFileSync(out, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err; // un archivo roto no se pisa: se arregla a mano
    }
    const last = (old.rows ?? []).reduce((m, r) => (r[1] > m ? r[1] : m), '');
    const days = [];
    let failed = 0;
    for (let t = last && !all ? Date.parse(last) - 7 * DAY : FROM; bogota(t) <= bogota(now - DAY); t += DAY) {
      try {
        days.push(await getCircuitDay(bogota(t), circuit));
      } catch (err) {
        failed++;
        console.error(bogota(t), err.message);
      }
    }
    if (failed > 3) throw new Error(`${failed} días fallaron: no se escribe nada`); // LiveScore caído: mejor nada que huecos
    const snap = buildSnapshot(circuit, old, days, now);
    writeFileSync(out, `${JSON.stringify({ at: new Date(now).toISOString(), ...snap })}\n`);
    console.log(`${circuit}: partidos ${snap.rows.length} (${snap.rows.length - (old.rows?.length ?? 0)} nuevos), ${CIRCUITS[circuit].main} ${snap.rows.filter((r) => r[9] === 'c').length}, `
      + `extra ${snap.extra.length}, dobles ${snap.doubles.length}, nombres ${Object.keys(snap.names).length}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));

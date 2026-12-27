// Fotos de fútbol desde el marcador anual de ESPN (una petición por liga y año natural, no una por partido):
//  - data/stats-<liga>.json: córners, tarjetas, remates, remates al arco y faltas de cada partido, de la temporada anterior
//    en adelante. Lo que falte hasta hoy lo completa en vivo getStatsHistory (lib/corners.mjs).
//  - data/soccer-prior.json: nivel de cada equipo en las últimas temporadas terminadas (lib/soccer-prior.mjs).
// Uso: node scripts/soccer-snapshot.mjs [liga …]. Con refrescarlo una vez por temporada alcanza para el nivel; las fotos,
// una vez al mes. ESPN_CACHE=carpeta reusa lo ya bajado. Si una liga falla, su foto queda como estaba y sale con error.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leagueById } from '../public/leagues.js';
import { ratingsFromResults } from '../lib/ratings.mjs';
import { STAT_LEAGUES, filasDe, empacar } from '../lib/corners.mjs';
import { politeFetch } from './backtest.mjs';

export const PRIOR_LEAGUES = ['epl', 'laliga', 'seriea', 'bundesliga', 'ligue1', 'colombia', 'ucl'];
const MIN_PARTIDOS = 100; // una temporada con menos no da un nivel

// Nivel de una temporada: ataque y defensa de cada equipo en múltiplos de la media, sin peso por antigüedad.
export function nivelDe(rows) {
  const r = ratingsFromResults(rows, { sport: 'soccer', asOf: Infinity, halfLife: 1e9, now: Date.parse(rows.at(-1).date) });
  const avg = (r.avgHome + r.avgAway) / 2, r3 = (x) => Math.round(x * 1e3) / 1e3;
  return { hasta: rows.at(-1).date, teams: Object.fromEntries([...r.teams].map(([id, t]) => [id, [r3(t.gf / avg), r3(t.ga / avg)]])) };
}

if (import.meta.main) {
  const pedir = politeFetch(globalThis.fetch, { dir: process.env.ESPN_CACHE || mkdtempSync(join(tmpdir(), 'espn-')), inFlight: 2, timeoutMs: 60_000 });
  const ligas = process.argv.slice(2).length ? process.argv.slice(2) : [...new Set([...PRIOR_LEAGUES, ...STAT_LEAGUES])];
  const hoy = new Date(), Y = hoy.getUTCFullYear();
  const file = new URL('../data/soccer-prior.json', import.meta.url);
  let prior = {};
  try { prior = JSON.parse(readFileSync(file, 'utf8')).ligas ?? {}; } catch {}
  let mal = 0;
  for (const id of ligas) {
    try {
      const lg = leagueById(id), rows = new Map();
      for (let y = Y - 3; y <= Y; y++) {
        const res = await pedir(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.espn}/scoreboard?dates=${y}&limit=1000`);
        if (!res.ok) throw new Error(`ESPN respondió ${res.status} en ${y}`);
        for (const r of filasDe(await res.json(), id)) rows.set(r.id, r);
      }
      const all = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
      const temporadas = [...new Set(all.map((r) => r.season))].sort((a, b) => a - b), vigente = temporadas.at(-1);
      // Terminada: ya hay una más nueva, o lleva 25 días sin partidos (la liga colombiana acaba en diciembre).
      const parada = hoy - Date.parse(all.at(-1).date) > 25 * 86_400_000;
      if (PRIOR_LEAGUES.includes(id)) {
        prior[id] = temporadas.filter((y) => y < vigente || parada).slice(-3).map((y) => all.filter((r) => r.season === y && !r.aet)).filter((rs) => rs.length >= MIN_PARTIDOS)
          .map((rs) => ({ y: rs[0].season, ...nivelDe(rs) }));
      }
      const con = all.filter((r) => r.season >= vigente - 1 && !r.aet && r.corners);
      if (STAT_LEAGUES.includes(id)) writeFileSync(new URL(`../data/stats-${id}.json`, import.meta.url), JSON.stringify(empacar(con, hoy.toISOString())));
      console.log(id, 'partidos', all.length, 'con estadísticas', con.length, 'niveles', (prior[id] ?? []).map((n) => `${n.y} (${Object.keys(n.teams).length})`).join(' '), con.at(-1)?.date);
    } catch (err) {
      mal++;
      console.error(id, err.message);
    }
  }
  writeFileSync(file, `${JSON.stringify({ at: hoy.toISOString(), ligas: prior })}\n`);
  if (mal) process.exit(1);
}

// Genera data/opp-<liga>.json: por equipo y estadística, lo que permitió (v) frente a lo que esperaban los jugadores que lo
// enfrentaron (e, la media de sus 20 previos), con los game logs de todas las plantillas (temporada vigente y anterior,
// como getGamelog en producción) y cada partido con el peso de la vida media de OPP (h días). Uso: node scripts/opp-snapshot.mjs [nba]
// Lo corre cada día .github/workflows/challenger.yml (unas 1100 peticiones a ESPN, de a 2 y con espera ante 403/429:
// politeFetch). ESPN_CACHE=carpeta reusa lo ya bajado (p. ej. .cache/espn tras scripts/props-context-backtest.mjs --red).
// Si ESPN falla o devuelve menos del 90 % de plantillas, game logs o equipos, sale con error y no toca el archivo.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leagueById } from '../public/leagues.js';
import { fetchJson, getRoster, getGamelog, mapLimit } from '../lib/espn.mjs';
import { OPP, oppEvents, oppTotals } from '../lib/props.mjs';
import { politeFetch } from './backtest.mjs';

const polite = politeFetch(globalThis.fetch, { dir: process.env.ESPN_CACHE || mkdtempSync(join(tmpdir(), 'espn-')), timeoutMs: 20_000 });
globalThis.fetch = async (url, init) => { // lib/espn.mjs pide con el fetch global; un corte de red se reintenta
  for (let k = 1; ; k++) {
    try {
      return await polite(url, init);
    } catch (err) {
      if (k === 3) throw err;
    }
  }
};

const league = process.argv[2] ?? 'nba';
const lg = leagueById(league);
const cfg = OPP[league];
if (!lg || !cfg) throw new Error(`Sin factor de rival para ${league}`);
const teams = (await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/${lg.sport}/${lg.espn}/teams`))?.sports?.[0]?.leagues?.[0]?.teams ?? [];
const rosters = await mapLimit(teams, 2, (t) => getRoster(league, t.team.id).catch(() => null));
if (rosters.filter(Boolean).length < teams.length * 0.9) throw new Error('ESPN no devolvió las plantillas');
const athletes = rosters.flat().filter(Boolean);
const logs = await mapLimit(athletes, 2, (a) => getGamelog(league, a.id, null, { athlete: a }).catch(() => null));
if (logs.filter(Boolean).length < athletes.length * 0.9) throw new Error('ESPN no devolvió los game logs');
const at = Date.now(); // la vida media de OPP (h) cuenta hasta hoy
const totals = oppTotals(logs.filter(Boolean).flatMap((l) => oppEvents(l.games, cfg.stats)), { at, h: cfg.h });
if (Object.keys(totals).length < teams.length * 0.9) throw new Error('Faltan rivales en los game logs');
const r1 = (x) => Math.round(x * 10) / 10;
const out = Object.fromEntries(Object.entries(totals).map(([id, st]) => [id, Object.fromEntries(Object.entries(st).map(([s, t]) => [s, { v: r1(t.v), e: r1(t.e) }]))]));
writeFileSync(new URL(`../data/opp-${league}.json`, import.meta.url), `${JSON.stringify({ at: new Date(at).toISOString(), h: cfg.h ?? null, teams: out })}\n`);
console.log(`${league}: ${athletes.length} jugadores, ${Object.keys(out).length} rivales`);

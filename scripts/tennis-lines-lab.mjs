// Laboratorio de la línea de los mercados de games de tenis (ideas 24 y 30 de diciembre de 2026). No escribe nada.
//  1) Línea por media (lo de antes) contra línea por mediana (la más pareja), en total y hándicap de games: cuánto dijo
//     y cuánto cumplió el pick, y qué parte de los picks va a «Más» / al jugador A.
//  2) Pendiente del hándicap de games por liga (HCP_SLOPE de lib/markets.mjs): se ajusta en el periodo anterior y se
//     evalúa en el de prueba; se adopta solo si baja el log-loss fuera de muestra.
// Lo decidido con esto está en LINE_BY, LINE_BY_LEAGUE y HCP_SLOPE (lib/markets.mjs).
// Uso: node scripts/tennis-lines-lab.mjs (sin red: data/*.json). Tarda un par de minutos (matchDistFrom por cada p).
import { readFile } from 'node:fs/promises';
import { eloSnapshot, finished, uniqueById, matchDistFrom, shapeOf, resurface, nuevoElo } from '../lib/tennis.mjs';
import { challengerSnapshot, circuitSnapshot, calibrate, mergedHistory, circuitElo } from '../lib/challenger.mjs';
import { marketsFor, picksOf } from '../lib/markets.mjs';
import { publishable } from '../lib/pricing.mjs';
import { gradePick } from '../lib/picklog.mjs';
import { withElo } from './tennis-markets-backtest.mjs';

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const loss = (p, y) => -Math.log(Math.max(1e-12, y ? p : 1 - p));
const json = async (f) => JSON.parse(await readFile(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const acc = JSON.parse(await readFile(new URL('../docs/accuracy.json', import.meta.url), 'utf8'));
const year = (m) => new Date(m.date).getUTCFullYear();

const dists = new Map();
const distOf = (p, m, league) => { // con el centro y la forma del día de la liga (shapeOf), como producción
  const key = `${p}|${m.bestOf}|${m.slam}|${league}`;
  return dists.get(key) ?? dists.set(key, matchDistFrom(p, m.bestOf, { slam: m.slam, ...shapeOf(league, m.bestOf) })).get(key);
};
// Picks de total y hándicap de games de cada partido con esas opciones de línea: [{ market, side, p, won }].
function picks(rows, slope, over, league = LEAGUE) {
  const out = [];
  for (const { m, p } of rows) {
    const q = Math.round(calibrate(p, slope) * 100) / 100;
    const ms = publishable(marketsFor('tennis', { kind: 'tennis', dist: distOf(q, m, league) }, over));
    for (const k of picksOf('tennis', ms, { min: 0 })) {
      if (k.market !== 'ou_games' && k.market !== 'games_hcp') continue;
      const g = gradePick({ sport: 'tennis', market: k.market, side: k.side, line: k.line }, { sets: m.sets, winner: m.winner, retired: m.retired });
      if (g.status !== 'nula') out.push({ market: k.market, side: k.side, p: k.p, won: g.status === 'ganada' });
    }
  }
  return out;
}
const score = (ps, market, side = null) => {
  const a = ps.filter((k) => k.market === market && (side === null || k.side === side)), n = a.length, sum = (f) => a.reduce((s, k) => s + f(k), 0) / n;
  return { n, said: r4(sum((k) => k.p)), hit: r4(sum((k) => +k.won)), logloss: r4(sum((k) => loss(k.p, k.won))), side0: r4(sum((k) => +(k.side === 0))) };
};
const SLOPES = Array.from({ length: 31 }, (_, i) => 0.8 + i / 25); // 0.8 a 2
const logit = (p) => Math.log(p / (1 - p));
const fitSlope = (ps) => {
  const a = ps.filter((k) => k.market === 'games_hcp' && k.p > 0 && k.p < 1);
  const at = (k) => a.reduce((s, x) => s + loss(1 / (1 + Math.exp(-k * logit(x.p))), x.won), 0);
  return SLOPES.reduce((b, k) => (at(k) < at(b) ? k : b));
};

const atpMs = mergedHistory(uniqueById([...eloSnapshot(), ...resurface((await json('atp-history.json')).matches)]), challengerSnapshot());
const wtaMs = uniqueById([...eloSnapshot('wta'), ...resurface((await json('wta-history.json')).matches, 'wta')]);
// Challenger con la siembra por ranking y WTA 125 con el Elo de la WTA más los 125 de LiveScore, como producción.
const ch = uniqueById(challengerSnapshot()), w125 = finished(uniqueById(mergedHistory(finished(wtaMs), circuitSnapshot('women').rows, { level: 'wta125', dedupe: true })));
const is125 = (m) => m.level === 'wta125' || m.ls != null;
let LEAGUE = null; // la liga que se está midiendo
const LEAGUES = {
  atp: { ms: atpMs, elo: () => nuevoElo('atp'), fit: (m) => m.level !== 'challenger' && year(m) === 2025, test: (m) => m.level !== 'challenger' && year(m) === 2026 },
  wta: { ms: wtaMs, elo: () => nuevoElo('wta'), fit: (m) => year(m) === 2025, test: (m) => year(m) === 2026 },
  challenger: { ms: ch, elo: () => circuitElo('men', challengerSnapshot()), fit: (m) => m.level === 'challenger' && m.date < '2026-05-01' && m.date >= '2025-05-01', test: (m) => m.level === 'challenger' && m.date >= '2026-05-01' },
  wta125: { ms: w125, elo: () => nuevoElo('wta125'), fit: (m) => is125(m) && m.date < '2026-05-01' && m.date >= '2025-05-01', test: (m) => is125(m) && m.date >= '2026-05-01' },
};
const MEAN = { games: 'mean', hcp: 'mean' }, MEDIAN = { games: 'median', hcp: 'median' };
for (const [id, L] of Object.entries(LEAGUES)) {
  const slope = acc[id]?.slope ?? 1;
  LEAGUE = id;
  const [fit, test] = [withElo(L.ms, L.elo(), L.fit), withElo(L.ms, L.elo(), L.test)];
  console.log(`\n${id}: pendiente ${slope}, ajuste ${fit.length} partidos, prueba ${test.length}`);
  for (const [name, rows] of [['ajuste', fit], ['prueba', test]]) for (const [tag, lineBy] of [['media', MEAN], ['mediana', MEDIAN]]) {
    const ps = picks(rows, slope, { lineBy });
    console.log(`  ${name} ${tag.padEnd(8)} ou_games ${JSON.stringify(score(ps, 'ou_games'))}  games_hcp ${JSON.stringify(score(ps, 'games_hcp'))}`);
    if (tag === 'mediana') console.log(`  ${name} mediana  solo «Más» ${JSON.stringify(score(ps, 'ou_games', 0))}  solo «Menos» ${JSON.stringify(score(ps, 'ou_games', 1))}`);
  }
  for (const [tag, lineBy] of [['media', MEAN], ['mediana', MEDIAN]]) {
    const k = fitSlope(picks(fit, slope, { lineBy }));
    const [off, on] = [score(picks(test, slope, { lineBy }), 'games_hcp'), score(picks(test, slope, { lineBy, hcpSlope: k }), 'games_hcp')];
    console.log(`  hándicap (${tag}) pendiente ajustada ${r4(k)}: prueba sin ${JSON.stringify(off)} → con ${JSON.stringify(on)}`);
    // Diferencia de log-loss por pick (con − sin) y su error estándar: los mismos picks, solo cambia la p.
    const a = picks(test, slope, { lineBy }).filter((x) => x.market === 'games_hcp'), b = picks(test, slope, { lineBy, hcpSlope: k }).filter((x) => x.market === 'games_hcp');
    const d = a.map((x, i) => loss(b[i].p, b[i].won) - loss(x.p, x.won)), mu = d.reduce((s, x) => s + x, 0) / d.length;
    console.log(`    Δ log-loss ${mu.toFixed(5)} ± ${Math.sqrt(d.reduce((s, x) => s + (x - mu) ** 2, 0) / d.length / d.length).toFixed(5)}`);
  }
}

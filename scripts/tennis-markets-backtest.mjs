// Backtest de los mercados de tenis que salen como pick (ganador, primer set, hándicap y total de games, total de sets):
// cada partido se cotiza con el Elo de antes de jugarlo y los mismos pasos que producción (calibrate → matchDistFrom →
// marketsFor → picksOf) y el pick se califica con gradePick, el del registro. Compara la cadena sola (sigma 0, lo de antes
// de diciembre de 2026, con la ATP sin pendiente) con la forma del día (DAY_FORM) y la pendiente de cada liga en
// docs/accuracy.json (la ajusta scripts/backtest.mjs en el periodo anterior al de prueba: correrlo antes). Se mide en la
// misma prueba que ese script: ATP_SEASON y el Challenger desde CH_TEST.
// Escribe en docs/accuracy.json: atp.markets, challenger.markets y los tramos de _bins.tennis (el acierto histórico que
// muestra Mejores apuestas), sin tocar ou_set1 (scripts/tennis-set1-backtest.mjs).
// Uso: node scripts/tennis-markets-backtest.mjs (sin red: data/atp-elo.json, data/atp-history.json, data/challenger-elo.json).
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { finished, uniqueById, eloSnapshot, matchProb, eloStep, setDone, shortSets, matchDistFrom, DAY_FORM, resurface } from '../lib/tennis.mjs';
import { challengerSnapshot, calibrate, mergedHistory, circuitElo } from '../lib/challenger.mjs';
import { marketsFor, picksOf, LINE_BY_LEAGUE, HCP_SLOPE } from '../lib/markets.mjs';
import { publishable } from '../lib/pricing.mjs';
import { gradePick } from '../lib/picklog.mjs';

const OUT = new URL('../docs/accuracy.json', import.meta.url);
const ATP = new URL('../data/atp-history.json', import.meta.url);
export const ATP_SEASON = 2026, CH_TEST = '2026-05-01';
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const loss = (p, y) => -Math.log(Math.max(1e-12, y ? p : 1 - p));

// Partidos de prueba que el modelo sabe cotizar (terminados, sin retiro, sets completos), en orden, con la p de Elo
// previa: [{ m, p }].
export function withElo(matches, elo, inTest) {
  const out = [];
  for (const m of finished(matches)) {
    if (inTest(m) && !m.retired && !shortSets(m) && m.sets.length >= 2 && m.sets.every(setDone)) out.push({ m, p: matchProb(elo, m.a.id, m.b.id, m.surface) });
    eloStep(elo, m);
  }
  return out;
}

const dists = new Map();
const distOf = (p, m, sigma) => {
  const key = `${p}|${m.bestOf}|${m.slam}|${sigma}`;
  return dists.get(key) ?? dists.set(key, matchDistFrom(p, m.bestOf, { slam: m.slam, sigma })).get(key);
};

// Los picks de cada partido como los arma producción, calificados: [{ market, p, won }].
// league: la línea y la pendiente del hándicap de esa liga (LINE_BY_LEAGUE, HCP_SLOPE), como producción.
export function picksFor(rows, { slope, sigma, league }) {
  const out = [];
  for (const { m, p } of rows) {
    const q = Math.round(calibrate(p, slope) * 100) / 100; // a 2 decimales: la memo cubre toda la temporada
    const markets = publishable(marketsFor('tennis', { kind: 'tennis', dist: distOf(q, m, sigma) }, { lineBy: LINE_BY_LEAGUE[league], hcpSlope: HCP_SLOPE[league] }));
    for (const pick of picksOf('tennis', markets)) {
      const g = gradePick({ sport: 'tennis', market: pick.market, side: pick.side, line: pick.line }, { sets: m.sets, winner: m.winner, retired: m.retired });
      if (g.status !== 'nula') out.push({ market: pick.market, p: pick.p, won: g.status === 'ganada' });
    }
  }
  return out;
}

export function score(picks) {
  const by = {};
  for (const k of picks) {
    const a = (by[k.market] ??= { n: 0, said: 0, hit: 0, logloss: 0, brier: 0 });
    a.n++, (a.said += k.p), (a.hit += k.won), (a.logloss += loss(k.p, k.won)), (a.brier += (k.p - k.won) ** 2);
  }
  return Object.fromEntries(Object.entries(by).map(([k, a]) => [k, { n: a.n, said: r4(a.said / a.n), hit: r4(a.hit / a.n), logloss: r4(a.logloss / a.n), brier: r4(a.brier / a.n) }]));
}

// Tramos de 10 en 10 de la p del pick, como _bins de scripts/backtest.mjs (solo de 50 en adelante: un pick no baja de ahí).
export function binsOf(picks) {
  const by = {};
  for (const k of picks) {
    const b = ((by[k.market] ??= {})[Math.min(9, Math.floor(k.p * 10))] ??= { n: 0, said: 0, hit: 0 });
    b.n++, (b.said += k.p), (b.hit += k.won);
  }
  return Object.fromEntries(Object.entries(by).map(([k, bs]) => [k, Object.entries(bs).map(([i, b]) => ({ from: Number(i) * 10, n: b.n, said: r4(b.said / b.n), hit: r4(b.hit / b.n) }))]));
}

// Antes (cadena sola, pendiente vieja) y después (forma del día, pendiente de hoy) sobre los mismos partidos.
export function compare(rows, oldSlope, slope, league) {
  const after = picksFor(rows, { slope, sigma: DAY_FORM, league });
  return { slope, n: rows.length, before: score(picksFor(rows, { slope: oldSlope, sigma: 0, league })), after: score(after), picks: after };
}

async function main() {
  const old = JSON.parse(await readFile(OUT, 'utf8'));
  // El Elo ATP con el Challenger, como producción (lib/markets.mjs); solo se miden los partidos ATP.
  const atpMs = mergedHistory(uniqueById([...eloSnapshot(), ...resurface(JSON.parse(await readFile(ATP, 'utf8')).matches)]), challengerSnapshot());
  const atp = compare(withElo(atpMs, new Map(), (m) => m.level !== 'challenger' && new Date(m.date).getUTCFullYear() === ATP_SEASON), 1, old.atp?.slope ?? 1, 'atp');
  const ch = compare(withElo(uniqueById(challengerSnapshot()), circuitElo('men', challengerSnapshot()), (m) => m.level === 'challenger' && m.date >= CH_TEST),
    old.challenger?.slope ?? 1, old.challenger?.slope ?? 1, 'challenger');
  for (const [name, r] of [['atp', atp], ['challenger', ch]]) {
    console.log(`${name}: ${r.n} partidos de prueba, pendiente ${r.slope}, forma del día ${DAY_FORM}`);
    for (const k of Object.keys(r.after)) {
      const [b, a] = [r.before[k], r.after[k]];
      console.log(`  ${k.padEnd(10)} antes: dice ${b?.said} cumple ${b?.hit} log-loss ${b?.logloss} (n ${b?.n})  después: dice ${a.said} cumple ${a.hit} log-loss ${a.logloss} (n ${a.n})`);
    }
  }
  const entry = (r) => ({ n: r.n, slope: r.slope, dayForm: DAY_FORM, before: r.before, after: r.after });
  const fresh = JSON.parse(await readFile(OUT, 'utf8')); // releer justo antes: otros scripts escriben el mismo archivo
  const bins = binsOf([...atp.picks, ...ch.picks]);
  await writeFile(OUT, `${JSON.stringify({ ...fresh, atp: { ...fresh.atp, markets: entry(atp) }, challenger: { ...fresh.challenger, markets: entry(ch) },
    _bins: { ...fresh._bins, tennis: { ...fresh._bins?.tennis, ...bins } } }, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

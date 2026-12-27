// Backtest de los mercados de tenis que salen como pick (ganador, primer set, hándicap y total de games, total de sets):
// cada partido se cotiza con el Elo de antes de jugarlo y los mismos pasos que producción (calibrate → matchDistFrom →
// marketsFor → picksOf) y el pick se califica con gradePick, el del registro. Compara la cadena sola (sigma 0, lo de antes
// de diciembre de 2026, con la ATP sin pendiente) con la forma del día (DAY_FORM) y la pendiente de cada liga en
// docs/accuracy.json (la ajusta scripts/backtest.mjs en el periodo anterior al de prueba: correrlo antes). Se mide en la
// misma prueba que ese script: ATP_SEASON y el Challenger desde CH_TEST.
// Las ligas de mujeres se miden igual: la WTA en 2026 con el feed de ESPN (incluye los WTA 125 que ESPN mezcla, como
// scripts/tennis-backtest.mjs) y el WTA 125 de LiveScore desde CH_TEST. "Después" usa el centro del saque y la forma del día
// de cada liga (shapeOf). Donde difieren de 0.64 y DAY_FORM, prev mide lo que se publicaba con esas dos, y fixed el
// log-loss de Más/Menos games en líneas fijas (FIXED): el pick de games elige su línea con el propio modelo, así que un
// modelo que se pasa de games acierta más "Menos" de lo que dice y saca mejor log-loss de pick sin cotizar mejor una
// línea dada (la de Betano); fixed y said contra hit son lo que hay que mirar al mover el centro.
// Escribe en docs/accuracy.json: <liga>.markets de atp, challenger, wta y wta125 y los tramos de _bins.tennis (el acierto
// histórico que muestra Mejores apuestas), sin tocar ou_set1 (scripts/tennis-set1-backtest.mjs).
// Uso: node scripts/tennis-markets-backtest.mjs (sin red: lee data/).
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { finished, uniqueById, eloSnapshot, matchProb, eloStep, setDone, shortSets, matchDistFrom, DAY_FORM, shapeOf, resurface, nuevoElo } from '../lib/tennis.mjs';
import { challengerSnapshot, circuitSnapshot, calibrate, mergedHistory, circuitElo } from '../lib/challenger.mjs';
import { marketsFor, picksOf, LINE_BY_LEAGUE, HCP_SLOPE } from '../lib/markets.mjs';
import { publishable } from '../lib/pricing.mjs';
import { gradePick } from '../lib/picklog.mjs';

const OUT = new URL('../docs/accuracy.json', import.meta.url);
const ATP = new URL('../data/atp-history.json', import.meta.url);
const WTA = new URL('../data/wta-history.json', import.meta.url);
export const FIXED = [19.5, 20.5, 21.5, 22.5, 23.5, 24.5]; // líneas de games a tres sets
export const ATP_SEASON = 2026, CH_TEST = '2026-05-01';
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const loss = (p, y) => -Math.log(Math.max(1e-12, y ? p : 1 - p));

// Partidos de prueba que el modelo sabe cotizar (terminados, sin retiro, sets completos), en orden, con la p de Elo
// previa: [{ m, p }].
export function withElo(matches, elo, inTest) {
  const out = [];
  for (const m of finished(matches)) {
    if (inTest(m) && !m.retired && !shortSets(m) && m.sets.length >= 2 && m.sets.every(setDone)) out.push({ m, p: matchProb(elo, m.a.id, m.b.id, m.surface, Date.parse(m.date)) });
    eloStep(elo, m);
  }
  return out;
}

const dists = new Map();
const distOf = (p, m, sigma, c = 0.64) => {
  const key = `${p}|${m.bestOf}|${m.slam}|${sigma}|${c}`;
  return dists.get(key) ?? dists.set(key, matchDistFrom(p, m.bestOf, { slam: m.slam, sigma, c })).get(key);
};
// sigma y c del partido: fijos ({ sigma, c }) o los de la liga según el formato ({ league }).
const shapeFor = (m, { sigma, c, league }) => (league ? shapeOf(league, m.bestOf) : { sigma, c });

// Los picks de cada partido como los arma producción, calificados: [{ market, p, won }].
// league: el centro, la forma del día, la línea y la pendiente del hándicap de esa liga (shapeOf, LINE_BY_LEAGUE,
// HCP_SLOPE), como producción. line: la liga de la que se toman línea y pendiente del hándicap si no se pasa league.
export function picksFor(rows, { slope, line, ...shape }) {
  const out = [], lg = shape.league ?? line;
  for (const { m, p } of rows) {
    const q = Math.round(calibrate(p, slope) * 100) / 100; // a 2 decimales: la memo cubre toda la temporada
    const { sigma, c } = shapeFor(m, shape);
    const markets = publishable(marketsFor('tennis', { kind: 'tennis', dist: distOf(q, m, sigma, c) }, { lineBy: LINE_BY_LEAGUE[lg], hcpSlope: HCP_SLOPE[lg] }));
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

// Lo que no depende de qué línea elige el modelo, en los partidos a tres sets: log-loss de Más/Menos games en FIXED, del
// total exacto de games y del marcador en sets, y la media de games dicha contra la real.
export function fixedFor(rows, { slope, ...shape }) {
  const a = { n: 0, logloss: 0, exact: 0, sets: 0, mean: 0, actual: 0 };
  for (const { m, p } of rows) {
    if (m.bestOf !== 3) continue;
    const { sigma, c } = shapeFor(m, shape), d = distOf(Math.round(calibrate(p, slope) * 100) / 100, m, sigma, c);
    const G = m.sets.reduce((s, x) => s + x[0] + x[1], 0), wa = m.sets.filter((x) => x[0] > x[1]).length;
    a.n++, (a.actual += G), (a.mean += d.games.reduce((s, v, k) => s + v * k, 0));
    a.logloss += FIXED.reduce((s, t) => s + loss(d.games.reduce((o, v, k) => (k > t ? o + v : o), 0), G > t), 0) / FIXED.length;
    a.exact -= Math.log(Math.max(1e-9, d.games[G] ?? 0));
    a.sets -= Math.log(Math.max(1e-9, d.sets[`${wa}-${m.sets.length - wa}`] ?? 0));
  }
  return { n: a.n, logloss: r4(a.logloss / a.n), exact: r4(a.exact / a.n), sets: r4(a.sets / a.n), mean: r4(a.mean / a.n), actual: r4(a.actual / a.n) };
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

// Antes (cadena sola, pendiente vieja) y después (forma del día y centro de la liga, pendiente de hoy) sobre los mismos
// partidos. prev: con 0.64 y DAY_FORM, solo si la liga usa otros.
export function compare(rows, oldSlope, slope, league) {
  const after = picksFor(rows, { slope, league }), shape = shapeOf(league), old = { slope, sigma: DAY_FORM, c: 0.64, line: league };
  const moved = shape.c !== 0.64 || shape.sigma !== DAY_FORM;
  return { slope, n: rows.length, shape, before: score(picksFor(rows, { slope: oldSlope, sigma: 0, line: league })), after: score(after), picks: after,
    fixed: { ...(moved && { prev: fixedFor(rows, old) }), after: fixedFor(rows, { slope, league }) }, ...(moved && { prev: score(picksFor(rows, old)) }) };
}

async function main() {
  const old = JSON.parse(await readFile(OUT, 'utf8'));
  // El Elo ATP con el Challenger, como producción (lib/markets.mjs); solo se miden los partidos ATP.
  const atpMs = mergedHistory(uniqueById([...eloSnapshot(), ...resurface(JSON.parse(await readFile(ATP, 'utf8')).matches)]), challengerSnapshot());
  const atp = compare(withElo(atpMs, nuevoElo('atp'), (m) => m.level !== 'challenger' && new Date(m.date).getUTCFullYear() === ATP_SEASON), 1, old.atp?.slope ?? 1, 'atp');
  const ch = compare(withElo(uniqueById(challengerSnapshot()), circuitElo('men', challengerSnapshot()), (m) => m.level === 'challenger' && m.date >= CH_TEST),
    old.challenger?.slope ?? 1, old.challenger?.slope ?? 1, 'challenger');
  // WTA: el Elo de ESPN. WTA 125: ese Elo más los 125 que solo trae LiveScore, como producción (lib/markets.mjs).
  const wtaMs = finished(uniqueById([...eloSnapshot('wta'), ...resurface(JSON.parse(await readFile(WTA, 'utf8')).matches, 'wta')]));
  const wta = compare(withElo(wtaMs, nuevoElo('wta'), (m) => new Date(m.date).getUTCFullYear() === ATP_SEASON), old.wta?.slope ?? 1, old.wta?.slope ?? 1, 'wta');
  const w125Ms = finished(uniqueById(mergedHistory(wtaMs, circuitSnapshot('women').rows, { level: 'wta125', dedupe: true })));
  const w125 = compare(withElo(w125Ms, nuevoElo('wta125'), (m) => (m.level === 'wta125' || m.ls != null) && m.date >= CH_TEST), old.wta125?.slope ?? 1, old.wta125?.slope ?? 1, 'wta125');
  const all = [['atp', atp], ['challenger', ch], ['wta', wta], ['wta125', w125]];
  for (const [name, r] of all) {
    console.log(`${name}: ${r.n} partidos de prueba, pendiente ${r.slope}, centro ${r.shape.c}, forma del día ${r.shape.sigma}`);
    for (const [k, x] of Object.entries(r.fixed)) console.log(`  líneas fijas (${k}): log-loss ${x.logloss}, total exacto ${x.exact}, sets ${x.sets}, games ${x.mean} (real ${x.actual}, n ${x.n})`);
    for (const k of Object.keys(r.after)) {
      const [b, a] = [r.before[k], r.after[k]];
      console.log(`  ${k.padEnd(10)} antes: dice ${b?.said} cumple ${b?.hit} log-loss ${b?.logloss} (n ${b?.n})  después: dice ${a.said} cumple ${a.hit} log-loss ${a.logloss} (n ${a.n})`);
    }
  }
  const entry = (r) => ({ n: r.n, slope: r.slope, dayForm: r.shape.sigma, serve: r.shape.c, before: r.before, ...(r.prev && { prev: r.prev }), after: r.after, fixed: r.fixed });
  const fresh = JSON.parse(await readFile(OUT, 'utf8')); // releer justo antes: otros scripts escriben el mismo archivo
  const bins = binsOf(all.flatMap(([, r]) => r.picks));
  await writeFile(OUT, `${JSON.stringify({ ...fresh, ...Object.fromEntries(all.map(([k, r]) => [k, { ...fresh[k], markets: entry(r) }])),
    _bins: { ...fresh._bins, tennis: { ...fresh._bins?.tennis, ...bins } } }, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

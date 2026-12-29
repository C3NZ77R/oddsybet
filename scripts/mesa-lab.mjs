// Tenis de mesa: ¿la cuota sin la ganancia de la casa dice la verdad, y el reparto en sets que sale de ella también?
// Uso: node scripts/mesa-lab.mjs <carpeta>, con las muestras públicas de la fuente (*-matches.csv y *-winner-ticks.csv).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { precioDe, setsDe } from '../lib/ligapro.mjs';

const dir = process.argv[2]; if (!dir) { console.error('Falta la carpeta de las muestras'); process.exit(1); }
const csv = (f) => { const [h, ...r] = readFileSync(join(dir, f), 'utf8').trim().split(/\r?\n/).map((l) => l.split(',')); return r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
const filas = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith('-matches.csv'))) {
  const ticks = csv(f.replace('-matches', '-winner-ticks'));
  for (const m of csv(f)) {
    const casas = new Map();
    for (const t of ticks) if (t.match_id === m.match_id && t.price_at_utc <= m.kickoff_utc && !(casas.get(t.book)?.price_at_utc > t.price_at_utc)) casas.set(t.book, t);
    const x = precioDe({ books: [...casas.values()].map((t) => ({ markets: [{ market: 'winner', current: { home: +t.home_odds, away: +t.away_odds } }] })) });
    if (x && Math.max(+m.sets_home, +m.sets_away) === 3) filas.push({ p: x.p, s: `${m.sets_home}-${m.sets_away}` });
  }
}
const n = filas.length, pc = (x) => `${(100 * x).toFixed(1)} %`, gana = (f) => +f.s[0] > +f.s[2];
const mira = (l) => `${l.length} partidos, dicho ${pc(l.reduce((s, f) => s + Math.max(f.p, 1 - f.p), 0) / l.length)}, salió ${pc(l.filter((f) => (f.p >= 0.5) === gana(f)).length / l.length)}`;
console.log('Favorito:', mira(filas));
for (const [a, b] of [[0.5, 0.6], [0.6, 0.7], [0.7, 1]]) { const l = filas.filter((f) => Math.max(f.p, 1 - f.p) >= a && Math.max(f.p, 1 - f.p) < b); if (l.length) console.log(`  ${a}–${b}:`, mira(l)); }
for (const t of [3, 4, 5]) console.log(`${t} sets: dicho ${pc(filas.reduce((s, f) => s + Object.entries(setsDe(f.p)).reduce((q, [k, p]) => q + (+k[0] + +k[2] === t ? p : 0), 0), 0) / n)}, salió ${pc(filas.filter((f) => +f.s[0] + +f.s[2] === t).length / n)}`);

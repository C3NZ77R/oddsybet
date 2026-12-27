// Combinadas del mismo partido (lib/conjunta.mjs) contra multiplicar, en temporadas ya jugadas. Ideas 19, 23 y 33 de mercado.
// Uso: node scripts/combinadas-lab.mjs [futbol|basket|tenis]   Solo lee .cache/espn y data/ (sin red). Anota en docs/variantes.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getPastSeason } from '../lib/espn.mjs';
import { celdasFutbol, celdasTenis, conjunta } from '../lib/conjunta.mjs';
import { eloSnapshot, finished, resurface, setDone, shapeOf, shortSets, uniqueById } from '../lib/tennis.mjs';
import { challengerSnapshot, mergedHistory } from '../lib/challenger.mjs';
import { dosVentanas } from '../lib/pruebas.mjs';
import { normalOver } from '../public/betmath.js';
import { politeFetch, predict, predictAtp } from './backtest.mjs';
import { anota } from './examen.mjs';

const ll = (p, y) => -Math.log(Math.min(1 - 1e-9, Math.max(1e-9, y ? p : 1 - p)));
const media = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0) / xs.length;
const hechas = [];
// filas: { g, t, p (conjunta), q (producto), y }
function informa(idea, que, mercado, filas) {
  const ts = filas.map((f) => f.t).sort((a, b) => a - b), v = dosVentanas(filas.map((f) => ({ ...f, d: ll(f.p, f.y) - ll(f.q, f.y) })), ts[ts.length >> 1]), pc = (f) => (100 * media(filas, f)).toFixed(1);
  hechas.push({ idea, que, mercado, medida: 'log-loss', ...v });
  console.log(`${mercado.padEnd(52)} n ${String(filas.length).padStart(5)}  dijo ${pc((f) => f.p)}  multiplicar ${pc((f) => f.q)}  salió ${pc((f) => +f.y)}  Δ ${v.prueba.d.toFixed(4)} ± ${v.prueba.se.toFixed(4)} (z ${v.prueba.z}; antes ${v.ajuste.d.toFixed(4)})`);
}

const L = (lado) => ({ key: '1x2', lado }), G = (lado, linea) => ({ key: 'ou', lado, linea }), B = (lado) => ({ key: 'btts', lado });
const FUT = { 'gana local y Más 2.5': [L(0), G(0, 2.5)], 'gana visitante y Más 2.5': [L(2), G(0, 2.5)], 'gana local y ambos marcan': [L(0), B(0)], 'Más 2.5 y ambos marcan': [G(0, 2.5), B(0)],
  'local o empate y Menos 3.5': [{ key: 'dc', lado: 0 }, G(1, 3.5)], 'gana local, Más 1.5 y ambos marcan': [L(0), G(0, 1.5), B(0)] };
async function futbol() {
  const filas = Object.fromEntries(Object.keys(FUT).map((k) => [k, []]));
  for (const liga of ['epl', 'laliga', 'seriea', 'bundesliga', 'ligue1']) {
    const s = await Promise.all([1, 2, 3].map((b) => getPastSeason(liga, b)));
    for (const [games, prev] of [[s[1], s[2]], [s[0], s[1]]]) for (const r of predict('soccer', prev.results, games.results, { lg: { id: liga, sport: 'soccer' } })) {
      const c = celdasFutbol(r.model.lh, r.model.la, r.model.rho), t = Date.parse(games.results.find((g) => g.id === r.id).date);
      for (const [k, js] of Object.entries(FUT)) { const x = conjunta('soccer', c, js); filas[k].push({ g: `${liga}:${r.id}`, t, p: x.p, q: x.producto, y: conjunta('soccer', [[r.homeScore, r.awayScore, 1]], js).p === 1 }); }
    }
  }
  for (const [k, f] of Object.entries(filas)) informa(19, 'contar los marcadores en vez de multiplicar', `fútbol, ${k}`, f);
}

const corr = (xs) => { const a = media(xs, (x) => x[0]), b = media(xs, (x) => x[1]), c = (f) => media(xs, f); return c((x) => (x[0] - a) * (x[1] - b)) / Math.sqrt(c((x) => (x[0] - a) ** 2) * c((x) => (x[1] - b) ** 2)); };
// P(X > a, Y > b) con normales de correlación r: integral sobre X.
const doble = (za, zb, r) => { let s = 0; const h = 0.05; for (let x = Math.max(-6, za) + h / 2; x < 6; x += h) s += Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * h * normalOver(r * x, Math.sqrt(1 - r * r), zb); return s; };
async function basket() {
  for (const liga of ['nba', 'wnba']) {
    const s = await Promise.all([1, 2, 3].map((b) => getPastSeason(liga, b))), por = [];
    for (const [games, prev] of [[s[1], s[2]], [s[0], s[1]]]) {
      const t = new Map(games.results.map((g) => [g.id, Date.parse(g.date)]));
      por.push(predict('basketball', prev.results, games.results).map((r) => ({ g: r.id, t: t.get(r.id), mu: r.model.mu, total: r.model.total, s: r.model.sigma, st: r.model.sigmaT, m: r.margin, pts: r.points })));
    }
    const z = (v) => v.map((r) => [(r.m - r.mu) / r.s, (r.pts - r.total) / r.st]), lados = (v) => [v.filter((r) => r.mu > 4), v.filter((r) => Math.abs(r.mu) <= 4), v.filter((r) => r.mu < -4)];
    const err = (v) => 1 / Math.sqrt(v.length);
    for (const [n, v] of por.map((v, i) => [`temporada ${i + 1}`, v])) console.log(`${liga} ${n}: correlación margen–total ${corr(z(v)).toFixed(3)} ± ${err(v).toFixed(3)} (n ${v.length}); local favorito ${lados(v).map((x) => `${corr(z(x)).toFixed(3)} ± ${err(x).toFixed(3)}`).join(' / parejo ')} (último: visitante favorito)`);
    const rho = corr(z(por[0])), casos = { 'gana local y Más': (r) => [r.mu, 1, 0], 'gana visitante y Más': (r) => [-r.mu, -1, 0], 'favorito −5.5 y Más': (r) => [Math.abs(r.mu), Math.sign(r.mu), 5.5] };
    // ρ de la primera temporada, medida en la segunda; la línea del total, la media del modelo.
    for (const [k, f] of Object.entries(casos)) {
      const filas = por.flat().map((r) => { const [mu, sg, l] = f(r), a = (l - mu) / r.s, linea = Math.floor(r.total) + 0.5, b = (linea - r.total) / r.st; return { g: r.g, t: r.t, p: doble(a, b, sg * rho), q: doble(a, b, 0), y: sg * r.m > l && r.pts > linea }; });
      informa(33, `margen y total con ρ ${rho.toFixed(2)}`, `${liga}, ${k}`, filas);
    }
  }
}

const T = { 'gana en 2 sets y Menos 21.5': (f) => [{ key: 'sets', nombre: f ? '2-0' : '0-2' }, { key: 'ou_games', lado: 1, linea: 21.5 }], 'gana y Más 21.5': (f) => [{ key: 'ml', lado: f ? 0 : 1 }, { key: 'ou_games', lado: 0, linea: 21.5 }],
  'gana el primer set y el partido': (f) => [{ key: 'first_set', lado: f ? 0 : 1 }, { key: 'ml', lado: f ? 0 : 1 }], 'gana −3.5 games y Menos 22.5': (f) => [{ key: 'games_hcp', lado: f ? 0 : 1, linea: -3.5 }, { key: 'ou_games', lado: 1, linea: 22.5 }] };
async function tenis() {
  const historia = resurface(JSON.parse(await readFile(new URL('../data/atp-history.json', import.meta.url), 'utf8')).matches);
  const ms = finished(uniqueById(mergedHistory(uniqueById([...eloSnapshot(), ...historia]), challengerSnapshot()))), por = new Map(ms.map((m) => [m.id, m]));
  const memo = new Map(), filas = Object.fromEntries(Object.keys(T).map((k) => [k, []]));
  for (const r of predictAtp(ms, (m) => m.level !== 'challenger' && m.date >= '2025-01-01')) {
    const m = por.get(r.id); if ((m.bestOf ?? 3) !== 3 || shortSets(m) || !m.sets?.length || !m.sets.every((s) => setDone(s))) continue;
    const p = Math.round((1 / (1 + Math.exp(-0.9 * Math.log(r.p / (1 - r.p))))) * 100) / 100, f = p >= 0.5, c = memo.get(p) ?? memo.set(p, celdasTenis(p, 3, shapeOf('atp', 3))).get(p); // 0.9: la pendiente que aplana el Elo, como en producción
    const s = m.sets, a = s.filter(([x, y]) => x > y).length, g = s.reduce((t, [x, y]) => t + x + y, 0), d = s.reduce((t, [x, y]) => t + x - y, 0), fin = [[a, s.length - a, g, d, s[0][0] > s[0][1], 1]];
    if (Math.max(a, s.length - a) !== 2) continue;
    for (const [k, js] of Object.entries(T)) { const x = conjunta('tennis', c, js(f)); filas[k].push({ g: m.id, t: r.t, p: x.p, q: x.producto, y: conjunta('tennis', fin, js(f)).p === 1 }); }
  }
  for (const [k, f] of Object.entries(filas)) informa(23, 'contar los finales en vez de multiplicar', `tenis ATP, favorito ${k}`, f);
}

if (process.argv[1]?.endsWith('combinadas-lab.mjs')) {
  globalThis.fetch = politeFetch(async () => new Response('{}', { status: 404 }), { dir: fileURLToPath(new URL('../.cache/espn/', import.meta.url)), delayMs: 0, tries: 1 });
  const TODAS = { futbol, basket, tenis };
  for (const k of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(TODAS)) await TODAS[k]();
  await anota('mercado', hechas);
}

// ¿Cuánto acierta quién gana y quién cubre en vivo en la NBA (basketEnVivo de public/live.js) al final de cada cuarto, contra mirar solo
// el marcador? Parte de lo que diría la app antes del partido con los ratings del día anterior. Ajuste en 2025-26, prueba en 2026-27.
// Uso: node scripts/live-nba-lab.mjs [--datos partidos.json]   Sin --datos baja de ESPN los marcadores por mes (a .cache/espn).
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { politeFetch } from './backtest.mjs';
import { antesDeCada, terminados } from './rachas-estudio.mjs';
import { basketEnVivo } from '../public/live.js';
import { normCdf } from '../public/betmath.js';
import { zPorGrupo } from '../lib/pruebas.mjs';

const suma = (xs) => xs.reduce((a, b) => a + b, 0), ARRANQUE = '2025-11-25', TEMPORADA = '2026-09'; // el primer mes calienta los ratings
async function baja() {
  const dir = fileURLToPath(new URL('../.cache/espn/', import.meta.url)); mkdirSync(dir, { recursive: true });
  const pide = politeFetch(globalThis.fetch, { dir, inFlight: 1, delayMs: 3000, tries: 1, timeoutMs: 45_000 }), ev = [];
  for (let d = new Date('2025-10-01'); d < new Date(); d.setUTCMonth(d.getUTCMonth() + 1)) {
    const r = await pide('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=' + d.toISOString().slice(0, 7).replace('-', '') + '&limit=300');
    if (!r.ok) throw new Error('ESPN respondió ' + r.status);
    ev.push(...(await r.json()).events ?? []);
  }
  const rs = terminados(ev, 'nba').sort((a, b) => a.date.localeCompare(b.date)), modelo = antesDeCada(rs, 'basketball', 'nba'), por = new Map(ev.map((e) => [String(e.id), e.competitions?.[0]]));
  return rs.flatMap((r) => {
    const x = modelo.get(r.id), q = (k) => (por.get(r.id)?.competitors.find((c) => c.homeAway === k)?.linescores ?? []).map((l) => Number(l.value)), hq = q('home'), aq = q('away');
    return x && hq.length >= 4 && aq.length >= 4 ? [{ id: r.id, d: r.date, hs: r.homeScore, as: r.awayScore, hq, aq, mu: x.mu, sigma: x.sigma }] : [];
  });
}
const i = process.argv.indexOf('--datos'), partidos = i > 0 ? JSON.parse(readFileSync(process.argv[i + 1], 'utf8')) : await baja();
const L = (p, y) => -Math.log(Math.max(1e-9, y ? p : 1 - p));
for (const [nombre, gs] of [['ajuste (2025-26)', partidos.filter((g) => g.d > ARRANQUE && g.d < TEMPORADA)], ['prueba (2026-27)', partidos.filter((g) => g.d >= TEMPORADA)]]) {
  const filas = gs.flatMap((g) => [1, 2, 3].map((q) => {
    const vivo = { progress: q / 4, home: { score: suma(g.hq.slice(0, q)) }, away: { score: suma(g.aq.slice(0, q)) } }, antes = normCdf(g.mu / g.sigma), linea = -Math.round(g.mu) + 0.5; // la línea pareja de la app
    return { g: g.id, gana: [basketEnVivo(vivo, antes), basketEnVivo(vivo, 0.55), g.hs > g.as], cubre: [basketEnVivo(vivo, antes, linea), basketEnVivo(vivo, 0.55, linea), g.hs - g.as + linea > 0] };
  }));
  for (const k of ['gana', 'cubre']) {
    const ll = (j) => suma(filas.map((r) => L(r[k][j], r[k][2]))) / filas.length, c = Array.from({ length: 10 }, () => [0, 0]);
    for (const r of filas) { const b = c[Math.min(9, Math.floor(r[k][0] * 10))]; b[0] += r[k][0]; b[1] += r[k][2] ? 1 : 0; }
    console.log(nombre, k, gs.length + ' partidos: con la previa ' + ll(0).toFixed(4) + ' (ECE ' + (suma(c.map((b) => Math.abs(b[0] - b[1]))) / filas.length).toFixed(3) + '), solo el marcador ' + ll(1).toFixed(4) + ', z ' + zPorGrupo(filas.map((r) => ({ g: r.g, d: L(r[k][0], r[k][2]) - L(r[k][1], r[k][2]), v: 0 }))).toFixed(2));
  }
}

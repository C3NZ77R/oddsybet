// ¿Cuánto aciertan los números del fútbol en vivo (futbolEnVivo de public/live.js)? 1X2, ambos marcan y más de 2.5 en los minutos
// 15, 30, 45, 60 y 75, contra lo que diría solo el marcador, y cuánto suman las tarjetas rojas y el efecto de ir ganando.
// Lo de antes del partido es lo que publica la app sin la línea de la casa, con los ratings del día anterior: nada mira el futuro.
// ROJA se ajustó en 2025 y VENTAJA (apagada) se vuelve a medir aquí con lo que salió de ese ajuste; 2026 es la prueba. z agrupada por partido (sus cinco cortes no son independientes).
// Uso: node scripts/live-futbol-lab.mjs [--datos partidos.json]   Sin --datos baja de ESPN 4 años de 6 ligas (~100 MB la primera vez,
// a .cache/espn) y los deja en .cache/live-futbol.json; con --datos usa ese archivo y no toca la red.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { politeFetch } from './backtest.mjs';
import { antesDeCada, terminados } from './rachas-estudio.mjs';
import { leagueById } from '../public/leagues.js';
import { futbolEnVivo } from '../public/live.js';
import { marketsFor } from '../lib/markets.mjs';
import { tuneSoccer } from '../lib/soccer-tune.mjs';
import { zPorGrupo } from '../lib/pruebas.mjs';

const LIGAS = ['epl', 'laliga', 'seriea', 'bundesliga', 'ligue1', 'colombia'], DESDE = 2023, MIDE = 2025, PRUEBA = '2026';
export const CORTES = [15, 30, 45, 60, 75];
const NADA = { roja: { menos: 1, mas: 1 }, ventaja: { gana: 1, pierde: 1 } };

/** Lo que publicaría la app antes del partido, con lo que lee futbolEnVivo. */
export function previaDe(modelo, liga) {
  const ms = marketsFor('soccer', tuneSoccer(modelo, liga)), p = (key, linea) => ms.find((m) => m.key === key && (linea == null || m.selections[0].line === linea)).selections.map((s) => s.p);
  const [local, empate, visitante] = p('1x2');
  return { local, empate, visitante, mas25: p('ou', 2.5)[0], ambos: p('btts')[0] };
}
/** details del marcador de ESPN → goles y rojas con su minuto (el añadido va con el 45 o el 90). null si no cuadran con el resultado. */
export function jugadasDe(c) {
  const [local, visita] = ['home', 'away'].map((k) => c.competitors.find((x) => x.homeAway === k)), goles = [], rojas = [];
  for (const d of c.details ?? []) if (!d.shootout && (d.scoringPlay || d.redCard)) {
    const t = parseInt(d.clock?.displayValue, 10); if (!Number.isFinite(t)) return null;
    (d.scoringPlay ? goles : rojas).push({ t: Math.min(t, 90), h: String(d.team?.id) === String(local.team?.id ?? local.id) });
  }
  const h = Number(local.score), a = Number(visita.score);
  return goles.length === h + a && goles.filter((g) => g.h).length === h ? { hs: h, as: a, goals: goles, reds: rojas } : null;
}
async function baja() {
  const dir = fileURLToPath(new URL('../.cache/espn/', import.meta.url)); mkdirSync(dir, { recursive: true });
  const pide = politeFetch(globalThis.fetch, { dir, inFlight: 1, delayMs: 5000, tries: 1, timeoutMs: 45_000 }), out = [];
  for (const id of LIGAS) {
    const lg = leagueById(id), ev = [];
    for (let y = DESDE; y <= new Date().getUTCFullYear(); y++) {
      const r = await pide('https://site.api.espn.com/apis/site/v2/sports/soccer/' + lg.espn + '/scoreboard?dates=' + y + '&limit=1000');
      if (!r.ok) throw new Error('ESPN respondió ' + r.status + ' en ' + id + ' ' + y);
      ev.push(...(await r.json()).events ?? []);
    }
    const rs = terminados(ev, id).sort((a, b) => a.date.localeCompare(b.date)), modelo = antesDeCada(rs, 'soccer', id), comp = new Map(ev.map((e) => [String(e.id), e.competitions?.[0]]));
    for (const r of rs) {
      if (r.date < String(MIDE) || !modelo.has(r.id) || comp.get(r.id)?.status?.period > 2) continue;
      const j = jugadasDe(comp.get(r.id)); if (j) out.push({ id: r.id, lg: id, d: r.date, antes: previaDe(modelo.get(r.id), id), ...j });
    }
  }
  writeFileSync(new URL('../.cache/live-futbol.json', import.meta.url), JSON.stringify(out));
  return out;
}

const L = (p, y) => -Math.log(Math.min(1 - 1e-9, Math.max(1e-9, y ? p : 1 - p)));
/** Un partido → una fila por corte: lo que ve futbolEnVivo y cómo terminó. */
export const filasDe = (g) => CORTES.map((t) => {
  const n = (xs, h) => xs.filter((x) => x.h === h && x.t <= t).length;
  return { g, vivo: { period: t <= 45 ? 1 : 2, progress: t / 90, home: { score: n(g.goals, true) }, away: { score: n(g.goals, false) }, reds: { home: n(g.reds, true), away: n(g.reds, false) } }, y: Math.sign(g.hs - g.as) };
});
/** Una variante sobre las filas → log-loss y calibración de cada mercado, y la pérdida de cada fila para comparar por pares. */
export function mide(filas, cuenta) {
  const m = {};
  for (const r of filas) {
    const p = cuenta(r), { score: h } = r.vivo.home, { score: a } = r.vivo.away, dos = r.g.hs > 0 && r.g.as > 0;
    const de = { '1x2': [-Math.log(Math.max(1e-9, [p.visitante, p.empate, p.local][r.y + 1])), [[p.local, r.y === 1], [p.empate, r.y === 0], [p.visitante, r.y === -1]]],
      ...(!(h && a) && { ambos: [L(p.ambos, dos), [[p.ambos, dos]]] }), ...(h + a < 3 && { mas25: [L(p.mas[2.5], r.g.hs + r.g.as > 2), [[p.mas[2.5], r.g.hs + r.g.as > 2]]] }) };
    for (const [k, [perdida, pares]] of Object.entries(de)) {
      const x = m[k] ??= { suma: 0, filas: [], cubos: Array.from({ length: 10 }, () => [0, 0, 0]) };
      x.suma += perdida; x.filas.push({ g: r.g.id, l: perdida });
      for (const [q, y] of pares) { const c = x.cubos[Math.min(9, Math.floor(q * 10))]; c[0]++; c[1] += q; c[2] += y ? 1 : 0; }
    }
  }
  return Object.fromEntries(Object.entries(m).map(([k, x]) => [k, { ll: x.suma / x.filas.length, filas: x.filas, ece: x.cubos.reduce((s, c) => s + Math.abs(c[1] - c[2]), 0) / x.cubos.reduce((s, c) => s + c[0], 0) }]));
}
export const zDe = (a, b) => zPorGrupo(a.filas.map((f, i) => ({ g: f.g, d: f.l - b.filas[i].l, v: 0 }))); // negativa = a es mejor

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--datos'), partidos = i > 0 ? JSON.parse(readFileSync(process.argv[i + 1], 'utf8')) : await baja();
  // Solo el marcador: los dos equipos con los mismos goles esperados, los de la liga.
  const plano = (g) => ({ local: 0.36, empate: 0.28, visitante: 0.36, mas25: g.mas25Liga, ambos: 0.52 });
  for (const lg of LIGAS) { const gs = partidos.filter((g) => g.lg === lg), m = gs.reduce((s, g) => s + g.antes.mas25, 0) / gs.length; for (const g of gs) g.mas25Liga = m; }
  const V = { marcador: (r) => futbolEnVivo(r.vivo, plano(r.g), NADA), previa: (r) => futbolEnVivo(r.vivo, r.g.antes, NADA), rojas: (r) => futbolEnVivo(r.vivo, r.g.antes), ventaja: (r) => futbolEnVivo(r.vivo, r.g.antes, { ventaja: { gana: 0.92, pierde: 1.09 } }) };
  for (const [nombre, gs] of [['ajuste (2025)', partidos.filter((g) => g.d < PRUEBA)], ['prueba (2026)', partidos.filter((g) => g.d >= PRUEBA)]]) {
    const filas = gs.flatMap(filasDe), r = Object.fromEntries(Object.entries(V).map(([k, f]) => [k, mide(filas, f)]));
    console.log('\n' + nombre + ': ' + gs.length + ' partidos');
    for (const k of ['1x2', 'ambos', 'mas25']) {
      console.log(k.padEnd(6), Object.entries(r).map(([n, x]) => n + ' ' + x[k].ll.toFixed(4) + ' (ECE ' + x[k].ece.toFixed(3) + ')').join(' · '));
      console.log('       z:', [['previa', 'marcador'], ['rojas', 'previa'], ['ventaja', 'rojas']].map(([a, b]) => a + ' contra ' + b + ' ' + zDe(r[a][k], r[b][k]).toFixed(2)).join(' · '));
    }
    const con = filas.map((f, j) => [f, j]).filter(([f]) => f.vivo.reds.home !== f.vivo.reds.away).map(([, j]) => j), solo = (x) => ({ filas: con.map((j) => x['1x2'].filas[j]) }), ll = (x) => (solo(x).filas.reduce((s, f) => s + f.l, 0) / con.length).toFixed(4);
    console.log('con uno menos (' + con.length + ' cortes): 1x2 sin contar la roja ' + ll(r.previa) + ', contándola ' + ll(r.rojas) + ', z ' + zDe(solo(r.rojas), solo(r.previa)).toFixed(2));
  }
}

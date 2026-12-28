// ¿Cuánto se mueven juntos los números de un jugador de la NBA, el total del partido y que su equipo gane? De aquí sale JUNTO (lib/conjunta.mjs),
// con lo que se cuentan las combinadas de un jugador y su partido. Se escoge con 2025-26 y se prueba con 2026-27, contra multiplicar.
// Uso: node scripts/junto-lab.mjs   Todo queda en .cache/espn vía politeFetch (la primera vez baja registros de 200 jugadores: varios minutos).
import { fileURLToPath } from 'node:url';
import { getGamelog, getPastSeason, getSeasonResults } from '../lib/espn.mjs';
import { JUNTO } from '../lib/conjunta.mjs';
import { zPorGrupo } from '../lib/pruebas.mjs';
import { normCdf, propLine } from '../public/betmath.js';
import { muestraNba } from './live-contexto-lab.mjs';
import { antesDeCada } from './rachas-estudio.mjs';

const CORTE = '2026-10-01', STATS = [['pts', 'normal'], ['reb', 'count'], ['ast', 'count']];
const corte = (p) => { let a = -6, b = 6; for (let i = 0; i < 45; i++) { const m = (a + b) / 2; if (normCdf(m) < p) a = m; else b = m; } return (a + b) / 2; };
const GL = [[0.9324695142, 0.1713244924], [0.6612093865, 0.360761573], [0.2386191861, 0.4679139346]].flatMap(([x, w]) => [[x, w], [-x, w]]);
/** P(X < h y Y < k) de dos campanas con correlación r. */
export function dosCampanas(h, k, r) {
  const s = GL.reduce((a, [x, w]) => { const t = (r * (x + 1)) / 2, q = 1 - t * t; return a + (w * Math.exp(-(h * h - 2 * t * h * k + k * k) / (2 * q))) / Math.sqrt(q); }, 0);
  return normCdf(h) * normCdf(k) + (s * r) / 2 / (2 * Math.PI);
}
/** Log-loss de los dos resultados a la vez. fila: { p, si, otro: { p, si } }. */
export function pierde({ p, si, otro }, r) {
  const ambos = dosCampanas(corte(p), corte(otro.p), r), q = si ? (otro.si ? ambos : p - ambos) : otro.si ? otro.p - ambos : 1 - p - otro.p + ambos;
  return -Math.log(Math.max(1e-6, q));
}

/** Una fila por jugador, estadística y partido, con 20 partidos antes como mínimo y la línea que habría salido ese día. */
async function filas() {
  const { ids } = await muestraNba(), nba = (r) => +r.homeId >= 1 && +r.homeId <= 30 && +r.awayId >= 1 && +r.awayId <= 30;
  const rs = [...new Map([...(await getPastSeason('nba', 1)).results, ...(await getSeasonResults('nba'))].filter(nba).map((r) => [r.id, r])).values()].sort((a, b) => a.date.localeCompare(b.date));
  const modelo = antesDeCada(rs, 'basketball', 'nba'), por = new Map(rs.map((r) => [r.id, r])), out = [];
  for (const id of ids) {
    const gs = []; for (const s of [2025, 2026, 2027]) gs.push(...(await getGamelog('nba', id, s, { athlete: { id } }).catch(() => ({ games: [] }))).games);
    gs.sort((a, b) => b.date.localeCompare(a.date));
    gs.forEach((g, i) => {
      const r = por.get(g.eventId), m = modelo.get(g.eventId), prueba = g.date >= CORTE, desde = prueba ? '2025-10-01' : '2024-10-01', antes = gs.slice(i + 1).filter((x) => x.date >= desde); // la temporada en curso y la anterior, como la app
      if (!r || !m || !(g.minutes > 0) || antes.length < 20) return;
      const linea = Math.floor(m.total) + 0.5, local = normCdf(m.mu / m.sigma), gana = r.homeScore > r.awayScore;
      const otros = { total: { p: 1 - normCdf((linea - m.total) / m.sigmaT), si: r.homeScore + r.awayScore > linea }, gana: g.home ? { p: local, si: gana } : { p: 1 - local, si: !gana } };
      for (const [stat, kind] of STATS) { const l = propLine(antes.map((x) => x.stats[stat]).filter((v) => v != null), kind, 'basketball'); if (l) for (const [con, otro] of Object.entries(otros)) out.push({ g: r.id, prueba, stat, con, p: l.pOver, si: g.stats[stat] > l.line, otro }); }
    });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const todas = await filas(), z = (xs, r) => zPorGrupo(xs.map((x) => { const d = pierde(x, r(x)) - pierde(x, 0); return { g: x.g, d, v: d * d }; })).toFixed(2), media = (xs, f) => xs.reduce((s, x) => s + f(x), 0) / xs.length;
  const mejor = (xs) => { let b = [Infinity, 0]; for (let r = -0.2; r <= 0.4; r += 0.01) { const v = media(xs, (x) => pierde(x, r)); if (v < b[0]) b = [v, r]; } return b[1].toFixed(2); };
  const de = (x) => JUNTO.nba[x.stat][x.con === 'total' ? 0 : 1];
  for (const [stat] of STATS) for (const con of ['total', 'gana']) {
    const xs = todas.filter((x) => x.stat === stat && x.con === con), a = xs.filter((x) => !x.prueba), t = xs.filter((x) => x.prueba), pc = (v) => (100 * v).toFixed(1);
    console.log(stat, 'y', con.padEnd(5), '| la mejor en el ajuste', mejor(a), 'y en la prueba', mejor(t), '| usamos', de(xs[0]), '| z contra multiplicar', z(a, de), z(t, de), '|', a.length, t.length, 'partidos de jugador | juntas en la prueba: salió', pc(media(t, (x) => +(x.si && x.otro.si))), 'decimos', pc(media(t, (x) => dosCampanas(corte(x.p), corte(x.otro.p), de(x)))), 'multiplicando', pc(media(t, (x) => x.p * x.otro.p)));
  }
  for (const [n, xs] of [['ajuste', todas.filter((x) => !x.prueba)], ['prueba', todas.filter((x) => x.prueba)]]) console.log('todas', n, 'z', z(xs, de), 'en', new Set(xs.map((x) => x.g)).size, 'partidos');
}

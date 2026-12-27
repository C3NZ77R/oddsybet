// Puerta de los mercados de conteo de fútbol (córners, tarjetas, remates, al arco, faltas y atajadas; lib/corners.mjs): ¿las tasas por
// equipo le ganan a decir siempre la media de la liga? Camina día a día (cada partido solo ve lo de antes, temporada actual y
// anterior) y mide el log-loss exacto de cuatro mercados: total, local, visita y quién saca más.
//
// Un mercado de una liga se publica si le gana a la media en las tres ventanas (2018-21, donde se eligió DOMINIO; 2022-23 y
// 2024 en adelante, que no se usaron para elegir nada) y si las dos últimas juntas pasan Holm al 5 % entre todo lo medido
// (OTRAS). El error estándar es el mayor de dos: por partido y por semana.
//
// Uso: node scripts/stats-backtest.mjs [liga …] [--stat corners] [--write]. Con todo son unos 80 marcadores anuales y varios
// minutos; ESPN_CACHE=carpeta reusa lo bajado. --write guarda data/stats-gate.json (solo con todas las ligas y estadísticas:
// Holm necesita la lista completa).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { leagueById } from '../public/leagues.js';
import { CONTEOS, DOMINIO, STAT_LEAGUES, STAT_MAX, expectedStat, filasDe, fitShape, sidesOf, statDist, statRates } from '../lib/corners.mjs';
import { poolRatings } from '../lib/pool.mjs';
import { dosColas, holm } from '../lib/pruebas.mjs';
import { mapLimit } from '../lib/espn.mjs';
import { politeFetch } from './backtest.mjs';

const DIA = 86_400_000;
export const PRIOR = 48, BURN = 100; // partidos ficticios en la media; partidos mínimos para empezar a predecir
export const VENTANAS = { ajuste: [2018, 2021], prueba: [2022, 2023], reciente: [2024, Infinity] };
export const MERCADOS = ['ou', 'home_ou', 'away_ou', '1x2'];
export const cutOf = (date) => Math.floor((Date.parse(date) - 6 * 3_600_000) / DIA) * DIA; // la víspera, como lib/markets.mjs

const nl = (p) => -Math.log(Math.max(p, 1e-9));
// Log-loss de lo que pasó en cada mercado.
export function perdidas(exp, [h, a], max) {
  const d = statDist(exp, max), [i, j] = [Math.min(max, h), Math.min(max, a)];
  return { ou: nl(d.total[i + j]), home_ou: nl(d.home[i]), away_ou: nl(d.away[j]), '1x2': nl(sidesOf(d.grid)[h > a ? 0 : h === a ? 1 : 2]) };
}

// Ventaja del local en goles esperados sobre la de un partido medio, con lo jugado antes de su corte. Se calcula una vez por
// partido: la usan todas las estadísticas.
function ventajas(rows) {
  const memo = new Map(), listas = new Map();
  return (r, liga) => listas.get(r.id) ?? listas.set(r.id, de(r, liga)).get(r.id);
  function de(r, liga) {
    const cut = cutOf(r.date);
    if (!memo.has(cut)) memo.clear(), memo.set(cut, poolRatings(leagueById(liga), [rows.filter((x) => !x.aet && x.season >= r.season - 1 && Date.parse(x.date) < cut)], { league: liga, asOf: cut }));
    const R = memo.get(cut), avg = (R.avgHome + R.avgAway) / 2, t = (id) => R.teams.get(id) ?? { gf: avg, ga: avg };
    const [h, a] = [t(r.homeId), t(r.awayId)];
    return R.avgHome * (h.gf / avg) * (a.ga / avg) - R.avgAway * (a.gf / avg) * (h.ga / avg) - (R.avgHome - R.avgAway);
  }
}

// Camina una liga: por partido, { season, date, id, dif: { mercado: log-loss del modelo − el de la media de liga } }.
export function camina(rows, stat, liga, { prior = PRIOR, mul = DOMINIO[stat] ?? 0, burn = BURN, ventaja = ventajas(rows) } = {}) {
  const con = rows.filter((r) => !r.aet && r[stat]), max = STAT_MAX[stat], theta = new Map(), out = [];
  let cut = null, tasas = null, media = null;
  for (const r of con) {
    if (cutOf(r.date) !== cut) {
      cut = cutOf(r.date);
      const h = con.filter((x) => x.season >= r.season - 1 && Date.parse(x.date) < cut);
      if (h.length < burn) { tasas = null; continue; }
      if (!theta.has(r.season)) theta.set(r.season, fitShape(h, stat, max)); // una vez por temporada
      tasas = statRates(h, stat, { prior });
      media = statRates(h, stat, { prior: Infinity });
    }
    if (!tasas) continue;
    const shape = theta.get(r.season), f = (R, m, dif) => perdidas(expectedStat(R, r.homeId, r.awayId, { shape, mul: m, dif }), r[stat], max);
    const [a, b] = [f(tasas, mul, mul ? ventaja(r, liga) : 0), f(media, 0, 0)];
    out.push({ season: r.season, date: r.date, id: r.id, dif: Object.fromEntries(MERCADOS.map((k) => [k, a[k] - b[k]])) });
  }
  return out;
}

// Media con el mayor de los errores estándar por partido y por semana.
export function resumen(xs) {
  const n = xs.length;
  if (n < 2) return { n, diff: null, se: null, z: null };
  const m = xs.reduce((s, x) => s + x.v, 0) / n;
  const se = Math.max(...[(x) => x.id, (x) => Math.floor(Date.parse(x.date) / (7 * DIA))].map((g) => {
    const por = new Map();
    for (const x of xs) por.set(g(x), (por.get(g(x)) ?? 0) + x.v - m);
    return Math.sqrt([...por.values()].reduce((s, e) => s + e * e, 0)) / n;
  }));
  const r5 = (x) => Math.round(x * 1e5) / 1e5;
  return { n, diff: r5(m), se: r5(se), z: Math.round((m / se) * 100) / 100 };
}
export const midePor = (filas) => Object.fromEntries(MERCADOS.map((k) => {
  const de = ([a, b]) => resumen(filas.filter((x) => x.season >= a && x.season <= b).map((x) => ({ id: x.id, date: x.date, v: x.dif[k] })));
  return [k, { ...Object.fromEntries(Object.entries(VENTANAS).map(([v, r]) => [v, de(r)])), fuera: de([VENTANAS.prueba[0], Infinity]) }];
}));

// En la misma auditoría se midieron otras 75 cosas de fútbol: las que no pasaron cuentan en Holm como cualquier otra (las que
// sí van adelante en la lista y no mueven el corte de las demás). Por eso quedan por fuera tres mercados con z de −3.4.
export const OTRAS = 32;

// medidas: { liga: { stat: midePor() } } → { liga: { stat: [claves que se publican] } }
export function puerta(medidas, alfa = 0.05, otras = OTRAS) {
  const todas = Object.entries(medidas).flatMap(([liga, de]) => Object.entries(de).flatMap(([stat, ks]) => Object.entries(ks).map(([k, m]) => ({ liga, stat, k, m }))));
  const pasa = holm([...todas.map((x) => (x.m.fuera.z == null ? 1 : dosColas(x.m.fuera.z))), ...Array(otras).fill(1)], alfa);
  const out = {};
  todas.forEach((x, i) => {
    const ks = ((out[x.liga] ??= {})[x.stat] ??= []);
    if (pasa[i] && Object.keys(VENTANAS).every((v) => x.m[v].diff < 0)) ks.push(`${x.stat}_${x.k}`);
  });
  return out;
}

// Una liga completa: lo medido y los parámetros de hoy de cada estadística.
export function mideLiga(liga, rows, stats) {
  const ventaja = ventajas(rows), vigente = rows.at(-1).season, medidas = {}, config = {};
  for (const stat of stats) {
    medidas[stat] = midePor(camina(rows, stat, liga, { ventaja }));
    config[stat] = { prior: PRIOR, mul: DOMINIO[stat], shape: fitShape(rows.filter((r) => !r.aet && r[stat] && r.season >= vigente - 1), stat, STAT_MAX[stat]) };
  }
  return { medidas, config };
}

if (!isMainThread && workerData?.liga) parentPort.postMessage(mideLiga(workerData.liga, workerData.rows, workerData.stats));

if (isMainThread && import.meta.main) {
  const args = process.argv.slice(2), write = args.includes('--write'), solo = args.includes('--stat') ? args[args.indexOf('--stat') + 1] : null;
  const pedidas = args.filter((a) => STAT_LEAGUES.includes(a)), ligas = pedidas.length ? pedidas : STAT_LEAGUES, stats = solo ? [solo] : CONTEOS;
  const pedir = politeFetch(globalThis.fetch, { dir: process.env.ESPN_CACHE || mkdtempSync(join(tmpdir(), 'espn-')), inFlight: 2, timeoutMs: 60_000 });
  const medidas = {}, config = {}, porLiga = [];
  for (const liga of ligas) {
    const filas = new Map(), lg = leagueById(liga);
    for (let y = 2017; y <= new Date().getUTCFullYear(); y++) {
      const res = await pedir(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.espn}/scoreboard?dates=${y}&limit=1000`);
      if (!res.ok) throw new Error(`${liga} ${y}: ESPN respondió ${res.status}`);
      for (const r of filasDe(await res.json())) filas.set(r.id, r);
    }
    porLiga.push([liga, [...filas.values()].sort((a, b) => a.date.localeCompare(b.date))]);
  }
  // Cada liga en su hilo, de a tres.
  await mapLimit(porLiga, 3, async ([liga, rows]) => {
    const r = await new Promise((ok, mal) => { new Worker(new URL(import.meta.url), { workerData: { liga, rows, stats } }).once('message', ok).once('error', mal); });
    medidas[liga] = r.medidas; config[liga] = r.config;
    for (const stat of stats) console.log(liga.padEnd(13), stat.padEnd(8), MERCADOS.map((k) => `${k} ${Object.keys(VENTANAS).map((v) => (r.medidas[stat][k][v].diff * 1e4).toFixed(0)).join('/')} z ${r.medidas[stat][k].fuera.z}`).join(' | '));
  });
  const publica = puerta(Object.fromEntries(ligas.map((l) => [l, medidas[l]])));
  console.log('\nse publican:');
  for (const [liga, de] of Object.entries(publica)) console.log(' ', liga.padEnd(13), Object.values(de).flat().join(' ') || 'nada');
  if (write) {
    if (pedidas.length || solo) throw new Error('--write necesita todas las ligas y estadísticas: Holm se corrige con la lista completa');
    const at = new Date().toISOString();
    const gate = Object.fromEntries(ligas.map((l) => [l, { at, ...Object.fromEntries(stats.map((s) => [s, { ...config[l][s], publish: publica[l][s], vsBase: medidas[l][s] }])) }]));
    writeFileSync(new URL('../data/stats-gate.json', import.meta.url), `${JSON.stringify(gate, null, 1)}\n`);
    console.log('\nescrito data/stats-gate.json');
  }
}

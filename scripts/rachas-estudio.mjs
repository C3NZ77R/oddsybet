// ¿Cuántas rachas siguen? Con k de los últimos 10 cumplidos, cuántas veces se cumplió el siguiente. Escribe
// data/rachas-estudio.json, que lee lib/app2/rachas.mjs y se muestra en la pantalla Rachas.
// Uso: node scripts/rachas-estudio.mjs [futbol] [basket] [jugadores] [tenis] [--cache carpeta] [--registros a.json,b.json]
// Sin nombres, todos; el que no se corre conserva lo guardado. Si ESPN corta (403), no se insiste: queda lo que se bajó
// completo y al volver a correr sigue desde ahí. --registros: juegos de jugadores ya guardados ({ data: { id: registro } }).
//
// Sin mirar el futuro: en cada partido la racha, la línea y la estimación de Oddsy salen solo de lo jugado antes.
//  - Fútbol y NBA: el marcador de ESPN (una petición por liga y año, o por mes en la NBA), partidos terminados de temporada.
//    La estimación es la del modelo sin la línea de la casa, con los ratings del día anterior y los dos últimos años.
//  - Tenis: data/<circuito>-elo.json y -history.json (ATP y WTA de ESPN desde 2018), sin red. 2018 solo calienta el Elo.
//  - Jugadores NBA: los que más veces lideraron a su equipo en la temporada PASADA, medidos en la ACTUAL (así no se
//    escogen por lo mismo que se mide). La línea es la de nuestro modelo con sus partidos anteriores.
// base = cada cuánto pasa eso siempre, en los mismos partidos. margen = 1,96 errores estándar agrupando por equipo o
// jugador y por partido (el mayor de los dos): los casos de un mismo equipo no son independientes.
// azar = qué tan seguido la pura suerte da unas rachas (8 de 10 o más, por cualquiera de los dos lados) que siguen tanto como las de
// verdad: se revuelve 2.000 veces el orden de los partidos de cada equipo o jugador. pesa = pasa la vara contando todos los mercados (Holm, 5 %).
// pagan = solo los casos cuya cuota justa con margen (public/betmath.js: price) da 1,70 o más. No son cuotas de Betano.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { politeFetch, cutOf } from './backtest.mjs';
import { EVENTOS, porEquipo, resultado, ultimos, cuantos, vistaTenis } from '../lib/app2/rachas.mjs';
import { normEvent, getGamelog } from '../lib/espn.mjs';
import { leagueById } from '../public/leagues.js';
import { ratingsFromResults, expected } from '../lib/ratings.mjs';
import { tuneSoccer } from '../lib/soccer-tune.mjs';
import { scoreGrid, RHO, halfLine, normalOver } from '../lib/pricing.mjs';
import { shrinkBtts } from '../lib/soccer-tune.mjs';
import { eloSnapshot, offlineForm, formRow, eloStep, matchProb, finished, uniqueById, matchDistFrom, shapeOf, LARGO } from '../lib/tennis.mjs';
import { azar, holm } from '../lib/pruebas.mjs';
import { calibrate } from '../lib/challenger.mjs';
import { price, propLine, NORMAL } from '../public/betmath.js';
import { STATS, statOf, unpackLog } from '../public/stats.js';

const OUT = new URL('../data/rachas-estudio.json', import.meta.url);
const DAY = 86_400_000, DESDE = 2021, NBA_DESDE = 2023;
export const CUOTA = 1.7, MINIMO = 200;
const LIGAS = ['epl', 'laliga', 'seriea', 'bundesliga', 'ligue1', 'colombia'];
const r4 = (x) => +x.toFixed(4), media = (xs, f) => xs.reduce((s, x) => s + f(x), 0) / xs.length;

// ---------- el conteo ----------
/** filas { quien, partido, k, w, p } → { casos, salio, modelo, margen }; con menos de MINIMO casos no hay número, solo cuántos fueron. */
export function resumen(filas) {
  const n = filas.length;
  if (n < MINIMO) return { casos: n, salio: null, modelo: null, margen: null };
  const m = media(filas, (r) => r.w);
  const error = (de) => { const c = new Map(); for (const r of filas) c.set(r[de], (c.get(r[de]) ?? 0) + r.w - m); const g = c.size; return g > 1 ? Math.sqrt(([...c.values()].reduce((s, x) => s + x * x, 0) * g) / (g - 1)) / n : 0; };
  return { casos: n, salio: r4(m), modelo: r4(media(filas, (r) => r.p)), margen: r4(1.96 * Math.max(error('quien'), error('partido'))) };
}
const tabla = (filas) => ({ filas: Array.from({ length: 11 }, (_, k) => ({ de10: k, ...resumen(filas.filter((r) => r.k === k)) })), alta: { desde: 8, ...resumen(filas.filter((r) => r.k >= 8)) } });
/**
 * ¿La racha dice algo que la estimación no sepa? En los partidos que llegan con 8 de los 10 anteriores (o con 2 o menos, donde el «no» también es
 * racha) se promedia lo que pasó menos lo esperado, y se compara con lo mismo tras revolver el orden de los partidos de cada equipo y volver a
 * contar las rachas. Así no engaña que uno sea bueno ni medir lo que sigue dentro de una lista corta. Un partido se mueve entero, con todas las
 * estadísticas del jugador. Los de línea se cuentan contra la línea que tenía cada partido.
 */
export function porAzar(filas, { veces = 2000, semilla = 20261227 } = {}) {
  const quienes = new Map(), dado = azar(semilla), LARGO_RACHA = 10;
  for (const f of filas) {
    if (f.lado === 'menos') continue; // es el mismo partido al revés
    const q = quienes.get(f.quien) ?? quienes.set(f.quien, { partidos: new Map(), cols: new Map() }).get(f.quien), c = f.serie ?? '';
    if (!q.cols.has(c)) q.cols.set(c, q.cols.size);
    (q.partidos.get(f.partido) ?? q.partidos.set(f.partido, { t: f.t ?? 0, celdas: [] }).get(f.partido)).celdas.push([q.cols.get(c), f.w, f.w - f.p, f.doble ? 1 : 0]);
  }
  const listas = [...quienes.values()].filter((q) => q.partidos.size > LARGO_RACHA).map(({ partidos, cols }) => { // en arreglos planos: son 200 millones de pasos
    const ps = [...partidos.values()].sort((x, y) => x.t - y.t).map((p) => p.celdas), todas = ps.flat(), desde = new Int32Array(ps.length + 1); ps.forEach((c, i) => { desde[i + 1] = desde[i] + c.length; });
    return { desde, orden: Int32Array.from(ps, (_, i) => i), col: Uint8Array.from(todas, (x) => x[0]), w: Uint8Array.from(todas, (x) => x[1]), resto: Float64Array.from(todas, (x) => x[2]), doble: Uint8Array.from(todas, (x) => x[3]),
      ult: new Uint8Array(cols.size * LARGO_RACHA), van: new Int32Array(cols.size), si: new Int32Array(cols.size) };
  });
  const mide = () => {
    let suma = 0, n = 0;
    for (const { desde, orden, col, w, resto, doble, ult, van, si } of listas) {
      van.fill(0); si.fill(0);
      for (let m = 0; m < orden.length; m++) for (let x = desde[orden[m]], fin = desde[orden[m] + 1]; x < fin; x++) {
        const c = col[x], i = c * LARGO_RACHA + (van[c] % LARGO_RACHA);
        if (van[c] >= LARGO_RACHA) { if (si[c] >= 8) { suma += resto[x]; n++; } else if (doble[x] && si[c] <= 2) { suma -= resto[x]; n++; } si[c] -= ult[i]; }
        ult[i] = w[x]; si[c] += w[x]; van[c]++;
      }
    }
    return n ? suma / n : null;
  };
  const real = mide(); if (real == null) return null;
  let iguales = 0;
  for (let v = 0; v < veces; v++) {
    for (const { orden } of listas) for (let i = orden.length - 1; i > 0; i--) { const j = Math.floor(dado() * (i + 1)), t = orden[i]; orden[i] = orden[j]; orden[j] = t; }
    if ((mide() ?? 0) >= real - 1e-9) iguales++;
  }
  return r4((iguales + 1) / (veces + 1));
}
/** Le pone pesa a cada mercado que tenga azar, contando todos los que se miraron. */
export function conPeso(deportes) {
  const ms = Object.values(deportes).flatMap((d) => Object.values(d?.mercados ?? {})).filter((m) => m.azar != null), pasa = holm(ms.map((m) => m.azar));
  ms.forEach((m, i) => { m.pesa = pasa[i]; });
  return deportes;
}
export const mercado = (filas) => ({ casos: filas.length, base: filas.length >= MINIMO ? r4(media(filas, (r) => r.w)) : null, ...tabla(filas),
  azar: filas.length >= MINIMO ? porAzar(filas) : null, pagan: tabla(filas.filter((r) => price(r.p).oddsy >= CUOTA)) });

/** Cada partido de `vistas` (del más nuevo al más viejo) con 10 anteriores → una fila (dos en los de línea: el más y el menos).
 *  pre(v) → { p, linea? } con lo que se sabía antes de ese partido, o null si no se evalúa. */
export function filasDe(quien, vistas, ev, pre, serie) { // serie: la estadística, cuando un mismo jugador trae varias
  const out = [];
  vistas.forEach((v, i) => {
    const x = pre(v);
    if (!x) return;
    for (const lado of ev.valor ? ev.lados : ['mas']) { // en los de sí o no, el «no» es la misma tabla al revés
      const w = resultado(v, ev, x.linea, lado), us = w == null ? null : ultimos(vistas.slice(i + 1), ev, { antes: v.t, linea: x.linea, lado });
      if (us) out.push({ quien, partido: v.id, k: cuantos(us), w: w ? 1 : 0, p: lado === 'mas' ? x.p : 1 - x.p, lado, serie, t: v.t, doble: ev.lados.length > 1 });
    }
  });
  return out;
}

// ---------- fuentes ----------
const SITE = 'https://site.api.espn.com/apis/site/v2/sports';
async function tablero(lg, dates) {
  const r = await fetch(`${SITE}/${lg.sport}/${lg.espn}/scoreboard?dates=${dates}&limit=1000`, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`ESPN respondió ${r.status} en ${lg.id} ${dates}`);
  return (await r.json()).events ?? [];
}
// Terminados de temporada (sin pretemporada ni Juego de las Estrellas), con la forma que leen los ratings.
const DE_NBA = (id) => Number(id) >= 1 && Number(id) <= 30;
export const terminados = (eventos, liga) => eventos.filter((e) => e.season?.type !== 1).map((e) => normEvent(e, liga))
  .filter((g) => /^STATUS_(FULL_TIME|FINAL)$/.test(g.status.name ?? '') && g.start && g.home.score != null && g.away.score != null && (liga !== 'nba' || (DE_NBA(g.home.id) && DE_NBA(g.away.id))))
  .map((g) => ({ id: g.id, date: g.start, homeId: g.home.id, awayId: g.away.id, homeScore: g.home.score, awayScore: g.away.score, neutral: g.neutral }));
const enOrden = (rs) => uniqueById(rs).sort((a, b) => a.date.localeCompare(b.date));

// ---------- estimación de Oddsy antes de cada partido ----------
/** Map id → modelo de expected() con los resultados anteriores al día del partido (y de los dos últimos años). */
export function antesDeCada(resultados, sport, liga) {
  const out = new Map(); let corte = null, ratings = null;
  for (const r of resultados) {
    const c = cutOf(r.date);
    if (c !== corte) { corte = c; ratings = ratingsFromResults(resultados.filter((x) => { const t = Date.parse(x.date); return t < c && t >= c - 730 * DAY; }), { sport, asOf: c, league: liga }); }
    if (Math.min(ratings.teams.get(r.homeId)?.gp ?? 0, ratings.teams.get(r.awayId)?.gp ?? 0) >= 5) out.set(r.id, expected(sport, ratings, r.homeId, r.awayId, { neutral: r.neutral, league: liga }));
  }
  return out;
}
const suma = (g, f) => g.reduce((s, fila, i) => s + fila.reduce((t, x, j) => (f(i, j) ? t + x : t), 0), 0);
function probFutbol(m, liga) { // lo mismo que marketsFor('soccer') para estos cuatro mercados
  const t = tuneSoccer(m, liga), g = scoreGrid(t.lh, t.la, { rho: t.rho ?? RHO });
  return { local: suma(g, (i, j) => i > j), visitante: suma(g, (i, j) => i < j), mas15: suma(g, (i, j) => i + j > 1.5), mas25: suma(g, (i, j) => i + j > 2.5), btts: shrinkBtts(suma(g, (i, j) => i > 0 && j > 0), t.btts) };
}

const dia = (ms) => new Date(ms).toISOString().slice(0, 10);
const rango = (rs) => ({ desde: rs.map((r) => r.date).sort()[0].slice(0, 10), hasta: rs.map((r) => r.date).sort().at(-1).slice(0, 10), partidos: rs.length });
const equipos = (rs) => new Set(rs.flatMap((r) => [r.homeId, r.awayId])).size;

async function futbol(hoy) {
  const filas = { gana: [], mas15: [], mas25: [], btts: [] }, todos = [], ligas = [];
  for (const id of LIGAS) {
    const lg = leagueById(id), ev = [];
    try { for (let y = DESDE; y <= hoy.getUTCFullYear(); y++) ev.push(...await tablero(lg, y)); } catch (e) { console.warn(`${id}: ${e.message}. No entra al estudio: solo ligas completas.`); continue; }
    ligas.push(id);
    const rs = enOrden(terminados(ev, id)), modelo = antesDeCada(rs, 'soccer', id), p = new Map([...modelo].map(([k, m]) => [k, probFutbol(m, id)]));
    todos.push(...rs);
    for (const [equipo, vistas] of porEquipo(rs)) for (const [k, evento] of Object.entries(EVENTOS.futbol))
      filas[k].push(...filasDe(`${id}-${equipo}`, vistas, evento, (v) => { const x = p.get(v.id); return x && { p: k === 'gana' ? x[v.casa ? 'local' : 'visitante'] : x[k] }; }));
    console.log(id, rs.length, 'partidos');
  }
  if (!ligas.length) throw new Error('ninguna liga completa');
  return { fuente: 'Marcadores de ESPN', ligas, ...rango(todos), sujetos: equipos(todos), mercados: Object.fromEntries(Object.entries(filas).map(([k, f]) => [k, mercado(f)])) };
}

async function basket(hoy, antes) {
  const lg = leagueById('nba'), ev = [];
  for (let d = new Date(Date.UTC(NBA_DESDE, 9, 1)); d <= hoy; d.setUTCMonth(d.getUTCMonth() + 1)) if (![6, 7, 8].includes(d.getUTCMonth())) ev.push(...await tablero(lg, dia(d).slice(0, 7).replace('-', '')));
  const rs = enOrden(terminados(ev, 'nba')), modelo = antesDeCada(rs, 'basketball', 'nba'), gana = [], total = [];
  for (const [equipo, vistas] of porEquipo(rs)) {
    gana.push(...filasDe(equipo, vistas, EVENTOS.basket.gana, (v) => { const m = modelo.get(v.id); if (!m) return null; const l = normalOver(m.mu, m.sigma, 0), a = normalOver(-m.mu, m.sigma, 0), p = l / (l + a); return { p: v.casa ? p : 1 - p }; }));
    total.push(...filasDe(equipo, vistas, EVENTOS.basket.total, (v) => { const m = modelo.get(v.id); if (!m) return null; const linea = halfLine(m.total); return { linea, p: normalOver(m.total, m.sigmaT, linea) }; }));
  }
  return { fuente: 'Marcadores de ESPN', ligas: ['nba'], ...rango(rs), sujetos: equipos(rs), mercados: { ...antes?.mercados, gana: mercado(gana), total: mercado(total) } };
}

// La temporada vigente de la NBA arranca en octubre: se miden sus partidos, con 20 anteriores como mínimo.
const inicioNba = (hoy) => Date.UTC(hoy.getUTCFullYear() - (hoy.getUTCMonth() < 9 ? 1 : 0), 9, 1);
const JUGADORES = 90;
async function jugadores(hoy, antes) {
  const inicio = inicioNba(hoy), logs = [];
  if (registros.length) for (const f of registros) logs.push(...Object.entries(JSON.parse(readFileSync(f, 'utf8')).data).map(([id, l]) => [id, unpackLog(l)]));
  else {
    const veces = new Map(), a = new Date(inicio);
    for (let m = 0; m < 9; m++) for (const e of await tablero(leagueById('nba'), `${a.getUTCFullYear() - 1 + (m > 2)}${String(((9 + m) % 12) + 1).padStart(2, '0')}`)) for (const c of e.competitions?.[0]?.competitors ?? []) for (const l of c.leaders ?? []) { const x = l.leaders?.[0]?.athlete?.id; if (x) veces.set(x, (veces.get(x) ?? 0) + 1); }
    for (const [id] of [...veces].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, JUGADORES)) logs.push([id, await getGamelog('nba', id, null, { athlete: { id } })]);
  }
  const filas = [], quienes = new Set(), juegos = new Set();
  for (const [id, log] of logs) { const f = filasJugador(id, log.games, inicio); if (f.length) quienes.add(id); filas.push(...f); for (const g of log.games) if (Date.parse(g.date) >= inicio) juegos.add(g.date); }
  const dias = [...juegos].sort();
  return { ...antes, mercados: { ...antes?.mercados, jugador: { fuente: 'Registros de juego de ESPN', ligas: ['nba'], sujetos: quienes.size, desde: dias[0].slice(0, 10), hasta: dias.at(-1).slice(0, 10), ...mercado(filas) } } };
}
/** Un jugador: cada estadística con mercado, en su línea de ese día. Solo partidos desde `inicio` con 20 anteriores. */
export function filasJugador(id, juegos, inicio) {
  const out = [];
  for (const d of STATS.basketball.filter((x) => x.market && !x.binary)) {
    const vistas = juegos.filter((g) => g.minutes !== 0).map((g) => ({ t: Date.parse(g.date), id: g.eventId, valor: statOf('basketball', d.key, g.stats) })).filter((v) => v.valor != null);
    const kind = NORMAL.has(d.key) ? 'normal' : 'count';
    out.push(...filasDe(id, vistas, EVENTOS.basket.jugador, (v) => {
      const prev = v.t >= inicio ? vistas.filter((x) => x.t < v.t).map((x) => x.valor) : [];
      const pl = prev.length >= 20 && prev.some(Boolean) ? propLine(prev, kind, 'basketball') : null;
      return pl && { linea: pl.line, p: pl.pOver };
    }, d.key));
  }
  return out;
}

async function tenis() {
  const filas = { gana: [], total: [] }, todos = [], quienes = new Set();
  for (const tour of ['atp', 'wta']) {
    const ms = finished(uniqueById([...eloSnapshot(tour), ...offlineForm(tour).singles])), elo = new Map(), pre = new Map(), dist = new Map();
    const juegos = (p) => { // línea más pareja del total de juegos a 3 sets, sin el estilo de cada jugador (centroDe); p en pasos de 1 punto (cada distribución cuesta ~100 ms)
      const q = Math.round(Math.max(p, 1 - p) * 100) / 100;
      if (!dist.has(q)) { const g = matchDistFrom(q, 3, { ...shapeOf(tour), c: shapeOf(tour).c + (LARGO[tour]?.nivel ?? 0) }).games, over = (l) => g.reduce((s, x, k) => (k > l ? s + x : s), 0); const linea = g.map((_, k) => k + 0.5).reduce((a, b) => (Math.abs(over(b) - 0.5) < Math.abs(over(a) - 0.5) ? b : a)); dist.set(q, { linea, p: over(linea) }); }
      return dist.get(q);
    };
    const de = new Map();
    for (const m of ms) {
      const n = Math.min(elo.get(m.a.id)?.n ?? 0, elo.get(m.b.id)?.n ?? 0), p = calibrate(matchProb(elo, m.a.id, m.b.id, m.surface));
      if (m.date >= '2019' && n >= 5) pre.set(m.id, p); // 2018 y los recién llegados: sin estimación, no se evalúan
      eloStep(elo, m);
      [m.a, m.b].forEach((x, i) => { const v = m.sets?.length ? vistaTenis(formRow(m, i)) : null; if (v) (de.get(x.id) ?? de.set(x.id, []).get(x.id)).push({ ...v, id: m.id, i }); });
    }
    for (const [id, vistas] of de) {
      vistas.reverse(); // finished los da del más viejo al más nuevo
      const a = filas.gana.length;
      filas.gana.push(...filasDe(`${tour}-${id}`, vistas, EVENTOS.tenis.gana, (v) => (pre.has(v.id) ? { p: v.i ? 1 - pre.get(v.id) : pre.get(v.id) } : null)));
      filas.total.push(...filasDe(`${tour}-${id}`, vistas, EVENTOS.tenis.total, (v) => (pre.has(v.id) ? juegos(pre.get(v.id)) : null)));
      if (filas.gana.length > a) quienes.add(`${tour}-${id}`);
    }
    todos.push(...ms.filter((m) => pre.has(m.id)));
    console.log(tour, ms.length, 'partidos');
  }
  return { fuente: 'Resultados de ESPN', ligas: ['atp', 'wta'], ...rango(todos), sujetos: quienes.size, mercados: { gana: mercado(filas.gana), total: mercado(filas.total) } };
}

const registros = [];
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), opcion = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const cache = opcion('--cache'), dir = cache ? resolve(cache) : fileURLToPath(new URL('../.cache/espn/', import.meta.url)), estudios = { futbol, basket, jugadores, tenis };
  registros.push(...(opcion('--registros')?.split(',') ?? []));
  mkdirSync(dir, { recursive: true });
  globalThis.fetch = politeFetch(globalThis.fetch, { dir, inFlight: 1, delayMs: 15_000, tries: 1, timeoutMs: 45_000 }); // cada respuesta pesa ~4 MB: de a una y despacio; al primer 403 se deja de pedir
  let deportes = {}; try { deportes = JSON.parse(readFileSync(OUT, 'utf8')).deportes; } catch { /* primera vez */ }
  for (const n of args.length ? args : Object.keys(estudios)) {
    const d = n === 'jugadores' ? 'basket' : n;
    try { deportes[d] = await estudios[n](new Date(), deportes[d]); } catch (e) { console.error(`${n}: ${e.message}`); process.exitCode = 1; continue; }
    for (const [k, m] of Object.entries(deportes[d].mercados)) { console.log(d, k, 'base', m.base, 'casos', m.casos, 'alta', JSON.stringify(m.alta), 'pagan', JSON.stringify(m.pagan.alta)); console.table(m.filas); }
  }
  conPeso(deportes); for (const [d, x] of Object.entries(deportes)) for (const [k, m] of Object.entries(x?.mercados ?? {})) console.log(d, k, 'azar', m.azar, m.pesa ? 'pesa' : 'no pesa');
  writeFileSync(OUT, `${JSON.stringify({ generado: dia(Date.now()), cuota: CUOTA, minimo: MINIMO, deportes: { futbol: deportes.futbol, basket: deportes.basket, tenis: deportes.tenis } })}\n`);
}

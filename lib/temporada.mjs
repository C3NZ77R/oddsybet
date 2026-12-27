// Proyección de la tabla: se juega muchas veces lo que falta del campeonato con nuestros goles esperados y se cuenta en qué
// puesto termina cada equipo. RUIDO: la fuerza de un equipo no se conoce del todo y cambia en el camino; cada simulación la
// mueve un poco.
// Medido en 53 campeonatos de 2018 a 2026 (cinco ligas y la colombiana), parados al 25, 50 y 75 %: contra la frecuencia con
// que terminó arriba o descendió quien iba en ese puesto (2018-2021), en 2022-2025 el log-loss por equipo baja 0.105 ± 0.022
// (los de arriba) y 0.058 ± 0.008 (los que bajan). Calibrado: «69 a 71 %» pasó el 70 o 71 %. Del campeón hay 20 casos: mejora
// 0.46 ± 0.26, todavía no concluye. RUIDO elegido en 2018-2021 entre 0 y 0.3.
import { RHO } from './pricing.mjs';
import { fetchJson, getSeasonResults, httpError, TTL } from './espn.mjs';
import { ratingsFor } from './markets.mjs';
import { expected } from './ratings.mjs';
import { tuneSoccer } from './soccer-tune.mjs';
import { leagueById } from '../public/leagues.js';

export const RUIDO = 0.1; // desviación (en log) de la fuerza de cada equipo en cada simulación
export const MINIMO = 0.25; // parte del campeonato que tiene que haberse jugado: antes no se midió
export const SIMS = 4000;

// Puestos que cuentan en cada liga: los de arriba, y los últimos que bajan directo. Colombia: los ocho que siguen en carrera.
export const PUESTOS = {
  epl: { arriba: 4, abajo: 3 }, laliga: { arriba: 4, abajo: 3 }, seriea: { arriba: 4, abajo: 3 },
  bundesliga: { arriba: 4, abajo: 2 }, ligue1: { arriba: 4, abajo: 2 }, colombia: { arriba: 8, abajo: 0 },
};

// mulberry32: con la misma semilla salen los mismos números, y la página no cambia sola entre dos visitas.
const azar = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Tabla con lo jugado: Map(id → { pj, pts, dg, gf }). jugados: [{ homeId, awayId, homeScore, awayScore }]. */
export function tablaDe(jugados) {
  const t = new Map(), de = (id) => t.get(id) ?? t.set(id, { pj: 0, pts: 0, dg: 0, gf: 0 }).get(id);
  for (const r of jugados) for (const [id, f, c] of [[r.homeId, r.homeScore, r.awayScore], [r.awayId, r.awayScore, r.homeScore]]) {
    const x = de(id);
    x.pj++, x.gf += f, x.dg += f - c, x.pts += f > c ? 3 : f === c ? 1 : 0;
  }
  return t;
}

// faltan: [{ homeId, awayId, lh, la }]. → una fila por equipo, de más a menos puntos al final:
// { id, pj, pts, puntos (media al final), puestos: [P(1.º), P(2.º), …] }. Desempate: diferencia de gol, goles a favor y sorteo
// (cada liga tiene el suyo: en una igualdad a puntos el número es aproximado).
export function proyecta(jugados, faltan, { n = SIMS, ruido = RUIDO, semilla = 1, rho = RHO } = {}) {
  const base = tablaDe(jugados);
  for (const f of faltan) for (const id of [f.homeId, f.awayId]) if (!base.has(id)) base.set(id, { pj: 0, pts: 0, dg: 0, gf: 0 });
  const ids = [...base.keys()], pos = new Map(ids.map((id, i) => [id, i])), N = ids.length, u = azar(semilla);
  const F = faltan.map((f) => [pos.get(f.homeId), pos.get(f.awayId), f.lh, f.la]);
  const normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const goles = (l) => { let k = 0, p = Math.exp(-l), s = p; const x = u(); while (x > s && k < 15) { k++; p *= l / k; s += p; } return k; };
  const medio = (x) => x.puestos.reduce((s, q, i) => s + q * i, 0);
  const suma = new Float64Array(N), cuenta = Array.from({ length: N }, () => new Uint32Array(N));
  const b = ids.map((id) => base.get(id)), fuerza = new Float64Array(N), clave = new Float64Array(N), orden = ids.map((_, i) => i);
  for (let k = 0; k < n; k++) {
    const pts = b.map((x) => x.pts), dg = b.map((x) => x.dg), gf = b.map((x) => x.gf);
    for (let i = 0; i < N; i++) fuerza[i] = ruido ? ruido * normal() : 0;
    for (const [h, a, lh, la] of F) {
      const e = ruido ? Math.exp((fuerza[h] - fuerza[a]) / 2) : 1, l1 = lh * e, l2 = la / e;
      let x, y, w;
      do { // empates cortos de Dixon-Coles: se acepta cada marcador en proporción a su corrección
        x = goles(l1), y = goles(l2);
        w = x > 1 || y > 1 ? 1 : x && y ? 1 - rho : x ? 1 + rho * l2 : y ? 1 + rho * l1 : 1 - rho * l1 * l2;
      } while (u() * (1 - rho * Math.max(1, l1 * l2)) > w);
      gf[h] += x, gf[a] += y, dg[h] += x - y, dg[a] += y - x;
      if (x > y) pts[h] += 3; else if (x < y) pts[a] += 3; else pts[h]++, pts[a]++;
    }
    for (let i = 0; i < N; i++) suma[i] += pts[i], clave[i] = pts[i] * 1e6 + (dg[i] + 500) * 1e3 + gf[i] + u();
    orden.sort((i, j) => clave[j] - clave[i]);
    orden.forEach((i, p) => cuenta[i][p]++);
  }
  return ids.map((id, i) => ({ id, pj: b[i].pj, pts: b[i].pts, puntos: suma[i] / n, puestos: Array.from(cuenta[i], (c) => c / n) }))
    .sort((x, y) => y.puntos - x.puntos || medio(x) - medio(y));
}

const SITIO = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const inicioDe = (now) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear() - (d.getUTCMonth() < 6 ? 1 : 0), 6, 1); }; // 1 de julio

// Ida y vuelta entre todos: lo que falta son las parejas (local, visitante) que no se han jugado esta temporada. Así no se
// pierde un partido aplazado sin fecha. Quien jugó menos de cinco no es de la liga (el rival de una promoción).
export function idaYVuelta(results, now) {
  const ini = inicioDe(now), rs = results.filter((r) => Date.parse(r.date) >= ini), n = new Map();
  for (const r of rs) for (const id of [r.homeId, r.awayId]) n.set(id, (n.get(id) ?? 0) + 1);
  const ids = [...n].filter(([, k]) => k >= 5).map(([id]) => id), de = new Set(ids), ya = new Map(rs.filter((r) => de.has(r.homeId) && de.has(r.awayId)).map((r) => [`${r.homeId}|${r.awayId}`, r]));
  return { jugados: [...ya.values()], faltan: ids.flatMap((h) => ids.filter((a) => a !== h && !ya.has(`${h}|${a}`)).map((a) => ({ homeId: h, awayId: a }))) };
}

// Colombia: una sola vuelta por semestre, así que quién es local solo lo dice el calendario del año, que ESPN separa en
// apertura, clausura y finales. Toma el torneo con partidos por jugar más cercanos.
export function semestre(json, now) {
  const de = (e) => { const c = e.competitions?.[0], x = (ha) => c?.competitors?.find((k) => k.homeAway === ha); return { slug: e.season?.slug, t: Date.parse(e.date), estado: e.status?.type?.state, listo: e.status?.type?.completed === true,
    homeId: String(x('home')?.team?.id ?? ''), awayId: String(x('away')?.team?.id ?? ''), homeScore: Number(x('home')?.score), awayScore: Number(x('away')?.score) }; };
  const es = (json?.events ?? []).map(de).filter((e) => (e.slug === 'apertura' || e.slug === 'clausura') && e.homeId && e.awayId);
  const sigue = es.filter((e) => !e.listo && e.t > now - 86_400_000).sort((a, b) => a.t - b.t)[0];
  const g = sigue ? es.filter((e) => e.slug === sigue.slug) : [];
  return { torneo: sigue?.slug ?? null, jugados: g.filter((e) => e.listo && Number.isFinite(e.homeScore) && Number.isFinite(e.awayScore)), faltan: g.filter((e) => !e.listo) };
}

const FUENTES = { resultados: (id) => getSeasonResults(id), ratings: (id) => ratingsFor(leagueById(id)),
  calendario: (id, y) => fetchJson(`${SITIO}/${leagueById(id).espn}/scoreboard?dates=${y}&limit=1000`, TTL.sched) };

// → { torneo, jugados: n, faltan: n, equipos: [{ id, pj, pts, dg, puntos, campeon, arriba, abajo }], arriba, abajo } o
// { equipos: [], motivo } si todavía no se puede decir. campeon es null en Colombia (lo deciden las finales) y abajo si nadie
// desciende por la tabla del torneo.
export async function getProyeccion(liga, { now = Date.now(), fuentes = FUENTES, n = SIMS } = {}) {
  const q = Object.hasOwn(PUESTOS, liga) ? PUESTOS[liga] : null, f = { ...FUENTES, ...fuentes };
  if (!q) throw httpError(400, 'Esa liga no tiene proyección de tabla');
  const { torneo = null, jugados, faltan } = liga === 'colombia' ? semestre(await f.calendario(liga, new Date(now).getUTCFullYear()), now) : idaYVuelta(await f.resultados(liga), now);
  const base = { torneo, jugados: jugados.length, faltan: faltan.length, arriba: q.arriba, abajo: q.abajo, equipos: [] };
  if (!faltan.length) return { ...base, motivo: 'terminado' };
  if (jugados.length < MINIMO * (jugados.length + faltan.length)) return { ...base, motivo: 'pocos partidos' };
  const R = await f.ratings(liga), tabla = tablaDe(jugados), suma = (xs) => xs.reduce((s, x) => s + x, 0);
  const por = faltan.map((x) => { const m = tuneSoccer(expected('soccer', R, x.homeId, x.awayId, { league: liga }), liga); return { homeId: x.homeId, awayId: x.awayId, lh: m.lh, la: m.la }; });
  const equipos = proyecta(jugados, por, { n, semilla: jugados.length + 1 }).map(({ id, pj, pts, puntos, puestos: p }) => ({ id, pj, pts, dg: tabla.get(id)?.dg ?? 0, puntos,
    campeon: liga === 'colombia' ? null : p[0], arriba: suma(p.slice(0, q.arriba)), abajo: q.abajo ? suma(p.slice(-q.abajo)) : null }));
  return { ...base, equipos };
}

// Proyección de la tabla: GET /api/app/tabla?liga=epl. Cuántos puntos y en qué puestos termina cada equipo si se juega muchas
// veces lo que falta (lib/temporada.mjs). Son estimaciones: la pantalla dice «opciones», nunca un puesto como hecho.
import { fetchJson, TTL } from '../espn.mjs';
import { getProyeccion, PUESTOS } from '../temporada.mjs';
import { leagueById } from '../../public/leagues.js';
import { equipoDe, nombreLiga, r2, r3 } from './comun.mjs';

const equiposDe = async (liga) => (await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueById(liga).espn}/teams`, TTL.sched))?.sports?.[0]?.leagues?.[0]?.teams?.map((t) => t.team) ?? [];
const FUENTES = { proyeccion: getProyeccion, equipos: equiposDe };

export function crear(fuentes = {}) {
  const f = { ...FUENTES, ...fuentes };
  return { tabla: { params: ['liga'], cdn: 900, l2: 6 * 3600, armar: async ({ q, now }) => {
    const liga = q('liga', new RegExp(`^(${Object.keys(PUESTOS).join('|')})$`), true);
    const [t, equipos] = await Promise.all([f.proyeccion(liga, { now }), f.equipos(liga).catch(() => [])]);
    const de = new Map(equipos.map((e) => [String(e.id), equipoDe({ id: e.id, name: e.displayName ?? e.name, abbr: e.abbreviation, color: e.color }, liga)]));
    const filas = t.equipos.filter((e) => de.has(e.id)).map((e) => ({ equipo: de.get(e.id), jugados: e.pj, puntos: e.pts, diferencia: e.dg, final: r2(e.puntos),
      campeon: e.campeon == null ? null : r3(e.campeon), arriba: r3(e.arriba), abajo: e.abajo == null ? null : r3(e.abajo) }));
    // Un equipo sin nombre descuadra la tabla: mejor decir que faltó algo.
    const falta = filas.length < t.equipos.length;
    return { liga, ligaNombre: nombreLiga(liga), torneo: t.torneo, jugados: t.jugados, faltan: t.faltan, arriba: t.arriba, abajo: t.abajo, motivo: t.motivo ?? null, filas: falta ? [] : filas, ...(falta && { parcial: true }) };
  } } };
}
export const rutas = crear();

// Fútbol: lo que se sabe hoy de un partido y mueve los números de sus jugadores (lib/props-futbol.mjs): los goles que se
// esperan de cada equipo, las faltas que hace y recibe el rival, quién está suspendido y, con la alineación publicada, quién
// arranca y quién ni siquiera fue convocado. Cada fuente que falle deja su factor en 1: nunca tumba los props.
import { fetchJson, getSeasonResults } from './espn.mjs';
import { ratingsFor } from './markets.mjs';
import { expected } from './ratings.mjs';
import { tuneSoccer } from './soccer-tune.mjs';
import { getStatsHistory, statRates } from './corners.mjs';
import { leagueById } from '../public/leagues.js';

const CORE = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues', DIA = 86_400_000;
const ANTES = 100 * 60_000; // la alineación sale más o menos una hora antes: hasta ahí ni se pregunta
const RECESO = 45 * DIA; // más días que estos sin jugar separan dos temporadas

// Goles esperados del equipo hoy ÷ los de un partido cualquiera suyo (rival medio, mitad en casa y mitad afuera).
export function factorGoles(ratings, liga, g) {
  const lam = (R, h, a, neutral = false) => { const m = tuneSoccer(expected('soccer', R, h, a, { neutral, league: liga }), liga); return [m.lh, m.la]; };
  const medio = { ...ratings, unknown: { gf: 1, ga: 1 } }, x = '(promedio)', [h, a] = [String(g.home.id), String(g.away.id)];
  const [lh, la] = lam(ratings, h, a, !!g.neutral), siempre = (t) => (lam(medio, t, x)[0] + lam(medio, x, t)[1]) / 2;
  return { [h]: lh / siempre(h), [a]: la / siempre(a) };
}

// Cada cuántas amarillas se pierde el siguiente partido. Contado con las alineaciones de 2024 a 2026: en LaLiga faltó el que
// llegó a cinco (268 de 277) y a diez (29 de 29); en la Premier, el que llegó a cinco antes de la fecha 20 (85 de 85; después,
// 13 de 180). En la Liga BetPlay la quinta del semestre no alcanza para decirlo (347 de 429, y 83 de 124 este año): no se usa.
export const AMARILLAS = { laliga: { cada: 5 }, epl: { cada: 5, veces: 1, fechas: 19 } };

// ¿Está suspendido para el próximo partido? juegos: su game log en la liga, del más reciente al más viejo; equipo: los
// partidos terminados de su equipo en la liga, igual. Con roja faltó al siguiente el 95 % de las veces (Premier 112 de 125,
// LaLiga 229 de 230, Liga BetPlay 522 de 550) contra el 15 a 20 % de cualquiera.
export function suspendido(juegos, equipo, liga) {
  const [u, ultimo] = [juegos[0], equipo[0]];
  if (!u || !ultimo || u.eventId !== ultimo.id) return null; // el equipo ya jugó después (o no se sabe): nada que decir
  if (u.stats?.rc > 0) return 'roja';
  const r = AMARILLAS[liga];
  if (!r || !(u.stats?.yc > 0)) return null;
  let fechas = 1;
  while (equipo[fechas] && Date.parse(equipo[fechas - 1].date) - Date.parse(equipo[fechas].date) < RECESO) fechas++;
  const desde = Date.parse(equipo[fechas - 1].date), n = juegos.filter((x) => Date.parse(x.date) >= desde && x.stats?.yc > 0 && !(x.stats?.rc > 0)).length;
  return n % r.cada === 0 && n / r.cada <= (r.veces ?? Infinity) && fechas <= (r.fechas ?? Infinity) ? 'amarillas' : null;
}

// Alineación de hoy de un equipo: Map(jugador → ¿titular?), o null si todavía no salió (ESPN la da vacía hasta entonces).
export async function alineacionDeHoy(liga, evento, equipo) {
  const b = await fetchJson(`${CORE}/${leagueById(liga).espn}/events/${evento}/competitions/${evento}/competitors/${equipo}/roster`, 60_000);
  const es = b?.entries ?? [];
  return es.filter((e) => e.starter).length === 11 ? new Map(es.map((e) => [String(e.playerId), !!e.starter])) : null;
}

const FUENTES = { ratings: (liga) => ratingsFor(leagueById(liga)), conteos: getStatsHistory, alineacion: alineacionDeHoy, partidos: (liga, ids) => getSeasonResults(liga, { teamIds: ids }) };

// { [equipo]: { goles, faltas: { fc, fs }, alineacion: Map | null, partidos: [{ id, date }] del más reciente al más viejo } }
export async function hoyDe(liga, g, { now = Date.now(), fuentes = FUENTES } = {}) {
  const ids = [String(g.home.id), String(g.away.id)], cae = () => null, f = { ...FUENTES, ...fuentes };
  const [R, filas, rs, ...once] = await Promise.all([f.ratings(liga).catch(cae), f.conteos(liga).catch(cae), f.partidos(liga, ids).catch(cae),
    ...ids.map((t) => (Date.parse(g.start) - now < ANTES ? f.alineacion(liga, g.id, t).catch(cae) : null))]);
  const goles = R ? factorGoles(R, liga, g) : {}, tasas = filas?.length ? statRates(filas, 'fouls', { asOf: Math.min(now, Date.parse(g.start) || now) }) : null;
  return Object.fromEntries(ids.map((t, i) => {
    const rival = tasas?.teams.get(ids[1 - i]);
    return [t, { goles: Number.isFinite(goles[t]) ? goles[t] : 1, faltas: rival ? { fc: rival.against, fs: rival.for } : {}, alineacion: once[i] ?? null,
      partidos: (rs ?? []).filter((r) => r.homeId === t || r.awayId === t).sort((a, b) => b.date.localeCompare(a.date)) }];
  }));
}

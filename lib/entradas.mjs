// Vigilar lo que entra al modelo, no solo lo que sale: un dato roto se nota en los marcadores semanas antes que en los aciertos. Se mira
// cada vez que se arman los ratings de una liga (lib/markets.mjs), con los resultados que ya se bajaron, y lo raro lo cuenta el vigía.
// Medido en 12 ligas de fútbol, 2024-2026, semana por semana (scripts/entradas-lab.mjs): una falsa
// alarma en 528 semanas; un dato roto se ve en la primera semana entre 83 y 100 de cada 100 veces, según el daño.
import { logEvent } from './espn.mjs';
import { leagueById } from '../public/leagues.js';

// Cuánto puede moverse la anotación de una semana: con z 3 y 45 % ve goles dobles casi siempre sin gritar por una fecha de muchos goles.
const DAY = 864e5, Z = 3, SALTO = { soccer: 0.45, basketball: 0.08 };
const TOPE = { soccer: [0, 14], basketball: [90, 400] }; // suma de los dos marcadores
const media = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Frases con lo raro de unos resultados { id, date, homeId, awayId, homeScore, awayScore }; [] si todo es normal. copa: sus equipos cambian cada año. */
export function entradasRaras(resultados, { sport, copa = false, now = Date.now() }) {
  const lim = TOPE[sport], out = [];
  if (!lim || resultados.length < 60) return out;
  const rs = resultados.map((r) => ({ ...r, t: Date.parse(r.date), suma: r.homeScore + r.awayScore })), nuevo = rs.filter((r) => now - r.t < 7 * DAY), viejo = rs.filter((r) => now - r.t >= 7 * DAY);
  if (rs.some((r) => !(r.suma >= 0) || !Number.isFinite(r.t))) out.push('partidos sin marcador o sin fecha');
  if (rs.some((r) => r.t > now + DAY)) out.push('resultados con fecha futura');
  const fuera = rs.filter((r) => r.suma < lim[0] || r.suma > lim[1]).length, iguales = sport === 'basketball' ? rs.filter((r) => r.homeScore === r.awayScore).length : 0;
  if (fuera) out.push(fuera + ' marcadores imposibles');
  if (iguales) out.push(iguales + ' partidos de básquet empatados');
  const dobles = rs.length - new Set(rs.map((r) => r.homeId + '|' + r.awayId + '|' + r.t)).size;
  if (dobles > 1) out.push(dobles + ' partidos repetidos');
  if (nuevo.length < 5 || viejo.length < 50) return out;
  const m = media(viejo.map((r) => r.suma)), sd = Math.sqrt(media(viejo.map((r) => (r.suma - m) ** 2))), hoy = media(nuevo.map((r) => r.suma));
  if (Math.abs(hoy - m) > Z * sd / Math.sqrt(nuevo.length) && Math.abs(hoy / m - 1) > SALTO[sport]) out.push('por partido se anotaba ' + m.toFixed(1) + ' y esta semana ' + hoy.toFixed(1));
  const conocidos = new Set(viejo.flatMap((r) => [r.homeId, r.awayId])), lados = nuevo.flatMap((r) => [r.homeId, r.awayId]), extranos = lados.filter((id) => !conocidos.has(id)).length;
  if (!copa && extranos > lados.length / 2) out.push(extranos + ' de ' + lados.length + ' equipos de esta semana no estaban en la liga');
  return out;
}

export const esCopa = (liga) => { const lg = leagueById(liga); return lg?.sport === 'soccer' && (!!lg.with || /^(uefa|conmebol)\./.test(lg.espn ?? '')); };
const vistas = new Map(); // liga → frases, de este proceso: el vigía corre después del tick, que arma los ratings del día
export function miraEntradas(liga, resultados) {
  try {
    const raras = entradasRaras(resultados, { sport: leagueById(liga)?.sport, copa: esCopa(liga) });
    if (raras.length) { vistas.set(liga, raras); logEvent('entradas_raras', { liga, raras }); } else vistas.delete(liga);
  } catch (err) { console.error('entradas', liga, err.message); } // vigilar nunca tumba el cálculo
}
export const rarezas = () => [...vistas].flatMap(([liga, xs]) => xs.map((x) => liga + ': ' + x));

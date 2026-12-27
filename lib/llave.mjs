// Quién pasa una llave de ida y vuelta: el marcador de la ida, los goles que se esperan hoy y lo que toque si quedan iguales
// (prórroga donde la hay y penales a mitad y mitad). El gol de visitante ya no desempata en ninguno de estos torneos.
import { RHO, scoreGrid } from './pricing.mjs';

// Con prórroga antes de los penales; en los de la Conmebol y los de Colombia se va directo a los penales.
const CON_PRORROGA = new Set(['ucl', 'europa', 'copadelrey']);
const MAX_ENTRE = 45 * 86_400_000; // de la ida a la vuelta: más lejos es otro cruce (Champions los separa hasta tres semanas)
// logit(p') = A + B·logit(p): la cuenta directa daba por muerto muy pronto al que venía perdiendo. Ajustado en 925 llaves de
// 2018 a 2021; en las 611 de después (sin gol de visitante) cada tramo de 20 puntos queda a 2 errores estándar o menos y el
// log-loss le gana a decir «pasa el que ganó la ida» con la frecuencia de cada ventaja: −0.0281 ± 0.0077 (desde 2024,
// −0.0370 ± 0.0104, n 325). Sin este ajuste, al que se le daba 8 % pasaba el 14 %.
export const PASA = { a: 0.04, b: 0.84 };

/** Goles con los que el local de hoy llega de la ida (negativo: viene perdiendo); null si hoy no es la vuelta o falta la ida. */
export function ventajaDeIda(game, results) {
  if (game?.leg !== 2) return null;
  const hoy = Date.parse(game.start);
  const ida = (results ?? []).filter((r) => r.homeId === game.away?.id && r.awayId === game.home?.id && Date.parse(r.date) < hoy && hoy - Date.parse(r.date) < MAX_ENTRE)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return ida ? ida.awayScore - ida.homeScore : null;
}

/** P(pasa el local de hoy). lh, la: goles esperados de los 90 minutos de hoy. */
export function pasaLocal(lh, la, ventaja, league, rho = RHO) {
  const reparto = (g, d) => g.reduce(([gana, igual], fila, i) => fila.reduce(([x, y], p, j) => (d + i - j > 0 ? [x + p, y] : d + i === j ? [x, y + p] : [x, y]), [gana, igual]), [0, 0]);
  const [gana, igual] = reparto(scoreGrid(lh, la, { rho }), ventaja);
  const [extra, sigue] = CON_PRORROGA.has(league) ? reparto(scoreGrid(lh / 3, la / 3, { rho }), 0) : [0, 1]; // 30 minutos: un tercio de los goles
  const p = Math.min(0.999, Math.max(0.001, gana + igual * (extra + sigue / 2)));
  return 1 / (1 + Math.exp(-(PASA.a + PASA.b * Math.log(p / (1 - p)))));
}

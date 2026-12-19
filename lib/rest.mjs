// Descanso en el básquet: días desde el partido anterior de cada lado, sacados de los resultados ya descargados
// (getSeasonResults), para el { rest, b2b } de expected() en lib/ratings.mjs. b2b = puntos de mu que pierde el lado que
// juega en noche seguida (segundo partido en dos noches). scripts/rest-backtest.mjs lo ajusta en unas temporadas y lo mide
// en las siguientes; una liga entra en B2B solo si mejora fuera de muestra (sin valor o 0 = apagado: no se pide nada).
import { getSeasonResults } from './espn.mjs';

const DAY = 86_400_000;
export const B2B = {};
// Medido y no adoptado: 3.0 puntos (ajuste NBA 2023-24 + 2024-25, 616 de 2462 partidos con noche seguida). Fuera de
// muestra, 2025-26 y lo jugado de 2026-27 (1630 partidos, 382 con noche seguida): log-loss del ganador 0.6050 → 0.6059
// (Δ +0.0009 [−0.0027, +0.0042]). No mejora: queda apagado. docs/accuracy.json → nba.rest.
export const B2B_LAB = { nba: 3 };

// Días (redondeados) entre el inicio del partido y el partido anterior del equipo; null si no tiene ninguno antes.
// Como scripts/team-lab.mjs: noche seguida = 1.
export function restDays(results, teamId, start) {
  const t = Date.parse(start), id = String(teamId);
  let last = -Infinity;
  for (const r of results) {
    if (r.homeId !== id && r.awayId !== id) continue;
    const d = Date.parse(r.date);
    if (d < t && d > last) last = d;
  }
  return Number.isFinite(t) && Number.isFinite(last) ? Math.round((t - last) / DAY) : null;
}

// Opciones de descanso para expected() de cada partido: (g) => ({ rest, b2b }) o {} si la liga no tiene el ajuste o
// ESPN falla (el modelo queda sin descanso). Un partido aplazado que no se jugó no está en los resultados: no cuenta.
export async function restFor(league, { b2b = B2B[league], results } = {}) {
  if (!b2b) return () => ({});
  const rs = results ?? await getSeasonResults(league).catch(() => null);
  if (!rs) return () => ({});
  return (g) => (g.start && g.home?.id && g.away?.id
    ? { rest: { home: restDays(rs, g.home.id, g.start), away: restDays(rs, g.away.id, g.start) }, b2b }
    : {});
}

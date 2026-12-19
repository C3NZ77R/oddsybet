// Bajas en el margen de la NBA: un jugador de rotación (≥ 20 min de media en sus últimos 10, con al menos 5) que no juega
// resta su Game Score medio (últimos 20) × beta al margen de su equipo. Solo cuenta si su último partido está entre los
// últimos 20 de su equipo: una baja de toda la temporada ya está en los ratings. scripts/absences-backtest.mjs, NBA 2025-26
// con las bajas reales de cada partido: Brier de la mitad de prueba 0.1948 → 0.1814 (beta ajustado en la primera mitad).
// En producción las bajas son las Out del reporte de lesiones de ESPN, y solo de quien jugó su último partido con ese equipo.
import { getGamelog, getInjuries, getSeasonResults, mapLimit } from './espn.mjs';

export const ABSENCE = { nba: { beta: 0.094, teamGames: 20, minMinutes: 20, minGames: 5 } };
// Sin medir, apagado (lib/markets.mjs solo ajusta las ligas de ABSENCE). ESPN sí publica el reporte de lesiones de la
// WNBA (44 bajas el 2026-12-19, fuera de temporada), pero su beta no está medido: scripts/absences-backtest.mjs toma los
// jugadores de la muestra de la NBA. Para encenderla: medir beta con sus game logs y pasar la entrada a ABSENCE.
export const ABSENCE_LAB = { wnba: { beta: 0.094, teamGames: 20, minMinutes: 20, minGames: 5 } };
// Peso de cada estado del reporte (fracción del valor de la baja que se resta). Solo Out está medido: el backtest usa
// las ausencias reales y no hay reportes históricos para saber cuántos Doubtful, Questionable o Day-To-Day acaban sin
// jugar, así que van en 0 (apagados). Un estado que no está aquí tampoco cuenta.
export const STATUS_WEIGHT = { Out: 1, Doubtful: 0, Questionable: 0, 'Day-To-Day': 0 };

// Game Score de Hollinger sin rebotes ofensivos ni faltas (el game log de ESPN no los separa).
export const gameScore = (s) => s.pts + 0.4 * (s.fgm ?? 0) - 0.7 * (s.fga ?? 0) + 0.7 * (s.reb ?? 0) + 0.7 * (s.ast ?? 0)
  + (s.stl ?? 0) + 0.7 * (s.blk ?? 0) - (s.to ?? 0);

const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

// Valor de la baja (0 si no cuenta). played: partidos jugados antes de la fecha, del más reciente al más viejo.
// teamDates: fechas ISO de los partidos de su equipo antes de la fecha, del más reciente al más viejo.
export function absentValue(played, teamDates, cfg) {
  const last10 = played.slice(0, 10);
  if (last10.length < cfg.minGames || avg(last10.map((g) => g.minutes ?? 0)) < cfg.minMinutes) return 0;
  const since = teamDates.length >= cfg.teamGames ? teamDates[cfg.teamGames - 1] : '';
  if (played[0].date < since) return 0;
  return avg(played.slice(0, 20).map((g) => gameScore(g.stats)));
}

// ¿Su último partido fue con este equipo? played[0]: { eventId, home } del game log; byEvent: resultados por id.
// Un recién traspasado no: el rating del equipo nuevo nunca lo incluyó, así que su baja no le resta nada (como
// scripts/absences-backtest.mjs). Si el partido no está en los resultados no se puede comprobar y tampoco cuenta.
export function lastTeamIs(played, teamId, byEvent) {
  const r = byEvent.get(String(played[0]?.eventId));
  return !!r && (played[0].home ? r.homeId : r.awayId) === String(teamId);
}

// Ajuste al mu (margen local) de cada partido por venir: { [gameId]: delta }. Un fallo de ESPN deja el partido sin ajuste.
// weights: peso por estado del reporte (STATUS_WEIGHT). api: las lecturas de ESPN (los tests las cambian).
export async function absenceDeltas(league, games, { cfg = ABSENCE[league], weights = STATUS_WEIGHT, api = { getInjuries, getSeasonResults, getGamelog } } = {}) {
  const pre = games.filter((g) => g.status?.state === 'pre' && g.home?.id && g.away?.id);
  if (!cfg || !pre.length) return {};
  const teams = new Set(pre.flatMap((g) => [String(g.home.id), String(g.away.id)]));
  const [injuries, results] = await Promise.all([api.getInjuries(league), api.getSeasonResults(league)]);
  const byEvent = new Map(results.map((r) => [String(r.id), r]));
  const out = injuries.filter((i) => weights[i.status] > 0 && teams.has(String(i.teamId)) && i.athlete?.id);
  const values = await mapLimit(out, 4, async (i) => {
    const log = await api.getGamelog(league, i.athlete.id, null, { athlete: i.athlete }).catch(() => null);
    const played = (log?.games ?? []).filter((g) => g.minutes > 0);
    if (!played.length || !lastTeamIs(played, i.teamId, byEvent)) return 0;
    const dates = results.filter((r) => r.homeId === String(i.teamId) || r.awayId === String(i.teamId)).map((r) => r.date).sort().reverse();
    return weights[i.status] * absentValue(played, dates, cfg);
  });
  const missing = {};
  out.forEach((i, k) => { missing[String(i.teamId)] = (missing[String(i.teamId)] ?? 0) + values[k]; });
  return Object.fromEntries(pre.map((g) => [g.id, cfg.beta * ((missing[String(g.away.id)] ?? 0) - (missing[String(g.home.id)] ?? 0))]));
}

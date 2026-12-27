// Fútbol: quién entró a la cancha. El game log de ESPN trae también los partidos que el jugador vio desde la banca, con todo
// en cero y sin minutos: contarlos bajaba su media y su línea (al que estuvo en la banca más de la mitad de las veces le
// dábamos 0,24 remates y hacía 0,50). La alineación de un partido y un equipo son 14 KB y sirve para todo el plantel.
// Medido en la Premier y LaLiga (2025-26, y agosto-diciembre de 2026): log-loss de los remates −0,0074 ± 0,0014 y −0,0110 ±
// 0,0015; con la alineación de los últimos 15 rinde lo mismo que con la de todos los partidos.
import { fetchJson, mapLimit, TTL } from './espn.mjs';
import { leagueById } from '../public/leagues.js';

const CORE = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues', SITIO = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
export const RECIENTES = 15; // partidos por equipo que se preguntan
const PLAZO = 4500; // hay alguien esperando los props: lo que no llegue a tiempo queda sin saber
const A_LA_VEZ = 4, GUARDADAS = 2000;

/** Una fila del game log de fútbol con todo en cero: o no entró, o entró y no hizo nada. Solo la alineación lo dice. */
export const enCero = (stats) => stats != null && 'goals' in stats && Object.values(stats).every((v) => !v);

/** Minutos en la cancha con la fila de la alineación; null si no se sabe (con roja no se sabe cuándo salió). */
export function minutosDe(fila, roja = false) {
  const min = (x) => { const m = /^(\d+)/.exec(x?.clock?.displayValue ?? ''); return m ? Math.min(90, Number(m[1])) : null; };
  if (!fila || roja) return null;
  if (fila.starter) return fila.subbedOut?.didSub ? min(fila.subbedOut) : 90;
  if (!fila.subbedIn?.didSub) return 0;
  const entro = min(fila.subbedIn); return entro == null ? null : Math.max(1, (fila.subbedOut?.didSub ? min(fila.subbedOut) ?? 90 : 90) - entro);
}

const guardadas = new Map(); // un partido terminado no cambia: «evento|equipo» → Map(jugador → su fila)
export async function alineacionDe(liga, evento, equipo) {
  const k = `${evento}|${equipo}`, ya = guardadas.get(k);
  if (ya) return ya;
  const b = await fetchJson(`${CORE}/${leagueById(liga).espn}/events/${evento}/competitions/${evento}/competitors/${equipo}/roster`, 0);
  const filas = new Map((b?.entries ?? []).map((e) => [String(e.playerId), { starter: !!e.starter, subbedIn: e.subbedIn, subbedOut: e.subbedOut }]));
  if (filas.size) { guardadas.set(k, filas); if (guardadas.size > GUARDADAS) guardadas.delete(guardadas.keys().next().value); }
  return filas;
}

// Boxscore de fútbol: ESPN no lo da en `boxscore.players` como en el básquet, sino dentro de las alineaciones del resumen.
// min: 0 si no entró a la cancha (sus apuestas se devuelven); los minutos de los demás no hacen falta para calificar.
const CAJA = { totalGoals: 'goals', goalAssists: 'assists', totalShots: 'shots', shotsOnTarget: 'sot', foulsCommitted: 'fc', foulsSuffered: 'fs', yellowCards: 'yc', redCards: 'rc' };
export function cajaDe(json) {
  return (json?.rosters ?? []).flatMap((t) => (t.roster ?? []).filter((p) => p.athlete?.id).map((p) => {
    const v = Object.fromEntries((p.stats ?? []).map((s) => [s.name, Number(s.value)]));
    const jugo = p.starter || p.subbedIn === true || p.subbedIn?.didSub || v.appearances > 0;
    const stats = Object.fromEntries(Object.entries(CAJA).filter(([k]) => Number.isFinite(v[k])).map(([k, s]) => [s, v[k]]));
    return { id: String(p.athlete.id), name: p.athlete.displayName ?? null, teamId: String(t.team?.id ?? ''), stats: jugo ? stats : { min: 0 } };
  }));
}
export async function getCaja(liga, evento) {
  const j = await fetchJson(`${SITIO}/${leagueById(liga).espn}/summary?event=${encodeURIComponent(evento)}`, TTL.live);
  return { state: j?.header?.competitions?.[0]?.status?.type?.state, players: cajaDe(j) };
}

// logs: game logs de los jugadores de `equipos`. pedir(evento, equipo) → Map(jugador → fila). Devuelve los mismos logs con
// minutes, jugo y titular (true o false) en los partidos que se supieron; el resto queda como llegó (lo decide `played` en lib/props.mjs).
export async function marcaBanca(logs, pedir, { equipos, plazo = PLAZO, recientes = RECIENTES } = {}) {
  const de = (g) => String(g.teamId ?? equipos[0]), fechas = new Map(equipos.map((t) => [String(t), new Map()]));
  for (const l of logs) for (const g of l?.games ?? []) if (g.minutes == null && g.eventId) fechas.get(de(g))?.set(g.eventId, g.date ?? '');
  // Del más reciente al más viejo y mezclando los equipos: si el plazo corta, falta lo más viejo de los dos.
  const faltan = [...fechas].flatMap(([t, m]) => [...m].sort((a, b) => b[1].localeCompare(a[1])).slice(0, recientes).map(([e], i) => ({ t, e, i }))).sort((a, b) => a.i - b.i);
  const fin = Date.now() + plazo, filas = new Map();
  await mapLimit(faltan, A_LA_VEZ, async ({ t, e }) => {
    const queda = fin - Date.now();
    if (queda <= 0) return;
    let reloj; const tarde = new Promise((ok) => { reloj = setTimeout(ok, queda, null); });
    const r = await Promise.race([Promise.resolve().then(() => pedir(e, t)).catch(() => null), tarde]);
    clearTimeout(reloj);
    if (r) filas.set(`${e}|${t}`, r);
  });
  return logs.map((l) => l && { ...l, games: l.games.map((g) => {
    const fila = g.minutes == null ? filas.get(`${g.eventId}|${de(g)}`)?.get(String(l.athlete?.id)) : null;
    if (!fila) return g;
    const minutes = minutosDe(fila, g.stats?.rc > 0);
    return { ...g, minutes, jugo: minutes !== 0, titular: !!fila.starter };
  }) });
}

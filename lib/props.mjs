// Props de jugador con línea y cuotas propias: el game log de ESPN de cada jugador da su distribución por estadística.
// Conteos: binomial negativa (Poisson si no hay sobredispersión). Volúmenes altos (puntos): normal.
import { leagueById } from '../public/leagues.js';
import { STATS, statOf } from '../public/stats.js';
import { getEvent, getGames, getGamelog, getInjuries, getLines, getQuinteto, getRoster, getSeasonResults, httpError, mapLimit } from './espn.mjs';
import { ABSENCE } from './absences.mjs';
import { alineacionDe, enCero, marcaBanca } from './alineacion.mjs';
import { mediaFutbol } from './props-futbol.mjs';
import { hoyDe, suspendido } from './futbol-hoy.mjs';
import { impliedNormal } from './book.mjs';
import { eliminados, SIGMA, SIGMA_T, SIN_NADA } from './ratings.mjs';
import { price, MAX_P } from './pricing.mjs';
import { propOver, propLine, bookLine, MIN_GAMES, NORMAL, PROP_BIAS, PROP_LIGA, PROP_VAR } from '../public/betmath.js';
import { oppRankOf, buildOppRankTable, rankStats } from './opp-rank.mjs';
import { readFileSync } from 'node:fs';

export { propLine, MIN_GAMES, NORMAL }; // en public/betmath.js: el detalle del navegador calcula la misma línea
// Sube con cada cambio de la cuenta que mueva la p publicada; va en cada fila de prop_log. 2 (2026-12-27): asimetría, varianza
// por estadística y encogida a la liga, minutos que cambiaron, regreso tras una pausa y doble-doble con sus partes. Todo junto,
// scripts/jugadores-lab.mjs (NBA, 530 jugadores): ver el encabezado de ese archivo. 3 (el mismo día): compañeros ausentes (usage en
// CONTEXT), quinteto, suplentes de equipos eliminados, novatos con 5 a 7 partidos y, en la WNBA, minutos recientes y rival.
export const PROP_V = 3;
export const PER_TEAM = 8; // jugadores por equipo con más minutos (o más partidos)
const NEXT_GAMES = 3; // sin partido: los próximos de la liga (cada partido son ~2 plantillas + 30 game logs)
const IN_FLIGHT = 4; // peticiones a ESPN a la vez (Ruling 12): una ráfaga de cientos acaba en 403
const SITS_OUT = new Set(['Out', 'Suspension']); // del reporte de lesiones: no juega. Day-To-Day puede jugar y sigue
const MAX_FAILED = 0.1; // más plantillas o game logs caídos que esto dejaría la lista a medias en la CDN: mejor un error

// Rival: lo que permitió en cada estadística frente a lo que esperaban los jugadores que lo enfrentaron (la media de sus
// 20 partidos previos), cada partido con peso 0.5^(días/h): lo reciente pesa más. Media del prop × ((v + k·m20) / (e + k·m20))^w.
// Antes (w 0.75, k 40, sin vida media, solo pts, reb, ast y 3pm; scripts/props-opp-backtest.mjs, NBA 2025-26: −0.0018 ±
// 0.0003) sumaba las dos temporadas por igual y en la 2026-27 ya no servía (quitarlo: −0.00025 ± 0.00052). Con vida media de
// 45 días y en las 15 estadísticas (scripts/props-outlier-backtest.mjs, ajustado en la 2025-26 y medido en la 2026-27 hasta
// el 2026-12-20): −0.00185 ± 0.00040 de log-loss por partido en la prueba y −0.00159 ± 0.00021 en el ajuste, igual en las
// dos mitades (docs/accuracy.json → props.nbaOutlier). Con la foto del lunes rinde 0.0005 ± 0.0002 menos que con la del
// día: data/opp-nba.json se regenera cada día (.github/workflows/challenger.yml).
export const OPP = { nba: { w: 1.25, k: 160, h: 45,
  stats: ['pts', 'reb', 'ast', '3pm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'sb', 'to', 'fgm', 'ftm', 'fta'] } };
// La WNBA usa lo mismo: 2025 −0.0008 ± 0.0003 y 2026 −0.0024 ± 0.0004 (z −6.4, 354 partidos; scripts/jugadores-lab.mjs
// --liga=wnba, sin ajustar nada en ella). Su foto se regenera de mayo a octubre.
OPP.wnba = OPP.nba;
const OPP_MIN_PRIOR = 8;

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

// Cada partido jugado del game log (del más reciente al más viejo) como { opp, date, stat, v, e }: v lo que hizo, e su media
// de los 20 previos. Sin OPP_MIN_PRIOR partidos previos con esa estadística no hay expectativa y no cuenta.
export function oppEvents(games, stats) {
  const played = games.filter((g) => g.minutes > 0);
  const out = [];
  played.forEach((g, i) => {
    for (const s of stats) {
      const prev = played.slice(i + 1).map((x) => x.stats[s]).filter((v) => v != null);
      if (g.stats[s] == null || prev.length < OPP_MIN_PRIOR || g.opp?.id == null) continue;
      out.push({ opp: String(g.opp.id), date: g.date, stat: s, v: g.stats[s], e: mean(prev.slice(0, 20)) });
    }
  });
  return out;
}

// { [equipo]: { [stat]: { v, e } } } con los eventos de todos los game logs. Con h (días), cada evento pesa 0.5^(edad/h)
// a la fecha at (ms).
export function oppTotals(events, { at = Date.now(), h = null } = {}) {
  const t = {};
  for (const x of events) {
    const o = ((t[x.opp] ??= {})[x.stat] ??= { v: 0, e: 0 });
    const k = h ? 0.5 ** (Math.max(0, at - Date.parse(x.date)) / (h * 86_400_000)) : 1;
    o.v += k * x.v;
    o.e += k * x.e;
  }
  return t;
}

// La foto de scripts/opp-snapshot.mjs (data/opp-<liga>.json), regenerada cada día por .github/workflows/challenger.yml (la de la
// NBA; la de la WNBA todavía no tiene quien la refresque: ver scripts/titulares-snapshot.mjs). Sin archivo, o con más de FOTO_DIAS, factor 1:
// lo que un rival permitía hace dos meses, o la temporada pasada, no dice nada de hoy.
const FOTO_DIAS = 60;
export const fotoVigente = (at, now = Date.now()) => now - Date.parse(at) < FOTO_DIAS * 86_400_000;
const oppSnaps = new Map();
export function oppSnapshot(league) {
  if (!oppSnaps.has(league)) {
    let teams = null;
    try {
      const foto = JSON.parse(readFileSync(new URL(`../data/opp-${league}.json`, import.meta.url), 'utf8'));
      teams = fotoVigente(foto.at) ? foto.teams ?? null : null;
    } catch {}
    oppSnaps.set(league, teams);
  }
  return oppSnaps.get(league);
}

export const oppFactor = (tot, m20, { w, k }) => (tot && m20 > 0 ? ((tot.v + k * m20) / (tot.e + k * m20)) ** w : 1);
// Media y varianza escaladas por el factor del rival (conteo: la varianza escala como la media; normal: al cuadrado).
export function withOpp(r, kind, f) {
  if (!r || f === 1 || kind === 'binary') return r;
  const [m, variance] = [r.mean * f, r.variance * (kind === 'normal' ? f * f : f)];
  return { ...r, mean: m, variance, pOver: propOver(kind, m, variance, r.line) };
}

// La línea sale de la media ya ajustada por el rival, como la de Betano (2026-11-04: 100 de 187 líneas iguales, sin el
// rival 93). withOpp no la mueve porque el backtest compara las dos medias en la misma línea.
const recenter = (r, kind) => {
  if (!r || kind === 'binary') return r;
  const line = bookLine(kind, r.mean, r.variance);
  return { ...r, line, pOver: propOver(kind, r.mean, r.variance, line) };
};

// Un partido de 0 minutos (convocado que no entró) no es una muestra de lo que hace el jugador: bajaba la media y la
// línea. Sin el dato de minutos (null) el partido cuenta, salvo en el fútbol si toda la fila está en cero: casi siempre es un
// partido en la banca (lib/alineacion.mjs dice cuáles no; jugo: false o true cuando se supo).
export const played = (g) => g.jugo ?? (g.minutes !== 0 && !(g.minutes == null && enCero(g.stats)));

// Media en dos pasos: minutos de los últimos 3 partidos × producción por minuto de todos los del game log. La tasa es
// estable; los minutos cambian con el rol, así que miran solo lo último. La media del prop pasa a
// (1 − mix)·ventanas + mix·esta (las dos con el sesgo de PROP_BIAS), antes del factor del rival. Medido el 2026-12-26 con
// scripts/props-minutes-backtest.mjs contra el modelo de ese día, elegido en la NBA 2025-26 y evaluado en la 2026-27 hasta
// el 25 de diciembre: normal −0.0044 ± 0.0008 de log-loss por partido y conteos −0.0031 ± 0.0004, mejor también en el
// ajuste y en las dos mitades de la prueba (docs/accuracy.json → props.nbaMinutes). Liga sin entrada = apagado.
// WNBA con el mismo cuarto: 2025 −0.0023 ± 0.0005 y 2026 −0.0037 ± 0.0005 (z −8.1). Lo demás de la NBA no le sirve: el salto de
// minutos no llega (z −0.4 y −2.4), la rampa del regreso empeora (+0.0002 ± 0.0003) y su propia tabla de PROP_LIGA también (+0.0001).
export const MINUTES_MIX = { nba: 0.25, wnba: 0.25 };
// pairs: [valor, minutos] de los partidos jugados, del más reciente al más viejo. null con menos de MIN_GAMES.
export function twoStepMean(pairs) {
  if (pairs.length < MIN_GAMES) return null;
  const tot = (ps, i) => ps.reduce((s, p) => s + p[i], 0), last = pairs.slice(0, 3);
  return (tot(last, 1) / last.length) * (tot(pairs, 0) / tot(pairs, 1));
}
// La versión anterior (minutos L5 y L10, tasa mezclada), que no pasó la puerta: solo la usa scripts/props-backtest.mjs.
export function minutesMean(pairs) {
  if (pairs.length < MIN_GAMES) return null;
  const tot = (ps, i) => ps.reduce((s, p) => s + p[i], 0);
  const rate = (ps) => tot(ps, 0) / tot(ps, 1), mins = (n) => tot(pairs.slice(0, n), 1) / Math.min(n, pairs.length);
  return (0.5 * mins(5) + 0.5 * mins(10)) * (0.5 * rate(pairs.slice(0, 10)) + 0.3 * rate(pairs) + 0.2 * rate(pairs.slice(0, 5)));
}
// Si los minutos de los últimos 3 partidos se movieron más de un 25 % (arriba) o un 20 % (abajo) frente a los 17 anteriores, el rol
// cambió y los minutos de ahora pesan el doble. NBA 2025-26 −0.0010 ± 0.0002 y 2026-27 −0.0017 ± 0.0003 (scripts/jugadores-lab.mjs).
export const MINUTES_JUMP = { nba: { up: 1.25, down: 0.8, mix: 0.5 } };
export function minutesMixOf(games, league) {
  const base = MINUTES_MIX[league] ?? 0, j = MINUTES_JUMP[league], mins = games.map((g) => g.minutes).filter((m) => m > 0);
  if (!base || !j || mins.length < 10) return base;
  const r = mean(mins.slice(0, 3)) / Math.max(1, mean(mins.slice(3, 20)));
  return r > j.up || r < j.down ? j.mix : base;
}
// El que vuelve de una pausa juega menos: la media baja hasta `baja` entre `desde` y `hasta` días sin jugar, y `arranque` en el
// primer partido de la temporada (más de `larga` días). Sin la rampa producían 6 % menos de lo dicho en la 2025-26 y 17 % menos en
// la 2026-27. Ajustada en la primera (−0.0003 ± 0.0001) y medida en la segunda: −0.0011 ± 0.0002, y −0.0105 ± 0.0029 en los que vuelven.
export const REGRESO = { nba: { desde: 5, hasta: 15, baja: 0.1, larga: 45, arranque: 0.07 } };
export function regreso(games, start, league) {
  const c = REGRESO[league], dias = (Date.parse(start) - Date.parse(games[0]?.date)) / 86_400_000;
  if (!c || !(dias > c.desde)) return 1;
  return dias > c.larga ? 1 - c.arranque : 1 - c.baja * Math.min(1, (dias - c.desde) / (c.hasta - c.desde));
}
// Novatos y recién llegados con 5 a 7 partidos: la media se mezcla con lo que hace por minuto alguien de su posición (tasa de la NBA
// 2025-26) × sus minutos de los últimos 3, con peso de `k` partidos, y la varianza es la típica de la estadística. k 2 de seis valores (0 a 16 y solo la
// posición), el de menor log-loss en la 2024-25. Contra su media sola, por partido: −0.0243 ± 0.0033 en la 2024-25, −0.0215 ± 0.0079 en la
// 2025-26 (de donde salen las tasas) y −0.0258 ± 0.0117 en la 2026-27 (z −2.2, solo 69 citas). Calibración 0.0095, 0.0308 y 0.0126; la de
// los de 8 a 12 partidos, que ya se publicaban, 0.0280, 0.0369 y 0.0185. Es poca muestra: salen con aviso. Con 3 o 4 partidos no se
// publica (calibración 0.025, 0.079 y 0.040). Con 8 o más, acercar a la posición no mejora nada.
export const POCOS = { nba: { minimo: 5, k: 2, tasa: {
  G: { pts: 0.493, reb: 0.1339, ast: 0.1329, '3pm': 0.0655, pra: 0.7598, pr: 0.6269, pa: 0.6259, ra: 0.2668, stl: 0.0376, blk: 0.0125, sb: 0.0501, to: 0.0598, fgm: 0.175, ftm: 0.0776, fta: 0.0948 },
  F: { pts: 0.491, reb: 0.1954, ast: 0.0916, '3pm': 0.054, pra: 0.778, pr: 0.6864, pa: 0.5826, ra: 0.287, stl: 0.0332, blk: 0.0217, sb: 0.0549, to: 0.0546, fgm: 0.1786, ftm: 0.0799, fta: 0.1033 },
  C: { pts: 0.4682, reb: 0.3034, ast: 0.0856, '3pm': 0.0271, pra: 0.8572, pr: 0.7716, pa: 0.5538, ra: 0.389, stl: 0.0282, blk: 0.0432, sb: 0.0714, to: 0.0549, fgm: 0.1802, ftm: 0.0807, fta: 0.1123 },
} } };
export const minimoDe = (league) => POCOS[league]?.minimo ?? MIN_GAMES;
function lineaDePocos(stat, kind, games, value, league, pos) {
  const c = POCOS[league], tasa = c?.tasa[pos]?.[stat], razon = PROP_LIGA.basketball.razon[stat], v = PROP_VAR.basketball;
  const xs = games.map((g) => [value(g), g.minutes]).filter((x) => x[0] != null && x[1] > 0), n = xs.length;
  if (!tasa || !razon || n < c.minimo || n >= MIN_GAMES) return null;
  const m = 0.99 * (n * mean(xs.map((x) => x[0])) + c.k * tasa * mean(xs.slice(0, 3).map((x) => x[1]))) / (n + c.k), variance = (v[stat] ?? v[kind]) * razon * m;
  return { line: bookLine(kind, m, variance), mean: m, variance, pOver: 0.5 };
}
const withMinutes = (r, games, value, mix, bias) => {
  const m = r && mix > 0 ? twoStepMean(games.map((g) => [value(g), g.minutes]).filter((p) => p[0] != null && p[1] > 0)) : null;
  return m == null ? r : { ...r, mean: (1 - mix) * r.mean + mix * bias * m };
};

// ---------- Contexto del partido (NBA) ----------
// Factores sobre la media ya ajustada por el rival, cada uno con su interruptor `on`. Medidos con
// scripts/props-context-backtest.mjs (parámetro ajustado en la NBA 2025-26, evaluado en la 2026-27 hasta el 2026-12-18:
// 20 595 líneas de 399 partidos, log-loss pareado por partido contra la media con solo el rival; docs/accuracy.json →
// props.nbaContext). Se adopta lo que mejore en test por más de 2 errores estándar y se vea también en train: solo usage, y eso
// al volver a medirlo (abajo). Los demás quedan apagados: pace +0.0009 ± 0.0003 (empeora), b2b +0.0001 ± 0.0001, home +0.0002 ± 0.0001.
// blowout es el dudoso: test −0.00022 ± 0.00009 pero train −0.00004 ± 0.00008 y ~0.03 % del log-loss, con 5 factores probados.
// El total y el hándicap del backtest son de un rating simple, no la línea de la casa: con la línea podría cambiar.
//  - pace: puntos esperados del equipo en este partido (total y hándicap) frente a los que anotó en los últimos 20 del jugador.
//  - blowout: paliza esperada (|hándicap| por encima de `from`): los titulares juegan menos.
//  - b2b: segunda noche seguida.  - home: local o visita frente a la mezcla de sus últimos 20.
//  - usage: titulares de su equipo que no juegan (Out) reparten lo suyo: su media en la estadística × la parte de los
//    últimos 20 del jugador en que ese compañero sí jugó (una baja larga ya está en su game log) / `per` (lo del equipo).
//    Contando a cualquiera de 20 minutos no alcanzaba (−0.0007 ± 0.0004). Solo con los de 28 o más minutos sí: en las líneas con
//    alguno ausente, −0.0066 ± 0.0007 en la 2025-26 y −0.0044 ± 0.0010 en la 2026-27 (z −4.6, 163 157 líneas de una escalera).
//    `k`: la media de siempre ya trae partidos con ausentes, así que sin nadie fuera se rinde un 2 % menos; sin eso el número
//    quedaba alto (calibración 0.0083 → 0.0179) y con eso no (0.0079). En todas las líneas: −0.0029 ± 0.0003 y −0.0025 ± 0.0004. Cuando falta un anotador, los demás hacían 14 % y 12 % más puntos de lo dicho. Robos y tapones no
//    cambian (van fuera de `per`). De 24 a 30 minutos y de 0.3 a 0.6 también mejora: no depende del número exacto.
//  - titular: el quinteto confirmado (ESPN lo publica poco antes de empezar) contra la parte de sus últimos 10 en que fue titular. El que
//    casi nunca lo era y hoy sale de titular hacía 32 % más puntos de lo dicho; el titular de siempre que hoy sale del banco, 13 % y 19 %
//    menos. En las líneas que cambian, encima de los ausentes: −0.0088 ± 0.0009 en la
//    2025-26 y −0.0125 ± 0.0015 en la 2026-27. Sin confirmar se mira el último quinteto (`ultimo`): −0.0005 ± 0.0001 y −0.0007 ± 0.0002.
//  - final: el equipo que ya no puede llegar al décimo puesto (eliminados en lib/ratings.mjs) le da más juego a los que hacían de 16 a 30
//    minutos. `c` 0.08, el mejor de cinco (0.05 a 0.15) en el ajuste, que casi no distingue: encima de lo demás, en ellos, −0.0040 ± 0.0032 en
//    2024-25 y −0.0072 ± 0.0020 en 2025-26 (z −3.6). A los de 30 o más minutos subirles empeora la 2024-25 (+0.0109 ± 0.0043): quedan igual.
// usage y titular juntos, con esta misma función y todas las líneas: −0.0062 ± 0.0004 y −0.0072 ± 0.0007 (z −9.7, calibración 0.0083 →
// 0.0065) con el quinteto confirmado; −0.0034 ± 0.0003 y −0.0032 ± 0.0004 (z −7.7) sin él. Medido con quienes de verdad jugaron: el
// reporte de lesiones de horas antes todavía no sabe de alguna baja de última hora.
export const CONTEXT = {
  nba: {
    stats: ['pts', 'reb', 'ast', '3pm'],
    pace: { on: false, a: 0.5 },
    blowout: { on: false, b: 0.004, from: 6 },
    b2b: { on: false, c: 0.02 },
    home: { on: false, h: 0.01 },
    usage: { on: true, u: 0.5, k: 0.98, minMinutes: 28, per: { pts: 115, reb: 44, ast: 26.5, '3pm': 13.3, pra: 185, pr: 159, pa: 141, ra: 70, to: 14, fgm: 42, ftm: 17, fta: 22 } },
    titular: { on: true, u: 0.2, ultimo: 0.05, minimo: 5, antes: 90 * 60_000 },
    final: { on: true, c: 0.08, desde: 16, hasta: 30, meses: [3, 4] },
    clamp: [0.75, 1.4],
  },
};
export const contextOn = (cfg) => !!cfg && ['pace', 'blowout', 'b2b', 'home', 'usage', 'titular'].some((k) => cfg[k]?.on);
// Quiénes salieron de titulares en los últimos partidos de cada equipo: { [partido]: [diez ids] } (scripts/titulares-snapshot.mjs,
// cada día). ESPN no lo trae en el game log. Sin archivo, el factor es 1.
const quintetos = new Map();
export function titularesDe(league) {
  if (!quintetos.has(league)) {
    let juegos = null;
    try { juegos = JSON.parse(readFileSync(new URL(`../data/titulares-${league}.json`, import.meta.url), 'utf8')).juegos ?? null; } catch {}
    quintetos.set(league, juegos && new Map(Object.entries(juegos).map(([id, ids]) => [id, new Set(ids.map(String))])));
  }
  return quintetos.get(league);
}
// El que sale de titular juega más de lo que dicen sus últimos partidos si casi nunca lo era, y al revés. pid: el jugador; c.quinteto:
// los cinco de hoy (null si no se saben); c.titulares: titularesDe(liga).
export function titularFactor(games, pid, c, cfg) {
  const diez = games.filter((g) => g.minutes > 0).slice(0, 10), van = pid == null || !c.titulares ? [] : diez.map((g) => c.titulares.get(String(g.eventId))).filter(Boolean).map((q) => (q.has(String(pid)) ? 1 : 0));
  if (van.length < cfg.minimo) return 1;
  const parte = mean(van);
  if (!c.quinteto && !c.titulares.has(String(diez[0].eventId))) return 1; // sin su último partido en el archivo no se sabe cómo viene saliendo
  return c.quinteto ? 1 + cfg.u * ((c.quinteto.has(String(pid)) ? 1 : 0) - parte) : 1 + cfg.ultimo * (van[0] - parte);
}

// Factor de contexto de una estadística. games: game log del jugador (del más reciente al más viejo, solo lo anterior al
// partido). c: { teamPts, margin (esperado, a favor de su equipo), b2b, home, absent: [{ played: Map eventId → home, avg: { stat } }] };
// lo que falte no ajusta.
export function contextFactor(stat, games, c, cfg, pid = null) {
  if (!c || !cfg) return 1;
  const de = cfg.stats.includes(stat); // usage tiene su propia lista (per) y titular va en todas
  const last = games.filter((g) => g.minutes > 0).slice(0, 20);
  if (!last.length) return 1;
  let f = 1;
  if (de && cfg.pace?.on && c.teamPts > 0) {
    const pts = last.map((g) => g.teamScore).filter((v) => v > 0);
    if (pts.length >= OPP_MIN_PRIOR) f *= (c.teamPts / mean(pts)) ** cfg.pace.a;
  }
  if (de && cfg.blowout?.on && Number.isFinite(c.margin)) f *= 1 - cfg.blowout.b * Math.max(0, Math.abs(c.margin) - cfg.blowout.from);
  if (de && cfg.b2b?.on && c.b2b) f *= 1 - cfg.b2b.c;
  if (de && cfg.home?.on && typeof c.home === 'boolean') f *= 1 + 2 * cfg.home.h * ((c.home ? 1 : 0) - mean(last.map((g) => (g.home ? 1 : 0))));
  if (cfg.usage?.on && cfg.usage.per[stat] && c.absent) f *= cfg.usage.k * Math.min(1.25, 1 + cfg.usage.u * missingLoad(stat, last, c.absent) / cfg.usage.per[stat]);
  if (cfg.titular?.on) f *= titularFactor(games, pid, c, cfg.titular);
  if (cfg.final?.on && c.eliminado) { const m = mean(last.slice(0, 10).map((g) => g.minutes)); if (m >= cfg.final.desde && m < cfg.final.hasta) f *= 1 + cfg.final.c; }
  return Math.min(cfg.clamp[1], Math.max(cfg.clamp[0], f));
}

// Lo que dejan de producir los compañeros ausentes y que el game log del jugador todavía no refleja.
export function missingLoad(stat, last, absent) {
  let miss = 0;
  for (const x of absent) {
    const together = last.filter((g) => x.played.get(g.eventId) === g.home).length / last.length;
    miss += (x.avg[stat] ?? 0) * together;
  }
  return miss;
}

// Un compañero ausente para contextFactor, o null si no es de la rotación (el criterio de lib/absences.mjs: ≥ minMinutes
// de media en sus últimos 10, con al menos minGames). played: sus partidos jugados antes de hoy, del más reciente al más viejo.
export function absentMate(played, stats, { minMinutes, minGames }) {
  const last10 = played.slice(0, 10);
  if (last10.length < minGames || mean(last10.map((g) => g.minutes ?? 0)) < minMinutes) return null;
  const last20 = played.slice(0, 20);
  return { played: new Map(played.map((g) => [g.eventId, g.home])), avg: Object.fromEntries(stats.map((s) => [s, mean(last20.map((g) => statOf('basketball', s, g.stats) ?? 0))])) };
}

// ---------- Binarios (0/1 por partido) ----------
// La tasa observada se encoge hacia la tasa base: p = (n·m + k·base) / (n + k). Con 8 partidos, 1 de 8 no es un 12.5 %.
// dd (NBA): scripts/props-context-backtest.mjs → docs/accuracy.json → props.nbaContext.binary, solo líneas publicables.
// La media mezclada se pasa: dijo 24.1 % y salió 20.7 % (2025-26); 23.9 % y 21.6 % (2026-27 hasta el 2026-12-18).
// k 4 ajustado en la 2025-26 (−0.0027 ± 0.0011 de log-loss por partido, 6477 líneas); en la 2026-27 −0.0014 ± 0.0010
// (2297 líneas): mismo signo pero no pasa los 2 errores. Entra como arreglo de forma (base: la tasa de la rotación).
// td: sin medir (casi nunca se publica): apagado con k 0.
// Tarjeta (fútbol): «recibe tarjeta» es sí/no, con la tasa encogida hacia la de su posición (lib/props-futbol.mjs).
export const SHRINK = {
  basketball: { dd: { k: 4, base: 0.11 }, td: { k: 0, base: 0.01 } },
};
// Estadísticas que son conteo en el game log pero cuyo mercado es sí/no (más de 0.5): se valoran como Bernoulli.
const AS_BINARY = { soccer: new Set(['yc']) };
export const isBinary = (sport, d) => !!d.binary || !!AS_BINARY[sport]?.has(d.key);
// Roja directa sin amarilla también es tarjeta.
const binaryValue = (sport, key, stats, v) => (sport === 'soccer' && key === 'yc' ? (v > 0 || stats.rc > 0 ? 1 : 0) : v > 0 ? 1 : 0);
export function shrinkBinary(r, n, cfg) {
  if (!r || !cfg || !(cfg.k > 0)) return r;
  const m = (n * r.mean + cfg.k * cfg.base) / (n + cfg.k);
  return { ...r, mean: m, variance: m * (1 - m), pOver: propOver('binary', m, m * (1 - m), r.line) };
}

// Doble-doble con sus partes: la probabilidad de llegar a 10 en puntos, rebotes y asistencias sale de las mismas curvas de esas
// líneas, y se mezcla con la tasa observada. NBA 2025-26 −0.0184 ± 0.0017 y 2026-27 −0.0160 ± 0.0026 contra la tasa sola; dijo 18.5 %
// y salió 19.8 % (la tasa sola decía 21.7 %).
export const DD_PARTES = { nba: 0.7 };
export function ddDePartes(ps) {
  const [a, b, c] = ps;
  return a * b + a * c + b * c - 2 * a * b * c; // dos o más de tres
}

// La línea de una estadística que no es de sí o no: ventanas, minutos y los factores del partido (rival, contexto, regreso).
// La usan playerProps y scripts/jugadores-lab.mjs: lo que se mide es lo que se publica.
export function statLine(stat, kind, sport, games, value, { league, f = 1, start = null, pos = null, mix = minutesMixOf(games, league) } = {}) {
  const base = lineaDePocos(stat, kind, games, value, league, pos) ?? withMinutes(propLine(games.map(value).filter((v) => v != null), kind, sport, stat), games, value, mix, PROP_BIAS[sport]?.[kind] ?? 1);
  return recenter(withOpp(base, kind, f * regreso(games, start, league)), kind);
}
// La misma distribución con otra media (la varianza se mueve con ella y no baja de la Poisson) y la línea que le toca.
const conMedia = (r, kind, media) => {
  if (!r || !(media > 0)) return r;
  const m = kind === 'binary' ? Math.min(0.9, media) : media;
  const variance = kind === 'binary' ? m * (1 - m) : Math.max(m, r.variance * m / r.mean), line = kind === 'binary' ? r.line : bookLine(kind, m, variance);
  return { line, mean: m, variance, pOver: propOver(kind, m, variance, line) };
};

// Props de un jugador a partir de su game log normalizado (lib/espn.mjs → buildGameLog).
// ctx.oppStats: { cfg: OPP[liga], totals: oppTotals del rival } (opcional).
// ctx.context y ctx.contextCfg: ver contextFactor (opcional). ctx.minutesMix: ver MINUTES_MIX (opcional). ctx.hoy: fútbol,
// { goles, faltas, titular } de lib/futbol-hoy.mjs (opcional).
export function playerProps(log, sport, ctx) {
  const out = [], games = log.games.filter(played), partes = {};
  const remates = sport === 'soccer' ? propLine(log.games.filter(played).map((g) => statOf(sport, 'shots', g.stats)).filter((v) => v != null), 'count', sport)?.mean ?? 0 : 0; // los que van al arco son una parte
  for (const d of STATS[sport] ?? []) {
    if (!d.market) continue;
    const bin = isBinary(sport, d);
    const value = (g) => { const v = statOf(sport, d.key, g.stats); return v == null || !bin ? v : binaryValue(sport, d.key, g.stats, v); };
    const values = games.map(value).filter((v) => v != null);
    if (!values.some((v) => v > 0)) continue;
    const kind = NORMAL.has(d.key) ? 'normal' : bin ? 'binary' : 'count'; // binary: 0/1 por partido, solo la línea 0.5
    const o = ctx.oppStats;
    const f = (o?.cfg.stats.includes(d.key) ? oppFactor(o.totals?.[d.key], values.length ? mean(values.slice(0, 20)) : 0, o.cfg) : 1)
      * contextFactor(d.key, log.games, ctx.context, ctx.contextCfg, log.athlete.id); // contexto del partido: 1 si está apagado
    // El fútbol va por su cuenta (goles esperados, rival y minutos: mediaFutbol); el básquet, por statLine.
    const base = sport !== 'soccer' ? null : kind === 'binary' ? propLine(values, kind) : withMinutes(propLine(values, kind, sport), games, value, ctx.minutesMix ?? 0, PROP_BIAS[sport]?.[kind] ?? 1);
    let r = sport === 'soccer' ? conMedia(base, kind, base && mediaFutbol(d.key, base.mean, games, log.athlete.pos, { ...ctx.hoy, remates }))
      : kind === 'binary' ? shrinkBinary(propLine(values, kind), values.length, SHRINK[sport]?.[d.key], log.athlete.pos)
      : statLine(d.key, kind, sport, games, value, { league: ctx.league, f, start: ctx.start, pos: log.athlete.pos, mix: ctx.minutesMix });
    if (r && ['pts', 'reb', 'ast'].includes(d.key)) partes[d.key] = propOver(kind, r.mean, r.variance, 9.5);
    if (r && d.key === 'dd' && DD_PARTES[ctx.league] && Object.keys(partes).length === 3) {
      const w = DD_PARTES[ctx.league], m = w * ddDePartes([partes.pts, partes.reb, partes.ast]) + (1 - w) * r.mean;
      r = { ...r, mean: m, variance: m * (1 - m), pOver: propOver('binary', m, m * (1 - m), r.line) };
    }
    if (!r || r.pOver < 1 - MAX_P || r.pOver > MAX_P) continue; // casi seguro (p. ej. Under 0.5 tapones): la cuota toca 1.01 y pierde el margen
    for (const [side, p] of [['Over', r.pOver], ['Under', 1 - r.pOver]]) {
      const pr = price(p);
      const oppRank = ctx.oppRankTable && ctx.oppId != null ? oppRankOf(ctx.oppRankTable, ctx.oppId, d.key, side) : null;
      out.push({
        id: `${ctx.gameId}|${d.market}|${log.athlete.id}|${r.line}|${side}`, league: ctx.league, gameId: ctx.gameId, eventId: ctx.gameId,
        start: ctx.start, player: log.athlete.name ?? ctx.name, athleteId: log.athlete.id, team: ctx.team, opp: ctx.opp,
        market: d.market, stat: d.key, line: r.line, side, p, fair: pr.fair, mean: r.mean, variance: r.variance, kind, n: values.length,
        oppRank: oppRank ?? null, // siempre presente (null sin datos) para que pack() mantenga columnas uniformes
        books: [{ key: 'oddsy', title: 'Oddsy', price: pr.oddsy }],
      });
    }
  }
  return out;
}

export const activity = (log) => {
  const mins = log.games.map((g) => g.minutes).filter(Number.isFinite);
  return mins.length ? mean(mins.slice(0, 10)) : log.games.filter(played).length;
};

// null = ESPN falló; un 404 (jugador sin game log) queda en undefined y no cuenta como caída.
const gone = (err) => (err?.status === 404 ? undefined : null);
const failed = (xs) => xs.filter((x) => x === null).length > xs.length * MAX_FAILED;
const pre = (games) => games.filter((g) => g.status?.state === 'pre').slice(0, NEXT_GAMES);
// Día siguiente (YYYYMMDD) al último partido del tablero de hoy, o a hoy si está vacío, en Nueva York: ESPN cambia de día
// por la hora de EE. UU.
const nextDay = (games) => {
  const starts = games.map((g) => Date.parse(g.start)).filter(Number.isFinite);
  const day = new Date(starts.length ? Math.max(...starts) : Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  return new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
};
// Los próximos de hoy; de noche, cuando ya empezaron todos, los de mañana (un tablero más).
async function nextGames(league) {
  const today = await getGames(league);
  return pre(today).length ? pre(today) : pre(await getGames(league, nextDay(today)));
}

// Contexto de cada lado de `sides` ([partido, equipo, rival]) para contextFactor; undefined con todo apagado (no pide nada).
// Total y hándicap: la línea de la casa (getLines, insumo del modelo como en lib/book.mjs). Noches seguidas: el calendario.
// Ausentes: los que no van a jugar según el reporte de lesiones y son de la rotación (absentMate); injuries null = el reporte no
// cargó. Quinteto: el de hoy, si ya se publicó. Lo que ESPN no dé queda sin ajustar.
export async function sideContexts(lg, sides, injuries, cfg = CONTEXT[lg.id], logOf = (l, id, athlete) => getGamelog(l, id, null, { athlete }), now = Date.now()) {
  if (!contextOn(cfg)) return undefined;
  const lines = new Map();
  if (cfg.pace.on || cfg.blowout.on) {
    for (const id of new Set(sides.map(([g]) => g.id))) {
      const line = (await getLines(lg.id, { game: id }).catch(() => null))?.get(String(id))?.close;
      lines.set(id, line ? impliedNormal(line, { sigma: SIGMA[lg.sport], sigmaT: SIGMA_T[lg.sport] }) : null);
    }
  }
  const results = cfg.b2b.on ? await getSeasonResults(lg.id, { teamIds: sides.map(([, t]) => t.id) }).catch(() => []) : [];
  // Solo en las últimas semanas hace falta la liga entera (30 calendarios, que lib/markets.mjs ya pide): antes nadie está eliminado.
  const fuera = cfg.final.on && SIN_NADA[lg.id] && sides.some(([g]) => cfg.final.meses.includes(new Date(g.start).getUTCMonth() + 1))
    ? eliminados(await getSeasonResults(lg.id).catch(() => []), now, SIN_NADA[lg.id]) : null;
  const out = cfg.usage.on && injuries ? injuries.filter((i) => SITS_OUT.has(i.status) && i.athlete?.id && sides.some(([, t]) => String(t.id) === String(i.teamId))) : [];
  const mates = await mapLimit(out, IN_FLIGHT, async (i) => {
    const log = await logOf(lg.id, i.athlete.id, i.athlete).catch(() => null);
    return log && absentMate(log.games.filter((g) => g.minutes > 0), Object.keys(cfg.usage.per), { ...(ABSENCE[lg.id] ?? ABSENCE.nba), minMinutes: cfg.usage.minMinutes });
  });
  const cinco = await mapLimit(sides, IN_FLIGHT, ([g, t]) => { const falta = Date.parse(g.start) - now; return cfg.titular.on && titularesDe(lg.id) && falta > 0 && falta < cfg.titular.antes ? getQuinteto(lg.id, g.id, t.id).catch(() => null) : null; });
  return sides.map(([g, t], i) => {
    const l = lines.get(g.id), home = String(g.home.id) === String(t.id), sign = home ? 1 : -1, start = Date.parse(g.start);
    return {
      teamPts: l?.total != null && l?.mu != null ? (l.total + sign * l.mu) / 2 : null,
      margin: l?.mu != null ? sign * l.mu : null,
      b2b: results.some((r) => (r.homeId === String(t.id) || r.awayId === String(t.id)) && start - Date.parse(r.date) > 0 && start - Date.parse(r.date) < 36 * 3_600_000),
      home: g.neutral ? null : home,
      absent: cfg.usage.on && injuries ? mates.filter((m, k) => m && String(out[k].teamId) === String(t.id)) : null,
      eliminado: !!fuera?.has(String(t.id)), quinteto: cinco[i], titulares: cfg.titular.on ? titularesDe(lg.id) : null,
    };
  });
}

// Quién suele descansar cuando su equipo jugó anoche: { [jugador]: [veces que no jugó, segundas noches] }. Cuenta las de esta temporada en
// las que sí jugó la primera. De los que se perdieron la mitad o más, con al menos 3 vistas, falta la siguiente entre el 38 % y el 52 %;
// de los demás, el 11 % (NBA 2024-25 a 2026-27, 6 700 casos). No cambia la probabilidad: es un aviso.
export const SEGUNDA = { nba: { minimo: 3, parte: 0.5, minutos: 20 } };
const SEGUIDA = 34 * 3_600_000, RECESO = 45 * 86_400_000;
export function descansan(logs, results, teamId, start, cfg) {
  const t0 = Date.parse(start), js = results.filter((r) => (String(r.homeId) === String(teamId) || String(r.awayId) === String(teamId)) && Date.parse(r.date) < t0).sort((a, b) => a.date.localeCompare(b.date));
  if (!js.length || t0 - Date.parse(js.at(-1).date) >= SEGUIDA) return {};
  const pares = [];
  for (let i = js.length - 1; i > 0 && Date.parse(js[i].date) - Date.parse(js[i - 1].date) < RECESO; i--) if (Date.parse(js[i].date) - Date.parse(js[i - 1].date) < SEGUIDA) pares.push([String(js[i - 1].id), String(js[i].id)]);
  return Object.fromEntries(logs.flatMap((l) => {
    const suyos = l.games.filter((g) => g.minutes > 0), ids = new Set(suyos.map((g) => String(g.eventId))), van = pares.filter(([a]) => ids.has(a)), no = van.filter(([, b]) => !ids.has(b)).length;
    return van.length >= cfg.minimo && no / van.length >= cfg.parte && mean(suyos.slice(0, 10).map((g) => g.minutes)) >= cfg.minutos ? [[String(l.athlete.id), [no, van.length]]] : [];
  }));
}
// Fútbol: ni al suspendido ni al que quedó por fuera de la convocatoria se le publica nada.
export const juegaHoy = (log, de, liga) => !de || (!(de.alineacion && !de.alineacion.has(String(log.athlete.id))) && !suspendido(log.games, de.partidos, liga));

export async function getProps(league, gameId = null) {
  const lg = leagueById(league);
  if (!lg) throw httpError(400, 'Liga inválida');
  // shortcut: sin partido solo se cubren los próximos NEXT_GAMES de hoy (o de mañana si ya empezaron todos); para más, pedir por partido.
  const games = gameId ? [await getEvent(lg.id, gameId)] : await nextGames(lg.id);
  // Plantillas y después una lista plana de game logs, siempre con a lo sumo IN_FLIGHT pedidos a ESPN.
  const sides = games.flatMap((g) => [[g, g.home, g.away], [g, g.away, g.home]]);
  const rosters = await mapLimit(sides, IN_FLIGHT, ([, t]) => getRoster(lg.id, t.id).catch(gone));
  if (failed(rosters)) throw httpError(502, 'ESPN no devolvió las plantillas');
  // Sin props para quien no juega; el siguiente con más minutos toma su cupo. Si el reporte falla, salen todos.
  const injuries = await getInjuries(lg.id).catch(() => null);
  const out = new Set((injuries ?? []).filter((i) => SITS_OUT.has(i.status)).map((i) => String(i.athlete?.id)));
  // Fútbol: goles esperados, faltas del rival, suspendidos y la alineación si ya salió (lib/futbol-hoy.mjs).
  const hoyDeTodos = lg.sport === 'soccer' ? Promise.all(games.map((g) => hoyDe(lg.id, g).catch(() => ({})))) : null;
  const jobs = sides.flatMap((_, i) => (rosters[i] ?? []).filter((a) => !out.has(String(a.id))).map((a) => [i, a]));
  let logs = await mapLimit(jobs, IN_FLIGHT, ([, a]) => getGamelog(lg.id, a.id, null, { athlete: a }).catch(gone));
  if (failed(logs)) throw httpError(502, 'ESPN no devolvió los game logs de los jugadores');
  if (lg.sport === 'soccer') logs = await marcaBanca(logs, (ev, t) => alineacionDe(lg.id, ev, t), { equipos: sides.map(([, t]) => String(t.id)) });
  const bySide = sides.map(() => []);
  const hoy = hoyDeTodos && Object.fromEntries((await hoyDeTodos).map((h, k) => [games[k].id, h]));
  jobs.forEach(([i], k) => { if (logs[k]?.games.filter(played).length >= minimoDe(lg.id) && juegaHoy(logs[k], hoy?.[sides[i][0].id]?.[sides[i][1].id], lg.id)) bySide[i].push(logs[k]); });
  const [cfg, snap] = [OPP[lg.id], OPP[lg.id] && oppSnapshot(lg.id)];
  const oppRankTable = snap ? buildOppRankTable(snap, rankStats(cfg.stats)) : null; // Opp Rank por defensa y estadística (señal de matchup)
  const context = await sideContexts(lg, sides, injuries); // undefined: todo apagado en CONTEXT
  const data = bySide.flatMap((ls, i) => {
    const [g, t, o] = sides[i];
    const oppStats = snap ? { cfg, totals: snap[String(o.id)] } : undefined;
    const de = hoy?.[g.id]?.[t.id], sale = (l) => de?.alineacion?.get(String(l.athlete.id)); // con alineación, primero los que arrancan
    return ls.sort((a, b) => (sale(b) === true) - (sale(a) === true) || activity(b) - activity(a)).slice(0, PER_TEAM)
      .flatMap((l) => playerProps(l, lg.sport, { hoy: de && { goles: de.goles, faltas: de.faltas, titular: sale(l) ?? null }, league: lg.id, gameId: g.id, start: g.start, team: t.abbr, opp: o.abbr, oppId: o.id, oppStats, oppRankTable, context: context?.[i], contextCfg: CONTEXT[lg.id] }));
  });
  // Los partidos con los dos quintetos ya dentro del número: quien lo guarda sabe que no hace falta rehacerlo pronto.
  const conQuinteto = games.filter((_, i) => context?.[2 * i]?.quinteto && context[2 * i + 1]?.quinteto).map((g) => String(g.id));
  const cal = SEGUNDA[lg.id] ? await getSeasonResults(lg.id, { teamIds: sides.map(([, t]) => t.id) }).catch(() => []) : [];
  const descansa = Object.assign({}, ...(cal.length ? sides.map(([g, t], i) => descansan(bySide[i], cal, t.id, g.start, SEGUNDA[lg.id])) : []));
  return { source: 'oddsy', data, ...(conQuinteto.length && { conQuinteto }), ...(Object.keys(descansa).length && { descansa }) };
}

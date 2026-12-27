// En vivo: con lo que lleva un jugador (o el marcador) y cuánto falta, proyecta el final y avisa cuando el ritmo se sale
// de lo normal. Funciones puras: las usan la vista En vivo, el servidor (lib/espn.mjs → normLive) y los tests.
import { propOver, americanToDecimal, poissonPmf } from './betmath.js';
import { statOf } from './stats.js';

const clamp01 = (x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

// Fracción jugada del tiempo reglamentario (0..1). period/clock como los da ESPN: en fútbol clock son los segundos
// jugados; en NBA/WNBA, los que quedan del periodo. La WNBA y la FIBA (Euroliga, EuroCup) juegan cuartos de 10 min.
const PERIODS = { basketball: [4, 720], wnba: [4, 600], euroliga: [4, 600], eurocup: [4, 600] };
const OT_SECS = 300; // cada prórroga dura 5 min en la NBA, la WNBA y la FIBA
// Faltas con las que un jugador queda fuera: 6 en la NBA y la WNBA, 5 con reglas FIBA.
const FOUL_LIMIT = { basketball: 6, euroliga: 5, eurocup: 5 };
export const foulLimit = (league) => FOUL_LIMIT[league] ?? FOUL_LIMIT.basketball;
// Segundos del reloj de ESPN: el summary solo trae displayClock ("12:34", "45.2", "67'" en fútbol). En fútbol el
// añadido suma ("45'+2'" → 47 min) y el descanso y el final vienen en letras ("HT", "FT").
export function clockSecs(display) {
  const s = String(display ?? '').trim(), m = /^(\d+):(\d\d)/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const added = /^(\d+)'(?:\s*\+\s*(\d+)'?)?/.exec(s);
  if (added) return (Number(added[1]) + Number(added[2] ?? 0)) * 60;
  if (/^(HT|half[\s-]?time)$/i.test(s)) return 2700;
  if (/^(FT|full[\s-]?time)$/i.test(s)) return 5400;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}
// Fútbol: el añadido no adelanta el reloj reglamentario (ESPN deja clock en 2700 o 5400 mientras se juega; medido en
// los goles de la Premier 2025: los de "45'+n'" traen 2700 y los de "90'+n'", 5400), así que el 1.er tiempo no pasa de
// 0.5 ni el 2.º baja de ahí. Sin periodo, como antes: clock / 5400. La prórroga de copa (periodo 3+) ya no es de los 90'.
// Básquet: en prórroga cuenta el partido con las prórrogas que van (antes daba 1 y a un jugador "no le quedaba" nada).
export function progress(sport, league, { period, clock } = {}) {
  if (sport === 'soccer') {
    if (period > 2) return 1;
    if (period === 1) return clamp01(Math.min(clock, 2700) / 5400);
    if (period === 2) return clamp01(Math.max(Number.isFinite(clock) ? clock : 0, 2700) / 5400);
    return clamp01(clock / 5400);
  }
  const [n, len] = PERIODS[league] ?? PERIODS[sport] ?? PERIODS.basketball;
  if (period > n) {
    const ot = period - n, reg = n * len;
    return clamp01((reg + (ot - 1) * OT_SECS + (OT_SECS - Math.min(clock ?? OT_SECS, OT_SECS))) / (reg + ot * OT_SECS));
  }
  return clamp01(((period - 1) * len + (len - clock)) / (n * len));
}

// Cuántos partidos vale el promedio previo frente al ritmo de hoy. Marcador 8: scripts/live-backtest.mjs (NBA 2025-26)
// da de 2 a 8 empatados. Jugador 5: scripts/live-props-backtest.mjs (puntos, rebotes y asistencias de la NBA 2025-26, con
// playerShare) le gana a 1 por 9 errores estándar; de 3 a 20 empatan. shortcut: medido solo en la NBA.
export const PRIOR = { player: 5, total: 8 };

// Lo que falta: el ritmo mezcla lo esperado antes del partido (mean) con lo que lleva (current) en la fracción jugada.
// La varianza de lo que falta conserva la dispersión del jugador (varianza / media).
// minutes = parte de sus minutos normales que le quedan (minutesLeft: 0 si ya no vuelve); inflate ensancha la varianza.
export function remaining({ current, progress: f, mean, variance, prior = PRIOR.player, minutes = 1, inflate = 1 }) {
  const rate = (mean * prior + current) / (prior + f);
  const rem = Math.max(0, (1 - f) * rate * minutes);
  return { mean: rem, variance: (mean > 0 ? variance / mean : 1) * rem * inflate, projected: current + rem };
}

// P(termina por encima de line) con lo que lleva y lo que le falta.
export function liveOver(kind, current, rem, line) {
  const need = line - current;
  if (need < 0) return 1;
  if (!(rem.mean > 0)) return 0;
  return propOver(kind, rem.mean, rem.variance, need);
}

// Qué tan raro es lo que lleva frente a lo esperado a esta altura, en desvíos (+ va por encima).
export const paceZ = ({ current, progress: f, mean, variance }) => (current - f * mean) / Math.sqrt(Math.max(variance * f, 1));

// 0 = sin señal, 1 temprana, 2 moderada, 3 fuerte. El contexto del partido sube o baja un nivel.
export const LEVELS = ['', 'temprana', 'moderada', 'fuerte'];
export function strength(z, support = 0) {
  const a = Math.abs(z);
  const base = a >= 2 ? 3 : a >= 1.5 ? 2 : a >= 1 ? 1 : 0;
  return base && Math.min(3, Math.max(0, base + support)); // una señal temprana con el contexto en contra se cae
}

// ¿En problema de faltas? Una sola regla para la vista y para los avisos (lib/track.mjs): a una falta de quedar fuera,
// o a dos antes del último cuarto (el entrenador lo sienta). Sin periodo cuenta como antes del último.
export function foulTrouble(fouls, period, league) {
  const lim = foulLimit(league);
  return fouls >= lim - 1 || (fouls >= lim - 2 && !(period >= 4));
}
export const BLOWOUT = { margin: 18, from: 0.6 }; // partido definido: 18+ de diferencia pasado el 60 %
export const isBlowout = (margin, f) => f >= BLOWOUT.from && Math.abs(margin) >= BLOWOUT.margin;

// Cuánto cambia el contexto lo que le falta a un jugador. Fuera por faltas o expulsado → 0: es lógica y siempre vale.
// Lo demás son parámetros nuevos SIN medir (no hay jugadas en caché para saber las faltas ni el marcador por cuarto de
// cada jugador): quedan apagados (on: false) y con valores prudentes por si se miden: −15 % de minutos con problema de
// faltas, −10 % en una paliza y 15 % más de varianza cuando hay contexto. Encenderlos solo tras medirlos fuera de muestra
// (scripts/live-props-backtest.mjs con las faltas reconstruidas).
export const CONTEXT = { on: false, foul: 0.85, blowout: 0.9, inflate: 1.15 };
export function minutesLeft({ fouls = 0, period, league, margin = 0, progress: f = 0, ejected = false } = {}, cfg = CONTEXT) {
  if (ejected || fouls >= foulLimit(league)) return { minutes: 0, inflate: 1 };
  if (!cfg.on) return { minutes: 1, inflate: 1 };
  const foul = foulTrouble(fouls, period, league), blow = isBlowout(margin, f);
  return { minutes: (foul ? cfg.foul : 1) * (blow ? cfg.blowout : 1), inflate: foul || blow ? cfg.inflate : 1 };
}

// Contexto que empuja la estadística de un jugador: s = +1 apoya el lado, −1 lo contradice. null si no aplica.
export function scriptFor(sport, stat, side, { margin, progress: f, fouls = 0, period, league, ejected = false }) {
  const dir = side === 'Over' ? 1 : -1;
  if (sport === 'basketball') {
    if (ejected || fouls >= foulLimit(league)) return { s: -dir, text: ejected ? 'Lo expulsaron: ya no vuelve.' : `Quedó fuera con ${fouls} faltas: ya no vuelve.` };
    if (foulTrouble(fouls, period, league)) return { s: -dir, text: `Tiene ${fouls} faltas: puede sentarse para no quedar fuera.` };
    if (isBlowout(margin, f)) return { s: -dir, text: 'Partido muy definido: los titulares suelen descansar al final.' };
  }
  return null;
}

const NO_PACE = /_long$|^(dd|td)$/; // la más larga y el doble-doble no se acumulan con el tiempo
const MIN_F = 0.1, MAX_F = 0.95; // al inicio el ritmo es ruido; al final ya no hay líneas

// f = fracción del reloj (lo que se muestra); w = fracción de la producción esperada a esta altura (curva de anotación).
function signal({ id, kind, current, f, w = f, mean, variance, line, script, prior, minutes, inflate }) {
  const base = { current, progress: w, mean, variance, prior, minutes, inflate };
  const z = paceZ(base);
  const side = z >= 0 ? 'Over' : 'Under';
  const sc = script?.(side) ?? null;
  const level = strength(z, sc?.s ?? 0);
  if (!level) return null;
  const rem = remaining(base);
  return { id, kind, side, current, progress: f, expected: w * mean, mean, line, z, level, rem, projected: rem.projected, pOver: liveOver(kind, current, rem, line), script: sc, aligned: [1 + (sc?.s > 0), 1 + !!sc] };
}

// Señales de props de un partido en vivo. props = Prop[] de /api/props (Over y Under de cada línea); live = normLive.
export function propSignals(props, live, sport) {
  const f = live.progress;
  if (f < MIN_F || f > MAX_F) return [];
  const players = new Map(live.players.map((p) => [p.id, p]));
  const out = [];
  for (const pr of props) {
    const pl = players.get(pr.athleteId);
    if (pr.side !== 'Over' || !pl || NO_PACE.test(pr.stat) || !(pr.mean > 0)) continue;
    const current = statOf(sport, pr.stat, pl.stats);
    if (current == null) continue;
    const [team, opp] = pl.teamId === live.home.id ? [live.home, live.away] : [live.away, live.home];
    const margin = (team.score ?? 0) - (opp.score ?? 0);
    const ctx = { margin, progress: f, fouls: pl.stats.pf ?? 0, period: live.period, league: live.league, ejected: !!pl.ejected };
    const sig = signal({ id: pr.id, kind: pr.kind, current, f, w: playerShare(sport, f), mean: pr.mean, variance: pr.variance, line: pr.line,
      ...minutesLeft(ctx), script: (side) => scriptFor(sport, pr.stat, side, ctx) });
    if (sig) out.push({ ...sig, player: pr.player, athleteId: pr.athleteId, team: team.abbr, stat: pr.stat });
  }
  // Una por jugador, la más fuerte: las combinadas (pase + tierra) repetían la misma señal.
  const best = new Map();
  for (const s of out) {
    const b = best.get(s.athleteId);
    if (!b || s.level > b.level || (s.level === b.level && Math.abs(s.z) > Math.abs(b.z))) best.set(s.athleteId, s);
  }
  return [...best.values()];
}

// Total del partido contra la línea previa de Oddsy (mercado 'ou'). Desvíos como SIGMA_T de lib/ratings.mjs (el test
// lo compara); en conteos, varianza = dispersión × media (fútbol ~ Poisson). Por liga antes que
// por deporte: la WNBA (16.4, reajustado con la WNBA 2025 en caché) anota menos que la NBA.
export const TOTAL = { basketball: { kind: 'normal', sd: 19.1 }, wnba: { kind: 'normal', sd: 16.4 }, soccer: { kind: 'count', disp: 1 } };
// total = la línea (número) o { line, pOver } de totalPrior. En conteos (fútbol) la línea no es la media: con 2.5 y
// Más al 50 % la media de Poisson es 2.67, y usar 2.5 dejaba el Más en 46 %. La media sale de la P(Más) de Oddsy
// (poissonMean); sin ella vale 50 %, que es como se elige la línea principal. En básquet (normal) la media es la línea.
export function totalSignal(live, total, sport) {
  const { line, pOver } = total && typeof total === 'object' ? total : { line: total };
  const t = TOTAL[live.league] ?? TOTAL[sport], f = live.progress;
  if (!t || !(line > 0) || f < MIN_F || f > MAX_F) return null;
  const mean = t.kind === 'normal' ? line : poissonMean(line, pOver ?? 0.5);
  const variance = t.kind === 'normal' ? t.sd ** 2 : t.disp * mean;
  return signal({ id: `${live.id}|total`, kind: t.kind, current: (live.home.score ?? 0) + (live.away.score ?? 0), f, w: scoringShare(sport, f), mean, variance, line, prior: PRIOR.total });
}

// Poisson inverso: la media con la que P(X > line) = pOver. Bisección (la cola crece con la media).
export function poissonMean(line, pOver) {
  const k = Math.floor(line), p = Math.min(0.98, Math.max(0.02, Number.isFinite(pOver) ? pOver : 0.5));
  const over = (m) => { let c = 0; for (let i = 0; i <= k; i++) c += poissonPmf(i, m); return 1 - c; };
  let lo = 0.01, hi = Math.max(4, 4 * (k + 1));
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (over(mid) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

// Línea del total principal: el fútbol trae seis 'ou' (0.5 a 5.5); vale la más pareja, como picksOf en lib/markets.mjs.
const evenness = (m) => Math.abs(m.selections[0].p - 0.5);
export const mainTotal = (markets) => (markets ?? []).filter((m) => m.key === 'ou')
  .reduce((a, m) => (a && evenness(a) <= evenness(m) ? a : m), null)?.selections[0].line ?? null;
// Lo mismo con la P(Más) de esa línea, para totalSignal: { line, pOver } | null.
export function totalPrior(markets) {
  const line = mainTotal(markets);
  if (line == null) return null;
  const s = markets.find((m) => m.key === 'ou' && m.selections[0].line === line).selections[0];
  return { line, pOver: Number.isFinite(s.p) ? s.p : null };
}

// Probabilidad de ganar de ESPN para mostrar: solo trae la del local. En fútbol hay empate, así que 1 − local NO es la
// del visitante (es visitante o empate): away = null.
export const winProbs = (wp, sport) => (Number.isFinite(wp) ? { home: wp, away: sport === 'soccer' ? null : 1 - wp } : null);

// Cuota decimal escrita a mano (1.91 o 1,91). Oddsy solo maneja decimal: una combinada de 150.00 es 150, no +150.
export function parseOdds(v) {
  const t = String(v ?? '').trim(), x = Number(t.replace(',', '.'));
  return x > 1 && !t.startsWith('+') ? x : null; // «+150» es americana: leerla como 150.00 inventaría una fortuna
}

// Parte del total que se anota, en promedio, al terminar el 1.º, 2.º y 3.er cuarto, de la temporada anterior a la del
// backtest. NBA 2024-25 (1231 partidos): el 4.º rinde ~24 %; en 2025-26 mejora el log-loss por 0.0016 ± 0.0004
// (pareado). shortcut: la WNBA usa la de la NBA sin medir.
// Fútbol: parte de los goles al minuto 15, 30, 45 (con el añadido del 1.er tiempo), 60 y 75, y al 90:00 (end: el 8 %
// cae en el añadido final, cuando el reloj de ESPN ya está en 5400). El gol por minuto sube durante el partido, como
// en Dixon y Robinson (1998, «A birth process model for association football matches»). Medida en la Premier y LaLiga
// de 2024 y 2025 (1501 partidos, scripts/live-soccer-backtest.mjs) y probada en las de 2026 (715 partidos, 10 725
// filas: minutos 15/30/45/60/75 × líneas 1.5/2.5/3.5): log-loss 0.4358 lineal → 0.4270 (pareado 0.0088 ± 0.0026), y
// gana en cada minuto. shortcut: las demás ligas usan esta sin medir.
const CURVE = { basketball: [0.25, 0.5, 0.753], soccer: { pts: [0.13, 0.266, 0.445, 0.603, 0.763], end: 0.92 } };
export function scoringShare(sport, f, curves = CURVE) {
  const c = curves[sport];
  if (!c) return f;
  const pts = [0, ...(c.pts ?? c), c.end ?? 1], n = pts.length - 1, i = Math.min(n - 1, Math.max(0, Math.floor(f * n)));
  return pts[i] + (pts[i + 1] - pts[i]) * (f * n - i);
}

// Lo mismo para un jugador (puntos, rebotes, asistencias): los de la rotación juegan más al principio de cada mitad y
// descansan en el 4.º, que les rinde ~22 %. NBA 2025-26 (scripts/live-props-backtest.mjs, 41 121 filas): medida en una
// mitad de la temporada y probada en la otra, baja el log-loss por 0.0010 ± 0.0005 (pareado). shortcut: sin jugadas de
// 2024-25 en caché, la curva es de la misma temporada del backtest.
const PLAYER_CURVE = { basketball: [0.268, 0.519, 0.779] };
export const playerShare = (sport, f) => scoringShare(sport, f, PLAYER_CURVE);

// ---------- pausas del partido ----------
// Orden: lo específico antes que "timeout" o "end". Duraciones típicas en segundos (estimación, no reloj oficial).
const STOPS = [
  [/official timeout|tv timeout/i, 'tv', 'Pausa comercial', 150],
  [/timeout/i, 'timeout', 'Tiempo muerto', 90],
  [/review|challenge/i, 'review', 'Revisión de jugada', 90],
  [/injury/i, 'injury', 'Atención a un lesionado', 120],
  [/halftime|end (of )?(the )?half/i, 'half', 'Medio tiempo', 900],
  [/end (of )?(the )?(period|quarter|regulation)/i, 'period', 'Fin del periodo', 120],
];
export function stopOf(text) {
  const hit = STOPS.find(([rx]) => rx.test(String(text ?? '')));
  return hit ? { kind: hit[1], label: hit[2] } : null;
}
// Segundos que faltarían para que siga el juego; null sin hora de inicio de la pausa. at = hora real de la jugada.
export function windowLeft(stop, now = Date.now()) {
  const at = Date.parse(stop?.at ?? '');
  const dur = STOPS.find((s) => s[1] === stop?.kind)?.[3];
  return Number.isFinite(at) && dur ? Math.max(0, Math.round(dur - (now - at) / 1000)) : null;
}
// ¿La pausa sigue en el partido real? ESPN publica las jugadas ~6 min tarde (medido el 2026-10-18), así que
// un tiempo muerto ya terminó cuando llega; el medio tiempo suele seguir. Sin hora: solo el medio tiempo.
export function isActive(stop, now = Date.now()) {
  const left = windowLeft(stop, now);
  return left == null ? stop?.kind === 'half' : left > 0;
}

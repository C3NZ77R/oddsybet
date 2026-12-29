// Vigía: revisa solo que ESPN siga mandando lo que usamos, que los resultados no traigan algo raro (lib/entradas.mjs) y, los lunes, si algún mercado dejó de cumplir lo que dice. Antes un 200 con
// el formato cambiado se leía como «no hay partidos» y el informe de deriva solo salía si alguien lo pedía.
// Va dentro del tick del registro (cada 15 min), a las 6 a. m. y 6 p. m. de Colombia: no necesita otro cron. Lo último queda en /api/health
// («vigia») y en el registro de Vercel; con TELEGRAM_OWNER_CHAT avisa además al dueño, nunca al canal.
import { boxPlayers, crudosDe, logEvent, normGamelog, normInjuries, normLive, normScoreboard } from './espn.mjs';
import { rarezas } from './entradas.mjs';
import { revisaAyer } from './doble-fuente.mjs';
import { shadowReport, REPORT } from './shadow.mjs';
import { dateOf } from './chat-time.mjs';
import { sendTelegram } from './telegram.mjs';

const DAY = 864e5, HORAS = [11, 23], LLAVE = 'vigia';
const casi = (xs, f) => xs.filter(f).length >= 0.9 * xs.length; // un dato suelto que falta no es un cambio de formato
const falla = (j) => (j?.falla ? j.falla : j?.code != null || j?.error ? 'respondió un error' : null);

/** Lo que ya no viene como lo usamos, en frases; [] si todo está. Los cuatro son las respuestas crudas de la NBA (crudosDe). */
export function revisaEspn({ marcador, resumen, registro, lesiones }) {
  const malo = [], mira = (que, j, f) => { try { const m = falla(j) ?? f(j); if (m) malo.push(que + ': ' + m); } catch (err) { malo.push(que + ': no se pudo leer (' + err.message + ')'); } };
  mira('marcadores', marcador, (j) => {
    if (!Array.isArray(j?.events)) return 'no trae la lista de partidos';
    const gs = normScoreboard(j, 'nba'), jugados = gs.filter((g) => g.status.state === 'post');
    return !casi(gs, (g) => g.id && g.start && g.home?.id && g.away?.id && g.home.abbr && g.home.id !== g.away.id) ? 'partidos sin equipos o sin fecha'
      : !casi(j.events, (e) => ['pre', 'in', 'post'].includes(e.status?.type?.state)) ? 'partidos sin estado' : !casi(jugados, (g) => g.home.score != null && g.away.score != null) ? 'partidos terminados sin marcador' : null;
  });
  if (resumen) mira('resumen del partido', resumen, (j) => {
    const g = normLive(j, 'nba'), de = (t, k) => boxPlayers(j, 'basketball').filter((p) => p.teamId === t.id).reduce((s, p) => s + (p.stats[k] ?? 0), 0);
    if (g.home?.score == null || g.away?.score == null || g.status.state !== 'post') return 'sin marcador o sin estado';
    for (const t of [g.home, g.away]) {
      if (de(t, 'min') < 200) return 'los minutos no suman un partido'; // 240 por equipo
      if (Math.abs(de(t, 'pts') - t.score) > 2) return 'los puntos de los jugadores no suman el marcador';
    }
    return null;
  });
  if (registro) mira('registro del jugador', registro, (j) => {
    const gs = normGamelog(j, 'basketball');
    if (!gs.length) return 'sin partidos';
    const jugo = gs.filter((g) => g.stats.min > 0);
    return !casi(gs, (g) => g.date && g.opp.id && g.stats.pts != null) ? 'partidos sin fecha, rival o puntos'
      : jugo.length < gs.length / 2 ? 'sin minutos' : !casi(jugo, (g) => g.stats.min <= 65 && g.stats.reb <= 40 && g.stats.pts <= 90 && g.stats.pts >= 3 * (g.stats['3pm'] ?? 0)) ? 'estadísticas corridas de columna' : null;
  });
  mira('lesiones', lesiones, (j) => {
    if (!Array.isArray(j?.injuries)) return 'no trae la lista';
    const is = normInjuries(j.injuries);
    return !is.length ? (resumen ? 'vacía en plena temporada' : null) : !casi(is, (i) => i.athlete?.id && i.status && i.teamId) ? 'sin jugador, estado o equipo' : !casi(is, (i) => i.date) ? 'sin fecha del reporte' : null;
  });
  return malo;
}

const MERCADO = { basketball: 'básquet', soccer: 'fútbol', tennis: 'tenis', tabletennis: 'tenis de mesa' };
export const fraseDeriva = (d) => (MERCADO[d.sport] ?? d.sport) + ' · ' + d.market + ': decía ' + Math.round(d.said * 100) + ' % y cumplió ' + Math.round(d.hit * 100) + ' % en ' + d.n + ' picks' + (d.desde ? ', desde el ' + d.desde.slice(0, 10) : '');

/** ¿Toca ahora? El tick corre cada 15 min: el primer cuarto de hora de cada turno. */
export const toca = (now) => { const d = new Date(now); return HORAS.includes(d.getUTCHours()) && d.getUTCMinutes() < 15; };

/** deps: { db, crudos(dias), avisa(texto) | null, segunda(rows, { now }) }. Guarda y devuelve { at, espn: [], datos: [], modelos: [], marcadores: [] }. datos: lib/entradas.mjs;
 *  marcadores: los de ayer que no coinciden con LiveScore (lib/doble-fuente.mjs), una vez al día. */
export async function runVigia({ db, crudos = (dias) => crudosDe('nba', dias), avisa = null, segunda = revisaAyer }, { now = Date.now() } = {}) {
  if (!toca(now)) return null;
  const antes = await db?.cacheGet(LLAVE).catch(() => null), lunes = new Date(now).getUTCDay() === 1 && new Date(now).getUTCHours() === HORAS[0];
  const espn = await crudos([1, 2].map((d) => dateOf('hoy', now - d * DAY).ymd)).then(revisaEspn, (err) => ['no se pudo revisar: ' + err.message]);
  let modelos = antes?.modelos ?? [];
  if (lunes && db) {
    const picks = await db.rowsSince({ since: new Date(now - REPORT.driftDays * DAY).toISOString(), source: 'live', settled: true, select: 'id,sport,market,p,status,game_start' }).catch(() => null);
    if (picks) modelos = shadowReport({ picks }, { now }).drift.filter((d) => d.alert).map(fraseDeriva);
  }
  let marcadores = antes?.marcadores ?? [];
  if (db && new Date(now).getUTCHours() === HORAS[0]) {
    const rows = await db.rowsSince({ since: new Date(now - 2 * DAY).toISOString(), source: 'live', settled: true, select: 'league,sport,game_id,game_start,home,away,score' }).catch(() => null);
    if (rows) marcadores = await segunda(rows, { now }).catch(() => []);
  }
  const datos = rarezas(), liga = (x) => x.replace(/[\d.]+/g, '#'); // el mismo daño cambia de número cada día: se avisa una vez
  const v = { at: new Date(now).toISOString(), espn, datos, modelos, marcadores };
  const nuevo = [...espn.filter((x) => !antes?.espn?.includes(x)), ...datos.filter((x) => !antes?.datos?.some((y) => liga(y) === liga(x))), ...marcadores.filter((x) => !antes?.marcadores?.includes(x)), ...(lunes ? modelos : [])];
  if (nuevo.length) logEvent('vigia', { espn, datos, modelos, marcadores });
  if (nuevo.length && avisa) await avisa('Oddsy, revisión automática:\n' + nuevo.map((x) => '- ' + x).join('\n')).catch((err) => console.error('vigia: aviso', err.message));
  await db?.cacheSet(LLAVE, v, 10 * 86_400).catch(() => {});
  return v;
}
export const ultimaVigia = (db) => (db ? db.cacheGet(LLAVE).catch(() => null) : null);

export function vigiaDeps(db, env = process.env) {
  const token = env.TELEGRAM_BOT_TOKEN, chat = env.TELEGRAM_OWNER_CHAT;
  return { db, avisa: token && chat ? (text) => sendTelegram({ token, chat, text }) : null };
}

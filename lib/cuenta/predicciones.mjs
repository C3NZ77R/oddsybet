// «¿Quién gana?»: elegir antes de que empiece, cerrar con el resultado real, racha, votos y tabla. El partido (inicio,
// estado, equipos y nuestra estimación) lo resuelve el servidor: del navegador solo llegan la clave y el lado.
import { httpError } from '../espn.mjs';
import { leagueById } from '../../public/leagues.js';
import { DEPORTE, DIA, HORA, claveDe, deporteDe, diaBogota, nombreLiga, partirClave, ymd } from '../app2/comun.mjs';
import { VOID_AFTER_MS, gradePick, marcadorDe, resultsOf } from '../picklog.mjs';
import { rateOk } from '../ratelimit.mjs';
import { falla, frena, sumaGemas, textoLado } from './gemas.mjs';
import { PREDICCIONES_POR_DIA, PREMIOS } from './premios.mjs';

const enc = encodeURIComponent, iso = (x) => new Date(x).toISOString();
// ESPN agrupa por el día de Nueva York: en verano, lo que empieza a las 11 de la noche en Colombia ya es del día siguiente.
const diaNY = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(t)).replaceAll('-', '');
export const tardeEnEspn = (inicio, espnDate) => diaNY(inicio) > espnDate;
export const CERRAR_TRAS_MS = 100 * 60_000; // antes no ha terminado casi ningún partido: no se pregunta por él
const PAGINA = 30, MIN_VOTOS = 10, PEREZOSO_MS = 4000, REPASO_MS = 45 * 60_000, TABLA_MS = 60_000;
const LADOS = ['local', 'empate', 'visitante'];

// ---------- calificar ----------
// El ganador como un pick del registro (lib/picklog.mjs): fútbol a los 90 minutos, tenis con retiro anulado.
// → { estado, marcador }
export function califica(sport, lado, r) {
  const futbol = sport === 'soccer', g = gradePick({ sport, market: futbol ? '1x2' : 'ml', side: futbol ? LADOS.indexOf(lado) : lado === 'local' ? 0 : 1, line: null }, r);
  return { estado: g.status, marcador: marcadorDe(sport, r) };
}

// ---------- racha ----------
// filas: todas las de una persona, por orden de inicio. Las nulas y las pendientes no cortan.
export function rachaDe(filas) {
  const n = { ganada: 0, perdida: 0, nula: 0, pendiente: 0 };
  let actual = 0, mejor = 0;
  for (const f of filas) {
    n[f.status]++;
    if (f.status === 'ganada') mejor = Math.max(mejor, ++actual); else if (f.status === 'perdida') actual = 0;
  }
  return { actual, mejor, ganadas: n.ganada, perdidas: n.perdida, nulas: n.nula, pendientes: n.pendiente };
}
// Premios de racha ganados en toda la historia. La racha se nombra por su primer acierto; se cuenta solo hasta la primera
// pendiente: un partido que cierra tarde podría entrar antes y cambiarle el nombre (y premiarla dos veces).
export function hitosDe(filas) {
  const out = [];
  let n = 0, primera = null;
  for (const f of filas) {
    if (f.status === 'pendiente') break;
    if (f.status === 'perdida') n = 0;
    if (f.status !== 'ganada') continue;
    if (++n === 1) primera = f.id;
    if (PREMIOS.rachas[n]) out.push({ ref: `${primera}:${n}`, delta: PREMIOS.rachas[n] });
  }
  return out;
}
const historia = (db, usuario) => db.paged(`oddsy_predictions?user_id=eq.${enc(usuario)}&select=id,status,sport,game_start&order=game_start,id`);
export const rachaDeUsuario = async (db, usuario) => rachaDe(await historia(db, usuario)); // la usa auth/me

async function premiaRachas(db, usuario, filas) {
  const hitos = hitosDe(filas ?? await historia(db, usuario));
  if (!hitos.length) return 0;
  const ya = new Set((await db.rest(`oddsy_gems?user_id=eq.${enc(usuario)}&reason=eq.racha&select=ref`)).map((g) => g.ref));
  const faltan = hitos.filter((x) => !ya.has(x.ref));
  if (faltan.length) await sumaGemas(db, faltan.map((x) => ({ user_id: usuario, delta: x.delta, reason: 'racha', ref: x.ref })));
  return faltan.length;
}

// ---------- formas ----------
const equipoGuardado = (e) => ({ id: e.id ?? null, nombre: e.nombre, corto: e.corto ?? e.nombre, abbr: e.abbr ?? null, color: e.color ?? null, ...('ranking' in e && { ranking: e.ranking }) });
const prediccionDe = (f, gemas = 0) => ({ id: f.id, partido: claveDe(f.league, f.game_id), liga: f.league, ligaNombre: nombreLiga(f.league), deporte: DEPORTE[f.sport], inicio: iso(f.game_start),
  local: f.home, visitante: f.away, lado: f.side, texto: textoLado(f), p: f.p == null ? null : Number(f.p), estado: f.status, marcador: f.score, gemas });
const agrupa = (filas, de) => { const m = new Map(); for (const f of filas) { const k = de(f); (m.get(k) ?? m.set(k, []).get(k)).push(f); } return [...m.values()]; };
const PARTIDO_REAL = async (x) => (await import('../app2/cartelera.mjs')).partidoLigero(x);

export function crearPredicciones({ partido = PARTIDO_REAL, resultados = resultsOf, limite = rateOk } = {}) {
  // ---------- cerrar ----------
  // Pendientes que ya debieron acabar, agrupadas por liga y fecha: un marcador de ESPN por grupo. usuario: solo las suyas.
  async function cerrar({ db, now = Date.now(), left = () => true, usuario = null }) {
    const out = { cerradas: 0, ganadas: 0, nulas: 0, rachas: 0, fallas: 0 }, de = usuario ? `&user_id=eq.${enc(usuario)}` : '';
    const filas = await db.paged(`oddsy_predictions?status=eq.pendiente&game_start=lt.${enc(iso(now - CERRAR_TRAS_MS))}${de}&select=id,user_id,league,sport,game_id,espn_date,game_start,side&order=game_start,id`);
    for (const grupo of agrupa(filas, (f) => `${f.league}|${f.espnDate}`)) {
      if (!left()) break;
      const { league, espnDate, sport } = grupo[0], lg = leagueById(league);
      try {
        const res = lg ? await resultados(lg, espnDate) : new Map();
        let otroDia = null; // ESPN agrupa por la fecha del este de EE. UU. y corre los partidos movidos: también se mira el día siguiente
        for (const juego of agrupa(grupo, (f) => f.gameId)) {
          const id = juego[0].gameId, viejo = now - Date.parse(juego.at(-1).gameStart);
          let r = res.get(id);
          if (!r && lg && (viejo > 6 * HORA || tardeEnEspn(juego[0].gameStart, espnDate))) r = (otroDia ??= await resultados(lg, ymd(Date.parse(`${espnDate.slice(0, 4)}-${espnDate.slice(4, 6)}-${espnDate.slice(6)}T12:00:00-05:00`) + DIA))).get(id);
          if (!r && viejo <= VOID_AFTER_MS) continue;
          for (const lado of agrupa(juego, (f) => f.side)) {
            const { estado, marcador } = r ? califica(sport, lado[0].side, r) : { estado: 'nula', marcador: null };
            out.cerradas += await cierra(db, lado, estado, marcador, now, de);
            if (estado === 'ganada') out.ganadas += lado.length; else if (estado === 'nula') out.nulas += lado.length;
          }
        }
      } catch (e) { out.fallas++; console.error('predicciones: no se cerró', league, espnDate, e.message); } // ESPN caído no es «sin resultado»: se reintenta
    }
    // Rachas de quienes cerraron algo hace poco (también lo de una corrida que se cortó a la mitad).
    const quienes = usuario ? (out.cerradas ? [usuario] : []) : [...new Set((await db.paged(`oddsy_predictions?settled_at=gte.${enc(iso(now - REPASO_MS))}&select=user_id&order=id`)).map((f) => f.userId))];
    for (let i = 0; i < quienes.length && left(); i += 6) for (const n of await Promise.all(quienes.slice(i, i + 6).map((u) => premiaRachas(db, u)))) out.rachas += n;
    return out;
  }
  // Un lado de un partido. Primero las gemas (únicas por predicción) y después el estado: si se corta entre las dos, la
  // próxima corrida lo repite sin duplicar. El update exige que siga pendiente: dos corridas a la vez no la cierran dos veces.
  async function cierra(db, filas, estado, marcador, now, de) {
    const f = filas[0], hasta = Math.max(...filas.map((x) => Date.parse(x.gameStart)));
    if (estado === 'ganada') await sumaGemas(db, filas.map((x) => ({ user_id: x.userId, delta: PREMIOS.acierto, reason: 'acierto', ref: String(x.id) })));
    const hechas = await db.rest(`oddsy_predictions?league=eq.${enc(f.league)}&game_id=eq.${enc(f.gameId)}&espn_date=eq.${enc(f.espnDate)}&side=eq.${f.side}&status=eq.pendiente&game_start=lt.${enc(iso(hasta + 1))}${de}&select=id`,
      { method: 'PATCH', body: { status: estado, score: marcador, settled_at: iso(now) }, prefer: 'return=representation' });
    return hechas?.length ?? 0;
  }

  // ---------- rutas ----------
  const tablas = new Map(); // periodo → { t, filas }: la misma para todos durante un minuto
  const PERIODO = { semana: 7, mes: 30, siempre: 0 };
  const desdeDe = (periodo, now) => iso(PERIODO[periodo] ? now - PERIODO[periodo] * DIA : 0);
  async function tabla(db, periodo, now) {
    const ya = tablas.get(periodo);
    if (ya && now - ya.t < TABLA_MS && now >= ya.t) return ya.filas;
    const filas = await db.rpc('oddsy_ranking', { p_since: desdeDe(periodo, now), p_limit: 100 }) ?? [];
    tablas.set(periodo, { t: now, filas });
    return filas;
  }

  const rutas = {
    'POST predecir': async ({ yo, db, now, body }) => {
      await frena(limite, db, `predecir:${yo.id}`, 40);
      const c = partirClave(body.partido), lado = body.lado;
      if (!c) throw falla(400, 'No reconocemos ese partido.');
      if (!LADOS.includes(lado)) throw falla(400, 'Elige quién gana.');
      if (lado === 'empate' && deporteDe(c.liga) !== 'futbol') throw falla(400, 'En este deporte no hay empate.');
      const g = await partido({ ...c, db, now }).catch((e) => { console.error('predecir:', e.message); throw falla(503, 'No pudimos confirmar el partido. Intenta de nuevo en un momento.', 'fuente'); });
      if (!g) throw falla(404, 'No encontramos ese partido.');
      const empezo = () => falla(409, 'Ese partido ya empezó: no se puede elegir ni cambiar.', 'empezo');
      if (g.estado === 'aplazado') throw falla(409, 'Ese partido se aplazó.', 'aplazado');
      if (g.estado !== 'previa' || !(Date.parse(g.inicio) > now)) throw empezo();
      const p = g.gana?.[lado];
      const fila = await db.rpc('oddsy_predict', { p_user: yo.id, p_league: c.liga, p_sport: leagueById(c.liga).sport, p_game: c.id, p_date: g.espnDate ?? ymd(Date.parse(g.inicio)), p_start: iso(g.inicio),
        p_home: equipoGuardado(g.local), p_away: equipoGuardado(g.visitante), p_side: lado, p_p: Number.isFinite(p) ? p : null, p_max: PREDICCIONES_POR_DIA });
      if (!fila) throw Date.parse(g.inicio) > Date.now() + 60_000 ? falla(409, 'Ese partido se movió de fecha y tu elección quedó anulada.', 'anulada') : empezo(); // empezó mientras tanto, o ya se cerró
      if (fila.error === 'tope') throw falla(429, `Hoy ya elegiste ${PREDICCIONES_POR_DIA} partidos. Mañana puedes elegir más.`, 'tope');
      return { prediccion: prediccionDe(fila), racha: await rachaDeUsuario(db, yo.id) };
    },
    'GET predicciones': async ({ yo, db, now, q }) => {
      await frena(limite, db, `predicciones:${yo.id}`, 90);
      const estado = q('estado', /^(pendiente|ganada|perdida|nula|cerrada)$/), cursor = q('desde', /^\d{12,14}-\d{1,18}$/), u = enc(yo.id);
      let todas = await historia(db, yo.id);
      if (todas.some((f) => f.status === 'pendiente' && now - Date.parse(f.gameStart) > CERRAR_TRAS_MS)) { // cierre perezoso, con tope de tiempo
        let reloj; const fin = Date.now() + PEREZOSO_MS;
        const listo = await Promise.race([cerrar({ db, now, usuario: yo.id, left: () => Date.now() < fin }).then((r) => r.cerradas > 0), new Promise((ok) => { reloj = setTimeout(ok, PEREZOSO_MS, false); })]).catch((e) => console.error('predicciones: cierre al leer:', e.message));
        clearTimeout(reloj);
        if (listo) todas = await historia(db, yo.id);
      }
      const antes = estado === 'pendiente' ? ['gt', 'asc'] : ['lt', 'desc']; // pendientes: primero la que sigue; las demás: la más reciente
      let filtro = estado === 'cerrada' ? '&status=neq.pendiente' : estado ? `&status=eq.${estado}` : '';
      if (cursor) { const [ms, id] = cursor.split('-'), t = enc(`"${iso(Number(ms))}"`); filtro += `&or=(game_start.${antes[0]}.${t},and(game_start.eq.${t},id.${antes[0]}.${id}))`; }
      const filas = await db.rest(`oddsy_predictions?user_id=eq.${u}${filtro}&select=*&order=game_start.${antes[1]},id.${antes[1]}&limit=${PAGINA + 1}`);
      const pagina = filas.slice(0, PAGINA), ult = pagina.at(-1), ganadas = pagina.filter((f) => f.status === 'ganada').map((f) => f.id);
      const gemas = new Map((ganadas.length ? await db.rest(`oddsy_gems?user_id=eq.${u}&reason=eq.acierto&ref=in.(${ganadas.join(',')})&select=ref,delta`) : []).map((g) => [g.ref, g.delta]));
      const cuenta = (s) => { const fs = todas.filter((f) => f.sport === s), n = (e) => fs.filter((f) => f.status === e).length; return { ganadas: n('ganada'), perdidas: n('perdida') }; };
      return { filas: pagina.map((f) => prediccionDe(f, gemas.get(String(f.id)) ?? 0)), sigue: filas.length > PAGINA ? `${Date.parse(ult.game_start)}-${ult.id}` : null, racha: rachaDe(todas),
        deportes: { futbol: cuenta('soccer'), basket: cuenta('basketball'), tenis: cuenta('tennis'), mesa: cuenta('tabletennis') } };
    },
    'GET mis-votos': async ({ yo, db }) => {
      await frena(limite, db, `mis-votos:${yo.id}`, 90);
      const filas = await db.rest(`oddsy_predictions?user_id=eq.${enc(yo.id)}&status=eq.pendiente&select=league,game_id,side&order=game_start.desc&limit=500`);
      return Object.fromEntries(filas.map((f) => [claveDe(f.league, f.game_id), f.side]));
    },
    'GET votos': { publica: true, fn: async ({ yo, db, q, ip }) => {
      await frena(limite, db, `votos:${ip}`, 120);
      const c = partirClave(q('partido'));
      if (!c) throw httpError(400, 'No reconocemos ese partido.');
      const [v, mio] = await Promise.all([db.rpc('oddsy_votes', { p_league: c.liga, p_game: c.id }),
        yo ? db.rest(`oddsy_predictions?user_id=eq.${enc(yo.id)}&league=eq.${enc(c.liga)}&game_id=eq.${enc(c.id)}&select=side`) : []]);
      return { mio: mio[0]?.side ?? null, votos: v?.total >= MIN_VOTOS ? v : null };
    } },
    'GET ranking': { publica: true, fn: async ({ yo, db, now, q, ip }) => {
      await frena(limite, db, `ranking:${ip}`, 60);
      const periodo = q('periodo', /^(semana|mes|siempre)$/) ?? 'semana', todas = await tabla(db, periodo, now);
      const fila = (f, i) => ({ puesto: i + 1, username: f.username, apodo: f.apodo, avatar: f.avatar, ganadas: Number(f.ganadas), perdidas: Number(f.perdidas), racha: Number(f.racha), ...(yo && f.user_id === yo.id && { yo: true }) });
      const filas = todas.map(fila);
      let mio = filas.find((f) => f.yo) ?? null;
      if (!mio && yo?.completa) { // fuera de la tabla (o con el perfil privado): sus números, sin puesto
        const r = rachaDe((await historia(db, yo.id)).filter((f) => Date.parse(f.gameStart) >= Date.parse(desdeDe(periodo, now))));
        if (r.ganadas + r.perdidas) mio = { puesto: null, username: yo.cuenta.username, apodo: yo.cuenta.apodo, avatar: yo.cuenta.avatar, ganadas: r.ganadas, perdidas: r.perdidas, racha: r.actual, yo: true };
      }
      return { filas, mio };
    } },
  };
  return { rutas, cerrar };
}

export const { rutas, cerrar: cerrarPredicciones } = crearPredicciones();

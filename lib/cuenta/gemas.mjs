// Gemas: saldo y movimientos, visita del día y videos con pregunta. Cada suma lleva un (motivo, ref) único en la base:
// repetir la petición, o mandar veinte a la vez, no suma dos veces.
import { httpError } from '../espn.mjs';
import { diaBogota, textoJugada } from '../app2/comun.mjs';
import { rateOk } from '../ratelimit.mjs';
import { COSTO_ESTRELLA, PREMIOS, VISTO_MINIMO } from './premios.mjs';

const enc = encodeURIComponent;
export const falla = (status, mensaje, code) => Object.assign(httpError(status, mensaje), code && { code });
export async function frena(limite, db, clave, max, windowS = 60) {
  if (!(await limite(clave, { max, windowS, db }))) throw falla(429, 'Vas muy rápido. Espera un minuto e intenta de nuevo.', 'ritmo');
}

export const saldoDe = async (db, usuario) => Number(await db.rpc('oddsy_gem_balance', { p_user: usuario })) || 0;
/** filas: [{ user_id, delta, reason, ref }]. Lo que ya estaba se ignora. */
export async function sumaGemas(db, filas) {
  for (let i = 0; i < filas.length; i += 500) await db.rest('oddsy_gems?on_conflict=user_id,reason,ref', { method: 'POST', body: filas.slice(i, i + 500), prefer: 'resolution=ignore-duplicates' });
}

const NOMBRE = { futbol: 'fútbol', basket: 'básquet', tenis: 'tenis', mesa: 'tenis de mesa' };
const deporteDeEstrella = (id) => NOMBRE[String(id).split('-').at(-1)] ?? 'hoy';
// Un movimiento en palabras. aciertos: Map de id de predicción → texto; titulos: Map de id de video → título.
function textoDe({ reason, ref }, aciertos, titulos) {
  switch (reason) {
    case 'bienvenida': return 'Regalo de bienvenida';
    case 'visita': return 'Entraste a Oddsy';
    case 'video': { if (ref.startsWith('anuncio:')) return 'Viste un anuncio'; const t = titulos.get(ref.slice(11)); return t ? `Viste «${t}»` : 'Viste un video'; } // ref: 'AAAA-MM-DD:video'
    case 'acierto': return aciertos.has(ref) ? `Acertaste: ${aciertos.get(ref)}` : 'Acertaste un partido';
    case 'racha': return `Racha de ${ref.split(':')[1]} aciertos seguidos`;
    case 'estrella': return `Abriste la estrella de ${deporteDeEstrella(ref)}`;
    case 'devolucion': return `Volvieron las gemas de la estrella de ${deporteDeEstrella(ref)}`;
    default: return 'Movimiento de gemas';
  }
}

// Solo estos campos van al navegador: la correcta y su porqué (dentro de pregunta) salen al acertar, y un campo nuevo no se cuela.
const publico = ({ id, titulo, resumen, texto = resumen, deporte, segundos, archivo, portada, pregunta }) => ({ id, titulo, resumen, texto, deporte, segundos, archivo, portada, pregunta: pregunta.texto, opciones: pregunta.opciones });
const esperaDe = (v) => Math.ceil(v.segundos * VISTO_MINIMO);
// Por qué un video no suma todavía (o ya no suma hoy).
const NO = {
  'sin-empezar': () => falla(409, 'Dale play al video primero.', 'sin-empezar'),
  'muy-pronto': () => falla(409, 'Todavía no: mira el video completo.', 'muy-pronto'),
  'ya-visto': () => falla(409, 'Ese video ya te dio gemas hoy. Mañana vuelve a dar.', 'ya-visto'),
  tope: () => falla(409, `Hoy ya sumaste con ${PREMIOS.videosPorDia} videos. Mañana vuelven a dar gemas.`, 'tope'),
};
// A pedido, como los videos: anuncios.mjs usa cosas de este módulo.
const ANUNCIOS_REALES = async (...a) => (await import('./anuncios.mjs')).anuncioDe(...a);
const VIDEOS_REALES = async () => (await import('../videos.mjs')).VIDEOS;

export function crearGemas({ videos = VIDEOS_REALES, anuncios = ANUNCIOS_REALES, limite = rateOk } = {}) {
  async function hoyDe(db, usuario, dia) {
    const u = enc(usuario);
    const [vistas, visita] = await Promise.all([
      db.rest(`oddsy_video_views?user_id=eq.${u}&day=eq.${dia}&done_at=not.is.null&select=video`),
      db.rest(`oddsy_gems?user_id=eq.${u}&reason=eq.visita&ref=eq.${dia}&select=id`),
    ]);
    return { vistos: new Set(vistas.map((v) => v.video)), hoy: { videos: vistas.length, tope: PREMIOS.videosPorDia, visita: visita.length > 0 } };
  }
  async function movimientos(db, usuario, lista) {
    const filas = await db.rest(`oddsy_gems?user_id=eq.${enc(usuario)}&select=delta,reason,ref,at&order=at.desc,id.desc&limit=30`);
    const ids = filas.filter((m) => m.reason === 'acierto' && /^\d+$/.test(m.ref)).map((m) => m.ref);
    const preds = ids.length ? await db.rest(`oddsy_predictions?id=in.(${ids.join(',')})&user_id=eq.${enc(usuario)}&select=id,league,side,home,away`) : [];
    const aciertos = new Map(preds.map((f) => [String(f.id), textoLado(f)])), titulos = new Map(lista.map((v) => [v.id, v.titulo]));
    return filas.map((m) => ({ cuando: new Date(m.at).toISOString(), delta: m.delta, motivo: m.reason, texto: textoDe(m, aciertos, titulos) }));
  }
  const elVideo = async (id) => {
    const v = typeof id === 'string' ? (await videos()).find((x) => x.id === id) : null;
    if (!v) throw falla(404, 'Ese video no existe.');
    return v;
  };

  const rutas = {
    'GET videos': { publica: true, fn: async () => ({ videos: (await videos()).map(publico) }) }, // sin cuenta también se ven (sin gemas)
    'GET gemas': async ({ yo, db, now }) => {
      await frena(limite, db, `gemas:${yo.id}`, 90);
      const lista = await videos();
      const [saldo, { vistos, hoy }, movs, anuncio] = await Promise.all([saldoDe(db, yo.id), hoyDe(db, yo.id, diaBogota(now)), movimientos(db, yo.id, lista), anuncios(db, yo.id, now)]);
      return { saldo, infinitas: yo.creador, hoy, anuncio, videos: lista.map((v) => ({ ...publico(v), visto: vistos.has(v.id) })), premios: PREMIOS, costoEstrella: COSTO_ESTRELLA, movimientos: movs };
    },
    'POST visita': async ({ yo, db, now }) => {
      await frena(limite, db, `visita:${yo.id}`, 30);
      const r = await db.rpc('oddsy_gem_add', { p_user: yo.id, p_delta: PREMIOS.visita, p_reason: 'visita', p_ref: diaBogota(now) });
      return { sumo: r.added ? PREMIOS.visita : 0, saldo: r.balance };
    },
    'POST video-empieza': async ({ yo, db, now, body }) => {
      await frena(limite, db, `video:${yo.id}`, 40);
      const v = await elVideo(body.video);
      const r = await db.rpc('oddsy_video_start', { p_user: yo.id, p_video: v.id, p_day: diaBogota(now) });
      return { video: v.id, visto: r.ya === true, espera: esperaDe(v) };
    },
    'POST video-termina': async ({ yo, db, now, body }) => {
      await frena(limite, db, `video:${yo.id}`, 40);
      const v = await elVideo(body.video), espera = esperaDe(v);
      if (!Number.isInteger(body.respuesta)) throw falla(400, 'Elige una respuesta.');
      // El que empezó antes de medianoche y termina después cuenta para el día en que empezó.
      const dias = await db.rest(`oddsy_video_views?user_id=eq.${enc(yo.id)}&video=eq.${enc(v.id)}&day=in.(${diaBogota(now)},${diaBogota(now - 900_000)})&select=day,started_at,done_at&order=day.desc`);
      const fila = dias.find((x) => !x.done_at) ?? dias[0];
      if (!fila) throw NO['sin-empezar']();
      if (fila.done_at) throw NO['ya-visto']();
      if (now - Date.parse(fila.started_at) < espera * 1000) throw NO['muy-pronto'](); // antes que la respuesta: sin verlo no se sabe si acertó
      if (body.respuesta !== v.pregunta.correcta) throw falla(409, 'Esa no es. Puedes probar otra vez.', 'respuesta');
      const r = await db.rpc('oddsy_video_finish', { p_user: yo.id, p_video: v.id, p_day: fila.day, p_min_s: espera, p_max_day: PREMIOS.videosPorDia, p_gems: PREMIOS.video });
      if (r.error) throw (NO[r.error] ?? NO['sin-empezar'])();
      return { gemas: r.added ? r.gems : 0, saldo: r.balance, hoy: (await hoyDe(db, yo.id, diaBogota(now))).hoy, explicacion: v.pregunta.porque };
    },
  };
  return { rutas };
}

/** Lo elegido en palabras («Gana Grizzlies»), desde una fila de oddsy_predictions. */
export const textoLado = (f) => textoJugada({ liga: f.league, key: 'ml', nombre: f.side === 'empate' ? 'Empate' : f.side === 'local' ? 'Local' : 'Visitante', local: f.home?.nombre, visitante: f.away?.nombre });
export const { rutas } = crearGemas();

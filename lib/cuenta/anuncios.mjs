// Anuncios con premio: «ve un anuncio y gana 30 gemas». El video lo pone una empresa que nos paga por cada uno
// (ayeT-Studios, video con premio para web) y solo corre en /anuncio.html, nunca dentro de la app.
// Las gemas no las decide el navegador: cuando alguien lo ve completo, el servidor de la empresa llama a
// GET /api/cuenta/anuncio-visto con una firma hecha con nuestra clave. Sin las tres variables, todo esto está apagado.
// Cómo se prende: docs/anuncios.md.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { diaBogota } from '../app2/comun.mjs';
import { rateOk } from '../ratelimit.mjs';
import { falla, frena, saldoDe } from './gemas.mjs';
import { PREMIOS } from './premios.mjs';

const enc = encodeURIComponent;
const PERSONA = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, VISTA = /^[\w.-]{6,100}$/;

/** { lugar, espacio, clave } o null si no están (o están mal) las variables. */
export function anunciosDe(env = process.env) {
  const { AYET_PLACEMENT: lugar = '', AYET_ADSLOT: espacio = '', AYET_API_KEY: clave = '' } = env;
  return /^\d{1,12}$/.test(lugar) && /^[\w .-]{1,80}$/.test(espacio) && clave ? { lugar: Number(lugar), espacio, clave } : null;
}

/** La firma de ayeT: HMAC-SHA256 (hex) de todos los parámetros que llegaron, en orden alfabético y codificados como en una URL. */
export function firmaBuena(query, firma, clave) {
  const texto = new URLSearchParams([...query].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))).toString();
  const buena = createHmac('sha256', clave).update(texto).digest(), dada = Buffer.from(String(firma ?? ''), 'hex');
  return dada.length === buena.length && timingSafeEqual(dada, buena);
}

// En el libro de gemas van con el motivo 'video' y el ref 'anuncio:<vista>': el mismo aviso repetido no suma dos veces,
// aunque llegue otro día. El tope se cuenta por el día de Colombia.
const vistosHoy = async (db, usuario, now) => (await db.rest(`oddsy_gems?user_id=eq.${enc(usuario)}&reason=eq.video&ref=like.anuncio:*&at=gte.${diaBogota(now)}T05:00:00Z&select=id`)).length;
/** Lo que ve la persona: { gemas, vistos, tope }, o null si los anuncios están apagados. */
export const anuncioDe = async (db, usuario, now, config = anunciosDe()) => (config ? { gemas: PREMIOS.anuncio, vistos: await vistosHoy(db, usuario, now), tope: PREMIOS.anunciosPorDia } : null);

export function crearAnuncios({ config = anunciosDe, limite = rateOk } = {}) {
  const rutas = {
    'GET anuncio': async ({ yo, db, now }) => {
      await frena(limite, db, `anuncio:${yo.id}`, 60);
      const c = config();
      if (!c) return { hay: false };
      const [a, saldo] = await Promise.all([anuncioDe(db, yo.id, now, c), saldoDe(db, yo.id)]);
      return { hay: true, ...a, saldo, infinitas: yo.creador, lugar: c.lugar, espacio: c.espacio, persona: yo.id };
    },
    // La llama el servidor de la empresa, sin sesión. Si no respondemos 200, reintenta: por eso lo que ya no suma también es 200.
    'GET anuncio-visto': {
      publica: true,
      fn: async ({ db, now, query, headers }) => {
        const c = config();
        if (!c) throw falla(404, 'No encontrado');
        if (!firmaBuena(query, headers['x-ayetstudios-security-hash'], c.clave)) throw falla(403, 'Firma inválida', 'firma');
        const persona = query.get('external_identifier') ?? '', vista = query.get('transaction_id') ?? '';
        if (!PERSONA.test(persona) || !VISTA.test(vista)) throw falla(400, 'Faltan datos');
        const [cuenta] = await db.rest(`oddsy_accounts?user_id=eq.${enc(persona)}&select=user_id`);
        if (!cuenta || (await vistosHoy(db, persona, now)) >= PREMIOS.anunciosPorDia) return { sumo: 0 };
        if ((await db.rest(`oddsy_gems?user_id=eq.${enc(persona)}&reason=eq.video&ref=eq.${enc(`anuncio:${vista}`)}&select=id`)).length) return { sumo: 0 }; // aviso repetido: no gasta cupo
        // El cupo del día se aparta con candado en la base: contar y después sumar dejaba pasar varios avisos a la vez.
        if (!(await db.bumpReads(diaBogota(now), [`anuncio:${persona}`], [PREMIOS.anunciosPorDia]))) return { sumo: 0 };
        const r = await db.rpc('oddsy_gem_add', { p_user: persona, p_delta: PREMIOS.anuncio, p_reason: 'video', p_ref: `anuncio:${vista}` });
        return { sumo: r.added ? PREMIOS.anuncio : 0 };
      },
    },
  };
  return { rutas };
}
export const { rutas } = crearAnuncios();

// Lo de cada persona en Oddsy 2.0: /api/cuenta/* (perfil, predicciones, gemas, videos, jugada estrella y tabla de rachas).
// Quién es sale de la cookie de sesión (lib/auth.mjs): nunca del cuerpo. Cada módulo exporta rutas = { 'POST predecir': fn }
// o { 'GET votos': { publica: true, fn } } (sirve sin sesión; ctx.yo puede ser null).
// incompleta: true → sirve con sesión aunque falte llenar el perfil.
//   fn(ctx) → cuerpo JSON (200) o { status, body, cookies }. ctx = { yo: { id, correo, cuenta, creador, completa }, db, auth, now, body, q, query, headers, ip }
//   Errores: throw httpError(400, 'mensaje para la persona').
import { httpError } from '../espn.mjs';
import { dbFromEnv } from '../db.mjs';
import { authFromEnv } from '../auth.mjs';
import { ACCESS_COOKIE, parseCookies } from '../jwt.mjs';
import { TERMS_VERSION } from '../legal.mjs';
import { rutas as perfil } from './perfil.mjs';
import { rutas as predicciones } from './predicciones.mjs';
import { rutas as gemas } from './gemas.mjs';
import { rutas as anuncios } from './anuncios.mjs';
import { rutas as estrella } from './estrella.mjs';

export const RUTAS = { ...perfil, ...predicciones, ...gemas, ...anuncios, ...estrella };
const camel = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]));

export function createCuenta({ auth, db, rutas = RUTAS, now = () => Date.now() }) {
  // escribe: lo que cambia algo (predecir, gastar gemas, el perfil) pide la sesión abierta. Con solo la firma, un token copiado
  // antes de salir servía hasta una hora. Si Supabase no contesta (null), se le cree a la firma.
  async function quien(headers, escribe) {
    const token = parseCookies(headers.cookie)[ACCESS_COOKIE], claims = await auth.verify(token);
    if (!claims) return null;
    const [[fila], viva] = await Promise.all([db.rest(`oddsy_accounts?user_id=eq.${claims.sub}&select=*`), escribe ? auth.vivo(token) : undefined]);
    if (viva === false) return null;
    const cuenta = fila ? camel(fila) : null;
    // Lo del creador (gemas sin fin, mensajes de la gente) pide además que la sesión siga abierta: no basta la firma del token.
    return { id: claims.sub, correo: claims.email ?? null, cuenta, creador: cuenta?.role === 'creador' && ((viva ?? await auth.vivo(token)) === true), completa: Boolean(cuenta?.username) && (cuenta.termsVersion ?? TERMS_VERSION) === TERMS_VERSION };
  }
  return {
    async handle({ method, path, query, headers = {}, body = null, ip = '' }) {
      const r = rutas[`${method === 'HEAD' ? 'GET' : method} ${path}`];
      if (!r) throw httpError(404, 'No encontrado');
      const fn = typeof r === 'function' ? r : r.fn, publica = r.publica === true;
      try {
        return await atiende(fn, { publica, incompleta: r.incompleta === true, escribe: method === 'POST' }, { headers, query, body, ip });
      } catch (e) { // lib/db.mjs habla del seguimiento de apuestas, que aquí no viene al caso
        throw /seguimiento/.test(e.message) ? httpError(502, 'No pudimos completar eso. Intenta de nuevo.') : e;
      }
    },
  };
  async function atiende(fn, { publica, incompleta, escribe }, { headers, query, body, ip }) {
    const yo = await quien(headers, escribe);
    // La app abierta más de una hora manda x-oddsy-sesion: se cree con sesión y ya venció. Contestarle como a un visitante le
    // mostraría cerrada la estrella que ya pagó: con el 401 la renueva y vuelve a pedir (v2/js/sesion.js).
    if (!yo && (!publica || headers['x-oddsy-sesion'])) throw Object.assign(httpError(401, 'Entra a tu cuenta para continuar.'), { code: 'sesion' });
    if (yo && !yo.completa && !publica && !incompleta) throw Object.assign(httpError(403, 'Termina de llenar tu perfil.'), { code: 'perfil' });
    const q = (nombre, rx = /^[\w.-]{1,60}$/) => { const v = query.get(nombre)?.trim(); if (!v) return null; if (!rx.test(v)) throw httpError(400, `Parámetro inválido: ${nombre}`); return v; };
    const out = await fn({ yo, db, auth, now: now(), body: body && typeof body === 'object' ? body : {}, q, query, ip, headers });
    return out?.status && 'body' in out ? out : { status: 200, body: out ?? { ok: true } };
  }
}

export const cuentaFromEnv = (env = process.env) => {
  const auth = authFromEnv(env), db = dbFromEnv(env);
  return auth && db ? createCuenta({ auth, db }) : null;
};

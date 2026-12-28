// Quién entró. El token vive en cookies HttpOnly: aquí solo se sabe el perfil y se renueva la sesión cuando vence.
//   await sesion.carga() → yo | null   ·   sesion.yo → { completo, correo, username, apodo, nombre, avatar, foto, creador, gemas: {saldo, infinitas}, racha: {actual, mejor, ganadas, perdidas, pendientes}, … }
//   await trae('gemas') / await manda('predecir', {...}) → JSON de /api/cuenta/* · auth('login', {...}) → POST /api/auth/*
//   Todas lanzan Error con el mensaje del servidor en español, .status y .code ('sesion' | 'perfil' | …).
//   exige('para predecir') → true si ya hay cuenta completa; si no, abre la hoja para entrar y devuelve false.
import { h, hoja, brindis, sinRed, adelantado, LIMITE_MS } from './base.js';

const oyen = new Set(); let yo; let cargando = null, renovando = null, cambio = 0; // cambio: sube cada vez que aquí se sabe algo más nuevo que lo que venga en camino. yo: undefined = no se sabe (sin preguntar, o falló la red), null = sin sesión
const avisa = () => { for (const f of oyen) { try { f(yo); } catch (e) { console.error(e); } } };
const falla = (m, x) => Object.assign(new Error(m), x);
const MAS_MS = 60_000; // subir una foto con mala señal tarda más que leer
// Un pedido por la red: nunca se queda colgado. Con sesión abierta lo dice (x-oddsy-sesion): si el servidor no la reconoce
// porque venció, contesta 401 también en las rutas públicas, en vez de responder como a un visitante (lib/cuenta/index.mjs).
const va = async (url, cuerpo) => { try { return await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(cuerpo === undefined ? LIMITE_MS : MAS_MS), headers: { ...(yo && { 'x-oddsy-sesion': '1' }), ...(cuerpo !== undefined && { 'content-type': 'application/json' }) }, ...(cuerpo !== undefined && { method: 'POST', body: JSON.stringify(cuerpo ?? {}) }) }); } catch (e) { throw sinRed(e); } };
// → true: renovada · false: de verdad venció (401) · si no se pudo saber (sin red, servidor caído), lanza: eso no cierra la sesión.
const renueva = () => (renovando ??= va('/api/auth/refresh', {}).then((r) => { if (r.ok) return true; if (r.status === 401) return false; throw falla('No pudimos revisar tu sesión. Intenta de nuevo en un momento.', { status: r.status }); }).finally(() => { setTimeout(() => { renovando = null; }, 0); }));
async function pide(url, cuerpo, repite = true) {
  const r = await va(url, cuerpo), d = await r.json().catch(() => ({}));
  if (r.ok) return d;
  if (r.status === 401 && d.code === 'sesion' && !url.startsWith('/api/auth/')) {
    if (repite && await renueva()) return pide(url, cuerpo, false);
    if (yo) { yo = null; cambio++; avisa(); if (repite && cuerpo === undefined) return pide(url, cuerpo, false); } // lo público todavía se puede ver sin cuenta
  }
  throw falla(d.error || 'No pudimos completar la operación. Intenta de nuevo.', { status: r.status, code: d.code, datos: d });
}
// Lo que adelantó entrada.js salió sin decir que había sesión: solo sirve mientras no se sepa de una. Si después aparece, quien lo pidió vuelve a pedir.
export const trae = async (ruta) => { const url = `/api/cuenta/${ruta}`, a = adelantado(url); if (a && !yo) { const r = await a.catch(() => null); if (r?.ok) return r.json(); } return pide(url); };
export const manda = (ruta, cuerpo = {}) => pide(`/api/cuenta/${ruta}`, cuerpo);
export const auth = (ruta, cuerpo = {}) => pide(`/api/auth/${ruta}`, cuerpo);

export const sesion = {
  get yo() { return yo ?? null; },
  get sabida() { return yo !== undefined; },
  get entro() { return Boolean(yo); },
  get lista() { return Boolean(yo?.completo); },
  al(f) { oyen.add(f); return () => oyen.delete(f); },
  async carga({ fresco = false } = {}) {
    if (yo !== undefined && !fresco) return yo;
    // Solo un 401 dice que no hay sesión. Sin red o con el servidor caído no se sabe: se deja así y app.js vuelve a preguntar.
    return cargando ??= (async () => {
      const era = cambio; let llego;
      try { llego = await pide('/api/auth/me'); } catch (e) { if (e.status === 401) llego = null; else if (fresco) throw e; } finally { cargando = null; }
      if (llego !== undefined && era === cambio) yo = llego; // si mientras tanto la persona cambió algo o salió, esto ya es viejo
      avisa(); return yo ?? null;
    })();
  },
  // Cambia lo que se muestra sin volver a pedir todo: sesion.pon({ gemas: { ...yo.gemas, saldo } })
  pon(parte) { if (yo) { yo = { ...yo, ...parte }; cambio++; avisa(); } },
  saldo(n) { if (yo && Number.isFinite(n)) sesion.pon({ gemas: { ...yo.gemas, saldo: n } }); },
  /** Cierra la sesión. Si el servidor no contestó, lanza y la sesión sigue: las cookies solo las puede borrar él, y decir «cerraste» sería mentira. ya: true → el servidor ya la cerró (al borrar la cuenta). */
  async sal({ ya = false } = {}) { if (!ya) await auth('logout'); try { localStorage.removeItem('oddsy.chat'); } catch { /* igual */ } yo = null; cambio++; avisa(); },
};
// A dónde volver después de entrar. En localStorage porque el enlace del correo abre otra pestaña; vale una hora.
const VOLVER = 'oddsy2.volver', HORA = 36e5;
export const recuerdaVolver = (hash = location.hash) => { try { if (!/^#entrar/.test(hash)) localStorage.setItem(VOLVER, JSON.stringify({ a: hash || '#hoy', t: Date.now() })); } catch { /* sin almacenamiento */ } };
export const tomaVolver = () => { try { const { a, t } = JSON.parse(localStorage.getItem(VOLVER)) ?? {}; localStorage.removeItem(VOLVER); return /^#[\w-]{2,80}$/.test(a ?? '') && Date.now() - t < HORA ? a : '#hoy'; } catch { return '#hoy'; } };
export function exige(para = 'para seguir') {
  if (sesion.lista) return true;
  if (!sesion.sabida) { sesion.carga().catch(() => {}); brindis('No pudimos revisar tu cuenta. Mira tu internet e intenta de nuevo.', { mal: true }); return false; }
  recuerdaVolver();
  if (sesion.entro) { location.hash = '#entrar-datos'; brindis('Te falta llenar tu perfil'); return false; }
  const d = hoja('Entra a Oddsy', h`<p>Crea tu cuenta gratis ${para}. Con ella guardas tu racha, tus gemas y tu perfil.</p>
    <a class="boton ancho" href="/api/auth/google">Continuar con Google</a><a class="boton suave ancho" href="#entrar-crear">Crear cuenta con correo</a><a class="boton linea ancho" href="#entrar">Ya tengo cuenta</a><p class="nota">Solo para mayores de 18 años.</p>`);
  d.addEventListener('click', (e) => { if (e.target.closest('a[href^="#"]')) d.close(); });
  return false;
}

// Candado del API: con REQUIRE_LOGIN=1, todo /api/ pide una sesión válida de un mayor de 18 que aceptó los Términos
// vigentes, menos la propia autenticación y los trabajos que traen su secreto (cron de Supabase, lector de Betano). Sin
// esa variable (hoy) el API sigue abierto como siempre y las cuentas son opcionales; el control de origen de los POST
// corre siempre. Lo usan server.mjs (local y en cada función) y lib/vercel-middleware.mjs, que se copia a middleware.js
// al activar el candado (antes de la caché de la CDN: una respuesta guardada nunca sale sin sesión; apagado sería un
// salto más en cada pedido). Sin imports de node: corre en el edge.
import { ACCESS_COOKIE, authEnv, createVerifier, isPublicApi, parseCookies } from './jwt.mjs';
import { TERMS_VERSION } from './legal.mjs';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const SECRET_JOBS = /^\/api\/(picklog|betano)\/|^\/api\/track\/tick$/;

// Origen permitido para pedidos que cambian algo (CSRF): el mismo sitio, SITE_URL o localhost en desarrollo.
export function sameOrigin(headers, siteUrl) {
  const origin = headers.get('origin');
  if (!origin) return false; // los navegadores mandan Origin en todo POST con fetch
  const host = (headers.get('x-forwarded-host') ?? headers.get('host') ?? '').split(',')[0].trim();
  if (siteUrl && origin === siteUrl) return true;
  if (host && (origin === `https://${host}` || (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) && origin === `http://${host}`))) return true;
  return false;
}

/** ¿El candado está activo? (REQUIRE_LOGIN=1 en las variables del proyecto). */
export const loginRequired = (env = globalThis.process?.env ?? {}) => env.REQUIRE_LOGIN === '1';

export function createGate({ env = authEnv(), fetch = globalThis.fetch, now, required = loginRequired() } = {}) {
  const configured = Boolean(env.url && env.anonKey);
  const verify = configured ? createVerifier({ url: env.url, anonKey: env.anonKey, jwtSecret: env.jwtSecret, fetch, now }) : null;
  // headers: objeto Headers. Devuelve null si pasa, o { status, body } si no.
  return async function check({ method, pathname, headers }) {
    if (!pathname.startsWith('/api/')) return null;
    // Todo pedido que cambia algo viene de esta misma web, menos los trabajos con secreto (no los manda un navegador).
    if (!SAFE.has(method) && !SECRET_JOBS.test(pathname) && !sameOrigin(headers, env.siteUrl)) return { status: 403, body: { error: 'Origen no permitido' } };
    if (!required || isPublicApi(pathname)) return null;
    if (!configured) return { status: 503, body: { error: 'El inicio de sesión no está configurado', code: 'sin-auth' } };
    const token = parseCookies(headers.get('cookie'))[ACCESS_COOKIE];
    const claims = token && (await verify(token));
    if (!claims) return { status: 401, body: { error: 'Inicia sesión para continuar.', code: 'sesion' } };
    const o = claims.app_metadata?.oddsy;
    if (!o || o.adult !== true || o.v !== TERMS_VERSION) return { status: 403, body: { error: 'Completa tu perfil para continuar.', code: 'perfil' } };
    return null;
  };
}

// Cabeceras de seguridad de toda respuesta (también en vercel.json para los estáticos de la CDN).
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');
// La página del anuncio (/anuncio.html) es la única que carga cosas de otra empresa: el video y sus medidores salen de
// muchos sitios, así que ahí se permite https. El resto de Oddsy sigue cerrado.
export const AD_PAGE = '/anuncio.html';
export const AD_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self' https: wss:",
  "media-src 'self' data: blob: https:",
  "frame-src blob: data: https:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');
export const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-permitted-cross-domain-policies': 'none',
};
/** Las cabeceras de una ruta: solo cambia la página del anuncio (y deja abrir en otra pestaña la web del anunciante). */
export const headersFor = (pathname) => (pathname === AD_PAGE ? { ...SECURITY_HEADERS, 'content-security-policy': AD_CSP, 'cross-origin-opener-policy': 'same-origin-allow-popups' } : SECURITY_HEADERS);

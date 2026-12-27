// Verificación del access token de Supabase Auth sin SDK, con WebCrypto: corre igual en Node (server.mjs) y en el
// middleware de Vercel (edge). Sin imports de node:. Acepta las dos formas de firma de Supabase:
//  - asimétrica (ES256 / RS256) con las llaves públicas del JWKS del proyecto (`/auth/v1/.well-known/jwks.json`);
//  - HS256 con el JWT secret heredado (`SUPABASE_JWT_SECRET`).
// Si el token es HS256 y no hay secreto, se pregunta a `/auth/v1/user` (una llamada de red, guardada 60 s por token).
// Además de la firma exige exp, iss del proyecto, aud = authenticated y role = authenticated.

const enc = new TextEncoder();
const b64urlBytes = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

export function decode(token) {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return null;
  try {
    return { header: b64urlJson(parts[0]), payload: b64urlJson(parts[1]), signed: enc.encode(`${parts[0]}.${parts[1]}`), sig: b64urlBytes(parts[2]) };
  } catch {
    return null;
  }
}

const ALGS = {
  ES256: { import: { name: 'ECDSA', namedCurve: 'P-256' }, verify: { name: 'ECDSA', hash: 'SHA-256' } },
  RS256: { import: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, verify: { name: 'RSASSA-PKCS1-v1_5' } },
};

// Reglas que no dependen de la firma. `now` en segundos; 30 s de tolerancia por relojes corridos.
export function claimsOk(p, { issuer, now = Date.now() / 1000 } = {}) {
  if (!p || typeof p !== 'object') return false;
  if (typeof p.exp !== 'number' || p.exp + 30 < now) return false;
  if (typeof p.iat === 'number' && p.iat - 30 > now) return false;
  if (issuer && p.iss !== issuer) return false;
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!aud.includes('authenticated') || p.role !== 'authenticated') return false;
  return typeof p.sub === 'string' && /^[0-9a-f-]{36}$/i.test(p.sub);
}

export function createVerifier({ url, anonKey, jwtSecret, fetch = globalThis.fetch, now = () => Date.now() } = {}) {
  const issuer = url ? `${url.replace(/\/$/, '')}/auth/v1` : undefined;
  let jwks = null; // { at, keys: Map(kid -> CryptoKey promise) }
  let hmac = null;
  const remote = new Map(); // token -> { at, ok }

  async function keyFor(kid, alg) {
    if (!url || !ALGS[alg]) return null;
    if (!jwks || now() - jwks.at > 10 * 60_000 || (!jwks.raw.has(kid) && now() - jwks.at > 30_000)) {
      try {
        const res = await fetch(`${issuer}/.well-known/jwks.json`, { signal: AbortSignal.timeout(5000) });
        const body = res.ok ? await res.json() : { keys: [] };
        jwks = { at: now(), raw: new Map((body.keys ?? []).filter((k) => k.kid).map((k) => [k.kid, k])), keys: new Map() };
      } catch {
        jwks ??= { at: now(), raw: new Map(), keys: new Map() };
      }
    }
    const jwk = jwks.raw.get(kid);
    if (!jwk || (jwk.alg && jwk.alg !== alg)) return null;
    if (!jwks.keys.has(kid)) {
      const { kid: _k, alg: _a, key_ops: _o, ext: _e, ...pub } = jwk;
      jwks.keys.set(kid, crypto.subtle.importKey('jwk', pub, ALGS[alg].import, false, ['verify']).catch(() => null));
    }
    return jwks.keys.get(kid);
  }

  async function viaUser(token) {
    const hit = remote.get(token);
    if (hit && now() - hit.at < 60_000) return hit.ok;
    let ok = false;
    try {
      const res = await fetch(`${issuer}/user`, { headers: { apikey: anonKey, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
      ok = res.ok;
    } catch {
      return false; // sin red: no se guarda, se reintenta
    }
    if (remote.size > 5000) remote.clear();
    remote.set(token, { at: now(), ok });
    return ok;
  }

  // Devuelve el payload si el token es válido; si no, null. Nunca lanza.
  return async function verify(token) {
    const t = decode(token);
    if (!t || !claimsOk(t.payload, { issuer, now: now() / 1000 })) return null;
    const { alg, kid } = t.header ?? {};
    try {
      if (alg === 'HS256') {
        if (jwtSecret) {
          hmac ??= crypto.subtle.importKey('raw', enc.encode(jwtSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
          return (await crypto.subtle.verify('HMAC', await hmac, t.sig, t.signed)) ? t.payload : null;
        }
        return url && anonKey && (await viaUser(token)) ? t.payload : null;
      }
      if (ALGS[alg]) {
        const key = await keyFor(kid, alg);
        return key && (await crypto.subtle.verify(ALGS[alg].verify, key, t.sig, t.signed)) ? t.payload : null;
      }
    } catch {
      return null;
    }
    return null; // alg none u otro: fuera
  };
}

// Cookies del pedido (cabecera Cookie) a un objeto. Solo el primer valor de cada nombre.
export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (k in out) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch { /* valor mal codificado: se ignora */ }
  }
  return out;
}

export const ACCESS_COOKIE = '__Host-oddsy_at';
export const REFRESH_COOKIE = '__Secure-oddsy_rt';
export const PKCE_COOKIE = '__Secure-oddsy_pkce';

// Rutas del API que no piden sesión: la propia autenticación y los trabajos que ya traen su secreto (cron, lector).
const PUBLIC_API = [/^\/api\/auth\//, /^\/api\/picklog\//, /^\/api\/betano\//, /^\/api\/track\/tick$/, /^\/api\/cuenta\/anuncio-visto$/];
export const isPublicApi = (pathname) => PUBLIC_API.some((rx) => rx.test(pathname));

// Variables del proyecto de Supabase que guarda las cuentas. AUTH_SUPABASE_* permite usar un proyecto aparte del de los
// datos; sin ellas se usa el mismo (SUPABASE_URL).
export function authEnv(env = globalThis.process?.env ?? {}) {
  const url = env.AUTH_SUPABASE_URL || env.SUPABASE_URL;
  const serviceKey = env.AUTH_SUPABASE_SERVICE_ROLE_KEY || (env.AUTH_SUPABASE_URL ? undefined : env.SUPABASE_SERVICE_ROLE_KEY);
  // La pública solo identifica el proyecto. Sin ella se usa la del servidor: estos pedidos salen siempre de aquí, nunca del navegador.
  const anonKey = env.AUTH_SUPABASE_ANON_KEY || (env.AUTH_SUPABASE_URL ? undefined : env.SUPABASE_ANON_KEY) || serviceKey;
  const jwtSecret = env.AUTH_SUPABASE_JWT_SECRET || (env.AUTH_SUPABASE_URL ? undefined : env.SUPABASE_JWT_SECRET);
  return { url: url?.replace(/\/$/, ''), anonKey, serviceKey, jwtSecret, siteUrl: env.SITE_URL?.replace(/\/$/, '') };
}

// Cuentas de Oddsy sobre Supabase Auth, por su API REST (GoTrue) con fetch y sin SDK. Solo el servidor habla con
// Supabase: el navegador nunca ve un token. La sesión va en cookies HttpOnly + Secure + SameSite=Lax:
//   __Host-oddsy_at   access token (JWT, ~1 h), Path=/            → lo verifica el candado (lib/gate.mjs, middleware.js)
//   __Secure-oddsy_rt refresh token, Path=/api/auth, 30 días      → solo lo ven las rutas de esta librería
//   __Secure-oddsy_pk_<flujo> code_verifier de PKCE, Path=/api/auth → Google, confirmación del correo y recuperación
// Mayoría de edad y Términos: se guardan en oddsy_accounts y además en app_metadata.oddsy del usuario ({ v, adult }),
// que viaja dentro del JWT: así el candado lo comprueba sin ir a la base. Solo la service role key escribe app_metadata.
import { createHash, randomBytes } from 'node:crypto';
import { ACCESS_COOKIE, REFRESH_COOKIE, PKCE_COOKIE, authEnv, createVerifier, parseCookies } from './jwt.mjs';
import { TERMS_VERSION, PRIVACY_VERSION } from './legal.mjs';

export { TERMS_VERSION, PRIVACY_VERSION };

const REFRESH_MAX_AGE = 30 * 86400;
const PKCE_MAX_AGE = { g: 600, r: 3600, s: 3 * 86400 }; // Google, recuperación, confirmación del registro
const NEXT = { confirm: '/#/cuenta?aviso=confirmado', recovery: '/#/cuenta/nueva-clave', google: '/#/' }; // sin redirección abierta

// ---------- validación ----------
const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
export function cleanEmail(v) {
  const e = String(v ?? '').trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}
const COMMON = new Set(['1234567890', '12345678910', 'qwertyuiop', 'contraseña1', 'password123', 'oddsybet123', 'apuestas123', 'colombia123', 'betplay1234', 'millonarios1', 'nacional1234', 'qwerty12345', 'abc1234567', 'abcd123456', '1q2w3e4r5t', 'iloveyou12', 'superman123', 'contrasena1', 'teamo12345']);
// null si sirve; si no, el motivo en español.
export function passwordProblem(pw, email = '') {
  const p = String(pw ?? '');
  if (p.length < 10) return 'La contraseña debe tener al menos 10 caracteres.';
  if (new TextEncoder().encode(p).length > 72) return 'La contraseña es demasiado larga (máximo 72 caracteres).';
  if (!/\p{L}/u.test(p) || !/\d/.test(p)) return 'Usa letras y números en la contraseña.';
  if (/^(.)\1+$/.test(p) || COMMON.has(p.toLowerCase())) return 'Esa contraseña es muy común. Elige otra.';
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && p.toLowerCase().includes(local)) return 'La contraseña no puede contener tu correo.';
  return null;
}
// Fecha de hoy en Colombia (YYYY-MM-DD).
export const todayBogota = (now = Date.now()) => new Date(now - 5 * 3600_000).toISOString().slice(0, 10);
// 'YYYY-MM-DD' válida, desde 1900, y mayor de 18 hoy en Colombia. Devuelve { ok } o { error }.
export function checkBirthdate(v, now = Date.now()) {
  const s = String(v ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: 'Escribe tu fecha de nacimiento.' };
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s || s < '1900-01-01') return { error: 'La fecha de nacimiento no es válida.' };
  const [y, m, dd] = todayBogota(now).split('-');
  if (s > `${Number(y) - 18}-${m}-${dd}`) return { error: 'Oddsy es solo para mayores de 18 años.', minor: true };
  return { ok: s };
}

// ---------- utilidades ----------
const b64url = (buf) => Buffer.from(buf).toString('base64url');
export function pkcePair() {
  const verifier = b64url(randomBytes(48));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}
const sha = (s) => createHash('sha256').update(s).digest('hex');

export function cookie(name, value, { maxAge, path = '/', httpOnly = true } = {}) {
  const parts = [`${name}=${value ? encodeURIComponent(value) : ''}`, `Path=${path}`, 'Secure', 'SameSite=Lax'];
  if (httpOnly) parts.push('HttpOnly');
  parts.push(`Max-Age=${value ? Math.max(0, Math.floor(maxAge ?? 0)) : 0}`);
  return parts.join('; ');
}
const pkceName = (flow) => `${PKCE_COOKIE}_${flow}`;

function sessionCookies(s) {
  return [
    cookie(ACCESS_COOKIE, s.access_token, { maxAge: Math.min(Number(s.expires_in) || 3600, 86400) }),
    cookie(REFRESH_COOKIE, s.refresh_token, { maxAge: REFRESH_MAX_AGE, path: '/api/auth' }),
  ];
}
export const clearSession = () => [cookie(ACCESS_COOKIE, ''), cookie(REFRESH_COOKIE, '', { path: '/api/auth' })];

const err = (status, error, extra = {}) => ({ status, body: { error, ...extra } });
const ok = (body, cookies = []) => ({ status: 200, body, cookies });

// Lo que el navegador puede saber del usuario. Sin tokens ni ids de identidades.
function publicUser(u, account) {
  const providers = u?.app_metadata?.providers ?? (u?.app_metadata?.provider ? [u.app_metadata.provider] : []);
  return {
    user: { id: u.id, email: u.email, providers, createdAt: u.created_at, confirmed: Boolean(u.email_confirmed_at || u.confirmed_at) },
    account: account ? { birthdate: account.birthdate, termsVersion: account.terms_version, privacyVersion: account.privacy_version, marketing: account.marketing_opt_in, createdAt: account.created_at } : null,
    needsProfile: !(u?.app_metadata?.oddsy?.v === TERMS_VERSION && u?.app_metadata?.oddsy?.adult === true && account),
    terms: { version: TERMS_VERSION, privacy: PRIVACY_VERSION },
  };
}

// Mensajes de GoTrue → español, sin decir si el correo existe.
function goTrueError(res, body, fallback) {
  const code = body?.error_code ?? body?.code ?? body?.error;
  if (code === 'email_not_confirmed') return err(403, 'Confirma tu correo antes de entrar. Revisa tu bandeja (y la de spam).', { code: 'confirmar' });
  if (code === 'invalid_credentials' || code === 'invalid_grant') return err(400, 'Correo o contraseña incorrectos.');
  if (code === 'weak_password') return err(400, 'Esa contraseña es muy débil o apareció en filtraciones. Elige otra.');
  if (code === 'same_password') return err(400, 'La nueva contraseña debe ser distinta de la anterior.');
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || res.status === 429) return err(429, 'Demasiados intentos. Espera unos minutos.');
  if (code === 'signup_disabled') return err(403, 'El registro está cerrado por ahora.');
  if (code === 'user_banned') return err(403, 'Esta cuenta está suspendida.');
  return err(res.status >= 500 ? 502 : 400, fallback);
}

export function createAuth({ env = authEnv(), fetch = globalThis.fetch, now = () => Date.now(), hashSalt, ownsAuth = false } = {}) {
  const { url, anonKey, serviceKey, jwtSecret } = env;
  if (!url || !anonKey || !serviceKey) return null;
  const verify = createVerifier({ url, anonKey, jwtSecret, fetch, now });
  const salt = hashSalt || sha(`oddsy:${serviceKey}`);
  const hash = (s) => sha(`${salt}:${s}`).slice(0, 32);

  async function call(path, { method = 'GET', body, token, admin = false } = {}) {
    const key = admin ? serviceKey : anonKey;
    let res;
    try {
      res = await fetch(`${url}${path}`, {
        method,
        headers: { apikey: key, authorization: `Bearer ${admin ? serviceKey : token ?? anonKey}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return { res: { ok: false, status: 503 }, body: null };
    }
    const text = await res.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* cuerpo no JSON */ }
    return { res, body: parsed };
  }
  const rest = (path, opts = {}) => call(`/rest/v1/${path}`, { ...opts, admin: true });

  // ---------- límite de intentos: en la base (compartido) y, si la base falla, en memoria ----------
  const mem = new Map();
  async function allowed(action, parts, windowS = 900) {
    const keys = parts.map(([kind, v]) => `${action}:${kind}:${hash(v)}`);
    const limits = parts.map(([, , lim]) => lim);
    const { res, body } = await rest('rpc/oddsy_auth_bump', { method: 'POST', body: { p_keys: keys, p_window_s: windowS, p_limits: limits } });
    if (res.ok && typeof body === 'boolean') return body;
    const w = Math.floor(now() / 1000 / windowS);
    let pass = true;
    keys.forEach((k, i) => {
      const id = `${k}:${w}`;
      const n = (mem.get(id) ?? 0) + 1;
      mem.set(id, n);
      if (n > limits[i]) pass = false;
    });
    if (mem.size > 20_000) mem.clear();
    return pass;
  }
  const tooMany = () => err(429, 'Demasiados intentos. Espera unos minutos e intenta de nuevo.');

  // ---------- cuentas ----------
  async function getAccount(userId) {
    const { res, body } = await rest(`oddsy_accounts?user_id=eq.${encodeURIComponent(userId)}&select=*`);
    if (!res.ok) throw Object.assign(new Error('base'), { status: 502 });
    return body?.[0] ?? null;
  }
  async function saveProfile(user, { birthdate, marketing }, meta) {
    const at = new Date(now()).toISOString();
    const row = { user_id: user.id, birthdate, terms_version: TERMS_VERSION, terms_accepted_at: at, privacy_version: PRIVACY_VERSION, privacy_accepted_at: at, marketing_opt_in: Boolean(marketing) };
    if (!(await upsert('oddsy_accounts?on_conflict=user_id', row))) return false;
    await rest('oddsy_consents', { method: 'POST', body: [
      { user_id: user.id, kind: 'terms', version: TERMS_VERSION, granted: true, ip_hash: meta.ipHash, user_agent: meta.ua },
      { user_id: user.id, kind: 'privacy', version: PRIVACY_VERSION, granted: true, ip_hash: meta.ipHash, user_agent: meta.ua },
      { user_id: user.id, kind: 'marketing', version: PRIVACY_VERSION, granted: Boolean(marketing), ip_hash: meta.ipHash, user_agent: meta.ua },
    ] });
    const prev = user.app_metadata?.oddsy ?? {};
    const createdHere = prev.createdHere ?? (ownsAuth || now() - Date.parse(user.created_at ?? 0) < 15 * 60_000);
    const { res } = await call(`/auth/v1/admin/users/${user.id}`, { method: 'PUT', admin: true, body: { app_metadata: { oddsy: { v: TERMS_VERSION, adult: true, createdHere } } } });
    return res.ok;
  }
  // Upsert de PostgREST: pide la cabecera Prefer, que call() no manda.
  async function upsert(path, row) {
    try {
      const res = await fetch(`${url}/rest/v1/${path}`, {
        method: 'POST',
        headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(row),
        signal: AbortSignal.timeout(10_000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Sesión del pedido: el access token si vale; si no, se renueva con el refresh token (y se devuelven cookies nuevas).
  async function session(cookies) {
    const at = cookies[ACCESS_COOKIE];
    if (at && (await verify(at))) {
      const u = await call('/auth/v1/user', { token: at });
      if (u.res.ok && u.body?.id) return { token: at, user: u.body, cookies: [], refreshToken: cookies[REFRESH_COOKIE] };
    }
    const rt = cookies[REFRESH_COOKIE];
    if (!rt) return null;
    const r = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: rt } });
    if (!r.res.ok || !r.body?.access_token) return { expired: true };
    return { token: r.body.access_token, user: r.body.user, cookies: sessionCookies(r.body), refreshToken: r.body.refresh_token };
  }
  async function refreshNow(rt) {
    const r = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: rt } });
    return r.res.ok && r.body?.access_token ? r.body : null;
  }

  const siteOf = (headers) => {
    if (env.siteUrl) return env.siteUrl;
    const host = String(headers['x-forwarded-host'] ?? headers.host ?? 'localhost').split(',')[0].trim();
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
    return `${local ? 'http' : 'https'}://${host}`;
  };
  const callbackUrl = (headers, next) => `${siteOf(headers)}/api/auth/callback?next=${next}`;

  // ---------- rutas ----------
  const routes = {
    async 'GET me'({ cookies }) {
      const s = await session(cookies);
      if (!s || s.expired) return { status: 401, body: { error: 'Inicia sesión para continuar.', code: 'sesion' }, cookies: s?.expired ? clearSession() : [] };
      let account = null;
      try { account = await getAccount(s.user.id); } catch { return err(502, 'No pudimos leer tu cuenta. Intenta de nuevo.'); }
      // app_metadata cambió hace poco (perfil recién completado) pero el token es viejo: se renueva para que el candado lo vea.
      const fresh = s.user.app_metadata?.oddsy?.v === TERMS_VERSION;
      const tokenMeta = (await verify(s.token))?.app_metadata?.oddsy?.v;
      let extra = [];
      if (fresh && tokenMeta !== TERMS_VERSION && s.refreshToken && !s.cookies.length) {
        const r = await refreshNow(s.refreshToken);
        if (r) extra = sessionCookies(r);
      }
      return ok(publicUser(s.user, account), [...s.cookies, ...extra]);
    },

    async 'POST refresh'({ cookies }) {
      const rt = cookies[REFRESH_COOKIE];
      const r = rt && (await refreshNow(rt));
      if (!r) return { status: 401, body: { error: 'Tu sesión venció. Inicia sesión otra vez.', code: 'sesion' }, cookies: clearSession() };
      return ok({ ok: true }, sessionCookies(r));
    },

    async 'POST signup'({ body, ip, headers, meta }) {
      const email = cleanEmail(body?.email);
      if (!email) return err(400, 'Escribe un correo válido.');
      const pw = passwordProblem(body?.password, email);
      if (pw) return err(400, pw);
      const bd = checkBirthdate(body?.birthdate, now());
      if (bd.error) return err(400, bd.error, bd.minor ? { code: 'menor' } : {});
      if (body?.acceptTerms !== true || body?.acceptPrivacy !== true) return err(400, 'Para crear la cuenta acepta los Términos y la Política de privacidad.');
      if (!(await allowed('signup', [['ip', ip, 5], ['email', email, 3]], 3600))) return tooMany();
      const { verifier, challenge } = pkcePair();
      const r = await call(`/auth/v1/signup?redirect_to=${encodeURIComponent(callbackUrl(headers, 'confirm'))}`, {
        method: 'POST',
        body: { email, password: body.password, code_challenge: challenge, code_challenge_method: 's256' },
      });
      if (!r.res.ok) {
        if ((r.body?.error_code ?? r.body?.code) === 'user_already_exists') return ok({ ok: true, confirm: true }); // no se dice que existe
        return goTrueError(r.res, r.body, 'No pudimos crear la cuenta. Intenta de nuevo.');
      }
      const user = r.body?.user ?? r.body;
      // Correo ya registrado: GoTrue devuelve un usuario de mentira sin identidades. Se responde igual y no se guarda nada.
      if (user?.id && Array.isArray(user.identities) && user.identities.length) {
        await saveProfile({ ...user, app_metadata: { ...user.app_metadata, oddsy: { createdHere: true } } }, { birthdate: bd.ok, marketing: body.marketing }, meta);
      }
      const cookies = [cookie(pkceName('s'), verifier, { maxAge: PKCE_MAX_AGE.s, path: '/api/auth' })];
      if (r.body?.access_token) { // confirmación de correo apagada en Supabase: entra directo
        const fresh = await refreshNow(r.body.refresh_token);
        return ok({ ok: true, confirm: false }, sessionCookies(fresh ?? r.body));
      }
      return ok({ ok: true, confirm: true }, cookies);
    },

    async 'POST login'({ body, ip }) {
      const email = cleanEmail(body?.email);
      if (!email || typeof body?.password !== 'string' || !body.password || body.password.length > 200) return err(400, 'Correo o contraseña incorrectos.');
      if (!(await allowed('login', [['ip', ip, 30], ['email', email, 8]]))) return tooMany();
      const r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password: body.password } });
      if (!r.res.ok || !r.body?.access_token) return goTrueError(r.res, r.body, 'No pudimos iniciar sesión. Intenta de nuevo.');
      let account = null;
      try { account = await getAccount(r.body.user.id); } catch { /* se pide luego en /me */ }
      return ok(publicUser(r.body.user, account), sessionCookies(r.body));
    },

    async 'POST logout'({ cookies }) {
      const at = cookies[ACCESS_COOKIE];
      if (at) await call('/auth/v1/logout?scope=local', { method: 'POST', token: at });
      return ok({ ok: true }, clearSession());
    },

    async 'POST recover'({ body, ip, headers }) {
      const email = cleanEmail(body?.email);
      if (!email) return err(400, 'Escribe un correo válido.');
      if (!(await allowed('recover', [['ip', ip, 5], ['email', email, 3]], 3600))) return tooMany();
      const { verifier, challenge } = pkcePair();
      const r = await call(`/auth/v1/recover?redirect_to=${encodeURIComponent(callbackUrl(headers, 'recovery'))}`, { method: 'POST', body: { email, code_challenge: challenge, code_challenge_method: 's256' } });
      if (r.res.status === 429) return tooMany();
      // Exista o no el correo, la misma respuesta.
      return ok({ ok: true }, [cookie(pkceName('r'), verifier, { maxAge: PKCE_MAX_AGE.r, path: '/api/auth' })]);
    },

    async 'POST resend'({ body, ip, headers }) {
      const email = cleanEmail(body?.email);
      if (!email) return err(400, 'Escribe un correo válido.');
      if (!(await allowed('resend', [['ip', ip, 5], ['email', email, 3]], 3600))) return tooMany();
      await call(`/auth/v1/resend?redirect_to=${encodeURIComponent(callbackUrl(headers, 'confirm'))}`, { method: 'POST', body: { type: 'signup', email } });
      return ok({ ok: true });
    },

    async 'POST password'({ body, cookies, ip }) {
      const s = await session(cookies);
      if (!s || s.expired) return err(401, 'Inicia sesión para continuar.', { code: 'sesion' });
      const pw = passwordProblem(body?.password, s.user.email);
      if (pw) return err(400, pw);
      if (!(await allowed('password', [['ip', ip, 10], ['user', s.user.id, 5]], 3600))) return tooMany();
      const r = await call('/auth/v1/user', { method: 'PUT', token: s.token, body: { password: body.password } });
      if (!r.res.ok) return goTrueError(r.res, r.body, 'No pudimos cambiar la contraseña.');
      // Cierra las demás sesiones (otros equipos) y deja esta con tokens nuevos.
      await call('/auth/v1/logout?scope=others', { method: 'POST', token: s.token });
      const fresh = s.refreshToken && (await refreshNow(s.refreshToken));
      return ok({ ok: true }, fresh ? sessionCookies(fresh) : s.cookies);
    },

    async 'POST profile'({ body, cookies, meta }) {
      const s = await session(cookies);
      if (!s || s.expired) return err(401, 'Inicia sesión para continuar.', { code: 'sesion' });
      const bd = checkBirthdate(body?.birthdate, now());
      if (bd.error) return err(400, bd.error, bd.minor ? { code: 'menor' } : {});
      if (body?.acceptTerms !== true || body?.acceptPrivacy !== true) return err(400, 'Para usar Oddsy acepta los Términos y la Política de privacidad.');
      let account;
      try { account = await getAccount(s.user.id); } catch { return err(502, 'No pudimos guardar tu perfil. Intenta de nuevo.'); }
      // La fecha de nacimiento no se cambia sola: evita pasar el candado de edad editándola.
      if (account && account.birthdate !== bd.ok) return err(400, 'Para corregir tu fecha de nacimiento escríbenos desde la página de Privacidad.');
      if (!(await saveProfile(s.user, { birthdate: bd.ok, marketing: body.marketing }, meta))) return err(502, 'No pudimos guardar tu perfil. Intenta de nuevo.');
      const fresh = s.refreshToken && (await refreshNow(s.refreshToken));
      return ok({ ok: true }, fresh ? sessionCookies(fresh) : s.cookies);
    },

    async 'POST marketing'({ body, cookies, meta }) {
      const s = await session(cookies);
      if (!s || s.expired) return err(401, 'Inicia sesión para continuar.', { code: 'sesion' });
      if (typeof body?.marketing !== 'boolean') return err(400, 'Valor inválido.');
      const up = await rest(`oddsy_accounts?user_id=eq.${s.user.id}`, { method: 'PATCH', body: { marketing_opt_in: body.marketing } });
      if (!up.res.ok) return err(502, 'No pudimos guardar el cambio.');
      await rest('oddsy_consents', { method: 'POST', body: { user_id: s.user.id, kind: 'marketing', version: PRIVACY_VERSION, granted: body.marketing, ip_hash: meta.ipHash, user_agent: meta.ua } });
      return ok({ ok: true }, s.cookies);
    },

    async 'GET google'({ headers }) {
      const { verifier, challenge } = pkcePair();
      const q = new URLSearchParams({ provider: 'google', redirect_to: callbackUrl(headers, 'google'), code_challenge: challenge, code_challenge_method: 's256' });
      return { status: 302, location: `${url}/auth/v1/authorize?${q}`, cookies: [cookie(pkceName('g'), verifier, { maxAge: PKCE_MAX_AGE.g, path: '/api/auth' })] };
    },

    async 'GET callback'({ query, cookies }) {
      const next = Object.hasOwn(NEXT, query.get('next') ?? '') ? query.get('next') : 'google';
      const flow = { google: 'g', recovery: 'r', confirm: 's' }[next];
      const clear = cookie(pkceName(flow), '', { path: '/api/auth' });
      const code = query.get('code');
      if (query.get('error') || !code || !/^[A-Za-z0-9-]{8,200}$/.test(code)) {
        return { status: 302, location: `/#/entrar?aviso=${next === 'google' ? 'google' : 'enlace'}`, cookies: [clear] };
      }
      const verifier = cookies[pkceName(flow)];
      if (!verifier) {
        // El enlace del correo se abrió en otro navegador: Supabase ya confirmó el correo, pero aquí no hay con qué entrar.
        return { status: 302, location: next === 'confirm' ? '/#/entrar?aviso=confirmado' : '/#/entrar?aviso=enlace', cookies: [clear] };
      }
      const r = await call('/auth/v1/token?grant_type=pkce', { method: 'POST', body: { auth_code: code, code_verifier: verifier } });
      if (!r.res.ok || !r.body?.access_token) return { status: 302, location: next === 'confirm' ? '/#/entrar?aviso=confirmado' : '/#/entrar?aviso=enlace', cookies: [clear] };
      return { status: 302, location: NEXT[next], cookies: [clear, ...sessionCookies(r.body)] };
    },

    async 'GET export'({ cookies }) {
      const s = await session(cookies);
      if (!s || s.expired) return err(401, 'Inicia sesión para continuar.', { code: 'sesion' });
      const [acc, cons] = await Promise.all([
        rest(`oddsy_accounts?user_id=eq.${s.user.id}&select=*`),
        rest(`oddsy_consents?user_id=eq.${s.user.id}&select=kind,version,granted,at&order=at.asc`),
      ]);
      if (!acc.res.ok || !cons.res.ok) return err(502, 'No pudimos preparar tus datos. Intenta de nuevo.');
      const u = s.user;
      return {
        status: 200,
        download: 'oddsy-mis-datos.json',
        cookies: s.cookies,
        body: {
          exportadoEl: new Date(now()).toISOString(),
          cuenta: { email: u.email, creada: u.created_at, ultimoIngreso: u.last_sign_in_at, metodos: u.app_metadata?.providers ?? [] },
          perfil: acc.body?.[0] ? { fechaNacimiento: acc.body[0].birthdate, terminos: acc.body[0].terms_version, privacidad: acc.body[0].privacy_version, comunicaciones: acc.body[0].marketing_opt_in } : null,
          autorizaciones: cons.body ?? [],
          nota: 'El boleto, los ajustes y el historial del chat se guardan solo en tu navegador (localStorage) y no están en este archivo.',
        },
      };
    },

    async 'POST delete'({ body, cookies, ip }) {
      const s = await session(cookies);
      if (!s || s.expired) return err(401, 'Inicia sesión para continuar.', { code: 'sesion' });
      if (!(await allowed('delete', [['ip', ip, 5], ['user', s.user.id, 5]], 3600))) return tooMany();
      const providers = s.user.app_metadata?.providers ?? [];
      if (providers.includes('email')) {
        if (typeof body?.password !== 'string' || !body.password) return err(400, 'Escribe tu contraseña para confirmar.');
        const chk = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: s.user.email, password: body.password } });
        if (!chk.res.ok) return err(400, 'La contraseña no es correcta.');
      } else if (body?.confirm !== 'ELIMINAR') return err(400, 'Escribe ELIMINAR para confirmar.');
      // Con un proyecto de Supabase compartido, la identidad puede ser de otra aplicación: solo se borra si nació en Oddsy.
      const own = ownsAuth || s.user.app_metadata?.oddsy?.createdHere === true;
      if (own) {
        const del = await call(`/auth/v1/admin/users/${s.user.id}`, { method: 'DELETE', admin: true });
        if (!del.res.ok) return err(502, 'No pudimos eliminar la cuenta. Intenta de nuevo.');
      } else {
        const a = await rest(`oddsy_accounts?user_id=eq.${s.user.id}`, { method: 'DELETE' });
        const c = await rest(`oddsy_consents?user_id=eq.${s.user.id}`, { method: 'DELETE' });
        const m = await call(`/auth/v1/admin/users/${s.user.id}`, { method: 'PUT', admin: true, body: { app_metadata: { oddsy: null } } });
        if (!a.res.ok || !c.res.ok || !m.res.ok) return err(502, 'No pudimos eliminar la cuenta. Intenta de nuevo.');
        await call('/auth/v1/logout?scope=global', { method: 'POST', token: s.token });
      }
      return ok({ ok: true }, clearSession());
    },
  };

  return {
    verify,
    // { method, path, query (URLSearchParams), headers, body, ip } → { status, body?, cookies?, location?, download? }
    async handle({ method, path, query = new URLSearchParams(), headers = {}, body = null, ip = '' }) {
      const route = routes[`${method === 'HEAD' ? 'GET' : method} ${path}`];
      if (!route) return err(404, 'No encontrado');
      const cookies = parseCookies(headers.cookie);
      const meta = { ipHash: ip ? hash(`ip:${ip}`) : null, ua: String(headers['user-agent'] ?? '').slice(0, 300) || null };
      try {
        return await route({ body, cookies, query, headers, ip: ip || 'sin-ip', meta });
      } catch (e) {
        return err(e.status ?? 502, 'No pudimos completar la operación. Intenta de nuevo.');
      }
    },
  };
}

let memo;
export const authFromEnv = (env = process.env) => {
  if (memo === undefined || memo.env !== env) memo = { env, auth: createAuth({ env: authEnv(env), hashSalt: env.AUTH_HASH_SALT, ownsAuth: env.ODDSY_OWNS_AUTH === '1' }) };
  return memo.auth;
};

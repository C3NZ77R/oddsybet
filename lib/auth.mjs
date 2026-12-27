// Cuentas de Oddsy sobre Supabase Auth, por su API REST (GoTrue) con fetch y sin SDK. Solo el servidor habla con
// Supabase: el navegador nunca ve un token. La sesión va en cookies HttpOnly + Secure + SameSite=Lax:
//   __Host-oddsy_at   access token (JWT, ~1 h), Path=/            → lo verifica el candado (lib/gate.mjs, middleware.js)
//   __Secure-oddsy_rt refresh token, Path=/api/auth, 30 días      → solo lo ven las rutas de esta librería
//   __Secure-oddsy_pk_<flujo> code_verifier de PKCE, Path=/api/auth → Google, confirmación del correo y recuperación
// Mayoría de edad y Términos: se guardan en oddsy_accounts y además en app_metadata.oddsy del usuario ({ v, adult }),
// que viaja dentro del JWT: así el candado lo comprueba sin ir a la base. Solo la service role key escribe app_metadata.
// Perfil (usuario, nombre, apodo, imagen) en oddsy_accounts. El creador sale de oddsy_creators y del correo que GoTrue da
// por confirmado: jamás de algo que mande el navegador ni de user_metadata, que cada quien puede escribir.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ACCESS_COOKIE, REFRESH_COOKIE, PKCE_COOKIE, authEnv, createVerifier, parseCookies } from './jwt.mjs';
import { TERMS_VERSION, PRIVACY_VERSION } from './legal.mjs';
import { avatarOk, limpiaTexto, limpiaUsername, parecidos, problemaApodo, problemaNombre, problemaUsername } from './cuenta/nombres.mjs';
import { rachaDe } from './cuenta/predicciones.mjs';
import { PREMIOS } from './cuenta/premios.mjs';

export { TERMS_VERSION, PRIVACY_VERSION };

const REFRESH_MAX_AGE = 30 * 86400;
const PKCE_MAX_AGE = { g: 600, r: 3600, s: 3 * 86400 }; // Google, recuperación, confirmación del registro
const NEXT = { confirm: '/#entrar-confirmado', recovery: '/#entrar-nueva', google: '/#entrar-listo' }; // sin redirección abierta
const RESERVA_MS = 48 * 3600_000; // lo que un usuario queda apartado para quien no ha confirmado el correo
const BUCKET = 'oddsy-avatars';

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
  if (p.length < 10) return 'La clave debe tener al menos 10 caracteres.';
  if (new TextEncoder().encode(p).length > 72) return 'La clave es demasiado larga (máximo 72 caracteres).';
  if (!/\p{L}/u.test(p) || !/\d/.test(p)) return 'Usa letras y números en la clave.';
  if (/^(.)\1+$/.test(p) || COMMON.has(p.toLowerCase())) return 'Esa clave es muy común. Elige otra.';
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && p.toLowerCase().includes(local)) return 'La clave no puede contener tu correo.';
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

// Lo que le falta a una cuenta (fila de oddsy_accounts) para poder jugar.
export const faltaDe = (c) => [!c?.username && 'username', !c?.nombre && 'nombre', !c?.apodo && 'apodo', !c?.birthdate && 'nacimiento', (c?.terms_version !== TERMS_VERSION || c?.privacy_version !== PRIVACY_VERSION) && 'terminos'].filter(Boolean);
const sellado = (u) => u?.app_metadata?.oddsy?.v === TERMS_VERSION && u.app_metadata.oddsy.adult === true;

// Datos del registro o del perfil ya revisados, o { error } con la respuesta. Lo que la cuenta ya tiene se puede omitir.
// Solo salen estos campos: un role, user_id o creador en el cuerpo no llega a ninguna parte.
function datosPerfil(body, cuenta, ahora) {
  const mal = (campo, error, extra) => ({ error: err(400, error, { campo, ...extra }) });
  const b = body && typeof body === 'object' ? body : {}, viene = (k, previo) => b[k] !== undefined || !previo;
  const username = viene('username', cuenta?.username) ? limpiaUsername(b.username) : cuenta.username;
  const nombre = viene('nombre', cuenta?.nombre) ? limpiaTexto(b.nombre) : cuenta.nombre;
  const apodo = viene('apodo', cuenta?.apodo) ? limpiaTexto(b.apodo) : cuenta.apodo;
  for (const [campo, valor, previo, problema] of [['username', username, cuenta?.username, problemaUsername], ['nombre', nombre, cuenta?.nombre, problemaNombre], ['apodo', apodo, cuenta?.apodo, problemaApodo]]) {
    const p = valor !== previo && problema(valor);
    if (p) return mal(campo, p);
  }
  const avatar = b.avatar ?? cuenta?.avatar ?? 'a1';
  if (!avatarOk(avatar)) return mal('avatar', 'Elige una de las imágenes.');
  let nacimiento = cuenta?.birthdate;
  if (viene('birthdate', nacimiento)) {
    const bd = checkBirthdate(b.birthdate, ahora);
    if (bd.error) return mal('nacimiento', bd.error, bd.minor && { code: 'menor' });
    // La fecha de nacimiento no se cambia sola: evita pasar el candado de edad editándola.
    if (nacimiento && nacimiento !== bd.ok) return mal('nacimiento', 'Para corregir tu fecha de nacimiento, escríbenos.');
    nacimiento = bd.ok;
  }
  const acepta = b.acceptTerms === true && b.acceptPrivacy === true;
  if (!acepta && faltaDe(cuenta).includes('terminos')) return mal('terminos', 'Para seguir, acepta los Términos y la Política de privacidad.');
  return { username, nombre, apodo, avatar, nacimiento, acepta, marketing: typeof b.marketing === 'boolean' ? b.marketing : cuenta?.marketing_opt_in ?? false };
}

const sinCorreo = () => err(403, 'Por ahora las cuentas se crean con Google.', { code: 'correo' });
// Mensajes de GoTrue → español, sin decir si el correo existe.
function goTrueError(res, body, fallback) {
  const code = body?.error_code ?? body?.code ?? body?.error;
  if (code === 'email_not_confirmed') return err(403, 'Confirma tu correo antes de entrar. Revisa tu bandeja (y la de spam).', { code: 'confirmar' });
  if (code === 'invalid_credentials' || code === 'invalid_grant') return err(400, 'Correo o clave incorrectos.');
  if (code === 'weak_password') return err(400, (body?.weak_password?.reasons ?? []).includes('pwned') ? 'Esa clave apareció en filtraciones de otras páginas. Elige otra.' : 'Esa clave es muy fácil de adivinar. Hazla más larga o mézclala más.', { campo: 'password' });
  if (code === 'same_password') return err(400, 'La nueva clave debe ser distinta de la anterior.');
  if (code === 'email_address_not_authorized') return err(400, 'Por ahora no podemos enviar correos a esa dirección: entra con Google.', { code: 'correo', campo: 'email' });
  if (code === 'email_address_invalid' || (code === 'validation_failed' && /email/i.test(body?.msg ?? ''))) return err(400, 'No podemos enviar correos a esa dirección. Revísala o entra con Google.', { code: 'correo', campo: 'email' });
  if (code === 'over_email_send_rate_limit') return err(429, 'Hemos enviado muchos correos en este rato. Intenta en una hora o entra con Google.', { code: 'correo' });
  if (code === 'over_request_rate_limit' || res.status === 429) return err(429, 'Demasiados intentos. Espera unos minutos.');
  if (code === 'email_provider_disabled') return sinCorreo();
  if (code === 'signup_disabled') return err(403, 'El registro está cerrado por ahora.');
  if (code === 'user_banned') return err(403, 'Esta cuenta está suspendida.');
  return err(res.status >= 500 ? 502 : 400, fallback);
}

// hosts: dominios propios cuando no hay SITE_URL. sueloMs: lo mínimo que tardan registro y recuperación, exista o no el correo.
export function createAuth({ env = authEnv(), fetch = globalThis.fetch, now = () => Date.now(), hashSalt, ownsAuth = false, correo = true, hosts = [], sueloMs = 2000 } = {}) {
  const { url, anonKey, serviceKey, jwtSecret } = env;
  if (!url || !anonKey || !serviceKey) return null;
  const verify = createVerifier({ url, anonKey, jwtSecret, fetch, now });
  const salt = hashSalt || sha(`oddsy:${serviceKey}`);
  const hash = (s) => sha(`${salt}:${s}`).slice(0, 32);

  async function call(path, { method = 'GET', body, token, admin = false, prefer } = {}) {
    const key = admin ? serviceKey : anonKey;
    let res;
    try {
      res = await fetch(`${url}${path}`, {
        method,
        headers: { apikey: key, authorization: `Bearer ${admin ? serviceKey : token ?? anonKey}`, 'content-type': 'application/json', ...(prefer && { prefer }) },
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
  const enc = encodeURIComponent, iso = (t) => new Date(t).toISOString();
  const caido = () => Object.assign(new Error('sin respuesta'), { status: 502 });
  async function lee(path, opts) {
    const { res, body } = await rest(path, opts);
    if (!res.ok) throw caido();
    return body;
  }
  async function todas(path) { // PostgREST corta en 1 000 filas
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const pagina = await lee(`${path}&limit=1000&offset=${offset}`);
      out.push(...pagina);
      if (pagina.length < 1000) return out;
    }
  }
  // El correo que existe tarda más (GoTrue envía el mensaje): con un piso común, el reloj no lo delata.
  const nivela = (t0, piso = sueloMs) => new Promise((r) => { const ms = piso - (now() - t0); if (ms > 0) setTimeout(r, ms); else r(); });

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
  const getAccount = async (userId) => (await lee(`oddsy_accounts?user_id=eq.${enc(userId)}&select=*`))?.[0] ?? null;

  // De quién es un usuario. true: libre (o ya es de esa persona); false: ocupado; { suelta: id }: lo tiene una cuenta que
  // nunca confirmó el correo y que ya no lo puede retener (pasó el plazo, o es el mismo correo registrándose otra vez).
  async function libre(u, { id = null, correo: suyo = null } = {}) {
    const [filas, apartado] = await Promise.all([
      lee(`oddsy_accounts?username=eq.${enc(u)}&select=user_id,created_at`),
      rest(`api_cache?key=eq.${enc(`usuario:${u}`)}&expires_at=gt.${enc(iso(now()))}&select=body`),
    ]);
    const a = apartado.res.ok ? apartado.body?.[0] : null, f = filas?.[0];
    if (a && !(suyo && a.body?.h === hash(suyo))) return false;
    if (!f || f.user_id === id) return true;
    const vencida = now() - Date.parse(f.created_at) > RESERVA_MS;
    if (!vencida && !suyo) return false;
    const { res, body: u2 } = await call(`/auth/v1/admin/users/${f.user_id}`, { admin: true });
    return res.ok && u2?.id && !u2.email_confirmed_at && (vencida || u2.email === suyo) ? { suelta: f.user_id } : false;
  }
  const suelta = (u, id) => rest(`oddsy_accounts?user_id=eq.${enc(id)}&username=eq.${enc(u)}`, { method: 'PATCH', body: { username: null } });
  // Registro con un correo que ya tiene cuenta: no se guarda nada, pero el usuario queda apartado igual que en uno nuevo.
  // Si siguiera libre, mirar «¿está libre?» después de registrarse diría qué correos existen.
  const aparta = (u, suyo) => rest('api_cache?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key: `usuario:${u}`, body: { h: hash(suyo) }, expires_at: iso(now() + RESERVA_MS) } });
  async function sugiere(u) {
    const c = parecidos(u);
    if (!c.length) return [];
    const { res, body: ya } = await rest(`oddsy_accounts?username=in.(${c.map(enc).join(',')})&select=username`);
    return res.ok ? c.filter((x) => !ya.some((f) => f.username === x)).slice(0, 3) : [];
  }
  const enUso = async (u) => err(409, 'Ese usuario ya está en uso.', { code: 'usuario', campo: 'username', sugerencias: await sugiere(u) });

  // → 'ok', 'usuario' (alguien lo tomó en este instante: lo decide el índice único) o 'falla'.
  async function guarda(user, d, cuenta, meta) {
    const at = iso(now()), sella = d.acepta || !cuenta;
    const { res, body } = await rest('oddsy_accounts?on_conflict=user_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: {
      user_id: user.id, username: d.username, nombre: d.nombre, apodo: d.apodo, avatar: d.avatar, birthdate: d.nacimiento, marketing_opt_in: d.marketing,
      terms_version: sella ? TERMS_VERSION : cuenta.terms_version, terms_accepted_at: sella ? at : cuenta.terms_accepted_at,
      privacy_version: sella ? PRIVACY_VERSION : cuenta.privacy_version, privacy_accepted_at: sella ? at : cuenta.privacy_accepted_at,
    } });
    if (!res.ok) return body?.code === '23505' ? 'usuario' : 'falla';
    const prueba = (kind, version, granted) => ({ user_id: user.id, kind, version, granted, ip_hash: meta.ipHash, user_agent: meta.ua });
    const nuevas = [...(d.acepta ? [prueba('terms', TERMS_VERSION, true), prueba('privacy', PRIVACY_VERSION, true)] : []),
      ...(!cuenta || cuenta.marketing_opt_in !== d.marketing ? [prueba('marketing', PRIVACY_VERSION, d.marketing)] : [])];
    if (nuevas.length) await rest('oddsy_consents', { method: 'POST', body: nuevas });
    await ponSello(user);
    return 'ok';
  }
  // +18 y Términos en app_metadata, para el candado. createdHere: la identidad nació en Oddsy (se borra con la cuenta).
  const ponSello = async (user) => (await call(`/auth/v1/admin/users/${user.id}`, { method: 'PUT', admin: true, body: { app_metadata: { oddsy: { v: TERMS_VERSION, adult: true,
    createdHere: user.app_metadata?.oddsy?.createdHere ?? (ownsAuth || now() - Date.parse(user.created_at ?? 0) < 15 * 60_000) } } } })).res.ok;

  // ¿Hay que renovar el token para que lleve el sello que mira el candado? Si le falta a la cuenta (falló al guardar), lo pone.
  const faltaSello = async (s) => (sellado(s.user) ? !sellado(await verify(s.token)) : ponSello(s.user));
  // Alguien se registró con este correo, nunca lo confirmó y ahora su dueño entra con Google. GoTrue une la identidad y quita
  // esa clave, pero el perfil y los permisos los puso quien no probó ser el dueño: se borran y se llenan de nuevo.
  async function quitaAjeno(u) {
    if (conClave(u) || !u.email_confirmed_at) return false;
    const [c, g] = await Promise.all([getAccount(u.id), lee(`oddsy_gems?user_id=eq.${enc(u.id)}&select=id&limit=1`)]);
    if (!c || g.length || Date.parse(c.created_at) >= Date.parse(u.email_confirmed_at)) return false; // con gemas ya la usó su dueño
    await lee('rpc/oddsy_forget', { method: 'POST', body: { p_user: u.id } });
    await call(`/auth/v1/admin/users/${u.id}`, { method: 'PUT', admin: true, body: { app_metadata: { oddsy: u.app_metadata.oddsy ? { createdHere: u.app_metadata.oddsy.createdHere === true } : null } } });
    return true;
  }

  // ---------- creador ----------
  // ¿El correo está en oddsy_creators? null: no se pudo saber (no se cambia nada). Solo vale email_confirmed_at: confirmed_at
  // también se llena al confirmar un teléfono. Solo ASCII: «K» (kelvin) y otras letras se vuelven k al pasar a minúsculas.
  async function enTabla(user) {
    if (!user?.email_confirmed_at || typeof user.email !== 'string' || !/^[\x21-\x7e]+$/.test(user.email)) return false;
    const c = user.email.toLowerCase(), { res, body } = await rest(`oddsy_creators?email=eq.${enc(c)}&select=email`);
    return res.ok && Array.isArray(body) ? body.some((x) => x.email === c) : null;
  }
  // Un correo confirmado no prueba que quien entra sea su dueño: alguien se registra con uno ajeno y espera a que el dueño toque
  // «confirmar» en su bandeja. Lo prueba Google, o abrir el enlace en el mismo navegador que lo pidió (GET callback lo anota).
  const conClave = (u) => (u.app_metadata?.providers ?? ['email']).includes('email');
  const esSuyo = (u) => !conClave(u) || u.app_metadata?.oddsy_buzon === u.email?.toLowerCase();
  const anotaBuzon = (u, extra) => call(`/auth/v1/admin/users/${u.id}`, { method: 'PUT', admin: true, body: { ...extra, app_metadata: { oddsy_buzon: u.email.toLowerCase() } } });
  const enLista = async (user) => (user && esSuyo(user) ? enTabla(user) : false);
  // El dueño entró con Google a una cuenta que ya tenía clave y nadie probó de quién es: esa clave y sus sesiones se acaban.
  // Con las identidades de la otra aplicación del proyecto no: su clave es de allá (salvo que sea de un creador).
  // Se cambia con su propio token: así GoTrue cierra las demás sesiones y esta sigue. Desde el admin las cierra todas, también
  // esta, y habría que entrar otra vez. → true: la sesión ya no sirve.
  async function quitaClave(s) {
    if (esSuyo(s.user) || !(s.user.app_metadata?.oddsy?.createdHere === true || (await enTabla(s.user)))) return false;
    const password = `${b64url(randomBytes(32))}aA1!`; // el final cumple cualquier regla de claves del proyecto
    const { res } = await call('/auth/v1/user', { method: 'PUT', token: s.access_token, body: { password } });
    if (!res.ok) return (await anotaBuzon(s.user, { password })).res.ok;
    await call('/auth/v1/logout?scope=others', { method: 'POST', token: s.access_token });
    await anotaBuzon(s.user);
    return false;
  }
  async function rol(user, cuenta, en) {
    const es = cuenta?.role === 'creador';
    if (!cuenta || en === null || en === es) return es;
    const { res } = await rest(`oddsy_accounts?user_id=eq.${enc(user.id)}`, { method: 'PATCH', body: { role: en ? 'creador' : 'usuario' } });
    return en && res.ok;
  }

  // ---------- yo ----------
  // La bienvenida: una por correo, aunque borre la cuenta y vuelva (queda la huella, no el correo).
  const regalo = async (u) => (await lee('rpc/oddsy_welcome', { method: 'POST', body: { p_user: u.id, p_huella: hash(`bienvenida:${(u.email ?? u.id).toLowerCase()}`), p_delta: PREMIOS.bienvenida } })).balance;
  async function yoDe(user) {
    let [c, saldo, historia, en] = await Promise.all([
      getAccount(user.id),
      lee('rpc/oddsy_gem_balance', { method: 'POST', body: { p_user: user.id } }),
      todas(`oddsy_predictions?user_id=eq.${enc(user.id)}&select=status&order=game_start,id`),
      enLista(user),
    ]);
    const creador = await rol(user, c, en), falta = faltaDe(c), confirmado = Boolean(user.email_confirmed_at), um = user.user_metadata ?? {};
    // Aquí la reciben los del registro por correo, ya confirmados.
    if (!falta.length && confirmado && saldo <= 0) saldo = await regalo(user);
    const deGoogle = limpiaTexto(um.full_name ?? um.name).slice(0, 40);
    return {
      completo: !falta.length, falta, correo: user.email ?? null, confirmado,
      metodos: ['google', 'email'].filter((m) => (user.app_metadata?.providers ?? [user.app_metadata?.provider]).includes(m)),
      username: c?.username ?? null, nombre: c?.nombre ?? (problemaNombre(deGoogle) ? null : deGoogle), apodo: c?.apodo ?? null, nacimiento: c?.birthdate ?? null,
      avatar: c?.avatar ?? 'a1', foto: fotos.url(c?.avatar_path), publico: c?.publico ?? true, marketing: c?.marketing_opt_in ?? false, creador,
      desde: c?.created_at ?? user.created_at ?? null, gemas: { saldo, infinitas: creador }, racha: rachaDe(historia),
    };
  }

  // ---------- foto de perfil (bucket público; el nombre es al azar y no dice de quién es) ----------
  // Una hora de caché y no un año: al borrarla, las copias de la red de Supabase también se vencen.
  const fotos = {
    url: (ruta) => (ruta ? `${url}/storage/v1/object/public/${BUCKET}/${enc(ruta)}` : null),
    async sube(bytes, tipo) {
      const ruta = `${randomUUID()}.${tipo.split('/')[1]}`;
      try {
        const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${ruta}`, { method: 'POST', body: bytes, signal: AbortSignal.timeout(15_000),
          headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': tipo, 'cache-control': 'max-age=3600', 'x-upsert': 'false' } });
        return res.ok ? ruta : null;
      } catch { return null; }
    },
    borra: async (ruta) => !ruta || (await call(`/storage/v1/object/${BUCKET}`, { method: 'DELETE', admin: true, body: { prefixes: [ruta] } })).res.ok,
  };

  // ---------- sesión ----------
  // El refresh token rota en cada uso: si la respuesta no lleva las cookies nuevas, la persona queda por fuera. handle()
  // las agrega a cualquier respuesta que no traiga las suyas (también a los errores).
  const renovadas = new WeakMap();
  async function renueva(rt) {
    const r = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: rt } });
    if (r.res.status >= 500 || r.res.status === 429) throw caido(); // Supabase caído no es una sesión vencida
    if (!r.res.ok || !r.body?.access_token) return null;
    // Toda sesión pasa por aquí al menos cada hora: quien salió de la lista de creadores lo pierde aunque no pida /me.
    const c = await rest(`oddsy_accounts?user_id=eq.${enc(r.body.user?.id)}&role=eq.creador&select=role`);
    if (c.res.ok && c.body?.[0]?.role === 'creador') await rol(r.body.user, c.body[0], await enLista(r.body.user));
    return r.body;
  }
  const renuevaSiPuede = (rt) => (rt ? renueva(rt).catch(() => null) : null);
  // Sesión del pedido: el access token si vale; si no, se renueva con el refresh token.
  async function session(cookies) {
    const at = cookies[ACCESS_COOKIE], rt = cookies[REFRESH_COOKIE];
    if (at && (await verify(at))) {
      const u = await call('/auth/v1/user', { token: at });
      if (u.res.ok && u.body?.id) return { token: at, user: u.body, cookies: [], refreshToken: rt };
      if (u.res.status >= 500 || u.res.status === 429) throw caido();
    }
    if (!rt) return null;
    const r = await renueva(rt);
    if (!r) return { expired: true };
    const nuevas = sessionCookies(r);
    renovadas.set(cookies, nuevas);
    return { token: r.access_token, user: r.user, cookies: nuevas, refreshToken: r.refresh_token };
  }

  // Sin SITE_URL, solo dominios propios: un Host inventado mandaría el enlace del correo a otra web.
  const siteOf = (headers) => {
    if (env.siteUrl) return env.siteUrl;
    const host = String(headers['x-forwarded-host'] ?? headers.host ?? '').split(',')[0].trim().toLowerCase();
    if (/^(?:(?:[a-z0-9-]+\.)?localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(host)) return `http://${host}`;
    const h = hosts.length ? (hosts.includes(host) ? host : hosts[0]) : host;
    if (!/^[a-z0-9.-]+$/.test(h)) throw caido();
    return `https://${h}`;
  };
  // La app de Android (movil/) vuelve por su propia dirección: es la única que Android le entrega a la app, así quien entra
  // desde el navegador se queda en el navegador.
  const enApp = (headers) => /\bOddsyApp\//.test(headers['user-agent'] ?? '');
  const callbackUrl = (headers, next) => `${siteOf(headers)}/api/auth/callback${enApp(headers) ? '/app' : ''}?next=${next}`;
  // Registro y reenvío comparten el verificador: así sirve cualquiera de los correos que la persona abra en este navegador.
  function pkceDe(flow, cookies) {
    const previo = cookies[pkceName(flow)], verifier = /^[\w-]{43,128}$/.test(previo ?? '') ? previo : pkcePair().verifier;
    return { cuerpo: { code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 's256' }, galleta: cookie(pkceName(flow), verifier, { maxAge: PKCE_MAX_AGE[flow], path: '/api/auth' }) };
  }
  const fuera = () => err(401, 'Inicia sesión para continuar.', { code: 'sesion' });

  // ---------- rutas ----------
  const routes = {
    async 'GET config'() { return ok({ google: true, correo }); },

    async 'GET me'({ cookies }) {
      const s = await session(cookies);
      if (!s || s.expired) return { ...fuera(), cookies: s?.expired ? clearSession() : [] };
      let yo;
      try { yo = await yoDe(s.user); } catch { return err(502, 'No pudimos leer tu cuenta. Intenta de nuevo.'); }
      if (yo.completo && (await faltaSello(s))) {
        const r = await renuevaSiPuede(s.refreshToken);
        if (r) return ok(yo, sessionCookies(r));
      }
      return ok(yo, s.cookies);
    },

    async 'POST refresh'({ cookies }) {
      const rt = cookies[REFRESH_COOKIE], r = rt && (await renueva(rt));
      if (!r) return { status: 401, body: { error: 'Tu sesión venció. Inicia sesión otra vez.', code: 'sesion' }, cookies: clearSession() };
      return ok({ ok: true }, sessionCookies(r));
    },

    async 'POST signup'({ body, cookies, ip, headers, meta }) {
      if (!correo) return sinCorreo();
      const t0 = now(), email = cleanEmail(body?.email);
      if (!email) return err(400, 'Escribe un correo válido.', { campo: 'email' });
      const pw = passwordProblem(body?.password, email);
      if (pw) return err(400, pw, { campo: 'password' });
      const d = datosPerfil(body, null, now());
      if (d.error) return d.error;
      if (!(await allowed('signup', [['ip', ip, 20], ['email', email, 3]], 3600))) return tooMany(); // 20: en Colombia muchos celulares comparten IP
      const l = await libre(d.username, { correo: email });
      if (!l) return enUso(d.username);
      const { cuerpo, galleta } = pkceDe('s', cookies);
      const r = await call(`/auth/v1/signup?redirect_to=${enc(callbackUrl(headers, 'confirm'))}`, { method: 'POST', body: { email, password: body.password, ...cuerpo } });
      const user = r.body?.user ?? r.body, espera = r.body?.error_code === 'over_email_send_rate_limit' && /after \d+ sec/i.test(r.body?.msg ?? '');
      const existe = r.res.ok ? !user?.identities?.length : (r.body?.error_code ?? r.body?.code) === 'user_already_exists';
      if (!r.res.ok && !existe && !espera) return goTrueError(r.res, r.body, 'No pudimos crear la cuenta. Intenta de nuevo.');
      if (existe) await aparta(d.username, email); // ya tiene cuenta: GoTrue devuelve un usuario de mentira y aquí tampoco se dice
      else if (user?.id) {
        if (l.suelta && l.suelta !== user.id) await suelta(d.username, l.suelta);
        // Registro repetido sin confirmar: GoTrue deja la clave del primero. Vale la última, para que nadie deje puesta la suya
        // en un correo ajeno. Solo si la identidad es de Oddsy.
        if (user.app_metadata?.oddsy?.createdHere === true && !user.email_confirmed_at) await call(`/auth/v1/admin/users/${user.id}`, { method: 'PUT', admin: true, body: { password: body.password } });
        if ((await guarda(user, d, null, meta)) === 'usuario') await guarda(user, { ...d, username: null }, null, meta); // se lo ganaron en este instante: lo elige al entrar
      }
      if (r.body?.access_token) { // confirmación de correo apagada en Supabase: entra directo
        const fresh = await renuevaSiPuede(r.body.refresh_token);
        return ok({ ok: true, confirm: false }, sessionCookies(fresh ?? r.body));
      }
      await nivela(t0);
      return ok({ ok: true, confirm: true }, [galleta]);
    },

    async 'POST login'({ body, ip }) {
      const t0 = now(), email = cleanEmail(body?.email);
      if (!email || typeof body?.password !== 'string' || !body.password || body.password.length > 200) return err(400, 'Correo o clave incorrectos.');
      // Dos pasos: quien falla muchas veces desde una IP se frena solo, sin gastarle los intentos al dueño del correo.
      if (!(await allowed('login', [['ip', ip, 60], ['par', `${email} ${ip}`, 8]])) || !(await allowed('login', [['email', email, 30]]))) return tooMany();
      const r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password: body.password } });
      if (!r.res.ok || !r.body?.access_token) { await nivela(t0, sueloMs / 3); return goTrueError(r.res, r.body, 'No pudimos iniciar sesión. Intenta de nuevo.'); } // revisar una clave tarda; no encontrar el correo, no
      return ok({ ok: true, ...(await yoDe(r.body.user).catch(() => null)) }, sessionCookies(r.body)); // si algo falla, la app lo pide en /me
    },

    async 'POST logout'({ cookies }) {
      const s = await session(cookies).catch(() => null); // sin access token (dura una hora) también hay que cerrar la sesión en Supabase
      if (s?.token) await call('/auth/v1/logout?scope=local', { method: 'POST', token: s.token });
      return ok({ ok: true }, clearSession());
    },

    async 'POST recover'({ body, cookies, ip, headers }) {
      if (!correo) return sinCorreo();
      const t0 = now(), email = cleanEmail(body?.email);
      if (!email) return err(400, 'Escribe un correo válido.', { campo: 'email' });
      if (!(await allowed('recover', [['ip', ip, 20], ['email', email, 3]], 3600))) return tooMany();
      const { cuerpo, galleta } = pkceDe('r', cookies);
      await call(`/auth/v1/recover?redirect_to=${enc(callbackUrl(headers, 'recovery'))}`, { method: 'POST', body: { email, ...cuerpo } });
      await nivela(t0);
      return ok({ ok: true }, [galleta]); // siempre lo mismo: los errores de GoTrue (también su 429) solo salen si el correo existe
    },

    async 'POST resend'({ body, cookies, ip, headers }) {
      if (!correo) return sinCorreo();
      const t0 = now(), email = cleanEmail(body?.email);
      if (!email) return err(400, 'Escribe un correo válido.', { campo: 'email' });
      if (!(await allowed('resend', [['ip', ip, 20], ['email', email, 3]], 3600))) return tooMany();
      const { cuerpo, galleta } = pkceDe('s', cookies); // sin PKCE el enlace vuelve con la sesión en el #, que el servidor no ve
      await call(`/auth/v1/resend?redirect_to=${enc(callbackUrl(headers, 'confirm'))}`, { method: 'POST', body: { type: 'signup', email, ...cuerpo } });
      await nivela(t0);
      return ok({ ok: true }, [galleta]);
    },

    async 'POST password'({ body, cookies, ip }) {
      const s = await session(cookies);
      if (!s || s.expired) return fuera();
      const pw = passwordProblem(body?.password, s.user.email);
      if (pw) return err(400, pw, { campo: 'password' });
      if (!(await allowed('password', [['ip', ip, 30], ['user', s.user.id, 5]], 3600))) return tooMany();
      const r = await call('/auth/v1/user', { method: 'PUT', token: s.token, body: { password: body.password } });
      if (!r.res.ok) return goTrueError(r.res, r.body, 'No pudimos cambiar la clave.');
      // Cierra las demás sesiones (otros equipos) y deja esta con tokens nuevos.
      await call('/auth/v1/logout?scope=others', { method: 'POST', token: s.token });
      const fresh = await renuevaSiPuede(s.refreshToken);
      return ok({ ok: true }, fresh ? sessionCookies(fresh) : s.cookies);
    },

    async 'POST profile'({ body, cookies, meta, ip }) {
      const s = await session(cookies);
      if (!s || s.expired) return fuera();
      if (!s.user.email_confirmed_at) return err(403, 'Confirma tu correo antes de seguir. Revisa tu bandeja (y la de spam).', { code: 'confirmar' });
      if (!(await allowed('profile', [['ip', ip, 60], ['user', s.user.id, 20]], 3600))) return tooMany();
      const cuenta = await getAccount(s.user.id), d = datosPerfil(body, cuenta, now());
      if (d.error) return d.error;
      const l = d.username === cuenta?.username || (await libre(d.username, { id: s.user.id, correo: s.user.email }));
      if (!l) return enUso(d.username);
      if (l.suelta) await suelta(d.username, l.suelta);
      const g = await guarda(s.user, d, cuenta, meta);
      if (g === 'usuario') return enUso(d.username);
      if (g !== 'ok') return err(502, 'No pudimos guardar tu perfil. Intenta de nuevo.');
      await regalo(s.user).catch(() => {}); // si falla, /me lo intenta otra vez
      const fresh = await renuevaSiPuede(s.refreshToken);
      return ok({ ok: true }, fresh ? sessionCookies(fresh) : s.cookies);
    },

    async 'POST marketing'({ body, cookies, meta }) {
      const s = await session(cookies);
      if (!s || s.expired) return fuera();
      if (typeof body?.marketing !== 'boolean') return err(400, 'Valor inválido.');
      if (!(await allowed('marketing', [['user', s.user.id, 20]], 3600))) return tooMany();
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
      const clear = cookie(pkceName(flow), '', { path: '/api/auth' }), code = query.get('code');
      const a = (location, cookies2 = [clear]) => ({ status: 302, location, cookies: cookies2 });
      const malo = next === 'google' ? '/#entrar-error-google' : '/#entrar-error-enlace';
      if (query.get('error')) return a(malo);
      // El correo ya quedó confirmado pero aquí no hay con qué entrar: el enlace se abrió en otro navegador, o volvió sin código.
      const sinSesion = next === 'confirm' ? '/#entrar-confirmado-otro' : malo;
      const verifier = cookies[pkceName(flow)];
      if (!code || !/^[A-Za-z0-9-]{8,200}$/.test(code) || !verifier) return a(sinSesion);
      const r = await call('/auth/v1/token?grant_type=pkce', { method: 'POST', body: { auth_code: code, code_verifier: verifier } });
      if (!r.res.ok || !r.body?.access_token) return a(sinSesion);
      if (next !== 'google') await anotaBuzon(r.body.user);
      else {
        if (await quitaClave(r.body)) return a('/api/auth/google'); // ya quedó anotado: la segunda vuelta entra derecho
        if (await quitaAjeno(r.body.user).catch(() => false)) return a(NEXT[next], [clear, ...sessionCookies((await renuevaSiPuede(r.body.refresh_token)) ?? r.body)]);
      }
      return a(NEXT[next], [clear, ...sessionCookies(r.body)]);
    },

    // Vuelta de la app. Dentro de la app (o en un computador) es la misma de arriba. En el navegador del celular el código no
    // sirve, porque el verificador se quedó en la app: una página lo devuelve allá.
    async 'GET callback/app'(x) {
      const next = Object.hasOwn(NEXT, x.query.get('next') ?? '') ? x.query.get('next') : 'google', ua = x.headers['user-agent'] ?? '';
      if (enApp(x.headers) || !/Android/i.test(ua) || x.cookies[pkceName({ google: 'g', recovery: 'r', confirm: 's' }[next])]) return routes['GET callback'](x);
      const q = new URLSearchParams({ next }), code = x.query.get('code');
      if (/^[A-Za-z0-9-]{8,200}$/.test(code ?? '')) q.set('code', code); else q.set('error', '1');
      return { status: 302, location: `/abrir-app.html?${q}` };
    },
    // En Vercel, api/auth/[...path] solo atrapa un tramo: vercel.json trae la de arriba con este nombre.
    'GET callback-app': (x) => routes['GET callback/app'](x),

    async 'GET export'({ cookies, ip }) {
      const s = await session(cookies);
      if (!s || s.expired) return fuera();
      if (!(await allowed('export', [['ip', ip, 60], ['user', s.user.id, 10]], 3600))) return tooMany();
      const de = (tabla, select, orden) => todas(`${tabla}?user_id=eq.${enc(s.user.id)}&select=${select}&order=${orden}`);
      let d;
      try {
        d = await Promise.all([getAccount(s.user.id), de('oddsy_consents', 'kind,version,granted,at', 'id'), de('oddsy_predictions', 'league,sport,game_start,home,away,side,p,status,score,created_at', 'id'),
          de('oddsy_gems', 'at,delta,reason,ref', 'id'), de('oddsy_video_views', 'video,day,started_at,done_at', 'day,video'), de('oddsy_star_opens', 'star_id,cost,at', 'at,star_id'), de('oddsy_messages', 'at,contact,body', 'id')]);
      } catch { return err(502, 'No pudimos preparar tus datos. Intenta de nuevo.'); }
      const [c, autorizaciones, predicciones, gemas, videos, estrellas, mensajes] = d, u = s.user;
      return {
        status: 200,
        download: 'oddsy-mis-datos.json',
        cookies: s.cookies,
        body: {
          exportadoEl: iso(now()),
          cuenta: { email: u.email, creada: u.created_at, ultimoIngreso: u.last_sign_in_at, metodos: u.app_metadata?.providers ?? [] },
          perfil: c ? { usuario: c.username, nombre: c.nombre, apodo: c.apodo, imagen: c.avatar, foto: fotos.url(c.avatar_path), enLaTabla: c.publico, tipo: c.role, fechaNacimiento: c.birthdate, terminos: c.terms_version, privacidad: c.privacy_version, comunicaciones: c.marketing_opt_in, desde: c.created_at } : null,
          autorizaciones, predicciones, gemas, videos, estrellas, mensajes,
          nota: 'Tus ajustes, tus jugadas guardadas y el historial del chat viven solo en tu navegador y no están en este archivo.',
        },
      };
    },

    async 'POST delete'({ body, cookies, ip }) {
      const s = await session(cookies);
      if (!s || s.expired) return fuera();
      if (!(await allowed('delete', [['ip', ip, 30], ['user', s.user.id, 5]], 3600))) return tooMany();
      const providers = s.user.app_metadata?.providers ?? [];
      if (providers.includes('email')) {
        if (typeof body?.password !== 'string' || !body.password) return err(400, 'Escribe tu clave para confirmar.');
        const chk = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: s.user.email, password: body.password } });
        if (!chk.res.ok) return err(400, 'La clave no es correcta.');
      } else if (body?.confirm !== 'ELIMINAR') return err(400, 'Escribe ELIMINAR para confirmar.');
      const no = () => err(502, 'No pudimos eliminar la cuenta. Intenta de nuevo.'), id = enc(s.user.id);
      // Primero la foto: borrada la fila, ya nadie sabría cuál era. Repetirlo todo no hace daño si algo falla a la mitad.
      if (!(await fotos.borra((await getAccount(s.user.id))?.avatar_path))) return no();
      const m = await rest(`oddsy_messages?user_id=eq.${id}`, { method: 'DELETE' }), f = await rest('rpc/oddsy_forget', { method: 'POST', body: { p_user: s.user.id } });
      if (!m.res.ok || !f.res.ok) return no();
      // Con un proyecto de Supabase compartido, la identidad puede ser de otra aplicación: solo se borra si nació en Oddsy.
      if (ownsAuth || s.user.app_metadata?.oddsy?.createdHere === true) {
        if (!(await call(`/auth/v1/admin/users/${s.user.id}`, { method: 'DELETE', admin: true })).res.ok) return no();
      } else {
        if (!(await call(`/auth/v1/admin/users/${s.user.id}`, { method: 'PUT', admin: true, body: { app_metadata: { oddsy: null, oddsy_buzon: null } } })).res.ok) return no();
        await call('/auth/v1/logout?scope=global', { method: 'POST', token: s.token });
      }
      return ok({ ok: true }, clearSession());
    },
  };

  return {
    verify, fotos, huella: hash,
    // ¿La sesión sigue abierta en Supabase? verify() solo mira la firma: un token ya cerrado pasa hasta que vence (1 h).
    // null = no se pudo preguntar.
    vivo: async (token) => { try { const { res } = await call('/auth/v1/user', { token }); return res.ok || (res.status >= 500 ? null : false); } catch { return null; } },
    usuarios: { libre, suelta, sugiere }, // para lib/cuenta/perfil.mjs
    // { method, path, query (URLSearchParams), headers, body, ip } → { status, body?, cookies?, location?, download? }
    async handle({ method, path, query = new URLSearchParams(), headers = {}, body = null, ip = '' }) {
      const route = routes[`${method === 'HEAD' ? 'GET' : method} ${path}`];
      if (!route) return err(404, 'No encontrado');
      const cookies = parseCookies(headers.cookie), conCookies = (r) => (r.cookies?.length || !renovadas.has(cookies) ? r : { ...r, cookies: renovadas.get(cookies) });
      const meta = { ipHash: ip ? hash(`ip:${ip}`) : null, ua: String(headers['user-agent'] ?? '').slice(0, 300) || null };
      try {
        return conCookies(await route({ body, cookies, query, headers, ip: ip || 'sin-ip', meta }));
      } catch (e) {
        return conCookies(err(e.status ?? 502, 'No pudimos completar la operación. Intenta de nuevo.'));
      }
    },
  };
}

let memo;
export const authFromEnv = (env = process.env) => {
  if (memo === undefined || memo.env !== env) memo = { env, auth: createAuth({ env: authEnv(env), hashSalt: env.AUTH_HASH_SALT, ownsAuth: env.ODDSY_OWNS_AUTH === '1', correo: env.AUTH_CORREO !== 'off',
    hosts: [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_BRANCH_URL, env.VERCEL_URL].filter(Boolean) }) };
  return memo.auth;
};

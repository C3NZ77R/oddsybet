// Cuentas y seguridad sin red: validaciones, firma del access token (HS256 y ES256 por JWKS), el candado del API, el
// flujo de lib/auth.mjs contra un Supabase simulado y las cabeceras de seguridad.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync, createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cleanEmail, passwordProblem, checkBirthdate, createAuth, cookie, TERMS_VERSION, PRIVACY_VERSION } from '../lib/auth.mjs';
import { authEnv, createVerifier, decode, parseCookies, isPublicApi, ACCESS_COOKIE, REFRESH_COOKIE } from '../lib/jwt.mjs';
import { createGate, sameOrigin, SECURITY_HEADERS, AD_CSP, AD_PAGE, headersFor, loginRequired } from '../lib/gate.mjs';
import { pwHint } from '../public/views/cuenta.js';

const URL_ = 'https://proj.supabase.co';
const SECRET = 'super-secreto-de-prueba-con-32-caracteres!!';
const UID = '11111111-2222-4333-8444-555555555555';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const nowS = () => Math.floor(Date.now() / 1000);
function hs256(payload, secret = SECRET) {
  const head = b64({ alg: 'HS256', typ: 'JWT' }), body = b64(payload);
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
}
const claims = (extra = {}) => ({ sub: UID, aud: 'authenticated', role: 'authenticated', iss: `${URL_}/auth/v1`, exp: nowS() + 3600, iat: nowS(), app_metadata: { oddsy: { v: TERMS_VERSION, adult: true } }, ...extra });
const H = (o) => new Headers(o);

// ---------- validaciones ----------
test('auth: correo, clave y fecha de nacimiento (+18 en hora de Colombia)', () => {
  assert.equal(cleanEmail('  Ana@Correo.COM '), 'ana@correo.com');
  for (const bad of ['', 'ana', 'ana@', '@x.co', 'a b@x.co', 'ana@x', `${'a'.repeat(250)}@x.co`, '<a>@x.co']) assert.equal(cleanEmail(bad), null, bad);
  assert.equal(passwordProblem('corta1'), 'La clave debe tener al menos 10 caracteres.');
  assert.match(passwordProblem('solamenteletras'), /letras y números/);
  assert.match(passwordProblem('1234567890'), /letras y números/);
  assert.match(passwordProblem('Password123'), /común/);
  assert.match(passwordProblem('anamaria2026x', 'anamaria@x.co'), /correo/);
  assert.match(passwordProblem('ñ'.repeat(37) + '1'), /larga/); // 75 bytes: bcrypt corta en 72
  assert.equal(passwordProblem('tigre-azul-del-77'), null);

  // 2026-12-20 10:00 UTC = 05:00 en Bogotá: cumple 18 hoy quien nació el 2008-12-20.
  const t = Date.parse('2026-12-20T10:00:00Z');
  assert.deepEqual(checkBirthdate('2008-12-20', t), { ok: '2008-12-20' });
  assert.equal(checkBirthdate('2008-12-21', t).minor, true);
  // 2026-12-20 03:00 UTC aún es el 19 en Bogotá: quien nació el 2008-12-20 todavía no tiene 18.
  assert.equal(checkBirthdate('2008-12-20', Date.parse('2026-12-20T03:00:00Z')).minor, true);
  for (const bad of ['', '20-12-1990', '1990-02-30', '1899-12-31', 'x']) assert.ok(checkBirthdate(bad, t).error, bad);
  // La pista del navegador dice lo mismo que el servidor en los casos comunes.
  assert.equal(pwHint('corta1'), 'Mínimo 10 caracteres.');
  assert.equal(pwHint('tigre-azul-del-77'), '');
});

// ---------- token ----------
test('jwt: HS256 con el secreto; firma, vencimiento, emisor, audiencia y rol se revisan; alg none no pasa', async () => {
  const verify = createVerifier({ url: URL_, anonKey: 'anon', jwtSecret: SECRET, fetch: async () => { throw new Error('sin red'); } });
  assert.equal((await verify(hs256(claims()))).sub, UID);
  assert.equal(await verify(hs256(claims(), 'otro-secreto')), null);
  assert.equal(await verify(hs256(claims({ exp: nowS() - 120 }))), null);
  assert.equal(await verify(hs256(claims({ iss: 'https://otro.supabase.co/auth/v1' }))), null);
  assert.equal(await verify(hs256(claims({ role: 'anon' }))), null);
  assert.equal(await verify(hs256(claims({ aud: 'otra' }))), null);
  assert.equal(await verify(hs256(claims({ sub: 'nadie' }))), null);
  const none = `${b64({ alg: 'none' })}.${b64(claims())}.`;
  assert.equal(await verify(none), null);
  assert.equal(await verify(`${b64({ alg: 'none' })}.${b64(claims())}.x`), null);
  for (const junk of [undefined, '', 'a.b', 'a.b.c.d', '%%.%%.%%']) assert.equal(await verify(junk), null);
  assert.equal(decode('a.b'), null);
});

test('jwt: ES256 con la llave pública del JWKS del proyecto; un kid desconocido o una llave de otro no pasan', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig' };
  const sign = (payload, key = privateKey, kid = 'k1') => {
    const head = b64({ alg: 'ES256', typ: 'JWT', kid }), body = b64(payload);
    const sig = createSign('SHA256').update(`${head}.${body}`).sign({ key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return `${head}.${body}.${sig}`;
  };
  let calls = 0;
  const fetch = async (u) => { calls++; assert.equal(u, `${URL_}/auth/v1/.well-known/jwks.json`); return new Response(JSON.stringify({ keys: [jwk] })); };
  const verify = createVerifier({ url: URL_, anonKey: 'anon', fetch });
  assert.equal((await verify(sign(claims()))).sub, UID);
  assert.equal((await verify(sign(claims()))).sub, UID);
  assert.equal(calls, 1, 'el JWKS se guarda');
  assert.equal(await verify(sign(claims(), other.privateKey)), null);
  assert.equal(await verify(sign(claims(), privateKey, 'k2')), null);
});

test('jwt: HS256 sin secreto pregunta a /auth/v1/user y guarda la respuesta 60 s', async () => {
  let calls = 0;
  const fetch = async (u, init) => { calls++; assert.equal(u, `${URL_}/auth/v1/user`); return new Response('{}', { status: init.headers.authorization.endsWith('bueno') ? 200 : 401 }); };
  const verify = createVerifier({ url: URL_, anonKey: 'anon', fetch });
  const tok = hs256(claims(), 'x');
  assert.equal(await verify(tok), null); // Supabase dice 401
  assert.equal(await verify(tok), null);
  assert.equal(calls, 1);
});

test('cookies: lectura y atributos (HttpOnly, Secure, SameSite=Lax; vacía = Max-Age 0)', () => {
  assert.deepEqual(parseCookies('a=1; b=x%20y; a=2; malo; c=%E0%A4%A'), { a: '1', b: 'x y' });
  assert.equal(cookie(ACCESS_COOKIE, 'tok', { maxAge: 3600 }), '__Host-oddsy_at=tok; Path=/; Secure; SameSite=Lax; HttpOnly; Max-Age=3600');
  assert.equal(cookie(REFRESH_COOKIE, '', { path: '/api/auth' }), '__Secure-oddsy_rt=; Path=/api/auth; Secure; SameSite=Lax; HttpOnly; Max-Age=0');
});

// ---------- candado ----------
test('candado: rutas abiertas, sin sesión 401, sin perfil 403, origen ajeno 403, sin configurar 503', async () => {
  const gate = createGate({ env: { url: URL_, anonKey: 'anon', jwtSecret: SECRET }, fetch: async () => { throw new Error('sin red'); }, required: true });
  const ck = (t) => ({ cookie: `${ACCESS_COOKIE}=${t}` });
  const run = (method, pathname, h = {}) => gate({ method, pathname, headers: H({ host: 'oddsybet.vercel.app', ...h }) });

  assert.equal(await run('GET', '/index.html'), null); // estáticos: la página de entrar
  assert.equal(await run('GET', '/api/auth/me'), null);
  for (const p of ['/api/auth/me', '/api/picklog/tick', '/api/betano/ingest', '/api/track/tick', '/api/cuenta/anuncio-visto']) assert.ok(isPublicApi(p), p);
  for (const p of ['/api/games', '/api/track/bets', '/api/chat', '/api/photo', '/api/authx', '/api/cuenta/anuncio']) assert.ok(!isPublicApi(p), p);

  assert.equal((await run('GET', '/api/picks')).status, 401);
  assert.equal((await run('GET', '/api/picks', ck('basura'))).status, 401);
  assert.equal((await run('GET', '/api/picks', ck(hs256(claims({ app_metadata: {} }))))).status, 403);
  assert.equal((await run('GET', '/api/picks', ck(hs256(claims({ app_metadata: { oddsy: { v: '1999-01-01', adult: true } } }))))).body.code, 'perfil');
  assert.equal(await run('GET', '/api/picks', ck(hs256(claims()))), null);

  // POST: solo desde la propia web; los trabajos con secreto (cron) no traen Origin.
  assert.equal((await run('POST', '/api/chat', { ...ck(hs256(claims())), origin: 'https://malo.example' })).status, 403);
  assert.equal((await run('POST', '/api/chat', ck(hs256(claims())))).status, 403);
  assert.equal(await run('POST', '/api/chat', { ...ck(hs256(claims())), origin: 'https://oddsybet.vercel.app' }), null);
  assert.equal((await run('POST', '/api/auth/login', { origin: 'https://malo.example' })).status, 403);
  assert.equal(await run('POST', '/api/auth/login', { origin: 'https://oddsybet.vercel.app' }), null);
  assert.equal(await run('POST', '/api/picklog/tick'), null);
  assert.equal(await run('POST', '/api/track/tick'), null);

  const off = createGate({ env: {}, required: true });
  assert.equal((await off({ method: 'GET', pathname: '/api/games', headers: H({}) })).status, 503);
  // Sin REQUIRE_LOGIN (hoy): el API sigue abierto, configurado o no; el control de origen de los POST sigue.
  for (const open of [createGate({ env: {} }), createGate({ env: { url: URL_, anonKey: 'anon', jwtSecret: SECRET }, required: false })]) {
    assert.equal(await open({ method: 'GET', pathname: '/api/picks', headers: H({ host: 'oddsybet.vercel.app' }) }), null);
    assert.equal((await open({ method: 'POST', pathname: '/api/chat', headers: H({ host: 'oddsybet.vercel.app', origin: 'https://malo.example' }) })).status, 403);
  }
  assert.equal(loginRequired({ REQUIRE_LOGIN: '1' }), true);
  assert.equal(loginRequired({}), false);
  assert.ok(sameOrigin(H({ host: 'localhost:5173', origin: 'http://localhost:5173' })));
  assert.ok(!sameOrigin(H({ host: 'oddsybet.vercel.app', origin: 'http://oddsybet.vercel.app' })));
  assert.ok(sameOrigin(H({ host: 'x.vercel.app', origin: 'https://oddsy.co' }), 'https://oddsy.co'));
});

// ---------- flujo contra un Supabase simulado ----------
const OPS = { eq: (x, v) => String(x) === v, gt: (x, v) => String(x) > v, lt: (x, v) => String(x) < v, is: (x) => x == null, in: (x, v) => v.slice(1, -1).split(',').includes(String(x)) };
const filtra = (rows, q) => rows.filter((r) => [...q].every(([k, e]) => /^(select|order|limit|offset|on_conflict)$/.test(k) || OPS[e.slice(0, e.indexOf('.'))](r[k], e.slice(e.indexOf('.') + 1))));
function fakeSupabase() {
  const users = new Map(), hits = new Map(), calls = [], correos = [], codigos = new Map(), refresh = new Map(), vivas = new Map(), archivos = new Set();
  const T = Object.fromEntries(['oddsy_accounts', 'oddsy_consents', 'oddsy_creators', 'oddsy_predictions', 'oddsy_gems', 'oddsy_video_views', 'oddsy_star_opens', 'oddsy_messages', 'api_cache'].map((t) => [t, []]));
  const sb = { users, T, calls, correos, archivos, caido: false, falla: {}, cuenta: (id) => T.oddsy_accounts.find((a) => a.user_id === id), usuario: (email) => [...users.values()].find((x) => x.email === email) };
  let n = 0;
  const json = (b, status = 200) => new Response(b === undefined ? null : JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const session = (u, sid = `s-${++n}`) => { const rt = `rt-${++n}`; vivas.set(sid, u.id); refresh.set(rt, { id: u.id, sid }); return { access_token: hs256(claims({ sub: u.id, session_id: sid, email: u.email, app_metadata: u.app_metadata })), refresh_token: rt, expires_in: 3600, user: u }; };
  // Como GoTrue: cambiar la clave con el token propio deja viva esa sesión; desde el admin se cierran todas.
  const cierra = (id, menos) => { for (const [sid, de] of [...vivas]) if (de === id && sid !== menos) vivas.delete(sid); };
  sb.crea = (u) => { const user = { id: `${String(++n).padStart(8, '0')}-2222-4333-8444-555555555555`, created_at: new Date().toISOString(), email_confirmed_at: null, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [{}], ...u }; users.set(user.id, user); return user; };
  sb.bienvenidas = new Set();
  sb.entra = (u) => { const s = session(u); return `${ACCESS_COOKIE}=${s.access_token}; ${REFRESH_COOKIE}=${s.refresh_token}`; };
  const codigo = (u, reto) => { const c = `codigo-${++n}-del-correo`; codigos.set(c, { u, reto }); return c; };
  // La persona toca el enlace del correo: GoTrue confirma y vuelve con ?code= solo si quien lo pidió mandó code_challenge;
  // si no, la sesión va en el # y al servidor no le llega nada.
  sb.abre = (m) => { m.u.email_confirmed_at ??= new Date().toISOString(); return new URLSearchParams({ next: m.tipo, ...(m.reto && { code: codigo(m.u, m.reto) }) }); };
  // Google: une la cuenta por correo; si no estaba confirmada, quita la clave de quien la creó.
  sb.google = (email, reto) => {
    const u = sb.usuario(email) ?? sb.crea({ email, app_metadata: { provider: 'google', providers: [] } });
    if (!u.email_confirmed_at) { u.app_metadata = { ...u.app_metadata, provider: 'google', providers: [] }; delete u.password; }
    u.email_confirmed_at ??= new Date(Date.now() + 1000).toISOString(); u.app_metadata.providers = [...new Set([...u.app_metadata.providers, 'google'])];
    return new URLSearchParams({ next: 'google', code: codigo(u, reto) });
  };
  const correo = (tipo, u, b) => correos.push({ tipo, u, reto: b.code_challenge ?? null });
  const RPC = {
    oddsy_auth_bump: (b) => { let ok = true; b.p_keys.forEach((k, i) => { const c = (hits.get(k) ?? 0) + 1; hits.set(k, c); if (c > b.p_limits[i]) ok = false; }); return ok; },
    oddsy_gem_balance: (b) => T.oddsy_gems.filter((g) => g.user_id === b.p_user).reduce((s, g) => s + g.delta, 0),
    oddsy_gem_add: (b) => { const ya = T.oddsy_gems.some((g) => g.user_id === b.p_user && g.reason === b.p_reason && g.ref === b.p_ref); if (!ya) T.oddsy_gems.push({ id: ++n, user_id: b.p_user, delta: b.p_delta, reason: b.p_reason, ref: b.p_ref }); return { added: !ya, balance: RPC.oddsy_gem_balance(b) }; },
    oddsy_welcome: (b) => { if (sb.bienvenidas.has(b.p_huella)) return { added: false, balance: RPC.oddsy_gem_balance(b) }; sb.bienvenidas.add(b.p_huella); return RPC.oddsy_gem_add({ ...b, p_reason: 'bienvenida', p_ref: 'bienvenida' }); },
    oddsy_forget: (b) => { for (const t of Object.keys(T)) if (!['oddsy_messages', 'api_cache', 'oddsy_creators'].includes(t)) T[t] = T[t].filter((r) => r.user_id !== b.p_user); return null; },
  };
  sb.fetch = async (input, init = {}) => {
    const u = new URL(input), p = u.pathname, m = init.method ?? 'GET', q = u.searchParams, auth = init.headers?.authorization ?? '';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push(`${m} ${p}${u.search}`);
    if (sb.caido) return json({ msg: 'caído' }, 503);
    for (const [k, r] of Object.entries(sb.falla)) if (p.endsWith(k)) return json(r[1], r[0]);
    if (p === '/auth/v1/signup') {
      const ya = sb.usuario(body.email);
      if (ya?.email_confirmed_at) return json({ id: 'aaaaaaaa-0000-4000-8000-000000000000', email: body.email, identities: [] }); // usuario de mentira
      const user = ya ?? sb.crea({ email: body.email, password: body.password });
      correo('confirm', user, body);
      return json(user);
    }
    if (p === '/auth/v1/resend' || p === '/auth/v1/recover') { const x = sb.usuario(body.email); if (x) correo(p.endsWith('resend') ? 'confirm' : 'recovery', x, body); return json({}); }
    if (p === '/auth/v1/token') {
      const grant = q.get('grant_type');
      if (grant === 'password') {
        const user = sb.usuario(body.email);
        if (!user?.password || user.password !== body.password) return json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
        return user.email_confirmed_at ? json(session(user)) : json({ error_code: 'email_not_confirmed' }, 400);
      }
      if (grant === 'refresh_token') { const { id, sid } = refresh.get(body.refresh_token) ?? {}; refresh.delete(body.refresh_token); return users.has(id) && vivas.has(sid) ? json(session(users.get(id), sid)) : json({ error_code: 'refresh_token_not_found' }, 400); }
      const c = codigos.get(body.auth_code); codigos.delete(body.auth_code);
      return c && createHash('sha256').update(body.code_verifier).digest('base64url') === c.reto ? json(session(c.u)) : json({ error_code: 'bad_code_verifier' }, 400);
    }
    if (p === '/auth/v1/user' || p === '/auth/v1/logout') {
      const { sub, session_id: sid } = decode(auth.replace('Bearer ', ''))?.payload ?? {}, user = users.get(sub);
      if (!user) return json({}, 401);
      if (!vivas.has(sid)) return json({ error_code: 'session_not_found' }, 403);
      if (p.endsWith('logout')) { const s = q.get('scope') ?? 'global'; if (s === 'local') vivas.delete(sid); else cierra(sub, s === 'others' ? sid : null); return json(undefined, 204); }
      if (m === 'PUT') { user.password = body.password; cierra(sub, sid); }
      return json(user);
    }
    assert.equal(auth, 'Bearer service', `${p}: solo con la service role key`);
    if (p.startsWith('/auth/v1/admin/users/')) {
      const user = users.get(p.split('/').pop());
      if (!user) return json({}, 404);
      if (m === 'DELETE') users.delete(user.id);
      if (m === 'PUT') { user.app_metadata = { ...user.app_metadata, ...body.app_metadata }; if (body.password) { user.password = body.password; cierra(user.id); } }
      return json(user);
    }
    if (p.startsWith('/storage/v1/object/oddsy-avatars')) { if (m === 'POST') archivos.add(p.split('/').pop()); else body.prefixes.forEach((f) => archivos.delete(f)); return json({}); }
    if (p.startsWith('/rest/v1/rpc/')) return json(RPC[p.split('/').pop()](body));
    const t = p.replace('/rest/v1/', '');
    if (!T[t]) return json({ error: `ruta simulada desconocida ${p}` }, 404);
    if (m === 'GET') return json(filtra(T[t], q));
    if (m === 'DELETE') { const fuera = filtra(T[t], q); T[t] = T[t].filter((r) => !fuera.includes(r)); return json(undefined, 204); }
    if (m === 'PATCH') { filtra(T[t], q).forEach((r) => Object.assign(r, body)); return json(undefined, 204); }
    for (const fila of [].concat(body)) {
      if (t === 'oddsy_accounts') {
        if (!users.has(fila.user_id)) return json({ code: '23503' }, 409);
        if (fila.username && T[t].some((r) => r.username === fila.username && r.user_id !== fila.user_id)) return json({ code: '23505' }, 409);
      }
      const clave = q.get('on_conflict'), ya = clave && T[t].find((r) => r[clave] === fila[clave]);
      if (ya) Object.assign(ya, fila); else T[t].push({ ...(t === 'oddsy_accounts' && { role: 'usuario', publico: true, avatar_path: null, created_at: new Date().toISOString() }), ...fila });
    }
    return json(undefined, 201);
  };
  return sb;
}

const env = { url: URL_, anonKey: 'anon', serviceKey: 'service', jwtSecret: SECRET, siteUrl: 'https://oddsybet.vercel.app' };
const jar = (cookies = []) => Object.fromEntries(cookies.map((c) => c.split(';')[0].split('=')).filter(([, v]) => v).map(([k, v]) => [k, decodeURIComponent(v)]));
const cookieHeader = (j) => Object.entries(j).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
const CLAVE = 'tigre-azul-del-77';
const alta = (extra = {}) => ({ email: 'ana@correo.co', password: CLAVE, username: 'ana_77', nombre: 'Ana María', apodo: 'Anita', birthdate: '1990-05-01', acceptTerms: true, acceptPrivacy: true, avatar: 'a3', ...extra });
const arma = (opts = {}) => {
  const sb = fakeSupabase(), auth = createAuth({ env, fetch: sb.fetch, hashSalt: 'sal', sueloMs: 0, ...opts });
  const post = (path, body, cookie = '', ip = '1.2.3.4', headers = {}) => auth.handle({ method: 'POST', path, body, ip, headers: { cookie, 'user-agent': 'test', ...headers } });
  const get = (path, cookie = '', query = undefined, headers = {}) => auth.handle({ method: 'GET', path, query, headers: { cookie, ...headers } });
  // Registro y enlace abierto en el mismo navegador → las cookies de la sesión.
  const nueva = async (extra) => { const r = await post('signup', alta(extra)); const cb = await get('callback', cookieHeader(jar(r.cookies)), sb.abre(sb.correos.at(-1))); assert.equal(cb.location, '/#entrar-confirmado'); return cookieHeader(jar(cb.cookies)); };
  // Entrar con Google → las cookies de la sesión.
  const google = async (email) => { const g = await get('google'); const cb = await get('callback', cookieHeader(jar(g.cookies)), sb.google(email, new URL(g.location).searchParams.get('code_challenge'))); assert.equal(cb.location, '/#entrar-listo'); return cookieHeader(jar(cb.cookies)); };
  return { sb, auth, post, get, nueva, google };
};

test('auth: registro → confirmación (PKCE) → sesión → yo → exportar → eliminar', async () => {
  const { nueva, sb, post, get } = arma();
  assert.equal((await post('signup', alta({ birthdate: '2015-01-01' }))).body.code, 'menor');
  for (const [malo, campo] of [[{ acceptPrivacy: false }, 'terminos'], [{ password: 'corta' }, 'password'], [{ username: 'a b' }, 'username'], [{ username: undefined }, 'username'], [{ nombre: ' ' }, 'nombre'], [{ apodo: 'x' }, 'apodo'], [{ avatar: 'a13' }, 'avatar'], [{ birthdate: '1990-02-30' }, 'nacimiento'], [{ email: 'ana' }, 'email']]) {
    const r = await post('signup', alta(malo));
    assert.deepEqual([r.status, r.body.campo], [400, campo], JSON.stringify(malo));
  }
  assert.ok(!sb.calls.length, 'lo inválido no llega a Supabase');

  const r = await post('signup', alta({ username: ' Ana_77 ' }));
  assert.deepEqual([r.status, r.body], [200, { ok: true, confirm: true }]);
  assert.ok(sb.calls.some((c) => c.startsWith('POST /auth/v1/signup?redirect_to=https%3A%2F%2Foddsybet.vercel.app%2Fapi%2Fauth%2Fcallback%3Fnext%3Dconfirm')));
  const user = sb.usuario('ana@correo.co');
  const { username, nombre, apodo, avatar, birthdate, role } = sb.cuenta(user.id);
  assert.deepEqual({ username, nombre, apodo, avatar, birthdate, role }, { username: 'ana_77', nombre: 'Ana María', apodo: 'Anita', avatar: 'a3', birthdate: '1990-05-01', role: 'usuario' });
  assert.deepEqual(user.app_metadata.oddsy, { v: TERMS_VERSION, adult: true, createdHere: true });
  assert.deepEqual(sb.T.oddsy_consents.map((c) => [c.kind, c.granted]), [['terms', true], ['privacy', true], ['marketing', false]]);
  assert.ok(sb.T.oddsy_consents.every((c) => c.ip_hash && c.ip_hash !== '1.2.3.4'), 'la IP no se guarda');
  assert.equal(sb.T.oddsy_gems.length, 0, 'las gemas son para quien confirma');
  assert.equal((await post('login', { email: user.email, password: CLAVE })).body.code, 'confirmar'); // sin confirmar no entra

  // El enlace del correo vuelve con ?code=; el verificador está en la cookie del registro.
  const cb = await get('callback', cookieHeader(jar(r.cookies)), sb.abre(sb.correos[0]));
  assert.deepEqual([cb.status, cb.location], [302, '/#entrar-confirmado']);
  const j = jar(cb.cookies), c = cookieHeader(j);
  assert.ok(j[ACCESS_COOKIE] && j[REFRESH_COOKIE]);
  assert.ok(cb.cookies.every((x) => /HttpOnly/.test(x) && /Secure/.test(x) && /SameSite=Lax/.test(x)));

  sb.T.oddsy_predictions.push(...['ganada', 'perdida', 'ganada', 'ganada', 'nula', 'pendiente'].map((status, id) => ({ id, user_id: user.id, status })), { id: 9, user_id: 'otra', status: 'perdida' });
  const me = await get('me', c);
  assert.equal(me.status, 200);
  assert.deepEqual(me.body, { completo: true, falta: [], correo: 'ana@correo.co', confirmado: true, metodos: ['email'], username: 'ana_77', nombre: 'Ana María', apodo: 'Anita', nacimiento: '1990-05-01', avatar: 'a3', foto: null, publico: true, marketing: false, creador: false,
    desde: sb.cuenta(user.id).created_at, gemas: { saldo: 40, infinitas: false }, racha: { actual: 2, mejor: 2, ganadas: 3, perdidas: 1, nulas: 1, pendientes: 1 } });
  assert.equal((await get('me', c)).body.gemas.saldo, 40, 'la bienvenida es una sola vez');
  assert.ok(!JSON.stringify(me.body).includes(j[REFRESH_COOKIE]), 'el navegador nunca ve los tokens');

  sb.cuenta(user.id).avatar_path = 'mi-foto.webp'; sb.archivos.add('mi-foto.webp');
  sb.T.oddsy_messages.push({ id: 1, user_id: user.id, contact: 'ana@correo.co', body: 'Hola' });
  const ex = await get('export', c);
  assert.equal(ex.download, 'oddsy-mis-datos.json');
  assert.deepEqual([ex.body.perfil.usuario, ex.body.perfil.fechaNacimiento, ex.body.predicciones.length, ex.body.gemas.length, ex.body.mensajes.length, ex.body.autorizaciones.length, ex.body.videos, ex.body.estrellas], ['ana_77', '1990-05-01', 6, 1, 1, 3, [], []]);
  assert.match(ex.body.perfil.foto, /mi-foto\.webp$/);

  assert.equal((await post('delete', { password: 'mala' }, c)).status, 400);
  const del = await post('delete', { password: CLAVE }, c);
  assert.equal(del.status, 200);
  assert.deepEqual([sb.users.size, sb.archivos.size, sb.T.oddsy_messages.length, sb.T.oddsy_accounts.length, sb.T.oddsy_gems.length, sb.T.oddsy_predictions.length], [0, 0, 0, 0, 0, 1]);
  assert.ok(del.cookies.every((x) => /Max-Age=0/.test(x)));
  // Vuelve con el mismo correo: la bienvenida no se repite.
  const otra = await nueva({ username: 'ana_vuelve' });
  assert.deepEqual([(await get('me', otra)).body.completo, (await get('me', otra)).body.gemas.saldo], [true, 0]);
});

test('auth: reenviar el correo también usa PKCE: el enlace nuevo y el primero sirven en ese navegador', async () => {
  const { sb, post, get } = arma();
  const r = await post('signup', alta()), c = cookieHeader(jar(r.cookies));
  const re = await post('resend', { email: 'ana@correo.co' }, c);
  assert.equal(re.status, 200);
  assert.ok(sb.correos[1].reto, 'sin code_challenge la sesión vuelve en el # y el servidor no la ve');
  assert.equal(sb.correos[1].reto, sb.correos[0].reto);
  assert.equal((await get('callback', cookieHeader(jar(re.cookies)), sb.abre(sb.correos[1]))).location, '/#entrar-confirmado');
  // Desde un navegador que no se registró (sin cookie) también queda listo para entrar.
  const otro = await post('resend', { email: 'ana@correo.co' });
  assert.equal((await get('callback', cookieHeader(jar(otro.cookies)), sb.abre(sb.correos[2]))).location, '/#entrar-confirmado');
  // Abierto en otro equipo, o sin código: el correo sí quedó confirmado y se dice, sin iniciar sesión.
  for (const q of [sb.abre(sb.correos[0]), new URLSearchParams({ next: 'confirm' })]) { const x = await get('callback', '', q); assert.equal(x.location, '/#entrar-confirmado-otro'); assert.ok(!jar(x.cookies)[ACCESS_COOKIE]); }
  // Exista o no el correo, y aunque Supabase frene los envíos, la respuesta es la misma.
  sb.falla = { '/resend': [429, { error_code: 'over_email_send_rate_limit' }], '/recover': [429, { error_code: 'over_email_send_rate_limit' }] };
  for (const [ruta, email] of [['resend', 'nadie@x.co'], ['recover', 'nadie@x.co'], ['recover', 'ana@correo.co']]) assert.deepEqual((await post(ruta, { email })).body, { ok: true });
});

test('auth: entrar, renovar con el refresh token, sesión vencida, límite de intentos y callback sin redirección abierta', async () => {
  const { sb, auth, post, get, nueva } = arma();
  await nueva();
  const bad = await post('login', { email: 'ana@correo.co', password: 'mala' }, '', '9.9.9.9');
  assert.equal(bad.body.error, 'Correo o clave incorrectos.');
  assert.deepEqual((await post('login', { email: 'nadie@x.co', password: 'mala' }, '', '9.9.9.9')).body, bad.body, 'lo mismo exista o no el correo');
  const ok = await post('login', { email: 'ANA@correo.co', password: CLAVE }, '', '9.9.9.9');
  assert.deepEqual([ok.status, ok.body.username, ok.body.completo], [200, 'ana_77', true]);
  const rt = `${REFRESH_COOKIE}=${jar(ok.cookies)[REFRESH_COOKIE]}`;

  // Supabase caído no cierra la sesión: 502 y las cookies se quedan.
  sb.caido = true;
  for (const r of [await get('me', rt), await post('refresh', {}, rt), await get('me', cookieHeader(jar(ok.cookies)))]) { assert.equal(r.status, 502); assert.ok(!r.cookies?.length); }
  sb.caido = false;
  // Sin access token (venció y el navegador lo borró) se renueva solo. El refresh token rota: las cookies nuevas van aunque
  // la respuesta sea un error.
  const pw = await post('password', { password: 'corta' }, rt);
  assert.equal(pw.status, 400);
  const j = jar(pw.cookies);
  assert.ok(j[ACCESS_COOKIE] && j[REFRESH_COOKIE]);
  assert.equal((await get('me', `${REFRESH_COOKIE}=${j[REFRESH_COOKIE]}`)).status, 200);
  const stale = await get('me', rt); // el viejo ya no vale: 401 y se borran las cookies
  assert.equal(stale.status, 401);
  assert.ok(stale.cookies.every((c) => /Max-Age=0/.test(c)));
  assert.deepEqual([(await get('me')).status, (await get('me')).body.code], [401, 'sesion']);

  // Quien falla mucho desde una IP se frena solo; el dueño del correo entra desde la suya.
  let last;
  for (let i = 0; i < 9; i++) last = await post('login', { email: 'ana@correo.co', password: 'mala' }, '', '10.0.0.1');
  assert.equal(last.status, 429);
  assert.equal((await post('login', { email: 'ana@correo.co', password: CLAVE }, '', '10.0.0.2')).status, 200);
  for (let i = 0; i < 40; i++) last = await post('login', { email: 'ana@correo.co', password: 'mala' }, '', `10.0.1.${i}`);
  assert.equal(last.status, 429, 'y repartido entre muchas IP también para');

  // ?next= ajeno no redirige afuera.
  for (const next of ['https://malo.example', '//malo.example', '__proto__', 'constructor']) { const cb = await get('callback', '', new URLSearchParams({ next, code: 'abcdefgh123' })); assert.deepEqual([cb.status, cb.location], [302, '/#entrar-error-google']); }
  assert.equal((await get('callback', '', new URLSearchParams({ next: 'recovery', error: 'access_denied' }))).location, '/#entrar-error-enlace');
  const g = await get('google', '', undefined, { host: 'x' });
  assert.ok(g.location.startsWith(`${URL_}/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Foddsybet.vercel.app%2Fapi%2Fauth%2Fcallback%3Fnext%3Dgoogle&code_challenge=`));
  assert.match(g.location, /code_challenge_method=s256/);
  assert.equal((await get('nada')).status, 404);
  assert.equal((await auth.handle({ method: 'POST', path: 'me' })).status, 404);
  assert.equal(createAuth({ env: { url: URL_ } }), null, 'sin llaves no hay cuentas');
});

test('auth: sin SITE_URL, un Host inventado no cambia a dónde lleva el enlace del correo', async () => {
  const sin = { env: { ...env, siteUrl: undefined }, hosts: ['oddsybet.vercel.app', 'rama.vercel.app'] };
  const vuelve = async (headers) => new URL((await arma(sin).get('google', '', undefined, headers)).location).searchParams.get('redirect_to');
  assert.equal(await vuelve({ host: 'rama.vercel.app' }), 'https://rama.vercel.app/api/auth/callback?next=google');
  assert.equal(await vuelve({ host: 'localhost:5173' }), 'http://localhost:5173/api/auth/callback?next=google');
  for (const h of [{ host: 'malo.example' }, { host: 'oddsybet.vercel.app', 'x-forwarded-host': 'malo.example' }, { host: 'localhost.malo.example' }, {}]) assert.equal(await vuelve(h), 'https://oddsybet.vercel.app/api/auth/callback?next=google');
});

test('auth: la app de Android vuelve por su propia dirección y, si el celular la abre en el navegador, el código regresa a la app', async () => {
  const { sb, get, post } = arma(), app = { 'user-agent': 'Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile OddsyApp/1' }, chrome = { 'user-agent': 'Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile' }, pc = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0)' };
  const g = await get('google', '', undefined, app), suyas = cookieHeader(jar(g.cookies));
  assert.equal(new URL(g.location).searchParams.get('redirect_to'), 'https://oddsybet.vercel.app/api/auth/callback/app?next=google');
  assert.equal(new URL((await get('google', '', undefined, chrome)).location).searchParams.get('redirect_to'), 'https://oddsybet.vercel.app/api/auth/callback?next=google', 'la web sigue igual');
  // El navegador no tiene el verificador: no gasta el código, lo devuelve a la app.
  const q = sb.google('ana@correo.co', new URL(g.location).searchParams.get('code_challenge')), n = sb.calls.length;
  const ida = await get('callback/app', '', q, chrome);
  assert.deepEqual([ida.status, ida.location, ida.cookies], [302, `/abrir-app.html?next=google&code=${q.get('code')}`, undefined]); assert.equal(sb.calls.length, n);
  assert.equal((await get('callback/app', '', new URLSearchParams({ next: 'https://malo.example', code: '"><script>' }), chrome)).location, '/abrir-app.html?next=google&error=1');
  assert.equal((await get('callback-app', '', new URLSearchParams({ next: 'google', error: 'x' }), app)).location, '/#entrar-error-google', 'el nombre con que llega en Vercel');
  const vuelta = await get('callback/app', suyas, q, app);
  assert.equal(vuelta.location, '/#entrar-listo'); assert.ok(jar(vuelta.cookies)['__Host-oddsy_at']);
  // Con el verificador vencido la app dice que falló, no se manda a sí misma; y un correo abierto en el computador lo explica.
  assert.equal((await get('callback/app', '', q, app)).location, '/#entrar-error-google');
  assert.equal((await get('callback/app', '', new URLSearchParams({ next: 'confirm', code: 'abcdefgh123' }), pc)).location, '/#entrar-confirmado-otro');
  await post('signup', alta(), '', '1.2.3.4', app);
  assert.ok(sb.calls.some((c) => c.startsWith('POST /auth/v1/signup?redirect_to=https%3A%2F%2Foddsybet.vercel.app%2Fapi%2Fauth%2Fcallback%2Fapp%3Fnext%3Dconfirm')));
});

test('auth: entrar con Google sin perfil → completarlo (+18) lo pone en el token; la fecha no se cambia después', async () => {
  const { sb, post, get, google } = arma();
  const cookies = await google('g@gmail.com'), id = sb.usuario('g@gmail.com').id;
  const gate = createGate({ env, fetch: sb.fetch, required: true });
  assert.equal((await gate({ method: 'GET', pathname: '/api/picks', headers: H({ cookie: cookies }) })).body.code, 'perfil');

  sb.users.get(id).user_metadata = { full_name: 'Gabriela Ruiz', role: 'creador' };
  const me = (await get('me', cookies)).body;
  assert.deepEqual([me.completo, me.falta, me.metodos, me.nombre, me.gemas.saldo, me.creador], [false, ['username', 'nombre', 'apodo', 'nacimiento', 'terminos'], ['google'], 'Gabriela Ruiz', 0, false]);
  const datos = { username: 'gabi', nombre: 'Gabi', apodo: 'Gabi', birthdate: '1995-03-03', acceptTerms: true, acceptPrivacy: true, marketing: true };
  assert.equal((await post('profile', { ...datos, birthdate: '2010-01-01' }, cookies)).body.code, 'menor');
  assert.equal(sb.T.oddsy_accounts.length, 0);
  const p = await post('profile', datos, cookies);
  assert.equal(p.status, 200);
  assert.equal(sb.cuenta(id).marketing_opt_in, true);
  assert.equal(sb.T.oddsy_gems.length, 1);
  const c = cookieHeader(jar(p.cookies));
  assert.equal(await gate({ method: 'GET', pathname: '/api/picks', headers: H({ cookie: c }) }), null, 'el token nuevo ya pasa el candado');
  assert.equal((await post('profile', { ...datos, birthdate: '1990-03-03' }, c)).body.campo, 'nacimiento');
  assert.equal((await post('profile', { apodo: 'La Gabi' }, c)).status, 200, 'lo que ya está se puede omitir');
  assert.deepEqual([sb.cuenta(id).apodo, sb.cuenta(id).username, sb.T.oddsy_gems.length, sb.T.oddsy_consents.length], ['La Gabi', 'gabi', 1, 3]);
  assert.equal((await post('delete', {}, c)).status, 400); // sin clave (Google): pide escribir ELIMINAR
});

test('auth: usuario en uso, apartado 48 h sin confirmar, y la carrera la decide la base', async () => {
  const { sb, post, nueva, google } = arma();
  await post('signup', alta());
  const r = await post('signup', alta({ email: 'otra@x.co' }));
  assert.deepEqual([r.status, r.body.code, r.body.campo], [409, 'usuario', 'username']);
  assert.ok(r.body.sugerencias.length && !r.body.sugerencias.includes('ana_77'));
  assert.equal(sb.usuario('otra@x.co'), undefined, 'no se crea nada');
  // El mismo correo sin confirmar puede volver a registrarse: vale la última clave, no la de quien llegó primero.
  assert.equal((await post('signup', alta({ password: 'luna-verde-del-88' }))).status, 200);
  assert.equal(sb.usuario('ana@correo.co').password, 'luna-verde-del-88');
  // Pasado el plazo se suelta; el de una cuenta confirmada, nunca.
  const ana = sb.usuario('ana@correo.co'), vieja = new Date(Date.now() - 49 * 3600_000).toISOString();
  sb.cuenta(ana.id).created_at = vieja;
  await nueva({ email: 'otra@x.co' });
  assert.deepEqual([sb.cuenta(ana.id).username, sb.cuenta(sb.usuario('otra@x.co').id).username], [null, 'ana_77']);
  sb.cuenta(sb.usuario('otra@x.co').id).created_at = vieja;
  assert.equal((await post('signup', alta({ email: 'tres@x.co' }), '', '5.5.5.5')).status, 409);
  // Dos a la vez: uno se lo queda, el otro 409 con ideas.
  const [a, b] = [await google('a@x.co'), await google('b@x.co')];
  const dos = await Promise.all([a, b].map((c) => post('profile', { username: 'unico', nombre: 'Uno', apodo: 'Uno', birthdate: '1990-01-01', acceptTerms: true, acceptPrivacy: true }, c)));
  assert.deepEqual(dos.map((x) => x.status).sort(), [200, 409]);
  assert.equal(sb.T.oddsy_accounts.filter((x) => x.username === 'unico').length, 1);
});

test('auth: registrarse con un correo que ya tiene cuenta no lo delata', async () => {
  const { sb, auth, post, nueva } = arma();
  await nueva();
  const antes = structuredClone(sb.T.oddsy_accounts);
  const r = await post('signup', alta({ username: 'espia', password: 'clave-del-espia-9' }));
  assert.deepEqual(r.body, { ok: true, confirm: true });
  assert.ok(r.cookies.length, 'con la misma cookie que un registro nuevo');
  assert.deepEqual(sb.T.oddsy_accounts, antes);
  assert.equal(sb.usuario('ana@correo.co').password, CLAVE);
  assert.equal(await auth.usuarios.libre('espia'), false, 'el usuario pedido queda apartado, como en un registro nuevo');
  assert.equal(await auth.usuarios.libre('espia', { correo: 'ana@correo.co' }), true);
  assert.ok(!JSON.stringify(sb.T.api_cache).includes('ana@correo.co'), 'sin guardar el correo');
});

test('auth: errores de correo de Supabase, en claro; AUTH_CORREO=off deja solo Google', async () => {
  const { sb, post, get } = arma();
  for (const [code, status, rx] of [['email_address_not_authorized', 400, /entra con Google/], ['email_address_invalid', 400, /esa dirección/], ['over_email_send_rate_limit', 429, /muchos correos/], ['weak_password', 422, /clave/i]]) {
    sb.falla = { '/signup': [status, { error_code: code, msg: 'x' }] };
    const r = await post('signup', alta({ email: `${code}@x.co` }));
    assert.ok(r.status >= 400 && r.status < 500, code);
    assert.match(r.body.error, rx, code);
  }
  assert.deepEqual((await get('config')).body, { google: true, correo: true });
  const off = arma({ correo: false });
  assert.deepEqual((await off.get('config')).body, { google: true, correo: false });
  for (const ruta of ['signup', 'recover', 'resend']) assert.deepEqual([(await off.post(ruta, alta())).status, (await off.post(ruta, alta())).body.code], [403, 'correo']);
});

test('creador: solo el correo confirmado que está en oddsy_creators, y lo pierde al salir de la lista', async () => {
  const { sb, post, get, nueva, google } = arma();
  sb.T.oddsy_creators.push({ email: 'jefe@oddsy.co' });
  const es = async (c) => (await get('me', c)).body.creador;

  // Intentos de colarse: el cuerpo, los metadatos que cada quien edita, correos parecidos y un correo sin confirmar.
  const c = await nueva({ role: 'creador', creador: true, email_confirmed_at: '2026-01-01', app_metadata: { role: 'creador' } }), ana = sb.usuario('ana@correo.co');
  ana.user_metadata = { role: 'creador', creador: true, email: 'jefe@oddsy.co', email_verified: true };
  await post('profile', { role: 'creador', user_id: 'x', apodo: 'Jefa' }, c);
  assert.equal(await es(c), false);
  assert.equal(sb.cuenta(ana.id).role, 'usuario');
  for (const email of ['jefe@oddsy.co ', 'jefe@oddsy.co\u200b', 'jefe+1@oddsy.co', 'jefe@oddsy.com', 'x,jefe@oddsy.co', '*@oddsy.co', '\u{1d423}efe@oddsy.co']) { ana.email = email; ana.app_metadata.oddsy_buzon = email.toLowerCase(); assert.equal(await es(c), false, email); }
  ana.email = 'jefe@oddsy.co'; ana.app_metadata.oddsy_buzon = 'ana@correo.co';
  assert.equal(await es(c), false, 'haber probado otro buzón no sirve');
  ana.app_metadata.oddsy_buzon = 'jefe@oddsy.co'; ana.email_confirmed_at = null; ana.confirmed_at = '2026-01-01'; ana.phone_confirmed_at = '2026-01-01';
  assert.equal(await es(c), false, 'sin email_confirmed_at, nunca');
  ana.email = 'ana@correo.co'; ana.email_confirmed_at = '2026-01-01';

  // Mayúsculas: el mismo correo. Con gemas sin límite.
  const g = await google('Jefe@Oddsy.co');
  assert.equal(await es(g), false, 'sin perfil todavía no');
  const p = await post('profile', { username: 'mandamas', nombre: 'Jefe', apodo: 'Jefe', birthdate: '1990-01-01', acceptTerms: true, acceptPrivacy: true }, g);
  const yo = (await get('me', cookieHeader(jar(p.cookies)))).body;
  assert.deepEqual([yo.creador, yo.gemas.infinitas], [true, true]);
  const jefe = sb.cuenta(sb.usuario('Jefe@Oddsy.co').id);
  assert.equal(jefe.role, 'creador');
  // La base no responde: no se le quita ni se le da a nadie.
  sb.falla = { '/oddsy_creators': [500, {}] };
  assert.equal(await es(sb.entra(sb.usuario('Jefe@Oddsy.co'))), true); assert.equal(await es(c), false);
  sb.falla = {};
  // Sale de la lista: lo pierde al renovar la sesión, sin esperar a que pida /me.
  sb.T.oddsy_creators.length = 0;
  await post('refresh', {}, sb.entra(sb.usuario('Jefe@Oddsy.co')));
  assert.equal(jefe.role, 'usuario');
});

test('creador: que el dueño toque «confirmar» en un registro ajeno no le da nada a quien se registró', async () => {
  const { sb, post, get, google } = arma();
  sb.T.oddsy_creators.push({ email: 'jefe@oddsy.co' });
  await post('signup', alta({ email: 'jefe@oddsy.co', username: 'intruso' }));
  assert.equal((await get('callback', '', sb.abre(sb.correos[0]))).location, '/#entrar-confirmado-otro'); // lo abre el dueño, en su navegador
  const malo = await post('login', { email: 'jefe@oddsy.co', password: CLAVE });
  assert.deepEqual([malo.status, malo.body.creador, malo.body.confirmado], [200, false, true]);
  // El dueño entra con Google: es el creador, y la clave del intruso deja de servir.
  const suya = await google('jefe@oddsy.co');
  assert.equal((await get('me', suya)).body.creador, true);
  assert.equal((await post('login', { email: 'jefe@oddsy.co', password: CLAVE })).status, 400);
  assert.ok(sb.calls.includes('POST /auth/v1/logout?scope=others'));
  // Y la sesión con la que acaba de entrar sigue viva: se puede renovar.
  assert.equal((await post('refresh', {}, suya)).status, 200, 'cambiar la clave no lo saca de su propia sesión');
  // Si Supabase no deja cambiarla con su token, se cambia desde el admin (cierra todo) y vuelve solo a Google, una vez.
  const ze = sb.crea({ email: 'ze@x.co', password: CLAVE, email_confirmed_at: '2026-01-01', app_metadata: { providers: ['email'], oddsy: { createdHere: true } } });
  sb.falla = { '/auth/v1/user': [422, { error_code: 'reauthentication_needed' }] };
  const vuelta = async () => { const g = await get('google'), reto = new URL(g.location).searchParams.get('code_challenge'); return get('callback', cookieHeader(jar(g.cookies)), sb.google('ze@x.co', reto)); };
  const uno = await vuelta();
  assert.deepEqual([uno.location, jar(uno.cookies)[ACCESS_COOKIE], ze.password !== CLAVE], ['/api/auth/google', undefined, true]);
  sb.falla = {};
  const dos = await vuelta();
  assert.equal(dos.location, '/#entrar-listo');
  assert.ok(jar(dos.cookies)[ACCESS_COOKIE]);

  // Lo mismo en una cuenta cualquiera: la clave que puso otro en el correo de Luz se acaba cuando Luz entra con Google.
  await post('signup', alta({ email: 'luz@x.co', username: 'intruso3' }));
  await get('callback', '', sb.abre(sb.correos.at(-1)));
  assert.equal((await post('login', { email: 'luz@x.co', password: CLAVE })).status, 200);
  await google('luz@x.co');
  assert.equal((await post('login', { email: 'luz@x.co', password: CLAVE })).status, 400);
  // Si la identidad es de la otra aplicación del proyecto, su clave no se toca.
  sb.crea({ email: 'otra@x.co', password: 'otra-app-clave-1', email_confirmed_at: '2025-01-01', created_at: '2025-01-01T00:00:00Z', app_metadata: { providers: ['email'], otra: 1 } });
  await google('otra@x.co');
  assert.equal((await post('login', { email: 'otra@x.co', password: 'otra-app-clave-1' })).status, 200);

  // Si nunca se confirmó, además se va el perfil que puso el otro. Al dueño le toca llenar el suyo.
  await post('signup', alta({ email: 'eva@x.co', username: 'intruso2' }));
  const eva = (await get('me', await google('eva@x.co'))).body;
  assert.deepEqual([eva.completo, eva.username, eva.metodos], [false, null, ['google']]);

  // Con correo y clave sí es creador quien abre el enlace en el navegador donde lo pidió.
  sb.T.oddsy_creators.push({ email: 'ana@correo.co' });
  const r = await post('signup', alta({ username: 'la_ana' }), '', '6.6.6.6');
  const cb = await get('callback', cookieHeader(jar(r.cookies)), sb.abre(sb.correos.at(-1)));
  assert.equal((await get('me', cookieHeader(jar(cb.cookies)))).body.creador, true);
});

test('auth: con un proyecto compartido, eliminar una cuenta que no nació en Oddsy borra solo lo de Oddsy', async () => {
  const { sb, post } = arma();
  const u = sb.crea({ email: 'v@x.co', password: 'otra-app-clave-1', email_confirmed_at: '2025-01-01', created_at: '2025-01-01T00:00:00Z', app_metadata: { providers: ['email'], otra: 1, oddsy: { v: TERMS_VERSION, adult: true, createdHere: false } } });
  sb.T.oddsy_accounts.push({ user_id: u.id, birthdate: '1990-01-01', avatar_path: 'f.png' }); sb.archivos.add('f.png');
  sb.T.oddsy_gems.push({ user_id: u.id, delta: 5 }); sb.T.oddsy_messages.push({ user_id: u.id, body: 'x' });
  const r = await post('delete', { password: 'otra-app-clave-1' }, sb.entra(u));
  assert.equal(r.status, 200);
  assert.ok(sb.users.has(u.id), 'la identidad de la otra aplicación sigue');
  assert.deepEqual([sb.T.oddsy_accounts.length, sb.T.oddsy_gems.length, sb.T.oddsy_messages.length, sb.archivos.size], [0, 0, 0, 0]);
  assert.deepEqual([u.app_metadata.oddsy, u.app_metadata.oddsy_buzon, u.app_metadata.otra], [null, null, 1]);
  // Tampoco se le cambia la clave si alguien intenta registrarse con su correo.
  assert.equal(u.password, 'otra-app-clave-1');
});

test('sesión de la versión clásica: lo de cuentas se abre en la nueva', async () => {
  const { enLaNueva } = await import('../public/session.js');
  for (const [de, a] of [['#/entrar', '/#entrar'], ['#/registro', '/#entrar-crear'], ['#/recuperar', '/#entrar-olvide'], ['#/cuenta', '/#cuenta'], ['#/cuenta?aviso=confirmado', '/#cuenta'], ['#/cuenta/perfil', '/#entrar-datos'], ['#/cuenta/nueva-clave', '/#entrar-nueva'], ['#/cuenta/eliminar', '/#cuenta'], ['#/nba/picks', null], ['#/entrarx', null], ['', null]]) assert.equal(enLaNueva(de), a, de);
});

// ---------- servidor ----------
test('servidor: app pone las cabeceras de seguridad y cierra el API sin sesión; vercel.json repite las mismas', async () => {
  const saved = { ...process.env };
  process.env.SUPABASE_URL = URL_; process.env.SUPABASE_ANON_KEY = 'anon'; process.env.SUPABASE_JWT_SECRET = SECRET; process.env.REQUIRE_LOGIN = '1';
  try {
    const { app } = await import(`../server.mjs?gate=${Date.now()}`);
    const call = async (url, headers = {}) => {
      let status, head;
      await app({ url, method: 'GET', headers }, { writeHead(s, h) { status = s; head = h; return this; }, end() {} });
      return { status, head };
    };
    const page = await call('/');
    assert.equal(page.status, 200);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(page.head[k], v, k);
    assert.equal((await call('/legal/privacidad.html')).status, 200);
    const api = await call('/api/games?league=nba');
    assert.equal(api.status, 401);
    assert.equal(api.head['cache-control'], 'no-store');
    assert.equal(api.head['content-security-policy'], SECURITY_HEADERS['content-security-policy']);
  } finally {
    process.env = saved;
  }
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const all = vercel.headers.find((x) => x.source === '/(.*)');
  assert.deepEqual(Object.fromEntries(all.headers.map((x) => [x.key.toLowerCase(), x.value])), SECURITY_HEADERS);
  assert.match(SECURITY_HEADERS['content-security-policy'], /script-src 'self'(;|$)/);
  assert.match(SECURITY_HEADERS['content-security-policy'], /frame-ancestors 'none'/);
  const ad = vercel.headers.find((x) => x.source === AD_PAGE); // la página del anuncio: la única con otra CSP, igual en los dos lados
  assert.deepEqual({ ...SECURITY_HEADERS, ...Object.fromEntries(ad.headers.map((x) => [x.key.toLowerCase(), x.value])) }, headersFor(AD_PAGE));
  assert.ok(vercel.headers.indexOf(ad) > vercel.headers.indexOf(all), 'va después de la general, para ganarle');
  for (const p of ['/', '/anuncio.html/', '/clasica.html', '/api/cuenta/anuncio']) assert.equal(headersFor(p), SECURITY_HEADERS, p);
  assert.doesNotMatch(AD_CSP, /unsafe-eval|\*/); assert.match(AD_CSP, /frame-ancestors 'none'/);
  const mw = readFileSync(new URL('../lib/vercel-middleware.mjs', import.meta.url), 'utf8'); // se activa con el candado
  assert.match(mw, /matcher: '\/api\/:path\*'/);
});

test('páginas legales: existen, sin scripts y enlazadas desde la app y el registro', () => {
  const html = readFileSync(new URL('../public/clasica.html', import.meta.url), 'utf8');
  const view = readFileSync(new URL('../public/views/cuenta.js', import.meta.url), 'utf8');
  for (const f of ['terminos', 'privacidad', 'juego-responsable', 'cookies']) {
    const page = readFileSync(new URL(`../public/legal/${f}.html`, import.meta.url), 'utf8');
    assert.doesNotMatch(page, /<script/i, f);
    assert.match(html, new RegExp(`/legal/${f}\\.html`), f);
    assert.match(view, new RegExp(`/legal/${f}\\.html`), f);
  }
  const priv = readFileSync(new URL('../public/legal/privacidad.html', import.meta.url), 'utf8');
  assert.match(priv, /Ley 1581 de 2012/);
  assert.match(priv, new RegExp(`Versión ${PRIVACY_VERSION}`));
});

test('authEnv: sin la clave pública usa la del servidor, y con un proyecto aparte no mezcla las de los dos', () => {
  const base = { SUPABASE_URL: 'https://a.co/', SUPABASE_SERVICE_ROLE_KEY: 'srv' };
  assert.deepEqual([authEnv(base).anonKey, authEnv(base).url], ['srv', 'https://a.co']);
  assert.equal(authEnv({ ...base, SUPABASE_ANON_KEY: 'pub' }).anonKey, 'pub');
  assert.equal(authEnv({ ...base, SUPABASE_ANON_KEY: 'pub', AUTH_SUPABASE_URL: 'https://b.co' }).anonKey, undefined);
});

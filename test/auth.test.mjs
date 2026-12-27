// Cuentas y seguridad sin red: validaciones, firma del access token (HS256 y ES256 por JWKS), el candado del API, el
// flujo de lib/auth.mjs contra un Supabase simulado y las cabeceras de seguridad.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cleanEmail, passwordProblem, checkBirthdate, createAuth, cookie, TERMS_VERSION } from '../lib/auth.mjs';
import { createVerifier, decode, parseCookies, isPublicApi, ACCESS_COOKIE, REFRESH_COOKIE } from '../lib/jwt.mjs';
import { createGate, sameOrigin, SECURITY_HEADERS, loginRequired } from '../lib/gate.mjs';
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
test('auth: correo, contraseña y fecha de nacimiento (+18 en hora de Colombia)', () => {
  assert.equal(cleanEmail('  Ana@Correo.COM '), 'ana@correo.com');
  for (const bad of ['', 'ana', 'ana@', '@x.co', 'a b@x.co', 'ana@x', `${'a'.repeat(250)}@x.co`, '<a>@x.co']) assert.equal(cleanEmail(bad), null, bad);
  assert.equal(passwordProblem('corta1'), 'La contraseña debe tener al menos 10 caracteres.');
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
  for (const p of ['/api/auth/me', '/api/picklog/tick', '/api/betano/ingest', '/api/track/tick']) assert.ok(isPublicApi(p), p);
  for (const p of ['/api/games', '/api/track/bets', '/api/chat', '/api/photo', '/api/authx']) assert.ok(!isPublicApi(p), p);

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
function fakeSupabase() {
  const users = new Map(), accounts = new Map(), consents = [], hits = new Map(), calls = [];
  let n = 0;
  const tokFor = (u) => hs256(claims({ sub: u.id, app_metadata: u.app_metadata }));
  const session = (u) => ({ access_token: tokFor(u), refresh_token: `rt-${u.id}-${++n}`, expires_in: 3600, user: u });
  const refresh = new Map();
  const json = (b, status = 200) => new Response(b === undefined ? null : JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const fetch = async (input, init = {}) => {
    const u = new URL(input);
    const body = init.body ? JSON.parse(init.body) : null;
    const auth = init.headers?.authorization ?? '';
    calls.push(`${init.method ?? 'GET'} ${u.pathname}${u.search}`);
    const p = u.pathname;
    if (p === '/auth/v1/signup') {
      const exists = [...users.values()].find((x) => x.email === body.email);
      if (exists) return json({ id: 'aaaaaaaa-0000-4000-8000-000000000000', email: body.email, identities: [] }); // usuario de mentira
      const user = { id: `${String(++n).padStart(8, '0')}-2222-4333-8444-555555555555`, email: body.email, password: body.password, created_at: new Date().toISOString(), app_metadata: { provider: 'email', providers: ['email'] }, identities: [{}], confirmed: false, challenge: body.code_challenge };
      users.set(user.id, user);
      return json(user);
    }
    if (p === '/auth/v1/token') {
      const grant = u.searchParams.get('grant_type');
      if (grant === 'password') {
        const user = [...users.values()].find((x) => x.email === body.email && x.password === body.password);
        if (!user) return json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
        if (!user.confirmed) return json({ error_code: 'email_not_confirmed' }, 400);
        const s = session(user); refresh.set(s.refresh_token, user.id); return json(s);
      }
      if (grant === 'refresh_token') {
        const id = refresh.get(body.refresh_token);
        if (!id) return json({ error_code: 'refresh_token_not_found' }, 400);
        refresh.delete(body.refresh_token);
        const s = session(users.get(id)); refresh.set(s.refresh_token, id); return json(s);
      }
      if (grant === 'pkce') {
        const user = [...users.values()].find((x) => x.code === body.auth_code);
        const { createHash } = await import('node:crypto');
        if (!user || createHash('sha256').update(body.code_verifier).digest('base64url') !== user.challenge) return json({ error_code: 'flow_state_not_found' }, 400);
        user.confirmed = true;
        const s = session(user); refresh.set(s.refresh_token, user.id); return json(s);
      }
    }
    if (p === '/auth/v1/user') {
      const tok = auth.replace('Bearer ', '');
      const payload = decode(tok)?.payload;
      const user = payload && users.get(payload.sub);
      if (!user) return json({}, 401);
      if (init.method === 'PUT') { user.password = body.password; return json(user); }
      return json(user);
    }
    if (p === '/auth/v1/logout') return json(undefined, 204);
    if (p === '/auth/v1/recover' || p === '/auth/v1/resend') return json({});
    if (p.startsWith('/auth/v1/admin/users/')) {
      assert.equal(auth, 'Bearer service', 'solo con la service role key');
      const id = p.split('/').pop();
      if (init.method === 'DELETE') { users.delete(id); accounts.delete(id); return json({}); }
      const user = users.get(id);
      if (!user) return json({}, 404);
      user.app_metadata = { ...user.app_metadata, ...body.app_metadata };
      return json(user);
    }
    if (p === '/rest/v1/rpc/oddsy_auth_bump') {
      let ok = true;
      body.p_keys.forEach((k, i) => { const c = (hits.get(k) ?? 0) + 1; hits.set(k, c); if (c > body.p_limits[i]) ok = false; });
      return json(ok);
    }
    if (p === '/rest/v1/oddsy_accounts') {
      assert.equal(auth, 'Bearer service');
      if ((init.method ?? 'GET') === 'GET') { const id = u.searchParams.get('user_id').slice(3); return json(accounts.has(id) ? [accounts.get(id)] : []); }
      if (init.method === 'POST') { assert.match(init.headers.prefer, /merge-duplicates/); if (!users.has(body.user_id)) return json({ code: '23503' }, 409); accounts.set(body.user_id, { ...accounts.get(body.user_id), ...body, created_at: 'hoy' }); return json(undefined, 201); }
      if (init.method === 'PATCH') { const id = u.searchParams.get('user_id').slice(3); Object.assign(accounts.get(id), body); return json(undefined, 204); }
      if (init.method === 'DELETE') { accounts.delete(u.searchParams.get('user_id').slice(3)); return json(undefined, 204); }
    }
    if (p === '/rest/v1/oddsy_consents') {
      if (init.method === 'POST') { consents.push(...[].concat(body)); return json(undefined, 201); }
      if (init.method === 'DELETE') return json(undefined, 204);
      return json(consents.filter((c) => c.user_id === u.searchParams.get('user_id').slice(3)));
    }
    return json({ error: `ruta simulada desconocida ${p}` }, 404);
  };
  return { fetch, users, accounts, consents, calls };
}

const env = { url: URL_, anonKey: 'anon', serviceKey: 'service', jwtSecret: SECRET, siteUrl: 'https://oddsybet.vercel.app' };
const jar = (cookies = []) => Object.fromEntries(cookies.map((c) => c.split(';')[0].split('=')).filter(([, v]) => v).map(([k, v]) => [k, decodeURIComponent(v)]));
const cookieHeader = (j) => Object.entries(j).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');

test('auth: registro → confirmación (PKCE) → sesión → perfil en el token → exportar → eliminar', async () => {
  const sb = fakeSupabase();
  const auth = createAuth({ env, fetch: sb.fetch, hashSalt: 'sal' });
  const base = { email: 'ana@correo.co', password: 'tigre-azul-del-77', birthdate: '1990-05-01', acceptTerms: true, acceptPrivacy: true };

  assert.equal((await auth.handle({ method: 'POST', path: 'signup', body: { ...base, birthdate: '2015-01-01' } })).body.code, 'menor');
  assert.equal((await auth.handle({ method: 'POST', path: 'signup', body: { ...base, acceptPrivacy: false } })).status, 400);
  assert.equal((await auth.handle({ method: 'POST', path: 'signup', body: { ...base, password: 'corta' } })).status, 400);
  assert.ok(!sb.calls.some((c) => c.includes('/signup')), 'lo inválido no llega a Supabase');

  const r = await auth.handle({ method: 'POST', path: 'signup', body: base, ip: '1.2.3.4', headers: { 'user-agent': 'test' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, confirm: true });
  assert.ok(sb.calls.some((c) => c.startsWith('POST /auth/v1/signup?redirect_to=https%3A%2F%2Foddsybet.vercel.app%2Fapi%2Fauth%2Fcallback%3Fnext%3Dconfirm')));
  const user = [...sb.users.values()][0];
  assert.equal(sb.accounts.get(user.id).birthdate, '1990-05-01');
  assert.equal(user.app_metadata.oddsy.v, TERMS_VERSION);
  assert.equal(user.app_metadata.oddsy.createdHere, true);
  assert.deepEqual(sb.consents.map((c) => [c.kind, c.granted]), [['terms', true], ['privacy', true], ['marketing', false]]);
  assert.ok(sb.consents.every((c) => c.ip_hash && c.ip_hash !== '1.2.3.4'), 'la IP no se guarda');

  // Mismo correo otra vez: misma respuesta, nada guardado (no se revela que existe).
  const again = await auth.handle({ method: 'POST', path: 'signup', body: base, ip: '1.2.3.5' });
  assert.deepEqual(again.body, { ok: true, confirm: true });
  assert.equal(sb.accounts.size, 1);

  // Sin confirmar no entra.
  assert.equal((await auth.handle({ method: 'POST', path: 'login', body: { email: base.email, password: base.password } })).body.code, 'confirmar');

  // El enlace del correo vuelve con ?code=; el verificador está en la cookie del registro.
  user.code = 'codigo-del-correo-123';
  let j = jar(r.cookies);
  const cb = await auth.handle({ method: 'GET', path: 'callback', query: new URLSearchParams({ next: 'confirm', code: user.code }), headers: { cookie: cookieHeader(j) } });
  assert.equal(cb.status, 302);
  assert.equal(cb.location, '/#/cuenta?aviso=confirmado');
  j = { ...j, ...jar(cb.cookies) };
  assert.ok(j[ACCESS_COOKIE] && j[REFRESH_COOKIE]);
  assert.ok(cb.cookies.every((c) => /HttpOnly/.test(c) && /Secure/.test(c) && /SameSite=Lax/.test(c)));

  const me = await auth.handle({ method: 'GET', path: 'me', headers: { cookie: cookieHeader(j) } });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, base.email);
  assert.equal(me.body.needsProfile, false);
  assert.ok(!JSON.stringify(me.body).includes('access_token') && !JSON.stringify(me.body).includes(j[REFRESH_COOKIE]), 'el navegador nunca ve los tokens');

  const ex = await auth.handle({ method: 'GET', path: 'export', headers: { cookie: cookieHeader(j) } });
  assert.equal(ex.download, 'oddsy-mis-datos.json');
  assert.equal(ex.body.perfil.fechaNacimiento, '1990-05-01');

  assert.equal((await auth.handle({ method: 'POST', path: 'delete', body: { password: 'mala' }, headers: { cookie: cookieHeader(j) } })).status, 400);
  const del = await auth.handle({ method: 'POST', path: 'delete', body: { password: base.password }, headers: { cookie: cookieHeader(j) } });
  assert.equal(del.status, 200);
  assert.equal(sb.users.size, 0);
  assert.ok(del.cookies.every((c) => /Max-Age=0/.test(c)));
});

test('auth: entrar, renovar con el refresh token, sesión vencida, límite de intentos y callback sin redirección abierta', async () => {
  const sb = fakeSupabase();
  const auth = createAuth({ env, fetch: sb.fetch, hashSalt: 'sal' });
  await auth.handle({ method: 'POST', path: 'signup', body: { email: 'leo@x.co', password: 'tigre-azul-del-77', birthdate: '1980-01-01', acceptTerms: true, acceptPrivacy: true } });
  [...sb.users.values()][0].confirmed = true;

  const bad = await auth.handle({ method: 'POST', path: 'login', body: { email: 'leo@x.co', password: 'mala' }, ip: '9.9.9.9' });
  assert.equal(bad.body.error, 'Correo o contraseña incorrectos.');
  const nobody = await auth.handle({ method: 'POST', path: 'login', body: { email: 'nadie@x.co', password: 'mala' }, ip: '9.9.9.9' });
  assert.equal(nobody.body.error, bad.body.error, 'el mismo mensaje exista o no el correo');

  const ok = await auth.handle({ method: 'POST', path: 'login', body: { email: 'LEO@x.co', password: 'tigre-azul-del-77' }, ip: '9.9.9.9' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.needsProfile, false);
  const j = jar(ok.cookies);

  // Sin access token (venció y el navegador lo borró): /me renueva con el refresh token y entrega cookies nuevas.
  const me = await auth.handle({ method: 'GET', path: 'me', headers: { cookie: `${REFRESH_COOKIE}=${j[REFRESH_COOKIE]}` } });
  assert.equal(me.status, 200);
  assert.ok(jar(me.cookies)[ACCESS_COOKIE]);
  // El refresh token viejo ya rotó: otra vez con él → 401 y se borran las cookies.
  const stale = await auth.handle({ method: 'GET', path: 'me', headers: { cookie: `${REFRESH_COOKIE}=${j[REFRESH_COOKIE]}` } });
  assert.equal(stale.status, 401);
  assert.ok(stale.cookies.every((c) => /Max-Age=0/.test(c)));
  assert.equal((await auth.handle({ method: 'GET', path: 'me' })).status, 401);

  // 8 intentos por correo cada 15 min (ya van 2 a leo@x.co con el login bueno).
  let last;
  for (let i = 0; i < 8; i++) last = await auth.handle({ method: 'POST', path: 'login', body: { email: 'leo@x.co', password: 'mala' }, ip: `10.0.0.${i}` });
  assert.equal(last.status, 429);

  // ?next= ajeno no redirige afuera; sin verificador, a entrar.
  const cb = await auth.handle({ method: 'GET', path: 'callback', query: new URLSearchParams({ next: 'https://malo.example', code: 'abcdefgh123' }) });
  assert.equal(cb.status, 302);
  assert.match(cb.location, /^\/#\/entrar/);
  const g = await auth.handle({ method: 'GET', path: 'google', headers: { host: 'x' } });
  assert.equal(g.status, 302);
  assert.ok(g.location.startsWith(`${URL_}/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Foddsybet.vercel.app%2Fapi%2Fauth%2Fcallback%3Fnext%3Dgoogle&code_challenge=`));
  assert.match(g.location, /code_challenge_method=s256/);

  assert.equal((await auth.handle({ method: 'GET', path: 'nada' })).status, 404);
  assert.equal(createAuth({ env: { url: URL_ } }), null, 'sin llaves no hay cuentas');
});

test('auth: entrar con Google sin perfil → completarlo (+18) lo pone en el token; la fecha no se cambia después', async () => {
  const sb = fakeSupabase();
  const auth = createAuth({ env, fetch: sb.fetch, hashSalt: 'sal' });
  // Usuario de Google sin cuenta de Oddsy (como llega del callback).
  const id = '99999999-2222-4333-8444-555555555555';
  sb.users.set(id, { id, email: 'g@gmail.com', created_at: new Date().toISOString(), app_metadata: { provider: 'google', providers: ['google'] }, confirmed: true });
  const s = { access_token: hs256(claims({ sub: id, app_metadata: sb.users.get(id).app_metadata })), refresh_token: 'rt-g' };
  const cookies = `${ACCESS_COOKIE}=${s.access_token}; ${REFRESH_COOKIE}=rt-g`;
  const gate = createGate({ env, fetch: sb.fetch, required: true });
  assert.equal((await gate({ method: 'GET', pathname: '/api/picks', headers: H({ cookie: cookies }) })).body.code, 'perfil');

  const me = await auth.handle({ method: 'GET', path: 'me', headers: { cookie: cookies } });
  assert.equal(me.body.needsProfile, true);
  assert.equal((await auth.handle({ method: 'POST', path: 'profile', body: { birthdate: '2010-01-01', acceptTerms: true, acceptPrivacy: true }, headers: { cookie: cookies } })).body.code, 'menor');
  assert.equal(sb.accounts.size, 0);
  const p = await auth.handle({ method: 'POST', path: 'profile', body: { birthdate: '1995-03-03', acceptTerms: true, acceptPrivacy: true, marketing: true }, headers: { cookie: cookies } });
  assert.equal(p.status, 200);
  assert.equal(sb.accounts.get(id).marketing_opt_in, true);
  assert.equal(sb.users.get(id).app_metadata.oddsy.v, TERMS_VERSION);
  assert.equal((await auth.handle({ method: 'POST', path: 'profile', body: { birthdate: '1990-03-03', acceptTerms: true, acceptPrivacy: true }, headers: { cookie: cookies } })).status, 400);

  // Eliminar sin contraseña (Google): pide escribir ELIMINAR.
  assert.equal((await auth.handle({ method: 'POST', path: 'delete', body: {}, headers: { cookie: cookies } })).status, 400);
});

test('auth: con un proyecto compartido, eliminar una cuenta que no nació en Oddsy borra solo lo de Oddsy', async () => {
  const sb = fakeSupabase();
  const auth = createAuth({ env, fetch: sb.fetch, hashSalt: 'sal' });
  const id = '77777777-2222-4333-8444-555555555555';
  sb.users.set(id, { id, email: 'v@x.co', password: 'otra-app-clave-1', confirmed: true, created_at: '2025-01-01T00:00:00Z', app_metadata: { providers: ['email'], oddsy: { v: TERMS_VERSION, adult: true, createdHere: false } } });
  sb.accounts.set(id, { user_id: id, birthdate: '1990-01-01' });
  const cookies = `${ACCESS_COOKIE}=${hs256(claims({ sub: id }))}`;
  const r = await auth.handle({ method: 'POST', path: 'delete', body: { password: 'otra-app-clave-1' }, headers: { cookie: cookies } });
  assert.equal(r.status, 200);
  assert.ok(sb.users.has(id), 'la identidad de la otra aplicación sigue');
  assert.equal(sb.accounts.size, 0);
  assert.equal(sb.users.get(id).app_metadata.oddsy, null);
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
  const mw = readFileSync(new URL('../lib/vercel-middleware.mjs', import.meta.url), 'utf8'); // se activa con el candado
  assert.match(mw, /matcher: '\/api\/:path\*'/);
});

test('páginas legales: existen, sin scripts y enlazadas desde la app y el registro', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const view = readFileSync(new URL('../public/views/cuenta.js', import.meta.url), 'utf8');
  for (const f of ['terminos', 'privacidad', 'juego-responsable', 'cookies']) {
    const page = readFileSync(new URL(`../public/legal/${f}.html`, import.meta.url), 'utf8');
    assert.doesNotMatch(page, /<script/i, f);
    assert.match(html, new RegExp(`/legal/${f}\\.html`), f);
    assert.match(view, new RegExp(`/legal/${f}\\.html`), f);
  }
  const priv = readFileSync(new URL('../public/legal/privacidad.html', import.meta.url), 'utf8');
  assert.match(priv, /Ley 1581 de 2012/);
  assert.match(priv, new RegExp(`Versión ${TERMS_VERSION}`));
});

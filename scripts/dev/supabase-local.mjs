// Supabase de mentira para correr Oddsy completo en este equipo: PostgREST, GoTrue y Storage en un solo servidor HTTP de
// 127.0.0.1 sobre el Postgres en Docker de db-local.mjs. Solo emula lo que Oddsy usa; lo que no, responde con un error
// que lo dice (PGRST100, no_emulado) en vez de ignorarlo. Nunca se usa en producción.
//   node scripts/dev/supabase-local.mjs [--supa 54321] [--db oddsy]     (o completo, con la app: scripts/dev/arranca.mjs)
// Los usuarios quedan en auth.users; las sesiones, los códigos, los correos y los archivos, en memoria: se pierden al cerrar.
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CONTAINER } from './db-local.mjs';

export const CLAVES = { anon: 'local-anon', servicio: 'local-service', jwt: 'secreto-local-de-pruebas-de-oddsy-2026' };
export const opcion = (n, def) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : def; };

const VIDA_S = 3600, CODIGO_MS = 5 * 60_000, REUSO_MS = 10_000, TOPE_FILAS = 1000; // los valores por defecto de Supabase
const LOCAL = /^http:\/\/(([a-z0-9-]+\.)?localhost|127\.0\.0\.1)(:\d+)?\//;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const falla = (status, body, headers) => Object.assign(new Error(body.message ?? body.msg), { status, body, headers });
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- SQL: un solo psql abierto, una consulta a la vez ----------
const lit = (v) => {
  const s = String(v);
  if (s.includes('\0')) throw falla(400, { code: '22P05', message: 'unsupported Unicode escape sequence' });
  return `'${s.replaceAll("'", "''")}'`;
};
const id = (s) => {
  if (!/^[a-z_0-9]+$/.test(s ?? '')) throw falla(400, { code: 'PGRST100', message: `Identificador no admitido por el emulador: ${s}` });
  return `"${s}"`;
};

function abrirPsql(db) {
  const marca = `marca_${randomBytes(12).toString('hex')}`, fin = `${marca}_fin\n`, cola = [];
  let p = null, buf = '', turno = null, cerrado = false;
  function abrir() {
    const yo = spawn('docker', ['exec', '-i', '-e', 'PGCLIENTENCODING=UTF8', CONTAINER, 'psql', '-U', 'postgres', '-XAtq', '-d', db], { windowsHide: true });
    let err = '';
    yo.stdin.on('error', () => {}); // si psql murió, lo cuenta 'close'
    yo.on('error', (e) => { err = e.message; });
    yo.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-500); });
    yo.stdout.setEncoding('utf8').on('data', (d) => {
      const desde = Math.max(0, buf.length - fin.length);
      buf += d;
      const b = buf.indexOf(fin, desde);
      if (b < 0 || !turno) return;
      const a = buf.indexOf(marca), [estado, ...msg] = buf.slice(a + marca.length + 1, b).split('\n');
      const [falloSql, falloCommit, code] = estado.split(' '), salida = buf.slice(0, a).replace(/\n$/, ''), { resolve, reject } = turno;
      buf = ''; turno = null;
      if (falloSql === 'true' || falloCommit === 'true') reject(Object.assign(new Error(msg.join('\n').trim()), { code })); else resolve(salida);
      sigue();
    });
    yo.on('close', () => { // la base se rehízo o Docker se apagó: la próxima consulta abre otro
      if (p !== yo) return;
      p = null; buf = '';
      turno?.reject(Object.assign(new Error(err.trim() || 'psql se cerró'), { code: '08006' })); turno = null;
      sigue();
    });
    yo.stdin.write(`set timezone = 'UTC'; set statement_timeout = '8s';\n`);
    return yo;
  }
  function sigue() {
    if (turno || !cola.length) return;
    turno = cola.shift();
    if (cerrado) { turno.reject(new Error('Emulador cerrado')); turno = null; return sigue(); }
    p ??= abrir();
    // El error de la consulta se guarda antes del commit; la respuesta sale después, cuando ya se ve desde otra conexión.
    p.stdin.write(`begin;\n${turno.antes}${turno.sql};\n\\set e :ERROR\ncommit;\n\\echo ${marca} :e :ERROR :LAST_ERROR_SQLSTATE\n\\echo :LAST_ERROR_MESSAGE\n\\echo ${marca}_fin\n`);
  }
  const sql = (texto, antes = '') => new Promise((resolve, reject) => { cola.push({ sql: texto, antes, resolve, reject }); sigue(); });
  return { sql, json: async (t) => JSON.parse((await sql(t)) || 'null'), cerrar() { cerrado = true; p?.stdin.end(); } };
}

// ---------- PostgREST: de la URL a SQL ----------
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike', match: '~', cs: '@>', cd: '<@' };
const ES = { null: 'null', not_null: 'not null', true: 'true', false: 'false', unknown: 'unknown' };
const RESERVADOS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
const mal = (que) => falla(400, { code: 'PGRST100', message: `No emulado o mal escrito: ${que}` });

// Parte por comas, sin entrar en paréntesis ni comillas.
function trozos(s) {
  const out = [''];
  let n = 0, q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q && c === '\\') { out[out.length - 1] += c + (s[++i] ?? ''); continue; }
    if (c === '"') q = !q; else if (!q && c === '(') n++; else if (!q && c === ')') n--;
    if (c === ',' && !n && !q) out.push(''); else out[out.length - 1] += c;
  }
  return out.length === 1 && !out[0] ? [] : out;
}
const sinComillas = (s) => (/^".*"$/s.test(s) ? s.slice(1, -1).replace(/\\(.)/gs, '$1') : s);
// col, o col->a->>b en un jsonb.
function columna(s, t) {
  const [c, ...ruta] = s.split(/(->>?)/);
  return `${t}.${id(c)}${ruta.map((x, i) => (i % 2 ? (/^\d+$/.test(x) ? x : lit(x)) : x)).join('')}`;
}
function condicion(col, e, t, enGrupo = false) {
  if (e.startsWith('not.')) return `not (${condicion(col, e.slice(4), t, enGrupo)})`;
  const i = e.indexOf('.'), op = e.slice(0, i), v = e.slice(i + 1), c = columna(col, t);
  if (op === 'in' && /^\(.*\)$/s.test(v)) { const l = trozos(v.slice(1, -1)).map((x) => lit(sinComillas(x))); return l.length ? `${c} in (${l})` : 'false'; }
  if (op === 'is' && Object.hasOwn(ES, v)) return `${c} is ${ES[v]}`;
  if (!Object.hasOwn(OPS, op)) throw mal(`${col}=${e}`);
  return `${c} ${OPS[op]} ${lit(op.endsWith('like') ? v.replaceAll('*', '%') : enGrupo ? sinComillas(v) : v)}`;
}
// or=(a.eq.1,and(b.gt.2,c.is.null))
function grupo(y, v, t) {
  if (!/^\(.+\)$/s.test(v)) throw mal(`${y}=${v}`);
  return `(${trozos(v.slice(1, -1)).map((x) => {
    const g = x.match(/^(not\.)?(and|or)(\(.*\))$/s), i = x.indexOf('.');
    return g ? `${g[1] ? 'not ' : ''}${grupo(g[2], g[3], t)}` : condicion(x.slice(0, i), x.slice(i + 1), t, true);
  }).join(` ${y} `)})`;
}
function donde(q, t, saltar = new Set()) {
  const cs = [...q].filter(([k]) => !RESERVADOS.has(k) && !saltar.has(k)).map(([k, v]) => {
    const g = k.match(/^(not\.)?(and|or)$/);
    return g ? `${g[1] ? 'not ' : ''}${grupo(g[2], v, t)}` : condicion(k, v, t);
  });
  return cs.length ? ` where ${cs.join(' and ')}` : '';
}
const orden = (q, t) => (q.get('order') ? ` order by ${trozos(q.get('order')).map((o) => {
  const [, c, d, n] = o.match(/^([^.]+)(?:\.(asc|desc))?(?:\.nulls(first|last))?$/) ?? [];
  if (!c) throw mal(`order=${o}`);
  return `${columna(c, t)} ${d ?? 'asc'}${n ? ` nulls ${n}` : ''}`;
}).join(', ')}` : '');
const entero = (q, k) => { const v = q.get(k); if (v !== null && !/^\d+$/.test(v)) throw mal(`${k}=${v}`); return v === null ? null : Number(v); };
const paginas = (q) => ` limit ${Math.min(entero(q, 'limit') ?? TOPE_FILAS, TOPE_FILAS)} offset ${entero(q, 'offset') ?? 0}`;

// Códigos de Postgres → estado HTTP, como PostgREST.
const ESTADO = { 23503: 409, 23505: 409, 25006: 405, '42P01': 404, 42883: 404 };
const estadoDe = (code, rol) => ESTADO[code] ?? (code === '42501' ? (rol === 'anon' ? 401 : 403) : /^(08|53)/.test(code) ? 503 : /^(5[4578]|XX)/.test(code) ? 500 : 400);

function crearRest({ sql, json }) {
  // select=a,b,x:c,d->>e,tabla(...): los incrustados salen de la clave foránea entre las dos tablas.
  async function lista(sel, t, tabla, n = 1) {
    const out = [];
    for (const parte of trozos((sel || '*').replace(/\s/g, ''))) {
      const emb = parte.match(/^(?:([a-z_0-9]+):)?([a-z_0-9]+)\((.*)\)$/s);
      if (parte === '*') out.push(`${t}.*`);
      else if (!emb) {
        const [, alias, c, tipo] = parte.match(/^(?:([a-z_0-9]+):)?([^:]+?)(?:::([a-z_0-9]+))?$/) ?? [];
        if (!c) throw mal(`select=${parte}`);
        out.push(`${columna(c, t)}${tipo ? `::${tipo}` : ''} as ${id(alias ?? c.split(/->>?/).pop())}`);
      } else {
        const [, alias, otra, dentro] = emb, h = `_t${n}`;
        const fk = await json(`select json_build_object('hija', c.conrelid = to_regclass(${lit(`public.${otra}`)}), 'de', a.attname, 'a', b.attname) from pg_constraint c
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1]
          where c.contype = 'f' and array[c.conrelid, c.confrelid] in (array[to_regclass(${lit(`public.${otra}`)}), to_regclass(${lit(`public.${tabla}`)})]::oid[], array[to_regclass(${lit(`public.${tabla}`)}), to_regclass(${lit(`public.${otra}`)})]::oid[]) limit 1`);
        if (!fk) throw falla(400, { code: 'PGRST200', message: `Could not find a relationship between '${tabla}' and '${otra}' in the schema cache` });
        const [suya, mia] = fk.hija ? [fk.de, fk.a] : [fk.a, fk.de];
        const filas = `(select ${await lista(dentro, h, otra, n + 1)} from public.${id(otra)} as ${h} where ${h}.${id(suya)} = ${t}.${id(mia)}) as _e${n}`;
        out.push(`(select ${fk.hija ? `coalesce(json_agg(_e${n}), '[]')` : `row_to_json(_e${n})`} from ${filas}) as ${id(alias ?? otra)}`);
      }
    }
    return out.join(', ');
  }
  const como = (rol, claims) => (rol === 'service_role' ? '' : `set local role ${rol};\nset local request.jwt.claims = ${lit(JSON.stringify(claims ?? { role: rol }))};\n`);

  async function rpc(fn, req, q, cuerpo, antes) {
    const get = req.method !== 'POST', args = get ? Object.fromEntries(q) : cuerpo ?? {};
    const firmas = await json(`select json_agg(json_build_object('n', p.proargnames, 'm', p.proargmodes::text[], 'nd', p.pronargdefaults, 'conjunto', p.proretset, 'ret', format_type(p.prorettype, null), 'fila', t.typtype = 'c' or t.typname = 'record',
      't', (select coalesce(json_agg(format_type(x, null) order by i), '[]') from unnest(p.proargtypes) with ordinality as u (x, i)))) from pg_proc p join pg_type t on t.oid = p.prorettype
      where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname = ${lit(fn)}`) ?? [];
    let f, nombres;
    for (const x of firmas) {
      const n = (x.n ?? []).filter((_, i) => !x.m || 'ibv'.includes(x.m[i]));
      const sobran = Object.keys(args).some((k) => !n.includes(k)), faltan = n.slice(0, n.length - x.nd).some((k) => !(k in args));
      if (!faltan && (get || !sobran)) { f = x; nombres = n; break; }
    }
    if (!f) throw falla(404, { code: 'PGRST202', message: `Could not find the function public.${fn}(${Object.keys(args).sort().join(', ')}) in the schema cache`, details: null, hint: null });
    const dados = nombres.filter((k) => k in args);
    const con = dados.length ? `with _a as (select * from json_to_record(${lit(JSON.stringify(args))}) as _ (${dados.map((k) => `${id(k)} ${f.t[nombres.indexOf(k)]}`)})) ` : '';
    const llamada = `public.${id(fn)}(${dados.map((k) => `${id(k)} := (select ${id(k)} from _a)`)})`;
    if (get) antes = `set transaction read only;\n${antes}`;
    if (f.ret === 'void') { await sql(`${con}select ${llamada}`, antes); return { status: 204 }; } // como PostgREST: sin cuerpo (null al leerlo)
    let texto;
    if (f.fila) {
      const filas = `(select ${await lista(q.get('select'), '_t', '')} from ${llamada} as _t${donde(q, '_t', new Set(get ? dados : []))}${orden(q, '_t')}${f.conjunto ? paginas(q) : ''}) as _fila`;
      texto = `${con}select ${f.conjunto ? `coalesce(json_agg(_fila), '[]')` : 'row_to_json(_fila)'} from ${filas}`;
    } else texto = f.conjunto ? `${con}select coalesce(json_agg(_t.v), '[]') from ${llamada} as _t (v)` : `${con}select coalesce(to_json(${llamada})::text, 'null')`;
    return { status: 200, texto: await sql(texto, antes) };
  }

  return async function rest(req, ruta, q, cuerpo, rol, claims) {
    const antes = como(rol, claims), prefer = String(req.headers.prefer ?? ''), m = req.method;
    if (ruta.startsWith('rpc/')) return rpc(ruta.slice(4), req, q, cuerpo, antes);
    const tabla = id(ruta), T = `public.${tabla}`, rep = prefer.includes('return=representation');
    const cols = () => lista(q.get('select'), '_t', ruta);
    let r;
    if (m === 'GET' || m === 'HEAD') {
      const w = donde(q, '_t');
      const texto = await sql(`select coalesce(json_agg(_fila), '[]') from (select ${await cols()} from ${T} as _t${w}${orden(q, '_t')}${paginas(q)}) as _fila`, antes);
      r = { status: 200, texto };
      if (prefer.includes('count=')) {
        const total = Number(await sql(`select count(*) from ${T} as _t${w}`, antes)), n = JSON.parse(texto).length, d = entero(q, 'offset') ?? 0;
        r.headers = { 'content-range': `${n ? `${d}-${d + n - 1}` : '*'}/${total}` };
        if (n < total) r.status = 206;
      }
    } else {
      let orden1;
      if (m === 'POST') {
        const filas = Array.isArray(cuerpo) ? cuerpo : [cuerpo];
        if (filas.some((f) => !f || typeof f !== 'object' || Array.isArray(f))) throw falla(400, { code: 'PGRST102', message: 'Empty or invalid json' });
        const claves = q.get('columns') ? trozos(q.get('columns')) : Object.keys(filas[0] ?? {});
        if (!q.get('columns') && filas.some((f) => Object.keys(f).length !== claves.length || claves.some((k) => !(k in f)))) throw falla(400, { code: 'PGRST102', message: 'All object keys must match', details: null, hint: null });
        if (!filas.length) return { status: 201, texto: rep ? '[]' : undefined };
        const lst = claves.map(id).join(', '), modo = prefer.match(/resolution=(merge|ignore)-duplicates/)?.[1];
        const en = modo && (q.get('on_conflict') ? trozos(q.get('on_conflict')) : await json(`select json_agg(a.attname) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indisprimary and i.indrelid = to_regclass(${lit(`public.${ruta}`)})`));
        const choque = en ? ` on conflict (${en.map(id)}) do ${modo === 'ignore' || !lst ? 'nothing' : `update set ${claves.map((k) => `${id(k)} = excluded.${id(k)}`)}`}` : '';
        orden1 = `insert into ${T} as _t ${lst ? `(${lst}) select ${lst} from json_populate_recordset(null::${T}, ${lit(JSON.stringify(filas))})` : 'default values'}${choque}`;
      } else if (m === 'PATCH' || m === 'DELETE') {
        const w = donde(q, '_t');
        if (!w) throw falla(400, { code: '21000', message: `${m === 'PATCH' ? 'UPDATE' : 'DELETE'} requires a WHERE clause`, details: null, hint: null }); // Supabase carga safeupdate
        if (entero(q, 'limit') !== null) throw mal('limit en PATCH o DELETE');
        const claves = m === 'PATCH' ? Object.keys(cuerpo ?? {}) : [];
        if (m === 'PATCH' && !claves.length) return rep ? { status: 200, texto: '[]' } : { status: 204 };
        orden1 = m === 'DELETE' ? `delete from ${T} as _t${w}`
          : `update ${T} as _t set ${claves.map((k) => `${id(k)} = _v.${id(k)}`)} from json_populate_record(null::${T}, ${lit(JSON.stringify(cuerpo))}) as _v${w}`;
      } else throw falla(405, { code: 'PGRST117', message: `Unsupported HTTP method: ${m}` });
      const texto = await sql(`with _w as (${orden1} returning ${rep ? '_t.*' : '1 as x'}) ${rep ? `select coalesce(json_agg(_fila), '[]') from (select ${await cols()} from _w as _t) as _fila` : `select '' from (select count(*) from _w) as _n`}`, antes);
      r = rep ? { status: m === 'POST' ? 201 : 200, texto } : { status: m === 'POST' ? 201 : 204 };
    }
    if (r.texto && String(req.headers.accept).includes('vnd.pgrst.object')) { // .single()
      const f = JSON.parse(r.texto);
      if (f.length !== 1) throw falla(406, { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object', details: `The result contains ${f.length} rows`, hint: null });
      r.texto = JSON.stringify(f[0]);
    }
    return r;
  };
}

// ---------- GoTrue ----------
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const hmac = (s) => createHmac('sha256', CLAVES.jwt).update(s).digest('base64url');
const firmar = (p) => { const s = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(p)}`; return `${s}.${hmac(s)}`; };
function leerJwt(t) {
  const [h, p, f] = String(t).split('.');
  if (!f || hmac(`${h}.${p}`) !== f) return null;
  const c = JSON.parse(Buffer.from(p, 'base64url'));
  return c.exp > Date.now() / 1000 ? c : null;
}
const clave = (pw, sal = randomBytes(12).toString('hex')) => `${sal}:${scryptSync(pw, sal, 32).toString('hex')}`;
const claveOk = (pw, g) => Boolean(g) && timingSafeEqual(Buffer.from(clave(String(pw ?? ''), g.split(':')[0])), Buffer.from(g));
const malAuth = (status, error_code, msg) => falla(status, { code: status, error_code, msg });

function crearAuth({ sql, json }, base) {
  const sesiones = new Map(); // id → { usuario, activo, amr }
  const refrescos = new Map(); // token → { sid, padre, usado }
  const enlaces = new Map(), codigos = new Map(), bandeja = [];

  const buscar = async (campo, v) => (campo === 'id' && !UUID.test(v) ? null : json(`select row_to_json(u) from auth.users u where ${campo} = ${lit(v)}`));
  const guardar = async (uid, c) => json(`with u as (update auth.users set ${Object.entries(c).map(([k, v]) => `${id(k)} = ${v === null ? 'null' : v === 'now' ? 'now()' : lit(typeof v === 'object' ? JSON.stringify(v) : v)}`)} where id = ${lit(uid)} returning *) select row_to_json(u) from u`);
  async function crear({ email, password, proveedor = 'email', confirmado = false, meta = {}, app = {} }) {
    return json(`with u as (insert into auth.users (email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values (${lit(email)}, ${password ? lit(clave(password)) : 'null'},
      ${confirmado ? 'now()' : 'null'}, ${lit(JSON.stringify({ provider: proveedor, providers: [proveedor], ...app }))}, ${lit(JSON.stringify(meta))}) returning *) select row_to_json(u) from u`);
  }
  const usuario = (u) => ({
    id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.email_confirmed_at, confirmed_at: u.email_confirmed_at, phone: '', last_sign_in_at: u.last_sign_in_at,
    app_metadata: u.raw_app_meta_data, user_metadata: u.raw_user_meta_data, created_at: u.created_at, updated_at: u.last_sign_in_at ?? u.created_at, is_anonymous: false,
    identities: (u.raw_app_meta_data.providers ?? []).map((provider) => ({ identity_id: u.id, id: u.id, user_id: u.id, provider, identity_data: { sub: u.id, email: u.email }, created_at: u.created_at })),
  });
  const cerrarSesion = (sid) => { sesiones.delete(sid); for (const [t, r] of refrescos) if (r.sid === sid) refrescos.delete(t); };
  function fichas(u, sid) { // access token nuevo con el refresh token activo de la sesión
    const s = sesiones.get(sid), iat = Math.floor(Date.now() / 1000);
    const access_token = firmar({ iss: `${base()}/auth/v1`, sub: u.id, aud: 'authenticated', exp: iat + VIDA_S, iat, email: u.email, phone: '', app_metadata: u.raw_app_meta_data, user_metadata: u.raw_user_meta_data, role: 'authenticated', aal: 'aal1', amr: [{ method: s.amr, timestamp: iat }], session_id: sid, is_anonymous: false });
    return { access_token, token_type: 'bearer', expires_in: VIDA_S, expires_at: iat + VIDA_S, refresh_token: s.activo, user: usuario(u) };
  }
  const nuevoRefresco = (sid, padre = null) => { const t = randomBytes(9).toString('base64url'); refrescos.set(t, { sid, padre, usado: 0 }); sesiones.get(sid).activo = t; };
  async function entrar(u, amr) {
    const sid = randomUUID();
    sesiones.set(sid, { usuario: u.id, amr });
    nuevoRefresco(sid);
    return fichas(await guardar(u.id, { last_sign_in_at: 'now' }), sid);
  }
  async function deToken(req) {
    const t = String(req.headers.authorization ?? '').replace(/^bearer /i, ''), c = t.includes('.') ? leerJwt(t) : null;
    if (!t || t === CLAVES.anon) throw malAuth(401, 'no_authorization', 'This endpoint requires a valid Bearer token');
    if (!c) throw malAuth(403, 'bad_jwt', 'invalid JWT: unable to parse or verify signature');
    if (!sesiones.has(c.session_id)) throw malAuth(403, 'session_not_found', 'Session from session_id claim in JWT does not exist');
    const u = await buscar('id', c.sub);
    if (!u) throw malAuth(403, 'user_not_found', 'User from sub claim in JWT does not exist');
    return { u, sid: c.session_id };
  }
  const volver = (q, reto) => {
    const a = q.get('redirect_to') ?? '';
    if (!LOCAL.test(a)) throw malAuth(400, 'validation_failed', `redirect_to debe ser una dirección local: ${a}`); // GoTrue usaría el SITE_URL
    return { a, reto: reto || null };
  };
  function enlazar(tipo, u, destino) {
    const token = `${destino.reto ? 'pkce_' : ''}${randomBytes(28).toString('hex')}`;
    enlaces.set(token, { tipo, usuario: u.id, ...destino });
    return `${base()}/auth/v1/verify?token=${token}&type=${tipo}&redirect_to=${encodeURIComponent(destino.a)}`;
  }
  const correo = (tipo, u, destino) => { const enlace = enlazar(tipo, u, destino); bandeja.unshift({ para: u.email, tipo, enlace, fecha: new Date().toISOString() }); console.log(`[correo] ${tipo} → ${u.email}`); };
  const ir = (a, datos, enHash) => { const d = new URL(a), p = new URLSearchParams(datos); if (enHash) d.hash = p; else for (const [k, v] of p) d.searchParams.set(k, v); return { status: 302, headers: { location: d.href } }; };
  // Al volver a la app: con PKCE, un código de un solo uso; sin PKCE (reenvío del correo, admin), los tokens en el #.
  async function regresar(u, { a, reto, tipo }, amr) {
    if (!reto) { const s = await entrar(u, amr); return ir(a, { access_token: s.access_token, expires_at: s.expires_at, expires_in: s.expires_in, refresh_token: s.refresh_token, token_type: 'bearer', type: tipo }, true); }
    const code = randomUUID();
    codigos.set(code, { usuario: u.id, reto, amr, hasta: Date.now() + CODIGO_MS });
    return ir(a, { code });
  }
  const validar = (b, conClave = true) => {
    const email = String(b?.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw malAuth(400, 'validation_failed', 'Unable to validate email address: invalid format');
    if (conClave) claveFuerte(b.password);
    return email;
  };
  const claveFuerte = (p) => { if (String(p ?? '').length < 6) throw falla(422, { code: 422, error_code: 'weak_password', msg: 'Password should be at least 6 characters.', weak_password: { reasons: ['length'] } }); };

  const token = {
    async password(b) {
      const u = await buscar('email', String(b?.email ?? '').trim().toLowerCase());
      if (!u || !claveOk(b.password, u.encrypted_password)) throw malAuth(400, 'invalid_credentials', 'Invalid login credentials');
      if (!u.email_confirmed_at) throw malAuth(400, 'email_not_confirmed', 'Email not confirmed');
      return entrar(u, 'password');
    },
    async refresh_token(b) {
      const r = refrescos.get(b?.refresh_token), s = r && sesiones.get(r.sid), u = s && (await buscar('id', s.usuario));
      if (!u) throw malAuth(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
      // Ya usado: vale 10 s, o si es el padre del activo (el cliente no alcanzó a guardar el nuevo). Si no, es un robo: fuera la sesión.
      if (!r.usado) { r.usado = Date.now(); nuevoRefresco(r.sid, b.refresh_token); }
      else if (Date.now() - r.usado > REUSO_MS && refrescos.get(s.activo)?.padre !== b.refresh_token) { cerrarSesion(r.sid); throw malAuth(400, 'refresh_token_already_used', 'Invalid Refresh Token: Already Used'); }
      return fichas(u, r.sid);
    },
    async pkce(b) {
      const c = codigos.get(b?.auth_code);
      if (!c) throw malAuth(404, 'flow_state_not_found', 'invalid flow state, no valid flow state found');
      if (c.hasta < Date.now()) throw malAuth(400, 'flow_state_expired', 'invalid flow state, flow state has expired');
      if (createHash('sha256').update(String(b.code_verifier ?? '')).digest('base64url') !== c.reto) throw malAuth(400, 'bad_code_verifier', 'code challenge does not match previously saved code verifier');
      codigos.delete(b.auth_code);
      return entrar(await buscar('id', c.usuario), c.amr);
    },
  };

  const rutas = {
    async 'POST signup'(b, q) {
      const email = validar(b), destino = volver(q, b.code_challenge), ya = await buscar('email', email);
      if (ya?.email_confirmed_at) return { ...usuario({ ...ya, id: randomUUID(), created_at: new Date().toISOString(), last_sign_in_at: null, email_confirmed_at: null, raw_app_meta_data: { provider: 'email', providers: ['email'] }, raw_user_meta_data: {} }), identities: [], confirmation_sent_at: new Date().toISOString() };
      const u = ya ?? (await crear({ email, password: b.password, meta: b.data ?? {} })); // sin confirmar: GoTrue no le cambia la clave, solo reenvía
      correo('signup', u, destino);
      return { ...usuario(u), confirmation_sent_at: new Date().toISOString() };
    },
    async 'POST token'(b, q) {
      const f = token[Object.hasOwn(token, q.get('grant_type') ?? '') ? q.get('grant_type') : ''];
      if (!f) throw malAuth(400, 'validation_failed', 'unsupported_grant_type');
      return f(b);
    },
    'GET user': async (b, q, req) => usuario((await deToken(req)).u),
    async 'PUT user'(b, q, req) {
      const { u, sid } = await deToken(req), c = {};
      if (b?.email && b.email !== u.email) throw malAuth(400, 'no_emulado', 'El emulador no cambia el correo');
      if (b?.password !== undefined) {
        claveFuerte(b.password);
        if (claveOk(b.password, u.encrypted_password)) throw malAuth(422, 'same_password', 'New password should be different from the old password.');
        c.encrypted_password = clave(b.password);
        for (const [k, s] of [...sesiones]) if (s.usuario === u.id && k !== sid) cerrarSesion(k); // como GoTrue: esta sigue, las demás no
      }
      if (b?.data) c.raw_user_meta_data = mezclar(u.raw_user_meta_data, b.data);
      return usuario(Object.keys(c).length ? await guardar(u.id, c) : u);
    },
    async 'POST logout'(b, q, req) {
      const { u, sid } = await deToken(req), alcance = q.get('scope') ?? 'global';
      for (const [k, s] of [...sesiones]) if (s.usuario === u.id && (alcance === 'global' || (alcance === 'local') === (k === sid))) cerrarSesion(k);
      return { status: 204 };
    },
    async 'POST recover'(b, q) {
      const u = await buscar('email', validar(b, false)), destino = volver(q, b.code_challenge);
      if (u) correo('recovery', u, destino);
      return {};
    },
    async 'POST resend'(b, q) {
      const u = await buscar('email', validar(b, false)), destino = volver(q, b.code_challenge);
      if (b.type !== 'signup') throw malAuth(400, 'no_emulado', `El emulador no reenvía ${b.type}`);
      if (u && !u.email_confirmed_at) correo('signup', u, destino);
      return {};
    },
    async 'GET verify'(b, q) { // el enlace del correo
      const e = enlaces.get(q.get('token')), u = e && (await buscar('id', e.usuario));
      if (!u) return ir(volver(q).a, { error: 'access_denied', error_code: 'otp_expired', error_description: 'Email link is invalid or has expired' }, !q.get('token')?.startsWith('pkce_'));
      enlaces.delete(q.get('token'));
      return regresar(u.email_confirmed_at ? u : await guardar(u.id, { email_confirmed_at: 'now' }), e, 'otp');
    },
    async 'GET authorize'(b, q) {
      if (q.get('provider') !== 'google') throw malAuth(400, 'validation_failed', 'Unsupported provider: provider is not enabled');
      volver(q);
      return { status: 302, headers: { location: `${base()}/google-falso?${q}` } };
    },
    'GET settings': async () => ({ external: { email: true, google: true, phone: false }, disable_signup: false, mailer_autoconfirm: false, phone_autoconfirm: false }),
    'GET .well-known/jwks.json': async () => ({ keys: [] }),
    'GET health': async () => ({ name: 'GoTrue', version: 'local' }),
  };
  const ABIERTAS = new Set(['GET verify', 'GET authorize', 'GET .well-known/jwks.json']); // las abre el navegador, sin clave

  // app_metadata y user_metadata se mezclan en el primer nivel; null borra la clave.
  const mezclar = (a, b) => Object.fromEntries(Object.entries({ ...a, ...b }).filter(([, v]) => v !== null));
  async function admin(m, ruta, b, q) {
    if (m === 'POST' && ruta === 'generate_link') {
      const u = await buscar('email', validar(b, false)) ?? (b.type === 'signup' ? await crear({ email: b.email, password: b.password }) : null);
      if (!u) throw malAuth(404, 'user_not_found', 'User with this email not found');
      const destino = volver(new URLSearchParams({ redirect_to: b.redirect_to ?? q.get('redirect_to') ?? '' }));
      return { ...usuario(u), action_link: enlazar(b.type, u, destino), verification_type: b.type, redirect_to: destino.a };
    }
    if (ruta === 'users' && m === 'GET') return { users: ((await json('select json_agg(u order by created_at desc) from auth.users u')) ?? []).map(usuario), aud: 'authenticated' };
    if (ruta === 'users' && m === 'POST') {
      const email = validar(b, false);
      if (await buscar('email', email)) throw malAuth(422, 'email_exists', 'A user with this email address has already been registered');
      return usuario(await crear({ email, password: b.password, confirmado: b.email_confirm === true, meta: b.user_metadata, app: b.app_metadata }));
    }
    const uid = ruta.match(/^users\/([^/]+)$/)?.[1], u = uid && (await buscar('id', uid));
    if (!uid) throw malAuth(404, 'no_emulado', `Ruta de admin no emulada: ${m} ${ruta}`);
    if (!u) throw malAuth(404, 'user_not_found', 'User not found');
    if (m === 'GET') return usuario(u);
    if (m === 'DELETE') {
      await sql(`delete from auth.users where id = ${lit(uid)}`);
      for (const [k, s] of [...sesiones]) if (s.usuario === uid) cerrarSesion(k);
      return {};
    }
    if (m !== 'PUT') throw malAuth(405, 'no_emulado', `Método no emulado: ${m}`);
    const c = {};
    if (b.app_metadata) c.raw_app_meta_data = mezclar(u.raw_app_meta_data, b.app_metadata);
    if (b.user_metadata) c.raw_user_meta_data = mezclar(u.raw_user_meta_data, b.user_metadata);
    if (b.password) { claveFuerte(b.password); c.encrypted_password = clave(b.password); for (const [k, s] of [...sesiones]) if (s.usuario === uid) cerrarSesion(k); } // desde el admin GoTrue cierra todas
    if (b.email) c.email = validar(b, false);
    if (b.email_confirm && !u.email_confirmed_at) c.email_confirmed_at = 'now';
    return usuario(Object.keys(c).length ? await guardar(uid, c) : u);
  }

  // Página que hace de Google: se elige o se escribe un correo (o llega en ?correo=) y vuelve a la app con el código.
  async function google(q) {
    const destino = volver(q, q.get('code_challenge')), email = q.get('correo')?.trim().toLowerCase();
    if (q.has('cancelar')) return ir(destino.a, { error: 'access_denied', error_description: 'The user denied access' });
    if (email) {
      validar({ email }, false);
      const meta = { email, email_verified: true, full_name: email.split('@')[0], name: email.split('@')[0] };
      let u = await buscar('email', email);
      if (!u) u = await crear({ email, proveedor: 'google', confirmado: true, meta });
      else { // une Google a la cuenta que ya existe; si nunca confirmó el correo, la clave vieja deja de valer
        const app = u.raw_app_meta_data, nuevos = u.email_confirmed_at ? [...new Set([...(app.providers ?? []), 'google'])] : ['google'];
        u = await guardar(u.id, { raw_app_meta_data: { ...app, provider: u.email_confirmed_at ? app.provider : 'google', providers: nuevos }, raw_user_meta_data: { ...u.raw_user_meta_data, ...meta }, ...(!u.email_confirmed_at && { email_confirmed_at: 'now', encrypted_password: null }) });
      }
      return regresar(u, destino, 'oauth');
    }
    const ocultos = [...q].filter(([k]) => k !== 'correo').map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
    const ya = (await json('select json_agg(email) from (select email from auth.users order by created_at desc limit 12) as x')) ?? [];
    return pagina('Google de mentira', `<p>Solo para pruebas en este equipo. No pide contraseña.</p>${ya.map((e) => `<form>${ocultos}<button name="correo" value="${esc(e)}">${esc(e)}</button></form>`).join('')}
      <form>${ocultos}<input name="correo" type="email" required placeholder="otro@correo.com" aria-label="Correo"> <button>Entrar con este correo</button></form><form>${ocultos}<button name="cancelar" value="1">Cancelar</button></form>`);
  }
  const verBandeja = (req, q) => {
    const l = bandeja.filter((m) => !q.get('para') || m.para === q.get('para').toLowerCase());
    return String(req.headers.accept).includes('text/html') ? pagina('Bandeja de prueba', l.map((m) => `<p>${esc(m.fecha.slice(11, 19))} · <b>${esc(m.para)}</b> · <a href="${esc(m.enlace)}">${esc(m.tipo)}</a></p>`).join('') || '<p>Sin correos.</p>') : l;
  };

  return {
    google, verBandeja,
    async manejar(req, ruta, q, b, rol) {
      const k = `${req.method} ${ruta}`;
      if (!rol && !ABIERTAS.has(k)) throw falla(401, { message: 'No API key found in request', hint: 'No `apikey` request header or url param was found.' });
      if (ruta.startsWith('admin/')) {
        if (rol !== 'service_role') throw malAuth(403, 'not_admin', 'User not allowed');
        return admin(req.method, ruta.slice(6), b ?? {}, q);
      }
      if (!Object.hasOwn(rutas, k)) throw malAuth(404, 'no_emulado', `Ruta de GoTrue no emulada: ${k}`);
      return rutas[k](b, q, req);
    },
  };
}
const pagina = (t, cuerpo) => ({ status: 200, tipo: 'text/html; charset=utf-8', texto: `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${t}</title><style>body{font:16px system-ui;max-width:30rem;margin:3rem auto;padding:0 1rem}form{margin:.6rem 0}button,input{font:inherit;padding:.6rem}</style><h1>${t}</h1>${cuerpo}</html>` });

// ---------- Storage (en memoria; los topes salen de storage.buckets) ----------
function crearStorage({ json }) {
  const archivos = new Map(); // 'bucket/ruta' → { cuerpo, tipo, cache, fecha }
  const mal2 = (codigo, error, message) => falla(400, { statusCode: String(codigo), error, message }); // Storage responde 400 y el código va adentro
  return async function storage(req, ruta, crudo, rol) {
    const m = req.method, publico = ruta.startsWith('public/'), [bucket, ...resto] = decodeURIComponent(publico ? ruta.slice(7) : ruta).split('/'), nombre = resto.join('/'), k = `${bucket}/${nombre}`;
    const cubo = await json(`select row_to_json(b) from storage.buckets b where id = ${lit(bucket === 'list' ? resto[0] : bucket)}`);
    if (publico ? !cubo?.public : rol !== 'service_role') throw publico ? mal2(404, 'Bucket not found', 'Bucket not found') : mal2(403, 'Unauthorized', 'new row violates row-level security policy');
    if (!cubo) throw mal2(404, 'Bucket not found', 'Bucket not found');
    const cuerpoJson = () => { try { return JSON.parse(String(crudo)); } catch { throw mal2(400, 'invalid_request', 'JSON inválido'); } };
    if (bucket === 'list' && m === 'POST') {
      const pre = `${cubo.id}/${cuerpoJson().prefix ?? ''}`;
      return [...archivos].filter(([x]) => x.startsWith(pre)).map(([x, a]) => ({ name: x.slice(pre.length).replace(/^\//, ''), created_at: a.fecha, metadata: { size: a.cuerpo.length, mimetype: a.tipo } }));
    }
    if (m === 'GET' || m === 'HEAD') {
      const a = archivos.get(k);
      if (!a) throw mal2(404, 'not_found', 'Object not found');
      return { status: 200, tipo: a.tipo, texto: a.cuerpo, headers: { 'cache-control': a.cache, 'last-modified': new Date(a.fecha).toUTCString() } };
    }
    if (m === 'DELETE') { // { prefixes } son nombres exactos, no carpetas
      const fuera = (nombre ? [nombre] : cuerpoJson().prefixes ?? []).filter((n) => archivos.delete(`${bucket}/${n}`));
      if (nombre && !fuera.length) throw mal2(404, 'not_found', 'Object not found');
      return nombre ? { message: 'Successfully deleted' } : fuera.map((name) => ({ name, bucket_id: bucket }));
    }
    if ((m !== 'POST' && m !== 'PUT') || !nombre) throw mal2(400, 'no_emulado', `No emulado: ${m} ${ruta}`);
    const tipo = String(req.headers['content-type'] ?? 'application/octet-stream').split(';')[0].trim();
    if (tipo === 'multipart/form-data') throw mal2(400, 'no_emulado', 'El emulador recibe el archivo crudo, no multipart');
    if (cubo.allowed_mime_types?.length && !cubo.allowed_mime_types.some((t) => t === tipo || (t.endsWith('/*') && tipo.startsWith(t.slice(0, -1))))) throw mal2(415, 'invalid_mime_type', `mime type ${tipo} is not supported`);
    if (cubo.file_size_limit && crudo.length > cubo.file_size_limit) throw mal2(413, 'Payload too large', 'The object exceeded the maximum allowed size');
    if (m === 'POST' && archivos.has(k) && req.headers['x-upsert'] !== 'true') throw mal2(409, 'Duplicate', 'The resource already exists');
    archivos.set(k, { cuerpo: crudo, tipo, cache: req.headers['cache-control'] ?? 'no-cache', fecha: new Date().toISOString() });
    return { Id: randomUUID(), Key: k };
  };
}

// ---------- servidor ----------
export async function levantar({ port = 54321, db = 'oddsy' } = {}) {
  id(db);
  let url;
  const pg = abrirPsql(db), rest = crearRest(pg), auth = crearAuth(pg, () => url), storage = crearStorage(pg);
  try { await pg.sql('select 1 from auth.users limit 1'); } catch (e) { pg.cerrar(); throw new Error(`No se pudo abrir la base ${db} (¿falta crearla? node scripts/dev/db-local.mjs ${db}): ${e.message}`); }

  // Clave del pedido: apikey obligatoria; si además llega un Bearer distinto, ese manda (como en Supabase).
  function quien(req) {
    const key = req.headers.apikey, bearer = String(req.headers.authorization ?? '').replace(/^bearer /i, '');
    if (!key) return {};
    if (key !== CLAVES.anon && key !== CLAVES.servicio) throw falla(401, { message: 'Invalid API key', hint: 'Double check your Supabase `anon` or `service_role` API key.' });
    const v = bearer || key;
    if (v === CLAVES.servicio) return { rol: 'service_role' };
    if (v === CLAVES.anon) return { rol: 'anon' };
    const claims = leerJwt(v);
    return claims ? { rol: 'authenticated', claims } : { rol: 'anon', malo: true };
  }
  async function manejar(req) {
    const u = new URL(req.url, 'http://x'), q = u.searchParams, trozosCuerpo = [];
    for await (const c of req) trozosCuerpo.push(c);
    const crudo = Buffer.concat(trozosCuerpo), { rol, claims, malo } = quien(req);
    if (u.pathname === '/bandeja') return auth.verBandeja(req, q);
    if (u.pathname === '/google-falso') return auth.google(q);
    if (u.pathname.startsWith('/storage/v1/object/')) return storage(req, u.pathname.slice(19), crudo, rol);
    let cuerpo = null;
    try { cuerpo = crudo.length ? JSON.parse(String(crudo)) : null; } catch { throw falla(400, { code: 'PGRST102', error_code: 'bad_json', message: 'Empty or invalid json', msg: 'Could not parse request body as JSON' }); }
    if (u.pathname.startsWith('/auth/v1/')) return auth.manejar(req, u.pathname.slice(9), q, cuerpo, rol);
    if (!u.pathname.startsWith('/rest/v1/')) throw falla(404, { message: `Ruta no emulada: ${u.pathname}` });
    if (!rol) throw falla(401, { message: 'No API key found in request', hint: 'No `apikey` request header or url param was found.' });
    if (malo) throw falla(401, { code: 'PGRST301', message: 'JWT inválido o vencido' });
    try {
      return await rest(req, u.pathname.slice(9), q, cuerpo, rol, claims);
    } catch (e) {
      if (e.body || !e.code) throw e;
      throw falla(estadoDe(e.code, rol), { code: e.code, message: e.message, details: null, hint: null });
    }
  }
  const server = http.createServer(async (req, res) => {
    let r;
    try {
      r = await manejar(req);
      if (!r || typeof r.status !== 'number') r = { status: 200, texto: JSON.stringify(r) }; // las rutas de GoTrue y Storage devuelven el JSON directo
    } catch (e) {
      r = { status: e.status ?? 500, texto: JSON.stringify(e.body ?? { message: e.message, code: e.code ?? 'emulador' }), headers: e.headers };
      console.error(`[supabase] ${req.method} ${req.url.split('?')[0]} → ${r.status}: ${e.body ? e.message : e.stack}`); // sin la query: trae correos y códigos
    }
    const vacio = r.texto === undefined || r.status === 204;
    res.writeHead(r.status, { ...(!vacio && { 'content-type': r.tipo ?? 'application/json; charset=utf-8' }), ...r.headers }).end(vacio || req.method === 'HEAD' ? undefined : r.texto);
  });
  await new Promise((ok, no) => server.once('error', (e) => { pg.cerrar(); no(e.code === 'EADDRINUSE' ? new Error(`El puerto ${port} está ocupado: usa --supa <otro>`) : e); }).listen(port, '127.0.0.1', ok));
  url = `http://127.0.0.1:${server.address().port}`;
  return { url, cerrar: () => new Promise((ok) => { pg.cerrar(); server.close(ok); server.closeAllConnections(); }) };
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const { url } = await levantar({ port: Number(opcion('supa', 54321)), db: opcion('db', 'oddsy') });
  console.log(`Supabase local en ${url} · correos: ${url}/bandeja · claves: ${CLAVES.anon} / ${CLAVES.servicio}`);
}

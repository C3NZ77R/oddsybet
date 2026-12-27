// Usuario, apodo y nombre (lib/cuenta/nombres.mjs), y perfil, foto y contacto (lib/cuenta/perfil.mjs) por la misma puerta que
// usa el servidor (createCuenta), con una base en memoria. Sin red y sin hora real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { avatarOk, grosero, limpiaTexto, limpiaUsername, parecidos, problemaApodo, problemaNombre, problemaUsername } from '../lib/cuenta/nombres.mjs';
import { createCuenta } from '../lib/cuenta/index.mjs';
import { crearPerfil, leeFoto } from '../lib/cuenta/perfil.mjs';
import { ACCESS_COOKIE } from '../lib/jwt.mjs';
import { TERMS_VERSION } from '../lib/legal.mjs';

// ---------- nombres ----------
const MALOS = (
  'puta|p u t a|pu7a|pvt4|puuuta|PÚTA|laputaama|hijueputa|h1jueput4|hijodeputa|jueputa|gonorrea|g0n0rr34|malparido|m4lp4rid0|malparida_10|marica|marik4'
  + '|maricon|m4r1c0n|eres_marica|verga|laverga|v3rg4|valeverga|mierda|m1erda|culo|cul0|cu1o|culo123|c.u.l.o|careculo|care_culo|pirobo|carechimba|pendejo'
  + '|huevon|güevón|guebon|webon|mamaguevo|cabrón|kabron|culiao|culiado|imbecil|1mb3c1l|idiota|estupido|hitler|nazi|violador|pedofilo|porno|fuck|nigger'
  + '|n1gg3r|cacorro|coño|tetas|pene|p3n3|chinga_tu_madre|concha tu madre|hpta|pu ta|mier da|putica|reputa|soyputo').split('|');
const BUENOS = (
  'computador|disputa|diputado|reputacion|imputado|amputado|putumayo|maputo|vergara|vergara_10|v3rg4r4|vergaño|envergadura|alberga|albergue|bergamota'
  + '|calculo|cálculo|circulo|musculo|masculino|articulo|vehiculo|ridiculo|espectaculo|peculiar|maricarmen|maricaro|Mari Caro|Mari Cano|maricela|americana'
  + '|penelope|peninsula|pijama|pijao|pichincha|pichanga|estetas|scunthorpe|dickinson|nigeria|niger|polla|polla_mundial|la polla|sapo|chimba|que chimba'
  + '|perra|perro|negro|gay|concha|chingaza|juan10|ana_maria|leo_7|Ana L.|el_profe|james10|luisito|carlos_v|Popu Tango|tigre1980|cali7|falcao9|analista'
  + '|badminton|Ñato|niño|Santiago|Verónica|montería|sergio_10|titi_henry|computo|caputo|marquitos|Colombia|Cucuteño|caleño|rolo|paisa|fan10|Peñarol|Cúcuta'
  + '|culinaria|acumulado|inculcar|Tadeo|gol_de_oro|messi|zorro|Zora|Eliana').split('|');
const RESERVADOS = 'admin|4dmin|admin_10|oddsy|0ddsy|oddsy_oficial|el_oddsy|soporte|soporte_oddsy|betano|b3tano|creador|cre4dor|betplay|c_r_e_a_d_o_r|null|moderador'.split('|');

test('nombres: los insultos no pasan aunque los disfracen, y las palabras de todos los días sí', () => {
  assert.deepEqual(MALOS.filter((x) => !grosero(x)), []);
  assert.deepEqual(BUENOS.filter(grosero), []);
  assert.deepEqual(RESERVADOS.filter((x) => !problemaUsername(x)), [], 'nadie se hace pasar por Oddsy ni por una casa');
  for (const x of ['badminton', 'creadora_de_goles', 'transporte', 'modesto', 'juan_web']) assert.equal(problemaUsername(x), null, x);
});

test('nombres: forma del usuario, del apodo, del nombre y de la imagen', () => {
  assert.equal(limpiaUsername('  Ana_77 '), 'ana_77');
  assert.equal(limpiaUsername({ a: 1 }), '');
  for (const x of ['ana', 'a'.repeat(20), 'leo_7', '10_de_mayo']) assert.equal(problemaUsername(x), null, x);
  for (const x of ['', 'ab', 'a'.repeat(21), 'Ana', 'a na', 'ñato', 'a-b', '12345', '___', 'juan3001234567', "a'b", 'a%20']) assert.ok(problemaUsername(x), x); // 7 dígitos seguidos: un teléfono o una cédula
  for (const x of ['El Profe', 'Ñoño 10', 'Leo', "D'Ale"]) assert.equal(problemaApodo(limpiaTexto(x)), null, x);
  for (const x of ['A', 'a'.repeat(25), 'Soporte Oddsy', 'Рута', 'ｐｕｔａ', '🔥 fuego', '300 123 4567', 'apuestas.com', '<b>x</b>', '\u202eana', '...']) assert.ok(problemaApodo(limpiaTexto(x)), x);
  for (const x of ["Ana María O'Brien", 'José-Luis', 'J.']) assert.equal(problemaNombre(limpiaTexto(x)), null, x);
  for (const x of ['', ' ', '<b>', 'a'.repeat(41)]) assert.ok(problemaNombre(limpiaTexto(x)), x);
  assert.deepEqual(['a1', 'a12', 'a0', 'a13', 'A1', 'a1 ', ['a1'], null].map(avatarOk), [true, true, false, false, false, false, false, false]);
  for (const x of ['juan', 'abcdefghijklmnopqrst', 'ana_77']) { const l = parecidos(x, () => 0.5); assert.ok(l.length >= 3 && !l.includes(x) && l.every((y) => !problemaUsername(y)), x); }
  assert.deepEqual(parecidos('admin'), [], 'de uno reservado no salen ideas');
});

// ---------- fotos ----------
const trozo = (tipo, datos) => { const h = Buffer.alloc(8); h.writeUInt32BE(datos.length); h.write(tipo, 4, 'latin1'); return Buffer.concat([h, datos, Buffer.alloc(4)]); };
const png = (w, h, extra = []) => { const d = Buffer.alloc(13); d.writeUInt32BE(w); d.writeUInt32BE(h, 4); d[8] = 8; return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), trozo('IHDR', d), ...extra, trozo('IDAT', deflateSync(Buffer.alloc(20))), trozo('IEND', Buffer.alloc(0))]); };
const seg = (m, d) => { const h = Buffer.from([0xff, m, 0, 0]); h.writeUInt16BE(d.length + 2, 2); return Buffer.concat([h, d]); };
const jpg = (w, h, extra = []) => { const d = Buffer.alloc(9, 1); d.writeUInt16BE(h, 1); d.writeUInt16BE(w, 3); return Buffer.concat([Buffer.from([0xff, 0xd8]), ...extra, seg(0xc0, d), seg(0xda, Buffer.alloc(4)), Buffer.from('datos'), Buffer.from([0xff, 0xd9])]); };
const parte = (tipo, d) => { const h = Buffer.alloc(8); h.write(tipo, 'latin1'); h.writeUInt32LE(d.length, 4); return Buffer.concat([h, d, Buffer.alloc(d.length & 1)]); };
const webp = (...partes) => { const c = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'), o = Buffer.concat([c, ...partes]); o.writeUInt32LE(o.length - 8, 4); return o; };
const vp8 = (w, h) => { const d = Buffer.alloc(20); d.set([0x9d, 0x01, 0x2a], 3); d.writeUInt16LE(w, 6); d.writeUInt16LE(h, 8); return parte('VP8 ', d); };
const vp8x = (w, h, marcas) => { const d = Buffer.alloc(10); d[0] = marcas; d.writeUIntLE(w - 1, 4, 3); d.writeUIntLE(h - 1, 7, 3); return parte('VP8X', d); };
const url = (b, tipo = 'png') => `data:image/${tipo};base64,${b.toString('base64')}`;
const SECRETO = Buffer.from('GPS 4.60,-74.08');

test('foto: vale por sus bytes, sin ubicación ni nada pegado, y con topes de peso y tamaño', () => {
  for (const [b, tipo, w] of [[png(512, 512), 'image/png', 512], [jpg(640, 480), 'image/jpeg', 640], [webp(vp8(300, 200)), 'image/webp', 300]]) {
    const r = leeFoto(url(b, 'webp')); // aunque diga otra cosa, manda lo que es
    assert.deepEqual([r.error, r.tipo, r.ancho], [undefined, tipo, w]);
    assert.deepEqual(r.bytes, b, 'una foto limpia queda igual');
  }
  for (const [b, limpia] of [
    [Buffer.concat([png(9, 9, [trozo('tEXt', SECRETO), trozo('eXIf', SECRETO)]), SECRETO]), png(9, 9)],
    [Buffer.concat([jpg(9, 9, [seg(0xe1, SECRETO), seg(0xfe, SECRETO)]), SECRETO]), jpg(9, 9)],
    [Buffer.concat([webp(vp8x(9, 9, 0x3c), vp8(9, 9), parte('EXIF', SECRETO), parte('XMP ', SECRETO)), SECRETO]), webp(vp8x(9, 9, 0x10), vp8(9, 9))],
  ]) assert.deepEqual(leeFoto(url(b)).bytes, limpia);
  for (const [v, rx] of [
    [url(png(1025, 10)), /muy grande/], [url(jpg(10, 5000), 'jpeg'), /muy grande/], [url(webp(vp8x(10, 10, 0), vp8(4000, 10)), 'webp'), /muy grande/], [url(webp(vp8x(10, 10, 2), parte('ANIM', SECRETO), parte('ANMF', SECRETO)), 'webp'), /quieta/],
    [url(Buffer.concat([png(9, 9), Buffer.alloc(200 * 1024)])), /pesa/], ['x'.repeat(3_000_000), /pesa/], [url(png(0, 9)), /leer/], [url(png(9, 9).subarray(0, 50)), /leer/], [url(jpg(9, 9).subarray(0, 25), 'jpeg'), /leer/],
    [url(Buffer.from('<svg onload=alert(1)>')), /leer/], [url(Buffer.from('RIFF\x20\0\0\0WEBP<script>', 'latin1')), /leer/], ['data:image/svg+xml;base64,PHN2Zz4=', /JPG/], ['https://malo.example/x.png', /JPG/], [null, /leer/], [{ length: 1 }, /leer/],
  ]) { const r = leeFoto(v); assert.match(r.error ?? '', rx, String(v).slice(0, 60)); assert.equal(r.bytes, undefined); }
});

// ---------- perfil ----------
const OPS = { eq: (x, v) => String(x) === v, lt: (x, v) => x < Number(v), is: (x) => x == null, in: (x, v) => v.slice(1, -1).split(',').includes(String(x)) };
function arma({ cuentas = [], limite = async () => true, cerradas = new Set() } = {}) {
  const T = { oddsy_accounts: cuentas.map((c) => ({ nombre: 'Ana', apodo: 'Anita', avatar: 'a1', avatar_path: null, publico: true, role: 'usuario', terms_version: TERMS_VERSION, ...c })), oddsy_messages: [], oddsy_creators: [{ email: 'jefe@oddsy.co' }] };
  const archivos = new Set(), claves = [];
  const db = { async rest(path, { method = 'GET', body } = {}) {
    const [t, qs] = path.split('?'), q = new URLSearchParams(qs);
    await null; // cede el turno: las peticiones a la vez se entrelazan
    if (method === 'POST') { T[t].push({ id: T[t].length + 1, at: `2026-12-26T00:00:0${T[t].length}Z`, ...body }); return null; }
    const l = T[t].filter((r) => [...q].every(([k, e]) => /^(select|order|limit)$/.test(k) || OPS[e.slice(0, e.indexOf('.'))](r[k], e.slice(e.indexOf('.') + 1))));
    if (method === 'PATCH') { if (body.username && T[t].some((r) => r.username === body.username && !l.includes(r))) throw Object.assign(new Error('No se pudo guardar el seguimiento'), { status: 502 }); l.forEach((r) => Object.assign(r, body)); }
    return structuredClone(q.get('order') === 'id.desc' ? l.reverse().slice(0, Number(q.get('limit'))) : l);
  } };
  const auth = {
    verify: async (t) => (t ? { sub: t, email: `${t}@oddsy.co` } : null), vivo: async (t) => !cerradas.has(t), huella: (s) => `h(${s})`,
    fotos: { n: 0, url: (r) => (r ? `https://fotos/${r}` : null), async sube(b, tipo) { const r = `f${++this.n}.${tipo.split('/')[1]}`; archivos.add(r); return r; }, borra: async (r) => { archivos.delete(r); return true; } },
    usuarios: { libre: async (u, { id } = {}) => { const f = T.oddsy_accounts.find((c) => c.username === u); return !f || f.user_id === id; }, suelta: async () => {}, sugiere: async (u) => [`${u}_1`] },
  };
  const app = createCuenta({ auth, db, rutas: crearPerfil({ limite: async (k, o) => { claves.push(k); return limite(k, o); } }), now: () => 0 });
  const pide = (method, path, yo, body, query = '') => app.handle({ method, path, body, ip: '1.2.3.4', query: new URLSearchParams(query), headers: yo ? { cookie: `${ACCESS_COOKIE}=${yo}` } : {} }).then((r) => [r.status, r.body], (e) => [e.status, { error: e.message, code: e.code }]);
  return { T, archivos, claves, auth, db, post: (p, yo, b = {}) => pide('POST', p, yo, b), get: (p, yo, q) => pide('GET', p, yo, null, q) };
}
const ana = { user_id: 'ana', username: 'ana_77' };

test('perfil: usuario-libre dice si sirve, por qué no, y propone otros', async () => {
  const { get, claves } = arma({ cuentas: [ana] });
  assert.deepEqual(await get('usuario-libre', null, 'u=leo'), [200, { libre: true, motivo: null, sugerencias: [] }]);
  assert.deepEqual(await get('usuario-libre', null, 'u=ANA_77'), [200, { libre: false, motivo: 'Ese usuario ya está en uso.', sugerencias: ['ana_77_1'] }]);
  assert.equal((await get('usuario-libre', 'ana', 'u=ana_77'))[1].libre, true, 'el propio cuenta como libre');
  for (const u of ['', 'ab', 'admin', 'pu7a', 'a%27%20or%201=1', '%F0%9F%94%A5%F0%9F%94%A5']) { const [s, b] = await get('usuario-libre', null, `u=${u}`); assert.deepEqual([s, b.libre], [200, false], u); assert.ok(b.motivo); }
  assert.ok(claves.every((k) => !k.includes('1.2.3.4') || k.includes('h(')), 'la IP no se guarda tal cual');
  assert.equal((await arma({ limite: async () => false }).get('usuario-libre', null, 'u=leo'))[0], 429);
});

test('perfil: se cambia solo lo permitido y solo lo propio', async () => {
  const { T, post } = arma({ cuentas: [ana, { user_id: 'leo', username: 'leo' }] }), [a, l] = T.oddsy_accounts, antes = structuredClone(l);
  assert.equal((await post('perfil', null, { apodo: 'X1' }))[1].code, 'sesion');
  assert.deepEqual(await post('perfil', 'ana', { apodo: '  La   Profe ', publico: false, avatar: 'a7', role: 'creador', user_id: 'leo', avatar_path: 'x', created_at: 1, birthdate: '2000-01-01' }),
    [200, { ok: true, perfil: { username: 'ana_77', nombre: 'Ana', apodo: 'La Profe', avatar: 'a7', foto: null, publico: false } }]);
  assert.deepEqual([a.role, a.avatar_path, a.birthdate, a.created_at], ['usuario', null, undefined, undefined]);
  for (const [b, campo] of [[{ username: 'x' }, 'username'], [{ username: null }, 'username'], [{ apodo: 'hijueputa' }, 'apodo'], [{ nombre: '' }, 'nombre'], [{ avatar: 'a99' }, 'avatar'], [{ publico: 'si' }, 'publico'], [{ username: ['leo2'] }, 'username']]) assert.deepEqual([(await post('perfil', 'ana', b))[0], (await post('perfil', 'ana', b))[1].campo], [400, campo], JSON.stringify(b));
  const [s, b] = await post('perfil', 'ana', { username: 'LEO' });
  assert.deepEqual([s, b.code, b.sugerencias], [409, 'usuario', ['leo_1']]);
  // Los dos piden el mismo a la vez: el índice único deja uno.
  const dos = await Promise.all(['ana', 'leo'].map((yo) => post('perfil', yo, { username: 'unico' })));
  assert.deepEqual(dos.map((x) => x[0]).sort(), [200, 409]);
  Object.assign(l, antes);
  assert.equal((await post('perfil', 'nadie', { apodo: 'Hola' }))[1].code, 'perfil', 'sin cuenta todavía: primero completar el perfil');
  // Cambiar de usuario tiene su propio tope; dejar el mismo no gasta.
  const t = arma({ cuentas: [ana], limite: async (k) => !k.startsWith('usuario-cambio') });
  assert.equal((await t.post('perfil', 'ana', { username: 'ana_77', apodo: 'Ani' }))[0], 200);
  assert.equal((await t.post('perfil', 'ana', { username: 'otra' }))[0], 429);
  assert.equal(t.T.oddsy_accounts[0].username, 'ana_77');
});

test('perfil: la foto nueva borra la anterior, sin huérfanas aunque lleguen varias a la vez', async () => {
  const { T, archivos, post, db } = arma({ cuentas: [ana] }), a = T.oddsy_accounts[0];
  assert.deepEqual((await post('foto', 'ana', { imagen: url(png(9, 9)) }))[1].perfil.foto, 'https://fotos/f1.png');
  await post('foto', 'ana', { imagen: url(jpg(9, 9)) });
  assert.deepEqual([[...archivos], a.avatar_path], [['f2.jpeg'], 'f2.jpeg']);
  const r = await Promise.all([1, 2, 3].map(() => post('foto', 'ana', { imagen: url(png(9, 9)) })));
  assert.deepEqual(r.map((x) => x[0]).sort(), [200, 409, 409]);
  assert.deepEqual([...archivos], [a.avatar_path]);
  assert.deepEqual([(await post('foto', 'ana', { imagen: 'x' }))[1].campo, archivos.size], ['imagen', 1]);
  // La base falla después de subir: la foto subida no se queda y la de antes sigue.
  const rest = db.rest;
  db.rest = async (p, o) => { if (o?.method === 'PATCH') throw Object.assign(new Error('No se pudo guardar el seguimiento'), { status: 502 }); return rest(p, o); };
  const mala = await post('foto', 'ana', { imagen: url(png(9, 9)) });
  assert.deepEqual([mala[0], /seguimiento/.test(mala[1].error), [...archivos]], [502, false, [a.avatar_path]]);
  db.rest = rest;
  assert.equal((await post('foto-quitar', 'ana'))[1].perfil.foto, null);
  assert.deepEqual([archivos.size, a.avatar_path, (await post('foto-quitar', 'ana'))[0]], [0, null, 200]);
  assert.equal((await post('foto', null, { imagen: url(png(9, 9)) }))[0], 401);
  assert.equal((await post('foto', 'nadie', { imagen: url(png(9, 9)) }))[1].code, 'perfil');
});

test('contacto: con o sin cuenta; los mensajes solo los lee quien está en la lista de creadores', async () => {
  const { T, post, get, claves } = arma({ cuentas: [ana, { user_id: 'jefe', username: 'mandamas', role: 'creador' }, { user_id: 'ex', username: 'ex_jefe', role: 'creador' }] });
  for (const [b, campo] of [[{ texto: 'Hola' }, 'texto'], [{ texto: 'a'.repeat(2001), correo: 'a@b.co' }, 'texto'], [{ texto: { a: 1 }, correo: 'a@b.co' }, 'texto'], [{ texto: 'Hola, ayuda' }, 'correo'], [{ texto: 'Hola, ayuda', correo: 'ana' }, 'correo']]) assert.deepEqual([(await post('contacto', null, b))[0], (await post('contacto', null, b))[1].campo], [400, campo]);
  assert.equal(T.oddsy_messages.length, 0);
  assert.deepEqual(await post('contacto', null, { texto: ' Hola\u202e, ayuda\u0000 ', correo: ' Leo@X.co ' }), [200, { ok: true }]);
  await post('contacto', 'ana', { texto: 'Desde mi cuenta', user_id: 'jefe' });
  await post('contacto', 'sin-perfil', { texto: 'Aún sin perfil' });
  assert.deepEqual(T.oddsy_messages.map((m) => [m.user_id, m.contact, m.body]), [[null, 'leo@x.co', 'Hola, ayuda'], ['ana', 'ana@oddsy.co', 'Desde mi cuenta'], [null, 'sin-perfil@oddsy.co', 'Aún sin perfil']]);
  assert.ok(claves.includes('contacto:h(1.2.3.4)') && claves.includes('contacto:ana'));

  const [s, b] = await get('mensajes', 'jefe');
  assert.deepEqual([s, b.sigue, b.filas.map((f) => f.username)], [200, null, [null, 'ana_77', null]]);
  assert.deepEqual(b.filas[1], { id: 2, cuando: '2026-12-26T00:00:01Z', contacto: 'ana@oddsy.co', texto: 'Desde mi cuenta', username: 'ana_77' });
  assert.deepEqual((await get('mensajes', 'jefe', 'desde=2'))[1].filas.map((f) => f.id), [1]);
  assert.equal((await get('mensajes', null))[0], 401);
  for (const yo of ['ana', 'ex']) assert.equal((await get('mensajes', yo))[0], 404, yo); // «ex» conserva el rol guardado pero ya no está en la lista
  assert.equal((await arma({ limite: async () => false }).post('contacto', null, { texto: 'Hola, ayuda', correo: 'a@b.co' }))[0], 429);
});

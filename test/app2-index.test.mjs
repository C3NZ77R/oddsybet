import test from 'node:test';
import assert from 'node:assert/strict';
import { pedir, precalentar } from '../lib/app2/index.mjs';

const T0 = Date.parse('2026-12-27T15:00:00Z'), url = new URL('http://x/api/app/cosa?b=2&a=1');
const caja = () => { const m = new Map(); return { m, cacheGet: async (k) => m.get(k) ?? null, cacheSet: async (k, v) => { m.set(k, v); } }; };
const espera = () => new Promise((r) => setTimeout(r, 5));
const ruta = (armar, mas = {}) => ({ cosa: { cdn: 60, l2: 120, params: ['a', 'b'], armar, ...mas } });

test('app2: guarda, sirve la copia fresca y, ya vieja, la sirve igual mientras la rehace', async () => {
  const db = caja(); let n = 0; const rutas = ruta(async () => ({ n: ++n }));
  assert.deepEqual((await pedir(url, { db, now: T0, rutas })).cuerpo.data, { n: 1 });
  assert.deepEqual([...db.m.keys()], ['app2:cosa?a=1&b=2']);
  assert.deepEqual((await pedir(url, { db, now: T0 + 60_000, rutas })).cuerpo.data, { n: 1 });
  assert.equal(n, 1);
  const vieja = await pedir(url, { db, now: T0 + 600_000, rutas });
  assert.deepEqual(vieja.cuerpo.data, { n: 1 }); assert.equal(vieja.cdn, 10);
  await espera();
  assert.deepEqual(db.m.get('app2:cosa?a=1&b=2').data, { n: 2 });
});
test('app2: lo incompleto sale pero no se guarda, y se rehace por detrás con más plazo', async () => {
  const db = caja(), rutas = ruta(async ({ plazo }) => { if (!plazo) return { n: 1, parcial: true }; await new Promise(setImmediate); return { n: 9 }; });
  const r = await pedir(url, { db, now: T0, rutas });
  assert.equal(r.cuerpo.data.parcial, true); assert.equal(r.cdn, 10); assert.equal(db.m.size, 0);
  await espera();
  assert.deepEqual(db.m.get('app2:cosa?a=1&b=2').data, { n: 9 });
});
test('app2: ruta inexistente o heredada → 404; parámetro inválido → 400; sin base funciona', async () => {
  await assert.rejects(pedir(new URL('http://x/api/app/nada'), { db: null }), (e) => e.status === 404);
  await assert.rejects(pedir(new URL('http://x/api/app/constructor'), { db: null }), (e) => e.status === 404);
  const rutas = ruta(async ({ q }) => ({ liga: q('a', /^\d$/, true) }));
  assert.deepEqual((await pedir(url, { db: null, now: T0, rutas })).cuerpo.data, { liga: '1' });
  await assert.rejects(pedir(new URL('http://x/api/app/cosa?a=zz'), { db: null, rutas }), (e) => e.status === 400);
});
test('app2: un parámetro que la ruta no conoce o repetido no pasa; uno raro no escribe en la copia de otro pedido', async () => {
  const db = caja(), rutas = ruta(async ({ q }) => ({ a: q('a', /^.{1,9}$/) })), va = (qs) => pedir(new URL(`http://x/api/app/cosa?${qs}`), { db, now: T0, rutas });
  for (const qs of ['x=1', 'a=1&basura=2', 'a%3D1%26b=2', 'a=1&a=2', '__proto__=1']) await assert.rejects(va(qs), (e) => e.status === 400, qs);
  assert.equal(db.m.size, 0);
  await va('a=1%26b%3D2');
  assert.deepEqual([...db.m.keys()], ['app2:cosa?a=1%26b%3D2']);
  await va('a=1&b=2'); assert.equal(db.m.size, 2);
});
test('app2: armar datos con parámetros tiene tope por IP; la copia guardada no gasta', async () => {
  const db = caja(), rutas = ruta(async () => ({ n: 1 })); let n = 0; const limite = async () => ++n <= 1, va = (qs) => pedir(new URL(`http://x/api/app/cosa${qs}`), { db, now: T0, rutas, ip: '1.1.1.1', limite });
  await va('?a=1'); await va('?a=1'); assert.equal(n, 1);
  await assert.rejects(va('?a=2'), (e) => e.status === 429);
  await va(''); assert.equal(n, 2);
});
test('app2: lo vacío no se guarda (números al azar llenarían la tabla)', async () => {
  const db = caja(); await pedir(url, { db, now: T0, rutas: ruta(async () => ({ vacio: true })) }); assert.equal(db.m.size, 0);
});
test('app2: precalentar deja listas las tibias, aguanta una que falle y para sin tiempo', async () => {
  const db = caja(), rutas = { ...ruta(async () => ({ n: 1 }), { tibio: ['', '?d=1'] }), mala: { cdn: 1, l2: 1, tibio: true, armar: async () => { throw new Error('caída'); } }, fria: { cdn: 1, l2: 1, armar: async () => assert.fail('no es tibia') } };
  const r = await precalentar({ db, rutas });
  assert.equal(r.ok, 2); assert.deepEqual(r.fallas, ['mala: caída']); assert.equal(db.m.size, 2);
  assert.equal((await precalentar({ db, rutas })).ok, 0, 'lo fresco no se rehace');
  assert.equal((await precalentar({ db: caja(), rutas, left: () => false })).corto, true);
});
test('app2: precalentar empieza por la copia más vieja', async () => {
  const db = caja(), orden = [], de = (n) => ({ cdn: 1, l2: 60, tibio: true, armar: async () => { orden.push(n); return {}; } }), rutas = { a: de('a'), b: de('b'), c: de('c') };
  db.m.set('app2:a?', { at: new Date(T0 - 600_000).toISOString() }); db.m.set('app2:b?', { at: new Date(T0 - 900_000).toISOString() });
  await precalentar({ db, rutas, now: T0 });
  assert.deepEqual(orden, ['c', 'b', 'a']);
});

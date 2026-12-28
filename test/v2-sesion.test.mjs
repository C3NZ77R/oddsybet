import test from 'node:test';
import assert from 'node:assert/strict';

// Lo mínimo de navegador que sesion.js toca al cargar y al preguntar.
const guardado = new Map();
globalThis.localStorage ??= { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => { guardado.set(k, String(v)); }, removeItem: (k) => { guardado.delete(k); } };
const nodo = () => ({ classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, dataset: {}, append() {}, remove() {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
globalThis.document ??= { documentElement: nodo(), body: nodo(), createElement: nodo, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
globalThis.location ??= { hash: '#hoy' };
const { sesion, recuerdaVolver, tomaVolver } = await import('../public/v2/js/sesion.js');
const responde = (status, cuerpo) => { globalThis.fetch = async () => ({ ok: status < 400, status, json: async () => cuerpo }); };

test('sesión: sin red o con el servidor caído no se da por cerrada; solo un 401 dice que no hay', async () => {
  globalThis.fetch = async () => { throw new TypeError('sin red'); };
  assert.equal(await sesion.carga(), null); assert.equal(sesion.sabida, false);
  responde(502, {}); await sesion.carga(); assert.equal(sesion.sabida, false);
  responde(200, { username: 'ana', completo: true }); assert.equal((await sesion.carga()).username, 'ana'); assert.equal(sesion.lista, true);
  globalThis.fetch = async () => { throw new TypeError('sin red'); };
  await assert.rejects(sesion.carga({ fresco: true })); assert.equal(sesion.entro, true, 'un corte no borra lo que ya se sabía');
  responde(401, { code: 'sesion' }); await sesion.carga({ fresco: true }); assert.deepEqual([sesion.sabida, sesion.entro], [true, false]);
});
test('volver a donde iba: sirve desde otra pestaña, una sola vez y por una hora', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  recuerdaVolver('#partido-epl-1'); assert.equal(tomaVolver(), '#partido-epl-1'); assert.equal(tomaVolver(), '#hoy');
  recuerdaVolver('#entrar-crear'); assert.equal(tomaVolver(), '#hoy');
  recuerdaVolver('#partido-epl-1'); t.mock.timers.tick(36e5 + 1); assert.equal(tomaVolver(), '#hoy');
  localStorage.setItem('oddsy2.volver', JSON.stringify({ a: '//otro.sitio', t: Date.now() })); assert.equal(tomaVolver(), '#hoy');
});
test('trae: lo que adelantó entrada.js se usa una vez y solo si no se sabe de una sesión; si falló, se pide', async () => {
  const S = await import('../public/v2/js/sesion.js?adelanto'), U = '/api/cuenta/estrellas', ok = (x) => ({ ok: true, status: 200, json: async () => x }); let pedidos = [];
  globalThis.fetch = async (u) => { pedidos.push(u); return ok(u === '/api/auth/me' ? { username: 'ana', completo: true } : { de: 'red' }); };
  globalThis.oddsyAdelanto = { [U]: Promise.resolve(ok({ de: 'adelanto' })) };
  assert.deepEqual(await S.trae('estrellas'), { de: 'adelanto' }); assert.equal(pedidos.length, 0); assert.deepEqual(await S.trae('estrellas'), { de: 'red' });
  for (const malo of [Promise.reject(new TypeError('sin red')), Promise.resolve({ ok: false, status: 503, json: async () => ({}) })]) { malo.catch(() => {}); globalThis.oddsyAdelanto = { [U]: malo }; assert.deepEqual(await S.trae('estrellas'), { de: 'red' }); }
  await S.sesion.carga(); assert.equal(S.sesion.entro, true); pedidos = [];
  globalThis.oddsyAdelanto = { [U]: Promise.resolve(ok({ de: 'adelanto' })) }; assert.deepEqual(await S.trae('estrellas'), { de: 'red' }, 'con sesión se pregunta de nuevo: el adelanto pudo salir como visitante'); assert.deepEqual(pedidos, [U]);
  delete globalThis.oddsyAdelanto;
});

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

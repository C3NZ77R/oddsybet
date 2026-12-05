import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOverlays } from '../public/overlay.js';

// Historial falso: entradas { state, url }, con popstate y hashchange como los dispara el navegador.
function fake() {
  const entries = [{ state: null, url: '#/a' }];
  let i = 0, q = [], routed = 0;
  const flush = () => { while (q.length) q.shift()(); };
  const hist = {
    get state() { return entries[i].state; },
    get length() { return entries.length; },
    pushState(state, _t, url = entries[i].url) { entries.splice(i + 1, Infinity, { state, url }); i++; },
    replaceState(state, _t, url = entries[i].url) { entries[i] = { state, url }; },
    back() { q.push(() => go(-1)); },
  };
  const hash = (old) => { if (old !== entries[i].url && !ov.hashChanged(old)) routed++; };
  function go(d) { const old = entries[i].url; i += d; ov.popped(); hash(old); flush(); }
  const ov = createOverlays(hist, (fn) => q.push(fn));
  flush();
  return {
    ov, hist, flush,
    back: () => go(-1),
    // Un cambio de hash también dispara popstate en el navegador, antes del hashchange.
    nav(url) { const old = entries[i].url; hist.pushState(null, '', url); ov.popped(); hash(old); flush(); },
    get urls() { return entries.map((e) => e.url + (e.state?.overlay ? '+' : '')); },
    get at() { return i; },
    get routed() { return routed; },
  };
}
const layer = (f, id, log) => { f.ov.open(id, () => log.push(id)); f.flush(); };

test('atrás cierra la capa y se queda en la vista', () => {
  const f = fake(), log = [];
  layer(f, 'slip', log);
  assert.deepEqual(f.urls, ['#/a', '#/a+']);
  f.back();
  assert.deepEqual(log, ['slip']);
  assert.equal(f.at, 0);
  assert.equal(f.ov.size(), 0);
  assert.equal(f.routed, 0);
});

test('cerrar desde la interfaz quita la entrada sin llamar al cierre', () => {
  const f = fake(), log = [];
  layer(f, 'chat', log);
  f.ov.close('chat'); f.flush();
  assert.equal(f.at, 0);
  assert.deepEqual(log, []);
});

test('dos capas: una sola entrada, atrás las cierra de arriba hacia abajo', () => {
  const f = fake(), log = [];
  layer(f, 'slip', log); layer(f, 'chat', log);
  assert.deepEqual(f.urls, ['#/a', '#/a+']);
  f.back();
  assert.deepEqual(log, ['chat']);
  assert.equal(f.at, 1); // la marca se repone para el boleto
  f.back();
  assert.deepEqual(log, ['chat', 'slip']);
  assert.equal(f.at, 0);
});

test('dos capas: cerrar una desde la interfaz conserva la entrada de la otra', () => {
  const f = fake(), log = [];
  layer(f, 'slip', log); layer(f, 'chat', log);
  f.ov.close('slip'); f.flush();
  assert.equal(f.at, 1);
  f.ov.close('chat'); f.flush();
  assert.equal(f.at, 0);
});

test('abrir y cerrar en el mismo turno no toca el historial', () => {
  const f = fake();
  f.ov.open('dd', () => {}); f.ov.close('dd'); f.flush();
  assert.deepEqual(f.urls, ['#/a']);
});

test('navegar con una capa abierta: atrás la cierra en la vista nueva y la entrada vieja se salta', () => {
  const f = fake(), log = [];
  layer(f, 'chat', log);
  f.nav('#/b');
  assert.deepEqual(f.urls, ['#/a', '#/a+', '#/b', '#/b+']);
  assert.equal(f.routed, 1);
  f.back();
  assert.deepEqual(log, ['chat']);
  assert.equal(f.at, 2);
  assert.equal(f.routed, 1);
  f.back(); // cae en '#/a+' sin capas y sigue sola hasta '#/a'
  assert.equal(f.at, 0);
  assert.equal(f.routed, 2);
});

test('clic que cierra la capa y navega: no se deshace la navegación', () => {
  const f = fake();
  layer(f, 'dd', []);
  f.ov.close('dd'); // el cierre queda aplazado
  f.nav('#/b');
  assert.equal(f.at, 2);
  assert.deepEqual(f.urls, ['#/a', '#/a+', '#/b']);
});

test('la vista cambia su URL con la capa abierta: al cerrar no se vuelve a montar y la URL queda', () => {
  for (const how of ['back', 'ui']) {
    const f = fake(), log = [];
    layer(f, 'dd', log);
    f.hist.replaceState(f.hist.state, '', '#/a?f=1'); // como props.js al cambiar un filtro
    if (how === 'back') f.back(); else { f.ov.close('dd'); f.flush(); }
    assert.equal(f.at, 0);
    assert.deepEqual(f.urls.slice(0, 1), ['#/a?f=1']);
    assert.equal(f.routed, 0);
    f.nav('#/b'); // la siguiente navegación sí monta
    assert.equal(f.routed, 1);
  }
});

test('recarga sobre una entrada de capa: vuelve a la de la vista', () => {
  const f = fake();
  layer(f, 'slip', []);
  const g = createOverlays(f.hist, (fn) => fn()); // página nueva, mismo historial
  assert.equal(g.size(), 0);
  f.flush();
  assert.equal(f.at, 0);
});

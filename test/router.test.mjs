import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHash, serialize, sameRoute, withParams, createRouter } from '../public/router.js';
import { tabParam } from '../public/nav.js';
import { kindOf } from '../public/transitions.js';

// ---------- serializar / parsear ----------
test('parseHash: liga, vista, detalle y parámetros', () => {
  assert.deepEqual(parseHash('#/nba/games/401?tab=player&date=20261219'), { league: 'nba', view: 'games', id: '401', params: { tab: 'player', date: '20261219' } });
  assert.deepEqual(parseHash('#/laliga/picks'), { league: 'laliga', view: 'picks', id: null, params: {} });
  assert.deepEqual(parseHash(''), { league: null, view: null, id: null, params: {} });
});

test('parseHash: las rutas sin liga de siempre siguen valiendo', () => {
  assert.deepEqual(parseHash('#/tennis-player/123?tour=wta'), { league: null, view: 'tennis-player', id: '123', params: { tour: 'wta' } });
  assert.deepEqual(parseHash('#/share?p=abc'), { league: null, view: 'share', id: null, params: { p: 'abc' } });
  assert.equal(parseHash('#/mis-apuestas').view, 'mis-apuestas');
});

test('parseHash: un id codificado (la clave de un prop) se decodifica entero', () => {
  const key = JSON.stringify({ a: 1, p: 'Luka Dončić', s: 'pts', l: 28.5, o: 'Over', g: '40?1' });
  const s = parseHash(`#/nba/props/${encodeURIComponent(key)}?w=l10`);
  assert.equal(s.id, key);
  assert.deepEqual(s.params, { w: 'l10' });
  assert.equal(parseHash('#/nba/games/%E0%A4%A').id, '%E0%A4%A'); // mal codificado: se deja como viene
});

test('serialize es la inversa de parseHash', () => {
  for (const h of ['#/nba/games', '#/nba/games/401?tab=player', '#/atp/games/ls123?date=20261219', '#/tennis-player/55?tour=wta', '#/epl/props?sort=edge&dir=asc&q=de+bruyne']) {
    assert.equal(serialize(parseHash(h)), h);
  }
  const key = JSON.stringify({ a: null, p: 'A/B ?', l: 0.5 });
  assert.equal(parseHash(serialize({ league: 'nba', view: 'props', id: key, params: {} })).id, key);
});

test('serialize: los parámetros vacíos no se escriben', () => {
  assert.equal(serialize({ league: 'nba', view: 'games', params: { date: null, soon: '', tab: false, sport: undefined, n: 0 } }), '#/nba/games?n=0');
  assert.equal(serialize({ league: null, view: 'tennis-rankings' }), '#/tennis-rankings');
});

test('withParams conserva la ruta tal cual y sameRoute ignora los parámetros', () => {
  assert.equal(withParams('#/nba/props/%7B%22a%22%3A1%7D?x=1', { y: 2 }), '#/nba/props/%7B%22a%22%3A1%7D?y=2');
  assert.equal(withParams('#/nba/games?date=1', {}), '#/nba/games');
  assert.ok(sameRoute(parseHash('#/nba/games?date=1'), parseHash('#/nba/games')));
  assert.ok(!sameRoute(parseHash('#/nba/games/1'), parseHash('#/nba/games')));
});

// ---------- historial falso: entradas { state, url } con hashchange como lo dispara el navegador ----------
function fakeWin(start = '#/nba/picks') {
  const entries = [{ state: null, url: start }];
  let i = 0;
  const subs = [];
  const fire = (oldURL) => { for (const fn of subs) fn({ oldURL, newURL: entries[i].url }); };
  const go = (d) => { const old = entries[i].url; i += d; if (entries[i].url !== old) fire(old); };
  const win = {
    location: {
      get hash() { return entries[i].url; },
      set hash(v) { const old = entries[i].url; if (v === old) return; entries.splice(i + 1, Infinity, { state: null, url: v }); i++; fire(old); },
      replace(v) { const old = entries[i].url; entries[i] = { state: null, url: v }; if (v !== old) fire(old); },
    },
    history: {
      get state() { return entries[i].state; },
      get length() { return entries.length; },
      pushState(state, _t, url = entries[i].url) { entries.splice(i + 1, Infinity, { state, url }); i++; },
      replaceState(state, _t, url = entries[i].url) { entries[i] = { state, url }; },
      back() { go(-1); },
      forward() { go(1); },
    },
    addEventListener(type, fn) { if (type === 'hashchange') subs.push(fn); },
  };
  return { win, urls: () => entries.map((e) => e.url), at: () => i };
}
function setup(start, opts) {
  const f = fakeWin(start);
  const r = createRouter(f.win, opts);
  const routed = [], seen = [];
  r.onRoute((s, _p, info) => routed.push(`${serialize(s)} ${info.direction}`));
  return { ...f, r, routed, seen };
}

test('navigate: con hash, con objeto y reemplazando', () => {
  const { r, routed, urls } = setup();
  assert.equal(r.navigate('#/nba/games'), true);
  assert.equal(r.navigate('/nba/games'), false); // ya se estaba ahí
  r.navigate({ id: '401', params: { tab: 'player' } });
  assert.equal(r.getState().hash, '#/nba/games/401?tab=player');
  r.navigate({ league: 'epl', view: 'picks' }, { replace: true });
  assert.deepEqual(urls(), ['#/nba/picks', '#/nba/games', '#/epl/picks']);
  assert.deepEqual(routed, ['#/nba/games push', '#/nba/games/401?tab=player push', '#/epl/picks replace']);
  r.navigate({ params: { date: '20261220' } }); // solo parámetros: misma pantalla
  assert.deepEqual(r.getState(), { league: 'epl', view: 'picks', id: null, params: { date: '20261220' }, hash: '#/epl/picks?date=20261220' });
});

test('atrás y adelante: cierran y reabren el detalle, con su sentido', () => {
  const { r, win, routed } = setup('#/nba/games');
  r.navigate('#/nba/games/401');
  win.history.back();
  assert.equal(r.getState().id, null);
  assert.equal(r.direction, 'back');
  win.history.forward();
  assert.equal(r.getState().id, '401');
  assert.deepEqual(routed, ['#/nba/games/401 push', '#/nba/games back', '#/nba/games/401 forward']);
});

test('setParam reemplaza la entrada: no llena el historial ni vuelve a montar la vista', () => {
  const { r, routed, urls } = setup('#/nba/games');
  const got = [];
  r.onChange((s, prev, info) => got.push([s.params, prev.params, info.routeChanged, info.programmatic]));
  r.setParam('date', '20261220');
  r.setParams({ sort: 'hora', date: null });
  assert.equal(r.setParam('sort', 'hora'), false); // sin cambio
  assert.deepEqual(urls(), ['#/nba/games?sort=hora']);
  assert.deepEqual(routed, []);
  assert.deepEqual(got, [[{ date: '20261220' }, {}, false, true], [{ sort: 'hora' }, { date: '20261220' }, false, true]]);
});

test('setParam con push: atrás lo deshace (cerrar una hoja) y la vista que escucha no se vuelve a montar', () => {
  const { r, win, routed, urls } = setup('#/nba/props');
  const sheets = [];
  const off = r.onChange((s) => { sheets.push(s.params.sheet ?? null); return true; });
  r.setParam('sheet', 'filtros', { push: true });
  assert.deepEqual(urls(), ['#/nba/props', '#/nba/props?sheet=filtros']);
  win.history.back();
  assert.deepEqual(sheets, ['filtros', null]);
  assert.deepEqual(routed, []);
  // Sin nadie que lo aplique, atrás/adelante sobre parámetros vuelve a montar la vista desde la URL.
  off();
  win.history.forward();
  assert.deepEqual(routed, ['#/nba/props?sheet=filtros forward']);
});

test('un cambio de parámetros escrito a mano o desde un enlace monta de nuevo si nadie lo aplica', () => {
  const { r, win, routed } = setup('#/nba/games');
  win.location.hash = '#/nba/games?date=20261221';
  assert.deepEqual(routed, ['#/nba/games?date=20261221 push']);
  r.onChange(() => true);
  win.location.hash = '#/nba/games?date=20261222';
  assert.equal(routed.length, 1);
});

test('canGoBack / back: «volver» es un atrás de verdad solo si la pantalla anterior es esa', () => {
  const { r, urls, at } = setup('#/nba/games');
  r.setParam('date', '20261220');
  assert.equal(r.canGoBack('#/nba/games'), false); // entrada directa: no hay nada detrás
  r.navigate('#/nba/games/401');
  assert.equal(r.canGoBack('#/nba/games'), true); // la lista, aunque con otra fecha
  assert.equal(r.canGoBack('#/nba/picks'), false);
  assert.equal(r.back('#/nba/games'), true);
  assert.equal(r.getState().hash, '#/nba/games?date=20261220');
  assert.equal(at(), 0);
  // Detalle abierto desde un enlace compartido: volver navega a la lista (entrada nueva).
  const d = setup('#/nba/games/401');
  assert.equal(d.r.back('#/nba/games'), false);
  assert.deepEqual(d.urls(), ['#/nba/games/401', '#/nba/games']);
  assert.equal(urls().length, 2);
});

test('la posición sobrevive a una recarga (history.state.nav) y los hashchange de capas se descartan', () => {
  const f = fakeWin('#/nba/games');
  const a = createRouter(f.win);
  a.navigate('#/nba/games/401');
  assert.equal(f.win.history.state.nav, 1);
  // Recarga: enrutador nuevo sobre el mismo historial.
  const g = { ...f.win, addEventListener() {} };
  const dirs = [];
  let skip = false;
  const subs = [];
  g.addEventListener = (t, fn) => subs.push(fn);
  const b = createRouter(g, { skip: () => skip });
  b.onRoute((_s, _p, info) => dirs.push(info.direction));
  assert.equal(b.canGoBack('#/nba/games'), false); // tras recargar no se sabe qué hay detrás
  f.win.history.replaceState({ nav: 0 }, '', '#/nba/games'); // como si se hubiera ido atrás
  subs[0]({});
  assert.deepEqual(dirs, ['back']);
  skip = true;
  subs[0]({});
  assert.deepEqual(dirs, ['back']);
});

test('una vista que falla al escuchar no rompe la navegación', () => {
  const { r, routed } = setup('#/nba/games');
  const err = console.error;
  console.error = () => {};
  try {
    r.onChange(() => { throw new Error('boom'); });
    r.navigate('#/nba/picks');
  } finally { console.error = err; }
  assert.equal(routed.length, 1);
});

// ---------- pestañas en la URL y tipo de transición ----------
test('tabParam: la primera pestaña no se escribe; alias y data-url-param', () => {
  assert.deepEqual(tabParam({ id: 'gmm-t-lines', index: 0 }), { name: 'tab', value: null, raw: 'lines' });
  assert.deepEqual(tabParam({ id: 'gmm-t-player', index: 1 }), { name: 'tab', value: 'player', raw: 'player' });
  assert.deepEqual(tabParam({ id: 'gms-t-lineup', index: 1 }), { name: 'panel', value: 'lineup', raw: 'lineup' });
  assert.deepEqual(tabParam({ id: 'x', index: 2, listParam: 'vista', value: 'tabla' }), { name: 'vista', value: 'tabla', raw: 'tabla' });
  assert.equal(tabParam({ id: 'sin-patron', index: 1 }), null);
});

test('kindOf: tarjeta → detalle, volver y cambio de sección', () => {
  assert.equal(kindOf({ direction: 'push', toDetail: true, hero: true }), 'hero');
  assert.equal(kindOf({ direction: 'push', toDetail: true }), 'forward');
  assert.equal(kindOf({ direction: 'back', fromDetail: true }), 'back');
  assert.equal(kindOf({ direction: 'back' }), 'tab');
  assert.equal(kindOf({ direction: 'push' }), 'tab');
});

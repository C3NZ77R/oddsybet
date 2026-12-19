import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSlots, firstReady, pickKey, tally } from '../public/progressive.js';
import { skeleton, skeletonFor, SKELETON_KINDS } from '../public/skeleton.js';

const defer = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };
const tick = () => new Promise((r) => setImmediate(r));
const S = (key, status, value = null) => ({ key, status, value });

test('createSlots: cada hueco avisa al llegar, en el orden en que responde, y conserva el orden de las claves', async () => {
  const d = { a: defer(), b: defer(), c: defer() }, seen = [];
  const slots = createSlots(['a', 'b', 'c'], (k) => d[k].p, (s, all) => seen.push(`${s.key}:${s.status}|${all.map((x) => x.status[0]).join('')}`));
  slots.start();
  d.c.res([3]); await tick();
  d.a.rej(new Error('x')); await tick();
  assert.deepEqual(seen, ['c:ok|ppo', 'a:error|epo']);
  assert.equal(slots.settled(), false);
  d.b.res([]); await tick();
  assert.equal(slots.settled(), true);
  assert.deepEqual(slots.list().map((s) => s.key), ['a', 'b', 'c']);
  assert.equal(slots.get('a').error.message, 'x');
});

test('createSlots.retry: solo vuelve a pedir ese hueco, sin caché, y avisa que está pendiente', async () => {
  const calls = [], seen = [];
  let fail = true;
  const slots = createSlots(['a', 'b'], async (k, opts) => { calls.push([k, opts.fresh ?? false]); if (k === 'a' && fail) throw new Error('caída'); return [k]; }, (s) => seen.push(`${s.key}:${s.status}`));
  await slots.start();
  fail = false;
  const p = slots.retry('a');
  assert.equal(slots.get('a').status, 'pending');
  await p;
  assert.deepEqual(calls, [['a', false], ['b', false], ['a', true]]);
  assert.deepEqual(seen.slice(-2), ['a:pending', 'a:ok']);
  assert.deepEqual(slots.get('b').value, ['b']);
  assert.equal(await slots.retry('zzz'), null);
});

test('createSlots: la respuesta vieja de un hueco reintentado no pisa a la nueva', async () => {
  const first = defer(), second = defer();
  let n = 0;
  const slots = createSlots(['a'], () => (n++ ? second.p : first.p));
  slots.start();
  const p = slots.retry('a');
  second.res(['nuevo']); await p;
  first.res(['viejo']); await tick();
  assert.deepEqual(slots.get('a').value, ['nuevo']);
});

test('firstReady: el primer día con partidos, sin esperar a los de después y sin saltar luego', () => {
  assert.equal(firstReady([S('d0', 'pending'), S('d1', 'ok', [1])]), null); // hoy aún no responde
  assert.equal(firstReady([S('d0', 'ok', [1]), S('d1', 'pending')]), 'd0'); // hoy llegó: no se espera a nadie
  assert.equal(firstReady([S('d0', 'ok', []), S('d1', 'error'), S('d2', 'ok', [1]), S('d3', 'pending')]), 'd2');
  assert.equal(firstReady([S('d0', 'ok', []), S('d1', 'error')]), undefined);
});

test('pickKey: la fecha de la URL manda si trae partidos', () => {
  const slots = [S('d0', 'ok', [1]), S('d1', 'pending'), S('d2', 'ok', [])];
  assert.equal(pickKey(slots, 'd1'), null); // se espera a ese día
  assert.equal(pickKey(slots, 'd0'), 'd0');
  assert.equal(pickKey(slots, 'd2'), 'd0'); // vino vacío: el primero con partidos
  assert.equal(pickKey(slots, 'no-existe'), 'd0');
  assert.equal(pickKey(slots, null), 'd0');
});

test('tally resume pendientes, fallidas, vacías y con contenido', () => {
  assert.deepEqual(tally([S('a', 'ok', [1]), S('b', 'ok', []), S('c', 'error'), S('d', 'pending')]), { pending: ['d'], failed: ['c'], empty: ['b'], full: ['a'] });
});

test('skeleton: cada tipo devuelve HTML con estado para lectores de pantalla y sin texto ajeno', () => {
  for (const k of SKELETON_KINDS) {
    const html = String(skeleton(k));
    assert.match(html, new RegExp(`^<div class="sk sk-${k}" role="status" aria-busy="true"><span class="sk-sr">Cargando…</span>`));
    assert.ok(html.includes('sk-b'), k);
  }
  assert.match(String(skeleton('no-existe')), /class="sk sk-rows"/);
  assert.equal(String(skeleton('games', { count: 3 })).split('sk-game"').length - 1, 3);
  assert.equal(String(skeleton('games', { count: 999 })).split('sk-game"').length - 1, 24);
  assert.ok(!String(skeleton('rows', { label: '<img onerror=x>' })).includes('<img'));
});

test('skeletonFor: la forma que le toca a cada ruta', () => {
  assert.equal(skeletonFor('games'), 'games-view');
  assert.equal(skeletonFor('games', true), 'game');
  assert.equal(skeletonFor('props', true), 'prop');
  assert.equal(skeletonFor('picks'), 'picks');
  assert.equal(skeletonFor('otra'), 'rows');
});

// Cliente del API: los game logs pedidos en el mismo tick salen en una sola petición a /api/gamelogs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../public/api.js';

test('api: game logs del mismo tick van juntos y un jugador sin log rechaza solo su promesa', async () => {
  const real = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    return new Response(JSON.stringify({ source: 'espn', data: { 1: { games: [1] }, 2: { games: [2] }, 3: null } }));
  };
  try {
    const [a, b, a2, c] = await Promise.allSettled([api.gamelog('nba', 1), api.gamelog('nba', 2), api.gamelog('nba', '1'), api.gamelog('nba', 3)]);
    assert.equal(urls.length, 1);
    assert.equal(urls[0], '/api/gamelogs?league=nba&ids=1%2C2%2C3&pack=1');
    assert.deepEqual(a.value, { source: 'espn', data: { games: [1] } });
    assert.deepEqual(b.value.data, { games: [2] });
    assert.equal(a2.value, a.value);
    assert.equal(c.status, 'rejected');
  } finally { globalThis.fetch = real; }
});

// Responde { source, data: n } contando las llamadas; devuelve la lista de URLs pedidas.
function fakeFetch() {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    return new Response(JSON.stringify({ source: 'espn', data: urls.length }));
  };
  return urls;
}

test('api: sin URLSearchParams.size (Safari ≤16, Chrome <113) la URL conserva sus parámetros', async () => {
  const real = globalThis.fetch;
  const size = Object.getOwnPropertyDescriptor(URLSearchParams.prototype, 'size');
  delete URLSearchParams.prototype.size;
  const urls = fakeFetch();
  try {
    await api.games('nba', '20260101');
    assert.equal(urls[0], '/api/games?league=nba&date=20260101');
  } finally {
    globalThis.fetch = real;
    if (size) Object.defineProperty(URLSearchParams.prototype, 'size', size);
  }
});

test('api: la caché vence a los 60 s', async () => {
  const real = globalThis.fetch, now = Date.now;
  const urls = fakeFetch();
  let t = 1e12;
  Date.now = () => t;
  try {
    await api.get('/api/ttl');
    await api.get('/api/ttl');
    assert.equal(urls.length, 1);
    t += 61_000;
    await api.get('/api/ttl');
    assert.equal(urls.length, 2);
  } finally { globalThis.fetch = real; Date.now = now; }
});

test('api: la caché guarda a lo sumo 200 respuestas y saca primero la más vieja', async () => {
  const real = globalThis.fetch;
  const urls = fakeFetch();
  try {
    for (let i = 0; i <= 200; i++) await api.get('/api/cap', { i });
    assert.equal(urls.length, 201);
    await api.get('/api/cap', { i: 200 }); // la más nueva sigue en caché
    assert.equal(urls.length, 201);
    await api.get('/api/cap', { i: 0 }); // la primera salió
    assert.equal(urls.length, 202);
  } finally { globalThis.fetch = real; }
});

test('api: una petición colgada se corta a los 15 s con un error claro', async (t) => {
  const real = globalThis.fetch;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.fetch = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('abort'))));
  try {
    const p = api.get('/api/colgada', {}, { fresh: true });
    t.mock.timers.tick(15_000);
    await assert.rejects(p, /tardó demasiado/);
  } finally { globalThis.fetch = real; }
});

test('api: las respuestas compactas (?pack=1) se abren con los mismos datos', async () => {
  const { readFileSync } = await import('node:fs');
  const { normGamelog, buildGameLog } = await import('../lib/espn.mjs');
  const { STATS, statOf, pack, unpack, packLog, unpackLog } = await import('../public/stats.js');
  const wire = (x) => JSON.parse(JSON.stringify(x));
  const rows = [{ id: 'a', line: 1.5, athleteId: null, books: [{ key: 'oddsy', price: 1.9 }] }, { id: 'b', line: 0.5, athleteId: '7', books: [] }];
  assert.deepEqual(unpack(wire(pack(rows))), rows);
  assert.deepEqual(unpack(rows), rows); // respuesta vieja, sin compactar
  assert.deepEqual(unpack(wire(pack([]))), []);
  const log = buildGameLog({ id: '1', name: 'X' }, 'basketball', [normGamelog(JSON.parse(readFileSync(new URL('./fixtures/gamelog-nba.json', import.meta.url))), 'basketball')]);
  const back = unpackLog(wire(packLog(log, 'basketball')));
  assert.ok(log.games.length > 0 && back.games.length === log.games.length);
  const { games, ...head } = log, { games: games2, ...head2 } = back;
  assert.deepEqual(head2, head);
  games.forEach((g, i) => {
    const { stats, ...meta } = g, { stats: stats2, ...meta2 } = games2[i];
    assert.deepEqual(meta2, meta);
    for (const d of STATS.basketball) assert.equal(statOf('basketball', d.key, stats2), statOf('basketball', d.key, stats)); // las derivadas se recalculan igual
    assert.equal(stats2.min, stats.min);
  });
  assert.equal(unpackLog(log), log);
  assert.equal(packLog(null, 'basketball'), null);
});

test('api: toma una vez la respuesta que boot.js adelantó; tras clear() pide sin caché', async () => {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push([url, init?.cache]); return new Response(JSON.stringify({ source: 'espn', data: 'red' })); };
  globalThis.oddsyEarly = new Map([['/api/record?league=zz', { at: Date.now(), res: Promise.resolve(new Response(JSON.stringify({ source: 'oddsy', data: 'adelantada' }))) }]]);
  try {
    assert.equal((await api.get('/api/record', { league: 'zz' })).data, 'adelantada');
    assert.equal(calls.length, 0);
    assert.equal(globalThis.oddsyEarly.size, 0); // se usa una sola vez
    api.clear();
    assert.equal((await api.get('/api/record', { league: 'zz' })).data, 'red');
    assert.deepEqual(calls, [['/api/record?league=zz', 'no-cache']]);
  } finally { globalThis.fetch = real; delete globalThis.oddsyEarly; }
});

// Las fallas que encontró la auditoría del servidor (diciembre de 2026): una prueba por cada una. Sin red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { app, handler } from '../server.mjs';
import * as espn from '../lib/espn.mjs';
import { createDb, mismasClaves } from '../lib/db.mjs';
import { pedir } from '../lib/app2/index.mjs';
import { partirClave } from '../lib/app2/comun.mjs';
import { estrellasPorJugar, olvidaCopias, sinEstrella } from '../lib/cuenta/oculta.mjs';
import { califica, tardeEnEspn } from '../lib/cuenta/predicciones.mjs';
import { createCuenta } from '../lib/cuenta/index.mjs';
import { marcadorDe } from '../lib/picklog.mjs';

const conFetch = async (f, fn) => { const real = globalThis.fetch; globalThis.fetch = f; espn.sources?.clear?.(); try { return await fn(); } finally { globalThis.fetch = real; } };
const dice = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
const pide = async (fn, url) => { const r = { head: {} }; await fn({ method: 'GET', url, headers: {}, socket: {} }, { writeHead(s, h = {}) { r.status = s; Object.assign(r.head, h); return this; }, end(b) { r.body = b; return this; }, once() {} }); return r; };

test('apuesta mixta: todas las filas llevan las mismas claves, con el valor de la tabla donde no se admite null', async () => {
  const nba = { gameId: '401', league: 'nba', market: 'ml', side: 'home', label: 'Gana Nuggets', status: 'pendiente', state: { a: 1 } }, ajena = { market: 'other', label: 'Gana Millonarios', status: 'no_seguida' };
  const [a, b] = mismasClaves([nba, ajena]);
  assert.deepEqual(Object.keys(a), Object.keys(b));
  assert.deepEqual(b, { league: 'nba', gameId: null, market: 'other', side: null, label: 'Gana Millonarios', status: 'no_seguida', state: {} });
  const cuerpos = [], db = createDb({ url: 'https://x.supabase.co', key: 'k', fetch: async (u, i) => { cuerpos.push(JSON.parse(i.body)); return dice([{ id: 'b1' }]); } });
  await db.createBet('d', {}, [nba, ajena]);
  assert.deepEqual(cuerpos[1].map((f) => Object.keys(f).join()), Array(2).fill('bet_id,league,game_id,market,side,label,status,state'));
});

test('una dirección que no se entiende responde 400 y el servidor sigue vivo', async () => {
  for (const url of ['//', 'http://[']) for (const fn of [app, handler]) assert.equal((await pide(fn, url)).status, 400, url);
  assert.equal((await pide(handler, '/p/noexiste/picks')).head.location, '/');
});

test('fuente caída: la copia completa aguanta 10 minutos; después sale lo que sí cargó, y lo completo la reemplaza', async () => {
  const m = new Map(), db = { cacheGet: async (k) => m.get(k) ?? null, cacheSet: async (k, v) => { m.set(k, v); } }, T = Date.parse('2026-12-27T15:00:00Z'), url = new URL('http://x/api/app/cosa');
  let sale = { n: 1 }; const rutas = { cosa: { cdn: 60, l2: 120, armar: async () => sale } }, ve = async (min) => { const r = await pedir(url, { db, now: T + min * 60_000, rutas }); await new Promise((ok) => setTimeout(ok, 5)); return r; };
  await ve(0); sale = { n: 2, parcial: true };
  assert.equal((await ve(5)).cuerpo.data.n, 1); assert.equal([...m.values()][0].data.n, 1, 'a los 5 minutos no se pisa');
  await ve(11); const r = await ve(11.1);
  assert.deepEqual(r.cuerpo.data, { n: 2, parcial: true }); assert.equal(r.cdn, 10);
  sale = { n: 3 }; await ve(12); assert.deepEqual((await ve(12.1)).cuerpo.data, { n: 3 });
});

test('la estrella no sale en /api/picks: el partido queda con la que sigue; lo demás no se toca', async () => {
  const picks = [{ market: 'ml', name: 'Visitante', p: 0.7, featured: true }, { market: 'ou', name: 'Más', line: 220.5, p: 0.56 }], body = { source: 'x', data: [{ gameId: '1', picks, value: [picks[0]] }, { gameId: '2', picks }] };
  const db = (pick) => ({ rest: async () => [{ league: 'nba', game_id: '1', pick }] });
  const sin = sinEstrella(body, 'nba', await estrellasPorJugar(db({ mercado: 'ml', seleccion: 'Visitante' })));
  assert.deepEqual(sin.data[0], { gameId: '1', picks: [{ ...picks[1], featured: true }], value: [] });
  assert.equal(sin.data[1], body.data[1]);
  assert.equal(sinEstrella(body, 'nba', await estrellasPorJugar(db({ mercado: 'ou', seleccion: 'Menos', linea: 221.5 }))).data[0].picks.length, 1, 'con línea se esconde el mercado entero');
  assert.deepEqual(sinEstrella(body, 'nba', await estrellasPorJugar(db({}))).data[0].picks, [], 'si no se entiende cuál es, ninguna');
  assert.equal(sinEstrella(body, 'wnba', await estrellasPorJugar(db({ mercado: 'ml', seleccion: 'Visitante' }))).data[0].picks.length, 2, 'es de otra liga');
  assert.equal((await estrellasPorJugar({ rest: async () => { throw new Error('caída'); } })).size, 1, 'si la base falla, las últimas que se vieron');
  assert.equal(sinEstrella(body, 'nba', await estrellasPorJugar(null)), body);
  const botadas = []; await olvidaCopias({ rest: async (r, { method }) => { botadas.push(`${method} ${r}`); } });
  assert.ok(botadas.includes('DELETE api_cache?key=like.app2:partidos*'));
});

test('el marcador que se muestra es el que decidió: a los 90, y ninguno si no se jugó', () => {
  const copa = { home: 1, away: 2, reg: [0, 0], aet: true, name: 'STATUS_FINAL_AET' };
  assert.equal(marcadorDe('soccer', copa), '0-0');
  assert.equal(marcadorDe('soccer', { ...copa, reg: null }), null);
  assert.deepEqual(califica('soccer', 'visitante', copa), { estado: 'perdida', marcador: '0-0' });
  assert.equal(marcadorDe('basketball', { home: 0, away: 0, name: 'STATUS_POSTPONED' }), null);
  assert.equal(marcadorDe('basketball', { home: 120, away: 118, name: 'STATUS_FINAL' }), '120-118');
  assert.equal(marcadorDe('tennis', { sets: [[6, 4], [2, 1]], retired: true }), '6-4 2-1');
});

test('ESPN pone en el día siguiente lo de las 11 de la noche, solo en horario de verano', () => {
  assert.equal(tardeEnEspn('2027-06-11T04:30:00Z', '20270610'), true); // 11:30 p. m. en Bogotá, 12:30 a. m. en Nueva York
  assert.equal(tardeEnEspn('2027-06-11T01:00:00Z', '20270610'), false);
  assert.equal(tardeEnEspn('2026-12-28T04:30:00Z', '20261227'), false);
});

test('un partido solo se abre con su liga, y un id de otra fuente no existe', async () => {
  const json = { ...JSON.parse(readFileSync(new URL('./fixtures/summary-laliga.json', import.meta.url), 'utf8')) };
  const con = (slug) => ({ ...json, header: { ...json.header, league: { ...json.header.league, slug } } });
  await conFetch(async () => dice(con('eng.1')), async () => {
    await assert.rejects(espn.getEvent('laliga', '99000001'), { status: 404 });
    assert.equal((await espn.getEvent('epl', '99000002')).league, 'epl');
  });
  assert.equal(partirClave('epl-ls123'), null); assert.deepEqual(partirClave('challenger-ls123'), { liga: 'challenger', id: 'ls123' });
});

test('jugador sin historial en ESPN: ficha con cero partidos; si tampoco hay perfil, no existe', async () => {
  const perfil = JSON.parse(readFileSync(new URL('./fixtures/athlete-nba.json', import.meta.url), 'utf8'));
  await conFetch(async (u) => (/gamelog/.test(u) ? dice({}, 400) : /990001/.test(u) ? dice(perfil) : dice({}, 404)), async () => {
    const r = await espn.getGamelog('nba', '990001');
    assert.deepEqual(r.games, []); assert.ok(r.athlete.name);
    await assert.rejects(espn.getGamelog('nba', '990002'), { status: 404 });
  });
});

test('escribir en la cuenta pide la sesión abierta; leer, no; y si no se puede preguntar, vale la firma', async () => {
  let viva = false; const auth = { verify: async () => ({ sub: 'u1' }), vivo: async () => viva }, db = { rest: async () => [{ user_id: 'u1', username: 'ana' }] };
  const c = createCuenta({ auth, db, rutas: { 'POST algo': async () => ({ ok: true }), 'GET algo': async () => ({ ok: true }) } }), va = (method) => c.handle({ method, path: 'algo', query: new URLSearchParams(), headers: { cookie: 'x=1' } });
  await assert.rejects(va('POST'), (e) => e.status === 401 && e.code === 'sesion');
  assert.equal((await va('GET')).status, 200);
  viva = null; assert.equal((await va('POST')).status, 200);
  viva = true; assert.equal((await va('POST')).status, 200);
});

// Fútbol: los partidos que el jugador vio desde la banca no son una muestra de lo que hace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { enCero, marcaBanca } from '../lib/alineacion.mjs';
import { getProps, played, playerProps } from '../lib/props.mjs';
import { sources } from '../lib/espn.mjs';

const VACIA = { goals: 0, assists: 0, shots: 0, sot: 0, fc: 0, fs: 0, off: 0, yc: 0, rc: 0 };
const dia = (i) => new Date(Date.UTC(2026, 10, 30 - i)).toISOString();
const juego = (i, stats, mas = {}) => ({ eventId: `e${i}`, teamId: '10', date: dia(i), minutes: null, stats: { ...VACIA, ...stats }, ...mas });
const ctx = { league: 'epl', gameId: 'g1', start: '2026-12-20T15:00Z', team: 'ARS', opp: 'CHE' };
const sub = (min) => ({ didSub: true, clock: { displayValue: `${min}'` } }), no = { didSub: false };
const claves = (ps) => ps.map((p) => [p.id, p.p, p.mean, p.n]);

test('props de fútbol: sumar partidos en la banca (todo en cero, sin minutos) no cambia ni la línea ni la probabilidad', () => {
  const jugados = Array.from({ length: 14 }, (_, i) => juego(i, { shots: 1 + (i % 3), fs: 1, goals: i % 5 ? 0 : 1 }));
  const banca = Array.from({ length: 12 }, (_, i) => juego(20 + i, {}));
  const de = (games) => claves(playerProps({ athlete: { id: '9', name: 'Delantero', pos: 'F' }, games }, 'soccer', ctx));
  assert.ok(de(jugados).length > 0);
  assert.deepEqual(de([...banca, ...jugados]), de(jugados));
  assert.ok(enCero(VACIA) && !enCero({ ...VACIA, fs: 1 }) && !enCero({ pts: 0 }) && !enCero(undefined));
});

test('marcaBanca: el que entró y no hizo nada cuenta, el que no entró no; solo los últimos 15 de su equipo', async () => {
  const log = { athlete: { id: '9' }, games: Array.from({ length: 20 }, (_, i) => juego(i, i === 3 ? { shots: 2, rc: 1 } : {})) };
  log.games.push(juego(1, {}, { eventId: 'otro', teamId: '77' })); // con su equipo anterior: no se pregunta
  const pedidos = [], filas = { e0: { starter: true, subbedOut: no }, e1: { starter: false, subbedIn: no }, e2: { starter: false, subbedIn: sub(70), subbedOut: no }, e3: { starter: true, subbedOut: no } };
  const [l] = await marcaBanca([log], async (ev, t) => { pedidos.push(`${ev}|${t}`); if (ev === 'e4') throw new Error('ESPN'); return new Map(filas[ev] ? [['9', filas[ev]]] : []); }, { equipos: ['10'] });
  assert.deepEqual(pedidos.sort(), Array.from({ length: 15 }, (_, i) => `e${i}|10`).sort());
  assert.deepEqual(l.games.slice(0, 5).map((g) => [g.minutes, g.jugo]), [[90, true], [0, false], [20, true], [null, true], [null, undefined]]);
  assert.deepEqual(l.games.slice(0, 5).map(played), [true, false, true, true, false]); // e4 no se supo y está en cero
  assert.equal(log.games[0].minutes, null, 'no toca el game log de la caché');
});

test('marcaBanca: si ESPN se demora, se corta en el plazo y lo que no llegó no cuenta como cero', async () => {
  const log = { athlete: { id: '9' }, games: Array.from({ length: 12 }, (_, i) => juego(i, i % 2 ? { shots: 1 } : {})) }, t0 = Date.now();
  const [l] = await marcaBanca([log], () => new Promise(() => {}), { equipos: ['10'], plazo: 60 });
  assert.ok(Date.now() - t0 < 1500);
  assert.deepEqual(l.games.map(played), log.games.map((g) => g.stats.shots > 0));
});

test('getProps de fútbol: una alineación por partido y equipo, no una por jugador, y la banca queda fuera de la media', async (t) => {
  sources.clear();
  const fx = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url))), json = (b) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } });
  const names = ['totalGoals', 'goalAssists', 'totalShots', 'shotsOnTarget', 'foulsCommitted', 'foulsSuffered', 'offsides', 'yellowCards', 'redCards'];
  const board = fx('scoreboard-laliga.json'), ev = board.events[0], [h, a] = ev.competitions[0].competitors.map((c) => String(c.team.id));
  ev.status = { ...ev.status, type: { ...ev.status.type, state: 'pre' } }; ev.date = ev.competitions[0].date = new Date(Date.now() + 864e5).toISOString(); ev.competitions[0].status = ev.status; board.events = [ev];
  const pares = Array.from({ length: 20 }, (_, i) => i), pedidos = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url), team = /teams\/(\d+)\/roster$/.exec(u.pathname)?.[1], fila = /events\/(\w+)\/.*competitors\/(\d+)\/roster$/.exec(u.pathname);
    if (fila) { pedidos.push(u.pathname); const i = Number(fila[1].slice(1)); return json({ entries: [1, 2].map((k) => ({ playerId: Number(`${fila[2]}${k}`), starter: i % 2 === 0, subbedIn: no, subbedOut: no })) }); }
    if (u.pathname.endsWith('/scoreboard')) return json(board);
    if (team) return json({ team: { id: team }, athletes: [1, 2].map((k) => ({ id: `${team}${k}`, displayName: `J${team}${k}`, position: { abbreviation: 'F' } })) });
    if (!u.pathname.endsWith('/gamelog')) return new Response('{}', { status: 404 });
    const eq = /athletes\/(\d+)\d\//.exec(u.pathname)[1]; // titular en los pares, con 2 remates; en los impares, la banca
    return json({ filters: [{ name: 'season', value: '2026' }], names, events: u.searchParams.get('season') ? {} : Object.fromEntries(pares.map((i) => [`m${i}`, { id: `m${i}`, gameDate: dia(i), team: { id: eq }, homeTeamId: eq, opponent: { id: '1' } }])),
      seasonTypes: u.searchParams.get('season') ? [] : [{ displayName: '2026', categories: [{ type: 'event', events: pares.map((i) => ({ eventId: `m${i}`, stats: i % 2 ? names.map(() => '0') : ['0', '0', '2', '0', '0', '0', '0', '0', '0'] })) }] }] });
  });
  const { data } = await getProps('laliga'), remates = data.filter((p) => p.stat === 'shots' && p.side === 'Over');
  assert.equal(remates.length, 4);
  // Antes: media 1 con 20 partidos. Con la banca por fuera son 10 partidos de 2 remates, y de ahí se acerca a un delantero (1,52).
  assert.ok(remates.every((p) => p.n === 10 && p.mean > 1.75 && p.mean < 2), JSON.stringify(remates.map((p) => p.mean)));
  assert.equal(pedidos.length, 30); // 15 partidos × 2 equipos, para los 4 jugadores
  assert.ok([h, a].every((x) => pedidos.some((p) => p.includes(`competitors/${x}/`))));
});

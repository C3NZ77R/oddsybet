// Fútbol: la media de los props de un jugador (lib/props-futbol.mjs) y lo que se sabe del partido (lib/futbol-hoy.mjs). Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE, PESO, mediaFutbol, minutosDeHoy, minutosDeSiempre } from '../lib/props-futbol.mjs';
import { AMARILLAS, alineacionDeHoy, factorGoles, hoyDe, suspendido } from '../lib/futbol-hoy.mjs';
import { juegaHoy, playerProps } from '../lib/props.mjs';
import { ratingsFromResults } from '../lib/ratings.mjs';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const J = (n, stats, extra = {}) => Array.from({ length: n }, (_, i) => ({ minutes: null, stats: { goals: 0, assists: 0, shots: 0, sot: 0, fc: 0, fs: 0, yc: 0, rc: 0, ...stats }, ...extra }));

test('la media se acerca a la de su posición, más mientras menos partidos lleve', () => {
  const goles = (n) => mediaFutbol('goals', 0.5, J(n, { goals: 1 }), 'F');
  near(goles(8), (8 * 0.5 + PESO.goals * BASE.goals.F[0]) / (8 + PESO.goals));
  assert.ok(BASE.goals.F[0] < goles(8) && goles(8) < goles(40) && goles(40) < 0.5);
  assert.equal(mediaFutbol('goals', 0.5, [], 'F'), 0.5); // sin partidos no toca nada
  near(mediaFutbol('goals', 0.5, J(8, {}), 'X'), mediaFutbol('goals', 0.5, J(8, {}), 'M')); // posición desconocida
});

test('al arco es una parte de los remates: nunca más que ellos', () => {
  const js = J(10, { shots: 2, sot: 2 }), hoy = { remates: 2 }; // todos al arco: se cree a medias
  const sot = mediaFutbol('sot', 2, js, 'F', hoy), shots = mediaFutbol('shots', 2, js, 'F', hoy);
  assert.ok(sot < shots && sot > BASE.sot.F[0] / BASE.shots.F[0] * shots, `${sot} ${shots}`);
});

test('el que más faltas comete tiene más tarjeta con las mismas amarillas', () => {
  const de = (fc) => mediaFutbol('yc', 0.1, J(20, { fc }), 'M');
  assert.ok(de(0) < de(1) && de(1) < de(3));
  near(de(9), de(3)); // con tope: tres veces lo normal
});

test('hoy: goles esperados, faltas del rival y si arranca o va al banco', () => {
  const js = J(12, { shots: 2, fc: 1, fs: 1 }, { minutes: 80, titular: true }), m = (k, hoy) => mediaFutbol(k, 2, js, 'F', hoy), base = m('shots', {});
  near(m('shots', { goles: 1.2 }) / base, 1.2 ** 0.75);
  near(m('assists', { goles: 1.2 }), m('assists', {})); // no pasó la prueba: no se mueve
  near(m('fc', { faltas: { fc: 1.1 } }) / m('fc', {}), 1.1);
  near(m('fs', { faltas: { fc: 1.1 } }), m('fs', {}));
  assert.ok(m('shots', { titular: false }) < 0.7 * base && Math.abs(m('shots', { titular: true }) / base - 1) < 0.05);
  near(minutosDeSiempre(js), 80);
  near(minutosDeHoy(js, false), 24); // nunca ha entrado desde el banco: lo de un suplente cualquiera
  near(m('shots', { titular: true }), mediaFutbol('shots', 2, J(12, { shots: 2, fc: 1, fs: 1 }, { minutes: 80, titular: true }), 'F', { titular: true }));
  near(mediaFutbol('shots', 2, J(12, { shots: 2 }), 'F', { titular: false }), mediaFutbol('shots', 2, J(12, { shots: 2 }), 'F')); // sin minutos conocidos no hay con qué comparar
});

const R = (id, dia, homeId, awayId, homeScore, awayScore) => ({ id, date: new Date(Date.UTC(2026, 7, 1 + dia)).toISOString(), homeId, awayId, homeScore, awayScore });
test('factorGoles: el de un partido cualquiera es 1; contra una defensa floja sube y para el rival baja', () => {
  const rs = Array.from({ length: 40 }, (_, i) => [R(`a${i}`, i, 'A', 'B', 3, 0), R(`b${i}`, i, 'C', 'D', 2, 1), R(`c${i}`, i, 'D', 'C', 2, 1), R(`d${i}`, i, 'B', 'A', 0, 3)]).flat();
  const rt = ratingsFromResults(rs, { sport: 'soccer', league: 'epl', asOf: Date.UTC(2026, 9, 1) }), f = (h, a, neutral) => factorGoles(rt, 'epl', { home: { id: h }, away: { id: a }, neutral });
  assert.ok(f('A', 'B').A > 1.05 && f('A', 'B').B < 0.8, JSON.stringify(f('A', 'B')));
  near((f('C', 'D').C + f('D', 'C').C) / 2, 1, 0.12);
  assert.ok(f('C', 'D').C > f('C', 'D', true).C); // en cancha neutral no hay localía
});

test('suspendido: roja en el último de su equipo; amarillas según la liga; si el equipo ya jugó después, no', () => {
  const eq = Array.from({ length: 12 }, (_, i) => ({ id: `m${11 - i}`, date: new Date(Date.UTC(2026, 7, 1 + 7 * (11 - i))).toISOString() }));
  const log = (de) => eq.map((e) => ({ eventId: e.id, date: e.date, stats: { yc: 0, rc: 0, ...de(Number(e.id.slice(1))) } }));
  assert.equal(suspendido(log((i) => (i === 11 ? { rc: 1 } : {})), eq, 'ligue1'), 'roja');
  assert.equal(suspendido(log((i) => (i === 10 ? { rc: 1 } : {})), eq, 'epl'), null); // ya la pagó
  assert.equal(suspendido(log((i) => (i === 11 ? { rc: 1 } : {})).slice(0, 5), eq.slice(1), 'epl'), null);
  const cinco = log((i) => (i >= 7 ? { yc: 1 } : {}));
  assert.deepEqual(['laliga', 'epl', 'colombia'].map((l) => suspendido(cinco, eq, l)), ['amarillas', 'amarillas', null]);
  assert.equal(suspendido(log((i) => (i >= 8 ? { yc: 1 } : {})), eq, 'laliga'), null); // va en cuatro
  // Las de la temporada pasada no cuentan, y en la Premier después de la fecha 19 tampoco se pierde partido con cinco.
  const vieja = eq.map((e, i) => (i < 3 ? e : { ...e, date: new Date(Date.parse(e.date) - 90 * 864e5).toISOString() })), fechas = Object.fromEntries(vieja.map((e) => [e.id, e.date]));
  assert.equal(suspendido(cinco.map((g) => ({ ...g, date: fechas[g.eventId] })), vieja, 'laliga'), null);
  const largo = Array.from({ length: 20 }, (_, i) => ({ id: `m${19 - i}`, date: new Date(Date.UTC(2026, 7, 1 + 7 * (19 - i))).toISOString() }));
  const l20 = largo.map((e, i) => ({ eventId: e.id, date: e.date, stats: { yc: i < 5 ? 1 : 0, rc: 0 } }));
  assert.deepEqual([suspendido(l20, largo, 'epl'), suspendido(l20, largo, 'laliga'), AMARILLAS.epl.fechas], [null, 'amarillas', 19]);
});

test('juegaHoy: ni el suspendido ni el que no fue convocado; sin datos, todos', () => {
  const log = { athlete: { id: 7 }, games: [{ eventId: 'm1', date: '2026-12-01T00:00Z', stats: { rc: 1 } }] }, limpio = { ...log, games: [{ ...log.games[0], stats: { rc: 0 } }] }, partidos = [{ id: 'm1', date: '2026-12-01T00:00Z' }];
  assert.equal(juegaHoy(log, { alineacion: null, partidos }, 'epl'), false);
  assert.equal(juegaHoy(limpio, { alineacion: null, partidos }, 'epl'), true);
  assert.equal(juegaHoy(limpio, { alineacion: new Map([['8', true]]), partidos }, 'epl'), false);
  assert.equal(juegaHoy(limpio, { alineacion: new Map([['7', false]]), partidos }, 'epl'), true); // en el banco puede entrar
  assert.equal(juegaHoy(log, undefined, 'epl'), true);
});

test('alineacionDeHoy: solo con los once titulares; antes ESPN la da vacía', async (t) => {
  let once = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ entries: Array.from({ length: once ? 18 : 0 }, (_, i) => ({ playerId: i, starter: i < once })) }), { headers: { 'content-type': 'application/json' } }));
  assert.equal(await alineacionDeHoy('epl', '91001', '1'), null);
  once = 11;
  const m = await alineacionDeHoy('epl', '91002', '1');
  assert.deepEqual([m.size, m.get('0'), m.get('11')], [18, true, false]);
});

test('hoyDe: una fuente caída deja su factor en 1; a más de 100 minutos no pregunta la alineación', async () => {
  const cae = async () => { throw new Error('caída'); }, g = { id: '1', start: '2026-12-28T20:00Z', home: { id: 'A' }, away: { id: 'B' } }, now = Date.parse('2026-12-28T12:00Z');
  let pidio = 0; const fuentes = { ratings: cae, conteos: cae, partidos: cae, alineacion: async () => { pidio++; return new Map([['1', true]]); } };
  assert.deepEqual(await hoyDe('epl', g, { now, fuentes }), { A: { goles: 1, faltas: {}, alineacion: null, partidos: [] }, B: { goles: 1, faltas: {}, alineacion: null, partidos: [] } });
  assert.equal(pidio, 0);
  assert.equal((await hoyDe('epl', g, { now: Date.parse('2026-12-28T19:10Z'), fuentes })).A.alineacion.get('1'), true);
  const filas = Array.from({ length: 60 }, (_, i) => ({ date: '2026-11-01T00:00Z', homeId: i % 2 ? 'A' : 'B', awayId: 'C', fouls: i % 2 ? [20, 10] : [10, 10] }));
  const h = await hoyDe('epl', g, { now, fuentes: { ...fuentes, conteos: async () => filas } });
  assert.ok(h.B.faltas.fs > 1.05 && h.A.faltas.fs < 1, JSON.stringify(h)); // A pega más: a los de B les hacen más faltas
});

test('playerProps de fútbol: faltas cometidas y recibidas también, y las dos líneas de remates cuadran', () => {
  const log = { athlete: { id: '9', name: 'X', pos: 'F' }, games: J(20, { shots: 3, sot: 1, fc: 2, fs: 1 }) };
  const ps = playerProps(log, 'soccer', { league: 'epl', gameId: '1', start: 'x', team: 'A', opp: 'B' }).filter((p) => p.side === 'Over'), de = (s) => ps.find((p) => p.stat === s);
  assert.deepEqual([de('fc').market, de('fs').market], ['player_fouls', 'player_fouls_drawn']);
  assert.ok(de('sot').mean < de('shots').mean && de('shots').variance >= de('shots').mean - 1e-9);
});

// El marcador de ESPN contra el de LiveScore (lib/doble-fuente.mjs). Sin red: la respuesta trae solo los campos que se usan, con la forma real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compara, mismo, parecido, revisaAyer, terminados } from '../lib/doble-fuente.mjs';
import { runVigia } from '../lib/vigia.mjs';

const e = (Esd, a, b, x, y, mas = {}) => ({ Esd, Eps: 'FT', T1: [{ Nm: a }], T2: [{ Nm: b }], Tr1: String(x), Tr2: String(y), Tr1OR: String(x), Tr2OR: String(y), ...mas });
const DIA = { Stages: [
  { Cnm: 'England', Snm: 'Premier League', Events: [e(20261228150000, 'Manchester City', 'Everton', 2, 0), e(20261228150000, 'Manchester United', 'Wolves', 1, 1), e(20261228173000, 'Arsenal', 'Chelsea', 0, 0, { Eps: 'NS' })] },
  { Cnm: 'England', Snm: 'FA Women’s Super League', Events: [e(20261228150000, 'Manchester City', 'Everton', 5, 0)] },
  { Cnm: 'Spain', Snm: 'Copa del Rey', Events: [e(20261228150000, 'Real Sociedad', 'Rennes', 3, 2, { Eps: 'AET', Tr1OR: '2', Tr2OR: '2' })] },
  { Cnm: 'NBA', Snm: 'Regular season', Events: [e(20261228190000, 'Los Angeles Lakers', 'Boston Celtics', 121, 118, { Eps: 'OT', Tr1OR: '110', Tr2OR: '110' })] },
] };
const fila = (league, home, away, score, gameStart = '2026-12-28T20:00:00Z', sport = 'soccer') => ({ league, sport, gameId: home, gameStart, home, away, score });

test('parecido y mismo: el equipo correcto aunque compartan «Manchester», sin las mujeres ni lo que no terminó', () => {
  const l = terminados(DIA); assert.equal(l.length, 4);
  assert.deepEqual(mismo(fila('epl', 'Manchester City', 'Everton', '2-0'), l).final, [2, 0]);
  assert.deepEqual(mismo(fila('epl', 'Manchester United', 'Wolverhampton Wanderers', '1-1'), l).final, [1, 1]);
  assert.equal(mismo(fila('epl', 'Arsenal', 'Chelsea', '1-0', '2026-12-28T22:30:00Z'), l), null); // LiveScore no lo da por terminado
  assert.equal(mismo(fila('epl', 'Manchester City', 'Everton', '2-0', '2026-12-28T10:00:00Z'), l), null); // otra hora
  assert.ok(parecido('Real Madrid', 'Real Sociedad') < 0.5); assert.ok(parecido('Stade Rennais', 'Rennes') > 0.5);
});

test('compara: en fútbol manda el marcador de los 90 minutos y en básquet el final; un número cambiado choca', () => {
  const l = terminados(DIA), nba = (s) => fila('nba', 'Los Angeles Lakers', 'Boston Celtics', s, '2026-12-29T00:00:00Z', 'basketball');
  assert.deepEqual(compara([fila('copadelrey', 'Real Sociedad', 'Stade Rennais', '2-2'), nba('121-118'), fila('epl', 'Manchester City', 'Everton', '2-0'), fila('epl', 'Leeds United', 'Fulham', '9-9')], l), { vistos: 3, chocan: [] });
  assert.deepEqual(compara([fila('epl', 'Manchester City', 'Everton', '2-1'), nba('118-121')], l).chocan.map((x) => x.otro), ['2-0', '121-118']);
});

test('revisaAyer y la vigía: solo los de ayer, un partido una vez, y si LiveScore se cae no se inventa un choque', async () => {
  const now = Date.parse('2026-12-29T11:05:00Z'), pedidos = [], get = async (u) => { pedidos.push(u); return DIA; };
  const rows = [fila('epl', 'Manchester City', 'Everton', '2-1'), fila('epl', 'Manchester City', 'Everton', '2-1'), fila('epl', 'Manchester United', 'Wolves', '7-0', '2026-12-27T20:00:00Z')];
  assert.deepEqual(await revisaAyer(rows, { now, get }), ['Manchester City - Everton (28/12): ESPN dice 2-1 y LiveScore 2-0']);
  assert.deepEqual(pedidos, ['https://prod-public-api.livescore.com/v1/api/app/date/soccer/20261228/-5?MD=1']);
  assert.deepEqual(await revisaAyer(rows, { now, get: async () => { throw new Error('sin red'); } }), []);
  const avisos = [], caja = new Map(), db = { cacheGet: async (k) => caja.get(k) ?? null, cacheSet: async (k, v) => caja.set(k, v), rowsSince: async () => rows };
  const deps = { db, avisa: async (t) => avisos.push(t), crudos: async () => { throw new Error('x'); }, segunda: (r, o) => revisaAyer(r, { ...o, get }) };
  assert.equal((await runVigia(deps, { now })).marcadores.length, 1); assert.match(avisos[0], /LiveScore 2-0/);
  assert.equal((await runVigia(deps, { now: now + 12 * 3_600_000 })).marcadores.length, 1); assert.equal(avisos.length, 1); // por la tarde no se repite
});

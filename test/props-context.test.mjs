// Contexto de los props (CONTEXT, SHRINK en lib/props.mjs) y su backtest (scripts/props-context-backtest.mjs). Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTEXT, SEGUNDA, SHRINK, OPP, descansan, fotoVigente, titularFactor, contextOn, contextFactor, missingLoad, absentMate, shrinkBinary, sideContexts, playerProps, propLine } from '../lib/props.mjs';
import { gamesFrom, contextRows, paired, fitShrink, pWith, GRID } from '../scripts/props-context-backtest.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const APAGADO = { ...CONTEXT.nba, usage: { ...CONTEXT.nba.usage, on: false }, titular: { ...CONTEXT.nba.titular, on: false }, final: { ...CONTEXT.nba.final, on: false } };
const on = (name, params = {}) => ({ ...APAGADO, [name]: { ...CONTEXT.nba[name], ...params, on: true } });
// 20 partidos del jugador: su equipo anotó 110 en cada uno, mitad de local.
const games = Array.from({ length: 20 }, (_, i) => ({ eventId: `e${i}`, minutes: 30, home: i % 2 === 0, teamScore: 110, stats: { pts: 20, ast: 5 } }));

test('contexto: solo los compañeros ausentes y el quinteto (lo único que mejoró fuera de muestra); con todo apagado el factor es 1', () => {
  assert.deepEqual(['pace', 'blowout', 'b2b', 'home', 'usage', 'titular', 'final'].filter((k) => CONTEXT.nba[k].on), ['usage', 'titular', 'final']);
  const apagado = APAGADO;
  assert.equal(contextOn(apagado), false);
  assert.equal(contextOn(undefined), false);
  const c = { teamPts: 125, margin: 20, b2b: true, home: true, absent: [{ played: new Map(games.map((g) => [g.eventId, g.home])), avg: { pts: 25 } }] };
  assert.equal(contextFactor('pts', games, c, apagado), 1);
  near(contextFactor('pts', games, c, CONTEXT.nba), 0.98 * (1 + 0.5 * 25 / 115));
  near(contextFactor('pts', games, { absent: [] }, CONTEXT.nba), 0.98); // sin nadie fuera se rinde un poco menos que la media de siempre
  assert.equal(contextFactor('pts', games, { absent: null }, CONTEXT.nba), 1); // el reporte no cargó: no se sabe
  assert.equal(contextFactor('pts', games, undefined, on('pace')), 1);
  assert.equal(contextFactor('stl', games, c, on('pace')), 1); // solo las estadísticas de cfg.stats
});

test('contexto: cada factor con su fórmula', () => {
  near(contextFactor('pts', games, { teamPts: 121 }, on('pace', { a: 0.5 })), Math.sqrt(1.1));
  near(contextFactor('pts', games, { margin: -16 }, on('blowout', { b: 0.004, from: 6 })), 1 - 0.004 * 10); // cuenta la paliza a favor o en contra
  assert.equal(contextFactor('pts', games, { margin: 4 }, on('blowout')), 1);
  near(contextFactor('pts', games, { b2b: true }, on('b2b', { c: 0.02 })), 0.98);
  near(contextFactor('pts', games, { home: true }, on('home', { h: 0.01 })), 1.01); // la mitad de sus 20 fueron de local
  near(contextFactor('pts', games, { home: false }, on('home', { h: 0.01 })), 0.99);
  assert.equal(contextFactor('pts', games, { home: null }, on('home')), 1); // sede neutral
  assert.equal(contextFactor('pts', games, { teamPts: 400 }, on('pace', { a: 1 })), CONTEXT.nba.clamp[1]); // acotado
});

test('uso: el ausente pesa por la parte de los últimos 20 del jugador en que sí jugó con él', () => {
  const always = { played: new Map(games.map((g) => [g.eventId, g.home])), avg: { pts: 23, ast: 6 } };
  const half = { played: new Map(games.slice(10).map((g) => [g.eventId, g.home])), avg: { pts: 10 } }; // lleva 10 partidos fuera
  const rival = { played: new Map(games.map((g) => [g.eventId, !g.home])), avg: { pts: 30 } }; // mismo partido, otro lado: no es compañero
  near(missingLoad('pts', games, [always, half, rival]), 23 + 5);
  const cfg = on('usage', { u: 0.25 });
  near(contextFactor('pts', games, { absent: [always] }, cfg), 0.98 * (1 + 0.25 * 23 / cfg.usage.per.pts));
  near(contextFactor('ast', games, { absent: [always] }, cfg), 0.98 * (1 + 0.25 * 6 / cfg.usage.per.ast));
});

test('absentMate: solo la rotación (criterio de lib/absences.mjs), con su media de los últimos 20', () => {
  const cfg = { minMinutes: 20, minGames: 5 };
  const played = Array.from({ length: 12 }, (_, i) => ({ eventId: `e${i}`, home: true, minutes: 32, stats: { pts: 18, reb: 4 } }));
  const m = absentMate(played, ['pts', 'reb', 'ast'], cfg);
  assert.deepEqual(m.avg, { pts: 18, reb: 4, ast: 0 });
  assert.equal(m.played.get('e3'), true);
  assert.equal(absentMate(played.map((g) => ({ ...g, minutes: 9 })), ['pts'], cfg), null);
  assert.equal(absentMate(played.slice(0, 4), ['pts'], cfg), null);
});

test('playerProps: el contexto encendido escala la media de pts y deja quietas las que no están en la lista', () => {
  const log = { athlete: { id: '1', name: 'Base' }, games: games.map((g, i) => ({ ...g, stats: { pts: 18 + (i % 5), reb: 4 + (i % 3), ast: 5, stl: i % 2 } })) };
  const ctx = { league: 'nba', gameId: 'g', start: '2026-12-01T00:00Z', team: 'AAA', opp: 'BBB' };
  const mean = (ps, stat) => ps.find((p) => p.stat === stat).mean;
  const [off, up] = [playerProps(log, 'basketball', ctx), playerProps(log, 'basketball', { ...ctx, context: { teamPts: 121 }, contextCfg: on('pace', { a: 1 }) })];
  near(mean(up, 'pts') / mean(off, 'pts'), 1.1);
  assert.equal(mean(up, 'stl'), mean(off, 'stl'));
  assert.deepEqual(playerProps(log, 'basketball', { ...ctx, context: { teamPts: 121 }, contextCfg: APAGADO }), off); // apagado: igual que sin contexto
});

test('sideContexts: con todo apagado, o sin lesionados y lejos del partido, no pide nada a ESPN', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('no debería pedir'); });
  const nba = { id: 'nba', sport: 'basketball' }, g = { id: '9', start: '2026-12-28T00:00Z', home: { id: '1' }, away: { id: '2' } };
  assert.equal(await sideContexts(nba, [], [], APAGADO), undefined);
  const lejos = Date.parse('2026-12-27T12:00:00Z');
  assert.deepEqual((await sideContexts(nba, [[g, g.home, g.away]], [], undefined, undefined, lejos))[0].absent, []);
  assert.equal((await sideContexts(nba, [[g, g.home, g.away]], null, undefined, undefined, lejos))[0].absent, null);
  assert.equal(await sideContexts({ id: 'epl', sport: 'soccer' }, [], []), undefined);
});

test('sideContexts: solo cuentan los que no van a jugar y hacían 28 minutos o más, con las sumas (puntos + rebotes…)', async () => {
  const nba = { id: 'nba', sport: 'basketball' }, g = { id: '9', start: '2026-12-28T00:00Z', home: { id: '1' }, away: { id: '2' } };
  const log = (minutes) => ({ games: games.map((x) => ({ ...x, minutes, stats: { pts: 20, reb: 6, ast: 5 } })) });
  const inj = (id, status, teamId = '1') => ({ status, teamId, athlete: { id } }), pide = [];
  const [c, otro] = await sideContexts(nba, [[g, g.home, g.away], [g, g.away, g.home]], [inj('a', 'Out'), inj('b', 'Day-To-Day'), inj('c', 'Out'), inj('d', 'Suspension')], CONTEXT.nba, async (l, id) => (pide.push(id), log(id === 'c' ? 24 : 33)), Date.parse('2026-12-27T12:00:00Z'));
  assert.deepEqual(pide, ['a', 'c', 'd']);
  assert.equal(c.absent.length, 2); assert.equal(otro.absent.length, 0);
  assert.equal(c.absent[0].avg.pra, 31);
  near(contextFactor('pra', games, c, CONTEXT.nba), 0.98 * (1 + 0.5 * 62 / 185));
  assert.equal(contextFactor('stl', games, c, CONTEXT.nba), 1);
});

test('quinteto: el suplente que hoy sale de titular sube y el titular que hoy sale del banco baja; sin publicar pesa poco', async (t) => {
  // Fue titular en sus últimos 2 de 10.
  const c = { titulares: new Map(games.map((g, i) => [g.eventId, new Set(i < 2 ? ['7'] : ['8'])])), absent: null };
  const f = (extra, pid = '7') => contextFactor('stl', games, { ...c, ...extra }, CONTEXT.nba, pid);
  near(f({ quinteto: new Set(['7', '1', '2', '3', '4']) }), 1 + 0.2 * 0.8);
  near(f({ quinteto: new Set(['8', '1', '2', '3', '4']) }), 1 - 0.2 * 0.2);
  near(f({ quinteto: new Set(['7', '1', '2', '3', '4']) }, '8'), 1 - 0.2 * 0.8);
  near(f({ quinteto: null }), 1 + 0.05 * 0.8); // el último quinteto lo tenía
  assert.equal(f({ quinteto: new Set(['7']), titulares: new Map([...c.titulares].slice(0, 4)) }), 1); // con menos de 5 partidos conocidos no se toca
  assert.equal(f({ titulares: null }), 1);
  // Se pide solo cuando el partido está por empezar, y vale únicamente con los cinco.
  const pide = [], nba = { id: 'nba', sport: 'basketball' }, g = { id: '9', start: '2026-12-28T00:00Z', home: { id: '1' }, away: { id: '2' } }, lados = [[g, g.home, g.away], [g, g.away, g.home]];
  t.mock.method(globalThis, 'fetch', async (u) => { pide.push(String(u)); return new Response(JSON.stringify({ entries: Array.from({ length: 12 }, (_, i) => ({ playerId: 100 + i, starter: /competitors\/1\//.test(u) ? i < 5 : i < 3 })) }), { headers: { 'content-type': 'application/json' } }); });
  const temprano = await sideContexts(nba, lados, [], undefined, undefined, Date.parse('2026-12-27T20:00:00Z'));
  assert.deepEqual([pide.length, temprano[0].quinteto], [0, null]);
  const ya = await sideContexts(nba, lados, [], undefined, undefined, Date.parse('2026-12-27T23:30:00Z'));
  assert.equal(pide.length, 2);
  assert.deepEqual([[...ya[0].quinteto], ya[1].quinteto], [['100', '101', '102', '103', '104'], null]);
});

test('final de temporada: en un equipo eliminado suben los de 16 a 30 minutos, no los titulares fijos', () => {
  const con = (min, eliminado) => contextFactor('pts', games.map((g) => ({ ...g, minutes: min })), { eliminado, absent: null }, CONTEXT.nba);
  assert.deepEqual([con(22, true), con(22, false), con(33, true), con(12, true)], [1.08, 1, 1, 1]);
});

test('segunda noche: se avisa del que faltó a la mitad o más de las que vio, solo si el equipo jugó anoche', () => {
  const dia = (d, h = 0) => new Date(Date.UTC(2026, 10, d, h)).toISOString(), rs = [];
  // Cuatro pares de noches seguidas; la última primera noche es la de ayer.
  [1, 5, 9, 13].forEach((d, i) => { rs.push({ id: `a${i}`, date: dia(d), homeId: '1', awayId: '2' }, { id: `b${i}`, date: dia(d + 1), homeId: '3', awayId: '1' }); });
  rs.push({ id: 'ayer', date: dia(17), homeId: '1', awayId: '4' });
  const log = (id, faltaA, minutes = 32) => ({ athlete: { id }, games: rs.filter((r) => !faltaA.includes(r.id)).map((r) => ({ eventId: r.id, minutes })) });
  const logs = [log('x', ['b0', 'b2', 'b3']), log('y', ['b1']), log('z', ['b0', 'b1', 'b2'], 12), log('w', ['a0', 'a1', 'b2'])];
  assert.deepEqual(descansan(logs, rs, '1', dia(18), SEGUNDA.nba), { x: [3, 4] }); // w solo vio dos: no alcanza
  assert.deepEqual(descansan(logs, rs, '1', dia(20), SEGUNDA.nba), {}); // hoy no es segunda noche
});

test('novatos: con 5 a 7 partidos sale línea, tirando hacia lo que hace su posición; con 4 no, y fuera de la NBA tampoco', () => {
  const ctx = { league: 'nba', gameId: 'g', start: '2026-12-01T00:00Z', team: 'AAA', opp: 'BBB' };
  const log = (n) => ({ athlete: { id: '1', name: 'Nuevo', pos: 'G' }, games: Array.from({ length: n }, (_, i) => ({ eventId: `n${i}`, date: '2026-11-30T00:00Z', minutes: 30, home: true, stats: { pts: 24, reb: 3, ast: 5 } })) });
  const pts = (n, l = 'nba') => playerProps(log(n), 'basketball', { ...ctx, league: l }).find((p) => p.stat === 'pts');
  assert.equal(pts(4), undefined);
  assert.equal(pts(6, 'wnba'), undefined);
  near(pts(6).mean, 0.99 * (6 * 24 + 2 * 0.493 * 30) / 8);
  assert.equal(pts(6).n, 6);
  assert.ok(pts(6).mean < 24 && pts(6).p > 0.3 && pts(6).p < 0.7);
});

test('datos sin refrescar: una foto del rival de hace más de 60 días no se usa, y sin su último partido no se supone el quinteto', () => {
  const hoy = Date.parse('2027-05-15');
  assert.deepEqual([fotoVigente('2027-05-01', hoy), fotoVigente('2026-12-27', hoy), fotoVigente(undefined, hoy)], [true, false, false]);
  const js = Array.from({ length: 10 }, (_, i) => ({ eventId: `j${i}`, minutes: 30 })), cfg = CONTEXT.nba.titular;
  const archivo = (desde) => new Map(js.slice(desde).map((g, i) => [g.eventId, new Set(i % 2 ? ['9'] : ['1'])]));
  assert.notEqual(titularFactor(js, '1', { titulares: archivo(0), quinteto: null }, cfg), 1);
  assert.equal(titularFactor(js, '1', { titulares: archivo(1), quinteto: null }, cfg), 1);
  assert.notEqual(titularFactor(js, '1', { titulares: archivo(1), quinteto: new Set(['1']) }, cfg), 1);
  assert.equal(titularFactor(js, '1', { titulares: archivo(6), quinteto: new Set(['1']) }, cfg), 1);
});

test('titulares: el archivo de la NBA trae los 30 equipos y el guion pide los últimos partidos de cada uno', async () => {
  const { queHaceFalta } = await import('../scripts/titulares-snapshot.mjs');
  const rs = Array.from({ length: 6 }, (_, i) => ({ id: String(i), date: `2026-12-0${i + 1}`, homeId: 'a', awayId: i % 2 ? 'b' : 'c' }));
  assert.deepEqual(queHaceFalta(rs, 1).map((r) => r.id), ['4', '5']); // el último de a y b, y el último de c
  const { at, juegos } = JSON.parse(readFileSync(new URL('../data/titulares-nba.json', import.meta.url), 'utf8'));
  assert.ok(Date.parse(at) > Date.parse('2026-12-01'));
  const xs = Object.values(juegos);
  assert.ok(xs.length >= 150 && xs.every((q) => q.length === 10 && new Set(q).size === 10));
});

test('binarios: la tasa se encoge hacia la base; sin configuración o con k 0 no cambia', () => {
  const r = propLine([1, 0, 0, 0, 0, 0, 0, 0], 'binary'); // 1 de 8
  const s = shrinkBinary(r, 8, { k: 8, base: 0.1 });
  near(s.mean, (8 * r.mean + 8 * 0.1) / 16);
  assert.equal(s.pOver, s.mean);
  assert.equal(s.line, 0.5);
  assert.equal(shrinkBinary(r, 8, { k: 0, base: 0.1 }), r);
  assert.equal(shrinkBinary(r, 8, undefined), r);
  assert.equal(shrinkBinary(null, 8, { k: 8, base: 0.1 }), null);
  assert.ok(SHRINK.basketball.dd.k > 0 && SHRINK.basketball.td.k === 0);
});

import { BASE, PESO, PESO_FALTAS } from '../lib/props-futbol.mjs';

test('fútbol: «recibe tarjeta» es Bernoulli con la tasa encogida hacia la de su posición, no un conteo de Poisson', () => {
  const ctx = { league: 'epl', gameId: 'g1', start: '2026-12-20T15:00Z', team: 'ARS', opp: 'CHE' };
  // 20 partidos: amarilla en 5 y una roja directa (sin amarilla) en otro → tarjeta en 6 de 20.
  const stats = (i) => ({ goals: 0, shots: 1, yc: i % 4 === 0 ? 1 : 0, rc: i === 1 ? 1 : 0 });
  const log = (pos) => ({ athlete: { id: '5', name: 'Central', pos }, games: Array.from({ length: 20 }, (_, i) => ({ stats: stats(i) })) });
  const card = (pos) => playerProps(log(pos), 'soccer', ctx).filter((p) => p.market === 'player_to_receive_card');
  const d = card('D');
  assert.deepEqual(d.map((p) => [p.side, p.line, p.kind]), [['Over', 0.5, 'binary'], ['Under', 0.5, 'binary']]);
  const de = (p) => BASE.yc[p][0], m = propLine(log('D').games.map((g) => (g.stats.yc > 0 || g.stats.rc > 0 ? 1 : 0)), 'binary').mean, k = PESO.yc;
  // Sin faltas en el registro, la base de su posición baja a la mitad (PESO_FALTAS).
  const p = (pos) => (20 * m + k * de(pos) * (1 - PESO_FALTAS)) / (20 + k);
  near(d[0].p, p('D'));
  near(d[0].p + d[1].p, 1);
  assert.ok(d[0].p < m, `p ${d[0].p}`); // entre la base de su posición y lo observado
  assert.ok(card('G')[0].p < d[0].p); // el arquero parte de una base más baja
  near(card('X')[0].p, p('M')); // posición desconocida: la de los volantes, que es la del medio
  // Los goles siguen como conteo.
  const scorer = playerProps({ athlete: { id: '9', pos: 'F' }, games: Array.from({ length: 12 }, (_, i) => ({ stats: { goals: i % 3 === 0 ? 1 : 0, shots: 1 } })) }, 'soccer', ctx); // con un remate: una fila toda en cero sería la banca
  assert.equal(scorer.find((p) => p.stat === 'goals').kind, 'count');
});

// ---------- backtest ----------
// Dos equipos (1 y 2) que se enfrentan 30 veces alternando la sede; A y B juegan en el 1, C en el 2. B falta a los últimos 5.
function league() {
  const logs = new Map([['A', []], ['B', []], ['C', []]]);
  for (let i = 0; i < 30; i++) {
    const date = new Date(Date.UTC(2026, 0, 1 + 2 * i)).toISOString(), home1 = i % 2 === 0, season = i < 15 ? 2026 : 2027;
    const g = (home, opp, pts, mine, theirs) => ({ eventId: `e${i}`, date, season, home, opp: { id: opp }, teamScore: mine, oppScore: theirs, minutes: 30,
      stats: { pts, reb: 5 + (i % 3), ast: 4 + (i % 2), '3pm': i % 3, dd: i % 4 === 0 ? 1 : 0 } });
    logs.get('A').unshift(g(home1, '2', 20 + (i % 4), 110, 100));
    if (i < 25) logs.get('B').unshift(g(home1, '2', 15 + (i % 3), 110, 100));
    logs.get('C').unshift(g(!home1, '1', 22 + (i % 5), 100, 110));
  }
  return logs;
}

test('backtest: los partidos salen de los game logs y cada fila lleva solo lo anterior al partido', () => {
  const logs = league();
  const gs = gamesFrom(logs);
  assert.equal(gs.length, 30);
  assert.deepEqual((({ homeId, awayId, homePts, awayPts }) => ({ homeId, awayId, homePts, awayPts }))(gs[0]), { homeId: '1', awayId: '2', homePts: 110, awayPts: 100 });
  assert.deepEqual((({ homeId, awayId, homePts }) => ({ homeId, awayId, homePts }))(gs[1]), { homeId: '2', awayId: '1', homePts: 100 });
  const { rows, binary } = contextRows(logs);
  assert.ok(rows.length > 0 && binary.length > 0);
  for (const r of rows) {
    assert.ok(r.before.every((g) => g.date < r.date), 'sin fuga');
    assert.ok(r.before.length >= 10);
    assert.equal(r.won, r.final > r.r.line);
  }
  // El equipo 1 anota 110 y recibe 100; el 2, al revés: el 1 espera 110 ± la ventaja de local y el margen a su favor.
  const a = rows.find((r) => r.game === 'e20' && r.before.length === 20 && r.c.home && r.stat === 'pts');
  near(a.c.teamPts, 110 + 1.2);
  near(a.c.margin, 10 + 2.4);
  assert.equal(a.c.b2b, false);
  // B falta desde e25: es de la rotación y aparece como ausente para A, no para C.
  const late = rows.filter((r) => r.game === 'e27' && r.stat === 'pts');
  assert.deepEqual(late.map((r) => r.c.absent.length).sort(), [0, 1]);
  assert.ok(rows.filter((r) => r.game === 'e20').every((r) => r.c.absent.length === 0));
  // Con el uso encendido, la P(Más) de A sube en ese partido.
  const rowA = late.find((r) => r.c.absent.length === 1);
  assert.ok(pWith(rowA, on('usage', { u: 1 })) > pWith(rowA, APAGADO));
  assert.deepEqual(paired(rows, (r) => pWith(r, CONTEXT.nba), (r) => pWith(r, CONTEXT.nba)).diff, 0);
});

test('backtest: fitShrink elige k en train y lo evalúa en test; la rejilla cubre los cinco factores', () => {
  const mk = (m, won, game) => ({ m, n: 10, won, game });
  // Jugadores que dicen 50 % y aciertan el 20 %: encoger hacia la base (11 %) mejora.
  const rows = Array.from({ length: 200 }, (_, i) => mk(0.5, i % 5 === 0, `g${i % 40}`));
  const f = fitShrink(rows.slice(0, 100), rows.slice(100));
  assert.ok(f.k > 0 && f.train.diff < 0 && f.test.diff < 0);
  assert.deepEqual(Object.keys(GRID).sort(), ['b2b', 'blowout', 'home', 'pace', 'usage']);
});

test('el workflow regenera data/opp-nba.json cada día y lo sube; el snapshot tiene los 30 equipos en las 15 estadísticas', () => {
  const yml = readFileSync(new URL('../.github/workflows/challenger.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // en Windows git lo deja con CRLF
  assert.match(yml, /node scripts\/opp-snapshot\.mjs nba/);
  const crons = [...yml.matchAll(/cron: '([^']+)'/g)].map((m) => m[1].split(' ')[4]);
  assert.deepEqual(crons.sort(), ['0,2-6', '1'], 'el lunes todo y los demás días el rival: los siete días');
  // El rival va en su propio trabajo: los datos del tenis (un torneo sin superficie) no frenan su commit.
  const [opp, tennis] = yml.split(/\n  snapshot:\n/);
  assert.match(opp, /\n  opp:\n[\s\S]*opp-snapshot\.mjs nba[\s\S]*node --test[\s\S]*archivos="data\/opp-nba\.json data\/opp-wnba\.json data\/titulares-nba\.json"\n[\s\S]*git add \$archivos\n/);
  // Los titulares y la WNBA van antes de las pruebas y, si fallan, no frenan el rival de la NBA.
  for (const s of ['opp-snapshot\\.mjs wnba', 'titulares-snapshot\\.mjs nba']) assert.match(opp, new RegExp(`continue-on-error: true\\n +run: [^\\n]*${s}[\\s\\S]*node --test`));
  assert.doesNotMatch(opp, /challenger-snapshot|tennis-backtest/);
  assert.match(tennis, /needs: opp\n\s+if: \$\{\{ always\(\) && github\.event\.schedule != '47 10 \* \* 0,2-6' \}\}/);
  const w = JSON.parse(readFileSync(new URL('../data/opp-wnba.json', import.meta.url), 'utf8'));
  assert.equal(w.h, OPP.wnba.h);
  assert.ok(Object.keys(w.teams).length >= 13 && Object.values(w.teams).every((t) => OPP.wnba.stats.every((s) => t[s].e > 0)));
  const snap = JSON.parse(readFileSync(new URL('../data/opp-nba.json', import.meta.url), 'utf8'));
  assert.equal(snap.h, OPP.nba.h, 'la vida media del archivo es la de OPP');
  assert.ok(Date.parse(snap.at) > Date.parse('2026-12-01'));
  assert.equal(Object.keys(snap.teams).length, 30);
  assert.ok(Object.values(snap.teams).every((t) => OPP.nba.stats.every((s) => t[s].v > 0 && t[s].e > 0)));
});

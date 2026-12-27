// Contexto de los props (CONTEXT, SHRINK en lib/props.mjs) y su backtest (scripts/props-context-backtest.mjs). Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTEXT, SHRINK, OPP, contextOn, contextFactor, missingLoad, absentMate, shrinkBinary, sideContexts, playerProps, propLine } from '../lib/props.mjs';
import { gamesFrom, contextRows, paired, fitShrink, pWith, GRID } from '../scripts/props-context-backtest.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const on = (name, params = {}) => ({ ...CONTEXT.nba, [name]: { ...CONTEXT.nba[name], ...params, on: true } });
// 20 partidos del jugador: su equipo anotó 110 en cada uno, mitad de local.
const games = Array.from({ length: 20 }, (_, i) => ({ eventId: `e${i}`, minutes: 30, home: i % 2 === 0, teamScore: 110, stats: { pts: 20, ast: 5 } }));

test('contexto: apagado por defecto (ningún factor medido mejoró fuera de muestra) y entonces el factor es 1', () => {
  assert.equal(contextOn(CONTEXT.nba), false);
  assert.equal(contextOn(undefined), false);
  const c = { teamPts: 125, margin: 20, b2b: true, home: true, absent: [{ played: new Map(games.map((g) => [g.eventId, g.home])), avg: { pts: 25 } }] };
  assert.equal(contextFactor('pts', games, c, CONTEXT.nba), 1);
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
  near(contextFactor('pts', games, { absent: [always] }, cfg), 1 + 0.25 * 23 / cfg.usage.per.pts);
  near(contextFactor('ast', games, { absent: [always] }, cfg), 1 + 0.25 * 6 / cfg.usage.per.ast);
  assert.equal(contextFactor('pts', games, { absent: [] }, cfg), 1);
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
  assert.deepEqual(playerProps(log, 'basketball', { ...ctx, context: { teamPts: 121 }, contextCfg: CONTEXT.nba }), off); // apagado: igual que sin contexto
});

test('sideContexts: con todo apagado no pide nada a ESPN', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('no debería pedir'); });
  assert.equal(await sideContexts({ id: 'nba', sport: 'basketball' }, [], []), undefined);
  assert.equal(await sideContexts({ id: 'epl', sport: 'soccer' }, [], []), undefined);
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
  assert.ok(pWith(rowA, on('usage', { u: 1 })) > pWith(rowA, CONTEXT.nba));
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
  assert.match(yml, /git add [^\n]*data\/opp-nba\.json/);
  const crons = [...yml.matchAll(/cron: '([^']+)'/g)].map((m) => m[1].split(' ')[4]);
  assert.deepEqual(crons.sort(), ['0,2-6', '1'], 'el lunes todo y los demás días el rival: los siete días');
  // El rival va en su propio trabajo: los datos del tenis (un torneo sin superficie) no frenan su commit.
  const [opp, tennis] = yml.split(/\n  snapshot:\n/);
  assert.match(opp, /\n  opp:\n[\s\S]*opp-snapshot\.mjs nba[\s\S]*node --test[\s\S]*git add data\/opp-nba\.json\n/);
  assert.doesNotMatch(opp, /challenger-snapshot|tennis-backtest/);
  assert.match(tennis, /needs: opp\n\s+if: \$\{\{ always\(\) && github\.event\.schedule != '47 10 \* \* 0,2-6' \}\}/);
  const snap = JSON.parse(readFileSync(new URL('../data/opp-nba.json', import.meta.url), 'utf8'));
  assert.equal(snap.h, OPP.nba.h, 'la vida media del archivo es la de OPP');
  assert.ok(Date.parse(snap.at) > Date.parse('2026-12-01'));
  assert.equal(Object.keys(snap.teams).length, 30);
  assert.ok(Object.values(snap.teams).every((t) => OPP.nba.stats.every((s) => t[s].v > 0 && t[s].e > 0)));
});

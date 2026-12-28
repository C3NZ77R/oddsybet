// Props con línea y cuotas propias (modelo Oddsy) sobre game logs de ESPN. Sin red: fixtures y fetch simulado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { propLine, playerProps, getProps, oppEvents, oppTotals, oppFactor, withOpp, OPP } from '../lib/props.mjs';
import { normGamelog, buildGameLog, normRoster, sources } from '../lib/espn.mjs';
import { normalOver } from '../lib/pricing.mjs';
import { propOver, bookLine, propMean, PROP_MIX, PROP_BIAS } from '../public/betmath.js';

const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
// Copia del game log con otros eventId y un año antes: hace de temporada anterior (el fixture trae solo 6 partidos).
const rekey = (j, s) => ({
  ...j,
  seasonTypes: j.seasonTypes.map((st) => ({ ...st, categories: st.categories.map((c) => ({ ...c, events: (c.events ?? []).map((e) => ({ ...e, eventId: e.eventId + s })) })) })),
  events: Object.fromEntries(Object.entries(j.events).map(([k, v]) => [k + s, { ...v, id: k + s, gameDate: v.gameDate.replace('2026', '2025') }])),
});
const nbaLog = (lists = [fx('gamelog-nba.json'), rekey(fx('gamelog-nba.json'), 'p')]) =>
  buildGameLog({ id: '4433188', name: 'Devin Carter' }, 'basketball', lists.map((j) => normGamelog(j, 'basketball')));
const ctx = { league: 'nba', gameId: '401871339', start: '2026-05-18T00:00:00.000Z', team: 'BOS', opp: 'DET' };

test('propLine: mínimo de 8 partidos, línea = el .5 con Más más cerca del 50 % (como Betano)', () => {
  assert.equal(propLine([1, 2, 3, 4, 5, 6, 7]), null);
  for (const [vals, kind] of [[Array(20).fill(10), 'count'], [[25, 31, 18, 22, 27, 30, 19, 24, 26, 21], 'normal']]) {
    const r = propLine(vals, kind);
    const off = (l) => Math.abs(propOver(kind, r.mean, r.variance, l) - 0.5);
    assert.ok(off(r.line) <= off(r.line - 1) && off(r.line) <= off(r.line + 1), `${kind}: línea ${r.line}`);
  }
  // Un robo por partido: Betano lo pone en 0.5 (Herro, 2026-11-04); la mediana + 0.5 daba 1.5 con el Menos al ~75 %.
  assert.equal(propLine([1, 0, 2, 1, 1, 0, 1, 2, 1, 0, 1, 1]).line, 0.5);
});

test('pts usa la normal; los conteos, la binomial negativa', () => {
  const log = nbaLog();
  const vals = log.games.map((g) => g.stats.pts);
  const r = propLine(vals, 'normal', 'basketball');
  const [w5, w10, w20, wall] = PROP_MIX.basketball.normal;
  const m = (w5 * avg(vals.slice(0, 5)) + w10 * avg(vals.slice(0, 10)) + w20 * avg(vals.slice(0, 20)) + wall * avg(vals)) * PROP_BIAS.basketball.normal;
  const sd = Math.sqrt(vals.reduce((s, x) => s + (x - avg(vals)) ** 2, 0) / (vals.length - 1));
  assert.ok(Math.abs(r.mean - m) < 1e-12);
  // Normal con cola hacia arriba (PROP_ASIM): cerca de la media, el Más queda por debajo de la normal a secas y por encima muy lejos.
  const recta = normalOver(r.mean, Math.max(sd, 1), r.line);
  assert.ok(r.pOver < recta && r.pOver > recta - 0.04, `${r.pOver} ${recta}`);
  assert.ok(propOver('normal', 20, 49, 34.5) > normalOver(20, 7, 34.5));
  const over = playerProps(log, 'basketball', { ...ctx, minutesMix: 0, start: null }).find((p) => p.stat === 'pts' && p.side === 'Over'); // sin fecha: sin regreso tras la pausa
  assert.equal(over.p, propLine(vals, 'normal', 'basketball', 'pts').pOver); // con la varianza encogida a la de los puntos en la liga // sin los minutos: aquí se mira la forma (la media en dos pasos tiene su prueba)
  assert.notEqual(over.p, propLine(vals, 'count', 'basketball').pOver);
});
const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

test('playerProps: Over y Under a la línea propia con cuota Oddsy < justa', () => {
  const props = playerProps(nbaLog(), 'basketball', ctx);
  assert.ok(props.length >= 2);
  for (const p of props) {
    assert.equal(p.books.length, 1);
    assert.equal(p.books[0].key, 'oddsy');
    assert.ok(p.books[0].price < p.fair, `${p.id}: ${p.books[0].price} >= ${p.fair}`);
    assert.ok(Math.abs(p.fair - 1 / p.p) <= 0.005 + 1e-9); // redondeada a 2 decimales
    assert.equal(p.n, 12);
    assert.deepEqual([p.gameId, p.eventId, p.team, p.opp, p.athleteId, p.player], ['401871339', '401871339', 'BOS', 'DET', '4433188', 'Devin Carter']);
    const twin = props.find((q) => q.stat === p.stat && q.line === p.line && q.side !== p.side);
    assert.ok(Math.abs(p.p + twin.p - 1) < 1e-12);
    // El navegador cotiza otras líneas con kind, mean y variance: en la línea Oddsy da la misma p. Doble-doble: la media.
    const over = p.kind === 'binary' ? p.mean : propOver(p.kind, p.mean, p.variance, p.line);
    assert.ok(Math.abs((p.side === 'Over' ? over : 1 - over) - p.p) < 1e-12, `${p.id}`);
  }
  assert.equal(new Set(props.map((p) => p.id)).size, props.length);
  assert.deepEqual(playerProps(nbaLog([fx('gamelog-nba.json')]), 'basketball', ctx), []); // 6 partidos: sin props
});

test('getProps(liga, partido) con fetch simulado: plantillas + game logs → props Oddsy', async (t) => {
  const reply = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/summary')) return reply(fx('summary-nba-post.json'));
    if (u.pathname.endsWith('/roster')) return reply(fx('roster-nba.json'));
    if (u.pathname.endsWith('/gamelog')) return reply(u.searchParams.get('season') ? rekey(fx('gamelog-nba.json'), 'p') : fx('gamelog-nba.json'));
    return new Response('{}', { status: 404 });
  });
  const res = await getProps('nba', '401871339');
  assert.equal(res.source, 'oddsy');
  assert.ok(res.data.length > 0);
  assert.ok(res.data.every((p) => p.books[0].key === 'oddsy' && p.gameId === '401871339' && ['DET', 'CLE'].includes(p.team)));
  assert.ok(res.data.some((p) => p.player === 'Mike Conley'), 'el nombre sale de la plantilla si el perfil falla');
  await assert.rejects(getProps('xx'), { status: 400 });
});

test('propOver: líneas personalizadas; en una línea entera el push se descuenta', () => {
  const pois = [0, 1, 2].map((k) => Math.exp(-2) * 2 ** k / [1, 1, 2][k]); // Poisson(2): varianza = media
  const over2 = 1 - pois[0] - pois[1] - pois[2];
  assert.ok(Math.abs(propOver('count', 2, 2, 2.5) - over2) < 1e-12);
  assert.ok(Math.abs(propOver('count', 2, 2, 2) - over2 / (over2 + pois[0] + pois[1])) < 1e-12); // X = 2 se devuelve
  // La cola larga va hacia arriba: en la media el Más vale menos de la mitad, y las dos caras siempre suman 1.
  assert.ok(propOver('normal', 10, 16, 10.5) < normalOver(10, 4, 10.5));
  assert.ok(propOver('normal', 10, 16, 10) < 0.5 && propOver('normal', 10, 16, 10) > 0.47);
  for (let l = 0.5; l < 40; l++) assert.ok(propOver('normal', 10, 16, l + 1) <= propOver('normal', 10, 16, l), `baja con la línea ${l}`);
  assert.equal(propOver('count', 1, 1, 30), 0.01);
  assert.equal(propOver('normal', 30, 4, 0.5), 0.99);
});

test('getProps(liga) sin partido: a lo sumo 4 pedidos a ESPN en vuelo y sin pedir perfiles', async (t) => {
  const reply = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  const board = fx('scoreboard-nba.json');
  const [ev] = board.events;
  board.events = [['8', '2'], ['10', '11'], ['12', '13']].map(([h, a], i) => ({ ...ev, id: `90${i}`,
    competitions: [{ ...ev.competitions[0], competitors: ev.competitions[0].competitors.map((c) => ({ ...c, team: { ...c.team, id: c.homeAway === 'home' ? h : a } })) }] }));
  const roster = fx('roster-nba.json');
  const urls = [];
  let active = 0, peak = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url));
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 2));
    active--;
    const u = new URL(url);
    const team = /teams\/(\d+)\/roster$/.exec(u.pathname)?.[1];
    if (u.pathname.endsWith('/scoreboard')) return reply(board);
    if (team) return reply({ ...roster, team: { ...roster.team, id: team }, athletes: roster.athletes.map((a) => ({ ...a, id: `${team}0${a.id}` })) });
    if (u.pathname.endsWith('/gamelog')) return reply(u.searchParams.get('season') ? rekey(fx('gamelog-nba.json'), 'p') : fx('gamelog-nba.json'));
    return new Response('{}', { status: 404 });
  });
  const res = await getProps('wnba');
  assert.deepEqual(new Set(res.data.map((p) => p.gameId)), new Set(['900', '901', '902']));
  assert.equal(urls.filter((u) => u.includes('/gamelog')).length, 6 * 3 * 2); // 6 plantillas × 3 jugadores × 2 temporadas
  assert.ok(!urls.some((u) => /\/athletes\/\d+$/.test(new URL(u).pathname)), 'el perfil sale de la plantilla');
  assert.ok(peak > 1 && peak <= 4, `pico ${peak}`);
});

test('doble-doble y triple-doble: 0/1 por partido, una sola línea 0.5 con P(Más) = la media mezclada', () => {
  const games = Array.from({ length: 20 }, (_, i) => ({ stats: { pts: 24, reb: i % 5 ? 11 : 6, ast: 4 } })); // 80 % doble-doble
  const dd = playerProps({ athlete: { id: '7', name: 'Pívot' }, games }, 'basketball', ctx).filter((p) => p.stat === 'dd');
  assert.deepEqual(dd.map((p) => [p.side, p.line]), [['Over', 0.5], ['Under', 0.5]]); // antes: Más 1.5, imposible
  // La media mezclada (0.8) encogida hacia la tasa base (SHRINK) y mezclada con sus partes (DD_PARTES): con 10 rebotes de media
  // (11 cuatro de cada cinco veces) llegar a 10 es cosa de 50 %, así que baja de 0.68 a 0.57.
  assert.ok(dd[0].p > 0.5 && dd[0].p < 0.68, `p ${dd[0].p}`);
  assert.equal(dd[0].kind, 'binary');
  const r = propLine(Array(12).fill(1), 'binary');
  assert.equal(r.line, 0.5);
  assert.equal(r.pOver, 0.99); // tope como las demás
});

const reply = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
// Scoreboard con un partido por [local, visita, estado, inicio].
const board = (games) => {
  const b = fx('scoreboard-nba.json'), [ev] = b.events, comp = ev.competitions[0];
  b.events = games.map(([h, a, state, date]) => ({ ...ev, id: `9${h}${a}`, date, status: { ...ev.status, type: { ...ev.status.type, state } },
    competitions: [{ ...comp, date, competitors: comp.competitors.map((c) => ({ ...c, team: { ...c.team, id: c.homeAway === 'home' ? h : a } })) }] }));
  return b;
};
// ESPN simulado para getProps sin partido: scoreboard(url) da el tablero; down(url), si ESPN corta con 403. Plantillas de 3.
const mockEspn = (t, scoreboard, down = () => false) => {
  const urls = [];
  sources.clear(); // los 403 de otra prueba no dejan a ESPN en pausa para esta
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url));
    const u = new URL(url), team = /teams\/(\d+)\/roster$/.exec(u.pathname)?.[1];
    const off = down(u);
    if (off) return new Response('{}', { status: off === true ? 403 : off });
    if (u.pathname.endsWith('/scoreboard')) return reply(scoreboard(u));
    if (team) {
      const r = fx('roster-nba.json');
      return reply({ ...r, team: { ...r.team, id: team }, athletes: r.athletes.map((a) => ({ ...a, id: `${team}0${a.id}` })) });
    }
    if (u.pathname.endsWith('/gamelog')) return reply(u.searchParams.get('season') ? rekey(fx('gamelog-nba.json'), 'p') : fx('gamelog-nba.json'));
    return new Response('{}', { status: 404 });
  });
  return urls;
};

test('getProps: con más del 10 % de plantillas o de game logs caídos, 502 (no se cachea un vacío); uno caído entre 18 sigue', async (t) => {
  let down = (u) => u.pathname.endsWith('/roster');
  mockEspn(t, () => board([['70', '71', 'pre', '2026-10-21T23:00Z'], ['72', '73', 'pre', '2026-10-21T23:00Z'], ['74', '75', 'pre', '2026-10-21T23:00Z']]), (u) => down(u));
  await assert.rejects(getProps('ucl'), { status: 502, message: /plantillas/ }); // antes: 200 con data: [] y 30 min en la CDN
  sources.clear();
  const failed = (ids) => (u) => ids.some((id) => u.pathname.endsWith(`/athletes/${id}/gamelog`));
  down = failed(['7004433188', '7105142621']); // 2 de 18 jugadores
  await assert.rejects(getProps('ucl'), { status: 502, message: /game logs/ });
  down = failed(['7004433188']);
  assert.ok(Array.isArray((await getProps('ucl')).data));
});

test('getProps: un 404 (jugador sin game log) no cuenta como caída', async (t) => {
  // Liga que no usa otro test: la caché de fetchJson guarda tableros y game logs entre tests.
  mockEspn(t, () => board([['80', '81', 'pre', '2026-10-21T23:00Z'], ['82', '83', 'pre', '2026-10-21T23:00Z'], ['84', '85', 'pre', '2026-10-21T23:00Z']]),
    (u) => u.pathname.includes('/athletes/80') && u.pathname.endsWith('/gamelog') && 404); // 6 de 18
  assert.ok(Array.isArray((await getProps('epl')).data));
});

test('getProps(liga) de noche: si ya empezaron todos los de hoy, los de mañana según el día de ESPN (hora de Nueva York)', async (t) => {
  // 02:00Z del 22 son las 22:00 del 21 en Nueva York: mañana es el 22, no el 23.
  const today = board([['60', '61', 'in', '2026-10-21T23:30Z'], ['62', '63', 'post', '2026-10-22T02:00Z']]);
  const next = board([['64', '65', 'pre', '2026-10-22T23:30Z'], ['66', '67', 'pre', '2026-10-23T00:00Z']]);
  const urls = mockEspn(t, (u) => (u.searchParams.get('dates') === '20261022' ? next : today));
  const res = await getProps('nba');
  assert.deepEqual(urls.filter((u) => u.includes('/scoreboard')).map((u) => new URL(u).searchParams.get('dates')), [null, '20261022']);
  assert.deepEqual(new Set(res.data.map((p) => p.gameId)), new Set(['96465', '96667']));
});

test('props: fútbol (Liga BetPlay) cotiza goles y tiros a partir del game log', () => {
  const games = Array.from({ length: 12 }, (_, i) => ({ minutes: 90, stats: { goals: i % 3 === 0 ? 1 : 0, shots: 2 + (i % 3), sot: i % 2, yc: 0 } }));
  const out = playerProps({ athlete: { id: '9', name: 'Delantero' }, games }, 'soccer', { league: 'colombia', gameId: 'g1', start: '2026-11-01T19:00Z', team: 'AME', opp: 'MIL' });
  assert.ok(out.some((p) => p.market === 'player_shots' && p.side === 'Over'));
  assert.ok(out.every((p) => p.league === 'colombia' && p.books[0].price > 1));
});

test('rival: oppEvents/oppTotals suman lo permitido contra la media previa; el factor escala media y varianza', () => {
  // 10 partidos de 10 puntos (del más reciente al más viejo) y el más reciente, 20 contra el equipo 7.
  const games = [{ minutes: 30, date: '2026-01-11', opp: { id: 7 }, stats: { pts: 20 } },
    ...Array.from({ length: 10 }, (_, i) => ({ minutes: 30, date: `2026-01-0${i}`, opp: { id: 9 }, stats: { pts: 10 } }))];
  const ev = oppEvents(games, ['pts']);
  assert.equal(ev.length, 3); // con al menos 8 previos: los 2 más viejos no cuentan
  assert.deepEqual(oppTotals(ev)['7'].pts, { v: 20, e: 10 });
  const cfg = OPP.nba;
  const f = oppFactor({ v: 20, e: 10 }, 10, cfg);
  assert.ok(Math.abs(f - ((20 + cfg.k * 10) / (10 + cfg.k * 10)) ** cfg.w) < 1e-12); // (v + k·m20) / (e + k·m20)
  // Con vida media h, un partido de hace h días pesa la mitad que uno de hoy.
  const at = Date.parse('2026-03-01T00:00:00Z'), ago = (d) => new Date(at - d * 86_400_000).toISOString();
  const decayed = oppTotals([{ opp: '7', stat: 'pts', date: ago(0), v: 10, e: 8 }, { opp: '7', stat: 'pts', date: ago(45), v: 20, e: 16 }], { at, h: 45 });
  assert.ok(Math.abs(decayed['7'].pts.v - 20) < 1e-9 && Math.abs(decayed['7'].pts.e - 16) < 1e-9);
  assert.deepEqual(oppTotals([{ opp: '7', stat: 'pts', date: ago(45), v: 20, e: 16 }])['7'].pts, { v: 20, e: 16 }); // sin h, todo igual
  assert.equal(cfg.h, 45);
  assert.ok(['pts', 'pra', 'stl', 'to', 'fta'].every((s) => cfg.stats.includes(s)), 'el rival ajusta también combos, robos, pérdidas y tiros libres');
  assert.equal(oppFactor(null, 10, cfg), 1);
  const r = propLine(Array(20).fill(10), 'count');
  const up = withOpp(r, 'count', 1.2);
  assert.ok(Math.abs(up.mean - r.mean * 1.2) < 1e-12 && Math.abs(up.variance - r.variance * 1.2) < 1e-12 && up.pOver > r.pOver);
  assert.equal(withOpp(r, 'binary', 1.2), r);
});

test('playerProps: con el rival en contra de los puntos sube la media de pts y su línea sale de esa media; no toca las demás', () => {
  const plain = playerProps(nbaLog(), 'basketball', ctx);
  const tough = playerProps(nbaLog(), 'basketball', { ...ctx, oppStats: { cfg: OPP.nba, totals: { pts: { v: 1100, e: 1000 } } } });
  const over = (ps, s) => ps.find((p) => p.stat === s && p.side === 'Over');
  const t = over(tough, 'pts');
  assert.ok(t.mean > over(plain, 'pts').mean && t.line >= over(plain, 'pts').line);
  assert.equal(t.line, bookLine('normal', t.mean, t.variance));
  assert.equal(over(tough, 'reb')?.p, over(plain, 'reb')?.p);
});

test('getProps: un jugador Out o suspendido en el reporte de lesiones no tiene props', async (t) => {
  const reply = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  let injured = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/summary')) return reply(fx('summary-nba-post.json'));
    if (u.pathname.endsWith('/roster')) return reply(fx('roster-nba.json'));
    if (u.pathname.endsWith('/gamelog')) return reply(u.searchParams.get('season') ? rekey(fx('gamelog-nba.json'), 'p') : fx('gamelog-nba.json'));
    if (u.pathname.endsWith('/injuries')) return reply({ injuries: [{ id: '8', injuries: injured }] });
    return new Response('{}', { status: 404 });
  });
  const roster = normRoster(fx('roster-nba.json'));
  const [out, suspended, dayToDay] = roster.slice(0, 3);
  injured = [[out, 'Out'], [suspended, 'Suspension'], [dayToDay, 'Day-To-Day']].map(([a, status]) => ({ status, athlete: { id: a.id, displayName: a.name } }));
  const ids = new Set((await getProps('nba', '401871339')).data.map((p) => p.athleteId));
  assert.ok(!ids.has(out.id) && !ids.has(suspended.id), 'Out y Suspension quedan fuera');
  assert.ok(ids.has(dayToDay.id), 'Day-To-Day puede jugar: sigue');
});

test('playerProps: un partido de 0 minutos no cuenta; sin el dato de minutos (null) sí', async () => {
  const { played } = await import('../lib/props.mjs');
  assert.deepEqual([{ minutes: 0 }, { minutes: null }, {}, { minutes: 31 }].map(played), [false, true, true, true]);
  const log = nbaLog();
  const zero = { ...log.games[0], eventId: 'dnp', minutes: 0, stats: Object.fromEntries(Object.keys(log.games[0].stats).map((k) => [k, 0])) };
  const key = (ps) => ps.map((p) => [p.id, p.p, p.mean, p.n]);
  assert.deepEqual(key(playerProps({ ...log, games: [zero, ...log.games] }, 'basketball', ctx)), key(playerProps(log, 'basketball', ctx)));
  const noMin = { ...zero, minutes: null };
  assert.equal(playerProps({ ...log, games: [noMin, ...log.games] }, 'basketball', ctx).find((p) => p.stat === 'pts').n, 13);
});

test('propLine: la varianza de los conteos del baloncesto lleva su factor medido; la normal y los demás deportes, ×1', async () => {
  const { PROP_VAR, PROP_CENTER } = await import('../public/betmath.js');
  const vals = [3, 7, 4, 9, 2, 8, 5, 11, 6, 4, 10, 3];
  const [plain, nba] = [propLine(vals, 'count'), propLine(vals, 'count', 'basketball')];
  assert.ok(Math.abs(nba.variance - PROP_VAR.basketball.count * plain.variance) < 1e-12);
  assert.equal(nba.mean, propMean(vals, 'count', 'basketball')); // la media lleva los pesos y el sesgo del baloncesto
  assert.equal(propLine(vals, 'count', 'soccer').variance, plain.variance);
  assert.equal(propLine(vals, 'normal', 'basketball').variance, PROP_VAR.basketball.normal * propLine(vals, 'normal').variance);
  assert.equal(PROP_CENTER, 'all'); // alrededor de la media de todos: centrar en la mezcla perdió en el backtest
  const m = vals.reduce((s, x) => s + x, 0) / vals.length;
  assert.ok(Math.abs(plain.variance - vals.reduce((s, x) => s + (x - m) ** 2, 0) / (vals.length - 1)) < 1e-12);
  const over = playerProps(nbaLog(), 'basketball', { ...ctx, start: null }).find((p) => p.stat === 'reb' && p.side === 'Over'), rebs = nbaLog().games.map((g) => g.stats.reb);
  assert.ok(Math.abs(over.variance - propLine(rebs, 'count', 'basketball', 'reb').variance) < 1e-12);
  // Con su estadística: factor propio y la varianza encogida a la típica de la liga con peso k (con 12 partidos, casi toda prestada).
  const { PROP_LIGA } = await import('../public/betmath.js'), { k, razon } = PROP_LIGA.basketball, s2 = propLine(rebs, 'count').variance, n = rebs.length;
  assert.ok(Math.abs(over.variance - PROP_VAR.basketball.reb * (n * s2 + k * razon.reb * propMean(rebs, 'count', 'basketball')) / (n + k)) < 1e-9);
});

test('propMean: pesos y sesgo medidos en el baloncesto; los de siempre en los demás deportes y en los binarios', () => {
  const vals = [30, 10, 20, 25, 15, 5, 35, 12, 18, 22, 8, 28, 14, 16, 26, 9, 21, 19, 11, 24, 40, 2];
  const a = (n) => avg(vals.slice(0, n));
  const old = 0.5 * a(10) + 0.3 * avg(vals) + 0.2 * a(5);
  assert.equal(propMean(vals, 'count', 'soccer'), old);
  assert.equal(propMean(vals, 'binary', 'basketball'), old);
  assert.equal(propMean(vals, 'count'), old);
  for (const kind of ['normal', 'count']) {
    const [w5, w10, w20, wall] = PROP_MIX.basketball[kind];
    assert.ok(Math.abs(w5 + w10 + w20 + wall - 1) < 1e-12, `los pesos de ${kind} suman 1`);
    const want = (w5 * a(5) + w10 * a(10) + w20 * a(20) + wall * avg(vals)) * PROP_BIAS.basketball[kind];
    assert.ok(Math.abs(propMean(vals, kind, 'basketball') - want) < 1e-12, kind);
  }
  assert.ok(PROP_BIAS.basketball.normal < 1 && PROP_BIAS.basketball.count < 1); // el Más salía menos de lo prometido
  assert.equal(propMean([3, 3, 3, 3, 3, 3, 3, 3], 'count', 'soccer'), 3);
});

test('props en dos pasos: minutos de los últimos 3 × tasa de todos; encendido donde se midió (NBA y WNBA) y con el sesgo de la forma', async () => {
  const { twoStepMean, MINUTES_MIX, minutesMixOf } = await import('../lib/props.mjs');
  const { PROP_BIAS } = await import('../public/betmath.js');
  assert.deepEqual(MINUTES_MIX, { nba: 0.25, wnba: 0.25 }); // WNBA 2026: −0.0037 ± 0.0005
  assert.equal(twoStepMean(Array(7).fill([10, 30])), null);
  const games = Array.from({ length: 20 }, (_, i) => ({ minutes: i < 3 ? 36 : 24, stats: { pts: 12 + (i % 5) } }));
  const pts = games.map((g) => [g.stats.pts, g.minutes]);
  assert.ok(Math.abs(twoStepMean(pts) - 36 * (280 / (3 * 36 + 17 * 24))) < 1e-12);
  const log = { athlete: { id: '1', name: 'Uno' }, games }, of = (ctx) => playerProps(log, 'basketball', { gameId: 'g', team: 'A', opp: 'B', ...ctx }).find((p) => p.stat === 'pts' && p.side === 'Over');
  const off = of({ league: 'otra' }), on = of({ league: 'nba' });
  assert.equal(of({ league: 'nba', minutesMix: 0 }).mean, off.mean);
  // De 24 a 36 minutos es más de un 25 %: el rol cambió y los minutos de ahora pesan la mitad (MINUTES_JUMP). Con 27, un cuarto.
  const mezcla = (m, w) => (1 - w) * off.mean + w * PROP_BIAS.basketball.normal * m;
  assert.ok(Math.abs(on.mean - mezcla(twoStepMean(pts), 0.5)) < 1e-9);
  assert.ok(on.mean > off.mean); // juega más minutos que antes
  assert.equal(minutesMixOf(games, 'nba'), 0.5);
  assert.equal(minutesMixOf(games.map((g, i) => ({ minutes: i < 3 ? 27 : 24 })), 'nba'), 0.25);
  assert.equal(minutesMixOf(games.map((g, i) => ({ minutes: i < 3 ? 15 : 24 })), 'nba'), 0.5);
  assert.equal(minutesMixOf(games, 'wnba'), 0.25); // allá el salto de minutos no se notó: siempre un cuarto
  assert.equal(minutesMixOf(games, 'otra'), 0);
});

test('regreso: quien vuelve de una pausa produce menos; sin fecha, en otra liga o jugando seguido no cambia nada', async () => {
  const { regreso } = await import('../lib/props.mjs'), dia = (n) => [{ date: new Date(Date.parse('2026-12-27T00:00:00Z') - n * 86_400_000).toISOString() }], f = (n, l = 'nba') => regreso(dia(n), '2026-12-27T00:00:00Z', l);
  assert.deepEqual([f(1), f(5), f(2, 'wnba')], [1, 1, 1]);
  assert.ok(Math.abs(f(10) - 0.95) < 1e-9 && Math.abs(f(15) - 0.9) < 1e-9 && Math.abs(f(40) - 0.9) < 1e-9 && Math.abs(f(170) - 0.93) < 1e-9);
  assert.equal(regreso([], '2026-12-27T00:00:00Z', 'nba'), 1);
  assert.equal(regreso(dia(20), undefined, 'nba'), 1);
  // La línea y la p salen de la media ya bajada.
  const log = { athlete: { id: '1', name: 'Uno' }, games: Array.from({ length: 20 }, (_, i) => ({ minutes: 30, date: new Date(Date.parse('2026-12-01T00:00:00Z') - 2 * i * 86_400_000).toISOString(), stats: { pts: 20 + (i % 5) } })) };
  const de = (start) => playerProps(log, 'basketball', { league: 'nba', gameId: 'g', team: 'A', opp: 'B', start }).find((p) => p.stat === 'pts' && p.side === 'Over');
  assert.ok(Math.abs(de('2026-12-21T00:00:00Z').mean / de('2026-12-03T00:00:00Z').mean - 0.9) < 1e-9);
  assert.ok(de('2026-12-21T00:00:00Z').line < de('2026-12-03T00:00:00Z').line);
});

test('doble-doble con sus partes: dos o más de tres', async () => {
  const { ddDePartes } = await import('../lib/props.mjs');
  assert.equal(ddDePartes([1, 1, 0]), 1);
  assert.equal(ddDePartes([1, 0, 0]), 0);
  assert.ok(Math.abs(ddDePartes([0.5, 0.5, 0.5]) - 0.5) < 1e-12);
});

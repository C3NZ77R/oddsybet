// Detalles finos (lib/micro.mjs, public/tennis-micro.js): reductores puros con casos a mano y con scoreboards grabados; sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normSoccerYear, soccerMicro, normBasketMonth, basketMicro, bucketOf, getMicro, clearMicroCache, BUCKETS, LAST_N } from '../lib/micro.mjs';
import { keyMoments, MOMENTS } from '../public/tennis-micro.js';
import { handler } from '../server.mjs';

const fixture = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-19T12:00Z');

// Un partido de scoreboard con sus goles y tarjetas: g = [minuto, equipo, extra].
const soccerEv = (id, date, [hs, as], details, completed = true) => ({
  id, date, competitions: [{ date, status: { type: { completed } },
    competitors: [{ homeAway: 'home', team: { id: 'H' }, score: String(hs) }, { homeAway: 'away', team: { id: 'A' }, score: String(as) }],
    details: details.map(([clock, team, extra = {}]) => ({ clock: { displayValue: clock }, team: { id: team }, scoringPlay: true, redCard: false, yellowCard: false, shootout: false, ...extra })) }],
});
const card = (red = false) => ({ scoringPlay: false, yellowCard: !red, redCard: red });

test('micro: el tramo sale del minuto base y el añadido se queda en su tiempo', () => {
  assert.deepEqual([1, 15, 16, 45, 46, 75, 76, 90].map(bucketOf), [0, 0, 1, 2, 3, 4, 5, 5]);
  assert.equal(BUCKETS.length, 6);
  const [m] = normSoccerYear({ events: [soccerEv('1', '2026-12-01T20:00Z', [1, 1], [["45'+3'", 'H'], ["90'+4'", 'A']])] });
  assert.deepEqual(m.goals, [[45, 0], [90, 1]]);
});

test('micro: descarta partidos sin terminar, con goles que no cuadran y los goles de la tanda o la prórroga', () => {
  const events = [
    soccerEv('1', '2026-12-01T20:00Z', [2, 0], [["10'", 'H']]), // falta un gol en details
    soccerEv('2', '2026-12-02T20:00Z', [0, 0], [], false), // aplazado
    soccerEv('3', '2026-12-03T20:00Z', [2, 1], [["30'", 'H'], ["80'", 'A'], ["105'", 'H'], ["120'", 'H', { shootout: true }]]),
  ];
  const out = normSoccerYear({ events });
  assert.deepEqual(out.map((m) => m.id), ['3']);
  assert.deepEqual(out[0].score, [1, 1]); // a los 90'
  assert.deepEqual(out[0].goals, [[30, 0], [80, 1]]);
});

test('micro: goles por tramo, quién marcó primero, descanso, goles tardíos y tarjetas', () => {
  const matches = normSoccerYear({ events: [
    // H gana 2-1 remontando: recibe primero (20'), empata al 44', gana al 88'.
    soccerEv('1', '2026-12-01T20:00Z', [2, 1], [["20'", 'A'], ["44'", 'H'], ["88'", 'H'], ["30'", 'H', card()], ["70'", 'H', card()], ["85'", 'A', card(true)]]),
    // 0-0
    soccerEv('2', '2026-12-05T20:00Z', [0, 0], []),
    // H pierde 0-1 con gol al 90'+2'
    soccerEv('3', '2026-12-09T20:00Z', [0, 1], [["90'+2'", 'A']]),
  ] });
  const h = soccerMicro(matches, 'H', { now: NOW });
  assert.equal(h.n, 3);
  assert.deepEqual(h.gf, [0, 0, 1, 0, 0, 1]);
  assert.deepEqual(h.ga, [0, 1, 0, 0, 0, 1]);
  assert.deepEqual(h.half, { gf: [1, 1], ga: [1, 1] });
  assert.deepEqual(h.scoredFirst, { n: 0, w: 0, d: 0, l: 0 });
  assert.deepEqual(h.concededFirst, { n: 2, w: 1, d: 0, l: 1 });
  assert.equal(h.goalless, 1);
  assert.deepEqual(h.htLevel, { n: 3, w: 1, d: 1, l: 1 });
  assert.deepEqual([h.lateFor, h.lateAgainst, h.bothHalves], [1, 1, 1]);
  assert.deepEqual([h.yellows, h.yellowsHalf, h.reds], [2, [1, 1], 0]);
  const a = soccerMicro(matches, 'A', { now: NOW });
  assert.deepEqual(a.scoredFirst, { n: 2, w: 1, d: 0, l: 1 });
  assert.equal(a.reds, 1);
  // Un partido posterior al corte no cuenta (el partido que se describe y los que vinieron después).
  assert.equal(soccerMicro(matches, 'H', { now: Date.parse('2026-12-04T00:00Z') }).n, 1);
  assert.equal(soccerMicro(matches, 'H', { now: NOW, n: 2 }).n, 2);
});

test('micro: fixture de la Liga BetPlay, los goles por tramo suman los del marcador y cada partido cae en una situación', () => {
  const matches = normSoccerYear(fixture('scoreboard-year-colombia.json'));
  assert.ok(matches.length > 30);
  const id = matches.at(-1).homeId;
  const t = soccerMicro(matches, id, { now: NOW });
  assert.ok(t.n > 0 && t.n <= LAST_N);
  const sum = (xs) => xs.reduce((s, v) => s + v, 0);
  const mine = matches.filter((m) => m.homeId === id || m.awayId === id).sort((x, y) => Date.parse(y.date) - Date.parse(x.date)).slice(0, LAST_N);
  assert.equal(sum(t.gf), sum(mine.map((m) => m.score[m.homeId === id ? 0 : 1])));
  assert.equal(sum(t.ga), sum(mine.map((m) => m.score[m.homeId === id ? 1 : 0])));
  assert.equal(t.scoredFirst.n + t.concededFirst.n + t.goalless, t.n);
  assert.equal(t.htLead.n + t.htLevel.n + t.htTrail.n, t.n);
});

test('micro: básquet, puntos por cuarto, descanso y prórroga', () => {
  const ev = (id, date, home, away, type = 2) => ({ id, date, season: { type }, competitions: [{ date, status: { type: { completed: true } }, competitors: [
    { homeAway: 'home', team: { id: 'H' }, score: String(home.reduce((s, v) => s + v, 0)), linescores: home.map((value) => ({ value })) },
    { homeAway: 'away', team: { id: 'A' }, score: String(away.reduce((s, v) => s + v, 0)), linescores: away.map((value) => ({ value })) }] }] });
  const matches = normBasketMonth({ events: [
    ev('1', '2026-12-01T00:00Z', [30, 20, 25, 25], [20, 25, 30, 20]), // H gana el descanso por 5 y gana
    ev('2', '2026-12-03T00:00Z', [20, 20, 30, 30, 10], [25, 25, 25, 25, 5]), // H pierde el descanso, remonta en la prórroga
    ev('3', '2026-10-05T00:00Z', [20, 20, 20, 20], [30, 30, 30, 30], 1), // pretemporada: fuera
    ev('4', '2026-12-04T00:00Z', [20, 20, 20], [30, 30, 30]), // tres parciales: fuera
  ] });
  assert.deepEqual(matches.map((m) => m.id), ['1', '2']);
  const h = basketMicro(matches, 'H', { now: NOW });
  assert.deepEqual(h, { teamId: 'H', n: 2, pf: [50, 40, 55, 55], pa: [45, 50, 55, 45], qWon: [1, 0, 1, 2], htLead: { n: 1, w: 1 }, htTrail: { n: 1, w: 1 }, ot: 1, secondHalf: 1 });
  const real = normBasketMonth(fixture('scoreboard-month-nba.json'));
  assert.ok(real.length > 40);
  const t = basketMicro(real, real[0].homeId, { now: NOW });
  assert.ok(t.n > 0 && t.pf.every((v) => v / t.n > 15 && v / t.n < 45));
});

// Scoreboard del día (summary) + scoreboards por año, sin red.
async function withEspn(routes, fn) {
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    seen.push(u.pathname + u.search);
    const body = routes(u);
    return body ? new Response(JSON.stringify(body)) : new Response('{}', { status: 404 });
  };
  clearMicroCache();
  try { await fn(seen); } finally { globalThis.fetch = real; clearMicroCache(); }
}
const summary = (home, away, date) => ({ header: { id: '99', competitions: [{ id: '99', date, status: { type: { state: 'pre' } },
  competitors: [{ homeAway: 'home', id: home, team: { id: home, abbreviation: 'LOC', displayName: 'Local' } }, { homeAway: 'away', id: away, team: { id: away, abbreviation: 'VIS', displayName: 'Visita' } }] }] } });

test('micro: getMicro junta la copa con su liga y describe a los dos equipos', () => withEspn(
  (u) => (u.pathname.endsWith('/summary') ? summary('2919', '8109', '2026-12-19T23:00Z')
    : u.pathname.endsWith('/col.1/scoreboard') && u.searchParams.get('dates') === '2026' ? fixture('scoreboard-year-colombia.json')
      : u.pathname.endsWith('/scoreboard') ? { events: [] } : null),
  async (seen) => {
    const m = await getMicro('copacolombia', '99', { now: NOW });
    assert.equal(m.sport, 'soccer');
    assert.deepEqual(m.buckets, BUCKETS);
    assert.equal(m.home.teamId, '2919');
    assert.ok(m.home.n > 0 && m.away.n > 0);
    const boards = seen.filter((p) => p.includes('/scoreboard'));
    assert.deepEqual(boards.map((p) => p.match(/soccer\/([^/]+)\/scoreboard\?dates=(\d+)/).slice(1).join(' ')).sort(), ['col.1 2025', 'col.1 2026', 'col.copa 2025', 'col.copa 2026']);
    await getMicro('copacolombia', '99', { now: NOW }); // la segunda sale de la memoria
    assert.equal(seen.filter((p) => p.includes('/scoreboard')).length, 4);
  },
));

test('micro: si ESPN no da ningún scoreboard, 502; tenis y Euroliga, 400', () => withEspn(
  (u) => (u.pathname.endsWith('/summary') ? summary('1', '2', '2026-12-19T23:00Z') : null),
  async () => {
    await assert.rejects(getMicro('colombia', '99', { now: NOW }), (e) => e.status === 502);
    await assert.rejects(getMicro('atp', '99'), (e) => e.status === 400);
    await assert.rejects(getMicro('euroliga', '99'), (e) => e.status === 400);
  },
));

test('server: /api/micro valida y responde con 30 min de CDN', () => withEspn(
  (u) => (u.pathname.endsWith('/summary') ? summary('17', '3', '2026-12-19T23:00Z') : u.pathname.endsWith('/nba/scoreboard') ? fixture('scoreboard-month-nba.json') : null),
  async () => {
    const call = async (path) => {
      let status, body, headers;
      await handler({ url: path, method: 'GET' }, { writeHead(s, h) { status = s; headers = h; return this; }, end(b) { body = JSON.parse(b); } });
      return { status, body, headers };
    };
    assert.equal((await call('/api/micro?league=nba')).status, 400);
    assert.equal((await call('/api/micro?league=nba&id=abc')).status, 400);
    assert.equal((await call('/api/micro?league=atp&id=1')).status, 400);
    const { status, body, headers } = await call('/api/micro?league=nba&id=99');
    assert.equal(status, 200);
    assert.equal(body.data.sport, 'basketball');
    assert.equal(body.data.home.pf.length, 4);
    assert.match(headers['cache-control'], /s-maxage=1800/);
  },
));

// ---------- tenis ----------
const tm = (id, winner, sets, extra = {}) => ({ id, a: { id: 'P' }, b: { id: 'R' }, winner, sets, bestOf: 3, retired: false, tournament: 'ATP 250', ...extra });

test('tenis: momentos clave desde los sets', () => {
  const matches = [
    tm('1', 'a', [[7, 6, 7, 3], [6, 4]]), // gana el desempate y sin ceder set
    tm('2', 'a', [[4, 6], [7, 5], [6, 3]]), // remonta, gana el siguiente a un set perdido y el decisivo
    tm('3', 'b', [[6, 3], [6, 7, 5, 7], [2, 6]]), // pierde desempate, el set siguiente y el decisivo
    tm('4', 'a', [[6, 1], [2, 1]], { retired: true }), // retiro: fuera
    tm('5', 'a', [[4, 3], [4, 2], [4, 1]], { tournament: 'Next Gen ATP Finals' }), // sets cortos: fuera
    { ...tm('6', 'a', [[6, 0], [6, 0]]), a: { id: 'R' }, b: { id: 'P' } }, // como jugador b: pierde 0-6 0-6
    tm('7', 'a', [[6, 2], [6, 2]], { a: { id: 'X' }, b: { id: 'Y' } }), // de otros
  ];
  const k = keyMoments(matches, 'P');
  assert.equal(k.n, 4);
  assert.deepEqual(k.tiebreaks, { k: 1, n: 2 });
  assert.deepEqual(k.closeSets, { k: 2, n: 3 });
  assert.deepEqual(k.decider, { k: 1, n: 2 });
  assert.deepEqual(k.wonFirst, { k: 1, n: 2 });
  assert.deepEqual(k.lostFirst, { k: 1, n: 2 });
  assert.deepEqual(k.afterLostSet, { k: 1, n: 3 });
  assert.deepEqual(k.straight, { k: 1, n: 4 });
  assert.deepEqual(MOMENTS.map(([key]) => key).sort(), Object.keys(k).filter((x) => x !== 'n').sort());
  assert.equal(keyMoments([], 'P').n, 0);
});

test('tenis: en un Grand Slam el set decisivo es el quinto', () => {
  const five = tm('1', 'a', [[6, 4], [3, 6], [6, 4], [3, 6], [6, 4]], { bestOf: 5 });
  const four = tm('2', 'a', [[6, 4], [3, 6], [6, 4], [6, 4]], { bestOf: 5 });
  assert.deepEqual(keyMoments([five, four], 'P').decider, { k: 1, n: 1 });
});

// ---------- vistas ----------
test('vista: Detalles finos pinta tramos y situaciones de fútbol, cuartos de básquet, y escapa los nombres', async () => {
  const { microHtml, hasMicro } = await import('../public/views/games.js');
  const matches = normSoccerYear(fixture('scoreboard-year-colombia.json'));
  const [home, away] = [matches.at(-1).homeId, matches.at(-1).awayId];
  const d = { home: { abbr: '<LOC>', name: 'Local' }, away: { abbr: '', name: 'Visita & Cía' } };
  const s = microHtml(d, { sport: 'soccer', buckets: BUCKETS, home: soccerMicro(matches, home, { now: NOW }), away: soccerMicro(matches, away, { now: NOW }) });
  assert.match(s, /Goles por tramo/);
  assert.match(s, /76-90&#39;|76-90'/);
  assert.match(s, /Marcó primero/);
  assert.match(s, /&lt;LOC&gt;/);
  assert.match(s, /Visita &amp; Cía/);
  assert.doesNotMatch(s, /<LOC>/);
  const real = normBasketMonth(fixture('scoreboard-month-nba.json'));
  const b = microHtml(d, { sport: 'basketball', home: basketMicro(real, real[0].homeId, { now: NOW }), away: basketMicro(real, real[0].awayId, { now: NOW }) });
  assert.match(b, /Puntos por cuarto/);
  assert.match(b, /remontó/);
  assert.match(String(microHtml(d, { sport: 'soccer', buckets: BUCKETS, home: soccerMicro([], 'x'), away: soccerMicro([], 'y') })), /no tiene partidos anteriores/);
  assert.equal(hasMicro({ espn: 'col.1', sport: 'soccer' }), true);
  assert.equal(hasMicro({ espn: null, src: 'euroleague', sport: 'basketball' }), false);
  assert.equal(hasMicro({ espn: 'atp', sport: 'tennis' }), false);
});

test('vista: Momentos clave del tenista con k de n y aviso de muestra pequeña', async () => {
  const { momentsHtml } = await import('../public/views/tennis-player.js');
  const s = String(momentsHtml([tm('1', 'a', [[7, 6, 7, 3], [6, 4]]), tm('2', 'b', [[6, 4], [4, 6], [3, 6]])], 'P'));
  assert.match(s, /Desempates ganados/);
  assert.match(s, /1 de 1 · muestra pequeña/);
  assert.match(s, /En 2 partidos terminados/);
  assert.match(String(momentsHtml([], 'P')), /Sin partidos terminados/);
});

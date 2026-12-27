// Precio justo y valor: margen de la línea por potencias para la cuota mínima, varias casas en la misma llamada a The
// Odds API, puerta de frescura del valor contra Betano y CLV sin ceros falsos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fair, fairPower, lineOf, powOf } from '../lib/book.mjs';
import { getMarkets, getPicks, minOdds } from '../lib/markets.mjs';
import { pinnacleLines, pinnacleLine, consensusLine, BOOKS, USE_CONSENSUS, _reset } from '../lib/pinnacle.mjs';
import { closeAt, closeOf, closing, runTick } from '../lib/picklog.mjs';

const H = 3_600_000;
const us = (dec) => (dec >= 2 ? (dec - 1) * 100 : -100 / (dec - 1)); // cuota decimal → americana (lo que trae ESPN)

// ---------- 47: margen por potencias ----------
test('fairPower: el no favorito carga más margen; la cuota mínima queda por encima de la justa por potencias', () => {
  for (const [odds, prop, pow] of [[[1.25, 6.5, 11], 0.087, 0.077], [[1.12, 9.5, 21], 0.0455, 0.0346]]) {
    const a = fair(odds), b = fairPower(odds);
    assert.ok(Math.abs(b.reduce((s, x) => s + x, 0) - 1) < 1e-12);
    assert.ok(Math.abs(a[2] - prop) < 6e-4 && Math.abs(b[2] - pow) < 6e-4, `${a[2]} ${b[2]}`);
    assert.ok(b[0] > a[0] && b[2] < a[2]);
    // El fallo: con la proporcional, la mínima del visitante (12.07 y 23.06) era menor que su cuota justa por potencias.
    assert.ok(minOdds(a[2]) < 1 / b[2]);
    assert.ok(minOdds(Math.min(a[2], b[2])) >= 1 / b[2]);
    // El favorito se queda con la p publicada: su mínima no baja.
    assert.equal(minOdds(Math.min(a[0], b[0])), minOdds(a[0]));
  }
  assert.deepEqual(fairPower([1.91, 1.91]), [0.5, 0.5]);
  assert.equal(fairPower([1.5, null]), null);
  assert.deepEqual(fairPower([2.1, 2.1]), fair([2.1, 2.1])); // sin margen: proporcional
});

test('lineOf: pow es la misma línea por potencias; powOf solo la devuelve si cambia algo', () => {
  const o = (h, d, a) => ({ homeTeamOdds: { moneyLine: us(h) }, drawOdds: { moneyLine: us(d) }, awayTeamOdds: { moneyLine: us(a) }, overUnder: 2.5, overOdds: -110, underOdds: -110 });
  const line = lineOf(o(1.25, 6.5, 11));
  assert.ok(Math.abs(line.ml[2] - 0.087) < 6e-4 && Math.abs(line.pow.ml[2] - 0.077) < 6e-4);
  assert.equal(line.pow.total.p, line.total.p);
  assert.equal(powOf(line), line.pow);
  assert.equal(powOf(lineOf({ homeTeamOdds: { moneyLine: -110 }, awayTeamOdds: { moneyLine: -110 }, spread: -2.5 })), null); // parejo: nada cambia
  assert.equal(powOf(null), null);
  assert.equal(powOf({ ml: [0.5, 0.5] }), null);
});

// ESPN simulado (como test/markets-betano.test.mjs): 4 equipos y un partido por jugar con línea de la casa.
async function withEspn(route, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => { const body = await route(new URL(url)); return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 }); };
  try { return await fn(); } finally { globalThis.fetch = real; }
}
const NAMES = { 1: 'Atlético Rojo', 2: 'Deportivo Azul', 3: 'Real Verde', 4: 'Sporting Gris' };
const ev = (id, date, homeId, awayId, hs, as, state = 'post') => ({ id, date, seasonType: { type: 2 },
  competitions: [{ id, date, neutralSite: false, status: { period: 2, type: { state, completed: state === 'post' } },
    competitors: [[homeId, 'home', hs], [awayId, 'away', as]].map(([t, homeAway, value]) => ({ homeAway, id: t, team: { id: t, displayName: NAMES[t] }, score: { value } })) }] });
const START = '2026-04-11T19:00:00.000Z', T = Date.parse(START), NOW = T - 10 * H;
function league(odds) {
  const ids = Object.keys(NAMES), events = [];
  let k = 0;
  for (const h of ids) for (const a of ids) if (h !== a) events.push(ev(`r${k}`, new Date(Date.UTC(2026, 0, 3 + 7 * k++, 19)).toISOString(), h, a, 1, 1));
  const next = ev('g', START, '1', '2', 0, 0, 'pre');
  next.competitions[0].odds = [odds];
  return (u) => {
    const path = u.pathname.replace(/^\/apis\/site\/v2\/sports\/[a-z]+\//, '');
    if (path === 'esp.1/teams') return { sports: [{ leagues: [{ teams: ids.map((id) => ({ team: { id } })) }] }] };
    const team = /^esp\.1\/teams\/(\d+)\/schedule$/.exec(path)?.[1];
    if (team) return { events: events.filter((e) => e.competitions[0].competitors.some((c) => c.id === team)) };
    return path === 'esp.1/scoreboard' ? { events: [next] } : null;
  };
}
// Solo 1X2: con dos λ la grilla lo reproduce casi exacto (con un total que no cuadra, el ajuste reparte el error).
const dk = (h, d, a) => ({ homeTeamOdds: { moneyLine: us(h) }, drawOdds: { moneyLine: us(d) }, awayTeamOdds: { moneyLine: us(a) } });
// Betano lista primero al visitante de Oddsy: ml = [visitante, empate, local].
const book = (g, at) => ({ games: [{ t: T, teams: ['Deportivo Azul', 'Atletico Rojo'], ou: [], ...g, at }] });

test('partido anclado: la mínima del visitante sale de la p por potencias y su «valor» a 12.50 desaparece; la puerta de frescura', async () => {
  await withEspn(league(dk(1.25, 6.5, 11)), async () => {
    const opts = { date: '20260411', now: NOW };
    const g = (await getMarkets('laliga', opts)).data[0];
    assert.equal(g.x.mkt, 1);
    assert.equal(g.lineAt, NOW, 'la línea de ESPN es de ahora');
    const away = g.markets.find((m) => m.key === '1x2').selections.find((s) => s.name === 'Visitante');
    const home = g.markets.find((m) => m.key === '1x2').selections.find((s) => s.name === 'Local');
    assert.ok(Math.abs(away.p - 0.087) < 0.004 && Math.abs(away.pPow - 0.077) < 0.004, `${away.p} ${away.pPow}`);
    assert.ok(home.pPow > home.p);
    assert.ok(minOdds(away.p) < 12.98 && minOdds(away.pPow) >= 12.98);
    // Betano paga 12.50 al visitante, leído hace media hora: +9 % con la p publicada, pero bajo la mínima por potencias.
    // Más de 2.5 un céntimo sobre su mínima: valor de ~5 %.
    const over = g.markets.find((m) => m.key === 'ou' && m.selections[0].line === 2.5).selections[0];
    const b = (at) => book({ ml: [12.5, 6.3, 1.24], ou: [[2.5, minOdds(Math.min(over.p, over.pPow)) + 0.01, 1.2]] }, at); // como pickOf: la mínima sale de la p más baja
    const fresh = (await getPicks('laliga', { ...opts, book: b(NOW - 0.5 * H) })).data[0];
    assert.equal(fresh.value.some((p) => p.market === '1x2' && p.name === 'Visitante'), false);
    // El Más de 2.5 sí es valor... solo con la lectura de la misma hora que la línea.
    const more = (v) => v.filter((p) => p.market === 'ou' && p.name === 'Más').length;
    assert.equal(more(fresh.value), 1);
    const old = (await getPicks('laliga', { ...opts, book: b(NOW - 2 * H) })).data[0];
    assert.deepEqual(old.betano, { at: NOW - 2 * H, fresh: true }, 'la lectura sigue valiendo para mostrar cuotas');
    assert.deepEqual(old.value, [], 'pero con 2 h de diferencia la ventaja puede ser la línea que se movió');
  });
});

// ---------- 48: varias casas en la misma llamada ----------
const out = (name, price, point) => ({ name, price, ...(point != null && { point }) });
const soc = (key, h, d, a, extra = {}) => ({ key, ...extra, markets: [{ key: 'h2h', outcomes: [out('Leeds United', h), out('Draw', d), out('West Ham United', a)] }] });
const EVENT = { home_team: 'Leeds United', away_team: 'West Ham United', commence_time: '2026-12-12T15:00:00Z',
  bookmakers: [soc('pinnacle', 1.25, 6.5, 11, { last_update: '2026-12-10T09:00:00Z' }), soc('williamhill', 1.3, 5.5, 9), soc('unibet_eu', 1.28, 6, 10), soc('betsson', 1.28, 6, 10)] };
const GAME = { id: 'g1', start: '2026-12-12T15:00:00Z', home: { name: 'Leeds United' }, away: { name: 'West Ham United' } };

test('pinnacleLines: pide las 10 casas en una llamada, guarda Pinnacle y el consenso, y cotiza con Pinnacle (consenso apagado)', async () => {
  _reset();
  const urls = [], t0 = Date.parse('2026-12-10T10:00:00Z');
  const fetch = async (url) => { urls.push(url); return new Response(JSON.stringify([EVENT]), { headers: { 'x-requests-remaining': '400' } }); };
  const got = (await pinnacleLines('epl', [GAME], { key: 'k', fetch, now: () => t0 })).get('g1');
  assert.equal(urls.length, 1);
  assert.equal(BOOKS.split(',').length, 10, 'hasta 10 casas cuestan lo mismo que una');
  assert.ok(urls[0].includes(`bookmakers=${BOOKS}&markets=h2h,totals`));
  assert.equal(USE_CONSENSUS, false);
  assert.deepEqual({ ...got.pin, pow: undefined }, { ...pinnacleLine(EVENT), pow: undefined });
  assert.deepEqual(got.close, got.pin);
  assert.deepEqual({ ...got.consensus, pow: undefined }, { ...consensusLine(EVENT), pow: undefined });
  assert.ok(got.consensus.ml[0] < got.pin.ml[0], 'tres precios distintos: la mediana, no Pinnacle');
  assert.ok(got.pin.pow.ml[2] < got.pin.ml[2] && got.consensus.pow.ml[2] < got.consensus.ml[2]);
  assert.equal(got.at, Date.parse('2026-12-10T09:00:00Z'), 'la hora de la línea es la última actualización de Pinnacle');
  // Desde la caché, 11 h después: la misma hora de línea (no la de ahora), y con consensus se cotiza con el consenso.
  const later = (await pinnacleLines('epl', [GAME], { key: 'k', fetch, now: () => t0 + 11 * H, consensus: true })).get('g1');
  assert.equal(urls.length, 1);
  assert.equal(later.at, got.at);
  assert.deepEqual(later.close, later.consensus);
  // Sin last_update, la hora de la llamada.
  _reset();
  const bare = { ...EVENT, bookmakers: [soc('pinnacle', 1.25, 6.5, 11)] };
  const g2 = (await pinnacleLines('epl', [GAME], { key: 'k', fetch: async () => new Response(JSON.stringify([bare]), { headers: { 'x-requests-remaining': '400' } }), now: () => t0 })).get('g1');
  assert.equal(g2.at, t0);
  assert.equal(g2.consensus.ml[0], g2.pin.ml[0], 'con menos de 3 precios queda Pinnacle');
  _reset();
});

// ---------- CLV ----------
const KO = Date.parse('2026-04-11T19:00:00Z');
const hist = (ml, readMs, extra = {}) => ({ key: 'k', readAt: new Date(readMs).toISOString(), game: { t: KO, teams: ['Local a', 'Visita a'], ml, ...extra } });
const row = { sport: 'soccer', gameStart: new Date(KO).toISOString(), home: 'Local a', away: 'Visita a', market: '1x2', name: 'Local', side: 0, line: null };

test('closeOf: sin lectura posterior a la toma no hay CLV (antes salía 0); con una posterior y la misma cuota, 0 de verdad', () => {
  const only = [hist([2.0, 3.4, 3.9], KO - 5 * H)];
  assert.equal(closeOf(row, only), null);
  assert.equal(closeOf(row, [hist([2.1, 3.3, 3.7], KO - 8 * H), ...only]), null, 'las de antes de la toma no cuentan como cierre');
  // Cambió otra selección (hubo lectura) y la del pick siguió igual: CLV 0 legítimo.
  assert.deepEqual(closeOf(row, [...only, hist([2.0, 3.5, 3.8], KO - H)]), { take: 2.0, close: 2.0 });
});

test('closing: la p sin margen de Betano (potencias) en la toma y en el cierre; null si el mercado no se completa', () => {
  const h = [hist([2.0, 3.4, 3.9], KO - 5 * H, { ou: [[2.5, 1.9, 1.9]], dc: [1.3, 1.3, 1.3] }), hist([1.8, 3.5, 4.4], KO - 0.2 * H, { ou: [[2.5, 1.8, 2.0]], dc: [1.25, 1.35, 1.3] })];
  const c = closing(row, h);
  assert.deepEqual([c.take, c.close], [2.0, 1.8]);
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  assert.deepEqual([c.pTake, c.pClose], [r4(fairPower([2.0, 3.4, 3.9])[0]), r4(fairPower([1.8, 3.5, 4.4])[0])]);
  assert.ok(c.pClose > c.pTake && c.pTake < 0.5);
  const away = closing({ ...row, name: 'Visitante', side: 2 }, h);
  assert.equal(away.pTake, r4(fairPower([2.0, 3.4, 3.9])[2]));
  const under = closing({ ...row, market: 'ou', name: 'Menos', side: 1, line: 2.5 }, h);
  assert.deepEqual([under.take, under.close, under.pTake, under.pClose], [1.9, 2.0, 0.5, r4(fairPower([2.0, 1.8])[0])]);
  const dc = closing({ ...row, market: 'dc', name: 'Local o empate', side: 0 }, h);
  const suma = (o) => r4(fairPower(o)[0] + fairPower(o)[1]);
  assert.deepEqual([dc.take, dc.close, dc.pTake, dc.pClose], [1.3, 1.25, suma([2.0, 3.4, 3.9]), suma([1.8, 3.5, 4.4])], 'la doble oportunidad: los dos resultados del 1X2 que cubre');
  const sin = h.map((x) => ({ ...x, game: { ...x.game, dc: undefined } })), fila = { ...row, market: 'dc', name: 'Local o empate', side: 0 };
  assert.deepEqual([closing(fila, sin).take, closing(fila, sin).pClose, closeOf(fila, sin), closeAt(fila, sin)], [null, dc.pClose, null, null], 'sin la cuota de Betano queda la p, no un CLV');
});

test('tick: al cerrar guarda en x la p sin margen de la toma y del cierre (sin columna nueva); sin lectura posterior, sin CLV', async () => {
  const rows = new Map();
  const db = { rows, upsertPicks: async (rs) => rs.forEach((r) => rows.set(r.id, { ...rows.get(r.id), ...r })), dropMissing: async () => {},
    pendingPicks: async () => [...rows.values()].filter((r) => r.status === 'pendiente'), getState: async () => ({ league: 99, from: 'x' }), saveState: async () => {}, setState: async () => {} };
  const base = { source: 'live', league: 'colombia', sport: 'soccer', espnDate: '20260411', status: 'pendiente', x: { mkt: 1 }, gameStart: new Date(KO).toISOString(), market: '1x2', name: 'Local', side: 0, line: null, p: 0.6, closeOdds: null, clv: null };
  await db.upsertPicks([{ ...base, id: 'a', gameId: 'a', home: 'Local a', away: 'Visita a', betanoOdds: 1.8 }, { ...base, id: 'b', gameId: 'b', home: 'Rojo', away: 'Azul', betanoOdds: 2.2 }]);
  db.betanoCloses = async () => [hist([2.0, 3.4, 3.9], KO - 5 * H), hist([1.8, 3.5, 4.4], KO - 0.2 * H),
    { key: 'b', readAt: new Date(KO - 6 * H).toISOString(), game: { t: KO, teams: ['Rojo', 'Azul'], ml: [2.2, 3.2, 3.3] } }]; // b: una sola lectura
  const r = { home: 2, away: 1, name: 'STATUS_FULL_TIME' };
  await runTick({ db, games: async () => [], picks: async () => ({ data: [] }), pastPicks: async () => ({ data: [] }), results: async () => new Map([['a', r], ['b', r]]) }, { now: KO + 3 * H });
  const a = rows.get('a'), b = rows.get('b');
  assert.deepEqual([a.status, a.closeOdds, a.clv], ['ganada', 1.8, 0.1111]);
  assert.equal(a.x.mkt, 1);
  assert.ok(a.x.pc > a.x.pt && a.x.pt > 0.4 && a.x.pc < 0.6, JSON.stringify(a.x));
  assert.deepEqual([b.status, b.closeOdds, b.clv, b.x], ['ganada', null, null, { mkt: 1 }]);
});

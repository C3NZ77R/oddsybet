// Mercados con la lectura de Betano del servidor (book): frescura, líneas leídas, cuota y ventaja por selección.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getMarkets, getPicks, freshness, picksOf, valueOf, inSync, MIN_ODDS } from '../lib/markets.mjs';
import { MODEL_V, versionOf } from '../lib/learn.mjs';

const H = 3_600_000;
const pick = (ms, key) => ms.filter((m) => m.key === key);
const sel = (m, name) => m.selections.find((s) => s.name === name);

// ESPN simulado, como en test/markets.test.mjs (withEspn, leagueRoute), con nombre de equipo para emparejar con Betano.
async function withEspn(route, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const body = await route(new URL(url));
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
  };
  try { return await fn(); } finally { globalThis.fetch = real; }
}
const NAMES = { 1: 'Atlético Rojo', 2: 'Deportivo Azul', 3: 'Real Verde', 4: 'Sporting Gris' };
const ev = (id, date, homeId, awayId, hs, as, state = 'post') => ({
  id, date, seasonType: { type: 2 },
  competitions: [{ id, date, neutralSite: false, status: { period: 2, type: { state, completed: state === 'post' } },
    competitors: [[homeId, 'home', hs], [awayId, 'away', as]].map(([t, homeAway, value]) => ({ homeAway, id: t, team: { id: t, displayName: NAMES[t] }, score: { value } })) }],
});
const leagueRoute = (espn, events, board) => (u) => {
  const path = u.pathname.replace(/^\/apis\/site\/v2\/sports\/[a-z]+\//, '');
  if (path === `${espn}/teams`) return { sports: [{ leagues: [{ teams: Object.keys(NAMES).map((id) => ({ team: { id } })) }] }] };
  const team = new RegExp(`^${espn}/teams/(\\d+)/schedule$`).exec(path)?.[1];
  if (team) return { events: events.filter((e) => e.competitions[0].competitors.some((c) => c.id === team)) };
  if (path === `${espn}/scoreboard`) return { events: board };
  return null;
};
// Temporada de ida y vuelta entre 4 equipos y un partido por jugar (1 de local contra 2) el 11 de abril.
const START = '2026-04-11T19:00:00.000Z', T = Date.parse(START), NOW = T - 10 * H;
function season(score) {
  const ids = Object.keys(NAMES), events = [];
  let k = 0;
  for (const h of ids) for (const a of ids) if (h !== a) events.push(ev(`r${k}`, new Date(Date.UTC(2026, 0, 3 + 7 * k++, 19)).toISOString(), h, a, ...score(k)));
  return [events, [ev('g', START, '1', '2', 0, 0, 'pre')]];
}
// Betano lista primero al visitante de Oddsy: flip.
const book = (g, at = NOW - H) => ({ games: [{ t: T, teams: ['Deportivo Azul', 'Atletico Rojo'], ou: [], ...g, at }] });

test('frescura: menos de 6 h, o menos de 1 h si el partido empieza en menos de 3 h; sin lectura, null', () => {
  const now = 1e12;
  assert.equal(freshness(undefined, now + 10 * H, now), null);
  assert.equal(freshness(null, now + 10 * H, now), null);
  assert.equal(freshness(now - 6 * H + 1, now + 10 * H, now), true);
  assert.equal(freshness(now - 6 * H, now + 10 * H, now), false);
  assert.equal(freshness(now - 2 * H, now + 3 * H, now), true, 'a 3 h justas todavía valen las 6 h');
  assert.equal(freshness(now - 2 * H, now + 3 * H - 1, now), false);
  assert.equal(freshness(now - H + 1, now + 3 * H - 1, now), true);
  assert.equal(freshness(now - H, now + H, now), false);
  assert.equal(freshness(now - H + 1, now - H, now), true, 'ya empezado: también 1 h');
});

test('fútbol: con lectura fresca solo las líneas de goles leídas, con cuota de Betano, ventaja y sospecha; vieja o sin book, lo de siempre', async () => {
  const [events, board] = season(() => [1, 1]);
  await withEspn(leagueRoute('esp.1', events, board), async () => {
    const opts = { date: '20260411', now: NOW };
    const plain = (await getMarkets('laliga', opts)).data[0];
    assert.equal('betano' in plain, false);
    assert.ok(pick(plain.markets, 'ou').length > 2);
    assert.ok(plain.markets.every((m) => m.selections.every((s) => !('betano' in s) && !('edge' in s))));

    // 3 = entera: no es una línea que Oddsy cotice, no cuenta. ml en orden de Betano: [Azul (visitante), X, Rojo (local)].
    const b = book({ ou: [[2.5, 1.9, 100], [3.5, 3.2, 1.3], [3, 2, 2]], ml: [3.1, 3.3, 2.4], btts: [1.8, 1.95] });
    const g = (await getMarkets('laliga', { ...opts, book: b })).data[0];
    assert.deepEqual(g.betano, { at: NOW - H, fresh: true });
    assert.deepEqual(pick(g.markets, 'ou').map((m) => m.selections[0].line), [2.5, 3.5]);
    assert.equal(pick(g.markets, 'ou_home').length, pick(plain.markets, 'ou_home').length, 'los demás mercados no se filtran');
    const [o25] = pick(g.markets, 'ou'), mas = sel(o25, 'Más'), menos = sel(o25, 'Menos');
    assert.equal(mas.betano, 1.9);
    assert.equal(mas.edge, mas.p * 1.9 - 1);
    assert.equal(mas.suspect, undefined);
    assert.equal(menos.betano, 100);
    assert.ok(menos.edge > 0.25);
    assert.equal(menos.suspect, true);
    const [x12] = pick(g.markets, '1x2');
    assert.deepEqual(['Local', 'Empate', 'Visitante'].map((n) => sel(x12, n).betano), [2.4, 3.3, 3.1]);
    assert.equal(sel(pick(g.markets, 'btts')[0], 'Sí').betano, 1.8);
    // Lo que ya había sigue igual: mismos campos y valores en cada selección.
    const strip = (ms) => ms.map((m) => ({ ...m, selections: m.selections.map(({ betano, edge, suspect, ...s }) => s) }));
    assert.deepEqual(strip(g.markets), plain.markets.filter((m) => m.key !== 'ou' || [2.5, 3.5].includes(m.selections[0].line)));

    // Vieja (10 h): ni filtra ni adjunta, solo avisa.
    const old = (await getMarkets('laliga', { ...opts, book: book(b.games[0], NOW - 10 * H) })).data[0];
    assert.deepEqual(old.betano, { at: NOW - 10 * H, fresh: false });
    assert.deepEqual(old.markets, plain.markets);
    // Sin partido emparejado: null.
    const none = (await getMarkets('laliga', { ...opts, book: { games: [] } })).data[0];
    assert.equal(none.betano, null);
    assert.deepEqual(none.markets, plain.markets);

    // Los picks conservan betano, edge y suspect, y el partido su betano.
    const [p0, p1] = await Promise.all([getPicks('laliga', opts), getPicks('laliga', { ...opts, book: b })]);
    assert.equal('betano' in p0.data[0], false);
    assert.deepEqual(p1.data[0].betano, { at: NOW - H, fresh: true });
    const ou = p1.data[0].picks.find((p) => p.market === 'ou');
    const src = sel(pick(g.markets, 'ou').find((m) => m.label === ou.label), ou.name);
    assert.deepEqual([ou.betano, ou.edge, ou.suspect], [src.betano, src.edge, src.suspect]);
    assert.ok(p0.data[0].picks.every((p) => !('betano' in p) && !('edge' in p) && !('suspect' in p)));
    // Con lectura, el partido trae además sus errores de cuota (valueOf); sin ella, ni el campo.
    assert.equal('value' in p0.data[0], false);
    assert.deepEqual(p1.data[0].value, valueOf('soccer', g.markets, { league: 'laliga', x: p1.data[0].x }));
  });
});

test('básquet: con lectura fresca cotiza hándicap y total en la línea de Betano; vieja, en la del modelo', async () => {
  const [events, board] = season((k) => [100 + (k % 7), 98 + (k % 5)]);
  await withEspn(leagueRoute('nba', events, board), async () => {
    const opts = { date: '20260411', now: NOW };
    const plain = (await getMarkets('nba', opts)).data[0];
    const lineOf = (g, key) => pick(g.markets, key)[0].selections[0].line;
    // Betano: Azul (visitante) +3.5 → local −3.5.
    const b = book({ spread: [3.5, 1.87, 1.93], ou: [[204.5, 1.9, 1.9]] });
    assert.notEqual(lineOf(plain, 'spread'), -3.5);
    const g = (await getMarkets('nba', { ...opts, book: b })).data[0];
    assert.equal(lineOf(g, 'spread'), -3.5);
    assert.equal(lineOf(g, 'ou'), 204.5);
    const [sp] = pick(g.markets, 'spread');
    assert.deepEqual([sel(sp, 'Local').betano, sel(sp, 'Visitante').betano], [1.93, 1.87]);
    assert.equal(sel(sp, 'Local').edge, sel(sp, 'Local').p * 1.93 - 1);
    const old = (await getMarkets('nba', { ...opts, book: book(b.games[0], NOW - 7 * H) })).data[0];
    assert.deepEqual(old.markets, plain.markets);
    assert.equal(old.betano.fresh, false);
  });
});

test('tenis: con lectura fresca el total de games sale en las líneas de Betano, con su cuota', async () => {
  const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
  await withEspn((u) => (/\/rankings$/.test(u.pathname) ? fx('atp-rankings.json') : /\/scoreboard$/.test(u.pathname) ? fx('atp-month.json') : null), async () => {
    const opts = { game: '182677', date: '20260913' };
    const plain = (await getMarkets('atp', opts)).data;
    assert.equal('betano' in plain, false);
    assert.equal(pick(plain.markets, 'ou_games').length, 1);
    const { start, home, away } = plain.game, now = Date.parse(start) - 10 * H;
    const b = { games: [{ t: Date.parse(start), teams: [home.name, away.name], ml: [1.5, 2.6], ou: [], gou: [[40.5, 1.8, 2], [42.5, 1.95, 1.85]], at: now - H }] };
    const g = (await getMarkets('atp', { ...opts, book: b, now })).data;
    assert.deepEqual(g.betano, { at: now - H, fresh: true });
    const ou = pick(g.markets, 'ou_games');
    assert.deepEqual(ou.map((m) => m.selections[0].line), [40.5, 42.5]);
    assert.equal(sel(ou[1], 'Menos').betano, 1.85);
    assert.deepEqual(pick(g.markets, 'ml')[0].selections.map((s) => s.betano), [1.5, 2.6]);
    // Aun con dos líneas, un solo pick de total de games (la más pareja).
    assert.ok(picksOf('tennis', g.markets, { min: 0 }).filter((p) => p.market === 'ou_games').length === 1);
    const old = (await getMarkets('atp', { ...opts, book: { games: [{ ...b.games[0], at: now - 7 * H }] }, now })).data;
    assert.deepEqual(old.markets, plain.markets);
    assert.equal(old.betano.fresh, false);
  });
});

test('picksOf: la ventaja, value y suspect salen de la p final (con lo aprendido), no de la cruda; el orden sigue por p', () => {
  const used = (a) => ({ sports: { soccer: { status: 'en_uso', v: versionOf('soccer'), markets: { ou: { a, b: 1 } } } } });
  // Cruda: 0.6 × 2.2 − 1 = 0.32, sospechosa. Lo aprendido baja la p y con ella la ventaja.
  const markets = [
    { key: 'ou', label: 'Total de goles 2.5', selections: [{ name: 'Más', line: 2.5, p: 0.6, fair: 1.67, betano: 2.2, edge: 0.32, suspect: true }, { name: 'Menos', line: 2.5, p: 0.4, fair: 2.5, betano: 1.6, edge: -0.36 }] },
    { key: 'dnb', label: 'Sin empate', selections: [{ name: 'Local', p: 0.55, fair: 1.82, oddsy: 1.73 }, { name: 'Visitante', p: 0.45, fair: 2.22, oddsy: 2.11 }] },
  ];
  const of = (model) => picksOf('soccer', markets, { model, league: 'laliga' });
  const [raw] = of(null);
  assert.deepEqual([raw.p, raw.betano, raw.edge, raw.value, raw.suspect], [0.6, 2.2, 0.6 * 2.2 - 1, true, true]);
  const some = of(used(-0.5)), btts = some.find((p) => p.market === 'ou');
  assert.ok(btts.p < 0.5 && btts.raw === 0.6);
  assert.deepEqual([btts.edge, btts.value, 'suspect' in btts], [btts.p * 2.2 - 1, true, false]);
  assert.deepEqual(some.map((p) => p.market), ['dnb', 'ou'], 'ordenados por p, no por ventaja');
  const low = of(used(-1)).find((p) => p.market === 'ou');
  assert.deepEqual([low.edge, low.value], [low.p * 2.2 - 1, false]);
  const dnb = some.find((p) => p.market === 'dnb');
  assert.ok(!('betano' in dnb) && !('edge' in dnb) && !('value' in dnb), 'sin cuota de Betano, sin campos');
});

test('picksOf: no sale una predicción que pague menos de 1.25; manda la cuota de Betano y, sin lectura, la del modelo', () => {
  const m = (key, s) => ({ key, label: key, selections: [{ name: 'Local', p: 0.8, fair: 1.25, ...s }, { name: 'Visitante', p: 0.2, fair: 5 }] });
  const markets = [m('1x2', { oddsy: 1.24 }), m('dnb', { oddsy: 1.25 }), m('dc', { oddsy: 1.19, betano: 1.3 }), m('ou', { oddsy: 1.3, betano: 1.24 })];
  assert.deepEqual(picksOf('soccer', markets).map((p) => p.market), ['dnb', 'dc']);
});

test('picksOf: Ambos marcan solo sale como pick cuando el partido se cotizó con la línea de la casa (x.mkt)', () => {
  const markets = [{ key: 'btts', label: 'Ambos marcan', selections: [{ name: 'Sí', p: 0.6, fair: 1.67, oddsy: 1.6 }, { name: 'No', p: 0.4, fair: 2.5, oddsy: 2.3 }] }];
  assert.deepEqual(picksOf('soccer', markets), []);
  assert.deepEqual(picksOf('soccer', markets, { x: { few: 0, abs: 0 } }), []);
  assert.deepEqual(picksOf('soccer', markets, { x: { mkt: 1 } }).map((p) => [p.market, p.name]), [['btts', 'Sí']]);
});

test('picksOf: con un ajuste aprendido en uso el lado del pick es el más probable después del ajuste; sin él, o con línea, el de la p cruda', () => {
  const ou = [{ key: 'ou_games', label: 'Total de games 22.5', selections: [{ name: 'Más', line: 22.5, p: 0.52, fair: 1.92, oddsy: 1.8 }, { name: 'Menos', line: 22.5, p: 0.48, fair: 2.08, oddsy: 1.95 }] }];
  const model = (v) => ({ sports: { tennis: { status: 'en_uso', v, markets: { ou_games: { a: 0, b: 1, s: -0.6 } } } } });
  assert.deepEqual(picksOf('tennis', ou).map((p) => p.name), ['Más']);
  const [pick] = picksOf('tennis', ou, { model: model(MODEL_V.tennis), league: 'atp', x: { few: 0, abs: 0 } });
  assert.deepEqual([pick.name, pick.side, pick.raw], ['Menos', 1, 0.48]);
  assert.ok(pick.p > 0.6 && pick.minOdds < 1.8, `${pick.p}`);
  // Un ajuste de otra versión del modelo base no se aplica (lib/learn.mjs, MODEL_V), ni se aplica nada con la línea de la casa.
  assert.deepEqual(picksOf('tennis', ou, { model: model(1), league: 'atp' }).map((p) => [p.name, p.p]), [['Más', 0.52]]);
  const firm = [{ ...ou[0], selections: ou[0].selections.map((s, i) => ({ ...s, p: [0.56, 0.44][i] })) }];
  assert.deepEqual(picksOf('tennis', firm, { model: model(MODEL_V.tennis), league: 'atp', x: { mkt: 1 } }).map((p) => [p.name, p.p]), [['Más', 0.56]]);
});

test('picksOf: el acierto histórico sale del registro (model.bins) si el tramo junta 100 picks; si no, del backtest', () => {
  const ml = [{ key: 'ml', label: 'Ganador', selections: [{ name: 'Local', p: 0.72, fair: 1.39, oddsy: 1.32 }, { name: 'Visitante', p: 0.28, fair: 3.57, oddsy: 3.3 }] }];
  const bins = (n) => ({ bins: { basketball: { ml: [{ from: 70, n, said: 0.74, hit: 0.61 }] } } });
  const acc = JSON.parse(readFileSync(new URL('../docs/accuracy.json', import.meta.url), 'utf8'))._bins.basketball.ml.find((b) => b.from === 70);
  assert.deepEqual(picksOf('basketball', ml, { model: bins(150) })[0].record, { from: 70, n: 150, said: 0.74, hit: 0.61 });
  assert.deepEqual(picksOf('basketball', ml, { model: bins(60) })[0].record, acc);
  assert.deepEqual(picksOf('basketball', ml)[0].record, acc);
});

test('picksOf: un pick anclado a la línea (x.mkt) no muestra el acierto del backtest del modelo solo; el del registro sí', () => {
  const ml = [{ key: 'ml', label: 'Ganador', selections: [{ name: 'Local', p: 0.72, fair: 1.39, oddsy: 1.32 }, { name: 'Visitante', p: 0.28, fair: 3.57, oddsy: 3.3 }] }];
  const bins = { bins: { basketball: { ml: [{ from: 70, n: 150, said: 0.74, hit: 0.61 }] } } };
  assert.ok(picksOf('basketball', ml)[0].record);
  assert.equal(picksOf('basketball', ml, { x: { mkt: 1 } })[0].record, null);
  assert.deepEqual(picksOf('basketball', ml, { model: bins, x: { mkt: 1 } })[0].record, { from: 70, n: 150, said: 0.74, hit: 0.61 });
});

test('picksOf: la doble oportunidad toma el acierto del backtest de su selección (dc_0, dc_1, dc_2)', () => {
  const all = JSON.parse(readFileSync(new URL('../docs/accuracy.json', import.meta.url), 'utf8'))._bins.soccer;
  assert.equal(all.dc, undefined);
  const dc = (ps) => [{ key: 'dc', label: 'Doble oportunidad', selections: ['Local o empate', 'Local o visitante', 'Empate o visitante'].map((name, i) => ({ name, p: ps[i], fair: 1.3, oddsy: 1.3 })) }];
  const want = (side, from) => all[`dc_${side}`].find((b) => b.from === from && b.n >= 20) ?? null;
  assert.deepEqual(picksOf('soccer', dc([0.75, 0.7, 0.55]))[0].record, want(0, 70));
  assert.deepEqual(picksOf('soccer', dc([0.55, 0.7, 0.75]))[0].record, want(2, 70));
  assert.ok(want(0, 70) && want(2, 70));
});

test('valueOf: errores de cuota en cualquier selección y línea, de mayor a menor ventaja; fuera lo sospechoso, lo que paga menos de 1.25 y lo que no llega a la cuota mínima', () => {
  const s = (name, p, betano) => ({ name, p, fair: +(1 / p).toFixed(2), ...(betano && { betano }) });
  const ou = (line, over, under) => ({ key: 'ou', label: `Total de goles ${line}`, selections: [{ ...over, line }, { ...under, line }] });
  const markets = [
    // Favorito a 1.60 (mínima 1.75): no. Empate a 4.35 (mínima 4.20): sí. Visitante a 9.00: +35 %, sospechoso.
    { key: '1x2', label: 'Resultado', selections: [s('Local', 0.6, 1.6), s('Empate', 0.25, 4.35), s('Visitante', 0.15, 9)] },
    ou(1.5, s('Más', 0.9, 1.2), s('Menos', 0.1)), // 1.20 supera su mínima (1.17) pero paga menos de 1.25
    ou(2.5, s('Más', 0.45, 2.4), s('Menos', 0.55, 1.6)), // una línea que no es la principal también cuenta
    { key: 'ah', label: 'Hándicap asiático', selections: [s('Local', 0.5, 2.4), s('Visitante', 0.5, 1.6)] }, // mercado que no se publica
  ];
  const mkt = { x: { mkt: 1 } };
  const found = valueOf('soccer', markets, mkt);
  assert.deepEqual(valueOf('soccer', markets), [], 'sin línea del mercado no se busca: contra el modelo solo casi todo sería error nuestro');
  assert.deepEqual(found.map((p) => [p.market, p.name, p.line, p.side]), [['1x2', 'Empate', null, 1], ['ou', 'Más', 2.5, 0]]);
  assert.ok(found.every((p) => p.value && p.betano >= p.minOdds && p.betano >= MIN_ODDS));
  assert.deepEqual(valueOf('soccer', markets.map((m) => ({ ...m, selections: m.selections.map(({ betano, ...rest }) => rest) })), mkt), [], 'sin cuotas de Betano no hay nada que comparar');
  // Anclado a la línea, una ventaja de más del 10 % ya es sospechosa (Empate a 4.50 = +12.5 %); con el modelo solo, desde 25 %.
  const big = [{ key: '1x2', label: 'Resultado', selections: [s('Local', 0.6, 1.6), s('Empate', 0.25, 4.5), s('Visitante', 0.15, 6)] }];
  assert.deepEqual(valueOf('soccer', big, mkt), []);
  assert.equal(picksOf('soccer', [{ key: 'ml', label: 'Ganador', selections: [{ ...s('Local', 0.6, 1.9), oddsy: 1.6 }, s('Visitante', 0.4, 2)] }], mkt)[0].suspect, true); // +14 %
  assert.equal('suspect' in picksOf('soccer', [{ key: 'ml', label: 'Ganador', selections: [s('Local', 0.6, 1.9), s('Visitante', 0.4, 2)] }])[0], false);
  // La línea y la lectura de Betano no son de la misma hora (stale): la "ventaja" puede ser la línea que se movió.
  assert.deepEqual(valueOf('soccer', markets, { ...mkt, stale: true }), []);
  // La cuota mínima sale de la p por potencias si es más baja (pPow): el empate a 4.35 ya no llega a 1.05/0.23 = 4.57.
  const pow = markets.map((m) => ({ ...m, selections: m.selections.map((x) => (x.name === 'Empate' ? { ...x, pPow: 0.23 } : x.name === 'Local' ? { ...x, pPow: 0.63 } : x)) }));
  assert.deepEqual(valueOf('soccer', pow, mkt).map((p) => p.market), ['ou']);
  const loc = picksOf('soccer', pow.map((m) => ({ ...m, selections: m.selections.map((x) => ({ ...x, oddsy: 1.6 })) })), mkt).find((p) => p.market === '1x2');
  assert.deepEqual([loc.p, loc.minOdds], [0.6, 1.75], 'la del favorito no baja: se queda con la p publicada');
});

test('inSync: la línea y la lectura de Betano a menos de 1 h una de otra, y la línea de hace menos de 6 h', () => {
  const H = 3_600_000, now = 1e12;
  assert.equal(inSync(now, now - 0.5 * H, now), true);
  assert.equal(inSync(now, now - 2 * H, now), false, 'línea de ESPN de ahora contra una lectura de hace 2 h');
  assert.equal(inSync(now - 10 * H, now - 10 * H, now), false, 'línea vieja de Pinnacle, aunque la lectura sea de esa hora');
  assert.equal(inSync(now - 5 * H, now - 5.5 * H, now), true);
  assert.equal(inSync(null, now, now), false);
  assert.equal(inSync(now, undefined, now), false);
});

test('getPicks: el destacado no es un sospechoso; uno que Betano paga menos de lo justo sí, marcado sin valor', async () => {
  const [events, board] = season(() => [1, 1]);
  await withEspn(leagueRoute('esp.1', events, board), async () => {
    const opts = { date: '20260411', now: NOW };
    const feat = async (g) => { const { picks } = (await getPicks('laliga', g ? { ...opts, book: book(g) } : opts)).data[0]; return [picks, picks.filter((p) => p.featured)]; };
    const [plain, f0] = await feat();
    assert.deepEqual(f0, [plain[0]]);
    // El más probable (Menos de 2.5) a cuota 100: sospechoso. Se destaca el siguiente, que no tiene cuota de Betano.
    const g = { ou: [[2.5, 1.9, 100]], btts: [1.8, 1.95] };
    const [a, f1] = await feat(g);
    assert.deepEqual(a.map((p) => p.p), a.map((p) => p.p).sort((x, y) => y - x), 'siguen ordenados por p');
    assert.deepEqual([a[0].market, a[0].suspect, a[0].featured], ['ou', true, undefined]);
    assert.deepEqual(f1, [a[1]]);
    assert.equal('betano' in a[1], false);
    // Ese siguiente (doble oportunidad) a 1.30 paga menos de lo justo: sigue siendo el destacado, con value false.
    const [b, f2] = await feat({ ...g, dc: [1.3, 1.3, 1.3] });
    assert.deepEqual([b[1].market, b[1].value, b[1].featured], ['dc', false, true]);
    assert.equal(f2.length, 1);
  });
});

test('picksOf: con la línea de la casa una moneda al aire (menos de 55 %) no sale, pague lo que pague Betano; el valor va aparte', () => {
  const ou = (p, betano) => [{ key: 'ou', label: 'Total de puntos 221.5', selections: [{ name: 'Más', line: 221.5, p, fair: 1.96, oddsy: 1.86, ...(betano && { betano }) }, { name: 'Menos', line: 221.5, p: 1 - p, fair: 2.04, oddsy: 1.93 }] }];
  const mkt = { x: { mkt: 1 } };
  assert.deepEqual(picksOf('basketball', ou(0.51), mkt), []); // 0.51 × 1.86 pierde plata
  assert.deepEqual(picksOf('basketball', ou(0.51, 1.9), mkt), []); // mínima 2.06
  assert.deepEqual(picksOf('basketball', ou(0.51, 2.1), mkt), [], 'que Betano pague de más no lo vuelve pick: selección adversa');
  assert.equal(valueOf('basketball', ou(0.51, 2.1), mkt).length, 1, 'sigue saliendo como error de cuota');
  assert.deepEqual(picksOf('basketball', ou(0.51, 2.6), mkt), [], '+33 %: más probable un mal emparejamiento que un regalo');
  assert.equal(picksOf('basketball', ou(0.55), mkt).length, 1);
  assert.equal(picksOf('basketball', ou(0.51)).length, 1, 'sin línea de la casa la p es del modelo: no cambia');
});

test('picksOf: con la línea de la casa MIN_ODDS se mide con la cuota propia, no con la de Betano', () => {
  const ml = (p, oddsy, betano) => [{ key: 'ml', label: 'Ganador', selections: [{ name: 'Local', p, fair: 1 / p, oddsy, betano }, { name: 'Visitante', p: 1 - p, fair: 1 / (1 - p), oddsy: 4 }] }];
  const mkt = { x: { mkt: 1 } };
  // Antes: 0.84 (propia 1.13) salía solo si Betano pagaba 1.25 o más, y 0.75 (propia 1.27) se caía si Betano pagaba 1.22.
  assert.deepEqual(picksOf('basketball', ml(0.84, 1.13, 1.3), mkt), []);
  assert.equal(picksOf('basketball', ml(0.75, 1.27, 1.22), mkt).length, 1);
  // Sin línea, como antes: manda la cuota que leyó Betano.
  assert.equal(picksOf('basketball', ml(0.84, 1.13, 1.3)).length, 1);
  assert.deepEqual(picksOf('basketball', ml(0.75, 1.27, 1.22)), []);
});

test('tenis: con lectura de Betano el partido por jugar se cotiza con su cuota (x.mkt y x.bk), también con una de hace 10 h; sin lectura, con el Elo', async () => {
  const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
  const start = Date.parse('2026-12-04T18:00Z'), now = start - 11 * H, date = '20261204';
  const evento = { name: 'Copa Prueba', major: false, groupings: [{ grouping: { slug: 'mens-singles' }, competitions: [{ id: '900010', date: '2026-12-04T18:00Z', status: { type: { name: 'STATUS_SCHEDULED', state: 'pre' } }, round: { displayName: 'Round 1' },
    competitors: [['990010', 'Primero Uno'], ['990011', 'Segundo Dos']].map(([id, n], k) => ({ id, order: k + 1, winner: false, athlete: { displayName: n }, linescores: [] })) }] }] };
  await withEspn((u) => (/\/rankings$/.test(u.pathname) ? fx('atp-rankings.json') : /^\d{8}$/.test(u.searchParams.get('dates')) ? { events: [evento] } : /\/scoreboard$/.test(u.pathname) ? fx('atp-month.json') : null), async () => {
    const lee = (at) => ({ games: [{ t: start, teams: ['Primero Uno', 'Segundo Dos'], ml: [1.5, 2.6], ou: [], gou: [], at }] });
    const uno = async (book) => (await getMarkets('atp', { date, book, now })).data[0], ml = (g) => pick(g.markets, 'ml')[0].selections;
    const solo = await uno(null), con = await uno(lee(now - 10 * H)), nada = await uno({ games: [] });
    assert.equal(solo.x.mkt, undefined);
    assert.deepEqual(nada.markets, solo.markets);
    assert.deepEqual([con.x.mkt, con.x.bk, con.lineAt], [1, 1, undefined]);
    assert.ok(Math.abs(ml(con)[0].p - 2.6 / 4.1) < 1e-3);
    ml(con).forEach((s, i) => assert.ok(Math.abs(s.pModel - ml(solo)[i].p) < 1e-3, 'y guarda lo que decía el Elo'));
    assert.equal(ml(con)[0].betano, undefined, 'una lectura de hace 10 h ancla la p, pero no se muestra como precio');
    assert.ok(pick(con.markets, 'first_set')[0].selections[0].p > pick(solo.markets, 'first_set')[0].selections[0].p, 'el primer set se mueve con ella');
    // Contra la misma casa que da la p no hay errores de cuota.
    const { data } = await getPicks('atp', { date, book: lee(now - H / 2), now });
    assert.deepEqual(data[0].value, []);
    assert.ok(data[0].picks.every((p) => p.p >= 0.55));
    assert.equal(data[0].picks.find((p) => p.market === 'ml').betano, 1.5);
  });
});

// Registro de picks (lib/picklog.mjs): calificar cada mercado, razones, congelar, cerrar, rellenar, aprender y el
// registro público. Base y ESPN falsos en memoria: sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeOf, gradePick, reasonOf, scoreOf, runTick, runLearn, recordOf, dayOf, sameSecret, staleReads, BACKFILL_DAYS, BACKFILL_STEPS, resultsOf } from '../lib/picklog.mjs';
import { LEAGUES, leagueById } from '../public/leagues.js';

const soc = (market, side, line, home, away, name = 'STATUS_FULL_TIME') => gradePick({ sport: 'soccer', market, side, line }, { home, away, name });
const bkb = (market, side, line, home, away) => gradePick({ sport: 'basketball', market, side, line }, { home, away, name: 'STATUS_FINAL' });
const ten = (market, side, line, sets, extra = {}) => gradePick({ sport: 'tennis', market, side, line }, { sets, winner: 'a', retired: false, ...extra });
const st = (g) => `${g.status}:${g.margin}`;

test('gradePick: fútbol, cada mercado y lado de la tabla del spec', () => {
  assert.equal(st(soc('1x2', 0, null, 2, 1)), 'ganada:1');
  assert.equal(st(soc('1x2', 1, null, 1, 1)), 'ganada:1');
  assert.equal(st(soc('1x2', 1, null, 3, 1)), 'perdida:-2');
  assert.equal(st(soc('1x2', 2, null, 2, 1)), 'perdida:-1');
  assert.equal(st(soc('1x2', 0, null, 1, 1)), 'perdida:-1'); // el empate tumba al Local y al Visitante: no es devuelta
  assert.equal(st(soc('1x2', 2, null, 0, 0)), 'perdida:-1');
  assert.equal(st(soc('dnb', 0, null, 1, 1)), 'nula:0'); // en empate no válido sí se devuelve
  assert.equal(st(soc('dc', 0, null, 1, 1)), 'ganada:0.5');
  assert.equal(st(soc('dc', 1, null, 1, 1)), 'perdida:-0.5');
  assert.equal(st(soc('dc', 2, null, 0, 2)), 'ganada:2.5');
  assert.equal(st(soc('dnb', 0, null, 2, 0)), 'ganada:2');
  assert.equal(soc('dnb', 1, null, 1, 1).status, 'nula'); // empate: devuelve
  assert.equal(st(soc('ou', 0, 2.5, 2, 1)), 'ganada:0.5');
  assert.equal(st(soc('ou', 1, 2.5, 2, 1)), 'perdida:-0.5');
  assert.equal(st(soc('btts', 0, null, 1, 1)), 'ganada:1');
  assert.equal(st(soc('btts', 0, null, 0, 0)), 'perdida:-2');
  assert.equal(st(soc('btts', 1, null, 2, 1)), 'perdida:-1');
  assert.equal(st(soc('btts', 1, null, 3, 0)), 'ganada:1');
});

test('gradePick: básquet y tenis; devueltas, aplazados, prórroga de fútbol y retiro → nula', () => {
  assert.equal(st(bkb('ml', 1, null, 101, 99)), 'perdida:-2');
  assert.equal(st(bkb('spread', 0, -4.5, 110, 100)), 'ganada:5.5');
  assert.equal(st(bkb('spread', 1, 4.5, 110, 100)), 'perdida:-5.5');
  assert.equal(bkb('spread', 0, -10, 110, 100).status, 'nula');
  assert.equal(st(bkb('ou', 1, 220.5, 100, 99)), 'ganada:21.5');
  const sets = [[7, 6, 7, 4], [3, 6], [6, 4]]; // A gana 2-1; un set con tie-break cuenta 7-6
  assert.equal(st(ten('ml', 0, null, sets)), 'ganada:1');
  assert.equal(st(ten('first_set', 1, null, sets)), 'perdida:-1');
  assert.equal(st(ten('games_hcp', 0, -1.5, sets)), 'perdida:-1.5'); // games 16-16
  assert.equal(st(ten('ou_sets', 0, 2.5, sets)), 'ganada:0.5');
  assert.equal(st(ten('ou_games', 1, 30.5, sets)), 'perdida:-1.5');
  assert.equal(st(ten('ou_set1', 0, 12.5, sets)), 'ganada:0.5');
  assert.equal(ten('ml', 0, null, [[6, 2], [1, 0]], { retired: true }).status, 'nula');
  assert.equal(soc('1x2', 0, null, 0, 0, 'STATUS_POSTPONED').reason, 'Partido aplazado o cancelado');
  assert.equal(soc('1x2', 0, null, 2, 1, 'STATUS_FINAL_AET').status, 'nula');
  // Penales: con prórroga (aet true) o sin saberlo, nula; directo a penales (aet false) cuenta el marcador de los 90.
  const pen = (aet) => gradePick({ sport: 'soccer', market: 'ou', side: 0, line: 1.5 }, { home: 1, away: 1, name: 'STATUS_FINAL_PEN', aet });
  assert.equal(pen(true).status, 'nula');
  assert.equal(pen(undefined).status, 'nula');
  assert.equal(pen(false).status, 'ganada');
  assert.equal(gradePick({ sport: 'basketball', market: 'ml', side: 0 }, { home: 100, away: 90, name: 'STATUS_FINAL_OT' }).status, 'ganada'); // básquet cuenta la prórroga
  assert.equal(scoreOf({ home: 2, away: 1 }), '2-1');
  assert.equal(scoreOf({ sets }), '7-6 3-6 6-4');
});

test('reasonOf: por poco o lejos, con las señales raras', () => {
  assert.equal(reasonOf({ sport: 'soccer', market: 'ou', x: {} }, -0.5), 'Se perdió por poco (por 1 gol)');
  assert.equal(reasonOf({ sport: 'soccer', market: '1x2', x: {} }, -2), 'Resultado lejos de lo esperado');
  assert.equal(reasonOf({ sport: 'basketball', market: 'spread', x: {} }, -3.5), 'Se perdió por poco (por 4 puntos)');
  assert.equal(reasonOf({ sport: 'basketball', market: 'ou', x: {} }, -12), 'Resultado lejos de lo esperado');
  assert.equal(reasonOf({ sport: 'tennis', market: 'ml', x: {} }, -1), 'Se perdió por poco (por 1 set)');
  assert.equal(reasonOf({ sport: 'soccer', market: 'dc', x: { few: 0.8, abs: 0.5 } }, -0.5),
    'Se perdió por poco (por 1 gol); inicio de temporada: pocos partidos para medir; bajas importantes');
});

test('sameSecret: igual, distinto y vacío', () => {
  assert.equal(sameSecret('abc', 'abc'), true);
  assert.equal(sameSecret('abc', 'abd'), false);
  assert.equal(sameSecret(undefined, 'abc'), false);
  assert.equal(sameSecret('', ''), false);
});

// ---------- base y ESPN falsos ----------
function memDb(state = {}) {
  const rows = new Map();
  const models = [];
  let backfill = state;
  return {
    rows, models,
    upsertPicks: async (rs) => rs.forEach((r) => rows.set(r.id, { ...(rows.get(r.id) ?? { status: 'pendiente', source: 'live' }), ...r })),
    insertPicks: async (rs) => rs.forEach((r) => rows.has(r.id) || rows.set(r.id, { ...r })),
    dropMissing: async (league, gameId, keep) => [...rows.values()].forEach((r) => r.league === league && r.gameId === gameId && r.status === 'pendiente' && !keep.includes(r.id) && rows.delete(r.id)),
    pendingPicks: async (before) => [...rows.values()].filter((r) => r.status === 'pendiente' && r.gameStart < before).map((r) => ({ ...r })),
    rowsSince: async ({ since, sport, league, source, settled }) => [...rows.values()].filter((r) => r.gameStart >= since && (!sport || r.sport === sport)
      && (!league || r.league === league) && (!source || r.source === source) && (!settled || ['ganada', 'perdida'].includes(r.status))),
    saveModel: async (m) => models.push(m),
    latestModel: async () => models.at(-1) ?? null,
    getState: async () => backfill,
    setState: async (s) => { backfill = s; },
    state: () => backfill,
  };
}
const NOW = Date.parse('2026-11-03T20:00:00Z'); // 15:00 en Colombia
const TODAY = '20261103';
const game = (id, startMs, state = 'pre', extra = {}) => ({ id, start: new Date(startMs).toISOString(), status: { state, name: state === 'post' ? 'STATUS_FULL_TIME' : 'STATUS_SCHEDULED' },
  home: { name: `Local ${id}` }, away: { name: `Visita ${id}` }, ...extra });
const pk = (market, p, extra = {}) => ({ market, label: market, name: 'Local', line: null, side: 0, raw: p, p, minOdds: 1.5, ...extra });
// deps de una sola liga (Liga BetPlay); el resto de las ligas sin partidos.
function deps(db, { board = {}, picks = {}, results = {}, past = {} } = {}) {
  const only = (map, lg, date, empty) => (lg.id === 'colombia' ? map[date] ?? empty : empty);
  return {
    db,
    games: async (lg, date) => only(board, lg, date, []),
    picks: async (lg, date) => ({ data: only(picks, lg, date, []) }),
    results: async (lg, date) => new Map(Object.entries(only(results, lg, date, {}))),
    pastPicks: async (lg, date) => ({ data: only(past, lg, date, []) }),
  };
}
const done = { league: 99, from: '20000101' }; // relleno ya terminado

test('tick: congela solo los partidos en pre que empiezan en menos de 3 h, con todo lo que se mostró', async () => {
  const db = memDb(done);
  const board = { [TODAY]: [game('a', NOW + 2 * 3_600_000), game('b', NOW + 4 * 3_600_000), game('c', NOW - 60_000, 'in')] };
  const picks = { [TODAY]: ['a', 'b', 'c'].map((id) => ({ gameId: id, x: { few: 0.2, abs: 0 }, picks: [pk('dc', 0.8, { featured: true }), pk('ou', 0.55, { line: 2.5, name: 'Menos', side: 1, raw: 0.6 })] })) };
  const out = await runTick(deps(db, { board, picks }), { now: NOW });
  assert.equal(out.frozen, 2);
  assert.deepEqual([...db.rows.keys()].sort(), ['colombia:a:dc', 'colombia:a:ou']);
  const r = db.rows.get('colombia:a:ou');
  assert.deepEqual({ p: r.p, pRaw: r.pRaw, side: r.side, line: r.line, x: r.x, espnDate: r.espnDate, featured: r.featured, home: r.home },
    { p: 0.55, pRaw: 0.6, side: 1, line: 2.5, x: { few: 0.2, abs: 0 }, espnDate: TODAY, featured: false, home: 'Local a' });
  assert.equal(db.rows.get('colombia:a:dc').featured, true);
});

test('tick: la última foto antes del inicio gana y borra el mercado que desapareció; un pick sin side no se guarda', async () => {
  const db = memDb(done);
  const board = { [TODAY]: [game('a', NOW + 2 * 3_600_000)] };
  await runTick(deps(db, { board, picks: { [TODAY]: [{ gameId: 'a', x: {}, picks: [pk('dc', 0.8), pk('1x2', 0.52)] }] } }), { now: NOW });
  await runTick(deps(db, { board, picks: { [TODAY]: [{ gameId: 'a', x: {}, picks: [pk('dc', 0.77), pk('btts', 0.6, { side: undefined })] }] } }), { now: NOW + 900_000 });
  assert.deepEqual([...db.rows.keys()], ['colombia:a:dc']);
  assert.equal(db.rows.get('colombia:a:dc').p, 0.77);
  // Una foto entera sin side (vieja de la CDN) no borra lo que ya estaba congelado.
  await runTick(deps(db, { board, picks: { [TODAY]: [{ gameId: 'a', x: {}, picks: [pk('dc', 0.7, { side: undefined })] }] } }), { now: NOW + 1_800_000 });
  assert.deepEqual([...db.rows.keys()], ['colombia:a:dc']);
});

test('tick: cierra con el resultado, anula aplazados y, sin resultado a los 3 días, anula; nunca toca un partido sin terminar', async () => {
  const db = memDb(done);
  const start = NOW - 3 * 3_600_000;
  const base = { source: 'live', league: 'colombia', sport: 'soccer', espnDate: TODAY, status: 'pendiente', x: { few: 0.9 }, label: 'x', name: 'Local', line: null };
  await db.upsertPicks([
    { ...base, id: 'colombia:a:1x2', gameId: 'a', gameStart: new Date(start).toISOString(), market: '1x2', side: 0, p: 0.6 },
    { ...base, id: 'colombia:a:ou', gameId: 'a', gameStart: new Date(start).toISOString(), market: 'ou', side: 0, line: 2.5, p: 0.55 },
    { ...base, id: 'colombia:b:dc', gameId: 'b', gameStart: new Date(start).toISOString(), market: 'dc', side: 0, p: 0.8 },
    { ...base, id: 'colombia:c:dc', gameId: 'c', gameStart: new Date(NOW - 4 * 86_400_000).toISOString(), market: 'dc', side: 0, p: 0.8, espnDate: '20261030' },
    { ...base, id: 'colombia:d:dc', gameId: 'd', gameStart: new Date(start).toISOString(), market: 'dc', side: 0, p: 0.8 },
  ]);
  const results = { [TODAY]: { a: { home: 2, away: 1, name: 'STATUS_FULL_TIME' }, b: { home: 0, away: 0, name: 'STATUS_POSTPONED' } } };
  const out = await runTick(deps(db, { results }), { now: NOW });
  assert.equal(out.settled, 4);
  const g = (id) => db.rows.get(id);
  assert.deepEqual([g('colombia:a:1x2').status, g('colombia:a:1x2').score], ['ganada', '2-1']);
  assert.equal(g('colombia:a:ou').status, 'ganada');
  assert.equal(g('colombia:b:dc').status, 'nula');
  assert.equal(g('colombia:b:dc').reason, 'Partido aplazado o cancelado');
  assert.equal(g('colombia:c:dc').reason, 'ESPN no dio el resultado');
  assert.equal(g('colombia:d:dc').status, 'pendiente'); // sin resultado todavía y hace menos de 3 días
  results[TODAY].a = { home: 0, away: 1, name: 'STATUS_FULL_TIME' };
  await db.upsertPicks([{ ...g('colombia:a:1x2'), status: 'pendiente' }]);
  await runTick(deps(db, { results }), { now: NOW });
  assert.equal(g('colombia:a:1x2').status, 'perdida');
  assert.match(g('colombia:a:1x2').reason, /^Se perdió por poco \(por 1 gol\); inicio de temporada/);
});

test('tick: el relleno arranca en ayer y 120 días atrás, guarda backfill ya calificado y recorre una liga entera antes de la siguiente', async () => {
  const fresh = memDb();
  await runTick(deps(fresh), { now: NOW });
  assert.deepEqual(fresh.state(), { league: 0, day: '20261025', from: '20261102', until: '20260706', fails: 0 }); // 8 días de la NBA por tick
  assert.equal(BACKFILL_DAYS, 120);
  assert.equal(BACKFILL_STEPS, 8);

  const y = '20261102', col = LEAGUES.findIndex((l) => l.id === 'colombia');
  const db = memDb({ league: col, day: y, from: y, until: '20261101', fails: 0 });
  const past = { [y]: [{ gameId: 'p', x: {}, picks: [pk('dc', 0.8), pk('ou', 0.6, { line: 2.5 })] }, { gameId: 'q', x: {}, picks: [pk('dc', 0.7)] }] };
  const board = { [y]: [game('p', NOW - 30 * 3_600_000, 'post'), game('q', NOW - 30 * 3_600_000, 'post')] };
  const results = { [y]: { p: { home: 1, away: 0, name: 'STATUS_FULL_TIME' } } }; // q sin resultado: no entra
  const out = await runTick(deps(db, { board, past, results }), { now: NOW });
  assert.equal(out.backfilled, 2);
  assert.deepEqual([...db.rows.values()].map((r) => [r.id, r.source, r.status]).sort(), [['colombia:p:dc', 'backfill', 'ganada'], ['colombia:p:ou', 'backfill', 'perdida']]);
  // 2 días por liga y 8 pasos por tick: colombia, atp, challenger y wta; los siguientes hacen las demás y terminan.
  assert.deepEqual(db.state(), { league: col + BACKFILL_STEPS / 2, day: y, from: y, until: '20261101', fails: 0 });
  for (let i = 0; i < LEAGUES.length && db.state().league < LEAGUES.length; i++) await runTick(deps(db), { now: NOW }); // las ligas que haya
  assert.equal(db.state().league, LEAGUES.length);

  let asked = 0;
  const count = (d) => ({ ...d, pastPicks: async () => (asked++, { data: [] }) });
  await runTick(count(deps(db)), { now: NOW }); // terminado: no pide nada más
  await runTick(count(deps(memDb())), { now: NOW, budgetMs: 0 }); // sin plazo: no rellena
  assert.equal(asked, 0);
});

test('tick: un paso del relleno que falla se reintenta y a la tercera se salta', async () => {
  const db = memDb({ league: 0, day: '20261102', from: '20261102', until: '20260706', fails: 0 });
  const failing = { ...deps(db), pastPicks: async () => { throw new Error('ESPN caído'); } };
  await runTick(failing, { now: NOW });
  assert.equal(db.state().fails, 1);
  assert.equal(db.state().day, '20261102');
  await runTick(failing, { now: NOW });
  await runTick(failing, { now: NOW });
  assert.equal(db.state().day, '20261101');
});

test('learn: lee las filas cerradas por deporte y guarda un modelo válido', async () => {
  const db = memDb(done);
  await db.insertPicks(Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, source: 'backfill', sport: 'soccer', league: 'colombia', market: 'dc', pRaw: 0.8, x: {},
    status: i % 3 ? 'ganada' : 'perdida', gameStart: new Date(NOW - i * 86_400_000).toISOString() })));
  const out = await runLearn({ db }, { now: NOW });
  assert.equal(out.soccer.status, 'pocos_datos');
  assert.equal(out.soccer.n, 30);
  assert.equal(db.models.length, 1);
  assert.deepEqual(Object.keys(db.models[0].sports).sort(), ['basketball', 'soccer', 'tennis']);
});

test('learn: solo aprende de las filas de la versión vigente del modelo base y guarda el acierto del registro por tramo', async () => {
  const { MODEL_V } = await import('../lib/learn.mjs');
  const db = memDb(done);
  const row = (i, extra) => ({ id: `t${i}`, source: 'live', sport: 'tennis', league: 'atp', market: 'ml', side: 0, pRaw: 0.62, p: 0.66, x: {},
    status: i % 4 ? 'ganada' : 'perdida', gameStart: new Date(NOW - i * 3_600_000).toISOString(), ...extra });
  await db.insertPicks([
    ...Array.from({ length: 40 }, (_, i) => row(i, {})), // sin x.v: del modelo de antes
    ...Array.from({ length: 8 }, (_, i) => row(100 + i, { x: { v: MODEL_V.tennis } })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, source: 'live', sport: 'soccer', league: 'colombia', market: 'ou', side: 0, pRaw: 0.55, p: 0.55, x: { mkt: 1 },
      status: i ? 'ganada' : 'perdida', gameStart: new Date(NOW - i * 3_600_000).toISOString() })),
  ]);
  const out = await runLearn({ db }, { now: NOW });
  assert.equal(out.tennis.n, 8);
  assert.equal(out.soccer.n, 0); // con la línea de la casa: no entra al ajuste…
  const model = db.models.at(-1);
  assert.equal(model.sports.tennis.v, MODEL_V.tennis);
  assert.deepEqual(model.bins.tennis, { ml: [{ from: 60, n: 8, said: 0.66, hit: 0.75 }] });
  assert.deepEqual(model.bins.soccer, { ou: [{ from: 50, n: 4, said: 0.55, hit: 0.75 }] }); // …pero sí al acierto del registro
});

test('registro: ayer 7 de 10 con el pick del partido; backfill y picks no destacados no cuentan en el "7 de 10"', () => {
  const y = Date.parse('2026-11-02T23:00:00Z'); // 18:00 del 2 nov en Colombia
  const row = (i, status, extra = {}) => ({ id: `r${i}`, source: 'live', league: 'colombia', sport: 'soccer', market: 'dc', label: 'Doble oportunidad', name: 'Local o empate',
    line: null, p: 0.75, featured: true, status, score: '1-0', reason: status === 'perdida' ? 'Resultado lejos de lo esperado' : null, home: 'A', away: 'B',
    gameStart: new Date(y + i * 60_000).toISOString(), ...extra });
  const rows = [...Array.from({ length: 7 }, (_, i) => row(i, 'ganada')), ...Array.from({ length: 3 }, (_, i) => row(10 + i, 'perdida')),
    row(20, 'pendiente'), row(21, 'perdida', { featured: false, market: 'ou', p: 0.55 }), row(22, 'perdida', { source: 'backfill' }), row(23, 'ganada', { featured: false, p: 0.45, market: 'btts' })];
  const model = { at: '2026-11-03T09:20:00Z', sports: { soccer: { status: 'en_uso', n: 900, nTest: 200, llBase: 0.6, llModel: 0.58 } } };
  const r = recordOf(rows, model, 'colombia', NOW);
  assert.equal(r.day.date, '2026-11-02');
  assert.equal(r.day.yesterday, true);
  assert.equal(r.day.picks.length, 11); // los 10 cerrados y el pendiente; el backfill nunca
  assert.deepEqual({ won: r.windows[0].won, lost: r.windows[0].lost, hit: r.windows[0].hit, promised: r.windows[0].promised }, { won: 7, lost: 3, hit: 0.7, promised: 0.75 });
  assert.deepEqual({ won: r.all.won, lost: r.all.lost }, { won: 7, lost: 4 }); // todos los mostrados (p ≥ 0.5): suma el de ou
  assert.deepEqual(r.markets.map((m) => [m.market, m.n]), [['dc', 10], ['ou', 1]]);
  assert.deepEqual(r.model, { at: model.at, status: 'en_uso', n: 900, nTest: 200, llBase: 0.6, llModel: 0.58 });
  assert.equal(r.since, '2026-11-02');
});

test('registro: sin filas → since null y sin día; un día de hace más de 7 días no es "ayer"', () => {
  const empty = recordOf([], null, 'nba', NOW);
  assert.deepEqual([empty.since, empty.day, empty.windows[0].won, empty.model], [null, null, 0, null]);
  const old = recordOf([{ source: 'live', featured: true, status: 'ganada', p: 0.8, market: 'ml', gameStart: '2026-10-20T23:00:00Z' }], null, 'nba', NOW);
  assert.equal(old.day, null);
  assert.equal(old.since, '2026-10-20');
  assert.equal(dayOf(Date.parse('2026-11-03T03:00:00Z')), '2026-11-02'); // 22:00 del 2 nov en Colombia
});

// ---------- lo que encontró la revisión ----------
test('revisión: un partido aplazado (nula) que ESPN reprograma con el mismo id vuelve a pendiente al congelarse', async () => {
  const db = memDb(done);
  await db.upsertPicks([{ id: 'colombia:a:dc', source: 'live', league: 'colombia', gameId: 'a', status: 'nula', reason: 'Partido aplazado o cancelado', score: null, margin: null, settledAt: 'x' }]);
  const board = { [TODAY]: [game('a', NOW + 2 * 3_600_000)] };
  await runTick(deps(db, { board, picks: { [TODAY]: [{ gameId: 'a', x: {}, picks: [pk('dc', 0.8)] }] } }), { now: NOW });
  const r = db.rows.get('colombia:a:dc');
  assert.deepEqual([r.status, r.reason, r.settledAt, r.p], ['pendiente', null, null, 0.8]);
});

test('revisión: si ESPN falla al cerrar, nada se anula aunque pasen los 3 días; se reintenta', async () => {
  const db = memDb(done);
  await db.upsertPicks([{ id: 'colombia:c:dc', source: 'live', league: 'colombia', sport: 'soccer', gameId: 'c', espnDate: '20261030', market: 'dc', side: 0, line: null,
    p: 0.8, x: {}, gameStart: new Date(NOW - 4 * 86_400_000).toISOString(), status: 'pendiente' }]);
  const out = await runTick({ ...deps(db), results: async () => { throw new Error('ESPN respondió 403'); } }, { now: NOW });
  assert.equal(out.settled, 0);
  assert.equal(db.rows.get('colombia:c:dc').status, 'pendiente');
});

test('revisión: un partido sin marcador no muestra "null-null"', () => {
  assert.equal(scoreOf({ home: null, away: null, name: 'STATUS_CANCELED' }), null);
  assert.equal(scoreOf({ sets: [] }), null);
  assert.equal(gradePick({ sport: 'soccer', market: 'dc', side: 0 }, { home: null, away: null, name: 'STATUS_CANCELED' }).status, 'nula');
});

test('tick: guarda la cuota de Betano y su ventaja al congelar; sin lectura, null; cerrar no las toca', async () => {
  const db = memDb(done);
  const board = { [TODAY]: [game('a', NOW + 3_600_000)] };
  const picks = { [TODAY]: [{ gameId: 'a', x: {}, picks: [pk('dc', 0.8, { featured: true, betano: 1.3, edge: 0.04001234, value: true }), pk('ou', 0.6, { line: 2.5 })] }] };
  await runTick(deps(db, { board, picks }), { now: NOW });
  const odds = (id) => { const r = db.rows.get(id); return [r.betanoOdds, r.betanoEdge]; };
  assert.deepEqual(odds('colombia:a:dc'), [1.3, 0.04]);
  assert.deepEqual(odds('colombia:a:ou'), [null, null]);
  assert.deepEqual(Object.keys(db.rows.get('colombia:a:dc')), Object.keys(db.rows.get('colombia:a:ou')), 'mismas claves en todas las filas');
  const later = NOW + 5 * 3_600_000;
  const out = await runTick(deps(db, { board: {}, results: { [TODAY]: { a: { home: 2, away: 0, name: 'STATUS_FULL_TIME' } } } }), { now: later });
  assert.equal(out.settled, 2);
  assert.equal(db.rows.get('colombia:a:dc').status, 'ganada');
  assert.deepEqual(odds('colombia:a:dc'), [1.3, 0.04]);
});

test('staleReads: avisa con partidos de hoy por jugar y la última lectura de hace más de 8 h; el tick lo deja en el log', async () => {
  const H = 3_600_000, g = (t, at) => ({ t, at });
  assert.equal(staleReads([], NOW), null);
  assert.equal(staleReads(undefined, NOW), null);
  assert.equal(staleReads([g(NOW + 2 * H, NOW - 8 * H)], NOW), null, 'a 8 h justas todavía no');
  assert.match(staleReads([g(NOW + 2 * H, NOW - 9 * H), g(NOW + 3 * H, NOW - 8 * H - 1)], NOW), /^betano-alerta: 2 partidos de hoy por jugar/);
  assert.equal(staleReads([g(NOW + 2 * H, NOW - 9 * H), g(NOW + 30 * H, NOW - H)], NOW), null, 'cuenta la lectura más reciente, de cualquier partido');
  assert.equal(staleReads([g(NOW - H, NOW - 9 * H)], NOW), null, 'ya empezó');
  assert.equal(staleReads([g(NOW + 12 * H, NOW - 9 * H)], NOW), null, 'es de mañana en Colombia');
  const real = console.warn, seen = [];
  console.warn = (m) => seen.push(m);
  try {
    await runTick({ ...deps(memDb(done)), reads: async () => ({ games: [g(NOW + 2 * H, NOW - 9 * H)] }) }, { now: NOW });
    await runTick({ ...deps(memDb(done)), reads: async () => ({ games: [g(NOW + 2 * H, NOW - H)] }) }, { now: NOW });
    await runTick(deps(memDb(done)), { now: NOW });
  } finally { console.warn = real; }
  assert.equal(seen.length, 1);
  assert.match(seen[0], /^betano-alerta: 1 partidos de hoy por jugar y la última lectura es de hace 9 h$/);
});

// ---------- valor contra el cierre ----------
const START = NOW - 3 * 3_600_000;
const H = 3_600_000;
// Una fila de betano_history: la cuota que rige desde readMs.
const hist = (ml, readMs, extra = {}) => ({ key: 'k', readAt: new Date(readMs).toISOString(), game: { t: START, teams: ['Local a', 'Visita a'], ml, ...extra } });
const closeRow = { sport: 'soccer', gameStart: new Date(START).toISOString(), home: 'Local a', away: 'Visita a', market: '1x2', name: 'Local', side: 0, line: null };

test('closeOf: la cuota que regía al entrar el pick al registro (3 h antes) contra la de cierre', () => {
  const h = [hist([2.0, 3.4, 3.9], START - 5 * H), hist([1.9, 3.4, 4.1], START - 2 * H), hist([1.8, 3.5, 4.4], START - 0.2 * H)];
  assert.deepEqual(closeOf(closeRow, h), { take: 2.0, close: 1.8 });
  assert.deepEqual(closeOf({ ...closeRow, name: 'Visitante', side: 2 }, h), { take: 3.9, close: 4.4 });
  assert.equal(closeOf(closeRow, h.slice(1)), null); // sin lectura de 3 h antes: no se sabe a cuánto entró
  assert.equal(closeOf({ ...closeRow, home: 'Otro equipo' }, h), null);
  assert.equal(closeOf(closeRow, []), null);
  // La hora de la base viene como +00:00: se compara como fecha, no como texto.
  assert.deepEqual(closeOf({ ...closeRow, gameStart: new Date(START).toISOString().replace('.000Z', '+00:00') }, h), { take: 2.0, close: 1.8 });
});

test('closeOf: en tenis el pick guarda el nombre del jugador y Betano se lee por lado', () => {
  const t = (s1, readMs) => ({ key: 't', readAt: new Date(readMs).toISOString(), game: { t: START, teams: ['Sinner J.', 'Alcaraz C.'], ml: [1.9, 1.9], s1, ou: [] } });
  const row = { sport: 'tennis', gameStart: new Date(START).toISOString(), home: 'Jannik Sinner', away: 'Carlos Alcaraz', market: 'first_set', name: 'C. Alcaraz', side: 1, line: null };
  assert.deepEqual(closeOf(row, [t([1.8, 2.0], START - 4 * H), t([1.7, 2.1], START - H)]), { take: 2.0, close: 2.1 });
});

test('tick: al cerrar un pick con cuota de Betano guarda el cierre y el CLV; sin historial o sin cuota, null', async () => {
  const db = memDb(done);
  const base = { source: 'live', league: 'colombia', sport: 'soccer', espnDate: TODAY, status: 'pendiente', x: {}, gameStart: new Date(START).toISOString(), market: '1x2', name: 'Local', side: 0, line: null, p: 0.6, closeOdds: null, clv: null };
  await db.upsertPicks([
    { ...base, id: 'colombia:a:1x2', gameId: 'a', home: 'Local a', away: 'Visita a', betanoOdds: 1.8 },
    { ...base, id: 'colombia:b:1x2', gameId: 'b', home: 'Rojo', away: 'Azul', betanoOdds: 2.0 },
    { ...base, id: 'colombia:c:1x2', gameId: 'c', home: 'Local a', away: 'Visita a', betanoOdds: null },
  ]);
  const asked = [];
  db.betanoCloses = async (from, to, before) => { asked.push([from, to, before]); return [hist([2.0, 3.4, 3.9], START - 5 * H), hist([1.8, 3.5, 4.4], START - 0.2 * H)]; };
  const r = { home: 2, away: 1, name: 'STATUS_FULL_TIME' };
  await runTick(deps(db, { results: { [TODAY]: { a: r, b: r, c: r } } }), { now: NOW });
  const g = (id) => db.rows.get(id);
  // Tomada a 2.00 tres horas antes, cerró en 1.80: +11.1 %, aunque la última foto del pick ya fuera 1.80.
  assert.deepEqual([g('colombia:a:1x2').status, g('colombia:a:1x2').closeOdds, g('colombia:a:1x2').clv], ['ganada', 1.8, 0.1111]);
  assert.deepEqual([g('colombia:b:1x2').closeOdds, g('colombia:b:1x2').clv], [null, null]);
  assert.deepEqual([g('colombia:c:1x2').closeOdds, g('colombia:c:1x2').clv], [null, null]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0][2], new Date(START).toISOString()); // solo lecturas previas al inicio
});

test('tick: si el historial falla, el pick se cierra igual sin CLV', async () => {
  const db = memDb(done);
  await db.upsertPicks([{ id: 'colombia:a:1x2', source: 'live', league: 'colombia', sport: 'soccer', espnDate: TODAY, status: 'pendiente', x: {}, gameId: 'a', gameStart: new Date(START).toISOString(), market: '1x2', name: 'Local', side: 0, line: null, p: 0.6, home: 'Local a', away: 'Visita a', betanoOdds: 2.0, closeOdds: null, clv: null }]);
  db.betanoCloses = async () => { throw new Error('caída'); };
  await runTick(deps(db, { results: { [TODAY]: { a: { home: 2, away: 1, name: 'STATUS_FULL_TIME' } } } }), { now: NOW });
  assert.deepEqual([db.rows.get('colombia:a:1x2').status, db.rows.get('colombia:a:1x2').clv], ['ganada', null]);
});

test('recordOf: CLV medio de los picks con cierre', () => {
  const row = (id, clv) => ({ id, source: 'live', league: 'colombia', featured: true, status: 'ganada', p: 0.7, market: 'dc', gameStart: new Date(NOW - 86_400_000).toISOString(), clv });
  const rec = recordOf([row('1', 0.1), row('2', -0.02), row('3', null)], null, 'colombia', NOW);
  assert.deepEqual([rec.all.clv, rec.all.clvN], [0.04, 2]);
  assert.deepEqual([recordOf([row('1', null)], null, 'colombia', NOW).all.clv, recordOf([row('1', null)], null, 'colombia', NOW).all.clvN], [null, 0]);
});

test('resultsOf: si la fuente de tenis se cae, falla (se reintenta) en vez de anular picks por «sin resultado»', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(resultsOf(leagueById('wta'), '20260306'));
});

test('resultsOf: cada circuito de tenis se califica con su propia fuente (WTA y WTA 125 no son la ATP)', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked.push(String(url));
    return new Response(JSON.stringify({ events: [], Stages: [{ Cnm: 'WTA Challenger', Snm: 'Quito', Events: [
      { Eid: '9', Esd: 20260301100000, Eps: 'FT', Tr1: '2', Tr2: '0', Tr1S1: '6', Tr2S1: '3', Tr1S2: '6', Tr2S2: '4', T1: [{ ID: '1', Nm: 'Ana Uno' }], T2: [{ ID: '2', Nm: 'Eva Dos' }] }] }] }));
  });
  const w125 = await resultsOf(leagueById('wta125'), '20260301');
  assert.deepEqual(w125.get('ls9'), { sets: [[6, 3], [6, 4]], winner: 'a', retired: false });
  await resultsOf(leagueById('wta'), '20260305');
  assert.ok(asked.some((u) => u.includes('/tennis/wta/scoreboard?dates=20260305')));
  assert.ok(!asked.some((u) => u.includes('/tennis/atp/')), 'ninguna liga femenina pide el marcador de la ATP');
});

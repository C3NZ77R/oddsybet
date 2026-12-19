// Portada «Hoy»: puntuación de picks, reparto en secciones, registro sumado y el pick del boleto (public/hoy-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scorePick, topPicks, buildDay, startsIn, mergeRecords, recordTone, slipPick, loadText, SOON_MS } from '../public/hoy-model.js';

const NOW = Date.parse('2026-12-19T20:00:00Z');
const at = (min) => new Date(NOW + min * 60_000).toISOString();
const game = (id, state, min, extra = {}) => ({ id, start: at(min), status: { state }, home: { name: `L${id}`, abbr: `L${id}` }, away: { name: `V${id}`, abbr: `V${id}` }, ...extra });
const pick = (p, extra = {}) => ({ market: 'ml', label: 'Ganador', name: 'Local', line: null, p, fair: 1.6, minOdds: 1.7, ...extra });
const nba = { id: 'nba', title: 'NBA', sport: 'basketball' }, epl = { id: 'epl', title: 'Premier League', sport: 'soccer' };

test('scorePick: parte de la probabilidad y suma liga medida, backtest cumplido y ventaja no sospechosa', () => {
  assert.equal(scorePick(pick(0.6)), 0.6);
  assert.equal(scorePick(null), 0);
  assert.equal(scorePick(pick(0.6), { measured: true }), 0.65);
  assert.equal(scorePick(pick(0.6), { measured: false }), 0.6);
  assert.equal(scorePick(pick(0.6, { betano: 2, edge: 0.1 })), 0.65);
  assert.equal(scorePick(pick(0.6, { betano: 2, edge: 0.9 })), 0.675, 'la ventaja se topa');
  assert.equal(scorePick(pick(0.6, { betano: 2, edge: 0.4, suspect: true })), 0.6, 'sospechosa: no suma');
  assert.equal(scorePick(pick(0.6, { betano: 1.2, edge: -0.2 })), 0.6, 'sin valor: no resta');
  assert.equal(scorePick(pick(0.6, { record: { n: 200, said: 0.6, hit: 0.7 } })), 0.63, 'el backtest suma como mucho 3 puntos');
  assert.equal(scorePick(pick(0.6, { record: { n: 200, said: 0.6, hit: 0.5 } })), 0.57);
  assert.equal(scorePick(pick(0.6, { record: { n: 10, said: 0.6, hit: 0.9 } })), 0.6, 'muestra pequeña: no cuenta');
});

test('topPicks: el pick del partido primero, sin los de menos de 50 % y el segundo solo si pasa de 55 %', () => {
  const a = pick(0.7), star = pick(0.6, { featured: true }), low = pick(0.45), meh = pick(0.52);
  assert.deepEqual(topPicks([a, low, star, meh], null), [star, a]);
  assert.deepEqual(topPicks([meh, star], null), [star]);
  assert.deepEqual(topPicks([meh], null), [meh], 'el único pick entra aunque sea justo');
  assert.deepEqual(topPicks([low], null), []);
  assert.deepEqual(topPicks(null, null), []);
});

test('buildDay: reparte en vivo, pronto y mejores, ordena y cuenta', () => {
  const day = buildDay([
    { lg: nba, day: '20261219', acc: { publish: true, measured: true }, games: [game('1', 'pre', 30), game('2', 'pre', 400), game('3', 'in', -60), game('4', 'post', -300), game('9', 'pre', 500)],
      picks: [{ gameId: '1', picks: [pick(0.55)], x: { mkt: 1 } }, { gameId: '2', picks: [pick(0.62)] }, { gameId: '3', picks: [pick(0.7)] }, { gameId: '4', picks: [pick(0.8)] }, { gameId: '9', picks: [pick(0.4)] }] },
    { lg: epl, day: '20261219', acc: { publish: true, measured: false }, games: [game('5', 'pre', 10), game('6', 'pre', 300), game('7', 'in', -20)],
      picks: [{ gameId: 5, picks: [pick(0.6), pick(0.58)] }, { gameId: '6', picks: [pick(0.66)] }] },
    { lg: { id: 'atp', title: 'ATP', sport: 'tennis' }, games: [], picks: [] },
  ], NOW);
  assert.deepEqual(day.soon.map((i) => i.g.id), ['5', '1'], 'pronto: por hora de inicio');
  assert.deepEqual(day.best.map((i) => i.g.id), ['2', '6'], 'mejores: NBA medida (0.62 + 0.05) gana a 0.66 sin medir');
  assert.deepEqual(day.live.map((i) => [i.g.id, i.picks.length]), [['3', 1], ['7', 0]], 'en vivo: con pick previo primero');
  assert.deepEqual(day.counts, { games: 8, picks: 5, live: 2, leagues: 2, done: 1, hidden: 0 });
  assert.equal(day.soon[1].x.mkt, 1);
  assert.equal(day.soon[0].lg.id, 'epl');
  assert.equal(day.soon[0].picks.length, 2);
});

test('buildDay: el límite de «pronto», la hora ya pasada y las ligas que no publican', () => {
  const lg = (publish) => ({ lg: nba, acc: { publish }, games: [game('1', 'pre', SOON_MS / 60_000), game('2', 'pre', SOON_MS / 60_000 + 1), game('3', 'pre', -5)], picks: ['1', '2', '3'].map((id) => ({ gameId: id, picks: [pick(0.6)] })) });
  const day = buildDay([lg(true)], NOW);
  assert.deepEqual(day.soon.map((i) => i.g.id), ['3', '1']);
  assert.deepEqual(day.best.map((i) => i.g.id), ['2']);
  const off = buildDay([lg(false)], NOW);
  assert.deepEqual([off.soon.length, off.best.length, off.counts.picks, off.counts.hidden, off.counts.games], [0, 0, 0, 3, 3]);
  assert.deepEqual(buildDay([], NOW).counts, { games: 0, picks: 0, live: 0, leagues: 0, done: 0, hidden: 0 });
  assert.deepEqual(buildDay(null, NOW).best, []);
});

test('startsIn: minutos, horas y hora ya pasada', () => {
  assert.equal(startsIn(at(25), NOW), 'en 25 min');
  assert.equal(startsIn(at(0.2), NOW), 'en 1 min');
  assert.equal(startsIn(at(60), NOW), 'en 1 h');
  assert.equal(startsIn(NOW + 130 * 60_000, NOW), 'en 2 h 10 min');
  assert.equal(startsIn(at(-3), NOW), 'ya empieza');
  assert.equal(startsIn('nada', NOW), '');
});

test('mergeRecords: suma los tramos de las ligas y el día de ayer; sin registro, null', () => {
  assert.equal(mergeRecords([null, undefined, { since: null }]), null);
  assert.equal(mergeRecords([{ since: '2026-11-01', windows: [] }]), null);
  const r = mergeRecords([
    { since: '2026-11-01', windows: [{ won: 6, lost: 4, promised: 0.6 }, { won: 20, lost: 20, promised: 0.6 }], day: { yesterday: true, picks: [{ status: 'ganada' }, { status: 'perdida' }, { status: 'pendiente' }] } },
    { since: '2026-11-01', windows: [{ won: 9, lost: 1, promised: 0.7 }, null], day: { yesterday: false, picks: [{ status: 'ganada' }] } },
    null,
  ]);
  assert.deepEqual([r.week.won, r.week.lost, r.week.n, r.week.hit], [15, 5, 20, 0.75]);
  assert.ok(Math.abs(r.week.promised - 0.65) < 1e-9, 'lo prometido se pondera por picks');
  assert.deepEqual([r.month.won, r.month.n], [20, 40]);
  assert.deepEqual(r.yesterday, { won: 1, n: 2 });
  assert.equal(recordTone(r.week), 'pos');
  assert.equal(recordTone({ hit: 0.62, promised: 0.65 }), 'warn');
  assert.equal(recordTone({ hit: 0.5, promised: 0.65 }), 'neg');
  assert.equal(recordTone(null), 'neutral');
});

test('slipPick: el mismo id que arma Partidos y la cuota justa como precio', () => {
  const g = game('401', 'pre', 30);
  assert.deepEqual(slipPick(nba, g, pick(0.6, { name: 'Visitante' }), 'Gana V401'),
    { id: 'oddsy:nba:401:ml:Ganador:Visitante', label: 'Gana V401 · V401 @ L401', price: 1.6, book: 'oddsy', league: 'nba', gameId: '401' });
  const ou = slipPick(epl, g, pick(0.58, { market: 'ou', label: 'Total de goles 2.5', name: 'Más', line: 2.5, fair: undefined }), 'Total de goles 2.5: Más');
  assert.equal(ou.id, 'oddsy:epl:401:ou:Total de goles 2.5 2.5:Más');
  assert.equal(ou.price, 1.7, 'sin cuota justa, la mínima');
  assert.equal(slipPick({ id: 'atp', sport: 'tennis' }, g, pick(0.6), 'Gana L401').label, 'Gana L401 · L401 vs V401');
});

test('loadText: qué falta y qué falló', () => {
  const t = (id) => ({ nba: 'NBA', epl: 'Premier League' }[id] ?? id);
  assert.equal(loadText({ pending: ['nba', 'epl'], failed: [] }, 21, t), 'Cargando 19 de 21 ligas…');
  assert.equal(loadText({ pending: [], failed: ['nba'] }, 21, t), 'No respondió: NBA.');
  assert.equal(loadText({ pending: [], failed: ['nba', 'epl'] }, 21, t), 'No respondieron: NBA, Premier League.');
  assert.equal(loadText({ pending: [], failed: ['nba', 'epl'] }, 2, t), 'Ninguna liga respondió.');
  assert.equal(loadText({ pending: [], failed: [] }, 21, t), '');
});

test('la portada reutiliza la tarjeta de Mejores apuestas y es la ruta por defecto', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  const picks = await import('../public/views/picks.js');
  assert.equal(typeof picks.gameCard, 'function');
  const view = (await import('../public/views/hoy.js')).default;
  assert.equal(typeof view.render, 'function');
  assert.equal(view.title({ query: new URLSearchParams('dia=manana') }), 'Mañana');
  assert.equal(view.title({ query: new URLSearchParams() }), 'Hoy');
  assert.match(read('app.js'), /const home = \(\) => '#\/hoy'/);
  const html = read('index.html');
  assert.ok(html.indexOf('data-nav="hoy"') > 0 && html.indexOf('data-nav="hoy"') < html.indexOf('data-nav="picks"'), 'Hoy es la primera opción');
  assert.match(html, /css\/hoy\.css/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { findPicks, filterPicks, normName, verdictOf, oddsNote } from '../lib/predict.mjs';
import { LEAGUES } from '../public/leagues.js';

const game = (id, home, away, state = 'pre') => ({ id, start: '2026-11-11T20:00:00Z', status: { state }, home: { name: home }, away: { name: away } });
const pick = (p, extra = {}) => ({ market: '1x2', label: '1X2', name: 'Local', line: null, side: 0, raw: p, p: p + 0.0011, fair: +(1 / p).toFixed(2), minOdds: Math.ceil(Math.round(10500 / p) / 100) / 100, record: { hit: 0.8, n: 40 }, ...extra });
const picksOf = async (league) => ({ data: league === 'colombia'
  ? [{ gameId: 'c1', x: {}, picks: [pick(0.82, { featured: true }), pick(0.55, { market: 'ou', label: 'Total de goles 2.5', name: 'Más', line: 2.5 })] }, { gameId: 'c2', x: {}, picks: [pick(0.9)] }]
  : [] });
const gamesOf = async (league) => (league === 'colombia' ? [game('c1', 'Atlético Nacional', 'Millonarios'), game('c2', 'Junior', 'Cali', 'in')] : []);

test('findPicks une nombres, texto del pick y ordena por probabilidad', async () => {
  const r = await findPicks({ league: 'colombia' }, { picksOf, gamesOf });
  assert.deepEqual(r.leagues, ['colombia']);
  assert.equal(r.picks.length, 1); // c2 ya empezó: fuera; de c1 solo el pick más probable
  assert.equal(r.picks[0].game, 'Atlético Nacional vs Millonarios');
  assert.equal(r.picks[0].verdict, 'muy probable');
  assert.equal(r.picks[0].pick, 'Gana Atlético Nacional');
  assert.deepEqual([r.picks[0].p, r.picks[0].minOdds, r.picks[0].fair, r.picks[0].record.n], [0.82, 1.29, 1.22, 40]);
  const ou = await findPicks({ league: 'colombia', market: 'ou' }, { picksOf, gamesOf });
  assert.equal(ou.picks[0].pick, 'Total de goles 2.5: Más'); // la etiqueta del mercado ya trae la línea
  assert.equal(ou.picks[0].verdict, 'arriesgada');
});

test('findPicks filtra por probabilidad (acepta 80 o 0.8), equipo sin tildes y mercado', async () => {
  assert.equal((await findPicks({ league: 'colombia', minP: 80 }, { picksOf, gamesOf })).picks.length, 1);
  assert.equal((await findPicks({ league: 'colombia', minP: 0.8 }, { picksOf, gamesOf })).picks.length, 1);
  assert.equal((await findPicks({ league: 'colombia', team: 'nacional' }, { picksOf, gamesOf })).picks.length, 1);
  assert.equal((await findPicks({ league: 'colombia', team: 'Millos' }, { picksOf, gamesOf })).picks.length, 0);
  assert.equal((await findPicks({ league: 'colombia', market: 'ou' }, { picksOf, gamesOf })).picks[0].market, 'ou');
});

test('findPicks consulta todas las ligas, ignora la que falla y devuelve vacío sin partidos', async () => {
  const failing = async (league) => { if (league === 'nba') throw new Error('403'); return picksOf(league); };
  const r = await findPicks({}, { picksOf: failing, gamesOf });
  assert.ok(!r.leagues.includes('nba'));
  assert.ok(r.leagues.includes('colombia'));
  assert.equal(r.picks.length, 1);
  assert.equal(r.day.length, 10);
  assert.deepEqual((await findPicks({ league: 'epl' }, { picksOf, gamesOf })).picks, []);
});

test('findPicks avisa cuántas ligas no respondieron: sin eso Gemini decía «no hay picks hoy» con ESPN en 403', async () => {
  const down = await findPicks({}, { picksOf: async () => { throw new Error('403'); }, gamesOf });
  assert.deepEqual(down.picks, []);
  assert.match(down.warning, /No pude consultar \d+ de \d+ ligas/);
  const failing = async (league) => { if (league === 'nba') throw new Error('403'); return picksOf(league); };
  assert.match((await findPicks({}, { picksOf: failing, gamesOf })).warning, /No pude consultar 1 de/);
  assert.equal((await findPicks({ league: 'colombia' }, { picksOf, gamesOf })).warning, undefined);
});

test('findPicks recorta a MAX_PICKS y pasa el día y el modelo', async () => {
  let seen;
  const many = async (league, opts) => { seen = opts; return { data: Array.from({ length: 12 }, (_, i) => ({ gameId: `g${i}`, x: {}, picks: [pick(0.6 + i / 100)] })) }; };
  const games = async () => Array.from({ length: 12 }, (_, i) => game(`g${i}`, `A${i}`, `B${i}`));
  const r = await findPicks({ league: 'epl', day: 'mañana' }, { picksOf: many, gamesOf: games, model: { x: 1 }, now: Date.parse('2026-11-11T12:00:00-05:00') });
  assert.equal(r.picks.length, 8);
  assert.equal(seen.date, '20261112');
  assert.deepEqual(seen.model, { x: 1 });
});

test('normName y filterPicks son puros', () => {
  assert.equal(normName('  Atlético  NACIONAL '), 'atletico nacional');
  assert.equal(filterPicks([{ p: 0.5, game: 'A vs B', market: 'ou' }], { minP: 0.6 }).length, 0);
});

test('verdictOf y oddsNote: umbrales fijos y aviso cuando la cuota pedida supera la justa', () => {
  assert.deepEqual([verdictOf(0.8), verdictOf(0.79), verdictOf(0.6), verdictOf(0.59)], ['muy probable', 'probable', 'probable', 'arriesgada']);
  assert.equal(oddsNote([{ p: 0.82, fair: 1.22 }], 1.7), 'Ningún pick llega a la cuota 1.70 con su probabilidad: a 82 % la cuota justa ronda 1.22. Una casa rara vez paga más que la justa.');
  assert.equal(oddsNote([{ p: 0.82, fair: 1.22 }], 1.2), '');
  assert.equal(oddsNote([], 1.7), '');
  const r = findPicks({ league: 'colombia', odds: 1.7 }, { picksOf, gamesOf });
  return r.then((x) => assert.match(x.note, /cuota justa ronda 1.22/));
});

test('findPicks con sport consulta solo las ligas de ese deporte', async () => {
  const asked = [];
  const spy = async (league) => (asked.push(league), picksOf(league));
  await findPicks({ sport: 'tennis' }, { picksOf: spy, gamesOf });
  assert.deepEqual(asked, LEAGUES.filter((l) => l.sport === 'tennis').map((l) => l.id)); // las que haya: la lista de ligas cambia
});

test('findPicks descarta la liga que no responde a tiempo y redondea p a 2 decimales', async (t) => {
  // El plazo de findPicks va con unref: sin un timer vivo el proceso de la prueba termina antes de que venza.
  const hold = setTimeout(() => {}, 5000);
  t.after(() => clearTimeout(hold));
  const slow = async (league) => (league === 'nba' ? new Promise(() => {}) : picksOf(league));
  const r = await findPicks({}, { picksOf: slow, gamesOf, timeoutMs: 20 });
  assert.ok(!r.leagues.includes('nba'));
  assert.equal(r.picks[0].p, 0.82);
});

test('sin picks que lleguen a minP, findPicks devuelve las más altas marcadas belowMinP', async () => {
  const r = await findPicks({ league: 'colombia', minP: 0.95 }, { picksOf, gamesOf });
  assert.equal(r.belowMinP, true);
  assert.equal(r.picks.length, 1);
  assert.equal((await findPicks({ league: 'colombia', minP: 0.8 }, { picksOf, gamesOf })).belowMinP, false);
  assert.equal((await findPicks({ league: 'epl', minP: 0.8 }, { picksOf, gamesOf })).belowMinP, false);
});

test('findPicks pasa la lectura de Betano, devuelve cuota y ventaja cuando existen y nunca recomienda un pick suspect', async () => {
  let seen;
  const withBook = async (league, opts) => { seen = opts; return { data: [{ gameId: 'c1', x: {}, picks: [pick(0.9, { betano: 5, edge: 3.5, value: true, suspect: true }), pick(0.7, { market: 'ou', label: 'Total de goles 2.5', name: 'Más', line: 2.5, betano: 1.3, edge: -0.0887, value: false })] }] }; };
  const r = await findPicks({ league: 'colombia' }, { picksOf: withBook, gamesOf, book: { games: [] } });
  assert.deepEqual(seen.book, { games: [] });
  assert.deepEqual(r.picks.map((p) => [p.market, p.betano, p.edge, p.value]), [['ou', 1.3, -0.09, false]]);
  const plain = (await findPicks({ league: 'colombia' }, { picksOf, gamesOf })).picks[0];
  assert.ok(!('betano' in plain) && !('edge' in plain) && !('value' in plain));
});

test('findPicks da la hora de Colombia ya escrita (when) y entiende «pasado mañana»', async () => {
  const now = Date.parse('2026-11-11T12:00:00-05:00');
  const r = await findPicks({ league: 'colombia' }, { picksOf, gamesOf, now });
  assert.equal(r.picks[0].when, 'hoy 3:00 p. m.'); // 20:00 UTC: Gemini mostraba la hora UTC como local
  let seen;
  const spy = async (league, opts) => { seen = opts; return { data: [] }; };
  const later = await findPicks({ league: 'epl', day: 'pasado mañana' }, { picksOf: spy, gamesOf, now });
  assert.equal(seen.date, '20261113');
  assert.equal(later.day, '2026-11-13');
});

test('findPicks sin ligas que consultar no deja un rechazo sin manejar (tumbaba el proceso a los 12 s)', async () => {
  const r = await findPicks({ sport: 'futbol' }, { picksOf, gamesOf, timeoutMs: 20 });
  assert.deepEqual(r.picks, []);
  await new Promise((ok) => setTimeout(ok, 60));
});


test('findPicks con keep: del partido sale el más probable que lo cumple, con gameId, lado y línea para volver a hallarlo', async () => {
  const keep = (p) => p.market === 'ou'; // el 1x2 de c1 es más probable, pero no cumple
  const r = await findPicks({ league: 'colombia' }, { picksOf, gamesOf, keep });
  assert.equal(r.picks.length, 1);
  assert.equal(r.picks[0].pick, 'Total de goles 2.5: Más');
  assert.deepEqual([r.picks[0].gameId, r.picks[0].side, r.picks[0].line], ['c1', 0, 2.5]);
  assert.equal((await findPicks({ league: 'colombia' }, { picksOf, gamesOf, keep: () => false })).picks.length, 0);
});

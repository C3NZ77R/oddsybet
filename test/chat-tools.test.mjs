// Herramientas del asistente (lib/chat-tools.mjs) y sus horas en Colombia (lib/chat-time.mjs). Todo con datos inyectados: sin red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, whenOf, nowText, dateOf, shortDay } from '../lib/chat-time.mjs';
import { createTools, clip, CLEAN, TEXT_MAX } from '../lib/chat-tools.mjs';
import { createSource } from '../lib/chat-data.mjs';

const NOW = Date.parse('2026-12-05T14:20:00-05:00'); // sábado, 2:20 p. m. en Colombia

// ---------- horas ----------
test('clock y whenOf dan la hora de Colombia lista para copiar (Gemini mostraba la hora UTC como si fuera local)', () => {
  assert.equal(clock('2026-12-06T00:30:00Z'), '7:30 p. m.');
  assert.equal(whenOf('2026-12-06T00:30:00Z', NOW), 'hoy 7:30 p. m.');
  assert.equal(whenOf('2026-12-06T20:00:00Z', NOW), 'mañana 3:00 p. m.');
  assert.equal(whenOf('2026-12-05T01:00:00Z', NOW), 'ayer 8:00 p. m.');
  assert.equal(whenOf('2026-12-09T01:00:00Z', NOW), 'mar 8 dic, 8:00 p. m.');
  assert.equal(whenOf(null, NOW), null);
  assert.ok(!/[  ]/.test(whenOf('2026-12-06T00:30:00Z', NOW))); // sin espacios raros de Intl
});

test('nowText, dateOf y shortDay: el día se cuenta en Colombia, no en UTC', () => {
  assert.equal(nowText(NOW), 'sábado 5 de diciembre de 2026, 2:20 p. m.');
  assert.deepEqual(dateOf('hoy', NOW), { iso: '2026-12-05', ymd: '20261205' });
  assert.deepEqual(dateOf('ayer', NOW), { iso: '2026-12-04', ymd: '20261204' });
  assert.deepEqual(dateOf('pasado mañana', NOW), { iso: '2026-12-07', ymd: '20261207' });
  assert.deepEqual(dateOf('cualquier cosa', NOW), { iso: '2026-12-05', ymd: '20261205' });
  assert.deepEqual(dateOf('hoy', Date.parse('2026-12-06T02:00:00Z')), { iso: '2026-12-05', ymd: '20261205' }); // 9 p. m. del 5 en Colombia
  assert.equal(shortDay('2026-12-04'), 'vie 4 dic');
});

// ---------- datos de mentira ----------
const team = (id, name, abbr, score = null) => ({ id, name, abbr, logo: null, record: null, score, color: null });
const game = (id, league, home, away, start, state = 'pre', extra = {}) => ({ id, league, start, status: { state, detail: extra.detail ?? null }, home, away, ...extra });
const GAMES = {
  'nba|20261205': [
    game('n1', 'nba', team('2', 'Boston Celtics', 'BOS'), team('8', 'Detroit Pistons', 'DET'), '2026-12-06T00:30:00Z'),
    game('n2', 'nba', team('13', 'Los Angeles Lakers', 'LAL', 54), team('7', 'Denver Nuggets', 'DEN', 49), '2026-12-05T19:00:00Z', 'in', { detail: '2Q 3:10' }),
  ],
  'nba|20261204': [game('n0', 'nba', team('1', 'Atlanta Hawks', 'ATL', 107), team('20', 'Philadelphia 76ers', 'PHI', 98), '2026-12-05T00:30:00Z', 'post', { detail: 'Final' })],
  'colombia|20261205': [game('c1', 'colombia', team('5', 'Atlético Nacional', 'NAL'), team('6', 'Millonarios', 'MIL'), '2026-12-06T01:00:00Z')],
  'atp|20261205': [game('t1', 'atp', { ...team('100', 'Jannik Sinner', 'J. Sinner'), record: '#1', last5: [
    { won: true, opp: 'C. Alcaraz', score: '6-4 6-3', date: '2026-12-03T15:00:00Z', tour: 'ATP Finals', surface: 'hard', doubles: false },
    { won: false, opp: 'A. Zverev', score: '4-6 6-7', date: '2026-12-01T15:00:00Z', tour: 'ATP Finals', surface: 'hard', doubles: false }] },
  { ...team('101', 'Carlos Alcaraz', 'C. Alcaraz'), record: '#2', last5: [] }, '2026-12-05T21:00:00Z', 'pre', { tournament: 'ATP Finals', round: 'Final', surface: 'hard', bestOf: 3 })],
};
const sel = (name, p, extra = {}) => ({ name, p, fair: +(1 / p).toFixed(2), oddsy: +(1 / (p * 1.05)).toFixed(2), ...extra });
const MARKETS = {
  c1: { gameId: 'c1', x: { few: 0, abs: 0 }, markets: [
    { key: '1x2', label: 'Resultado (1X2)', selections: [sel('Local', 0.52, { betano: 2.05, edge: 0.066 }), sel('Empate', 0.26), sel('Visitante', 0.22)] },
    { key: 'ou', label: 'Total de goles 1.5', selections: [sel('Más', 0.74, { line: 1.5 }), sel('Menos', 0.26, { line: 1.5 })] },
    { key: 'ou', label: 'Total de goles 2.5', selections: [sel('Más', 0.48, { line: 2.5 }), sel('Menos', 0.52, { line: 2.5 })] },
    { key: 'ou', label: 'Total de goles 3.5', selections: [sel('Más', 0.25, { line: 3.5 }), sel('Menos', 0.75, { line: 3.5 })] },
    { key: 'btts', label: 'Ambos marcan', selections: [sel('Sí', 0.47), sel('No', 0.53)] },
    { key: 'corners_ou', label: 'Total de córners 9.5', selections: [sel('Más', 0.51, { line: 9.5 }), sel('Menos', 0.49, { line: 9.5 })] },
    { key: 'ah', label: 'Hándicap asiático local -0.75', selections: [sel('Local', 0.38, { line: -0.75 }), sel('Visitante', 0.62, { line: 0.75 })] },
    { key: 'ah', label: 'Hándicap asiático local -0.25', selections: [sel('Local', 0.49, { line: -0.25 }), sel('Visitante', 0.51, { line: 0.25 })] },
    { key: 'cs', label: 'Marcador exacto', selections: [sel('1-0', 0.13), sel('1-1', 0.12), sel('2-0', 0.1), sel('0-0', 0.09), sel('2-1', 0.08)] },
  ] },
};
const INJ = [
  { teamId: '13', teamAbbr: 'LAL', athlete: { name: 'LeBron James' }, status: 'Out', detail: 'Ankle · Left', returnDate: '2026-12-10', date: '2026-12-04T10:00:00Z' },
  { teamId: '13', teamAbbr: 'LAL', athlete: { name: 'Austin Reaves' }, status: 'Day-To-Day', detail: 'Illness', returnDate: null, date: '2026-12-05T10:00:00Z' },
  { teamId: '2', teamAbbr: 'BOS', athlete: { name: 'Jayson Tatum' }, status: 'Out', detail: 'Achilles', returnDate: null, date: '2026-11-01T10:00:00Z' },
  { teamId: '30', teamAbbr: 'UTA', athlete: { name: 'Otro Jugador' }, status: 'Out', detail: null, returnDate: null, date: '2026-11-01T10:00:00Z' },
];
const RANKS = [{ rank: 1, points: 11000, elo: 2250, player: { id: '100', name: 'Jannik Sinner', short: 'J. Sinner', country: 'Italy' } },
  { rank: 2, points: 10000, elo: 2230, player: { id: '101', name: 'Carlos Alcaraz', short: 'C. Alcaraz', country: 'Spain' } },
  { rank: 21, points: 2000, elo: 1900, player: { id: '200', name: 'Francisco Cerundolo', short: 'F. Cerundolo', country: 'Argentina' } },
  { rank: 90, points: 700, elo: 1700, player: { id: '201', name: 'Juan Manuel Cerundolo', short: 'J. Cerundolo', country: 'Argentina' } }];
const match = (id, date, a, b, winner, sets, extra = {}) => ({ id, date, tournament: 'ATP Finals', surface: 'hard', round: 'Semifinal', a, b, winner, sets, retired: false, ...extra });
const PLAYER = { player: RANKS[0].player, rank: 1, points: 11000, elo: { all: 2250, hard: 2280, clay: 2150, grass: 2100, n: 400 }, matches: [
  match('m3', '2026-12-03T15:00:00Z', { id: '100', name: 'Jannik Sinner' }, { id: '101', name: 'Carlos Alcaraz' }, 'a', [[6, 4], [6, 3]]),
  match('m2', '2026-12-01T15:00:00Z', { id: '300', name: 'Alexander Zverev' }, { id: '100', name: 'Jannik Sinner' }, 'a', [[6, 4], [7, 6, 7, 3]]),
  match('m1', '2026-11-20T15:00:00Z', { id: '100', name: 'Jannik Sinner' }, { id: '301', name: 'Taylor Fritz' }, 'a', [[6, 2], [3, 0]], { retired: true }),
] };

const calls = [];
const src = {
  served: true,
  games: async (league, ymd) => (calls.push(`games ${league} ${ymd}`), GAMES[`${league}|${ymd}`] ?? []),
  markets: async (league, gameId, ymd) => (calls.push(`markets ${league} ${gameId} ${ymd}`), MARKETS[gameId] ?? null),
  injuries: async (league) => (calls.push(`injuries ${league}`), league === 'nba' ? INJ : []),
  rankings: async () => RANKS,
  tennisPlayer: async (id) => (id === '100' ? PLAYER : { player: RANKS.find((r) => r.player.id === id)?.player ?? null, rank: null, matches: [] }),
};
const tools = createTools({ src, now: () => NOW, digest: async () => null });

// ---------- partidos ----------
test('get_games: partidos de una liga con la hora de Colombia, el estado en palabras y el marcador', async () => {
  const r = await tools.get_games({ league: 'nba', day: 'hoy' });
  assert.equal(r.day, '2026-12-05');
  assert.deepEqual(r.games.map((g) => [g.game, g.when, g.state, g.score ?? null]), [
    ['Los Angeles Lakers vs Denver Nuggets', 'hoy 2:00 p. m.', 'en juego', '54-49'],
    ['Boston Celtics vs Detroit Pistons', 'hoy 7:30 p. m.', 'por jugar', null]]);
  assert.equal(r.games[0].detail, '2Q 3:10');
  assert.equal(r.games[0].id, 'n2');
  const ayer = await tools.get_games({ league: 'nba', day: 'ayer' });
  assert.deepEqual([ayer.games[0].state, ayer.games[0].score], ['terminado', '107-98']);
});

test('get_games: sin liga consulta el deporte o todas, filtra por equipo sin tildes y por estado, y no cae si una liga falla', async () => {
  const flaky = createTools({ src: { ...src, games: async (league, ymd) => { if (league === 'wnba') throw new Error('403'); return src.games(league, ymd); } }, now: () => NOW });
  const all = await flaky.get_games({});
  assert.ok(all.leagues.includes('NBA') && all.leagues.includes('Liga BetPlay') && !all.leagues.includes('WNBA'));
  assert.equal(all.games.length, 4);
  assert.deepEqual((await tools.get_games({ sport: 'soccer' })).games.map((g) => g.game), ['Atlético Nacional vs Millonarios']);
  assert.deepEqual((await tools.get_games({ team: 'atletico nacional' })).games.map((g) => g.league), ['Liga BetPlay']);
  assert.deepEqual((await tools.get_games({ league: 'nba', state: 'en juego' })).games.map((g) => g.id), ['n2']);
});

test('get_games: si alguna liga no responde lo avisa, para que «no hay partidos» no salga de un 403', async () => {
  const down = createTools({ src: { ...src, games: async () => { throw new Error('403'); } }, now: () => NOW });
  const none = await down.get_games({});
  assert.deepEqual(none.games, []);
  assert.match(none.warning, /No pude consultar \d+ de \d+ ligas/);
  const flaky = createTools({ src: { ...src, games: async (league, ymd) => { if (league === 'wnba') throw new Error('403'); return src.games(league, ymd); } }, now: () => NOW });
  assert.match((await flaky.get_games({})).warning, /No pude consultar 1 de/);
  assert.equal((await tools.get_games({})).warning, undefined);
});

test('get_games: en tenis trae torneo, ronda, ranking y la racha de los últimos partidos de cada jugador', async () => {
  const [g] = (await tools.get_games({ league: 'atp' })).games;
  assert.equal(g.game, 'Jannik Sinner (#1) vs Carlos Alcaraz (#2)');
  assert.equal(g.event, 'ATP Finals · Final');
  assert.equal(g.form, 'Jannik Sinner: G P');
});

test('get_games: una lista larga se recorta y avisa cuántos quedaron fuera', async () => {
  const many = Array.from({ length: 60 }, (_, i) => game(`x${i}`, 'atp', team(`a${i}`, `Jugador ${i}`, `J${i}`), team(`b${i}`, `Rival ${i}`, `R${i}`), '2026-12-05T21:00:00Z'));
  const r = await createTools({ src: { ...src, games: async () => many }, now: () => NOW }).get_games({ league: 'atp' });
  assert.equal(r.games.length, 25);
  assert.equal(r.more, 35);
});

// ---------- mercados de un partido ----------
test('game_markets: encuentra el partido por equipo y resume los mercados principales con los nombres de los equipos', async () => {
  calls.length = 0;
  const r = await tools.game_markets({ league: 'colombia', team: 'millonarios' });
  assert.equal(r.game, 'Atlético Nacional vs Millonarios');
  assert.equal(r.when, 'hoy 8:00 p. m.');
  assert.ok(calls.includes('markets colombia c1 20261205'));
  const byLabel = Object.fromEntries(r.markets.map((m) => [m.market, m.options]));
  assert.deepEqual(byLabel['Resultado (1X2)'], ['Atlético Nacional: 52 % · justa 1.92 · Oddsy 1.83 · Betano 2.05 (+7 %)', 'Empate: 26 % · justa 3.85 · Oddsy 3.66', 'Millonarios: 22 % · justa 4.55 · Oddsy 4.33']);
  assert.ok(byLabel['Total de goles 2.5'] && !byLabel['Total de goles 1.5'] && !byLabel['Total de goles 3.5']); // de cada escalera, la línea más pareja
  assert.ok(byLabel['Hándicap asiático local -0.25'] && !byLabel['Hándicap asiático local -0.75']);
  assert.equal(byLabel['Marcador exacto'].length, 3); // los 3 marcadores más probables
  assert.match(r.note, /market/);
});

test('game_markets: halves da los dos tiempos con los números del partido y sin inventar cuota', async () => {
  const r = await tools.game_markets({ league: 'colombia', team: 'nacional', market: 'halves' });
  assert.equal(r.halfTimeFullTime.length, 9); assert.match(r.halfTimeFullTime[0], /^Atlético Nacional \/ Atlético Nacional: \d+ %$/); assert.match(r.halfTime, /^Atlético Nacional \d+ % · Empate \d+ % · Millonarios \d+ %$/);
  assert.match(r.firstToScore, /Nadie marca \d+ %/); assert.doesNotMatch(JSON.stringify(r), /justa|Betano \d/);
  assert.equal(CLEAN.game_markets({ team: 'x', market: 'halves' }).market, 'halves');
});

test('game_markets: con market devuelve todas las líneas de ese mercado; con gameId lo encuentra por id; sin partido lo dice', async () => {
  const ou = await tools.game_markets({ league: 'colombia', team: 'nacional', market: 'ou' });
  assert.deepEqual(ou.markets.map((m) => m.market), ['Total de goles 1.5', 'Total de goles 2.5', 'Total de goles 3.5']);
  assert.equal(ou.markets[1].options[0], 'Más: 48 % · justa 2.08 · Oddsy 1.98');
  assert.deepEqual((await tools.game_markets({ league: 'colombia', team: 'nacional', market: 'corners' })).markets.map((m) => m.market), ['Total de córners 9.5']);
  calls.length = 0;
  const byId = await tools.game_markets({ league: 'colombia', gameId: 'c1' });
  assert.equal(byId.game, 'Atlético Nacional vs Millonarios');
  const none = await tools.game_markets({ league: 'nba', team: 'Junior' });
  assert.match(none.error, /No encontré/);
  await assert.rejects(tools.game_markets({}), /equipo|partido/i);
});

// ---------- lesiones ----------
test('get_injuries: filtra por nombre o abreviatura del equipo, o por jugador, y da cada baja en una línea', async () => {
  const r = await tools.get_injuries({ league: 'nba', team: 'Lakers' });
  assert.deepEqual(r.injuries, ['LAL · LeBron James · Out · Ankle · Left · vuelve 2026-12-10 · reportado el 4 dic', 'LAL · Austin Reaves · Day-To-Day · Illness · reportado el 5 dic']);
  assert.equal((await tools.get_injuries({ league: 'nba', team: 'bos' })).injuries.length, 1);
  assert.deepEqual((await tools.get_injuries({ league: 'nba', player: 'tatum' })).injuries, ['BOS · Jayson Tatum · Out · Achilles · reportado el 1 nov (viejo: puede haber cambiado)']);
  const none = await tools.get_injuries({ league: 'nba', team: 'Knicks' });
  assert.deepEqual(none.injuries, []);
  assert.match(none.note, /sin bajas/i);
});

test('get_injuries: sin equipo, primero los que juegan hoy; una liga sin reporte lo dice en vez de inventar', async () => {
  const r = await tools.get_injuries({ league: 'nba' });
  assert.deepEqual(r.injuries.map((s) => s.slice(0, 3)), ['LAL', 'LAL', 'BOS', 'UTA']);
  assert.equal(r.total, 4);
  const col = await tools.get_injuries({ league: 'colombia' });
  assert.deepEqual(col.injuries, []);
  assert.match(col.note, /ESPN no publica/);
});

// ---------- tenis ----------
test('tennis_player: ranking, Elo, próximo partido y últimos partidos vistos desde el jugador', async () => {
  const r = await tools.tennis_player({ player: 'sinner' });
  assert.equal(r.player, 'Jannik Sinner');
  assert.equal(r.rank, 1);
  assert.equal(r.elo.hard, 2280);
  assert.equal(r.next, 'vs Carlos Alcaraz · hoy 4:00 p. m. · ATP Finals · Final');
  assert.deepEqual(r.last, ['G 6-4 6-3 vs Carlos Alcaraz · 3 dic · ATP Finals (dura)', 'P 4-6 6-7 vs Alexander Zverev · 1 dic · ATP Finals (dura)', 'G 6-2 3-0 (ret.) vs Taylor Fritz · 20 nov · ATP Finals (dura)']);
  assert.equal(r.record, '2 ganados de 3');
});

test('tennis_player: fuera del ranking usa los últimos 5 que traen los partidos del día; homónimos y desconocidos se dicen', async () => {
  const chall = createTools({ now: () => NOW, src: { ...src, rankings: async () => [], games: async (league) => (league === 'challenger' ? [game('ls9', 'challenger',
    { ...team('ls1', 'Nicolás Mejía', 'N. Mejía'), last5: [{ won: true, opp: 'J. Pérez', score: '6-3 6-4', date: '2026-12-04T15:00:00Z', tour: 'Bogotá', surface: 'clay', doubles: false }, { won: false, opp: 'A. / B.', score: '3-6 4-6', date: '2026-12-02T15:00:00Z', tour: null, surface: null, doubles: true }] },
    team('ls2', 'Otro Rival', 'O. Rival'), '2026-12-05T20:00:00Z', 'pre', { tournament: 'Challenger Bogotá', round: 'Cuartos' })] : []) } });
  const r = await chall.tennis_player({ player: 'Mejia' });
  assert.equal(r.player, 'Nicolás Mejía');
  assert.equal(r.league, 'Challenger');
  assert.deepEqual(r.last, ['G 6-3 6-4 vs J. Pérez · 4 dic · Bogotá (arcilla)', 'P 3-6 4-6 vs A. / B. · 2 dic · dobles']);
  const two = await tools.tennis_player({ player: 'Cerundolo' });
  assert.equal(two.player, 'Francisco Cerundolo'); // el de mejor ranking
  assert.deepEqual(two.others, ['Juan Manuel Cerundolo']);
  assert.match((await tools.tennis_player({ player: 'Fulano Detal' })).error, /No encontré/);
});

// ---------- ayuda y registro ----------
test('app_help: devuelve el paso a paso del tema; un tema desconocido lista los que hay', async () => {
  const avisos = await tools.app_help({ topic: 'avisos' });
  assert.match(avisos.text, /Agregar a inicio/);
  assert.match(avisos.text, /#avisos/);
  const bad = await tools.app_help({ topic: 'nada' });
  assert.ok(['avisos', 'cuotas', 'gemas', 'estrella', 'predice', 'cuenta'].every((t) => bad.topics.includes(t)));
});

test('app_help: el paso a paso llega entero a Gemini (clip lo cortaba en 300 caracteres)', async () => {
  const { topics } = await tools.app_help({ topic: 'nada' });
  for (const topic of topics) {
    const full = await tools.app_help({ topic });
    assert.equal(clip(full, 6000, TEXT_MAX.app_help).text, full.text, topic);
  }
});

test('get_record: responde con el registro del resumen y avisa si no está disponible', async () => {
  const group = { star: { 7: { won: 24, lost: 22, hit: 0.5217, promised: 0.6262 }, 30: { won: 128, lost: 76, hit: 0.6275, promised: 0.6645 } }, markets: { ml: { 7: { n: 40, hit: 0.6, promised: 0.66 }, 30: { n: 185, hit: 0.6432, promised: 0.6805 } } } };
  const digest = async () => ({ data: { since: '2026-11-04', groups: { all: group, 'sport:basketball': group, 'league:nba': group }, yesterday: { date: '2026-12-04', won: 1, lost: 1, picks: [
    { league: 'nba', text: '✗ Atlanta Hawks vs Philadelphia 76ers · Gana Philadelphia 76ers (53 %) · 107-98' }, { league: 'atp', text: '✓ A vs B · Gana A (70 %) · 6-4 6-4' }] }, today: null, model: { basketball: { status: 'pocos_datos', n: 1026 } } } });
  const t = createTools({ src, now: () => NOW, digest });
  const r = await t.get_record({ league: 'nba' });
  assert.equal(r.scope, 'NBA');
  assert.equal(r.star.d7, '24 de 46 (52 %; prometía 63 %)');
  assert.equal(r.star.d30, '128 de 204 (63 %; prometía 66 %)');
  assert.deepEqual(r.markets, ['Ganador: 7 días 60 % de 40 (prometía 66 %) · 30 días 64 % de 185 (prometía 68 %)']);
  assert.deepEqual(r.yesterday.picks, ['✗ Atlanta Hawks vs Philadelphia 76ers · Gana Philadelphia 76ers (53 %) · 107-98']); // solo los de esa liga
  assert.match(r.model, /junta/i);
  assert.equal((await t.get_record({ sport: 'basketball' })).scope, 'Básquet');
  assert.equal((await t.get_record({})).yesterday.picks.length, 2);
  assert.match((await tools.get_record({})).error, /no está disponible/);
});

// ---------- recorte y argumentos ----------
test('clip recorta textos y listas hasta que la respuesta cabe en el tope de tokens', () => {
  const big = { picks: Array.from({ length: 200 }, (_, i) => ({ game: `Partido ${i}`, note: 'x'.repeat(500) })) };
  const out = clip(big, 3000);
  assert.ok(JSON.stringify(out).length <= 3000);
  assert.ok(out.picks.length >= 1 && out.picks[0].note.length <= 300);
  assert.deepEqual(clip({ a: 1, b: 'hola' }, 3000), { a: 1, b: 'hola' });
});

test('CLEAN recorta y tipa los argumentos que manda Gemini antes de tocar datos', () => {
  assert.deepEqual(CLEAN.get_games({ league: 'nba', day: 'x'.repeat(50), team: 12, state: null }), { league: 'nba', sport: '', day: 'x'.repeat(16), team: '12', state: '' });
  assert.deepEqual(CLEAN.game_markets({ league: 'liga-que-no-existe', gameId: '401<script>', market: 'ou' }), { league: '', sport: '', team: '', gameId: '', day: '', market: 'ou' });
  assert.equal(CLEAN.tennis_player({ player: 'a'.repeat(100) }).player.length, 40);
  assert.equal(CLEAN.app_help({ topic: 'AVISOS ' }).topic, 'avisos');
  assert.equal(CLEAN.find_picks({ league: 'premier', sport: 'curling' }).league, '');
  assert.equal(CLEAN.find_picks({ league: 'premier', sport: 'curling' }).sport, '');
  assert.equal(CLEAN.find_picks({ league: 'epl' }).league, 'epl');
});

// ---------- fuente de datos ----------
test('createSource en producción pide al CDN propio con las mismas URL que las vistas, y falla claro si responde mal', async () => {
  const urls = [];
  const fetch = async (url) => { urls.push(String(url)); return String(url).includes('injuries') ? { ok: false, status: 502 } : { ok: true, status: 200, json: async () => ({ source: 'x', data: [{ id: 'g' }] }) }; };
  const s = createSource({ host: 'oddsybet.vercel.app', fetch });
  assert.equal(s.served, true);
  assert.deepEqual(await s.games('nba', '20261205'), [{ id: 'g' }]);
  assert.deepEqual((await s.picks('nba', '20261205')).data, [{ id: 'g' }]);
  await s.markets('colombia', 'c1', '20261205');
  await s.tennisPlayer('100');
  assert.deepEqual(urls, ['https://oddsybet.vercel.app/api/games?league=nba&date=20261205', 'https://oddsybet.vercel.app/api/picks?league=nba&date=20261205',
    'https://oddsybet.vercel.app/api/markets?league=colombia&game=c1&date=20261205', 'https://oddsybet.vercel.app/api/tennis/player?id=100']);
  await assert.rejects(s.injuries('nba'), /502/);
});

test('createSource sin host usa las funciones locales que se le pasan', async () => {
  const s = createSource({ direct: { games: async (l, d) => [`${l}:${d}`], picks: async (l, d) => ({ data: [d] }) } });
  assert.equal(s.served, false);
  assert.deepEqual(await s.games('nba', '20261205'), ['nba:20261205']);
  assert.deepEqual(await s.picks('nba', '20261205'), { data: ['20261205'] });
});

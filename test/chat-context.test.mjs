// Resumen del día que lee el asistente en cada conversación (lib/chat-context.mjs): registro real, ajuste aprendido y
// destacados de hoy. Con datos inyectados: sin base ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { statsOf, digestText, buildDigest, createDigest, modelText, MAX_CHARS, TTL_MS } from '../lib/chat-context.mjs';

const NOW = Date.parse('2026-12-05T14:20:00-05:00'); // sábado, 2:20 p. m. en Colombia
const HOUR = 3_600_000;
const at = (iso) => new Date(Date.parse(iso)).toISOString();
const row = (league, sport, market, name, p, status, gameStart, extra = {}) => ({ league, sport, market, label: 'Ganador', name, line: null, p, featured: true, status, score: null, home: 'A', away: 'B', gameStart: at(gameStart), ...extra });
const ROWS = [
  row('nba', 'basketball', 'ml', 'Visitante', 0.76, 'ganada', '2026-12-04T20:00:00-05:00', { home: 'Dallas Mavericks', away: 'San Antonio Spurs', score: '122-129' }),
  row('nba', 'basketball', 'ml', 'Visitante', 0.54, 'perdida', '2026-12-04T19:00:00-05:00', { home: 'Atlanta Hawks', away: 'Philadelphia 76ers', score: '107-98' }),
  row('nba', 'basketball', 'ou', 'Más', 0.55, 'ganada', '2026-12-04T19:00:00-05:00', { featured: false, label: 'Total de puntos 228.5', line: 228.5 }),
  row('nba', 'basketball', 'spread', 'Local', 0.45, 'perdida', '2026-12-04T19:00:00-05:00', { featured: false, label: 'Hándicap local -4.5', line: -4.5 }),
  row('colombia', 'soccer', '1x2', 'Local', 0.6, 'ganada', '2026-12-02T18:00:00-05:00', { label: 'Resultado (1X2)', home: 'Atlético Nacional', away: 'Millonarios', score: '2-0' }),
  row('atp', 'tennis', 'ml', 'J. Sinner', 0.8, 'ganada', '2026-12-05T10:00:00-05:00', { home: 'Jannik Sinner', away: 'Carlos Alcaraz', score: '6-4 6-3' }),
  row('nba', 'basketball', 'ml', 'Local', 0.7, 'perdida', '2026-11-25T20:00:00-05:00'),
  row('nba', 'basketball', 'ml', 'Local', 0.9, 'ganada', '2026-10-26T20:00:00-05:00'), // fuera de los 30 días
];
const MODEL = { at: '2026-12-05T09:20:00.598Z', sports: {
  basketball: { status: 'pocos_datos', n: 1026, nTest: 0 }, soccer: { status: 'sin_mejora', n: 5000, nTest: 300, llBase: 0.65, llModel: 0.66 },
  tennis: { status: 'en_uso', n: 21136, nTest: 1480, llBase: 0.6681, llModel: 0.6425, markets: { ml: { a: 0.1, b: 1 } } } } };
const FEATURED = [
  { league: 'nba', leagueTitle: 'NBA', game: 'Boston Celtics vs Detroit Pistons', start: '2026-12-06T00:30:00Z', when: 'hoy 7:30 p. m.', pick: 'Gana Boston Celtics', market: 'ml', p: 0.68, minOdds: 1.56, fair: 1.47, featured: true },
  { league: 'colombia', leagueTitle: 'Liga BetPlay', game: 'Atlético Nacional vs Millonarios', start: '2026-12-06T01:00:00Z', when: 'hoy 8:00 p. m.', pick: 'Gana Atlético Nacional', market: '1x2', p: 0.61, minOdds: 1.73, fair: 1.64, featured: true, betano: 1.8, edge: 0.1, value: true },
];

test('statsOf: los picks del partido (★) por ventana de 7 y 30 días, por deporte, liga y en total', () => {
  const s = statsOf(ROWS, NOW);
  assert.deepEqual(s.groups['league:nba'].star[7], { won: 1, lost: 1, hit: 0.5, promised: 0.65 });
  assert.deepEqual(s.groups['league:nba'].star[30], { won: 1, lost: 2, hit: 0.3333, promised: 0.6667 });
  assert.deepEqual(s.groups['sport:basketball'].star, s.groups['league:nba'].star);
  assert.deepEqual(s.groups.all.star[7], { won: 3, lost: 1, hit: 0.75, promised: 0.675 });
  assert.equal(s.groups['sport:tennis'].star[30].won, 1);
});

test('statsOf: por mercado cuentan todos los picks de 50 % o más, destacados o no', () => {
  const m = statsOf(ROWS, NOW).groups['sport:basketball'].markets;
  assert.deepEqual(m.ml[7], { n: 2, hit: 0.5, promised: 0.65 });
  assert.deepEqual(m.ml[30], { n: 3, hit: 0.3333, promised: 0.6667 });
  assert.deepEqual(m.ou[7], { n: 1, hit: 1, promised: 0.55 });
  assert.equal(m.spread, undefined); // bajo 50 %: no se mostró
});

test('statsOf: ayer y hoy, pick por pick, con el texto del pick, la probabilidad y el marcador', () => {
  const s = statsOf(ROWS, NOW);
  assert.deepEqual(s.yesterday, { date: '2026-12-04', won: 1, lost: 1, picks: [
    { league: 'nba', won: false, text: '✗ Atlanta Hawks vs Philadelphia 76ers · Gana Philadelphia 76ers (54 %) · 107-98' },
    { league: 'nba', won: true, text: '✓ Dallas Mavericks vs San Antonio Spurs · Gana San Antonio Spurs (76 %) · 122-129' }] });
  assert.deepEqual(s.today, { date: '2026-12-05', won: 1, lost: 0, picks: [{ league: 'atp', won: true, text: '✓ Jannik Sinner vs Carlos Alcaraz · Gana J. Sinner (80 %) · 6-4 6-3' }] });
  assert.equal(statsOf([], NOW).yesterday, null);
  assert.deepEqual(statsOf([], NOW).groups, {});
});

test('modelText dice en palabras el estado del ajuste aprendido', () => {
  assert.equal(modelText('basketball', MODEL.sports.basketball), 'Básquet: todavía junta picks cerrados para aprender (lleva 1026)');
  assert.equal(modelText('soccer', MODEL.sports.soccer), 'Fútbol: lo aprendido no acertó mejor que el modelo solo en las últimas 4 semanas, así que sigue sin ajuste');
  assert.equal(modelText('tennis', MODEL.sports.tennis), 'Tenis: ajuste en uso, aprendido de 21136 picks cerrados (error 0.6425 contra 0.6681 del modelo solo; más bajo es mejor)');
});

test('digestText: registro de ayer y de hoy, aciertos de 7 y 30 días, mercados, ajuste y destacados', () => {
  const text = digestText({ stats: statsOf(ROWS, NOW), model: MODEL, featured: FEATURED, now: NOW });
  for (const line of [
    'armado el sábado 5 de diciembre de 2026, 2:20 p. m.',
    '- Ayer (vie 4 dic): 1 de 2. NBA 1 de 2.',
    '✓ Dallas Mavericks vs San Antonio Spurs · Gana San Antonio Spurs (76 %) · 122-129',
    '- Hoy (sáb 5 dic), cerrados hasta ahora: 1 de 1. ATP 1 de 1.',
    '- Últimos 7 días: Fútbol 1 de 1 (100 %; prometía 60 %) · Básquet 1 de 2 (50 %; prometía 65 %) · Tenis 1 de 1 (100 %; prometía 80 %) · Todo 3 de 4 (75 %; prometía 68 %)',
    '- Últimos 30 días: Fútbol 1 de 1 (100 %; prometía 60 %) · Básquet 1 de 3 (33 %; prometía 67 %)',
    '- Básquet: Ganador 50 % / 33 % (prometía 67 %, 3 picks) · Totales 100 % / 100 % (prometía 55 %, 1 pick)',
    '- Tenis: ajuste en uso',
    '- NBA · Boston Celtics vs Detroit Pistons · hoy 7:30 p. m. · Gana Boston Celtics · 68 % · mínima 1.56',
    '- Liga BetPlay · Atlético Nacional vs Millonarios · hoy 8:00 p. m. · Gana Atlético Nacional · 61 % · mínima 1.73 · Betano 1.80 (+10 %)',
  ]) assert.ok(text.includes(line), `falta: ${line}\n---\n${text}`);
  assert.ok(!/undefined|NaN|null/.test(text));
});

test('digestText: sin registro o sin destacados no inventa secciones, y nunca pasa del tope de tamaño', () => {
  const only = digestText({ stats: null, model: null, featured: FEATURED, now: NOW });
  assert.ok(only.includes('DESTACADOS') && !only.includes('REGISTRO') && !only.includes('AJUSTE'));
  assert.ok(digestText({ stats: statsOf(ROWS, NOW), model: null, featured: [], now: NOW }).includes('No quedan partidos por jugar hoy con pick'));
  assert.equal(digestText({ stats: null, model: null, featured: null, now: NOW }), '');
  const many = Array.from({ length: 600 }, (_, i) => row(['nba', 'colombia', 'atp', 'epl', 'challenger'][i % 5], ['basketball', 'soccer', 'tennis', 'soccer', 'tennis'][i % 5], ['ml', '1x2', 'ou', 'btts', 'dc', 'spread', 'first_set', 'games_hcp'][i % 8],
    'Local', 0.6, i % 3 ? 'ganada' : 'perdida', new Date(NOW - (20 + (i % 30)) * HOUR).toISOString(), { home: `Equipo Local Número ${i}`, away: `Equipo Visitante Número ${i}`, score: '101-99' }));
  const big = digestText({ stats: statsOf(many, NOW), model: MODEL, featured: Array.from({ length: 30 }, () => FEATURED[1]), now: NOW });
  assert.ok(big.length <= MAX_CHARS, `mide ${big.length}`);
  assert.ok(big.includes('DESTACADOS') && big.includes('más)')); // recorta listas, no secciones
});

test('buildDigest: arma texto, datos y sugerencias; si falla el registro o los destacados, sale lo que haya', async () => {
  const seen = [];
  const d = await buildDigest({ rows: async (since) => (seen.push(since), ROWS), model: async () => MODEL, featured: async () => FEATURED, now: NOW });
  assert.equal(seen[0], new Date(NOW - 31 * 24 * HOUR).toISOString());
  assert.equal(d.at, new Date(NOW).toISOString());
  assert.ok(d.text.includes('REGISTRO') && d.text.includes('DESTACADOS'));
  assert.equal(d.data.groups.all.star[7].won, 3);
  assert.equal(d.data.featured.length, 2);
  assert.equal(d.data.model.tennis.status, 'en_uso');
  assert.equal(d.data.model.tennis.markets, undefined); // los parámetros del ajuste no viajan
  assert.deepEqual(d.suggest.slice(0, 2), ['¿Qué opinas de Boston Celtics vs Detroit Pistons?', '¿Qué opinas de Atlético Nacional vs Millonarios?']);
  const noDb = await buildDigest({ rows: null, model: async () => null, featured: async () => FEATURED, now: NOW });
  assert.ok(noDb.text.includes('DESTACADOS') && !noDb.text.includes('REGISTRO'));
  const broken = await buildDigest({ rows: async () => { throw new Error('caída'); }, model: async () => { throw new Error('caída'); }, featured: async () => { throw new Error('caída'); }, now: NOW });
  assert.equal(broken.text, '');
});

test('createDigest: guarda el resumen 10 minutos, lo rehace solo al vencer sin frenar la respuesta y aguanta fallos', async () => {
  let t = NOW, n = 0, fail = false;
  const get = createDigest({ build: async () => { if (fail) throw new Error('caída'); return { at: new Date(t).toISOString(), text: `v${++n}` }; }, now: () => t });
  assert.equal((await get()).text, 'v1');
  t += TTL_MS - 1000;
  assert.equal((await get()).text, 'v1');
  assert.equal(n, 1);
  t += 2000; // venció: sale el viejo y se rehace por detrás
  assert.equal((await get()).text, 'v1');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await get()).text, 'v2');
  fail = true;
  t += TTL_MS + 1;
  assert.equal((await get()).text, 'v2');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await get()).text, 'v2'); // el fallo no borra el último bueno
});

test('createDigest: la primera vez espera con tope, y prefiere el resumen ya armado por otra instancia si es reciente', async () => {
  let listo; // se arma cuando la prueba lo dice: con 40 ms contra 5 ms, una máquina ocupada la hacía fallar
  const slow = createDigest({ build: () => new Promise((r) => { listo = r; }), waitMs: 5 });
  assert.equal(await slow(), null); // no frena el chat
  listo({ at: new Date().toISOString(), text: 'lento' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await slow()).text, 'lento');
  let built = 0;
  const build = async () => (built++, { at: new Date(NOW).toISOString(), text: 'propio' });
  const viaCdn = createDigest({ build, served: async () => ({ at: new Date(NOW - 5 * 60_000).toISOString(), text: 'del CDN' }), now: () => NOW });
  assert.equal((await viaCdn()).text, 'del CDN');
  assert.equal(built, 0);
  const stale = createDigest({ build, served: async () => ({ at: new Date(NOW - 3 * HOUR).toISOString(), text: 'viejo' }), now: () => NOW });
  assert.equal((await stale()).text, 'propio');
  const down = createDigest({ build, served: async () => { throw new Error('502'); }, now: () => NOW });
  assert.equal((await down()).text, 'propio');
});

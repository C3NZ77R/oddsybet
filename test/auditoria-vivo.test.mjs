// Fallas que encontró la auditoría del 2026-12-27 en lo que va en vivo, en la IA y en las fuentes: cada una con su prueba.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSelection } from '../lib/track.mjs';
import { progress, parseOdds } from '../public/live.js';
import { saidOf, askGemini, AI_MODEL, AI_FALLBACKS, shadowReport } from '../lib/shadow.mjs';
import { timedFetch, sourceOpen, sources, getGames } from '../lib/espn.mjs';
import { lineCheck } from '../lib/chat-tools.mjs';
import { bh, holm, dosColas, zPorGrupo } from '../lib/pruebas.mjs';

const juego = (o = {}) => { const g = { id: '1', league: 'nba', period: 2, clock: 0, status: { state: 'in', name: 'X' }, home: { id: 'h', name: 'A', score: 56 }, away: { id: 'a', name: 'B', score: 56 }, players: [], ...o }; return { ...g, progress: progress('basketball', 'nba', g) }; };
const total = (line, prior) => evaluateSelection({ id: 's', gameId: '1', market: 'total', side: 'Over', line, label: `Más de ${line}`, status: 'en_juego', state: { q: 0 }, prior }, juego(), 0).alerts[0].text;
const conFetch = async (t, f) => { t.mock.method(globalThis, 'fetch', f); };

test('total seguido: la proyección es del partido, no de la línea que tomó la persona', () => {
  const de = (l) => [.../en ~(\d+): .* (\d+) %/.exec(total(l, { mean: 224.5, variance: null, kind: 'normal' }))].slice(1).map(Number);
  const [bajo, medio, alto] = [199.5, 224.5, 249.5].map(de);
  assert.equal(new Set([bajo[0], medio[0], alto[0]]).size, 1, 'una sola proyección'); assert.ok(bajo[1] >= 94 && alto[1] <= 6, `${bajo} ${alto}`);
  assert.match(total(224.5, null), /en ~\d+/, 'sin ese dato, la línea de la persona como antes');
});

test('empatados al acabar el cuarto período: falta la prórroga, no es «0 % de cumplir»', () => {
  const pl = { id: 'p', teamId: 'h', stats: { pts: 24, min: 38, pf: 2 } };
  const g = (home, away) => juego({ period: 4, home: { id: 'h', name: 'A', score: home }, away: { id: 'a', name: 'B', score: away }, players: [pl] });
  const s = { id: 's', gameId: '1', market: 'prop', stat: 'pts', athleteId: 'p', side: 'Over', line: 25.5, label: 'Más de 25.5 puntos', status: 'en_juego', state: {}, prior: { mean: 25, variance: 49, kind: 'normal' } };
  const texto = evaluateSelection(s, g(110, 110), 0).alerts[0].text;
  assert.match(texto, /van a prórroga/); assert.ok(Number(/(\d+) % de/.exec(texto)[1]) > 15, texto);
  assert.match(evaluateSelection(s, g(112, 110), 0).alerts[0].text, / 0 % de cumplir/);
});

test('parseOdds: «+150» es americana y no se lee como 150.00', () => { assert.equal(parseOdds('+150'), null); assert.equal(parseOdds('150'), 150); });

test('saidOf: lee «will miss», «re-evaluated» y cirugías, y respeta el «no longer»', () => {
  for (const t of ['Fox is expected to miss several weeks', 'Smith (calf) will be re-evaluated in one week', 'Newell underwent surgery Tuesday', 'Brooks remains week-to-week', "Beal (knee) will not be ready for the start of the season", "Black (ankle) won’t play", 'Hukporti has sustained a season-ending ruptured tendon']) assert.equal(saidOf(t), 'out', t);
  assert.equal(saidOf('Curry is no longer listed as questionable and will play Friday'), null);
  assert.equal(saidOf('McLaughlin (illness) has been downgraded to doubtful for Sunday'), 'doubtful');
  for (const t of ['Green (ankle) was cleared to return to practice Saturday.', 'Lovering will come off the bench in Tuesday’s tilt']) assert.equal(saidOf(t), null, t);
});

test('askGemini: sin temperature, piensa lo que cada modelo acepta y, con un 400, repite sin eso', async () => {
  const pedidos = [], ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"picks":[{"id":"a"}]}' }] } }] }));
  const r = await askGemini([], { key: 'k', fetch: async (url, o) => {
    const c = JSON.parse(o.body).generationConfig, m = /models\/(.+):/.exec(url)[1]; pedidos.push([m, c.thinkingConfig?.thinkingLevel ?? null, 'temperature' in c]);
    return m === AI_MODEL ? new Response('{}', { status: 503 }) : c.thinkingConfig ? new Response('{}', { status: 400 }) : ok();
  } });
  assert.equal(r.model, AI_FALLBACKS[0]);
  assert.deepEqual(pedidos, [[AI_MODEL, 'low', false], [AI_FALLBACKS[0], 'minimal', false], [AI_FALLBACKS[0], null, false]]);
});

test('403 y 429 son la fuente pidiendo calma: a la quinta seguida se para, y al vencer pasa una sola de prueba', async (t) => {
  let n = 0, estado = 403; await conFetch(t, async () => { n++; await new Promise((r) => { setTimeout(r, 5); }); return new Response('{}', { status: estado, headers: { 'retry-after': '120' } }); });
  const url = 'https://freno.prueba/x', pide = () => timedFetch(url, {}).then((r) => r.status, (e) => e.status);
  for (let i = 0; i < 8; i++) await pide();
  assert.equal(n, 5); assert.ok(sourceOpen('freno.prueba')); assert.ok(sources.get('freno.prueba').openUntil - Date.now() > 100_000, 'respeta Retry-After');
  sources.get('freno.prueba').openUntil = Date.now() - 1; estado = 200; n = 0;
  const r = await Promise.all(Array.from({ length: 8 }, pide));
  assert.equal(n, 1); assert.equal(r.filter((x) => x === 200).length, 1); assert.equal(await pide(), 200, 'ya abrió para todos');
});

test('un 200 de ESPN con un error adentro es fuente caída, no un día sin partidos', async (t) => {
  await conFetch(t, async () => new Response('{"code":2500,"message":"error"}'));
  await assert.rejects(getGames('nba', '20990101'), /sin los datos/);
});

test('lineCheck: la temporada es la actual, los empates con la línea se apartan y avisa si hay más de uno', async (t) => {
  const log = (s, vs) => ({ filters: [{ name: 'season', value: String(s) }], names: ['totalRebounds'], events: Object.fromEntries(vs.map((_, i) => [`${s}${i}`, { gameDate: `${s - 1}-12-${10 + i}T00:00Z`, team: { id: '1' }, opponent: { id: '2' } }])),
    seasonTypes: [{ displayName: 'Regular Season', categories: [{ type: 'event', events: vs.map((v, i) => ({ eventId: `${s}${i}`, stats: [String(v)] })) }] }] });
  const quien = (id, name) => ({ id, displayName: name, defaultLeagueSlug: 'nba', type: 'player', league: 'nba', sport: 'basketball' });
  await conFetch(t, async (u) => {
    const url = String(u);
    if (/gamelog\?season=2026/.test(url)) return new Response(JSON.stringify(log(2026, [15, 15, 15, 12])));
    if (/gamelog/.test(url)) return new Response(JSON.stringify(log(2027, [13, 12, 10, 9])));
    return new Response(JSON.stringify({ items: [quien('901', 'Uno Prueba'), quien('902', 'Dos Prueba')], results: [] }));
  });
  const r = await lineCheck({ league: 'nba', player: 'Prueba', stat: 'reb', line: 12, side: 'Over' });
  assert.deepEqual(r.season, { games: 3, hits: 1, pct: r.season.pct, pushes: 1 }); assert.deepEqual([r.seasonPrev.games, r.seasonPrev.hits], [3, 3]); assert.equal(r.others.length, 1);
});

test('pruebas a la vez: BH y Holm no gritan por mirar muchas cosas; el error se agrupa por partido', () => {
  assert.ok(Math.abs(dosColas(1.96) - 0.05) < 0.0005); assert.ok(Math.abs(dosColas(0) - 1) < 1e-6);
  assert.deepEqual(bh([0.001, 0.9, 0.03, 0.04], 0.1), [true, false, true, true]); assert.deepEqual(holm([0.001, 0.9, 0.03, 0.04]), [true, false, false, false]); assert.deepEqual(bh([]), []);
  const sueltos = Array.from({ length: 40 }, (_, i) => ({ g: i, d: i % 4 ? 0.5 : -0.5, v: 0.25 })), juntos = sueltos.map((f, i) => ({ ...f, g: Math.floor((i % 4 ? i : i + 1) / 8), d: 0.5 * (Math.floor(i / 8) % 4 ? 1 : -1) }));
  assert.ok(zPorGrupo(sueltos) > 2.5); assert.ok(zPorGrupo(juntos) < 2, 'los del mismo partido no cuentan como sueltos');
  // Veinte mercados bien calibrados: casi nunca debe sonar uno. Con el intervalo de antes sonaba el 85 % de los informes.
  let semilla = 7; const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
  let suenan = 0; for (let k = 0; k < 40; k++) { const picks = Array.from({ length: 2400 }, (_, i) => ({ id: `nba:${k}${i}:x`, sport: 'basketball', market: `m${i % 20}`, p: 0.6, status: azar() < 0.6 ? 'ganada' : 'perdida', gameStart: new Date(0).toISOString() })); suenan += shadowReport({ picks }, { now: 0 }).drift.some((d) => d.alert); }
  assert.ok(suenan <= 10, `${suenan} de 40`);
});

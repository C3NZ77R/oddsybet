// Señales en sombra (lib/shadow.mjs): fotos previas al partido, calificación, lectura de la IA e informe. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bajasDeNoticias, gradeNoticia, injuryRows, saidOf, gradeInjury, newsOf, contextOf, aiRows, runShadowTick, shadowReport, askGemini, descansan, AI_MODEL, AI_FALLBACKS, AI_LIMITS, REPORT } from '../lib/shadow.mjs';

const now = Date.parse('2026-12-26T23:00:00Z'), start = '2026-12-27T00:00:00.000Z';
const g = { id: 'g1', start, status: { state: 'pre' }, home: { id: '1', name: 'Hawks' }, away: { id: '2', name: 'Hornets' }, lastFive: { home: [{ result: 'W', score: '129-102' }], away: [] }, starters: null };
const inj = (id, teamId, status = 'Day-To-Day') => ({ teamId, athlete: { id, name: `J${id}` }, status, comment: 'dudoso', date: '2026-12-26T20:00Z', returnDate: '2026-12-29' });
const pick = (id, extra = {}) => ({ id, league: 'nba', sport: 'basketball', gameId: 'g1', gameStart: start, home: 'Hawks', away: 'Hornets', market: 'ml', label: 'Ganador', name: 'Local', side: 0, line: null, p: 0.64, ...extra });

test('lesiones: solo los dos equipos del partido, con la hora del reporte y la de la lectura; jugó o no jugó', () => {
  const rows = injuryRows([inj('7', '1'), inj('8', '9'), inj('7', '1', 'Out')], g, 'nba', now);
  assert.deepEqual(rows.map((r) => [r.id, r.status, r.returnDate, r.reportedAt, r.seenAt]), [['nba:g1:7', 'Out', '2026-12-29', '2026-12-26T20:00:00.000Z', '2026-12-26T23:00:00.000Z']]);
  assert.ok(!('pPlay' in rows[0])); // el upsert de la foto no borra lo que leyó la IA
  assert.deepEqual(gradeInjury(rows[0], [{ id: '7', stats: { min: 21 } }]), { result: 'jugo', minutes: 21 });
  assert.deepEqual(gradeInjury(rows[0], [{ id: '5', stats: { min: 21 } }]), { result: 'no_jugo', minutes: 0 });
});

test('saidOf: lee lo que dice el reporte aunque el estado diga otra cosa', () => {
  assert.equal(saidOf("Green (abdomen) is probable for Friday's game against the Nuggets."), 'probable');
  assert.equal(saidOf("Poeltl (oblique) is questionable for Saturday's game"), 'questionable');
  for (const t of ["Embiid (ankle) has been ruled out for Friday's game", 'Herro is out for Wednesday', "Shamet (calf) won't play Friday"]) assert.equal(saidOf(t), 'out');
  assert.equal(saidOf('Butler has been increasing his on-court workouts'), null);
  assert.equal(saidOf(null), null);
});

test('titulares: nada publicado o editado después de la lectura, ni viejo, ni videos', () => {
  const a = (headline, published, extra) => ({ headline, published, type: 'Story', ...extra });
  assert.deepEqual(newsOf({ articles: [a('ok', '2026-12-26T10:00Z'), a('futuro', '2026-12-27T01:00Z'), a('editado', '2026-12-26T10:00Z', { lastModified: '2026-12-27T03:00Z' }), a('viejo', '2026-12-01T10:00Z'), a('video', '2026-12-26T10:00Z', { type: 'Media' })] }, now).map((n) => n.text), ['ok.']);
});

test('contexto: la IA no recibe la p del modelo ni la cuota', () => {
  const c = contextOf(pick('a', { p: 0.6417, minOdds: 1.6363, betanoOdds: 1.7171 }), { detail: g, injuries: injuryRows([inj('7', '1')], g, 'nba', now) });
  assert.equal(c.sources, 2);
  assert.match(c.data.pick, /Gana Hawks/);
  assert.doesNotMatch(JSON.stringify(c.data), /0\.6417|1\.6363|1\.7171/);
});

test('aiRows: ignora ids inventados y deja en sin_info una p inválida o ausente', () => {
  const batch = ['a', 'b', 'c'].map((id) => ({ row: pick(id), sources: 3 }));
  const rows = aiRows({ picks: [{ id: 'a', p: 0.7, veredicto: 'a_favor', razon: 'x' }, { id: 'b', p: 7, veredicto: 'vetar', razon: 'y' }, { id: 'c', p: 0.4, veredicto: 'sin_info', razon: 'z' }, { id: 'zz', p: 0.5, veredicto: 'dudar' }] }, batch, { now });
  assert.deepEqual(rows.map((r) => [r.id, r.pAi, r.verdict]), [['a', 0.7, 'a_favor'], ['b', null, 'sin_info'], ['c', null, 'sin_info']]);
  assert.deepEqual(aiRows(null, batch, { now }), []);
});

const world = (over = {}) => {
  const saved = { injuries: [], ai: [], asked: [] };
  const old = { ...injuryRows([inj('7', '1')], { ...g, id: 'g0', start: '2026-12-26T00:00:00.000Z' }, 'nba', now - 86_400_000)[0] };
  const deps = {
    db: { upsertInjuries: async (r) => saved.injuries.push(...r), pendingInjuries: async () => [old], insertAiPicks: async (r) => saved.ai.push(...r), aiSeenSince: async () => [], featuredBetween: async () => [pick('nba:g1:ml')], ...over.db },
    games: async () => [g, { ...g, id: 'lejos', start: '2026-12-27T09:00:00.000Z' }], injuries: async () => [inj('7', '1')], detail: async () => g, news: async () => ({}), clock: () => now + 1000,
    box: async () => ({ state: 'post', players: [{ id: '7', stats: { min: 30 } }] }),
    ask: async (p) => { saved.asked.push(p); return { picks: [{ id: 'nba:g1:ml', p: 0.55, veredicto: 'dudar', razon: 'J7 en duda' }], jugadores: [{ id: '7', p_juega: 0.4, limite: true }] }; },
    ...over.deps,
  };
  return { deps, saved };
};

test('tick: congela, califica, lee cada pick una vez y guarda lo del jugador', async () => {
  const { deps, saved } = world();
  assert.deepEqual(await runShadowTick(deps, { now }), { injuries: { frozen: 1, settled: 1 }, ai: { read: 1, players: 1 } });
  assert.deepEqual(saved.injuries.map((r) => [r.id, r.result, r.pPlay, r.limited]), [['nba:g1:7', undefined, undefined, undefined], ['nba:g0:7', 'jugo', undefined, undefined], ['nba:g1:7', undefined, 0.4, true]]);
  assert.deepEqual([saved.ai[0].verdict, saved.ai[0].pAi, saved.ai[0].p], ['dudar', 0.55, 0.64]);
  const again = world({ db: { aiSeenSince: async () => [{ id: 'nba:g1:ml', seenAt: 'x' }] } });
  assert.deepEqual((await runShadowTick(again.deps, { now })).ai, { read: 0 });
  assert.equal(again.saved.asked.length, 0);
});

test('tick: sin tablas, sin clave, apagada, con el tope del día o con Gemini caído no rompe nada', async () => {
  assert.match((await runShadowTick(world({ db: { pendingInjuries: async () => { throw new Error('404'); } } }).deps, { now })).skipped, /sin las tablas/);
  assert.deepEqual(await runShadowTick({ db: null }), { skipped: 'sin base de datos' });
  const ai = async (over) => (await runShadowTick(world(over).deps, { now })).ai;
  assert.match((await ai({ deps: { ask: null } })).skipped, /clave/);
  assert.match((await ai({ deps: { enabled: async () => false } })).skipped, /apagada/);
  assert.match((await ai({ db: { aiSeenSince: async () => Array.from({ length: AI_LIMITS.callsPerDay }, (_, i) => ({ id: `${i}`, seenAt: `${i}` })) } })).skipped, /tope/);
  assert.deepEqual(await ai({ deps: { ask: async () => { throw new Error('Gemini 429'); } } }), { error: 'Gemini 429' });
  await assert.rejects(askGemini([], { key: 'k', fetch: async () => new Response('{}', { status: 429 }) }), /429/);
});

// Un Gemini de mentira: cada modelo responde lo que diga su entrada de by.
const gemini = (by, seen = []) => async (url, { signal }) => {
  const model = /models\/([^:]+):/.exec(url)[1], r = by[model];
  seen.push(model);
  if (r === 'cuelga') return new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
  return typeof r === 'number' ? new Response('{}', { status: r }) : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: r }] } }] }));
};
const good = JSON.stringify({ picks: [{ id: 'nba:g1:ml', p: 0.55, veredicto: 'dudar', razon: 'x' }] }), [second, third] = AI_FALLBACKS;

test('askGemini: con un error, un corte por tiempo o una respuesta inservible pasa al siguiente modelo y dice cuál leyó', async () => {
  const keep = setInterval(() => {}, 1000); // AbortSignal.timeout no mantiene vivo el proceso
  try {
    for (const bad of [503, 429, 404, 'cuelga', 'no es json', '{"picks":[]}']) {
      const seen = [], r = await askGemini([], { key: 'k', tryMs: 20, fetch: gemini({ [AI_MODEL]: bad, [second]: good }, seen) });
      assert.deepEqual([r.model, r.picks.length, seen], [second, 1, [AI_MODEL, second]], String(bad));
    }
    const seen = [];
    assert.equal((await askGemini([], { key: 'k', fetch: gemini({ [AI_MODEL]: good }, seen) })).model, AI_MODEL);
    assert.deepEqual(seen, [AI_MODEL]); // si el principal responde, no gasta cuota de los demás
    await assert.rejects(askGemini([], { key: 'k', tryMs: 20, fetch: gemini({ [AI_MODEL]: 503, [second]: 'cuelga', [third]: 429 }) }), /503.*tardó demasiado.*429/);
  } finally { clearInterval(keep); }
});

test('askGemini: sin tiempo no llama a nadie', async () => {
  const seen = [];
  await assert.rejects(askGemini([], { key: 'k', deadline: Date.now() + 100, fetch: gemini({ [AI_MODEL]: good }, seen) }), /sin tiempo/);
  assert.deepEqual(seen, []);
});

test('tick: guarda el modelo que leyó, pasa el plazo y no manda más picks de los que caben en una llamada', async () => {
  const many = Array.from({ length: AI_LIMITS.perCall + 2 }, (_, i) => pick(`nba:g1:ml${i || ''}`));
  let got;
  const { deps, saved } = world({ db: { featuredBetween: async () => many }, deps: { ask: async (p, o) => { got = { n: p.length, ...o }; return { ...JSON.parse(good), model: second }; } } });
  assert.equal((await runShadowTick(deps, { now })).ai.model, second);
  assert.equal(got.n, AI_LIMITS.perCall);
  assert.ok(got.deadline > now && got.deadline < now + 55_000);
  assert.equal(saved.ai[0].model, second);
  const plain = world();
  await runShadowTick(plain.deps, { now });
  assert.equal(plain.saved.ai[0].model, AI_MODEL);
});

test('tick: si el partido empezó mientras la IA respondía, la lectura no se guarda', async () => {
  const { deps, saved } = world({ deps: { clock: () => Date.parse(start) + 1 } });
  assert.equal((await runShadowTick(deps, { now })).ai.read, 0);
  assert.equal(saved.ai.length, 0);
  assert.ok(saved.injuries.every((r) => r.pPlay === undefined));
});

// Titulares de mentira con las formas que se ven en ESPN; la frase tiene que estar tal cual.
const loteFutbol = () => [{ row: { id: 'epl:9:1x2', league: 'epl', gameId: '9', sport: 'soccer', gameStart: '2026-12-26T21:00:00.000Z' }, equipos: { home: '382', away: '368' }, data: {
  local: { titularesDePrensa: [{ at: '2026-12-25T10:00:00Z', text: 'City boss confirms blow. Rodri will miss the trip to Everton with a hamstring injury, while John Stones returned to training.' }] },
  visitante: { titularesDePrensa: [{ at: '2026-12-25T11:00:00Z', text: 'Everton’s Jarrad Branthwaite ruled out until February.' }] } } }];
test('bajasDeNoticias: solo entra la que trae la frase exacta, con el jugador adentro y del equipo correcto', () => {
  const b = (jugador, frase, equipo = 'local', id = 'epl:9:1x2') => ({ id, equipo, jugador, frase }), lee = (...bajas) => bajasDeNoticias({ bajas }, loteFutbol(), now).map((x) => x.player);
  assert.deepEqual(lee(b('Rodri', 'Rodri will miss the trip to Everton'), b('Jarrad Branthwaite', "Everton's Jarrad Branthwaite ruled out", 'visitante')), ['Rodri', 'Jarrad Branthwaite']);
  assert.deepEqual(lee(b('Rodri', 'Rodri will miss the trip to  Everton'), b('Rodri', 'Rodri will miss the trip')), ['Rodri']); // espacios de más y repetida
  for (const [que, x] of Object.entries({ inventada: b('Haaland', 'Haaland is out with a knock'), traducida: b('Rodri', 'Rodri se pierde el viaje a Everton'), 'otro equipo': b('Rodri', 'Rodri will miss the trip', 'visitante'), 'otro jugador': b('Phil Foden', 'Rodri will miss the trip'),
    'el que vuelve': b('John Stones', 'John Stones returned to training'), 'sin partido': b('Rodri', 'Rodri will miss the trip', 'local', 'otro'), corta: b('Rodri', 'Rodri') })) assert.deepEqual(lee(x), [], que);
  assert.deepEqual(bajasDeNoticias({}, loteFutbol(), now), []);
  const [r] = bajasDeNoticias({ bajas: [b('Rodri', 'Rodri will miss the trip')] }, loteFutbol(), now); assert.deepEqual([r.id, r.status, r.said, r.teamId, r.detail], ['epl:9:n:rodri', 'Noticia', 'out', '382', 'Rodri will miss the trip']);
});

test('gradeNoticia: contra la alineación oficial; sin los once de los dos, espera', async () => {
  const once = (...xs) => [...xs, ...Array.from({ length: 11 - xs.length }, (_, i) => 'Otro ' + 'abcdefghijk'[i])].map((name) => ({ name })), fila = (n) => ({ id: 'epl:9:n:' + n, league: 'epl', gameId: '9', gameStart: '2026-12-25T21:00:00.000Z', status: 'Noticia', athleteId: 'n:' + n });
  const s = { home: once('Rodri', 'Heung-Min Son'), away: once('Jordan Pickford') };
  assert.deepEqual(['rodri', 'heung-min-son', 'jarrad-branthwaite', 'emma-pickford'].map((n) => gradeNoticia(fila(n), s).result), ['jugo', 'jugo', 'no_jugo', 'no_jugo']);
  assert.equal(gradeNoticia(fila('rodri'), { home: [], away: once() }), null); assert.equal(gradeNoticia(fila('rodri'), null), null);
  const guardadas = [], { deps } = world({ db: { pendingInjuries: async () => [fila('rodri'), fila('jarrad-branthwaite')], upsertInjuries: async (r) => guardadas.push(...r) }, deps: { games: async () => [], detail: async () => ({ starters: s }), box: async () => { throw new Error('no se pide'); } } });
  await runShadowTick(deps, { now }); assert.deepEqual(guardadas.filter((x) => x.status === 'Noticia').map((x) => x.result), ['jugo', 'no_jugo']);
});

test('informe: ausencias por estado, IA contra modelo, veredictos y deriva', () => {
  const n = 200, ids = Array.from({ length: n }, (_, i) => `p${i}`), won = (i) => i % 2 === 0;
  const picks = ids.map((id, i) => ({ id, sport: 'basketball', market: 'ml', p: 0.7, status: won(i) ? 'ganada' : 'perdida', gameStart: new Date(now - 3_600_000).toISOString() }));
  const ai = ids.map((id, i) => ({ id, p: 0.7, pAi: i % 4 === 3 ? null : won(i) ? 0.6 : 0.4, verdict: i % 4 === 3 ? 'sin_info' : won(i) ? 'a_favor' : 'dudar' }));
  const injuries = Array.from({ length: 80 }, (_, i) => ({ status: 'Day-To-Day', result: i % 4 ? 'no_jugo' : 'jugo', pPlay: 0.25 }));
  const r = shadowReport({ injuries, ai, picks }, { now });
  assert.deepEqual([r.status[0].missed, r.status[0].ready, r.players.n], [0.75, true, 80]);
  assert.deepEqual([r.forecast.n, r.forecast.better], [150, true]);
  assert.deepEqual(r.verdicts.map((v) => [v.verdict, v.n, v.hit]), [['a_favor', 100, 1], ['dudar', 50, 0], ['sin_info', 50, 0]]);
  assert.deepEqual([r.drift[0].alert, r.drift[0].hit], [true, 0.5]); // decía 70 % y cumplió 50 %
  const split = shadowReport({ ai: ai.map((r, i) => ({ ...r, model: i < 40 ? 'b' : 'a' })), picks }, { now }).byModel;
  assert.deepEqual(split.map((m) => [m.model, m.n, m.better]), [['a', 120, true], ['b', 30, false]]); // cada modelo necesita sus 100 picks
  const few = shadowReport({ ai: ai.slice(0, 20), picks }, { now });
  assert.ok(few.forecast.n < REPORT.minN && !few.forecast.better); // con pocos picks nunca es candidata
  assert.deepEqual(shadowReport({}, { now }).status, []);
});

test('ai_call: cada intento queda anotado, también el que falla, con la espera que pide Google', async () => {
  const filas = [], anota = (c) => filas.push(c);
  const g429 = new Response(JSON.stringify({ error: { details: [{ '@type': 'QuotaFailure' }, { retryDelay: '34.2s' }] } }), { status: 429 });
  const fetch = async (url, o) => (url.includes(AI_MODEL) ? g429 : gemini({ [second]: 503, [third]: good })(url, o));
  assert.equal((await askGemini([], { key: 'k', fetch, anota })).model, third);
  assert.deepEqual(filas.map((c) => [c.model, c.status, c.waitS]), [[AI_MODEL, '429', 35], [second, '503', null], [third, 'ok', null]]);
  const seen = [];
  await askGemini([], { key: 'k', saltar: new Set([AI_MODEL]), fetch: gemini({ [second]: good }, seen) });
  assert.deepEqual(seen, [second]); // el que descansa no gasta cupo
});

test('ai_call: un modelo con 429 descansa su plazo, el doble cada vez que repite, y una buena lo despierta', () => {
  const c = (min, status, waitS = null, model = 'a') => ({ model, status, waitS, at: new Date(now - min * 60_000).toISOString() });
  const d = (...cs) => [...descansan(cs, now)];
  assert.deepEqual(d(c(4, '429')), ['a']);
  assert.deepEqual(d(c(6, '429')), []);
  assert.deepEqual(d(c(6, '429', 600)), ['a']);
  assert.deepEqual(d(c(9, '429'), c(20, '429')), ['a']);
  assert.deepEqual(d(c(1, 'ok'), c(2, '429'), c(3, '429')), []);
  assert.deepEqual(d(c(1, '503'), c(1, '429', null, 'b')), ['b']);
});

test('ai_call: el tope del día cuenta intentos; sin la tabla cuenta lecturas y no guarda nada', async () => {
  const llenas = Array.from({ length: AI_LIMITS.callsPerDay }, () => ({ model: AI_MODEL, status: '503', at: new Date(now).toISOString() }));
  assert.match((await runShadowTick(world({ db: { aiCallsSince: async () => llenas } }).deps, { now })).ai.skipped, /tope/);
  const filas = [], db = { aiCallsSince: async () => llenas.slice(1), insertAiCalls: async (r) => filas.push(...r) };
  const falla = async (p, { anota }) => { anota({ model: AI_MODEL, status: '503' }); throw new Error('Gemini 503'); };
  assert.deepEqual((await runShadowTick(world({ db, deps: { ask: falla } }).deps, { now })).ai, { error: 'Gemini 503' });
  assert.equal(filas.length, 1);
  const sin = world({ db: { aiCallsSince: async () => { throw new Error('404'); }, insertAiCalls: async () => assert.fail('no hay tabla') } });
  assert.deepEqual((await runShadowTick(sin.deps, { now })).ai, { read: 1, players: 1 });
});

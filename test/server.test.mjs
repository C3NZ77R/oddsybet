// Rutas del servidor sin red (fetch simulado con fixtures): The Odds API ya no existe y los parámetros se validan antes de llamar a ESPN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handler, readBody } from '../server.mjs';
import { Readable } from 'node:stream';
import { getSeasonResults } from '../lib/espn.mjs';
import { ratingsFromResults, expected } from '../lib/ratings.mjs';
import { marketsFor } from '../lib/markets.mjs';

// Sin la base real: en el build de Vercel están sus variables y un test anterior dejaba 5 min en memoria las lecturas de
// Betano reales, así que el de la base caída nunca veía la caída. Cada test que quiere base la pone y la quita.
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const fixture = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));

async function call(path) {
  let status, body, headers;
  const res = { writeHead(s, h) { status = s; headers = h; return this; }, end(b) { body = JSON.parse(b); } };
  await handler({ url: path, method: 'GET' }, res);
  return { status, body, headers };
}

test('server: /api/odds y /api/sports ya no existen', async () => {
  assert.equal((await call('/api/odds?sport=basketball_nba')).status, 404);
  assert.equal((await call('/api/sports')).status, 404);
});

test('server: /api/markets valida liga y partido', async () => {
  assert.equal((await call('/api/markets?league=xx')).status, 400);
  assert.equal((await call('/api/markets?league=nba&game=abc')).status, 400);
  assert.equal((await call('/api/markets?league=challenger&game=lsabc')).status, 400); // ls + dígitos: Challenger
});

// NBA: summary del partido (event=2 en sede neutral), lista de dos equipos y un calendario por equipo, sin red.
async function withNba(fn) {
  const real = globalThis.fetch;
  const summary = fixture('summary-nba-post.json');
  const neutral = structuredClone(summary);
  neutral.header.competitions[0].neutralSite = true;
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const body = u.pathname.endsWith('/summary') ? (u.searchParams.get('event') === '2' ? neutral : summary)
      : u.pathname.endsWith('/scoreboard') ? fixture('scoreboard-nba.json')
      : /\/teams\/\d+\/schedule$/.test(u.pathname) ? fixture('schedule-nba.json')
        : u.pathname.endsWith('/basketball/nba/teams') ? { sports: [{ leagues: [{ teams: [{ team: { id: '8' } }, { team: { id: '5' } }] }] }] } : null;
    return body ? new Response(JSON.stringify(body)) : new Response('{}', { status: 404 });
  };
  try { await fn(); } finally { globalThis.fetch = real; }
}

test('server: /api/markets?league=nba&game= trae los mercados Oddsy del partido con caché de CDN', () => withNba(async () => {
  const { status, body, headers } = await call('/api/markets?league=nba&game=1');
  assert.equal(status, 200);
  assert.equal(body.source, 'oddsy');
  assert.equal(body.data.gameId, '401871339');
  assert.ok(body.data.markets.length > 0);
  assert.match(headers['cache-control'], /s-maxage=1800/);
}));

test('server: con la base caída los mercados salen igual pero solo 60 s en la CDN (no 30 min sin Betano)', () => withNba(async () => {
  Object.assign(process.env, { SUPABASE_URL: 'https://base-caida.test', SUPABASE_SERVICE_ROLE_KEY: 'x' }); // el fetch de prueba le da 404
  const err = console.error;
  console.error = () => {};
  try {
    const { status, body, headers } = await call('/api/markets?league=nba&game=1');
    assert.equal(status, 200);
    assert.ok(body.data.markets.length > 0);
    assert.match(headers['cache-control'], /s-maxage=60,/);
  } finally {
    console.error = err;
    delete process.env.SUPABASE_URL, delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
}));

test('server: un partido en sede neutral se cotiza sin ventaja local', () => withNba(async () => {
  const ml = async (game) => (await call(`/api/markets?league=nba&game=${game}`)).body.data.markets.find((m) => m.key === 'ml').selections[0].p;
  // Partido terminado: el servidor corta los ratings como cutOf (día UTC de 6 h antes del inicio); con vida media el corte pesa.
  const cut = Math.floor((Date.parse(fixture('summary-nba-post.json').header.competitions[0].date) - 6 * 3_600_000) / 86_400_000) * 86_400_000;
  const ratings = ratingsFromResults(await getSeasonResults('nba'), { sport: 'basketball', asOf: cut });
  const want = (neutral) => marketsFor('basketball', expected('basketball', ratings, '8', '5', { neutral, league: 'nba' })).find((m) => m.key === 'ml').selections[0].p;
  assert.equal(await ml(2), want(true));
  assert.equal(await ml(1), want(false));
  assert.notEqual(want(true), want(false));
}));

// Un solo summary de ESPN (cualquier /summary devuelve `body`); otras rutas fallan fuerte. Cada test usa su propio id: fetchJson cachea por URL.
async function withSummary(body, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (!new URL(url).pathname.endsWith('/summary')) throw new Error(`fetch inesperado: ${url}`);
    return new Response(JSON.stringify(body));
  };
  try { await fn(); } finally { globalThis.fetch = real; }
}

test('server: /api/plays trae el partido y sus jugadas con 10 s de CDN', () => withSummary(fixture('plays-epl.json'), async () => {
  const { status, body, headers } = await call('/api/plays?league=epl&id=401878762');
  assert.equal(status, 200);
  assert.equal(body.source, 'espn');
  assert.equal(body.data.plays.length, 115);
  assert.equal(body.data.game.home.abbr, 'NEW');
  assert.equal(body.data.game.players, undefined);
  assert.match(headers['cache-control'], /s-maxage=10/);
}));

test('server: /api/plays valida liga e id, y rechaza tenis', async () => {
  assert.equal((await call('/api/plays?league=epl')).status, 400);
  assert.equal((await call('/api/plays?league=epl&id=abc')).status, 400);
  assert.equal((await call('/api/plays?league=atp&id=1')).status, 400);
});

test('server: /api/plays da 404 si ESPN no conoce el partido', () => withSummary({}, async () => {
  assert.equal((await call('/api/plays?league=epl&id=1')).status, 404);
}));

test('server: /api/accuracy sirve el backtest', async () => {
  const { status, body } = await call('/api/accuracy');
  assert.equal(status, 200);
  assert.equal(body.source, 'oddsy');
  assert.ok(body.data.nba.brier < body.data.nba.baseline.brier);
});

// Tenis: ESPN se reemplaza por los fixtures (rankings y un mes de scoreboard); el snapshot de data/ se lee del disco.
async function withAtp(fn) {
  const real = globalThis.fetch;
  const bodies = { rankings: fixture('atp-rankings.json'), scoreboard: fixture('atp-month.json') };
  globalThis.fetch = async (url) => {
    const body = /\/tennis\/atp\/rankings/.test(url) ? bodies.rankings : /\/tennis\/atp\/scoreboard/.test(url) ? bodies.scoreboard : null;
    if (!body) throw new Error(`fetch inesperado: ${url}`);
    return new Response(JSON.stringify(body), { status: 200 });
  };
  try { await fn(); } finally { globalThis.fetch = real; }
}

test('server: /api/tennis/rankings trae el top con Elo', () => withAtp(async () => {
  const { status, body } = await call('/api/tennis/rankings');
  assert.equal(status, 200);
  assert.ok(body.data.length > 0 && body.data.length <= 150);
  assert.equal(body.data[0].rank, 1);
  const zverev = body.data.find((r) => r.player.id === '2375');
  assert.ok(Number.isFinite(zverev.elo));
}));

test('server: /api/tennis/player valida el id y trae rank, puntos, Elo y partidos', () => withAtp(async () => {
  assert.equal((await call('/api/tennis/player?id=abc')).status, 400);
  assert.equal((await call('/api/tennis/player')).status, 400);
  assert.equal((await call('/api/tennis/player?id=999999999')).status, 404);
  const { status, body } = await call('/api/tennis/player?id=2375');
  assert.equal(status, 200);
  assert.equal(body.data.player.name, 'Alexander Zverev');
  assert.equal(body.data.rank, 2);
  assert.ok(body.data.points > 0);
  assert.ok(Number.isFinite(body.data.elo.all) && Number.isFinite(body.data.elo.hard));
  assert.ok(body.data.matches.length >= 5);
}));

test('server: /api/games?league=atp mapea Match a Game (home = a, bandera, rank)', () => withAtp(async () => {
  const { status, body } = await call('/api/games?league=atp&date=20260913');
  assert.equal(status, 200);
  const final = body.data.find((g) => g.id === '182677');
  assert.equal(final.home.name, 'Alexander Zverev');
  assert.equal(final.away.name, 'Ben Shelton');
  assert.match(final.home.logo, /^https:\/\/a\.espncdn\.com\//);
  assert.equal(final.home.record, '#2');
  assert.deepEqual([final.home.score, final.away.score], [3, 1]);
  assert.equal(final.status.detail, '6-3 7-6(2) 5-7 6-2');
}));

test('server: /api/markets?league=atp con Elo, Markov y nombres de jugador', () => withAtp(async () => {
  const { status, body } = await call('/api/markets?league=atp&game=182677&date=20260913');
  assert.equal(status, 200);
  assert.equal(body.source, 'oddsy');
  assert.equal(body.data.game.home.name, 'Alexander Zverev');
  const ml = body.data.markets.find((m) => m.key === 'ml');
  assert.deepEqual(ml.selections.map((s) => s.name), ['A. Zverev', 'B. Shelton']);
  assert.ok(Math.abs(ml.selections[0].p + ml.selections[1].p - 1) < 1e-9);
  assert.ok(!body.data.markets.some((m) => m.key === 'ou_sets' || m.key === 'ou_set1')); // Betano no los ofrece
  assert.ok(body.data.markets.some((m) => m.label === 'A. Zverev gana al menos un set'));
  assert.equal((await call('/api/markets?league=atp&game=999999')).status, 404);
  const day = await call('/api/markets?league=atp&date=20260913');
  assert.ok(day.body.data.some((x) => x.gameId === '182677'));
}));

test('server: tenis no tiene props ni rutas de equipo', () => withAtp(async () => {
  const props = await call('/api/props?league=atp');
  assert.equal(props.status, 200);
  assert.deepEqual(props.body.data, []);
  assert.equal((await call('/api/game?league=atp&id=1')).status, 400);
  assert.equal((await call('/api/injuries?league=atp')).status, 400);
}));

test('server: /api/gamelogs junta varios jugadores y deja en null el que falla', async () => {
  assert.equal((await call('/api/gamelogs?league=nba&ids=1,abc')).status, 400);
  assert.equal((await call(`/api/gamelogs?league=nba&ids=${Array.from({ length: 41 }, (_, i) => i + 1).join(',')}`)).status, 400);
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    if (u.pathname.includes('/athletes/999')) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(u.pathname.endsWith('/gamelog') ? fixture('gamelog-nba.json') : fixture('athlete-nba.json')));
  };
  try {
    const { status, body } = await call('/api/gamelogs?league=nba&ids=3112335,999,3112335');
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body.data).sort(), ['3112335', '999']);
    assert.ok(body.data['3112335'].games.length > 0);
    assert.equal(body.data['999'], null);
  } finally { globalThis.fetch = real; }
});

test('server: /api/games y /api/game duran 15 s en la CDN, como la caché en memoria del marcador', () => withNba(async () => {
  for (const path of ['/api/games?league=nba&date=20261020', '/api/game?league=nba&id=1']) {
    const { status, headers } = await call(path);
    assert.equal(status, 200, path);
    assert.match(headers['cache-control'], /s-maxage=15,/, path);
  }
}));

test('server: un error de ESPN (5xx) queda en el log con la ruta y el mensaje', async () => {
  const [realFetch, realError] = [globalThis.fetch, console.error];
  const logged = [];
  globalThis.fetch = async () => new Response('{}', { status: 500 });
  console.error = (...args) => logged.push(args.join(' '));
  try {
    assert.equal((await call('/api/injuries?league=nba')).status, 502);
    assert.match(logged.join('\n'), /\/api\/injuries.*ESPN respondió 500/);
  } finally { [globalThis.fetch, console.error] = [realFetch, realError]; }
});

test('server: date debe ser una fecha real y q se recorta antes de validarse', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('sin red'); };
  try {
    for (const path of ['/api/games?league=nba&date=20261399', '/api/picks?league=nba&date=20260230', '/api/markets?league=nba&date=18991231']) {
      assert.equal((await call(path)).body.error, 'Parámetro inválido: date', path);
    }
    assert.notEqual((await call('/api/games?league=nba&date=20240229')).body.error, 'Parámetro inválido: date');
    assert.equal((await call('/api/search?league=nba&q=%20%20')).body.error, 'Falta el parámetro q');
    assert.equal((await call('/api/search?league=nba&q=a%20')).body.error, 'Parámetro inválido: q');
  } finally { globalThis.fetch = real; }
});

test('server: /api/gamelogs no tiene más de 4 pedidos a ESPN en vuelo', async () => {
  const real = globalThis.fetch;
  let now = 0, max = 0;
  globalThis.fetch = async (url) => {
    max = Math.max(max, ++now);
    await new Promise((r) => setTimeout(r, 5));
    now--;
    return new Response(JSON.stringify(new URL(url).pathname.endsWith('/gamelog') ? fixture('gamelog-nba.json') : fixture('athlete-nba.json')));
  };
  try {
    assert.equal((await call('/api/gamelogs?league=nba&ids=11,12,13,14,15,16')).status, 200);
    assert.ok(max <= 4, `${max} en vuelo`);
  } finally { globalThis.fetch = real; }
});

// ---------- seguimiento de apuestas ----------
async function send(method, path) {
  let status, body, headers;
  const res = { writeHead(s, h) { status = s; headers = h; return this; }, end(b) { body = b ? JSON.parse(b) : null; } };
  await handler({ url: path, method, headers: { 'content-type': 'application/json' } }, res);
  return { status, body, headers };
}

// Vercel corre este test en el build con las variables de producción puestas: hay que quitarlas para probar "sin configurar".
const TRACK_ENV = ['GEMINI_API_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'TRACK_TICK_SECRET'];
test('server: /api/track sin configurar → 503 no-store; el resto de /api sigue solo con GET', async () => {
  const saved = Object.fromEntries(TRACK_ENV.map((k) => [k, process.env[k]]));
  for (const k of TRACK_ENV) delete process.env[k];
  try { await checkUnconfigured(); } finally { for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v; }
});

async function checkUnconfigured() {
  // Registro de picks sin configurar: 405 sin POST, 503 con POST, y el registro sale vacío (la vista no lo muestra).
  assert.equal((await send('GET', '/api/picklog/tick')).status, 405);
  const tick = await send('POST', '/api/picklog/tick');
  assert.equal(tick.status, 503);
  assert.equal(tick.headers['cache-control'], 'no-store');
  assert.equal((await send('POST', '/api/picklog/telegram')).status, 503); // el canal va detrás del secreto del registro
  const rec = await call('/api/record?league=nba');
  assert.equal(rec.status, 200);
  assert.deepEqual(rec.body, { source: 'oddsy', data: null });
  assert.equal((await call('/api/record?league=xx')).status, 400);
  const r = await send('POST', '/api/track/read');
  assert.equal(r.status, 503);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.body.error, 'El seguimiento de apuestas no está configurado');
  assert.equal((await send('POST', '/api/markets?league=nba')).status, 405);
}

test('server: readBody acepta JSON hasta 3 MB y usa el cuerpo que ya parseó Vercel', async () => {
  const stream = (chunks, type = 'application/json') => Object.assign(Readable.from(chunks), { method: 'POST', headers: { 'content-type': type } });
  assert.deepEqual(await readBody(stream([Buffer.from('{"text":'), Buffer.from('"hola"}')])), { text: 'hola' });
  await assert.rejects(readBody(stream([Buffer.alloc(2e6), Buffer.alloc(2e6)])), (e) => e.status === 413);
  await assert.rejects(readBody(stream(['x'], 'text/plain')), (e) => e.status === 415);
  await assert.rejects(readBody(stream(['{no'])), (e) => e.status === 400);
  assert.deepEqual(await readBody({ method: 'POST', body: { image: 'QUJD' } }), { image: 'QUJD' });
  assert.equal(await readBody({ method: 'GET' }), null);
});

test('Vercel: la raíz y cada carpeta anidada de api/ reexportan app, el handler con candado (el catch-all de la raíz no las atrapa)', async () => {
  const { app } = await import('../server.mjs');
  assert.equal((await import('../api/[...path].mjs')).default, app);
  for (const dir of ['tennis', 'track', 'picklog', 'betano', 'auth', 'v2', 'live']) {
    const mod = await import(`../api/${dir}/[...path].mjs`);
    assert.equal(mod.default, app, dir);
  }
});

test('server: el parámetro ...path que agrega Vercel no llega a las rutas ni a la clave de la caché', async () => {
  assert.equal((await call('/api/app/calibracion?...path=calibracion')).status, 200);
  assert.equal((await call('/api/app/calibracion?basura=1')).status, 400);
});

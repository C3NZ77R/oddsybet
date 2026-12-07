// El chat con sus dependencias conectadas (lib/chat-service.mjs) y la ruta /api/chat. Todo inyectado: sin red ni base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatService } from '../lib/chat-service.mjs';
import { handler } from '../server.mjs';
import { dayOf } from '../lib/picklog.mjs';

const HOST = 'oddsybet.vercel.app';
const today = dayOf(Date.now()).replaceAll('-', '');
const soon = new Date(Date.now() + 3_600_000).toISOString(), yesterday = new Date(Date.now() - 20 * 3_600_000).toISOString();
const ROWS = [{ league: 'nba', sport: 'basketball', market: 'ml', label: 'Ganador', name: 'Local', line: null, p: 0.7, featured: true, status: 'ganada', score: '110-99', home: 'Boston Celtics', away: 'Detroit Pistons', gameStart: yesterday }];
const GAME = { id: '401', start: soon, status: { state: 'pre' }, home: { name: 'Los Angeles Lakers', abbr: 'LAL' }, away: { name: 'Denver Nuggets', abbr: 'DEN' } };
const PICK = { market: 'ml', label: 'Ganador', name: 'Local', line: null, p: 0.66, fair: 1.52, minOdds: 1.6, featured: true };
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const gemini = (text) => ok({ candidates: [{ content: { parts: [{ text }] } }] });

// Hace de CDN propio y de Gemini; cdnDigest es lo que responde GET /api/chat por el CDN (null = caído).
function fakeNet({ cdnDigest = null } = {}) {
  const urls = [], bodies = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    urls.push(`${u.host}${u.pathname}${u.search}`);
    if (u.host !== HOST) { bodies.push(JSON.parse(init.body)); return gemini('Listo.'); }
    if (u.pathname === '/api/chat') return cdnDigest ? ok({ source: 'oddsy', data: cdnDigest }) : { ok: false, status: 502 };
    const nba = u.searchParams.get('league') === 'nba';
    if (u.pathname === '/api/picks') return ok({ data: nba ? [{ gameId: '401', picks: [PICK] }] : [] });
    if (u.pathname === '/api/games') return ok({ data: nba ? [GAME] : [] });
    return { ok: false, status: 404 };
  };
  return { fetch, urls, bodies };
}
const hi = { messages: [{ role: 'user', text: 'hola' }], page: '' };

test('en producción el resumen sale del registro y de los destacados del API propio por el CDN', async () => {
  const net = fakeNet();
  const svc = createChatService({ key: 'K', host: HOST, rows: async () => ROWS, learned: async () => null, fetch: net.fetch });
  const d = await svc.digest();
  assert.match(d.text, /REGISTRO REAL/);
  assert.match(d.text, /✓ Boston Celtics vs Detroit Pistons · Gana Boston Celtics \(70 %\) · 110-99/);
  assert.match(d.text, /- NBA · Los Angeles Lakers vs Denver Nuggets · (hoy|mañana) [\d:]+ [ap]\. m\. · Gana Los Angeles Lakers · 66 % · mínima 1\.60/);
  assert.deepEqual(d.suggest, ['¿Qué opinas de Los Angeles Lakers vs Denver Nuggets?']);
  assert.ok(net.urls.includes(`${HOST}/api/picks?league=nba&date=${today}`) && net.urls.includes(`${HOST}/api/games?league=nba&date=${today}`));
  assert.ok(!net.urls.includes(`${HOST}/api/chat`)); // GET /api/chat no se llama a sí mismo
  const n = net.urls.length;
  await svc.digest();
  assert.equal(net.urls.length, n); // guardado: no vuelve a consultar
});

test('al responder, el chat prefiere el resumen ya armado en el CDN y lo mete en el contexto de Gemini', async () => {
  const net = fakeNet({ cdnDigest: { at: new Date().toISOString(), text: 'RESUMEN DE ODDSY (del CDN)', suggest: ['¿Qué hay hoy?'] } });
  let asked = 0;
  const svc = createChatService({ key: 'K', host: HOST, rows: async () => (asked++, ROWS), learned: async () => null, fetch: net.fetch, options: { health: new Map() } });
  const r = await svc.reply(hi);
  assert.equal(r.reply, 'Listo.');
  assert.deepEqual(r.suggest, ['¿Qué hay hoy?']);
  assert.match(net.bodies[0].systemInstruction.parts[0].text, /RESUMEN DE ODDSY \(del CDN\)/);
  assert.equal(asked, 0); // la base no se consulta en cada instancia
});

test('si el CDN no trae el resumen, el chat lo arma él mismo', async () => {
  const net = fakeNet();
  const svc = createChatService({ key: 'K', host: HOST, rows: async () => ROWS, learned: async () => null, fetch: net.fetch, options: { health: new Map() } });
  await svc.reply(hi);
  assert.match(net.bodies[0].systemInstruction.parts[0].text, /REGISTRO REAL/);
});

test('en local, sin base ni CDN, responde igual y no sale a pedir destacados (ESPN bloquea las ráfagas)', async () => {
  const net = fakeNet();
  const svc = createChatService({ key: 'K', fetch: net.fetch, direct: () => ({}), options: { health: new Map() } });
  assert.equal((await svc.digest()).text, '');
  assert.equal((await svc.reply(hi)).reply, 'Listo.');
  assert.match(net.bodies[0].systemInstruction.parts[0].text, /RESUMEN: no disponible/);
  assert.equal(net.urls.length, 1); // solo Gemini
});

test('/api/chat solo acepta GET (resumen) y POST (mensaje)', async () => {
  let status, body;
  const res = { writeHead(s) { status = s; return this; }, end(b) { body = JSON.parse(b); } };
  await handler({ url: '/api/chat', method: 'DELETE', headers: {}, socket: {} }, res);
  assert.equal(status, 405);
  assert.match(body.error, /no permitido/i);
});

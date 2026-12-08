// Canal de Telegram (lib/telegram.mjs): base, búsqueda, cotización y envío falsos. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messageOf, alertOf, sendTelegram, runTelegram, telegramFromEnv } from '../lib/telegram.mjs';

const NOW = Date.parse('2026-12-08T10:00:00-05:00');
const row = (i, extra = {}) => ({ league: 'colombia', leagueTitle: 'Liga BetPlay', gameId: `g${i}`, game: `A${i} vs B${i}`, start: '2026-12-09T01:00:00Z',
  pick: `Gana A${i}`, market: '1x2', side: 0, line: null, p: 0.64, betano: 1.62, when: 'hoy', verdict: 'posible', ...extra });

function fakeDb(initial = null) {
  const saves = [];
  let post = initial;
  return { saves, db: { telegramPost: async () => post, saveTelegramPost: async (x) => { saves.push(structuredClone(x)); post = structuredClone(x); } } };
}
function deps({ db, picks = [row(1), row(2), row(3), row(4)], prices = {}, sendFails = null }) {
  const sent = [];
  return { sent, find: async () => ({ picks }), reprice: async (p) => prices[p.gameId] ?? null,
    send: async (text) => { if (sendFails) throw new Error(sendFails); sent.push(text); }, db, now: NOW };
}

test('messageOf: encabezado, un bloque por pick con hora de Colombia y el cierre de juego responsable', () => {
  assert.equal(messageOf([row(1)], '2026-12-08', NOW), [
    '🎯 Mejores apuestas de hoy (2026-12-08)',
    '1. A1 vs B1\nLiga BetPlay · 8:00 p. m.\nGana A1\nBetano la paga a 1.62 · 64 % según Oddsy',
    'Cuotas de Betano revisadas a las 10:00 a. m. Si alguna baja de 1.55, avisamos aquí.\nMás picks en https://oddsybet.vercel.app\n+18. Oddsy no recibe apuestas; juega con responsabilidad.',
  ].join('\n\n'));
  assert.equal(alertOf(row(1), 1.48), '⚠️ Cambio de cuota: Gana A1 (A1 vs B1) bajó a 1.48 en Betano. Ya no llega a 1.55.\n+18. Oddsy no recibe apuestas; juega con responsabilidad.');
});

test('publicar: un solo mensaje con los 3 primeros, se guarda con su cuota y una segunda corrida no repite', async () => {
  const { db, saves } = fakeDb();
  const d = deps({ db });
  assert.deepEqual(await runTelegram(d), { mode: 'publish', sent: 3, day: '2026-12-08' });
  assert.equal(d.sent.length, 1);
  assert.match(d.sent[0], /3\. A3 vs B3/);
  assert.doesNotMatch(d.sent[0], /A4/);
  assert.deepEqual(saves[0].picks.map((p) => [p.gameId, p.betano, p.alerted]), [['g1', 1.62, false], ['g2', 1.62, false], ['g3', 1.62, false]]);
  assert.deepEqual(await runTelegram(d), { mode: 'recheck', sent: 0, day: '2026-12-08' });
  assert.equal(d.sent.length, 1);
});

test('publicar sin picks o con Telegram caído: no guarda, para que la siguiente corrida lo intente', async () => {
  const empty = fakeDb();
  assert.match((await runTelegram(deps({ db: empty.db, picks: [] }))).reason, /sin picks con cuota de Betano de 1.55/);
  const down = fakeDb();
  const r = await runTelegram(deps({ db: down.db, sendFails: 'Telegram respondió 403: bot is not a member' }));
  assert.deepEqual([r.sent, r.reason], [0, 'Telegram respondió 403: bot is not a member']);
  assert.equal(empty.saves.length + down.saves.length, 0);
});

test('revisar: avisa una vez por pick que bajó de 1.55; ignora los empezados, los que siguen arriba y los sin cuota', async () => {
  const picks = [row(1), row(2), row(3, { start: '2026-12-08T14:00:00Z' }), row(4)].map((p) => ({ ...p, alerted: false }));
  const { db, saves } = fakeDb({ day: '2026-12-08', picks });
  const d = deps({ db, prices: { g1: 1.48, g2: 1.6, g3: 1.2 } }); // g3 ya empezó; g4 sin cuota
  assert.deepEqual(await runTelegram(d), { mode: 'recheck', sent: 1, day: '2026-12-08' });
  assert.equal(d.sent[0], alertOf(row(1), 1.48));
  assert.deepEqual(saves[0].picks.map((p) => p.alerted), [true, false, false, false]);
  assert.equal((await runTelegram(d)).sent, 0);
});

test('sendTelegram: POST al Bot API en texto plano; un error trae la descripción y nunca el token', async () => {
  const calls = [];
  const ok = async (url, init) => (calls.push({ url, init }), new Response('{"ok":true}'));
  await sendTelegram({ token: 'SECRETO', chat: '@oddsy', text: 'hola', fetch: ok });
  assert.equal(calls[0].url, 'https://api.telegram.org/botSECRETO/sendMessage');
  assert.deepEqual(JSON.parse(calls[0].init.body), { chat_id: '@oddsy', text: 'hola', disable_web_page_preview: true });
  const no = async () => new Response('{"ok":false,"description":"Forbidden: bot is not a member of the channel chat"}', { status: 403 });
  await assert.rejects(sendTelegram({ token: 'SECRETO', chat: '@oddsy', text: 'x', fetch: no }), (err) => /403: Forbidden/.test(err.message) && !err.message.includes('SECRETO'));
  await assert.rejects(sendTelegram({ token: 'SECRETO', chat: '@oddsy', text: 'x', fetch: async () => { throw new Error('https://api.telegram.org/botSECRETO'); } }),
    (err) => !err.message.includes('SECRETO'));
});

test('telegramFromEnv: null si falta el token, el canal o la base', () => {
  const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '@c' };
  assert.equal(telegramFromEnv({}), null);
  assert.equal(telegramFromEnv({ ...base, TELEGRAM_CHAT_ID: '' }), null);
  assert.equal(typeof telegramFromEnv(base).run, 'function');
});

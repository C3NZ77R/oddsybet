// Canal de Telegram (lib/telegram.mjs): base, búsqueda, cotización y envío falsos. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messageOf, alertOf, sendTelegram, runTelegram, telegramFromEnv, keep, stakeOf } from '../lib/telegram.mjs';

const NOW = Date.parse('2026-12-08T10:00:00-05:00');
const row = (i, extra = {}) => ({ league: 'colombia', leagueTitle: 'Liga BetPlay', gameId: `g${i}`, game: `A${i} vs B${i}`, start: '2026-12-09T01:00:00Z',
  pick: `Gana A${i}`, market: '1x2', side: 0, line: null, p: 0.64, betano: 1.7, minOdds: 1.65, when: 'hoy', verdict: 'posible', ...extra });

// failSaves: cuántos guardados fallan primero (Infinity: todos).
function fakeDb(initial = null, { failSaves = 0 } = {}) {
  const saves = [];
  let post = initial, left = failSaves;
  return { saves, db: { telegramPost: async () => post, saveTelegramPost: async (x) => { if (left-- > 0) throw new Error('Supabase respondió 503'); saves.push(structuredClone(x)); post = structuredClone(x); } } };
}
function deps({ db, picks = [row(1), row(2), row(3), row(4)], prices = {}, sendFails = null }) {
  const sent = [];
  return { sent, find: async () => ({ picks }), reprice: async (p) => prices[p.gameId] ?? null,
    send: async (text) => { if (sendFails) throw new Error(sendFails); sent.push(text); }, db, now: NOW };
}

test('messageOf: encabezado, un bloque por pick con hora de Colombia y el cierre de juego responsable', () => {
  assert.equal(messageOf([row(1)], '2026-12-08', NOW), [
    '🎯 Mejores apuestas de hoy (2026-12-08)',
    '1. A1 vs B1\nLiga BetPlay · 8:00 p. m.\nGana A1\nBetano la paga a 1.70 · 64 % según Oddsy\nStake sugerido: 1.5 % del banco (tope 2 %)',
    'Cuotas de Betano revisadas a las 10:00 a. m. Si alguna deja de tener ventaja, avisamos aquí.\nMás picks en https://oddsybet.vercel.app\n+18. Oddsy no recibe apuestas; juega con responsabilidad.',
  ].join('\n\n'));
  assert.equal(alertOf(row(1), 1.48), '⚠️ Cambio de cuota: Gana A1 (A1 vs B1) bajó a 1.48 en Betano. Ya no llega a 1.65.\n+18. Oddsy no recibe apuestas; juega con responsabilidad.');
});

test('publicar: un solo mensaje con los 3 primeros, se guarda con su cuota y una segunda corrida no repite', async () => {
  const { db, saves } = fakeDb();
  const d = deps({ db });
  assert.deepEqual(await runTelegram(d), { mode: 'publish', sent: 3, day: '2026-12-08' });
  assert.equal(d.sent.length, 1);
  assert.match(d.sent[0], /3\. A3 vs B3/);
  assert.doesNotMatch(d.sent[0], /A4/);
  assert.deepEqual(saves[0].picks.map((p) => [p.gameId, p.betano, p.alerted]), [['g1', 1.7, false], ['g2', 1.7, false], ['g3', 1.7, false]]);
  assert.deepEqual(await runTelegram(d), { mode: 'recheck', sent: 0, day: '2026-12-08' });
  assert.equal(d.sent.length, 1);
});

test('publicar sin picks o con Telegram caído: el día no queda tomado, para que la siguiente corrida lo intente', async () => {
  const empty = fakeDb();
  assert.match((await runTelegram(deps({ db: empty.db, picks: [] }))).reason, /sin picks con ventaja y cuota de Betano de 1.55/);
  assert.equal(empty.saves.length, 0);
  const down = fakeDb();
  const d = deps({ db: down.db, sendFails: 'Telegram respondió 403: bot is not a member' });
  const r = await runTelegram(d);
  assert.deepEqual([r.sent, r.reason], [0, 'Telegram respondió 403: bot is not a member']);
  assert.deepEqual(down.saves.at(-1), { day: '2026-12-08', picks: [] }); // tomó el día y lo soltó
  assert.equal((await runTelegram(d)).mode, 'publish'); // un día suelto se vuelve a intentar
});

test('idempotencia: si el guardado falla no se envía, y un guardado que falla después no repite el mensaje', async () => {
  // Antes: enviaba, fallaba el guardado y la corrida siguiente enviaba otra vez el mismo mensaje.
  const flaky = fakeDb(null, { failSaves: 1 });
  const d = deps({ db: flaky.db });
  assert.deepEqual(await runTelegram(d), { mode: 'publish', sent: 0, day: '2026-12-08', reason: 'Supabase respondió 503' });
  assert.equal(d.sent.length, 0);
  assert.equal((await runTelegram(d)).sent, 3);
  assert.equal((await runTelegram(d)).mode, 'recheck');
  assert.equal(d.sent.length, 1);
  // Envío caído y tampoco se pudo soltar el día: queda tomado y no se reintenta (mejor un día sin mensaje que dos mensajes).
  const stuck = fakeDb();
  const s = deps({ db: stuck.db, sendFails: 'Telegram no respondió' });
  stuck.db.saveTelegramPost = ((orig, n = 0) => async (x) => { if (n++ > 0) throw new Error('503'); return orig(x); })(stuck.db.saveTelegramPost);
  assert.match((await runTelegram(s)).reason, /Telegram no respondió; el día quedó tomado/);
  assert.equal((await runTelegram(s)).mode, 'recheck');
  // Aviso de bajada: se marca antes de enviar; si el guardado falla no hay aviso, así que no puede salir dos veces.
  const post = { day: '2026-12-08', picks: [{ ...row(1), alerted: false }] };
  const al = fakeDb(post, { failSaves: 1 });
  const a = deps({ db: al.db, prices: { g1: 1.48 } });
  await assert.rejects(runTelegram(a), /503/);
  assert.equal(a.sent.length, 0);
  assert.equal((await runTelegram(a)).sent, 1);
  assert.equal((await runTelegram(a)).sent, 0);
  assert.equal(a.sent.length, 1);
});

test('solo con ventaja: la cuota de Betano llega a la mínima del pick y no es sospechosa', async () => {
  assert.equal(keep({ betano: 1.7, minOdds: 1.65 }), true);
  assert.equal(keep({ betano: 1.6, minOdds: 1.75 }), false); // 60 % a 1.60: pasaba el corte de 1.55 y pierde plata
  assert.equal(keep({ betano: 1.5, minOdds: 1.4 }), false); // con ventaja pero bajo la cuota del canal
  assert.equal(keep({ betano: 2.4, minOdds: 1.65, suspect: true }), false);
  assert.equal(keep({ betano: 1.7 }), false); // sin cuota mínima no se sabe si hay ventaja
  const { db } = fakeDb();
  const d = deps({ db, picks: [row(1, { betano: 1.6 }), row(2), row(3, { suspect: true })] });
  assert.equal((await runTelegram(d)).sent, 1);
  assert.match(d.sent[0], /1\. A2 vs B2/);
  assert.doesNotMatch(d.sent[0], /A1|A3/);
});

test('stakeOf: un cuarto de Kelly redondeado a medio punto, con tope del 2 % y nada sin ventaja', () => {
  // Antes 1.5 %: con 3.7 puntos de ventaja y un error de 4.9, la p no da para tanto (public/prefs.js, fraccion).
  assert.equal(stakeOf(0.64, 1.62), 0.005);
  assert.equal(stakeOf(0.6, 2.2), 0.02); // Kelly 26.7 % → 6.7 %, tope; ventaja muy por encima del error
  assert.equal(stakeOf(0.55, 1.8), null); // sin ventaja
  assert.equal(stakeOf(0.6, 1.68), null); // ventaja mínima: no llega a medio punto
  assert.equal(stakeOf(null, 1.8), null);
  assert.match(messageOf([row(1, { betano: 1.62 })], '2026-12-08', NOW), /Stake sugerido: 0\.5 % del banco/);
  assert.doesNotMatch(messageOf([row(1, { p: 0.5, betano: 1.8 })], '2026-12-08', NOW), /Stake/);
});

test('revisar: avisa una vez por pick que bajó de su cuota mínima (o de 1.55); ignora los empezados, los que siguen arriba y los sin cuota', async () => {
  const picks = [row(1), row(2), row(3, { start: '2026-12-08T14:00:00Z' }), row(4)].map((p) => ({ ...p, alerted: false }));
  const { db, saves } = fakeDb({ day: '2026-12-08', picks });
  const d = deps({ db, prices: { g1: 1.48, g2: 1.7, g3: 1.2 } }); // g3 ya empezó; g4 sin cuota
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

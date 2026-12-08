// Canal de Telegram: publica las mejores apuestas del día que Betano paga a TG_MIN_PRICE o más y avisa si alguna baja.
// Lo llama pg_cron por /api/picklog/telegram varias veces al día; la tabla telegram_post evita repetir el mensaje.
// La cuota es la lectura local de Betano (lib/betano-read.mjs): getPicks solo la pone si está fresca.
import { findPicks } from './predict.mjs';
import { getPicks } from './markets.mjs';
import { loadReads } from './betano-read.mjs';
import { currentModel } from './learn.mjs';
import { dbFromEnv } from './db.mjs';
import { clock, dateOf } from './chat-time.mjs';

export const TG_PICKS = 3, TG_MIN_PRICE = 1.55;
const CLOSING = '+18. Oddsy no recibe apuestas; juega con responsabilidad.';
const SITE = 'https://oddsybet.vercel.app';
const keep = (p) => p.betano >= TG_MIN_PRICE;
const odds = (x) => x.toFixed(2);

export function messageOf(picks, day, now = Date.now()) {
  const blocks = picks.map((p, i) => `${i + 1}. ${p.game}\n${p.leagueTitle} · ${clock(p.start)}\n${p.pick}\nBetano la paga a ${odds(p.betano)} · ${Math.round(p.p * 100)} % según Oddsy`);
  return [`🎯 Mejores apuestas de hoy (${day})`, ...blocks,
    `Cuotas de Betano revisadas a las ${clock(now).replace(/\.$/, '')}. Si alguna baja de ${odds(TG_MIN_PRICE)}, avisamos aquí.\nMás picks en ${SITE}\n${CLOSING}`].join('\n\n');
}

export const alertOf = (p, price) => `⚠️ Cambio de cuota: ${p.pick} (${p.game}) bajó a ${odds(price)} en Betano. Ya no llega a ${odds(TG_MIN_PRICE)}.\n${CLOSING}`;

// El token va en la URL: ningún error lo repite.
export async function sendTelegram({ token, chat, text, fetch = globalThis.fetch }) {
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }), signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('Telegram no respondió');
  }
  if (!res.ok) throw new Error(`Telegram respondió ${res.status}: ${(await res.json().catch(() => ({}))).description ?? 'sin detalle'}`);
}

// Lo que se guarda de cada pick: lo del mensaje y con qué volver a cotizarlo.
const saved = ({ league, leagueTitle, gameId, game, start, pick, market, side, line, p, betano }) => ({ league, leagueTitle, gameId, game, start, pick, market, side, line, p, betano, alerted: false });

// find() → { picks } ya filtrados por cuota y ordenados por probabilidad; reprice(pick) → cuota de Betano de ahora o null.
// shortcut: dos corridas a la vez podrían publicar dos veces (se lee y luego se guarda); con el cron cada hora no pasa,
// pasar a un insert que falle con el día repetido si algún día se llama más seguido.
export async function runTelegram({ db, find, reprice, send, now = Date.now() }) {
  const { iso: day } = dateOf('hoy', now);
  const post = await db.telegramPost(day);
  if (!post) {
    try {
      const top = (await find()).picks.slice(0, TG_PICKS);
      if (!top.length) return { mode: 'publish', sent: 0, day, reason: `sin picks con cuota de Betano de ${odds(TG_MIN_PRICE)} o más` };
      await send(messageOf(top, day, now));
      await db.saveTelegramPost({ day, picks: top.map(saved) });
      return { mode: 'publish', sent: top.length, day };
    } catch (err) {
      return { mode: 'publish', sent: 0, day, reason: err.message }; // no se guardó: la siguiente corrida lo intenta
    }
  }
  const picks = post.picks.map((p) => ({ ...p }));
  let sent = 0;
  for (const p of picks.filter((x) => !x.alerted && Date.parse(x.start) > now)) {
    const price = await reprice(p).catch(() => null); // sin cuota no se avisa: puede ser solo una lectura vieja
    if (price == null || price >= TG_MIN_PRICE) continue;
    await send(alertOf(p, price));
    p.alerted = true;
    sent++;
  }
  if (sent) await db.saveTelegramPost({ day, picks });
  return { mode: 'recheck', sent, day };
}

export function telegramFromEnv(env = process.env) {
  const db = dbFromEnv(env), token = env.TELEGRAM_BOT_TOKEN, chat = env.TELEGRAM_CHAT_ID;
  if (!db || !token || !chat) return null;
  const ctx = async () => ({ model: await currentModel({ db }), book: await loadReads(db) });
  return {
    run: () => runTelegram({
      db,
      find: async () => findPicks({ day: 'hoy' }, { ...(await ctx()), keep }),
      reprice: async (p) => {
        const { data } = await getPicks(p.league, { date: dateOf('hoy').ymd, ...(await ctx()) });
        return data.find((g) => g.gameId === p.gameId)?.picks.find((x) => x.market === p.market && x.side === p.side && x.line === p.line)?.betano ?? null;
      },
      send: (text) => sendTelegram({ token, chat, text }),
    }),
  };
}

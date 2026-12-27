// Canal de Telegram: publica las mejores apuestas del día que Betano paga a TG_MIN_PRICE o más y con ventaja (la cuota
// llega a la mínima del pick y no es sospechosa), y avisa si alguna baja.
// Lo llama pg_cron por /api/picklog/telegram varias veces al día; la tabla telegram_post evita repetir el mensaje.
// La cuota es la lectura local de Betano (lib/betano-read.mjs): getPicks solo la pone si está fresca.
import { findPicks } from './predict.mjs';
import { getPicks } from './markets.mjs';
import { estrellasPorJugar, sinEstrella } from './cuenta/oculta.mjs';
import { loadReads } from './betano-read.mjs';
import { currentModel } from './learn.mjs';
import { dbFromEnv } from './db.mjs';
import { clock, dateOf } from './chat-time.mjs';
import { fraccion, repartir } from '../public/betmath.js';

export const TG_PICKS = 3, TG_MIN_PRICE = 1.55;
const CLOSING = '+18. Oddsy no recibe apuestas; juega con responsabilidad.';
const SITE = 'https://oddsybet.vercel.app';
// Solo con ventaja: antes bastaba la cuota de 1.55 y salía un 60 % pagado a 1.60 (hace falta 1.75). minOdds ya lleva
// el 5 % de margen (lib/markets.mjs); una suspect (ventaja > 25 %) es casi siempre un mal emparejamiento nuestro.
export const keep = (p) => p.betano >= TG_MIN_PRICE && p.betano >= p.minOdds && !p.suspect;
// Piso de un pick publicado: bajo él ya no tiene ventaja o no llega a la cuota del canal.
const floorOf = (p) => Math.max(TG_MIN_PRICE, p.minOdds ?? 0);
// Stake sugerido: un cuarto de Kelly con la p de Oddsy y la cuota de Betano, con tope del 2 % del banco y encogido por la duda de
// la p (public/betmath.js). Fracción (0.015) redondeada a medio punto, o null sin ventaja o si no llega a medio punto (no se
// redondea hacia arriba un 0.3 %). En el mensaje, las del día se reparten juntas: entre todas no pasan del 5 %.
const medio = (f) => (f >= 0.005 ? Math.round(f * 200) / 200 : null);
export const stakeOf = (p, price) => medio(fraccion(Number(p), Number(price)));
const stakeLine = (parte) => { const f = medio(parte); return f ? `\nStake sugerido: ${Math.round(f * 1000) / 10} % del banco (tope 2 %)` : ''; };
const odds = (x) => x.toFixed(2);

export function messageOf(picks, day, now = Date.now()) {
  const partes = repartir(picks.map((p) => ({ p: p.p, odds: p.betano, partido: p.gameId ?? p.game })));
  const blocks = picks.map((p, i) => `${i + 1}. ${p.game}\n${p.leagueTitle} · ${clock(p.start)}\n${p.pick}\nBetano la paga a ${odds(p.betano)} · ${Math.round(p.p * 100)} % según Oddsy${stakeLine(partes[i])}`);
  return [`🎯 Mejores apuestas de hoy (${day})`, ...blocks,
    `Cuotas de Betano revisadas a las ${clock(now).replace(/\.$/, '')}. Si alguna deja de tener ventaja, avisamos aquí.\nMás picks en ${SITE}\n${CLOSING}`].join('\n\n');
}

export const alertOf = (p, price) => `⚠️ Cambio de cuota: ${p.pick} (${p.game}) bajó a ${odds(price)} en Betano. Ya no llega a ${odds(floorOf(p))}.\n${CLOSING}`;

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
const saved = ({ league, leagueTitle, gameId, game, start, pick, market, side, line, p, betano, minOdds }) => ({ league, leagueTitle, gameId, game, start, pick, market, side, line, p, betano, ...(minOdds != null && { minOdds }), alerted: false });

// find() → { picks } ya filtrados por cuota y ventaja, ordenados por probabilidad; reprice(pick) → cuota de Betano de
// ahora o null.
// Idempotencia: el día se guarda ANTES de enviar. Antes se enviaba y luego se guardaba: si el guardado fallaba, la
// corrida siguiente no veía el día y repetía el mensaje. Ahora, si no se puede guardar no se envía, y si el envío falla
// se suelta el día (picks vacío) para que la corrida siguiente lo intente. Si tampoco se puede soltar, el día queda
// tomado sin mensaje: se prefiere un día sin publicar a un mensaje repetido.
// shortcut: un envío que Telegram entregó pero cuya respuesta se perdió (corte a los 10 s) se suelta y se repetiría;
// y dos corridas a la vez podrían publicar dos veces (se lee y luego se guarda). Con el cron cada hora no pasa; pasar
// a un insert que falle con el día repetido si algún día se llama más seguido.
export async function runTelegram({ db, find, reprice, send, now = Date.now() }) {
  const { iso: day } = dateOf('hoy', now);
  const post = await db.telegramPost(day);
  if (!post?.picks?.length) {
    let top;
    try {
      top = (await find()).picks.filter(keep).slice(0, TG_PICKS);
      if (!top.length) return { mode: 'publish', sent: 0, day, reason: `sin picks con ventaja y cuota de Betano de ${odds(TG_MIN_PRICE)} o más` };
      await db.saveTelegramPost({ day, picks: top.map(saved) });
    } catch (err) {
      return { mode: 'publish', sent: 0, day, reason: err.message }; // no se guardó ni se envió: la siguiente corrida lo intenta
    }
    try {
      await send(messageOf(top, day, now));
      return { mode: 'publish', sent: top.length, day };
    } catch (err) {
      const freed = await db.saveTelegramPost({ day, picks: [] }).then(() => true, () => false);
      return { mode: 'publish', sent: 0, day, reason: freed ? err.message : `${err.message}; el día quedó tomado y no se reintenta` };
    }
  }
  const picks = post.picks.map((p) => ({ ...p }));
  let sent = 0;
  for (const p of picks.filter((x) => !x.alerted && Date.parse(x.start) > now)) {
    const price = await reprice(p).catch(() => null); // sin cuota no se avisa: puede ser solo una lectura vieja
    if (price == null || price >= floorOf(p)) continue;
    // Igual que al publicar: primero se guarda el aviso y luego se envía; si el envío falla, se deshace.
    p.alerted = true;
    await db.saveTelegramPost({ day, picks });
    try {
      await send(alertOf(p, price));
    } catch (err) {
      p.alerted = false;
      await db.saveTelegramPost({ day, picks }).catch(() => {});
      throw err;
    }
    sent++;
  }
  return { mode: 'recheck', sent, day };
}

export function telegramFromEnv(env = process.env) {
  const db = dbFromEnv(env), token = env.TELEGRAM_BOT_TOKEN, chat = env.TELEGRAM_CHAT_ID;
  if (!db || !token || !chat) return null;
  const ctx = async () => ({ model: await currentModel({ db }), book: await loadReads(db) });
  return {
    run: () => runTelegram({
      db,
      find: async () => { const de = await estrellasPorJugar(db); return findPicks({ day: 'hoy' }, { ...(await ctx()), keep, picksOf: async (l, o) => sinEstrella(await getPicks(l, o), l, de) }); }, // la estrella no se canta
      reprice: async (p) => {
        const { data } = await getPicks(p.league, { date: dateOf('hoy').ymd, ...(await ctx()) });
        return data.find((g) => g.gameId === p.gameId)?.picks.find((x) => x.market === p.market && x.side === p.side && x.line === p.line)?.betano ?? null;
      },
      send: (text) => sendTelegram({ token, chat, text }),
    }),
  };
}

// El chat con sus dependencias conectadas: lo que usa la ruta /api/chat de server.mjs. GET devuelve el resumen del día
// (lib/chat-context.mjs) y POST responde un mensaje (lib/chat.mjs). No escribe en la base.
import { chat } from './chat.mjs';
import { createSource, directSource, recordRows } from './chat-data.mjs';
import { buildDigest, createDigest } from './chat-context.mjs';
import { findPicks } from './predict.mjs';
import { currentModel } from './learn.mjs';
import { dbFromEnv } from './db.mjs';
import { loadReads } from './betano-read.mjs';

/**
 * host: dominio de producción (los datos salen del API propio por el CDN) o null en local (funciones directas).
 * rows(since) → picks cerrados o null sin base; learned() → ajuste aprendido; book() → lectura de Betano.
 */
export function createChatService({ key, host = null, rows = null, learned = async () => null, book = async () => null, fetch = globalThis.fetch, direct = directSource, options = {} } = {}) {
  const cdn = host ? createSource({ host, fetch }) : null;
  const source = async () => cdn ?? createSource({ direct: direct({ learned: await learned(), book: await book() }) });
  const build = () => {
    const now = Date.now();
    return buildDigest({ rows, model: learned, now,
      // Destacados solo por el CDN: en local serían decenas de pedidos seguidos a ESPN, que bloquea la IP por ráfagas.
      featured: cdn && (async () => (await findPicks({ day: 'hoy' }, { picksOf: (id, { date }) => cdn.picks(id, date), gamesOf: cdn.games, now })).picks) });
  };
  const digest = createDigest({ build, waitMs: 40_000 }); // el de GET /api/chat: espera el armado completo y nunca se pide a sí mismo
  const forChat = createDigest({ build, served: cdn?.digest }); // al responder: primero el que ya armó otra instancia, y sin frenar el mensaje
  return { digest, reply: async (body) => chat(body, { key, fetch, src: await source(), digest: forChat, ...options }) };
}

let service;
export const chatFromEnv = (env = process.env) => (service ??= createChatService({
  key: env.GEMINI_API_KEY, host: env.VERCEL_PROJECT_PRODUCTION_URL || null, rows: recordRows(dbFromEnv(env)),
  learned: () => currentModel(), book: async () => { const db = dbFromEnv(env); return db ? loadReads(db) : null; },
}));

// Flags remotos (tabla app_flags): prender y apagar partes de Oddsy sin desplegar. Se leen de la base cada minuto como
// mucho; sin base o si falla, gana el valor por defecto del código (un flag nunca tumba una ruta).
import { dbFromEnv } from './db.mjs';

const TTL_MS = 60_000;
export const DEFAULTS = Object.freeze({
  live_sse: true, // En vivo por SSE (/api/live/stream)
  ai_shadow: true, // la IA lee los picks destacados en sombra (lib/shadow.mjs); apagarla deja de gastar cuota de Gemini
  rum_sample: 0.2, // fracción de visitas que mandan Web Vitals
  warm_leagues: ['nba', 'colombia', 'laliga', 'epl', 'ucl', 'atp'], // ligas del precalentado
});

export function createFlags({ load, now = Date.now, ttl = TTL_MS } = {}) {
  let memo = null, at = -Infinity, inflight = null;
  async function all() {
    if (now() - at < ttl && memo) return memo;
    inflight ??= (async () => {
      try {
        memo = { ...DEFAULTS, ...(load ? await load() : {}) };
      } catch {
        memo = memo ?? { ...DEFAULTS }; // base caída: lo último leído o los valores por defecto
      }
      at = now();
      inflight = null;
      return memo;
    })();
    return inflight;
  }
  return {
    all,
    get: async (name) => (await all())[name] ?? DEFAULTS[name],
  };
}

let shared;
/** Flags de producción (o solo los valores por defecto sin Supabase). */
export const flags = () => (shared ??= createFlags({ load: dbFromEnv() ? () => dbFromEnv().flags() : null }));

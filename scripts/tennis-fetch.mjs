// fetch para los scripts de snapshot de tenis: de a una petición, con pausa entre ellas (ESPN bloquea la IP con 403 si
// le llegan ráfagas) y con los meses ya cerrados guardados en .cache/espn/ (una corrida cortada reanuda sin volver a
// pedirlos). Lo reciente no se guarda en disco: cambia de una corrida a otra.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { politeFetch } from './backtest.mjs';

const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url));
const CLOSED_MS = 35 * 86_400_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ¿La URL pide un rango de fechas que terminó hace más de 35 días? (scoreboard?dates=YYYYMMDD-YYYYMMDD)
export const closedRange = (url, now = Date.now()) => {
  const m = /dates=\d{8}-(\d{4})(\d{2})(\d{2})/.exec(String(url));
  return Boolean(m) && now - Date.UTC(m[1], m[2] - 1, m[3]) > CLOSED_MS;
};

// Instala el fetch global y devuelve { blocked() }: el estado que respondió ESPN si cortó (403/429), o null.
export function installPacedFetch({ delayMs = 2500 } = {}) {
  mkdirSync(CACHE, { recursive: true });
  const real = globalThis.fetch;
  const disk = politeFetch(real, { dir: CACHE, inFlight: 1, delayMs, tries: 2, backoffMs: 20_000, timeoutMs: 45_000 });
  let last = 0, blocked = null, chain = Promise.resolve();
  const direct = (url, init) => (chain = chain.catch(() => {}).then(async () => {
    await sleep(Math.max(0, last + delayMs - Date.now()));
    try {
      const res = await real(url, { headers: init?.headers, signal: AbortSignal.timeout(45_000) });
      if (res.status === 403 || res.status === 429) blocked = res.status;
      return res;
    } finally {
      last = Date.now();
    }
  }));
  globalThis.fetch = (url, init) => (blocked || disk.blocked ? Promise.resolve(new Response('{}', { status: blocked ?? disk.blocked })) : closedRange(url) ? disk(url, init) : direct(url, init));
  return { blocked: () => blocked ?? disk.blocked };
}

// Pausa voluntaria (juego responsable): mientras dure, la app no muestra jugadas. Vive en este navegador y comparte la clave
// con la versión clásica (prefs.js): vale para las dos.
const K = 'oddsy.rg';
const lee = () => { try { const r = JSON.parse(localStorage.getItem(K) || '{}'); return r && typeof r === 'object' ? r : {}; } catch { return {}; } };
const guarda = (parte) => { try { localStorage.setItem(K, JSON.stringify({ ...lee(), ...parte })); return true; } catch { return false; } };
/** Hasta cuándo (ms) o 0. */
export const hastaPausa = (now = Date.now()) => { const t = Date.parse(lee().pausedUntil ?? ''); return t > now ? t : 0; };
export const enPausa = () => hastaPausa() > 0;
/** Empieza la pausa o la alarga; nunca la acorta. false si el navegador no deja guardar. */
export const pausar = (dias, now = Date.now()) => guarda({ pausedUntil: new Date(Math.max(hastaPausa(now), now + dias * 864e5)).toISOString() });
/** Mayor de 18: también queda dicho en la clásica. */
export const diceMayor = (now = Date.now()) => guarda({ adult: new Date(now).toISOString() });

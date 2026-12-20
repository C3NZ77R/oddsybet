// Límite de peticiones compartido entre instancias (función rate_hit en Supabase). La memoria de cada instancia de Vercel
// no se comparte: con el límite solo en memoria, diez instancias dejaban pasar diez veces más. Si la base no está o
// falla, se usa el límite en memoria de siempre (mejor un límite flojo que dejar a todos sin servicio).
import { dbFromEnv } from './db.mjs';
import { rateOk as memoryOk } from './chat.mjs'; // el límite en memoria (ventana deslizante) de siempre, de respaldo

export async function rateOk(key, { max = 20, windowS = 60, db = dbFromEnv() } = {}) {
  if (!db) return memoryOk(key, Date.now(), max, windowS * 1000);
  try {
    return (await db.rateHit(key, windowS, max)) !== false;
  } catch {
    return memoryOk(key, Date.now(), max, windowS * 1000);
  }
}

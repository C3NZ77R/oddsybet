// La jugada estrella no sale por ninguna parte pública antes de tiempo. Oddsy 2.0 se la salta al armar (lib/app2/cartelera.mjs);
// esto es para lo que ya viene armado: /api/picks (versión clásica y asistente) y el canal de Telegram.
import { claveDe, esEstrella } from '../app2/comun.mjs';
import { FEATURED_MIN } from '../markets.mjs';

let ultimas = []; // si la base falla un momento, las últimas que se vieron: mejor eso que regalar la jugada
/** Map '<liga>-<partido>' → su jugada, de las estrellas por jugar. Sin la tabla, vacío. */
export async function estrellasPorJugar(db) {
  if (db?.rest) ultimas = await db.rest('oddsy_stars?status=eq.pendiente&select=league,game_id,pick').then((x) => (Array.isArray(x) ? x : [])).catch(() => ultimas);
  return new Map((db?.rest ? ultimas : []).map((e) => [claveDe(e.league, e.game_id), e.pick ?? {}]));
}

/** El cuerpo de /api/picks sin la estrella. El partido queda con la que le sigue como principal, igual que en Oddsy 2.0. */
export function sinEstrella(body, liga, estrellas) {
  if (!estrellas.size || !Array.isArray(body?.data)) return body;
  return { ...body, data: body.data.map((g) => {
    const o = estrellas.get(claveDe(liga, g.gameId));
    if (!o) return g;
    const sale = (p) => o.mercado && o.seleccion && !esEstrella(o, p.market, p.name), picks = g.picks.filter(sale); // si no se entiende cuál es, ninguna
    const i = picks.some((p) => p.featured) ? -1 : picks.findIndex((p) => !p.suspect && p.p >= FEATURED_MIN);
    return { ...g, picks: picks.map((p, k) => (k === i ? { ...p, featured: true } : p)), ...(g.value && { value: g.value.filter(sale) }) };
  }) };
}

/** Al nacer una estrella, las copias guardadas todavía la muestran: se botan para que se rehagan sin ella. */
export const olvidaCopias = (db) => Promise.all(['app2:jugadas*', 'app2:partidos*', 'app2:rachas*', 'chat:*'].map((k) => db.rest(`api_cache?key=like.${k}`, { method: 'DELETE' })
  .catch((e) => console.error('estrella: no se botaron las copias', k, e.message))));

// Cabeceras de caché de los archivos de public/. En Vercel las mismas reglas están en vercel.json (headers); aquí las
// aplica server.mjs en local, con ETag para que una recarga sin cambios responda 304 como en producción.
// Los JS y CSS no llevan huella en el nombre: no pueden ser «immutable». Se revalidan siempre (304 si no cambiaron) y
// quien los sirve al instante es el service worker, con su caché por versión (docs/offline.md).
import { createHash } from 'node:crypto';

const REVALIDATE = 'public, max-age=0, must-revalidate';
export function cacheControl(pathname) {
  if (pathname.startsWith('/icons/')) return 'public, max-age=604800'; // una semana: los íconos casi nunca cambian
  if (pathname === '/manifest.webmanifest') return 'public, max-age=3600';
  return REVALIDATE; // incluye /sw.js: el navegador tiene que ver enseguida una versión nueva
}

export const etagOf = (content) => `"${createHash('sha1').update(content).digest('base64url')}"`;
// ¿El navegador ya tiene esta versión? (If-None-Match con el ETag de arriba; acepta la forma débil W/"…")
export const notModified = (req, etag) => String(req?.headers?.['if-none-match'] ?? '').split(',').some((t) => t.trim().replace(/^W\//, '') === etag);

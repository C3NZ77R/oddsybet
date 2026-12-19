// Service worker de Oddsy: caché offline (cascarón y datos de solo lectura), los avisos de las apuestas seguidas y
// recibir el pantallazo compartido desde otra app (share_target del manifiesto). Cómo se versiona, qué se cachea y cómo
// lee la interfaz la hora de un dato cacheado: docs/offline.md.

// Lo rellena lib/sw-stamp.mjs al desplegar (scripts/sw-stamp.mjs en el build de Vercel) y server.mjs al servirlo en local:
// version = huella del contenido de public/, files = el cascarón a precachear, dev = cascarón con red primero.
// Tal cual está aquí (sin sellar) el cascarón va con red primero y la caché solo responde sin conexión.
const BUILD = { version: 'sin-sellar', dev: true, files: ['/'] }; // @@BUILD@@

const SHELL_PREFIX = 'oddsy-shell-', SHELL_CACHE = SHELL_PREFIX + BUILD.version;
const API_CACHE = 'oddsy-api-v1', FONT_CACHE = 'oddsy-fonts-v1';
const SHELL = new Set(BUILD.files);
// Los mismos nombres usa takeSharedTicket en track.js.
const SHARE_PATH = '/compartir-ticket', SHARE_CACHE = 'oddsy-share', SHARED_TICKET = '/ticket-compartido';

// ---------- qué datos se guardan ----------
// Solo GET públicos de solo lectura. Fuera quedan /api/track/* (apuestas y dispositivo de la persona), /api/picklog/*,
// /api/betano/*, /api/search y /api/photo, y cualquier POST: esos van siempre a la red y no se guardan.
// swr: se responde al instante con lo último visto y se refresca detrás. net: marcador y jugadas en vivo, que cambian en
// segundos: red primero y la caché solo si la red falla o tarda. Una petición que pide saltarse la caché (api.js con
// { fresh: true } manda cache: 'reload'; así refrescan las vistas cada pocos segundos) va siempre como net.
const API = {
  '/api/leagues': 'swr', '/api/picks': 'swr', '/api/markets': 'swr', '/api/props': 'swr', '/api/accuracy': 'swr', '/api/record': 'swr',
  '/api/gamelog': 'swr', '/api/gamelogs': 'swr', '/api/roster': 'swr', '/api/injuries': 'swr', '/api/chat': 'swr',
  '/api/tennis/rankings': 'swr', '/api/tennis/player': 'swr', '/api/games': 'swr', '/api/game': 'swr',
  '/api/live': 'net', '/api/plays': 'net',
};
const BYPASS = new Set(['reload', 'no-cache', 'no-store']);
const CACHED_AT = 'x-oddsy-cached-at'; // cabecera de toda respuesta que sale de la caché de datos: cuándo se guardó (ms)
const MAX_STALE_MS = 24 * 3600_000; // más viejo que esto no se muestra «al instante»: primero se intenta la red
const MIN_REVALIDATE_MS = 10_000; // recién guardado: no se vuelve a pedir detrás
const FRESH_MS = 3_000; // guardado hace nada (lo acaba de traer otra petición): sirve tal cual, también para net
const NET_WAIT_MS = 5_000; // red primero: si tarda más y hay copia, sale la copia
const MAX_API_ENTRIES = 80; // un lote de /api/gamelogs pesa ~2 MB

// ---------- instalación y relevo de versiones ----------
self.addEventListener('install', (event) => event.waitUntil((async () => {
  const cache = await caches.open(SHELL_CACHE);
  // cache: 'reload' salta la caché HTTP del navegador: el cascarón guardado es el de este despliegue. Si un archivo
  // falla, la instalación falla entera y sigue mandando la versión anterior.
  await cache.addAll([...SHELL].map((u) => new Request(u, { cache: 'reload' })));
  // Una versión con caché ya activa: esta espera a que la persona toque «Actualizar» (mensaje skip-waiting) o cierre
  // Oddsy, para no mezclarle a media sesión módulos de dos versiones. Sin ninguna (primera vez, o el service worker de
  // antes, que no cacheaba) no hay nada que mezclar: toma el control ya.
  const others = (await caches.keys()).filter((k) => k.startsWith(SHELL_PREFIX) && k !== SHELL_CACHE);
  if (!others.length || BUILD.dev) await self.skipWaiting();
})()));

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(SHELL_PREFIX) && k !== SHELL_CACHE) await caches.delete(k);
  // Sin claim(), la página que activó los avisos no queda controlada hasta recargar y navigate() del clic falla.
  await self.clients.claim();
})()));

self.addEventListener('message', (event) => {
  if (event.data?.type === 'skip-waiting') self.skipWaiting();
  if (event.data?.type === 'version') event.source?.postMessage({ type: 'oddsy-version', version: BUILD.version });
});

// ---------- fetch ----------
self.addEventListener('fetch', (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname === SHARE_PATH) return event.respondWith(receiveShare(req));
  if (req.method !== 'GET') return; // ningún otro POST/DELETE pasa por aquí
  if (url.origin !== self.location.origin) {
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') event.respondWith(fonts(event));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    const kind = Object.hasOwn(API, url.pathname) ? API[url.pathname] : null;
    if (kind) event.respondWith(data(event, url, kind));
    return;
  }
  const key = url.pathname === '/index.html' ? '/' : url.pathname; // el hash (#/nba/picks) no viaja: toda la app es «/»
  if (SHELL.has(key)) event.respondWith(shell(req, key));
});

// Compartir un pantallazo a Oddsy: se guarda en Cache Storage y Mis apuestas lo lee al abrir (takeSharedTicket).
async function receiveShare(req) {
  const file = (await req.formData()).get('ticket');
  if (file instanceof File && file.type.startsWith('image/')) {
    const cache = await caches.open(SHARE_CACHE);
    await cache.put(SHARED_TICKET, new Response(file, { headers: { 'content-type': file.type } }));
  }
  return Response.redirect(new URL('/#/mis-apuestas', self.location.origin).href, 303);
}

// Cascarón (HTML, CSS, JS, íconos). Sellado: sale de la caché de esta versión, sin tocar la red. En desarrollo o sin
// sellar: red primero (lo editado se ve al recargar) y la caché queda para cuando no hay conexión.
async function shell(req, key) {
  const cache = await caches.open(SHELL_CACHE);
  if (!BUILD.dev) return (await cache.match(key)) ?? fetch(req);
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(key, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(key)) ?? Promise.reject(err);
  }
}

// Fuentes de Google: lo guardado al instante y se refresca detrás.
async function fonts(event) {
  const cache = await caches.open(FONT_CACHE);
  const hit = await cache.match(event.request);
  const net = fetch(event.request).then((res) => {
    if (res.ok || res.type === 'opaque') cache.put(event.request, res.clone());
    return res;
  });
  if (!hit) return net;
  event.waitUntil(net.catch(() => {}));
  return hit;
}

// ---------- datos ----------
const ageOf = (res) => Date.now() - Number(res.headers.get(CACHED_AT));

// Pide a la red y guarda la respuesta buena con su hora. Devuelve { res, text } o lanza si la red falla.
async function fetchAndStore(req, cache) {
  // no-cache: revalida con el servidor. Sin él, la caché HTTP del navegador puede devolver su copia vieja (las respuestas
  // del API llevan stale-while-revalidate para la CDN) y el «refresco» traería lo mismo que ya se mostró.
  const res = await fetch(req.url, { cache: 'no-cache' });
  if (!res.ok) return { res, text: null }; // 4xx/5xx: no se guarda
  const text = await res.clone().text();
  const headers = { 'content-type': res.headers.get('content-type') ?? 'application/json; charset=utf-8', [CACHED_AT]: String(Date.now()), 'x-oddsy-cache': 'hit' };
  await cache.delete(req.url); // al final de la lista: trim saca primero la más vieja
  await cache.put(req.url, new Response(text, { headers }));
  trim(cache);
  return { res, text };
}
async function trim(cache) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_API_ENTRIES))) await cache.delete(k);
}

// Le cuenta a la página qué pasó con un dato que salió de la caché (public/pwa.js lo pinta):
//   updated: la red trajo algo distinto a lo que se mostró · current: lo mostrado ya es lo último
//   offline: la red falló y lo mostrado es lo guardado a las cachedAt · cached: guardado hace segundos, no se refrescó
async function tell(clientId, state, url, cachedAt) {
  const client = clientId && await self.clients.get(clientId);
  client?.postMessage({ type: 'oddsy-data', state, url: url.pathname + url.search, cachedAt });
}

// Una sola petición de refresco por URL aunque la pidan varias veces a la vez.
const refreshing = new Map();
function refresh(req, cache) {
  if (!refreshing.has(req.url)) refreshing.set(req.url, fetchAndStore(req, cache).finally(() => refreshing.delete(req.url)));
  return refreshing.get(req.url);
}

async function data(event, url, kind) {
  const req = event.request, cache = await caches.open(API_CACHE);
  const hit = await cache.match(req.url);
  const cachedAt = hit ? Number(hit.headers.get(CACHED_AT)) : null;
  const say = (state) => tell(event.clientId, state, url, cachedAt);
  if (hit && ageOf(hit) < FRESH_MS) { event.waitUntil(say('cached')); return hit; }

  if (hit && kind === 'swr' && !BYPASS.has(req.cache) && ageOf(hit) < MAX_STALE_MS) {
    if (ageOf(hit) > MIN_REVALIDATE_MS) {
      const before = hit.clone().text();
      event.waitUntil(refresh(req, cache).then(
        async ({ text }) => say(text == null ? 'offline' : text === await before ? 'current' : 'updated'),
        () => say('offline'),
      ));
    } else event.waitUntil(say('cached')); // sin refresco: la página igual sabe de cuándo es lo que muestra
    return hit;
  }
  // Red primero. Con copia guardada, la red tiene NET_WAIT_MS; si no llega, sale la copia y la respuesta se guarda al llegar.
  const net = refresh(req, cache);
  if (!hit) return (await net).res.clone();
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(() => resolve(null), NET_WAIT_MS); });
  const first = await Promise.race([net.catch(() => null), slow]);
  clearTimeout(timer);
  if (first?.res.ok) {
    event.waitUntil(say('current')); // por si antes se había avisado «sin conexión»
    return first.res.clone();
  }
  if (!first) event.waitUntil(net.catch(() => {}));
  event.waitUntil(say('offline'));
  return hit;
}

// ---------- avisos ----------
self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data?.json() ?? {};
  } catch {
    msg = { body: event.data?.text() ?? '' };
  }
  event.waitUntil(self.registration.showNotification(msg.title || 'Oddsy', {
    body: msg.body || '',
    tag: msg.tag, // el aviso nuevo de una apuesta reemplaza al anterior en la bandeja
    data: { url: msg.url || '/#/mis-apuestas' },
    icon: '/icons/icon-192.png',
    lang: 'es-CO',
  }));
});

// Tocar el aviso: enfoca una ventana de Oddsy abierta y la lleva a "Mis apuestas"; si no hay, abre una.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/#/mis-apuestas', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) {
      await win.focus();
      return win.navigate(url).catch(() => win.postMessage({ type: 'open', url }));
    }
    return self.clients.openWindow(url);
  })());
});

// Service worker de Oddsy: caché sin conexión, avisos (cuotas y apuestas seguidas), el pantallazo o el texto compartido
// desde otra app (share_target del manifiesto), versión nueva, reintentos sin red y precarga de las jugadas del día.
//
// Dos páginas en el mismo sitio: / (Oddsy 2.0) y /clasica.html (la versión anterior, rutas #/liga/vista).
// Cachés por versión: scripts/build.mjs estampa VERSION (hash de public/) y PRECACHE en cada despliegue. PRECACHE es solo lo
// que la 2.0 necesita para abrir sin red, y a ella le sale siempre de la caché de esta versión. Lo demás (la clásica entera,
// los legales, los íconos grandes) va primero a la red y queda guardado al usarlo. Con VERSION 'dev' (local, sin build) todo
// va primero a la red para no servir código viejo mientras se programa.
// Los mismos nombres usa takeSharedTicket en track.js.
const VERSION = 'dev';
const PRECACHE = ['/', '/offline.html'];
// Las páginas de la app.
const PAGES = { '/': '/', '/index.html': '/', '/clasica.html': '/clasica.html' };
const SHARE_PATH = '/compartir-ticket', SHARE_CACHE = 'oddsy-share', SHARED_TICKET = '/ticket-compartido', SHARED_TEXT = '/ticket-compartido-texto';
// API_CACHE lleva número: en la primera («oddsy-api») el service worker anterior pudo guardar lo de la cuenta, y al activar se borra.
// COPIAS: lo que no va en el precache. Se borra cuando empieza a instalarse una versión nueva: así, sin red, la clásica nunca
// junta el HTML de una publicación con módulos de otra.
const STATIC_CACHE = `oddsy-static-${VERSION}`, API_CACHE = 'oddsy-api-2', API_MAX = 80, COPIAS = 'oddsy-copias', COPIAS_MAX = 120;
const MIOS = new Set(PRECACHE);
// Lo que nunca se guarda: en vivo cambia cada segundo; la cuenta, el chat y el seguimiento son personales.
const NO_CACHE = /^\/api\/(live|plays|chat|track|picklog|betano|health|rum|errors|auth|cuenta|app\/marcadores)/;
// Los avisos de apuestas seguidas no traen otra dirección: viven en la versión clásica.
const BETS_URL = '/clasica.html#/mis-apuestas';
const KV_DB = 'oddsy-sw', OUTBOX = 'oddsy-outbox';
// Lo que en la CDN dura media hora o más (server.mjs, EDGE_S): si la copia guardada es reciente se muestra al instante y
// se renueva por detrás, sin esperar a la red (con mala señal, antes se esperaba hasta 15 s). [ruta, edad máxima en ms]
const SWR = [[/^\/api\/(picks|props|markets|micro|tennis\/player)$/, 10 * 60_000], [/^\/api\/(accuracy|calibration|tennis\/rankings)$/, 60 * 60_000], [/^\/api\/record$/, 2 * 60_000]];
// Oddsy 2.0 con mala señal: la red corre contra este reloj. Si no llegó y hay una copia que todavía sirve, se muestra la copia
// (la página dice de qué hora es) y la red sigue por detrás para renovarla. Los marcadores no se guardan nunca.
const ESPERA_MS = 2500, SIRVE = [[/^\/api\/app\/(jugadas|partidos|tenis|lineas)$/, 3 * 36e5], [/^\/api\/app\/partido$/, 30 * 60_000], [/^\/api\/app\/(resumen|rachas|registro)$/, 24 * 36e5]];

self.addEventListener('install', (event) => {
  // Sin skipWaiting en una versión nueva: la página muestra «Hay una versión nueva» y lo pide (message SKIP_WAITING),
  // así nunca se mezclan módulos de dos despliegues. La primera instalación sí entra directo.
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE), files = PRECACHE.map((u) => new Request(u, { cache: 'no-cache' }));
    // Actualización: entra completa o no entra (si falla un archivo, sigue la versión anterior y se intenta otra vez).
    if (self.registration?.active) { await caches.delete(COPIAS); return cache.addAll(files); }
    await Promise.all(files.map((f) => cache.add(f).catch(() => {}))); // primera vez y con mala señal: lo que falte se llena con el uso
    await self.skipWaiting();
  })());
});
// Sin claim(), la página que activó los avisos no queda controlada hasta recargar y navigate() del clic falla.
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  const keep = new Set([STATIC_CACHE, API_CACHE, SHARE_CACHE, COPIAS]);
  for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'kv') event.waitUntil(kvSet(event.data.key, event.data.value));
  if (event.data?.type === 'outbox') event.waitUntil(queue(event.data.request));
});

// ---------- fetch ----------
self.addEventListener('fetch', (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method === 'POST' && url.pathname === SHARE_PATH) return event.respondWith(shared(req));
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // POST, CDN de terceros: directo a la red
  // Los videos pesan y el reproductor los pide por trozos (Range → 206, que Cache Storage no guarda): los lleva el navegador.
  // El contador de visitas (/_vercel/) lo cambia Vercel: una copia guardada se quedaría vieja.
  if (url.pathname.startsWith('/v2/video/') || url.pathname.startsWith('/_vercel/') || req.headers.has('range')) return;
  if (url.pathname.startsWith('/api/')) {
    if (NO_CACHE.test(url.pathname)) return;
    // «Actualizar» y los refrescos piden cache: 'no-cache' (api.js): esos van siempre a la red.
    const edad = (tabla) => (req.cache === 'no-cache' || req.cache === 'reload' ? null : tabla.find(([rx]) => rx.test(url.pathname))?.[1]);
    const fresh = edad(SWR), sirve = edad(SIRVE);
    if (fresh) return event.respondWith(staleWhileRevalidate(event, req, fresh));
    return event.respondWith(sirve ? carrera(event, req, sirve) : networkFirst(req, API_CACHE, API_MAX, event));
  }
  if (req.mode === 'navigate') return event.respondWith(page(event, req, url));
  if (VERSION === 'dev') return event.respondWith(networkFirst(req, STATIC_CACHE));
  event.respondWith(estatico(event, req, url));
});

// Las hojas con huella (css/v2-hoy.0123456789.css) nunca cambian. Lo del precache es de esta versión y solo se lo sirve a la
// 2.0: la clásica y la página del anuncio salen de la red, y con ellas todos sus módulos, también los que comparten.
async function estatico(event, req, url) {
  if (/^\/css\/[\w-]+\.[0-9a-f]{10}\.css$/.test(url.pathname)) return cacheFirst(req);
  const pide = event.clientId ? (await self.clients.get(event.clientId).catch(() => null))?.url : null;
  return MIOS.has(url.pathname) && (!pide || PAGES[new URL(pide).pathname] === '/') ? cacheFirst(req) : networkFirst(req, COPIAS, COPIAS_MAX);
}

// Compartir un pantallazo (o el texto de la apuesta) a Oddsy: se guarda en Cache Storage y Mis apuestas lo lee al abrir.
async function shared(req) {
  const form = await req.formData();
  const file = form.get('ticket');
  const cache = await caches.open(SHARE_CACHE);
  if (file instanceof File && file.type.startsWith('image/')) {
    await cache.put(SHARED_TICKET, new Response(file, { headers: { 'content-type': file.type } }));
  } else {
    const text = [form.get('title'), form.get('text'), form.get('url')].filter((v) => typeof v === 'string' && v.trim()).join('\n').slice(0, 4000);
    if (text) await cache.put(SHARED_TEXT, new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } }));
  }
  return Response.redirect(target(BETS_URL), 303);
}

async function networkFirst(req, name, max, event) {
  const cache = await caches.open(name);
  let res, fail;
  try { res = await fetch(req); } catch (err) { fail = err; }
  // Oddsy 2.0: si el servidor falla (5xx), también sirve lo último que se guardó.
  if (res && !(res.status >= 500 && req.url.includes('/api/app/'))) {
    if (res.ok) {
      await cache.put(req, res.clone());
      if (max) trim(cache, max);
    }
    return res;
  }
  const hit = await cache.match(req);
  if (!hit) { if (res) return res; throw fail; }
  return copia(hit, event);
}
// La página sabe que es una copia guardada: la clásica por la cabecera (api.js) y la 2.0 por el mensaje (version.js).
function copia(hit, event) {
  const at = hit.headers.get('date');
  if (event?.clientId) self.clients?.get(event.clientId).then((c) => c?.postMessage({ type: 'copia', at })).catch(() => {});
  const headers = new Headers(hit.headers);
  headers.set('x-oddsy-offline', at || '1');
  return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
}
const edadDe = (hit) => (hit ? Date.now() - Date.parse(hit.headers.get('date') ?? '') : NaN);
async function carrera(event, req, maxAge) {
  const hit = await (await caches.open(API_CACHE)).match(req), age = edadDe(hit);
  let mostrada = false;
  const red = networkFirst(req, API_CACHE, API_MAX, { get clientId() { return mostrada ? null : event.clientId; } }); // lo de la copia se dice una sola vez
  if (!(age >= 0 && age < maxAge)) return red; // sin copia, o muy vieja: se espera a la red
  event.waitUntil(red.catch(() => {})); // aunque pierda la carrera, deja la copia al día
  let t;
  const reloj = new Promise((ok) => { t = setTimeout(ok, ESPERA_MS, null); }), res = await Promise.race([red, reloj]);
  clearTimeout(t);
  if (res) return res;
  mostrada = true;
  return copia(hit, event);
}
async function staleWhileRevalidate(event, req, maxAge) {
  const cache = await caches.open(API_CACHE);
  const hit = await cache.match(req), age = edadDe(hit);
  if (!(age >= 0 && age < maxAge)) return networkFirst(req, API_CACHE, API_MAX); // sin copia o vieja: como siempre
  event.waitUntil(fetch(req).then((res) => (res.ok ? cache.put(req, res) : null)).catch(() => {}));
  return hit;
}
async function trim(cache, max) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}
async function cacheFirst(req) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}
// Navegación. La 2.0 sale de la caché de esta versión, como sus módulos: con la red primero, tras un despliegue llegaría el
// HTML nuevo con módulos viejos. La versión nueva entra al aceptarla o al cerrar Oddsy del todo. La clásica y los legales van a
// la red y dejan su copia. Lo demás (/p/…, /pronosticos) va a la red; sin red, la página sin conexión.
async function page(event, req, url) {
  const cache = await caches.open(STATIC_CACHE), app = PAGES[url.pathname];
  if (app === '/' && VERSION !== 'dev') { const hit = await cache.match('/'); if (hit) return hit; }
  try {
    const res = await fetch(req);
    if (res.ok && (app === '/clasica.html' || url.pathname.startsWith('/legal/'))) { const copy = res.clone(); event.waitUntil(caches.open(COPIAS).then((c) => c.put(url.pathname, copy)).catch(() => {})); }
    return res;
  } catch {
    return (await (app === '/' ? cache.match('/') : (await caches.open(COPIAS)).match(url.pathname))) ?? (await cache.match('/offline.html')) ?? new Response('Sin conexión', { status: 503 });
  }
}

// ---------- avisos ----------
// A dónde lleva un aviso: solo a este sitio. Los que se mandaron con las rutas de antes (/#/…) van directo a la clásica.
function target(to) {
  let url = null;
  try { url = new URL(to || BETS_URL, self.location.origin); } catch { /* mal escrita: la de siempre */ }
  if (url?.origin !== self.location.origin) url = new URL(BETS_URL, self.location.origin);
  if (PAGES[url.pathname] === '/' && url.hash.startsWith('#/')) url.pathname = '/clasica.html';
  return url.href;
}

self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data?.json() ?? {};
  } catch {
    msg = { body: event.data?.text() ?? '' };
  }
  const tag = msg.tag;
  event.waitUntil(Promise.all([
    self.registration.showNotification(msg.title || 'Oddsy', {
      body: msg.body || '',
      tag, // el aviso nuevo de una apuesta reemplaza al anterior en la bandeja
      renotify: !!tag, // y aun así suena: si no, el reemplazo llega callado
      timestamp: Date.now(),
      data: { url: target(msg.url), bet: msg.bet ?? null },
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png', // sin esto, Android pinta un cuadro blanco en la barra de estado
      // Silenciar solo existe mientras la apuesta sigue: un aviso final no tiene nada que callar.
      actions: [{ action: 'open', title: msg.bet ? 'Ver apuesta' : 'Abrir' }, ...(msg.bet && !msg.final ? [{ action: 'mute', title: 'Silenciar' }] : [])],
      lang: 'es-CO',
    }),
    // Número en el ícono: apuestas que siguen en juego en este celular (lo manda el tick).
    Number.isInteger(msg.active) && self.navigator?.setAppBadge ? (msg.active ? self.navigator.setAppBadge(msg.active) : self.navigator.clearAppBadge()).catch(() => {}) : null,
  ]));
});

// Tocar el aviso: enfoca una ventana de Oddsy abierta (mejor si ya está en esa página) y la lleva allá; si no hay, abre una.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'mute') return event.waitUntil(mute(event.notification.data?.bet));
  const url = target(event.notification.data?.url), page = new URL(url).pathname;
  event.waitUntil((async () => {
    const wins = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((w) => new URL(w.url).origin === self.location.origin);
    const there = wins.find((w) => new URL(w.url).pathname === page), win = there ?? wins[0];
    if (!win) return self.clients.openWindow(url);
    await win.focus();
    // Sin control sobre esa ventana, navigate() falla: si ya está en la página, ella misma va; si no, se abre otra.
    return win.navigate(url).catch(() => (there ? win.postMessage({ type: 'open', url }) : self.clients.openWindow(url)));
  })());
});

// Silenciar desde el aviso, sin abrir la app: con el id y el secreto que la página dejó en IndexedDB (track.js).
async function mute(bet) {
  const track = await kvGet('track');
  if (!bet || !track) return;
  const request = { url: '/api/track/mute', method: 'POST', headers: { 'content-type': 'application/json', 'x-device-id': track.deviceId, 'x-device-secret': track.secret }, body: JSON.stringify({ id: bet }) };
  try {
    const res = await fetch(request.url, request);
    if (!res.ok && res.status >= 500) throw new Error(String(res.status));
  } catch {
    await queue(request); // sin red: se manda cuando vuelva (Background Sync)
  }
}

// ---------- reintentos sin red (Background Sync) ----------
// La página manda aquí lo que no pudo enviar (borrar una apuesta, silenciarla); el navegador dispara 'sync' al volver la red.
async function queue(request) {
  await idb('readwrite', (s) => s.add({ ...request, at: Date.now() }));
  await self.registration.sync?.register(OUTBOX).catch(() => {});
}
self.addEventListener('sync', (event) => {
  if (event.tag === OUTBOX) event.waitUntil(flush());
});
async function flush() {
  const items = await idb('readonly', (s) => s.getAll());
  for (const it of items ?? []) {
    if (Date.now() - it.at > 3 * 86_400_000) { await idb('readwrite', (s) => s.delete(it.id)); continue; } // viejo: se descarta
    const res = await fetch(it.url, { method: it.method, headers: it.headers, body: it.body }); // sin red lanza: el navegador reintenta
    if (res.ok || res.status < 500) await idb('readwrite', (s) => s.delete(it.id));
  }
}

// ---------- precarga de las jugadas del día (Periodic Background Sync, Android instalado) ----------
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== 'oddsy-picks') return;
  event.waitUntil((async () => {
    // kv 'league' lo deja la versión clásica (pwa.js): quien no la usa no descarga lo suyo.
    const league = await kvGet('league'), leagues = league ? [league] : [];
    const cache = await caches.open(API_CACHE);
    // Las mismas URL que piden Hoy (2.0) y Mejores apuestas de la clásica (views/picks.js): hoy y los dos días siguientes,
    // más el registro.
    const pad = (n) => String(n).padStart(2, '0'), t = new Date();
    const days = [0, 1, 2].map((i) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + i)).map((d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`);
    const q = (o) => String(new URLSearchParams(o));
    const urls = ['/api/app/jugadas', ...leagues.flatMap((league) => [...days.flatMap((date) => [`/api/games?${q({ league, date })}`, `/api/picks?${q({ league, date })}`]), `/api/record?${q({ league })}`])];
    await Promise.all(urls.map(async (url) => {
      const req = new Request(url);
      const res = await fetch(req).catch(() => null);
      if (res?.ok) await cache.put(req, res);
    }));
  })());
});

// ---------- IndexedDB mínimo: un almacén de claves (kv) y la cola de reintentos (outbox) ----------
function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(KV_DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode), req = fn(t.objectStore(store));
    t.oncomplete = () => { db.close(); resolve(req?.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}
const idb = (mode, fn) => tx('outbox', mode, fn);
const kvGet = (key) => tx('kv', 'readonly', (s) => s.get(key)).catch(() => null);
const kvSet = (key, value) => tx('kv', 'readwrite', (s) => s.put(value, key)).catch(() => {});

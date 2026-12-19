// Oddsy como app: estado de los datos sin conexión, aviso de versión nueva e invitación a instalar.
// Módulo independiente (lo carga index.html): no lo importa ninguna vista. Habla con public/sw.js por mensajes:
//   sw → página  { type: 'oddsy-data', state: 'offline' | 'updated' | 'current' | 'cached', url, cachedAt }
//   página → sw  { type: 'skip-waiting' }   (la persona tocó «Actualizar»)
// Cada mensaje de datos se reemite como evento del navegador para quien quiera leerlo desde una vista:
//   window.addEventListener('oddsy:data', (e) => e.detail)  →  { state, url, cachedAt }
// Detalle y decisiones: docs/offline.md.
import { get } from './api.js';
import { store } from './store.js';

// ---------- lógica pura (test/pwa.test.mjs) ----------
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
// «hace 5 min», «hace 3 h», «hace 2 días»: cuánto tiene un dato guardado.
export function agoText(ms) {
  if (!Number.isFinite(ms) || ms < MIN) return 'hace un momento';
  if (ms < HOUR) return `hace ${Math.floor(ms / MIN)} min`;
  if (ms < DAY) return `hace ${Math.floor(ms / HOUR)} h`;
  const d = Math.floor(ms / DAY);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

// Lo que el service worker contó de los datos de la vista abierta. note() recibe cada mensaje; summary() dice qué pintar.
export function createDataStatus() {
  const seen = new Map(); // url → { state: 'offline' | 'updated' | 'cached', cachedAt }
  return {
    reset: () => seen.clear(),
    // cached = salió de la caché recién guardado (sin refresco): solo cuenta para decir de cuándo son los datos sin conexión.
    note({ state, url, cachedAt }) {
      if (state === 'current') seen.delete(url);
      else if (state === 'offline' || state === 'updated' || state === 'cached') seen.set(url, { state, cachedAt: Number(cachedAt) || null });
    },
    // Volvió la red: lo que se mostró guardado ya se puede refrescar.
    backOnline() { for (const v of seen.values()) if (v.state === 'offline') v.state = 'updated'; },
    urls: (state) => [...seen].filter(([, v]) => v.state === state).map(([u]) => u),
    // { kind: 'offline' | 'updated' | null, cachedAt: el dato más viejo en pantalla (ms) o null }
    summary({ online = true } = {}) {
      const of = (state) => [...seen.values()].filter((v) => v.state === state);
      const oldest = (list) => list.reduce((min, v) => (v.cachedAt && (min == null || v.cachedAt < min) ? v.cachedAt : min), null);
      const off = of('offline');
      if (off.length || !online) return { kind: 'offline', cachedAt: oldest(off.length ? off : [...seen.values()]) };
      const upd = of('updated');
      return upd.length ? { kind: 'updated', cachedAt: oldest(upd) } : { kind: null, cachedAt: null };
    },
  };
}

export function statusText({ kind, cachedAt }, now = Date.now()) {
  if (kind === 'offline') return cachedAt ? `Sin conexión · datos de ${agoText(now - cachedAt)}` : 'Sin conexión';
  if (kind === 'updated') return 'Hay datos más recientes';
  return '';
}

// ¿Se refresca sola la vista al llegar datos nuevos? Solo si lo mostrado era viejo de verdad, la persona todavía no tocó
// nada en esta vista (no se le mueve lo que está leyendo) y la pestaña está a la vista.
export const AUTO_MIN_AGE_MS = 60_000;
const SETTLE_MS = 400;
export const autoApply = ({ cachedAt, touched, hidden }, now = Date.now()) => !touched && !hidden && cachedAt != null && now - cachedAt >= AUTO_MIN_AGE_MS;

// ¿Se ofrece instalar? prefs = lo guardado en store 'pwa'. Nunca en la primera visita ni ya instalada ni si dijo que no.
export const SNOOZE_MS = 14 * DAY;
export function installOffer({ prefs = {}, standalone = false, canPrompt = false, ios = false }, now = Date.now()) {
  if (standalone || prefs.installNever || (prefs.visits ?? 0) < 2) return null;
  if (prefs.installLater && now - prefs.installLater < SNOOZE_MS) return null;
  return canPrompt ? 'prompt' : ios ? 'ios' : null;
}
// Safari de iPhone/iPad (el único navegador de iOS que instala desde Compartir → Añadir a pantalla de inicio).
export const isIosSafari = (ua, touchPoints = 0) => (/iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);

// ---------- interfaz ----------
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

// Pila fija abajo a la izquierda: la píldora de estado y, debajo, la tarjeta de aviso.
let stackEl = null;
const stack = () => (stackEl ??= document.body.appendChild(el('div', { className: 'pwa-stack' })));

function initStatus() {
  const status = createDataStatus();
  let touched = false, applying = false, autoDone = false, own = false, settle;
  const text = el('span');
  const btn = el('button', { type: 'button', className: 'pwa-status-btn', textContent: 'Actualizar', hidden: true });
  const dot = el('i');
  dot.setAttribute('aria-hidden', 'true');
  const pill = el('div', { className: 'pwa-status', hidden: true }, dot, text, btn);
  pill.setAttribute('role', 'status');
  stack().prepend(pill);

  const paint = () => {
    const s = status.summary({ online: navigator.onLine });
    pill.hidden = !s.kind;
    pill.dataset.kind = s.kind ?? '';
    btn.hidden = s.kind !== 'updated';
    const t = statusText(s);
    if (text.textContent !== t) text.textContent = t;
  };
  // Trae lo nuevo a la caché en memoria de api.js (misma URL = misma clave) y vuelve a montar la vista abierta.
  const apply = async () => {
    if (applying) return;
    applying = true;
    await Promise.all(status.urls('updated').map((u) => get(u, {}, { fresh: true }).catch(() => {})));
    applying = false;
    own = true;
    window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL: location.href, newURL: location.href }));
    own = false;
  };
  btn.addEventListener('click', apply);

  navigator.serviceWorker.addEventListener('message', (e) => {
    const d = e.data;
    if (d?.type !== 'oddsy-data') return;
    status.note(d);
    window.dispatchEvent(new CustomEvent('oddsy:data', { detail: { state: d.state, url: d.url, cachedAt: d.cachedAt } }));
    // Una vista pide varios datos a la vez: se espera a que dejen de llegar respuestas para refrescarla una sola vez.
    clearTimeout(settle);
    settle = setTimeout(() => {
      const s = status.summary({ online: navigator.onLine });
      if (s.kind === 'updated' && !autoDone && autoApply({ cachedAt: s.cachedAt, touched, hidden: document.hidden })) { autoDone = true; apply(); } else paint();
    }, SETTLE_MS);
  });
  window.addEventListener('hashchange', () => {
    status.reset();
    if (!own) { touched = false; autoDone = false; } // navegación de verdad, no el refresco propio
    paint();
  });
  window.addEventListener('offline', paint);
  window.addEventListener('online', () => { status.backOnline(); paint(); });
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchmove']) window.addEventListener(ev, () => { touched = true; }, { passive: true, capture: true });
  setInterval(() => { if (!pill.hidden) paint(); }, 30_000); // «hace 5 min» avanza solo
  paint();
}

// Tarjeta de aviso abajo (una a la vez): versión nueva o instalar.
let card = null;
function showCard({ id, title, body, actions, onClose }) {
  if (card) { if (card.dataset.id === id) return; if (card.dataset.id === 'update') return; card.remove(); }
  const close = el('button', { type: 'button', className: 'icon-btn sm pwa-card-x', textContent: '✕' });
  close.setAttribute('aria-label', 'Cerrar');
  const buttons = actions.map(({ label, primary, run }) => {
    const b = el('button', { type: 'button', className: `btn${primary ? ' btn-primary' : ''}`, textContent: label });
    b.addEventListener('click', run);
    return b;
  });
  card = el('section', { className: 'pwa-card' }, el('h2', { id: `pwa-${id}-t`, textContent: title }), el('p', { textContent: body }), el('div', { className: 'pwa-card-actions' }, ...buttons), close);
  card.dataset.id = id;
  card.setAttribute('aria-labelledby', `pwa-${id}-t`);
  close.addEventListener('click', () => { hideCard(id); onClose?.(); });
  stack().append(card);
}
function hideCard(id) {
  if (card?.dataset.id !== id) return;
  card.remove();
  card = null;
}

// Primera visita: el service worker toma el control con la vista ya cargada, así que sus datos no pasaron por él. Se
// vuelven a pedir una vez (el servidor los tiene en caché) para que queden guardados y Oddsy abra sin conexión desde ya.
function warmFirstVisit() {
  if (navigator.serviceWorker.controller) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const seen = new Set(performance.getEntriesByType('resource').map((r) => new URL(r.name)).filter((u) => u.origin === location.origin && u.pathname.startsWith('/api/')).map((u) => u.pathname + u.search));
    for (const u of seen) fetch(u).catch(() => {});
  }, { once: true });
}

// Versión nueva: el service worker nuevo espera a que la persona toque «Actualizar» (o cierre Oddsy).
async function initUpdates() {
  const reg = await navigator.serviceWorker.ready.then(() => navigator.serviceWorker.getRegistration());
  if (!reg) return;
  let asked = false;
  const offer = () => {
    if (!reg.waiting || !navigator.serviceWorker.controller) return; // primera instalación: no hay nada que relevar
    showCard({
      id: 'update', title: 'Hay una versión nueva de Oddsy', body: 'Actualiza para ver las últimas mejoras. Tarda un segundo.',
      actions: [{ label: 'Actualizar', primary: true, run: () => { asked = true; reg.waiting?.postMessage({ type: 'skip-waiting' }); } }],
    });
  };
  const track = (w) => w?.addEventListener('statechange', () => { if (w.state === 'installed') setTimeout(offer, 500); }); // 500 ms: si tomó el control sola, ya no espera
  offer();
  track(reg.installing);
  reg.addEventListener('updatefound', () => track(reg.installing));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload(); else hideCard('update'); });
  // Oddsy instalada puede pasar días abierta: al volver a ella se revisa si hay versión nueva (como mucho una vez por hora).
  let checked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < HOUR) return;
    checked = Date.now();
    reg.update().catch(() => {});
  });
}

function initInstall() {
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const prefs = () => store.get('pwa') ?? {};
  const save = (patch) => store.set('pwa', { ...prefs(), ...patch });
  let counted = false; // una visita = una sesión de pestaña
  try { counted = !!sessionStorage.getItem('oddsy.visit'); sessionStorage.setItem('oddsy.visit', '1'); } catch { /* bloqueado: cuenta cada carga */ }
  if (!counted) save({ visits: (prefs().visits ?? 0) + 1 });
  let deferred = null;
  const never = () => { save({ installNever: true }); hideCard('install'); };
  const later = () => save({ installLater: Date.now() });
  const offer = () => {
    const kind = installOffer({ prefs: prefs(), standalone: standalone(), canPrompt: !!deferred, ios: isIosSafari(navigator.userAgent, navigator.maxTouchPoints) });
    if (kind === 'prompt') showCard({
      id: 'install', title: 'Instala Oddsy como app', body: 'Abre más rápido, a pantalla completa y con lo último que viste aunque no tengas señal.', onClose: later,
      actions: [
        { label: 'Instalar', primary: true, run: async () => {
          hideCard('install');
          deferred.prompt();
          const { outcome } = await deferred.userChoice.catch(() => ({}));
          deferred = null;
          if (outcome !== 'accepted') later();
        } },
        { label: 'No mostrar más', run: never },
      ],
    });
    else if (kind === 'ios') showCard({
      id: 'install', title: 'Instala Oddsy en tu iPhone', body: 'Toca Compartir en Safari y elige «Añadir a pantalla de inicio». Así abre a pantalla completa y puede avisarte de tus apuestas.', onClose: later,
      actions: [{ label: 'No mostrar más', run: never }],
    });
  };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // sin la barra del navegador: la invitación es la tarjeta, cuando toca
    deferred = e;
    offer();
  });
  window.addEventListener('appinstalled', () => { deferred = null; save({ installNever: true }); hideCard('install'); });
  setTimeout(offer, 4000); // iOS no avisa con un evento: se ofrece con la vista ya cargada
}

// El color de la barra del sistema sigue al fondo del tema (claro u oscuro, del sistema o forzado con data-theme).
function initThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const sync = () => {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    const probe = el('i', { style: `display:none;color:${bg || '#000'}` }); // resuelve var() y color-mix a un color concreto
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    if (color && meta.content !== color) meta.content = color;
  };
  sync();
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', sync);
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
}

if (typeof document !== 'undefined') {
  initThemeColor();
  initInstall();
  if ('serviceWorker' in navigator) {
    initStatus();
    warmFirstVisit();
    initUpdates().catch(() => {});
  }
}

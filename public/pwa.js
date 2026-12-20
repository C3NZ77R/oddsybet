// Lo que hace de Oddsy una app en el celular, fuera de las vistas: aviso de versión nueva, aviso sin conexión, número en
// el ícono, vibración, pantalla encendida, deslizar para recargar, tema, recordatorio de tiempo de uso y el puente con
// el service worker (lo que sw.js necesita saber con la app cerrada: el celular de los avisos y la última liga).
import { store } from './store.js';
import { settings, dataSaverOn } from './prefs.js';

const sw = () => navigator.serviceWorker;

// ---------- puente con el service worker ----------
async function tellSw(msg) {
  const reg = await sw()?.ready.catch(() => null);
  reg?.active?.postMessage(msg);
}
const syncKv = (key) => tellSw({ type: 'kv', key, value: store.get(key) });

/** Encola una petición para mandarla cuando vuelva la red (Background Sync en sw.js). */
export const queueRequest = (request) => tellSw({ type: 'outbox', request });

// ---------- versión nueva ----------
// sw.js nuevo queda esperando (sin skipWaiting) hasta que la persona toca «Actualizar»: así no se mezclan módulos de
// dos despliegues en la misma pestaña.
function watchUpdates(onUpdate) {
  if (!sw()) return;
  let reloading = false;
  const hadController = !!sw().controller; // la primera instalación también cambia de controlador: ahí no se recarga
  sw().addEventListener('controllerchange', () => { if (!reloading && hadController) { reloading = true; location.reload(); } });
  sw().getRegistration().then((reg) => {
    if (!reg) return;
    const offer = (w) => w && onUpdate(() => w.postMessage({ type: 'SKIP_WAITING' }));
    if (reg.waiting && sw().controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && sw().controller) offer(w); });
    });
    // Una app instalada puede quedar abierta días: busca versión nueva al volver a ella (como mucho cada hora).
    let last = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - last > 3_600_000) { last = Date.now(); reg.update().catch(() => {}); }
    });
  }).catch(() => {});
}

// ---------- barra de estado (versión nueva / sin conexión) ----------
function bar(id, html) {
  let el = document.getElementById(id);
  if (!html) { el?.remove(); return null; }
  if (!el) {
    el = Object.assign(document.createElement('div'), { id, className: 'app-bar', role: 'status' });
    document.body.append(el);
  }
  el.innerHTML = html;
  return el;
}

// ---------- número en el ícono ----------
/** Apuestas en juego en el ícono de la app (Badging API); 0 lo borra. */
export function setBadge(n) {
  if (!('setAppBadge' in navigator)) return;
  (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}

// ---------- vibración ----------
const PATTERNS = { tap: 12, add: [10, 40, 18], win: [30, 60, 30, 60, 90], error: [60, 40, 60] };
/** Vibración corta si la persona no la apagó en Ajustes y el equipo la tiene. */
export function buzz(kind = 'tap') {
  if (!settings().haptics || !navigator.vibrate) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && kind !== 'win') return;
  try { navigator.vibrate(PATTERNS[kind] ?? PATTERNS.tap); } catch { /* sin permiso: nada */ }
}

// ---------- pantalla encendida ----------
/** Mantiene la pantalla encendida mientras la vista esté abierta (En vivo, Estadio). Devuelve la función que la suelta. */
export function keepAwake() {
  if (!navigator.wakeLock) return () => {};
  let lock = null, done = false;
  const take = async () => {
    if (done || document.visibilityState !== 'visible') return;
    try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; } // batería baja: el sistema lo niega
  };
  const again = () => { if (!lock || lock.released) take(); }; // el sistema lo suelta al salir de la app
  take();
  document.addEventListener('visibilitychange', again);
  return () => {
    done = true;
    document.removeEventListener('visibilitychange', again);
    lock?.release().catch(() => {});
  };
}

// ---------- deslizar hacia abajo para recargar ----------
// Solo arriba de todo, con un dedo y en pantallas táctiles. En la app instalada no hay recarga del navegador.
const PULL = 72;
function pullToRefresh(onRefresh) {
  if (!('ontouchstart' in window)) return;
  let y0 = null, dy = 0, busy = false;
  const ind = Object.assign(document.createElement('div'), { className: 'ptr', ariaHidden: 'true' });
  ind.innerHTML = '<i></i>';
  document.body.append(ind);
  const reset = () => { y0 = null; dy = 0; ind.style.setProperty('--ptr', '0'); ind.classList.remove('ready'); };
  addEventListener('touchstart', (e) => {
    if (busy || e.touches.length !== 1 || window.scrollY > 0 || e.target.closest('.slip, .chat, [data-no-ptr], input, textarea, select')) return;
    y0 = e.touches[0].clientY;
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (window.scrollY > 0) return reset();
    ind.style.setProperty('--ptr', String(Math.min(1, dy / PULL)));
    ind.classList.toggle('ready', dy >= PULL);
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (y0 == null) return;
    const go = dy >= PULL;
    reset();
    if (!go) return;
    busy = true;
    ind.classList.add('busy');
    buzz('tap');
    try { await onRefresh(); } finally { busy = false; ind.classList.remove('busy'); }
  });
  addEventListener('touchcancel', reset);
}

// ---------- tema ----------
const dark = globalThis.matchMedia?.('(prefers-color-scheme: dark)'); // globalThis: el módulo también se importa en Node (tests)
export function applyTheme(s = settings()) {
  const light = s.theme === 'light' || (s.theme === 'system' && dark && !dark.matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f4f6f8' : '#000000');
  document.documentElement.classList.toggle('saver', dataSaverOn(s));
}

// ---------- recordatorio de tiempo de uso ----------
// Cuenta solo el tiempo con la app a la vista; avisa cada sessionMins minutos (0 = apagado).
function sessionReminder(toast) {
  let used = 0, since = document.visibilityState === 'visible' ? Date.now() : null, warned = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') since = Date.now();
    else if (since) { used += Date.now() - since; since = null; }
  });
  setInterval(() => {
    const mins = settings().sessionMins;
    if (!mins || since == null) return;
    const total = (used + Date.now() - since) / 60_000, n = Math.floor(total / mins);
    if (n > warned) {
      warned = n;
      toast(`Llevas ${Math.round(total)} minutos en Oddsy. Una pausa ayuda a decidir con cabeza fría.`);
    }
  }, 30_000);
}

/**
 * Arranque desde app.js. toast: el aviso del shell; refresh: vuelve a pintar la vista abierta.
 */
export function initPwa({ toast, refresh }) {
  applyTheme();
  store.on('settings', () => applyTheme());
  dark?.addEventListener('change', () => applyTheme());
  navigator.connection?.addEventListener?.('change', () => applyTheme());

  watchUpdates((apply) => {
    const el = bar('appUpdate', '<span>Hay una versión nueva de Oddsy.</span><button type="button" class="btn sm btn-primary">Actualizar</button>');
    el.querySelector('button').addEventListener('click', () => { el.querySelector('button').disabled = true; apply(); });
  });

  const offline = () => bar('appOffline', navigator.onLine ? '' : '<span>Sin conexión: ves lo último que se guardó.</span>');
  addEventListener('online', () => { offline(); toast('Volvió la conexión.'); refresh(); });
  addEventListener('offline', offline);
  offline();
  // api.js: la respuesta vino de la copia del service worker (sin red aunque navigator.onLine diga que sí).
  addEventListener('oddsy:fresh', () => { if (navigator.onLine) offline(); });
  addEventListener('oddsy:offline', (e) => bar('appOffline', `<span>Sin conexión: datos guardados${e.detail ? ` de las ${new Date(e.detail).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}` : ''}.</span>`));

  for (const k of ['track', 'league']) { syncKv(k); store.on(k, () => syncKv(k)); }

  // Precarga de los picks del día con la app cerrada (Chrome en Android, app instalada y usada a menudo).
  sw()?.ready.then(async (reg) => {
    if (!reg.periodicSync) return;
    const st = await navigator.permissions?.query({ name: 'periodic-background-sync' }).catch(() => null);
    if (st?.state === 'granted') await reg.periodicSync.register('oddsy-picks', { minInterval: 6 * 3_600_000 }).catch(() => {});
  }).catch(() => {});

  pullToRefresh(refresh);
  sessionReminder(toast);
}

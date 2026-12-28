// Este celular: su identidad ante /api/track/* (la misma que guarda la versión anterior en public/track.js, clave
// 'oddsy.track') y el permiso de notificaciones. No es la cuenta: los avisos llegan al celular que los pidió, con o sin sesión.
//   soporte() → 'ok' (se pueden activar o ya lo están) · 'instala' (iPhone: solo con la app en la pantalla de inicio) · 'negado' · 'no'
//               · 'app' (la app de Android: todavía no recibe notificaciones; harían falta las de Firebase)
//   listo() → este celular ya recibe notificaciones · await activa() · await pide('POST', 'avisos', {…}) · await prueba()
const K = 'oddsy.track';
const lee = () => { try { const t = JSON.parse(localStorage.getItem(K) || 'null'); return t?.deviceId && t?.secret ? t : null; } catch { return null; } };
let mem = null; // sin almacenamiento (modo privado) dura lo que dure la pestaña
export const dispositivo = () => lee() ?? mem;
function guarda(t) {
  mem = t; try { localStorage.setItem(K, JSON.stringify(t)); } catch { /* queda en memoria */ }
  navigator.serviceWorker?.ready.then((r) => r.active?.postMessage({ type: 'kv', key: 'track', value: t })).catch(() => {}); // lo usa «Silenciar» de la notificación (sw.js)
}

const ios = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
export function soporte() {
  if (globalThis.oddsyApp) return 'app';
  if (ios() && !instalada()) return 'instala'; // en iPhone las notificaciones solo existen en la app instalada (iOS 16.4 o más)
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) return 'no';
  return Notification.permission === 'denied' ? 'negado' : 'ok';
}
export const listo = () => Boolean(dispositivo()) && soporte() === 'ok' && Notification.permission === 'granted';

export const APARATO = globalThis.matchMedia?.('(pointer:coarse)').matches ? 'celular' : 'computador'; // para decir «Este celular suena» solo donde es verdad
const falla = (m, x) => Object.assign(new Error(m), x);
export async function pide(method, ruta, cuerpo, { espera = 30_000 } = {}) {
  const t = dispositivo(); let r;
  try {
    r = await fetch(`/api/track/${ruta}`, { method, cache: 'no-store', signal: AbortSignal.timeout(espera), headers: { ...(t && { 'x-device-id': t.deviceId, 'x-device-secret': t.secret }), ...(cuerpo !== undefined && { 'content-type': 'application/json' }) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  } catch { throw falla('Sin conexión. Revisa tu internet e intenta de nuevo.', { red: true }); }
  if (r.status === 204) return null;
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && t) guarda(null); // el servidor ya no conoce este celular: se activa de nuevo
  if (!r.ok) throw falla(d.error || 'No pudimos completar la operación. Intenta de nuevo.', { status: r.status });
  return d;
}

const bytes = (b64url) => Uint8Array.from(atob(b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4)), (c) => c.charCodeAt(0));
const plataforma = () => (ios() ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'otro');
// Se llama desde un toque: iPhone solo muestra el permiso dentro del gesto, por eso va antes de cualquier espera.
// Lanza Error con .motivo: 'negado' | 'sin-permiso' | 'servidor' | 'red'.
export async function activa() {
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') throw falla(permiso === 'denied' ? `Este ${APARATO} tiene bloqueadas las notificaciones de Oddsy.` : 'No diste el permiso de notificaciones.', { motivo: permiso === 'denied' ? 'negado' : 'sin-permiso' });
  try {
    const { publicKey } = await pide('GET', 'vapid');
    await navigator.serviceWorker.register('/sw.js'); const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
    const cuerpo = { subscription: sub.toJSON(), platform: plataforma(), para: 'avisos' };
    if (dispositivo()) { try { await pide('POST', 'device', cuerpo); return; } catch (e) { if (e.status !== 401) throw e; } } // el 401 ya borró el viejo: se registra de nuevo
    guarda(await pide('POST', 'device', cuerpo).then(({ deviceId, secret }) => ({ deviceId, secret })));
  } catch (e) { throw falla(e.status || e.red ? e.message : 'Este navegador no dejó activar las notificaciones.', { motivo: e.red ? 'red' : 'servidor', status: e.status }); }
}
export const prueba = () => pide('POST', 'prueba', {});

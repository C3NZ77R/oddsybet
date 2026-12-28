// Medición real en los celulares (RUM): LCP, CLS, INP y TTFB con PerformanceObserver (sin librerías), y los errores de
// JavaScript que se le escapan a la app. Se mandan con sendBeacon al ocultar la página: /api/rum (1 de cada 5 visitas)
// y /api/errors (máx. 5 por visita). Sin datos personales: ruta sin query, tipo de conexión y si la app está instalada.
const RUM_SAMPLE = 0.2, MAX_ERRORS = 5;

/** Ruta sin datos: en la clásica, el hash hasta la vista (#/nba/props/123?x → #/nba/props); en Oddsy 2.0, solo el nombre de la
 *  pantalla (#partido-epl-740123 → #partido): lo que sigue puede ser lo que la persona escribió. */
export const routeOf = (hash) => {
  const h = String(hash ?? '');
  return !h || h.startsWith('#/') ? h.split('?')[0].split('/').slice(0, 3).join('/') || '#/' : /^#[a-z]+(?=-|$)/.exec(h)?.[0] ?? '#otra';
};
/** Un mensaje de error sin correos ni lo que vaya después de ? o # en una dirección. */
export const sinDatos = (s) => String(s ?? '').replace(/[^\s@/]+@[^\s@/]+\.\w+/g, '(correo)').replace(/([?#])[^\s:)'"]+/g, '$1…');

/** INP aproximado: la interacción más lenta (percentil 98 si hay muchas), como hace web-vitals. */
export function inpOf(durations) {
  const d = [...durations].sort((a, b) => b - a);
  return d.length ? d[Math.min(d.length - 1, Math.floor(d.length / 50))] : null;
}

function observe(type, fn, opts = {}) {
  try {
    const po = new PerformanceObserver((l) => l.getEntries().forEach(fn));
    po.observe({ type, buffered: true, ...opts });
  } catch { /* el navegador no lo mide */ }
}

/** @param {{ sample?: number | (() => any) }} [opts] sample: fracción o función que la trae (flag remoto) */
export function initVitals({ sample = RUM_SAMPLE } = {}) {
  if (typeof PerformanceObserver === 'undefined' || !navigator.sendBeacon) return;
  const base = () => ({
    route: routeOf(location.hash || (location.pathname === '/' ? '#hoy' : '')), // / sin hash es la portada de la 2.0
    standalone: matchMedia('(display-mode: standalone)').matches,
    net: /** @type {any} */ (navigator).connection?.effectiveType ?? null,
    w: innerWidth,
  });

  // ---------- errores ----------
  let sent = 0;
  const report = (message, stack) => {
    if (sent++ >= MAX_ERRORS) return;
    const body = { ...base(), message: sinDatos(message).slice(0, 300), stack: sinDatos(stack).slice(0, 1500), at: new Date().toISOString() };
    navigator.sendBeacon('/api/errors', new Blob([JSON.stringify(body)], { type: 'application/json' }));
  };
  addEventListener('error', (e) => report(e.message, e.error?.stack ?? `${e.filename}:${e.lineno}:${e.colno}`));
  addEventListener('unhandledrejection', (e) => report(e.reason?.message ?? e.reason, e.reason?.stack));

  // ---------- Web Vitals ----------
  // La fracción de visitas medidas viene del flag remoto rum_sample (/api/config); sin él, la de por defecto.
  Promise.resolve(typeof sample === 'function' ? sample() : sample).catch(() => RUM_SAMPLE).then((rate) => {
    if (Math.random() < (Number.isFinite(Number(rate)) ? Number(rate) : RUM_SAMPLE)) measure(base);
  });
}

function measure(base) {
  const m = { lcp: null, cls: 0, inp: null, ttfb: null };
  const inter = new Map(); // interactionId → duración
  observe('largest-contentful-paint', (e) => { m.lcp = Math.round(e.startTime); });
  observe('layout-shift', (e) => { if (!e.hadRecentInput) m.cls += e.value; });
  observe('event', (e) => { if (e.interactionId) inter.set(e.interactionId, Math.max(inter.get(e.interactionId) ?? 0, e.duration)); }, { durationThreshold: 40 });
  observe('navigation', (e) => { m.ttfb = Math.round(e.responseStart); });
  let done = false;
  addEventListener('visibilitychange', () => {
    if (done || document.visibilityState !== 'hidden') return;
    done = true;
    const body = { ...base(), lcp: m.lcp, cls: Math.round(m.cls * 1000) / 1000, inp: inpOf(inter.values()), ttfb: m.ttfb };
    navigator.sendBeacon('/api/rum', new Blob([JSON.stringify(body)], { type: 'application/json' }));
  });
}

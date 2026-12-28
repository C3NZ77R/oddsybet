// Lo que la app necesita del service worker (sw.js): avisar que hay una versión nueva, que no hay conexión o que los datos
// son una copia guardada, y abrir la pantalla de un aviso del celular. La versión nueva espera a que la persona la acepte
// (o a que cierre Oddsy del todo): así nunca se mezclan módulos de dos publicaciones.
import { h, hora, diaISO, fecha } from './base.js';

const sw = () => navigator.serviceWorker;
// Franja debajo de la cabecera, en el flujo (no tapa nada). Una por asunto.
export function franja(id, texto, boton, alTocar) {
  let caja = document.querySelector('.franjas');
  if (!caja) { caja = document.createElement('div'); caja.className = 'franjas'; caja.setAttribute('role', 'status'); document.querySelector('main').prepend(caja); }
  let f = caja.querySelector(`[data-f="${id}"]`);
  if (!texto) { f?.remove(); return; }
  if (!f) { f = document.createElement('p'); f.dataset.f = id; caja.append(f); }
  f.innerHTML = h`<span>${texto}</span>${boton ? h`<button type="button" class="boton chico" data-si>${boton}</button>` : ''}<button type="button" class="ico" data-no aria-label="Cerrar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;
  f.querySelector('[data-si]')?.addEventListener('click', (e) => { e.currentTarget.disabled = true; if (id === 'version') e.currentTarget.textContent = 'Actualizando…'; alTocar(); });
  f.querySelector('[data-no]').addEventListener('click', () => f.remove());
}

function versiones() {
  const teniaControl = Boolean(sw().controller); let recargando = false; // la primera instalación también cambia de controlador: ahí no se recarga
  let callada = false;
  sw().addEventListener('controllerchange', () => { if (teniaControl && !callada && !recargando) { recargando = true; location.reload(); } });
  // La primera vez todavía no hay registro: entrada.js lo hace después de cargar la página.
  sw().getRegistration().then((reg) => reg ?? self.oddsyRegistro).then(async (reg) => {
    if (!reg) return;
    // Quien venía de la app anterior: su service worker («oddsy-api» es su caché) pidió esta página a la red, así que ya es la
    // nueva completa. El relevo entra sin preguntar y sin recargar.
    const anterior = await caches.has('oddsy-api').catch(() => false);
    const ofrece = (w) => { if (anterior) { callada = true; w.postMessage({ type: 'SKIP_WAITING' }); } else pregunta(w); };
    const pregunta = (w) => franja('version', 'Hay una versión nueva de Oddsy.', 'Actualizar', () => w.postMessage({ type: 'SKIP_WAITING' }));
    if (reg.waiting && sw().controller) ofrece(reg.waiting);
    const sigue = (w) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && sw().controller) ofrece(w); });
    sigue(reg.installing); // empezó a instalarse antes de llegar aquí
    reg.addEventListener('updatefound', () => sigue(reg.installing));
    // La app instalada puede quedar abierta días: al volver a ella busca versión nueva (como mucho cada hora).
    let ultima = Date.now();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - ultima > 36e5) { ultima = Date.now(); reg.update().catch(() => {}); } });
  }).catch(() => {});
}

let reloj;
const copia = (at) => { // las respuestas viven 60 s en memoria (base.js): después, la pantalla vuelve a pedir
  const t = Date.parse(at ?? ''), de = Number.isNaN(t) ? '' : ` ${diaISO(t) === diaISO(Date.now()) ? `de las ${hora(t)}` : `del ${fecha(t)}, ${hora(t)}`}`;
  franja('red', `${navigator.onLine ? 'No pudimos traer lo último' : 'Sin conexión'}: ves los datos guardados${de}.`.replace('m..', 'm.'));
  clearTimeout(reloj); reloj = setTimeout(() => { if (navigator.onLine) franja('red'); }, 6e4);
};

export function vigila() {
  const red = () => { if (!navigator.onLine) franja('red', 'Sin conexión: ves lo último que se guardó.'); };
  addEventListener('offline', red); red();
  addEventListener('oddsy:copia', (e) => copia(e.detail)); // app de Android (nativa.js)
  addEventListener('online', () => { franja('red'); document.querySelector('#pantalla [data-otra], #pantalla [data-reintenta]')?.click(); });
  if (!sw() || self.oddsyApp) return;
  sw().addEventListener('message', ({ data }) => {
    if (data?.type === 'copia') copia(data.at);
    else if (data?.type === 'open') { const u = new URL(data.url, location.origin); if (u.origin === location.origin && u.hash) location.hash = u.hash; }
  });
  if (self.oddsyCopia !== undefined) copia(self.oddsyCopia); // llegó antes que este módulo
  versiones();
  // Con la app instalada, Android deja traer las jugadas del día antes de abrirla.
  sw().ready.then(async (reg) => {
    const p = reg.periodicSync && await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (p?.state === 'granted') await reg.periodicSync.register('oddsy-picks', { minInterval: 6 * 36e5 });
  }).catch(() => {});
}

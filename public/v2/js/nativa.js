// Solo en la app de Android (movil/): app.js lo carga antes de pedir datos. Hace que abra al instante y se sienta del celular:
//   · datos(): muestra lo último guardado de hoy mientras llega lo nuevo, y repinta cuando llega (o ofrece verlo).
//   · el botón atrás, compartir, guardar archivos y las páginas legales encima de la app.
// Habla con la parte nativa por Capacitor (OddsyPlugin.java, plugins App y Share). Sin ella (WebView viejo) todo sigue igual.
import { usaCopias, renueva, diaISO, brindis } from './base.js';
import { franja } from './version.js';

const cap = self.Capacitor, llama = (plugin, metodo, datos = {}) => cap?.nativePromise ? cap.nativePromise(plugin, metodo, datos) : Promise.reject(new Error('sin app'));

// ── copias ──
const CAJA = 'oddsy-app-1', TOPE = 80, VALE = 12 * 36e5, EN_VIVO = /^\/api\/app\/marcadores/;
const caja = () => caches.open(CAJA);
async function lee(url) { try { const r = await (await caja()).match(url); return r ? { at: Number(r.headers.get('x-at')), texto: await r.text() } : null; } catch { return null; } }
async function guarda(url, texto) {
  try {
    const c = await caja(); await c.delete(url); // al final de la fila: se borran las que hace más no se piden
    await c.put(url, new Response(texto, { headers: { 'content-type': 'application/json', 'x-at': String(Date.now()) } }));
    const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - TOPE))) await c.delete(x);
  } catch { /* sin espacio: la app sigue, solo que no abre al instante */ }
}
export const deHoy = (at, ahora = Date.now()) => ahora - at < VALE && ahora >= at && diaISO(at) === diaISO(ahora);
let enCamino = 0, cambio = false, alCambiar = () => {};
const avisaCopia = (at) => dispatchEvent(new CustomEvent('oddsy:copia', { detail: new Date(at).toISOString() }));
const nuestro = (e) => e?.status && e.status < 500; // un 404 es una respuesta; sin red o con el servidor caído vale la copia
export async function copias(url, baja, fresco) {
  if (EN_VIVO.test(url)) return baja();
  const antes = lee(url), red = baja().then(async (d) => { const texto = JSON.stringify(d), v = await antes; guarda(url, texto); return { d, igual: v?.texto === texto }; });
  red.catch(() => {}); // se atiende abajo, después de leer la copia
  const ya = await antes;
  if (!ya) return (await red).d;
  if (fresco || !deHoy(ya.at)) {
    try { return (await red).d; } catch (e) { if (nuestro(e)) throw e; avisaCopia(ya.at); return JSON.parse(ya.texto); }
  }
  enCamino++;
  red.then(({ d, igual }) => { renueva(url, d); cambio ||= !igual; }, (e) => { if (!nuestro(e)) avisaCopia(ya.at); })
    .finally(() => { if (--enCamino || !cambio) return; cambio = false; alCambiar(); }); // de una vez, cuando llegó todo
  return JSON.parse(ya.texto);
}
if (self.caches) usaCopias(copias);

// ── la app ──
const compartir = (d = {}) => llama('Share', 'share', { title: d.title, text: d.text, url: d.url, dialogTitle: 'Compartir' }).then(() => {}, (e) => { throw /cancel/i.test(e?.message ?? '') ? new DOMException('Cancelado', 'AbortError') : e; });
/** Guarda un archivo de texto donde la persona elija. */
async function archivo(nombre, texto, tipo = 'application/json') {
  try { if ((await llama('Oddsy', 'guarda', { nombre, texto, tipo })).ok) brindis('Archivo guardado'); } catch { brindis('No pudimos guardar el archivo'); }
}
async function misDatos(url, nombre) {
  brindis('Preparando tu archivo…');
  try {
    const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' }), texto = await r.text();
    if (r.ok) await archivo(nombre || 'oddsy-mis-datos.json', texto); else brindis(JSON.parse(texto).error || 'No pudimos preparar tus datos');
  } catch { brindis('Sin conexión. Revisa tu internet e intenta de nuevo.'); }
}

export function inicia({ repinta, ruta }) {
  // Datos nuevos: si la persona todavía no ha tocado nada, cambian solos; si ya está leyendo, ella decide.
  let toco = false;
  const escribe = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
  const quieta = () => !toco && scrollY < 200 && !document.querySelector('dialog[open]') && !escribe();
  addEventListener('pointerdown', () => { toco = true; }, { capture: true, passive: true });
  addEventListener('hashchange', () => { toco = false; cambio = false; franja('frescos'); });
  alCambiar = () => { if (quieta()) repinta(); else franja('frescos', 'Llegaron datos más nuevos.', 'Ver', () => { franja('frescos'); toco = false; repinta(); }); };

  if (location.search === '?de=cuenta') history.replaceState(null, '', `/${location.hash}`); // Navegador.java lo pone al volver de entrar
  if (!cap?.nativePromise) return;
  self.oddsyGuarda = archivo;
  document.querySelector('.pie .mapa')?.remove(); // los enlaces a las páginas para buscadores (lib/web): aquí sobran
  // Con el teclado abierto la ventana se encoge: la barra de abajo le quita espacio a lo que se escribe (.teclado, base.css).
  let ancho = innerWidth, alto = innerHeight;
  addEventListener('resize', () => { if (innerWidth !== ancho) { ancho = innerWidth; alto = 0; } alto = Math.max(alto, innerHeight); document.documentElement.classList.toggle('teclado', escribe() && innerHeight < alto * 0.75); });
  if (!navigator.share) Object.defineProperty(navigator, 'share', { value: compartir, configurable: true });
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]'); if (!a || a.origin !== location.origin) return;
    if (a.hasAttribute('download')) { e.preventDefault(); misDatos(a.href, a.download); } else if (a.target === '_blank' || paginaWeb(a.pathname)) { e.preventDefault(); llama('Oddsy', 'abre', { url: a.href }).catch(() => { location.href = a.href; }); }
  }, true);
  // Atrás: cierra lo que esté abierto, vuelve a la pantalla anterior y, en Hoy, sale sin cerrar la app.
  cap.addListener('App', 'backButton', ({ canGoBack } = {}) => {
    const d = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (d) { if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close(); return; }
    if (['hoy', 'bienvenida', 'pausa'].includes(ruta().n)) llama('App', 'minimizeApp').catch(() => {});
    else if (canGoBack) history.back(); else location.replace('#hoy');
  });
}
/** Las páginas que arma el servidor (/pronosticos, /guias…) no van en el APK: se abren encima, con vuelta a la app. */
export const paginaWeb = (ruta) => ruta !== '/' && !/^\/api\/|\.\w+$/.test(ruta);
/** Quita el logo de arranque cuando la primera pantalla ya tiene algo que mostrar. Si los datos tardan, no se queda ahí: a los 1,5 s se ve la app cargando. */
let avisada = false;
export function lista() {
  if (avisada) return; avisada = true;
  const t0 = Date.now(), ve = () => { if (Date.now() - t0 < 1500 && document.querySelector('#pantalla .cargando, #pantalla [aria-busy="true"]')) setTimeout(ve, 40); else setTimeout(() => llama('Oddsy', 'lista').catch(() => {}), 40); };
  ve();
}

// Pegamento de navegación sobre router.js: pestañas en la URL, «volver» que no duplica el historial,
// la tarjeta que se expande al detalle y el scroll al ir atrás. app.js lo engancha con initNav().
import { router, parseHash, sameRoute, withParams } from './router.js';

// Grupos de pestañas con nombre propio en la URL; el resto usa su prefijo de id.
const TAB_ALIAS = { gmm: 'tab', gms: 'panel' };

// Pestaña → parámetro de la URL. Vale con ids «{grupo}-t-{pestaña}» (games.js) o con data-url-param en el
// tablist y data-url-value en cada pestaña. La primera pestaña es el valor por defecto: no se escribe.
export function tabParam({ id = '', index = 0, listParam = null, value = null } = {}) {
  const m = /^(.+?)-t-(.+)$/.exec(id);
  const name = listParam || (m ? TAB_ALIAS[m[1]] ?? m[1] : null);
  const val = value ?? m?.[2] ?? null;
  return name && val != null ? { name, value: index === 0 ? null : val, raw: val } : null;
}
const tabsOf = (list) => [...list.querySelectorAll('[role="tab"]')].filter((t) => t.closest('[role="tablist"]') === list);
const paramOf = (tab) => {
  const list = tab.closest('[role="tablist"]');
  return list ? tabParam({ id: tab.id, index: tabsOf(list).indexOf(tab), listParam: list.dataset.urlParam, value: tab.dataset.urlValue }) : null;
};

// Tras pintar una vista: abre las pestañas que diga la URL (recargar o compartir un enlace reproduce la pantalla).
export function restoreTabs(el, params = router.getState().params) {
  for (const list of el.querySelectorAll('[role="tablist"]')) {
    for (const tab of tabsOf(list)) {
      const p = paramOf(tab);
      if (p && params[p.name] === p.raw && tab.getAttribute('aria-selected') !== 'true') tab.click();
    }
  }
}

// ---------- scroll por pantalla ----------
const scrolls = new Map(); // pantalla (sin parámetros: un filtro cambia la URL sin salir de ella) → scrollY al salir
const screen = (hash) => withParams(hash, {});
export const saveScroll = (hash, y = window.scrollY) => { if (hash) scrolls.set(screen(hash), y); };
export const savedScroll = (hash) => scrolls.get(screen(hash)) ?? 0;

// ---------- tarjeta → detalle ----------
let pressed = null;
// La tarjeta desde la que se abrió `hash` hace un instante (para expandirla), o null.
export function heroFor(hash) {
  const p = pressed;
  pressed = null;
  return p && p.card.isConnected && Date.now() - p.at < 1500 && sameRoute(parseHash(p.hash), parseHash(hash)) ? p.card : null;
}

const plain = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function initNav(view) {
  try { history.scrollRestoration = 'manual'; } catch { /* el scroll lo repone app.js al volver */ }
  // Captura: antes de que el enlace cambie el hash.
  view.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#/"]');
    if (!a || !plain(e)) return;
    const card = a.closest('[data-vt-card], .gm-card');
    pressed = card ? { card, hash: a.getAttribute('href'), at: Date.now() } : null;
    // «← Partidos» cuando se llegó desde esa lista: es un atrás de verdad (la lista conserva fecha, filtros y scroll).
    if (a.matches('[data-back], .gm-back, .pp-back') && router.canGoBack(a.getAttribute('href'))) {
      e.preventDefault();
      history.back();
    }
  }, true);
  // Burbuja: la vista ya cambió de pestaña; se anota en la URL sin crear entrada en el historial.
  view.addEventListener('click', (e) => {
    const tab = e.target.closest?.('[role="tab"]');
    if (!tab || tab.getAttribute('aria-selected') !== 'true') return;
    const p = paramOf(tab);
    if (p) router.setParam(p.name, p.value);
  });
}

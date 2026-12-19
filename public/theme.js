// Tema claro / oscuro. La preferencia ('light' | 'dark' | 'auto') vive en localStorage (oddsy.theme);
// 'auto' sigue al sistema (prefers-color-scheme) y no pone data-theme en <html>. El CSS está en styles.css.
// index.html aplica la preferencia guardada antes de pintar (script en <head>) para que no parpadee.
const KEY = 'oddsy.theme';
const META = { dark: '#000000', light: '#f3f5f7' }; // color de la barra del navegador: el --color-bg de cada tema

export const normTheme = (v) => (v === 'light' || v === 'dark' ? v : 'auto');
// Tema que se ve: la preferencia, o el del sistema si es 'auto'.
export const resolveTheme = (pref, systemDark) => (normTheme(pref) === 'auto' ? (systemDark ? 'dark' : 'light') : pref);
// El botón alterna lo que se VE; si el resultado coincide con el sistema se guarda 'auto' (vuelve a seguirlo).
export function toggledTheme(pref, systemDark) {
  const next = resolveTheme(pref, systemDark) === 'dark' ? 'light' : 'dark';
  return next === (systemDark ? 'dark' : 'light') ? 'auto' : next;
}

const mq = () => globalThis.matchMedia?.('(prefers-color-scheme: dark)');
const systemDark = () => mq()?.matches ?? true;
export function getTheme() {
  try { return normTheme(JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null')); } catch { return 'auto'; }
}
export const currentTheme = () => resolveTheme(getTheme(), systemDark());

function apply(pref) {
  const root = document.documentElement, seen = resolveTheme(pref, systemDark());
  if (pref === 'auto') root.removeAttribute('data-theme'); else root.dataset.theme = pref;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META[seen]);
  for (const b of document.querySelectorAll('[data-theme-toggle]')) {
    const to = seen === 'dark' ? 'claro' : 'oscuro';
    b.setAttribute('aria-label', `Cambiar a tema ${to}`);
    b.title = `Tema ${to}`;
    b.setAttribute('aria-pressed', String(seen === 'dark'));
  }
  root.dispatchEvent(new CustomEvent('themechange', { detail: { theme: seen, pref } }));
}

// setTheme('light' | 'dark' | 'auto'): guarda y aplica. Quien dibuje con colores fijos (canvas) escucha
// document.documentElement 'themechange' ({ detail: { theme, pref } }).
export function setTheme(pref) {
  const p = normTheme(pref);
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(p)); } catch { /* bloqueado: vale para esta visita */ }
  apply(p);
  return p;
}

// Conecta los botones [data-theme-toggle] y sigue al sistema mientras la preferencia sea 'auto'.
export function initTheme() {
  apply(getTheme());
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-theme-toggle]')) setTheme(toggledTheme(getTheme(), systemDark())); });
  mq()?.addEventListener?.('change', () => apply(getTheme()));
  addEventListener('storage', (e) => { if (e.key === KEY) apply(getTheme()); }); // otra pestaña lo cambió
}

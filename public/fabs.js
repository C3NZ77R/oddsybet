// Botones flotantes (boleto y chat): se esconden al bajar por la página y vuelven al subir.
// Solo pone/quita body.fabs-hide; el CSS reacciona únicamente en móvil (< 768px).

const NEAR_TOP = 80, NEAR_END = 8, MIN_MOVE = 8;

// ¿Deben quedar escondidos? y: scroll actual, lastY: último scroll contado, maxY: scroll máximo.
export function fabsHidden(hidden, y, lastY, maxY) {
  if (y < NEAR_TOP || y >= maxY - NEAR_END) return false;
  if (Math.abs(y - lastY) < MIN_MOVE) return hidden; // temblor del dedo: no cambia nada
  return y > lastY;
}

export function initFabs() {
  const fabs = () => [...document.querySelectorAll('.slip-fab, .chat-fab')];
  const set = (hide) => document.body.classList.toggle('fabs-hide', hide);
  // Con el boleto o el chat abiertos, o con foco de teclado en un botón, no se esconden
  const busy = () => fabs().some((f) => f.getAttribute('aria-expanded') === 'true' || f.matches(':focus-visible'));
  let lastY = scrollY, queued = false;
  const update = () => {
    queued = false;
    const y = scrollY, maxY = document.documentElement.scrollHeight - innerHeight;
    set(!busy() && fabsHidden(document.body.classList.contains('fabs-hide'), y, lastY, maxY));
    if (Math.abs(y - lastY) >= MIN_MOVE) lastY = y;
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('hashchange', () => set(false)); // cambio de vista: siempre visibles
  document.addEventListener('focusin', (e) => { if (e.target.closest?.('.slip-fab, .chat-fab')) set(false); });
}

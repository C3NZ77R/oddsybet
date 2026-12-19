// Transiciones entre pantallas con la View Transitions API (estilos en css/nav.css).
// Donde no existe, o con «reducir movimiento», el cambio se aplica directo: nada depende de la animación.
const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const canTransition = () => typeof document !== 'undefined' && typeof document.startViewTransition === 'function' && !reduced?.matches;

// De dónde a dónde se va → cómo se anima. hero: hay una tarjeta que se expande al detalle.
export const kindOf = ({ direction, toDetail = false, fromDetail = false, hero = false } = {}) => (hero ? 'hero'
  : direction === 'back' ? (fromDetail ? 'back' : 'tab')
  : toDetail ? 'forward' : 'tab');

let turn = 0;
// update(): cambia el DOM (puede ser async). kind: 'tab' (fundido) | 'forward' | 'back' | 'hero'.
// hero: el elemento de la pantalla que sale (la tarjeta pulsada) que crece hasta el que lleve [data-vt-hero]
// (o el esqueleto .sk-hero) en la pantalla que entra. Resuelve cuando el DOM ya cambió; true si hubo animación.
export async function transition(update, { kind = 'tab', hero = null, timeout = 500 } = {}) {
  if (!canTransition()) { await update(); return false; }
  const root = document.documentElement, my = ++turn;
  root.classList.add('vt-on');
  root.dataset.vt = kind;
  if (hero?.isConnected) hero.style.viewTransitionName = 'vt-hero';
  let t;
  try {
    t = document.startViewTransition(async () => {
      if (hero) hero.style.viewTransitionName = '';
      await update();
      // Solo ahora: en la pantalla que sale el nombre lo lleva la tarjeta, y dos elementos con el mismo nombre anulan la transición.
      if (hero) root.classList.add('vt-hero-on');
    });
  } catch {
    root.classList.remove('vt-on');
    await update();
    return false;
  }
  t.ready.catch(() => {}); // girar el teléfono a mitad del cambio lo aborta: no es un error
  const bail = setTimeout(() => t.skipTransition(), timeout); // sin cuadros (pestaña de fondo, equipo lento) la animación no retiene la vista
  t.finished.catch(() => {}).then(() => {
    if (my !== turn) return; // ya empezó otra: sus marcas son las vigentes
    root.classList.remove('vt-on', 'vt-hero-on');
    delete root.dataset.vt;
  });
  await t.updateCallbackDone.catch(() => {});
  clearTimeout(bail);
  return true;
}
export default transition;

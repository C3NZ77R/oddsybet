// Burbujas para pantallas táctiles: el atributo title nunca se muestra sin mouse, así que al tocar
// un elemento informativo con title se abre una burbuja con ese texto. Con mouse no hace nada.

const GAP = 6, MARGIN = 8;
// Dentro de estos el toque ya hace algo (abrir, ordenar, navegar): no se intercepta
const INTERACTIVE = 'a, button, summary, label, input, select, textarea';
const ZONES = '#view, #slip, .top';

// Dónde va la burbuja: centrada sobre el elemento; si arriba no cabe, debajo. Nunca sale del viewport.
// r: rect del elemento ({left, top, width, height}); w, h: tamaño de la burbuja; vw, vh: viewport.
export function tipPos(r, w, h, vw, vh) {
  const left = Math.max(MARGIN, Math.min(r.left + r.width / 2 - w / 2, vw - w - MARGIN));
  const above = r.top - GAP - h, below = r.top + r.height + GAP;
  const top = above >= MARGIN ? above : Math.min(below, Math.max(MARGIN, vh - h - MARGIN));
  return { left: Math.round(left), top: Math.round(top) };
}

export function initTips() {
  const touch = matchMedia('(hover: none)');
  let tip = null, anchor = null;
  const hide = () => {
    if (!anchor) return;
    anchor.removeAttribute('aria-describedby');
    anchor = null;
    tip.hidden = true;
  };
  const show = (el, text) => {
    if (!tip) {
      tip = Object.assign(document.createElement('div'), { className: 'tip', id: 'tip' });
      tip.setAttribute('role', 'tooltip');
      document.body.append(tip);
    }
    tip.textContent = text;
    tip.style.left = tip.style.top = '0'; // medir sin que el borde derecho la encoja
    tip.hidden = false;
    const p = tipPos(el.getBoundingClientRect(), tip.offsetWidth, tip.offsetHeight, document.documentElement.clientWidth, innerHeight);
    tip.style.left = `${p.left}px`;
    tip.style.top = `${p.top}px`;
    anchor = el;
    el.setAttribute('aria-describedby', 'tip');
  };
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[title]'), was = anchor;
    hide(); // cualquier toque cierra la que haya
    if (!el || el === was || !touch.matches || !el.closest(ZONES) || el.closest(INTERACTIVE)) return;
    const text = el.title.trim();
    if (text && text !== el.textContent.trim()) show(el, text); // si repite lo que ya se lee, sobra
  });
  document.addEventListener('scroll', hide, { capture: true, passive: true }); // capture: también scroll de tablas y del boleto
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  addEventListener('resize', hide);
  addEventListener('hashchange', hide);
}

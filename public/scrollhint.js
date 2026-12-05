// Pista de scroll lateral: marca con data-more="left|right|both" los contenedores que
// esconden contenido hacia ese lado. El degradado lo pone el CSS (styles.css, «Pista de scroll lateral»).

const SEL = '.pp-scroll, .chips, .gm-dates, .gm-tabs, .pp-stabs, .pop-tabs, .scroll, .table-wrap, .chart-scroll';
const SLACK = 1; // px de tolerancia por redondeos del navegador

// ¿Queda contenido escondido a cada lado?
export function edges(scrollLeft, clientWidth, scrollWidth) {
  const max = scrollWidth - clientWidth;
  if (max <= SLACK) return { left: false, right: false };
  return { left: scrollLeft > SLACK, right: scrollLeft < max - SLACK };
}

export function initScrollHints() {
  const update = (el) => {
    const { left, right } = edges(el.scrollLeft, el.clientWidth, el.scrollWidth);
    const more = left && right ? 'both' : left ? 'left' : right ? 'right' : '';
    if (more) { if (el.dataset.more !== more) el.dataset.more = more; } else el.removeAttribute('data-more');
  };
  const ro = new ResizeObserver((entries) => entries.forEach((e) => update(e.target)));
  let queued = false;
  const scan = () => {
    queued = false;
    document.querySelectorAll(SEL).forEach((el) => { ro.observe(el); update(el); });
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(scan); } };
  // scroll no burbujea: se escucha en captura desde el documento, así no hay que enganchar cada contenedor
  document.addEventListener('scroll', (e) => { if (e.target.matches?.(SEL)) update(e.target); }, { capture: true, passive: true });
  // Las vistas se repintan enteras: cada cambio en #view o #leagues vuelve a revisar los contenedores
  const mo = new MutationObserver(queue);
  for (const id of ['view', 'leagues']) {
    const root = document.getElementById(id);
    if (root) mo.observe(root, { childList: true, subtree: true });
  }
  scan();
}

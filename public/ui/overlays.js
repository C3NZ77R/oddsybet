// Capas del sistema de diseño (se reexportan desde ui.js): hoja inferior / diálogo modal, popover y burbujas de ayuda.
// Estilos: css/ui.css. Firmas y ejemplos: docs/architecture.md, «Sistema de diseño».
import { h, esc, uid, node } from './html.js';
import { openOverlay, closeOverlay } from '../overlay.js';
import { tipPos } from '../tips.js';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
// Lo que sigue vivo con una hoja abierta: el aviso flotante y las burbujas.
const KEEP = '.toast, .tip, .ui-pop';
const fill = (el, content) => {
  if (content instanceof Node) el.replaceChildren(content);
  else if (content != null) el.innerHTML = esc(content); // Safe pasa tal cual; un texto normal se escapa
};

// Tab dentro de la hoja: del último control se vuelve al primero (y al revés con Mayús). Devuelve a quién enfocar, o null
// si el navegador puede seguir solo. items: los enfocables en orden; active: el que tiene el foco.
export function trapTarget(items, active, shift) {
  if (!items.length) return 'self';
  const i = items.indexOf(active);
  if (shift && i <= 0) return items[items.length - 1];
  if (!shift && (i < 0 || i === items.length - 1)) return items[0];
  return null;
}

const open = []; // hojas abiertas; la última es la de arriba

// openSheet({ title, content, footer, kind, label, onClose, dismissible }) → { el, body, close(valor) }
// kind 'sheet': hoja inferior en móvil y diálogo centrado desde 700 px; 'dialog': siempre centrado.
// content y footer: Node, h`...` o texto. Atrapa el foco, cierra con Escape, con el velo, con ✕ y con el botón atrás;
// el resto de la página queda inert y, al cerrar, el foco vuelve a quien la abrió. Un botón con data-close dentro también cierra
// (onClose recibe su value). onClose(valor) se llama una vez.
export function openSheet({ title = '', content = '', footer = null, kind = 'sheet', label = '', onClose, dismissible = true } = {}) {
  const id = uid('sheet');
  const opener = document.activeElement;
  const root = node('div', `ui-modal ui-modal-${kind === 'dialog' ? 'dialog' : 'sheet'}`);
  root.innerHTML = h`<div class="ui-scrim" data-scrim></div>
    <div class="ui-panel" role="dialog" aria-modal="true" tabindex="-1" ${title ? h`aria-labelledby="${id}-t"` : h`aria-label="${label || 'Diálogo'}"`}>
      <header class="ui-panel-head">${title ? h`<h2 id="${id}-t">${title}</h2>` : h`<span></span>`}${dismissible ? h`<button type="button" class="icon-btn" data-close aria-label="Cerrar">✕</button>` : ''}</header>
      <div class="ui-panel-body"></div>${footer == null ? '' : h`<footer class="ui-panel-foot"></footer>`}
    </div>`;
  const panel = root.querySelector('.ui-panel'), body = root.querySelector('.ui-panel-body');
  fill(body, content);
  if (footer != null) fill(root.querySelector('.ui-panel-foot'), footer);

  // El fondo queda inert: ni foco, ni clics, ni lector de pantalla. Solo se apunta lo que ESTA hoja apagó.
  const frozen = [...document.body.children].filter((el) => el !== root && !el.inert && !el.matches(KEEP) && !/^(SCRIPT|STYLE|LINK)$/.test(el.tagName));
  for (const el of frozen) el.inert = true;
  document.body.append(root);
  document.documentElement.classList.add('ui-lock');
  open.push(id);

  let done = false;
  function close(value) {
    if (done) return;
    done = true;
    root.removeEventListener('keydown', onKey);
    for (const el of frozen) el.inert = false;
    open.splice(open.indexOf(id), 1);
    if (!open.length) document.documentElement.classList.remove('ui-lock');
    root.remove();
    closeOverlay(id);
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    onClose?.(value);
  }
  function onKey(e) {
    if (e.key === 'Escape' && dismissible) { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
    const to = trapTarget(items, document.activeElement, e.shiftKey);
    if (!to) return;
    e.preventDefault();
    (to === 'self' ? panel : to).focus();
  }
  root.addEventListener('keydown', onKey);
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-scrim]')) { if (dismissible) close(); return; }
    const b = e.target.closest('[data-close]');
    if (b && root.contains(b)) close(b.value || undefined);
  });
  openOverlay(id, () => close()); // el botón atrás del celular la cierra
  // Foco inicial: [autofocus], si no el primer control del cuerpo, si no el panel (así el lector anuncia el título).
  (body.querySelector('[autofocus]') ?? body.querySelector(FOCUSABLE) ?? panel).focus({ preventScroll: true });
  return { el: root, body, close };
}

// openPopover(ancla, contenido, { label, onClose }) → { el, close }. Panel NO modal pegado al ancla (filtros, detalle corto):
// cierra con Escape, clic fuera, cambio de tamaño o de ruta; pone aria-expanded en el ancla y le devuelve el foco.
export function openPopover(anchor, content, { label = '', onClose } = {}) {
  const el = node('div', 'ui-pop');
  el.id = uid('pop');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', label || anchor.textContent.trim() || 'Detalle');
  el.tabIndex = -1;
  fill(el, content);
  document.body.append(el);
  place(el, anchor);
  anchor.setAttribute('aria-expanded', 'true');
  anchor.setAttribute('aria-controls', el.id);
  let done = false;
  const close = (focus = false) => {
    if (done) return;
    done = true;
    el.remove();
    anchor.setAttribute('aria-expanded', 'false');
    anchor.removeAttribute('aria-controls');
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onGone);
    removeEventListener('hashchange', onGone);
    if (focus) anchor.focus({ preventScroll: true });
    onClose?.();
  };
  const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(true); } };
  const onGone = () => close();
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  addEventListener('resize', onGone);
  addEventListener('hashchange', onGone);
  (el.querySelector(FOCUSABLE) ?? el).focus({ preventScroll: true });
  return { el, close };
}

function place(el, anchor) {
  el.style.left = el.style.top = '0';
  const p = tipPos(anchor.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, document.documentElement.clientWidth, innerHeight);
  el.style.left = `${p.left}px`;
  el.style.top = `${p.top}px`;
}

// ---------- burbujas de ayuda: cualquier elemento con data-tip="texto" (infoTip() lo pone) ----------
// Con mouse sale al pasar; con teclado, al enfocar; en táctil, al tocar. Escape, salir o desplazar la cierra.
// Mientras está abierta el elemento la referencia con aria-describedby (el lector la lee).
function initDataTips() {
  let tip = null, anchor = null, timer = 0;
  const hide = () => {
    clearTimeout(timer);
    if (!anchor) return;
    anchor.removeAttribute('aria-describedby');
    if (anchor.matches('.ui-info')) anchor.setAttribute('aria-expanded', 'false');
    anchor = null;
    tip.hidden = true;
  };
  const show = (el) => {
    const text = el.dataset.tip?.trim();
    if (!text || el === anchor) return;
    hide();
    if (!tip) {
      tip = Object.assign(node('div', 'tip ui-tip'), { id: 'ui-tip' });
      tip.setAttribute('role', 'tooltip');
      document.body.append(tip);
    }
    tip.textContent = text;
    tip.hidden = false;
    place(tip, el);
    anchor = el;
    el.setAttribute('aria-describedby', 'ui-tip');
    if (el.matches('.ui-info')) el.setAttribute('aria-expanded', 'true');
  };
  const from = (e) => e.target.closest?.('[data-tip]');
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = from(e);
    if (!el) return;
    clearTimeout(timer);
    timer = setTimeout(() => show(el), 120);
  });
  document.addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse' && from(e) && !from(e).contains(e.relatedTarget)) hide(); });
  document.addEventListener('focusin', (e) => { const el = from(e); if (el?.matches(':focus-visible')) show(el); });
  document.addEventListener('focusout', (e) => { if (from(e) === anchor) hide(); });
  document.addEventListener('click', (e) => {
    const el = from(e), was = anchor;
    if (!el) return hide();
    // El botón «i» alterna; en lo demás (un chip, una celda) el clic la muestra sin estorbar su propia acción.
    if (el === was && el.matches('.ui-info')) hide(); else show(el);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && anchor) { e.stopPropagation(); hide(); } }, true);
  document.addEventListener('scroll', hide, { capture: true, passive: true });
  addEventListener('resize', hide);
  addEventListener('hashchange', hide);
}
if (typeof document !== 'undefined') initDataTips();

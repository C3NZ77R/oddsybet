// Capas que el botón atrás cierra antes de salir de la vista: boleto, chat y hojas de filtros en móvil.
// Mientras haya alguna abierta, encima de la entrada de la vista vive UNA entrada marcada { overlay: true }
// con la misma URL (no dispara hashchange). Atrás cierra la capa de arriba; si quedan más, la marca se repone.

// hist: { state, pushState, replaceState, back } (window.history o uno falso en los tests). defer: cómo aplazar.
export function createOverlays(hist, defer = (fn) => setTimeout(fn, 0)) {
  const stack = []; // { id, close }; la última es la de arriba
  const marked = () => !!hist.state?.overlay;
  let leaving = false; // history.back() propio en curso
  let was = marked(); // la entrada en la que estábamos era la de capa
  let stale = false; // se acaba de bajar de la entrada de capa a su vista
  let queued = false;
  let len = 0; // entradas del historial al poner la marca

  function sync() {
    queued = false;
    if (leaving) return; // el popstate que viene vuelve a sincronizar
    if (stack.length && !marked()) { hist.pushState({ ...hist.state, overlay: true }, ''); was = true; len = hist.length; }
    else if (!stack.length && marked()) { leaving = true; hist.back(); }
  }
  // Aplazado: un clic que cierra la capa y además navega no debe cruzarse con el history.back().
  const later = () => { if (!queued) { queued = true; defer(sync); } };
  const at = (id) => stack.findIndex((o) => o.id === id);

  later(); // recarga sobre una entrada de capa: se vuelve a la de la vista
  return {
    open(id, close) {
      const i = at(id);
      if (i < 0) stack.push({ id, close }); else stack[i].close = close;
      later();
    },
    // La capa ya se cerró desde la interfaz (✕, Escape, clic fuera): se quita su entrada si no queda ninguna.
    close(id) {
      const i = at(id);
      if (i >= 0) stack.splice(i, 1);
      later();
    },
    // popstate
    popped() {
      const ours = leaving, from = was;
      leaving = false;
      was = marked();
      // Un cambio de hash también dispara popstate: si el historial creció, es una navegación nueva con la capa abierta
      // (un enlace del menú con el cajón abierto en tablet), no un «atrás»; la capa sigue y la entrada nueva recibe su marca.
      // shortcut: con el historial lleno (50 entradas en Chrome) no crece y se toma por «atrás», como antes de este arreglo.
      if (from && !was && !(hist.length > len)) {
        // shortcut: supone un solo paso atrás; un salto de varias entradas desde una capa se toma por URL vieja. Guardar un id de vista en la marca si molesta.
        stale = true;
        defer(() => { stale = false; });
        if (!ours) stack.pop()?.close();
      }
      later();
    },
    // hashchange. true = no hay que volver a montar la vista: la entrada de la vista tenía la URL de antes de
    // que la vista la cambiara con replaceState mientras la capa estaba abierta, y se le devuelve la actual.
    hashChanged(oldURL) {
      if (stale) { stale = false; hist.replaceState(hist.state, '', oldURL); return true; }
      was = marked();
      later(); // navegación con capas abiertas: la entrada nueva recibe su marca
      return false;
    },
    size: () => stack.length,
  };
}

const live = typeof window === 'undefined' ? null : createOverlays(window.history);
if (live) window.addEventListener('popstate', live.popped);

export const openOverlay = (id, close) => live?.open(id, close);
export const closeOverlay = (id) => live?.close(id);
export const overlayHash = (e) => !!live?.hashChanged(e.oldURL);

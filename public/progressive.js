// Carga progresiva: varias peticiones en paralelo donde cada una se pinta al llegar, en un orden fijo,
// y la que falla se reintenta sola sin tocar a las demás. Sin DOM: la vista decide qué dibujar en onSettle.

// keys: orden estable de los huecos. load(key, { fresh }) → Promise<valor>. onSettle(slot, slots): tras cada respuesta
// (o fallo) y al empezar un reintento (slot.status === 'pending').
// slot = { key, status: 'pending'|'ok'|'error', value, error, tries }
export function createSlots(keys, load, onSettle = () => {}) {
  const slots = new Map(keys.map((key) => [key, { key, status: 'pending', value: null, error: null, tries: 0 }]));
  const list = () => [...slots.values()];
  const notify = (s) => { try { onSettle(s, list()); } catch (err) { console.error(err); } };
  function run(key, opts = {}) {
    const s = slots.get(key);
    if (!s) return Promise.resolve(null);
    const turn = ++s.tries; // un reintento deja sin efecto la respuesta del intento anterior
    s.status = 'pending';
    s.error = null;
    return Promise.resolve().then(() => load(key, opts)).then(
      (value) => { if (turn === s.tries) Object.assign(s, { status: 'ok', value }); },
      (error) => { if (turn === s.tries) Object.assign(s, { status: 'error', error }); },
    ).then(() => { if (turn === s.tries) notify(s); return s; });
  }
  return {
    slots,
    list,
    get: (key) => slots.get(key),
    start: () => Promise.all(keys.map((k) => run(k))),
    // Vuelve a pedir solo ese hueco, sin caché; avisa ya (pending) para que la vista ponga su esqueleto.
    retry(key) {
      const p = run(key, { fresh: true });
      if (slots.has(key)) notify(slots.get(key));
      return p;
    },
    settled: () => list().every((s) => s.status !== 'pending'),
  };
}

const filled = (s) => s.status === 'ok' && (Array.isArray(s.value) ? s.value.length > 0 : s.value != null);

// El primer hueco con contenido, siempre que todos los anteriores ya hayan respondido (vacíos o con error):
// así la lista arranca en el primer día con partidos sin esperar a los 15, y nunca salta a otro día después.
// → clave | null (todavía no se sabe) | undefined (respondieron todos y ninguno trae nada)
export function firstReady(slots, has = filled) {
  for (const s of slots) {
    if (s.status === 'pending') return null;
    if (has(s)) return s.key;
  }
  return undefined;
}

// Lo mismo, con preferencia por `wanted` (la fecha que venía en la URL): se espera a que responda ese hueco;
// si llega vacío o falla, se cae al primero con contenido.
export function pickKey(slots, wanted, has = filled) {
  const w = wanted == null ? null : slots.find((s) => s.key === wanted);
  if (w) {
    if (w.status === 'pending') return null;
    if (has(w)) return w.key;
  }
  return firstReady(slots, has);
}

// Resumen para el pie de una carga por partes.
export const tally = (slots, has = filled) => ({
  pending: slots.filter((s) => s.status === 'pending').map((s) => s.key),
  failed: slots.filter((s) => s.status === 'error').map((s) => s.key),
  empty: slots.filter((s) => s.status === 'ok' && !has(s)).map((s) => s.key),
  full: slots.filter((s) => has(s)).map((s) => s.key),
});

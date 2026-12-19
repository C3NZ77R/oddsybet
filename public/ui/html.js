// HTML seguro: la base de todos los helpers de ui.js y de los componentes de public/ui/.
// h`...` escapa TODO valor interpolado salvo otro Safe (h`...` anidado, raw(), helpers). Los arrays se unen.
const SAFE = Symbol.for('oddsy.safe');
class Safe {
  constructor(s) { this.s = s; this[SAFE] = true; }
  toString() { return this.s; }
}
export const isSafe = (v) => v != null && v[SAFE] === true;
export const raw = (s) => new Safe(String(s ?? ''));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => (isSafe(v) ? v.s : v == null ? '' : String(v).replace(/[&<>"']/g, (c) => ESC[c]));
const part = (v) => (Array.isArray(v) ? v.map(part).join('') : v == null || v === false ? '' : esc(v));

export function h(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
  return new Safe(out);
}

let seq = 0;
export const uid = (p = 'u') => `${p}-${++seq}`;
export const node = (tag, cls) => Object.assign(document.createElement(tag), cls ? { className: cls } : {});

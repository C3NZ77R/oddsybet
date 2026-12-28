// Lo que guarda la persona en su navegador. Escucha cambios con estado.al(fn) → devuelve función para dejar de escuchar.
// Puede haber varias pestañas abiertas: antes de guardar se relee, para cambiar solo esa clave y no pisar lo que anotó la otra.
const K = 'oddsy2', INI = {
  avisos: [], // {clave,texto,sub,vale,desde,cuota,casas,href,creado,estado:'activo'|'avisado',…datos para el servidor (js/avisos.js)}
  conCuenta: false, // si la última vez había cuenta: «Más» guarda ese sitio mientras la revisa
  avisosVistos: 0, // hasta cuándo miró «Mis avisos»: la campana solo cuenta lo que llegó después
  apuestas: [], // apuestas anotadas a mano (pantalla «mias»)
  deportes: ['futbol', 'basket', 'tenis'], banco: null, limiteDia: null, mayor: false, bienvenida: false, tema: null,
};
const sano = (x) => { const s = { ...INI, ...x }; if (!Array.isArray(s.apuestas)) s.apuestas = []; if (!Array.isArray(s.deportes) || !s.deportes.length) s.deportes = INI.deportes; return s; }; // el prototipo guardaba null
let s = { ...INI }, cabe = true; // cabe: false = no se pudo guardar (sin espacio o bloqueado): lo bueno es lo que hay en memoria
const relee = () => { if (cabe) try { s = sano(JSON.parse(localStorage.getItem(K) || '{}')); } catch { /* bloqueado o dañado: sigue lo de memoria */ } };
relee();
const oyen = new Set(), avisa = (k, v) => { for (const f of oyen) f(k, v); };
export const estado = {
  get: (k) => s[k],
  set(k, v) { relee(); s = { ...s, [k]: v }; try { localStorage.setItem(K, JSON.stringify(s)); cabe = true; } catch { cabe = false; } avisa(k, v); },
  al(f) { oyen.add(f); return () => oyen.delete(f); },
  borrar() { s = { ...INI }; cabe = true; try { localStorage.removeItem(K); } catch { /* igual */ } avisa('*'); },
};
// Lo que cambió otra pestaña se ve aquí de una vez. Al volver de la caché del navegador los eventos se perdieron: se relee igual.
const deAfuera = () => { const antes = s; relee(); for (const k of new Set([...Object.keys(antes), ...Object.keys(s)])) if (JSON.stringify(antes[k]) !== JSON.stringify(s[k])) avisa(k, s[k]); };
globalThis.addEventListener?.('storage', (e) => { if (e.key === K || e.key === null) deAfuera(); });
globalThis.addEventListener?.('pageshow', (e) => { if (e.persisted) deAfuera(); });

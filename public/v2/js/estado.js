// Lo que guarda la persona en su navegador. Escucha cambios con estado.al(fn) → devuelve función para dejar de escuchar.
const K = 'oddsy2', INI = {
  avisos: [], // {clave,texto,sub,vale,desde,cuota,casas,href,creado,estado:'activo'|'avisado',…datos para el servidor (js/avisos.js)}
  apuestas: [], // apuestas anotadas a mano (pantalla «mias»)
  deportes: ['futbol', 'basket', 'tenis'], banco: null, limiteDia: null, mayor: false, bienvenida: false, tema: null,
};
let s; try { s = { ...INI, ...JSON.parse(localStorage.getItem(K) || '{}') }; } catch { s = { ...INI }; }
if (!Array.isArray(s.apuestas)) s.apuestas = []; // el prototipo guardaba null
if (!Array.isArray(s.deportes) || !s.deportes.length) s.deportes = INI.deportes;
const oyen = new Set();
export const estado = {
  get: (k) => s[k],
  set(k, v) { s = { ...s, [k]: v }; try { localStorage.setItem(K, JSON.stringify(s)); } catch { /* sin espacio o bloqueado: sigue en memoria */ } for (const f of oyen) f(k, v); },
  al(f) { oyen.add(f); return () => oyen.delete(f); },
  borrar() { s = { ...INI }; try { localStorage.removeItem(K); } catch { /* igual */ } for (const f of oyen) f('*'); },
};

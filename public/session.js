// Sesión del navegador. El token nunca pasa por JavaScript: vive en cookies HttpOnly que pone el servidor
// (lib/auth.mjs). Aquí solo se sabe quién entró (/api/auth/me) y se reintenta una vez cuando el access token vence.
//   authFetch(url, init) → fetch normal; con 401 «sesion» renueva (POST /api/auth/refresh) y repite una vez.
//   Si no hay forma de seguir, avisa con el evento 'oddsy:auth' ({ detail: 'out' | 'perfil' }) y app.js lleva a entrar.

// Entrar, crear la cuenta y el perfil se hacen en la versión nueva (/): las pantallas de aquí no saben de usuario ni apodo.
const NUEVAS = { entrar: 'entrar', registro: 'entrar-crear', recuperar: 'entrar-olvide', 'cuenta/perfil': 'entrar-datos', 'cuenta/nueva-clave': 'entrar-nueva' };
export function enLaNueva(hash) {
  const r = hash.match(/^#\/(entrar|registro|recuperar|cuenta(?:\/[\w-]*)?)\/?(?:\?|$)/)?.[1];
  return r ? `/#${NUEVAS[r] ?? 'cuenta'}` : null;
}
let going = false;
if (globalThis.location && globalThis.addEventListener) {
  const go = (e) => {
    const to = enLaNueva(location.hash);
    if (!to) return;
    going = true;
    e?.stopImmediatePropagation(); // este oyente va antes que el router de app.js, que cambiaría la dirección otra vez
    location.replace(to);
  };
  addEventListener('hashchange', go);
  go();
}

let current; // undefined: sin preguntar · null: sin sesión · { user, account, needsProfile }
let pending = null;
let refreshing = null;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => { try { fn(current); } catch (e) { console.error(e); } });

async function readCode(res) {
  try { return (await res.clone().json())?.code ?? null; } catch { return null; }
}

export async function load({ fresh = false } = {}) {
  if (going) return new Promise(() => {}); // ya va para la versión nueva
  if (current !== undefined && !fresh) return current;
  pending ??= (async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 401) current = null;
      else if (res.ok) {
        const yo = await res.json(); // la forma nueva (docs/oddsy-2.md) en la que usan estas pantallas
        current = { user: { email: yo.correo, providers: yo.metodos }, account: { birthdate: yo.nacimiento, marketing: yo.marketing }, needsProfile: !yo.completo };
      }
      else {
        const body = await res.json().catch(() => ({}));
        throw Object.assign(new Error(body.error || `El servidor respondió ${res.status}.`), { status: res.status, code: body.code });
      }
      emit();
      return current;
    } finally {
      pending = null;
    }
  })();
  return pending;
}
// A dónde volver después de entrar (la vista que pidió la sesión). Aquí y no en views/cuenta.js: app.js lo usa sin
// cargar la vista de cuenta al arrancar.
export const TARGET = 'oddsy.after-login';
export function rememberTarget(hash) { try { sessionStorage.setItem(TARGET, hash); } catch { /* sin almacenamiento */ } }
export const get = () => current;
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const signedIn = () => Boolean(current?.user);
export const ready = () => Boolean(current?.user && !current.needsProfile);

function refresh() {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => { refreshing = null; }, 0));
  return refreshing;
}

function kick(why) {
  if (why === 'out') { current = null; emit(); }
  window.dispatchEvent(new CustomEvent('oddsy:auth', { detail: why }));
}

export async function authFetch(input, init = {}) {
  const opts = { credentials: 'same-origin', ...init };
  let res = await fetch(input, opts);
  if (res.status !== 401 && res.status !== 403) return res;
  const code = await readCode(res);
  if (res.status === 401 && code === 'sesion') {
    if (await refresh()) {
      res = await fetch(input, opts);
      if (res.status !== 401) {
        if (res.status === 403 && (await readCode(res)) === 'perfil') kick('perfil');
        return res;
      }
    }
    kick('out');
  } else if (res.status === 403 && code === 'perfil') kick('perfil');
  return res;
}

// POST a /api/auth/<path> → cuerpo JSON. Lanza Error con el mensaje del servidor (y .code) si no es 2xx.
export async function post(path, body = {}) {
  let res;
  try {
    res = await fetch(`/api/auth/${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('No se pudo conectar con el servidor. Revisa tu conexión.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `El servidor respondió ${res.status}.`), { status: res.status, code: data.code });
  return data;
}

export async function logout() {
  try { await post('logout'); } catch { /* las cookies igual vencen */ }
  // Equipo compartido: lo personal que queda en el navegador se borra con la sesión.
  // El historial del chat y el dispositivo del seguimiento (su secreto deja ver las apuestas); el boleto se queda.
  for (const k of ['oddsy.chat', 'oddsy.track']) { try { localStorage.removeItem(k); } catch { /* sin almacenamiento */ } }
  current = null;
  emit();
}

export default { load, get, onChange, signedIn, ready, authFetch, post, logout, rememberTarget };

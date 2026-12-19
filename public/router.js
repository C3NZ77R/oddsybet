// Enrutador de Oddsy: todo el estado de pantalla vive en el hash (#/{liga}/{vista}[/{id}][?clave=valor…]).
// Liga, vista y partido abierto van en la ruta; pestaña, fecha, filtros y orden van en la query. Así todo enlace se
// puede compartir, recargar reproduce la pantalla y atrás/adelante funcionan. Los enlaces de siempre siguen valiendo.
// Uso en docs/architecture.md → «Navegación».
import { leagueById } from './leagues.js';
import { overlayHash } from './overlay.js';

const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const cut = (hash) => {
  const s = String(hash ?? '').replace(/^#\/?/, ''), i = s.indexOf('?');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
};

// '#/nba/games/401?tab=player' → { league: 'nba', view: 'games', id: '401', params: { tab: 'player' } }
// Rutas sin liga ('#/tennis-player/123', '#/share?p=…') → { league: null, view: 'tennis-player', id: '123', params }
export function parseHash(hash) {
  const [path, qs] = cut(hash);
  const seg = path.split('/').filter(Boolean).map(dec);
  const params = {};
  for (const [k, v] of new URLSearchParams(qs)) params[k] = v;
  const lg = leagueById(seg[0]);
  return lg
    ? { league: lg.id, view: seg[1] ?? null, id: seg[2] ?? null, params }
    : { league: null, view: seg[0] ?? null, id: seg[1] ?? null, params };
}

const query = (params) => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v != null && v !== '' && v !== false) qs.set(k, String(v));
  return String(qs);
};

// Inversa de parseHash. Los parámetros vacíos (null, '', false) no se escriben: el valor por defecto no ensucia la URL.
export function serialize({ league, view, id, params } = {}) {
  const seg = [league, view, id].filter((s) => s != null && s !== '').map((s) => encodeURIComponent(s));
  const qs = query(params);
  return `#/${seg.join('/')}${qs ? `?${qs}` : ''}`;
}

// Misma pantalla (liga, vista y detalle), aunque cambien los parámetros.
export const sameRoute = (a, b) => !!a && !!b && a.league === b.league && a.view === b.view && a.id === b.id;

// El mismo hash con otros parámetros: la ruta se deja tal cual está escrita.
export const withParams = (hash, params) => {
  const qs = query(params);
  return `#/${cut(hash)[0]}${qs ? `?${qs}` : ''}`;
};

const norm = (hash) => (hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? '' : '/'}${hash}`);

// win: { location, history, addEventListener } (window, o uno falso en los tests).
// skip(evento): true si ese hashchange no es una navegación (overlay.js: se cerró una capa con atrás).
export function createRouter(win, { skip = () => false } = {}) {
  const { location, history } = win;
  const subs = new Set();
  let routeFn = null;
  let cur = parseHash(location.hash);
  // Cada entrada del historial lleva su posición en history.state.nav: así se sabe si un cambio fue atrás, adelante o
  // una entrada nueva, y qué pantalla hay justo detrás (trail solo vive en memoria: tras recargar empieza vacío).
  let idx = Number.isInteger(history.state?.nav) ? history.state.nav : 0;
  const trail = [];
  trail[idx] = location.hash;
  let direction = 'load', replacing = false, own = null;
  const mark = () => {
    try {
      if (history.state?.nav !== idx) history.replaceState({ ...history.state, nav: idx }, '');
    } catch { /* sin history (vista previa restringida): solo se pierde el sentido de la navegación */ }
  };
  mark();

  function emit(programmatic) {
    const prev = cur;
    cur = parseHash(location.hash);
    const info = { direction, routeChanged: !sameRoute(prev, cur), programmatic };
    let handled = false;
    for (const fn of [...subs]) {
      try { if (fn(cur, prev, info) === true) handled = true; } catch (err) { console.error(err); }
    }
    // Cambia la pantalla, o cambian solo los parámetros y ninguna vista dijo «ya lo apliqué»: se monta de nuevo.
    if (info.routeChanged || (!handled && !programmatic)) routeFn?.(cur, prev, info);
  }

  function onHash(e) {
    if (skip(e)) return;
    const n = history.state?.nav;
    if (replacing) direction = 'replace';
    else if (!Number.isInteger(n)) { idx += 1; trail.length = idx; direction = 'push'; }
    else { direction = n < idx ? 'back' : n > idx ? 'forward' : 'replace'; idx = n; }
    replacing = false;
    trail[idx] = location.hash;
    mark();
    const mine = own === location.hash;
    own = null;
    emit(mine);
  }
  win.addEventListener('hashchange', onHash);

  const getState = () => ({ ...parseHash(location.hash), hash: location.hash });

  // navigate('#/nba/games/401') o navigate({ view: 'games', id: '401', params: { tab: 'player' } }).
  // Con objeto: la liga y la vista que falten son las actuales; id y params que falten quedan vacíos
  // (solo { params } conserva el detalle abierto). Devuelve false si ya se estaba ahí.
  function navigate(target, { replace = false } = {}) {
    let hash;
    if (typeof target === 'string') hash = norm(target);
    else {
      const now = parseHash(location.hash), t = target ?? {};
      const onlyParams = !('league' in t) && !('view' in t) && !('id' in t);
      hash = serialize({ league: 'league' in t ? t.league : now.league, view: t.view ?? now.view, id: onlyParams ? now.id : t.id ?? null, params: t.params ?? {} });
    }
    if (hash === location.hash) return false;
    if (replace) { replacing = true; location.replace(hash); }
    else location.hash = hash;
    return true;
  }

  // Cambia parámetros de la query sin salir de la pantalla. null, '' o false quita el parámetro.
  // Por defecto reemplaza la entrada (un filtro no llena el historial); con { push: true } atrás lo deshace
  // (una hoja o un panel que «se cierra» con atrás). La vista montada no se vuelve a montar: el aviso llega por onChange.
  function setParams(patch, { push = false } = {}) {
    const hash = withParams(location.hash, { ...parseHash(location.hash).params, ...patch });
    if (hash === location.hash) return false;
    if (push) { own = hash; location.hash = hash; return true; }
    try {
      history.replaceState(history.state, '', hash); // conserva la marca de capa abierta (overlay.js) y la posición
    } catch { return false; }
    trail[idx] = hash;
    direction = 'replace';
    emit(true);
    return true;
  }

  const canGoBack = (hash) => idx > 0 && trail[idx - 1] != null && (hash == null || sameRoute(parseHash(trail[idx - 1]), parseHash(hash)));

  return {
    getState,
    navigate,
    setParams,
    setParam: (key, value, opts) => setParams({ [key]: value }, opts),
    // fn(state, prev, { direction: 'push'|'back'|'forward'|'replace', routeChanged, programmatic }).
    // Devolver true = «ya apliqué este cambio de parámetros»: evita que la vista se monte de nuevo al ir atrás/adelante.
    onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    // Solo app.js: se llama cuando hay que montar una vista.
    onRoute(fn) { routeFn = fn; },
    // ¿La entrada anterior del historial es esa pantalla (sin mirar parámetros)? Entonces «volver» puede ser history.back().
    canGoBack,
    // Vuelve atrás si la pantalla anterior es `fallback` (conserva sus filtros y el scroll); si no, navega a ella.
    back(fallback) {
      if (canGoBack(fallback)) { history.back(); return true; }
      if (fallback) navigate(fallback);
      return false;
    },
    get direction() { return direction; },
  };
}

const live = typeof window === 'undefined' ? null : createRouter(window, { skip: overlayHash });

export const navigate = (target, opts) => live?.navigate(target, opts) ?? false;
export const getState = () => live?.getState() ?? parseHash('');
export const onChange = (fn) => live?.onChange(fn) ?? (() => {});
export const setParam = (key, value, opts) => live?.setParam(key, value, opts) ?? false;
export const setParams = (patch, opts) => live?.setParams(patch, opts) ?? false;
export const back = (fallback) => live?.back(fallback) ?? false;
export const canGoBack = (hash) => live?.canGoBack(hash) ?? false;
export const router = live ?? { navigate, getState, onChange, setParam, setParams, back, canGoBack, onRoute() {}, direction: 'load' };
export default router;

// Foto de un jugador o escudo de un club buscado por nombre en Wikidata (imágenes de Wikimedia Commons, de licencia
// libre). La usa GET /api/photo cuando ESPN o LiveScore no traen imagen. Una sola petición por nombre: la búsqueda de
// Wikidata ya filtra el tipo de entidad (persona viva con la ocupación del deporte, o club del deporte) y devuelve
// nombre, alias e imagen. Solo se acepta si el nombre coincide y no hay dos candidatos: ante la duda, sin foto, y la
// interfaz deja las iniciales.
import { normName } from './tennis.mjs';

const API = 'https://www.wikidata.org/w/api.php';
// User-Agent genérico: sin el nombre del proyecto ni datos de contacto.
const HEADERS = { 'user-agent': 'sports-photo-lookup/1.0', accept: 'application/json' };
const DAY = 86_400_000;
const HIT_MS = 7 * DAY, MISS_MS = DAY, MAX = 3000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Entidades de Wikidata por deporte: player = ocupación (P106) del jugador; team = tipo (P31) del club.
export const SPORTS = {
  tennis: { player: 'Q10833314' },
  soccer: { player: 'Q937857', team: 'Q476028' },
  basketball: { player: 'Q3665646', team: 'Q13393265' },
};
// La imagen principal de un club puede ser una foto de un partido o del estadio: solo vale si es el escudo.
const LOGO = /logo|escudo|crest|badge|emblem|shield|\.svg$/i;

// Texto de la búsqueda (CirrusSearch): el nombre y los filtros de entidad. Persona: humano, con la ocupación y sin fecha
// de muerte (un homónimo de otra época no sirve).
export function queryOf(name, sport, kind = 'player') {
  const q = SPORTS[sport]?.[kind];
  if (!q) return null;
  const clean = String(name).replace(/[":\\]/g, ' ').trim(); // sin sintaxis de búsqueda
  return kind === 'team' ? `${clean} haswbstatement:P31=${q}` : `${clean} haswbstatement:P31=Q5 haswbstatement:P106=${q} -haswbstatement:P570`;
}

// ¿Los dos nombres son de la misma entidad? Iguales sin tildes ni mayúsculas, o uno tiene todas las palabras del otro y
// comparten la última (LiveScore dice «Radu David Turcanu»; Wikidata, «Radu Țurcanu»).
export function sameName(a, b) {
  const x = normName(a).split(' '), y = normName(b).split(' ');
  if (!x[0] || !y[0]) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return x.join(' ') === y.join(' ') || (s.length >= 2 && s.at(-1) === l.at(-1) && s.every((t) => l.includes(t)));
}

// De las páginas de la búsqueda, la URL de la imagen del único candidato cuyo nombre o alias coincide; null si no hay,
// si hay más de uno (homónimos) o si no tiene imagen.
export function pick(pages, name, kind = 'player') {
  const cands = (pages ?? [])
    .map((p) => ({ names: [...(p.entityterms?.label ?? []), ...(p.entityterms?.alias ?? [])], file: p.pageimage, url: p.thumbnail?.source }))
    .filter((c) => c.names.some((n) => sameName(n, name)));
  const exact = cands.filter((c) => c.names.some((n) => normName(n) === normName(name)));
  const one = cands.length === 1 ? cands[0] : exact.length === 1 ? exact[0] : null;
  if (!one?.url || (kind === 'team' && !LOGO.test(one.file ?? ''))) return null;
  try {
    const u = new URL(one.url);
    if (u.protocol !== 'https:' || !/(^|\.)wikimedia\.org$/.test(u.hostname)) return null; // la ruta redirige: solo a Wikimedia
    return u.origin + u.pathname;
  } catch {
    return null;
  }
}

// Buscador con caché en memoria (una foto encontrada, 7 días; «no hay», 1 día), sin repetir la petición de un mismo
// nombre en curso y de a una con pausa: Wikidata corta («too many requests») las ráfagas anónimas. Un fallo de Wikidata
// rechaza y no se guarda. fetch y now se inyectan en las pruebas.
export function createPhotos({ fetch: fetchImpl, now = Date.now, gapMs = 350 } = {}) {
  const cache = new Map(), inflight = new Map();
  let chain = Promise.resolve(), last = 0;
  const paced = (fn) => (chain = chain.catch(() => {}).then(async () => {
    const wait = last + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await fn();
    } finally {
      last = Date.now();
    }
  }));
  async function find(name, sport, kind) {
    const qs = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: queryOf(name, sport, kind), gsrlimit: '5',
      prop: 'pageimages|entityterms', piprop: 'name|thumbnail', pithumbsize: '160', wbetterms: 'label|alias' });
    const res = await (fetchImpl ?? globalThis.fetch)(`${API}?${qs}`, { headers: HEADERS, signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`Wikidata respondió ${res.status}`);
    return pick((await res.json())?.query?.pages, name, kind);
  }
  return async function photo(name, sport, kind = 'player') {
    if (!SPORTS[sport]?.[kind] || !normName(name)) return null;
    const key = `${sport}|${kind}|${normName(name)}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < (hit.url ? HIT_MS : MISS_MS)) return hit.url;
    if (inflight.has(key)) return inflight.get(key);
    const p = paced(() => find(name, sport, kind)).then((url) => {
      if (cache.size >= MAX) cache.delete(cache.keys().next().value);
      cache.set(key, { at: now(), url });
      return url;
    }).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
}
export const getPhoto = createPhotos();

// Helpers de UI compartidos por todas las vistas.
// Convenciones:
// - Los helpers "de texto" (h, raw, fmt*, hitBar, bookChip, teamLogo, headshot, empty, loading, errorBox,
//   sourceBadge, barChart) devuelven HTML seguro (objeto "Safe": se convierte a string solo, sirve para
//   el.innerHTML = ..., dentro de h`...` y en template literals normales).
// - h`...` escapa TODO valor interpolado salvo otro Safe (h`...` anidado, raw(), helpers de aquí). Los arrays se unen.
// - Los helpers interactivos (dropdown, sortableTable) devuelven un HTMLElement:
//   se insertan con append(), no dentro de h`...`.
import { leagueById } from './leagues.js';
import { settings, formatOdds, dataSaverOn } from './prefs.js';

const SAFE = Symbol.for('oddsy.safe');
class Safe {
  constructor(s) { this.s = s; this[SAFE] = true; }
  toString() { return this.s; }
}
const isSafe = (v) => v != null && v[SAFE] === true;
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
const uid = (p = 'u') => `${p}-${++seq}`;
const safeUrl = (u) => (typeof u === 'string' && /^(https?:\/\/|\/(?!\/))/i.test(u) ? u : '');
const hexColor = (c) => (typeof c === 'string' && /^#?[0-9a-f]{6}$/i.test(c) ? `#${c.replace('#', '')}` : null);
const initials = (s) => String(s ?? '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

// ---------- formato ----------
// Las cuotas se guardan y se calculan en decimal; fmtOdds solo cambia cómo se muestran.
// Formato elegido en Ajustes: decimal (por defecto) o americana. La cuenta siempre se hace en decimal.
export function fmtOdds(decimal) {
  return formatOdds(decimal, settings().oddsFormat);
}
export const fmtPct = (x, d = 1) => (x == null || !Number.isFinite(Number(x)) ? '—' : `${(Number(x) * 100).toFixed(d)}%`);

export function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
// "hace 44 minutos"
export function ago(iso) {
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  if (!Number.isFinite(s)) return '';
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  for (const [unit, sec] of [['day', 86400], ['hour', 3600], ['minute', 60]]) if (Math.abs(s) >= sec) return rtf.format(Math.round(s / sec), unit);
  return rtf.format(Math.round(s), 'second');
}

// ---------- datos de las vistas ----------
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; // fecha local del API: 20261023
// api.* devuelve el cuerpo { source, data }; se acepta también el dato suelto.
export const dataOf = (r) => (r && typeof r === 'object' && !Array.isArray(r) && 'data' in r ? r.data : r);
// Clave de un prop: URL del detalle (#/liga/props/<clave>), id del pick y clave de "Populares".
export const propKey = (p) => encodeURIComponent(JSON.stringify({ a: p.athleteId ?? null, p: p.player, s: p.stat, l: p.line ?? null, o: p.side, g: p.gameId ?? null }));
// La inversa de propKey. El router ya decodifica el segmento; se acepta también la clave sin decodificar.
export function parsePropKey(key) {
  for (const raw of [key, safeDecode(key)]) {
    try {
      const k = JSON.parse(raw);
      if (k && typeof k === 'object') return { athleteId: k.a ?? null, player: String(k.p ?? ''), stat: k.s ?? null, line: Number.isFinite(k.l) ? k.l : null, side: k.o === 'Under' ? 'Under' : 'Over', gameId: k.g ?? null };
    } catch { /* prueba la otra forma */ }
  }
  return null;
}
function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

// ---------- casas ----------
// Colores aproximados de marca + iniciales; oddsy = nuestro modelo.
export const BOOKS = {
  oddsy: { name: 'Oddsy', color: '#22c55e', ini: 'OD' },
  pinnacle: { name: 'Pinnacle', color: '#f47a20', ini: 'PIN' },
  draftkings: { name: 'DraftKings', color: '#53d337', ini: 'DK' },
  fanduel: { name: 'FanDuel', color: '#1493ff', ini: 'FD' },
  betmgm: { name: 'BetMGM', color: '#c0a46b', ini: 'MGM' },
  caesars: { name: 'Caesars', color: '#1d5c4d', ini: 'CZR' },
  fanatics: { name: 'Fanatics', color: '#d11f2e', ini: 'FAN' },
  espnbet: { name: 'ESPN BET', color: '#e41b23', ini: 'ESPN' },
  betrivers: { name: 'BetRivers', color: '#1b4f9c', ini: 'BR' },
  bovada: { name: 'Bovada', color: '#cc0000', ini: 'BOV' },
  betonlineag: { name: 'BetOnline', color: '#b3121f', ini: 'BOL' },
  mybookieag: { name: 'MyBookie', color: '#f68b1f', ini: 'MYB' },
  lowvig: { name: 'LowVig', color: '#3db54a', ini: 'LV' },
  betsson: { name: 'Betsson', color: '#ff6600', ini: 'BSN' },
  unibet: { name: 'Unibet', color: '#147b45', ini: 'UNI' },
  williamhill: { name: 'William Hill', color: '#1c3f7a', ini: 'WH' },
  codere: { name: 'Codere', color: '#78be20', ini: 'COD' },
  wplay: { name: 'Wplay', color: '#e30613', ini: 'WP' },
  rushbet: { name: 'Rushbet', color: '#f7a600', ini: 'RB' },
  betplay: { name: 'BetPlay', color: '#00a14b', ini: 'BP' },
  kalshi: { name: 'Kalshi', color: '#00d395', ini: 'K' },
  polymarket: { name: 'Polymarket', color: '#2e5cff', ini: 'PM' },
  prizepicks: { name: 'PrizePicks', color: '#7b3fe4', ini: 'PP' },
  underdog: { name: 'Underdog', color: '#f9c80e', ini: 'UD' },
  novig: { name: 'Novig', color: '#6d5cff', ini: 'NV' },
  prophetx: { name: 'ProphetX', color: '#00b2e3', ini: 'PX' },
};
const ALIAS = { williamhillus: 'caesars', espn: 'espnbet', betonline: 'betonlineag', mybookie: 'mybookieag', lowvigag: 'lowvig', mgm: 'betmgm' };
const textOn = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#05080a' : '#ffffff';
};

// Normaliza clave o título de casa ("williamhill_us", "BetMGM", "LowVig.ag") a { key, name, color, ini, fg }.
export function bookInfo(keyOrTitle) {
  const n = String(keyOrTitle ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!n) return { key: '', name: 'Sin casa', color: '#3a434c', ini: '?', fg: '#ffffff' };
  const key = BOOKS[n] ? n : ALIAS[n] ?? (BOOKS[n.replace(/(us|eu|uk|au|ag)\d*$/, '')] ? n.replace(/(us|eu|uk|au|ag)\d*$/, '') : null);
  if (key) return { key, ...BOOKS[key], fg: textOn(BOOKS[key].color) };
  return { key: n, name: String(keyOrTitle), color: '#3a434c', ini: initials(keyOrTitle).slice(0, 3), fg: '#ffffff' };
}

export function bookChip(keyOrTitle, { name = true } = {}) {
  const b = bookInfo(keyOrTitle);
  return h`<span class="book" title="${b.name}"${name ? '' : raw(` aria-label="${esc(b.name)}" role="img"`)}><i class="book-i" style="--bk:${b.color};--bk-fg:${b.fg}" aria-hidden="true">${b.ini}</i>${name ? h`<span class="book-n">${b.name}</span>` : ''}</span>`;
}

// Ícono de WhatsApp para los botones de compartir (verde de la marca en styles.css, .wa-ico).
export const waIcon = raw('<svg class="wa-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/></svg>');

// ---------- imágenes con respaldo ----------
// Cadena de cada imagen: la URL de los datos (ESPN) → /api/photo (Wikimedia, por nombre) → iniciales.
// photos: lo que ya se sabe de cada /api/photo en esta pestaña ('ok' | 'miss') y dead: URLs de los datos que fallaron;
// así un repintado (la lista se refresca cada minuto) no vuelve a pedir lo que ya se sabe.
const photos = new Map();
const dead = new Set();
const photoUrl = (name, sport, kind) => (name && sport ? `/api/photo?name=${encodeURIComponent(name)}&sport=${sport}${kind ? `&kind=${kind}` : ''}` : null);
// Deporte de la liga de la ruta (#/nba/…), para cuando quien pinta no dice la liga.
const routeSport = () => (typeof location === 'undefined' ? null : leagueById(location.hash.split(/[/?]/)[1])?.sport ?? null);
// Las imágenes de ESPN vienen enormes para pintarlas a 24–56 px (headshots de 1040×760, escudos de 500×500, cientos
// de KB por lista): su redimensionador (combiner) las entrega al tamaño en pantalla ×2, en pasos fijos para que la
// caché del navegador reutilice la misma imagen entre vistas. Otra URL, intacta.
const STEPS = [48, 96, 160, 240];
export function sized(u, size) {
  const m = /^https:\/\/a\.espncdn\.com(\/i\/(?:headshots|teamlogos)\/[\w./-]+\.png)$/i.exec(u ?? '');
  if (!m) return u;
  const w = STEPS.find((s) => s >= size * 2) ?? STEPS.at(-1);
  const h = m[1].toLowerCase().startsWith('/i/headshots/') ? Math.round((w * 254) / 350) : w; // el headshot no es cuadrado
  return `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${w}&h=${h}`;
}
function avatar(url, ini, size, cls, color, photo = null) {
  const bg = hexColor(color) ?? '#1f262d';
  const next = photo && photos.get(photo) !== 'miss' ? photo : null;
  const data = sized(safeUrl(url), size);
  const u = data && !dead.has(data) ? data : next && photos.get(next) === 'ok' ? next : '';
  const more = next && next !== u ? raw(` data-photo="${esc(next)}"`) : '';
  // Sin imagen aún (o con ahorro de datos): iniciales; si hay /api/photo por probar, se cambia por la foto cuando cargue (abajo).
  if (dataSaverOn()) return h`<span class="avatar ${cls}" style="--sz:${size}px;--av:${bg}" aria-hidden="true">${ini}</span>`;
  if (!u) return h`<span class="avatar ${cls}" style="--sz:${size}px;--av:${bg}" aria-hidden="true"${more}>${ini}</span>`;
  return h`<img class="${cls}" src="${u}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" data-fallback="${ini}" data-av="${bg}"${more}>`;
}
// Un lado de tenis (trae photo): la foto del jugador con su bandera en la esquina; sin foto, iniciales con la bandera.
// Un equipo: su escudo; si falta o falla, el de /api/photo. league (o la de la ruta) dice el deporte.
export function teamLogo(team, { size = 24, league } = {}) {
  if (team != null && 'photo' in team) {
    const flag = safeUrl(team.logo);
    return h`<span class="tn-face" style="--sz:${size}px">${avatar(team.photo, initials(team.name), size, 'headshot', null, photoUrl(team.name, 'tennis'))}${flag ? h`<img class="tn-flag" src="${flag}" alt="" loading="lazy" decoding="async" data-gone>` : ''}</span>`;
  }
  const sport = leagueById(league ?? team?.league)?.sport ?? routeSport();
  return avatar(team?.logo, (team?.abbr || initials(team?.name)).slice(0, 4), size, 'team-logo', team?.color, sport && sport !== 'tennis' ? photoUrl(team?.name, sport, 'team') : null);
}
// Sin foto en los datos, se arma la de ESPN con el id del jugador; si falla, /api/photo por nombre y al final las iniciales.
const espnFace = (id, league) => { const sp = leagueById(league)?.sport; return id && sp ? `https://a.espncdn.com/i/headshots/${league === 'wnba' ? 'wnba' : sp === 'basketball' ? 'nba' : sp}/players/full/${id}.png` : null; };
export const headshot = (athlete, { size = 40, league } = {}) => avatar(athlete?.headshot ?? espnFace(athlete?.id, league), initials(athlete?.name), size, 'headshot', null,
  photoUrl(athlete?.name, leagueById(league)?.sport ?? routeSport()));

if (typeof document !== 'undefined') {
  // Si la imagen falla, se cambia por un círculo con iniciales (que conserva el /api/photo que falte probar).
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    if (img.dataset.gone != null) return img.remove(); // la bandera de adorno: sin ella queda la foto sola
    if (img.dataset.fallback == null) return;
    const src = img.getAttribute('src');
    if (src?.startsWith('/api/photo')) photos.set(src, 'miss'); else dead.add(src);
    const s = document.createElement('span');
    s.className = `avatar ${img.className}`;
    s.setAttribute('aria-hidden', 'true');
    s.style.setProperty('--sz', `${img.getAttribute('width')}px`);
    s.style.setProperty('--av', img.dataset.av || '#1f262d');
    s.textContent = img.dataset.fallback;
    if (img.dataset.photo && photos.get(img.dataset.photo) !== 'miss') s.dataset.photo = img.dataset.photo;
    img.replaceWith(s);
  }, true);

  // Iniciales con data-photo: al entrar en pantalla se prueba su /api/photo, de a dos a la vez (el servidor busca en
  // Wikidata, que corta las ráfagas). Si hay foto, reemplaza a las iniciales en todos los sitios donde esté.
  if (typeof IntersectionObserver !== 'undefined' && typeof MutationObserver !== 'undefined') {
    const queue = [];
    let busy = 0;
    const swap = (s, url) => {
      const img = document.createElement('img');
      img.className = s.className.replace(/\bavatar\b\s*/, '');
      img.alt = '';
      const size = parseInt(s.style.getPropertyValue('--sz'), 10) || 24;
      img.width = img.height = size;
      img.decoding = 'async';
      img.dataset.fallback = s.textContent;
      img.dataset.av = s.style.getPropertyValue('--av') || '#1f262d';
      img.src = url;
      s.replaceWith(img);
    };
    const pump = () => {
      while (busy < 2 && queue.length) {
        const url = queue.shift();
        if (photos.has(url)) { if (photos.get(url) === 'ok') for (const s of document.querySelectorAll('span[data-photo]')) if (s.dataset.photo === url) swap(s, url); continue; }
        busy++;
        const probe = new Image();
        const done = (ok) => {
          busy--;
          photos.set(url, ok ? 'ok' : 'miss');
          if (ok) for (const s of document.querySelectorAll('span[data-photo]')) if (s.dataset.photo === url) swap(s, url);
          pump();
        };
        probe.onload = () => done(true);
        probe.onerror = () => done(false);
        probe.src = url;
      }
    };
    const seen = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { seen.unobserve(en.target); if (en.target.dataset.photo) queue.push(en.target.dataset.photo); }
      pump();
    }, { rootMargin: '200px' });
    const watch = () => { for (const s of document.querySelectorAll('span[data-photo]:not([data-w])')) { s.dataset.w = '1'; seen.observe(s); } };
    new MutationObserver(watch).observe(document.documentElement, { childList: true, subtree: true });
    watch();
  }
}

// ---------- barras de acierto ----------
// results: booleans (true acierto, false fallo, null push) en el orden en que se muestran, o un % (0-1).
// { label: true } añade el % al lado (por defecto no, cada vista pone su etiqueta).
export function hitBar(results, { label = false } = {}) {
  let segs, pct, aria;
  if (Array.isArray(results)) {
    const r = results.slice(0, 10);
    const decided = r.filter((x) => x != null);
    const hits = decided.filter(Boolean).length;
    pct = decided.length ? hits / decided.length : null;
    segs = Array.from({ length: 10 }, (_, i) => (i >= r.length ? 'none' : r[i] == null ? 'push' : r[i] ? 'hit' : 'miss'));
    aria = pct == null ? 'Sin datos de acierto' : `Acierto ${fmtPct(pct, 0)} (${hits} de ${decided.length})`;
  } else if (Number.isFinite(results)) {
    pct = Math.min(1, Math.max(0, results));
    const on = Math.round(pct * 10);
    segs = Array.from({ length: 10 }, (_, i) => (i < on ? 'hit' : 'miss'));
    aria = `Acierto ${fmtPct(pct, 0)}`;
  } else {
    pct = null;
    segs = Array(10).fill('none');
    aria = 'Sin datos de acierto';
  }
  const tone = pct == null ? 'na' : pct >= 0.7 ? 'hi' : pct >= 0.5 ? 'mid' : 'lo';
  return h`<span class="hitbar hb-${tone}" role="img" aria-label="${aria}"><span class="hb-segs">${raw(segs.map((s) => `<i class="${s}"></i>`).join(''))}</span>${label ? h`<b class="hb-pct">${fmtPct(pct, 0)}</b>` : ''}</span>`;
}

// Estado de lesión de ESPN (en inglés) en palabras simples.
export const INJURY = { Out: 'Fuera', Questionable: 'Duda', Doubtful: 'Dudoso', 'Day-To-Day': 'Día a día', Probable: 'Probable', Suspension: 'Suspendido' };

// ---------- estados ----------
export const empty = (msg = 'No hay resultados.') => h`<p class="empty">${msg}</p>`;
export const loading = (rows = 5) => raw(`<div class="skeleton" role="status"><span class="sr-only">Cargando…</span>${'<i></i>'.repeat(rows)}</div>`);
// El botón Reintentar lo atiende app.js (data-retry vuelve a montar la vista).
export const errorBox = (err) => h`<div class="error-box" role="alert"><b>No se pudo cargar</b><p>${err?.message ?? String(err ?? 'Error desconocido')}</p><button type="button" class="btn" data-retry>Reintentar</button></div>`;

export function sourceBadge(source, remaining) {
  if (source && typeof source === 'object') ({ source, remaining } = source);
  const M = { oddsy: ['Modelo Oddsy', 'Cuotas que calcula Oddsy con datos de ESPN'], espn: ['ESPN', 'Datos públicos de ESPN'], livescore: ['LiveScore', 'Partidos y resultados públicos de LiveScore'] };
  const [txt, tip] = M[source] ?? ['Fuente desconocida', ''];
  const extra = remaining != null && remaining !== '' ? ` · ${remaining} créditos` : '';
  return h`<span class="src-badge src-${M[source] ? source : 'na'}" title="${tip}">${txt}${extra}</span>`;
}

// ---------- gráfico de barras (SVG con anchos en %, alto fijo: no deforma el texto) ----------
const COLORS = { pos: 'var(--pos)', neg: 'var(--err)', push: 'var(--muted)' };
export function barChart({ values = [], labels = [], line = null, colorFn, title = 'Gráfico de barras', height = 200, format = (v) => String(Math.round(v * 10) / 10) } = {}) {
  const n = values.length;
  if (!n) return empty('Sin datos para el gráfico.');
  const nums = values.map((v) => (Number.isFinite(v) ? v : 0));
  const hasLine = Number.isFinite(line);
  const top = 20, bottom = labels.length ? 34 : 8, plot = height - top - bottom;
  const max = Math.max(...nums, hasLine ? line : 0, 1) * 1.1;
  const y = (v) => top + plot - (Math.max(v, 0) / max) * plot;
  const slot = 100 / n, gap = slot * 0.16;
  const r2 = (x) => Math.round(x * 100) / 100;
  const color = (v, i) => {
    const c = colorFn ? colorFn(v, i) : !hasLine ? 'var(--teal)' : v > line ? 'pos' : v < line ? 'neg' : 'push';
    return COLORS[c] ?? c;
  };
  const tId = uid('chart'), dId = uid('chart');
  const desc = nums.map((v, i) => `${String(labels[i] ?? i + 1).replace(/\n/g, ' ')}: ${format(v)}`).join('; ') + (hasLine ? `. Línea: ${line}` : '');
  const bars = nums.map((v, i) => {
    const hgt = r2(Math.max(top + plot - y(v), 2)), cx = `${r2((i + 0.5) * slot)}%`;
    const lab = String(labels[i] ?? '').split('\n');
    return h`<rect x="${r2(i * slot + gap)}%" y="${r2(top + plot - hgt)}" width="${r2(slot - 2 * gap)}%" height="${hgt}" rx="3" fill="${color(v, i)}"></rect>
      <text x="${cx}" y="${r2(top + plot - hgt - 5)}" class="bc-val" text-anchor="middle">${format(values[i] ?? 0)}</text>
      ${labels.length ? h`<text x="${cx}" y="${top + plot + 14}" class="bc-lab" text-anchor="middle">${lab.map((t, j) => h`<tspan x="${cx}" dy="${j ? 12 : 0}">${t}</tspan>`)}</text>` : ''}`;
  });
  const yl = hasLine ? r2(y(line)) : 0;
  return h`<div class="chart-scroll"><svg class="bar-chart" width="100%" height="${height}" style="min-width:${n * 26}px" role="img" aria-labelledby="${tId} ${dId}">
    <title id="${tId}">${title}</title><desc id="${dId}">${desc}</desc>
    <line x1="0" x2="100%" y1="${top + plot}" y2="${top + plot}" class="bc-axis"></line>
    ${bars}
    ${hasLine ? h`<line x1="0" x2="100%" y1="${yl}" y2="${yl}" class="bc-line" stroke-dasharray="6 5"></line><text x="100%" y="${yl - 5}" class="bc-line-lab" text-anchor="end">${line}</text>` : ''}
  </svg></div>`;
}

// ---------- componentes interactivos (devuelven HTMLElement) ----------
const norm = (o) => (o && typeof o === 'object'
  ? { value: o.value ?? o.id ?? o.key, label: o.label ?? o.title ?? o.name ?? String(o.value ?? o.id ?? o.key) }
  : { value: o, label: String(o) });
const node = (tag, cls) => Object.assign(document.createElement(tag), cls ? { className: cls } : {});

// Menú desplegable. multi=true usa casillas y onChange recibe un array (vacío = "Todos").
export function dropdown({ label = '', options = [], value, multi = false, onChange, placeholder = 'Todos' } = {}) {
  const opts = options.map(norm);
  let sel = multi ? new Set([].concat(value ?? []).map(String)) : value;
  const root = node('div', 'dd');
  const menuId = uid('dd');
  root.innerHTML = h`<button type="button" class="dd-btn" aria-haspopup="true" aria-expanded="false" aria-controls="${menuId}"></button><div class="dd-menu" id="${menuId}" role="group" aria-label="${label}" hidden></div>`;
  const btn = root.firstElementChild, menu = root.lastElementChild;
  const summary = () => {
    if (!multi) return opts.find((o) => String(o.value) === String(sel))?.label ?? placeholder;
    const chosen = opts.filter((o) => sel.has(String(o.value)));
    return chosen.length === 0 ? placeholder : chosen.length === 1 ? chosen[0].label : `${chosen.length} seleccionados`;
  };
  const paint = () => {
    btn.innerHTML = h`${label ? h`<span class="dd-label">${label}</span> ` : ''}<span class="dd-val">${summary()}</span><span class="dd-caret" aria-hidden="true">▾</span>`;
    menu.innerHTML = multi
      ? h`${opts.map((o, i) => h`<label class="dd-opt"><input type="checkbox" data-i="${i}"${sel.has(String(o.value)) ? raw(' checked') : ''}> <span>${o.label}</span></label>`)}
         ${sel.size ? h`<button type="button" class="dd-clear" data-clear>Limpiar</button>` : ''}`
      : h`${opts.map((o, i) => h`<button type="button" class="dd-opt" data-i="${i}" aria-pressed="${String(o.value) === String(sel)}">${o.label}</button>`)}`;
  };
  const onDoc = (e) => { if (!root.contains(e.target)) close(); };
  function open() { menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.addEventListener('click', onDoc); }
  function close(focus) {
    menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', onDoc);
    if (focus) btn.focus();
  }
  btn.addEventListener('click', () => (menu.hidden ? open() : close()));
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); close(true); } });
  root.addEventListener('focusout', (e) => { if (e.relatedTarget && !root.contains(e.relatedTarget)) close(); });
  menu.addEventListener('click', (e) => {
    if (e.target.closest('[data-clear]')) { sel.clear(); paint(); onChange?.([]); return; }
    if (multi) return;
    const b = e.target.closest('[data-i]');
    if (!b) return;
    sel = opts[b.dataset.i].value;
    paint(); close(true); onChange?.(sel);
  });
  menu.addEventListener('change', (e) => {
    const o = opts[e.target.dataset.i];
    if (!o) return;
    e.target.checked ? sel.add(String(o.value)) : sel.delete(String(o.value));
    btn.querySelector('.dd-val').textContent = summary();
    onChange?.(opts.filter((x) => sel.has(String(x.value))).map((x) => x.value));
  });
  paint();
  return root;
}

// Tabla ordenable. columns: [{ key, label, render?(row) → Safe|texto, sort?(row) → valor, align?, className?, sortable?, defaultDir? }]
// render debe devolver h`...` para HTML (un string normal se escapa). Devuelve el contenedor con .setRows(rows).
export function sortableTable({ columns = [], rows = [], sortKey = null, sortDir = 'desc', onRowClick, pageSize = 100, emptyText = 'No hay resultados.', caption = '' } = {}) {
  const wrap = node('div', 'table-wrap');
  let data = rows, key = sortKey, dir = sortDir, limit = pageSize, shown = [];
  const valueOf = (c, r) => (c.sort ? c.sort(r) : r?.[c.key]);
  const blank = (v) => v == null || (typeof v === 'number' && Number.isNaN(v));
  const cmp = (a, b) => (blank(a) ? (blank(b) ? 0 : 1) : blank(b) ? -1 : 0);
  function sorted() {
    const c = columns.find((x) => x.key === key);
    if (!c) return data;
    const m = dir === 'asc' ? 1 : -1;
    return [...data].sort((ra, rb) => {
      const a = valueOf(c, ra), b = valueOf(c, rb);
      return cmp(a, b) || (blank(a) ? 0 : typeof a === 'number' && typeof b === 'number' ? (a - b) * m : String(a).localeCompare(String(b), 'es') * m);
    });
  }
  const cell = (c, r) => {
    const v = c.render ? c.render(r) : r?.[c.key];
    return v == null || v === '' ? '—' : v;
  };
  function draw(focusKey) {
    const all = sorted();
    shown = all.slice(0, limit);
    wrap.innerHTML = h`<table class="tbl">${caption ? h`<caption class="sr-only">${caption}</caption>` : ''}
      <thead><tr>${columns.map((c) => h`<th scope="col" class="${[c.className, c.align && `al-${c.align}`].filter(Boolean).join(' ')}"${c.key === key ? raw(` aria-sort="${dir === 'asc' ? 'ascending' : 'descending'}"`) : ''}>${c.sortable === false
        ? c.label
        : h`<button type="button" class="th-sort" data-key="${c.key}">${c.label}<span class="sort-ind" aria-hidden="true">${c.key === key ? (dir === 'asc' ? '▲' : '▼') : ''}</span></button>`}</th>`)}</tr></thead>
      <tbody>${shown.length
        ? shown.map((r, i) => h`<tr data-i="${i}"${onRowClick ? raw(' class="clickable" tabindex="0"') : ''}>${columns.map((c) => h`<td class="${[c.className, c.align && `al-${c.align}`].filter(Boolean).join(' ')}">${cell(c, r)}</td>`)}</tr>`)
        : h`<tr><td colspan="${columns.length}" class="tbl-empty">${emptyText}</td></tr>`}</tbody></table>
      ${all.length > limit ? h`<button type="button" class="btn tbl-more" data-more>Mostrar más (${all.length - limit} restantes)</button>` : ''}`;
    if (focusKey) wrap.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
  }
  const rowFrom = (e) => {
    if (!onRowClick || e.target.closest('button, a, input, select, label, textarea')) return null;
    const tr = e.target.closest('tr[data-i]');
    return tr ? shown[+tr.dataset.i] : null;
  };
  wrap.addEventListener('click', (e) => {
    const th = e.target.closest('.th-sort');
    if (th) {
      const c = columns.find((x) => x.key === th.dataset.key);
      if (key === c.key) dir = dir === 'asc' ? 'desc' : 'asc';
      else { key = c.key; dir = c.defaultDir ?? 'desc'; }
      draw(c.key);
      return;
    }
    if (e.target.closest('.tbl-more')) { limit += pageSize; draw(); return; } // no [data-more]: scrollhint.js lo pone en .table-wrap
    const r = rowFrom(e);
    if (r) onRowClick(r, e);
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'TR') return;
    const r = rowFrom(e);
    if (r) onRowClick(r, e);
  });
  wrap.setRows = (r) => { data = r; limit = pageSize; draw(); };
  draw();
  return wrap;
}

export const ui = { INJURY, esc, h, raw, waIcon, fmtOdds, fmtPct, when, ago, hitBar, bookChip, bookInfo, BOOKS, teamLogo, headshot, dropdown, sortableTable, empty, loading, errorBox, sourceBadge, barChart };
export default ui;

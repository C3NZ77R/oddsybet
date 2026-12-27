// Burbuja del asistente (Gemini): vive fuera de #view, así sigue abierta y con su historial al cambiar de vista.
import { openOverlay, closeOverlay } from './overlay.js';
import { leagueById } from './leagues.js';
import { authFetch } from './session.js';

const KEY = 'oddsy.chat';
const HELLO = 'Hola, soy el asistente de Oddsy. Pregúntame lo que quieras: cómo usar la app, qué partidos y picks hay hoy, lesiones, tenis o cómo le ha ido al modelo.';
const TIMEOUT_MS = 58_000; // el servidor corta a los 45 s y Vercel a los 60
const load = () => { try { const m = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(m) ? m.filter((x) => x && typeof x.text === 'string') : []; } catch { return []; } };
const save = (m) => { try { localStorage.setItem(KEY, JSON.stringify(m.slice(-20))); } catch { /* sin almacenamiento: queda en memoria */ } };
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? '', textContent: text ?? '' });

// Teclado del celular: solo encoge el visual viewport, así que un panel fijo al fondo queda detrás.
// Devuelve cuánto subir el panel (kb) y su alto máximo, o null si no hay teclado (manda el CSS).
// Menos de 80 px no es teclado: son barras del navegador o redondeos.
export function chatFit(vvHeight, vvTop, winHeight) {
  const kb = Math.round(winHeight - vvHeight - vvTop);
  return kb < 80 ? null : { kb, max: Math.floor(vvHeight) - 16 };
}

// Lo que viaja a /api/chat: los últimos 12 mensajes, recortados como en parseBody (lib/chat.mjs), sin los fallidos.
// Mandar todo el historial pasaba el tope de 20 000 caracteres del servidor y el chat quedaba en 413 para siempre.
export const outgoing = (msgs) => msgs.filter((m) => !m.error).slice(-12).map((m) => ({ role: m.role, text: String(m.text ?? '').slice(0, 1000) }));

// ---------- formato seguro de las respuestas ----------
// El texto del modelo nunca pasa por innerHTML: se parte en bloques y trozos, y renderReply arma nodos con textContent.
// Solo se entiende **negrita**, *cursiva*, listas y enlaces a secciones de la app; cualquier otra cosa queda como texto.
const SAFE_HREF = /^#\/[a-z0-9-]+(?:\/[a-z0-9-]+){0,4}$/, NUEVA = /^#[a-z]{2,12}(?:-[a-z0-9-]{1,60})?$/; // rutas de esta versión (#/nba/picks) y pantallas de Oddsy 2.0 (#hoy, en /); nada de http:, javascript: ni parámetros
const INLINE = /\*\*([^*\n]+?)\*\*|\*([^*\s](?:[^*\n]*[^*\s])?)\*|\[([^\]\n]{1,80})\]\(([^)\s]{1,200})\)/g;

/** Una línea → [{ t: 'text' | 'b' | 'i', v } | { t: 'link', v, href }]. */
export function parseInline(line) {
  const out = [];
  const text = (v) => { if (!v) return; if (out.at(-1)?.t === 'text') out.at(-1).v += v; else out.push({ t: 'text', v }); };
  const s = String(line ?? '');
  let last = 0;
  for (const m of s.matchAll(INLINE)) {
    text(s.slice(last, m.index));
    if (m[1] != null) out.push({ t: 'b', v: m[1] });
    else if (m[2] != null) out.push({ t: 'i', v: m[2] });
    else if (SAFE_HREF.test(m[4])) out.push({ t: 'link', v: m[3], href: m[4] });
    else if (NUEVA.test(m[4])) out.push({ t: 'link', v: m[3], href: `/${m[4]}` });
    else text(m[3]); // enlace a otra parte: queda solo su texto, sin dirección
    last = m.index + m[0].length;
  }
  text(s.slice(last));
  return out;
}

/** El texto entero → [{ type: 'p', lines: [trozos…] } | { type: 'ul' | 'ol', items: [trozos…] }]. */
export function parseReply(text) {
  const blocks = [];
  let cur = null;
  const into = (type) => (cur?.type === type ? cur : (blocks.push(cur = type === 'p' ? { type, lines: [] } : { type, items: [] }), cur));
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    let m;
    if (!line) cur = null;
    else if ((m = line.match(/^[-*•]\s+(.*)$/))) into('ul').items.push(parseInline(m[1]));
    else if ((m = line.match(/^\d{1,2}[.)]\s+(.*)$/))) into('ol').items.push(parseInline(m[1]));
    else if ((m = line.match(/^#{1,6}\s+(.*)$/))) into('p').lines.push([{ t: 'b', v: m[1].replaceAll('**', '') }]); // título de Markdown
    else into('p').lines.push(parseInline(line));
  }
  return blocks;
}

const TAG = { b: 'strong', i: 'em', link: 'a' };
/** Nodos del DOM de una respuesta. doc: para probar sin navegador. */
export function renderReply(text, doc = document) {
  const frag = doc.createDocumentFragment();
  const inline = (parent, parts) => {
    for (const p of parts) {
      if (p.t === 'text') { parent.append(doc.createTextNode(p.v)); continue; }
      const n = doc.createElement(TAG[p.t]);
      n.textContent = p.v;
      if (p.t === 'link') { n.setAttribute('href', p.href); n.className = 'chat-link'; }
      parent.append(n);
    }
  };
  for (const b of parseReply(text)) {
    const box = doc.createElement(b.type);
    if (b.type === 'p') b.lines.forEach((l, i) => { if (i) box.append(doc.createElement('br')); inline(box, l); });
    else for (const item of b.items) { const li = doc.createElement('li'); inline(li, item); box.append(li); }
    frag.append(box);
  }
  return frag;
}

// ---------- sugerencias y datos consultados ----------
/** Preguntas para arrancar: la liga abierta, los destacados de hoy (served, de GET /api/chat) y soporte. */
export function suggestions(hash = '', served = []) {
  const lg = leagueById(String(hash).match(/^#\/([a-z0-9-]+)/)?.[1] ?? '');
  const extra = (Array.isArray(served) ? served : []).filter((s) => typeof s === 'string' && s.trim() && s.length <= 80).map((s) => s.trim()).slice(0, 2);
  return [...new Set([lg ? `Mejores picks de ${lg.title} para hoy` : 'Algo seguro para hoy', ...extra, '¿Cómo le fue ayer a Oddsy?', '¿Cómo activo los avisos?',
    lg?.sport === 'tennis' ? '¿Qué partidos de tenis hay hoy?' : '¿A qué hora juegan hoy?', '¿Qué es la cuota mínima?'])].slice(0, 5);
}

const USED = { find_picks: 'predicciones de Oddsy', get_games: 'partidos', game_markets: 'mercados del partido', check_line: 'historial del jugador',
  get_injuries: 'lesiones', tennis_player: 'datos del tenista', get_record: 'registro de picks', app_help: 'guía de la app' };
/** «Consulté: predicciones de Oddsy y lesiones»: qué datos reales trae la respuesta (used, de /api/chat). */
export function usedText(used) {
  const names = [...new Set((Array.isArray(used) ? used : []).filter((u) => Object.hasOwn(USED, u)).map((u) => USED[u]))];
  return names.length ? `Consulté: ${names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names[0]}` : '';
}

export function initChat() {
  let msgs = load(), busy = false, current = null, served = [], asked = false;
  const fab = el('button', 'chat-fab'); fab.type = 'button'; fab.setAttribute('aria-controls', 'chat'); fab.setAttribute('aria-expanded', 'false'); fab.setAttribute('aria-label', 'Asistente de IA');
  fab.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4Z"/><path d="M9 10h6"/></svg>';
  const panel = el('section', 'chat'); panel.id = 'chat'; panel.hidden = true; panel.setAttribute('aria-label', 'Asistente de IA');
  const head = el('div', 'chat-head'); head.append(el('b', '', 'Asistente Oddsy'), el('span', 'chat-sub', 'IA con datos reales'));
  const reset = el('button', 'icon-btn chat-reset'); reset.type = 'button'; reset.setAttribute('aria-label', 'Empezar de nuevo'); reset.title = 'Empezar de nuevo';
  reset.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v5h5"/></svg>';
  const close = el('button', 'icon-btn', '✕'); close.type = 'button'; close.setAttribute('aria-label', 'Cerrar asistente');
  head.append(reset, close);
  const log = el('div', 'chat-log'); log.setAttribute('role', 'log'); log.setAttribute('aria-live', 'polite');

  const free = el('form', 'chat-free');
  const input = el('input'); input.placeholder = 'Pregunta lo que quieras…'; input.maxLength = 1000; input.setAttribute('aria-label', 'Mensaje'); input.enterKeyHint = 'send'; input.autocomplete = 'off'; input.setAttribute('autocapitalize', 'sentences');
  const send = el('button', 'btn', 'Enviar'); send.type = 'submit';
  free.append(input, send);
  panel.append(head, log, free);
  document.body.append(panel, fab);

  const bubble = (m, last) => {
    const b = el('div', `chat-msg ${m.role === 'user' ? 'user' : 'model'}${m.error ? ' error' : ''}`);
    if (m.role === 'model' && !m.error) b.append(renderReply(m.text)); else b.textContent = m.text;
    const note = m.role === 'model' ? usedText(m.used) : '';
    if (note) b.append(el('small', 'chat-used', note));
    if (last && m.error && m.role === 'model') { // el fallo no se reenvía a Gemini; el botón repite la pregunta
      const again = el('button', 'btn chat-retry', 'Reintentar'); again.type = 'button';
      again.onclick = () => { const q = msgs.at(-2); if (!q?.error || busy) return; msgs = msgs.slice(0, -2); ask(q.text); };
      b.append(again);
    }
    return b;
  };
  const chips = () => {
    const row = el('div', 'chat-chips'); row.setAttribute('aria-label', 'Preguntas sugeridas');
    for (const q of suggestions(location.hash, served)) { const c = el('button', 'chat-chip', q); c.type = 'button'; c.onclick = () => ask(q); row.append(c); }
    return row;
  };
  const draw = () => {
    log.replaceChildren(...(msgs.length ? msgs.map((m, i) => bubble(m, i === msgs.length - 1)) : [bubble({ role: 'model', text: HELLO }), chips()]));
    reset.hidden = !msgs.length;
    log.scrollTop = log.scrollHeight;
  };
  // Los destacados de hoy para las sugerencias; de paso deja armado el resumen del día antes del primer mensaje.
  const warm = () => {
    if (asked) return;
    asked = true;
    authFetch('/api/chat').then((r) => (r.ok ? r.json() : null)).then((b) => { served = b?.data?.suggest ?? []; if (!msgs.length && !panel.hidden) draw(); }).catch(() => {});
  };
  const phone = window.matchMedia('(max-width: 767px)'); // ahí el chat tapa la vista y atrás lo cierra
  const vv = window.visualViewport; let kb = 0;
  const fit = () => {
    const f = vv.scale > 1.01 ? null : chatFit(vv.height, vv.offsetTop, window.innerHeight); // con zoom no se distingue el teclado
    panel.classList.toggle('kb', !!f);
    if (f) { panel.style.setProperty('--kb', `${f.kb}px`); panel.style.setProperty('--chat-max', `${f.max}px`); }
    if ((f?.kb ?? 0) !== kb) { kb = f?.kb ?? 0; log.scrollTop = log.scrollHeight; }
  };
  const toggle = (open = panel.hidden) => {
    panel.hidden = !open; fab.setAttribute('aria-expanded', String(open));
    for (const ev of ['resize', 'scroll']) vv?.[open ? 'addEventListener' : 'removeEventListener'](ev, fit);
    if (!open) { panel.classList.remove('kb'); kb = 0; }
    if (open) { draw(); warm(); input.focus(); if (phone.matches) openOverlay('chat', () => toggle(false)); } else closeOverlay('chat');
  };
  fab.onclick = () => toggle();
  close.onclick = () => { toggle(false); fab.focus(); };
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { toggle(false); fab.focus(); } });
  log.addEventListener('click', (e) => { if (e.target.closest?.('a.chat-link') && phone.matches) toggle(false); }); // en el celular el chat tapa la sección
  reset.onclick = () => {
    current?.abort(); current = null; busy = false; send.disabled = false; msgs = [];
    try { localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }
    draw(); input.focus();
  };

  const typing = () => {
    const w = el('div', 'chat-msg model chat-typing'); w.setAttribute('role', 'status');
    const dots = el('span', 'chat-dots'); dots.setAttribute('aria-hidden', 'true'); dots.append(el('i'), el('i'), el('i'));
    w.append(el('span', 'sr-only', 'El asistente está escribiendo…'), dots);
    return w;
  };

  async function ask(text) {
    if (busy) return;
    busy = true; send.disabled = true;
    const mine = { role: 'user', text };
    msgs.push(mine);
    draw();
    const wait = typing(); log.append(wait); log.scrollTop = log.scrollHeight;
    const ctrl = new AbortController(); current = ctrl;
    let late = false;
    const cut = setTimeout(() => { late = true; ctrl.abort(); }, TIMEOUT_MS);
    const slow = setTimeout(() => { wait.append(el('small', 'chat-used', 'Sigo consultando los datos…')); log.scrollTop = log.scrollHeight; }, 8000);
    let reply = null, fail = '';
    try {
      const res = await authFetch('/api/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ messages: outgoing(msgs), page: `${document.title} (${location.hash})` }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || typeof body.reply !== 'string' || !body.reply.trim()) throw new Error(body.error || 'El asistente no respondió. Intenta de nuevo.');
      reply = { role: 'model', text: body.reply, ...(Array.isArray(body.used) && body.used.length && { used: body.used.slice(0, 8).map(String) }) };
    } catch (err) {
      fail = late ? 'El asistente tardó demasiado. Intenta de nuevo.' : err instanceof TypeError ? 'No hay conexión con el asistente. Revisa tu internet e intenta de nuevo.' : err.message;
    } finally { clearTimeout(cut); clearTimeout(slow); }
    if (current !== ctrl) return; // se empezó de nuevo mientras respondía: esta respuesta ya no va
    if (reply) msgs.push(reply);
    else { mine.error = true; msgs.push({ role: 'model', text: fail, error: true }); } // se ve en el chat pero no se reenvía: Gemini no debe leer el error como respuesta suya
    save(msgs); busy = false; send.disabled = false; draw();
    if (reply) reveal(reply.text);
  }
  // La respuesta aparece de a pocas palabras, como si se escribiera (unos 1,5 s como mucho). El lector de pantalla la lee
  // entera al final (aria-busy mientras tanto). Con movimiento reducido, de una vez.
  function reveal(text) {
    const b = log.querySelector('.chat-msg.model:last-of-type');
    const words = text.split(/(\s+)/);
    if (!b || words.length < 12 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const full = [...b.childNodes];
    const step = Math.max(2, Math.ceil(words.length / 60));
    let i = 0;
    log.setAttribute('aria-busy', 'true');
    const tick = () => {
      if (!b.isConnected) return log.removeAttribute('aria-busy'); // se redibujó (nuevo mensaje, reinicio): se corta
      i = Math.min(words.length, i + step * 2);
      if (i >= words.length) { b.replaceChildren(...full); log.removeAttribute('aria-busy'); log.scrollTop = log.scrollHeight; return; }
      b.replaceChildren(renderReply(words.slice(0, i).join('')));
      log.scrollTop = log.scrollHeight;
      setTimeout(tick, 25);
    };
    tick();
  }
  free.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); if (t) { input.value = ''; ask(t); } };
}

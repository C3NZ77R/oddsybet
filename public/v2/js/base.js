// Oddsy 2.0 · piezas comunes de las pantallas.
export const ahora = () => Date.now();
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
export const crudo = (s) => new Html(String(s)); // solo para html/svg propio, nunca para datos
const pinta = (v) => (v == null || v === false || v === true ? '' : v instanceof Html ? v.s : Array.isArray(v) ? v.map(pinta).join('') : esc(v));
export const h = (t, ...v) => new Html(t.reduce((a, s, i) => a + s + (i < v.length ? (typeof v[i] === 'boolean' && /="$/.test(s) ? String(v[i]) : pinta(v[i])) : ''), '')); // h`<b>${dato}</b>` ya escapa

// ── datos del servidor (/api/app/<nombre>, lib/app2) ──
// datos('jugadas') · datos('partido', { liga: 'epl', id: '740123' }) → promesa. La misma petición se comparte 60 s (fresco: true la repite).
// En la app de Android, nativa.js pone copias(url, baja, fresco): muestra lo último guardado mientras llega lo nuevo.
const cache = new Map(), VIDA = 60_000; let copias = null;
export const usaCopias = (f) => { copias = f; };
export const renueva = (url, d) => { cache.set(url, { t: Date.now(), p: Promise.resolve(d) }); };
export function datos(n, q = null, { fresco = false, vida = VIDA } = {}) {
  const url = `/api/app/${n}${q ? `?${new URLSearchParams(Object.entries(q).filter(([, v]) => v != null && v !== ''))}` : ''}`, ya = cache.get(url);
  if (ya && !fresco && Date.now() - ya.t < vida) return ya.p;
  const baja = () => fetch(url, fresco ? { cache: 'no-cache' } : {}).then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || 'No pudimos cargar los datos.'), { status: r.status }); return d.data; }).catch((e) => { throw e.status ? e : Object.assign(new Error('Sin conexión. Revisa tu internet e intenta de nuevo.'), { red: true }); });
  const p = (copias ? copias(url, baja, fresco) : baja()).catch((e) => { cache.delete(url); throw e; });
  cache.set(url, { t: Date.now(), p }); if (cache.size > 80) cache.delete(cache.keys().next().value); return p;
}
// Pieza para cuando algo no cargó: h`${noCargo(e)}` y un botón [data-reintenta] que la pantalla escucha.
export const noCargo = (e) => h`<div class="vacio"><h3>No pudimos cargar esto</h3><p>${e?.message || 'Intenta de nuevo en un momento.'}</p><button type="button" class="boton suave" data-reintenta>Reintentar</button></div>`;

// ── formato (Colombia, cuotas decimales) ──
export const pct = (p, d = 0) => `${(p * 100).toFixed(d).replace('.', ',')}\u00a0%`;
export const cuota = (x) => (x == null ? '–' : Number(x).toFixed(2));
export const num = (x, d = 0) => Number(x).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d });
export const signo = (x, d = 0) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${num(Math.abs(x), d)}`;
const TZ = 'America/Bogota', F = (o) => new Intl.DateTimeFormat('es-CO', { timeZone: TZ, ...o });
export const hora = (iso) => F({ hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).replace(/\s/g, '\u00a0');
export const fecha = (iso) => F({ day: 'numeric', month: 'short' }).format(new Date(iso));
export const diaISO = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso)); // 2026-12-26
export const cuando = (iso) => { const d = diaISO(iso), a = diaISO(ahora()), m = diaISO(ahora() + 864e5); return `${d === a ? 'hoy' : d === m ? 'mañana' : F({ weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(iso))}, ${hora(iso)}`; };
export const falta = (iso) => { const m = Math.round((Date.parse(iso) - ahora()) / 6e4); return m <= 0 ? 'ya empezó' : m < 60 ? `en\u00a0${m}\u00a0min` : `en\u00a0${Math.floor(m / 60)}\u00a0h${m % 60 ? `\u00a0${m % 60}\u00a0min` : ''}`; };
export const DEPORTE = { basket: 'Básquet', futbol: 'Fútbol', tenis: 'Tenis' };
export const clave = (g) => `${g.liga}-${g.id}`; // '#partido-' + clave(g)

// ── casas ──
// Solo se muestran precios leídos de verdad. Hoy el servidor lee Betano; otra casa entra aquí cuando se lea.
export const CASAS = { betano: { nombre: 'Betano' } };
export const ordenCasas = (casas) => Object.entries(casas ?? {}).filter(([id, c]) => c > 1 && CASAS[id]).map(([id, precio]) => ({ id, precio, ...CASAS[id] })).sort((a, b) => b.precio - a.precio);
export const mejorCasa = (casas) => ordenCasas(casas)[0] ?? null;
// veredicto: si = paga desde «desde» o más · justo = entre lo que vale y «desde» · no = paga menos de lo que vale
export const veredicto = (precio, { vale, desde }) => (precio >= desde ? { tono: 'si', texto: 'Vale la pena' } : precio >= vale ? { tono: 'justo', texto: 'Paga lo justo' } : { tono: 'no', texto: 'Paga menos de lo que vale' });
export const ver = (v) => h`<span class="ver ${v.tono}">${v.texto}</span>`;

// ── dibujo ──
const hex = (c) => { const n = parseInt(String(c || '#555').slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const luz = (c) => { const [r, g, b] = hex(c).map((v) => { v /= 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const tintaSobre = (c) => (luz(c) > 0.33 ? '#0b1114' : '#fff');
// Escudo propio (sin logos oficiales): el color y la sigla del equipo. Un tenista (trae ranking) va en una ficha redonda.
export const escudo = (e, t = 44) => { if (e && 'ranking' in e) return ficha(e, t); const c = /^#[0-9a-f]{6}$/i.test(e?.color || '') ? e.color : '#56616c', k = tintaSobre(c), a = esc((e?.abbr || e?.nombre || '?').slice(0, 4).toUpperCase());
  return crudo(`<svg class="escudo" width="${t}" height="${t}" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 2 43 8v17c0 11-8 17.5-19 21C13 42.5 5 36 5 25V8Z" fill="${c}"/><path d="M24 2 43 8v17c0 11-8 17.5-19 21Z" fill="#000" opacity=".16"/><path d="M24 3 42 8.700V25c0 10.4-7.6 16.6-18 20C13.6 41.6 6 35.4 6 25V8.700Z" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="1.6"/><text x="24" y="29" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="${a.length > 3 ? 12 : 14}" letter-spacing="-.4" fill="${k}">${a}</text></svg>`); };
const ficha = (e, t) => { const c = /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : '#5f6f00'; return crudo(`<svg class="escudo" width="${t}" height="${t}" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="${c}"/><path d="M9 9c9 8 9 22 0 30M39 9c-9 8-9 22 0 30" fill="none" stroke="#fff" stroke-opacity=".34" stroke-width="1.8"/><text x="24" y="29" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="13" fill="${tintaSobre(c)}">${esc((e.abbr || e.nombre || '?').slice(0, 3).toUpperCase())}</text></svg>`); };
// Camiseta con el dorsal: identidad del jugador sin usar su foto.
export const camiseta = (j, t = 56) => { const c = /^#[0-9a-f]{6}$/i.test(j?.color || '') ? j.color : '#56616c', k = tintaSobre(c);
  return crudo(`<svg class="camiseta" width="${t}" height="${t}" viewBox="0 0 56 56" aria-hidden="true"><path d="M17 4c1 6 5 9 11 9s10-3 11-9l8 3c-1 8 1 13 5 17v28H4V24c4-4 6-9 5-17Z" fill="${c}"/><path d="M28 13c6 0 10-3 11-9l8 3c-1 8 1 13 5 17v28H28Z" fill="#000" opacity=".15"/><path d="M17 4c1 6 5 9 11 9s10-3 11-9" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="2.2"/><path d="M4 24c4-4 6-9 5-17M52 24c-4-4-6-9-5-17M4 47h48" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="1.6"/><text x="28" y="39" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="20" letter-spacing="-1" fill="${k}">${esc(j.dorsal ?? '')}</text></svg>`); };
// Líneas de la cancha para fondos: usar dentro de un contenedor con position:relative; hereda currentColor.
export const cancha = (dep) => crudo(`<svg class="cancha" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" stroke-width="2">${dep === 'basket' ? '<path d="M400 20H40v260h360M40 104a46 46 0 0 1 0 92M400 95H292v110h108M292 114a36 36 0 0 0 0 72M400 44h-32C222 66 222 234 368 256h32M384 150m-8 0a8 8 0 1 0 16 0 8 8 0 1 0-16 0M396 134v32"/>' : dep === 'tenis' ? '<path d="M40 40h340M40 260h340M40 75h340M40 225h340M130 75v150M300 75v150M130 150h170M215 20v260M380 40v220M40 40v220"/>' : '<path d="M400 20H60v260h340M60 150m-60 0a60 60 0 1 0 120 0 60 60 0 1 0-120 0M400 70h-90v160h90M400 110h-38v80h38M310 122a40 40 0 0 0 0 56M60 20v260"/>'}</svg>`);
export const anillo = (p, t = 96) => h`<span class="anillo" style="--p:${p};--t:${t}px" role="img" aria-label="Probabilidad ${pct(p)}">${Math.round(p * 100)}%</span>`;
export const ligaTag = (x) => h`<span class="liga dep-${x.deporte}"><i class="punto"></i>${x.ligaNombre}</span>`;
export const sello = (hash, href) => !hash ? '' : h`<a class="sello" href="${href || '#registro'}"><span class="aro"></span>Huella <code>${hash.slice(0, 4)}·${hash.slice(-4)}</code></a>`;

// Regla de cuota: la pieza firma de Oddsy 2.0. Compara lo que VALE con lo que PAGA cada casa. o = {vale, desde, casas}
export const regla = ({ vale, desde, casas }) => {
  const l = ordenCasas(casas), v = [vale, desde, ...l.map((c) => c.precio)], a = Math.min(...v), b = Math.max(...v), m = Math.max((b - a) * 0.22, 0.03), min = a - m, max = b + m;
  const x = (c) => ((c - min) / (max - min)) * 100, dx = (q) => (q < 14 ? '-10%' : q > 86 ? '-90%' : '-50%'), mejor = l[0], bet = l.find((c) => c.id === 'betano');
  // Etiquetas de arriba, medidas para 280 px: siempre manda Betano (precio real); la que más paga entra si cabe, y con su marca de ejemplo
  const sitio = (c) => { const w = 82, p = (x(c.precio) / 100) * 280, s = Math.max(0, Math.min(280 - w, p - w / 2)); return { s: s - p, a: s, b: s + w }; };
  const con = new Map(); if (bet) con.set('betano', sitio(bet)); if (mejor && mejor.id !== 'betano') { const q = sitio(mejor), z = con.get('betano'); if (!z || q.a > z.b + 8 || q.b < z.a - 8) con.set(mejor.id, q); }
  const hueco = x(desde) - x(vale), juntos = hueco < 34, der = juntos && x(desde) > 70, izq = juntos && !der && x(vale) < 24; // que las dos etiquetas quepan sin pisarse ni salirse
  const dv = der ? `calc(-100% - ${hueco > 18 ? 34 : 74}px)` : izq ? '-24%' : juntos ? '-100%' : dx(x(vale)), dd = der ? '-84%' : izq ? `${hueco > 18 ? 24 : 58}px` : juntos ? '8px' : dx(x(desde));
  return h`<div class="regla" role="img" aria-label="Vale ${cuota(vale)}. Vale la pena desde ${cuota(desde)}. ${l.map((c) => `${c.nombre} paga ${cuota(c.precio)}`).join('. ')}"><div class="via"><i class="z-no" style="width:${x(vale)}%"></i><i class="z-justo" style="width:${x(desde) - x(vale)}%"></i><i class="z-si"></i></div>
  ${l.slice().reverse().map((c) => h`<span class="casa-p real" style="--x:${x(c.precio)}%;--dx:${con.has(c.id) ? Math.round(con.get(c.id).s) : 0}px">${con.has(c.id) ? h`<b class="num">${c.nombre} ${cuota(c.precio)}</b>` : ''}</span>`)}
  <span class="marca-v num" style="--x:${x(vale)}%;--dx:${dv}">Vale <b>${cuota(vale)}</b></span><span class="marca-v num" style="--x:${x(desde)}%;--dx:${dd}">Desde <b>${cuota(desde)}</b></span></div>`;
};
export const precios = (casas) => { const l = ordenCasas(casas); return h`<ul class="precios">${l.map((c, i) => h`<li class="${i ? '' : 'mejor'}"><span class="letra" aria-hidden="true">${c.nombre[0]}</span><span>${c.nombre}</span><span class="num">${cuota(c.precio)}</span></li>`)}${l.some((c) => c.id === 'betano') ? '' : h`<li class="no-hay"><span class="letra" aria-hidden="true">B</span><span>Betano</span><small class="num">sin precio leído</small></li>`}</ul>`; };

// Botón global «Avísame cuando pague…». app.js escucha [data-aviso] (js/avisos.js), abre la hoja, guarda y avisa al celular.
export const botonAviso = (a, clase = '') => h`<button type="button" class="boton ${clase}" data-aviso="${JSON.stringify(a)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/></svg><span>Avísame cuando pague ${cuota(a.desde)}</span></button>`;
// Lo que necesita un aviso para vigilar la jugada en el servidor: partido (liga, id, inicio, nombres), mercado, selección y línea.
export const datosAviso = (j) => ({ clave: j.id, texto: j.texto, sub: `${j.local.nombre} vs ${j.visitante.nombre}`, vale: j.vale, desde: j.desde, casas: j.casas, href: `#partido-${j.partido}`, partido: j.partido, inicio: j.inicio, local: j.local.nombre, visitante: j.visitante.nombre, mercado: j.mercado, seleccion: j.seleccion, linea: j.linea ?? null });
export const datosAvisoProp = (p) => ({ clave: `linea-${p.id}`, texto: `${p.jugador}: ${textoProp(p).toLowerCase()}`, sub: `${p.equipo} vs ${p.rival}`, vale: p.vale, desde: p.desde, casas: p.casas, href: `#jugador-${p.liga}-${p.jid}-${p.stat}`, partido: p.partido, inicio: p.inicio, local: p.local, visitante: p.visitante, mercado: 'jugador', seleccion: p.lado === 'mas' ? 'Más' : 'Menos', linea: p.linea, stat: p.stat, jugador: p.jugador });
export const textoProp = (p) => `${p.lado === 'mas' ? 'Más' : 'Menos'} de ${String(p.linea).replace('.', ',')} ${p.statNombre}`;

// Tarjeta de jugada (lista): lleva al partido
export const tarjeta = (j) => { const m = mejorCasa(j.casas), v = m && veredicto(m.precio, j); return h`<a class="jugada" href="#partido-${j.partido}">${anillo(j.p, 62)}<h3>${j.texto}</h3><span class="paga num">${cuota(m ? m.precio : j.vale)}<small>${m ? m.nombre : 'es lo que vale'}</small></span><span class="linea2">${ligaTag(j)}<span>${cuando(j.inicio)}</span>${v ? ver(v) : ''}</span></a>`; };

// ── hoja inferior y brindis ──
export const hoja = (titulo, cuerpo) => { document.querySelector('dialog.hoja')?.remove(); const d = document.createElement('dialog'); d.className = 'hoja'; d.setAttribute('aria-label', titulo);
  d.innerHTML = h`<div class="cont"><div class="cab"><h2>${titulo}</h2><button type="button" class="ico" data-cerrar aria-label="Cerrar"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>${cuerpo}</div>`;
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-cerrar]')) d.close(); }); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); return d; };
let bt; export const brindis = (texto) => { clearTimeout(bt); document.querySelector('.brindis')?.remove(); const b = document.createElement('div'); b.className = 'brindis'; b.setAttribute('role', 'status'); b.textContent = texto; document.body.append(b); bt = setTimeout(() => b.remove(), 3200); };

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
// Una petición colgada se corta a los 20 s: mejor decirlo que dejar «Cargando…» para siempre.
// En la app de Android, nativa.js pone copias(url, baja, fresco): muestra lo último guardado mientras llega lo nuevo.
const cache = new Map(), VIDA = 60_000; let copias = null;
export const usaCopias = (f) => { copias = f; };
export const renueva = (url, d) => { cache.set(url, { t: Date.now(), p: Promise.resolve(d) }); };
export const LIMITE_MS = 20_000;
export const sinRed = (e) => Object.assign(new Error(e?.name === 'TimeoutError' ? 'La conexión está muy lenta. Intenta de nuevo.' : 'Sin conexión. Revisa tu internet e intenta de nuevo.'), { red: true, code: 'red' });
// entrada.js puede haber pedido esto antes de que cargaran los módulos (self.oddsyAdelanto): se usa una sola vez.
export const adelantado = (url) => { const a = globalThis.oddsyAdelanto, p = a?.[url]; if (p) delete a[url]; return p; };
const baja = (url, fresco) => { const va = () => fetch(url, { signal: AbortSignal.timeout(LIMITE_MS), ...(fresco && { cache: 'no-cache' }) }), a = fresco ? null : adelantado(url); return a ? a.catch(va) : va(); };
// «ESPN respondió 500» le sirve al registro, no a la persona
const claro = (t) => (!t ? 'No pudimos cargar los datos.' : /respondió|conectar con/.test(t) ? 'La fuente de los datos no responde. Intenta de nuevo en un momento.' : t);
export function datos(n, q = null, { fresco = false, vida = VIDA } = {}) {
  const url = `/api/app/${n}${q ? `?${new URLSearchParams(Object.entries(q).filter(([, v]) => v != null && v !== ''))}` : ''}`, ya = cache.get(url);
  if (ya && !fresco && Date.now() - ya.t < vida) return ya.p;
  const trae = () => baja(url, fresco).then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(claro(d.error)), { status: r.status }); return d.data; }).catch((e) => { throw e.status ? e : sinRed(e); });
  const p = (copias ? copias(url, trae, fresco) : trae()).catch((e) => { cache.delete(url); throw e; });
  cache.set(url, { t: Date.now(), p }); if (cache.size > 80) cache.delete(cache.keys().next().value); return p;
}
// Pieza para cuando algo no cargó: h`${noCargo(e)}` y un botón [data-reintenta] que la pantalla escucha.
export const noCargo = (e) => h`<div class="vacio"><h2>No pudimos cargar esto</h2><p>${e?.message || 'Intenta de nuevo en un momento.'}</p><button type="button" class="boton suave" data-reintenta>Reintentar</button></div>`;

// ── formato (Colombia, cuotas decimales) ──
export const pct = (p, d = 0) => `${(p * 100).toFixed(d).replace('.', ',')}\u00a0%`;
export const cuota = (x) => (x == null ? '–' : Number(x).toFixed(2));
export const num = (x, d = 0) => (!d && Number.isInteger(x) && Math.abs(x) < 1e15 ? String(x).replace(/\B(?=(\d{3})+$)/g, '.') : Number(x).toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const signo = (x, d = 0) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${num(Math.abs(x), d)}`;
// Crear un Intl.DateTimeFormat cuesta mil veces más que usarlo y una pantalla formatea cientos de fechas: uno por formato.
//   formato({ weekday: 'long' }).format(new Date(iso)) → siempre hora de Colombia
const TZ = 'America/Bogota', formatos = new Map();
export const formato = (o, idioma = 'es-CO') => { const k = idioma + JSON.stringify(o); let f = formatos.get(k); if (!f) formatos.set(k, f = new Intl.DateTimeFormat(idioma, { timeZone: TZ, ...o })); return f; };
// Las que salen en todas las pantallas van a mano: preparar los Intl que usa la portada le costaba a un celular lento más que
// dibujarla. Colombia no cambia de hora (UTC−5 todo el año). test/v2-nucleo.test.mjs las compara con Intl, hora por hora.
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'], DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const enBogota = (iso) => { const d = new Date(new Date(iso).getTime() - 5 * 36e5); if (Number.isNaN(d.getTime())) throw new RangeError('Fecha que no se entiende'); return d; };
export const hora = (iso) => { const d = enBogota(iso), x = d.getUTCHours(); return `${x % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}\u00a0${x < 12 ? 'a' : 'p'}.\u00a0m.`; };
export const fecha = (iso) => { const d = enBogota(iso); return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };
export const diaISO = (iso) => enBogota(iso).toISOString().slice(0, 10); // 2026-12-26
export const cuando = (iso) => { const d = diaISO(iso), a = diaISO(ahora()), m = diaISO(ahora() + 864e5); return `${d === a ? 'hoy' : d === m ? 'mañana' : `${DIAS[enBogota(iso).getUTCDay()]}, ${fecha(iso)}`}, ${hora(iso)}`; };
export const falta = (iso) => { const m = Math.round((Date.parse(iso) - ahora()) / 6e4); return m <= 0 ? 'ya empezó' : m < 60 ? `en\u00a0${m}\u00a0min` : `en\u00a0${Math.floor(m / 60)}\u00a0h${m % 60 ? `\u00a0${m % 60}\u00a0min` : ''}`; };
export const DEPORTE = { basket: 'Básquet', futbol: 'Fútbol', tenis: 'Tenis', mesa: 'Tenis de mesa' };
export const DEP_CORTO = { ...DEPORTE, mesa: 'Mesa' }; // en una fila de botones, donde el nombre entero no cabe
export const clave = (g) => `${g.liga}-${g.id}`; // '#partido-' + clave(g)
// Una cosa, un nombre en toda la app.
export const SUPERFICIE = { cemento: 'Cemento', arcilla: 'Arcilla', cesped: 'Césped', techo: 'Bajo techo' };
export const RESULTADO = { ganada: 'Se cumplió', perdida: 'No se cumplió', nula: 'Anulada', pendiente: 'Por cerrar' }; // nuestras jugadas
export const TU_APUESTA = { ganada: 'Ganaste', perdida: 'Perdiste', nula: 'Te devolvieron', pendiente: 'Por cerrar' }; // lo que anotaste en «Mis apuestas»
export const SIN_PRECIO = 'Sin precio de Betano'; // corto; en una frase: «Todavía no hemos leído el precio de Betano»

// ── casas ──
// Solo se muestran precios leídos de verdad. Hoy el servidor lee Betano; otra casa entra aquí cuando se lea.
export const CASAS = { betano: { nombre: 'Betano' } };
export const ordenCasas = (casas) => Object.entries(casas ?? {}).filter(([id, c]) => c > 1 && CASAS[id]).map(([id, precio]) => ({ id, precio, ...CASAS[id] })).sort((a, b) => b.precio - a.precio);
export const mejorCasa = (casas) => ordenCasas(casas)[0] ?? null;
// veredicto: si = paga desde «desde» o más · justo = entre lo que vale y «desde» · no = paga menos de lo que vale. Con las mismas palabras en todas las pantallas.
export const veredicto = (precio, { vale, desde }) => (precio >= desde ? { tono: 'si', texto: 'Vale la pena' } : precio >= vale ? { tono: 'justo', texto: 'Paga lo justo' } : { tono: 'no', texto: 'No vale la pena' });
/** La frase que explica el veredicto; sin precio leído dice qué esperar. porque(1.7, { vale, desde }) */
export const porque = (precio, { vale, desde }) => (precio == null ? `Vale la pena si te pagan ${cuota(desde)} o más.` : precio >= desde ? `Betano paga ${cuota(precio)} y vale ${cuota(vale)}.` : precio >= vale ? `Betano paga ${cuota(precio)}, casi lo mismo que vale. Vale la pena desde ${cuota(desde)}.` : `Betano paga ${cuota(precio)}, menos de los ${cuota(vale)} que vale. Vale la pena desde ${cuota(desde)}.`);
export const ver = (v) => h`<span class="ver ${v.tono}">${v.texto}</span>`;

// ── dibujo ──
const hex = (c) => { const n = parseInt(String(c || '#555').slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const luz = (c) => { const [r, g, b] = hex(c).map((v) => { v /= 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const tintaSobre = (c) => (luz(c) > 0.33 ? '#0b1114' : '#fff');
// Escudo propio (sin logos oficiales): el color y la sigla del equipo. Un tenista (trae ranking) va en una ficha redonda.
export const escudo = (e, t = 44) => { if (e && 'ranking' in e) return ficha(e, t); const c = /^#[0-9a-f]{6}$/i.test(e?.color || '') ? e.color : '#56616c', k = tintaSobre(c), a = esc((e?.abbr || e?.nombre || '?').slice(0, 4).toUpperCase());
  return crudo(`<svg class="escudo" width="${t}" height="${t}" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 2 43 8v17c0 11-8 17.5-19 21C13 42.5 5 36 5 25V8Z" fill="${c}"/><path d="M24 2 43 8v17c0 11-8 17.5-19 21Z" fill="#000" opacity=".16"/><path d="M24 3 42 8.700V25c0 10.4-7.6 16.6-18 20C13.6 41.6 6 35.4 6 25V8.700Z" fill="none" stroke="${luz(c) > 0.8 ? '#0b1114' : '#fff'}" stroke-opacity=".3" stroke-width="1.6"/><text x="24" y="29" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="${a.length > 3 ? 12 : 14}" letter-spacing="-.4" fill="${k}">${a}</text></svg>`); };
const ficha = (e, t) => { const c = /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : '#5f6f00'; return crudo(`<svg class="escudo" width="${t}" height="${t}" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="${c}"/><path d="M9 9c9 8 9 22 0 30M39 9c-9 8-9 22 0 30" fill="none" stroke="#fff" stroke-opacity=".34" stroke-width="1.8"/><text x="24" y="29" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="13" fill="${tintaSobre(c)}">${esc((e.abbr || e.nombre || '?').slice(0, 3).toUpperCase())}</text></svg>`); };
// Camiseta con el dorsal: identidad del jugador sin usar su foto.
export const camiseta = (j, t = 56) => { const c = /^#[0-9a-f]{6}$/i.test(j?.color || '') ? j.color : '#56616c', k = tintaSobre(c);
  return crudo(`<svg class="camiseta" width="${t}" height="${t}" viewBox="0 0 56 56" aria-hidden="true"><path d="M17 4c1 6 5 9 11 9s10-3 11-9l8 3c-1 8 1 13 5 17v28H4V24c4-4 6-9 5-17Z" fill="${c}"/><path d="M28 13c6 0 10-3 11-9l8 3c-1 8 1 13 5 17v28H28Z" fill="#000" opacity=".15"/><path d="M17 4c1 6 5 9 11 9s10-3 11-9" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="2.2"/><path d="M4 24c4-4 6-9 5-17M52 24c-4-4-6-9-5-17M4 47h48" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="1.6"/><text x="28" y="39" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="20" letter-spacing="-1" fill="${k}">${esc(j.dorsal ?? '')}</text></svg>`); };
// Líneas de la cancha para fondos: usar dentro de un contenedor con position:relative; hereda currentColor.
export const cancha = (dep) => crudo(`<svg class="cancha" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" stroke-width="2">${dep === 'basket' ? '<path d="M400 20H40v260h360M40 104a46 46 0 0 1 0 92M400 95H292v110h108M292 114a36 36 0 0 0 0 72M400 44h-32C222 66 222 234 368 256h32M384 150m-8 0a8 8 0 1 0 16 0 8 8 0 1 0-16 0M396 134v32"/>' : dep === 'tenis' ? '<path d="M40 40h340M40 260h340M40 75h340M40 225h340M130 75v150M300 75v150M130 150h170M215 20v260M380 40v220M40 40v220"/>' : dep === 'mesa' ? '<path d="M30 50h340v200H30ZM30 150h340M200 30v240"/>' : '<path d="M400 20H60v260h340M60 150m-60 0a60 60 0 1 0 120 0 60 60 0 1 0-120 0M400 70h-90v160h90M400 110h-38v80h38M310 122a40 40 0 0 0 0 56M60 20v260"/>'}</svg>`);
export const anillo = (p, t = 96) => h`<span class="anillo" style="--p:${p};--t:${t}px" role="img" aria-label="Probabilidad ${pct(p)}">${Math.round(p * 100)}%</span>`;
export const ligaTag = (x) => h`<span class="liga dep-${x.deporte}"><i class="punto"></i>${x.ligaNombre}</span>`;
export const sello = (hash, href) => !hash ? '' : h`<a class="sello" href="${href || '#registro'}"><span class="aro"></span>Huella <code>${hash.slice(0, 4)}·${hash.slice(-4)}</code></a>`;

// «Dijimos / Pasó»: la misma comparación en toda la app. dicho y paso van de 0 a 1; el dibujo se lee como una sola frase.
export const dijimosPaso = (dicho, paso, { d = 0 } = {}) => h`<div class="dijimos-paso" role="img" aria-label="Dijimos ${pct(dicho, d)} y pasó ${pct(paso, d)}"><span>Dijimos</span><i style="--w:${+(dicho * 100).toFixed(1)}%"></i><b class="num">${pct(dicho, d)}</b><span>Pasó</span><i class="real" style="--w:${+(paso * 100).toFixed(1)}%"></i><b class="num">${pct(paso, d)}</b></div>`;

// Escala de la regla: fija, para que dos reglas se puedan comparar. Va de 20 % por debajo de lo que vale a 30 % por encima;
// lo que se sale queda pegado al borde y su etiqueta lleva una flecha. enRegla(vale)(1.85) → { x: 0–100, fuera: -1 | 0 | 1 }
export const enRegla = (vale) => (v) => { const x = (v / vale - 0.8) * 200; return { x: Math.min(97, Math.max(3, x)), fuera: x > 100 ? 1 : x < 0 ? -1 : 0 }; };
export const conFlecha = (t, fuera) => (fuera > 0 ? h`${t}<span aria-hidden="true"> →</span>` : fuera < 0 ? h`<span aria-hidden="true">← </span>${t}` : t);
// Regla de cuota: la pieza firma de Oddsy 2.0. Compara lo que VALE con lo que PAGA cada casa. o = {vale, desde, casas}
export const regla = ({ vale, desde, casas }) => {
  const l = ordenCasas(casas), en = enRegla(vale), xv = en(vale).x, xd = en(desde).x;
  // Etiquetas de arriba, medidas para 280 px: manda Betano (precio leído); la que más paga entra si cabe al lado
  const sitio = (c) => { const { x, fuera } = en(c.precio), w = fuera ? 100 : 82, p = (x / 100) * 280, s = Math.max(0, Math.min(280 - w, p - w / 2)); return { s: s - p, a: s, b: s + w }; };
  const mejor = l[0], bet = l.find((c) => c.id === 'betano'), con = new Map(); if (bet) con.set('betano', sitio(bet)); if (mejor && mejor.id !== 'betano') { const q = sitio(mejor), z = con.get('betano'); if (!z || q.a > z.b + 8 || q.b < z.a - 8) con.set(mejor.id, q); }
  return h`<div class="regla" role="img" aria-label="Vale ${cuota(vale)}. Vale la pena desde ${cuota(desde)}. ${l.map((c) => `${c.nombre} paga ${cuota(c.precio)}`).join('. ')}"><div class="via"><i class="z-no" style="width:${xv}%"></i><i class="z-justo" style="width:${Math.max(0, xd - xv)}%"></i><i class="z-si"></i></div>
  ${l.slice().reverse().map((c) => { const { x, fuera } = en(c.precio), q = con.get(c.id); return h`<span class="casa-p" style="--x:${x}%;--dx:${q ? Math.round(q.s) : 0}px">${q ? h`<b class="num">${conFlecha(`${c.nombre} ${cuota(c.precio)}`, fuera)}</b>` : ''}</span>`; })}
  <span class="marca-v num" style="--x:${xv}%;--dx:-100%">Vale <b>${cuota(vale)}</b></span><span class="marca-v num" style="--x:${xd}%;--dx:8px">Desde <b>${cuota(desde)}</b></span></div>`;
};
export const precios = (casas) => { const l = ordenCasas(casas); return h`<ul class="precios">${l.map((c, i) => h`<li class="${i ? '' : 'mejor'}"><span class="letra" aria-hidden="true">${c.nombre[0]}</span><span>${c.nombre}</span><span class="num">${cuota(c.precio)}</span></li>`)}${l.some((c) => c.id === 'betano') ? '' : h`<li class="no-hay"><span class="letra" aria-hidden="true">B</span><span>Betano</span><small class="num">sin precio</small></li>`}</ul>`; };

// Botón global «Avísame cuando pague…». app.js escucha [data-aviso] (js/avisos.js), abre la hoja, guarda y avisa al celular.
export const botonAviso = (a, clase = '') => h`<button type="button" class="boton ${clase}" aria-haspopup="dialog" data-aviso="${JSON.stringify(a)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/></svg><span>Avísame cuando pague ${cuota(a.desde)}</span></button>`;
// Lo que necesita un aviso para vigilar la jugada en el servidor: partido (liga, id, inicio, nombres), mercado, selección y línea.
export const datosAviso = (j) => ({ clave: j.id, texto: j.texto, sub: `${j.local.nombre} vs ${j.visitante.nombre}`, vale: j.vale, desde: j.desde, casas: j.casas, href: `#partido-${j.partido}`, partido: j.partido, inicio: j.inicio, local: j.local.nombre, visitante: j.visitante.nombre, mercado: j.mercado, seleccion: j.seleccion, linea: j.linea ?? null });
export const datosAvisoProp = (p) => ({ clave: `linea-${p.id}`, texto: `${p.jugador}: ${textoProp(p).toLowerCase()}`, sub: `${p.equipo} vs ${p.rival}`, vale: p.vale, desde: p.desde, casas: p.casas, href: `#jugador-${p.liga}-${p.jid}-${p.stat}`, partido: p.partido, inicio: p.inicio, local: p.local, visitante: p.visitante, mercado: 'jugador', seleccion: p.lado === 'mas' ? 'Más' : 'Menos', linea: p.linea, stat: p.stat, jugador: p.jugador });
export const textoProp = (p) => `${p.lado === 'mas' ? 'Más' : 'Menos'} de ${String(p.linea).replace('.', ',')} ${p.statNombre}`;

// Tarjeta de jugada (lista): lleva al partido
export const tarjeta = (j) => { const m = mejorCasa(j.casas), v = m && veredicto(m.precio, j); return h`<a class="jugada" href="#partido-${j.partido}">${anillo(j.p, 62)}<h3>${j.texto}</h3><span class="paga num">${cuota(m ? m.precio : j.vale)}<small>${m ? m.nombre : 'es lo que vale'}</small></span><span class="linea2">${ligaTag(j)}<span>${cuando(j.inicio)}</span>${v ? ver(v) : ''}</span></a>`; };

// ── foco, anuncios y repintado ──
/** Lleva el foco a un control o a un título (que no lo recibe solo), sin mover la pantalla. */
export const enfoca = (n) => { if (!n) return; if (!n.matches('a[href],button,input,select,textarea,summary')) n.tabIndex = -1; n.focus({ preventScroll: true }); };
// Los lectores de pantalla anuncian lo que cambia en una región que ya existía: por eso se crea vacía y el texto entra después.
const region = (casa, clase) => { let r = [...(casa.children ?? [])].find((x) => x.classList.contains(clase)); if (r) return r; r = document.createElement('div'); r.className = clase; r.setAttribute('role', 'status'); casa.append(r); return r; };
const enTope = () => document.querySelector('dialog[open]') ?? document.body; // con un diálogo abierto, lo de afuera no se lee ni se toca
let va; /** Dice algo solo a los lectores de pantalla (resultados de una búsqueda, por ejemplo), cuando la persona deja de escribir. */
export const anuncia = (texto, espera = 500) => { clearTimeout(va); const r = region(enTope(), 'voz'); va = setTimeout(() => { r.textContent = r.textContent === texto ? `${texto}\u00a0` : texto; }, espera); };

// Qué listas corrió la persona hacia un lado. Preguntarle scrollLeft a cada elemento en cada repintado obliga a recalcular toda la página.
const corridos = new Set();
globalThis.document?.addEventListener?.('scroll', ({ target: n }) => { if (n.nodeType === 1) corridos.add(n); }, { capture: true, passive: true });
const pintado = new WeakMap(), TOCA = 'a[href],button,input,select,textarea,summary,[tabindex]';
const senas = (n) => (n.id ? `#${CSS.escape(n.id)}` : n.localName + [...n.attributes].filter((a) => /^(data-(?!aviso$|antes$)|href$|name$|value$)/.test(a.name)).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join(''));
/** Cambia el contenido de una caja solo si de verdad cambió, y deja a la persona donde estaba: foco, <details> abiertos y listas corridas.
 *  solo: true → lo pide un reloj, no la persona: si está escribiendo o eligiendo en un campo, no se toca (vuelve en la próxima vuelta).
 *  → true si pintó. */
export function repinta(caja, html, { solo = false } = {}) {
  const s = String(html), ya = pintado.get(caja); if (ya && ya.s === s && ya.n === caja.firstChild) return false;
  const a = document.activeElement, dentro = a && a !== caja && caja.contains(a) ? a : null;
  if (solo && dentro?.matches('select,textarea,input')) return false;
  const como = dentro && senas(dentro), cual = dentro ? [...caja.querySelectorAll(como)].indexOf(dentro) : -1, puesto = dentro ? [...caja.querySelectorAll(TOCA)].indexOf(dentro) : -1;
  const abiertos = [...caja.querySelectorAll('details')].map((d) => d.open);
  for (const n of corridos) if (!n.isConnected) corridos.delete(n);
  const suyos = [...corridos].filter((n) => n !== caja && caja.contains(n) && n.scrollLeft > 0), todos = suyos.length ? [...caja.querySelectorAll('*')] : [], corridas = suyos.map((n) => [todos.indexOf(n), n.scrollLeft]);
  caja.innerHTML = s; pintado.set(caja, { s, n: caja.firstChild });
  caja.querySelectorAll('details').forEach((d, i) => { if (abiertos[i]) d.open = true; });
  if (corridas.length) { const t = caja.querySelectorAll('*'); for (const [i, x] of corridas) if (t[i]) t[i].scrollLeft = x; }
  if (dentro) { const t = [...caja.querySelectorAll(TOCA)]; enfoca(caja.querySelectorAll(como)[cual] ?? t[Math.min(puesto, t.length - 1)] ?? caja); }
  return true;
}

// ── hoja inferior y brindis ──
// Si ya había una hoja abierta se cierra de verdad (corre su limpieza) y la nueva hereda el botón que abrió la primera: al cerrar, el foco vuelve ahí.
const abrio = new WeakMap();
export const hoja = (titulo, cuerpo) => { const antes = document.querySelector('dialog.hoja'), desde = (antes && abrio.get(antes)) || document.activeElement; if (antes) { antes.close(); antes.remove(); }
  const d = document.createElement('dialog'); d.className = 'hoja'; d.setAttribute('aria-label', titulo); abrio.set(d, desde);
  d.innerHTML = h`<div class="cont"><div class="cab"><h2>${titulo}</h2><button type="button" class="ico" data-cerrar aria-label="Cerrar"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>${cuerpo}</div>`;
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-cerrar]')) d.close(); });
  d.addEventListener('close', () => { const dicho = d.querySelector('.brindis')?.textContent && ultimo; d.remove(); if (dicho) brindis(...dicho); const a = document.activeElement; if (desde?.isConnected && (!a || a === document.body)) desde.focus({ preventScroll: true }); });
  document.body.append(d); d.showModal(); return d; };
/** Aviso corto. Con una hoja abierta sale dentro de ella (lo de afuera queda inerte). mal: true → es un error: dura más. ir: ['#avisos', 'Ver'] → lleva a donde está lo que cuenta. */
let bt, ultimo; export const brindis = (texto, o = {}) => { const { mal = false, ir = null } = o; clearTimeout(bt); ultimo = [texto, o]; const b = region(enTope(), 'brindis'); b.textContent = '';
  bt = setTimeout(() => { if (ir) b.innerHTML = h`<span>${texto}</span><a href="${ir[0]}">${ir[1]}</a>`; else b.textContent = texto; bt = setTimeout(() => { b.textContent = ''; }, Math.max(mal || ir ? 7000 : 3200, Math.min(9000, String(texto).length * 80))); }, 60); };

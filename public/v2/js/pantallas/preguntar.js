// Busca o pregunta. Mientras escribes salen partidos, jugadores y pantallas (de los datos ya cargados, sin esperar a nadie);
// lo que sea una pregunta va a la IA del servidor (POST /api/chat, Gemini con los datos de Oddsy). La respuesta es texto: aquí se
// parte en trozos y se pinta con h, nunca como html. La charla se guarda solo en este navegador, en la misma llave y con la
// misma forma que la versión clásica (public/chat.js).
import { h, crudo, datos, ahora, cuando, diaISO, escudo, num, pct, repinta, enfoca, anuncia, DEPORTE, LIMITE_MS } from '../base.js';

// ── buscar ──
// Una letra por letra: así las posiciones del texto doblado y del original son las mismas.
export const doblar = (s) => [...String(s ?? '')].map((c) => (c.length > 1 ? c : (c.normalize('NFD')[0].toLowerCase()[0] ?? c))).join('');
// Como suena: «alcaras» encuentra a Alcaraz, «sabalenca» a Sabalenka y «espurs» a los Spurs.
const suena = (s) => s.replace(/^es(?=[bcdfgkpqt])/, 's').replace(/ph/g, 'f').replace(/qu(?=[ei])/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/ck|c|q/g, 'k').replace(/z/g, 's').replace(/v/g, 'b').replace(/w/g, 'u').replace(/ll|y/g, 'i').replace(/h/g, '').replace(/(.)\1+/g, '$1');
const OTRO = { barca: 'barcelona', barsa: 'barcelona', baloncesto: 'basquet', basket: 'basquet', basketball: 'basquet', soccer: 'futbol', ucl: 'champions' };
const VACIAS = new Set('a al ante como con contra cual cuando cuanto cuantos de del donde e el en entre es esta este fue hay hoy juega juegan la las le les lo los manana me mejor mi nos o opinas para partido partidos por pregunta que quien se si su sus un una va van vale vs y ya'.split(' '));
const trozos = (s) => doblar(s).split(/[^a-z0-9]+/).filter(Boolean), palabras = (s) => trozos(s).map((t) => OTRO[t] ?? t);
const PANTALLAS = [
  ['#hoy', 'Hoy', 'Las jugadas y los partidos del día', 'picks apuestas mejores inicio jugada partidos'], ['#predice', 'Predice', 'Di quién gana y arma tu racha', 'votar pronostico elegir'],
  ['#jugadores', 'Jugadores', 'Puntos, rebotes, remates y más', 'props lineas'], ['#rachas', 'Rachas de equipos', 'Cuántas siguen y cuántas se acaban', 'tendencias populares'],
  ['#tenis', 'Duelo de tenistas', 'Compara a dos y mira el ranking por superficie', 'tenis atp wta comparar superficie arcilla cemento cesped torneos'], ['#mesa', 'Tenis de mesa', 'Jugadores, rachas y lo que sigue', 'ping pong czech liga pro republica checa'], ['#registro', 'Aciertos y fallos', 'Todo lo que dijimos y cómo terminó', 'registro historial resultados'],
  ['#casas', '¿Vale la pena?', 'Escribe la cuota y te decimos', 'cuota calculadora betano combinada precio'], ['#mias', 'Mis apuestas', 'Las que anotaste y tu límite', 'banco plata limite boleto'],
  ['#avisos', 'Mis avisos', 'Te suena cuando paguen lo que pides', 'notificaciones alertas campana'], ['#gemas', 'Gemas', 'Gánalas y abre la jugada estrella', 'video premio'],
  ['#estrella', 'Jugada estrella', 'Se abre con gemas', ''], ['#ranking', 'Tabla de la gente', 'Quién lleva la racha más larga ahora', 'rachas ranking clasificacion amigos'],
  ['#cuenta', 'Mi cuenta', 'Tu nombre, tu avatar y tus datos', 'perfil clave contrasena correo salir borrar'], ['#mas', 'Más', 'Tema, deportes, pausa y ayuda', 'ajustes configuracion oscuro claro pausa ayuda contacto'],
];
/** Lo que se puede encontrar: { tipo, titulo, sub, href, …lo que se pinta, claves, sonido } */
export function armaIndice({ partidos = [], lineas = [], ranking = null } = {}) {
  const ix = [], vistos = new Set(), pon = (x, ...txt) => { const c = [...new Set(txt.flatMap(trozos))]; ix.push({ ...x, claves: c, sonido: c.map(suena) }); };
  for (const g of partidos) if (g?.local && g?.visitante) pon({ tipo: 'partido', g, href: `#partido-${g.clave}`, titulo: `${g.local.nombre} vs ${g.visitante.nombre}`, sub: `${g.ligaNombre}, ${g.estado === 'final' ? 'terminado' : g.estado === 'aplazado' ? 'aplazado' : g.estado === 'vivo' ? g.detalle || 'en juego' : cuando(g.inicio)}` }, g.local.nombre, g.visitante.nombre, g.local.abbr, g.visitante.abbr, g.ligaNombre, g.torneo, DEPORTE[g.deporte]);
  const jugador = (liga, id, x) => { const k = `${liga}-${id}`; if (id == null || vistos.has(k)) return; vistos.add(k); pon({ tipo: 'jugador', href: `#jugador-${k}`, ...x }, x.titulo, x.equipo); };
  for (const l of lineas) jugador(l.liga, l.jid, { titulo: l.jugador, sub: [l.equipo, l.ligaNombre].filter(Boolean).join(', '), equipo: l.equipo, e: { nombre: l.jugador, abbr: l.dorsal != null ? String(l.dorsal) : trozos(l.jugador).at(-1)?.slice(0, 3), color: l.color, ...(l.deporte === 'tenis' && { ranking: null }) } });
  for (const [tour, filas] of Object.entries(ranking ?? {})) for (const x of filas) jugador(tour, x.id, { titulo: x.nombre, sub: [x.ranking && `${x.ranking}.º del mundo`, x.pais].filter(Boolean).join(', '), e: x });
  for (const [href, titulo, sub, otras] of PANTALLAS) pon({ tipo: 'pantalla', href, titulo, sub }, titulo, otras);
  return ix;
}
const PESO = { partido: 3, jugador: 2, pantalla: 1 };
/** Lo que se parece a lo escrito: tienen que estar todas las palabras, por el comienzo o por como suenan. A igual parecido, los tenistas quedan por ranking. */
export function busca(texto, ix, n = 8) {
  const q = palabras(texto), utiles = q.filter((t) => !VACIAS.has(t)), ts = (utiles.length ? utiles : q).map((t) => ({ t, s: suena(t) })), out = []; if (!ts.length) return out;
  const vale = (x, { t, s }) => (x.claves.includes(t) ? 4 : t.length > 1 && x.claves.some((c) => c.startsWith(t)) ? 3 : s.length > 2 && x.sonido.some((c) => c.startsWith(s)) ? 2 : t.length === 1 && x.claves.some((c) => c[0] === t) ? 1 : 0);
  for (const x of ix) { const p = ts.map((t) => vale(x, t)); if (p.every(Boolean)) out.push({ x, pts: p.reduce((a, b) => a + b) * 10 + PESO[x.tipo] * 2 + (x.tipo !== 'jugador' && x.href !== '#mesa' /* «tenis» a secas es el otro */ && x.claves[0]?.startsWith(ts[0].t) ? 3 : 0) }); }
  return out.sort((a, b) => b.pts - a.pts).slice(0, n).map((o) => o.x);
}
/** Cuando la IA no responde: lo de Oddsy que se nombra en la pregunta. */
export function nombrados(texto, ix, n = 4) {
  const ts = palabras(texto).filter((t) => t.length > 3 && !VACIAS.has(t));
  return ix.map((x) => ({ x, pts: ts.filter((t) => x.claves.includes(t)).length + PESO[x.tipo] / 10 })).filter((o) => o.pts >= 1).sort((a, b) => b.pts - a.pts).slice(0, n).map((o) => o.x);
}
export const esPregunta = (s) => { const t = trozos(s); return /[¿?]/.test(s) || t.length > 5 || (t.length > 1 && /^(que|quien|quienes|como|cuando|cual|cuales|cuantos?|cuantas?|donde|porque|vale|dame|dime|hay|explica|explicame|es|son|puedo|debo|conviene|recomiendame|gana|ganara)$/.test(t[0])); };
/** «¿Cómo les fue con la NBA?» se contesta aquí mismo con las cuentas del registro: no hace falta la IA. */
export function comoVa(texto, R, t = ahora()) {
  const s = doblar(texto); if (!R || !/\b(como|que tal|cuant\w+)\b.*\b(fue|fueron|va|van|vamos|ido|acert\w*|aciert\w*|cumpl\w*)\b|\b(registro|aciertos)\b/.test(s)) return null;
  if (/\bayer\b/.test(s)) { const d = R.dias?.find((x) => x.dia === diaISO(t - 864e5)); return d?.n ? { tipo: 'pantalla', href: '#registro', titulo: 'Cómo nos fue ayer', sub: `Se cumplieron ${d.ganadas} de ${d.n}` } : null; }
  const q = palabras(texto).filter((x) => !VACIAS.has(x)), esta = (n) => trozos(n).filter((x) => x.length > 2).every((x) => q.includes(x));
  const l = R.ligas?.find((x) => x.n && esta(x.nombre)), d = l ? null : R.deportes?.find((x) => x.n && esta(x.nombre)), c = l ?? d ?? (q.some((x) => !/^(registro|aciert|acert|oddsy|cumpl|ido|vamos|fueron|tal|llevan?)/.test(x)) ? null : R.total); if (!c?.n) return null;
  return { tipo: 'pantalla', href: `#registro${l ? `-${l.deporte}` : d ? `-${d.clave}` : ''}`, titulo: `Cómo nos va${l || d ? `: ${c.nombre}` : ''}`, sub: `${num(c.n)} ${c.n === 1 ? 'partido' : 'partidos'}: dijimos ${Math.round(c.dicho * 100)} de cada 100 y se cumplieron ${Math.round(c.salio * 100)}` };
}

// ── la respuesta: texto → bloques → trozos ──
const NUEVAS = /^#(hoy|partido|predice|jugadores|jugador|registro|tenis|mesa|casas|avisos|mias|rachas|mas|gemas|estrella|ranking|cuenta|entrar)(-[\w.-]{1,80})?$/;
/** El servidor todavía habla de las secciones de la versión clásica («#/nba/picks»). → la pantalla de aquí, o null. */
export function traduce(href) {
  const s = String(href ?? ''); if (NUEVAS.test(s)) return s;
  const m = /^#\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?(?:\/([\w-]+))?$/.exec(s); if (!m) return null;
  const [, a, b, c] = m, solas = { 'mis-apuestas': '#mias', cuenta: '#cuenta', entrar: '#entrar', ajustes: '#mas', registro: '#registro' };
  if (Object.hasOwn(solas, a)) return solas[a]; if (a.startsWith('tennis')) return '#tenis';
  if (c && /^(game|partido)s?$/.test(b)) return `#partido-${a}-${c}`; if (c && /^(player|jugador)(es|s)?$/.test(b)) return `#jugador-${a}-${c}`;
  if (/^(atp|wta|challenger|wta125)$/.test(a)) return '#tenis';
  return { props: '#jugadores', insights: '#rachas', popular: '#rachas', picks: '#hoy', games: '#hoy', live: '#hoy' }[b] ?? null;
}
const ROTULO = [[/^(tendencias|populares|insights)\b/i, 'Rachas de equipos'], [/^props\b/i, 'Jugadores'], [/^(mejores apuestas|partidos|en vivo)$/i, 'Hoy'], [/^ranking atp$/i, 'Duelo de tenistas']];
// El servidor marca cada jugada con un emoji y una palabra; aquí de ninguna apuesta se dice que sea «segura».
export const limpia = (s) => String(s ?? '').replace(/✅\s*(\**)segur[ao]s?(?![\p{L}])/giu, '$1muy probable').replace(/⚠\uFE0F?\s*(\**)posibles?(?![\p{L}])/giu, '$1probable')
  .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]/gu, '').replace(/[ \t]{2,}/g, ' ').replace(/ +(?=[,.;:!?](?:\s|$))/g, '').replace(/^[ \t]+/gm, '');
const EN_LINEA = /\*\*([^*\n]+?)\*\*|\*([^*\s](?:[^*\n]*[^*\s])?)\*|\[([^\]\n]{1,80})\]\(([^)\s]{1,200})\)/g;
/** Una línea → [{ t:'x'|'b'|'i'|'a', v, href? }]. Solo negrita, cursiva y enlaces a pantallas de la app; lo demás es texto. */
export function linea(s) {
  const out = [], x = (v) => { if (!v) return; if (out.at(-1)?.t === 'x') out.at(-1).v += v; else out.push({ t: 'x', v }); }; let i = 0;
  for (const m of s.matchAll(EN_LINEA)) {
    x(s.slice(i, m.index)); i = m.index + m[0].length;
    if (m[1] != null) out.push({ t: 'b', v: m[1] }); else if (m[2] != null) out.push({ t: 'i', v: m[2] });
    else { const href = traduce(m[4]); if (href) out.push({ t: 'a', v: ROTULO.find(([r]) => r.test(m[3]))?.[1] ?? m[3], href }); else x(m[3]); }
  }
  x(s.slice(i)); return out;
}
export function bloques(texto) {
  const out = []; let b = null; const en = (t) => (b?.t === t ? b : (out.push(b = { t, l: [] }), b));
  for (const cruda of limpia(texto).split('\n')) {
    const s = cruda.trim(); let m;
    if (!s) b = null; else if ((m = /^[-*•]\s+(.*)$/.exec(s))) en('ul').l.push(linea(m[1])); else if ((m = /^\d{1,2}[.)]\s+(.*)$/.exec(s))) en('ol').l.push(linea(m[1]));
    else if ((m = /^#{1,6}\s+(.*)$/.exec(s))) en('p').l.push([{ t: 'b', v: m[1].replaceAll('**', '') }]); else en('p').l.push(linea(s));
  }
  return out;
}
const donde = (d, nombre) => { const n = doblar(nombre), letra = /[a-z0-9]/; if (n.length < 4) return -1; for (let i = d.indexOf(n); i >= 0; i = d.indexOf(n, i + 1)) if (!letra.test(d[i - 1] ?? ' ') && !letra.test(d[i + n.length] ?? ' ')) return i; return -1; };
const lugar = (d, e) => { for (const n of [e.nombre, e.corto]) { const i = n ? donde(d, n) : -1; if (i >= 0) return [i, i + n.length]; } return null; };
/** Enlaza la primera vez que se nombra un partido (sus dos equipos en la misma línea) o un jugador. → { bloques, partidos } */
export function enlaza(bs, ix) {
  const juegos = ix.filter((x) => x.tipo === 'partido'), gente = ix.filter((x) => x.tipo === 'jugador'), ya = new Set(), partidos = [];
  const parte = (p, i, j, href) => [{ ...p, v: p.v.slice(0, i) }, { t: 'a', v: p.v.slice(i, j), href, ...(p.t === 'b' && { b: true }) }, { ...p, v: p.v.slice(j) }].filter((x) => x.v);
  const deLinea = (ps) => {
    const toda = doblar(ps.map((p) => p.v).join('')); let out = ps;
    const cambia = (href, halla) => { for (const [k, p] of out.entries()) { const r = p.t === 'a' ? null : halla(doblar(p.v)); if (r) { out = out.toSpliced(k, 1, ...parte(p, ...r, href)); return true; } } return false; };
    for (const x of juegos) {
      if (ya.has(x.href) || !lugar(toda, x.g.local) || !lugar(toda, x.g.visitante)) continue;
      ya.add(x.href); partidos.push(x);
      cambia(x.href, (d) => { const a = lugar(d, x.g.local), b = lugar(d, x.g.visitante), i = a && b && Math.min(a[0], b[0]), j = a && b && Math.max(a[1], b[1]); return a && b && j - i < 90 ? [i, j] : null; });
    }
    for (const x of gente) if (!ya.has(x.href) && donde(toda, x.titulo) >= 0 && cambia(x.href, (d) => { const i = donde(d, x.titulo); return i < 0 ? null : [i, i + x.titulo.length]; })) ya.add(x.href);
    return out;
  };
  return { bloques: bs.map((b) => ({ ...b, l: b.l.map(deLinea) })), partidos };
}

// ── la charla ──
const LLAVE = 'oddsy.chat', ESPERA = 58_000; // el servidor corta a los 45 s y Vercel a los 60
const carga = () => { try { const m = JSON.parse(localStorage.getItem(LLAVE)); return Array.isArray(m) ? m.filter((x) => x && typeof x.text === 'string' && (x.role === 'user' || x.role === 'model')) : []; } catch { return []; } };
const guarda = (m) => { try { localStorage.setItem(LLAVE, JSON.stringify(m)); } catch { /* sin espacio: queda en pantalla */ } };
/** Lo que viaja: los últimos sin los que fallaron, recortados como en el servidor (20.000 letras entre todos). */
export const viaja = (m, q) => [...m.filter((x) => !x.error), { role: 'user', text: q }].slice(-12).map((x) => ({ role: x.role, text: x.text.slice(0, 1000) }));
/** [pregunta, respuesta, …] → [{ q, r }], de la más nueva a la más vieja. */
export const pares = (m) => { const out = []; for (const x of m) if (x.role === 'user') out.push({ q: x, r: null }); else if (out.length && !out.at(-1).r) out.at(-1).r = x; return out.reverse(); };
export const queFallo = (status, dicho) => ({ 0: 'No hay conexión con la IA. Revisa tu internet.', 413: 'Esa pregunta es muy larga. Escríbela más corta.', 429: dicho || 'La IA llegó a su límite gratis por ahora. Prueba en unos minutos.', 503: 'La IA no está disponible en este momento.', 504: 'La IA se demoró demasiado.' }[status] ?? (dicho || 'La IA no respondió.'));
const MIRO = { find_picks: 'las jugadas de Oddsy', get_games: 'los partidos', game_markets: 'los mercados del partido', check_line: 'los juegos del jugador', get_injuries: 'las bajas', tennis_player: 'los datos del tenista', get_record: 'nuestros aciertos y fallos', app_help: 'la guía de la app' };
export const consulto = (u) => { const l = [...new Set((Array.isArray(u) ? u : []).filter((x) => Object.hasOwn(MIRO, x)).map((x) => MIRO[x]))]; return l.length ? `Consultó ${l.length > 1 ? `${l.slice(0, -1).join(', ')} y ${l.at(-1)}` : l[0]}.` : ''; };
let charla = [], curso = null, pinta = () => {}; // fuera de la pantalla: si te vas mientras responde, la respuesta te espera
async function pregunta(q) {
  if (curso) return;
  const yo = { q, ctrl: new AbortController(), desde: Date.now(), tarde: false }, reloj = setTimeout(() => { yo.tarde = true; yo.ctrl.abort(); }, ESPERA); curso = yo; pinta();
  let r = null, mal = '';
  try {
    const res = await fetch('/api/chat', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, signal: yo.ctrl.signal, body: JSON.stringify({ messages: viaja(charla, q), page: 'Preguntar. Secciones: Hoy, Predice, Jugadores, Rachas de equipos, Duelo de tenistas, Aciertos y fallos, ¿Vale la pena?, Mis apuestas, Mis avisos, Gemas y Más' }) });
    const b = await res.json().catch(() => ({}));
    if (res.ok && typeof b.reply === 'string' && b.reply.trim()) r = { role: 'model', text: b.reply, ...(Array.isArray(b.used) && b.used.length && { used: b.used.slice(0, 8).map(String) }) };
    else mal = queFallo(res.ok ? 502 : res.status, typeof b.error === 'string' ? b.error : '');
  } catch { mal = yo.tarde ? queFallo(504) : yo.ctrl.signal.aborted ? 'Detuviste la respuesta.' : queFallo(0); } finally { clearTimeout(reloj); }
  if (curso !== yo) return; // se borró la charla mientras respondía
  charla = [...charla, ...(r ? [{ role: 'user', text: q }, r] : [{ role: 'user', text: q, error: true }, { role: 'model', text: mal, error: true }])].slice(-20); guarda(charla); curso = null; pinta(true);
}

// ── qué preguntar hoy ──
/** Dos preguntas por deporte, de lo que de verdad se juega; sin partidos, de lo próximo o de quien manda en el ranking. */
export function ideas({ partidos = [], proximos = {}, lineas = [], ranking = null } = {}) {
  const n = (e) => e.corto || e.nombre, contra = (g) => `${n(g.local)} contra ${n(g.visitante)}`, cual = (x) => `${x.ligaNombre}, ${cuando(x.inicio)}`;
  const [f, b, t] = ['futbol', 'basket', 'tenis'].map((d) => partidos.filter((g) => g.deporte === d && g.estado === 'previa' && Date.parse(g.inicio) > ahora()).sort((x, y) => Boolean(y.jugada) - Boolean(x.jugada) || x.inicio.localeCompare(y.inicio)));
  const gana = (g) => ({ q: `¿Quién gana, ${n(g.local)} o ${n(g.visitante)}?`, sub: cual(g) }), viene = (d) => (proximos?.[d] ? [{ q: `¿Quién es favorito en ${proximos[d].texto}?`, sub: cual(proximos[d]) }] : []), j = lineas.find((l) => l.deporte === 'basket');
  return [
    { deporte: 'futbol', l: f.length ? [gana(f[0]), ...(f[1] ? [{ q: `¿Marcan los dos en ${contra(f[1])}?`, sub: cual(f[1]) }] : [])] : viene('futbol') },
    { deporte: 'basket', l: b.length ? [gana(b[0]), ...(j ? [{ q: `¿Cómo viene ${j.jugador}?`, sub: `${j.equipo}, ${j.ligaNombre}` }] : b[1] ? [{ q: `¿Quién falta en ${contra(b[1])}?`, sub: cual(b[1]) }] : [])] : viene('basket') },
    { deporte: 'tenis', l: t.length ? t.slice(0, 2).map(gana) : Object.values(ranking ?? {}).flatMap((r) => (r[0] ? [{ q: `¿Cómo viene ${r[0].nombre}?`, sub: r[0].ranking === 1 ? 'Número 1 del mundo' : 'De los más fuertes ahora' }] : [])) },
  ].filter((x) => x.l.length);
}
const SIEMPRE = ['¿Cómo le fue ayer a Oddsy?', '¿Cómo sé si una cuota paga bien?', '¿Qué es la cuota justa?'];

// ── piezas ──
const svg = (d) => crudo(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`), VA = svg('M5 12h14M13 6l6 6-6 6'), IA = svg('M4 5h16v11H9l-5 4ZM9 10.500h6'), EQUIS = svg('M6 6l12 12M18 6 6 18');
const dato = (g) => { if (g.estado !== 'previa') return g.local.puntos == null ? '' : h`<b class="num">${g.local.puntos}-${g.visitante.puntos}</b>`; const [l, p] = Object.entries(g.gana ?? {}).filter((x) => x[1] != null).sort((a, b) => b[1] - a[1])[0] ?? []; return l ? h`<span class="num"><b>${pct(p)}</b><small>${l === 'empate' ? 'empate' : g[l].abbr}</small></span>` : ''; };
const fila = (x) => h`<li><a class="hallo" href="${x.href}">${x.g ? h`<span class="cara dos">${escudo(x.g.local, 32)}${escudo(x.g.visitante, 32)}</span>` : h`<span class="cara">${x.e ? escudo(x.e, 38) : VA}</span>`}<span class="tx"><b>${x.titulo}</b><small>${x.sub}</small></span>${x.g ? dato(x.g) : ''}</a></li>`;
const trozo = (p) => (p.t === 'a' ? h`<a href="${p.href}">${p.b ? h`<b>${p.v}</b>` : p.v}</a>` : p.t === 'b' ? h`<b>${p.v}</b>` : p.t === 'i' ? h`<em>${p.v}</em>` : p.v), renglon = (l) => h`${l.map(trozo)}`;
const cuerpo = (b) => { const l = b.l.map((x) => h`<li>${renglon(x)}</li>`); return b.t === 'ul' ? h`<ul>${l}</ul>` : b.t === 'ol' ? h`<ol>${l}</ol>` : h`<p>${b.l.map((x, i) => h`${i ? crudo('<br>') : ''}${renglon(x)}`)}</p>`; };
function respuesta({ q, r }, primera, ix, R) {
  if (!r || r.error) { const va = comoVa(q.text, R), hay = [...(va ? [va] : []), ...nombrados(q.text, ix)].slice(0, 4);
    return h`<article class="qa mal"><h2>${q.text}</h2><p>${r?.text ?? 'Se quedó sin respuesta.'}${hay.length ? ' Esto sí lo tenemos a la mano:' : ix.some((x) => x.tipo !== 'pantalla') ? ' Buscar partidos, jugadores y pantallas sigue funcionando.' : ''}</p>${hay.length ? h`<ul class="hallados">${hay.map(fila)}</ul>` : ''}${primera ? h`<button type="button" class="boton chico suave" data-otra>Preguntar otra vez</button>` : ''}</article>`; }
  const { bloques: bs, partidos } = enlaza(bloques(r.text), ix), c = consulto(r.used);
  return h`<article class="qa"><h2>${q.text}</h2><div class="resp">${bs.map(cuerpo)}</div>${partidos.length ? h`<ul class="hallados">${partidos.slice(0, 3).map(fila)}</ul>` : ''}${c ? h`<p class="menor">${c}</p>` : ''}</article>`;
}
const LEJOS = [['nba', 'NBA'], ['laliga', 'LaLiga'], ['epl', 'Premier League']]; // dónde buscar a quien no juega estos días

export default {
  titulo: 'Preguntar',
  async render(el, { param, ir }) {
    if (!curso) charla = carga(); // la clásica pudo escribir en la misma llave
    let D = {}, ix = armaIndice(), sigue = true, faltan = 0, lejos = [], turno = 0, tic = null, espera = null;
    el.innerHTML = h`<h1 class="solo-lector">Busca o pregunta</h1>
      <form class="pide" role="search"><label class="solo-lector" for="pq">Busca un equipo o un jugador, o haz una pregunta</label><textarea id="pq" rows="1" maxlength="1000" placeholder="Busca o pregunta" enterkeyhint="go" autocomplete="off" spellcheck="false"></textarea><button type="button" class="ico" data-limpia aria-label="Borrar lo escrito" hidden>${EQUIS}</button><button type="submit" class="manda" aria-label="Preguntarle a la IA">${VA}</button></form>
      <div data-hallo></div><div data-charla></div><div data-ideas></div>`;
    const $ = (x) => el.querySelector(`[data-${x}]`), caja = el.querySelector('textarea'), voz = (t) => anuncia(t, 0), texto = () => caja.value.trim();
    const hallados = () => { const va = comoVa(texto(), D.resumen), l = [...(va ? [va] : []), ...busca(texto(), ix)]; return [...l, ...lejos.filter((x) => !l.some((y) => y.href === x.href))].slice(0, 9); };

    const pintaBusca = (habla = false) => {
      const q = texto(), l = q ? hallados() : [], antes = esPregunta(q);
      const ia = h`<li><button type="button" class="hallo ia" data-ia aria-disabled="${Boolean(curso)}"><span class="cara">${IA}</span><span class="tx"><b>Preguntarle a la IA</b><small>${curso ? 'Espera a que termine la respuesta anterior' : `«${q}»`}</small></span></button></li>`;
      repinta($('hallo'), q ? h`<ul class="hallados busca">${antes ? ia : ''}${l.map(fila)}${antes ? '' : ia}</ul>${!l.length && !antes && q.length > 2 ? h`<p class="menor nada">${faltan ? 'Todavía están llegando los partidos y jugadores de hoy.' : 'No hay un equipo, jugador o partido de estos días con ese nombre.'}</p>` : ''}` : '');
      if (habla && q) anuncia(l.length ? `${l.length} ${l.length === 1 ? 'resultado' : 'resultados'}` : 'Sin resultados. Puedes preguntárselo a la IA.');
      $('limpia').hidden = !q; el.querySelector('.manda').setAttribute('aria-disabled', String(!q || Boolean(curso))); $('charla').hidden = $('ideas').hidden = Boolean(q);
    };
    // A quien no juega estos días lo busca el servidor en ESPN, y solo si aquí no apareció nadie.
    const masLejos = () => {
      clearTimeout(espera); lejos = []; const q = texto(), t = ++turno; if (q.length < 4 || esPregunta(q) || busca(q, ix).some((x) => x.tipo !== 'pantalla')) return;
      espera = setTimeout(async () => {
        const r = await Promise.all(LEJOS.map(async ([liga, nombre]) => { try { const x = await fetch(`/api/search?${new URLSearchParams({ league: liga, q })}`, { signal: AbortSignal.timeout(LIMITE_MS) }); return ((await x.json()).data ?? []).filter((p) => p.teamAbbr).slice(0, 3).map((p) => ({ tipo: 'jugador', href: `#jugador-${liga}-${p.id}`, titulo: String(p.name), sub: `${p.teamAbbr}, ${nombre}`, e: { nombre: String(p.name), abbr: p.jersey || p.teamAbbr, color: null } })); } catch { return []; } }));
        if (sigue && t === turno) { lejos = r.flat().slice(0, 5); if (lejos.length) pintaBusca(true); }
      }, 450);
    };
    const pintaCharla = (nueva = false) => {
      const l = pares(charla), seg = () => { const s = curso ? (Date.now() - curso.desde) / 1000 : 0, p = $('seg'); if (p) p.textContent = s > 25 ? 'Hoy está lenta. Puede tardar hasta un minuto.' : s > 9 ? 'Sigue consultando.' : 'Mirando los datos de hoy.'; };
      repinta($('charla'), h`${curso ? h`<article class="qa espera"><h2>${curso.q}</h2><p data-seg></p><button type="button" class="boton chico suave" data-para>Detener</button></article>` : ''}${l.map((p, i) => respuesta(p, !curso && i === 0, ix, D.resumen))}${l.length ? h`<div class="borra"><button type="button" class="boton chico linea" data-borra>Borrar la conversación</button><p class="menor">Se guarda solo en este navegador. La IA se puede equivocar: antes de apostar, mira el partido.</p></div>` : ''}`);
      clearInterval(tic); seg(); if (curso) tic = setInterval(seg, 1000);
      if (nueva) voz(l[0]?.r?.error ? l[0].r.text : 'Llegó la respuesta.');
    };
    const pintaIdeas = () => {
      const l = ideas({ partidos: D.partidos?.partidos, proximos: D.partidos?.proximos, lineas: D.lineas, ranking: D.tenis?.ranking });
      repinta($('ideas'), h`${l.length ? h`<div class="campos">${l.map((x) => h`<section class="dep-${x.deporte}"><h2>${DEPORTE[x.deporte]}</h2>${x.l.map((i) => h`<button type="button" data-q="${i.q}"><b>${i.q}</b><small>${i.sub}</small>${VA}</button>`)}</section>`)}</div>` : ''}<div class="siempre">${SIEMPRE.map((q) => h`<button type="button" class="filtro" data-q="${q}">${q}</button>`)}</div>`);
    };
    const todo = () => { ix = armaIndice({ partidos: D.partidos?.partidos, lineas: D.lineas, ranking: D.tenis?.ranking }); pintaIdeas(); pintaCharla(); if (texto()) pintaBusca(); };
    const vacia = () => { caja.value = ''; lejos = []; clearTimeout(espera); turno++; pintaBusca(); };
    const manda = (q) => { q = q.trim().slice(0, 1000); if (!q || curso) return; vacia(); voz('Preguntándole a la IA.'); pregunta(q); enfoca($('charla').querySelector('h2')); scrollTo({ top: 0 }); }; // al título de la pregunta: cierra el teclado del celular y la respuesta sale debajo
    pinta = (nueva) => { if (!sigue) return; pintaCharla(nueva); pintaBusca(); };

    el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); manda(caja.value); });
    caja.addEventListener('input', () => { masLejos(); pintaBusca(true); }); // primero masLejos: olvida lo que trajo la búsqueda anterior
    el.addEventListener('keydown', (e) => {
      if (e.target === caja) {
        if (e.key === 'Escape' && texto()) { e.preventDefault(); vacia(); } else if (e.key === 'ArrowDown' && texto()) { e.preventDefault(); el.querySelector('.busca .hallo')?.focus(); }
        else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); const l = hallados(); if (!esPregunta(texto()) && l.length) ir(l[0].href.slice(1)); else manda(caja.value); }
      } else if (/^Arrow(Up|Down)$/.test(e.key) && e.target.closest('.busca .hallo')) { e.preventDefault(); const l = [...el.querySelectorAll('.busca .hallo')], i = l.indexOf(e.target.closest('.hallo')) + (e.key === 'ArrowDown' ? 1 : -1); (i < 0 ? caja : l[Math.min(i, l.length - 1)]).focus(); }
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
      if (d.q) manda(d.q); else if (d.ia != null) manda(caja.value); else if (d.limpia != null) { vacia(); caja.focus(); } else if (d.para != null) curso?.ctrl.abort();
      else if (d.otra != null) { const p = pares(charla)[0]; if (!p || curso) return; charla = charla.slice(0, p.r ? -2 : -1); pregunta(p.q.text); enfoca($('charla').querySelector('h2')); }
      else if (d.borra != null) { const c = curso; curso = null; c?.ctrl.abort(); charla = []; try { localStorage.removeItem(LLAVE); } catch { /* sin almacenamiento */ } pinta(); voz('Conversación borrada.'); caja.focus(); }
    });
    if (param) caja.value = param.slice(0, 200);
    todo(); pintaBusca(); if (matchMedia('(hover:hover)').matches) setTimeout(() => { const a = document.activeElement; if (sigue && (!a || a === document.body || a.matches('[tabindex="-1"]'))) caja.focus({ preventScroll: true }); }, 60); // en el celular abriría el teclado encima de las ideas
    const trae = (n, q, pon) => { faltan++; return datos(n, q).then(pon, () => {}).then(() => { faltan--; if (sigue) todo(); }); }; // cada fuente entra cuando llega; si una falla, lo demás sirve igual
    trae('partidos', null, (x) => { D.partidos = x; }); trae('tenis', null, (x) => { D.tenis = x; }); trae('resumen', null, (x) => { D.resumen = x; });
    for (const deporte of ['futbol', 'basket', 'tenis']) trae('lineas', { deporte }, (x) => { D.lineas = [...(D.lineas ?? []), ...(x.lineas ?? [])]; });
    return () => { sigue = false; clearInterval(tic); clearTimeout(espera); };
  },
};

// Las apuestas que la persona anota (viven en su navegador: estado.apuestas; la forma está arriba de pantallas/mias.js).
// Para otras pantallas:
//   anota({ partido, mercado, seleccion, linea, texto, cuota, p, vale, desde }) → abre la hoja con todo puesto; la persona escribe
//     cuánto apostó y guarda. partido = el Partido (/api/app/*) o su clave si además van liga, deporte, inicio, local y visitante;
//     también sirve tal cual una Jugada, una Linea o lo de datosAviso. Con una lista de 2 a 12 es una combinada.
//     → promesa con la apuesta guardada, o null si la cerró. En un botón: h`<button data-anota="${JSON.stringify(jugada)}">` basta con anota(JSON.parse(…)).
//   repasa() → mira los marcadores y cierra las que ya se pueden calificar.
import { h, datos, hoja, brindis, anuncia, cuota, cuando, num, veredicto, ver, textoProp, diaISO, DEPORTE } from './base.js';
import { estado } from './estado.js';
import { califica, ladoDe, mismoNombre, textoMarcador } from './calificar.js';

export const pesos = (x) => `${x < 0 ? '−' : ''}$\u00a0${num(Math.abs(Math.round(x)))}`;
export const conSigno = (x) => (Math.round(x) > 0 ? `+${pesos(x)}` : pesos(x));
export const leeCuota = (s) => { const n = Number(String(s ?? '').trim().replace(',', '.')); return n >= 1.01 && n <= 10_000 ? Math.round(n * 1000) / 1000 : null; };
export const leeMonto = (s) => { const n = Number(String(s ?? '').replace(/[^\d]/g, '')); return n >= 1 && n <= 1e9 ? n : null; }; // «20.000», «$ 20000»
const CERRADA = ['ganada', 'perdida', 'devuelta'], esta = (v, l) => (l.includes(v) ? v : null);
const cierto = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null), numero = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// ── forma ──
/** Una selección a partir de lo que mande la pantalla: Jugada, Linea, datosAviso o { partido: Partido, … }. */
export function seleccionDe(x) {
  const g = x.partido && typeof x.partido === 'object' ? x.partido : null, b = { ...(g ?? {}), ...x }, clave = g ? g.clave ?? `${g.liga}-${g.id}` : x.partido ?? null, prop = 'stat' in x && x.stat, nombre = (e) => cierto(typeof e === 'string' ? e : e?.nombre, 80);
  const liga = cierto(b.liga, 20) ?? (clave ? String(clave).split('-')[0] : null), deporte = esta(b.deporte, Object.keys(DEPORTE)) ?? null;
  return { partido: clave, liga, ligaNombre: cierto(b.ligaNombre, 60), deporte, inicio: Number.isFinite(Date.parse(b.inicio)) ? new Date(b.inicio).toISOString() : null, local: nombre(b.local), visitante: nombre(b.visitante),
    texto: cierto(b.texto, 160) ?? (prop && b.statNombre ? `${b.jugador}: ${textoProp(b).toLowerCase()}` : 'Mi apuesta'), mercado: prop ? 'jugador' : cierto(b.mercado, 20), seleccion: cierto(b.seleccion, 80) ?? (prop ? (b.lado === 'mas' ? 'Más' : 'Menos') : null), linea: numero(b.linea),
    ...(prop && { jugador: cierto(b.jugador, 80), jid: b.jid == null ? null : String(b.jid).slice(0, 20), stat: cierto(b.stat, 12) }), cuota: numero(b.cuota) ?? null, p: numero(b.p), vale: numero(b.vale), desde: numero(b.desde), estado: esta(b.estado, CERRADA) ?? 'pendiente', marcador: cierto(b.marcador, 40) };
}

// ── cuentas ──
const r2 = (x) => Math.round(x * 100) / 100;
/** Lo que devolvió la casa: null si sigue pendiente. pago = lo que la persona dijo que le pagaron (cierre anticipado, bono…). */
export function volvio(a) {
  if (a.estado === 'pendiente') return null;
  if (a.pago != null) return a.pago;
  return a.estado === 'ganada' ? r2(a.monto * a.cuota) : a.estado === 'devuelta' ? a.monto : 0;
}
export function balance(l) {
  const c = l.filter((a) => a.estado !== 'pendiente'), neto = (a) => volvio(a) - a.monto, suma = (xs) => r2(xs.reduce((s, v) => s + v, 0)), n = c.map(neto);
  const esperado = c.filter((a) => a.selecciones.every((s) => s.p > 0) && distintos(a.selecciones)).map((a) => a.monto * (a.cuota * a.selecciones.reduce((x, s) => x * s.p, 1) - 1));
  return { n: l.length, cerradas: c.length, ganadas: c.filter((a) => a.estado === 'ganada').length, perdidas: c.filter((a) => a.estado === 'perdida').length, puesto: suma(c.map((a) => a.monto)), ganado: suma(n.filter((x) => x > 0)), perdido: -suma(n.filter((x) => x < 0)) || 0, neto: suma(n),
    enJuego: suma(l.filter((a) => a.estado === 'pendiente').map((a) => a.monto)), pendientes: l.length - c.length, conP: esperado.length, esperado: suma(esperado) };
}
export const distintos = (sel) => new Set(sel.map((s) => s.partido ?? s.texto)).size === sel.length; // dos del mismo partido se afectan: no se multiplican
export const deHoy = (l, t = Date.now()) => r2(l.filter((a) => diaISO(a.creada) === diaISO(t)).reduce((s, a) => s + a.monto, 0));
/** ¿Con esta se pasa? → { hoy, queda, pasa } o null si no puso límite. */
export const frente = (l, monto, limite, t = Date.now()) => { if (!(limite > 0)) return null; const hoy = deHoy(l, t) + (monto || 0); return { hoy, queda: Math.max(0, limite - hoy), pasa: Math.max(0, hoy - limite) }; };

// ── cerrar ──
/** Estado de la apuesta según sus selecciones. Una perdida basta; con devueltas en una combinada la cuota cambia y se calcula si se sabe la de cada una. */
export function resuelve(a) {
  const e = a.selecciones.map((s) => s.estado);
  if (e.includes('perdida')) return { ...a, estado: 'perdida' };
  if (e.includes('pendiente')) return { ...a, estado: 'pendiente' };
  if (e.every((x) => x === 'devuelta')) return { ...a, estado: 'devuelta' };
  if (!e.includes('devuelta')) return { ...a, estado: 'ganada' };
  const vivas = a.selecciones.filter((s) => s.estado === 'ganada');
  return { ...a, estado: 'ganada', pago: a.pago ?? (vivas.every((s) => s.cuota > 1) ? r2(a.monto * vivas.reduce((x, s) => x * s.cuota, 1)) : null), porMirar: !vivas.every((s) => s.cuota > 1) };
}
const puntos = (e) => (e == null ? null : typeof e === 'object' ? e.puntos ?? null : Number(e));
export const marcadorDe = (g) => (g ? { estado: g.estado, detalle: g.detalle ?? null, local: puntos(g.local), visitante: puntos(g.visitante), sets: g.sets ?? null } : null); // del Partido o de «marcadores»
/** Pone resultado a lo que acabó. vistos: { '<clave>': marcador } → { apuesta, cambio } */
export function cierra(a, vistos, t = Date.now()) {
  if (a.estado !== 'pendiente') return { apuesta: a, cambio: false };
  let cambio = false;
  const selecciones = a.selecciones.map((s) => { const m = s.estado === 'pendiente' && s.partido ? vistos[s.partido] : null; if (m?.estado !== 'final') return s; const e = califica(s, m), txt = textoMarcador(m);
    if (!e && s.marcador === txt && s.acabo) return s; cambio = true; return { ...s, marcador: txt, acabo: true, ...(e && { estado: e }) }; });
  if (!cambio) return { apuesta: a, cambio };
  const n = resuelve({ ...a, selecciones }); return { apuesta: n.estado === 'pendiente' ? n : { ...n, cerrada: new Date(t).toISOString(), auto: true }, cambio };
}
/** Marca a mano el resultado (de una selección si es combinada). estadoNuevo 'pendiente' la vuelve a abrir. */
export function marcaA(a, e, i = null, pago = null, t = Date.now()) {
  const selecciones = a.selecciones.map((s, k) => (i == null || k === i ? { ...s, estado: e } : s)), n = resuelve({ ...a, selecciones, pago, porMirar: false });
  return { ...n, cerrada: n.estado === 'pendiente' ? null : new Date(t).toISOString(), auto: false };
}
const lista = () => estado.get('apuestas') ?? [];
export const cambiaApuesta = (id, f) => estado.set('apuestas', lista().map((a) => (a.id === id ? f(a) : a)));
/** Trae los marcadores de lo que ya empezó y cierra lo que se puede. → { vistos, cerradas:[Apuesta] } */
export async function repasa({ fresco = false } = {}) {
  const faltan = [...new Set(lista().filter((a) => a.estado === 'pendiente').flatMap((a) => a.selecciones).filter((s) => s.estado === 'pendiente' && !s.acabo && s.partido && Date.parse(s.inicio) <= Date.now()).map((s) => s.partido))];
  if (!faltan.length) return { vistos: {}, cerradas: [] };
  const hoy = (await datos('marcadores', null, { fresco, vida: 15_000 }).catch(() => null))?.vivos ?? {}, vistos = {};
  for (const c of faltan) if (hoy[c]) vistos[c] = marcadorDe(hoy[c]);
  await Promise.all(faltan.filter((c) => !vistos[c]).slice(0, 12).map(async (c) => { const i = c.indexOf('-'), g = await datos('partido', { liga: c.slice(0, i), id: c.slice(i + 1) }).catch(() => null); if (g) vistos[c] = marcadorDe(g); }));
  const cerradas = [], antes = lista(), nuevas = antes.map((a) => { const r = cierra(a, vistos); if (r.cambio && r.apuesta.estado !== 'pendiente') cerradas.push(r.apuesta); return r.apuesta; });
  if (nuevas.some((a, i) => a !== antes[i])) estado.set('apuestas', nuevas);
  return { vistos, cerradas };
}

// ── llevar y traer ──
export function limpia(x) { // una apuesta de un archivo: nada se da por bueno → Apuesta o null
  if (!x || typeof x !== 'object' || !Array.isArray(x.selecciones) || !x.selecciones.length || x.selecciones.length > 20) return null;
  const c = leeCuota(x.cuota), m = numero(x.monto), creada = Date.parse(x.creada); if (!c || !(m > 0 && m <= 1e9) || !Number.isFinite(creada)) return null;
  const selecciones = x.selecciones.map((s) => (s && typeof s === 'object' ? { ...seleccionDe({ ...s, partido: /^[a-z0-9]{2,14}-(ls)?\d{1,12}$/.test(s.partido) ? s.partido : null }), ...(s.acabo === true && { acabo: true }) } : null)); if (selecciones.includes(null)) return null;
  return { id: cierto(String(x.id ?? ''), 40) ?? nuevoId(), creada: new Date(creada).toISOString(), casa: cierto(x.casa, 40), cuota: c, monto: m, estado: esta(x.estado, CERRADA) ?? 'pendiente', pago: numero(x.pago) >= 0 && x.pago != null ? numero(x.pago) : null, cerrada: Number.isFinite(Date.parse(x.cerrada)) ? new Date(x.cerrada).toISOString() : null, auto: x.auto === true, selecciones };
}
export const exporta = (l) => JSON.stringify({ app: 'oddsy', version: 2, apuestas: l }, null, 1);
/** → { apuestas (las que había más las nuevas, sin repetir), nuevas, malas } o lanza si no es un archivo nuestro. */
export function importa(texto, hay) {
  let d; try { d = JSON.parse(texto); } catch { throw new Error('Ese archivo no es una copia de tus apuestas.'); }
  const l = Array.isArray(d) ? d : d?.apuestas; if (!Array.isArray(l)) throw new Error('Ese archivo no es una copia de tus apuestas.');
  const ids = new Set(hay.map((a) => a.id)), buenas = l.slice(0, 5000).map(limpia), nuevas = buenas.filter((a) => a && !ids.has(a.id) && ids.add(a.id));
  return { apuestas: [...hay, ...nuevas].sort((a, b) => Date.parse(b.creada) - Date.parse(a.creada)), nuevas: nuevas.length, malas: buenas.filter((a) => !a).length };
}
const nuevoId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ── ticket ──
/** Una selección leída del ticket ({ texto, equipos, equipo, jugador, mercado, lado, linea, cuota }) contra nuestros partidos. Si no
 *  hay uno y solo uno que cuadre, o el mercado no es de los que se califican solos, queda con su texto y la persona dirá cómo salió. */
export function cruza(l, partidos) {
  const nombres = l.equipos?.length ? l.equipos : [l.equipo ?? l.jugador].filter(Boolean), es = (n, t) => mismoNombre(n, t.nombre) || mismoNombre(n, t.corto ?? t.nombre);
  const hay = nombres.length ? partidos.filter((g) => nombres.every((n) => es(n, g.local) || es(n, g.visitante))) : [], g = hay.length === 1 ? hay[0] : null, base = { texto: l.texto || 'Selección del ticket', cuota: l.cuota };
  if (!g) return seleccionDe(base);
  const dep = g.deporte, quien = l.equipo ?? l.jugador, lado = quien ? ladoDe(quien, g.local.nombre, g.visitante.nombre) : null, total = { Over: 'Más', Under: 'Menos' }[l.lado], esLado = ['Local', 'Visitante'].includes(lado), empate = !quien && /empate/i.test(l.texto ?? '');
  const j = l.mercado === 'ml' && dep === 'futbol' && (esLado || empate) ? ['1x2', empate ? 'Empate' : lado, null] : l.mercado === 'ml' && esLado ? ['ml', lado, null] : l.mercado === 'spread' && esLado && l.linea != null ? [{ futbol: 'ah', tenis: 'games_hcp' }[dep] ?? 'spread', lado, l.linea] : l.mercado === 'total' && total && l.linea != null ? [{ tenis: 'ou_games', mesa: 'ou_sets' }[dep] ?? 'ou', total, l.linea] : [];
  return seleccionDe({ partido: g, ...base, mercado: j[0], seleccion: j[1], linea: j[2] });
}

// ── la hoja de anotar ──
export const campoPesos = (i) => i.addEventListener('input', () => { const n = leeMonto(i.value); i.value = n ? num(n) : ''; }); // pone los puntos mientras escribe
export function anota(x, { casa = null, cuota: total = null } = {}) {
  const sel = (Array.isArray(x) ? x : [x]).slice(0, 12).map(seleccionDe), una = sel.length === 1, libre = una && !sel[0].partido && sel[0].texto === 'Mi apuesta', ini = total ?? (una ? sel[0].cuota : sel.every((s) => s.cuota > 1) ? r2(sel.reduce((a, s) => a * s.cuota, 1)) : null);
  return new Promise((listo) => {
    let salio = null; const d = hoja(una ? 'Anotar apuesta' : `Anotar combinada de ${sel.length}`, h`<form class="p-mias-form" novalidate>
      ${libre ? h`<label class="campo">¿A qué le apostaste?<input name="texto" maxlength="140" autocomplete="off" placeholder="Gana Nacional"></label><fieldset class="p-mias-dep"><legend>Deporte</legend>${['futbol', 'basket', 'tenis', 'mesa'].map((k, i) => h`<label><input type="radio" name="deporte" value="${k}" ${i ? '' : 'checked'}><span>${DEPORTE[k]}</span></label>`)}</fieldset>`
        : h`<ul class="p-mias-sel">${sel.map((s) => h`<li class="dep-${s.deporte ?? ''}"><i class="punto"></i><div><b>${s.texto}</b>${s.local ? h`<span class="menor">${s.local} vs ${s.visitante}${s.inicio ? `, ${cuando(s.inicio)}` : ''}</span>` : ''}</div></li>`)}</ul>`}
      <div class="p-mias-par"><label class="campo">${una ? 'Cuota' : 'Cuota total'}<input name="cuota" inputmode="decimal" autocomplete="off" placeholder="1.85" value="${ini ? cuota(ini) : ''}"></label><label class="campo">¿Cuánto apostaste?<input name="monto" inputmode="numeric" autocomplete="off" placeholder="10.000"></label></div>
      <label class="campo">Casa (si quieres)<input name="casa" maxlength="40" autocomplete="off" list="mis-casas" value="${casa ?? ''}"></label><datalist id="mis-casas">${[...new Set(['Betano', ...lista().map((a) => a.casa).filter(Boolean)])].slice(0, 12).map((c) => h`<option value="${c}"></option>`)}</datalist>
      <p class="p-mias-dice" data-dice></p><p class="p-mias-error" data-error role="alert"></p><button class="boton ancho" data-ok>Anotar</button><p class="nota">Queda solo en este navegador. Oddsy no apuesta por ti ni habla con tu casa.</p></form>`);
    const f = d.querySelector('form'), $ = (n) => f.elements[n], dice = d.querySelector('[data-dice]'), error = d.querySelector('[data-error]'), ok = d.querySelector('[data-ok]'); let dicho = ''; campoPesos($('monto'));
    const mira = () => { const c = leeCuota($('cuota').value), m = leeMonto($('monto').value), s = sel[0], tope = frente(lista(), m, estado.get('limiteDia')), banco = estado.get('banco');
      dice.innerHTML = h`${una && c && s.vale ? h`<span>${ver(veredicto(c, { vale: s.vale, desde: s.desde ?? s.vale * 1.05 }))}<span class="solo-lector">. </span><br>Para nosotros vale ${cuota(s.vale)}.</span>` : ''}${c && m ? h`<span>Si ganas te devuelven <b class="num">${pesos(m * c)}</b>; si pierdes, se van ${pesos(m)}.</span>` : ''}
        ${tope?.pasa && m ? h`<span class="ojo"><b>Te pasas de tu límite de hoy por ${pesos(tope.pasa)}.</b> Lo pusiste en ${pesos(estado.get('limiteDia'))} por día.</span>` : tope && m ? h`<span>Hoy te quedarían ${pesos(tope.queda)} de tu límite.</span>` : ''}${banco > 0 && m > banco * 0.05 ? h`<span class="ojo">Es el ${num((m / banco) * 100)} % de tu banco en una sola apuesta. Con más de 5 % una mala racha lo vacía rápido.</span>` : ''}`;
      ok.textContent = tope?.pasa && m ? 'Anotarla de todos modos' : 'Anotar';
      const t = [...dice.children].map((x) => x.textContent).join(' ').trim(); if (t !== dicho) { dicho = t; if (t) anuncia(t, 900); } }; // de una vez y cuando deja de escribir, no con cada tecla
    f.addEventListener('input', () => { error.textContent = ''; for (const i of f.querySelectorAll('[aria-invalid]')) i.removeAttribute('aria-invalid'); mira(); }); mira();
    f.addEventListener('submit', (ev) => { ev.preventDefault(); const c = leeCuota($('cuota').value), m = leeMonto($('monto').value), t = libre ? $('texto').value.trim() : 'x';
      const mal = !t ? ['texto', 'Escribe a qué le apostaste.'] : !c ? ['cuota', 'Escribe la cuota, por ejemplo 1.85.'] : !m ? ['monto', 'Escribe cuánto apostaste, en pesos.'] : null;
      if (mal) { error.textContent = mal[1]; $(mal[0]).setAttribute('aria-invalid', 'true'); $(mal[0]).focus(); return; }
      if (libre) { sel[0].texto = t; sel[0].deporte = $('deporte').value; } if (una) sel[0].cuota = c;
      salio = { id: nuevoId(), creada: new Date().toISOString(), casa: cierto($('casa').value, 40), cuota: c, monto: m, estado: 'pendiente', pago: null, cerrada: null, auto: false, selecciones: sel };
      estado.set('apuestas', [salio, ...lista()]); d.close(); brindis('Anotada en «Mis apuestas»'); });
    d.addEventListener('close', () => listo(salio)); (libre ? $('texto') : ini ? $('monto') : $('cuota')).focus();
  });
}

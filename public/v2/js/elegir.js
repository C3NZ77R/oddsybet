// Buscar un partido (o la línea de un jugador) y elegir la jugada: lo usan «¿Vale la pena?» y «Mis apuestas» (anotar a mano).
//   const parar = await elige(el, { alElegir(seleccion) , jugadores: true, inicial: clave|null, alPartido(clave|null) })
//   seleccion = { partido, liga, ligaNombre, deporte, inicio, local, visitante, mercado, seleccion, linea, texto, p, vale, desde, casas:{betano}, leida, … }
import { h, datos, noCargo, cuando, cuota, escudo, camiseta, ligaTag, textoProp, repinta, enfoca, anuncia, ahora, DEPORTE } from './base.js';

const ORDEN = ['futbol', 'basket', 'tenis', 'mesa'];
const llano = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const trozos = (q) => llano(q).split(/\s+/).filter((w) => w && !['vs', 'v', 'contra', 'y'].includes(w));
const dentro = (texto, q) => { const t = llano(texto); return trozos(q).every((w) => t.includes(w)); };
const buscaEn = (g) => `${g.local?.nombre} ${g.visitante?.nombre} ${g.local?.corto} ${g.visitante?.corto} ${g.local?.abbr} ${g.visitante?.abbr} ${g.ligaNombre} ${g.torneo ?? ''}`;
export const partir = (clave) => { const i = clave.indexOf('-'); return { liga: clave.slice(0, i), id: clave.slice(i + 1) }; };

/** La opción k-ésima de un mercado del partido como selección completa (con su precio leído). */
export const deOpcion = (g, m, o) => ({ partido: g.clave, liga: g.liga, ligaNombre: g.ligaNombre, deporte: g.deporte, inicio: g.inicio, local: g.local.nombre, visitante: g.visitante.nombre, mercado: m.key, seleccion: o.nombre, linea: o.linea ?? m.linea ?? null, texto: o.texto, p: o.p, vale: o.vale, desde: o.desde, casas: { betano: o.betano ?? null }, leida: g.leida ?? null });
/** Los lados de una línea de jugador que se pueden escoger; en tenis, «que no gane» es la línea del rival. */
export const ladosDe = (l) => (l.deporte === 'tenis' ? [l.lado] : ['mas', 'menos']);
export const deLinea = (l, lado = l.lado) => {
  const suyo = lado === l.lado, p = suyo ? l.p : 1 - l.p, r2 = (x) => Math.round(x * 100) / 100, seleccion = lado === 'mas' ? 'Más' : 'Menos';
  return { partido: l.partido, liga: l.liga, ligaNombre: l.ligaNombre, deporte: l.deporte, inicio: l.inicio, local: l.local, visitante: l.visitante, mercado: 'jugador', seleccion, linea: l.linea, stat: l.stat, jugador: l.jugador, jid: l.jid, texto: `${l.jugador}: ${textoProp({ ...l, lado }).toLowerCase()}`,
    p, vale: suyo ? l.vale : r2(1 / p), desde: suyo ? l.desde : r2(1.05 / p), casas: { betano: (suyo ? l.casas?.betano : lado === 'mas' ? l.betanoMas : l.betanoMenos) ?? null }, leida: l.leida ?? null, semaforo: l.semaforo ?? null };
};

// Los mercados que no se entienden por el nombre, en cristiano (las mismas frases de la pantalla del partido).
const empareja = (q) => `Se le suman o restan ${q} a uno antes de empezar, para emparejar la pelea.`;
export const AYUDA = { dc: 'Cubres dos de los tres resultados con una sola jugada.', dnb: 'Si empatan, te devuelven la plata.', spread: empareja('puntos'), ah: empareja('goles'), games_hcp: empareja('juegos'), aou: 'Según cuántos goles caigan, te devuelven todo o la mitad.', ou_games: 'Los juegos de todo el partido, sumando a los dos.' };
// El foco solo se mueve si se perdió (el botón que lo tenía ya no está): quien está escribiendo en otra parte sigue ahí.
const sinFoco = () => !document.activeElement || document.activeElement === document.body || document.activeElement.matches('dialog,[tabindex="-1"]');
const lleva = (n) => { if (sinFoco()) enfoca(n); };

// Un tenista va en su ficha redonda; los demás, con su camiseta.
export const dibujaJugador = (l, t) => (l.deporte === 'tenis' ? escudo({ nombre: l.jugador, abbr: l.equipo, color: l.color, ranking: l.ranking ?? null }, t) : camiseta(l, t));
/** Lo que paga Betano; si no se ha leído, lo que vale, y se dice. */
export const paga = (o) => { const b = o.betano ?? o.casas?.betano; return h`<b class="num">${b ? '' : h`<small>vale</small> `}${cuota(b || o.vale)}</b>`; };
const ya = (g) => Date.parse(g.inicio) <= ahora(); // sigue saliendo, al final: quien apostó antes puede anotarla
const fila = (g) => h`<li><button type="button" class="el-partido dep-${g.deporte}" data-partido="${g.clave}"><span class="el-duo" aria-hidden="true">${escudo(g.local, 34)}${escudo(g.visitante, 34)}</span><span><b>${g.local.corto ?? g.local.nombre} vs ${g.visitante.corto ?? g.visitante.nombre}</b><span class="menor">${ligaTag(g)} ${ya(g) ? 'ya empezó' : cuando(g.inicio)}</span></span></button></li>`;
const filaJugador = (x) => h`<li><button type="button" class="el-partido dep-${x.deporte}" data-jugador="${x.partido}|${x.jid}"><span class="el-duo" aria-hidden="true">${dibujaJugador(x, 40)}</span><span><b>${x.jugador}</b><span class="menor">${x.equipo} vs ${x.rival}, ${cuando(x.inicio)}</span></span></button></li>`;

export async function elige(el, { alElegir, inicial = null, jugadores = true, alPartido = () => {} }) {
  let q = '', dep = '', vivo = true, luego = {}, ps = [], quienes = new Map(), pedidos = !jugadores, buscando = 0, turno = 0, venia = null; // turno: una respuesta vieja no pisa lo que se abrió después
  const proximos = () => ORDEN.filter((d) => (!dep || d === dep) && luego[d]).map((d) => [d, luego[d]]);
  const lista = (habla = false) => {
    const caja = el.querySelector('[data-lista]'); if (!caja) return;
    const g = ps.filter((x) => (!dep || x.deporte === dep) && (!q || dentro(buscaEn(x), q))), l = q.length > 1 ? [...quienes.values()].filter((x) => (!dep || x.deporte === dep) && dentro(`${x.jugador} ${x.equipo}`, q)).slice(0, 12) : [];
    repinta(caja, g.length || l.length ? h`${g.length ? h`<ul class="el-lista">${g.slice(0, q ? 40 : 14).map(fila)}</ul>` : ''}${!q && g.length > 14 ? h`<p class="nota">Hay ${g.length - 14} partidos más: búscalos por nombre.</p>` : ''}${l.length ? h`<h3 class="el-sub">Jugadores</h3><ul class="el-lista">${l.map(filaJugador)}</ul>` : ''}${q && buscando ? h`<p class="nota">Buscando también entre los jugadores…</p>` : ''}`
      : q && buscando ? h`<p class="mudo">Buscando entre los jugadores…</p>` : h`<div class="el-nada"><b>${q ? `No tenemos «${q}» en los próximos días` : `No hay ${dep ? `partidos de ${DEPORTE[dep].toLowerCase()}` : 'partidos'} en los próximos días`}</b><p>${q ? 'Prueba con el nombre del equipo o solo con el apellido.' : proximos().length ? 'Lo próximo:' : 'Mira otro deporte o vuelve mañana.'}</p>${q ? '' : h`<ul>${proximos().map(([d, x]) => h`<li class="dep-${d}"><i class="punto"></i> ${x.texto} <span class="menor">${x.ligaNombre}, ${cuando(x.inicio)}</span></li>`)}</ul>`}</div>`);
    const n = g.length + l.length; if (habla && (n || !buscando)) anuncia(!n ? 'Sin resultados' : `${n} ${q ? 'resultado' : 'partido'}${n === 1 ? '' : 's'}`);
  };
  const inicio = () => {
    const n = (d) => ps.filter((x) => x.deporte === d).length;
    el.innerHTML = h`<div class="elige"><label class="campo el-busca"><span>Busca el partido${jugadores ? ' o el jugador' : ''}</span><input type="search" data-q autocomplete="off" enterkeyhint="search" placeholder="Arsenal, Lakers, Alcaraz…" value="${q}"></label><div class="segmento" role="group" aria-label="Deporte"><button type="button" data-dep="" aria-pressed="${!dep}">Todos</button>${ORDEN.map((k) => [k, DEPORTE[k]]).map(([k, v]) => h`<button type="button" class="dep-${k}" data-dep="${k}" aria-pressed="${dep === k}">${v} <span class="num">${n(k)}</span></button>`)}</div><div data-lista></div></div>`;
    lista();
  };
  const partido = async (clave, mueve = true) => {
    const t = ++turno; venia = `[data-partido="${CSS.escape(clave)}"]`;
    el.innerHTML = h`<div class="elige"><p class="mudo">Trayendo el partido…</p></div>`;
    let g; try { g = await datos('partido', partir(clave)); } catch (e) { if (vivo && t === turno) { el.innerHTML = h`<div class="elige">${noCargo(e)}<button type="button" class="boton linea" data-volver>Buscar otro partido</button></div>`; el.querySelector('[data-reintenta]').onclick = () => partido(clave); if (mueve) lleva(el.querySelector('h2,h3')); } return; }
    if (!vivo || t !== turno) return; g.clave ??= clave;
    const ms = (g.mercados ?? []).filter((m) => m.opciones?.length); actual = { g, ms };
    el.innerHTML = h`<div class="elige"><div class="el-cab dep-${g.deporte}"><span class="el-duo" aria-hidden="true">${escudo(g.local, 40)}${escudo(g.visitante, 40)}</span><div><h3 tabindex="-1">${g.local.nombre} vs ${g.visitante.nombre}</h3><p class="menor">${ligaTag(g)} ${cuando(g.inicio)}</p></div><button type="button" class="boton chico suave" data-volver>Cambiar</button></div>
      ${ms.length ? ms.map((m, i) => h`<section class="el-mercado">${i && (ms[i - 1].nombre ?? ms[i - 1].label) === (m.nombre ?? m.label) ? '' : h`<h4>${m.nombre ?? m.label}</h4>${AYUDA[m.key] ? h`<p class="menor">${AYUDA[m.key]}</p>` : ''}`}<div class="el-ops">${m.opciones.map((o, k) => h`<button type="button" class="el-op" data-op="${i}:${k}"><span>${o.texto}</span>${paga(o)}</button>`)}</div></section>`) : h`<div class="el-nada"><b>Todavía no tenemos los números de este partido</b><p>Salen cuando hay suficientes datos de los dos. Escoge otro mientras tanto.</p></div>`}
      ${ms.length ? h`<p class="nota">El número es lo que paga Betano${g.leida ? `, leído ${cuando(g.leida)}` : ''}. Donde dice «vale» no lo hemos leído: ese es nuestro número.</p>` : ''}</div>`;
    if (mueve) lleva(el.querySelector('h3'));
  };
  let actual = null;
  // La lista general va recortada: se busca en el índice de nombres y las líneas se piden de ese jugador.
  const trae = () => { pedidos = true; for (const deporte of ORDEN) { buscando++; datos('lineas', { deporte, indice: 1 }).then((r) => { for (const x of r.quien ?? r.lineas) quienes.set(`${x.partido}|${x.jid}`, { ...x, deporte }); }).catch(() => {}).finally(() => { buscando--; if (vivo) lista(q.length > 1); }); } };
  const deJugador = async (x) => {
    const t = ++turno; venia = `[data-jugador="${CSS.escape(`${x.partido}|${x.jid}`)}"]`; el.innerHTML = h`<div class="elige"><p class="mudo">Trayendo sus números…</p></div>`;
    let r; try { r = await datos('lineas', { liga: x.liga, partido: x.partido, jugador: x.jid }); } catch (e) { if (vivo && t === turno) { el.innerHTML = h`<div class="elige">${noCargo(e)}<button type="button" class="boton linea" data-volver>Buscar otra vez</button></div>`; el.querySelector('[data-reintenta]').onclick = () => deJugador(x); lleva(el.querySelector('h2,h3')); } return; }
    if (!vivo || t !== turno) return; const suyas = r.lineas.filter((l) => l.jid === x.jid && l.partido === x.partido).map((l) => ({ ...l, leida: r.leida ?? null })), ops = suyas.flatMap((l) => ladosDe(l).map((lado) => ({ l, s: deLinea(l, lado) }))); actual = { ops };
    el.innerHTML = h`<div class="elige"><div class="el-cab dep-${x.deporte}"><span aria-hidden="true">${dibujaJugador(x, 48)}</span><div><h3 tabindex="-1">${x.jugador}</h3><p class="menor">${x.equipo} vs ${x.rival}, ${cuando(x.inicio)}</p></div><button type="button" class="boton chico suave" data-volver>Cambiar</button></div>
      ${ops.length ? h`<div class="el-ops">${ops.map(({ l, s }, i) => h`<button type="button" class="el-op" data-suya="${i}"><span>${l.stat === 'gana' ? `Gana ${x.jugador}` : l.stat === 'set' ? 'Gana al menos un set' : textoProp({ ...l, lado: s.seleccion === 'Más' ? 'mas' : 'menos' })}</span>${paga(s)}</button>`)}</div>` : h`<div class="el-nada"><b>Ya no tiene jugadas para este partido</b><p>Puede que haya empezado o que no vaya a jugar.</p></div>`}</div>`;
    lleva(el.querySelector('h3'));
  };
  const clic = (ev) => { const b = ev.target.closest('button'); if (!b || !el.contains(b)) return; const d = b.dataset;
    if ('dep' in d) { dep = d.dep; for (const x of el.querySelectorAll('[data-dep]')) x.setAttribute('aria-pressed', String(x === b)); lista(true); }
    else if (d.partido) { alPartido(d.partido); partido(d.partido); } else if (d.jugador) deJugador(quienes.get(d.jugador)); else if (d.suya) alElegir(actual.ops[d.suya].s);
    else if (d.op) { const [i, k] = d.op.split(':'), m = actual.ms[i]; alElegir(deOpcion(actual.g, m, m.opciones[k])); }
    else if ('volver' in d) { alPartido(null); actual = null; carga().then(() => { const n = venia && el.querySelector(venia); if (n && sinFoco()) n.scrollIntoView({ block: 'nearest' }); lleva(n ?? el.querySelector('[data-q],h2,h3')); }); } }; // vuelve al que había tocado
  const escribe = (ev) => { if (ev.target.matches('[data-q]')) { q = ev.target.value.trim(); if (!pedidos && q.length > 1) trae(); lista(q.length > 0); } };
  el.addEventListener('click', clic); el.addEventListener('input', escribe);
  const carga = async () => {
    const t = ++turno; try { const r = await datos('partidos'); if (!vivo || t !== turno) return; luego = r.proximos ?? {}; ps = (r.partidos ?? []).filter((g) => g.estado === 'previa').sort((a, b) => ya(a) - ya(b) || Date.parse(a.inicio) - Date.parse(b.inicio)); inicio(); }
    catch (e) { if (vivo && t === turno) { el.innerHTML = h`<div class="elige">${noCargo(e)}</div>`; el.querySelector('[data-reintenta]').onclick = () => carga().then(() => lleva(el.querySelector('[data-q],h2,h3'))); } }
  };
  if (inicial) await partido(inicial, false); else await carga();
  return () => { vivo = false; el.removeEventListener('click', clic); el.removeEventListener('input', escribe); };
}

// Hoy: la portada. En la primera pantalla de un celular caben los tres deportes: la mejor jugada de uno en grande y las de
// los otros dos al lado; se pasa de una a otra deslizando o tocando. Las preferencias ordenan los deportes, nunca los esconden.
import { h, crudo, datos, noCargo, pct, cuota, num, hora, fecha, cuando, diaISO, ahora, escudo, cancha, mejorCasa, veredicto, porque, ver, datosAviso, dijimosPaso, repinta, enfoca, anuncia, DEPORTE, DEP_CORTO, SIN_PRECIO } from '../base.js';
import { voto } from '../voto.js';
import { sesion as cuenta, trae } from '../sesion.js';

// ── cuentas puras (test/v2-hoy.test.mjs) ──
export const TRES = ['futbol', 'basket', 'tenis'];
const TODOS = [...TRES, 'mesa']; // el tenis de mesa va en las listas y en su botón, no en la portada: su número es el de las casas, no una jugada nuestra
export const enOrden = (prefiere) => [...new Set([...(prefiere ?? []).filter((d) => TRES.includes(d)), ...TRES])];
// La mejor es la que está más cerca de valer la pena (lo que paga contra «desde»); las que no tienen precio van después, por probabilidad.
const cerca = (j) => { const m = mejorCasa(j.casas); return m ? m.precio / j.desde : 0; };
export const mejores = (jugadas, t = ahora()) => (jugadas ?? []).filter((j) => j?.p && Date.parse(j.inicio) > t).sort((a, b) => cerca(b) - cerca(a) || b.p - a.p);
export const alterna = (listas) => { const out = []; for (let i = 0; listas.some((l) => i < l.length); i++) for (const l of listas) if (i < l.length) out.push(l[i]); return out; };
export const faltanDias = (iso, t = ahora()) => Math.round((Date.parse(diaISO(iso)) - Date.parse(diaISO(t))) / 864e5);
// Lo que dice /marcadores entra en la lista de partidos; devuelve las claves que cambiaron
export const ponMarcadores = (partidos, vivos) => { const cambio = [];
  for (const g of partidos) { const v = vivos?.[g.clave]; if (!v) continue;
    const antes = JSON.stringify([g.estado, g.detalle, g.local.puntos, g.visitante.puntos, g.sets, g.gana]);
    g.estado = v.estado ?? g.estado; g.detalle = v.detalle ?? null; if (v.local != null) g.local.puntos = v.local; if (v.visitante != null) g.visitante.puntos = v.visitante; if (v.sets) g.sets = v.sets; if (v.gana) g.gana = v.gana;
    if (JSON.stringify([g.estado, g.detalle, g.local.puntos, g.visitante.puntos, g.sets, g.gana]) !== antes) cambio.push(g.clave); }
  return cambio; };
// Los que aquí siguen «en vivo» y en /marcadores ya no están: acabaron y salieron de esa lista. Con parcial no se sabe: su liga pudo no responder.
export const seFueron = (partidos, m) => (!m?.vivos || m.parcial ? [] : partidos.filter((g) => g.estado === 'vivo' && !m.vivos[g.clave]));
// Cuánto esperar para mirar otra vez el marcador: 20 s si algo se juega o ya debió empezar; si no, hasta que empiece el siguiente. null = nada que mirar
export const CADA = 20_000;
export const proximaVuelta = (partidos, t = ahora()) => { let m = Infinity; for (const g of partidos) if (g.estado === 'vivo') return CADA; else if (g.estado === 'previa') m = Math.min(m, Date.parse(g.inicio) - t); return m === Infinity ? null : Math.max(CADA, Math.min(m, 6 * 36e5)); };
// Un deporte sin jugada para recomendar: qué pasa con él. La ficha grande y la chica dicen lo mismo porque sale de aquí.
//   vivos, hoy y quedan (de hoy, sin empezar) son cuentas de partidos; null = todavía no se sabe
export const sinJugada = (d, { vivos, falta, hoy, quedan }) => (vivos ? { fase: 'vivo', texto: vivos === 1 ? 'Se juega un partido ahora' : `Se juegan ${vivos} partidos ahora` }
  : falta ? { fase: 'falta', texto: `Haciendo las cuentas de ${minus(d)}…` } : hoy === 0 ? { fase: 'no', texto: `Hoy no hay ${minus(d)}` }
    : hoy && quedan === 0 ? { fase: 'fin', texto: `Por hoy se acabó el ${minus(d)}` } : { fase: 'sin', texto: hoy ? `Hoy hay ${minus(d)}, pero ninguna jugada para recomendar` : 'Todavía sin jugada para recomendar' });

const minus = (d) => DEPORTE[d].toLowerCase(), R = (p) => Math.round(p * 100), dic = (n, s, p = `${s}s`) => `${num(n)} ${n === 1 ? s : p}`;
export const balon = (d) => crudo(`<svg class="balon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.200"/>${{ futbol: '<path d="m12 8 3.700 2.700-1.400 4.300H9.700l-1.400-4.300ZM12 8V3M15.700 10.700l4.800-1.700M14.300 15l2.900 4.300M9.700 15l-2.900 4.300M8.300 10.700 3.500 9"/>', basket: '<path d="M2.800 12h18.400M12 2.800v18.400M5.600 5.400c3.400 3.700 3.400 9.500 0 13.200M18.400 5.400c-3.400 3.700-3.400 9.500 0 13.200"/>', tenis: '<path d="M5.400 5.500c4.200 3.400 4.200 9.600 0 13M18.600 5.500c-4.200 3.400-4.200 9.600 0 13"/>', mesa: '<path d="M8 9.500a3 3 0 0 1 3-3"/>' }[d]}</svg>`);
const CAMPANA = crudo('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/></svg>');
// El aro gigante: el logo hecho medidor, sobre un disco negro para que se lea igual en los tres colores
export const disco = (p) => h`<span class="disco" style="--p:${p}" role="img" aria-label="Estimamos ${pct(p)} de probabilidad"><b class="num">${R(p)}<sup>%</sup></b></span>`;

// ── la portada: un campo por deporte ──
export const partes = (t) => { const m = /^(.+?) \((.+)\)$/.exec(t ?? ''); return m ? [m[1], m[2]] : [t ?? '', '']; };
const titulo = (t) => { const [a, b] = partes(t); return b ? h`${a} <small>${b}</small>` : a; };
// Apellidos de club que solo tiene uno: en un campo chico «Brighton & Hove Albion» no cabe y así tampoco se confunde con otro
const breve = (t) => t.replace(/ (Hotspur|& Hove Albion|Wanderers)(?![\p{L}\d])/gu, ''), nom = (e) => breve(e.corto ?? e.nombre);
const frente = (x) => `${nom(x.local)} contra ${nom(x.visitante)}`;
const talla = (t) => (t.length < 19 ? 'l' : t.length < 34 ? 'm' : 's');
const campoJugada = (j) => { const m = mejorCasa(j.casas), v = m && veredicto(m.precio, j), pago = cuota(m ? m.precio : j.vale);
  return h`<h2 class="${talla(partes(j.texto)[0])}">${titulo(j.texto)}</h2>
    <p class="choque">${escudo(j.local, 34)}${escudo(j.visitante, 34)}<span>${frente(j)}</span></p>
    <div class="medidor">${disco(j.p)}<p class="precio num"><span>${m ? `${m.nombre} paga` : 'Vale'}</span><b style="--n:${pago.length}">${pago}</b><span>${m ? `y vale ${cuota(j.vale)}` : SIN_PRECIO}</span></p></div>
    <p class="fallo">${!v ? porque(null, j) : v.tono === 'si' ? `${v.texto}: paga más de lo que vale.` : `${v.texto}. ${v.tono === 'justo' ? 'Mejor espera' : 'Espera a que pague'} ${cuota(j.desde)}.`}</p>
    <p class="acciones"><a class="boton oscuro" href="#partido-${j.partido}" aria-label="Ver por qué: ${partes(j.texto)[0]}">Ver por qué</a>${v?.tono === 'si' ? '' : h`<button type="button" class="boton claro" aria-haspopup="dialog" data-aviso="${JSON.stringify(datosAviso(j))}">${CAMPANA}Avísame a ${cuota(j.desde)}</button>`}</p>`; };
// Sin jugada: lo que se está jugando o el próximo partido de verdad, y qué hacer mientras
const dias = ({ inicio }) => { const n = faltanDias(inicio); return n <= 1 ? [n < 1 ? 'hoy' : 'mañana', ''] : [n, 'días']; };
const cuandoP = (p) => (p.sinHora ? nombreDia(p.inicio) : cuando(p.inicio)), dos = (t) => breve(t.replace(/ vs\.? /, ' contra '));
const tanto = (g) => (g.sets?.length ? g.sets.map((x) => x.join('–')).join(' ') : g.local.puntos != null && g.visitante.puntos != null ? `${g.local.puntos}–${g.visitante.puntos}` : '');
const campoSolo = (d, { sin, proximo, vivo, sigue, res }) => { const [a, b] = proximo ? dias(proximo) : [], lejos = typeof a === 'number', r = deDeporte(res, d), ir = vivo ?? sigue, en = sin.fase === 'vivo', t = en && vivo ? tanto(vivo) : '', son = en ? vivo : proximo?.son;
  return h`<h2 class="${talla(sin.texto)}">${sin.texto}</h2>
    ${son || (!en && proximo) ? h`<p class="choque queda">${son ? h`${escudo(son.local, 34)}${escudo(son.visitante, 34)}` : ''}<span>${son ? frente(son) : dos(proximo.texto)}</span></p>` : ''}
    <div class="medidor"><span class="disco sin">${proximo && !en ? h`<b class="num ${lejos ? '' : 'letra-d'}">${a}${b ? h`<small>${b}</small>` : ''}</b>` : balon(d)}</span><p class="precio">${en ? h`<span>En vivo</span>${t ? h`<strong class="num ${t.length < 8 ? 'gran' : ''}">${t}</strong>` : ''}${vivo ? h`<span>${vivo.detalle ?? vivo.torneo ?? vivo.ligaNombre}</span>` : ''}`
      : proximo ? h`<span>${lejos ? 'Vuelve el' : proximo.sinHora ? 'Lo que sigue' : 'Empieza'}</span><strong class="num">${lejos || proximo.sinHora ? fecha(proximo.inicio) : hora(proximo.inicio)}</strong><span>${proximo.ligaNombre}</span>` : h`<span>Todavía no hay fecha para el próximo partido.</span>`}</p></div>
    ${r && sin.fase !== 'falta' ? h`<p class="fallo">En ${num(r.n)} jugadas de ${minus(d)} dijimos ${pct(r.dicho)} y se cumplió el ${pct(r.salio)}.</p>` : ''}
    <p class="acciones">${ir ? h`<a class="boton oscuro" href="#partido-${ir.clave}">Ver el partido</a>` : d === 'tenis' ? h`<a class="boton oscuro" href="#tenis">Duelo de tenistas</a>` : h`<a class="boton oscuro" href="#registro">Ver aciertos y fallos</a>`}</p>`; };
const chicaSolo = (d, { sin, proximo }) => { const [a, b] = proximo ? dias(proximo) : [], lejos = typeof a === 'number';
  return sin.fase === 'vivo' ? h`<b class="letra-d">En vivo</b><span class="que">${sin.texto}</span>` : sin.fase === 'falta' || !proximo ? h`<span class="que">${sin.fase === 'falta' ? sin.texto : 'Sin partidos cerca'}</span>`
    : h`<b class="num ${lejos ? '' : 'letra-d'}">${a}${b ? h` <small>${b}</small>` : ''}</b><span class="que">${lejos ? 'para ' : ''}${proximo.son ? frente(proximo.son) : dos(proximo.texto)}</span>`; };
// Mientras carga ocupa lo mismo que con la jugada puesta, para no empujar nada al llegar
const campo = (d, x) => { const j = x.mejor;
  return h`<div class="grande">${cancha(d)}<p class="encima"><span>${balon(d)}${DEPORTE[d]}${j ? ` · ${j.ligaNombre}` : ''}</span><span>${j ? cuando(j.inicio) : ''}</span></p>${x.cargando ? h`<h2 class="m">Buscando la mejor jugada…</h2><div class="medidor"><span class="disco sin"></span></div><p class="fallo"></p><p class="acciones"></p>` : j ? campoJugada(j) : campoSolo(d, x)}</div>
    <button type="button" class="chica" data-abre="${d}" aria-label="${DEPORTE[d]}: ${x.cargando ? 'cargando' : j ? `${j.texto}, ${pct(j.p)}` : `${x.sin.texto}${x.proximo && !['vivo', 'falta'].includes(x.sin.fase) ? `. Lo próximo es ${dos(x.proximo.texto)}, ${cuandoP(x.proximo)}` : ''}`}. Ver en grande"><span class="de">${balon(d)}${DEPORTE[d]}</span>${x.cargando ? '' : j ? h`<b class="num">${R(j.p)}<sup>%</sup></b><span class="que">${titulo(j.texto)}</span>` : chicaSolo(d, x)}</button>`; };

// ── listas ──
// Todas con lo mismo en el mismo sitio, para compararlas de arriba abajo: cuánto se da, qué es, cuánto pagan contra cuánto esperar y el veredicto
const contra = (j) => { const t = partes(j.texto)[0], [a, b] = [j.local, j.visitante], es = (e) => t === `Gana ${e.corto}` || t === `Gana ${e.nombre}`; return es(a) ? `contra ${nom(b)}` : es(b) ? `contra ${nom(a)}` : frente(j); };
const dia = (iso) => cuando(iso).replace(/^\p{L}+, (?=\d+ de )/u, ''); // sin el día de la semana cabe en una línea
const fila = (j, hayPrecio) => { const m = mejorCasa(j.casas), v = m && veredicto(m.precio, j), [t, si] = partes(j.texto);
  return h`<li><a class="fila dep-${j.deporte}" href="#partido-${j.partido}"><span class="pastilla num">${R(j.p)}<sup>%</sup></span><span class="que"><b>${breve(t)}</b><small>${contra(j)}</small><small>${si ? `${si.replace(/^./, (c) => c.toUpperCase())}. ` : ''}${j.ligaNombre}</small></span>
    <span class="paga num"><small>${m ? m.nombre : 'Vale'}</small><b>${cuota(m ? m.precio : j.vale)}</b><small>${v?.tono === 'si' ? `vale ${cuota(j.vale)}` : `espera ${cuota(j.desde)}`}</small></span><span class="juicio"><small>${dia(j.inicio)}</small>${v ? ver(v) : hayPrecio ? h`<small>${SIN_PRECIO}</small>` : ''}</span></a></li>`; };
const LADOS = ['local', 'visitante'];
const dentroVivo = (g) => { const sets = g.sets?.length ? g.sets : null;
  return h`<span class="encima"><span>${balon(g.deporte)}${g.torneo ?? g.ligaNombre}</span><span class="reloj">${g.detalle ?? 'En vivo'}</span></span>${LADOS.map((l, i) => { const e = g[l], o = g[LADOS[1 - i]], va = (e.puntos ?? 0) >= (o.puntos ?? 0);
    return h`<span class="lado ${va ? 'va' : ''}">${escudo(e, 30)}<span class="nom">${e.corto ?? e.nombre}</span><small class="num">${g.gana?.[l] != null ? pct(g.gana[l]) : ''}</small>${sets ? h`<span class="sets num">${sets.map((s, k) => h`<i class="${k === sets.length - 1 ? 'ya' : s[i] > s[1 - i] ? 'g' : ''}">${s[i]}</i>`)}</span>` : h`<b class="num">${e.puntos ?? '–'}</b>`}</span>`; })}
    ${g.gana?.empate != null ? h`<small class="num">Empate ${pct(g.gana.empate)}</small>` : ''}`; };
const enVivo = (g) => h`<a class="envivo dep-${g.deporte}" href="#partido-${g.clave}" data-vivo="${g.clave}">${dentroVivo(g)}</a>`;
const juego = (g) => { const previa = g.estado === 'previa' || g.estado === 'aplazado', max = g.gana ? Math.max(...Object.values(g.gana)) : null;
  return h`<li><a class="juego" href="#partido-${g.clave}"><span class="hora ${g.estado}"><b class="num">${g.estado === 'aplazado' ? 'Aplazado' : g.estado === 'final' ? 'Final' : g.estado === 'vivo' ? g.detalle ?? 'En vivo' : hora(g.inicio)}</b><span>${g.torneo ?? g.ligaNombre}${previa && g.gana?.empate != null ? h` · <span class="num">empate ${pct(g.gana.empate)}</span>` : ''}</span></span>${LADOS.map((l, i) => { const e = g[l], o = g[LADOS[1 - i]]; return h`<span class="lado ${previa ? (max && g.gana[l] === max ? 'va' : '') : (e.puntos ?? 0) > (o.puntos ?? 0) ? 'va' : ''}">${escudo(e, 24)}<span class="nom">${e.corto ?? e.nombre}</span><b class="num">${previa ? (g.gana ? pct(g.gana[l]) : '') : e.puntos ?? ''}</b></span>`; })}</a></li>`; };
const nombreDia = (iso) => { const n = faltanDias(iso); return n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : cuando(iso).split(',').slice(0, -1).join(',').replace(/^./, (c) => c.toUpperCase()); };
const VER = 3; // partidos por deporte antes de «ver todos»: los tres bloques pesan lo mismo
const PESO = { vivo: 0, previa: 1, aplazado: 2, final: 3 };
const bloque = (d, partidos, proximo, todo) => { const l = partidos.filter((g) => g.deporte === d).sort((a, b) => PESO[a.estado] - PESO[b.estado] || (a.estado === 'final' ? b.inicio.localeCompare(a.inicio) : a.inicio.localeCompare(b.inicio))), van = todo ? l : l.slice(0, VER); let dia = null;
  return h`<section class="bloque dep-${d}" aria-label="${DEPORTE[d]}"><header>${balon(d)}<h3>${DEPORTE[d]}</h3><span class="num">${l.length ? dic(l.length, 'partido') : ''}</span></header>
    ${l.length ? h`<ul>${van.map((g) => { const k = g.estado === 'final' ? 'Ya terminaron' : g.estado === 'vivo' ? 'En vivo' : nombreDia(g.inicio), t = k === dia ? '' : h`<li class="dia">${dia = k}</li>`; return h`${t}${juego(g)}`; })}</ul>${l.length > van.length ? h`<button type="button" class="boton suave ancho" data-todos="${d}">Ver los ${num(l.length)} de ${minus(d)}</button>` : d === 'mesa' ? h`<a class="boton suave ancho" href="#mesa">Ver los jugadores</a>` : ''}`
      : h`<div class="nada"><p><b>${proximo ? `${nombreDia(proximo.inicio)}${proximo.sinHora ? '' : `, ${hora(proximo.inicio)}`}` : 'Sin partidos cerca'}</b></p><p>${proximo ? `${dos(proximo.texto)}, ${proximo.ligaNombre}. Es lo próximo de ${minus(d)}.` : `No hay ${minus(d)} en los próximos días en las ligas que seguimos.`}</p>${d === 'tenis' ? h`<p class="botones"><a class="boton suave chico" href="#tenis">Duelo de tenistas</a></p>` : ''}</div>`}</section>`; };

// ── resumen honesto ──
const deDeporte = (res, d) => { const r = Array.isArray(res?.deportes) ? res.deportes.find((x) => x.clave === d || x.deporte === d) : res?.deportes?.[d]; return r?.n && r.dicho != null && r.salio != null ? r : null; };
const honesto = (res, orden) => { const t = res?.total; if (!t?.n || t.salio == null) return '';
  const lee = (r) => { const x = R(r.salio) - R(r.dicho); return x <= -2 ? 'Quedamos debiendo' : x >= 2 ? 'Salió más de lo dicho' : 'Casi lo que dijimos'; };
  return h`<header><h2>Dijimos ${R(t.dicho)} de cada 100 y se cumplieron ${R(t.salio)}</h2><a href="#registro">Ver aciertos y fallos</a></header><div class="panel cumple"><p class="mudo">Son ${num(t.n)} jugadas ya cerradas, con las que ganamos y las que perdimos.</p><ul>${orden.map((d) => { const r = deDeporte(res, d); return h`<li class="dep-${d}"><p class="de">${balon(d)}<b>${DEPORTE[d]}</b></p>${r ? h`${dijimosPaso(r.dicho, r.salio)}<p class="menor">${lee(r)}, en ${dic(r.n, 'jugada')}.</p>` : h`<p class="menor">Todavía no hay jugadas cerradas.</p>`}</li>`; })}</ul></div>`; };

// Lo que la persona eligió dura toda la visita: al volver de un partido encuentra su filtro, su deporte y las listas que abrió.
const LLAVE = 'oddsy2-hoy', FILTROS = ['todos', ...TODOS];
const recuerdo = () => { try { return JSON.parse(sessionStorage.getItem(LLAVE)) ?? {}; } catch { return {}; } };
let ESTRELLAS = null; // las últimas que llegaron y de quién son, para que al volver salgan de una vez
const quien = () => cuenta.yo?.username ?? '';

export default {
  titulo: 'Hoy',
  async render(el, { estado, sesion }) {
    const orden = enOrden(estado.get('deportes')), quieto = matchMedia('(prefers-reduced-motion:reduce)').matches, era = recuerdo();
    let filtro = FILTROS.includes(era.filtro) ? era.filtro : 'todos', elegida = TRES.includes(era.abierta), abierta = elegida ? era.abierta : orden[0], jug = null, par = null, res = null, noJug = null, noPar = null, sirve = true, cargado = 0, otra = null, intentos = 0;
    const abiertos = new Set(Array.isArray(era.abiertos) ? era.abiertos : []);
    const guarda = () => { try { sessionStorage.setItem(LLAVE, JSON.stringify({ filtro, abierta: elegida ? abierta : null, abiertos: [...abiertos] })); } catch { /* sin almacenamiento: no se recuerda y ya */ } };
    el.innerHTML = h`<h1 class="solo-lector">Las mejores jugadas de hoy en fútbol, básquet, tenis y tenis de mesa</h1>
      <div class="segmento" role="group" aria-label="Qué deporte ver">${['todos', ...orden, 'mesa'].map((d) => h`<button type="button" data-filtro="${d}" class="${d === 'todos' ? '' : `dep-${d}`}">${d === 'todos' ? 'Todos' : DEP_CORTO[d]}</button>`)}</div>
      <section class="trio" aria-label="La mejor jugada de cada deporte" data-trio>${orden.map((d) => h`<article class="campo-d dep-${d}" data-dep="${d}" aria-label="${DEPORTE[d]}" style="view-transition-name:hoy-${d}"></article>`)}</section>
      ${['estrella', 'gana', 'vivos', 'siguen', 'partidos', 'resumen'].map((k) => h`<section class="seccion" data-${k} hidden></section>`)}<section class="seccion" data-espera><p class="nota">Cargando los partidos…</p></section>`;
    const $ = (k) => el.querySelector(`[data-${k}]`), pon = (k, html) => { const x = $(k); x.hidden = !html; repinta(x, html || '', { solo: true }); };
    const fichas = new Map([...$('trio').children].map((c) => [c.dataset.dep, c]));
    const lista = () => par?.partidos ?? [], vivosDe = (d) => lista().filter((g) => g.estado === 'vivo' && g.deporte === d), mejorDe = (d) => mejores(jug?.jugadas).find((j) => j.deporte === d);
    const proximo = (d) => jug?.deportes?.[d]?.proximo ?? par?.proximos?.[d] ?? null, porEmpezar = (d, t = ahora()) => lista().filter((g) => g.deporte === d && g.estado === 'previa' && Date.parse(g.inicio) > t).sort((a, b) => a.inicio.localeCompare(b.inicio));

    // 1 · portada
    const mira = (d) => { const mejor = mejorDe(d); if (!jug || mejor) return { cargando: !jug, mejor };
      // Con los partidos ya aquí mandan ellos (se mueven con el marcador); si no, las cuentas que trae /jugadas. Cero con una liga sin responder no es «no hay».
      const s = jug.deportes?.[d], vivos = vivosDe(d), hoyes = lista().filter((g) => g.deporte === d && g.estado !== 'aplazado' && faltanDias(g.inicio) === 0), n = par ? hoyes.length : s?.hoy, sigue = porEmpezar(d)[0];
      return { sin: sinJugada(d, { vivos: par ? vivos.length : s?.vivos, falta: jug.parcial && intentos < 4, hoy: n || (jug.parcial || par?.parcial ? null : n), quedan: par ? hoyes.filter((g) => g.estado === 'previa').length : null }),
        proximo: sigue ? { inicio: sigue.inicio, texto: frente(sigue), son: sigue, ligaNombre: sigue.torneo ?? sigue.ligaNombre } : proximo(d), vivo: vivos[0], sigue: sigue && faltanDias(sigue.inicio) === 0 ? sigue : null, res }; };
    const trio = () => { const t = $('trio'); t.hidden = filtro === 'mesa'; const van = [abierta, ...orden.filter((d) => d !== abierta)].map((d) => fichas.get(d)); t.classList.toggle('todos', filtro === 'todos');
      if (noJug && !jug) return void repinta(t, h`<h2 class="solo-lector">La mejor jugada de cada deporte</h2>${noCargo(noJug)}`);
      if (t.children.length !== van.length || van.some((c, i) => c !== t.children[i])) t.replaceChildren(...van);
      for (const [d, c] of fichas) { c.classList.toggle('abierta', d === abierta); repinta(c, campo(d, mira(d)), { solo: true }); } }; // cada ficha por aparte: la que no cambió no se vuelve a dibujar ni a animar
    const conTransicion = (hace) => { if (document.startViewTransition && !quieto) document.startViewTransition(hace); else hace(); };
    const abre = (d, foco) => { if (d === abierta) return; elegida = true; conTransicion(() => { abierta = d; if (filtro !== 'todos') filtro = d; todo(); if (foco) enfoca(fichas.get(d)); }); };
    const pasa = (n) => abre(orden[(orden.indexOf(abierta) + n + 3) % 3]);

    // 2 · lo demás
    const muestra = (d) => filtro === 'todos' || filtro === d, deps = () => [...orden, 'mesa'].filter(muestra);
    const gana = () => { const l = alterna(deps().map((d) => porEmpezar(d))).slice(0, 3);
      pon('gana', l.length && h`<header><h2>¿Quién gana?</h2><a href="#predice">Predecir más</a></header><p class="nota">Cada acierto suma a tu racha y te da gemas.</p><ul class="votar">${l.map((g) => h`<li class="panel"><p class="encima"><span class="dep-${g.deporte}">${balon(g.deporte)}${g.torneo ?? g.ligaNombre}</span><a href="#partido-${g.clave}" aria-label="Ver el partido: ${frente(g)}">Ver el partido</a></p>${voto(g, 'sin-titulo')}</li>`)}</ul>`); };
    // La estrella de cada deporte (js/gemas.js). Si esa pieza o la cuenta no responden, la portada sigue igual.
    let est = ESTRELLAS?.de === quien() ? ESTRELLAS : null, yaEst = Boolean(est);
    // Van las de hoy; sin ninguna, las últimas tres que cerraron, dicho así. Toda la semana está en #estrella.
    const estrella = () => { if (!est) return; const suyas = est.estrellas.filter((x) => muestra(x.deporte)), hoy = orden.flatMap((d) => suyas.filter((x) => x.deporte === d && (x.estado === 'pendiente' || x.dia === diaISO(ahora())))), l = hoy.length ? hoy : suyas.slice(0, 3);
      pon('estrella', l.length && h`<header><h2>La jugada estrella</h2><a href="#gemas">Tus gemas</a></header>${hoy.length ? '' : h`<p class="nota">Hoy todavía no hay. Así salieron las últimas.</p>`}<div class="estrellas ${l.length === 1 ? 'uno' : ''}">${l.map((x) => est.tarjeta(x, { costo: est.costo }))}</div>`); };
    const traeEstrella = () => { const de = quien(); return Promise.all([import('../gemas.js'), trae('estrellas')]).then(([m, d]) => { if (!sirve || de !== quien()) return; const tarde = yaEst && !est; ESTRELLAS = est = { de, estrellas: d?.estrellas ?? [], costo: d?.costo, tarjeta: m.tarjetaEstrella };
      if (tarde) el.append($('estrella')); }, () => { if (est && est.de !== quien()) { est = null; pon('estrella', ''); } }).then(() => { if (!sirve || de !== quien()) return; yaEst = true; pinta(); }); }; // si llega cuando ya salió lo demás, va al final: arriba empujaría lo que se está leyendo
    const puntos = new Map(), tanteo = (g) => `${g.local.puntos}-${g.visitante.puntos}`;
    const vivos = () => { const l = alterna(deps().map(vivosDe)), en = [...$('vivos').querySelectorAll('[data-vivo]')];
      if (l.length && en.length === l.length && l.every((g, i) => en[i].dataset.vivo === g.clave)) l.forEach((g, i) => { // los mismos: se cambian una a una para no perder el sitio ni el foco
        const c = en[i]; repinta(c, dentroVivo(g), { solo: true }); if (puntos.get(g.clave) !== tanteo(g)) { c.classList.remove('cambio'); void c.offsetWidth; c.classList.add('cambio'); } });
      else pon('vivos', l.length && h`<header><h2>En vivo ahora</h2></header>${l.some((g) => g.gana) ? h`<p class="nota">El porcentaje es lo que le damos a cada uno de ganar en este momento.</p>` : ''}<div class="vivos ${l.length === 1 ? 'uno' : ''}">${l.map(enVivo)}</div>`);
      for (const g of l) puntos.set(g.clave, tanteo(g)); };
    const SEIS = 6, siguen = () => { const ya = new Set(deps().filter((d) => d !== 'mesa').map((d) => mejorDe(d)?.id)), l = alterna(deps().map((d) => mejores(jug?.jugadas).filter((j) => j.deporte === d && !ya.has(j.id)))), n = abiertos.has('jugadas') ? l.length : SEIS, hay = l.some((j) => mejorCasa(j.casas)), varios = new Set(l.map((j) => j.deporte)).size > 1;
      pon('siguen', l.length && h`<header><h2>Las que siguen</h2></header><p class="nota">${hay ? 'Primero las que están más cerca de valer la pena' : 'No hemos leído los precios de Betano. Primero las que más creemos que se dan'}${varios ? ', un deporte y otro por turnos' : ''}.</p><ul class="lista">${l.slice(0, n).map((j) => fila(j, hay))}</ul>${l.length > n ? h`<button type="button" class="boton suave" data-todos="jugadas">Ver las ${num(l.length)} jugadas</button>` : ''}`); };
    const partidos = () => pon('partidos', h`<header><h2>Partidos de hoy y lo que viene</h2></header>${par ? h`<div class="bloques ${filtro === 'todos' ? '' : 'solo'}">${deps().map((d) => bloque(d, lista(), proximo(d), abiertos.has(d) || filtro !== 'todos'))}</div>${par.parcial || jug?.parcial ? h`<p class="nota">Alguna liga no respondió a tiempo y puede faltar un partido.</p>` : ''}` : noPar ? noCargo(noPar) : h`<p class="nota">Cargando los partidos…</p>`}`);
    // Un bloque sale cuando ya se sabe qué va encima de él: así nada de lo que está a la vista se mueve al llegar lo demás.
    const abajo = () => { const a = yaEst && (par || noPar), b = a && (jug || noJug), e = $('espera');
      if (yaEst) estrella(); if (a) { gana(); vivos(); } if (b) { siguen(); partidos(); if (res) pon('resumen', honesto(res, orden)); }
      if (b) e.hidden = true; else e.replaceWith(e.cloneNode(true)); }; // otro nodo y no el mismo más abajo: ese salto sí se vería
    const todo = () => { for (const b of el.querySelectorAll('[data-filtro]')) b.setAttribute('aria-pressed', String(b.dataset.filtro === filtro)); if (jug && !elegida) abierta = mejores(jug.jugadas).find((j) => TRES.includes(j.deporte))?.deporte ?? abierta; trio(); luego(); guarda(); };
    // La primera vez, la portada sale en un cuadro y lo de abajo en el siguiente: juntos, un celular lento tarda el doble en mostrar algo.
    // Si todo estaba guardado (se vuelve a Hoy) sale junto, para que app.js pueda bajar hasta donde iba la persona.
    let entrando = true, aparte = false, turno = false; const yaHay = () => { aparte ||= Boolean(yaEst && (par || noPar)); abajo(); };
    const luego = () => { if (entrando || aparte || document.hidden) return yaHay(); if (turno) return; turno = true; requestAnimationFrame(() => setTimeout(() => { turno = false; if (sirve) yaHay(); })); };
    // Lo que llega junto (o ya estaba guardado) se pinta una sola vez
    let cola = false; const pinta = () => { if (cola) return; cola = true; queueMicrotask(() => { cola = false; if (sirve) todo(); }); };

    const ponPar = (d) => { par = { ...d, partidos: structuredClone(d.partidos ?? []) }; noPar = null; }; // copia: el marcador le escribe encima
    async function carga(fresco = false) { const o = { fresco }; cargado = Date.now(); clearTimeout(otra);
      await Promise.all([
        datos('jugadas', null, o).then((d) => { jug = d; noJug = null; }, (e) => { noJug = e; }).then(pinta),
        datos('partidos', null, o).then(ponPar, (e) => { noPar = e; }).then(() => { pinta(); reloj(); }),
        datos('resumen', null, o).then((d) => { res = d; pinta(); }, () => {}),
      ]);
      // El servidor sigue calculando la liga que no alcanzó: se vuelve a pedir un par de veces, sin que nadie recargue
      if (!sirve || !(jug?.parcial || par?.parcial)) return; if (++intentos < 4) otra = setTimeout(() => carga(true), 6000 * intentos); else pinta(); }

    // Marcadores: cada 20 s con algo jugándose, y si no, cuando empiece el siguiente. Solo con la pestaña a la vista
    let tic = null; const jugando = () => proximaVuelta(lista()) === CADA;
    function reloj() { clearTimeout(tic); const ms = proximaVuelta(lista()); if (sirve && !document.hidden && ms) tic = setTimeout(marca, ms); }
    async function marca() { try { const m = await datos('marcadores', null, { fresco: true }); if (!sirve) return;
      const idos = seFueron(lista(), m), cambio = ponMarcadores(lista(), m.vivos); if (cambio.length) pinta();
      if (idos.length) { ponPar(await datos('partidos', null, { fresco: true })); pinta(); } // uno que acabó no se queda «en vivo»: se vuelve a preguntar hasta que lo digan
    } catch { /* se intenta en la próxima vuelta */ } reloj(); }
    const vuelve = () => { if (document.hidden) return clearTimeout(tic); if (Date.now() - cargado > 5 * 60_000) carga(true); else if (jugando()) marca(); else reloj(); };
    document.addEventListener('visibilitychange', vuelve);

    const elige = (d) => { const otro = TRES.includes(d) && d !== abierta, hace = () => { filtro = d; if (TRES.includes(d)) { abierta = d; elegida = true; } todo(); }; if (otro) conTransicion(hace); else hace();
      if (par) { const n = lista().filter((g) => d === 'todos' || g.deporte === d).length; anuncia(`${dic(n, 'partido')} de ${d === 'todos' ? 'todos los deportes' : minus(d)}`); } };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-filtro],[data-abre],[data-todos],[data-reintenta]'); if (!b) return; const d = b.dataset;
      if (d.filtro) elige(d.filtro); else if (d.abre) abre(d.abre, true);
      else if (d.todos) { abiertos.add(d.todos); todo(); enfoca(d.todos === 'jugadas' ? el.querySelectorAll('.lista .fila')[SEIS] : el.querySelectorAll(`.bloque.dep-${d.todos} .juego`)[VER]); } // el botón ya no está: el foco sigue en el primero de los nuevos
      else { const portada = !jug; noJug = noPar = null; intentos = 0; todo(); if (!par && !$('partidos').hidden) partidos(); enfoca(portada ? fichas.get(abierta) : el.querySelector('[data-partidos] h2')); carga(true); } });
    // Deslizar la jugada grande: el dedo la mueve un poco y al soltar pasa a la del otro deporte
    let x0 = null, y0 = 0, dx = 0; const tr = $('trio'), grande = () => tr.querySelector('.abierta .grande');
    tr.addEventListener('touchstart', (e) => { x0 = e.target.closest('.abierta') && e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; dx = 0; }, { passive: true });
    tr.addEventListener('touchmove', (e) => { if (x0 == null) return; dx = e.touches[0].clientX - x0; if (Math.abs(e.touches[0].clientY - y0) > Math.abs(dx)) dx = 0; const g = grande(); if (g) g.style.translate = dx ? `${dx * 0.3}px` : ''; }, { passive: true });
    tr.addEventListener('touchend', () => { if (x0 == null) return; x0 = null; const g = grande(); if (g) g.style.translate = ''; if (Math.abs(dx) > 56) pasa(dx < 0 ? 1 : -1); }, { passive: true });

    let suya = quien(); const deja = sesion.al(() => { if (quien() !== suya) { suya = quien(); traeEstrella(); } }), basta = setTimeout(() => { yaEst = true; pinta(); }, 2500); // la estrella no hace esperar a los demás
    traeEstrella(); carga(); pinta(); await null; entrando = false; // lo que ya estaba guardado queda pintado antes de volver, y así app.js puede bajar hasta donde iba la persona
    return () => { sirve = false; deja(); clearTimeout(tic); clearTimeout(otra); clearTimeout(basta); document.removeEventListener('visibilitychange', vuelve); };
  },
};

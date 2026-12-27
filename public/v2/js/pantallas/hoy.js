// Hoy: la portada. En la primera pantalla de un celular caben los tres deportes: la mejor jugada de uno en grande y las de
// los otros dos al lado; se pasa de una a otra deslizando o tocando. Las preferencias ordenan los deportes, nunca los esconden.
import { h, crudo, datos, noCargo, pct, cuota, num, hora, fecha, cuando, diaISO, ahora, escudo, cancha, mejorCasa, veredicto, ver, datosAviso, DEPORTE } from '../base.js';
import { voto } from '../voto.js';
import { trae } from '../sesion.js';

// ── cuentas puras (test/v2-hoy.test.mjs) ──
export const TRES = ['futbol', 'basket', 'tenis'];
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

const minus = (d) => DEPORTE[d].toLowerCase(), R = (p) => Math.round(p * 100), dic = (n, s, p = `${s}s`) => `${num(n)} ${n === 1 ? s : p}`;
export const balon = (d) => crudo(`<svg class="balon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.200"/>${{ futbol: '<path d="m12 8 3.700 2.700-1.400 4.300H9.700l-1.400-4.300ZM12 8V3M15.700 10.700l4.800-1.700M14.300 15l2.900 4.300M9.700 15l-2.900 4.300M8.300 10.700 3.500 9"/>', basket: '<path d="M2.800 12h18.400M12 2.800v18.400M5.600 5.400c3.400 3.700 3.400 9.500 0 13.200M18.400 5.400c-3.400 3.700-3.400 9.500 0 13.200"/>', tenis: '<path d="M5.400 5.500c4.200 3.400 4.200 9.600 0 13M18.600 5.500c-4.200 3.400-4.200 9.600 0 13"/>' }[d]}</svg>`);
const CAMPANA = crudo('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/></svg>');
// El aro gigante: el logo hecho medidor, sobre un disco negro para que se lea igual en los tres colores
export const disco = (p) => h`<span class="disco" style="--p:${p}" role="img" aria-label="Estimamos ${pct(p)} de probabilidad"><b class="num">${R(p)}<sup>%</sup></b></span>`;

// ── la portada: un campo por deporte ──
export const partes = (t) => { const m = /^(.+?) \((.+)\)$/.exec(t ?? ''); return m ? [m[1], m[2]] : [t ?? '', '']; };
const titulo = (t) => { const [a, b] = partes(t); return b ? h`${a} <small>${b}</small>` : a; };
const talla = (t) => (t.length < 19 ? 'l' : t.length < 34 ? 'm' : 's');
const campoJugada = (j) => { const m = mejorCasa(j.casas), v = m && veredicto(m.precio, j);
  return h`<h2 class="${talla(partes(j.texto)[0])}">${titulo(j.texto)}</h2>
    <p class="choque">${escudo(j.local, 34)}${escudo(j.visitante, 34)}<span>${j.local.corto ?? j.local.nombre} contra ${j.visitante.corto ?? j.visitante.nombre}</span></p>
    <div class="medidor">${disco(j.p)}<p class="precio num">${m ? h`<span>${m.nombre} paga</span><b>${cuota(m.precio)}</b><span>y vale ${cuota(j.vale)}</span>` : h`<span>Vale</span><b>${cuota(j.vale)}</b><span>Betano: sin precio leído</span>`}</p></div>
    <p class="fallo">${!v ? `Vale la pena si te pagan ${cuota(j.desde)} o más.` : v.tono === 'si' ? 'Sí vale la pena: paga más de lo que vale.' : v.tono === 'justo' ? `Paga lo justo. Mejor espera ${cuota(j.desde)}.` : `Todavía no. Espera a que pague ${cuota(j.desde)}.`}</p>
    <p class="acciones"><a class="boton oscuro" href="#partido-${j.partido}">Ver por qué</a>${v?.tono === 'si' ? '' : h`<button type="button" class="boton claro" data-aviso="${JSON.stringify(datosAviso(j))}" aria-label="Avísame cuando pague ${cuota(j.desde)}">${CAMPANA}Avísame a ${cuota(j.desde)}</button>`}</p>`; };
// Sin jugada: el próximo partido de verdad y qué hacer mientras
const dias = ({ inicio, sinHora }) => { const n = faltanDias(inicio); return n <= 1 ? [n < 1 ? 'hoy' : 'mañana', sinHora ? '' : hora(inicio)] : [n, 'días']; };
const cuandoP = (p) => (p.sinHora ? nombreDia(p.inicio) : cuando(p.inicio));
const campoSolo = (d, { proximo, vivos, res, falta, hubo }) => { const [a, b] = proximo ? dias(proximo) : [], n = vivos.length, r = deDeporte(res, d), pronto = proximo && faltanDias(proximo.inicio) <= 1;
  return h`<h2 class="${n || falta || pronto || hubo ? 'm' : 'l'}">${n ? `Se ${n === 1 ? 'juega un partido' : `juegan ${n} partidos`} ahora` : falta ? `Haciendo las cuentas de ${minus(d)}…` : pronto ? 'Todavía sin jugada para recomendar' : hubo ? `Por hoy se acabó el ${minus(d)}` : `Hoy no hay ${minus(d)}`}</h2>
    <div class="medidor"><span class="disco sin">${proximo ? h`<b class="num ${typeof a === 'number' ? '' : 'letra-d'}">${a}<small>${b}</small></b>` : balon(d)}</span><p class="precio">${proximo ? h`<span>${typeof a === 'number' ? 'Vuelve el' : 'Lo que sigue'}</span><strong>${typeof a === 'number' ? fecha(proximo.inicio) : ''} ${proximo.texto}</strong><span>${proximo.ligaNombre}</span>` : h`<span>Todavía no hay fecha para el próximo partido.</span>`}</p></div>
    ${r && !falta ? h`<p class="fallo">Mientras tanto: de ${num(r.n)} jugadas de ${minus(d)}, dijimos ${pct(r.dicho)} y se cumplió el ${pct(r.salio)}.</p>` : ''}
    <p class="acciones">${n ? h`<a class="boton oscuro" href="#partido-${vivos[0].clave}">Ver el partido</a>` : d === 'tenis' ? h`<a class="boton oscuro" href="#tenis">Ver el ranking</a>` : h`<a class="boton oscuro" href="#registro">Ver cómo nos fue</a>`}</p>`; };
const campo = (d, x, abierta) => { const j = x.mejor, pr = x.proximo, [a, b] = pr ? dias(pr) : [];
  return h`<article class="campo-d dep-${d} ${abierta ? 'abierta' : ''}" data-dep="${d}" style="view-transition-name:hoy-${d}" ${abierta ? crudo('tabindex="-1"') : ''}>
    <div class="grande">${cancha(d)}<p class="encima"><span>${balon(d)}${DEPORTE[d]}${j ? ` · ${j.ligaNombre}` : ''}</span><span>${j ? cuando(j.inicio) : ''}</span></p>${x.cargando ? h`<h2 class="m">Buscando la mejor jugada…</h2>` : j ? campoJugada(j) : campoSolo(d, x)}</div>
    <button type="button" class="chica" data-abre="${d}" aria-label="${DEPORTE[d]}: ${x.cargando ? 'cargando' : j ? `${j.texto}, ${pct(j.p)}` : pr ? `lo próximo es ${pr.texto}, ${cuandoP(pr)}` : 'sin partidos cerca'}. Ver en grande"><span class="de">${balon(d)}${DEPORTE[d]}</span>${x.cargando ? '' : j ? h`<b class="num">${R(j.p)}<sup>%</sup></b><span class="que">${titulo(j.texto)}</span>` : pr ? h`<b class="num ${typeof a === 'number' ? '' : 'letra-d'}">${a}<sup>${typeof a === 'number' ? b : ''}</sup></b><span class="que">${typeof a === 'number' ? `para ${pr.texto}` : pr.texto}</span>` : h`<span class="que">Sin partidos cerca</span>`}</button></article>`; };

// ── listas ──
const frente = (x) => `${x.local.corto ?? x.local.nombre} contra ${x.visitante.corto ?? x.visitante.nombre}`;
const fila = (j) => { const m = mejorCasa(j.casas), v = m && veredicto(m.precio, j);
  return h`<li><a class="fila dep-${j.deporte}" href="#partido-${j.partido}"><span class="pastilla num" aria-label="${pct(j.p)}">${R(j.p)}<sup>%</sup></span><span class="que"><b>${partes(j.texto)[0]}</b><small>${partes(j.texto)[1] ? `${partes(j.texto)[1].replace(/^./, (c) => c.toUpperCase())}. ` : ''}${frente(j)}</small></span><span class="paga num"><b>${cuota(m ? m.precio : j.vale)}</b><small>${m ? m.nombre : 'es lo que vale'}</small></span><span class="juicio"><small>${j.ligaNombre} · ${cuando(j.inicio)}</small>${v ? ver(v.tono === 'si' ? v : { ...v, texto: `Espera ${cuota(j.desde)}` }) : ''}</span></a></li>`; };
const LADOS = ['local', 'visitante'];
const enVivo = (g) => { const sets = g.sets?.length ? g.sets : null;
  return h`<a class="envivo dep-${g.deporte}" href="#partido-${g.clave}" data-vivo="${g.clave}"><span class="encima"><span>${balon(g.deporte)}${g.torneo ?? g.ligaNombre}</span><span class="reloj">${g.detalle ?? 'En vivo'}</span></span>${LADOS.map((l, i) => { const e = g[l], o = g[LADOS[1 - i]], va = (e.puntos ?? 0) >= (o.puntos ?? 0);
    return h`<span class="lado ${va ? 'va' : ''}">${escudo(e, 30)}<span class="nom">${e.corto ?? e.nombre}</span><small class="num">${g.gana?.[l] != null ? pct(g.gana[l]) : ''}</small>${sets ? h`<span class="sets num">${sets.map((s, k) => h`<i class="${k === sets.length - 1 ? 'ya' : s[i] > s[1 - i] ? 'g' : ''}">${s[i]}</i>`)}</span>` : h`<b class="num">${e.puntos ?? '–'}</b>`}</span>`; })}
    ${g.gana?.empate != null ? h`<small class="num">Empate ${pct(g.gana.empate)}</small>` : ''}</a>`; };
const juego = (g) => { const previa = g.estado === 'previa' || g.estado === 'aplazado', max = g.gana ? Math.max(...Object.values(g.gana)) : null;
  return h`<li><a class="juego" href="#partido-${g.clave}"><span class="hora ${g.estado}"><b class="num">${g.estado === 'aplazado' ? 'Aplazado' : g.estado === 'final' ? 'Final' : g.estado === 'vivo' ? g.detalle ?? 'En vivo' : hora(g.inicio)}</b><span>${g.torneo ?? g.ligaNombre}${previa && g.gana?.empate != null ? h` · <span class="num">empate ${pct(g.gana.empate)}</span>` : ''}</span></span>${LADOS.map((l, i) => { const e = g[l], o = g[LADOS[1 - i]]; return h`<span class="lado ${previa ? (max && g.gana[l] === max ? 'va' : '') : (e.puntos ?? 0) > (o.puntos ?? 0) ? 'va' : ''}">${escudo(e, 24)}<span class="nom">${e.corto ?? e.nombre}</span><b class="num">${previa ? (g.gana ? pct(g.gana[l]) : '') : e.puntos ?? ''}</b></span>`; })}</a></li>`; };
const nombreDia = (iso) => { const n = faltanDias(iso); return n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : cuando(iso).split(',').slice(0, -1).join(',').replace(/^./, (c) => c.toUpperCase()); };
const VER = 3; // partidos por deporte antes de «ver todos»: los tres bloques pesan lo mismo
const PESO = { vivo: 0, previa: 1, aplazado: 2, final: 3 };
const bloque = (d, partidos, proximo, todo, filtro) => { const l = partidos.filter((g) => g.deporte === d).sort((a, b) => PESO[a.estado] - PESO[b.estado] || (a.estado === 'final' ? b.inicio.localeCompare(a.inicio) : a.inicio.localeCompare(b.inicio))), van = todo ? l : l.slice(0, VER); let dia = null;
  return h`<section class="bloque dep-${d}" aria-label="${DEPORTE[d]}"><header>${balon(d)}<h3>${DEPORTE[d]}</h3><span class="num">${l.length ? dic(l.length, 'partido') : ''}</span></header>
    ${l.length ? h`<ul>${van.map((g) => { const k = g.estado === 'final' ? 'Ya terminaron' : g.estado === 'vivo' ? 'En vivo' : nombreDia(g.inicio), t = k === dia ? '' : h`<li class="dia">${dia = k}</li>`; return h`${t}${juego(g)}`; })}</ul>${l.length > van.length ? h`<button type="button" class="boton suave ancho" data-todos="${d}">Ver los ${num(l.length)} de ${minus(d)}</button>` : ''}`
      : h`<div class="nada"><p><b>${proximo ? `${nombreDia(proximo.inicio)}${proximo.sinHora ? '' : `, ${hora(proximo.inicio)}`}` : 'Sin partidos cerca'}</b></p><p>${proximo ? `${proximo.texto}, ${proximo.ligaNombre}. Es lo próximo de ${minus(d)}.` : `No hay ${minus(d)} en los próximos días en las ligas que seguimos.`}</p><p class="botones">${d === 'tenis' ? h`<a class="boton suave chico" href="#tenis">Ver el ranking</a>` : ''}<a class="boton suave chico" href="#registro">Ver cómo nos fue</a></p></div>`}</section>`; };

// ── resumen honesto ──
const deDeporte = (res, d) => { const r = Array.isArray(res?.deportes) ? res.deportes.find((x) => x.clave === d || x.deporte === d) : res?.deportes?.[d]; return r?.n && r.dicho != null && r.salio != null ? r : null; };
const honesto = (res, orden) => { const t = res?.total; if (!t?.n || t.salio == null) return '';
  const lee = (r) => { const x = R(r.salio) - R(r.dicho); return x <= -2 ? 'Quedamos debiendo' : x >= 2 ? 'Salió más de lo dicho' : 'Casi lo que dijimos'; };
  return h`<header><h2>Dijimos ${R(t.dicho)} de cada 100 y se cumplieron ${R(t.salio)}</h2><a href="#registro">Ver aciertos y fallos</a></header><div class="panel cumple"><p class="mudo">Son ${num(t.n)} jugadas ya cerradas, con las que ganamos y las que perdimos.</p><ul>${orden.map((d) => { const r = deDeporte(res, d); return h`<li class="dep-${d}"><p class="de">${balon(d)}<b>${DEPORTE[d]}</b></p>${r ? h`<div class="par"><span>Dijimos</span><i style="--w:${r.dicho}"></i><b class="num">${pct(r.dicho)}</b><span>Se cumplió</span><i class="real" style="--w:${r.salio}"></i><b class="num">${pct(r.salio)}</b></div><p class="menor">${lee(r)}, en ${dic(r.n, 'jugada')}.</p>` : h`<p class="menor">Todavía no hay jugadas cerradas.</p>`}</li>`; })}</ul></div>`; };

export default {
  titulo: 'Hoy',
  async render(el, { estado, sesion }) {
    const orden = enOrden(estado.get('deportes')), quieto = matchMedia('(prefers-reduced-motion:reduce)').matches;
    let filtro = 'todo', abierta = orden[0], jug = null, par = null, res = null, sirve = true, cargado = 0, elegida = false, otra = null, intentos = 0; const todos = new Set();
    el.innerHTML = h`<h1 class="solo-lector">Las mejores jugadas de hoy en fútbol, básquet y tenis</h1>
      <div class="interruptor" role="group" aria-label="Qué deporte ver">${['todo', ...orden].map((d) => h`<button type="button" data-filtro="${d}" aria-pressed="${d === 'todo'}" class="${d === 'todo' ? '' : `dep-${d}`}">${d === 'todo' ? 'Todo' : DEPORTE[d]}</button>`)}</div>
      <section class="trio" aria-label="La mejor jugada de cada deporte" data-trio></section>
      <section class="seccion" data-estrella hidden></section><section class="seccion" data-gana hidden></section><section class="seccion" data-vivos hidden></section><section class="seccion" data-siguen hidden></section><section class="seccion" data-partidos></section><section class="seccion" data-resumen hidden></section>`;
    const $ = (k) => el.querySelector(`[data-${k}]`), pon = (k, html) => { const x = $(k), s = String(html ?? ''); x.hidden = !s; if (x.innerHTML !== s) x.innerHTML = s; };
    const lista = () => par?.partidos ?? [], vivosDe = (d) => lista().filter((g) => g.estado === 'vivo' && (!d || g.deporte === d)), mejorDe = (d) => mejores(jug?.jugadas).find((j) => j.deporte === d);
    const proximo = (d) => jug?.deportes?.[d]?.proximo ?? par?.proximos?.[d] ?? null;

    // 1 · portada
    const trio = () => { const x = (d) => ({ cargando: !jug, mejor: mejorDe(d), proximo: proximo(d), vivos: vivosDe(d), res, falta: jug?.parcial && intentos < 4, hubo: lista().some((g) => g.deporte === d && g.estado === 'final' && faltanDias(g.inicio) === 0) }); $('trio').classList.toggle('todos', filtro === 'todo'); $('trio').innerHTML = h`${[abierta, ...orden.filter((d) => d !== abierta)].map((d) => campo(d, x(d), d === abierta))}`; };
    const abre = (d, foco) => { if (d === abierta) return; elegida = true; const hace = () => { abierta = d; trio(); if (filtro !== 'todo') filtra(d); if (foco) el.querySelector('.abierta')?.focus({ preventScroll: true }); };
      if (document.startViewTransition && !quieto) document.startViewTransition(hace); else hace(); };
    const pasa = (n) => abre(orden[(orden.indexOf(abierta) + n + 3) % 3]);

    // 2 · lo demás
    const muestra = (d) => (filtro === 'todo' || filtro === d), deps = () => orden.filter(muestra);
    const gana = () => { const t = ahora(), cola = (d) => lista().filter((g) => g.deporte === d && g.estado === 'previa' && Date.parse(g.inicio) > t).sort((a, b) => a.inicio.localeCompare(b.inicio)), l = alterna(deps().map(cola)).slice(0, 3);
      pon('gana', l.length && h`<header><h2>¿Quién gana?</h2><a href="#predice">Predecir más</a></header><p class="nota">Elige antes de que empiecen. Cada acierto suma a tu racha y te da gemas.</p><ul class="votar">${l.map((g) => h`<li class="panel"><p class="encima"><span class="dep-${g.deporte}">${balon(g.deporte)}${g.torneo ?? g.ligaNombre}</span><a href="#partido-${g.clave}" aria-label="Ver ${frente(g)}">Ver el partido</a></p>${voto(g, 'sin-titulo')}</li>`)}</ul>`); };
    // La estrella de cada deporte (js/gemas.js). Si esa pieza o la cuenta no responden, la portada sigue igual.
    let est = null; const estrella = () => { if (!est) return; const l = orden.flatMap((d) => est.estrellas.filter((x) => x.deporte === d && muestra(d))); pon('estrella', l.length && h`<header><h2>La jugada estrella</h2><a href="#gemas">Tus gemas</a></header><div class="estrellas ${l.length === 1 ? 'uno' : ''}">${l.map((x) => est.tarjeta(x, { costo: est.costo }))}</div>`); };
    const traeEstrella = () => Promise.all([import('../gemas.js'), trae('estrellas')]).then(([m, d]) => { if (!sirve || !d?.estrellas?.length || !m.tarjetaEstrella) return; est = { estrellas: d.estrellas, costo: d.costo, tarjeta: m.tarjetaEstrella }; estrella(); }).catch(() => {});
    const vivos = () => { const l = alterna(deps().map((d) => vivosDe(d))), x = $('vivos'), en = [...x.querySelectorAll('[data-vivo]')]; if (l.length && en.length === l.length && l.every((g, i) => en[i].dataset.vivo === g.clave)) return; // las mismas: se cambian una a una para no perder el sitio ni el foco
      pon('vivos', l.length && h`<header><h2>En vivo ahora</h2></header>${l.some((g) => g.gana) ? h`<p class="nota">El porcentaje es lo que le damos a cada uno de ganar en este momento.</p>` : ''}<div class="vivos ${l.length === 1 ? 'uno' : ''}">${l.map(enVivo)}</div>`); };
    const siguen = () => { const ya = new Set(filtro === 'todo' ? orden.map((d) => mejorDe(d)?.id) : [mejorDe(filtro)?.id]), l = alterna(deps().map((d) => mejores(jug?.jugadas).filter((j) => j.deporte === d && !ya.has(j.id)))), n = todos.has('jugadas') ? l.length : 6;
      pon('siguen', l.length && h`<header><h2>Las que siguen</h2></header><p class="nota">${filtro === 'todo' ? 'Una de cada deporte por turnos; de cada uno, primero la que está más cerca de valer la pena.' : 'Primero las que están más cerca de valer la pena.'}</p><ul class="lista">${l.slice(0, n).map(fila)}</ul>${l.length > n ? h`<button type="button" class="boton suave" data-todos="jugadas">Ver las ${num(l.length)} jugadas</button>` : ''}`); };
    const partidos = () => pon('partidos', h`<header><h2>Partidos de hoy y lo que viene</h2></header>${par ? h`<div class="bloques ${filtro === 'todo' ? '' : 'solo'}">${deps().map((d) => bloque(d, lista(), proximo(d), todos.has(d) || filtro !== 'todo', filtro))}</div>${par.parcial || jug?.parcial ? h`<p class="nota">Alguna liga no respondió a tiempo y puede faltar un partido.</p>` : ''}` : h`<p class="nota">Cargando los partidos…</p>`}`);
    const filtra = (d) => { filtro = d; for (const b of el.querySelectorAll('[data-filtro]')) b.setAttribute('aria-pressed', String(b.dataset.filtro === d)); abajo(); };
    const abajo = () => { estrella(); if (par) { gana(); vivos(); } if (jug) siguen(); partidos(); };

    // Cada bloque se pinta apenas llega lo suyo; si algo falla, se dice ahí mismo
    async function carga(fresco = false) { const o = { fresco }; cargado = Date.now(); clearTimeout(otra); reloj();
      const pinta = () => { if (!sirve) return; if (jug && !elegida) { const m = mejores(jug.jugadas)[0]; if (m) abierta = m.deporte; } if (jug) trio(); abajo(); };
      await Promise.all([
        datos('jugadas', null, o).then((d) => { jug = d; pinta(); }, (e) => { if (sirve && !jug) $('trio').innerHTML = noCargo(e); }),
        datos('partidos', null, o).then((d) => { par = { ...d, partidos: structuredClone(d.partidos ?? []) }; pinta(); reloj(); }, (e) => { if (sirve && !par) pon('partidos', noCargo(e)); }),
        datos('resumen', null, o).then((d) => { res = d; if (sirve) { pon('resumen', honesto(res, orden)); if (jug && TRES.some((x) => !mejorDe(x))) trio(); } }, () => {}),
      ]);
      // El servidor sigue calculando la liga que no alcanzó: se vuelve a pedir un par de veces, sin que nadie recargue
      if (!sirve || !(jug?.parcial || par?.parcial)) return; if (++intentos < 4) otra = setTimeout(() => carga(true), 6000 * intentos); else if (jug) trio(); }

    // Marcadores: cada 20 s, solo con la pestaña a la vista y si hay algo jugándose (o ya debió empezar)
    let tic = null; const jugando = () => lista().some((g) => g.estado === 'vivo' || (g.estado === 'previa' && Date.parse(g.inicio) <= ahora()));
    function reloj() { clearTimeout(tic); if (sirve && !document.hidden && jugando()) tic = setTimeout(marca, 20_000); }
    async function marca() { try { const { vivos: v } = await datos('marcadores', null, { fresco: true }); if (!sirve) return; const antes = new Map(lista().map((g) => [g.clave, `${g.local.puntos}-${g.visitante.puntos}`])), fases = lista().map((g) => g.estado).join(), cambio = ponMarcadores(lista(), v);
      if (cambio.length) { for (const k of cambio) { const g = lista().find((x) => x.clave === k), c = el.querySelector(`[data-vivo="${CSS.escape(k)}"]`); if (!c || g.estado !== 'vivo') continue; const foco = document.activeElement === c; c.outerHTML = enVivo(g); const n = el.querySelector(`[data-vivo="${CSS.escape(k)}"]`); if (antes.get(k) !== `${g.local.puntos}-${g.visitante.puntos}`) n.classList.add('cambio'); if (foco) n.focus({ preventScroll: true }); } vivos(); partidos(); if (lista().map((g) => g.estado).join() !== fases) { gana(); siguen(); trio(); } }
    } catch { /* se intenta en la próxima vuelta */ } reloj(); }
    const vuelve = () => { if (document.hidden) return clearTimeout(tic); if (Date.now() - cargado > 5 * 60_000) carga(true); else if (jugando()) marca(); };
    document.addEventListener('visibilitychange', vuelve);

    el.addEventListener('click', (e) => { const b = e.target.closest('[data-filtro],[data-abre],[data-todos],[data-reintenta]'); if (!b) return; const d = b.dataset;
      if (d.filtro) { const antes = abierta; if (d.filtro === 'todo') { filtra('todo'); trio(); } else { filtro = d.filtro; if (antes !== d.filtro) abre(d.filtro); else trio(); filtra(d.filtro); } }
      else if (d.abre) abre(d.abre, true); else if (d.todos) { todos.add(d.todos); if (d.todos === 'jugadas') siguen(); else partidos(); } else { trio(); carga(true); } });
    // Deslizar la jugada grande: el dedo la mueve un poco y al soltar pasa a la del otro deporte
    let x0 = null, y0 = 0, dx = 0; const tr = $('trio'), grande = () => tr.querySelector('.abierta .grande');
    tr.addEventListener('touchstart', (e) => { x0 = e.target.closest('.abierta') && e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; dx = 0; }, { passive: true });
    tr.addEventListener('touchmove', (e) => { if (x0 == null) return; dx = e.touches[0].clientX - x0; if (Math.abs(e.touches[0].clientY - y0) > Math.abs(dx)) dx = 0; const g = grande(); if (g) g.style.translate = dx ? `${dx * 0.3}px` : ''; }, { passive: true });
    tr.addEventListener('touchend', () => { if (x0 == null) return; x0 = null; const g = grande(); if (g) g.style.translate = ''; if (Math.abs(dx) > 56) pasa(dx < 0 ? 1 : -1); }, { passive: true });

    trio(); partidos(); carga();
    const deja = sesion.al(traeEstrella); traeEstrella();
    return () => { sirve = false; deja(); clearTimeout(tic); clearTimeout(otra); document.removeEventListener('visibilitychange', vuelve); };
  },
};

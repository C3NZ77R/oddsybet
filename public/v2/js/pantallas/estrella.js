// La jugada estrella: como mucho una por deporte al día. Cerrada se ve qué es y qué cuesta; se abre con gemas y, si falla,
// las gemas vuelven. #estrella = las de hoy y cómo nos ha ido · #estrella-<id> = una.
import { h, datos, pct, cuota, num, fecha, cuando, falta, diaISO, ahora, escudo, cancha, regla, mejorCasa, veredicto, ver, botonAviso, datosAviso, hoja, noCargo, brindis, repinta, enfoca, dijimosPaso, DEPORTE } from '../base.js';
import { trae, manda, exige } from '../sesion.js';
import { anota } from '../apuestas.js';
import { gema, estrella, tarjetaEstrella, nombreEstrella, tapada, destapa, empezo, camino, dura, gemasTexto, mas, quieto, siCambiaQuien, reintenta, RESULTADO } from '../gemas.js';

const DEPS = ['futbol', 'basket', 'tenis'], min = (d) => DEPORTE[d].toLowerCase(), mayus = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
const esDeHoy = (e) => e.estado === 'pendiente' || e.dia === diaISO(ahora());

// ── cómo nos ha ido: todas las que cerraron, también las que fallaron ──
const marcador = (t) => h`<span class="num sin-corte">${String(t).replace('-', '–')}</span>`, condicion = (t) => { const m = /^(.+?) \((.+)\)$/.exec(t ?? ''); return m ? [m[1], m[2].replace(/^./, (c) => c.toUpperCase())] : [t ?? '', '']; };
const fila = (e) => { const [t, si] = condicion(e.jugada.texto); return h`<li><a href="#estrella-${e.id}" class="${e.estado}"><i aria-hidden="true">${estrella({ t: 30, hueca: e.estado !== 'ganada' })}</i><span><b>${t}</b><small>${si ? `${si}. ` : ''}${e.ligaNombre}, ${fecha(e.inicio)}${e.jugada.marcador ? h`, ${marcador(e.jugada.marcador)}` : ''}</small></span><b class="res">${RESULTADO[e.estado]}</b></a></li>`; };
const historial = (E, quita) => {
  const { n, ganadas, dicho } = E.historial, l = E.estrellas.filter((e) => RESULTADO[e.estado] && e.jugada && e.id !== quita);
  return h`<section class="seccion historia"><header><h2>Cómo nos ha ido</h2></header>${n ? h`<p class="cuentas"><b class="num">${ganadas}</b><span>de ${num(n)} ${n === 1 ? 'estrella se cumplió' : 'estrellas se cumplieron'}</span></p>
    ${dijimosPaso(dicho, ganadas / n)}
    ${n < 30 ? h`<p class="nota">Son pocas todavía: con ${num(n)} no se puede sacar una conclusión.</p>` : ''}` : h`<p class="nota">Aún no ha cerrado ninguna. Cuando terminen, aquí quedan todas: las que se cumplen y las que fallan.</p>`}${l.length ? h`<ul class="pasadas">${l.map(fila)}</ul>` : ''}</section>`;
};
const reglas = (costo) => h`<section class="seccion"><header><h2>Cómo funciona</h2></header><ul class="puntos">
  <li><b>Una por deporte, máximo.</b> Es la que más nos convence del día. Si ninguna nos convence, no hay.</li>
  <li><b>Queda escrita antes de empezar.</b> No la cambiamos ni la borramos después.</li>
  <li><b>Si falla, vuelven tus ${gemasTexto(costo)}.</b> También si el partido se anula.</li></ul></section>`;

// ── por qué un deporte no tiene estrella hoy ── (info: jugadas.deportes[dep]; sin ella no se afirma nada de los partidos)
export const porQueNo = (info) => { const p = info?.proximo; if (!info) return 'Hoy no hay estrella.';
  return info.hoy === 0 ? `Hoy no hay partidos.${p ? ` El próximo: ${p.sinHora ? fecha(p.inicio) : cuando(p.inicio)}${p.ligaNombre ? `, ${p.ligaNombre}` : ''}.` : ''}` : `${info.hoy > 0 ? `Hoy hay ${info.hoy === 1 ? 'un partido' : `${num(info.hoy)} partidos`}, pero ninguna` : 'Hoy ninguna'} jugada nos convenció.`; };
const listaY = (l) => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`;
const motivos = (faltan, deps) => { const m = new Map(); for (const d of faltan) { const t = porQueNo(deps?.[d]); m.set(t, [...(m.get(t) ?? []), d]); } return [...m]; };
const sinEstrella = ([texto, ds]) => h`<li><i aria-hidden="true">${ds.map((d) => h`<span class="dep-${d}">${estrella({ t: 44, hueca: true })}</span>`)}</i><span><b>${listaY(ds.map((d, i) => (i ? min(d) : DEPORTE[d])))}</b><small>${texto}</small></span></li>`;
async function lista(E) {
  const hoy = E.estrellas.filter(esDeHoy).sort((a, b) => (RESULTADO[a.estado] ? 1 : 0) - (RESULTADO[b.estado] ? 1 : 0) || Date.parse(a.inicio) - Date.parse(b.inicio)), faltan = DEPS.filter((d) => !hoy.some((e) => e.deporte === d));
  const deps = faltan.length ? (await datos('jugadas').catch(() => null))?.deportes : null, ids = new Set(hoy.map((e) => e.id)), por = motivos(faltan, deps), nada = deps && DEPS.every((d) => deps[d]?.hoy === 0);
  return h`${hoy.length ? h`<div class="titular"><h1>${hoy.length > 1 ? 'Las estrellas de hoy' : 'La estrella de hoy'}</h1><p>${hoy.length > 1 ? 'La jugada que más nos convence de cada deporte' : 'La jugada que más nos convence hoy'}, con el porqué y lo que la puede dañar.</p></div><div class="hoy n${hoy.length}">${hoy.map((e) => tarjetaEstrella(e, { costo: E.costo }))}</div>`
    : h`<section class="ninguna"><p class="tres" aria-hidden="true">${DEPS.map((d) => h`<span class="dep-${d}">${estrella({ t: 104, hueca: true })}</span>`)}</p><div><h1>Hoy no hay estrella</h1><p>${nada ? 'Hoy no hay partidos de fútbol, básquet ni tenis en lo que seguimos.' : 'Ninguna jugada de hoy nos convence lo suficiente. Preferimos decírtelo que inventar una.'}</p><p class="botones"><a class="boton" href="#hoy">Ver las jugadas de hoy</a><a class="boton suave" href="#gemas">Juntar gemas</a></p></div></section>`}
    ${hoy.length ? (por.length ? h`<ul class="faltan">${por.map(sinEstrella)}</ul>` : '') : por.length > 1 ? h`<ul class="faltan">${por.map(sinEstrella)}</ul>` : ''}<div class="par">${historial({ ...E, estrellas: E.estrellas.filter((e) => !ids.has(e.id)) })}${reglas(E.costo)}</div>`;
}

// Liga y hora; si falta poco, cuánto
const cual = (e) => { const t = Date.parse(e.inicio) - ahora(); return h`<p class="cual">${e.ligaNombre}, ${cuando(e.inicio)}${t > 0 && t < 12 * 36e5 ? ` Empieza ${falta(e.inicio)}.` : ''}</p>`; };
// La jugada abierta es un premio: el aro de siempre con la estrella que se abrió detrás, como una medalla
const medalla = (p, t, o) => h`<div class="medalla" style="--m:${t}px">${estrella({ t: Math.round(t * 1.6), ...o })}<span class="anillo" style="--p:${p}" role="img" aria-label="Probabilidad ${pct(p)}, según nosotros"><b class="num">${Math.round(p * 100)}%</b><small>según nosotros</small></span></div>`;

// ── una, cerrada ──
const atajo = (d) => { const c = camino(d), v = c.ver.length; return h`<div class="atajo"><h2>Te faltan ${gemasTexto(c.faltan)}</h2><p>${v ? h`Lo más corto: ${v === 1 ? 'mira un video' : `mira ${v} videos`} (${dura(c.segundos)})${c.aciertos ? ` y acierta ${c.aciertos === 1 ? 'una predicción' : `${c.aciertos} predicciones`}` : ''}.` : h`Los videos de hoy ya los sumaste. Acierta ${c.aciertos === 1 ? 'una predicción' : `${c.aciertos} predicciones`} o vuelve mañana por más videos.`}</p>
  <p class="botones">${v ? h`<a class="boton oscuro" href="#video-${c.ver[0].id}">Ver el primero ${mas(d.premios.video)}</a>` : h`<a class="boton oscuro" href="#predice">Predecir quién gana ${mas(d.premios.acierto)}</a>`}</p></div>`; };
const cerrada = (e, E, yo, d) => {
  const tarde = empezo(e), gratis = yo?.gemas?.infinitas, corto = d && !gratis && d.saldo < E.costo;
  return h`<section class="campo cerrada dep-${e.deporte}">${cancha(e.deporte)}<div class="figura" data-figura>${estrella({ t: 260, cerrada: true })}</div>
    <div class="dice"><h1>${nombreEstrella(e)}</h1>${cual(e)}
    ${tarde && !gratis ? h`<p class="tarde"><b>El partido ya empezó.</b> No se puede abrir; cuando termine la destapamos aquí, se haya cumplido o no.</p>` : corto ? atajo(d) : h`<p class="botones"><button type="button" class="boton oscuro" data-abre>${gratis ? 'Abrirla gratis' : h`Abrirla por ${num(E.costo)} ${gema({ t: 22 })}`}</button></p>`}
    ${e.abiertas > 0 ? h`<p class="cuantas">${e.abiertas === 1 ? 'La abrió 1 persona' : `La abrieron ${num(e.abiertas)} personas`}</p>` : ''}</div></section>
  <div class="par"><section class="seccion"><header><h2>Qué hay adentro</h2></header><ul class="puntos"><li><b>La jugada</b> y cuántas veces de cada 100 creemos que se da.</li><li><b>El porqué,</b> lo que la puede dañar y desde qué cuota vale la pena.</li><li><b>Tus gemas de vuelta si falla.</b> Puede fallar, como cualquier jugada.</li></ul></section>${historial(E, e.id)}</div>`;
};

// ── una, abierta (o ya terminada, que la ve todo el mundo) ──
const abierta = (e, E, yo) => {
  const j = e.jugada, a = j.analisis ?? {}, fin = RESULTADO[e.estado], m = mejorCasa(j.casas), v = m && veredicto(m.precio, j), viva = !fin && !empezo(e), pago = e.abierta && !yo?.creador, [t, si] = condicion(j.texto), partido = (c) => h`<a class="boton ${c}" href="#partido-${j.partido}">Ver el partido</a>`;
  const leido = m ? `Betano pagaba ${cuota(m.precio)} cuando la elegimos${j.leida ? ` (${cuando(j.leida)})` : ''}.` : 'Betano no tenía un precio reciente cuando la elegimos.';
  return h`<section class="campo abierta ${e.estado} dep-${e.deporte}">${cancha(e.deporte)}${medalla(j.p, 184, { hueca: e.estado === 'perdida' || e.estado === 'nula' })}
    <div class="dice">${fin ? h`<p class="fallo-e"><b>${fin}</b>${j.marcador ? marcador(j.marcador) : ''}</p>` : ''}<h1>${t}${si ? h` <small>${si}</small>` : ''}</h1>
      <p class="choque"><span>${escudo(j.local, 40)}${j.local.corto ?? j.local.nombre}</span><i>vs</i><span>${escudo(j.visitante, 40)}${j.visitante.corto ?? j.visitante.nombre}</span></p>${cual(e)}
      ${pago && !fin ? h`<p class="respaldo">${gema({ t: 24 })}Si falla, tus ${gemasTexto(E.costo)} vuelven</p>` : ''}</div></section>
  ${pago && fin && e.estado !== 'ganada' ? h`<p class="vuelta">${gema({ t: 34 })}<span><b>Te devolvimos tus ${gemasTexto(E.costo)}.</b> ${e.estado === 'nula' ? 'La jugada se anuló.' : 'Esta vez nos equivocamos.'}</span></p>` : ''}
  <div class="cuerpo"><section class="precio"><h2>${viva ? 'Qué hacer ahora' : !m ? 'Lo que vale' : fin ? 'Lo que vale y lo que pagaban' : 'Lo que vale y lo que pagan'}</h2>${viva ? h`<p class="desde"><b class="num">${cuota(j.desde)}</b><span>o más: vale la pena. Si te pagan menos, déjala pasar.</span></p>` : ''}${regla(j)}
      <p class="nota">${leido}${viva ? (m ? ' Los precios cambian: míralo otra vez antes de decidir.' : ' Compara lo que te ofrezcan con esta regla.') : ''}</p>
      ${viva ? h`<p class="botones">${v?.tono === 'si' ? '' : botonAviso(datosAviso(j), 'ancho')}<button type="button" class="boton ${v?.tono === 'si' ? '' : 'suave'}" aria-haspopup="dialog" data-anota>Anotarla</button>${partido('suave')}</p><p class="nota">Si la juegas, anótala: cuando termine te decimos cómo te fue.</p>` : h`<p class="botones">${partido('suave')}</p>`}</section>
    <section class="razones">${a.porque ? h`<h2>Por qué esta</h2><p>${a.porque}</p>` : ''}${a.riesgo ? h`<h2>Qué la puede dañar</h2><p>${a.riesgo}</p>` : ''}
      ${fin ? '' : h`<h2>Si falla</h2><p>${a.riesgo ? '' : `Pasa más o menos ${100 - Math.round(j.p * 100)} de cada 100 veces. `}${pago ? `Tus ${gemasTexto(E.costo)} vuelven solas. ` : ''}No pongas plata que te haga falta.</p>`}</section></div>`;
};

// ── la revelación: la gema entra en la cerradura, la estrella se abre en sus diez caras y aparece la jugada ──
async function revela(e, desde, pide) {
  if (quieto()) return pide();
  const D = document.createElement('dialog'); D.className = `revela dep-${e.deporte}`; D.setAttribute('aria-label', `Abriendo ${nombreEstrella(e).toLowerCase()}`);
  D.innerHTML = h`${cancha(e.deporte)}<div class="rv-e">${estrella({ t: 300, cerrada: true })}<span class="rv-g">${gema({ t: 98 })}</span></div><div class="rv-j" hidden></div>`;
  const b = desde.getBoundingClientRect(); D.style.setProperty('--x', `${b.left + b.width / 2}px`); D.style.setProperty('--y', `${b.top + b.height / 2}px`);
  // Si contesta lento se puede cerrar (Escape o atrás): la estrella queda abierta igual y sale en la pantalla. Al irse a otra, la espera termina.
  let seFue = false; const alSalir = new Promise((s) => { D.addEventListener('cancel', (x) => { x.preventDefault(); seFue = true; s(); }); addEventListener('hashchange', () => { seFue = true; s(); }, { once: true }); });
  document.body.append(D); D.showModal(); navigator.vibrate?.(14);
  const cierra = async () => { if (!D.isConnected) return; await D.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }).finished.catch(() => {}); D.close(); D.remove(); };
  const pedido = pide(); let r; try { await Promise.race([Promise.all([pedido, new Promise((s) => setTimeout(s, 1500))]), alSalir]); if (seFue) { await cierra(); return await pedido; } r = await pedido; } catch (x) { await cierra(); throw x; }
  const j = r.jugada, p = Math.round(j.p * 100), caja = D.querySelector('.rv-j'); navigator.vibrate?.([10, 40, 26]); D.classList.add('rota');
  const [t, si] = condicion(j.texto); caja.innerHTML = h`${medalla(j.p, 208)}<h2 tabindex="-1">${t}${si ? h` <small>${si}</small>` : ''}</h2><p class="choque"><span>${escudo(j.local, 38)}${j.local.corto ?? j.local.nombre}</span><i>vs</i><span>${escudo(j.visitante, 38)}${j.visitante.corto ?? j.visitante.nombre}</span></p><p class="vale">Vale la pena si te pagan <b class="num">${cuota(j.desde)}</b> o más</p><button type="button" class="boton oscuro">Ver por qué</button>`; caja.hidden = false;
  const an = caja.querySelector('.anillo'), cifra = an.querySelector('b'), t0 = performance.now(), gira = () => { const q = Math.min(1, Math.max(0, (performance.now() - t0 - 350) / 1100)), z = 1 - (1 - q) ** 3; an.style.setProperty('--p', j.p * z); cifra.textContent = `${Math.round(p * z)}%`; if (q < 1 && an.isConnected) requestAnimationFrame(gira); }; requestAnimationFrame(gira);
  caja.querySelector('h2').focus({ preventScroll: true });
  await Promise.race([new Promise((s) => { caja.querySelector('button').addEventListener('click', s, { once: true }); }), alSalir]);
  r.trasRevelar = cierra; return r;
}

export default {
  titulo: (param) => { const d = param.split('-').at(-1); return DEPORTE[d] ? `Estrella de ${min(d)}` : 'La estrella de hoy'; },
  async render(el, { param, sesion, ir }) {
    let vivo = true, abriendo = false, turno = 0;
    const pinta = async () => {
      const t = ++turno, viejo = () => !vivo || t !== turno; await cambia.sepa(); const E = await trae('estrellas'); if (viejo()) return;
      if (!param) { const html = await lista(E); if (!viejo()) repinta(el, html); return; }
      const e = E.estrellas.find((x) => x.id === param);
      if (!e) { repinta(el, h`<div class="vacio"><h1>Esa estrella ya no está</h1><p>Guardamos las de la última semana.</p><a class="boton" href="#estrella">Ver las de hoy</a></div>${historial(E)}`); return; }
      const puede = tapada(e), d = puede && sesion.lista && !sesion.yo.gemas?.infinitas && !empezo(e) ? await trae('gemas').catch(() => null) : null; if (viejo()) return;
      if (d) sesion.saldo(d.saldo);
      const nuevo = repinta(el, h`${puede ? cerrada(e, E, sesion.yo, d) : h`${abierta(e, E, sesion.yo)}${historial(E, e.id)}`}<p class="otras"><a class="boton suave" href="#estrella">Ver las de hoy</a><a class="boton linea" href="#gemas">Mis gemas</a></p>`);
      if (nuevo) { el.querySelector('[data-abre]')?.addEventListener('click', () => confirma(e, E)); el.querySelector('[data-anota]')?.addEventListener('click', () => anota(e.jugada)); }
    };
    const confirma = (e, E) => {
      if (!exige('para abrir la estrella')) return;
      const yo = sesion.yo; if (yo.gemas?.infinitas) { abre(e); return; }
      const saldo = yo.gemas?.saldo ?? 0, d = hoja(`¿Abrir la estrella de ${min(e.deporte)}?`, h`<div class="p-estrella-pago"><p><span>Tienes</span><b class="num">${num(saldo)}</b></p><p><span>Cuesta</span><b class="num">−${num(E.costo)}</b></p><p class="queda"><span>Te quedan</span><b class="num">${num(saldo - E.costo)} ${gema({ t: 24 })}</b></p></div>
        <p>Si la jugada falla o se anula, tus ${gemasTexto(E.costo)} vuelven.</p><button type="button" class="boton ancho" data-si>Abrirla por ${num(E.costo)} gemas</button><button type="button" class="boton suave ancho" data-cerrar>Ahora no</button>`);
      d.querySelector('[data-si]').addEventListener('click', () => { d.close(); abre(e); });
    };
    const abre = async (e) => {
      if (abriendo) return; abriendo = true; const b = el.querySelector('[data-abre]'); if (b) b.disabled = true;
      try {
        const r = await revela(e, el.querySelector('[data-figura]'), () => manda('estrella-abrir', { id: e.id })); destapa(e.id); sesion.saldo(r.saldo);
        if (vivo) { await pinta(); scrollTo(0, 0); } await r.trasRevelar?.(); if (vivo) enfoca(el.querySelector('h1'));
      } catch (x) {
        if (!vivo) return; if (b) b.disabled = false;
        enfoca(b); brindis(x.code === 'red' ? 'Sin conexión. Toca otra vez: nunca se cobra dos veces.' : x.message, { mal: true }); if (['sin-gemas', 'empezo', 'sesion'].includes(x.code)) await pinta().catch(() => {});
      } finally { abriendo = false; }
    };
    const intenta = () => pinta().catch((e) => { if (vivo) repinta(el, h`<div class="titular"><h1>La jugada estrella</h1></div>${noCargo(e)}`); });
    const cambia = siCambiaQuien(() => { if (!abriendo) intenta(); });
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-reintenta]'); if (b) reintenta(b, el, intenta); });
    await intenta();
    return () => { vivo = false; cambia.deja(); document.querySelector('dialog.revela')?.remove(); };
  },
};

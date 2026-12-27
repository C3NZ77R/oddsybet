// La jugada estrella: como mucho una por deporte al día. Cerrada se ve qué es y qué cuesta; se abre con gemas y, si falla,
// las gemas vuelven. #estrella = las de hoy y cómo nos ha ido · #estrella-<id> = una.
import { h, datos, pct, cuota, num, fecha, cuando, falta, diaISO, ahora, escudo, cancha, anillo, regla, mejorCasa, veredicto, ver, botonAviso, datosAviso, hoja, noCargo, brindis, DEPORTE } from '../base.js';
import { trae, manda, exige } from '../sesion.js';
import { gema, estrella, tarjetaEstrella, nombreEstrella, tapada, destapa, empezo, camino, dura, gemasTexto, mas, quieto, RESULTADO } from '../gemas.js';

const DEPS = ['futbol', 'basket', 'tenis'], min = (d) => DEPORTE[d].toLowerCase(), mayus = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
const esDeHoy = (e) => e.estado === 'pendiente' || e.dia === diaISO(ahora());

// ── cómo nos ha ido: todas las que cerraron, también las que fallaron ──
const fila = (e) => h`<li><a href="#estrella-${e.id}" class="${e.estado}"><i aria-hidden="true">${estrella({ t: 30, hueca: e.estado !== 'ganada' })}</i><span><b>${e.jugada.texto}</b><small>${e.ligaNombre}, ${fecha(e.inicio)}${e.jugada.marcador ? `, ${String(e.jugada.marcador).replace('-', '–')}` : ''}</small></span><b class="res">${RESULTADO[e.estado]}</b></a></li>`;
const historial = (E, quita) => {
  const { n, ganadas, dicho } = E.historial, l = E.estrellas.filter((e) => RESULTADO[e.estado] && e.jugada && e.id !== quita);
  return h`<section class="seccion historia"><header><h2>Cómo nos ha ido</h2></header>${n ? h`<p class="cuentas"><b class="num">${ganadas}</b><span>de ${num(n)} ${n === 1 ? 'estrella se cumplió' : 'estrellas se cumplieron'}</span></p>
    <div class="barras" role="img" aria-label="Dijimos ${pct(dicho)} y se cumplió el ${pct(ganadas / n)}"><span>Dijimos</span><i><em style="width:${dicho * 100}%"></em></i><b class="num">${pct(dicho)}</b><span>Salió</span><i class="real"><em style="width:${(ganadas / n) * 100}%"></em></i><b class="num">${pct(ganadas / n)}</b></div>
    ${n < 30 ? h`<p class="nota">Son pocas todavía: con ${num(n)} no se puede sacar una conclusión.</p>` : ''}` : h`<p class="nota">Aún no ha cerrado ninguna. Cuando terminen, aquí quedan todas: las que se cumplen y las que fallan.</p>`}${l.length ? h`<ul class="pasadas">${l.map(fila)}</ul>` : ''}</section>`;
};
const reglas = (costo) => h`<section class="seccion"><header><h2>Cómo funciona</h2></header><ul class="puntos">
  <li><b>Una por deporte, máximo.</b> Es la que más nos convence del día. Si ninguna nos convence, no hay.</li>
  <li><b>Queda escrita antes de empezar.</b> No la cambiamos ni la borramos después.</li>
  <li><b>Si falla, vuelven tus ${gemasTexto(costo)}.</b> También si el partido se anula.</li></ul></section>`;

// ── por qué un deporte no tiene estrella hoy ──
const sinEstrella = (dep, info) => { const p = info?.proximo; return h`<li><i aria-hidden="true">${estrella({ t: 44, hueca: true })}</i><span><b>${DEPORTE[dep]}</b><small>${info && !info.n ? h`Hoy no hay partidos.${p ? ` El próximo: ${p.sinHora ? fecha(p.inicio) : cuando(p.inicio)}${p.ligaNombre ? `, ${p.ligaNombre}` : ''}.` : ''}` : 'Hoy nada nos convenció.'}</small></span></li>`; };
async function lista(E) {
  const hoy = E.estrellas.filter(esDeHoy).sort((a, b) => (RESULTADO[a.estado] ? 1 : 0) - (RESULTADO[b.estado] ? 1 : 0) || Date.parse(a.inicio) - Date.parse(b.inicio)), faltan = DEPS.filter((d) => !hoy.some((e) => e.deporte === d));
  const deps = faltan.length ? (await datos('jugadas').catch(() => null))?.deportes : null, ids = new Set(hoy.map((e) => e.id));
  return h`${hoy.length ? h`<div class="titular"><h1>${hoy.length > 1 ? 'Las estrellas de hoy' : 'La estrella de hoy'}</h1><p>La jugada que más nos convence de cada deporte, con el porqué y lo que la puede dañar.</p></div><div class="hoy n${hoy.length}">${hoy.map((e) => tarjetaEstrella(e, { costo: E.costo }))}</div>`
    : h`<section class="ninguna">${estrella({ t: 210, hueca: true })}<div><h1>Hoy no hay estrella</h1><p>Miramos fútbol, básquet y tenis y nada nos convenció. Preferimos decírtelo que inventar una.</p><p class="botones"><a class="boton" href="#gemas">Juntar gemas para la próxima</a></p></div></section>`}
    ${faltan.length ? h`<ul class="faltan">${faltan.map((d) => sinEstrella(d, deps?.[d]))}</ul>` : ''}<div class="par">${historial({ ...E, estrellas: E.estrellas.filter((e) => !ids.has(e.id)) })}${reglas(E.costo)}</div>`;
}

// ── una, cerrada ──
const atajo = (d) => { const c = camino(d), v = c.ver.length; return h`<div class="atajo"><h2>Te faltan ${gemasTexto(c.faltan)}</h2><p>${v ? h`Lo más corto: ${v === 1 ? 'mira un video' : `mira ${v} videos`} (${dura(c.segundos)})${c.aciertos ? ` y acierta ${c.aciertos === 1 ? 'una predicción' : `${c.aciertos} predicciones`}` : ''}.` : h`Los videos de hoy ya los sumaste. Acierta ${c.aciertos === 1 ? 'una predicción' : `${c.aciertos} predicciones`} o vuelve mañana por más videos.`}</p>
  <p class="botones">${v ? h`<a class="boton oscuro" href="#video-${c.ver[0].id}">Ver el primero ${mas(d.premios.video)}</a>` : h`<a class="boton oscuro" href="#predice">Predecir quién gana ${mas(d.premios.acierto)}</a>`}</p></div>`; };
const cerrada = (e, E, yo, d) => {
  const tarde = empezo(e), gratis = yo?.gemas?.infinitas, corto = d && !gratis && d.saldo < E.costo;
  return h`<section class="campo cerrada dep-${e.deporte}">${cancha(e.deporte)}<div class="figura" data-figura>${estrella({ t: 260, cerrada: true })}</div>
    <div class="dice"><h1>${nombreEstrella(e)}</h1><p class="cual">${e.ligaNombre}, ${cuando(e.inicio)}${tarde ? '' : `, ${falta(e.inicio)}`}</p>
    ${tarde && !gratis ? h`<p class="tarde"><b>El partido ya empezó.</b> No se puede abrir; cuando termine la destapamos aquí, haya salido o no.</p>` : corto ? atajo(d) : h`<p class="botones"><button type="button" class="boton oscuro" data-abre>${gratis ? 'Abrirla gratis' : h`Abrirla por ${num(E.costo)} ${gema({ t: 22 })}`}</button></p>`}
    ${e.abiertas > 0 ? h`<p class="cuantas">${e.abiertas === 1 ? 'La abrió 1 persona' : `La abrieron ${num(e.abiertas)} personas`}</p>` : ''}</div></section>
  <div class="par"><section class="seccion"><header><h2>Qué hay adentro</h2></header><ul class="puntos"><li><b>La jugada</b> y cuántas veces de cada 100 creemos que se da.</li><li><b>El porqué,</b> lo que la puede dañar y desde qué cuota ya no vale la pena.</li><li><b>Tus gemas de vuelta si falla.</b> Puede fallar, como cualquier jugada.</li></ul></section>${historial(E, e.id)}</div>`;
};

// ── una, abierta (o ya terminada, que la ve todo el mundo) ──
const abierta = (e, E, yo) => {
  const j = e.jugada, a = j.analisis ?? {}, fin = RESULTADO[e.estado], m = mejorCasa(j.casas), v = m && veredicto(m.precio, j), viva = !fin && !empezo(e), pago = e.abierta && !yo?.creador, cien = Math.round(j.p * 100), partido = (c) => h`<a class="boton ${c}" href="#partido-${j.partido}">Ver el partido</a>`;
  return h`<section class="campo abierta ${e.estado} dep-${e.deporte}">${cancha(e.deporte)}<div class="medida">${anillo(j.p, 190)}<span>Nuestra estimación</span></div>
    <div class="dice">${fin ? h`<p class="fallo-e">${estrella({ t: 34, hueca: e.estado !== 'ganada' })}<b>${fin}</b>${j.marcador ? h`<span class="num">${String(j.marcador).replace('-', '–')}</span>` : ''}</p>` : ''}<h1>${j.texto}</h1>
      <p class="choque"><span>${escudo(j.local, 40)}${j.local.corto ?? j.local.nombre}</span><i>vs</i><span>${escudo(j.visitante, 40)}${j.visitante.corto ?? j.visitante.nombre}</span></p><p class="cual">${e.ligaNombre}, ${cuando(e.inicio)}${viva ? `, ${falta(e.inicio)}` : ''}</p></div></section>
  ${pago && fin && e.estado !== 'ganada' ? h`<p class="vuelta">${gema({ t: 34 })}<span><b>Te devolvimos tus ${gemasTexto(E.costo)}.</b> ${e.estado === 'nula' ? 'La jugada se anuló.' : 'Esta vez nos equivocamos.'}</span></p>` : ''}
  <div class="cuerpo"><section class="precio"><h2>${m ? 'Lo que vale y lo que pagan' : 'Lo que vale'}</h2>${v && !fin ? h`<p class="fallo">${ver(v)}</p>` : ''}${regla(j)}
      <p class="nota">${m ? `Precio de ${m.nombre} cuando la elegimos${j.leida ? ` (${cuando(j.leida)})` : ''}.${fin ? '' : ' Míralo otra vez antes de decidir: cambia.'}` : 'Betano no tenía un precio reciente cuando la elegimos. Compara el que te ofrezcan con esta regla.'}</p>
      <p class="botones">${viva && v?.tono === 'si' ? h`${partido('')}${botonAviso(datosAviso(j), 'suave')}` : viva ? h`${botonAviso(datosAviso(j))}${partido('suave')}` : partido('suave')}</p></section>
    <section class="razones">${a.porque ? h`<h2>Por qué esta</h2><p>${a.porque}</p>` : ''}${a.riesgo ? h`<h2>Qué la puede dañar</h2><p>${a.riesgo}</p>` : ''}${a.limite ? h`<h2>Cuándo ya no vale la pena</h2><p>${a.limite}</p>` : ''}
      ${fin ? '' : h`<h2>Si falla</h2><p>${yo?.gemas?.infinitas ? 'Pasa' : `Tus ${gemasTexto(E.costo)} vuelven solas. Pasa`} más o menos ${100 - cien} de cada 100 veces: no pongas lo que te haga falta.</p>`}</section></div>`;
};

// ── la revelación: la gema entra en la cerradura, la estrella se abre en sus diez caras y aparece la jugada ──
async function revela(e, desde, pide) {
  if (quieto()) return pide();
  const D = document.createElement('dialog'); D.className = `revela dep-${e.deporte}`; D.setAttribute('aria-label', `Abriendo ${nombreEstrella(e).toLowerCase()}`);
  D.innerHTML = h`${cancha(e.deporte)}<div class="rv-e">${estrella({ t: 300, cerrada: true })}<span class="rv-g">${gema({ t: 98 })}</span></div><div class="rv-j" hidden></div>`;
  const b = desde.getBoundingClientRect(); D.style.setProperty('--x', `${b.left + b.width / 2}px`); D.style.setProperty('--y', `${b.top + b.height / 2}px`);
  document.body.append(D); D.addEventListener('cancel', (x) => x.preventDefault()); D.showModal(); navigator.vibrate?.(14);
  const cierra = async () => { await D.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }).finished.catch(() => {}); D.close(); D.remove(); };
  let r; try { [r] = await Promise.all([pide(), new Promise((s) => setTimeout(s, 1500))]); } catch (x) { await cierra(); throw x; }
  const j = r.jugada, p = Math.round(j.p * 100), caja = D.querySelector('.rv-j'); navigator.vibrate?.([10, 40, 26]); D.classList.add('rota');
  caja.innerHTML = h`<div class="medida">${anillo(j.p, 230)}</div><h2 tabindex="-1">${j.texto}</h2><p class="choque"><span>${escudo(j.local, 38)}${j.local.corto ?? j.local.nombre}</span><i>vs</i><span>${escudo(j.visitante, 38)}${j.visitante.corto ?? j.visitante.nombre}</span></p><button type="button" class="boton oscuro">Ver por qué</button>`; caja.hidden = false;
  const an = caja.querySelector('.anillo'), t0 = performance.now(), gira = () => { const q = Math.min(1, Math.max(0, (performance.now() - t0 - 350) / 1100)), z = 1 - (1 - q) ** 3; an.style.setProperty('--p', j.p * z); an.textContent = `${Math.round(p * z)}%`; if (q < 1 && an.isConnected) requestAnimationFrame(gira); }; requestAnimationFrame(gira);
  caja.querySelector('h2').focus({ preventScroll: true });
  await new Promise((s) => { caja.querySelector('button').addEventListener('click', s, { once: true }); D.addEventListener('cancel', s, { once: true }); addEventListener('hashchange', s, { once: true }); });
  r.trasRevelar = cierra; return r;
}

export default {
  titulo: (param) => { const d = param.split('-').at(-1); return DEPORTE[d] ? `Estrella de ${min(d)}` : 'La estrella de hoy'; },
  async render(el, { param, sesion, ir }) {
    let vivo = true, abriendo = false;
    const pinta = async () => {
      await sesion.carga(); const E = await trae('estrellas'); if (!vivo) return;
      if (!param) { const html = await lista(E); if (vivo) el.innerHTML = html; return; }
      const e = E.estrellas.find((x) => x.id === param);
      if (!e) { el.innerHTML = h`<div class="vacio"><h1>Esa estrella ya no está</h1><p>Guardamos las de la última semana.</p><a class="boton" href="#estrella">Ver las de hoy</a></div>${historial(E)}`; return; }
      const puede = tapada(e), d = puede && sesion.lista && !sesion.yo.gemas?.infinitas && !empezo(e) ? await trae('gemas').catch(() => null) : null; if (!vivo) return;
      if (d) sesion.saldo(d.saldo);
      el.innerHTML = h`${puede ? cerrada(e, E, sesion.yo, d) : h`${abierta(e, E, sesion.yo)}${historial(E, e.id)}`}<p class="otras"><a class="boton suave" href="#estrella">Ver las de hoy</a><a class="boton linea" href="#gemas">Mis gemas</a></p>`;
      el.querySelector('[data-abre]')?.addEventListener('click', () => confirma(e, E));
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
        if (vivo) { await pinta(); scrollTo(0, 0); } await r.trasRevelar?.(); const t = vivo && el.querySelector('h1'); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
      } catch (x) {
        if (!vivo) return; if (b) b.disabled = false;
        brindis(x.code === 'red' ? 'Sin conexión. Toca otra vez: nunca se cobra dos veces.' : x.message); if (x.code === 'sin-gemas' || x.code === 'empezo') await pinta().catch(() => {});
      } finally { abriendo = false; }
    };
    const intenta = () => pinta().catch((e) => { if (vivo) el.innerHTML = h`<div class="titular"><h1>La jugada estrella</h1></div>${noCargo(e)}`; });
    el.addEventListener('click', (e) => { if (e.target.closest('[data-reintenta]')) { el.replaceChildren(); intenta(); } });
    await intenta();
    return () => { vivo = false; document.querySelector('dialog.revela')?.remove(); };
  },
};

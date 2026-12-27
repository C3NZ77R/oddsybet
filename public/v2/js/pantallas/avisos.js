// Mis avisos: qué precio espera la persona en cada jugada, cuánto paga ahora y si este celular le va a sonar de verdad.
import { h, datos, brindis, cuota, cuando, falta, hora, escudo, camiseta, mejorCasa, botonAviso, datosAviso, DEPORTE } from '../base.js';
import { abreAviso, activaAvisos, ahoraDe, comoActivar, ponAviso, quitaAviso, revisa, sincroniza, reglaDe, vigilado } from '../avisos.js';
import { APARATO, listo, pide, prueba, soporte } from '../dispositivo.js';

const CAMPANA = h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/></svg>`;
const deporteDe = (a, n) => n?.deporte ?? (a.mercado === 'jugador' ? null : a.deporte) ?? '';
const dibujo = (n) => (n?.jugador ? camiseta(n.jugador, 46) : n?.equipos ? h`${escudo(n.equipos[0], 40)}${escudo(n.equipos[1], 40)}` : CAMPANA);
const HORAS = Array.from({ length: 24 }, (_, i) => [i, `${i % 12 || 12} ${i < 12 ? 'a. m.' : 'p. m.'}`]);

export default { titulo: 'Mis avisos', async render(el, { estado }) {
  let vivo = true, prefs = null, cerca = null; const precios = new Map(), quitados = new Map(); // quitados: para deshacer mientras sigas aquí
  const todos = () => estado.get('avisos') ?? [];

  // ── una jugada vigilada ──
  const ficha = (a) => {
    const n = precios.get(a.clave), paga = n?.paga ?? null, vale = n?.vale ?? a.vale ?? null, desde = n?.desde ?? a.desde ?? null, sono = a.estado === 'avisado', le = paga != null ? Math.round((a.cuota - paga) * 100) / 100 : null;
    const dice = sono ? h`<b class="si">Llegó a ${cuota(a.pagaba)}</b>${a.avisado ? ` (${cuando(a.avisado)})` : ''}. ${paga ? (paga >= a.cuota ? 'Lo sigue pagando.' : `Ahora paga ${cuota(paga)}: ya no llega a lo tuyo.`) : ''}`
      : n === undefined ? 'Mirando cuánto paga ahora…' : n?.error ? h`No pudimos mirar el precio ahora. <button type="button" class="texto" data-mirar>Mirar otra vez</button>` : n?.movida != null ? `Betano cambió la línea a ${String(n.movida).replace('.', ',')}. Si vuelve a la tuya con ese precio, te avisamos.`
      : paga == null ? 'Betano no la tiene ahora, o no la hemos leído. ' + (vigilado(a) ? 'Seguimos mirando.' : 'Lo miramos otra vez cuando entres.') : le <= 0 ? h`<b class="si">Ya paga lo que pediste.</b>` : h`Le faltan <b>${cuota(le)}</b> para llegar a lo tuyo.`;
    return h`<li class="aviso dep-${deporteDe(a, n)}" data-clave="${a.clave}"><div class="quien"><span class="dib" aria-hidden="true">${dibujo(n)}</span><div><h3><a href="${a.href}">${a.texto}</a></h3><p class="menor">${a.sub}, ${cuando(a.inicio)}</p></div></div>
      <dl><div><dt>Paga ahora</dt><dd class="num">${paga ? cuota(paga) : '–'}</dd></div><div class="tuyo"><dt>Pediste</dt><dd class="num">${cuota(a.cuota)}</dd></div>${vale ? h`<div><dt>Vale</dt><dd class="num">${cuota(vale)}</dd></div>` : ''}</dl>
      ${vale && desde ? reglaDe({ vale, desde, marcas: [['Vale', vale], ['Pediste', a.cuota]], puntos: paga ? [['Betano', paga]] : [] }) : ''}
      <p class="dice">${dice}${n?.leida && paga ? h` <span class="mudo">Leído a las ${hora(n.leida)}</span>` : ''}</p>
      ${sono ? '' : h`<p class="donde ${vigilado(a) ? 'suena' : ''}">${vigilado(a) ? `Te suena en este ${APARATO}` : a.motivo ? `Solo lo ves aquí: ${a.motivo.charAt(0).toLowerCase()}${a.motivo.slice(1)}` : 'Solo lo ves aquí cuando entres'}</p>`}
      <div class="botones"><button type="button" class="boton chico suave" data-cambiar>${sono ? 'Volver a vigilar' : 'Cambiar precio'}</button><button type="button" class="boton chico linea" data-quitar aria-label="Quitar el aviso de ${a.texto}">Quitar</button></div></li>`;
  };
  const viejo = (a) => h`<li><div><b>${a.texto}</b><span class="menor">${a.sub}, ${cuando(a.inicio)}</span></div><span class="${a.estado === 'avisado' ? 'si' : 'mudo'}">${a.estado === 'avisado' ? `Pagó ${cuota(a.pagaba)}` : `No llegó a ${cuota(a.cuota)}`}</span></li>`;

  // ── este celular ──
  const celular = () => {
    if (listo()) return h`<section class="celular suena" aria-label="Notificaciones"><span class="cam">${CAMPANA}</span><div><h2>Este ${APARATO} suena</h2><p>Cada 15 minutos comparamos lo último que leímos de Betano con lo que pediste. Paramos cuando empieza el partido.</p></div><button type="button" class="boton oscuro ancho" data-prueba>Mandar una prueba</button></section>`;
    const s = soporte(), x = s === 'ok' ? null : comoActivar(s);
    return h`<section class="celular" aria-label="Notificaciones"><span class="cam">${CAMPANA}</span><div><h2>${x ? x.titulo : `Este ${APARATO} todavía no suena`}</h2><p>${x ? x.por : 'Tus avisos quedan guardados aquí y los ves cuando entres. Para que te suenen, activa las notificaciones.'}</p></div>${x ? h`<ol>${x.pasos.map((p) => h`<li>${p}</li>`)}</ol>` : ''}${['instala', 'no', 'app'].includes(s) ? '' : h`<button type="button" class="boton ancho" data-activa>Activar notificaciones</button>`}</section>`;
  };
  const silencio = () => {
    if (!listo() || !prefs) return ''; const puesto = prefs.quietFrom != null && prefs.quietTo != null, op = (v) => HORAS.map(([k, t]) => h`<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`);
    return h`<section class="silencio"><button type="button" class="sw" role="switch" aria-checked="${puesto}" data-silencio><span><b>No sonar de noche</b><small>El aviso espera y suena después, si todavía lo pagan.</small></span><i></i></button>${puesto ? h`<div class="horas"><label class="campo">Desde<select data-desde>${op(prefs.quietFrom)}</select></label><label class="campo">Hasta<select data-hasta>${op(prefs.quietTo)}</select></label></div>` : ''}</section>`;
  };

  // ── cerca de pagar: jugadas de hoy a las que les falta poco (precio leído de verdad) ──
  const cercanas = () => {
    if (!cerca) return ''; const ya = new Set(todos().map((a) => a.jugada ?? a.clave));
    const l = cerca.jugadas.filter((j) => Date.parse(j.inicio) > Date.now() && !ya.has(j.id)).map((j) => ({ j, m: mejorCasa(j.casas) })).filter(({ j, m }) => m && m.precio < j.desde).sort((a, b) => a.j.desde / a.m.precio - b.j.desde / b.m.precio);
    const mezcla = Object.keys(DEPORTE).map((d) => l.find((x) => x.j.deporte === d)).filter(Boolean), top = [...mezcla, ...l.filter((x) => !mezcla.includes(x))].slice(0, 4).sort((a, b) => a.j.desde / a.m.precio - b.j.desde / b.m.precio);
    const sin = top.length ? [] : cerca.jugadas.filter((j) => Date.parse(j.inicio) > Date.now() && !ya.has(j.id)).slice(0, 3);
    if (!top.length && !sin.length) return h`<section class="seccion"><header><h2>Pon el primero</h2></header><div class="vacio"><p>Hoy y mañana no quedan partidos con números. Cuando haya, en cada jugada verás «Avísame cuando pague».</p><a class="boton suave" href="#hoy">Ver lo que viene</a></div></section>`;
    return h`<section class="seccion cerca"><header><h2>${top.length ? 'Les falta poco' : 'Para vigilar'}</h2></header><p class="nota">${top.length ? 'Hoy pagan menos de lo que deberían, pero están cerca.' : 'Todavía no leemos precio de estas. Pide el tuyo y te avisamos si aparece.'}</p><ul>${(top.length ? top : sin.map((j) => ({ j }))).map(({ j, m }) => h`<li class="dep-${j.deporte}"><span class="dib" aria-hidden="true">${escudo(j.local, 34)}${escudo(j.visitante, 34)}</span><div><h3><a href="#partido-${j.partido}">${j.texto}</a></h3><p class="menor">${j.local.corto ?? j.local.nombre} vs ${j.visitante.corto ?? j.visitante.nombre}, ${cuando(j.inicio)}</p>${m ? h`<p class="cuanto">Betano paga <b class="num">${cuota(m.precio)}</b>, conviene desde <b class="num">${cuota(j.desde)}</b></p>` : ''}</div>${botonAviso(datosAviso(j), 'chico suave')}</li>`)}</ul></section>`;
  };

  const pinta = () => {
    if (!vivo) return; const t = Date.now(), l = todos(), hay = l.filter((a) => a.estado !== 'vencido' && Date.parse(a.inicio) > t), viejos = l.filter((a) => !hay.includes(a)).sort((a, b) => Date.parse(b.inicio) - Date.parse(a.inicio)), activos = hay.filter((a) => a.estado === 'activo');
    const lejos = (a) => { const p = precios.get(a.clave)?.paga; return a.estado === 'avisado' ? -1 : p ? a.cuota / p : 9; }; hay.sort((a, b) => lejos(a) - lejos(b) || Date.parse(a.inicio) - Date.parse(b.inicio));
    const primero = activos.length ? [...activos].sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))[0] : null, foco = document.activeElement?.closest?.('[data-clave]')?.dataset.clave, cual = document.activeElement?.matches?.('[data-cambiar]') ? '[data-cambiar]' : '[data-quitar]';
    el.innerHTML = h`<div class="cuerpo"><header class="titular">${activos.length ? h`<h1><span class="num gordo">${activos.length}</span> ${activos.length === 1 ? 'precio en la mira' : 'precios en la mira'}</h1><p>El primero vence ${falta(primero.inicio)}, cuando empiece ${primero.local} vs ${primero.visitante}.</p>` : h`<h1>Tú pones el precio. Te avisamos cuando lo paguen.</h1><p>Escoge una jugada, di desde cuánto te sirve y sigue con lo tuyo.</p>`}</header>
      <div class="lado">${celular()}${silencio()}</div>
      <div class="centro">${hay.length || quitados.size ? h`<ul class="lista">${hay.map(ficha)}${[...quitados.values()].map((a) => h`<li class="quitado"><span>Quitaste «${a.texto}»</span><button type="button" class="boton chico suave" data-deshacer="${a.clave}">Deshacer</button></li>`)}</ul>` : ''}${cercanas()}
      ${viejos.length ? h`<details class="viejos"><summary>Ya pasaron (${viejos.length})</summary><ul>${viejos.slice(0, 30).map(viejo)}</ul><button type="button" class="boton chico linea" data-limpiar>Borrar estos</button></details>` : ''}
      <p class="nota">Los precios de las casas cambian en segundos: cuando te suene, mira el de tu casa antes de decidir. También puedes <a href="#casas">comparar un precio tú</a>.</p></div></div>`;
    if (foco) el.querySelector(`[data-clave="${CSS.escape(foco)}"] ${cual}`)?.focus({ preventScroll: true });
  };
  const mira = async () => { // lo que paga cada uno, de a pocos
    const l = todos().filter((a) => a.estado !== 'vencido' && Date.parse(a.inicio) > Date.now());
    await Promise.all(l.slice(0, 40).map(async (a) => { precios.set(a.clave, await ahoraDe(a, { fresco: precios.get(a.clave)?.error }).catch(() => ({ error: true }))); })); pinta();
  };
  const suelta = estado.al((k) => { if (k === 'avisos') { pinta(); if (todos().some((a) => a.estado === 'activo' && !precios.has(a.clave))) mira(); } });
  const guardaSilencio = async (de, a) => { const antes = prefs; prefs = { ...prefs, quietFrom: de, quietTo: a, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || prefs.tz }; pinta(); try { prefs = (await pide('POST', 'prefs', { notify: prefs })).prefs; } catch (e) { prefs = antes; brindis(e.message); } pinta(); };
  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return; const a = todos().find((x) => x.clave === b.closest('[data-clave]')?.dataset.clave), d = b.dataset;
    if ('cambiar' in d && a) { const n = precios.get(a.clave); abreAviso({ ...a, vale: n?.vale ?? a.vale, desde: n?.desde ?? a.desde, casas: { betano: n?.paga ?? null } }); }
    else if ('quitar' in d && a) { quitados.set(a.clave, a); quitaAviso(a.clave); el.querySelector(`[data-deshacer="${CSS.escape(a.clave)}"]`)?.focus({ preventScroll: true }); }
    else if (d.deshacer) { const x = quitados.get(d.deshacer); quitados.delete(d.deshacer); ponAviso(x, x.cuota); }
    else if ('limpiar' in d) for (const x of todos().filter((y) => y.estado === 'vencido' || Date.parse(y.inicio) <= Date.now())) quitaAviso(x.clave);
    else if ('mirar' in d) { b.textContent = 'Mirando…'; mira(); }
    else if ('activa' in d) { b.disabled = true; if (await activaAvisos()) { brindis(`Listo: este ${APARATO} ya suena`); prefs = (await sincroniza().catch(() => null))?.prefs ?? prefs; } pinta(); }
    else if ('prueba' in d) { b.disabled = true; b.textContent = 'Mandando…'; try { await prueba(); brindis('Te la mandamos. Debe sonar en unos segundos.'); } catch (e) { brindis(e.message); } pinta(); }
    else if ('silencio' in d) guardaSilencio(prefs.quietFrom != null ? null : 23, prefs.quietFrom != null ? null : 7);
  });
  el.addEventListener('change', (ev) => { if (ev.target.matches('[data-desde],[data-hasta]')) guardaSilencio(+el.querySelector('[data-desde]').value, +el.querySelector('[data-hasta]').value); });

  pinta();
  datos('jugadas').then((r) => { cerca = r; pinta(); }).catch(() => {});
  (async () => { await mira(); const s = await sincroniza().catch(() => null); if (s) { prefs = s.prefs; pinta(); } await revisa(); })();
  const reloj = setInterval(() => { if (!document.hidden) pinta(); }, 60_000);
  return () => { vivo = false; clearInterval(reloj); suelta(); };
} };

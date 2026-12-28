// Mis avisos: qué precio espera la persona en cada jugada, cuánto paga ahora y si este celular le va a sonar de verdad.
import { h, datos, brindis, cuota, cuando, hora, escudo, camiseta, mejorCasa, noCargo, botonAviso, datosAviso, enRegla, repinta, enfoca, DEPORTE } from '../base.js';
import { abreAviso, activaAvisos, ahoraDe, claveDe, comoActivar, ponAviso, quitaAviso, revisa, sincroniza, vigilado } from '../avisos.js';
import { APARATO, listo, pide, prueba, soporte } from '../dispositivo.js';

const CAMPANA = h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/></svg>`;
const EQUIS = h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`;
const dibujo = (n) => (n?.jugador ? camiseta(n.jugador, 46) : n?.equipos ? h`${escudo(n.equipos[0], 40)}${escudo(n.equipos[1], 40)}` : CAMPANA);
// Mientras contesta el servidor: el botón dice qué hace y no se dispara dos veces. No se apaga (soltaría el foco) y al final recupera su texto a mano: si la pantalla quedó igual, repinta no la toca.
const mientras = async (b, texto, fn) => { if (b.hasAttribute('aria-busy')) return; const antes = b.textContent; b.setAttribute('aria-busy', 'true'); b.textContent = texto; try { await fn(); } finally { b.removeAttribute('aria-busy'); b.textContent = antes; } };
// La regla sin letras: los números de encima son su leyenda (el punto es lo que pagan; la raya, lo que pediste).
const via = (vale, desde, pide, paga) => { const en = enRegla(vale), x = (v) => en(v).x; return h`<div class="regla corta" aria-hidden="true"><div class="via"><i class="z-no" style="width:${x(vale)}%"></i><i class="z-justo" style="width:${Math.max(0, x(desde) - x(vale))}%"></i><i class="z-si"></i></div><span class="pide" style="--x:${x(pide)}%"></span>${paga ? h`<span class="casa-p" style="--x:${x(paga)}%"></span>` : ''}</div>`; };
const HORAS = Array.from({ length: 24 }, (_, i) => [i, `${i % 12 || 12} ${i < 12 ? 'a. m.' : 'p. m.'}`]);

export default { titulo: 'Mis avisos', async render(el, { estado }) {
  let vivo = true, prefs = null, cerca = null; const precios = new Map(), quitados = new Map(); // quitados: para deshacer mientras sigas aquí
  const todos = () => estado.get('avisos') ?? [];

  // ── una jugada vigilada ──
  const ficha = (a) => {
    const n = precios.get(a.clave), paga = n?.paga ?? null, vale = n?.vale ?? a.vale ?? null, desde = n?.desde ?? a.desde ?? null, sono = a.estado === 'avisado', le = paga != null ? Math.round((a.cuota - paga) * 100) / 100 : null, sigue = sono && le != null && le <= 0;
    const leido = n?.leida && paga ? `Leído a las ${hora(n.leida)}` : '';
    const dice = n === undefined ? 'Mirando cuánto paga ahora…' : n?.error ? h`No pudimos mirar el precio ahora. <button type="button" class="texto" data-mirar>Mirar otra vez</button>` : n?.movida != null ? `Betano cambió la línea a ${String(n.movida).replace('.', ',')}. Si vuelve a la tuya con ese precio, te avisamos.`
      : sigue ? `Betano lo sigue pagando. ${leido}` : sono && paga ? `Bajó y ya no llega a lo tuyo. ${leido}` : le != null && le <= 0 ? h`<b class="si">Ya paga lo que pediste.</b> ${leido}` : paga && vale ? `Vale ${cuota(vale)}. ${leido}` : leido;
    // Un aviso que este celular no puede vigilar aunque ya suene: se dice en él. Si nada suena, lo dice una sola vez el panel.
    const solo = !sono && listo() && !vigilado(a) ? (a.motivo ? `Solo lo ves aquí: ${a.motivo.charAt(0).toLowerCase()}${a.motivo.slice(1)}` : 'Solo lo ves aquí cuando entres') : '';
    return h`<li class="aviso ${sono ? 'llego' : ''}" data-clave="${a.clave}">${sono ? h`<p class="llegada"><b>Llegó a ${cuota(a.pagaba)}</b>${a.avisado ? h` <span>${cuando(a.avisado)}</span>` : ''}</p>` : ''}
      <div class="quien"><span class="dib" aria-hidden="true">${dibujo(n)}</span><div><h3><a href="${a.href}">${a.texto}</a></h3><p class="menor">${a.sub}, ${cuando(a.inicio)}</p></div><button type="button" class="ico" data-quitar aria-label="Quitar el aviso de ${a.texto}">${EQUIS}</button></div>
      <dl><div class="ahora"><dt>Paga ahora</dt><dd class="num ${paga ? sigue ? 'si' : '' : 'sin'}">${paga ? cuota(paga) : n === undefined || n?.error ? '–' : 'Sin precio'}</dd></div><div class="tuyo"><dt>Pediste</dt><dd class="num">${cuota(a.cuota)}</dd></div>${paga && le > 0 ? h`<div><dt>Le faltan</dt><dd class="num">${cuota(le)}</dd></div>` : vale ? h`<div><dt>Vale</dt><dd class="num">${cuota(vale)}</dd></div>` : ''}</dl>
      ${vale && desde ? via(vale, desde, a.cuota, paga) : ''}
      <div class="cierre"><p class="dice">${dice}${solo ? h` <span>${solo}.</span>` : ''}</p>${sigue ? h`<a class="boton chico" href="${a.href}">Ver la jugada</a>` : ''}<button type="button" class="boton chico suave" data-cambiar>${sigue ? 'Pedir más' : sono ? 'Volver a vigilar' : 'Cambiar precio'}</button></div></li>`;
  };
  const viejo = (a) => h`<li><div><b>${a.texto}</b><span class="menor">${a.sub}, ${cuando(a.inicio)}</span></div><span class="${a.estado === 'avisado' ? 'si' : 'mudo'}">${a.estado === 'avisado' ? `Pagó ${cuota(a.pagaba)}` : `No llegó a ${cuota(a.cuota)}`}</span></li>`;

  // ── este celular ── una franja: nunca pesa más que los avisos
  const celular = () => {
    if (listo()) return h`<section class="celular suena" aria-label="Notificaciones"><span class="cam">${CAMPANA}</span><span><b>Este ${APARATO} suena</b><small>Cada 15 minutos comparamos lo último que leímos de Betano con lo que pediste.</small></span><button type="button" class="boton chico suave" data-prueba>Probar</button></section>`;
    const s = soporte(), x = s === 'ok' ? null : comoActivar(s);
    if (!x) return h`<section class="celular" aria-label="Notificaciones"><span class="cam">${CAMPANA}</span><span><b>Este ${APARATO} no suena</b><small>Verás tus avisos solo al entrar.</small></span><button type="button" class="boton chico" data-activa>Activar</button></section>`;
    return h`<details class="celular"><summary><span class="cam">${CAMPANA}</span><span><b>${x.titulo}</b><small>Verás tus avisos solo al entrar. Mira cómo arreglarlo.</small></span></summary><div><p>${x.por}</p><ol>${x.pasos.map((p) => h`<li>${p}</li>`)}</ol>${s === 'negado' ? h`<button type="button" class="boton chico" data-activa>Activar notificaciones</button>` : ''}</div></details>`;
  };
  const silencio = () => {
    if (!listo() || !prefs) return ''; const puesto = prefs.quietFrom != null && prefs.quietTo != null, op = (v) => HORAS.map(([k, t]) => h`<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`);
    return h`<section class="silencio"><button type="button" class="sw" role="switch" aria-checked="${puesto}" data-silencio><span><b>No sonar de noche</b><small>El aviso espera y suena después, si todavía lo pagan.</small></span><i></i></button>${puesto ? h`<div class="horas"><label class="campo">Desde<select data-desde>${op(prefs.quietFrom)}</select></label><label class="campo">Hasta<select data-hasta>${op(prefs.quietTo)}</select></label></div>` : ''}</section>`;
  };

  // ── cerca de pagar: jugadas de hoy a las que les falta poco (precio leído de verdad) ──
  const cercanas = () => {
    if (!cerca) return ''; if (cerca.falla) return h`<section class="seccion"><header><h2>Para vigilar</h2></header>${noCargo(cerca.falla)}</section>`; const ya = new Set(todos().flatMap((a) => [a.jugada, a.clave])), libre = (j) => Date.parse(j.inicio) > Date.now() && !ya.has(j.id) && !ya.has(claveDe(datosAviso(j))); // el que volvió del servidor no trae el id de la jugada
    const l = cerca.jugadas.filter(libre).map((j) => ({ j, m: mejorCasa(j.casas) })).filter(({ j, m }) => m && m.precio < j.desde).sort((a, b) => a.j.desde / a.m.precio - b.j.desde / b.m.precio);
    const mezcla = Object.keys(DEPORTE).map((d) => l.find((x) => x.j.deporte === d)).filter(Boolean), top = [...mezcla, ...l.filter((x) => !mezcla.includes(x))].slice(0, 4).sort((a, b) => a.j.desde / a.m.precio - b.j.desde / b.m.precio);
    const sin = top.length ? [] : cerca.jugadas.filter(libre).slice(0, 3);
    if (!top.length && !sin.length) return todos().length ? '' : h`<section class="seccion"><header><h2>Pon el primero</h2></header><div class="vacio"><p>Hoy y mañana no quedan partidos con números. Cuando haya, en cada jugada verás «Avísame cuando pague».</p><a class="boton suave" href="#hoy">Ver lo que viene</a></div></section>`;
    return h`<section class="seccion cerca"><header><h2>${top.length ? 'Les falta poco' : 'Para vigilar'}</h2></header><p class="nota">${top.length ? 'Betano las paga un poco por debajo de lo que pedimos.' : 'De estas todavía no hemos leído precio. Pide el tuyo y te avisamos si aparece.'}</p><ul>${(top.length ? top : sin.map((j) => ({ j }))).map(({ j, m }) => h`<li class="dep-${j.deporte}"><span class="dib" aria-hidden="true">${escudo(j.local, 34)}${escudo(j.visitante, 34)}</span><div><h3><a href="#partido-${j.partido}">${j.texto}</a></h3><p class="menor">${j.local.corto ?? j.local.nombre} vs ${j.visitante.corto ?? j.visitante.nombre}, ${cuando(j.inicio)}</p>${m ? h`<p class="cuanto">Betano paga <b class="num">${cuota(m.precio)}</b></p>` : ''}</div>${botonAviso(datosAviso(j), 'chico suave')}</li>`)}</ul></section>`;
  };

  const pinta = (solo = false) => { // solo: lo pide el reloj o un dato que llegó, no un toque de la persona
    if (!vivo) return; const t = Date.now(), l = todos(), hay = l.filter((a) => a.estado !== 'vencido' && Date.parse(a.inicio) > t), viejos = l.filter((a) => !hay.includes(a)).sort((a, b) => Date.parse(b.inicio) - Date.parse(a.inicio)), activos = hay.filter((a) => a.estado === 'activo');
    const lejos = (a) => { const p = precios.get(a.clave)?.paga; return a.estado === 'avisado' ? (p >= a.cuota ? -2 : -1) : p ? a.cuota / p : 9; }; hay.sort((a, b) => lejos(a) - lejos(b) || Date.parse(a.inicio) - Date.parse(b.inicio));
    const llegaron = hay.length - activos.length, primero = activos.length ? cuando(Math.min(...activos.map((a) => Date.parse(a.inicio)))) : null, sinPrecio = hay.some((a) => precios.has(a.clave) && !precios.get(a.clave)?.error && !precios.get(a.clave)?.paga);
    const celu = h`<div class="lado">${celular()}${silencio()}</div>`, antes = hay.length > 0 && !listo(); // que no suene importa antes de la lista; si ya suena o no hay avisos, son ajustes y van al final
    repinta(el, h`<div class="cuerpo"><header class="titular">${llegaron ? h`<h1><span class="num gordo">${llegaron}</span> ${llegaron === 1 ? 'llegó a tu precio' : 'llegaron a tu precio'}</h1><p>El precio cambia en segundos: mira el de tu casa antes de decidir.${activos.length ? ` Seguimos mirando ${activos.length === 1 ? 'otra jugada' : `otras\u00a0${activos.length}`}.` : ''}</p>`
      : activos.length ? h`<h1><span class="num gordo">${activos.length}</span> ${activos.length === 1 ? 'precio en la mira' : 'precios en la mira'}</h1><p>${activos.length === 1 ? `Vence cuando empieza el partido: ${primero}` : `Cada uno vence cuando empieza su partido. El primero, ${primero}`}</p>` : h`<h1>Tú pones el precio. Te avisamos cuando lo paguen.</h1><p>Escoge una jugada, di desde cuánto te sirve y sigue con lo tuyo.</p>`}</header>
      ${antes ? celu : ''}<div class="centro">${hay.length || quitados.size ? h`<h2 class="solo-lector">Lo que vigilas</h2><ul class="lista">${hay.map(ficha)}${[...quitados.values()].map((a) => h`<li class="quitado"><span>Quitaste «${a.texto}»</span><button type="button" class="boton chico suave" data-deshacer="${a.clave}">Deshacer</button></li>`)}</ul>` : ''}${sinPrecio ? h`<p class="nota">«Sin precio»: Betano no la tiene ahora, o no la hemos leído. La miramos otra vez${listo() ? '' : ' cuando entres'}.</p>` : ''}${cercanas()}
      ${viejos.length ? h`<details class="viejos"><summary>Ya pasaron (${viejos.length})</summary><ul>${viejos.slice(0, 30).map(viejo)}</ul><button type="button" class="boton chico linea" data-limpiar>Borrar estos</button></details>` : ''}
      ${hay.length ? h`<p class="nota">${llegaron ? '' : 'Los precios cambian en segundos: mira el de tu casa antes de decidir. '}¿Te ofrecen otro? <a href="#casas">Compáralo aquí</a>.</p>` : ''}</div>${antes ? '' : celu}</div>`, { solo });
  };
  const busca = (que, clave) => el.querySelector(`[data-${que}="${CSS.escape(clave)}"]`);
  const mira = async (fresco = false) => { // lo que paga cada uno, de a pocos
    const l = todos().filter((a) => a.estado !== 'vencido' && Date.parse(a.inicio) > Date.now());
    await Promise.all(l.slice(0, 40).map(async (a) => { precios.set(a.clave, await ahoraDe(a, { fresco: fresco || precios.get(a.clave)?.error }).catch(() => ({ error: true }))); })); pinta(true);
  };
  const traeCerca = () => datos('jugadas').then((r) => { cerca = r; }, (e) => { cerca = { falla: e }; }).then(() => pinta(true));
  const vistos = () => { const u = Math.max(Date.now(), ...todos().map((a) => Date.parse(a.avisado) || 0)); if (todos().some((a) => a.estado === 'avisado' && !(Date.parse(a.avisado) <= estado.get('avisosVistos')))) estado.set('avisosVistos', u); }; // la campana deja de contarlos
  const suelta = estado.al((k) => { if (k === 'avisos') { vistos(); pinta(true); if (todos().some((a) => a.estado === 'activo' && !precios.has(a.clave))) mira(); } });
  const guardaSilencio = async (de, a) => { const antes = prefs; prefs = { ...prefs, quietFrom: de, quietTo: a, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || prefs.tz }; pinta(); try { prefs = (await pide('POST', 'prefs', { notify: prefs })).prefs; } catch (e) { prefs = antes; brindis(e.message, { mal: true }); } pinta(); };
  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return; const a = todos().find((x) => x.clave === b.closest('[data-clave]')?.dataset.clave), d = b.dataset;
    if ('cambiar' in d && a) { const n = precios.get(a.clave); abreAviso({ ...a, vale: n?.vale ?? a.vale, desde: n?.desde ?? a.desde, casas: { betano: n?.paga ?? null } }); }
    else if ('quitar' in d && a) { quitados.set(a.clave, a); quitaAviso(a.clave); enfoca(busca('deshacer', a.clave)); }
    else if (d.deshacer) { const x = quitados.get(d.deshacer); quitados.delete(d.deshacer); ponAviso(x, x.cuota); enfoca(busca('clave', x.clave)?.querySelector('h3 a')); }
    else if ('limpiar' in d) { for (const x of todos().filter((y) => y.estado === 'vencido' || Date.parse(y.inicio) <= Date.now())) quitaAviso(x.clave); enfoca(el.querySelector('h1')); }
    else if ('mirar' in d) { for (const [k, p] of precios) if (p?.error) precios.delete(k); pinta(); mira(true); }
    else if ('reintenta' in d) mientras(b, 'Cargando…', traeCerca);
    else if ('activa' in d) mientras(b, 'Activando…', async () => { if (await activaAvisos()) { brindis(`Listo: este ${APARATO} ya suena`); prefs = (await sincroniza().catch(() => null))?.prefs ?? prefs; } pinta(); });
    else if ('prueba' in d) mientras(b, 'Mandando…', async () => { try { await prueba(); brindis('Te la mandamos. Debe sonar en unos segundos.'); } catch (e) { brindis(e.message, { mal: true }); } });
    else if ('silencio' in d) guardaSilencio(prefs.quietFrom != null ? null : 23, prefs.quietFrom != null ? null : 7);
  });
  el.addEventListener('change', (ev) => { if (ev.target.matches('[data-desde],[data-hasta]')) guardaSilencio(+el.querySelector('[data-desde]').value, +el.querySelector('[data-hasta]').value); });

  vistos(); pinta();
  traeCerca();
  (async () => { await mira(); const s = await sincroniza().catch(() => null); if (s) { prefs = s.prefs; pinta(true); } await revisa(); })();
  const reloj = setInterval(() => { if (!document.hidden) pinta(true); }, 60_000);
  return () => { vivo = false; clearInterval(reloj); suelta(); };
} };

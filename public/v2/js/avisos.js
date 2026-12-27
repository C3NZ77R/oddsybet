// «Avísame cuando pague»: una sola implementación para toda la app. Oye [data-aviso] (base.js: botonAviso), abre la hoja,
// guarda en este navegador y, si el celular recibe notificaciones, también en el servidor (lib/avisos.mjs), que mira los
// precios cada 15 minutos. Sin notificaciones el aviso vive solo aquí y se revisa al abrir la app: siempre se dice cuál es.
//   aviso = lo de datosAviso/datosAvisoProp + { clave: claveDe(a), cuota (tu mínimo), creado, estado: 'activo'|'avisado'|'vencido', servidor: bool, pagaba?, avisado? }
//   avisoDe(a) → el que ya pusiste para esa misma jugada · ponAviso(a, cuota) · quitaAviso(clave) · ahoraDe(a) → { vale, desde, paga, leida, movida? }
import { h, datos, hoja, brindis, cuota, cuando, hora, ordenCasas } from './base.js';
import { estado } from './estado.js';
import { enPausa } from './pausa.js';
import { APARATO, activa, dispositivo, listo, pide, soporte } from './dispositivo.js';

// La misma jugada es el mismo partido, mercado, selección y línea (y jugador): dos opciones de un mercado son dos avisos.
export const claveDe = (a) => [a.partido, a.mercado, a.jugador, a.stat, a.seleccion, a.linea].filter((v) => v != null && v !== '').join('|');
const todos = () => (Array.isArray(estado.get('avisos')) ? estado.get('avisos') : []);
export const avisoDe = (a) => todos().find((x) => x.clave === claveDe(a)) ?? null;
const guarda = (l) => estado.set('avisos', l);
const cambia = (clave, parte) => guarda(todos().map((a) => (a.clave === clave ? { ...a, ...parte } : a)));
const empezo = (a) => Date.parse(a.inicio) <= Date.now();
const igual = (a, b) => Math.round(a * 100) - Math.round(b * 100); // en centésimas: 1.9 y 1.90 son lo mismo

// ── la regla de cuota con marcas propias: «Tu mínimo», «Tu casa»… usa las clases de .regla (base.css) y no deja que las etiquetas se pisen ──
// marcas: hasta 2 abajo [texto, valor]; puntos: hasta 2 arriba [texto, valor, propio?]
export function reglaDe({ vale, desde, marcas, puntos = [] }) {
  const todas = [vale, desde, ...marcas.map((m) => m[1]), ...puntos.map((p) => p[1])], a = Math.min(...todas), b = Math.max(...todas), aire = Math.max((b - a) * 0.16, 0.03);
  const x = (v) => ((v - a + aire) / (b - a + 2 * aire)) * 100, ancho = (t) => Math.round(t.length * 7.6) + 4;
  // Cada fila de etiquetas se mide para 290 px: la que se montaría sobre la anterior baja (o sube) un renglón.
  const fila = (l, abajo) => { let fin = -99, dos = false; const html = [...l].sort((p, q) => p[1] - q[1]).map(([t, v]) => { const w = ancho(`${t} ${cuota(v)}`), ini = Math.max(0, Math.min(290 - w, x(v) * 2.9 - w / 2)), choca = ini < fin + 6; if (choca) dos = true; else fin = ini + w;
    return h`<span class="marca-v num" style="--x:clamp(0px,calc(${x(v).toFixed(2)}% - ${w / 2}px),calc(100% - ${w}px));--dx:0;${abajo ? (choca ? 'margin-top:19px' : '') : `top:${choca ? -12 : 7}px`}">${t} <b>${cuota(v)}</b></span>`; }); return { html, dos }; };
  const arriba = fila(puntos, false), abajo = fila(marcas, true);
  return h`<div class="regla" style="${arriba.dos ? 'margin-top:19px;' : ''}${abajo.dos ? 'margin-bottom:9px' : ''}" role="img" aria-label="${[['Vale', vale], ['Vale la pena desde', desde], ...marcas.filter((m) => !/^(Vale|Desde)$/.test(m[0])), ...puntos].map(([t, v]) => `${t} ${cuota(v)}`).join('. ')}"><div class="via"><i class="z-no" style="width:${x(vale)}%"></i><i class="z-justo" style="width:${Math.max(0, x(desde) - x(vale))}%"></i><i class="z-si"></i></div>
    ${puntos.map(([, v]) => h`<span class="casa-p real" style="--x:${x(v)}%"></span>`)}${arriba.html}${abajo.html}</div>`;
}

// ── lo que paga ahora ──
/** Precio, valor y hora de lectura de hoy para esa misma jugada y línea, y con qué dibujarla (equipos o jugador). movida: ahora la línea es otra. */
export async function ahoraDe(a, { fresco = false } = {}) {
  const liga = String(a.partido).split('-')[0], id = String(a.partido).slice(liga.length + 1), o = { fresco, vida: 5 * 60_000 };
  if (a.mercado === 'jugador') {
    const r = await datos('lineas', { liga, partido: a.partido, stat: a.stat }, o), l = r.lineas.find((x) => x.stat === a.stat && x.jugador === a.jugador); if (!l) return null;
    const lado = a.seleccion === 'Más' ? 'mas' : 'menos';
    if (l.linea !== a.linea) return { vale: a.vale, desde: a.desde, paga: null, movida: l.linea, jugador: l, deporte: l.deporte };
    return { jugador: l, deporte: l.deporte, ...(l.lado === lado ? { vale: l.vale, desde: l.desde } : { vale: a.vale, desde: a.desde }), paga: (lado === 'mas' ? l.betanoMas : l.betanoMenos) ?? (l.lado === lado ? l.casas?.betano : null) ?? null, leida: r.leida ?? null };
  }
  const g = await datos('partido', { liga, id }, o), suyo = (m) => m.key === a.mercado, de = { equipos: [g.local, g.visitante], deporte: g.deporte };
  const casa = (m, x) => x.nombre === a.seleccion && ((x.linea ?? m.linea ?? null) === (a.linea ?? null) || x.texto === a.texto);
  for (const m of (g.mercados ?? []).filter(suyo)) { const x = m.opciones.find((y) => casa(m, y)); if (x) return { ...de, vale: x.vale, desde: x.desde, paga: x.betano ?? null, leida: g.leida ?? null }; }
  return { ...de, vale: a.vale, desde: a.desde, paga: null, leida: null }; // el partido sigue, esa línea ya no
}

// ── servidor ──
const K = 'oddsy2.avisos-quitar'; // quitados sin internet: si no, el servidor los devolvería en la próxima vuelta
const porQuitar = { lee: () => { try { return JSON.parse(localStorage.getItem(K) || '[]'); } catch { return []; } }, pon: (l) => { try { if (l.length) localStorage.setItem(K, JSON.stringify(l)); else localStorage.removeItem(K); } catch { /* igual */ } } };
const manda = async (a) => { const { aviso } = await pide('POST', 'avisos', { ...a, casas: undefined }); cambia(a.clave, { servidor: true, motivo: null }); return aviso; };
let enCurso = null;
/** Pone de acuerdo este navegador con el servidor: estados, los que faltan de cada lado y los que se quitaron sin internet. */
export const sincroniza = () => (enCurso ??= (async () => {
  if (!listo()) return null;
  for (const c of porQuitar.lee()) { await pide('POST', 'avisos-quitar', { clave: c }); porQuitar.pon(porQuitar.lee().filter((x) => x !== c)); }
  const { avisos, prefs } = await pide('GET', 'avisos'), alla = new Map(avisos.map((a) => [a.clave, a]));
  guarda([...todos().map((a) => { const s = alla.get(a.clave); return s && igual(s.cuota, a.cuota) === 0 ? { ...a, servidor: true, estado: s.estado, pagaba: s.pagaba ?? a.pagaba ?? null, avisado: s.avisado ?? a.avisado ?? null } : { ...a, servidor: false }; }),
    ...avisos.filter((s) => s.estado === 'activo' && !todos().some((a) => a.clave === s.clave)).map((s) => ({ ...s, sub: `${s.local} vs ${s.visitante}`, creado: Date.parse(s.creado), servidor: true }))]);
  for (const a of todos()) if (!a.servidor && a.estado === 'activo' && !empezo(a)) await manda(a).catch((e) => { if (e.status !== 400) throw e; cambia(a.clave, { motivo: e.message }); }); // un 400 es de ese aviso (un mercado que no leemos), no de los demás
  return { prefs, precios: new Map(avisos.map((a) => [a.clave, { paga: a.paga, leida: a.leida }])) };
})().finally(() => { enCurso = null; }));

// En pausa el celular no puede sonar con jugadas: se quitan del servidor y al volver sincroniza() los pone otra vez.
async function calla() { for (const a of todos()) if (a.servidor) { cambia(a.clave, { servidor: false }); await pide('POST', 'avisos-quitar', { clave: a.clave }).catch(() => cambia(a.clave, { servidor: true })); } }

export const vigilado = (a) => Boolean(a.servidor) && listo(); // le va a sonar al celular
/** Los que nadie vigila: al abrir la app se mira si alguno ya paga lo que pidió. */
export async function revisa() {
  for (const a of todos()) if (a.estado === 'activo' && empezo(a)) cambia(a.clave, { estado: 'vencido' });
  const solos = todos().filter((a) => a.estado === 'activo' && !vigilado(a)), nuevos = [];
  for (const a of solos.slice(0, 12)) { const n = await ahoraDe(a).catch(() => null); if (n?.paga && igual(n.paga, a.cuota) >= 0) { cambia(a.clave, { estado: 'avisado', pagaba: n.paga, avisado: new Date().toISOString() }); nuevos.push({ ...a, pagaba: n.paga }); } }
  return nuevos;
}

/** Guarda el aviso aquí y, si se puede, en el servidor. → { donde: 'servidor' | 'aqui', motivo?, error? }; nunca falla: aquí siempre queda. */
export async function ponAviso(a, minimo) {
  const { clave: jugada, casas, ...resto } = a, clave = claveDe(a), nuevo = { ...resto, jugada: jugada === clave ? resto.jugada : jugada, clave, casas, cuota: minimo, creado: Date.now(), estado: 'activo', servidor: false, pagaba: null, avisado: null };
  porQuitar.pon(porQuitar.lee().filter((c) => c !== clave));
  guarda([nuevo, ...todos().filter((x) => x.clave !== clave)]);
  if (!listo()) return { donde: 'aqui' };
  try { await manda(nuevo); return { donde: 'servidor' }; } catch (e) { return { donde: 'aqui', motivo: e.red ? 'red' : 'servidor', error: e.message }; }
}
export async function quitaAviso(clave) {
  const a = todos().find((x) => x.clave === clave); guarda(todos().filter((x) => x.clave !== clave));
  if (!a?.servidor || !dispositivo()) return;
  porQuitar.pon([...new Set([...porQuitar.lee(), clave])]);
  await pide('POST', 'avisos-quitar', { clave }).then(() => porQuitar.pon(porQuitar.lee().filter((x) => x !== clave))).catch(() => {}); // queda para la próxima vuelta
}

// ── explicar cómo recibirlos ──
const PASOS = {
  instala: ['En iPhone falta un paso', 'Apple solo deja mandar notificaciones si Oddsy está en tu pantalla de inicio.', ['Abre Oddsy en Safari y toca el botón Compartir.', 'Elige «Agregar a inicio».', 'Entra desde el ícono nuevo y pon el aviso ahí: la app instalada empieza en limpio.']],
  negado: ['Las notificaciones están bloqueadas', 'Este celular no nos deja avisarte. Se cambia en un minuto:', ['En Android: toca el ícono al lado de la dirección, luego «Permisos» y activa «Notificaciones».', 'En iPhone: Ajustes, «Notificaciones», Oddsy, y permite los avisos.', 'Vuelve aquí y toca «Activar notificaciones».']],
  app: ['La app todavía no suena', 'Tus avisos quedan guardados y los revisamos cada vez que abras Oddsy. Para que te suenen con la app cerrada, por ahora se activan desde la web:', ['Abre oddsybet.vercel.app en Chrome.', 'Pon el aviso ahí y acepta las notificaciones.']],
  no: ['Este navegador no recibe notificaciones', 'Pasa en los navegadores que se abren dentro de otras apps, como Instagram o Facebook.', ['Abre Oddsy en Chrome si usas Android, o en Safari si usas iPhone.', 'Pon el aviso desde ahí.']],
};
export const comoActivar = (motivo) => { const [titulo, por, pasos] = PASOS[motivo] ?? ['No pudimos activar las notificaciones', 'Fue un problema nuestro o de la conexión, no de tu celular. Intenta de nuevo en un rato.', []]; return { titulo, por, pasos }; };
export function explica(motivo, { guardado = false } = {}) {
  const x = comoActivar(motivo);
  return hoja(guardado ? 'Tu aviso quedó guardado' : x.titulo, h`<div class="p-avisos-explica">${guardado ? h`<p><b>Todavía no te va a sonar.</b> Quedó en este navegador y lo verás en «Mis avisos» cuando entres.</p><h3>${x.titulo}</h3>` : ''}<p>${x.por}</p>${x.pasos.length ? h`<ol>${x.pasos.map((p) => h`<li>${p}</li>`)}</ol>` : ''}</div>
    <button type="button" class="boton ancho" data-cerrar>Entendido</button>${guardado ? h`<a class="boton suave ancho" href="#avisos" data-cerrar>Ver mis avisos</a>` : ''}`);
}
/** Pide el permiso y registra el celular. Llamar dentro del toque. → true, o abre la explicación y devuelve false. */
export async function activaAvisos({ guardado = false } = {}) {
  const s = soporte(); if (s !== 'ok') { explica(s, { guardado }); return false; }
  try { await activa(); await sincroniza().catch(() => {}); return true; } catch (e) {
    if (e.motivo === 'sin-permiso') { brindis(guardado ? 'Guardado aquí. Sin el permiso no te puede sonar.' : 'Sin el permiso no podemos avisarte'); return false; }
    explica(e.motivo, { guardado }); return false;
  }
}

// ── la hoja ──
const paso = (v) => (v < 3 ? 0.01 : v < 10 ? 0.05 : 0.25);
export function abreAviso(a) {
  const ya = avisoDe(a), s = soporte(), min = Math.max(1.01, a.vale ?? a.cuota ?? 1.01), desde = a.desde ?? min; let paga = ordenCasas(a.casas)[0]?.precio ?? null, leida = null, v = ya?.cuota ?? Math.max(desde, min);
  const max = Math.max(desde * 1.25, (paga ?? 0) + 0.2, v + 0.1), dentro = (x) => Math.min(max, Math.max(min, Math.round(x * 100) / 100));
  const d = hoja('Avísame cuando pague', h`<div class="p-avisos-hoja"><div><h3>${a.texto}</h3><p class="menor">${a.sub}${a.inicio ? h`, ${cuando(a.inicio)}` : ''}</p></div>
    <div class="tuyo"><button type="button" data-paso="-1" aria-label="Bajar el precio">−</button><output class="num" for="aviso-cuota" data-v></output><button type="button" data-paso="1" aria-label="Subir el precio">+</button></div>
    <label class="solo-lector" for="aviso-cuota">Avisarme desde este precio</label><input id="aviso-cuota" type="range" min="${min.toFixed(2)}" max="${max.toFixed(2)}" step="0.01"><div data-regla></div><p class="dice" data-dice aria-live="polite"></p>
    <button type="button" class="boton ancho" data-ok></button>${ya ? h`<button type="button" class="boton suave ancho" data-quitar>Quitar aviso</button>` : ''}
    <p class="nota" data-como>${listo() ? `Te suena en este ${APARATO}, aunque tengas Oddsy cerrada. Miramos el precio hasta que empiece el partido.` : s === 'ok' ? 'Te vamos a pedir permiso para mandarte la notificación. Miramos el precio hasta que empiece el partido.' : `${s === 'app' ? 'La app todavía no suena' : 'Este navegador no recibe notificaciones'}: lo guardamos aquí y te explicamos cómo recibirlas.`}</p></div>`);
  const $ = (q) => d.querySelector(q), r = $('input'), ok = $('[data-ok]');
  const pon = (x, mueve = true) => { v = dentro(x); if (mueve) r.value = v; r.setAttribute('aria-valuetext', cuota(v)); $('[data-v]').textContent = cuota(v); const llego = paga != null && igual(paga, v) >= 0;
    $('[data-regla]').innerHTML = a.vale ? reglaDe({ vale: a.vale, desde, marcas: [['Vale', a.vale], ['Tu mínimo', v]], puntos: paga ? [['Betano', paga]] : [] }) : '';
    $('[data-dice]').innerHTML = llego ? h`<b class="si">Betano ya paga ${cuota(paga)}.</b> No hace falta esperar; si quieres más, sube el precio.` : paga ? h`Betano paga <b>${cuota(paga)}</b>${leida ? ` (leído a las ${hora(leida)})` : ''}. Te avisamos cuando llegue a <b>${cuota(v)}</b>.` : h`Todavía no hemos leído el precio de Betano. Te avisamos cuando pague <b>${cuota(v)}</b> o más.`;
    if (!llego && v < desde - 0.004) $('[data-dice]').append(` Nosotros esperaríamos a ${cuota(desde)}, por si nos equivocamos.`);
    ok.disabled = llego; ok.textContent = ya ? 'Guardar cambio' : 'Activar aviso'; };
  r.addEventListener('input', () => pon(+r.value, false)); d.addEventListener('click', (e) => { const b = e.target.closest('[data-paso]'); if (b) pon(v + b.dataset.paso * paso(v)); }); pon(v);
  ahoraDe(a).then((n) => { if (n && d.isConnected) { paga = n.paga ?? paga; leida = n.leida; pon(v); } }).catch(() => {}); // con lo último que se leyó
  ok.addEventListener('click', async () => {
    ok.disabled = true; ok.textContent = 'Guardando…'; const minimo = v; let x;
    if (listo()) x = await ponAviso(a, minimo);
    else {
      ponAviso(a, minimo); // aquí queda pase lo que pase con el permiso
      if (soporte() !== 'ok') { d.close(); explica(soporte(), { guardado: true }); return; }
      const si = await activaAvisos({ guardado: true }); if (d.isConnected) d.close(); if (!si) return; // iPhone exige pedirlo dentro del toque
      const b = avisoDe(a); x = b?.servidor ? { donde: 'servidor' } : { error: b?.motivo };
    }
    d.close(); brindis(x.donde === 'servidor' ? `Listo: te suena cuando pague ${cuota(minimo)}` : x.motivo === 'red' || !x.error ? 'Guardado aquí. Lo mandamos cuando vuelva la conexión.' : `Guardado solo aquí. ${x.error}`);
  });
  $('[data-quitar]')?.addEventListener('click', () => { quitaAviso(claveDe(a)); d.close(); brindis('Aviso quitado'); });
  return d;
}

// Los botones «Avísame» de cualquier pantalla muestran si ya pusiste ese aviso.
function marca() {
  for (const b of document.querySelectorAll('button[data-aviso]')) {
    const t = b.querySelector('span'); if (!t) continue; let a; try { a = JSON.parse(b.dataset.aviso); } catch { continue; }
    const ya = avisoDe(a), puesto = ya?.estado === 'activo' ? `Aviso puesto desde ${cuota(ya.cuota)}` : null; b.dataset.antes ??= t.textContent;
    if (t.textContent !== (puesto ?? b.dataset.antes)) t.textContent = puesto ?? b.dataset.antes;
    if (puesto) b.setAttribute('aria-pressed', 'true'); else b.removeAttribute('aria-pressed');
  }
}
export function iniciaAvisos() {
  const buenos = todos().filter((a) => a?.partido && a.mercado && a.cuota > 1); if (buenos.length !== todos().length) guarda(buenos); // restos de versiones de prueba
  document.addEventListener('click', (ev) => { const b = ev.target.closest('[data-aviso]'); if (!b) return; ev.preventDefault(); abreAviso(JSON.parse(b.dataset.aviso)); });
  let cuadro = 0; const pronto = () => { cuadro ||= requestAnimationFrame(() => { cuadro = 0; marca(); }); };
  new MutationObserver(pronto).observe(document.body, { childList: true, subtree: true }); estado.al((k) => { if (k === 'avisos' || k === '*') pronto(); });
  const vuelta = async () => { if (!todos().length && !porQuitar.lee().length) return; if (enPausa()) { await calla(); return; } await sincroniza().catch(() => {}); const n = await revisa(); if (n.length) brindis(n.length === 1 ? `Ya paga ${cuota(n[0].pagaba)}: ${n[0].texto}` : `${n.length} jugadas ya pagan lo que pediste`); };
  setTimeout(vuelta, 1500); addEventListener('online', vuelta); // después de pintar la primera pantalla
  addEventListener('hashchange', () => { if (enPausa()) calla(); });
}

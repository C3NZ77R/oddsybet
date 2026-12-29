// Más: la cuenta arriba, las puertas a lo demás, la app a tu gusto, juego responsable y ayuda.
// #mas · #mas-pausa (baja a juego responsable) · #mas-contacto (el formulario para escribirnos, con cuenta o sin ella).
import { h, datos, num, hora, formato, cancha, hoja, brindis, repinta, enfoca, dijimosPaso, DEPORTE } from '../base.js';
import { manda } from '../sesion.js';
import { avatar } from '../avatares.js';
import { hastaPausa, pausar } from '../pausa.js';
import { alternaDeporte, ORDEN } from './bienvenida.js';

const I = {
  gema: 'M7 4h10l4.500 6L12 21 2.500 10ZM2.500 10h19M12 21 8 10l4-6 4 6Z', aviso: 'M6 9a6 6 0 0 1 12 0c0 6 2.500 7 2.500 7h-17S6 15 6 9M10 20a2.200 2.200 0 0 0 4 0',
  copa: 'M5 5h14v3a7 7 0 0 1-14 0ZM12 15v4M8 20h8', lupa: 'M11 4.500a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13ZM16 16l4.500 4.500', baja: 'M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14',
  antes: 'M4 5v5h5M4.600 10A8 8 0 1 1 4 13.500M12 8.500V13l3 2', carta: 'M3.500 6h17v12h-17ZM4 6.500l8 6.500 8-6.500', llave: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5ZM12 14.500v2.500', hoja: 'M6 3.500h8l4 4v13H6ZM14 3.500v4h4M9 12h6M9 16h6',
};
const icono = (k) => h`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[k]}"/></svg>`;
const FLECHA = h`<svg class="ir" viewBox="0 0 24 24" aria-hidden="true"><path d="m9.500 5 7 7-7 7"/></svg>`;
const fila = (href, ico, titulo, sub, dato = '') => h`<li><a href="${href}">${icono(ico)}<span><b>${titulo}</b><small>${sub}</small></span>${dato}${FLECHA}</a></li>`;
const son = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
const TEMAS = [['', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']];
/** «viernes 1 de enero a las 11:41 p. m.» (ya trae el punto final). */
export const hasta = (t) => `${formato({ weekday: 'long', day: 'numeric', month: 'long' }).format(t).replace(',', '')} a las ${hora(t)}`;

// ── la cuenta ──
// Mientras se sabe quién es, se guarda el sitio de lo que había la última vez: así lo de abajo no salta.
const yoHtml = (sesion, fallo = false, tenia = false) => { const y = sesion.yo;
  if (!sesion.sabida && (fallo || tenia)) return fallo ? h`<div class="tuyo sin"><h2>No pudimos revisar tu cuenta</h2><p>Mira tu internet. Lo demás de esta pantalla funciona igual.</p><button type="button" class="boton suave chico" data-otra>Reintentar</button></div>` : h`<div class="tuyo"><span style="width:56px;height:56px"></span><span class="quien"><b>&nbsp;</b><small class="mudo">Mirando tu cuenta…</small></span><span class="dos"><span><b>&nbsp;</b></span></span></div>`;
  if (!y) return h`<div class="tuyo sin"><h2>Tu racha, tus gemas y tu perfil</h2><p>Con una cuenta gratis se guardan y te siguen a cualquier celular.</p><div class="botones"><a class="boton chico" href="#entrar-crear">Crear cuenta</a><a class="boton suave chico" href="#entrar">Ya tengo cuenta</a></div></div>`;
  if (!y.completo) return h`<a class="tuyo" href="#entrar-datos">${avatar(y, 56)}<span class="quien"><b>Te falta un paso</b><small>Termina tu perfil para predecir y ganar gemas.</small></span>${FLECHA}</a>`;
  return h`<a class="tuyo" href="#cuenta">${avatar(y, 56)}<span class="quien"><b>${y.apodo || y.nombre || y.username}</b><small>@${y.username}</small></span>${FLECHA}<span class="dos num"><span><b>${num(y.racha?.actual ?? 0)}</b>${(y.racha?.actual ?? 0) === 1 ? 'acierto seguido' : 'aciertos seguidos'}</span><span><b>${y.gemas?.infinitas ? '∞' : num(y.gemas?.saldo ?? 0)}</b>gemas</span></span></a>`; };

// ── lo que dijimos y lo que pasó ──
const cuentas = (t) => h`${dijimosPaso(t.dicho, t.salio, { d: 1 })}<span class="t">En ${son(t.n, 'jugada cerrada', 'jugadas cerradas')}, cumplidas o no.</span>`;

function lista(el, { param, estado, sesion }) {
  const pausa = hastaPausa(), avisos = (estado.get('avisos') || []).filter((a) => a.estado === 'activo').length;
  el.innerHTML = h`<h1 class="solo-lector">Más</h1><div data-yo-m>${yoHtml(sesion, false, estado.get('conCuenta'))}</div>
    <nav class="puertas" aria-label="Más de Oddsy">
      <a class="p-reg" href="#registro"><h2>Aciertos y fallos</h2><div data-reg><span class="t">¿Cumplimos lo que decimos? Todas nuestras jugadas, se hayan cumplido o no.</span></div></a>
      <a href="#casas"><h2>¿Vale la pena?</h2><span class="t">Escribe la cuota que te ofrecen.</span><span class="medidor" aria-hidden="true"><i></i></span></a>
      <a href="#rachas"><h2>Rachas de equipos</h2><span class="t">Cuántas siguen y cuántas no.</span><span class="diez" aria-hidden="true">${Array.from({ length: 10 }, (_, k) => h`<i class="${k < 9 ? 'si' : ''}"></i>`)}</span></a>
      <a class="dep-tenis" href="#tenis">${cancha('tenis')}<h2>Duelo de tenistas</h2><span class="t">Quién manda en cada superficie.</span></a>
      <a class="dep-mesa" href="#mesa">${cancha('mesa')}<h2>Tenis de mesa</h2><span class="t">Jugadores, rachas y lo que sigue.</span></a>
      <a class="p-est" href="#estrella"><span class="aro" aria-hidden="true"></span><h2>Jugada estrella</h2><span class="t">Se abre con gemas.</span></a>
    </nav>
    <div class="dos-col"><div>
    <section class="seccion"><header><h2>Para ti</h2></header><ul class="filas">
      ${fila('#gemas', 'gema', 'Gemas', 'Gánalas con videos cortos')}
      ${fila('#ranking', 'copa', 'Tabla de la gente', 'Quién lleva la racha más larga')}
      ${fila('#avisos', 'aviso', 'Mis avisos', 'Tú pones el precio y te avisamos', avisos ? h`<b class="n num">${avisos}<span class="solo-lector"> activos</span></b>` : '')}
      ${fila('#preguntar', 'lupa', 'Preguntar', 'Busca un partido o una duda')}</ul></section>
    <section class="seccion"><header><h2>La app a tu gusto</h2></header>
      <div class="ajuste" role="group" aria-labelledby="mas-tema"><h3 id="mas-tema">Tema</h3><div class="segmento">${TEMAS.map(([id, n]) => h`<button type="button" data-tema="${id}">${n}</button>`)}</div></div>
      <div class="ajuste" role="group" aria-labelledby="mas-dep"><h3 id="mas-dep">Deportes que sigues</h3><div class="tres">${ORDEN.map((d) => h`<button type="button" class="dep-${d}" data-deporte="${d}">${DEPORTE[d]}</button>`)}</div></div>
      <ul class="filas"><li data-instalar hidden><button type="button">${icono('baja')}<span><b>Instalar Oddsy</b><small>Abre como una app y recibe los avisos</small></span>${FLECHA}</button></li>
      ${fila('/clasica.html', 'antes', 'Versión clásica', 'En vivo, tu boleto y lo que seguías')}</ul></section>
    <section class="seccion"><header><h2>Contacto y reglas</h2></header><ul class="filas">${fila('#mas-contacto', 'carta', 'Escríbenos', 'Una duda, un error o tus datos')}
      ${fila('/legal/privacidad.html', 'llave', 'Qué guardamos de ti', 'Para qué y cómo borrarlo')}
      ${fila('/legal/terminos.html', 'hoja', 'Términos', 'Las reglas, en palabras simples')}</ul></section>
    </div><div>
    <section class="seccion resp" id="mas-resp"><header><h2 tabindex="-1">Juego responsable</h2></header><div class="panel">
      ${pausa ? h`<p class="grande">Estás en pausa hasta el ${hasta(pausa)}</p><a class="boton suave" href="#pausa">Ver mi pausa</a>`
    : h`<p class="grande">¿Necesitas un descanso? Ponte una pausa y no verás jugadas hasta que termine.</p>${pausas}`}
      <h3>Si apostar dejó de ser un juego</h3>${ayudas}
      <a class="lleva" href="/legal/juego-responsable.html">Señales de alerta y consejos${FLECHA}</a></div></section>
    <section class="seccion"><header><h2>Preguntas</h2></header><div class="dudas">
      <details><summary>¿Qué significa que algo «vale» 2.00?</summary><p>Que sale 50 de cada 100 veces, según nuestra estimación: si siempre te pagaran 2.00, a la larga quedarías en ceros. Por debajo te pagan de menos. Por eso decimos que vale la pena desde un 5 % encima, por si nos equivocamos.</p></details>
      <details><summary>¿De dónde sale la probabilidad?</summary><p>De un modelo propio que aprende de partidos ya jugados y de los precios del mercado sin la ganancia de la casa. Es una estimación, y falla: en <a href="#registro">Aciertos y fallos</a> están todas las veces.</p></details>
      <details><summary>¿Qué casas leen?</summary><p>Hoy, solo Betano, y cada precio dice a qué hora lo leímos. Si juegas en otra, escribe su cuota en «¿Vale la pena?». Oddsy no recibe apuestas ni tiene trato con ninguna casa.</p></details>
      <details><summary>¿Las gemas valen plata?</summary><p>No. No se compran, no se cambian y no se pasan a otra persona. Solo abren la jugada estrella.</p></details>
      <details><summary>¿Cómo borro mi cuenta y mis datos?</summary><p>En Mi cuenta, al final: se borra al momento. Si no puedes entrar, escríbenos.</p></details></div></section></div></div>`;

  const q = (s) => el.querySelector(s), todos = (s) => el.querySelectorAll(s);
  const marca = () => { const t = estado.get('tema') || '', l = estado.get('deportes');
    for (const b of todos('[data-tema]')) b.setAttribute('aria-pressed', String(b.dataset.tema === t)); for (const b of todos('[data-deporte]')) b.setAttribute('aria-pressed', String(l.includes(b.dataset.deporte))); };
  marca();
  const instala = () => { q('[data-instalar]').hidden = instalada(); }; instala();
  const toca = (e) => { const b = e.target.closest('button'); if (!b) return;
    if ('tema' in b.dataset) { estado.set('tema', b.dataset.tema || null); self.oddsyTema?.(b.dataset.tema || null); marca(); }
    else if (b.dataset.deporte) { alternaDeporte(estado, b.dataset.deporte); marca(); }
    else if (b.dataset.pausa) confirmaPausa(+b.dataset.pausa);
    else if ('otra' in b.dataset) sesion.carga();
    else if (b.closest('[data-instalar]')) instalar(); };
  el.addEventListener('click', toca); addEventListener('oddsy:instala', instala);
  const sabe = () => { if (sesion.sabida && estado.get('conCuenta') !== sesion.entro) estado.set('conCuenta', sesion.entro); }, deja = sesion.al(() => { sabe(); repinta(q('[data-yo-m]'), yoHtml(sesion, true)); }); sabe(); if (!sesion.sabida) sesion.carga(); // si no se pudo saber quién es, lo dice en vez de dejar el hueco
  datos('resumen').then(({ total }) => { if (total?.n) q('[data-reg]').innerHTML = cuentas(total); }).catch(() => {}); // sin eso la puerta sirve igual
  if (param === 'pausa') setTimeout(() => { const s = q('#mas-resp'); s?.scrollIntoView({ block: 'start' }); s?.querySelector('h2').focus({ preventScroll: true }); }); // app.js sube al inicio al terminar de pintar
  return () => { deja(); removeEventListener('oddsy:instala', instala); };
}

// ── descanso y ayuda en Colombia (los usa también la pantalla de pausa) ──
export const pausas = h`<div class="tres pausas" role="group" aria-label="Cuánto dura la pausa">${[[1, 'día'], [7, 'días'], [30, 'días']].map(([n, u]) => h`<button type="button" data-pausa="${n}"><b class="num">${n}</b>${u}</button>`)}</div>`;
export const ayudas = h`<ul class="ayudas"><li><a class="boton oscuro" href="tel:192">Llamar al 192</a><span>Marca la <b>opción 4</b>. Orientación en salud mental del Ministerio de Salud, gratis.</span></li>
  <li><b>Tu EPS</b><span>Pide cita de psicología: el juego compulsivo se trata.</span></li><li><b>Jugadores Anónimos</b><span>Grupos de apoyo gratis en varias ciudades.</span></li></ul>`;
export function confirmaPausa(dias) {
  const fin = Math.max(hastaPausa(), Date.now() + dias * 864e5);
  const d = hoja(`Pausa de ${son(dias, 'día', 'días')}`, h`<p>Hasta el <b>${hasta(fin)}</b> no verás jugadas, cuotas ni partidos en este navegador. Tu cuenta sigue ahí.</p><p>Una vez empieza, no se puede quitar antes.</p><button type="button" class="boton ancho" data-empieza>Empezar la pausa</button><button type="button" class="boton suave ancho" data-cerrar>Ahora no</button>`);
  d.querySelector('[data-empieza]').addEventListener('click', () => { d.close(); if (!pausar(dias)) return brindis('Tu navegador no nos deja guardar la pausa', { mal: true }); if (location.hash === '#pausa') dispatchEvent(new Event('hashchange')); else location.hash = '#pausa'; });
}

// ── instalar ──
const ios = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = () => Boolean(self.oddsyApp) || navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
async function instalar() {
  const p = self.oddsyInstala;
  if (p) { self.oddsyInstala = null; p.prompt(); const { outcome } = await p.userChoice.catch(() => ({})); if (outcome === 'accepted') brindis('Listo: Oddsy queda en tu pantalla de inicio'); return; }
  hoja('Instalar Oddsy', ios() ? h`<ol class="p-mas-pasos"><li>Abre Oddsy en <b>Safari</b>.</li><li>Toca <b>Compartir</b>, el cuadro con la flecha hacia arriba.</li><li>Baja y elige <b>Agregar a inicio</b>.</li></ol><p class="nota">En iPhone los avisos solo llegan con la app instalada.</p>`
    : h`<ol class="p-mas-pasos"><li>Abre el menú del navegador, arriba a la derecha.</li><li>Elige <b>Instalar app</b> o <b>Agregar a pantalla de inicio</b>.</li></ol><p class="nota">Si no lo ves, abre Oddsy en Chrome o Edge.</p>`);
}

// ── #mas-contacto ──
function contacto(el, { sesion }) {
  el.innerHTML = h`<form class="escribe" novalidate><div class="titular"><h1>Escríbenos</h1><p>Una duda, algo que no funciona, una idea o un pedido sobre tus datos personales.</p></div>
    <label class="campo">Tu mensaje<textarea name="texto" rows="5" minlength="5" maxlength="2000" required></textarea></label>
    <label class="campo">Tu correo, si quieres respuesta<input name="correo" type="email" inputmode="email" autocomplete="email" maxlength="254"></label>
    <p class="falla" id="mas-e" role="alert"></p><button class="boton ancho">Enviar</button><p class="nota">No mandes contraseñas ni datos de tu banco. Guardamos el mensaje para poder contestarte.</p></form>`;
  const f = el.querySelector('form'), e = el.querySelector('.falla'), b = f.querySelector('.boton'), correo = f.elements.correo, texto = f.elements.texto;
  const pone = () => { if (sesion.yo?.correo && !correo.value) correo.value = sesion.yo.correo; }; pone(); const deja = sesion.al(pone);
  // Solo el campo que falló queda marcado y descrito por el error: el otro no hereda una falla que no es suya.
  const mal = (campo, t) => { e.textContent = t; for (const c of [texto, correo]) { if (c === campo) { c.setAttribute('aria-invalid', 'true'); c.setAttribute('aria-describedby', 'mas-e'); } else { c.removeAttribute('aria-invalid'); c.removeAttribute('aria-describedby'); } } campo?.focus(); };
  f.addEventListener('input', (ev) => { if (ev.target.hasAttribute('aria-invalid')) mal(null, ''); });
  f.addEventListener('submit', async (ev) => { ev.preventDefault(); const t = texto.value.trim(), c = correo.value.trim();
    if (t.length < 5) return mal(texto, 'Cuéntanos un poco más para poder ayudarte.');
    if (c && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c)) return mal(correo, 'Ese correo no parece completo. Revísalo o déjalo vacío.');
    mal(null, ''); b.disabled = true; b.textContent = 'Enviando…';
    try { await manda('contacto', { texto: t, ...(c && { correo: c }) });
      el.innerHTML = h`<div class="titular recibido"><h1 tabindex="-1">Recibido</h1><p>${c ? h`Te respondemos a <b>${c}</b>.` : 'Gracias. Como no dejaste correo, no podremos responderte, pero lo leemos.'}</p><p>Si es sobre tus datos personales, la respuesta llega en máximo 15 días hábiles.</p><p class="botones"><a class="boton" href="#hoy">Ir a Hoy</a><a class="boton suave" href="#mas">Volver a Más</a></p></div>`; enfoca(el.querySelector('h1'));
    } catch (x) { b.disabled = false; b.textContent = 'Enviar'; e.textContent = x.message; if ((document.activeElement ?? document.body) === document.body) b.focus({ preventScroll: true }); } }); // lo escrito sigue ahí
  return deja;
}

export default { titulo: (p) => (p === 'contacto' ? 'Escríbenos' : 'Más'), render: (el, ctx) => (ctx.param === 'contacto' ? contacto : lista)(el, ctx) };

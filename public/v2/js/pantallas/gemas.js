// Tus gemas: cuánto tienes, cuánto le falta a la gema para abrir la estrella, los videos de hoy y todo lo que entra y sale.
import { h, crudo, num, cuando, noCargo, repinta, enfoca, DEPORTE } from '../base.js';
import { trae, exige } from '../sesion.js';
import { gema, mas, carasDe, camino, dura, gemasTexto, empezo, tapada, cuentaA, siCambiaQuien, reintenta, CARAS } from '../gemas.js';

let antes = null; // el saldo que vio la última vez: al volver de un video, el número y las caras nuevas entran contando
const estrellaHoy = (E) => { const l = (E?.estrellas ?? []).filter((e) => tapada(e) && !empezo(e)); return { sabe: Boolean(E), hay: l.length, id: l.length === 1 ? l[0].id : null }; }; // sabe: si no cargó, no se dice «no queda ninguna»

const cabeza = (d, hoy, vio) => {
  const { saldo, infinitas, costoEstrella: costo } = d, c = camino(d), caras = infinitas ? CARAS : carasDe(saldo, costo), nuevas = vio == null ? caras : Math.max(0, caras - carasDe(vio, costo)), n = Math.floor(saldo / costo), alcanza = infinitas || !c.faltan;
  const frase = infinitas ? h`<b>Eres creador.</b> Abres todas las estrellas sin gastar gemas.`
    : alcanza ? hoy.hay ? h`<b>Te alcanza para ${n > 1 && hoy.hay > 1 ? `${Math.min(n, hoy.hay)} jugadas estrella` : 'la jugada estrella'} de hoy.</b> Abrir una cuesta ${gemasTexto(costo)}.` : h`<b>Ya tienes para ${hoy.sabe ? 'la próxima' : 'una'} jugada estrella.</b> Abrirla cuesta ${gemasTexto(costo)}.${hoy.sabe ? ' Hoy no queda ninguna por abrir.' : ''}`
    : h`<b>Te ${c.faltan === 1 ? 'falta' : 'faltan'} ${gemasTexto(c.faltan)}</b> para abrir ${hoy.hay ? 'la jugada estrella de hoy' : 'la próxima jugada estrella'}.${c.ver.length && !c.aciertos ? ` Con ${c.ver.length === 1 ? 'un video' : `${c.ver.length} videos`} llegas.` : ''}`;
  const abre = h`<a class="boton" href="#estrella${hoy.id ? `-${hoy.id}` : ''}">Abrir la estrella</a>`, video = c.sigue ? h`<a class="boton ${alcanza && hoy.hay ? 'suave' : ''}" href="#video-${c.sigue.id}">Ver un video ${mas(d.premios.video)}</a>` : '';
  return h`<section class="cabeza ${alcanza ? 'llena' : ''}">
    <button type="button" class="joya" data-joya aria-label="${infinitas ? 'Tu gema está completa' : `Tu gema: ${caras} de ${CARAS} partes`}">${gema({ caras, nuevas, t: 300, clase: 'grande' })}</button>
    <h1><span class="cifra num" style="--l:${infinitas ? 2 : num(saldo).length}" data-cifra>${infinitas ? '∞' : num(saldo)}</span><span>${alcanza ? infinitas || saldo !== 1 ? 'gemas' : 'gema' : `de ${gemasTexto(costo)}`}</span></h1>
    <p class="frase">${frase}</p>
    <p class="botones">${alcanza && hoy.hay ? h`${abre}${video}` : h`${video || h`<a class="boton" href="#predice">Predecir quién gana ${mas(d.premios.acierto)}</a>`}<a class="boton suave" href="#estrella">Ver la estrella</a>`}</p></section>`;
};
const tapa = (v, da) => h`<li><a class="tapa dep-${v.deporte} ${v.visto ? 'visto' : ''}" href="#video-${v.id}" aria-label="${v.titulo}. ${DEPORTE[v.deporte]}, ${dura(v.segundos)}. ${v.visto ? 'Ya lo viste hoy' : da ? `Da ${gemasTexto(da)}` : 'Hoy ya no suma gemas'}">
  <span class="t-foto"><b>${v.titulo}</b><img src="${v.portada}" width="720" height="1280" alt="" loading="lazy" decoding="async">${v.visto ? '' : h`<i class="play"><svg viewBox="0 0 24 24"><path d="M8 5.500v13l11-6.500Z"/></svg></i>`}</span>
  <span class="t-pie"><span>${DEPORTE[v.deporte]}, ${dura(v.segundos)}</span>${v.visto ? h`<span class="ya">Visto</span>` : da ? mas(da, 16) : ''}</span></a></li>`;
const videos = (d) => { const { hoy, premios } = d, quedan = Math.max(0, hoy.tope - hoy.videos), l = [...d.videos].sort((a, b) => a.visto - b.visto), faltan = l.some((v) => !v.visto);
  return h`<section class="seccion videos"><header><h2>Videos de hoy</h2><p class="cuenta" role="img" aria-label="${hoy.videos} de ${hoy.tope} videos con gemas"><span class="num">${hoy.videos} de ${hoy.tope}</span>${Array.from({ length: hoy.tope }, (_, i) => gema({ caras: i < hoy.videos ? CARAS : 0, t: 20 }))}</p></header>
    <p class="nota">${!l.length ? 'Hoy no hay videos. Vuelve mañana.' : quedan && faltan ? h`Cortos y al grano. Cada uno da ${gemasTexto(premios.video)} una vez al día, hasta ${hoy.tope} videos.` : `Listo por hoy: ya sumaste con ${hoy.videos === 1 ? 'un video' : `${hoy.videos} videos`}. Mañana vuelven a dar gemas.`}</p>
    <ul class="tapas">${l.map((v) => tapa(v, quedan ? premios.video : 0))}</ul></section>`; };
// Un anuncio de otra empresa a cambio de gemas: se abre en su propia página (/anuncio.html). Sin configurar no sale nada.
const anuncio = (a) => { if (!a) return ''; const quedan = Math.max(0, a.tope - a.vistos);
  return h`<section class="seccion anuncio"><h2>${quedan ? h`Ve un anuncio y gana ${gemasTexto(a.gemas)}` : 'Ya viste los anuncios de hoy'}</h2><p class="nota">${quedan ? `Es un video de otra empresa. ${quedan === 1 ? 'Te queda 1 hoy.' : `Te quedan ${quedan} hoy.`}` : 'Mañana vuelven a dar gemas.'}</p>${quedan ? h`<a class="boton" href="/anuncio.html">Ver el anuncio ${mas(a.gemas)}</a>` : ''}</section>`; };
// Racha: diez casillas; en la 3, la 5 y la 10 hay premio.
const racha = (yo, premios) => { const va = yo?.racha?.actual ?? 0, metas = Object.entries(premios.rachas).map(([k, n]) => [+k, n]).sort((a, b) => a[0] - b[0]), fin = metas.at(-1)[0], sigue = metas.find(([k]) => k > va);
  return h`<li class="de-racha"><h3>Encadenar aciertos</h3><p>${va ? h`Llevas <b>${va}</b> ${va === 1 ? 'acierto' : 'seguidos'}.` : 'Tu racha está en cero.'} ${sigue ? `${va ? `Te ${sigue[0] - va === 1 ? 'falta 1' : `faltan ${sigue[0] - va}`}` : `Acierta ${sigue[0]} seguidas`} para ganar ${gemasTexto(sigue[1])}.` : 'Ya pasaste por todos los premios.'}</p>
    <ol class="escalera" style="--n:${fin}" aria-hidden="true">${Array.from({ length: fin }, (_, i) => { const m = metas.find(([k]) => k === i + 1); return h`<li class="${i < va ? 'hecho' : ''} ${m ? 'meta' : ''}">${m ? h`<b class="num">+${m[1]}</b>` : ''}<i></i>${m ? h`<span class="num">${m[0]}</span>` : ''}</li>`; })}</ol></li>`; };
const OK = crudo('<svg class="ok" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 4 4 8-9"/></svg>');
const formas = (d, yo) => h`<section class="seccion"><header><h2>Más formas de ganar</h2></header><ul class="formas">
  <li class="${d.hoy.visita ? 'hecha' : ''}"><h3>Entrar cada día${d.hoy.visita ? OK : ''}</h3><p>${d.hoy.visita ? 'La de hoy ya la tienes. Mañana hay otra.' : 'Se suma sola al abrir la app.'}</p>${mas(d.premios.visita)}</li>
  <li><h3>Acertar quién gana</h3><p>Suma en cada partido que aciertes.</p>${mas(d.premios.acierto)}<a class="boton suave chico" href="#predice">Elegir partidos</a></li>
  ${racha(yo, d.premios)}</ul></section>`;
const dia = (iso) => { const s = cuando(iso); return `${s[0].toUpperCase()}${s.slice(1)}`; };
const movimiento = (m) => h`<li><span><b>${m.texto}</b><small>${dia(m.cuando)}</small></span><b class="num ${m.delta > 0 ? 'entra-g' : ''}">${m.delta > 0 ? '+' : '−'}${num(Math.abs(m.delta))}</b></li>`;
const movimientos = (l) => h`<section class="seccion"><header><h2>Lo que entró y salió</h2></header>${l.length ? h`<ul class="movs" data-movs>${l.slice(0, 6).map(movimiento)}</ul>${l.length > 6 ? h`<button type="button" class="boton suave" data-mas>Ver más</button>` : ''}` : h`<p class="nota">Todavía nada. Cada gema que ganes o uses queda anotada aquí.</p>`}</section>`;
const claro = h`<section class="claro"><h2>Las gemas no son plata</h2><p>No se compran, no se cambian por dinero ni por apuestas y no se pasan a otra persona. Solo abren la jugada estrella, que es un análisis nuestro y también puede fallar.</p></section>`;

const sinCuenta = (E) => h`<section class="cabeza afuera"><span class="joya">${gema({ caras: 3, nuevas: 3, t: 300, clase: 'grande' })}</span><h1>Junta gemas y abre la estrella</h1>
    <p class="frase">Mira videos cortos de fútbol, básquet y tenis, acierta quién gana y llena tu gema.${E?.costo ? ` Con ${gemasTexto(E.costo)} abres la jugada estrella del día.` : ''}</p><p class="botones"><button type="button" class="boton" data-entra>Crear mi cuenta gratis</button><a class="boton suave" href="#estrella">Ver la estrella</a></p></section>
  <section class="seccion"><header><h2>Cómo se juntan</h2></header><ul class="formas"><li><h3>Con videos</h3><p>Duran menos de un minuto y te enseñan algo que sirve.</p></li><li><h3>Entrando cada día</h3><p>Con solo abrir la app ya sumas.</p></li><li><h3>Acertando quién gana</h3><p>Y más si encadenas una racha.</p></li></ul></section>`;

export default {
  titulo: 'Tus gemas',
  async render(el, { sesion }) {
    let vivo = true, turno = 0;
    const pinta = async () => {
      const t = ++turno; await cambia.sepa(); if (!vivo || t !== turno) return;
      const [d, E] = await Promise.all([sesion.entro ? trae('gemas').catch((e) => (e.code === 'sesion' ? null : e.code === 'perfil' ? { perfil: true } : Promise.reject(e))) : null, trae('estrellas').catch(() => null)]); if (!vivo || t !== turno) return;

      if (!d) { if (!repinta(el, h`${sinCuenta(E)}${claro}`)) return; } // igual a lo que hay: los toques de abajo ya están puestos
      else if (d.perfil) repinta(el, h`<div class="vacio"><h1>Te falta un paso</h1><p>Termina de llenar tu perfil para juntar gemas.</p><a class="boton" href="#entrar-datos">Completar mi perfil</a></div>${claro}`);
      else {
        const vio = antes; if (!repinta(el, h`${cabeza(d, estrellaHoy(E), vio)}${anuncio(d.anuncio)}${videos(d)}<div class="par">${formas(d, sesion.yo)}${movimientos(d.movimientos)}</div>${claro}`)) return;
        if (!d.infinitas) { sesion.saldo(d.saldo); if (vio != null && vio < d.saldo) cuentaA(el.querySelector('[data-cifra]'), vio, d.saldo); antes = d.saldo; }
        el.querySelector('[data-mas]')?.addEventListener('click', (e) => { const u = el.querySelector('[data-movs]'); u.insertAdjacentHTML('beforeend', h`${d.movimientos.slice(6).map(movimiento)}`); e.currentTarget.remove(); enfoca(u.children[6]); });
        el.querySelector('[data-joya]').addEventListener('click', (e) => { const g = e.currentTarget.firstElementChild; g.classList.remove('nace', 'toca'); g.getBoundingClientRect(); g.classList.add('toca'); });
      }
      for (const i of el.querySelectorAll('.tapa img')) i.addEventListener('error', () => i.remove(), { once: true }); // sin portada queda el título
      el.querySelector('[data-entra]')?.addEventListener('click', () => exige('para juntar gemas'));
    };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-reintenta]'); if (b) reintenta(b, el, intenta); });
    const intenta = () => pinta().catch((e) => { if (vivo) repinta(el, h`<div class="titular"><h1>Tus gemas</h1></div>${noCargo(e)}`); });
    const cambia = siCambiaQuien(() => intenta()); // sin red al abrir no se sabe quién es: apenas se sabe, se pinta
    await intenta();
    return () => { vivo = false; cambia.deja(); };
  },
};

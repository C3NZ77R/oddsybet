// Mi cuenta: la ficha grande (imagen, apodo, racha y gemas) y todo lo que la persona puede cambiar, descargar o borrar.
// Sin entrar se ve una invitación. Los campos, los dibujos y el recorte de la foto son los mismos de entrar.js.
import { h, crudo, hoja, brindis, noCargo, cancha, num, diaISO, cuando, repinta, enfoca } from '../base.js';
import { sesion, auth, manda, trae, recuerdaVolver } from '../sesion.js';
import { avatar, dibujo } from '../avatares.js';
import { CORREO, mural, botonGoogle, camposQuien, vivoQuien, caras, pideFoto, campo, campoClave, deQuienEs, revisaClave, cuida, di, ocupado, larga } from './entrar.js';

const I = (d) => crudo(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`);
const VA = I('m9.5 5 7 7-7 7'), GEMA = I('M7 4h10l4.5 6L12 21 2.5 10ZM2.5 10h19M12 21 8 10l4-6 4 6Z'), CORONA = I('M4 17 3 7l5.5 4L12 5l3.5 6L21 7l-1 10ZM4 20.5h16');
const cuantos = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;

const invita = () => h`<section class="invita"><div class="tira">${mural(4, 9)}</div><div class="dice-i"><h1>Arma tu ficha</h1><p>Predice quién gana, junta gemas con videos cortos y abre la jugada estrella. Es gratis.</p>
  <div class="entradas">${botonGoogle}<a class="boton suave ancho" href="#entrar-crear">Crear cuenta con correo</a><a class="boton linea ancho" href="#entrar">Ya tengo cuenta</a></div></div></section>`;

const ficha = (y) => {
  const d = dibujo(y.avatar), r = y.racha ?? {}, actual = r.actual ?? 0, n = y.apodo || y.username || y.nombre || '';
  return h`<section class="ficha" style="--fondo:${d.fondo};--tinta:${d.tinta}">${cancha(d.deporte)}<div class="emblema ${y.foto ? 'con-foto' : ''}">${avatar(y, 320)}</div>
    ${y.creador ? h`<p class="creador">${CORONA}Creador</p>` : ''}<h1 style="--l:${Math.max(5, ...n.split(' ').map((p) => p.length))}">${n}</h1><p class="arroba">@${y.username}</p>
    <p class="racha"><b class="num">${num(actual)}</b><span>${actual === 1 ? 'acierto seguido' : 'aciertos seguidos'}<small>${r.mejor ? `Tu mejor racha: ${num(r.mejor)}` : 'Tu racha arranca con el primero'}</small></span></p>
    <div class="botones"><button type="button" class="boton" data-hoja="datos">Editar</button><button type="button" class="boton borde" data-hoja="imagen">Cambiar imagen</button></div></section>`;
};
const cuentas = (y) => {
  const { ganadas: g = 0, perdidas: p = 0, pendientes: q = 0 } = y.racha ?? {}, t = g + p;
  return h`<section class="panel cuentas" aria-label="Tus predicciones">${t ? h`<dl class="num"><div class="si"><dt>${g === 1 ? 'Acertada' : 'Acertadas'}</dt><dd>${num(g)}</dd></div><div class="no"><dt>${p === 1 ? 'Fallada' : 'Falladas'}</dt><dd>${num(p)}</dd></div><div><dt>Por jugarse</dt><dd>${num(q)}</dd></div></dl><div class="via" aria-hidden="true"><i style="flex:${g}"></i><i style="flex:${p}"></i></div>`
    : h`<p>${q ? `Tienes ${cuantos(q, 'predicción por jugarse', 'predicciones por jugarse')}. Cuando se jueguen, aquí ves cuántas acertaste.` : 'Todavía no has predicho ningún partido.'}</p>`}<div class="botones"><a class="boton suave chico" href="#predice">${t || q ? 'Ver mis predicciones' : 'Predecir quién gana'}</a><a class="boton suave chico" href="#ranking">Ver la tabla</a></div></section>
  <a class="gemas" href="#gemas">${GEMA}<b class="num">${y.gemas?.infinitas ? '∞' : num(y.gemas?.saldo ?? 0)}</b><span>${y.gemas?.infinitas ? 'Gemas sin límite: tienes todo abierto' : y.gemas?.saldo === 1 ? 'gema. Gana más con videos' : 'gemas. Gana más con videos'}</span>${VA}</a>`;
};
const interruptor = (n, si, titulo, texto) => h`<button type="button" class="fila" role="switch" aria-checked="${Boolean(si)}" data-si="${n}"><span><b>${titulo}</b><small>${texto}</small></span><i aria-hidden="true"></i></button>`;
const conClave = (y) => Boolean(y.metodos?.includes('email'));
const datosDe = (y) => h`<dl class="datos">${[['Nombre', y.nombre], ['Correo', y.correo], ['Naciste el', y.nacimiento ? larga(y.nacimiento) : null], ['Entras con', [y.metodos?.includes('google') && 'Google', conClave(y) && 'correo y clave'].filter(Boolean).join(' o ')], ['Llegaste el', y.desde ? larga(diaISO(y.desde)) : null]].filter(([, v]) => v).map(([k, v]) => h`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
// Solo el creador (el servidor lo vuelve a mirar): lo que la gente escribe en Contacto. Se pide al abrirlo.
const mensaje = (m) => h`<li><p>${m.texto}</p><small>${m.username ? `@${m.username} · ` : ''}${cuando(m.cuando)}</small>${m.contacto ? CORREO.test(m.contacto) ? h`<a href="mailto:${encodeURIComponent(m.contacto).replace('%40', '@')}">${m.contacto}</a>` : h`<span>${m.contacto}</span>` : ''}</li>`;
async function traeMensajes(caja, desde = '') {
  const pie = caja.querySelector('.mas-m'), ul = caja.querySelector('ul'), van = ul.children.length, toco = pie.contains(document.activeElement); pie.innerHTML = h`<p class="mudo">Cargando…</p>`;
  try {
    const { filas, sigue } = await trae(`mensajes${desde ? `?desde=${encodeURIComponent(desde)}` : ''}`); ul.insertAdjacentHTML('beforeend', h`${filas.map(mensaje)}`);
    pie.innerHTML = sigue ? h`<button type="button" class="boton suave ancho" data-desde="${sigue}">Ver más viejos</button>` : filas.length || desde ? '' : h`<p class="mudo">Nadie ha escrito todavía.</p>`;
  } catch (e) { pie.innerHTML = h`<p role="alert">${e.message}</p><button type="button" class="boton suave" data-desde="${desde}">Reintentar</button>`; }
  if (toco) enfoca(ul.children[van] ?? pie.querySelector('button') ?? caja.querySelector('summary')); // el botón que tocó ya no está: sigue en el primer mensaje nuevo
}
const ajustes = (y) => h`${y.creador ? h`<section class="seccion"><details class="lista mensajes"><summary class="fila"><b>Mensajes de la gente</b>${VA}</summary><div><ul></ul><div class="mas-m"></div></div></details></section>` : ''}
  <section class="seccion"><header><h2>Ajustes</h2></header><div class="lista">${interruptor('publico', y.publico, 'Salir en la Tabla de la gente', 'Se ven tu apodo, tu usuario y tu dibujo. Nunca tu nombre, tu correo ni tu foto.')}${interruptor('marketing', y.marketing, 'Novedades y promociones', 'Por correo, solo si quieres.')}
    ${conClave(y) ? h`<button type="button" class="fila" data-hoja="clave"><b>Cambiar la clave</b>${VA}</button>` : ''}</div></section>
  <section class="seccion"><header><h2>Tus datos</h2></header><div class="lista"><div data-datos>${datosDe(y)}</div><a class="fila" href="/api/auth/export" download="oddsy-mis-datos.json"><b>Descargar mis datos</b>${I('M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14')}</a></div></section>
  <section class="salida" aria-label="Salir o borrar la cuenta"><button type="button" class="boton suave ancho" data-sal>Cerrar sesión</button><button type="button" class="borra" data-hoja="borrar">Borrar mi cuenta</button></section>`;

// ── hojas ── cada una recibe a la persona y se encarga de guardar
const enHoja = (titulo, cuerpo) => { const d = hoja(titulo, h`<form class="p-entrar-caja" novalidate>${cuerpo}<p class="p-cuenta-aviso" role="alert" hidden></p></form>`), f = d.querySelector('form'), a = f.querySelector('.p-cuenta-aviso'); cuida(f, { correo: () => sesion.yo?.correo ?? '' }); return { d, f, avisa: (t = '') => { a.textContent = t; a.hidden = !t; } }; };
const alEnviar = ({ f, avisa }, texto, fn) => f.addEventListener('submit', (e) => { e.preventDefault(); avisa(); const c = f.querySelector('#c-clave'); if (c) c.type = 'password'; ocupado(f.querySelector('[type=submit]'), texto, async () => { try { await fn(); } catch (x) { if (x.code === 'sesion') { f.closest('dialog').close(); sesion.carga({ fresco: true }).catch(() => {}); brindis(x.message, { mal: true }); } else { const n = { username: 'usuario', password: 'clave' }[x.datos?.campo] ?? x.datos?.campo ?? (c && x.status === 400 ? 'clave' : null); if (f.querySelector(`[data-campo="${n}"]`)) di(f, n, x.message); else avisa(x.message); } } }); });
const HOJAS = {
  datos(y) {
    const x = enHoja('Tus datos', h`${camposQuien({ nombre: y.nombre, apodo: y.apodo, usuario: y.username })}<button type="submit" class="boton ancho">Guardar</button>`), quien = vivoQuien(x.f, { mio: y.username, tocado: { apodo: true, usuario: true } });
    alEnviar(x, 'Guardando…', async () => {
      const n = await quien.lee(); if (!n) return; const cambios = { ...(n.nombre !== y.nombre && { nombre: n.nombre }), ...(n.apodo !== y.apodo && { apodo: n.apodo }), ...(n.usuario !== y.username && { username: n.usuario }) };
      if (Object.keys(cambios).length) { sesion.pon((await manda('perfil', cambios)).perfil ?? cambios); brindis('Guardado'); } x.d.close();
    });
  },
  imagen() {
    const { d, f } = enHoja('Tu imagen', h`<div data-caras>${caras(sesion.yo)}</div><p class="nota">Tu foto solo la ves tú. En la Tabla de la gente sale el dibujo.</p>`), caja = f.querySelector('[data-caras]');
    caja.addEventListener('change', async (e) => { const a = e.target.value, antes = sesion.yo?.avatar; if (e.target.name !== 'avatar') return; sesion.pon({ avatar: a }); try { await manda('perfil', { avatar: a }); if (sesion.yo?.foto) brindis('Dibujo cambiado. Tu foto sigue puesta.'); } catch (x) { sesion.pon({ avatar: antes }); for (const i of caja.querySelectorAll('[name=avatar]')) i.checked = i.value === antes; brindis(x.message, { mal: true }); } });
    caja.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-foto]'), que = b?.dataset.foto; if (!b) return;
      if (que === 'quitar') { ocupado(b, 'Quitando…', async () => { try { await manda('foto-quitar'); sesion.pon({ foto: null }); caja.innerHTML = caras(sesion.yo); enfoca(caja.querySelector('[data-foto]')); brindis('Foto quitada'); } catch (x) { brindis(x.message, { mal: true }); } }); return; }
      const imagen = await pideFoto(que === 'tomar'); if (!imagen) return; // el recorte reemplaza esta hoja
      const antes = sesion.yo?.foto ?? null; sesion.pon({ foto: imagen }); brindis('Subiendo tu foto…');
      try { const r = await manda('foto', { imagen }); sesion.pon({ foto: r.perfil?.foto ?? imagen }); brindis('Foto lista'); } catch (x) { sesion.pon({ foto: antes }); brindis(x.message, { mal: true }); }
    });
    return d;
  },
  clave(y) {
    const x = enHoja('Cambia tu clave', h`${deQuienEs(y.correo)}${campoClave({ nueva: true, etiqueta: 'Clave nueva' })}<button type="submit" class="boton ancho">Guardar la clave</button><p class="nota">Al cambiarla se cierran tus sesiones en otros equipos.</p>`);
    alEnviar(x, 'Guardando…', async () => { const c = x.f.clave.value, r = revisaClave(c, y.correo); if (!r.ok) return void di(x.f, 'clave', c ? r.texto : 'Escribe una clave.'); await auth('password', { password: c }); x.d.close(); brindis('Clave cambiada'); });
  },
  borrar(y) {
    const pideClave = conClave(y), r = y.racha ?? {}, g = y.gemas ?? {}, pierde = [r.mejor > 0 && `tu mejor racha de ${num(r.mejor)}`, (r.ganadas || r.perdidas || r.pendientes) && 'tus predicciones', !g.infinitas && g.saldo > 0 && `tus ${cuantos(g.saldo, 'gema', 'gemas')}`, 'tu perfil'].filter(Boolean);
    const x = enHoja('Borrar mi cuenta', h`<p>Se ${pierde.length > 1 ? 'borran' : 'borra'} ${pierde.length > 1 ? `${pierde.slice(0, -1).join(', ')} y ${pierde.at(-1)}` : pierde[0]}. No se puede deshacer.</p><p class="nota">Si quieres una copia, <a href="/api/auth/export" download="oddsy-mis-datos.json">descarga tus datos</a> primero. Mis apuestas y tus avisos no son de la cuenta: siguen en este equipo.</p>
      ${pideClave ? h`${deQuienEs(y.correo)}${campoClave({ etiqueta: 'Escribe tu clave para confirmar' })}` : campo({ n: 'borro', etiqueta: 'Escribe ELIMINAR para confirmar', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 10 })}<button type="submit" class="boton ancho p-cuenta-borra">Borrar para siempre</button><button type="button" class="boton suave ancho" data-cerrar>Mejor no</button>`);
    alEnviar(x, 'Borrando…', async () => {
      if (pideClave ? !x.f.clave.value : x.f.borro.value.trim().toUpperCase() !== 'ELIMINAR') return void di(x.f, pideClave ? 'clave' : 'borro', pideClave ? 'Escribe tu clave.' : 'Escribe la palabra ELIMINAR.');
      await auth('delete', pideClave ? { password: x.f.clave.value } : { confirm: 'ELIMINAR' }); x.d.close(); await sesion.sal({ ya: true }); brindis('Tu cuenta quedó borrada'); // el servidor ya la cerró: no hay sesión que cerrar
    });
  },
};

export default {
  titulo: 'Mi cuenta',
  async render(el, { ir }) {
    // Con la sesión ya sabida se pinta de una y se pone al día por detrás. Sin ella se pregunta otra vez: la primera carga calla los fallos de red.
    let clave = null;
    const pinta = () => {
      if (!sesion.sabida) return; // sin saber quién es no se le ofrece «Crear cuenta»
      const y = sesion.yo; if (y && !y.completo) { ir('entrar-datos'); return; }
      const c = y ? `${y.correo} ${y.creador} ${y.metodos}` : ''; if (c !== clave) { const habia = el.childElementCount > 0; clave = c; el.innerHTML = y ? h`<div class="hoja-c"><div data-ficha></div><div data-ajustes>${ajustes(y)}</div></div>` : invita();
        if (habia) setTimeout(() => { if (el.isConnected && (document.activeElement ?? document.body) === document.body) enfoca(el.querySelector('h1')); }, 0); // salió, borró la cuenta o por fin cargó: el botón que tocó ya no existe
        const m = el.querySelector('.mensajes'); m?.addEventListener('toggle', () => { if (m.open && !m.querySelector('li')) traeMensajes(m); }); }
      if (!y) return; repinta(el.querySelector('[data-ficha]'), h`${ficha(y)}${cuentas(y)}`); repinta(el.querySelector('[data-datos]'), datosDe(y)); for (const s of el.querySelectorAll('[data-si]:not([aria-busy])')) s.setAttribute('aria-checked', Boolean(y[s.dataset.si]));
    };
    const abre = async () => {
      if (sesion.entro) { pinta(); sesion.carga({ fresco: true }).catch(() => {}); return; }
      try { await sesion.carga(); if (!sesion.entro) await sesion.carga({ fresco: true }); pinta(); } catch (e) { clave = null; repinta(el, h`<h1 class="solo-lector">Mi cuenta</h1>${noCargo(e)}`); }
    };
    el.addEventListener('click', async (e) => {
      const r = e.target.closest('[data-reintenta]'); if (r) { ocupado(r, 'Cargando…', abre); return; }
      if (e.target.closest('.entradas a')) recuerdaVolver('#cuenta');
      const d = e.target.closest('[data-desde]'); if (d) traeMensajes(el.querySelector('.mensajes'), d.dataset.desde);
      const a = e.target.closest('[data-hoja]'), s = e.target.closest('[data-si]'), b = e.target.closest('[data-sal]');
      if (a) HOJAS[a.dataset.hoja](sesion.yo);
      if (b) ocupado(b, 'Cerrando…', async () => { try { await sesion.sal(); brindis('Cerraste la sesión'); } catch { brindis('No pudimos cerrar la sesión. Revisa tu internet e intenta de nuevo.', { mal: true }); } }); // si no se pudo, la sesión sigue: decir otra cosa sería mentira
      if (s && !s.hasAttribute('aria-busy')) {
        const n = s.dataset.si, si = s.getAttribute('aria-checked') !== 'true'; s.setAttribute('aria-checked', si); s.setAttribute('aria-busy', 'true');
        try { if (n === 'marketing') await auth('marketing', { marketing: si }); else await manda('perfil', { publico: si }); sesion.pon({ [n]: si }); } catch (x) { s.setAttribute('aria-checked', !si); brindis(x.message, { mal: true }); }
        s.removeAttribute('aria-busy');
      }
    });
    await abre(); return sesion.al(pinta);
  },
};

// Tabla de rachas: quién lleva más aciertos seguidos en 7 días, en 30 y siempre. Solo sale quien quiere salir (cuenta pública).
import { h, noCargo, num } from '../base.js';
import { trae, exige } from '../sesion.js';
import { avatar } from '../avatares.js';

const PERIODOS = [['semana', '7 días'], ['mes', '30 días'], ['siempre', 'Siempre']], EN = { semana: ' en los últimos 7 días', mes: ' en los últimos 30 días', siempre: '' };
const cara = (x, t) => avatar({ avatar: x.avatar, apodo: x.apodo || x.username }, t); // el dibujo, nunca la foto
const seguidos = (n) => (n === 1 ? 'seguido' : 'seguidos');
const cuenta = (x) => h`<span class="num">${num(x.ganadas)} ${x.ganadas === 1 ? 'acierto' : 'aciertos'}</span> <span class="num">${num(x.perdidas)} ${x.perdidas === 1 ? 'fallo' : 'fallos'}</span>`;
const quien = (x) => h`<span class="quien"><b>${x.apodo || x.username}${x.yo ? h` <em>tú</em>` : ''}</b><small>@${x.username}</small></span>`;
// El primero tiene la pantalla; los demás, una fila cada uno.
const lider = (x) => h`<li class="lider ${x.yo ? 'yo' : ''}"><span class="corona">${cara(x, 92)}<b class="num" aria-label="Puesto 1">1</b></span>${quien(x)}<p class="racha"><span class="enorme num">${x.racha}</span><span>${seguidos(x.racha)}</span></p><small class="cuenta">${cuenta(x)}</small></li>`;
const fila = (x) => h`<li class="${x.yo ? 'yo' : ''}"><b class="puesto num"><span class="solo-lector">Puesto </span>${x.puesto}</b>${cara(x, 44)}${quien(x)}<span class="r num"><b>${x.racha}</b><small>${seguidos(x.racha)}</small></span><small class="cuenta">${cuenta(x)}</small></li>`;

export default {
  titulo: 'Tabla de rachas',
  async render(el, { param, sesion }) {
    let periodo = PERIODOS.some(([k]) => k === param) ? param : 'semana', turno = 0, vivo = true, ojo = null;
    await sesion.carga();
    el.innerHTML = h`<div class="titular"><h1>Las mejores rachas</h1><p>Quién lleva más aciertos seguidos prediciendo quién gana.</p></div>
      <div class="filtros" role="group" aria-label="Periodo">${PERIODOS.map(([k, t]) => h`<button type="button" class="filtro" data-periodo="${k}" aria-pressed="${String(k === periodo)}">${t}</button>`)}</div><div data-tabla aria-live="polite"></div>`;
    const caja = el.querySelector('[data-tabla]');
    const estreno = () => h`<section class="estreno"><ol aria-hidden="true"><li>2</li><li>1</li><li>3</li></ol><h2>El primer puesto está libre</h2><p>Todavía nadie tiene resultados${EN[periodo]}. Elige quién gana y, cuando terminen tus partidos, apareces aquí.</p><a class="boton oscuro" href="#predice">Elegir quién gana</a></section>`;
    // Tu puesto queda fijo abajo mientras tu fila no esté a la vista.
    const mio = (m, n) => {
      if (!sesion.lista) return h`<div class="mio"><p>¿Y tú? Entra y arma tu racha.</p><button type="button" class="boton chico" data-entra>Entrar</button></div>`;
      if (sesion.yo.publico === false) return h`<div class="mio"><p>No sales en la tabla: así lo elegiste.</p><a class="boton suave chico" href="#cuenta">Cambiar</a></div>`;
      return m ? h`<div class="mio con" data-mio><b class="puesto num"><span class="solo-lector">Tu puesto: </span>${m.puesto ?? (n >= 100 ? '+100' : '–')}</b>${cara({ ...sesion.yo, ...m }, 40)}<span class="quien"><b>Tú</b><small>${cuenta(m)}</small></span><span class="r num"><b>${m.racha}</b><small>${seguidos(m.racha)}</small></span></div>`
        : h`<div class="mio"><p>Aún no tienes resultados${EN[periodo]}.</p><a class="boton chico" href="#predice">Predecir</a></div>`;
    };
    async function pinta() {
      const t = ++turno; ojo?.disconnect(); caja.innerHTML = h`<p class="vacio mudo">Cargando la tabla…</p>`;
      let d; try { d = await trae(`ranking?periodo=${periodo}`); } catch (e) { if (vivo && t === turno) caja.innerHTML = h`${noCargo(e)}`; return; }
      if (!vivo || t !== turno) return;
      if (!d.filas.length) { caja.innerHTML = estreno(); return; }
      const yo = d.filas.find((x) => x.yo) ?? null, [uno, ...resto] = d.filas;
      caja.innerHTML = h`<ol class="tabla">${lider(uno)}${resto.map(fila)}</ol>${resto.length < 2 ? h`<p class="nota corta">Hay lugar de sobra: con unos pocos aciertos ya estás arriba.</p>` : ''}<p class="nota">Manda la racha de ahora; si hay empate, gana quien tenga más aciertos. Solo se ven el dibujo y el apodo, y puedes no salir: se cambia en tu cuenta.</p>${mio(d.mio ?? yo, d.filas.length)}`;
      const f = caja.querySelector('.tabla .yo'), m = caja.querySelector('[data-mio]');
      if (f && m) { ojo = new IntersectionObserver(([x]) => { m.hidden = x.isIntersecting; }, { rootMargin: '-60px 0px -80px' }); ojo.observe(f); }
    }
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.periodo) { periodo = b.dataset.periodo; el.querySelectorAll('[data-periodo]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); history.replaceState(null, '', `#ranking-${periodo}`); pinta(); }
      else if ('reintenta' in b.dataset) pinta(); else if ('entra' in b.dataset) exige('para salir en la tabla');
    });
    let id = sesion.yo?.username; const deja = sesion.al((yo) => { if (yo?.username !== id) { id = yo?.username; pinta(); } });
    pinta();
    return () => { vivo = false; ojo?.disconnect(); deja(); };
  },
};

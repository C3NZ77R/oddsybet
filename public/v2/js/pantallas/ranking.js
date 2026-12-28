// Tabla de la gente: quién lleva más aciertos seguidos en 7 días, en 30 y siempre. Solo sale quien quiere salir (cuenta pública).
import { h, crudo, noCargo, num, repinta, anuncia } from '../base.js';
import { trae, exige } from '../sesion.js';
import { avatar } from '../avatares.js';
import { siCambiaQuien, reintenta } from '../gemas.js';

const PERIODOS = [['semana', '7 días'], ['mes', '30 días'], ['siempre', 'Siempre']], EN = { semana: ' en los últimos 7 días', mes: ' en los últimos 30 días', siempre: '' };
const cara = (x, t) => avatar({ avatar: x.avatar, apodo: x.apodo || x.username }, t); // el dibujo, nunca la foto
const seguidos = (n) => (n === 1 ? 'seguido' : 'seguidos');
const cuenta = (x) => h`<span class="num">${num(x.ganadas)} ${x.ganadas === 1 ? 'acierto' : 'aciertos'}</span> <span class="num">${num(x.perdidas)} ${x.perdidas === 1 ? 'fallo' : 'fallos'}</span>`;
// Un apodo largo y pegado («ElProfeDeLaRachaLarga») se parte entre palabras, no a mitad de una.
const apodo = (x) => (x.apodo || x.username).split(/(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=[_.-])/u).map((p, i) => h`${i ? crudo('<wbr>') : ''}${p}`);
const quien = (x, mas = '') => h`<span class="quien"><b>${apodo(x)}${x.yo ? h` <em>tú</em>` : ''}</b>${mas}</span>`;
const renglon = (x) => h`<small class="cuenta">${cuenta(x)}</small>`;
// El primero tiene la pantalla; los demás, una fila cada uno.
const lider = (x) => h`<li class="lider ${x.yo ? 'yo' : ''}"><span class="corona">${cara(x, 76)}<b class="num"><span class="solo-lector">Puesto </span>1</b></span>${quien(x)}<p class="racha"><span class="enorme num">${x.racha}</span><span class="dice">${x.racha === 1 ? 'acierto seguido' : 'aciertos seguidos'}${renglon(x)}</span></p></li>`;
const fila = (x) => h`<li class="${x.yo ? 'yo' : ''}"><b class="puesto num"><span class="solo-lector">Puesto </span>${x.puesto}</b>${cara(x, 44)}${quien(x, renglon(x))}<span class="r num"><b>${x.racha}</b><small>${seguidos(x.racha)}</small></span></li>`;

export default {
  titulo: 'Tabla de la gente',
  async render(el, { param, sesion }) {
    let periodo = PERIODOS.some(([k]) => k === param) ? param : 'semana', turno = 0, vivo = true, ojo = null;
    el.innerHTML = h`<div class="titular"><h1>Tabla de la gente</h1><p>Quién lleva la racha más larga ahora: aciertos seguidos prediciendo quién gana.</p></div>
      <div class="segmento" role="group" aria-label="Periodo">${PERIODOS.map(([k, t]) => h`<button type="button" data-periodo="${k}" aria-pressed="${String(k === periodo)}">${t}</button>`)}</div><div data-tabla></div>`;
    const caja = el.querySelector('[data-tabla]');
    const estreno = () => h`<section class="estreno"><ol aria-hidden="true"><li>2</li><li>1</li><li>3</li></ol><h2>El primer puesto está libre</h2><p>Todavía nadie tiene resultados${EN[periodo]}. Elige quién gana y, cuando terminen tus partidos, apareces aquí.</p><a class="boton" href="#predice">Elegir quién gana</a></section>`;
    // Tu puesto queda en su propia barra, pegada abajo, mientras tu fila no esté a la vista: las demás pasan por detrás sin asomarse.
    const mio = (m, n) => {
      if (!sesion.sabida) return ''; // no se sabe quién es: ni «entra» ni un puesto
      if (!sesion.lista) return h`<div class="mio"><div><p>¿Y tú? Entra y arma tu racha.</p><button type="button" class="boton chico" data-entra>Entrar</button></div></div>`;
      if (sesion.yo.publico === false) return h`<div class="mio"><div><p>No sales en la tabla: así lo elegiste.</p><a class="boton suave chico" href="#cuenta">Cambiar</a></div></div>`;
      return m ? h`<div class="mio con" data-mio><div><b class="puesto num"><span class="solo-lector">Tu puesto: </span>${m.puesto ?? (n >= 100 ? '+100' : '–')}</b>${cara({ ...sesion.yo, ...m }, 40)}<span class="quien"><b>Tú</b>${renglon(m)}</span><span class="r num"><b>${m.racha}</b><small>${seguidos(m.racha)}</small></span></div></div>`
        : h`<div class="mio"><div><p>Aún no tienes resultados${EN[periodo]}.</p><a class="boton chico" href="#predice">Predecir</a></div></div>`;
    };
    // La tabla de antes se queda hasta que llega la nueva: así no salta la página ni se pierde el foco. Lo que cambió se dice en una frase, no leyendo cien filas.
    async function pinta() {
      const t = ++turno; caja.setAttribute('aria-busy', 'true'); if (!caja.childElementCount) caja.innerHTML = h`<p class="vacio mudo">Cargando la tabla…</p>`;
      await cambia.sepa().catch(() => {}); if (!vivo || t !== turno) return; // la tabla es pública: sin saber quién es también se ve
      let d; try { d = await trae(`ranking?periodo=${periodo}`); } catch (e) { if (vivo && t === turno) { ojo?.disconnect(); caja.removeAttribute('aria-busy'); repinta(caja, noCargo(e)); anuncia(`No pudimos cargar la tabla. ${e.message}`); } return; }
      if (!vivo || t !== turno) return;
      ojo?.disconnect(); caja.removeAttribute('aria-busy');
      if (!d.filas.length) { repinta(caja, estreno()); anuncia('El primer puesto está libre.'); return; }
      const yo = d.filas.find((x) => x.yo) ?? null, [uno, ...resto] = d.filas;
      repinta(caja, h`<ol class="tabla">${lider(uno)}${resto.map(fila)}</ol>${resto.length < 2 ? h`<p class="nota corta">Hay lugar de sobra: con unos pocos aciertos ya estás arriba.</p>` : ''}<p class="nota">Manda la racha de ahora; si hay empate, gana quien tenga más aciertos. Se ven el dibujo y el apodo, nunca tu nombre ni tu foto. Si no quieres salir, se cambia en tu cuenta.</p>${mio(d.mio ?? yo, d.filas.length)}`); anuncia(`${PERIODOS.find(([k]) => k === periodo)[1]}: va de primero ${uno.yo ? 'tu cuenta' : uno.apodo || uno.username}, con ${num(uno.racha)} ${uno.racha === 1 ? 'acierto seguido' : 'aciertos seguidos'}.`);
      const f = caja.querySelector('.tabla .yo'), m = caja.querySelector('[data-mio]');
      if (f && m) { ojo = new IntersectionObserver(([x]) => { m.inert = x.isIntersecting; }, { rootMargin: '-60px 0px -150px' }); ojo.observe(f); }
    }
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.periodo) { periodo = b.dataset.periodo; el.querySelectorAll('[data-periodo]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); history.replaceState(null, '', `#ranking-${periodo}`); pinta(); }
      else if ('reintenta' in b.dataset) reintenta(b, el, pinta); else if ('entra' in b.dataset) exige('para salir en la tabla');
    });
    const cambia = siCambiaQuien(() => pinta()); pinta();
    return () => { vivo = false; ojo?.disconnect(); cambia.deja(); };
  },
};

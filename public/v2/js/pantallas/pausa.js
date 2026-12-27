// En pausa: lo que app.js muestra en lugar de cualquier pantalla con jugadas mientras dura el descanso que la persona pidió.
import { h, num } from '../base.js';
import { hastaPausa } from '../pausa.js';
import { ayudas, confirmaPausa, hasta } from './mas.js';

export default {
  titulo: 'En pausa',
  render(el, { ir }) {
    const t = hastaPausa();
    if (!t) { el.innerHTML = h`<div class="titular"><h1>No estás en pausa</h1><p>Si necesitas un descanso, ponte una de 1, 7 o 30 días.</p><p class="botones"><a class="boton" href="#hoy">Ir a Hoy</a><a class="boton suave" href="#mas-pausa">Ponerme una pausa</a></p></div>`; return null; }
    const horas = Math.ceil((t - Date.now()) / 36e5), dias = horas > 36, n = dias ? Math.ceil(horas / 24) : horas;
    el.innerHTML = h`<section class="descanso"><h1>Estás descansando de las jugadas</h1><p class="faltan num"><b>${num(n)}</b><span>${dias ? 'días' : n === 1 ? 'hora' : 'horas'}<br>por delante</span></p><p>Tú lo pediste. Termina el ${hasta(t)}</p></section>
      <section class="seccion"><header><h2>Si te está costando</h2></header>${ayudas}</section>
      <section class="seccion"><header><h2>¿Más tiempo?</h2></header><div class="botones">${[7, 30].map((d) => h`<button type="button" class="boton suave" data-pausa="${d}">Que sean ${d} días desde hoy</button>`)}</div><p class="nota">La pausa se puede alargar, pero no quitar antes. En las casas donde tengas cuenta también puedes pedir la autoexclusión.</p></section>
      <p class="botones"><a class="boton linea" href="#cuenta">Mi cuenta</a><a class="boton linea" href="#mas-contacto">Escríbenos</a></p>`;
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-pausa]'); if (b) confirmaPausa(+b.dataset.pausa); });
    for (const b of el.querySelectorAll('[data-pausa]')) if (Date.now() + b.dataset.pausa * 864e5 <= t) b.hidden = true; // la que tiene ya es más larga
    const mira = () => { if (document.visibilityState === 'visible' && !hastaPausa()) ir('#hoy'); };
    document.addEventListener('visibilitychange', mira); return () => document.removeEventListener('visibilitychange', mira);
  },
};

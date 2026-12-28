// En pausa: lo que app.js muestra en lugar de cualquier pantalla con jugadas mientras dura el descanso que la persona pidió.
import { h, num } from '../base.js';
import { hastaPausa } from '../pausa.js';
import { ayudas, confirmaPausa, hasta, pausas } from './mas.js';

export default {
  titulo: 'En pausa',
  render(el, { ir }) {
    const t = hastaPausa(), pide = (e) => { const b = e.target.closest('[data-pausa]'); if (b) confirmaPausa(+b.dataset.pausa); };
    if (!t) {
      el.innerHTML = h`<div class="dos-p"><section class="descanso"><h1>No estás en pausa</h1><p>Si necesitas un descanso, ponte una. No verás jugadas hasta que termine.</p>${pausas}<a class="boton linea" href="#hoy">Ir a Hoy</a></section>
      <section class="seccion"><header><h2>Si te está costando</h2></header>${ayudas}</section></div>`;
      el.addEventListener('click', pide); return null;
    }
    const horas = Math.ceil((t - Date.now()) / 36e5), dias = horas > 36, n = dias ? Math.ceil(horas / 24) : horas;
    el.innerHTML = h`<div class="dos-p"><section class="descanso"><h1>Estás descansando de las jugadas</h1><p class="faltan num"><b>${num(n)}</b><span>${dias ? 'días' : n === 1 ? 'hora' : 'horas'}<br>por delante</span></p><p>Lo decidiste tú, y está bien. Termina el ${hasta(t)}</p></section>
      <div><section class="seccion"><header><h2>Si te está costando</h2></header>${ayudas}</section>
      <section class="seccion"><header><h2>¿Más tiempo?</h2></header><div class="botones">${[7, 30].map((d) => h`<button type="button" class="boton suave" data-pausa="${d}">${d} días desde hoy</button>`)}</div><p class="nota">La pausa se puede alargar, pero no quitar antes. En las casas donde tengas cuenta también puedes pedir la autoexclusión.</p></section>
      <p class="botones otros"><a class="boton linea" href="#cuenta">Mi cuenta</a><a class="boton linea" href="#mas-contacto">Escríbenos</a></p></div></div>`;
    el.addEventListener('click', pide);
    for (const b of el.querySelectorAll('[data-pausa]')) if (Date.now() + b.dataset.pausa * 864e5 <= t) b.hidden = true; // la que tiene ya es más larga
    const mira = () => { if (document.visibilityState === 'visible' && !hastaPausa()) ir('#hoy'); };
    // Al vencer se va sola. Un temporizador no aguanta más de 24 días y la pausa puede ser de 30: se vuelve a poner.
    let reloj; const pon = () => { reloj = setTimeout(() => { if (hastaPausa()) pon(); else mira(); }, Math.min(Math.max(hastaPausa() - Date.now(), 0) + 500, 2 ** 31 - 1)); }; pon();
    document.addEventListener('visibilitychange', mira); return () => { clearTimeout(reloj); document.removeEventListener('visibilitychange', mira); };
  },
};

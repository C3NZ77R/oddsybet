// Bienvenida: una sola pantalla. El título dice qué es Oddsy (Google siempre entra por aquí), los deportes son la
// pantalla (se tocan para seguirlos o no) y el botón confirma la edad. Después sigue a donde iba: entrada.js guarda ese destino antes de que app.js mande aquí.
import { h, cancha, brindis, enfoca, DEPORTE } from '../base.js';
import { diceMayor } from '../pausa.js';

const LIGAS = { futbol: 'Liga BetPlay, Libertadores, Champions y las grandes de Europa', basket: 'NBA, WNBA, Euroliga y EuroCup', tenis: 'ATP, WTA y Challenger', mesa: 'La Czech Liga Pro, de República Checa' };
/** Prende o apaga un deporte; siempre queda uno. La usa también «Más». */
export function alternaDeporte(estado, d) {
  const s = new Set(estado.get('deportes'));
  if (s.has(d) && s.size === 1) { brindis('Deja al menos un deporte'); return false; }
  if (s.has(d)) s.delete(d); else s.add(d);
  estado.set('deportes', Object.keys(DEPORTE).filter((x) => s.has(x)).sort((a, b) => ORDEN.indexOf(a) - ORDEN.indexOf(b))); return true;
}
export const ORDEN = ['futbol', 'basket', 'tenis', 'mesa'];
const CHULO = h`<i class="chulo" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.500 4.500 4.500L19 7.500"/></svg></i>`;

export default {
  titulo: 'Bienvenida',
  render(el, { estado }) {
    const ya = estado.get('mayor'), destino = () => { const d = self.oddsyDestino; return d && !/^#(entrar|bienvenida|pausa)/.test(d) ? d : ya ? '#mas' : '#hoy'; };
    const pregunta = () => {
      el.innerHTML = h`<div class="escena">
        <div class="cima"><span class="marca"><span class="aro" aria-hidden="true"></span><span>oddsy <b>bet</b></span></span></div>
        <div class="dice"><h1>Predicciones de fútbol, básquet y tenis</h1><p>Cuánto vale cada jugada, cuánto pagan por ella y cuándo es mejor dejarla pasar. Gratis.</p><h2 id="b-dep">¿Qué deportes sigues?</h2></div>
        <div class="canchas" role="group" aria-labelledby="b-dep">${ORDEN.map((d) => h`<button type="button" class="dep-${d}" data-deporte="${d}">${cancha(d)}<b>${DEPORTE[d]}</b><span>${LIGAS[d]}</span>${CHULO}</button>`)}</div>
        <div class="firma">${ya ? h`<button type="button" class="boton ancho" data-sigue>Listo</button>` : h`<p>Oddsy habla de apuestas: es solo para mayores de edad. Apostar puede causar adicción.</p>
          <button type="button" class="boton ancho" data-sigue>Tengo 18 años o más, entrar</button><button type="button" class="menor-de" data-menor>Soy menor de 18</button>
          <p class="nota">Al entrar aceptas los <a href="/legal/terminos.html">Términos</a> y la <a href="/legal/privacidad.html">Privacidad</a>.</p>`}</div></div>`;
      const marca = () => { const l = estado.get('deportes'); for (const b of el.querySelectorAll('[data-deporte]')) b.setAttribute('aria-pressed', String(l.includes(b.dataset.deporte))); }; marca();
      el.querySelector('.canchas').addEventListener('click', (e) => { const b = e.target.closest('[data-deporte]'); if (b && alternaDeporte(estado, b.dataset.deporte)) marca(); });
      el.querySelector('[data-sigue]').addEventListener('click', () => { if (!ya) { estado.set('mayor', true); diceMayor(); } estado.set('bienvenida', true); location.replace(destino()); });
      el.querySelector('[data-menor]')?.addEventListener('click', menor);
    };
    const menor = () => {
      el.innerHTML = h`<div class="escena espera"><div class="cima"><span class="marca"><span class="aro" aria-hidden="true"></span><span>oddsy <b>bet</b></span></span></div>
        <div class="dice"><p class="edad num" aria-hidden="true">18</p><h1 tabindex="-1">Vuelve cuando los cumplas</h1><p>Aquí se habla de apuestas y eso es solo para mayores de edad. Si alguien cercano a ti apuesta de más, la Línea 192 (opción 4) orienta gratis en toda Colombia.</p></div>
        <div class="firma"><a class="boton ancho" href="tel:192">Llamar a la Línea 192</a><button type="button" class="menor-de" data-atras>Me equivoqué, sí tengo 18</button></div></div>`;
      enfoca(el.querySelector('h1')); el.querySelector('[data-atras]').addEventListener('click', () => { pregunta(); el.querySelector('[data-sigue]').focus(); });
    };
    pregunta();
    // Tapa toda la app: que con el teclado tampoco se llegue a lo de atrás.
    const fuera = [...document.querySelectorAll('.arriba,.nav,.marca-lado,.pie,.salta-a')]; for (const x of fuera) x.inert = true;
    return () => { for (const x of fuera) x.inert = false; };
  },
};

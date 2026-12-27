// Trabajos de Oddsy 2.0 colgados de los cron que ya existen (sin cron nuevo). En el tick de picks (cada 15 min): cerrar
// predicciones y estrellas y mirar los avisos de cuota. En el precalentado (cada 30 min): elegir la estrella del día y
// dejar listos los datos pesados. Cada paso va aparte y con tope de tiempo: si uno falla o se cuelga, los demás corren
// igual y el tick de picks, que ya terminó, responde bien.
import { cerrarPredicciones } from './predicciones.mjs';
import { cerrarEstrellas, elegirEstrellas } from './estrella.mjs';
import { mirarAvisos } from '../avisos.mjs';
import { precalentar } from '../app2/index.mjs';

const GRACIA_MS = 6000; // lo que se espera a un paso cuando ya se acabó el tiempo: Vercel corta a los 60 s
export async function pasos(lista, { left = () => true, gracia = GRACIA_MS, cada = 500 } = {}) {
  const out = {};
  for (const [nombre, fn] of lista) {
    if (!left()) { out[nombre] = { omitido: 'sin tiempo' }; continue; } // queda para el próximo tick
    let reloj, desde = null;
    try {
      out[nombre] = await Promise.race([fn(), new Promise((_, no) => { reloj = setInterval(() => { if (!left() && Date.now() - (desde ??= Date.now()) >= gracia) no(new Error('tardó demasiado')); }, cada); })]);
    } catch (e) { out[nombre] = { error: e.message }; console.error('oddsy2:', nombre, e.message); } finally { clearInterval(reloj); }
  }
  return out;
}
// Las predicciones van al final: son las que pueden crecer, y lo que no alcance sigue en el próximo tick.
export const tickJuego = ({ db, now = Date.now(), left = () => true }) => pasos([
  ['estrellas', () => cerrarEstrellas({ db, now, left })],
  ['avisos', () => mirarAvisos({ db, now, left })],
  ['predicciones', () => cerrarPredicciones({ db, now, left })],
], { left });
// La estrella va primero: casi siempre ya está elegida (una consulta) y, si no, deja en caché los picks que usan los datos.
export const tickCalor = ({ db, now = Date.now(), left = () => true }) => pasos([
  ['estrellas', () => elegirEstrellas({ db, now, left })],
  ['datos', () => precalentar({ db, left })],
], { left });

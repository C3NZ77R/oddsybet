// Arranque y rutas. Hash plano: #hoy, #partido-epl-740123, #jugador-nba-3202-pts. Pantalla = js/pantallas/<nombre>.js con
// export default { titulo, render(el, ctx) }; render puede devolver una función de limpieza. ctx = { param, estado, sesion, ir }.
import { h, brindis } from './base.js';
import { estado } from './estado.js';
import { sesion, manda, recuerdaVolver } from './sesion.js';
import { avatar } from './avatares.js';
import { iniciaVotos } from './voto.js';
import { iniciaAvisos } from './avisos.js';
import { enPausa } from './pausa.js';
const nativa = self.oddsyApp ? await import('./nativa.js').catch((e) => { console.error(e); }) : null; // app de Android: antes de pedir datos

const NOMBRES = ['hoy', 'partido', 'predice', 'jugadores', 'jugador', 'registro', 'tenis', 'casas', 'avisos', 'mias', 'rachas', 'preguntar', 'bienvenida', 'mas', 'entrar', 'cuenta', 'gemas', 'video', 'estrella', 'ranking', 'pausa'];
const NAV = { partido: 'hoy', estrella: 'hoy', ranking: 'predice', jugador: 'jugadores', video: 'gemas', rachas: 'mas', tenis: 'mas', casas: 'mas', registro: 'mas', gemas: 'mas', cuenta: 'mas', entrar: 'mas', avisos: 'mas', bienvenida: 'mas' };
const LIBRES = new Set(['bienvenida', 'entrar', 'cuenta', 'mas', 'pausa']); // se abren sin confirmar la edad o con la pausa puesta
const el = document.getElementById('pantalla'); let salir = null, turno = 0;
export const ruta = () => { let r = 'hoy'; try { r = decodeURIComponent(location.hash.slice(1)) || 'hoy'; } catch { /* hash mal escrito */ } const i = r.indexOf('-'), n = i < 0 ? r : r.slice(0, i); return NOMBRES.includes(n) ? { n, param: i < 0 ? '' : r.slice(i + 1) } : { n: 'hoy', param: '' }; };
const ancho = matchMedia('(min-width:900px)');
function marca(n) {
  const directo = [...document.querySelectorAll('.nav a')].find((a) => a.hash === `#${n}` && (ancho.matches || !a.classList.contains('extra')));
  const padre = (x) => { const p = NAV[x]; return !p ? null : [...document.querySelectorAll('.nav a')].some((a) => a.hash === `#${p}` && (ancho.matches || !a.classList.contains('extra'))) ? p : padre(p); };
  const meta = directo?.hash ?? `#${padre(n)}`;
  for (const a of document.querySelectorAll('.nav a')) if (a.hash === meta) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
}
ancho.addEventListener('change', () => marca(ruta().n));
// La portada conserva el título del HTML: es el que Google muestra, y él entra siempre por la bienvenida.
const portada = document.title, PORTADA = new Set(['hoy', 'bienvenida']);
async function pinta(igual) { // igual: la misma pantalla con datos nuevos (nativa.js), sin mover el foco
  igual = igual === true;
  let { n, param } = ruta();
  if (!LIBRES.has(n) && enPausa()) n = 'pausa';
  else if (!estado.get('mayor') && !LIBRES.has(n)) { location.replace('#bienvenida'); return; } // antes de cualquier jugada, confirmar la mayoría de edad
  const t = ++turno; try { salir?.(); } catch (e) { console.error(e); } salir = null; document.querySelector('dialog.hoja')?.close();
  marca(n);
  try {
    const m = (await import(`./pantallas/${n}.js`)).default; if (t !== turno) return;
    const caja = document.createElement('div'); caja.className = `p-${n}`; el.replaceChildren(caja); // vacía, el css muestra «Cargando…»
    const s = await m.render(caja, { param, estado, sesion, ir: (x) => { location.hash = x; } }); if (t !== turno) { if (typeof s === 'function') s(); return; }
    salir = typeof s === 'function' ? s : null; document.title = PORTADA.has(n) ? portada : `${typeof m.titulo === 'function' ? m.titulo(param) : m.titulo} · Oddsy Bet`; if (!igual) { scrollTo(0, 0); el.focus({ preventScroll: true }); }
  } catch (e) {
    if (t !== turno) return; console.error(e);
    el.innerHTML = h`<div class="cargando"><div><h2>No se pudo abrir esta pantalla</h2><p class="mudo">${e?.status || e?.red || e?.code === 'red' ? e.message : 'Vuelve a intentarlo.'}</p><p class="botones"><button type="button" class="boton" data-otra>Reintentar</button><a class="boton suave" href="#hoy">Ir a Hoy</a></p></div></div>`;
    el.querySelector('[data-otra]').addEventListener('click', pinta);
  }
}
addEventListener('hashchange', pinta);
document.querySelector('[data-salta]').addEventListener('click', (e) => { e.preventDefault(); el.focus(); });

// Barra de arriba: avisos activos, gemas y cuenta
const campana = () => { const n = (estado.get('avisos') || []).filter((a) => a.estado !== 'vencido').length, c = document.querySelector('.cuenta-n'); c.textContent = n; c.hidden = !n; };
estado.al(campana); campana();
const GEMA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10l4.5 6L12 21 2.5 10Z"/><path d="M2.5 10h19M12 21 8 10l4-6 4 6Z"/></svg>';
function quien() {
  const c = document.querySelector('[data-yo]'), y = sesion.yo;
  if (!sesion.sabida) return;
  if (!y) { c.innerHTML = '<a class="entra" href="#entrar">Entrar</a>'; return; }
  c.innerHTML = `<a class="gemas-n" href="#gemas" aria-label="Tus gemas: ${y.gemas?.infinitas ? 'infinitas' : Number(y.gemas?.saldo ?? 0)}">${GEMA}<b class="num">${y.gemas?.infinitas ? '∞' : Number(y.gemas?.saldo ?? 0).toLocaleString('es-CO')}</b></a><a class="yo-a" href="${y.completo ? '#cuenta' : '#entrar-datos'}" aria-label="Tu cuenta">${avatar(y, 34)}</a>`;
}
sesion.al(quien);
// Gemas por entrar: una vez al día (la fecha y el tope los decide el servidor; la marca local solo evita repetir la petición)
let visitando = false;
sesion.al(async () => {
  const hoy = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10), k = `${sesion.yo?.username}|${hoy}`;
  if (!sesion.lista || visitando) return;
  try { if (localStorage.getItem('oddsy2.visita') === k) return; } catch { /* sin almacenamiento */ }
  visitando = true;
  try { const r = await manda('visita'); try { localStorage.setItem('oddsy2.visita', k); } catch { /* igual */ } sesion.saldo(r.saldo); if (r.sumo > 0 && !sesion.yo?.gemas?.infinitas) brindis(`+${r.sumo} gemas por entrar hoy`); } catch { /* mañana será */ } finally { visitando = false; }
});
iniciaVotos(); iniciaAvisos();
nativa?.inicia({ repinta: () => pinta(true), ruta });
pinta(); nativa?.lista();
// Si la red o el servidor fallan no se sabe quién es: se vuelve a preguntar al volver la red y, si no, cada vez más espaciado.
let otraVez, espera = 5000;
const pregunta = () => { clearTimeout(otraVez); if (sesion.sabida) return; sesion.carga().then(() => { if (!sesion.sabida) { otraVez = setTimeout(pregunta, espera); espera = Math.min(espera * 2, 60_000); } }, (e) => console.error(e)); };
addEventListener('online', pregunta); pregunta();
// Una versión nueva espera a que la persona la acepte (sw.js): así nunca se mezclan módulos de dos publicaciones.
import('./version.js').then((m) => m.vigila()).catch(() => {});
// «Entrar» recuerda dónde estaba la persona, para devolverla ahí
document.querySelector('[data-yo]').addEventListener('click', (e) => { if (e.target.closest('.entra')) recuerdaVolver(); });

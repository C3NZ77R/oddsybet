// Gemas y estrellas: dibujos y piezas que comparten Hoy, Gemas, Video y Estrella (css en gemas.css y estrella.css).
//   tarjetaEstrella(estrella, { costo }) → html para Hoy · gema({ caras, t }) → dibujo · sumaGemas(el, n, saldo) → vuelan a la barra
import { h, crudo, esc, cancha, cuando, pct, num, enfoca, DEPORTE, RESULTADO as DICHO, ahora } from './base.js';
import { sesion } from './sesion.js';

export const quieto = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
export const gemasTexto = (n) => `${num(n)}\u00a0${Math.abs(n) === 1 ? 'gema' : 'gemas'}`;

// ── la cuenta, para las pantallas de gemas ──
/** Saber quién es antes de ofrecerle «crear cuenta». Sin red no se sabe: lanza, y la pantalla dice que no cargó. */
export async function sepaQuien() { await sesion.carga({ fresco: !sesion.sabida }); if (!sesion.sabida) throw new Error('No pudimos revisar tu cuenta. Mira tu internet e intenta de nuevo.'); }
/** Vuelve a pintar cuando cambia la persona (entró, salió, o por fin se supo quién es), no cuando solo cambió el saldo.
 *  sepa(): como sepaQuien, pero lo que cambie mientras tanto no pide pintar otra vez: ya se está pintando. */
export function siCambiaQuien(pinta) {
  const quien = () => (sesion.sabida ? `${sesion.yo?.username ?? ''} ${sesion.lista}` : '?'); let era = quien(), dentro = 0;
  const deja = sesion.al(() => { if (quien() === era) return; era = quien(); if (!dentro) pinta(); });
  return { deja, sepa: async () => { dentro++; try { await sepaQuien(); } finally { dentro--; } } };
}
/** «Reintentar»: el botón dice que está cargando sin soltar el foco. Si la pantalla cambió, el foco sigue en su título. */
export async function reintenta(b, el, fn) {
  if (b.hasAttribute('aria-busy')) return; const antes = b.textContent; b.setAttribute('aria-busy', 'true'); b.textContent = 'Cargando…';
  try { await fn(); } finally { b.removeAttribute('aria-busy'); b.textContent = antes; if (!b.isConnected && !document.activeElement?.matches('a,button,input,select,textarea,summary')) enfoca(el.querySelector('h1')); }
}

// ── la gema: la misma del ícono, en ocho caras. Cada cara es un fragmento del costo de la estrella ──
export const CARAS = 8;
const P = { L: [25, 100], R: [215, 100], A: [70, 40], T: [120, 40], B: [170, 40], M: [80, 100], N: [160, 100], C: [120, 212] };
const ORDEN = ['MNC', 'LMC', 'NRC', 'LAM', 'BRN', 'ATM', 'TBN', 'MTN']; // se llena de la punta a la mesa
const cara = (k, i) => { const p = [...k].map((l) => P[l]), cx = p.reduce((s, [x]) => s + x, 0) / 3 - 120, cy = p.reduce((s, [, y]) => s + y, 0) / 3 - 112, d = Math.hypot(cx, cy) || 1; return { i, d: `M${p.map((q) => q.join(' ')).join('L')}Z`, dx: ((cx / d) * 58).toFixed(0), dy: ((cy / d) * 58).toFixed(0) }; };
const CORTE = ORDEN.map(cara);
// caras: cuántas llenas (0 a 8) · nuevas: de esas, cuántas acaban de llegar (entran volando)
export const gema = ({ caras = CARAS, nuevas = 0, t = 20, clase = '' } = {}) => crudo(`<svg class="gema-d ${esc(clase)}" width="${t}" height="${Math.round(t * 0.9)}" viewBox="20 34 200 184" aria-hidden="true">${CORTE.map((c) => `${c.i < caras && c.i >= caras - nuevas ? `<path d="${c.d}"/>` : ''}<path class="c${c.i + 1}${c.i < caras ? (c.i >= caras - nuevas ? ' llena nueva' : ' llena') : ''}" d="${c.d}" style="--dx:${c.dx}px;--dy:${c.dy}px;--i:${c.i}"/>`).join('')}</svg>`);
export const carasDe = (saldo, costo) => (costo > 0 ? Math.max(0, Math.min(CARAS, Math.floor((saldo / costo) * CARAS + 1e-9))) : CARAS);
export const mas = (n, t = 18) => h`<span class="mas-g num">+${num(n)}${gema({ t })}</span>`;

// Lo más corto para juntar lo que falta: videos de hoy (hasta el tope) y, si no alcanza, aciertos.
export function camino({ saldo, infinitas, hoy, videos, premios, costoEstrella }) {
  const faltan = infinitas ? 0 : Math.max(0, costoEstrella - saldo), quedan = Math.max(0, hoy.tope - hoy.videos), porVer = videos.filter((v) => !v.visto).slice(0, quedan);
  const ver = porVer.slice(0, Math.ceil(faltan / premios.video)), resta = Math.max(0, faltan - ver.length * premios.video);
  return { faltan, ver, porVer, segundos: ver.reduce((s, v) => s + v.segundos, 0), aciertos: Math.ceil(resta / premios.acierto), sigue: porVer[0] ?? null };
}
export const dura = (s) => (s < 60 ? `${Math.round(s)}\u00a0s` : `${Math.floor(s / 60)}\u00a0min${Math.round(s % 60) ? ` ${Math.round(s % 60)}\u00a0s` : ''}`);

// ── movimiento ──
// Cuenta de un número a otro dentro de un elemento.
export function cuentaA(el, de, a, ms = 700) {
  if (!el) return; if (quieto() || de === a) { el.textContent = num(a); return; }
  const t0 = performance.now(), paso = () => { const p = Math.min(1, (performance.now() - t0) / ms); el.textContent = num(Math.round(de + (a - de) * (1 - (1 - p) ** 3))); if (p < 1 && el.isConnected) requestAnimationFrame(paso); };
  requestAnimationFrame(paso);
}
// n gemas estallan en «desde» y se juntan en «hacia»; llega(i) se llama con cada una. Con menos movimiento no hay vuelo.
export async function vuelan(desde, hacia, n, llega) {
  if (quieto() || !desde?.isConnected || !hacia?.isConnected) return;
  const a = desde.getBoundingClientRect(), b = hacia.getBoundingClientRect(), capa = document.createElement('div'), k = Math.min(12, Math.max(1, n)); capa.className = 'vuelo';
  capa.innerHTML = Array.from({ length: k }, () => h`<span>${gema({ t: 34 })}</span>`).join(''); (hacia.closest('dialog') ?? document.body).append(capa);
  const x0 = a.left + a.width / 2 - 17, y0 = a.top + a.height / 2 - 15, x1 = b.left + b.width / 2 - 17, y1 = b.top + b.height / 2 - 15, en = (x, y, e, r) => `translate(${x}px,${y}px) scale(${e}) rotate(${r}deg)`;
  await Promise.all([...capa.children].map((g, i) => { const an = (i / k) * Math.PI * 2 + 0.4, r = 58 + (i % 3) * 26, bx = x0 + Math.cos(an) * r, by = y0 + Math.sin(an) * r * 0.8;
    return g.animate([{ transform: en(x0, y0, 0.2, 0), opacity: 0, easing: 'cubic-bezier(.16,1,.3,1)' }, { transform: en(bx, by, 1.1, (i % 2 ? 1 : -1) * 28), opacity: 1, offset: 0.42, easing: 'cubic-bezier(.7,0,.6,1)' }, { transform: en(x1, y1, 0.55, 0), opacity: 1 }], { duration: 950, delay: i * 45, fill: 'both' }).finished.then(() => { g.remove(); llega?.(i + 1, k); }, () => {}); }));
  capa.remove();
}
const late = (el) => { if (!quieto()) el?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' }); };
// Vuelan hasta el saldo (el de la barra de arriba si no se dice otro) y queda el que dijo el servidor.
export async function sumaGemas(desde, n, saldo, chip = document.querySelector('.gemas-n')) {
  const cifra = chip?.querySelector('b'), antes = saldo - n; if (!quieto()) navigator.vibrate?.(18);
  await vuelan(desde, chip, n, (i, k) => { if (cifra && !sesion.yo?.gemas?.infinitas) cifra.textContent = num(Math.round(antes + (n * i) / k)); late(chip); });
  if (cifra && !sesion.yo?.gemas?.infinitas) cifra.textContent = num(saldo);
  sesion.saldo(saldo);
}

// ── la estrella: cinco puntas en diez caras; cerrada lleva una gema de cerradura ──
const pt = (g, r) => { const a = (g * Math.PI) / 180; return [(Math.cos(a) * r).toFixed(1), (Math.sin(a) * r).toFixed(1)]; };
const RAYOS = Array.from({ length: 10 }, (_, i) => { const x = pt(-126 + i * 36, i % 2 ? 100 : 47), y = pt(-90 + i * 36, i % 2 ? 47 : 100), m = pt(-108 + i * 36, 150); return { d: `M0 0L${x.join(' ')}L${y.join(' ')}Z`, dx: m[0], dy: m[1] }; });
export const estrella = ({ t = 120, cerrada = false, hueca = false, clase = '' } = {}) => crudo(`<svg class="estrella-d${hueca ? ' hueca' : ''} ${esc(clase)}" width="${t}" height="${t}" viewBox="-104 -108 208 208" aria-hidden="true">${RAYOS.map((r, i) => `<path class="r${i % 2 + 1}" d="${r.d}" style="--dx:${r.dx}px;--dy:${r.dy}px;--i:${i}"/>`).join('')}${cerrada ? '<path class="cerradura" d="M-17-25h34l15 21L0 34-32-4Z"/>' : ''}</svg>`);

export const empezo = (e) => Date.parse(e.inicio) <= ahora();
// El creador recibe todas abiertas: aquí se recuerda cuáles ya destapó, para que también viva la sorpresa.
const KD = 'oddsy2.destapadas', leeD = () => { try { return JSON.parse(localStorage.getItem(KD)) ?? []; } catch { return []; } };
export const destapa = (id) => { try { localStorage.setItem(KD, JSON.stringify([...new Set([...leeD(), id])].slice(-60))); } catch { /* sin almacenamiento */ } };
export const tapada = (e) => e.estado === 'pendiente' && (!e.jugada || Boolean(sesion.yo?.creador && !leeD().includes(e.id)));
export const nombreEstrella = (e) => `La estrella de ${(DEPORTE[e.deporte] ?? 'hoy').toLowerCase()}`;
export const RESULTADO = { ganada: DICHO.ganada, perdida: DICHO.perdida, nula: DICHO.nula }; // sin «pendiente»: que esté aquí quiere decir que ya cerró
// Tarjeta para Hoy (y para la lista de #estrella): cerrada, abierta o con su resultado.
export function tarjetaEstrella(e, { costo = null } = {}) {
  const j = tapada(e) ? null : e.jugada, fin = RESULTADO[e.estado], gratis = sesion.yo?.gemas?.infinitas;
  return h`<a class="estrella-t dep-${e.deporte}" href="#estrella-${e.id}">${cancha(e.deporte)}<span class="et-d">${estrella({ t: 144, cerrada: !j, hueca: e.estado === 'perdida' || e.estado === 'nula' })}</span>
    <span class="et-t"><b>${j ? j.texto : nombreEstrella(e)}</b><span>${e.ligaNombre}, ${cuando(e.inicio)}</span></span>
    <span class="et-p">${fin ? h`<b>${fin}</b>` : j ? h`<b class="num">${pct(j.p)}</b> según nosotros` : gratis ? h`<b>Ábrela gratis</b>` : empezo(e) ? 'Se destapa al terminar' : h`<b>Ábrela${costo ? h` por <span class="num">${num(costo)}</span>` : ' con gemas'}</b>${gema({ t: 20 })}`}</span></a>`;
}

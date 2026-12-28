// Ver un anuncio de otra empresa y ganar gemas (/anuncio.html). Nada de esa empresa se carga hasta tocar «Ver el anuncio», y
// entonces solo dentro de un marco aislado (/anuncio-marco.html): esta página, que sí tiene la sesión, nunca corre lo suyo.
// Las gemas las suma el servidor cuando ella le avisa que se vio completo (lib/cuenta/anuncios.mjs): aquí solo se espera.
import { h } from './base.js';
import { trae } from './sesion.js';
import { gema, mas, gemasTexto, CARAS } from './gemas.js';

const el = document.getElementById('anuncio'), caja = document.getElementById('marco'), $ = (s) => el.querySelector(s), pausa = (ms) => new Promise((r) => { setTimeout(r, ms); });
const vuelve = (t = 'Volver a mis gemas', clase = '') => h`<a class="boton ${clase}" href="/#gemas">${t}</a>`;
let d = null, turno = 0; // turno: cada pantalla nueva deja sin efecto lo que quedó pendiente de la anterior

function muestra(html) { turno++; el.innerHTML = html; const t = $('h1'); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } return turno; }
const mensaje = (titulo, texto, botones = vuelve()) => muestra(h`<h1>${titulo}</h1><p class="frase">${texto}</p><p class="botones">${botones}</p>`);
const otra = h`<button type="button" class="boton" data-ver>Intentar otra vez</button>${vuelve('Volver a mis gemas', 'suave')}`;

const ofrece = () => muestra(h`<span class="joya">${gema({ caras: CARAS, nuevas: CARAS, t: 220, clase: 'grande' })}</span>
  <h1>Ve un anuncio y gana <b>${gemasTexto(d.gemas)}</b></h1>
  <p class="frase">Es un video de otra empresa. Míralo completo y las gemas llegan solas. ${d.tope - d.vistos === 1 ? 'Te queda 1 hoy.' : `Te quedan ${d.tope - d.vistos} hoy.`}</p>
  <p class="botones"><button type="button" class="boton" data-ver>Ver el anuncio ${mas(d.gemas)}</button>${vuelve('Ahora no', 'suave')}</p>
  <p class="aviso-ad">Al tocar «Ver el anuncio» aceptas que se abra el video de ayeT-Studios y de sus anunciantes. Ellos usan cookies y reciben tu dirección IP y un código que no dice quién eres. No les damos tu nombre, tu correo ni lo que haces en Oddsy. Más en <a href="/legal/privacidad.html#anuncios">Privacidad</a> y en <a href="https://www.ayetstudios.com/privacy" target="_blank" rel="noopener noreferrer">la política de ayeT-Studios</a>.</p>`);

const FALLA = {
  bloqueado: ['Tu navegador bloqueó el anuncio', 'Pasa cuando hay un bloqueador de publicidad. Si quieres las gemas, desactívalo en esta página e intenta otra vez.'],
  nada: ['Ahora no hay anuncios para ti', 'A veces se acaban por un rato. Prueba más tarde; no perdiste nada.'],
  tope: ['Por hoy no hay más anuncios', 'Mañana vuelve a haber.'],
  corte: ['El anuncio se cortó', 'No alcanzó a contar. Puedes intentar con otro.'],
};
const nombreDe = (m) => (/no fill|no video ad|adTagUrl/i.test(m) ? 'nada' : /cap reached/i.test(m) ? 'tope' : 'corte');
const falla = (k) => { quita(); const [t, p] = FALLA[k]; return mensaje(t, p, k === 'tope' ? vuelve() : otra); };

// El marco: uno nuevo por anuncio, y se va con todo lo suyo apenas deja de hacer falta. No tiene allow-same-origin, así que su
// origen es «null»: se reconoce por la ventana, y lo que diga solo sirve para elegir qué se muestra (las gemas las decide el servidor).
let marco = null;
function quita() { marco?.remove(); marco = null; caja.classList.remove('se-ve'); caja.inert = true; }
function pon() {
  quita(); marco = document.createElement('iframe');
  marco.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox'); marco.allow = 'autoplay; fullscreen';
  marco.title = 'Anuncio de otra empresa'; marco.src = '/anuncio-marco.html'; caja.append(marco); return marco;
}
const dile = (anuncio, mas) => marco?.contentWindow.postMessage({ anuncio, ...mas }, '*'); // «*»: a un origen «null» no se le puede escribir por su nombre

let oye = null; // qué hacer con lo que diga el marco de este intento
addEventListener('message', (e) => { if (marco && e.source === marco.contentWindow && e.origin === 'null' && typeof e.data?.anuncio === 'string') oye?.(e.data); });

function ver() {
  let mio = muestra(h`<h1>Buscando un anuncio</h1><p class="espera" role="status"><i aria-hidden="true"></i>Unos segundos…</p><p class="botones">${vuelve('Mejor no', 'suave')}</p>`), paso = 'abre';
  pon(); for (const [ms, en] of [[15_000, 'abre'], [60_000, 'pide']]) pausa(ms).then(() => { if (turno === mio && paso === en) falla('nada'); }); // si se queda callado, no se espera para siempre
  oye = ({ anuncio, m }) => {
    if (turno !== mio) return;
    if (anuncio === 'aqui' && paso === 'abre') { paso = 'pide'; dile('pide', { lugar: d.lugar, persona: d.persona, espacio: d.espacio }); }
    else if (anuncio === 'hay' && paso === 'pide') {
      paso = 'viendo'; caja.classList.add('se-ve'); caja.inert = false;
      mio = muestra(h`<h1>Mira el anuncio completo</h1><p class="frase">Cuando termine, contamos tus gemas aquí mismo.</p><p class="botones"><button type="button" class="boton suave" data-ver>No se ve nada: buscar otro</button>${vuelve('Salir', 'linea')}</p>`);
      dile('muestra');
    } else if (anuncio === 'visto' && paso === 'viendo') { paso = 'fin'; quita(); cuenta(); }
    else if (anuncio === 'falla') falla(Object.hasOwn(FALLA, m ?? '') ? m : nombreDe(String(m ?? '')));
  };
}

// Se pregunta al servidor hasta que cuente uno más que antes.
async function cuenta() {
  const mio = muestra(h`<h1>Contando tus gemas</h1><p class="espera" role="status"><i aria-hidden="true"></i>Ya casi…</p>`), antes = d.vistos;
  for (let i = 0; i < 25; i++) {
    const x = await trae('anuncio').catch(() => null); if (turno !== mio) return;
    if (x?.hay && x.vistos > antes) { d = x; gano(); return; }
    await pausa(i < 10 ? 1500 : 3000); if (turno !== mio) return;
  }
  mensaje('Tus gemas vienen en camino', 'La empresa del anuncio todavía no nos avisa. Entran solas a tu saldo en cuanto lo haga: puede tardar hasta una hora.');
}
function gano() {
  const quedan = Math.max(0, d.tope - d.vistos);
  muestra(h`<span class="joya">${gema({ caras: CARAS, nuevas: CARAS, t: 220, clase: 'grande' })}</span><h1>Ganaste <b>${gemasTexto(d.gemas)}</b></h1>
    <p class="frase">${d.infinitas ? 'Las tuyas ya son infinitas, pero así lo ve la gente.' : h`Ahora tienes <b>${gemasTexto(d.saldo)}</b>.`}</p>
    <p class="botones">${vuelve('Usar mis gemas')}${quedan ? h`<button type="button" class="boton suave" data-ver>Ver otro ${mas(d.gemas)}</button>` : ''}</p>`);
}

async function empieza() {
  try { d = await trae('anuncio'); } catch (e) {
    if (e.code === 'sesion') return mensaje('Entra para ganar gemas', 'Las gemas se guardan en tu cuenta.', h`<a class="boton" href="/#entrar">Entrar</a>${vuelve('Volver', 'suave')}`);
    if (e.code === 'perfil') return mensaje('Te falta un paso', 'Termina de llenar tu perfil para juntar gemas.', h`<a class="boton" href="/#entrar-datos">Completar mi perfil</a>`);
    return mensaje('No pudimos cargar esto', e.message, h`<button type="button" class="boton" data-carga>Intentar otra vez</button>`);
  }
  if (!d.hay) return falla('nada') && $('[data-ver]')?.remove();
  return d.vistos >= d.tope ? falla('tope') : ofrece();
}
el.addEventListener('click', (e) => { if (e.target.closest('[data-ver]')) ver(); else if (e.target.closest('[data-carga]')) empieza(); });
empieza();

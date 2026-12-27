// Ver un anuncio de otra empresa y ganar gemas (/anuncio.html). Nada de esa empresa se carga hasta tocar «Ver el anuncio».
// Las gemas las suma el servidor cuando ella le avisa que se vio completo (lib/cuenta/anuncios.mjs): aquí solo se espera.
import { h } from './base.js';
import { trae } from './sesion.js';
import { gema, mas, gemasTexto, CARAS } from './gemas.js';

const SDK = 'https://cdn.ayet.io/offerwall/js/ayetvideosdk.min.js';
const el = document.getElementById('anuncio'), $ = (s) => el.querySelector(s), pausa = (ms) => new Promise((r) => { setTimeout(r, ms); });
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
const falla = (k) => { const [t, p] = FALLA[k]; return mensaje(t, p, k === 'tope' ? vuelve() : otra); };

let listo = null; // el programa de la empresa se carga e inicia una sola vez
const prepara = () => (listo ??= (async () => {
  if (!self.AyetVideoSdk) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = SDK; s.async = true; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('bloqueado')); }; document.head.append(s); });
  if (!self.AyetVideoSdk) throw new Error('bloqueado');
  await Promise.race([self.AyetVideoSdk.init(d.lugar, d.persona, null), pausa(20_000).then(() => { throw new Error('nada'); })]);
  return self.AyetVideoSdk;
})().catch((e) => { listo = null; throw e; }));

async function ver() {
  const mio = muestra(h`<h1>Buscando un anuncio</h1><p class="espera" role="status"><i aria-hidden="true"></i>Unos segundos…</p><p class="botones">${vuelve('Mejor no', 'suave')}</p>`), sigo = () => turno === mio;
  let sdk; try { sdk = await prepara(); } catch (e) { if (sigo()) falla(FALLA[e?.message] ? e.message : 'nada'); return; }
  if (!sigo()) return;
  let viendo = false; const fin = () => { if (viendo) { viendo = false; cuenta(); } };
  // Completo o premiado: cualquiera de los dos manda a contar, porque quien decide es el servidor.
  Object.assign(sdk, { callbackRewarded: fin, callbackComplete: fin, callbackPlaying() {}, callbackProgress() {}, callbackError(m) { if (viendo || sigo()) { viendo = false; falla(nombreDe(String(m))); } } });
  sdk.requestAd(d.espacio, () => {
    if (!sigo()) return;
    viendo = true;
    muestra(h`<h1>Mira el anuncio completo</h1><p class="frase">Cuando termine, contamos tus gemas aquí mismo.</p><p class="botones"><button type="button" class="boton suave" data-ver>No se ve nada: buscar otro</button>${vuelve('Salir', 'linea')}</p>`);
    sdk.playFullsizeAd();
  }, (m) => { if (sigo()) falla(nombreDe(String(m))); });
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

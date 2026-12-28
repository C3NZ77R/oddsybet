// Entrar y crear la cuenta. Google primero; con correo son cuatro pasos cortos y la ficha de la persona se va armando
// arriba mientras escribe. Rutas: #entrar, -crear(-2…4), -datos(-2…), -revisa, -olvide, -nueva, -listo, -confirmado,
// -confirmado-otro, -error-google, -error-enlace. La clave solo vive en memoria: nunca se guarda ni se escribe en consola.
// Los campos, el recorte de la foto y los dibujos para elegir también los usa cuenta.js.
import { h, crudo, hoja, brindis, cancha, diaISO, ahora, num, repinta, sinRed, LIMITE_MS } from '../base.js';
import { sesion, auth, manda, trae, tomaVolver } from '../sesion.js';
import { AVATARES, avatar, dibujo } from '../avatares.js';

const I = (d) => crudo(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`);
const EQUIS = I('M6 6l12 12M18 6 6 18'), ATRAS = I('m14.5 5-7 7 7 7'), CHULO = I('m5 12.5 4.5 4.5L19 7.5'), CAMARA = I('M4 8h3.5L9 5.5h6L16.5 8H20v11H4ZM12 16.5a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6Z'), IMAGEN = I('M4 5h16v14H4ZM4 16l4.5-4.5 4 4 2.5-2.5 5 5M15.5 9.5h.01');
const OJO = I('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z');
const GEMA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10l4.5 6L12 21 2.5 10Z"/><path d="M2.5 10h19M12 21 8 10l4-6 4 6Z"/></svg>';
const quieto = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const conRaton = () => matchMedia('(pointer:fine)').matches; // en el celular no se abre el teclado sin que lo toquen

// ── reglas (las mismas del servidor, que es el que decide: lib/auth.mjs) ──
export const CORREO = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
export const USUARIO = /^[a-z0-9_]{3,20}$/;
const COMUNES = /^(.)\1+$|^(1234567890|12345678910|qwertyuiop|qwerty12345|contrase[nñ]a1|password123|oddsybet123|apuestas123|colombia123|betplay1234|millonarios1|nacional1234|abc1234567|abcd123456|1q2w3e4r5t|iloveyou12|superman123|teamo12345)$/i;
// → { ok, lleno: 0…1 para la barra, texto }
export function revisaClave(p, correo = '') {
  const n = [...p].length, letras = /\p{L}/u.test(p), numeros = /\d/.test(p), local = correo.split('@')[0].toLowerCase(), mal = (lleno, texto) => ({ ok: false, lleno, texto });
  if (!n) return mal(0, 'Mínimo 10 caracteres, con letras y números.');
  if (p.length < 10) return mal(p.length / 20, p.length === 9 ? 'Falta 1 letra o número.' : `Faltan ${10 - p.length} letras o números.`);
  if (!numeros) return mal(0.5, 'Ponle al menos un número.');
  if (!letras) return mal(0.5, 'Ponle al menos una letra.');
  if (new TextEncoder().encode(p).length > 72) return mal(0.5, 'Es demasiado larga: máximo 72.');
  if (COMUNES.test(p)) return mal(0.5, 'Esa la adivina cualquiera. Prueba otra.');
  if (local.length >= 4 && p.toLowerCase().includes(local)) return mal(0.5, 'No uses tu correo en la clave.');
  const variada = (/\p{Lu}/u.test(p) && /\p{Ll}/u.test(p)) + /[^\p{L}\d]/u.test(p) + (n >= 13) + (n >= 16);
  return { ok: true, lleno: [0.7, 0.85, 1][Math.min(variada, 2)], texto: ['Sirve.', 'Buena clave.', 'Clave muy fuerte.'][Math.min(variada, 2)] };
}
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const larga = (iso) => { const [a, m, d] = iso.split('-').map(Number); return `${d} de ${MES[m - 1]} de ${a}`; };
// Día, mes y año escritos → { estado: 'falta' | 'mal' | 'menor' | 'ok', iso, edad, texto }. `hoy` = AAAA-MM-DD en Colombia.
export function leeFecha(d, m, a, hoy = diaISO(ahora())) {
  if (!d || !m || String(a).length < 4) return { estado: 'falta', texto: 'Día, mes y año.' };
  const iso = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, t = new Date(`${iso}T00:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(iso) || Number.isNaN(+t) || t.toISOString().slice(0, 10) !== iso || iso < '1900-01-01' || iso > hoy) return { estado: 'mal', texto: 'Esa fecha no existe. Va así: día, mes y año.' };
  const [ha, hm, hd] = hoy.split('-').map(Number), edad = ha - Number(a) - (hm < Number(m) || (hm === Number(m) && hd < Number(d)) ? 1 : 0);
  if (edad >= 18) return { estado: 'ok', iso, edad, texto: `${larga(iso)}: tienes ${edad} años.` };
  const cumple = new Date(Date.UTC(Number(a) + 18, m - 1, d)).toISOString().slice(0, 10); // el 29 de febrero pasa al 1 de marzo si ese año no es bisiesto
  return { estado: 'menor', iso, edad, texto: `Aquí se habla de apuestas y eso es solo para mayores de 18. Te esperamos el ${larga(cumple)}.` };
}
export const comoUsuario = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[\s.-]+/g, '_').replace(/[^a-z0-9_]/g, '').slice(0, 20);

// ── campos ──
export const campo = ({ n, etiqueta, ayuda = '', valor = '', antes = '', despues = '', vivo = false, ...attr }) => h`<div class="campo" data-campo="${n}"><label for="c-${n}">${etiqueta}</label>
  <span class="caja">${antes ? h`<i aria-hidden="true">${antes}</i>` : ''}<input id="c-${n}" name="${n}" value="${valor}" aria-describedby="d-${n}" ${Object.entries(attr).map(([k, v]) => (v === true ? h` ${k}` : h` ${k}="${v}"`))}>${despues}</span><p class="dice" id="d-${n}" data-ayuda="${ayuda}" ${vivo ? crudo('aria-live="polite"') : ''}>${ayuda}</p></div>`;
const VER = h`<button type="button" class="ico ver-clave" aria-label="Mostrar la clave" aria-pressed="false">${OJO}</button>`;
export const campoCorreo = (valor, extra = {}) => campo({ n: 'correo', etiqueta: 'Correo', valor, type: 'email', inputmode: 'email', autocomplete: 'email', autocapitalize: 'none', spellcheck: 'false', maxlength: 254, enterkeyhint: 'next', ...extra });
export const campoClave = ({ nueva = false, valor = '', etiqueta = nueva ? 'Clave' : 'Tu clave', ...x } = {}) => h`${campo({ n: 'clave', etiqueta, valor, type: 'password', autocomplete: nueva ? 'new-password' : 'current-password', autocapitalize: 'none', spellcheck: 'false', maxlength: 200, enterkeyhint: 'go', despues: VER, ayuda: nueva ? revisaClave('').texto : '', ...x })}${nueva ? h`<div class="fuerza" aria-hidden="true"><i></i></div>` : ''}`;
// El correo, escondido, junto a una clave nueva: así el celular la guarda con la cuenta que es.
export const deQuienEs = (correo) => h`<input class="solo-lector" type="email" autocomplete="username" value="${correo ?? ''}" tabindex="-1" aria-hidden="true" readonly>`;
// Mensaje bajo un campo: tono 'mal' | 'bien' | ''. Sin texto vuelve la ayuda. Devuelve false para encadenar en las revisiones.
export function di(caja, n, texto = '', tono = 'mal', foco = tono === 'mal') {
  const c = caja.querySelector(`[data-campo="${n}"]`); if (!c) return false;
  const d = c.querySelector('.dice'), i = c.querySelector('input'), mal = Boolean(texto) && tono === 'mal'; c.dataset.tono = texto ? tono : '';
  // Un error se dice en voz alta aunque el foco ya estuviera en ese campo, y también si es el mismo de antes: primero la alerta vacía y después el texto.
  if (mal && !d.hasAttribute('aria-live')) { d.setAttribute('role', 'alert'); d.textContent = ''; } else d.removeAttribute('role');
  d.textContent = texto || d.dataset.ayuda;
  for (const x of c.querySelectorAll('input')) if (mal) x.setAttribute('aria-invalid', 'true'); else x.removeAttribute('aria-invalid');
  if (foco && mal) i.focus(); return false;
}
// Lo común de cualquier formulario con campos: el ojo de la clave, la barra de fuerza y borrar el error al corregir.
export function cuida(caja, { correo = () => '' } = {}) {
  const fuerza = () => { const i = caja.querySelector('#c-clave'), b = caja.querySelector('.fuerza i'); if (!i || !b) return; const r = revisaClave(i.value, correo()); b.style.width = `${r.lleno * 100}%`; b.dataset.ok = r.ok; di(caja, 'clave', i.value ? r.texto : '', r.ok ? 'bien' : 'nota'); };
  caja.addEventListener('click', (e) => { const v = e.target.closest('.ver-clave'); if (!v) return; const i = v.parentElement.querySelector('input'), ver = i.type === 'password'; i.type = ver ? 'text' : 'password'; v.setAttribute('aria-pressed', ver); v.setAttribute('aria-label', ver ? 'Ocultar la clave' : 'Mostrar la clave'); i.focus(); });
  caja.addEventListener('input', (e) => { const c = e.target.closest('[data-campo]'); if (!c) return; if (e.target.id === 'c-clave' && caja.querySelector('.fuerza')) fuerza(); else if (c.dataset.tono === 'mal' && !c.matches('.fecha')) di(caja, c.dataset.campo); }); // la fecha se revisa sola
  caja.addEventListener('keyup', (e) => { if (e.target.id !== 'c-clave' || !e.getModifierState) return; const c = e.target.closest('[data-campo]'), m = e.getModifierState('CapsLock'); c.toggleAttribute('data-mayus', m); });
  if (caja.querySelector('#c-clave')?.value) fuerza();
}
// Mientras responde el servidor: botón ocupado y sin dobles envíos.
export async function ocupado(boton, texto, fn) {
  if (boton.disabled) return undefined; const antes = boton.innerHTML, tenia = document.activeElement === boton; boton.disabled = true; boton.setAttribute('aria-busy', 'true'); boton.textContent = texto;
  try { return await fn(); } finally { if (boton.isConnected) { boton.disabled = false; boton.removeAttribute('aria-busy'); boton.innerHTML = antes; if (tenia && (document.activeElement ?? document.body).matches('body,dialog')) boton.focus({ preventScroll: true }); } } // apagado suelta el foco: si nadie más lo tomó, vuelve
}

// ── nombre, apodo y usuario ──
export const camposQuien = (x) => h`${campo({ n: 'nombre', etiqueta: 'Nombre', valor: x.nombre, ayuda: 'Solo lo ves tú.', autocomplete: 'given-name', autocapitalize: 'words', maxlength: 40, enterkeyhint: 'next' })}
  ${campo({ n: 'apodo', etiqueta: 'Apodo', valor: x.apodo, ayuda: 'Así te ven los demás.', autocomplete: 'nickname', autocapitalize: 'words', maxlength: 24, enterkeyhint: 'next' })}
  ${campo({ n: 'usuario', etiqueta: 'Usuario', valor: x.usuario, antes: '@', vivo: true, ayuda: 'Único y sin espacios.', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 20, enterkeyhint: 'go' })}<div class="sugiere" role="group" aria-label="Usuarios libres" hidden></div>`;
const vistos = new Map(); // usuario → lo que dijo el servidor, para no preguntar dos veces
async function pregunta(u) {
  if (!vistos.has(u)) { const r = await trae(`usuario-libre?u=${encodeURIComponent(u)}`); vistos.set(u, r); if (vistos.size > 60) vistos.delete(vistos.keys().next().value); }
  return vistos.get(u);
}
// Completa apodo y usuario desde el nombre mientras no los toquen, y revisa el usuario en vivo.
// `mio`: el usuario que ya tiene (en Mi cuenta no es «ocupado»). Devuelve { lee(): datos | null }.
export function vivoQuien(caja, { mio = null, tocado = {}, alCambiar = () => {} } = {}) {
  const f = (n) => caja.querySelector(`#c-${n}`), sug = caja.querySelector('.sugiere'); let reloj = 0, turno = 0;
  const limpio = (n) => f(n).value.replace(/\s+/g, ' ').trim();
  const sugiere = (l = []) => { sug.innerHTML = h`${l.slice(0, 3).map((x) => h`<button type="button" class="filtro" data-u="${x}">@${x}</button>`)}`; sug.hidden = !l.length; };
  // true = se puede seguir. Si no se pudo preguntar, se deja seguir: el servidor lo vuelve a mirar al guardar.
  async function mira() {
    clearTimeout(reloj); const u = f('usuario').value, t = ++turno; sug.hidden = true;
    if (!u) return di(caja, 'usuario');
    if (u === mio) { di(caja, 'usuario', 'Es el que tienes.', 'bien'); return true; }
    if (!USUARIO.test(u)) return di(caja, 'usuario', 'Mínimo 3 letras o números.', 'mal', false);
    di(caja, 'usuario', 'Mirando si está libre…', 'nota');
    try {
      const r = await pregunta(u); if (t !== turno) return false;
      if (r.libre) { di(caja, 'usuario', 'Está libre. Es tuyo.', 'bien'); return true; }
      sugiere(r.sugerencias); return di(caja, 'usuario', r.motivo || 'Ese usuario ya está en uso.', 'mal', false);
    } catch (e) {
      if (t !== turno) return false; di(caja, 'usuario', 'No pudimos mirarlo ahora. Lo revisamos al guardar.', 'nota'); return true;
    }
  }
  const pronto = () => { clearTimeout(reloj); reloj = setTimeout(mira, 320); };
  caja.addEventListener('input', (e) => {
    const n = e.target.name;
    if (n === 'nombre' && !tocado.apodo) f('apodo').value = limpio('nombre').split(' ')[0].slice(0, 24);
    if (n === 'apodo') tocado.apodo = true;
    if ((n === 'nombre' || n === 'apodo') && !tocado.usuario) { const u = comoUsuario(f('apodo').value); if (u !== f('usuario').value) { f('usuario').value = u; pronto(); } }
    if (n === 'usuario') { tocado.usuario = Boolean(e.target.value); const p = e.target.selectionStart, v = comoUsuario(e.target.value.replace(/^@/, '')); if (v !== e.target.value) { e.target.value = v; e.target.setSelectionRange(p, p); } pronto(); }
    alCambiar({ nombre: limpio('nombre'), apodo: limpio('apodo'), usuario: f('usuario').value });
  });
  sug.addEventListener('click', (e) => { const x = e.target.closest('[data-u]'); if (!x) return; f('usuario').value = x.dataset.u; tocado.usuario = true; mira(); alCambiar({ nombre: limpio('nombre'), apodo: limpio('apodo'), usuario: x.dataset.u }); f('usuario').focus(); });
  if (f('usuario').value) mira();
  return { async lee() {
    const nombre = limpio('nombre'), apodo = limpio('apodo');
    if (!nombre) { di(caja, 'nombre', 'Escribe tu nombre.'); return null; }
    if (apodo.length < 2) { di(caja, 'apodo', 'Escribe cómo quieres que te vean: mínimo 2 letras.'); return null; }
    if (!f('usuario').value) { di(caja, 'usuario', 'Elige tu usuario.'); return null; }
    if (!await mira()) { f('usuario').focus(); return null; }
    return { nombre, apodo, usuario: f('usuario').value };
  } };
}

// ── imagen: los 12 dibujos o la foto ──
export const caras = (x) => h`<div class="caras" role="radiogroup" aria-label="Dibujos">${AVATARES.map((a) => h`<label><input type="radio" name="avatar" value="${a}" class="solo-lector" ${a === x.avatar ? crudo('checked') : ''}>${avatar({ avatar: a }, 72)}<span class="solo-lector">${dibujo(a).nombre}</span></label>`)}</div>
  <div class="botones"><button type="button" class="boton suave" data-foto="elegir">${IMAGEN}<span>${x.foto ? 'Cambiar la foto' : 'Subir una foto'}</span></button>${conRaton() ? '' : h`<button type="button" class="boton suave" data-foto="tomar">${CAMARA}<span>Tomarla</span></button>`}${x.foto ? h`<button type="button" class="boton linea" data-foto="quitar">Quitar la foto</button>` : ''}</div>`;

const LADO = 384, PESO = 180 * 1024, TRABAJO = 1600;
const eligeArchivo = (tomar) => new Promise((r) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; if (tomar) i.capture = 'user'; i.hidden = true; const fin = (f) => { i.remove(); r(f); }; i.addEventListener('change', () => fin(i.files[0] ?? null)); i.addEventListener('cancel', () => fin(null)); document.body.append(i); i.click(); });
async function abreFoto(archivo) { // a un lienzo de trabajo ya derecho (el navegador aplica el giro de la cámara) y sin metadatos
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image(); img.src = url; await img.decode(); const w = img.naturalWidth, a = img.naturalHeight; if (!w || !a) throw new Error('vacía');
    const k = Math.min(1, TRABAJO / Math.max(w, a)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(a * k));
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); return c;
  } catch { throw new Error('No pudimos abrir esa foto. Prueba con otra en JPG o PNG.'); } finally { URL.revokeObjectURL(url); }
}
const aBlob = (c, tipo, q) => new Promise((r) => { c.toBlob(r, tipo, q); });
async function comprime(c) {
  for (const tipo of ['image/webp', 'image/jpeg']) for (const q of [0.86, 0.74, 0.6, 0.45, 0.3]) {
    const b = await aBlob(c, tipo, q); if (b?.type !== tipo) break; // Safari viejo no hace webp: pasa a jpeg
    if (b.size <= PESO) return new Promise((r, j) => { const l = new FileReader(); l.onload = () => r(l.result); l.onerror = j; l.readAsDataURL(b); });
  }
  throw new Error('No pudimos preparar esa foto. Prueba con otra.');
}
const RUMBOS = [['izquierda', 1, 0, 'M19 12H5M11 6l-6 6 6 6'], ['arriba', 0, 1, 'M12 19V5M6 11l6-6 6 6'], ['abajo', 0, -1, 'M12 5v14M6 13l6 6 6-6'], ['derecha', -1, 0, 'M5 12h14M13 6l6 6-6 6']]; // hacia dónde se corre la foto
// Recorte cuadrado (se ve en el círculo): arrastrar, los cuatro botones o las flechas para mover; dos dedos, rueda, barra o + y − para acercar.
function recorta(img) {
  return new Promise((fin) => {
    const d = hoja('Acomoda tu foto', h`<div class="p-entrar-caja p-entrar-foto"><div class="marco" tabindex="0" role="group" aria-label="Tu foto. Muévela con las flechas; acércala o aléjala con más y menos."><canvas></canvas></div>
      <div class="mueve" role="group" aria-label="Mover la foto">${RUMBOS.map(([n, x, y, t]) => h`<button type="button" class="ico" data-mueve="${x},${y}" aria-label="Mover la foto hacia ${/^a/.test(n) ? n : `la ${n}`}">${I(t)}</button>`)}</div>
      <label class="zoom"><span>Acercar</span><input type="range" min="100" max="500" value="100"></label><button type="button" class="boton ancho" data-usa>Usar esta foto</button><p class="nota">Se guarda en pequeño y sin la ubicación ni otros datos que trae la cámara.</p></div>`);
    const marco = d.querySelector('.marco'), lienzo = marco.querySelector('canvas'), barra = d.querySelector('input'), usa = d.querySelector('[data-usa]'), dedos = new Map(), ctx = lienzo.getContext('2d');
    const corto = Math.min(img.width, img.height); let z = 1, cx = img.width / 2, cy = img.height / 2, lado = 0, listo = null;
    const mitad = () => corto / z / 2, porPx = () => (mitad() * 2) / (lado || 1);
    const dibuja = (c, x, n) => { const m = mitad(); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, n, n); x.drawImage(img, cx - m, cy - m, m * 2, m * 2, 0, 0, n, n); };
    const tope = (v, largo) => Math.min(largo - mitad(), Math.max(mitad(), v));
    const pinta = () => { cx = tope(cx, img.width); cy = tope(cy, img.height); if (lienzo.width) dibuja(lienzo, ctx, lienzo.width); barra.value = Math.round(z * 100);
      for (const x of d.querySelectorAll('[data-mueve]')) { const [dx, dy] = x.dataset.mueve.split(',').map(Number); x.setAttribute('aria-disabled', Math.abs(tope(cx + dx, img.width) - cx) + Math.abs(tope(cy + dy, img.height) - cy) < 0.01); } }; // hacia allá ya no hay más foto
    const mueve = (dx, dy, k) => { cx += dx * mitad() * k; cy += dy * mitad() * k; pinta(); };
    const acerca = (nz, px = lado / 2, py = lado / 2) => { nz = Math.min(5, Math.max(1, nz)); const antes = porPx(); z = nz; const k = antes - porPx(); cx += (px - lado / 2) * k; cy += (py - lado / 2) * k; pinta(); }; // lo que está bajo el dedo se queda ahí
    const mide = () => { lado = marco.clientWidth; const n = Math.round(lado * Math.min(3, devicePixelRatio || 1)); if (n && n !== lienzo.width) { lienzo.width = lienzo.height = n; } pinta(); };
    const ro = new ResizeObserver(mide); ro.observe(marco);
    marco.addEventListener('pointerdown', (e) => { marco.setPointerCapture(e.pointerId); dedos.set(e.pointerId, [e.clientX, e.clientY]); });
    marco.addEventListener('pointermove', (e) => {
      const yo = dedos.get(e.pointerId); if (!yo) return; const r = marco.getBoundingClientRect(), otro = [...dedos].find(([i]) => i !== e.pointerId)?.[1];
      if (otro) { const dist = (p) => Math.hypot(p[0] - otro[0], p[1] - otro[1]) || 1, ahoraP = [e.clientX, e.clientY]; acerca((z * dist(ahoraP)) / dist(yo), (ahoraP[0] + otro[0]) / 2 - r.left, (ahoraP[1] + otro[1]) / 2 - r.top); }
      const k = porPx() / (otro ? 2 : 1); cx -= (e.clientX - yo[0]) * k; cy -= (e.clientY - yo[1]) * k; dedos.set(e.pointerId, [e.clientX, e.clientY]); pinta();
    });
    for (const t of ['pointerup', 'pointercancel']) marco.addEventListener(t, (e) => dedos.delete(e.pointerId));
    marco.addEventListener('wheel', (e) => { e.preventDefault(); const r = marco.getBoundingClientRect(); acerca(z * Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    marco.addEventListener('keydown', (e) => {
      const m = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], a = { '+': 1.12, '=': 1.12, '-': 1 / 1.12 }[e.key]; // la foto se corre hacia donde dice la flecha, igual que al arrastrarla
      if (!m && !a) return; e.preventDefault(); if (a) acerca(z * a); else mueve(...m, 0.12);
    });
    d.querySelector('.mueve').addEventListener('click', (e) => { const x = e.target.closest('[data-mueve]'); if (x) mueve(...x.dataset.mueve.split(',').map(Number), 0.2); });
    barra.addEventListener('input', () => acerca(barra.value / 100));
    usa.addEventListener('click', () => ocupado(usa, 'Preparando…', async () => { try { const c = document.createElement('canvas'); c.width = c.height = LADO; dibuja(c, c.getContext('2d'), LADO); listo = await comprime(c); d.close(); } catch (e) { brindis(e.message, { mal: true }); } }));
    d.addEventListener('close', () => { ro.disconnect(); fin(listo); }); marco.focus({ preventScroll: true });
  });
}
// Abre la cámara o los archivos, deja recortar y devuelve la foto lista (data:image/webp;base64,…) o null si se arrepintió.
export async function pideFoto(tomar = false) {
  try { const f = await eligeArchivo(tomar); return f ? await recorta(await abreFoto(f)) : null; } catch (e) { brindis(e.message, { mal: true }); return null; }
}

// ── lo que va escribiendo ── vive en memoria; en esta pestaña se guarda todo menos la clave, por si se recarga.
const GUARDA = 'oddsy2.entrar', FOTO = 'oddsy2.foto';
const nuevo = () => ({ correo: '', clave: '', nombre: '', apodo: '', usuario: '', d: '', m: '', a: '', terminos: false, privacidad: false, promos: false, avatar: AVATARES[Math.floor(Math.random() * AVATARES.length)], foto: null, tocado: {} });
let b = nuevo(); try { b = { ...b, ...JSON.parse(sessionStorage.getItem(GUARDA) || '{}') }; } catch { /* sin almacenamiento */ }
const guarda = (x = {}) => { Object.assign(b, x); try { sessionStorage.setItem(GUARDA, JSON.stringify({ ...b, clave: undefined })); } catch { /* sin espacio: sigue en memoria */ } };
const olvida = () => { b = nuevo(); try { sessionStorage.removeItem(GUARDA); } catch { /* igual */ } };
// Con correo, la cuenta se activa al confirmar, quizá en otra pestaña: la foto espera en este navegador y solo sube a esa cuenta.
const dejaFoto = () => { try { if (b.foto) localStorage.setItem(FOTO, JSON.stringify({ para: b.correo, imagen: b.foto, t: Date.now() })); else localStorage.removeItem(FOTO); } catch { /* no cupo: la sube después desde su cuenta */ } };
async function subeFoto(correo) {
  let x = null; try { x = JSON.parse(localStorage.getItem(FOTO) || 'null'); } catch { /* sin almacenamiento */ }
  const imagen = b.foto ?? (x?.para === correo && Date.now() - x.t < 3 * 864e5 ? x.imagen : null);
  if (!imagen) return; try { await manda('foto', { imagen }); await sesion.carga({ fresco: true }); } catch { brindis('Tu foto no subió. Ponla desde tu cuenta.', { mal: true }); }
  try { localStorage.removeItem(FOTO); } catch { /* igual */ }
}

// ── armazón: a pantalla completa, como la bienvenida ──
let conf = null; // { google, correo }: qué formas de entrar están prendidas
const configura = () => (conf ??= fetch('/api/auth/config', { cache: 'no-store', signal: AbortSignal.timeout(LIMITE_MS) }).then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || 'Las cuentas no están disponibles ahora.'), { status: r.status }); return d; }, (e) => { throw sinRed(e); }).catch((e) => { conf = null; throw e; }));
const LETRA_G = crudo('<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>');
export const botonGoogle = h`<a class="google" href="/api/auth/google">${LETRA_G}<span>Continuar con Google</span></a>`;
const O_CORREO = h`<p class="o"><span>o con tu correo</span></p>`;
const legal = (n, t) => h`<a href="/legal/${n}.html" target="_blank" rel="noopener">${t}</a>`;

export const mural = (filas, n) => h`<div class="mural" aria-hidden="true">${Array.from({ length: filas }, (_, f) => h`<div class="fila">${Array.from({ length: n }, (_, i) => avatar({ avatar: AVATARES[(i + f * 5) % 12] }, 96))}</div>`)}</div>`;
const ficha = () => h`<div class="ficha"><div data-lineas></div><div class="emblema" data-emblema></div><p class="nombre" data-apodo></p><p class="arroba" data-arroba></p></div>`;
function pintaFicha(ent, x) {
  const s = ent.querySelector('.escena'), q = (k) => s.querySelector(`[data-${k}]`); if (!q('emblema')) return; const d = dibujo(x.avatar);
  s.style.setProperty('--fondo', d.fondo); s.style.setProperty('--tinta', d.tinta); ent.style.setProperty('--tinta', d.tinta);
  if (s.dataset.cara !== `${x.avatar}${Boolean(x.foto)}${x.foto?.length ?? 0}`) { s.dataset.cara = `${x.avatar}${Boolean(x.foto)}${x.foto?.length ?? 0}`; q('lineas').innerHTML = cancha(d.deporte); q('emblema').innerHTML = avatar(x, 320); q('emblema').classList.toggle('con-foto', Boolean(x.foto)); if (!quieto()) q('emblema').firstElementChild.animate([{ transform: 'scale(.82) rotate(-10deg)' }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,1.6,.4,1)' }); }
  const n = x.apodo || 'Tu apodo'; q('apodo').textContent = n; q('apodo').style.setProperty('--l', Math.max(5, ...n.split(' ').map((p) => p.length))); q('apodo').classList.toggle('falta', !x.apodo); q('arroba').textContent = `@${x.usuario || 'usuario'}`; q('arroba').classList.toggle('falta', !x.usuario);
}
// escena: 'mural' (antes de saber quién es) o 'ficha'. Devuelve la caja y deja el resto de la página fuera del teclado.
function arma(el, escena, cuerpo, clase = '') {
  const grande = matchMedia('(min-width:900px)').matches;
  el.innerHTML = h`<div class="ent con-${escena} ${clase}"><div class="cima"><a class="marca" href="#hoy" aria-label="Oddsy bet, ir a Hoy"><span class="aro" aria-hidden="true"></span><span>oddsy <b>bet</b></span></a><button type="button" class="ico" data-x aria-label="Cerrar">${EQUIS}</button></div>
    <div class="escena">${escena === 'mural' ? mural(grande ? 7 : 3, grande ? 8 : 7) : ficha()}</div><form class="cuerpo" novalidate>${cuerpo}</form></div>`;
  const ent = el.querySelector('.ent'), f = ent.querySelector('form'); ent.querySelector('[data-x]').addEventListener('click', () => location.replace(tomaVolver()));
  cuida(f, { correo: () => f.querySelector('#c-correo')?.value ?? b.correo ?? '' }); if (escena === 'ficha') pintaFicha(ent, b);
  return { ent, f };
}
const rollo = (dentro, barra) => h`<div class="rollo">${dentro}<p class="aviso" role="alert" data-aviso hidden></p></div>${barra ? h`<div class="barra">${barra}</div>` : ''}`;
const avisa = (f, texto = '') => { const a = f.querySelector('[data-aviso]'); a.textContent = texto; a.hidden = !texto; if (texto) a.scrollIntoView({ block: 'nearest' }); };
// Con la app abierta en varias pantallas: enfocar después de que app.js ponga el foco en la pantalla.
const enfoca = (i) => { if (i && conRaton()) setTimeout(() => { if (i.isConnected) i.focus({ preventScroll: true }); }, 30); };

// ── ya entró: completar, celebrar o volver a donde iba ──
const sigueAqui = () => /^#entrar/.test(location.hash); // si se fue mientras contestaba el servidor, no se le devuelve a la fuerza
async function adentro(el, ctx, { nueva = false } = {}) {
  const y = await sesion.carga({ fresco: true });
  if (!y?.completo) { if (sigueAqui()) location.replace(y ? '#entrar-datos' : '#entrar'); return undefined; }
  ctx.estado.set('mayor', true); // su fecha de nacimiento ya lo dice: no se pregunta otra vez
  const f = subeFoto(y.correo); if (nueva) { await f; const s = sigueAqui() ? fiesta(el, sesion.yo ?? y) : undefined; olvida(); return s; }
  olvida(); brindis(`Hola, ${y.apodo || y.nombre}`); if (sigueAqui()) location.replace(tomaVolver()); return undefined;
}
function fiesta(el, y) {
  const d = dibujo(y.avatar), g = y.gemas ?? {}, saldo = Number(g.saldo ?? 0), hay = g.infinitas || saldo > 0;
  el.innerHTML = h`<div class="ent fiesta" style="--fondo:${d.fondo};--tinta:${d.tinta}"><div class="fondo">${cancha(d.deporte)}</div><div class="lluvia" aria-hidden="true"></div>
    <div class="centro"><div class="emblema ${y.foto ? 'con-foto' : ''}">${avatar(y, 320)}</div><h1 tabindex="-1">Listo, ${y.apodo || y.nombre}</h1>
    ${hay ? h`<p class="total num">${crudo(GEMA)}<b aria-hidden="true">${g.infinitas ? '∞' : num(saldo)}</b><span class="solo-lector">${g.infinitas ? 'Gemas infinitas' : `${num(saldo)} ${saldo === 1 ? 'gema' : 'gemas'}`}</span></p><p class="que">${g.infinitas ? 'Tu cuenta es de Creador: tienes todo abierto.' : 'Con estas gemas empiezas. Sirven para abrir la jugada estrella.'}</p>` : h`<p class="que">Tu cuenta quedó abierta. Predice quién gana y arma tu racha.</p>`}</div>
    <div class="pies"><button type="button" class="boton ancho" data-vamos>Vamos</button>${hay && !g.infinitas ? h`<a class="mas-g" href="#gemas">Cómo funcionan las gemas</a>` : ''}</div></div>`;
  const q = (s) => el.querySelector(s), vamos = q('[data-vamos]'); vamos.addEventListener('click', () => location.replace(tomaVolver())); setTimeout(() => (conRaton() ? vamos : q('h1')).focus({ preventScroll: true }), 40);
  if (hay) { const n = quieto() ? 0 : 18, caja = q('.lluvia'), W = Math.max(innerWidth, innerHeight);
    for (let i = 0; i < n; i++) { caja.insertAdjacentHTML('beforeend', GEMA); const x = caja.lastElementChild, an = (i / n) * 2 * Math.PI + Math.random() * 0.4, r = W * (0.34 + Math.random() * 0.3), dx = Math.cos(an) * r, dy = Math.sin(an) * r, t = 26 + Math.random() * 30; x.style.width = x.style.height = `${t}px`;
      x.animate([{ transform: 'translate(-50%,-50%) scale(0)', opacity: 1 }, { transform: `translate(calc(-50% + ${dx * 0.8}px),calc(-50% + ${dy * 0.8}px)) rotate(${dx > 0 ? 80 : -80}deg) scale(1)`, opacity: 1, offset: 0.6 }, { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy + W * 0.28}px)) rotate(${dx > 0 ? 200 : -200}deg) scale(.7)`, opacity: 0 }], { duration: 1500 + Math.random() * 700, delay: 180 + Math.random() * 180, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'both' }); }
    if (!g.infinitas && !quieto()) { const c = q('.total b'), t0 = performance.now() + 350, paso = (t) => { if (!c.isConnected) return; const k = Math.min(1, Math.max(0, (t - t0) / 900)); c.textContent = num(Math.round(saldo * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(paso); }; c.textContent = '0'; requestAnimationFrame(paso); } }
  return undefined;
}

// ── pasos para crear la cuenta o completar el perfil ──
const PASOS = {
  clave: { titulo: 'Crea tu cuenta', html: (c) => h`<h1>Crea tu cuenta</h1><p class="cuento">Gratis y solo para mayores de 18 años.</p>${c.google ? h`${botonGoogle}${O_CORREO}` : ''}${campoCorreo(b.correo)}${campoClave({ nueva: true, valor: b.clave })}<p class="al-pie">¿Ya tienes cuenta? <a href="#entrar">Entra</a></p>`,
    lee(f) { const correo = f.correo.value.trim().toLowerCase(), clave = f.clave.value, r = revisaClave(clave, correo); guarda({ correo, clave }); if (!CORREO.test(correo)) return di(f, 'correo', correo ? 'Revisa el correo: algo no cuadra.' : 'Escribe tu correo.'); return r.ok || di(f, 'clave', clave ? r.texto : 'Escribe una clave.'); },
    listo: () => CORREO.test(b.correo) && revisaClave(b.clave, b.correo).ok },
  quien: { titulo: '¿Cómo te dicen?', html: () => h`<h1>¿Cómo te dicen?</h1>${camposQuien(b)}`,
    vive(caja, f, ent) { this.quien = vivoQuien(caja, { tocado: b.tocado, alCambiar: (x) => { guarda(x); pintaFicha(ent, b); } }); },
    async lee() { const x = await this.quien.lee(); if (x) guarda(x); return Boolean(x); }, listo: () => b.nombre && b.apodo.length > 1 && USUARIO.test(b.usuario) },
  edad: { titulo: 'Tu fecha de nacimiento', html: (c, y) => h`${y?.nacimiento ? h`<h1>Danos tu permiso</h1>` : h`<h1>¿Cuándo naciste?</h1><fieldset class="campo fecha" data-campo="fecha"><legend>Tu fecha no la ve nadie más.</legend><span class="tres">${[['d', 'Día', 'DD', 'bday-day', 2], ['m', 'Mes', 'MM', 'bday-month', 2], ['a', 'Año', 'AAAA', 'bday-year', 4]].map(([n, t, p, auto, largo]) => h`<label><span>${t}</span><input id="c-${n}" name="${n}" value="${b[n]}" inputmode="numeric" pattern="[0-9]*" autocomplete="${auto}" placeholder="${p}" maxlength="${largo}" aria-describedby="d-fecha" class="num" enterkeyhint="next"></label>`)}</span><p class="dice" id="d-fecha" data-ayuda="" aria-live="polite"></p></fieldset>`}
      <div class="permisos">${[['terminos', h`Tengo 18 años o más y acepto los ${legal('terminos', 'Términos')}.`], ['privacidad', h`Autorizo el uso de mis datos según la ${legal('privacidad', 'Política de privacidad')}.`], ['promos', h`Quiero recibir novedades y promociones por correo. Es opcional.`]].map(([n, t]) => h`<label class="permiso" data-campo="${n}"><input type="checkbox" name="${n}" ${b[n] ? crudo('checked') : ''}><span class="cuadro">${CHULO}</span><span>${t}<span class="dice" data-ayuda=""></span></span></label>`)}</div>`,
    vive(caja, f, ent, y, boton) {
      caja.addEventListener('change', (e) => { if (e.target.type === 'checkbox') { guarda({ [e.target.name]: e.target.checked }); if (e.target.checked) di(f, e.target.name); } });
      if (y?.nacimiento) return; const tres = ['d', 'm', 'a'].map((n) => f[n]);
      const mira = () => { guarda({ d: f.d.value, m: f.m.value, a: f.a.value }); const r = leeFecha(b.d, b.m, b.a); di(f, 'fecha', r.estado === 'falta' ? '' : r.texto, { ok: 'bien', menor: 'menor', mal: 'mal' }[r.estado], false); boton.disabled = r.estado === 'menor'; return r; };
      tres.forEach((i, k) => {
        i.addEventListener('input', () => { const v = i.value.replace(/\D/g, ''); i.value = v; const lleno = v.length >= i.maxLength || (k === 0 && v > 3) || (k === 1 && v > 1); if (lleno && tres[k + 1] && document.activeElement === i) { if (v.length === 1) i.value = `0${v}`; tres[k + 1].focus(); tres[k + 1].select(); } mira(); }); // escribir 15031994 de corrido llena los tres
        i.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !i.value && k) { e.preventDefault(); tres[k - 1].focus(); } if ((e.key === '/' || e.key === '-' || e.key === ' ') && i.value && tres[k + 1]) { e.preventDefault(); tres[k + 1].focus(); } });
        i.addEventListener('paste', (e) => { const t = e.clipboardData.getData('text').trim(), x = t.match(/^(\d{1,2})\D+(\d{1,2})\D+(\d{4})$/), y2 = t.match(/^(\d{4})-(\d\d)-(\d\d)$/); if (!x && !y2) return; e.preventDefault(); [f.d.value, f.m.value, f.a.value] = x ? x.slice(1) : [y2[3], y2[2], y2[1]]; mira(); f.a.focus(); });
      });
      if (b.a) mira();
    },
    lee(f, y) {
      if (!y?.nacimiento) { const r = leeFecha(f.d.value, f.m.value, f.a.value); if (r.estado !== 'ok') { di(f, 'fecha', r.estado === 'falta' ? 'Escribe el día, el mes y el año.' : r.texto, r.estado === 'menor' ? 'menor' : 'mal', false); (f.d.value ? f.m.value ? f.a : f.m : f.d).focus(); return false; } }
      return ['terminos', 'privacidad'].every((n) => f[n].checked || di(f, n, 'Hace falta para abrir tu cuenta.'));
    }, listo: (y) => (y?.nacimiento || leeFecha(b.d, b.m, b.a).estado === 'ok') && b.terminos && b.privacidad },
  imagen: { titulo: 'Elige tu imagen', html: () => h`<h1>Elige tu imagen</h1><div data-caras>${caras(b)}</div><p class="nota">Tu foto solo la ves tú. En la Tabla de la gente sale el dibujo.</p>`,
    vive(paso, f, ent) {
      const caja = paso.querySelector('[data-caras]');
      caja.addEventListener('change', (e) => { if (e.target.name === 'avatar') { const habia = b.foto; guarda({ avatar: e.target.value, foto: null }); pintaFicha(ent, b); if (habia) repinta(caja, caras(b)); } });
      caja.addEventListener('click', async (e) => { const x = e.target.closest('[data-foto]')?.dataset.foto; if (!x) return; const foto = x === 'quitar' ? null : await pideFoto(x === 'tomar'); if (x !== 'quitar' && !foto) return; guarda({ foto }); if (!caja.isConnected) return; repinta(caja, caras(b)); pintaFicha(ent, b); });
    }, lee: () => true, listo: () => true },
};
// Un rechazo del servidor vuelve al paso y al campo que toca, con lo demás intacto.
const CAMPO = { email: ['clave', 'correo'], password: ['clave', 'clave'], username: ['quien', 'usuario'], nombre: ['quien', 'nombre'], apodo: ['quien', 'apodo'], nacimiento: ['edad', 'fecha'], terminos: ['edad', 'terminos'] };

function asistente(el, ctx, c, { modo, lista, y = null, pide }) {
  // Solo se puede saltar hasta el primer paso sin llenar (al recargar se pierde la clave: vuelve al paso 1 con el correo puesto).
  const primero = lista.findIndex((n) => !PASOS[n].listo(y)), k = Math.max(0, Math.min((pide || 1) - 1, primero < 0 ? lista.length - 1 : primero)); let i = k;
  const { ent, f } = arma(el, 'ficha', h`<div class="avance" aria-hidden="true">${lista.map(() => h`<i></i>`)}</div><p class="solo-lector" aria-live="polite" data-paso></p>${rollo(h`<div data-contenido></div>`, h`<button type="button" class="boton suave atras" data-atras aria-label="Paso anterior">${ATRAS}</button><button type="submit" class="boton" data-sigue></button>`)}`, 'pasos');
  const q = (s) => ent.querySelector(s), sigue = q('[data-sigue]'), atras = q('[data-atras]'), liga = (n) => `#entrar-${modo}${n ? `-${n + 1}` : ''}`;
  if (liga(i) !== location.hash) history.replaceState(null, '', liga(i));
  let paso = null;
  function pinta(foco) {
    const caja = document.createElement('div'); caja.dataset.contenido = ''; caja.className = 'paso'; // caja nueva en cada paso: los oídos del anterior se van con él
    paso = PASOS[lista[i]]; caja.innerHTML = paso.html(c, y); q('[data-contenido]').replaceWith(caja); avisa(f);
    ent.dataset.paso = lista[i]; atras.hidden = !i; sigue.disabled = false; sigue.textContent = i < lista.length - 1 ? 'Seguir' : modo === 'crear' ? 'Crear mi cuenta' : 'Listo';
    ent.querySelectorAll('.avance i').forEach((x, n) => x.classList.toggle('hecho', n <= i)); q('[data-paso]').textContent = `Paso ${i + 1} de ${lista.length}: ${paso.titulo}`; document.title = `${paso.titulo} · Oddsy Bet`; q('.rollo').scrollTop = 0;
    paso.vive?.(caja, f, ent, y, sigue); cuidaClave(); if (foco) (caja.querySelector('input:not([type=radio]):not([type=checkbox])') ?? caja.querySelector(':checked') ?? sigue).focus({ preventScroll: true });
  }
  const cuidaClave = () => { const p = f.clave; if (p?.value) p.dispatchEvent(new Event('input', { bubbles: true })); };
  f.addEventListener('input', () => { if (f.correo) b.correo = f.correo.value.trim().toLowerCase(); if (f.clave) b.clave = f.clave.value; });
  const ve = (n, foco = true) => { i = n; history.pushState({ paso: n }, '', liga(n)); pinta(foco); }; // sin recargar la pantalla: el teclado del celular no se cierra
  atras.addEventListener('click', () => { if (history.state?.paso) history.back(); else { history.replaceState(null, '', liga(i - 1)); i--; pinta(true); } });
  f.addEventListener('submit', (e) => {
    e.preventDefault(); if (sigue.disabled) return; avisa(f); if (f.clave) f.clave.type = 'password'; const ultimo = i === lista.length - 1;
    ocupado(sigue, ultimo ? (modo === 'crear' ? 'Creando…' : 'Guardando…') : 'Un momento…', async () => {
      try {
        if (!await paso.lee(f, y) || !el.isConnected) return; guarda();
        if (!ultimo) { ve(i + 1); return; }
        const datos = { username: b.usuario, nombre: b.nombre, apodo: b.apodo, birthdate: y?.nacimiento ?? leeFecha(b.d, b.m, b.a).iso, acceptTerms: b.terminos, acceptPrivacy: b.privacidad, marketing: b.promos, avatar: b.avatar };
        if (modo === 'crear') { const r = await auth('signup', { email: b.correo, password: b.clave, ...datos }); if (r.confirm) { dejaFoto(); location.hash = '#entrar-revisa'; return; } } else await auth('profile', datos);
        await adentro(el, ctx, { nueva: true });
      } catch (x) {
        const d = CAMPO[x.datos?.campo], n = d ? lista.indexOf(d[0]) : -1; vistos.clear(); if (x.code === 'sesion') { location.replace('#entrar'); brindis(x.message, { mal: true }); return; }
        if (n >= 0) { if (n !== i) ve(n, false); di(f, d[1], x.message); } else avisa(f, x.message);
      }
    }).then(() => { if (sigue.isConnected && paso) { sigue.textContent = i < lista.length - 1 ? 'Seguir' : modo === 'crear' ? 'Crear mi cuenta' : 'Listo'; sigue.disabled = lista[i] === 'edad' && !y?.nacimiento && leeFecha(b.d, b.m, b.a).estado === 'menor'; } });
  });
  pinta(false); enfoca(f.querySelector('.paso input:not([type=radio]):not([type=checkbox])'));
}

// ── vistas sueltas ──
const correoWeb = (c) => { const d = c.split('@')[1] ?? ''; return /^(gmail|googlemail)\./.test(d) ? ['Abrir Gmail', 'https://mail.google.com/'] : /^(hotmail|outlook|live|msn)\./.test(d) ? ['Abrir Outlook', 'https://outlook.live.com/mail/'] : /^(yahoo|ymail)\./.test(d) ? ['Abrir Yahoo', 'https://mail.yahoo.com/'] : /^(icloud|me|mac)\.com$/.test(d) ? ['Abrir iCloud', 'https://www.icloud.com/mail'] : null; };
// Botón de reenviar con cuenta atrás: ni lluvia de correos ni topes del servidor.
function reenvia(boton, ruta, cuerpo, f, desde = 0) {
  const base = boton.textContent; let reloj = 0;
  const cuenta = (s) => { clearInterval(reloj); const fin = Date.now() + s * 1000, pinta = () => { const q = Math.ceil((fin - Date.now()) / 1000); boton.disabled = q > 0; boton.textContent = q > 0 ? `${base} en ${q} s` : base; if (q <= 0) clearInterval(reloj); }; reloj = setInterval(pinta, 500); pinta(); };
  if (desde) cuenta(desde);
  boton.addEventListener('click', async () => { boton.disabled = true; avisa(f); try { await auth(ruta, cuerpo()); brindis('Listo, va otro correo en camino'); cuenta(60); } catch (e) { boton.disabled = false; avisa(f, e.message); } });
  return () => clearInterval(reloj);
}
const VISTAS = {
  async entrar(el, ctx, c, { aviso = '', titulo = 'Entra a Oddsy' } = {}) {
    const { f } = arma(el, 'mural', rollo(h`<h1>${titulo}</h1><p class="cuento">${aviso || 'Gratis y solo para mayores de 18 años.'}${c.correo ? '' : ' Si es tu primera vez, con eso creas tu cuenta.'}</p>${c.google ? h`${botonGoogle}${c.correo ? O_CORREO : ''}` : ''}${c.correo ? h`${campoCorreo(b.correo)}${campoClave()}<a class="olvide" href="#entrar-olvide">Olvidé mi clave</a><button type="submit" class="boton ancho">Entrar</button>` : ''}
      ${c.correo ? h`<a class="boton linea ancho" href="#entrar-crear">Crear cuenta gratis</a>` : ''}${aviso ? h`<p class="nota">Solo para mayores de 18 años.</p>` : ''}`));
    enfoca(f.correo && (f.correo.value ? f.clave : f.correo));
    f.addEventListener('submit', (e) => {
      e.preventDefault(); if (!f.correo) return; avisa(f); f.clave.type = 'password'; const correo = f.correo.value.trim().toLowerCase(), clave = f.clave.value; b.correo = correo;
      if (!CORREO.test(correo)) return void di(f, 'correo', correo ? 'Revisa el correo: algo no cuadra.' : 'Escribe tu correo.'); if (!clave) return void di(f, 'clave', 'Escribe tu clave.');
      ocupado(f.querySelector('[type=submit]'), 'Entrando…', async () => { try { await auth('login', { email: correo, password: clave }); await adentro(el, ctx); } catch (x) { if (x.code === 'confirmar') { guarda({ correo, clave }); location.hash = '#entrar-revisa'; brindis('Primero confirma tu correo'); return; } if (x.status === 400) di(f, 'clave', `${x.message} Si nunca creaste cuenta en Oddsy, ${c.google ? 'entra con Google o ' : ''}créala abajo.`); else avisa(f, x.message); } });
    });
  },
  crear: (el, ctx, c, { n }) => asistente(el, ctx, c, { modo: 'crear', lista: ['clave', 'quien', 'edad', 'imagen'], pide: n }),
  async datos(el, ctx, c, { n }) {
    const y = sesion.yo ?? await sesion.carga({ fresco: true }); if (!y) { location.replace('#entrar'); return undefined; } if (y.completo) { location.replace('#cuenta'); return undefined; } // sin red lanza y sale «Reintentar»: no se le dice que entre a quien ya entró
    if (b.correo && b.correo !== y.correo) olvida(); // lo que quedó escrito era de otra persona
    const falta = new Set(y.falta ?? []), tiene = (...x) => x.some((v) => falta.has(v)), nombre = b.nombre || y.nombre || '', apodo = b.apodo || y.apodo || nombre.split(' ')[0].slice(0, 24);
    guarda({ correo: y.correo, nombre, apodo, usuario: b.usuario || y.username || comoUsuario(apodo), ...(y.username && y.avatar && { avatar: y.avatar }) });
    return asistente(el, ctx, c, { modo: 'datos', y, pide: n, lista: [tiene('username', 'nombre', 'apodo') && 'quien', (!y.nacimiento || tiene('nacimiento', 'terminos', 'privacidad', 'birthdate')) && 'edad', 'imagen'].filter(Boolean) });
  },
  async revisa(el, ctx) {
    if (!b.correo) { location.replace('#entrar'); return undefined; }
    const web = correoWeb(b.correo), { f } = arma(el, 'ficha', rollo(h`<h1>Te falta un toque</h1><p class="cuento">Te escribimos a <b>${b.correo}</b>. Abre ese correo y toca el botón para confirmar que es tuyo.</p>${web ? h`<a class="boton ancho" href="${web[1]}" target="_blank" rel="noopener">${web[0]}</a>` : ''}
      <button type="submit" class="boton ${web ? 'suave' : ''} ancho">Ya lo confirmé</button><button type="button" class="boton linea ancho" data-otro>Reenviar</button>
      <p class="nota">¿No llega? Mira en correo no deseado. Si ya tenías cuenta con ese correo, <a href="#entrar">entra con tu clave</a> o <a href="#entrar-olvide">pide una nueva</a>. ¿Lo escribiste mal? <a href="#entrar-crear">Corrígelo</a>.</p>`));
    const quita = reenvia(f.querySelector('[data-otro]'), 'resend', () => ({ email: b.correo }), f, 45); let vivo = true, mirando = false;
    // Si confirmó en otra pestaña de este navegador, la sesión ya está: al volver aquí se entra solo.
    const mira = async () => { if (!vivo || mirando || document.visibilityState !== 'visible') return; mirando = true; try { if (await sesion.carga({ fresco: true }) && vivo) { vivo = false; await adentro(el, ctx, { nueva: true }); } } catch { vivo = true; /* sin red: se intenta al volver otra vez */ } mirando = false; };
    document.addEventListener('visibilitychange', mira); addEventListener('focus', mira);
    f.addEventListener('submit', (e) => { e.preventDefault(); avisa(f); if (!b.clave) { location.hash = '#entrar'; return; }
      ocupado(f.querySelector('[type=submit]'), 'Mirando…', async () => { try { await auth('login', { email: b.correo, password: b.clave }); vivo = false; await adentro(el, ctx, { nueva: true }); } catch (x) { avisa(f, x.code === 'confirmar' ? 'Todavía no aparece confirmado. Abre el correo y toca el botón.' : x.status === 400 ? 'Con esa clave no entra. Si ya tenías cuenta con ese correo, usa la clave de antes o pide una nueva.' : x.message); } }); });
    return () => { vivo = false; quita(); document.removeEventListener('visibilitychange', mira); removeEventListener('focus', mira); };
  },
  async olvide(el) {
    const { f } = arma(el, 'mural', rollo(h`<h1>Pon una clave nueva</h1><p class="cuento">Escribe tu correo y te mandamos un enlace para cambiarla.</p>${campoCorreo(b.correo, { enterkeyhint: 'send' })}<button type="submit" class="boton ancho">Mandar el enlace</button><p class="al-pie"><a href="#entrar">Volver a entrar</a></p>`)); enfoca(f.correo); let quita = null;
    f.addEventListener('submit', (e) => { e.preventDefault(); avisa(f); const correo = f.correo?.value.trim().toLowerCase(); if (!correo || !CORREO.test(correo)) return void di(f, 'correo', correo ? 'Revisa el correo: algo no cuadra.' : 'Escribe tu correo.'); b.correo = correo;
      ocupado(f.querySelector('[type=submit]'), 'Mandando…', async () => { try { await auth('recover', { email: correo }); } catch (x) { avisa(f, x.message); return; }
        const web = correoWeb(correo); f.innerHTML = rollo(h`<h1 tabindex="-1">Mira tu correo</h1><p class="cuento">Si hay una cuenta con <b>${correo}</b>, ya va el enlace para poner la clave nueva. Ábrelo en este mismo ${conRaton() ? 'computador' : 'celular'}.</p>${web ? h`<a class="boton ancho" href="${web[1]}" target="_blank" rel="noopener">${web[0]}</a>` : ''}<button type="button" class="boton ${web ? 'linea' : 'suave'} ancho" data-otro>Reenviar</button><p class="nota">¿No llega? Mira en correo no deseado.</p><p class="al-pie"><a href="#entrar">Volver a entrar</a></p>`);
        f.querySelector('h1').focus({ preventScroll: true }); quita = reenvia(f.querySelector('[data-otro]'), 'recover', () => ({ email: correo }), f, 45); }); });
    return () => quita?.();
  },
  async nueva(el, ctx) {
    const y = await sesion.carga({ fresco: true }); if (!y) { location.replace('#entrar-error-enlace'); return; }
    const { f } = arma(el, 'mural', rollo(h`<h1>Tu clave nueva</h1><p class="cuento">Es para <b>${y.correo}</b>. Al guardarla se cierran tus otras sesiones.</p>${deQuienEs(y.correo)}${campoClave({ nueva: true, etiqueta: 'Clave nueva' })}<button type="submit" class="boton ancho">Guardar y entrar</button>`)); b.correo = y.correo; enfoca(f.clave);
    f.addEventListener('submit', (e) => { e.preventDefault(); avisa(f); f.clave.type = 'password'; const r = revisaClave(f.clave.value, y.correo); if (!r.ok) return void di(f, 'clave', f.clave.value ? r.texto : 'Escribe una clave.');
      ocupado(f.querySelector('[type=submit]'), 'Guardando…', async () => { try { await auth('password', { password: f.clave.value }); await adentro(el, ctx); } catch (x) { if (x.code === 'sesion') location.replace('#entrar-error-enlace'); else if (x.status === 400) di(f, 'clave', x.message); else avisa(f, x.message); } }); });
  },
  listo: (el, ctx) => adentro(el, ctx),
  async confirmado(el, ctx, c) { if (await sesion.carga({ fresco: true })) return adentro(el, ctx, { nueva: true }); return VISTAS['confirmado-otro'](el, ctx, c); },
  'confirmado-otro': (el, ctx, c) => VISTAS.entrar(el, ctx, c, { titulo: 'Correo confirmado', aviso: `Ya puedes entrar en este ${conRaton() ? 'computador' : 'celular'} con tu clave.` }),
  'error-google': (el, ctx, c) => VISTAS.entrar(el, ctx, c, { titulo: 'No entraste con Google', aviso: `La entrada se quedó a medias o se canceló. Prueba otra vez${c.correo ? ' o entra con tu correo' : ''}.` }),
  async 'error-enlace'(el) {
    const { f } = arma(el, 'mural', rollo(h`<h1>Ese enlace ya no sirve</h1><p class="cuento">Se vence con el tiempo y se usa una sola vez. Si ya confirmaste tu correo, entra normal.</p><a class="boton ancho" href="#entrar">Entrar</a><a class="boton suave ancho" href="#entrar-olvide">Pedir otro para cambiar la clave</a>
      <p class="o"><span>¿Era para confirmar tu correo?</span></p>${campoCorreo(b.correo, { enterkeyhint: 'send' })}<button type="submit" class="boton linea ancho">Mandar otra confirmación</button>`));
    f.addEventListener('submit', (e) => { e.preventDefault(); avisa(f); const correo = f.correo.value.trim().toLowerCase(); if (!CORREO.test(correo)) return void di(f, 'correo', correo ? 'Revisa el correo: algo no cuadra.' : 'Escribe tu correo.');
      ocupado(f.querySelector('[type=submit]'), 'Mandando…', async () => { try { await auth('resend', { email: correo }); guarda({ correo, clave: '' }); location.hash = '#entrar-revisa'; } catch (x) { avisa(f, x.message); } }); });
  },
};
const TITULO = { crear: 'Crea tu cuenta', datos: 'Completa tu perfil', revisa: 'Confirma tu correo', olvide: 'Clave olvidada', nueva: 'Clave nueva' };
const parte = (param = '') => { const m = param.match(/^(crear|datos)-(\d)$/), v = m ? m[1] : param; return { v: Object.hasOwn(VISTAS, v) && v ? v : 'entrar', n: m ? Number(m[2]) : 1 }; };

export default {
  titulo: (param) => TITULO[parte(param).v] ?? 'Entrar',
  async render(el, ctx) {
    const { v, n } = parte(ctx.param); let fuera = [];
    const tapa = () => { fuera = [...document.querySelectorAll('.arriba,.nav,.marca-lado,.pie')]; fuera.forEach((x) => { x.inert = true; }); }; // esta pantalla tapa el armazón: que tampoco se llegue con el teclado. Solo cuando ya hay algo que mostrar: mientras espera, la barra sigue sirviendo
    // La caja ocupa lo que deja ver el teclado del celular: el botón de seguir queda siempre a la mano.
    const vv = globalThis.visualViewport, mide = () => { const e = el.querySelector('.ent'); if (!e || !vv || vv.scale > 1.01) return; e.style.setProperty('--alto', `${Math.round(vv.height)}px`); e.style.setProperty('--sube', `${Math.round(vv.offsetTop)}px`); e.classList.toggle('teclado', vv.height < 520); };
    vv?.addEventListener('resize', mide); vv?.addEventListener('scroll', mide); const ojo = new MutationObserver(mide); ojo.observe(el, { childList: true });
    const cierra = () => { fuera.forEach((x) => { x.inert = false; }); vv?.removeEventListener('resize', mide); vv?.removeEventListener('scroll', mide); ojo.disconnect(); };
    try {
      let c; const y = await sesion.carga(); if (!sigueAqui()) return cierra; // con la sesión abierta, entrar o crear no tienen sentido
      if (y && ['entrar', 'crear', 'revisa', 'olvide', 'error-google', 'error-enlace', 'confirmado-otro'].includes(v)) { location.replace(y.completo ? '#cuenta' : '#entrar-datos'); return cierra; }
      try { c = await configura(); if (!c.google && !c.correo) throw Object.assign(new Error('Las cuentas no están disponibles ahora.'), { status: 503 }); } catch (e) {
        if (!sigueAqui()) return cierra; tapa(); const { f } = arma(el, 'mural', rollo(h`<h1>Ahora no se puede entrar</h1><p class="cuento">${e.message}${e.red ? '' : ' Mientras tanto, puedes ver las jugadas sin cuenta.'}</p><button type="submit" class="boton ancho">Reintentar</button><a class="boton suave ancho" href="#hoy">Ver las jugadas de hoy</a>`)); f.addEventListener('submit', (x) => { x.preventDefault(); dispatchEvent(new HashChangeEvent('hashchange')); }); mide(); return cierra;
      }
      if (!sigueAqui()) return cierra; tapa(); const s = await VISTAS[!c.correo && ['crear', 'revisa', 'olvide', 'error-enlace'].includes(v) ? 'entrar' : v](el, ctx, c, { n }); mide(); return () => { cierra(); if (typeof s === 'function') s(); };
    } catch (e) { cierra(); throw e; }
  },
};

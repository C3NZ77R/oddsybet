// «¿Quién gana?»: los botones para elegir en cualquier partido (Hoy, Partido, Predice).
//   h`${voto(partido)}` ya sale pintado con lo que la persona eligió; el clic lo oye el documento (iniciaVotos, una vez, app.js),
//   así que sirve aunque la pantalla se pinte después. Clases: 'compacto' (fila baja para listas), 'grande' (columnas altas:
//   va sobre un fondo var(--campo)), 'sin-titulo'.
//   Avisa con document 'oddsy:voto' → detail { clave, lado, fase: 'elige' | 'queda' | 'falla' | 'empezo', error? }.
import { h, crudo, escudo, pct, cuando, ahora, brindis } from './base.js';
import { sesion, trae, manda, exige } from './sesion.js';

const juegos = new Map(), // clave → último partido pintado
  ve = new Map(), // clave → lado que se muestra (cambia al instante)
  queda = new Map(), // clave → lado que confirmó el servidor
  cerro = new Map(), // clave → 'ganada' | 'perdida' | 'nula'
  gente = new Map(), // clave → votos de todos, solo si el servidor los da
  cola = new Map(); // clave → envío en curso: los cambios rápidos salen en orden
const LADOS = ['local', 'empate', 'visitante'];
export const eleccion = (clave) => ve.get(clave) ?? null;
export const corto = (e) => e?.corto || e?.nombre || '';
const nombre = (g, l) => (l === 'empate' ? 'Empate' : corto(g[l]));
const lados = (g) => (g.deporte === 'futbol' ? LADOS : ['local', 'visitante']);
export const fase = (g) => (g.estado === 'final' || g.estado === 'aplazado' ? g.estado : g.estado === 'vivo' || Date.parse(g.inicio) <= ahora() ? 'vivo' : 'abierto');
// Quién ganó, solo cuando el marcador no deja dudas. «Con prórroga», «Por penales» (el fútbol cuenta a los 90 minutos),
// «Por retiro» y «Sin resultado» los decide el servidor al cerrarlo.
export function gano(g) {
  const a = g.local?.puntos, b = g.visitante?.puntos;
  if (g.estado !== 'final' || a == null || b == null || (g.detalle && !(g.deporte === 'basket' && /pr[oó]rroga/i.test(g.detalle)))) return null;
  return a > b ? 'local' : b > a ? 'visitante' : g.deporte === 'futbol' ? 'empate' : null;
}
// → { tono, texto }: lo que pasó con lo que eligió la persona
export function resumen(g) {
  const f = fase(g), m = ve.get(g.clave), con = m === 'empate' ? 'por el empate' : m ? `con ${nombre(g, m)}` : '';
  if (f === 'abierto') return m ? { tono: 'mio', texto: `Vas ${con}. Puedes cambiar hasta que empiece: ${cuando(g.inicio)}` } : { tono: '', texto: `Elige antes de que empiece: ${cuando(g.inicio)}` };
  if (f === 'vivo') return m ? { tono: 'mio', texto: `Ya empezó y vas ${con}.` } : { tono: '', texto: 'Ya empezó. Se elige antes del inicio.' };
  if (f === 'aplazado') return { tono: '', texto: m ? `Se aplazó. Ibas ${con}.` : 'Se aplazó.' };
  const w = gano(g), c = cerro.get(g.clave) ?? (m && w ? (m === w ? 'ganada' : 'perdida') : null), fue = !w ? '' : w === 'empate' ? 'quedaron empatados' : `ganó ${nombre(g, w)}`;
  if (m && c === 'nula') return { tono: 'nula', texto: `Este no contó. Ibas ${con}.` };
  if (m && c) return { tono: c === 'ganada' ? 'si' : 'no', texto: `${c === 'ganada' ? 'Acertaste' : 'Fallaste'}${fue ? `: ${fue}` : ''}.` };
  return { tono: '', texto: m ? `Terminó. Ibas ${con}.` : fue ? `Terminó: ${fue}.` : 'Terminó.' };
}

const SI = '<path d="m5 12.5 4.5 4.5L19 7.5"/>', NO = '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>';
const marca = (x) => crudo(`<svg class="voto-m" viewBox="0 0 24 24" aria-hidden="true">${x}</svg>`);
const IGUAL = crudo('<svg class="voto-x" viewBox="0 0 48 48" aria-hidden="true"><path d="M14 19h20M14 29h20"/></svg>');
const parteDe = (g, l) => { const v = gente.get(g.clave); return v?.total ? `${pct((v[l] ?? 0) / v.total)} de la gente` : ''; };
const etiqueta = (g, l) => [l === 'empate' ? 'Empatan' : `Gana ${g[l]?.nombre ?? corto(g[l])}`, g.gana?.[l] != null && `nuestra estimación ${pct(g.gana[l])}`, parteDe(g, l)].filter(Boolean).join(', ');
const T = { grande: 54, compacto: 30 };
function lado(g, l, clase, f, m, w) {
  const n = nombre(g, l), p = g.gana?.[l], t = clase.includes('grande') ? T.grande : clase.includes('compacto') ? T.compacto : 42, mio = m === l;
  const dentro = h`${l === 'empate' ? IGUAL : escudo(g[l], t)}<b class="voto-n ${/\S{12,}/.test(n) ? 'l' : ''}" data-s="${g[l]?.abbr ?? ''}">${n}</b>${p == null ? '' : h`<span class="voto-p num">${Math.round(p * 100)}<i>%</i></span>`}<small class="voto-g">${parteDe(g, l)}</small>`;
  const st = p == null ? '' : `--p:${(+p).toFixed(3)}`;
  return f === 'abierto' ? h`<button type="button" class="voto-lado ${l}" style="${st}" data-voto="${l}" aria-pressed="${String(mio)}" aria-label="${etiqueta(g, l)}">${dentro}${marca(SI)}</button>`
    : h`<div class="voto-lado ${l} ${mio ? 'mio' : ''} ${w === l ? 'gano' : ''}" style="${st}">${dentro}${mio || w === l ? marca(w && w !== l ? NO : SI) : ''}</div>`;
}
const pieDe = (g) => { const r = resumen(g), v = gente.get(g.clave); return h`<p class="voto-pie ${r.tono}">${r.texto}${v?.total ? h` <span>Eligieron ${v.total.toLocaleString('es-CO')} personas.</span>` : ''}</p>`; };
const cuerpo = (g, clase) => { const f = fase(g), m = ve.get(g.clave), w = gano(g);
  return h`<p class="voto-t"><b>¿Quién gana?</b>${g.gana ? h`<small>El % es nuestra estimación</small>` : ''}</p><div class="voto-lados">${lados(g).map((l) => lado(g, l, clase, f, m, w))}</div>${pieDe(g)}`; };

export function voto(g, clase = '') {
  juegos.set(g.clave, g); traeMios();
  if (location.hash === `#partido-${g.clave}`) traeGente(g.clave);
  return h`<div class="voto dep-${g.deporte} ${lados(g).length > 2 ? 'tres' : 'dos'} ${clase}" role="group" aria-label="¿Quién gana? ${g.local.nombre} contra ${g.visitante.nombre}, ${cuando(g.inicio)}" data-voto-partido="${g.clave}" data-voto-clase="${clase}" data-fase="${fase(g)}" data-elegido="${ve.has(g.clave)}">${cuerpo(g, clase)}</div>`;
}
const cajas = (clave) => [...document.querySelectorAll('.voto')].filter((c) => !clave || c.dataset.votoPartido === clave);
// Si sigue abierto se cambia lo justo (así no se pierde el foco ni la animación); si cambió de fase, se rehace.
function repinta(clave) {
  for (const c of cajas(clave)) {
    const g = juegos.get(c.dataset.votoPartido); if (!g) continue;
    const f = fase(g), m = ve.get(g.clave), igual = f === 'abierto' && c.dataset.fase === f;
    c.dataset.fase = f; c.dataset.elegido = Boolean(m);
    if (!igual) { c.innerHTML = cuerpo(g, c.dataset.votoClase); continue; }
    for (const b of c.querySelectorAll('[data-voto]')) { b.setAttribute('aria-pressed', String(b.dataset.voto === m)); b.setAttribute('aria-label', etiqueta(g, b.dataset.voto)); b.querySelector('.voto-g').textContent = parteDe(g, b.dataset.voto); }
    c.querySelector('.voto-pie').outerHTML = pieDe(g);
  }
}

// Lo ya elegido: una sola petición para toda la app, y se repite si pasaron 3 minutos.
let pidio = 0, quien = null;
function traeMios() {
  if (!sesion.lista || Date.now() - pidio < 18e4) return;
  pidio = Date.now(); const de = quien;
  trae('mis-votos').then((d) => { if (de !== quien) return; for (const [k, l] of Object.entries(d ?? {})) if (LADOS.includes(l)) guarda(k, l); repinta(); avisa(null, null, 'queda'); }).catch(() => { pidio = 0; });
}
const guarda = (k, l) => { queda.set(k, l); if (!cola.has(k)) ve.set(k, l); };
/** Lo que otra pantalla ya sabe: filas de `predicciones` (con su resultado). */
export function recuerda(filas) { for (const x of filas) { guarda(x.partido, x.lado); if (x.estado !== 'pendiente') cerro.set(x.partido, x.estado); } }
const vistos = new Map();
export function traeGente(clave) {
  if (Date.now() - (vistos.get(clave) ?? 0) < 6e4) return; vistos.set(clave, Date.now());
  trae(`votos?partido=${encodeURIComponent(clave)}`).then((d) => { if (d.votos?.total) gente.set(clave, d.votos); if (sesion.lista && LADOS.includes(d.mio)) guarda(clave, d.mio); repinta(clave); avisa(clave, ve.get(clave) ?? null, 'queda'); }).catch(() => {});
}
const avisa = (clave, l, f, error) => document.dispatchEvent(new CustomEvent('oddsy:voto', { cancelable: true, detail: { clave, lado: l, fase: f, error } }));

function elige(g, l) {
  const k = g.clave; ve.set(k, l); repinta(k); avisa(k, l, 'elige');
  const paso = (cola.get(k) ?? Promise.resolve()).then(async () => {
    if (ve.get(k) !== l || queda.get(k) === l) return; // cambió de idea mientras tanto: solo va lo último
    try {
      const r = await manda('predecir', { partido: k, lado: l }); queda.set(k, l);
      if (r.racha) sesion.pon({ racha: r.racha });
      vistos.delete(k); traeGente(k); return true;
    } catch (e) {
      if (ve.get(k) === l) { if (queda.has(k)) ve.set(k, queda.get(k)); else ve.delete(k); }
      const como = { empezo: 'vivo', aplazado: 'aplazado' }[e.code]; if (como && juegos.has(k)) juegos.set(k, { ...juegos.get(k), estado: como }); // el servidor lo supo antes
      repinta(k); const callado = !avisa(k, ve.get(k) ?? null, 'falla', e); // la pantalla ya lo cuenta a su manera
      if (e.code === 'sesion' || e.code === 'perfil') { espera(g, l); exige('para predecir'); cuidaEspera(); } else if (!callado) brindis(e.message);
    }
  }).finally(() => { if (cola.get(k) === paso) cola.delete(k); });
  cola.set(k, paso); return paso;
}

// Sin cuenta: se recuerda lo que tocó y se guarda solo al volver con la sesión abierta (si el partido no ha empezado).
const ESPERA = 'oddsy2.voto', olvida = () => { try { localStorage.removeItem(ESPERA); } catch { /* igual */ } };
const espera = (g, l) => { try { const e = ({ nombre: n, corto: c, abbr, color }) => ({ nombre: n, corto: c, abbr, color }); localStorage.setItem(ESPERA, JSON.stringify({ l, t: Date.now(), g: { clave: g.clave, deporte: g.deporte, inicio: g.inicio, estado: 'previa', local: e(g.local), visitante: e(g.visitante) } })); } catch { /* sin almacenamiento: tocará elegir otra vez */ } };
// Cerró la hoja sin entrar: ya no se guarda nada por su cuenta.
const cuidaEspera = () => document.querySelector('dialog.hoja')?.addEventListener('close', () => setTimeout(() => { if (!location.hash.startsWith('#entrar')) olvida(); }, 60));
function cumple() {
  let x; try { x = JSON.parse(localStorage.getItem(ESPERA)); } catch { /* nada */ } olvida();
  if (!x?.g || !LADOS.includes(x.l) || Date.now() - x.t > 72e5 || fase(x.g) !== 'abierto') return;
  if (!juegos.has(x.g.clave)) juegos.set(x.g.clave, x.g);
  elige(juegos.get(x.g.clave), x.l).then((ok) => { if (ok) brindis(x.l === 'empate' ? 'Guardado: vas por el empate' : `Guardado: vas con ${nombre(x.g, x.l)}`); });
}

export function iniciaVotos() {
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest?.('[data-voto]'), g = b && juegos.get(b.closest('.voto')?.dataset.votoPartido); if (!g) return;
    ev.preventDefault();
    if (fase(g) !== 'abierto') { repinta(g.clave); brindis('Ya empezó: este no se puede elegir'); return; }
    if (!sesion.lista) { espera(g, b.dataset.voto); exige('para predecir'); cuidaEspera(); return; }
    elige(g, b.dataset.voto);
  });
  sesion.al((yo) => {
    const id = yo?.completo ? yo.username : null; if (id === quien) return;
    quien = id; pidio = 0; for (const m of [ve, queda, cerro, vistos]) m.clear();
    repinta(); if (id) { traeMios(); cumple(); }
  });
  setInterval(() => { for (const c of document.querySelectorAll('.voto[data-fase=abierto]')) { const g = juegos.get(c.dataset.votoPartido); if (g && fase(g) !== 'abierto') { repinta(g.clave); avisa(g.clave, ve.get(g.clave) ?? null, 'empezo'); } } }, 15e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && document.querySelector('.voto')) traeMios(); });
}

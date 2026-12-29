// Predice: tu racha, los partidos por elegir uno tras otro y lo que has acertado y fallado. #predice · #predice-mias
import { h, crudo, datos, noCargo, pct, num, hora, fecha, formato, cuando, falta, diaISO, ahora, escudo, cancha, ligaTag, brindis, repinta, enfoca, anuncia, DEPORTE, DEP_CORTO } from '../base.js';
import { trae, exige } from '../sesion.js';
import { voto, eleccion, recuerda, fase, corto } from '../voto.js';

// Los mismos de lib/cuenta/premios.mjs (test/predice.test.mjs vigila que no se separen): aquí solo se cuentan, paga el servidor.
export const RACHAS = { 3: 15, 5: 30, 10: 80 }, ACIERTO = 5;
/** La persona pudo haber bajado varias páginas: al refrescar la primera se conservan las de abajo. */
export const junta = (nueva, vieja) => (vieja?.filas?.length > nueva.filas.length ? { ...nueva, filas: [...nueva.filas, ...vieja.filas.filter((x) => !nueva.filas.some((y) => y.partido === x.partido))], sigue: vieja.sigue } : nueva);
export const premio = (racha) => { const k = Object.keys(RACHAS).map(Number).find((x) => x > racha); return k ? { faltan: k - racha, gemas: RACHAS[k] } : null; };
// Fútbol, básquet y tenis se turnan dentro de cada día, cada uno por hora: ninguno tapa a los demás.
export function intercala(partidos) {
  const dias = new Map(); for (const g of [...partidos].sort((a, b) => a.inicio.localeCompare(b.inicio))) { const d = diaISO(g.inicio); if (!dias.has(d)) dias.set(d, new Map()); const m = dias.get(d); m.set(g.deporte, [...(m.get(g.deporte) ?? []), g]); }
  return [...dias.values()].flatMap((m) => { const filas = [...m.values()], out = []; for (let i = 0; filas.some((f) => f[i]); i++) for (const f of filas) if (f[i]) out.push(f[i]); return out; });
}
const TANDA = 10, POR_DIA = 8, VISTO = 'oddsy2.visto', DEPS = ['futbol', 'basket', 'tenis', 'mesa'];
const largo = (iso) => formato({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso)).replace(',', '');
const dia = (iso) => { const d = diaISO(iso); return d === diaISO(ahora()) ? 'Hoy' : d === diaISO(ahora() + 864e5) ? 'Mañana' : largo(iso).replace(/^./, (c) => c.toUpperCase()); };
const plural = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
const GEMA = crudo('<svg class="joya" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10l4.5 6L12 21 2.5 10Z"/><path d="M2.5 10h19M12 21 8 10l4-6 4 6Z"/></svg>');
const DIBUJO = { ganada: '<path d="m6 12.5 4 4 8-9"/>', perdida: '<path d="M7.5 7.5l9 9M16.5 7.5l-9 9"/>', nula: '<path d="M7 12h10"/>', pendiente: '<circle cx="12" cy="12" r="9.5" stroke-dasharray="3.7 3.76"/>' };
export const PALABRA = { ganada: 'Acertaste', perdida: 'Fallaste', nula: 'Anulada', pendiente: 'Por jugarse' };
const signo = (e) => crudo(`<svg class="sig ${e}" viewBox="0 0 24 24" aria-hidden="true">${DIBUJO[e] ?? ''}</svg>`);
const quieto = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// ── arriba: la racha ──
const invita = () => h`<div class="invita"><h1>¿Quién gana?</h1><p>Elige el ganador de cada partido. Cada acierto seguido hace crecer tu racha y te da gemas.</p>
  <ul class="escala">${Object.entries(RACHAS).map(([k, g]) => h`<li><b class="num">${k}</b><span>seguidos</span><span class="num gemas">${GEMA}${g}</span></li>`)}</ul></div>`;
function viva(r, filas, logro) {
  const n = r.actual ?? 0, px = premio(n), pen = Math.min(2, r.pendientes ?? 0), ult = filas.slice(0, 8 - pen).reverse();
  return h`<div class="viva ${logro ? 'logro' : ''}"><p class="n num" aria-hidden="true" data-n="${n}">${n}</p><div class="dice"><h1><span class="solo-lector">${n} </span>${n === 1 ? 'acierto seguido' : 'aciertos seguidos'}</h1>
    ${ult.length || pen ? h`<ol class="tira" aria-label="Tus últimos resultados, del más viejo al más nuevo">${ult.map((x) => h`<li>${signo(x.estado)}<span class="solo-lector">${PALABRA[x.estado]}: ${x.texto}</span></li>`)}${Array.from({ length: pen }, () => h`<li>${signo('pendiente')}<span class="solo-lector">${PALABRA.pendiente}</span></li>`)}</ol>` : ''}
    <p class="premio">${GEMA}<span>${px ? h`${px.faltan === 1 ? 'Te falta 1' : `Te faltan ${px.faltan}`} para ganar <b class="num">${px.gemas}</b>\u00a0gemas` : h`Pasaste todos los premios. Cada acierto te da <b class="num">${ACIERTO}</b> gemas`}</span></p></div>
    ${logro ? '' : h`<p class="cuentas"><span>${!r.ganadas && !r.perdidas ? 'Empieza con tu primer acierto.' : h`${plural(r.ganadas, 'acierto', 'aciertos')} y ${plural(r.perdidas, 'fallo', 'fallos')}. ${n && n === r.mejor ? h`<b>¡Es tu mejor racha!</b>` : h`Tu mejor: <b class="num">${r.mejor ?? 0}</b>`}`}</span><a href="#ranking">Ver la tabla</a></p>`}</div>`;
}
const papelitos = () => h`<div class="papelitos" aria-hidden="true">${Array.from({ length: 28 }, (_, i) => h`<i style="--x:${(i * 37) % 100}%;--g:${(i * 71) % 360}deg;--e:${(i % 7) * 55}ms;--l:${70 + ((i * 53) % 130)}px" class="dep-${DEPS[i % DEPS.length]}"></i>`)}</div>`;
const fiesta = (l) => h`<div class="fiesta" role="status"><p><b>${l.n === 1 ? '¡Acertaste!' : `¡Acertaste ${l.n}!`}</b> ${l.nombres.join(', ')}${l.n > l.nombres.length ? ` y ${l.n - l.nombres.length} más` : ''}.${l.pasa.length ? ` Con premio por llegar a ${l.pasa.at(-1)} seguidos.` : ''}</p>${l.gemas ? h`<span class="num">${GEMA}+${l.gemas}</span>` : ''}</div>`;

// ── el mazo ──
const titulo = (t) => h`<h2 class="solo-lector">${t}</h2>`; // para no saltar del h1 a los h3 de lo que sigue
const espera = (iso) => (Date.parse(iso) - ahora() < 432e5 ? falta(iso) : '');
const carta = (g) => h`<article class="carta dep-${g.deporte}">
  <header><h2><span class="solo-lector">${g.local.nombre} contra ${g.visitante.nombre}. </span>${g.torneo && !g.torneo.includes(g.ligaNombre) ? `${g.ligaNombre}, ${g.torneo}` : g.torneo || g.ligaNombre}</h2><p><span>${cuando(g.inicio)}</span>${espera(g.inicio) ? h`<span>${espera(g.inicio)}</span>` : ''}</p></header>
  ${voto(g, 'grande')}</article>`;
const proximo = (d, dep) => d.proximos?.[dep] ?? null;
function descanso(dep, px, parcial) {
  const q = DEPORTE[dep].toLowerCase(), t = px ? Date.parse(px.inicio) - ahora() : 0, dias = px ? Math.round((Date.parse(diaISO(px.inicio)) - Date.parse(diaISO(ahora()))) / 864e5) : 0;
  return h`<article class="carta fin dep-${dep}">${px && (t > 0 || px.sinHora) ? h`<h2>${dias > 0 ? h`<span class="t">El ${q} vuelve en</span><span class="enorme num">${dias}<small>${dias === 1 ? 'día' : 'días'}</small></span>` : h`<span class="t">El ${q} vuelve</span><span class="enorme corta num">${px.sinHora ? 'hoy' : falta(px.inicio)}</span>`}</h2><p><span class="t">${[px.ligaNombre, px.texto].filter(Boolean).join(': ')}<br>${dia(px.inicio)}${px.sinHora ? '' : `, ${hora(px.inicio)}`}</span></p>`
    : h`<h2>Ahora no hay ${q}</h2><p>${parcial ? 'Estamos buscando cuándo es el próximo partido.' : 'Todavía no hay fecha para el próximo partido. Apenas salga, aparece aquí.'}</p>`}</article>`;
}

// ── mis predicciones ──
const equipo = (e, dep) => (dep === 'tenis' || dep === 'mesa' ? { ranking: null, ...e } : e);
const enJuego = (x) => x.estado === 'pendiente' && Date.parse(x.inicio) <= ahora();
function filaMia(x, vivo) {
  const e = x.lado === 'empate' ? null : x[x.lado], va = enJuego(x), nom = va ? 'En juego' : PALABRA[x.estado], m = x.marcador ?? vivo?.marcador;
  // el marcador va entre los dos nombres: así se sabe de quién es cada número
  return h`<li><a class="mia ${x.estado}" href="#partido-${x.partido}">${e ? escudo(equipo(e, x.deporte), 44) : h`<span class="x" aria-hidden="true">=</span>`}<b class="q">${x.lado === 'empate' ? 'Empate' : x.texto || `Gana ${corto(e)}`}</b><span class="e ${x.estado}">${signo(x.estado)}${x.estado === 'pendiente' && !va ? h`<span class="solo-lector">${nom}</span>` : nom}</span>
    <span class="duelo">${corto(x.local)} ${m ? h`<b class="num">${m}</b>` : 'vs'} ${corto(x.visitante)}</span><small class="abajo">${ligaTag(x)}<span>${x.estado === 'pendiente' && !va ? cuando(x.inicio) : va && vivo?.detalle ? vivo.detalle : diaISO(x.inicio) === diaISO(ahora()) ? 'hoy' : fecha(x.inicio)}</span>${x.p == null ? '' : h`<span>le dábamos ${pct(x.p)}</span>`}</small></a></li>`;
}

export default {
  titulo: 'Predice',
  async render(el, { param, sesion, ir }) {
    let vista = param === 'mias' ? 'mias' : 'elegir', dep = '', d = null, error = null, mias = null, filtro = '', logro = null, vivos = {}, tope = '';
    let ronda = null, turno = 0, reloj = 0, otraVez = 0, viva_ = true, pidio = 0; const enteros = new Set(); // enteros: los días que la persona abrió completos
    await sesion.carga(); let entro = sesion.lista;
    el.innerHTML = h`<section class="racha" data-racha></section><div class="segmento vistas" role="group" aria-label="Qué ver">${[['elegir', 'Por elegir'], ['mias', 'Mis predicciones']].map(([k, t]) => h`<button type="button" data-vista="${k}" aria-pressed="${String(vista === k)}">${t}</button>`)}</div><div class="cuerpo" data-cuerpo><p class="vacio mudo">Cargando los partidos…</p></div>`;
    const $ = (s) => el.querySelector(s), cuerpo = $('[data-cuerpo]');

    // ── racha ──
    let puesta = ''; // se repinta solo si algo cambió
    const pintaRacha = () => { const t = String(sesion.lista ? h`${viva(sesion.yo.racha ?? {}, mias?.cerrada?.filas ?? [], logro)}${logro ? fiesta(logro) : ''}` : invita()); if (t !== puesta) { puesta = t; repinta($('[data-racha]'), t); } };
    // Lo que acertó desde la última visita: se compara el total de aciertos con el que vio la vez pasada (en este celular).
    function mira() {
      const { username: u, racha: r } = sesion.yo; let a = null; try { a = JSON.parse(localStorage.getItem(VISTO)); } catch { /* primera vez */ }
      try { localStorage.setItem(VISTO, JSON.stringify({ u, g: r.ganadas })); } catch { /* sin almacenamiento no hay festejo */ }
      const n = a?.u === u ? r.ganadas - a.g : 0; if (n <= 0) return;
      const f = mias.cerrada.filas.filter((x) => x.estado === 'ganada').slice(0, n), desde = Math.max(0, r.actual - n), pasa = Object.keys(RACHAS).map(Number).filter((k) => k > desde && k <= r.actual);
      logro = { desde, pasa, n, gemas: [...f.map((x) => x.gemas || 0), ...pasa.map((k) => RACHAS[k])].reduce((s, x) => s + x, 0), nombres: f.slice(0, 3).map((x) => (x.lado === 'empate' ? 'el empate' : corto(x[x.lado]))) };
    }
    function festeja() { // una sola vez: papelitos y el número sube hasta la racha de hoy
      const b = $('.viva .n'), fin = sesion.yo.racha.actual; if (!b || quieto()) return;
      $('.fiesta').classList.add('nueva'); $('[data-racha]').insertAdjacentHTML('beforeend', String(papelitos())); setTimeout(() => el.querySelector('.papelitos')?.remove(), 2200); if (!(fin > logro.desde)) return;
      let x = logro.desde; b.textContent = x; const paso = Math.max(90, 600 / (fin - x)), t = setInterval(() => { if (!b.isConnected || x >= fin) { clearInterval(t); return; } b.textContent = ++x; b.classList.remove('salta'); void b.offsetWidth; b.classList.add('salta'); }, paso);
    }

    // ── por elegir ──
    const abiertosDe = (x) => d.partidos.filter((g) => fase(g) === 'abierto' && (!x || g.deporte === x)), abiertos = () => abiertosDe(dep);
    const sinElegir = () => intercala(abiertos()).filter((g) => !eleccion(g.clave));
    const nueva = (lista) => { ronda = { lista: lista.slice(0, TANDA).map((g) => g.clave), i: 0, salto: new Set() }; };
    const juego = (clave) => d.partidos.find((g) => g.clave === clave);
    const deportes = () => h`<div class="segmento" role="group" aria-label="Deporte">${['', ...DEPS].map((x) => h`<button type="button" class="${x ? `dep-${x}` : ''}" data-dep="${x}" aria-pressed="${String(dep === x)}">${x ? DEP_CORTO[x] : 'Todos'} <span class="num">${abiertosDe(x).length}</span></button>`)}</div>`;
    const pasos = () => ronda.lista.map((k, i) => (eleccion(k) ? 'ya' : i === ronda.i ? 'va' : ronda.salto.has(k) ? 'salto' : ''));
    // La mesa no se mueve: cambia de color con el deporte y sus barritas se llenan. Lo que pasa de lado es el partido.
    function pintaMesa(g) {
      const m = $('[data-mesa]'); if (!m) return; const x = g ? g.deporte : dep && !abiertos().length ? dep : '', p = $('[data-pasos]'), l = pasos();
      if (m.dataset.mesa !== x) { m.dataset.mesa = x; m.className = `mesa ${x ? `dep-${x}` : ''}`; m.querySelector('.segmento').classList.toggle('tinta', !!x); $('[data-fondo]').innerHTML = x ? cancha(x) : ''; }
      p.hidden = l.length < 2; if (p.childElementCount !== l.length) p.innerHTML = l.map(() => '<i></i>').join('');
      l.forEach((c, i) => { p.children[i].className = c; }); p.setAttribute('aria-label', g ? `Partido ${ronda.i + 1} de ${l.length}` : `Elegiste ${l.filter((c) => c === 'ya').length} de ${l.length}`);
    }
    const conQuien = (l) => h`<ul class="vas" aria-label="Con quién vas">${l.slice(0, 6).map((g) => { const k = eleccion(g.clave); return h`<li>${k === 'empate' ? h`<span class="x" aria-hidden="true">=</span>` : escudo(g[k], 40)}<span class="solo-lector">${k === 'empate' ? 'Empate' : corto(g[k])}</span></li>`; })}${l.length > 6 ? h`<li class="num">+${l.length - 6}</li>` : ''}</ul>`;
    function finDeRonda() {
      const hechos = abiertos().filter((g) => eleccion(g.clave)), quedan = sinElegir(), saltados = quedan.filter((g) => ronda.salto.has(g.clave)), nuevos = quedan.filter((g) => !ronda.salto.has(g.clave)), suyos = porHora(hechos), primero = suyos[0];
      if (!abiertos().length) return dep ? descanso(dep, proximo(d, dep), d.parcial) : nada();
      return h`<article class="carta fin lista-ok"><h2>${hechos.length ? h`<span class="enorme num">${hechos.length}</span>${hechos.length === 1 ? 'partido elegido' : 'partidos elegidos'}` : 'No elegiste ninguno'}</h2>${hechos.length ? conQuien(suyos) : ''}<p>${tope || (quedan.length ? `Te ${quedan.length === 1 ? 'queda 1 partido' : `quedan ${quedan.length} partidos`} sin elegir.` : 'Estás al día. Vuelve cuando terminen y mira cómo quedó tu racha.')}${primero ? ` El primero de los tuyos: ${cuando(primero.inicio)}` : ''}</p>
        <p class="botones">${nuevos.length && !tope ? h`<button type="button" class="boton" data-otra="nuevos">${nuevos.length > TANDA ? `Elegir otros ${TANDA}` : nuevos.length === 1 ? 'Elegir el que falta' : `Elegir los ${nuevos.length} que faltan`}</button>` : ''}${saltados.length && !tope ? h`<button type="button" class="boton ${nuevos.length ? 'suave' : ''}" data-otra="saltados">${saltados.length === 1 ? 'Volver al que saltaste' : `Volver a los ${saltados.length} que saltaste`}</button>` : ''}${quedan.length && !tope ? '' : h`<button type="button" class="boton" data-vista="mias">Ver mis predicciones</button>`}</p></article>`;
    }
    const nada = () => h`<article class="carta fin lista-ok"><h2>No hay partidos abiertos</h2><p>Esto es lo próximo de cada deporte.</p>${luego(DEPS)}</article>`;
    const luego = (deps) => { const l = deps.map((x) => [x, proximo(d, x)]).filter(([, p]) => p && (p.sinHora || Date.parse(p.inicio) > ahora())); return l.length ? h`<ul class="luego">${l.map(([x, p]) => h`<li class="dep-${x}"><i class="punto"></i><b>${DEPORTE[x]}</b><span>${[p.ligaNombre, p.texto].filter(Boolean).join(': ')}</span><span>${p.sinHora ? dia(p.inicio).toLowerCase() : cuando(p.inicio)}</span></li>`)}</ul>` : ''; };
    function pintaCarta(foco = false, anima = false) {
      const m = $('[data-mazo]'); if (!m) return;
      const g = ronda && juego(ronda.lista[ronda.i]), vieja = m.querySelector('.carta'), html = g ? carta(g) : finDeRonda();
      if (vieja && anima && !quieto()) { const caja = document.createElement('template'); caja.innerHTML = String(html); const c = caja.content.firstElementChild; vieja.classList.remove('llega'); vieja.classList.add('sale'); vieja.inert = true; m.querySelectorAll('.sale').forEach((x) => setTimeout(() => x.remove(), 320)); m.append(c); c.classList.add('llega'); } else repinta(m, html);
      pintaMesa(g); pintaPie(g); const c = m.lastElementChild; if (foco) enfoca(c.querySelector('[data-voto],button') ?? c.querySelector('h2'));
    }
    function pintaPie(g) {
      const p = $('[data-pie]'); if (!p) return; const a = ronda?.ultimo && juego(ronda.ultimo), l = a && eleccion(a.clave);
      repinta(p, h`<p>${l ? h`<span>Vas ${l === 'empate' ? 'por el empate' : `con ${corto(a[l])}`}.</span><button type="button" data-atras>Cambiar</button>` : g ? h`<small>${g.gana ? 'El % es nuestra estimación.' : 'Toca al que va a ganar.'}</small>` : ''}</p>${g ? h`<button type="button" class="boton suave chico" data-salta>Saltar</button>` : ''}`);
    }
    function sigue({ foco, salta } = {}) {
      const k = ronda.lista[ronda.i]; if (salta) ronda.salto.add(k); else if (eleccion(k)) ronda.ultimo = k;
      const libre = (x) => { const g = juego(x); return g && fase(g) === 'abierto' && !eleccion(x) && !ronda.salto.has(x); };
      const i = ronda.lista.findIndex((x, j) => j > ronda.i && libre(x)), j = i >= 0 ? i : ronda.lista.findIndex(libre);
      ronda.i = j >= 0 ? j : ronda.lista.length; pintaCarta(foco, true);
    }
    const porHora = (l) => [...l].sort((a, b) => a.inicio.localeCompare(b.inicio));
    const item = (g) => h`<article class="item"><p class="linea">${ligaTag(g)}<span>${hora(g.inicio)}</span><a href="#partido-${g.clave}" aria-label="Ver partido: ${g.local.nombre} contra ${g.visitante.nombre}">Ver partido</a></p>${voto(g, 'compacto')}</article>`;
    function agenda() {
      const l = intercala(abiertos()), dias = l.reduce((m, g) => m.set(diaISO(g.inicio), [...(m.get(diaISO(g.inicio)) ?? []), g]), new Map());
      const sin = DEPS.filter((x) => (!dep || x === dep) && !d.partidos.some((g) => g.deporte === x && fase(g) === 'abierto')), falta_ = dep || !l.length ? '' : luego(sin);
      return h`${[...dias.values()].map((gs) => h`<section class="seccion dia"><header><h2>${dia(gs[0].inicio)}</h2><small>${plural(gs.length, 'partido', 'partidos')}</small></header><div class="items">${porHora(enteros.has(diaISO(gs[0].inicio)) ? gs : gs.slice(0, POR_DIA)).map(item)}</div>${gs.length > POR_DIA && !enteros.has(diaISO(gs[0].inicio)) ? h`<button type="button" class="boton suave" data-mas="${diaISO(gs[0].inicio)}">Ver los otros ${gs.length - POR_DIA}</button>` : ''}</section>`)}
        ${falta_ ? h`<section class="seccion dia"><header><h2>Lo que viene</h2></header>${falta_}</section>` : ''}${d.parcial ? h`<p class="nota">Algunas ligas no cargaron. Vuelve en un momento y aparecen.</p>` : ''}`;
    }
    function pintaElegir() {
      if (error) { repinta(cuerpo, h`${titulo('Por elegir')}${noCargo(error)}`); return; }
      if (!d) { repinta(cuerpo, h`<p class="vacio mudo">Cargando los partidos…</p>`); return; }
      nueva(sinElegir());
      cuerpo.innerHTML = h`<div class="par"><section class="izq" aria-label="Elige uno tras otro"><div class="mesa" data-mesa="-"><div class="fondo" data-fondo></div>${deportes()}<div class="pasos" data-pasos role="img"></div><div class="mazo" data-mazo></div></div><div class="bajo" data-pie></div></section><div class="agenda" data-agenda>${agenda()}</div></div>`;
      pintaCarta();
    }

    // ── mis predicciones ──
    const CUENTA = { '': '', pendiente: 'pendientes', ganada: 'ganadas', perdida: 'perdidas', nula: 'nulas' };
    // solo: lo pide un reloj (mira repinta en base.js)
    function pintaMias(solo = false) { repinta(cuerpo, h`${titulo('Mis predicciones')}${lasMias()}`, { solo }); }
    function lasMias() {
      if (!sesion.lista) return h`<div class="vacio"><h3>Aquí quedan todas las que elijas</h3><p>Tus aciertos, tus fallos y cómo te va en cada deporte. Entra o crea tu cuenta gratis para empezar.</p><button type="button" class="boton" data-entra>Entrar o crear cuenta</button></div>`;
      if (!mias) return h`<p class="vacio mudo">Cargando tus predicciones…</p>`;
      if (mias.error) return noCargo(mias.error);
      const r = sesion.yo.racha ?? {}, p = mias.pendiente, lista = mias[filtro || 'cerrada'], filas = [...(filtro ? [] : p.filas), ...(lista?.filas ?? [])];
      if (!filas.length && !filtro) return h`<div class="vacio"><h3>Todavía no has elegido ninguno</h3><p>Elige quién gana y aquí ves cómo te va, partido por partido.</p><button type="button" class="boton" data-vista="elegir">Empezar a elegir</button></div>`;
      return h`<ul class="marcas" aria-label="Tus aciertos por deporte">${DEPS.map((x) => { const m = mias.deportes?.[x] ?? {}, g = m.ganadas ?? 0, n = g + (m.perdidas ?? 0); return h`<li class="dep-${x} ${n ? '' : 'sin'}"><b>${DEPORTE[x]}</b>${n ? h`<span class="num g">${g}<i>de ${n}</i></span>` : ''}<small>${n ? `${pct(g / n)} de aciertos` : 'Sin resultados aún'}</small></li>`; })}</ul>
        <div class="filtros" role="group" aria-label="Resultado">${[['', 'Todos'], ['pendiente', 'Por jugarse'], ['ganada', 'Aciertos'], ['perdida', 'Fallos'], ['nula', 'Anuladas']].map(([k, t]) => h`<button type="button" class="filtro" data-filtro="${k}" aria-pressed="${String(filtro === k)}">${t}${k ? h` <span class="num">${r[CUENTA[k]] ?? 0}</span>` : ''}</button>`)}</div>
        ${!lista ? h`<p class="vacio mudo">Cargando…</p>` : lista.error ? noCargo(lista.error) : filas.length ? h`${grupos(filas).map(([t, l]) => h`${t ? h`<h3 class="grupo">${t}</h3>` : ''}<ul class="mias">${l.map((x) => filaMia(x, enVivo(x)))}</ul>`)}${lista.sigue ? h`<button type="button" class="boton suave mas" data-sigue>Ver más</button>` : ''}` : h`<p class="vacio mudo">${{ pendiente: 'No tienes ninguna por jugarse.', ganada: 'Aún no has acertado ninguna. La próxima puede ser.', perdida: 'No has fallado ninguna.', nula: 'No tienes anuladas. Son las de partidos que no se jugaron: no cuentan en tu racha.' }[filtro]}</p>`}`;
    }
    const grupos = (l) => (filtro ? [['', l]] : [['En juego', l.filter(enJuego)], ['Por jugarse', l.filter((x) => x.estado === 'pendiente' && !enJuego(x))], ['Ya se jugaron', l.filter((x) => x.estado !== 'pendiente')]].filter(([, x]) => x.length));
    const enVivo = (x) => { const v = vivos[x.partido]; if (!v || x.estado !== 'pendiente') return null; const n = (y) => (y && typeof y === 'object' ? y.puntos : y), a = n(v.local), b = n(v.visitante); return { detalle: v.estado === 'final' ? 'Terminó, ya casi se cierra' : v.detalle, marcador: a == null || b == null ? null : `${a}-${b}` }; };
    const conVivos = () => (mias?.pendiente?.filas ?? []).some((x) => x.estado === 'pendiente' && Date.parse(x.inicio) <= ahora());
    async function miraVivos() {
      if (!viva_ || vista !== 'mias' || document.hidden || !conVivos()) return;
      try {
        const m = await datos('marcadores', null, { vida: 15e3 }); if (!viva_ || vista !== 'mias') return; vivos = m.vivos ?? {}; pintaMias(true);
        // Acabó, o ya ni sale entre los que se juegan: se vuelve a preguntar cómo le fue, sin insistir más de una vez cada 3 minutos
        const acabo = (x) => { const v = vivos[x.partido]; return Date.parse(x.inicio) <= ahora() && (v ? v.estado === 'final' : !m.parcial); };
        if (ahora() - pidio > 18e4 && mias.pendiente.filas.some(acabo)) cargaMias();
      } catch { /* sigue lo último que se vio */ }
    }

    // ── cargar ──
    async function cargaPartidos(fresco) { error = null; try { d = await datos('partidos', null, { fresco }); } catch (e) { error = e; } if (!viva_) return; if (vista === 'elegir') pintaElegir(); if (d?.parcial) otraVez = setTimeout(completa, 6e3); }
    // Llegó incompleto (una liga o nuestras estimaciones aún se calculaban): se pide otra vez sin mover lo que la persona está viendo.
    async function completa(n = 1) {
      const x = await datos('partidos', null, { fresco: true }).catch(() => null); if (!viva_) return;
      if (x) { d = x; if (vista === 'elegir' && ronda) { const k = ronda.lista[ronda.i]; if (!ronda.ultimo && !ronda.salto.size && !eleccion(k)) nueva(sinElegir().sort((a, b) => (b.clave === k) - (a.clave === k))); repinta($('[data-agenda]'), agenda(), { solo: true }); cuerpo.querySelectorAll('[data-dep] .num').forEach((b) => { const x = b.closest('[data-dep]').dataset.dep; b.textContent = abiertosDe(x).length; }); pintaCarta(); } }
      if ((!x || x.parcial) && n < 4) otraVez = setTimeout(completa, 9e3, n + 1);
    }
    async function cargaMias() {
      if (!sesion.lista) return; const t = ++turno; let estrena = false; pidio = ahora();
      try {
        const [cerrada, pendiente] = await Promise.all(['cerrada', 'pendiente'].map((x) => trae(`predicciones?estado=${x}`))); if (!viva_ || t !== turno) return;
        const antes = !mias; mias = { ...(!mias?.error && mias), cerrada: junta(cerrada, mias?.cerrada), pendiente, deportes: cerrada.deportes }; recuerda([...cerrada.filas, ...pendiente.filas]); sesion.pon({ racha: cerrada.racha }); if (antes) { mira(); estrena = !!logro; }
        if (filtro && filtro !== 'pendiente') cargaFiltro(filtro); // el filtro puesto también se pone al día
      } catch (e) { if (!viva_ || t !== turno) return; mias ??= { error: e }; }
      pintaRacha(); if (estrena) { festeja(); sesion.carga({ fresco: true }).catch(() => {}); } /* las gemas de arriba, con lo que acaba de ganar */ if (vista === 'mias') { pintaMias(); miraVivos(); }
    }
    async function cargaFiltro(k, desde) {
      let mas = false;
      try { const r = await trae(`predicciones?${new URLSearchParams({ estado: k, ...(desde && { desde }) })}`); if (!viva_ || !mias) return; const base = mias[k]; mias[k] = desde && base?.filas ? { ...r, filas: [...base.filas, ...r.filas] } : junta(r, base); recuerda(r.filas); mas = r.filas.length > 0; }
      catch (e) { if (!viva_ || !mias) return; if (desde) brindis(e.message, { mal: true }); else if (!mias[k]?.filas) mias[k] = { error: e }; }
      if (vista === 'mias') pintaMias(); return mas;
    }
    function cambia(v) {
      vista = v; history.replaceState(null, '', v === 'mias' ? '#predice-mias' : '#predice'); // sin volver a cargar la pantalla
      el.querySelectorAll('.vistas [data-vista]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vista === v)));
      if (v === 'mias') { pintaMias(); if (sesion.lista && mias && !mias.error) cargaMias(); } else pintaElegir();
    }

    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('button'); if (!b) return; const x = b.dataset;
      const pestana = () => enfoca($('.vistas [aria-pressed=true]')); // lo que se tocó desaparece: el foco va a la pestaña que se está viendo
      if ('vista' in x) { cambia(x.vista); if (!b.closest('.vistas')) pestana(); }
      else if ('dep' in x) { dep = x.dep; pintaElegir(); enfoca($(`[data-dep="${dep}"]`)); anuncia(plural(abiertos().length, 'partido', 'partidos')); }
      else if ('salta' in x) sigue({ salta: true, foco: true });
      else if ('atras' in x) { const i = ronda.lista.indexOf(ronda.ultimo); if (i >= 0) ronda.i = i; else { ronda.lista.push(ronda.ultimo); ronda.i = ronda.lista.length - 1; } ronda.ultimo = null; pintaCarta(true, true); }
      else if ('otra' in x) { const q = sinElegir(), s = ronda.salto; nueva(q.filter((g) => s.has(g.clave) === (x.otra === 'saltados'))); if (x.otra === 'nuevos') ronda.salto = s; pintaCarta(true, true); }
      else if ('mas' in x) { const de = () => [...$('[data-agenda]').querySelectorAll('.voto')].map((v) => v.dataset.votoPartido), ya = new Set(de()); enteros.add(x.mas); repinta($('[data-agenda]'), agenda());
        const k = de().find((c) => !ya.has(c)); enfoca($(`[data-agenda] .item a[href="#partido-${k}"]`)); }
      else if ('filtro' in x) { filtro = x.filtro; pintaMias(); anuncia(plural(filtro ? sesion.yo.racha?.[CUENTA[filtro]] ?? 0 : ['pendientes', 'ganadas', 'perdidas', 'nulas'].reduce((s, k) => s + (sesion.yo.racha?.[k] ?? 0), 0), 'predicción', 'predicciones')); if (filtro && !mias[filtro]?.filas) cargaFiltro(filtro); }
      else if ('sigue' in x) { if (b.ariaDisabled === 'true') return; b.ariaDisabled = 'true'; const n = cuerpo.querySelectorAll('.mia').length, k = filtro; cargaFiltro(k || 'cerrada', mias[k || 'cerrada'].sigue).then((mas) => { b.ariaDisabled = null; if (mas && vista === 'mias' && filtro === k) enfoca(cuerpo.querySelectorAll('.mia')[n]); }); }
      else if ('entra' in x) exige('para predecir');
      else if ('reintenta' in x) { pestana(); if (vista === 'mias') { mias = null; pintaMias(); cargaMias(); } else { d = error = null; pintaElegir(); cargaPartidos(true); } }
    });
    // Elegir en el mazo pasa al siguiente; elegir en la lista solo marca (y el mazo se entera).
    const alVotar = (ev) => {
      const { clave, fase: f, error: e } = ev.detail;
      if (vista !== 'elegir' || !d || !ronda) return; const k = ronda.lista[ronda.i], enMazo = $('[data-mazo]')?.contains(document.activeElement);
      if (f === 'elige' && clave === k) { pintaMesa(juego(k)); clearTimeout(reloj); reloj = setTimeout(() => { if (viva_ && ronda.lista[ronda.i] === k && eleccion(k)) sigue({ foco: enMazo }); }, quieto() ? 250 : 430); }
      else if (f === 'falla' && e?.code === 'tope') { ev.preventDefault(); clearTimeout(reloj); tope = e.message; ronda.i = ronda.lista.length; pintaCarta(enMazo, true); }
      else if (f === 'falla' && (e?.code === 'empezo' || e?.code === 'aplazado')) { juego(clave).estado = e.code === 'empezo' ? 'vivo' : 'aplazado'; if (clave === k) sigue({ foco: enMazo }); }
      else if (f === 'elige' || f === 'falla') { if (ronda.ultimo && !eleccion(ronda.ultimo)) ronda.ultimo = null; if (k == null) pintaCarta(); else pintaPie(juego(k)); }
      else if (f === 'empezo' && clave === k) sigue();
      else if (f === 'queda' && clave == null) { if (!ronda.ultimo && !ronda.salto.size) { nueva(sinElegir()); pintaCarta(enMazo); } }
    };
    document.addEventListener('oddsy:voto', alVotar);
    const deja = sesion.al(() => { if (entro !== sesion.lista) { entro = sesion.lista; mias = null; logro = null; filtro = ''; cargaMias(); if (vista === 'mias') pintaMias(); } pintaRacha(); });
    const cada = setInterval(miraVivos, 45e3);
    pintaRacha(); if (vista === 'mias') pintaMias();
    cargaMias(); cargaPartidos();
    return () => { viva_ = false; clearTimeout(reloj); clearTimeout(otraVez); clearInterval(cada); deja(); document.removeEventListener('oddsy:voto', alVotar); };
  },
};

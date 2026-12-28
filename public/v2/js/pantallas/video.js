// Un video corto a pantalla completa: se ve entero la primera vez (se puede pausar y devolver, no adelantar), al final una
// pregunta y las gemas. El tiempo y las gemas los decide el servidor; aquí se guarda por dónde iba la persona.
import { h, num, diaISO, ahora, brindis, DEPORTE } from '../base.js';
import { trae, manda, recuerdaVolver } from '../sesion.js';
import { gema, mas, carasDe, camino, dura, sumaGemas, cuentaA, quieto, gemasTexto, empezo, tapada, sepaQuien, CARAS } from '../gemas.js';

const K = 'oddsy2.video', leeK = () => { try { return JSON.parse(localStorage.getItem(K)); } catch { return null; } };
const I = { x: '<path d="M6 6l12 12M18 6 6 18"/>', otra: '<path d="M5 5v5h5M5.600 10A7.500 7.500 0 1 1 4.500 14"/>', pausa: '<path d="M9 6v12M15 6v12"/>', sigue: '<path d="M8 5.500v13l11-6.500Z" fill="currentColor"/>', leer: '<path d="M5 7h14M5 12h14M5 17h8"/>', suena: '<path d="M4 10v4h3.500L12 18V6L7.500 10ZM15.500 9.500a4 4 0 0 1 0 5M18 7a8 8 0 0 1 0 10"/>', calla: '<path d="M4 10v4h3.500L12 18V6L7.500 10ZM16 10l4.500 4.500M20.500 10 16 14.500"/>' };
const svg = (n) => { const s = document.createElement('template'); s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`; return s.content.firstChild; };
const ahorra = () => { const c = navigator.connection; return Boolean(c?.saveData || /2g/.test(c?.effectiveType ?? '')); };

export default {
  titulo: 'Video',
  async render(el, { param, sesion, ir }) {
    await sepaQuien(); // sin red lanza: decirle «entra para ganar gemas» a quien ya entró sería falso
    const id = /^[a-z0-9-]{3,40}$/.test(param) ? param : '';
    let d = null; if (sesion.lista) d = await trae('gemas').catch((e) => { if (e.code === 'sesion') return null; throw e; });
    // Sin cuenta también se puede ver: solo que no hay pregunta ni gemas.
    const v = (d ?? await trae('videos')).videos.find((x) => x.id === id);
    if (!v) { el.innerHTML = h`<div class="vacio"><h1>Ese video ya no está</h1><p>Hay otros esperándote.</p><a class="boton" href="#gemas">Ver los videos de hoy</a></div>`; return undefined; }

    const hoy = diaISO(ahora()), previo = leeK(), P = previo?.id === id && previo.dia === hoy ? { ...previo } : { id, dia: hoy, t: 0, max: 0, reg: null }; // reg: cuándo confirmó el servidor que empezó
    const escrito = v.texto ?? v.resumen; // quien no puede ver el video lo lee
    const gana = d && !v.visto && d.hoy.videos < d.hoy.tope; let libre = !d || v.visto, vivo = true, fase = 'video', volvera = false, avisoT = 0, regT = 0, guardado = 0, roto = 0, recarga = false; // roto: 1 la red, 2 el archivo
    const E = d ? trae('estrellas').catch(() => null) : null;
    el.innerHTML = h`<dialog class="reproductor dep-${v.deporte}" aria-labelledby="v-titulo">
      <header class="r-arriba"><input class="r-barra" type="range" min="0" max="${v.segundos || 1}" step="0.1" value="0" aria-label="Avance del video"><button type="button" class="ico" data-salir aria-label="Salir del video"></button><p>${DEPORTE[v.deporte]}</p>${d ? h`<span class="r-saldo"><span class="solo-lector">Tus gemas: </span>${gema({ t: 22 })}<b class="num">${d.infinitas ? '∞' : num(d.saldo)}</b></span>` : ''}</header>
      <div class="r-lado"><h1 id="v-titulo">${v.titulo}</h1><p>${!d ? sesion.entro ? 'Termina tu perfil para ganar gemas con los videos.' : 'Entra para ganar gemas con los videos.' : v.visto ? 'Las gemas de este video ya las sumaste hoy.' : gana ? h`Míralo completo, responde una pregunta y suma ${mas(d.premios.video)}` : `Hoy ya sumaste con ${d.hoy.tope} videos. Este es por gusto.`}</p></div>
      <div class="r-escena"><video playsinline webkit-playsinline disablepictureinpicture preload="${ahorra() ? 'metadata' : 'auto'}" poster="${v.portada}" src="${v.archivo}" aria-label="${v.titulo}"${escrito ? h` aria-describedby="v-texto"` : ''}></video>
        <button type="button" class="r-toque" data-toca aria-label="Ver el video"><i></i></button><p class="r-aviso" role="status" hidden></p><div class="r-fin" hidden></div></div>
      ${escrito ? h`<section class="r-texto" id="v-texto" aria-label="${v.texto ? 'Lo que dice el video' : 'De qué trata'}"><h2>${v.texto ? 'Lo que dice el video' : 'De qué trata'}</h2><p>${escrito}</p></section>` : ''}
      <footer class="r-abajo"><button type="button" class="ico" data-inicio aria-label="Ver desde el comienzo"></button><button type="button" class="ico r-play" data-play aria-label="Ver el video"></button><button type="button" class="ico" data-suena aria-pressed="false" aria-label="Sonido" hidden></button>${v.resumen ? h`<button type="button" class="ico" data-leer aria-expanded="false" aria-controls="v-texto" aria-label="Leer el video"></button>` : ''}</footer></dialog>`;
    const D = el.firstElementChild, $ = (s) => D.querySelector(s), vid = $('video'), barra = $('.r-barra'), fin = $('.r-fin'), aviso = $('.r-aviso'), toque = $('[data-toca]'), play = $('[data-play]'), dur = () => (Number.isFinite(vid.duration) ? vid.duration : v.segundos || 1);
    for (const [s, n] of [['[data-salir]', 'x'], ['[data-inicio]', 'otra'], ['[data-suena]', 'suena'], ['[data-leer]', 'leer']]) $(s)?.append(svg(n));
    const guarda = () => { if (v.visto) return; try { localStorage.setItem(K, JSON.stringify(P)); } catch { /* sin espacio: sigue en memoria */ } };
    const dice = (t, boton) => { clearTimeout(avisoT); aviso.hidden = !t; aviso.replaceChildren(...(t ? [document.createTextNode(t)] : [])); if (t && boton) { const b = document.createElement('button'); b.type = 'button'; b.className = 'boton'; b.textContent = boton[0]; b.addEventListener('click', boton[1]); aviso.append(b); } };
    const botones = () => { const va = !vid.paused && !vid.ended, t = va ? 'Pausar' : vid.currentTime > 0.3 ? 'Seguir' : 'Ver el video'; for (const b of [toque, play]) b.setAttribute('aria-label', t); toque.classList.toggle('quieta', !va); toque.firstElementChild.replaceChildren(svg('sigue')); play.replaceChildren(svg(va ? 'pausa' : 'sigue')); };
    const pon = () => { const x = Math.min(1, vid.currentTime / dur()); barra.max = dur(); barra.value = vid.currentTime; barra.style.setProperty('--v', x); barra.setAttribute('aria-valuetext', `${Math.round(vid.currentTime)} de ${Math.round(dur())} segundos`); };

    // El servidor cuenta el tiempo desde aquí. Sin red se reintenta mientras el video sigue.
    const registra = async () => { clearTimeout(regT); if (!gana || P.reg || !vivo) return; try { const r = await manda('video-empieza', { video: id }); P.reg = ahora(); P.espera = r.espera; guarda(); } catch (e) { if (e.code === 'red' && vivo) regT = setTimeout(registra, 3000); else if (vivo) brindis(e.message, { mal: true }); } };
    const corre = () => { if (fase !== 'video') return; registra(); vid.play().then(() => { if (vivo) dice(''); }, () => botones()); };
    const alterna = () => (vid.paused ? corre() : vid.pause());
    const desdeCero = () => { fase = 'video'; fin.hidden = true; D.dataset.fase = 'video'; if (roto === 2) return leer(true); if (roto === 1) { P.t = 0; return retoma(); } vid.currentTime = 0; return corre(); };
    // Tras un corte: se carga otra vez y sigue en el mismo segundo.
    const retoma = () => { const t = P.t; roto = 0; recarga = true; dice('Volviendo a donde ibas…'); vid.load(); vid.addEventListener('loadedmetadata', () => { recarga = false; vid.currentTime = Math.min(t, Math.max(0, dur() - 0.3)); corre(); }, { once: true }); };
    const falla = () => { if (!vivo || fase !== 'video') return; const red = !navigator.onLine || vid.error?.code === 2; guarda();
      if (red) { roto = 1; return dice(`Se cortó la conexión. Tu avance quedó guardado${P.t > 1 ? ` en el segundo ${Math.floor(P.t)}` : ''}.`, ['Reintentar', retoma]); }
      roto = 2; D.classList.add('sin-video'); const listo = gana;
      dice(`Este video no abrió.${escrito ? ` Aquí tienes ${v.texto ? 'lo mismo en texto' : 'el resumen'}${listo ? ': léelo y responde igual' : ''}.` : ' Prueba con otro.'}`, listo && escrito ? ['Ya lo leí', () => { registra(); acaba(); }] : ['Ver otros videos', () => ir('gemas')]); if (v.resumen) leer(true); if (listo) registra(); return undefined; };
    const leer = (si) => { D.classList.toggle('leyendo', si); $('[data-leer]')?.setAttribute('aria-expanded', String(si)); if (si && !vid.paused) vid.pause(); };

    // ── al final ──
    const acaba = async () => { P.t = 0; P.max = dur(); guarda(); leer(false); if (gana && !v.visto) return pregunta(); return cierra(); };
    const muestra = (clase, html) => { fase = clase; D.dataset.fase = clase; fin.className = `r-fin ${clase}`; fin.innerHTML = html; fin.hidden = false; const t = fin.querySelector('h2'); t.tabIndex = -1; t.focus({ preventScroll: true }); };
    const pregunta = () => {
      muestra('pregunta', h`<h2>${v.pregunta}</h2><div class="ops">${v.opciones.map((o, i) => h`<button type="button" data-op="${i}"><span>${o}</span></button>`)}</div><button type="button" class="r-vuelve" data-vuelve>${roto === 2 ? 'Volver a leer' : 'Volver a ver el video'}</button><p class="r-dice" role="status"></p>`);
      fin.querySelector('[data-vuelve]').addEventListener('click', desdeCero);
      for (const b of fin.querySelectorAll('[data-op]')) b.addEventListener('click', () => responde(b));
    };
    const responde = async (b, intento = 0) => {
      const ops = [...fin.querySelectorAll('[data-op]')], di = fin.querySelector('.r-dice'), suelta = () => ops.forEach((o) => { o.disabled = o.classList.contains('mal'); o.classList.remove('va'); });
      ops.forEach((o) => { o.disabled = true; }); b.classList.add('va'); di.textContent = '';
      try {
        if (!P.reg) await registra();
        const espera = P.reg ? P.reg + (P.espera ?? dur()) * 1000 + 300 - ahora() : 0; if (espera > 0) { di.textContent = 'Un momento, estamos contando tu video…'; await new Promise((r) => setTimeout(r, Math.min(espera, 90_000))); }
        const r = await manda('video-termina', { video: id, respuesta: Number(b.dataset.op) }); if (!vivo) return;
        b.classList.remove('va'); b.classList.add('bien'); di.textContent = '¡Eso!'; try { localStorage.removeItem(K); } catch { /* igual */ }
        v.visto = true; libre = true; const antes = d.saldo; Object.assign(d, { saldo: r.saldo, hoy: { ...d.hoy, ...r.hoy } });
        await sumaGemas(b, r.gemas, r.saldo, $('.r-saldo')); if (vivo) premio(r, antes);
      } catch (e) {
        if (!vivo) return; di.textContent = '';
        if (e.code === 'respuesta') return mal(b, suelta, di);
        if (e.code === 'muy-pronto' && intento < 8) { di.textContent = 'Un momento, estamos contando tu video…'; setTimeout(() => vivo && fase === 'pregunta' && responde(b, intento + 1), 2500); return; }
        if (e.code === 'ya-visto' || e.code === 'tope') { v.visto = e.code === 'ya-visto'; await cierra(e.code); return; }
        suelta();
        if (e.code === 'sin-empezar') { P.reg = null; guarda(); di.textContent = 'No alcanzamos a contar este video. Míralo otra vez y listo.'; return; }
        di.textContent = e.code === 'red' ? 'Sin conexión. No pierdes nada: toca tu respuesta cuando vuelva.' : e.message;
      }
    };
    const mal = (b, suelta, di) => { b.classList.add('mal'); suelta(); di.textContent = 'Esa no es. Prueba otra o vuelve a ver el video.'; if (!quieto()) b.animate([0, -8, 7, -4, 0].map((x) => ({ transform: `translateX(${x}px)` })), 320); fin.querySelector('[data-op]:not([disabled])')?.focus(); };
    const sigueBoton = async (c) => { const e = (await E)?.estrellas?.find((x) => tapada(x) && !empezo(x)), abre = !c.faltan && e, otro = c.sigue ?? d.videos.find((x) => !x.visto && x.id !== id);
      return h`${abre ? h`<a class="boton ancho" href="#estrella-${e.id}">Abrir la estrella de hoy</a>` : ''}${otro ? h`<a class="r-otro dep-${otro.deporte}" href="#video-${otro.id}"><img src="${otro.portada}" width="72" height="128" alt=""><span><b>Sigue: ${otro.titulo}</b><small>${DEPORTE[otro.deporte]}, ${dura(otro.segundos)}</small></span>${c.sigue ? mas(d.premios.video) : ''}</a>` : ''}<a class="boton suave ancho" href="#gemas">Volver a mis gemas</a>`; };
    const sinTapa = () => fin.querySelector('.r-otro img')?.addEventListener('error', (e) => e.target.remove());
    const pips = () => h`<p class="r-pips"><span aria-hidden="true">${Array.from({ length: d.hoy.tope }, (_, i) => gema({ caras: i < d.hoy.videos ? CARAS : 0, t: 20 }))}</span>${d.hoy.videos} de ${d.hoy.tope} videos hoy</p>`;
    const premio = async ({ gemas: gano, explicacion }, antes) => {
      const c = camino(d), costo = d.costoEstrella, caras = d.infinitas ? CARAS : carasDe(d.saldo, costo), nuevas = d.infinitas ? 0 : Math.max(0, caras - carasDe(antes, costo)), pie = await sigueBoton(c); if (!vivo) return;
      muestra('premio', h`<div class="r-joya">${gema({ caras, nuevas, t: 220, clase: 'grande' })}</div><h2><span class="num">+${num(gano)}</span> ${gano === 1 ? 'gema' : 'gemas'}</h2><p>${d.infinitas ? 'Eres creador: las tuyas no se acaban.' : h`Llevas <b class="num" data-llevas>${num(d.saldo)}</b>.`} ${d.infinitas ? '' : c.faltan ? `Te faltan ${num(c.faltan)} para abrir la estrella.` : 'Te alcanza para abrir la estrella.'}</p>${explicacion ? h`<p class="r-porque">${explicacion}</p>` : ''}${pips()}<div class="r-sigue">${pie}</div>`);
      cuentaA(fin.querySelector('[data-llevas]'), antes, d.saldo); sinTapa();
    };
    const cierra = async (porque) => { // sin cuenta lleva derecho a «Entrar»: una hoja aquí se cerraría sola al cambiar de pantalla
      if (!d) { muestra('premio', h`<div class="r-joya">${gema({ caras: 2, nuevas: 2, t: 200, clase: 'grande' })}</div><h2>¿Te sirvió?</h2><p>Con una cuenta gratis, cada video te da gemas para abrir la jugada estrella.</p><div class="r-sigue"><button type="button" class="boton ancho" data-entra>${sesion.entro ? 'Completar mi perfil' : 'Crear mi cuenta'}</button><button type="button" class="boton suave ancho" data-vuelve>Volver a ver</button></div>`); fin.querySelector('[data-entra]').addEventListener('click', () => { recuerdaVolver(); ir(sesion.entro ? 'entrar-datos' : 'entrar-crear'); }); fin.querySelector('[data-vuelve]').addEventListener('click', desdeCero); return; }
      const c = camino(d), tope = porque === 'tope' || (!v.visto && d.hoy.videos >= d.hoy.tope), pie = await sigueBoton(c); if (!vivo) return;
      muestra('premio', h`<div class="r-joya">${gema({ caras: d.infinitas ? CARAS : carasDe(d.saldo, d.costoEstrella), t: 180, clase: 'grande' })}</div><h2>${tope ? 'Completaste los de hoy' : 'Este ya lo sumaste hoy'}</h2><p>Mañana ${tope ? 'los videos vuelven' : 'vuelve'} a dar gemas.${d.infinitas ? '' : ` Tienes ${gemasTexto(d.saldo)}.`}</p>${pips()}<div class="r-sigue">${pie}<button type="button" class="boton linea ancho" data-vuelve>Ver este otra vez</button></div>`);
      fin.querySelector('[data-vuelve]').addEventListener('click', desdeCero); sinTapa();
    };

    // ── controles ──
    const salir = () => { if (location.hash === `#video-${param}`) ir('gemas'); };
    vid.addEventListener('timeupdate', () => { if (!vivo || recarga || vid.seeking || fase !== 'video') return; P.t = vid.currentTime; P.max = Math.max(P.max, P.t); pon(); dice(''); if (Math.abs(P.t - guardado) > 1) { guardado = P.t; guarda(); }
      if ($('[data-suena]').hidden && (vid.mozHasAudio || vid.webkitAudioDecodedByteCount > 0 || vid.audioTracks?.length)) $('[data-suena]').hidden = false; });
    vid.addEventListener('seeking', () => { if (!libre && vid.currentTime > P.max + 0.4) vid.currentTime = P.max; }); // la primera vez no se adelanta
    barra.addEventListener('input', () => { const x = +barra.value; vid.currentTime = libre ? x : Math.min(x, P.max); if (!libre && x > P.max + 0.5) dice('La primera vez va completo.'); pon(); });
    for (const n of ['play', 'playing', 'pause', 'ended']) vid.addEventListener(n, botones);
    const trabado = () => vivo && fase === 'video' && !vid.paused && vid.readyState < 3;
    vid.addEventListener('waiting', () => { clearTimeout(avisoT); avisoT = setTimeout(() => { if (!trabado()) return; dice(navigator.onLine ? 'Cargando…' : 'Sin conexión. Tu avance está guardado.'); avisoT = setTimeout(() => { if (trabado()) { roto = 1; guarda(); dice('Está tardando mucho. Tu avance está guardado.', ['Reintentar', retoma]); } }, 7000); }, 900); });
    vid.addEventListener('playing', () => dice('')); vid.addEventListener('error', falla); vid.addEventListener('ended', acaba);
    vid.muted = false; $('[data-suena]').addEventListener('click', (e) => { vid.muted = !vid.muted; e.currentTarget.setAttribute('aria-pressed', String(!vid.muted)); e.currentTarget.replaceChildren(svg(vid.muted ? 'calla' : 'suena')); });
    toque.addEventListener('click', alterna); play.addEventListener('click', alterna); $('[data-inicio]').addEventListener('click', desdeCero); $('[data-salir]').addEventListener('click', salir); $('[data-leer]')?.addEventListener('click', () => leer(!D.classList.contains('leyendo')));
    D.addEventListener('cancel', (e) => { e.preventDefault(); salir(); });
    D.addEventListener('keydown', (e) => { if (fase !== 'video' || e.ctrlKey || e.metaKey || e.altKey) return; const en = e.target.closest('button,input'); if ((e.key === ' ' && !en) || e.key === 'k') { e.preventDefault(); alterna(); } else if (e.key === 'ArrowLeft' && en !== barra) vid.currentTime = Math.max(0, vid.currentTime - 5); else if (e.key === 'ArrowRight' && en !== barra) vid.currentTime = libre ? vid.currentTime + 5 : Math.min(P.max, vid.currentTime + 5); });
    const veo = () => { if (document.hidden) { volvera = !vid.paused; vid.pause(); guarda(); } else if (volvera && !roto) { volvera = false; corre(); } }, enLinea = () => { if (fase !== 'video') return; if (roto === 1) retoma(); else if (gana && !P.reg && !vid.paused) registra(); };
    document.addEventListener('visibilitychange', veo); addEventListener('online', enLinea); addEventListener('pagehide', guarda);

    D.showModal(); toque.focus({ preventScroll: true }); botones(); pon();
    if (P.t > 1.5) vid.addEventListener('loadedmetadata', () => { vid.currentTime = Math.min(P.t, dur() - 0.3); pon(); dice(`Sigues donde ibas: segundo ${Math.floor(P.t)}.`); }, { once: true });
    if (!ahorra() && !quieto() && navigator.userActivation?.hasBeenActive) corre(); // vino de tocar una portada; con datos ahorrados espera el toque
    return () => { vivo = false; clearTimeout(avisoT); clearTimeout(regT); if (fase === 'video') guarda(); document.removeEventListener('visibilitychange', veo); removeEventListener('online', enLinea); removeEventListener('pagehide', guarda); vid.pause(); vid.removeAttribute('src'); vid.load(); D.close(); };
  },
};

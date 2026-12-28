// Jugadores: una pregunta en grande y la respuesta en una lista para recorrer rápido: quién, qué tiene que pasar, qué tan probable y desde
// qué cuota. En celular son tarjetas; con ancho, la misma lista se lee como tabla (css).
import { h, crudo, datos, noCargo, pct, cuota, num, cuando, hora, diaISO, formato, repinta, enfoca, anuncia, camiseta, escudo, mejorCasa, veredicto, textoProp, DEPORTE, CASAS } from '../base.js';

const CLAVE = 'oddsy2-jugadores', TANDA = 20, DEPS = ['futbol', 'basket', 'tenis'];
const INI = { stat: '', orden: 'mejor', partido: '', q: '' };
const PREGUNTA = {
  futbol: { '': '¿Qué va a hacer cada uno?', shots: '¿Quién va a rematar?', sot: '¿Quién la manda al arco?', goals: '¿Quién va a marcar?', assists: '¿Quién pone el pase de gol?', yc: '¿A quién le sacan tarjeta?' },
  basket: { '': '¿Qué va a hacer cada uno?', pts: '¿Quién va a anotar?', reb: '¿Quién baja los rebotes?', ast: '¿Quién reparte el juego?', '3pm': '¿Quién la mete de tres?', pra: '¿Quién hace de todo?', stl: '¿Quién roba balones?', blk: '¿Quién pone tapones?', to: '¿Quién pierde balones?', ftm: '¿Quién mete los libres?', fta: '¿Quién va a la línea?' },
  tenis: { '': '¿Quién gana su partido?', gana: '¿Quién gana su partido?', set: '¿Quién se lleva al menos un set?' },
};
const CHIP = { pts: 'Puntos', reb: 'Rebotes', ast: 'Asistencias', '3pm': 'Triples', pra: 'Pts + reb + ast', pr: 'Pts + reb', pa: 'Pts + ast', ra: 'Reb + ast', sb: 'Robos + tapones', ftm: 'Libres anotados', fta: 'Libres intentados', gana: 'Gana', set: 'Un set' };
const VERAS = { // lo que habrá cuando haya partidos
  futbol: 'cuántos remates, goles, asistencias y tarjetas le damos a cada jugador',
  basket: 'los puntos, rebotes, asistencias y triples de cada jugador, comparados con lo que dice Betano',
  tenis: 'quién gana su partido, quién se lleva al menos un set y en qué cancha juega mejor cada uno',
};
const lee = () => { try { return JSON.parse(sessionStorage.getItem(CLAVE) || '{}') || {}; } catch { return {}; } };
const guarda = (v) => { try { sessionStorage.setItem(CLAVE, JSON.stringify(v)); } catch { /* sin permiso: no se recuerda y ya */ } };
const llano = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const Mayus = (s) => s[0].toUpperCase() + s.slice(1);
const plural = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
const vuelve = (iso) => { const d = Math.round((Date.parse(diaISO(iso)) - Date.parse(diaISO(Date.now()))) / 864e5); return d <= 0 ? 'hoy' : d === 1 ? 'mañana' : `el ${formato({ day: 'numeric', month: 'long' }).format(new Date(iso))}`; };
const pronto = (x) => Boolean(x) && ['hoy', 'mañana'].includes(vuelve(x.inicio)); // la agenda cuenta hoy; las líneas son de hoy y de mañana
/** Qué se puede decir de un deporte sin inventar, con jugadas.deportes[d]: 'hay' partidos hoy o mañana · 'vuelve' otro día · 'no' hay ni se sabe cuándo · null = no se sabe.
 *  n son las jugadas que recomendamos, no los partidos: cero jugadas no es «sin partidos». */
export const agendaDe = (a) => (!a ? null : a.hoy || a.vivos || a.n || pronto(a.proximo) ? 'hay' : a.hoy == null ? null : a.proximo ? 'vuelve' : 'no');
/** Título y frase cuando no hay a quién mostrar. */
export const sinNadie = (dep, a) => {
  const d = DEPORTE[dep].toLowerCase(), q = agendaDe(a), x = a?.proximo, donde = [x?.texto, x?.ligaNombre].filter(Boolean).join(', ');
  if (q === 'vuelve') return { titulo: `El ${d} vuelve ${vuelve(x.inicio)}`, frase: donde };
  if (q === 'no') return { titulo: `Hoy no hay ${d}`, frase: '' };
  return { titulo: `Todavía no hay jugadores de ${d}`, frase: a?.hoy ? `Hoy ${a.hoy === 1 ? 'hay un partido' : `hay ${num(a.hoy)} partidos`}, pero aún no tenemos los números de cada jugador.` : pronto(x) ? `${Mayus(vuelve(x.inicio))} hay partidos, pero aún no tenemos los números de cada jugador.` : '' };
};
const lista = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
const cara = (l, t) => (l.deporte === 'tenis' || 'ranking' in l ? escudo({ ranking: l.ranking, color: l.color, abbr: l.abbr ?? llano(l.equipo).split(/[\s-]+/).at(-1).slice(0, 3) }, t) : camiseta(l, t));
export const enPalabras = (l) => ({ gana: 'Gana el partido', set: 'Gana al menos un set' })[l.deporte === 'tenis' && l.lado === 'mas' ? l.stat : ''] ?? textoProp(l);

const ico = (d) => crudo(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`), LUPA = ico('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4'), BAJA = ico('m7 10 5 5 5-5');
// El precio de la casa lleva el color del veredicto; las palabras van para quien lo oye y, donde caben, a la vista.
const fila = (l, hay) => {
  const m = mejorCasa(l.casas), mal = l.semaforo === 'desconfia', v = m && !mal ? veredicto(m.precio, l) : null;
  return h`<li><a class="jug" href="#jugador-${l.id}">${cara(l, 44)}<h3>${l.jugador}</h3><p class="que">${enPalabras(l)}</p>
    <p class="donde">${l.deporte === 'tenis' ? `contra ${l.rival}` : l.equipo}, ${cuando(l.inicio)}${l.aviso ? h`<span class="ojo">${/bajas/.test(l.aviso) ? 'Equipo con muchas bajas' : 'Está en duda'}</span>` : ''}</p>
    <b class="cifra num">${(l.p * 100).toFixed(0)}<i>%</i></b><span class="barra" aria-hidden="true" style="--p:${l.p}${l.pMercado == null ? '' : `;--m:${l.pMercado}`}"><i></i>${l.pMercado == null ? '' : crudo('<s></s>')}</span>
    <p class="precio-f num"><span class="desde"><span>${mal ? 'Para nosotros vale' : 'Vale la pena desde'} </span><b>${cuota(mal ? l.vale : l.desde)}</b></span>${m ? h`<span class="casa ${v ? `ver ${v.tono}` : ''}"><span>${m.nombre} </span><b>${cuota(m.precio)}</b>${v ? h`<em>${v.texto}</em>` : ''}</span>` : hay ? h`<span class="casa sin">Sin precio</span>` : ''}</p></a></li>`;
};
// Los nombres de las columnas. En celular solo queda la clave de la barra: es la única vez que se explica la rayita.
const columnas = (marca, hay) => h`<div class="cabe" aria-hidden="true"><span class="c-nom">Jugador</span><span class="c-que">Qué tiene que pasar</span><span class="c-prob"><span class="k-p">Nuestra probabilidad</span>${marca ? h`<span class="k-m">La de Betano</span>` : ''}</span><span class="c-desde">Vale la pena desde</span>${hay ? h`<span class="c-casa">${CASAS.betano.nombre} paga</span>` : ''}</div>`;

export default {
  titulo: 'Jugadores',
  async render(el, { param }) {
    const viejo = lee(); let dep = DEPS.includes(param) ? param : DEPS.includes(viejo.dep) ? viejo.dep : '', f = { ...INI, ...(dep === viejo.dep ? viejo.f : {}) }, cuantos = viejo.vuelve ? viejo.cuantos || TANDA : TANDA, D = null, agenda = null, turno = 0, vivo = true;
    const recuerda = (mas = {}) => guarda({ dep, f, cuantos, ...mas });

    el.innerHTML = h`<header class="pregunta"><div class="segmento tinta" role="group" aria-label="Deporte">${DEPS.map((d) => h`<button type="button" data-dep="${d}" aria-pressed="false">${DEPORTE[d]}<small></small></button>`)}</div><h1></h1><p class="cuantos"></p></header><div class="cuerpo"></div>`;
    const $ = (s) => el.querySelector(s), $$ = (s) => [...el.querySelectorAll(s)], cuerpo = $('.cuerpo');

    const cabeza = () => {
      const p = $('.pregunta'); p.className = `pregunta ${dep ? `dep-${dep}` : ''}`;
      for (const b of $$('[data-dep]')) { b.setAttribute('aria-pressed', b.dataset.dep === dep); b.querySelector('small').textContent = ['vuelve', 'no'].includes(agendaDe(agenda?.[b.dataset.dep])) && !(b.dataset.dep === dep && D?.lineas.length) ? 'sin partidos' : ''; }
      $('h1').textContent = D && !D.lineas.length ? sinNadie(dep, agenda?.[dep]).titulo : PREGUNTA[dep || 'futbol'][f.stat] ?? Mayus(D?.stats.find((s) => s.stat === f.stat)?.nombre ?? 'Jugadores');
    };
    const cuenta = (t) => { const c = $('.cuantos'); if (c.textContent === t) return; c.textContent = t; if (t) anuncia(t); };
    const visibles = () => {
      const q = llano(f.q), una = new Set(), l = D.lineas.filter((x) => (!f.stat || x.stat === f.stat) && (!f.partido || x.partido === f.partido) && (!q || llano(x.jugador).includes(q)));
      const o = { prob: (a, b) => b.p - a.p, hora: (a, b) => a.inicio.localeCompare(b.inicio), nombre: (a, b) => a.jugador.localeCompare(b.jugador, 'es') }[f.orden]; // «mejor» es el orden del servidor
      const bien = l.filter((x) => x.semaforo !== 'desconfia'), mal = l.filter((x) => x.semaforo === 'desconfia');
      if (o) bien.sort(o);
      return { bien: f.stat ? bien : bien.filter((x) => { const k = `${x.liga}-${x.jid}`; return !una.has(k) && una.add(k); }), mal }; // sin estadística elegida, una fila por jugador
    };
    const pinta = () => {
      const { bien, mal } = visibles(), van = bien.slice(0, cuantos), precio = bien.some((l) => l.casas.betano), marca = van.some((l) => l.pMercado != null), quedan = bien.length - van.length;
      cuenta(!bien.length && !mal.length ? 'Ningún jugador con esos filtros' : `${plural(new Set([...bien, ...mal].map((l) => l.jid)).size, 'jugador', 'jugadores')} ${f.partido ? 'en este partido' : 'de hoy y mañana'}`);
      for (const b of $$('.filtro')) b.setAttribute('aria-pressed', b.dataset.stat === f.stat);
      repinta($('.res'), h`${bien.length ? h`<div class="tabla dep-${dep} ${precio ? '' : 'sin-casa'}">${columnas(marca, precio)}<ol class="filas">${van.map((l) => fila(l, precio))}</ol></div>${quedan > 0 ? h`<button type="button" class="boton suave ancho" data-mas>Ver ${Math.min(TANDA, quedan)} más</button>` : ''}`
        : h`<div class="vacio"><h3>${f.q ? h`No encontramos a «${f.q}»` : 'Con esos filtros no queda nadie'}</h3><p>${f.q ? `Solo salen los jugadores de los partidos de hoy y mañana. Revisa el nombre o cambia de deporte.` : 'Prueba con otro partido u otra estadística.'}</p><button type="button" class="boton suave chico" data-limpia>Quitar filtros</button></div>`}
        ${mal.length ? h`<details class="lejos"><summary>${plural(mal.length, 'pronóstico que no te recomendamos', 'pronósticos que no te recomendamos')}</summary><p>En ${mal.length === 1 ? 'este' : 'estos'} nos alejamos más de 10 puntos de lo que dice Betano. Cuando pasa eso, casi siempre el equivocado es nuestro número.</p><ol class="filas dep-${dep}">${mal.slice(0, 30).map((l) => fila(l))}</ol></details>` : ''}
        <p class="nota">${precio ? '«Vale la pena» es según nuestro número: Betano piensa distinto, y puede tener razón. Su rayita va sin lo que se gana la casa.' : dep === 'futbol' ? 'De los jugadores de fútbol todavía no leemos el precio de Betano: compara lo que te paguen con lo que decimos.' : 'Todavía no hemos leído el precio de Betano: compara lo que te paguen con lo que decimos.'} Son estimaciones nuestras, no certezas.${dep === 'tenis' ? '' : ' «Más de 1,5» se cumple con 2.'}</p>`);
    };
    const controles = () => {
      const precio = D.lineas.some((l) => l.casas.betano), ps = D.partidos.filter((p) => p.n);
      if (!ps.some((p) => p.partido === f.partido)) f.partido = '';
      repinta(cuerpo, h`<h2 class="solo-lector" tabindex="-1">Jugadores de hoy y mañana</h2>${D.stats.length > 1 ? h`<div class="filtros" role="group" aria-label="Estadística"><button type="button" class="filtro" data-stat="">Todos</button>${D.stats.map((s) => h`<button type="button" class="filtro" data-stat="${s.stat}">${CHIP[s.stat] ?? Mayus(s.nombre)}</button>`)}</div>` : ''}
        <div class="controles"><label class="campo busca"><span class="solo-lector">Buscar jugador</span>${LUPA}<input type="search" name="q" placeholder="Busca un jugador" autocomplete="off" spellcheck="false" enterkeyhint="search" maxlength="40"></label>
          <label class="campo"><span class="solo-lector">Partido</span><select name="partido"><option value="">${ps.length > 1 ? `${ps.length} partidos` : 'Partido'}</option>${ps.map((p) => h`<option value="${p.partido}">${p.local} vs ${p.visitante}, ${hora(p.inicio)}</option>`)}</select>${BAJA}</label>
          <label class="campo"><span class="solo-lector">Orden</span><select name="orden"><option value="mejor">${precio ? 'Mejor precio' : dep === 'tenis' ? 'Favoritos' : 'Más activos'}</option><option value="prob">Más probable</option><option value="hora">Empieza antes</option><option value="nombre">Por nombre</option></select>${BAJA}</label></div>
        ${D.bajas.length ? h`<details class="lejos"><summary>${plural(D.bajas.length, 'equipo llega', 'equipos llegan')} con muchas bajas</summary><p>A ${lista(D.bajas.map((b) => b.equipo))} les faltan tres o más de los que más minutos juegan. Con tantas bajas nuestros números suelen fallar: lo decimos en cada jugador.</p></details>` : ''}
        ${D.parcial ? h`<p class="bajas">Todavía estamos calculando algunos partidos. <button type="button" class="quita" data-reintenta>Actualizar</button></p>` : ''}<div class="res"></div>${D.leida ? h`<p class="nota">Precios de Betano leídos ${cuando(D.leida)}</p>` : ''}`);
      $('[name=q]').value = f.q; $('[name=partido]').value = f.partido; $('[name=orden]').value = f.orden; pinta();
    };
    // Sin partidos hoy ni mañana en este deporte: el próximo de verdad y qué habrá ahí. Nunca en blanco.
    const receso = () => {
      const a = agenda?.[dep], hay = agendaDe(a) === 'hay', otro = DEPS.find((d) => d !== dep && agendaDe(agenda?.[d]) === 'hay'), gente = D.gente ?? [], tours = [...new Set(gente.map((g) => g.ligaNombre))];
      cuenta(sinNadie(dep, a).frase);
      repinta(cuerpo, h`<h2 class="solo-lector" tabindex="-1">Qué habrá aquí</h2><div class="espera"><p>${hay ? 'Apenas los tengamos' : 'Cuando haya partidos'}, aquí verás ${VERAS[dep]}.</p>${a?.hoy ? h`<a class="boton" href="#hoy">Ver los partidos de hoy</a>` : ''}${otro ? h`<button type="button" class="boton ${a?.hoy ? 'suave' : ''}" data-dep="${otro}">Ver ${DEPORTE[otro].toLowerCase()}</button>` : ''}</div>
        ${D.parcial ? h`<p class="bajas">Una de nuestras fuentes no respondió, así que puede faltar algo. <button type="button" class="quita" data-reintenta>Reintentar</button></p>` : ''}
        ${gente.length ? h`<section class="seccion"><header><h2>Mientras tanto, mira a los de arriba</h2></header><div class="tours">${tours.map((t) => h`<div><h3>${t}</h3><ol class="gente">${gente.filter((g) => g.ligaNombre === t).slice(0, 10).map((g) => h`<li><a href="#jugador-${g.liga}-${g.jid}">${escudo({ ...g, abbr: g.abbr }, 40)}<b>${g.jugador}</b><span class="num">${g.ranking}.º</span></a></li>`)}</ol></div>`)}</div></section>` : ''}`);
    };
    const carga = async ({ fresco = false, suave = false } = {}) => { // suave: deja lo que hay mientras llega lo nuevo
      const t = ++turno; cabeza(); if (!suave) { $('.cuantos').textContent = 'Buscando a los jugadores de hoy…'; cuerpo.innerHTML = h`<div class="huecos" aria-hidden="true">${[1, 2, 3, 4].map(() => h`<i></i>`)}</div>`; }
      try {
        const base = await datos('lineas', { deporte: dep, stat: f.stat, partido: f.partido }, { fresco }); if (t !== turno || !vivo) return;
        D = base; if (!dep) { dep = D.deporte; f = { ...INI }; } if (f.stat && !D.stats.some((s) => s.stat === f.stat)) f.stat = '';
        cabeza(); if (D.lineas.length) controles(); else receso();
      } catch (e) { if (t !== turno || !vivo) return; D = null; $('.cuantos').textContent = ''; repinta(cuerpo, h`<h2 class="solo-lector">Jugadores de hoy y mañana</h2>${noCargo(e)}`); }
    };

    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'), a = e.target.closest('a[href^="#jugador-"]');
      if (a) { recuerda({ vuelve: true }); return; } if (!b) return; const d = b.dataset;
      if (d.dep && d.dep !== dep) { dep = d.dep; f = { ...INI }; cuantos = TANDA; D = null; recuerda(); carga(); $(`.segmento [data-dep=${dep}]`).focus({ preventScroll: true }); scrollTo(0, 0); }
      else if ('stat' in d) { f.stat = f.stat === d.stat ? '' : d.stat; cuantos = TANDA; recuerda(); carga({ suave: true }); }
      else if ('mas' in d) { const n = cuantos; cuantos += TANDA; recuerda(); pinta(); enfoca($$('.tabla>.filas>li')[n]?.querySelector('a')); }
      else if ('limpia' in d) { f = { ...INI }; recuerda(); carga({ suave: true }).then(() => enfoca($('.filtro') ?? $('.cuerpo h2'))); } // el botón se fue con los filtros
      else if ('reintenta' in d) {
        if (b.hasAttribute('aria-disabled')) return; const dice = b.textContent; b.setAttribute('aria-disabled', true); b.textContent = 'Buscando…';
        carga({ fresco: true, suave: true }).then(() => { b.removeAttribute('aria-disabled'); b.textContent = dice; }); // si nada cambió, repinta deja este mismo botón
      }
    });
    el.addEventListener('input', (e) => { if (e.target.name !== 'q') return; f.q = e.target.value; cuantos = TANDA; recuerda(); pinta(); });
    el.addEventListener('change', (e) => { const n = e.target.name; if (n !== 'partido' && n !== 'orden') return; f[n] = e.target.value; cuantos = TANDA; recuerda(); if (n === 'orden') pinta(); else carga({ suave: true }); });

    cabeza();
    datos('jugadas').then((j) => { if (!vivo || !j?.deportes) return; agenda = j.parcial ? Object.fromEntries(Object.entries(j.deportes).filter(([, a]) => agendaDe(a) === 'hay' || a.proximo)) : j.deportes; cabeza(); if (D && !D.lineas.length) receso(); }).catch(() => { /* sin agenda la pantalla sirve igual */ });
    const listo = carga().then(() => { recuerda(); }); // al volver de una ficha salen las mismas filas; hasta dónde ibas lo recuerda app.js
    if (viejo.vuelve) await Promise.race([listo, new Promise((r) => { setTimeout(r, 300); })]);
    return () => { vivo = false; };
  },
};

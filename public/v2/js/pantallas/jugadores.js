// Jugadores: una pregunta en grande y la respuesta en barras. El color de cada fila llega hasta la probabilidad que le damos.
import { h, crudo, datos, noCargo, pct, cuota, num, cuando, hora, diaISO, camiseta, escudo, mejorCasa, veredicto, ver, textoProp, DEPORTE } from '../base.js';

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
  basket: 'los puntos, rebotes, asistencias y triples de cada jugador, contra la línea de Betano',
  tenis: 'quién gana su partido, quién se lleva al menos un set y en qué cancha juega mejor cada uno',
};
const lee = () => { try { return JSON.parse(sessionStorage.getItem(CLAVE) || '{}') || {}; } catch { return {}; } };
const guarda = (v) => { try { sessionStorage.setItem(CLAVE, JSON.stringify(v)); } catch { /* sin permiso: no se recuerda y ya */ } };
const llano = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const Mayus = (s) => s[0].toUpperCase() + s.slice(1);
const plural = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
const vuelve = (iso) => { const d = Math.round((Date.parse(diaISO(iso)) - Date.parse(diaISO(Date.now()))) / 864e5); return d <= 0 ? 'hoy' : d === 1 ? 'mañana' : `el ${new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long' }).format(new Date(iso))}`; };
const pronto = (x) => Boolean(x) && ['hoy', 'mañana'].includes(vuelve(x.inicio)); // la agenda cuenta hoy; las líneas son de hoy y de mañana
const lista = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
const cara = (l, t) => (l.deporte === 'tenis' || 'ranking' in l ? escudo({ ranking: l.ranking, color: l.color, abbr: l.abbr ?? llano(l.equipo).split(/[\s-]+/).at(-1).slice(0, 3) }, t) : camiseta(l, t));
export const enPalabras = (l) => ({ gana: 'Gana el partido', set: 'Gana al menos un set' })[l.deporte === 'tenis' && l.lado === 'mas' ? l.stat : ''] ?? textoProp(l);

const fila = (l) => {
  const m = mejorCasa(l.casas), mal = l.semaforo === 'desconfia', v = m && !mal ? veredicto(m.precio, l) : null;
  return h`<li><a class="jug ${mal ? 'mal' : ''}" href="#jugador-${l.id}" style="--p:${l.p}${l.pMercado == null ? '' : `;--m:${l.pMercado}`}">${l.pMercado == null ? '' : crudo('<i class="casa" aria-hidden="true"></i>')}${cara(l, 50)}
    <div class="quien"><h3>${l.jugador}</h3><p>${enPalabras(l)}</p><small>${l.deporte === 'tenis' ? `contra ${l.rival}` : l.equipo}, ${cuando(l.inicio)}</small></div>
    <div class="cifra"><b class="num">${pct(l.p)}</b><span class="num">${m ? h`${m.nombre} <strong>${cuota(m.precio)}</strong>` : h`vale <strong>${cuota(l.vale)}</strong>`}</span></div>
    ${v || l.aviso ? h`<p class="fallo">${v ? ver(v) : ''}${v ? h`<span class="num">vale ${cuota(l.vale)}</span>` : ''}${l.aviso ? h`<span class="ojo">${/bajas/.test(l.aviso) ? 'Su equipo tiene muchas bajas' : 'Está en duda'}</span>` : ''}</p>` : ''}</a></li>`;
};

export default {
  titulo: 'Jugadores',
  async render(el, { param }) {
    const viejo = lee(); let dep = DEPS.includes(param) ? param : DEPS.includes(viejo.dep) ? viejo.dep : '', f = { ...INI, ...(dep === viejo.dep ? viejo.f : {}) }, cuantos = viejo.vuelve ? viejo.cuantos || TANDA : TANDA, D = null, agenda = null, turno = 0, vivo = true;
    const recuerda = (mas = {}) => guarda({ dep, f, cuantos, ...mas });

    el.innerHTML = h`<header class="pregunta"><div class="deps" role="group" aria-label="Deporte">${DEPS.map((d) => h`<button type="button" data-dep="${d}" aria-pressed="false">${DEPORTE[d]}<small></small></button>`)}</div><h1></h1><p class="cuantos" role="status"></p></header><div class="cuerpo"></div>`;
    const $ = (s) => el.querySelector(s), $$ = (s) => [...el.querySelectorAll(s)], cuerpo = $('.cuerpo');

    const cabeza = () => {
      const p = $('.pregunta'); p.className = `pregunta ${dep ? `dep-${dep}` : ''}`;
      for (const b of $$('[data-dep]')) { b.setAttribute('aria-pressed', b.dataset.dep === dep); const a = agenda?.[b.dataset.dep]; b.querySelector('small').textContent = a && !a.n && !pronto(a.proximo) && !(b.dataset.dep === dep && D?.lineas.length) ? 'sin partidos' : ''; }
      $('h1').textContent = PREGUNTA[dep || 'futbol'][D && !D.lineas.length ? '' : f.stat] ?? Mayus(D?.stats.find((s) => s.stat === f.stat)?.nombre ?? 'Jugadores');
      if (D && !D.lineas.length) { const a = agenda?.[dep], x = a?.proximo; $('h1').textContent = x && !a.n ? `El ${DEPORTE[dep].toLowerCase()} vuelve ${vuelve(x.inicio)}` : a?.n ? `Todavía no hay líneas de ${DEPORTE[dep].toLowerCase()}` : `Hoy no hay ${DEPORTE[dep].toLowerCase()}`; }
    };
    const visibles = () => {
      const q = llano(f.q), una = new Set(), l = D.lineas.filter((x) => (!f.stat || x.stat === f.stat) && (!f.partido || x.partido === f.partido) && (!q || llano(x.jugador).includes(q)));
      const o = { prob: (a, b) => b.p - a.p, hora: (a, b) => a.inicio.localeCompare(b.inicio), nombre: (a, b) => a.jugador.localeCompare(b.jugador, 'es') }[f.orden]; // «mejor» es el orden del servidor
      const bien = l.filter((x) => x.semaforo !== 'desconfia'), mal = l.filter((x) => x.semaforo === 'desconfia');
      if (o) bien.sort(o);
      return { bien: f.stat ? bien : bien.filter((x) => { const k = `${x.liga}-${x.jid}`; return !una.has(k) && una.add(k); }), mal }; // sin estadística elegida, una fila por jugador
    };
    const pinta = () => {
      const { bien, mal } = visibles(), van = bien.slice(0, cuantos), precio = bien.some((l) => l.casas.betano), quedan = bien.length - van.length;
      $('.cuantos').textContent = `${plural(new Set([...bien, ...mal].map((l) => l.jid)).size, 'jugador', 'jugadores')} en ${plural(new Set([...bien, ...mal].map((l) => l.partido)).size, 'partido', 'partidos')} de hoy y mañana`;
      for (const b of $$('.filtro')) b.setAttribute('aria-pressed', b.dataset.stat === f.stat);
      $('.res').innerHTML = h`${bien.length ? h`<ol class="filas dep-${dep}">${van.map(fila)}</ol>${quedan > 0 ? h`<button type="button" class="boton suave ancho" data-mas>Ver ${Math.min(TANDA, quedan)} más</button>` : ''}`
        : h`<div class="vacio"><h3>${f.q ? h`No tenemos líneas de «${f.q}»` : 'Con esos filtros no queda nadie'}</h3><p>${f.q ? `Solo salen los jugadores de los partidos de hoy y mañana. Revisa el nombre o cambia de deporte.` : 'Prueba con otro partido u otra estadística.'}</p><button type="button" class="boton suave chico" data-limpia>Quitar filtros</button></div>`}
        ${mal.length ? h`<details class="lejos"><summary>${plural(mal.length, 'línea que no te recomendamos', 'líneas que no te recomendamos')}</summary><p>En ${mal.length === 1 ? 'esta' : 'estas'} nos alejamos más de 10 puntos de Betano. Cuando pasa eso, casi siempre el equivocado es nuestro número.</p><ol class="filas dep-${dep}">${mal.slice(0, 30).map(fila)}</ol></details>` : ''}
        <p class="nota">${precio ? 'El color llega hasta la probabilidad que le damos; la rayita marca la de Betano, sin su ganancia. Son estimaciones nuestras, no certezas.' : dep === 'futbol' ? 'El color llega hasta la probabilidad que le damos. De los jugadores de fútbol todavía no leemos el precio de Betano: te decimos lo que vale para que lo compares.' : 'El color llega hasta la probabilidad que le damos. Donde no hay precio de Betano, te decimos lo que vale.'}</p>`;
    };
    const controles = () => {
      const precio = D.lineas.some((l) => l.casas.betano), ps = D.partidos.filter((p) => p.n);
      if (!ps.some((p) => p.partido === f.partido)) f.partido = '';
      cuerpo.innerHTML = h`${D.stats.length > 1 ? h`<div class="filtros" role="group" aria-label="Estadística"><button type="button" class="filtro" data-stat="">Todas</button>${D.stats.map((s) => h`<button type="button" class="filtro" data-stat="${s.stat}">${CHIP[s.stat] ?? Mayus(s.nombre)}</button>`)}</div>` : ''}
        <div class="controles"><label class="campo"><span class="solo-lector">Buscar jugador</span><input type="search" name="q" placeholder="Busca un jugador" autocomplete="off" spellcheck="false" enterkeyhint="search" maxlength="40"></label>
          <label class="campo"><span class="solo-lector">Partido</span><select name="partido"><option value="">${ps.length > 1 ? `Los ${ps.length} partidos` : 'Partido'}</option>${ps.map((p) => h`<option value="${p.partido}">${p.local} vs ${p.visitante}, ${hora(p.inicio)}</option>`)}</select></label>
          <label class="campo"><span class="solo-lector">Orden</span><select name="orden"><option value="mejor">${precio ? 'Mejor pagado' : dep === 'tenis' ? 'Favoritos' : 'Más activos'}</option><option value="prob">Más probable</option><option value="hora">Empieza antes</option><option value="nombre">Por nombre</option></select></label></div>
        ${precio ? h`<p class="bajas">Donde dice «vale la pena» es según nuestro número. Betano piensa distinto, y puede tener razón.</p>` : ''}
        ${D.bajas.length ? h`<p class="bajas"><b>Ojo con ${lista(D.bajas.map((b) => b.equipo))}.</b> Les faltan tres o más de los que más minutos juegan, y con tantas bajas nuestros números suelen fallar.</p>` : ''}
        ${D.parcial ? h`<p class="bajas">Todavía estamos calculando algunos partidos. <button type="button" class="quita" data-reintenta>Actualizar</button></p>` : ''}<div class="res"></div>${D.leida ? h`<p class="nota">Precios de Betano leídos ${cuando(D.leida)}.</p>` : ''}`;
      $('[name=q]').value = f.q; $('[name=partido]').value = f.partido; $('[name=orden]').value = f.orden; pinta();
    };
    // Sin partidos hoy ni mañana en este deporte: el próximo de verdad y qué habrá ahí. Nunca en blanco.
    const receso = () => {
      const a = agenda?.[dep], x = a?.proximo, otro = DEPS.find((d) => d !== dep && (agenda?.[d]?.n || pronto(agenda?.[d]?.proximo))), gente = D.gente ?? [], tours = [...new Set(gente.map((g) => g.ligaNombre))];
      $('.cuantos').textContent = x ? [x.texto, x.ligaNombre].filter(Boolean).join(', ') : '';
      cuerpo.innerHTML = h`<div class="espera"><p>Cuando haya partidos, aquí verás ${VERAS[dep]}.</p>${otro ? h`<button type="button" class="boton" data-dep="${otro}">Ver ${DEPORTE[otro].toLowerCase()}</button>` : ''}</div>
        ${D.parcial ? h`<p class="bajas">Una de nuestras fuentes no respondió, así que puede faltar algo. <button type="button" class="quita" data-reintenta>Reintentar</button></p>` : ''}
        ${gente.length ? h`<section class="seccion"><header><h2>Mientras tanto, mira a los de arriba</h2></header><div class="tours">${tours.map((t) => h`<div><h3>${t}</h3><ol class="gente">${gente.filter((g) => g.ligaNombre === t).slice(0, 10).map((g) => h`<li><a href="#jugador-${g.liga}-${g.jid}">${escudo({ ...g, abbr: g.abbr }, 40)}<b>${g.jugador}</b><span class="num">${g.ranking}.º</span></a></li>`)}</ol></div>`)}</div></section>` : ''}`;
    };
    const carga = async ({ fresco = false, suave = false } = {}) => { // suave: deja lo que hay mientras llega lo nuevo
      const t = ++turno; cabeza(); if (!suave) { $('.cuantos').textContent = ''; cuerpo.innerHTML = h`<p class="armando">Buscando las líneas de hoy…</p>`; }
      try {
        const base = await datos('lineas', { deporte: dep, stat: f.stat, partido: f.partido }, { fresco }); if (t !== turno || !vivo) return;
        D = base; if (!dep) { dep = D.deporte; f = { ...INI }; } if (f.stat && !D.stats.some((s) => s.stat === f.stat)) f.stat = '';
        cabeza(); if (D.lineas.length) controles(); else receso();
      } catch (e) { if (t !== turno || !vivo) return; D = null; cuerpo.innerHTML = noCargo(e); }
    };

    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'), a = e.target.closest('a[href^="#jugador-"]');
      if (a) { recuerda({ vuelve: true, y: scrollY }); return; } if (!b) return; const d = b.dataset;
      if (d.dep && d.dep !== dep) { dep = d.dep; f = { ...INI }; cuantos = TANDA; D = null; recuerda(); carga(); $(`.deps [data-dep=${dep}]`).focus({ preventScroll: true }); scrollTo(0, 0); }
      else if ('stat' in d) { f.stat = f.stat === d.stat ? '' : d.stat; cuantos = TANDA; recuerda(); const y = $('.filtros').scrollLeft; carga({ suave: true }).then(() => { const x = $('.filtros'); if (x) { x.scrollLeft = y; $(`.filtro[data-stat="${f.stat}"]`)?.focus({ preventScroll: true }); } }); }
      else if ('mas' in d) { const n = cuantos; cuantos += TANDA; recuerda(); pinta(); $$('.res>.filas>li')[n]?.querySelector('a')?.focus({ preventScroll: true }); }
      else if ('limpia' in d) { f = { ...INI }; recuerda(); carga({ suave: true }); }
      else if ('reintenta' in d) carga({ fresco: true });
    });
    el.addEventListener('input', (e) => { if (e.target.name !== 'q') return; f.q = e.target.value; cuantos = TANDA; recuerda(); pinta(); });
    el.addEventListener('change', (e) => { const n = e.target.name; if (n !== 'partido' && n !== 'orden') return; f[n] = e.target.value; cuantos = TANDA; recuerda(); if (n === 'orden') pinta(); else carga({ suave: true }).then(() => $('[name=partido]')?.focus({ preventScroll: true })); });

    cabeza();
    datos('jugadas').then((j) => { if (!vivo || !j?.deportes) return; agenda = j.parcial ? Object.fromEntries(Object.entries(j.deportes).filter(([, a]) => a.n || a.proximo)) : j.deportes; cabeza(); if (D && !D.lineas.length) receso(); }).catch(() => { /* sin agenda la pantalla sirve igual */ });
    const listo = carga().then(() => { recuerda(); if (viejo.vuelve && viejo.y && vivo) setTimeout(() => { if (el.isConnected) scrollTo(0, viejo.y); }, 0); }); // al volver de una ficha, sigue donde ibas
    if (viejo.vuelve) await Promise.race([listo, new Promise((r) => { setTimeout(r, 300); })]);
    return () => { vivo = false; };
  },
};

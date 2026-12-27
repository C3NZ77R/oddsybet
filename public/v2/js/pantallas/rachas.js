// Rachas: lo que una racha hace creer contra lo que de verdad pasó después, y las rachas de los partidos por jugar.
import { h, crudo, datos, ahora, hora, pct, cuota, num, fecha, cuando, escudo, camiseta, cancha, mejorCasa, botonAviso, datosAviso, datosAvisoProp, DEPORTE } from '../base.js';

const TRES = ['futbol', 'basket', 'tenis'], N = 10;
const memo = { dep: null, evento: {}, /* deporte → qué se repite; abre en el primero que sí tenga número */ k: 9, pagan: false, filtro: 'todo', todas: new Set() }; // para volver de un partido sin perder el sitio
const cien = (p) => Math.round(p * 100), minus = (d) => DEPORTE[d].toLowerCase(), pts = (n) => `${n} ${n === 1 ? 'punto' : 'puntos'}`, dic = (n, s) => `${num(n)} ${s}${n === 1 ? '' : 's'}`;
const quieto = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// ── cuentas puras (test/app2-rachas.test.mjs) ──
// frase: [antes, después] del número de la racha · sigue: qué pasó en el partido siguiente
export const RACHA = {
  futbol: { gana: { nombre: 'Gana', frase: ['Un equipo ganó', 'de sus últimos 10'], sigue: 'El siguiente lo ganó' }, mas25: { nombre: 'Más de 2,5 goles', frase: ['Hubo más de 2,5 goles en', 'de sus últimos 10'], sigue: 'En el siguiente volvió a haberlos' },
    btts: { nombre: 'Marcan los dos', frase: ['Marcaron los dos en', 'de sus últimos 10'], sigue: 'En el siguiente también' }, mas15: { nombre: 'Más de 1,5 goles', frase: ['Hubo más de 1,5 goles en', 'de sus últimos 10'], sigue: 'En el siguiente volvió a haberlos' } },
  basket: { gana: { nombre: 'Gana', frase: ['Un equipo ganó', 'de sus últimos 10'], sigue: 'El siguiente lo ganó' }, jugador: { nombre: 'Un jugador', frase: ['Un jugador cumplió su línea en', 'de sus últimos 10'], sigue: 'En el siguiente la cumplió' },
    total: { nombre: 'Total de puntos', frase: ['La línea de puntos se cumplió en', 'de sus últimos 10'], sigue: 'En el siguiente se cumplió' } },
  tenis: { gana: { nombre: 'Gana', frase: ['Un tenista ganó', 'de sus últimos 10'], sigue: 'El siguiente lo ganó' }, total: { nombre: 'Total de juegos', frase: ['La línea de juegos se cumplió en', 'de sus últimos 10'], sigue: 'En el siguiente se cumplió' } },
};
/** Lo medido para esa racha: la fila de k o, pagando una cuota mínima, el grupo de 8 o más si esa fila sola no alcanza. */
export function lee(estudio, dep, evento, k, pagan = false) {
  const m = estudio.deportes[dep]?.mercados?.[evento]; if (!m) return null;
  const t = pagan ? m.pagan : m, f = t.filas.find((x) => x.de10 === k), g = f.salio == null && k >= t.alta.desde && t.alta.salio != null ? t.alta : null, x = g ?? f;
  // Pagando una cuota mínima quedan los menos probables: lo normal de esos partidos es lo que decía nuestro cálculo, no la base de todos.
  return { casos: x.casos, salio: x.salio, margen: x.margen, normal: pagan ? x.modelo : m.base, pagan, junta: g ? t.alta.desde : null };
}
/** La lectura en una frase: cuánto infla la racha y cuánto dice de verdad. */
export function lectura({ salio, normal, casos, pagan }, k, minimo) {
  if (salio == null) return `Solo hemos visto ${dic(casos, 'caso')} así. Con menos de ${num(minimo)} no damos un número.`;
  const real = cien(salio), infla = k * 10 - real, suma = real - cien(normal);
  const dice = pagan ? Math.abs(suma) <= 2 ? 'Nuestro cálculo, sin mirar la racha, ya lo decía.' : `Son ${pts(Math.abs(suma))} ${suma > 0 ? 'más' : 'menos'} de lo que decía nuestro cálculo.`
    : Math.abs(suma) <= 2 ? 'Es casi lo mismo que pasa siempre.' : suma > 0 ? `Frente a lo normal, la racha suma ${pts(suma)}.` : `Frente a lo normal, resta ${pts(-suma)}.`;
  return `${Math.abs(infla) <= 3 ? 'Aquí lo que parece y lo que pasa casi coinciden.' : infla > 0 ? `La racha promete ${pts(infla)} de más.` : `La mala racha asusta de más: ${pts(-infla)}.`} ${dice}`;
}
// La muestra que paga 1.70 o más solo dice algo aparte si de verdad es otra muestra
const hayPagan = (m) => m.pagan.alta.salio != null && m.pagan.alta.casos < m.alta.casos * 0.9;
export const alterna = (listas) => { const out = []; for (let i = 0; listas.some((l) => i < l.length); i++) for (const l of listas) if (i < l.length) out.push(l[i]); return out; };

// ── dibujo ──
const PELOTA = { futbol: '<path d="m12 7.7 4 2.9-1.5 4.7h-5L8 10.6ZM12 7.7V3M16 10.6l4.7-1.5M14.5 15.3l2.9 4M9.5 15.3l-2.9 4M8 10.6 3.3 9.1"/>', basket: '<path d="M3 12h18M12 3v18M5.7 5.7c3.3 3.6 3.3 9 0 12.6M18.3 5.7c-3.3 3.6-3.3 9 0 12.6"/>', tenis: '<path d="M5.5 5.8c4 3.3 4 9.1 0 12.4M18.5 5.8c-4 3.3-4 9.1 0 12.4"/>' };
const pelota = (d) => crudo(`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/>${PELOTA[d]}</svg>`);
const SI = crudo('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 4 4 8-9"/></svg>'), NO = crudo('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>');
const borde = (x) => (x < 14 ? 0 : x > 86 ? -100 : -50); // la etiqueta no se sale de la franja
// Franja 0–100: lo lleno es lo que pasa, la marca hueca lo que promete la racha y la raya lo normal
const franja = ({ lleno, promete, normal }) => h`<span class="franja" aria-hidden="true"><i class="lleno" style="--x:${cien(lleno)}%"></i><i class="promete" style="--x:${promete}%"></i><i class="normal" style="--x:${cien(normal)}%"></i></span>`;

// ── una racha de hoy ──
const decimo = (u) => `${u.si ? 'Se cumplió' : 'No se cumplió'}${u.rival ? ` contra ${u.rival}` : ''}, ${u.marcador}`;
const diez = (r) => h`<details class="diez"><summary><span class="solo-lector">Sus últimos 10, del más viejo al más nuevo. Abre para ver rival y marcador</span><span class="tiras" aria-hidden="true">${r.ultimos.slice().reverse().map((u) => h`<i class="${u.si ? 'si' : 'no'}">${u.si ? SI : NO}</i>`)}</span><span class="abre">Ver los 10 partidos</span></summary>
  <ol>${r.ultimos.map((u) => h`<li><i class="${u.si ? 'si' : 'no'}">${u.si ? SI : NO}</i><span><span class="solo-lector">${decimo(u)}. </span><span aria-hidden="true">${u.rival ?? 'Rival sin nombre'}</span><small>${fecha(u.fecha)}${u.casa == null ? '' : u.casa ? ', en casa' : ', de visita'}</small></span><b class="num" aria-hidden="true">${u.marcador}</b></li>`)}</ol></details>`;
const quien = (r) => (r.evento === 'jugador' ? { cara: camiseta({ color: r.color, dorsal: r.dorsal }, 52), nombre: r.jugador, contra: `${r.equipo} contra ${r.rival}`, normal: 'Lo que hace siempre' } : (() => { const yo = r[r.de], otro = r[r.de === 'local' ? 'visitante' : 'local']; return { cara: escudo(yo, 52), nombre: yo.corto, contra: `contra ${otro.corto}`, normal: r.deporte === 'tenis' ? 'Lo normal' : `Lo normal en ${r.ligaNombre}` }; })());
const tarjeta = (r) => { const q = quien(r), m = mejorCasa(r.casas), avisa = r.fallo.precio !== 'si' && r.fallo.precio !== 'desconfia' && (r.evento !== 'jugador' || r.deporte === 'basket'), /* de jugador, el servidor solo avisa las de básquet */ href = r.evento === 'jugador' ? `#jugador-${r.liga}-${r.jid}-${r.stat}` : `#partido-${r.partido}`;
  return h`<li class="panel racha dep-${r.deporte}"><header>${q.cara}<div><h3>${q.nombre}</h3><p class="menor">${q.contra} · ${cuando(r.inicio)}</p><p class="menor">${r.torneo ?? r.ligaNombre}</p></div></header>
    <p class="hecho"><span>${r.hecho[0].toUpperCase()}${r.hecho.slice(1)}${r.evento === 'gana' ? '' : ' en'}</span> <b class="num">${r.k} de 10</b></p>${diez(r)}
    <div class="hoy"><p><span>Para este partido estimamos</span><b class="num">${pct(r.p)}</b></p>${franja({ lleno: r.p, promete: r.k * 10, normal: r.base })}
      <dl><div class="d-promete"><dt>La racha promete</dt><dd class="num">${r.k * 10}&nbsp;%</dd></div><div class="d-normal"><dt>${q.normal}</dt><dd class="num">${pct(r.base)}</dd></div></dl></div>
    <p class="fallo ${r.fallo.racha}">${r.fallo.texto}</p>
    <p class="menor">${r.fallo.precio === 'desconfia' ? h`Betano la tenía en ${cuota(m.precio)}${r.leida ? ` a las ${hora(r.leida)}` : ''} y para nosotros vale ${cuota(r.vale)}.` : m ? h`Betano la tenía en <b class="num">${cuota(m.precio)}</b>${r.leida ? ` a las ${hora(r.leida)}` : ''}. Vale <b class="num">${cuota(r.vale)}</b>.` : h`Vale <b class="num">${cuota(r.vale)}</b>. Betano: sin precio leído.`}${r.siguen ? h` En general, con ${r.k} de 10 el siguiente se cumplió ${cien(r.siguen.salio)} de cada 100 veces.` : ''}</p>
    <p class="botones"><a class="boton suave chico" href="${href}">${r.evento === 'jugador' ? 'Ver al jugador' : 'Ver el partido'}</a>${avisa ? botonAviso(r.evento === 'jugador' ? datosAvisoProp(r) : datosAviso(r), 'linea chico') : ''}</p></li>`; };

// ── un deporte sin rachas para mostrar ──
const vacio = (d, x, parcial) => { const p = x?.proximo;
  if (parcial && !x?.partidos && !p) return h`<div class="nada dep-${d}">${pelota(d)}<div><h3>No alcanzó a cargar el ${minus(d)}</h3><p>Puede haber rachas que no estamos viendo.</p><p><button type="button" class="boton suave chico" data-reintenta>Reintentar</button></p></div></div>`;
  return h`<div class="nada dep-${d}">${pelota(d)}<div><h3>${x?.partidos ? `Nadie trae una racha que se salga de lo normal` : p ? `El ${minus(d)} vuelve ${cuando(p.inicio).split(',').slice(0, -1).join(',').replace(/^(?!hoy|mañana)/, 'el ')}` : `No hay ${minus(d)} en los próximos días`}</h3>
    <p>${x?.partidos ? `Miramos ${dic(x.partidos, 'partido')} de hoy y los dos días que siguen. Mejor decirlo que inventar una.` : p ? `${p.texto}, ${p.ligaNombre}. Hasta entonces no hay partidos con racha.` : 'Todavía no hay fecha en las ligas que seguimos.'}</p></div>
    ${x?.llegan?.length ? h`<div class="llegan"><h4>Así llegan los de arriba del ranking</h4><ul>${x.llegan.map((t) => h`<li>${escudo(t, 40)}<div><b>${t.nombre}</b><small>${t.ligaNombre}, puesto ${t.ranking}</small></div><b class="num">${t.k} de 10</b>${t.siguen ? h`<p>Con ${t.k} de 10, el siguiente se gana ${cien(t.siguen.salio)} de cada 100 veces.</p>` : ''}${diez(t)}</li>`)}</ul></div>` : ''}</div>`; };

// ── cómo lo medimos ──
const LIGA = { epl: 'Premier League', laliga: 'LaLiga', seriea: 'Serie A', bundesliga: 'Bundesliga', ligue1: 'Ligue 1', colombia: 'Liga BetPlay', nba: 'NBA', atp: 'ATP', wta: 'WTA' };
const largo = (iso) => new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(iso));
const medida = (E, d, ev) => { const s = E.deportes[d], m = s.mercados[ev], x = { ...s, ...m }, suj = d === 'tenis' ? 'tenistas' : ev === 'jugador' ? 'jugadores' : 'equipos';
  return h`<h3>${DEPORTE[d]}: ${RACHA[d][ev].nombre.toLowerCase()}</h3><p>${x.fuente}, de ${largo(x.desde)} a ${largo(x.hasta)}: ${ev === 'jugador' ? '' : h`${num(s.partidos)} partidos y `}${num(x.sujetos)} ${suj} (${x.ligas.map((l) => LIGA[l] ?? l).join(', ')}).</p>
    <div class="tabla" tabindex="0" role="region" aria-label="Todos los números"><table><thead><tr><th scope="col">Venía de</th><th scope="col">Casos</th><th scope="col">Se cumplió</th><th scope="col">Puede variar</th></tr></thead><tbody>${m.filas.slice().reverse().map((f) => h`<tr><th scope="row">${f.de10} de 10</th><td class="num">${num(f.casos)}</td><td class="num">${f.salio == null ? 'muy pocos' : pct(f.salio)}</td><td class="num">${f.margen >= 0.005 ? `± ${pts(cien(f.margen))}` : ''}</td></tr>`)}</tbody></table></div>`; };

export default {
  titulo: 'Rachas',
  async render(el, { estado }) {
    let R = await datos('rachas'); const E = R.estudio, deps = TRES.filter((d) => E.deportes[d]), pref = (estado.get('deportes') ?? []).filter((d) => TRES.includes(d)), orden = [...new Set([...pref, ...TRES])];
    memo.dep ??= orden.find((d) => deps.includes(d));
    el.innerHTML = h`<section class="verdad" data-verdad><h1>Lo que promete una racha y lo que cumple</h1>
        <div class="cual" role="group" aria-label="Deporte">${deps.map((d) => h`<button type="button" data-dep="${d}">${pelota(d)}<span>${DEPORTE[d]}</span></button>`)}</div>
        <div class="escena"><div class="fondo" data-fondo></div>
          <div class="arma"><div class="tipos" role="group" aria-label="Qué se repite" data-tipos></div><p class="viene" data-viene></p>
            <div class="pelotas"><span data-pelotas aria-hidden="true"></span><input type="range" min="0" max="${N}" step="1" value="${memo.k}" aria-label="Cuántas de las últimas 10 se cumplieron"></div><p class="pista">Desliza sobre las pelotas para cambiar la racha.</p></div>
          <div class="real"><p class="solo-lector" aria-live="polite" data-voz></p><p class="sigue" data-sigue aria-hidden="true"></p><p class="gigante num" aria-hidden="true"><b data-n></b><span data-de>de cada 100 veces</span></p>
            <div class="franja grande" aria-hidden="true"><i class="lleno"></i><i class="promete"></i><i class="normal"></i><span class="e-promete num" data-promete></span><span class="e-normal num" data-normal></span></div>
            <p class="dice" data-dice></p><p class="casos" data-casos></p><button type="button" class="boton oscuro" data-pagan></button></div></div></section>
      <section class="seccion hoy-hay"><header><h2>Las rachas de los próximos partidos</h2></header><p class="nota">Las que más se salen de lo normal, de hoy a dos días. El porcentaje sale de nuestro cálculo del partido, no de la racha.</p>
        <div class="filtros" role="group" aria-label="Filtrar por deporte">${['todo', ...orden].map((d) => h`<button type="button" class="filtro ${d === 'todo' ? '' : `dep-${d}`}" data-filtro="${d}">${d === 'todo' ? 'Todas' : h`<i class="punto"></i>${DEPORTE[d]}`}</button>`)}</div><div data-lista></div></section>
      <section class="seccion"><header><h2>Por qué prometen de más</h2></header><div class="razones"><p><b>En diez partidos cabe mucha suerte.</b> Rivales flojos, un rebote, un penal. El siguiente partido no se acuerda.</p><p><b>La cuota ya la vio.</b> Cuando alguien viene encendido, la casa baja lo que paga. Mira el precio antes que la racha.</p><p><b>Lo normal pesa más.</b> Hay cosas que pasan casi siempre. Una racha solo cuenta si se sale de eso.</p></div>
        <details class="medida"><summary>Cómo lo medimos</summary><div><p>Nos paramos antes de cada partido ya jugado y contamos los 10 anteriores, sin mirar nada de lo que vino después. Luego vimos si se repetía. En las líneas de puntos y juegos contamos igual el más y el menos, contra la línea que daba nuestro cálculo ese día, no la de Betano. Por eso «${cuota(E.cuota)} o más» es nuestra cuota justa, no un precio que alguien pagó. Con menos de ${num(E.minimo)} casos no damos número.</p><div data-medida></div></div></details></section>`;
    const $ = (k) => el.querySelector(`[data-${k}]`), rango = el.querySelector('.pelotas input'), caja = el.querySelector('.franja.grande');
    let cuenta = 0, va = null;

    // 1 · el contraste
    const numero = (a) => { cancelAnimationFrame(cuenta); const n = $('n'); if (a == null) { va = null; n.textContent = '?'; return; } if (va == null || quieto() || document.hidden) { va = a; n.textContent = a; return; }
      const de = va, t0 = performance.now(), paso = (t) => { const u = Math.min(1, (t - t0) / 450), x = Math.round(de + (a - de) * (1 - (1 - u) ** 3)); va = x; n.textContent = x; if (u < 1) cuenta = requestAnimationFrame(paso); }; cuenta = requestAnimationFrame(paso); };
    const eventos = (d) => Object.keys(RACHA[d]).filter((k) => E.deportes[d].mercados[k]?.base != null && k !== 'mas15');
    function escena() {
      const d = memo.dep, evs = eventos(d), ev = memo.evento[d] ??= evs.find((q) => lee(E, d, q, memo.k).salio != null) ?? evs[0], T = RACHA[d][ev], m = E.deportes[d].mercados[ev], puede = hayPagan(m), pagan = memo.pagan && puede, k = memo.k, x = lee(E, d, ev, k, pagan);
      const v = $('verdad'); if (v.dataset.d !== d) { v.dataset.d = d; v.classList.remove(...TRES.map((q) => `dep-${q}`)); v.classList.add(`dep-${d}`); $('fondo').innerHTML = cancha(d); }
      for (const b of el.querySelectorAll('[data-dep]')) b.setAttribute('aria-pressed', String(b.dataset.dep === d));
      const tipos = evs.map((q) => `${q}${q === ev}`).join(); if ($('tipos').dataset.v !== d + tipos) { const foco = $('tipos').contains(document.activeElement); $('tipos').dataset.v = d + tipos; $('tipos').innerHTML = h`${evs.map((q) => h`<button type="button" data-tipo="${q}" aria-pressed="${q === ev}">${RACHA[d][q].nombre}</button>`)}`; if (foco) $('tipos').querySelector('[aria-pressed=true]').focus({ preventScroll: true }); }
      const K = x.junta ? `${x.junta} o más` : k, parece = (x.junta ?? k) * 10; // juntas las de 8 o más, prometen al menos 80
      $('viene').innerHTML = h`${T.frase[0]} <b class="num">${K}</b> ${T.frase[1]}`; $('pelotas').innerHTML = h`${Array.from({ length: N }, (_, i) => h`<i class="${i < k ? 'si' : ''}">${pelota(d)}</i>`)}`;
      rango.value = k; rango.setAttribute('aria-valuetext', `${k} de 10`);
      $('sigue').textContent = `${T.sigue}${pagan ? `, pagando ${cuota(E.cuota)} o más` : ''}`; numero(x.salio == null ? null : cien(x.salio)); $('de').textContent = x.salio == null ? 'muy pocos casos' : 'de cada 100 veces';
      caja.classList.toggle('sin', x.salio == null); for (const [n, p] of [['--lleno', cien(x.salio ?? 0)], ['--promete', parece], ['--normal', cien(x.normal ?? 0)]]) caja.style.setProperty(n, `${p}%`);
      caja.style.setProperty('--dp', `${borde(parece)}%`); caja.style.setProperty('--dn', `${borde(cien(x.normal ?? 0))}%`); caja.classList.toggle('sin-normal', x.normal == null);
      $('promete').textContent = `Parece ${parece}`; $('normal').textContent = x.normal == null ? '' : `${pagan ? 'Nuestro cálculo' : 'Lo normal'}: ${cien(x.normal)}`;
      $('dice').textContent = lectura(x, parece / 10, E.minimo); $('casos').textContent = x.salio == null ? '' : `${dic(x.casos, 'caso')}${x.margen >= 0.005 ? `. Puede variar ${pts(cien(x.margen))} para cada lado` : ''}.`;
      $('voz').textContent = `${T.frase[0]} ${K} ${T.frase[1]}. ${x.salio == null ? 'Muy pocos casos para dar un número' : `${$('sigue').textContent} ${cien(x.salio)} de cada 100 veces`}.`; // el número gira: al lector le llega una sola vez
      const b = $('pagan'); b.hidden = !puede; b.textContent = pagan ? 'Ver con cualquier cuota' : `¿Y si pagan ${cuota(E.cuota)} o más?`; b.setAttribute('aria-pressed', String(pagan));
      $('medida').innerHTML = medida(E, d, ev);
    }

    // 2 · las de los próximos partidos
    const POCAS = 3;
    function lista() {
      const f = memo.filtro, de = (d) => R.rachas.filter((r) => r.deporte === d && Date.parse(r.inicio) > ahora()), van = f === 'todo' ? orden : [f], con = van.filter((d) => de(d).length), sin = van.filter((d) => !de(d).length), todas = alterna(con.map(de)), tope = memo.todas.has(f) ? todas.length : f === 'todo' ? Math.max(POCAS * con.length, 6) : 9, ver = todas.slice(0, tope);
      for (const b of el.querySelectorAll('[data-filtro]')) b.setAttribute('aria-pressed', String(b.dataset.filtro === f));
      $('lista').innerHTML = h`${ver.length ? h`<ul class="rachas">${ver.map(tarjeta)}</ul>` : ''}${todas.length > ver.length ? h`<button type="button" class="boton suave mas" data-mas>Ver las ${num(todas.length)} rachas</button>` : ''}${sin.map((d) => vacio(d, R.deportes[d], R.parcial))}${R.parcial && ver.length ? h`<p class="nota">Alguna liga no respondió a tiempo y puede faltar una racha. <button type="button" class="quita" data-reintenta>Reintentar</button></p>` : ''}`;
    }

    async function reintenta(b) { b.disabled = true; b.textContent = 'Cargando…'; try { R = await datos('rachas', null, { fresco: true }); } catch { /* sigue lo que había, con su botón */ } if (el.contains(b)) lista(); }

    rango.addEventListener('input', () => { memo.k = +rango.value; escena(); });
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-dep],[data-tipo],[data-pagan],[data-filtro],[data-mas],[data-reintenta]'); if (!b || !el.contains(b)) return; const d = b.dataset;
      if (d.dep) { memo.dep = d.dep; escena(); } else if (d.tipo) { memo.evento[memo.dep] = d.tipo; escena(); } else if ('pagan' in d) { memo.pagan = !memo.pagan; escena(); }
      else if ('reintenta' in d) reintenta(b); else if (d.filtro) { memo.filtro = d.filtro; lista(); } else { const n = $('lista').querySelectorAll('.racha').length; memo.todas.add(memo.filtro); lista(); $('lista').querySelectorAll('.racha')[n]?.querySelector('summary').focus({ preventScroll: true }); } });
    escena(); lista();
    return () => cancelAnimationFrame(cuenta);
  },
};

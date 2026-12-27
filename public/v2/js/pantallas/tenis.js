// Tenis. La pieza central es una cancha que se parte según lo que nuestro modelo le da a cada uno: cambia la superficie y se
// mueve la red. Se arma con cualquiera del ranking, así que sirve aunque no haya partidos. Ruta: #tenis-atp-<id>-<id>-arcilla
import { h, crudo, datos, pct, cuota, num, hora, diaISO, ahora, escudo, ligaTag, hoja, mejorCasa, veredicto, ver } from '../base.js';
import { voto } from '../voto.js';

const SUPS = { cemento: 'Cemento', arcilla: 'Arcilla', cesped: 'Césped', techo: 'Bajo techo' }, EN = { cemento: 'en cemento', arcilla: 'en arcilla', cesped: 'en césped', techo: 'bajo techo' };
const CLASES = ['cemento', 'arcilla', 'cesped'], deModelo = (s) => (s === 'techo' ? 'cemento' : s); // bajo techo se calcula como el cemento (lib/app2/tenis.mjs dice por qué)
const TOUR = { atp: 'Hombres', wta: 'Mujeres' }, CIRC = { atp: 'ATP', wta: 'WTA', challenger: 'Challenger', wta125: 'WTA 125' };
const F = (o) => { const f = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', ...o }); return (iso) => f.format(new Date(iso)); };
const diaLargo = F({ weekday: 'long', day: 'numeric', month: 'long' }), dia = F({ day: 'numeric' }), mes = F({ month: 'short' }), mesLargo = F({ month: 'long' }), conMes = F({ day: 'numeric', month: 'short', year: 'numeric' }), conAno = (iso) => conMes(iso).replace(/ de /g, ' ');
const llano = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// Lo que gana cada uno de cada 100; el segundo es lo que le falta al primero, para que siempre sumen 100.
const de100 = (p) => Math.min(99, Math.max(1, Math.round(p * 100))), par = (p) => [de100(p), 100 - de100(p)], mayus = (s) => s[0].toUpperCase() + s.slice(1);
const cuantos = (n, uno, varios = `${uno}s`) => `${num(n)} ${n === 1 ? uno : varios}`;
// La misma cuenta del servidor (fuerza en la superficie y pendiente del circuito): el favorito cambia al instante y los sets y
// los juegos llegan después.
export const gana = (fa, fb, c = 1) => { const p = 1 / (1 + 10 ** ((fb - fa) / 400)); return 1 / (1 + ((1 - p) / p) ** c); };
/** «atp-3623-3782-arcilla» → { tour, a, b, sup }; lo que falte o no sirva queda en null. */
export function leerRuta(param) {
  const m = /^(atp|wta)(?:-(\d{1,12})-(\d{1,12}))?(?:-(cemento|arcilla|cesped|techo))?$/.exec(param ?? ''), dos = m?.[2] && m[2] !== m[3];
  return { tour: m?.[1] ?? null, a: dos ? m[2] : null, b: dos ? m[3] : null, sup: m?.[4] ?? null };
}
/** Las filas del ranking en el orden de una superficie (sin ella, el oficial), con cuánto cambia cada una. */
export function porSuperficie(filas, sup) {
  if (!sup) return filas.map((x, i) => ({ ...x, lugar: x.ranking ?? i + 1, cambio: 0 }));
  return [...filas].sort((x, y) => y.fuerza[sup] - x.fuerza[sup]).map((x, i) => ({ ...x, lugar: i + 1, cambio: x.ranking == null ? 0 : x.ranking - i - 1 }));
}
// Cuándo vuelve. Las copas (United Cup) se calculan aquí, pero no traen jugada en Hoy ni en Predice: ahí la fecha es la del próximo
// torneo de los que cubrimos. Se dicen las dos para que ninguna pantalla parezca contradecir a la otra.
const con = (n) => `${/^(United|Davis|Laver|Billie)/.test(n) ? 'la ' : ''}${n}`;
export function vuelta(torneos, proximo, t = ahora()) {
  const l = torneos.filter((x) => Date.parse(x.inicio) > t), uno = l[0], liga = l.find((x) => !x.copa), otro = proximo ? { nombre: proximo.texto, inicio: proximo.inicio } : liga;
  if (!uno) return otro ? `El tenis vuelve el ${diaLargo(otro.inicio)} con ${con(otro.nombre)}. ` : '';
  if (!uno.copa || !otro) return `El tenis vuelve el ${diaLargo(uno.inicio)} con ${con(uno.nombre)}. `;
  return `${con(uno.nombre).replace(/^l/, 'L')} empieza el ${diaLargo(uno.inicio)}; las jugadas vuelven el ${diaLargo(otro.inicio)} con ${con(otro.nombre)}. `;
}
// Lo que el número no sabe, dicho antes de que alguien le crea de más.
const QUIETO = 60 * 864e5, POCOS = 15;
export function ojos(d, sup, t = ahora()) {
  const o = [], k = deModelo(sup);
  for (const x of d ? [d.a, d.b] : []) {
    const u = x.ultimos[0]; if (u && t - Date.parse(u.fecha) > QUIETO) o.push(`${x.corto} no juega desde el ${dia(u.fecha)} de ${mesLargo(u.fecha)}. El cálculo no sabe cómo vuelve.`);
    if (x.jugados[k] < POCOS) o.push(`Solo tenemos ${cuantos(x.jugados[k], 'partido')} de ${x.corto} ${EN[k]}: ahí lo conocemos poco.`);
  }
  if (sup === 'techo') o.push('Bajo techo usamos el cálculo del cemento. Probamos separarlos con los partidos de 2026 y no acertaba más.');
  return o;
}

// ── piezas ──
const chapa = (s) => h`<i class="chapa s-${s}" aria-hidden="true"></i>`;
const ico = (d) => crudo(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`);
const CAMBIA = ico('M4 8h13l-3-3M20 16H7l3 3');
const puesto = (x) => [x.ranking && `${x.ranking}.º`, x.pais].filter(Boolean).join(' · ');
const mitad = (x, lado) => h`<button type="button" class="mitad" data-elige="${lado}"><span class="quien">${escudo(x, 40)}<span><b>${x.corto}</b><small>${puesto(x)}</small></span></span><span class="cifra num" aria-hidden="true"><b></b><i>%</i></span><span class="cambia">${CAMBIA}Cambiar</span></button>`;
// Reparte `total` entre los marcadores de un lado sin que el redondeo se coma ni regale uno: suman lo mismo que dice la cancha.
export function reparte(ps, total) {
  const s = ps.reduce((x, y) => x + y, 0) || 1, v = ps.map((p) => (p / s) * total), n = v.map(Math.floor);
  for (const i of v.map((x, k) => [x - n[k], k]).sort((x, y) => y[0] - x[0]).slice(0, total - n.reduce((x, y) => x + y, 0)).map((x) => x[1])) n[i]++;
  return n;
}
const terminar = (e, a, b, p) => { const m = Object.entries(e.marcadores).map(([k, v]) => { const [x, y] = k.split('-').map(Number); return { va: x > y, txt: x > y ? k : `${y}-${x}`, v }; }), lados = [m.filter((x) => x.va), m.filter((x) => !x.va)];
  const l = lados.flatMap((xs, i) => { const n = reparte(xs.map((x) => x.v), par(p)[i]); return xs.map((x, k) => ({ ...x, n: n[k] })); }), max = Math.max(...l.map((x) => x.v));
  return h`<div class="reparto"><h3>Cómo puede terminar</h3><ul>${l.map((x) => h`<li class="${x.va ? 'a' : 'b'}"><b>${(x.va ? a : b).corto} ${x.txt}</b><i aria-hidden="true"><s style="width:${((x.v / max) * 100).toFixed(1)}%"></s></i><span class="num">${x.n}</span></li>`)}</ul><p class="menor">De cada 100 partidos como este.</p></div>`; };
const lectura = (d, sup, a, b, p) => { const va = p >= 0.5, fav = va ? a : b, q = va ? p : 1 - p, n = Math.max(...par(p)), e = d?.superficies[deModelo(sup)];
  return h`<p class="dicho">${n <= 52 ? h`<b>Está parejo ${EN[sup]}.</b> ${fav.corto} gana ${n} de cada 100.` : h`<b>${fav.corto} gana ${n} de cada 100 ${EN[sup]}.</b> Eso vale ${cuota(1 / q)}: solo tiene sentido si te pagan ${cuota(1.05 / q)} o más.`}</p>
    ${e ? h`<div class="espera"><p><b class="num">${num(e.juegos)}</b><span>juegos esperados<small>La mitad de las veces, entre ${e.entre[0]} y ${e.entre[1]}</small></span></p><p><b class="num">${num(e.sets, 1)}</b><span>sets en promedio<small>${fav.corto} gana el primero ${par(e.primerSet)[va ? 0 : 1]} de cada 100</small></span></p></div>${terminar(e, a, b, p)}` : ''}`; };
const historia = (d) => { const { cara: c, a, b } = d, bal = ([g, p]) => (g + p ? h`<b class="num">${g}-${p}</b>` : h`<span class="mudo">–<span class="solo-lector"> sin partidos</span></span>`);
  return h`<div class="panel cara"><h3>${c.n ? `Se han visto ${c.n === 1 ? 'una vez' : `${c.n} veces`} desde 2018` : 'No se han enfrentado desde 2018'}</h3>${c.n ? h`<p class="cuentas"><span><b class="num">${c.a}</b>${a.corto}</span><span class="tira" aria-hidden="true"><i style="flex:${c.a}"></i><i style="flex:${c.n - c.a}"></i></span><span><b class="num">${c.n - c.a}</b>${b.corto}</span></p>
      <ul>${c.partidos.map((m) => h`<li>${chapa(m.superficie)}<span><b>Ganó ${m.gano === 'a' ? a.corto : b.corto}</b> <span class="num">${m.marcador}</span><small>${m.torneo ?? SUPS[m.superficie]} · ${conAno(m.fecha)}</small></span></li>`)}</ul>` : h`<p class="mudo">El cálculo sale de cómo les va a los dos contra los demás.</p>`}</div>
    <div class="panel balance"><h3>Los últimos dos años</h3><table><thead><tr><th scope="col">Ganó-perdió</th><th scope="col">${a.corto}</th><th scope="col">${b.corto}</th></tr></thead><tbody>${Object.keys(SUPS).map((k) => h`<tr><th scope="row">${chapa(k)}${SUPS[k]}</th><td>${bal(a.balance[k])}</td><td>${bal(b.balance[k])}</td></tr>`)}</tbody></table>
      ${[a, b].map((x) => (x.ultimos.length ? h`<p class="forma"><b>${x.corto}</b><span>${[...x.ultimos].reverse().map((u) => h`<i class="${u.gano ? 'g' : 'p'}" title="${u.gano ? 'Le ganó a' : 'Perdió con'} ${u.rival}, ${u.marcador}">${u.gano ? 'G' : 'P'}</i>`)}</span><small>El último, ${conAno(x.ultimos[0].fecha)}</small></p>` : ''))}<p class="menor">Partidos del circuito grande, sin contar Challenger. Bajo techo también suma en cemento.</p></div>`; };

const torneo = (t) => { const c = t.campeones, piso = t.techo ? 'techo' : t.superficie, lugar = t.sede && [t.sede.ciudad, t.sede.pais].filter(Boolean).join(', ');
  return h`<li class="torneo"><time datetime="${diaISO(t.inicio)}"><b class="num">${dia(t.inicio)}</b>${mes(t.inicio).replace('.', '')}</time><div><h3>${t.nombre}</h3><p>${piso ? h`${chapa(piso)}${SUPS[piso]} · ` : ''}${[t.grande && 'Grand Slam', t.copa ? 'por países' : t.circuitos.map((x) => CIRC[x]).join(' y ')].filter(Boolean).join(', ')}</p>
    <small>${[lugar, !t.conHora && diaISO(t.fin) !== diaISO(t.inicio) && `hasta el ${dia(t.fin)} de ${mesLargo(t.fin)}`].filter(Boolean).join(' · ')}</small>${c.length ? h`<small>${c.length > 1 ? 'Defienden el título' : 'Defiende el título'} ${c.map((x) => x.nombre).join(' y ')}</small>` : ''}</div></li>`; };
const cruce = ({ m, i }) => { const [x, y] = par(m.p); return h`<li><button type="button" class="cruce" data-cruce="${i}"><span class="${x >= 50 ? 'va' : ''}">${escudo(m.a, 28)}<b>${m.a.nombre}</b><i class="num">${x}</i></span><span class="${x < 50 ? 'va' : ''}">${escudo(m.b, 28)}<b>${m.b.nombre}</b><i class="num">${y}</i></span></button></li>`; };
// Por hora de inicio: en una copa empiezan varios a la vez y repetir la fecha en cada uno no dice nada nuevo.
const cruces = (l) => h`${[...Map.groupBy(l.map((m, i) => ({ m, i })), ({ m }) => m.inicio)].map(([iso, g]) => h`<h4>${mayus(diaLargo(iso))}, ${hora(iso)}</h4><ul>${g.map(cruce)}</ul>`)}`;
const deHoy = (g) => { const j = g.jugada, m = j && mejorCasa(j.casas), s = g.sets?.length ? g.sets.map((x) => x.slice(0, 2).join('-')).join('  ') : '';
  return h`<article class="panel hoy-p"><p class="meta">${ligaTag(g)}<span>${g.estado === 'vivo' ? h`<b class="vivo">En juego</b> ${s}` : g.estado === 'final' ? `Terminó ${s}` : hora(g.inicio)}</span>${g.torneo ? h`<span>${g.torneo}</span>` : ''}</p>${voto(g, 'compacto')}
    ${j && g.estado === 'previa' ? h`<a class="jugada-t" href="#partido-${g.clave}"><span><small>Nuestra jugada</small><b>${j.texto}</b></span><span class="num"><b>${cuota(m ? m.precio : j.vale)}</b><small>${m ? m.nombre : 'es lo que vale'}</small></span>${m ? ver(veredicto(m.precio, j)) : ''}</a>` : h`<a class="mas-t" href="#partido-${g.clave}">Ver el partido</a>`}</article>`; };
const cumple = (x) => h`<li><h3>${x.ligaNombre}</h3><small>${cuantos(x.n, 'partido')}</small><p class="barras"><span>Calculado</span><i aria-hidden="true"><b style="width:${x.dicho * 100}%"></b></i><span class="num">${de100(x.dicho)}</span><span>Ganó</span><i class="real" aria-hidden="true"><b style="width:${x.salio * 100}%"></b></i><b class="num">${de100(x.salio)}</b></p></li>`;
const PLATA = { pocos: 'Es muy poco para saber si deja plata: cualquier cosa ahí puede ser suerte.', suerte: 'Con lo que va, la suerte todavía explica el resultado: no prueba que deje plata.', gana: 'Hasta ahora va ganando más de lo que explica la suerte. Lo que pasó no dice lo que viene.', pierde: 'Hasta ahora va perdiendo: a esos precios no ha valido la pena.' };

export default {
  titulo: 'Tenis',
  async render(el, { param }) {
    const pide = leerRuta(param), listo = (p, ms) => Promise.race([p, new Promise((r) => { setTimeout(r, ms, undefined); })]);
    const partidos = datos('partidos', { deporte: 'tenis' }).catch(() => null), [T, P0] = await Promise.all([datos('tenis'), listo(partidos, 1200)]);
    const busca = (tour, id) => T.ranking[tour].find((x) => x.id === id) ?? T.proximos.flatMap((m) => (m.circuito === tour ? [m.a, m.b] : [])).find((x) => x.id === id) ?? null;
    const S = { tour: pide.tour ?? 'atp', sup: pide.sup ?? 'cemento', cinco: false, a: null, b: null, lista: 'cemento', q: '', n: 10 };
    const pareja = (tour) => { [S.a, S.b] = T.ranking[tour]; S.tour = tour; };
    pareja(S.tour); if (pide.a) { S.a = busca(S.tour, pide.a) ?? { id: pide.a }; S.b = busca(S.tour, pide.b) ?? { id: pide.b }; }

    el.innerHTML = h`<div data-hoy></div><header class="titular"><h1 data-h1></h1><p data-estado></p></header>
      <section class="duelo" aria-label="Comparar dos tenistas"><div class="mandos"><div class="filtros" role="group" aria-label="Circuito">${Object.entries(TOUR).map(([k, n]) => h`<button type="button" class="filtro" data-tour="${k}">${n}</button>`)}</div><button type="button" class="filtro" data-cinco>A cinco sets</button></div>
        <div class="cancha-t" data-cancha></div>
        <div class="sups" role="group" aria-label="Superficie">${Object.entries(SUPS).map(([k, n]) => h`<button type="button" class="sup s-${k}" data-sup="${k}"><span>${n}</span><b class="num"></b></button>`)}</div>
        <p class="solo-lector" aria-live="polite" data-voz></p><div class="resultado"><div data-lectura></div><ul class="ojo" data-ojo></ul></div><div class="historia" data-historia></div></section>
      ${T.torneos.length ? h`<section class="seccion viene"><header><h2>Lo que viene</h2></header><div class="dos"><ol class="torneos">${T.torneos.slice(0, 8).map(torneo)}</ol>
        ${T.proximos.length ? h`<div class="cruces"><h3>Primeros partidos: ${T.proximos[0].torneo}</h3><p class="menor">El número es lo que gana cada uno de cada 100. Toca un partido para verlo en la cancha.</p>${cruces(T.proximos.slice(0, 6))}</div>` : ''}</div></section>` : ''}
      <section class="seccion orden"><header><h2>El ranking cambia con el piso</h2></header><p class="nota" data-cambian></p>
        <div class="filtros" role="group" aria-label="Orden">${[['', T.oficial ? 'Oficial' : 'En general'], ...CLASES.map((k) => [k, SUPS[k]])].map(([k, n]) => h`<button type="button" class="filtro" data-orden="${k}">${k ? chapa(k) : ''}${n}</button>`)}</div>
        <label class="campo"><span class="solo-lector">Buscar tenista</span><input type="search" data-busca placeholder="Buscar tenista o país" autocomplete="off" enterkeyhint="search"></label>
        <ol class="filas" data-filas></ol><button type="button" class="boton suave ancho" data-mas>Ver más</button></section>
      <section class="seccion franqueza" data-franqueza></section>`;
    const $ = (x) => el.querySelector(`[data-${x}]`), pon = (x, v) => { $(x).innerHTML = v; };
    let sigue = true, turno = 0, detalle = null;

    // ── duelo ──
    const p = (sup) => (detalle ? detalle.superficies[deModelo(sup)].p : S.a.fuerza && S.b.fuerza ? gana(S.a.fuerza[deModelo(sup)], S.b.fuerza[deModelo(sup)], T.pendiente[S.tour]) : null);
    let pintados = '';
    const pintaDuelo = () => {
      const quienes = `${S.a.id}-${S.b.id}`, q = p(S.sup), a = detalle?.a ?? S.a, b = detalle?.b ?? S.b;
      if (a.corto && b.corto && quienes !== pintados) { pon('cancha', h`${mitad(a, 'a')}<span class="red" aria-hidden="true"></span>${mitad(b, 'b')}`); pintados = quienes; }
      const c = $('cancha'); c.className = `cancha-t s-${S.sup}`;
      if (q != null) [...c.querySelectorAll('.mitad')].forEach((m, i) => { const x = i ? b : a, n = par(q)[i]; m.style.setProperty('--p', i ? 1 - q : q); m.classList.toggle('va', n >= 50); m.querySelector('.cifra b').textContent = n; m.setAttribute('aria-label', `${x.nombre}: gana ${n} de cada 100 ${EN[S.sup]}. Cambiar tenista`); });
      for (const t of el.querySelectorAll('[data-tour]')) t.setAttribute('aria-pressed', t.dataset.tour === S.tour);
      for (const t of el.querySelectorAll('[data-sup]')) { const k = t.dataset.sup, r = p(k); t.setAttribute('aria-pressed', k === S.sup); t.querySelector('b').textContent = r == null ? '' : `${(r >= 0.5 ? a : b).abbr ?? ''} ${Math.max(...par(r))}`; }
      $('cinco').hidden = S.tour !== 'atp'; $('cinco').setAttribute('aria-pressed', S.cinco);
      if (q != null) { pon('lectura', lectura(detalle, S.sup, a, b, q)); $('voz').textContent = $('lectura').querySelector('b').textContent; } pon('ojo', h`${ojos(detalle, S.sup).map((x) => h`<li>${x}</li>`)}`); pon('historia', detalle ? historia(detalle) : '');
    };
    const trae = async (nueva = true) => {
      const t = ++turno, q = { tour: S.tour, a: S.a.id, b: S.b.id, sets: S.cinco && S.tour === 'atp' ? 5 : null }, D = T.duelo;
      if (nueva) detalle = null;
      if (D && !q.sets && D.tour === q.tour && D.a.id === q.a && D.b.id === q.b) { detalle = D; return pintaDuelo(); }
      pintaDuelo(); if (nueva) $('lectura').insertAdjacentHTML('beforeend', h`<p class="menor">Calculando los sets, los juegos y sus partidos anteriores…</p>`);
      try { const d = await datos('tenis-duelo', q, { vida: 18e5 }); if (!sigue || t !== turno) return; detalle = d; pintaDuelo(); }
      catch (e) { if (!sigue || t !== turno) return; if (!S.a.corto || !S.b.corto) { pareja(S.tour); return trae(); } $('lectura').lastElementChild.outerHTML = h`<p class="menor">${e.message} <button type="button" class="boton chico suave" data-otra>Reintentar</button></p>`; }
    };
    const cambio = (nueva = true) => { history.replaceState(null, '', `#tenis-${S.tour}-${S.a.id}-${S.b.id}-${S.sup}`); return trae(nueva); };
    const pone = (lado, x) => { const otro = lado === 'a' ? 'b' : 'a'; if (S[otro].id === x.id) S[otro] = S[lado]; S[lado] = x; cambio(); };
    const elegir = (lado) => {
      const otro = S[lado === 'a' ? 'b' : 'a'], lista = (q) => { const f = T.ranking[S.tour].filter((x) => x.id !== otro.id && llano(`${x.nombre} ${x.pais ?? ''}`).includes(llano(q).trim())); return f.length ? h`${f.map((x) => h`<li><button type="button" data-id="${x.id}">${escudo(x, 34)}<span><b>${x.nombre}</b><small>${puesto(x)}</small></span></button></li>`)}` : h`<li class="mudo">No está entre los ${T.ranking[S.tour].length} del ranking.</li>`; };
      const d = hoja(otro.corto ? `¿Quién contra ${otro.corto}?` : 'Elige un tenista', h`<div class="p-tenis-elige"><label class="campo"><span class="solo-lector">Buscar tenista</span><input type="search" placeholder="Nombre o país" autocomplete="off" autofocus></label><ul>${lista('')}</ul></div>`), ul = d.querySelector('ul');
      d.querySelector('input').addEventListener('input', (e) => { ul.innerHTML = lista(e.target.value); ul.scrollTop = 0; });
      d.querySelector('input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ul.querySelector('button')?.click(); } });
      ul.addEventListener('click', (e) => { const x = e.target.closest('[data-id]'); if (!x) return; d.close(); pone(lado, busca(S.tour, x.dataset.id)); el.querySelector(`[data-elige="${lado}"]`)?.focus({ preventScroll: true }); });
    };
    const alDuelo = () => el.querySelector('.duelo').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' });

    // ── ranking ──
    const pintaOrden = () => {
      const filas = porSuperficie(T.ranking[S.tour], S.lista), l = S.q ? filas.filter((x) => llano(`${x.nombre} ${x.pais ?? ''}`).includes(llano(S.q).trim())) : filas;
      for (const t of el.querySelectorAll('[data-orden]')) t.setAttribute('aria-pressed', t.dataset.orden === S.lista);
      const k = S.lista, fijos = filas.filter((x) => x.ranking && x.ranking <= 50 && x.jugados[k] >= POCOS).sort((x, y) => y.cambio - x.cambio), sube = fijos[0], baja = fijos.at(-1);
      pon('cambian', !k ? 'El oficial suma los puntos del último año. Elige una superficie y te mostramos quién es más fuerte ahí, según nuestro cálculo.' : sube && baja && sube.cambio > 0 && baja.cambio < 0 ? h`${mayus(EN[k])}, <b>${sube.corto}</b> sube del ${sube.ranking} al ${sube.lugar} y <b>${baja.corto}</b> baja del ${baja.ranking} al ${baja.lugar}. Es nuestro orden entre los ${filas.length} primeros, no el oficial.` : `Es nuestro orden ${EN[k]} entre los ${filas.length} primeros, no el oficial.`);
      pon('filas', l.length ? h`${l.slice(0, S.n).map((x) => h`<li><b class="lugar num">${x.lugar}</b><a href="#jugador-${S.tour}-${x.id}">${escudo(x, 36)}<span><b>${x.nombre}</b><small>${[x.pais, k ? x.ranking && `${x.ranking}.º oficial` : x.puntos != null && `${num(x.puntos)} puntos`].filter(Boolean).join(' · ')}</small></span></a>${k && x.cambio ? h`<span class="cambio ${x.cambio > 0 ? 'sube' : 'baja'} num"><span class="solo-lector">${x.cambio > 0 ? 'sube' : 'baja'} </span>${x.cambio > 0 ? '↑' : '↓'}\u00a0${Math.abs(x.cambio)}</span>` : ''}<button type="button" class="ico" data-compara="${x.id}" aria-label="Comparar a ${x.nombre}">${CAMBIA}</button></li>`)}` : h`<li class="mudo">No está entre los ${filas.length} primeros.</li>`);
      $('mas').hidden = l.length <= S.n;
    };

    // ── hoy ── (si hay partidos, van primero; si no, se dice cuándo vuelve)
    let P = P0; const vistos = { n: 8 };
    const pintaHoy = () => {
      const hoy = diaISO(ahora()), l = (P?.partidos ?? []).filter((g) => g.deporte === 'tenis' && (g.estado === 'vivo' || diaISO(g.inicio) === hoy)).sort((x, y) => (y.estado === 'vivo') - (x.estado === 'vivo') || (x.estado === 'final') - (y.estado === 'final') || Boolean(y.jugada) - Boolean(x.jugada) || x.inicio.localeCompare(y.inicio));
      pon('hoy', l.length ? h`<header class="titular"><h1>Tenis de hoy</h1><p>${cuantos(l.length, 'partido')}. Di quién gana y mira nuestra jugada.</p></header><div class="hoy-l">${l.slice(0, vistos.n).map(deHoy)}</div>${l.length > vistos.n ? h`<button type="button" class="boton suave ancho" data-todos>Ver los otros ${l.length - vistos.n}</button>` : ''}` : '');
      $('h1').textContent = 'Arma el partido que quieras'; const tit = $('h1').closest('.titular'); tit.classList.toggle('segundo', l.length > 0);
      $('estado').textContent = l.length ? 'Elige dos tenistas y cambia el piso: la red se corre hacia el que tiene menos opción.' : `${P ? 'Hoy no hay partidos en nuestros torneos. ' : ''}${vuelta(T.torneos, P?.proximos?.tenis)}Mientras tanto, enfrenta a dos y cambia el piso.`;
      return l.some((g) => g.estado === 'vivo');
    };
    let reloj = null; const vigila = (hay) => { clearInterval(reloj); if (hay) reloj = setInterval(async () => { if (document.hidden) return; const m = await datos('marcadores', null, { fresco: true }).catch(() => null); if (!sigue || !m) return; for (const g of P.partidos) { const v = m.vivos?.[g.clave]; if (v) { g.estado = v.estado; g.detalle = v.detalle; g.sets = v.sets ?? g.sets; g.gana = v.gana ?? g.gana; if (v.local != null) g.local = { ...g.local, puntos: v.local?.puntos ?? v.local }; if (v.visitante != null) g.visitante = { ...g.visitante, puntos: v.visitante?.puntos ?? v.visitante }; } } pintaHoy(); }, 30_000); };

    // ── qué tan bien nos va ──
    const pintaFranqueza = (R) => {
      const d = R?.deportes?.find((x) => x.clave === 'tenis'), c = R?.conCuota?.tenis;
      pon('franqueza', h`<header><h2>${c?.juicio === 'gana' ? 'Cómo nos va en tenis' : 'Acertar no es lo mismo que ganar plata'}</h2></header><div class="dos"><div class="franco">${d?.n ? h`<p>En la app llevamos <b>${cuantos(d.n, 'partido')} de tenis</b> cerrados. Dijimos ${de100(d.dicho)} de cada 100 y se cumplieron <b>${de100(d.salio)}</b>.</p>` : ''}
          ${c ? h`<p><b>Con el precio de Betano guardado solo hay ${cuantos(c.partidos, 'partido')}.</b> ${PLATA[c.juicio] ?? PLATA.pocos}</p>` : h`<p>Decir bien quién gana no basta: la casa ya lo sabe y lo cobra en el precio.${R ? ' Todavía no tenemos partidos de tenis con el precio guardado para medir eso.' : ''}</p>`}
          <p class="mudo">Por eso cada jugada dice desde cuánto vale la pena. Si no lo pagan, no la juegues.</p><a class="boton suave" href="#registro">Ver el registro completo</a></div>
        ${T.medido.length ? h`<div class="panel prueba"><h3>Cuando elegimos ganador, de cada 100</h3><ul>${T.medido.map(cumple)}</ul><p class="menor">Partidos de 2026, rehechos solo con lo que se sabía antes de cada uno.</p></div>` : ''}</div>`);
    };

    el.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
      if (d.elige) elegir(d.elige);
      else if (d.sup) { S.sup = d.sup; history.replaceState(null, '', `#tenis-${S.tour}-${S.a.id}-${S.b.id}-${S.sup}`); pintaDuelo(); if (!detalle) trae(); }
      else if (d.tour) { if (d.tour === S.tour) return; pareja(d.tour); S.n = 10; pintaOrden(); cambio(); }
      else if (d.cinco != null) { S.cinco = !S.cinco; trae(false); }
      else if (d.otra != null) trae();
      else if (d.cruce) { const m = T.proximos[d.cruce]; Object.assign(S, { tour: m.circuito, a: m.a, b: m.b, sup: m.superficie, cinco: false }); pintaOrden(); cambio(); alDuelo(); }
      else if (d.compara) { const x = busca(S.tour, d.compara); if (S.a.id !== x.id && S.b.id !== x.id) pone('a', x); alDuelo(); }
      else if (d.orden != null) { S.lista = d.orden; S.n = 10; pintaOrden(); }
      else if (d.mas != null) { const n = S.n; S.n += 20; pintaOrden(); $('filas').children[n]?.querySelector('a')?.focus({ preventScroll: true }); }
      else if (d.todos != null) { vistos.n = 999; pintaHoy(); }
    });
    $('busca').addEventListener('input', (e) => { S.q = e.target.value; S.n = 10; pintaOrden(); });
    vigila(pintaHoy()); pintaOrden(); pintaFranqueza(null); trae();
    if (P0 === undefined) partidos.then((x) => { if (sigue) { P = x; vigila(pintaHoy()); } });
    datos('resumen').then((r) => { if (sigue) pintaFranqueza(r); }, () => {});
    return () => { sigue = false; clearInterval(reloj); };
  },
};

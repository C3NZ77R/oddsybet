// Jugador: sus últimos juegos en barras y una línea que se arrastra. Al moverla cambian las veces que la pasó, nuestra
// probabilidad y lo que vale. Sirve para los tres deportes; el tenista además trae sus canchas y el futbolista sus minutos.
import { h, crudo, datos, pct, cuota, num, cuando, formato, camiseta, escudo, regla, precios, veredicto, porque, ver, botonAviso, datosAvisoProp, repinta, SUPERFICIE } from '../base.js';
import { propOver } from '../../../betmath.js';

const CORTO = { pts: 'Puntos', reb: 'Rebotes', ast: 'Asistencias', '3pm': 'Triples', pra: 'Pts + reb + ast', pr: 'Pts + reb', pa: 'Pts + ast', ra: 'Reb + ast', sb: 'Robos + tapones', ftm: 'Libres anotados', fta: 'Libres intentados' };
const UNO = { remates: 'remate', 'remates al arco': 'remate al arco', goles: 'gol', asistencias: 'asistencia', tarjetas: 'tarjeta', 'faltas cometidas': 'falta cometida', 'faltas recibidas': 'falta recibida', puntos: 'punto', rebotes: 'rebote', triples: 'triple', robos: 'robo', tapones: 'tapón', pérdidas: 'pérdida',
  canastas: 'canasta', 'tiros libres anotados': 'tiro libre anotado', 'tiros libres intentados': 'tiro libre intentado', 'sets ganados': 'set ganado', 'juegos ganados': 'juego ganado' };
const VENTANAS = [['5', '5', 'Últimos 5'], ['10', '10', 'Últimos 10'], ['20', '20', 'Últimos 20'], ['temp', 'Temporada', 'Esta temporada'], ['todo', 'Todo', 'Todos los que tenemos']];
const CANCHA = { dura: SUPERFICIE.cemento, polvo: SUPERFICIE.arcilla, pasto: SUPERFICIE.cesped }, GANO = { G: 'ganó', P: 'perdió', E: 'empató' };
const coma = (x) => String(x).replace('.', ','), Mayus = (s) => s[0].toUpperCase() + s.slice(1), lin = (lado, L) => `${lado === 'mas' ? 'Más' : 'Menos'} de ${coma(L)}`;
const dia = (iso, conAno) => formato({ ...(conAno ? { year: 'numeric' } : { weekday: 'short' }), day: 'numeric', month: 'short' }).format(new Date(iso)).replace(/ de /g, ' ');
const viejo = (iso) => Date.now() - Date.parse(iso) > 300 * 864e5; // sin el año, un juego de hace once meses se confunde
const flecha = (d) => crudo(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`);
const sigla = (n) => String(n ?? '').normalize('NFD').replace(/\p{M}/gu, '').split(/[\s-]+/).at(-1).slice(0, 3).toUpperCase();

const gusto = { ventana: '10', lugar: '' }; // se conserva al saltar entre estadísticas y jugadores
const titula = (t) => { document.title = `${t} · Oddsy Bet`; }; // app.js pone «Jugador» antes de cargar: el nombre se sabe después
const noEsta = (el) => { el.innerHTML = h`<div class="titular"><h1>No encontramos a ese jugador</h1><p>Puede que el enlace esté cortado. Mira los que juegan hoy y mañana.</p></div><p><a class="boton" href="#jugadores">Ver los jugadores</a></p>`; };

// Una línea nuestra vista del lado que se mire: del contrario, la probabilidad y el precio de ese lado.
const cara = (l, lado) => {
  if (lado === l.lado) return l;
  const q = 1 - l.p, b = lado === 'mas' ? l.betanoMas : l.betanoMenos;
  return { ...l, contra: true, lado, p: q, vale: +(1 / q).toFixed(2), desde: +(1.05 / q).toFixed(2), casas: { betano: b ?? null }, ...(l.pMercado != null && { pMercado: 1 - l.pMercado, brecha: -l.brecha }) };
};
// Nuestro número y el de Betano en la misma escala. La franja son 10 puntos alrededor: fuera de ahí no nos creemos.
const escala = (c) => {
  const a = c.p * 100, m = c.pMercado * 100, dx = (x) => (x < 16 ? '-14px' : x > 84 ? 'calc(-100% + 14px)' : '-50%'), i = Math.max(0, m - 10), f = Math.min(100, m + 10);
  return h`<figure class="escala"><div role="img" aria-label="Nosotros decimos ${pct(c.p)} y Betano ${pct(c.pMercado)}">
    <span class="dice" style="left:${a}%;--dx:${dx(a)}">Nosotros <b class="num">${pct(c.p)}</b></span>
    <div class="via"><i class="franja" style="left:${i}%;width:${f - i}%"></i><i class="tramo" style="left:${Math.min(a, m)}%;width:${Math.abs(a - m)}%"></i><i class="p-merc" style="left:${m}%"></i><i class="p-nos" style="left:${a}%"></i></div>
    <span class="dice abajo" style="left:${m}%;--dx:${dx(m)}">Betano <b class="num">${pct(c.pMercado)}</b></span></div>
    <figcaption class="nota">El de Betano sale de su precio, sin su ganancia. Fuera de la franja no nos creemos.</figcaption></figure>`;
};
export const fallo = (c) => { const b = c.casas.betano, v = veredicto(b, c); return h`<p class="fallo ${v.tono}"><b>${v.texto}.</b> ${porque(b, c)}</p>`; };
// Lo que se puede vigilar es lo que Betano publica: las líneas de básquet y quién gana en tenis. En fútbol no leemos ninguna.
const avisoDe = (c, D) => {
  const a = datosAvisoProp(c), clave = c.contra ? `${a.clave}-contra` : a.clave;
  if (D.deporte === 'basket') return { ...a, clave };
  if (D.deporte !== 'tenis' || c.stat !== 'gana') return null;
  const quien = c.contra ? (D.nombre === c.local ? c.visitante : c.local) : D.nombre;
  return { ...a, clave, texto: `Gana ${quien}`, sub: `${c.local} vs ${c.visitante}`, mercado: 'ml', seleccion: quien, linea: null, stat: undefined, jugador: undefined };
};
const enFrase = (c, D) => (D.deporte !== 'tenis' ? `${lin(c.lado, c.linea).toLowerCase()} ${c.statNombre}` : c.stat === 'gana' ? (c.lado === 'mas' ? 'que gane el partido' : 'que lo pierda') : c.lado === 'mas' ? 'que gane al menos un set' : 'que no gane ningún set');
const decision = (c, D) => {
  const ptos = Math.round(Math.abs(c.brecha ?? 0) * 100), mal = c.semaforo === 'desconfia', av = avisoDe(c, D), ojo = c.aviso ? h`<p class="ojo">${c.aviso}</p>` : '';
  if (mal) return h`<header><h2>Esta no te la recomendamos</h2><p class="menor">${Mayus(enFrase(c, D))}</p></header><p class="fallo">Nosotros decimos <b>${pct(c.p)}</b> y Betano <b>${pct(c.pMercado)}</b>. Cuando nos alejamos ${ptos} puntos, casi siempre el equivocado es nuestro número.</p>${ojo}${escala(c)}<details><summary>Ver el precio de todas formas</summary>${precios(c.casas)}</details>`;
  if (!c.casas.betano) return h`<header><h2>${Mayus(enFrase(c, D))}</h2></header><p class="fallo pide"><b>Vale la pena desde ${cuota(c.desde)}.</b> La cuota justa es ${cuota(c.vale)}. Todavía no hemos leído el precio de Betano: compárala con lo que paga tu casa.</p>${ojo}${av ? botonAviso(av, 'ancho') : ''}`;
  return h`<header><h2>${Mayus(enFrase(c, D))}</h2></header>${fallo(c)}
    ${c.semaforo === 'distinto' ? h`<p class="ojo">Ojo: vamos ${ptos} puntos por ${c.brecha > 0 ? 'encima' : 'debajo'} de Betano. Puede que hayamos visto algo o que estemos equivocados.</p>` : ''}${ojo}${regla(c)}${av && c.casas.betano < c.desde ? botonAviso(av, 'ancho') : ''}${Object.values(c.casas).filter(Boolean).length > 1 ? precios(c.casas) : ''}${escala(c)}`;
};
const sinLinea = (D) => h`<header><h2>${D.estado === 'fuera' ? 'No juega el próximo' : 'Todavía no tiene línea'}</h2></header><p class="fallo">${D.estado === 'fuera' ? 'Está reportado como baja, así que no le ponemos línea.' : D.proximo ? 'Le ponemos línea desde el día antes de su partido, si ya jugó lo suficiente.' : 'No tiene un partido programado cerca.'} Mientras tanto, mueve la raya y mira cuántas veces la pasó.</p>`;

// ── lo propio de cada deporte ──
const minutero = (D, C) => {
  const con = D.juegos.slice(0, 12).filter((g) => g[C.min] != null).slice(0, 10); if (con.length < 3) return '';
  const fut = D.deporte === 'futbol', cols = (fut ? [['shots', 'Remates'], ['sot', 'Al arco'], ['goals', 'Goles']] : [['pts', 'Pts'], ['reb', 'Reb'], ['ast', 'Ast']]).filter(([k]) => C[k] >= 0), prom = con.reduce((s, g) => s + g[C.min], 0) / con.length, llenos = con.filter((g) => g[C.min] >= 90).length, tope = fut ? 90 : 48;
  return h`<header><h2>${fut ? `Juega ${num(prom)} minutos y ${llenos ? `completó ${llenos} de sus últimos ${con.length}` : 'no viene completando partidos'}` : `Juega ${num(prom)} minutos por partido`}</h2></header>
    <table class="tabla"><thead><tr><th scope="col">Partido</th><th scope="col">Minutos</th>${cols.map(([, t]) => h`<th scope="col" class="n">${t}</th>`)}</tr></thead><tbody>${con.map((g) => h`<tr><th scope="row"><b>${g[C.rival]}</b><small>${dia(g[C.fecha], viejo(g[C.fecha]))}${g[C.casa] ? '' : ', visita'}</small></th><td class="min"><i style="width:${(Math.min(tope, g[C.min]) / tope) * 100}%"></i><span class="num">${num(g[C.min])}′</span></td>${cols.map(([k]) => h`<td class="n num ${g[C[k]] ? '' : 'cero'}">${g[C[k]] ?? '–'}</td>`)}</tr>`)}</tbody></table>`;
};
const canchas = (D) => {
  const l = D.superficies.filter((s) => s.jugados), con = l.filter((s) => s.jugados >= 5 && s.puesto).sort((a, b) => a.puesto - b.puesto), max = Math.max(...l.map((s) => s.ganados / s.jugados), 0.01); if (!l.length) return '';
  return h`<header><h2>${con.length > 1 && con[0].puesto < con[1].puesto ? `Donde mejor juega es en ${CANCHA[con[0].superficie].toLowerCase()}` : 'Cómo le va en cada cancha'}</h2></header>
    <ul class="canchas">${l.map((s) => h`<li><h3>${CANCHA[s.superficie]}</h3><p class="gana num">${pct(s.ganados / s.jugados)}</p><div class="vara" aria-hidden="true"><i style="width:${(s.ganados / s.jugados / Math.max(max, 1)) * 100}%"></i></div><p>Ganó ${s.ganados} de ${s.jugados}.${s.puesto ? ` ${s.puesto}.º de los que mejor juegan ahí.` : ''}</p>${s.elo ? h`<small class="num">Nuestro puntaje: ${num(s.elo)}</small>` : ''}</li>`)}</ul>
    <p class="nota">Partidos de los últimos dos años. El puesto sale de nuestro puntaje, que sube o baja según a quién le gana cada uno, entre los 150 primeros del ranking.</p>`;
};
const ultimosTenis = (D) => (!D.ultimos?.length ? '' : h`<header><h2>Sus últimos partidos</h2></header><ol class="partidos">${D.ultimos.map((m) => h`<li><span class="res ${m.gano ? 'g' : ''}">${m.gano ? 'Ganó' : 'Perdió'}</span><div><b>${m.rival}</b><small>${[m.torneo, CANCHA[m.superficie]?.toLowerCase(), dia(m.fecha, viejo(m.fecha))].filter(Boolean).join(', ')}</small></div><span class="num">${m.marcador}</span></li>`)}</ol>`);

// Las demás líneas, en la misma tabla de Partido: lo que le damos, lo que vale y lo que paga Betano. Sin ningún precio leído, la última dice desde cuánto vale la pena.
const dicho = (t) => h`<span class="solo-lector">${t} </span>`;
const nombreLinea = (o, ten) => (ten ? { gana: 'Gana el partido', set: 'Gana al menos un set' }[o.stat] : `${lin(o.lado, o.linea)} ${/ \+ /.test(CORTO[o.stat] ?? '') ? CORTO[o.stat].toLowerCase() : o.statNombre}`);
const tablaLineas = (l, titulo, ten) => { const hay = l.some((o) => o.casas.betano);
  return h`<header><h2>${titulo}</h2></header><div class="otras"><p class="cols" aria-hidden="true"><span></span><span>Le damos</span><span>Vale</span><span>${hay ? 'Betano' : 'Desde'}</span></p>${l.map((o) => { const b = o.casas.betano;
    return h`<a class="otra" href="#jugador-${o.id}" data-linea="${o.stat}"><span class="cols"><h3>${nombreLinea(o, ten)}</h3><b class="num">${pct(o.p)}</b><span class="num">${dicho('Vale')}${cuota(o.vale)}</span><span class="num ult">${dicho(hay ? 'Betano' : 'Vale la pena desde')}${cuota(hay ? b : o.desde)}</span>${o.semaforo === 'desconfia' ? h`<span class="dice-v">No nos la creemos</span>` : hay ? h`<span class="dice-v">${b ? ver(veredicto(b, o)) : 'Sin precio'}</span>` : ''}</span><i class="relleno" style="width:${o.p * 100}%"></i></a>`; })}</div>`; };

export default {
  titulo: 'Jugador',
  async render(el, { param }) {
    const m = /^([a-z0-9]{2,14})-((?:ls)?\d{1,12})(?:-([a-z0-9]{2,8}))?$/.exec(param); if (!m) return noEsta(el);
    let D; try { D = await datos('jugador', { liga: m[1], id: m[2] }); } catch (e) { if (e.status === 404 || e.status === 400) return noEsta(el); throw e; }
    if (!el.isConnected) return undefined; // mientras cargaba se fue a otra pantalla
    const ten = D.deporte === 'tenis', C = new Proxy(Object.fromEntries(D.columnas.map((c, i) => [c, i])), { get: (o, k) => o[k] ?? -1 }), grafico = (l) => (ten ? 'sets' : l.stat), apodo = D.nombre.split(' ')[0];
    titula(D.nombre);
    const pedida = D.lineas.find((l) => l.stat === m[3]), hay = (k) => D.stats.some((s) => s.stat === k);
    const s = { stat: '', lado: 'mas', L: 0.5, sel: 0, a: D.proximo?.a ?? 3 }; let P = null, refs = [], S = null, lista = [], geo = null, reloj = 0, tope = 2, ix = -1;
    const formatos = ten && [3, 5].every((a) => D.juegos.filter((g) => g[C.a] === a).length > 2), lugares = ten ? [['', 'Todos'], ...Object.entries(CANCHA).filter(([k]) => D.juegos.some((g) => g[C.superficie] === k))] : [['', 'Todos'], ['casa', 'En casa'], ['visita', 'De visita']];
    if (!lugares.some(([k]) => k === gusto.lugar)) gusto.lugar = ''; if (ten && gusto.ventana === 'temp') gusto.ventana = '10';
    const ventanas = ten ? VENTANAS.filter(([k]) => k !== 'temp') : VENTANAS, x = D.proximo;

    el.innerHTML = h`<div class="rejilla">
      <header class="cab">${ten ? escudo({ ranking: D.ranking, color: D.color, abbr: D.abbr }, 92) : camiseta(D, 92)}<div><h1>${D.nombre}</h1>
        <p>${ten ? h`${D.ranking ? `${D.ranking}.º del ranking ${/^wta/.test(D.liga) ? 'WTA' : 'ATP'}` : D.ligaNombre}${D.anio.jugados ? h`<span class="mudo">, ${D.anio.ganados} de ${D.anio.jugados} ganados este año</span>` : ''}` : [D.pos, D.equipo].filter(Boolean).join(', ')}</p>
        <p class="mudo">${x ? h`<a href="#partido-${x.partido}">${x.casa === false ? `Visita a ${x.rival}` : `Contra ${x.rival}`}</a>, ${cuando(x.inicio)}` : D.parcial ? '' : ten ? 'Sin partido hoy ni mañana' : 'Sin partido programado'}</p>${D.estado ? h`<p>${D.estado === 'fuera' ? h`<span class="ver no">Está de baja</span>` : h`<span class="ver justo">En duda por lesión</span>`}</p>` : ''}</div></header>
      ${D.stats.length ? h`<div class="filtros" role="group" aria-label="Estadística">${D.stats.map((d) => h`<button type="button" class="filtro" data-stat="${d.stat}">${CORTO[d.stat] ?? Mayus(d.nombre)}</button>`)}</div>
      <section class="tablero dep-${D.deporte}" aria-label="Mueve la línea">
        <div class="frase"><div class="segmento tinta" role="group" aria-label="Lado de la jugada"><button type="button" data-lado="mas">Más</button><button type="button" data-lado="menos">Menos</button></div><p>de <b class="num" data-v="linea"></b> <span data-v="stat"></span></p></div>
        <div class="lectura"><p class="gigante"></p><dl><div data-si-vale><dt>Vale</dt><dd class="num" data-v="vale"></dd></div><div class="chico"><dt data-v="paga"></dt></div><div class="chico"><dt data-v="dice"></dt></div></dl><p class="debajo" data-v="debajo"></p></div>
        <p class="clave" data-v="clave"></p>
        <div class="grafica"><div class="dibujo"></div><div class="corte"><i></i><span class="tirador" role="slider" tabindex="0" aria-orientation="vertical">${flecha('M8 9l4-4 4 4M8 15l4 4 4-4')}<b class="num" data-v="linea"></b></span></div></div>
        <div class="juego"><i class="pico"></i><button type="button" data-juego="1" aria-label="Juego anterior">${flecha('M15 5l-7 7 7 7')}</button><p></p><button type="button" data-juego="-1" aria-label="Juego siguiente">${flecha('M9 5l7 7-7 7')}</button></div>
        <div class="paso"><button type="button" data-paso="-0.5" aria-label="Bajar la línea medio punto">${flecha('M5 12h14')}</button><div data-v="centro"></div><button type="button" data-paso="0.5" aria-label="Subir la línea medio punto">${flecha('M5 12h14M12 5v14')}</button></div>
        <div class="segmento tinta ${ten ? '' : 'cinco'}" role="group" aria-label="Cuántos juegos">${ventanas.map(([k, t, a]) => h`<button type="button" data-ventana="${k}" aria-label="${a}">${t}</button>`)}</div>
        ${lugares.length > 2 ? h`<div class="segmento tinta" role="group" aria-label="${ten ? 'En qué cancha' : 'Dónde jugó'}">${lugares.map(([k, t]) => h`<button type="button" data-lugar="${k}">${t}</button>`)}</div>` : ''}
        ${formatos ? h`<div class="segmento tinta" role="group" aria-label="Formato del partido"><button type="button" data-a="3">Al mejor de 3 sets</button><button type="button" data-a="5">Al mejor de 5</button></div>` : ''}
        <p class="debajo">La línea es el número que hay que pasar: «más de 2,5» se cumple con 3.</p><p class="solo-lector" role="status"></p>
      </section>
      <div class="costado"><aside class="panel decide" aria-label="Decisión"></aside><section class="seccion lineas"></section></div>` : h`<div class="vacio"><h2>Todavía no tiene juegos</h2><p>Nuestra fuente no trae partidos suyos en esta liga. Cuando juegue, aquí verás sus números.</p><a class="boton suave" href="#jugadores">Ver los jugadores</a></div>`}
      <div class="mas">${ten ? h`<section class="seccion">${canchas(D)}</section><section class="seccion">${ultimosTenis(D)}</section>` : h`<section class="seccion">${minutero(D, C)}</section>`}
        ${D.parcial ? h`<p class="nota">Una de nuestras fuentes no respondió y puede faltar algo. Vuelve en un minuto.</p>` : ''}</div></div>`;
    for (const n of el.querySelectorAll('.mas>.seccion:empty')) n.remove();
    if (!D.stats.length) return undefined;

    const $ = (q) => el.querySelector(q), $$ = (q) => [...el.querySelectorAll(q)], pon = (k, v) => { for (const n of $$(`[data-v="${k}"]`)) n.innerHTML = h`${v}`; };
    const graf = $('.grafica'), dib = $('.dibujo'), raya = $('.corte'), tir = $('.tirador'), estadoTxt = $('[role=status]');
    const apaga = (b, si) => b.setAttribute('aria-disabled', si), apagado = (b) => b.getAttribute('aria-disabled') === 'true'; // con disabled, al llegar al tope el foco se perdía
    // La línea puesta: si es una de las nuestras, con su probabilidad y su precio; si no, la probabilidad que da nuestro cálculo (o ninguna).
    const puesta = () => refs.find((l) => l.linea === s.L), prob = () => { const o = puesta(); if (o) { const c = cara(o, s.lado); return { p: c.p, vale: c.vale, c }; } if (S.media == null) return null; const mas = propOver(S.forma, S.media, S.varianza, s.L), p = s.lado === 'mas' ? mas : 1 - mas; return { p, vale: 1 / p }; };
    const estadoDe = (v) => (v === s.L ? 'ig' : (s.lado === 'mas' ? v > s.L : v < s.L) ? 'si' : 'no');
    const palabra = (e) => (e === 'ig' ? 'Igual: te devuelven' : s.lado === 'mas' ? (e === 'si' ? 'La pasó' : 'No llegó') : e === 'si' ? 'Por debajo' : 'Se pasó');
    const rival = (q) => (ten ? sigla(q[C.rival]) : String(q[C.abbr] ?? '').replace(/[^A-Z]/g, ''));

    // Dibujo a la medida real de la caja. Mover la línea solo cambia clases, no redibuja.
    const dibuja = () => {
      const W = Math.round(graf.clientWidth); if (!W) return;
      const ancho = W >= 440, H = ancho ? 330 : 232, der = 74, arr = ancho ? 26 : 12, aba = 24, B = H - aba, alto = B - arr, n = lista.length, w = W - der, y = (v) => B - (v / tope) * alto;
      const hueco = n ? w / n : w, bw = Math.max(2, Math.min(hueco * 0.8, hueco - 2, 72)), fina = bw < 9, conNum = bw >= 22, conRival = hueco >= 38, esc = [1, 2, 5, 10, 20, 50].find((e) => tope / e <= 4.5) || 100;
      geo = { W, H, B, alto, y, hueco, n, x: (i) => (n - 1 - i) * hueco + hueco / 2 };
      const marcas = []; for (let v = esc; v <= tope; v += esc) marcas.push(v);
      const barras = lista.map((q, i) => { const v = q[ix], cx = geo.x(i), t = Math.min(y(v), B - 3), x0 = cx - bw / 2 + (fina ? 0 : 1), x1 = cx + bw / 2 - (fina ? 0 : 1), r = Math.min(5, (x1 - x0) / 2.5, (B - t) / 1.5), dentro = B - t >= 27;
        return h`<g data-i="${i}"><path d="M${x0} ${B}V${t + r}Q${x0} ${t} ${x0 + r} ${t}H${x1 - r}Q${x1} ${t} ${x1} ${t + r}V${B}Z"/>${conNum ? h`<text class="val${dentro ? ' dentro' : ''}" x="${cx}" y="${dentro ? B - 9 : t - 6}">${v}</text>` : ''}${conRival ? h`<text class="riv" x="${cx}" y="${H - 5}">${rival(q)}</text>` : ''}</g>`; });
      const fin = lista[n - 1]?.[C.fecha], ini = lista[0]?.[C.fecha];
      dib.innerHTML = h`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" class="${fina ? 'fina' : ''}" role="img" aria-label="Barras de ${n} juegos, del más viejo al más nuevo"><defs><pattern id="jug-rayas" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V6" stroke="#06100c" stroke-width="5"/></pattern></defs>
        ${marcas.map((v) => h`<path class="guia" d="M0 ${y(v)}H${w}"/><text class="eje" data-y="${y(v)}" x="${w + 12}" y="${y(v) + 5}">${v}</text>`)}
        ${P ? h`<g class="betano" data-y="${y(P.linea)}"><path d="M0 ${y(P.linea)}H${w + 4}"/><text x="${w + 12}" y="${y(P.linea) - 2}">${P.casas.betano ? 'Betano' : 'Hoy'}</text><text x="${w + 12}" y="${y(P.linea) + 13}">${coma(P.linea)}</text></g>` : ''}
        ${barras}<path class="base" d="M0 ${B}H${w}"/>${!conRival && n ? h`<text class="riv ini" x="0" y="${H - 5}">${dia(fin, viejo(fin))}</text><text class="riv fin" x="${w}" y="${H - 5}">${dia(ini, viejo(ini))}</text>` : ''}${n ? '' : h`<text class="vacio" x="${w / 2}" y="${B - alto / 2}">No tiene juegos así</text>`}</svg>`;
      mueve(false); eligeJuego(s.sel);
    };
    // Todo lo que depende de la línea
    const mueve = (habla = true) => {
      const o = prob(), et = lista.map((q) => estadoDe(q[ix])), si = et.filter((e) => e === 'si').length, ig = et.filter((e) => e === 'ig').length, n = lista.length, mas = s.lado === 'mas', mal = P?.semaforo === 'desconfia', c = o?.c, g = $('.gigante');
      pon('linea', coma(s.L));
      pon('clave', h`<span><i class="si"></i><b class="num">${si}</b> ${mas ? 'la pasó' : 'por debajo'}</span><span><i></i><b class="num">${n - si - ig}</b> ${mas ? 'no llegó' : 'se pasó'}</span>${ig ? h`<span><i class="ig"></i><b class="num">${ig}</b> igual</span>` : ''}`);
      g.classList.toggle('hueco', mal && !!o); g.classList.toggle('conteo', !o); g.innerHTML = o ? h`${Math.round(o.p * 100)}<sup>%</sup>` : h`${si}<sup>de ${n}</sup>`;
      $('[data-si-vale]').hidden = !o; pon('vale', o ? cuota(o.vale) : '');
      const b = c?.casas.betano; pon('paga', !o ? (S.promedio == null ? '' : h`Promedia <b class="num">${num(S.promedio, 1)}</b>`) : b ? h`Betano paga <b class="num">${cuota(b)}</b>` : h`Vale la pena desde <b class="num">${cuota(c?.desde ?? 1.05 * o.vale)}</b>`);
      pon('dice', b && !mal ? h`<b>${veredicto(b, c).texto}</b>` : ''); // en tinta: sobre el campo los colores del veredicto no se leen
      const veces = !n ? 'Sin juegos así' : `${mas ? 'La pasó' : 'Quedó por debajo'} ${si} de ${n}`;
      pon('debajo', !o ? (mas ? 'veces la pasó' : 'veces quedó por debajo') : mal && P.pMercado != null ? h`<b>No nos lo creemos:</b> ${c ? '' : `en ${coma(P.linea)} `}Betano dice ${pct(cara(P, s.lado).pMercado)}.` : c && ten ? `es la probabilidad de ${enFrase(c, D)}` : 'es nuestra estimación');
      pon('centro', puesta() ? h`<span>${P?.casas.betano ? 'Es la línea de Betano' : 'Es la línea de hoy'}</span>` : P ? h`<button type="button" data-volver>Volver a ${coma(P.linea)}, ${P.casas.betano ? 'la de Betano' : 'la de hoy'}</button>` : h`<span>Mueve la raya</span>`);
      for (const b of $$('[data-paso]')) apaga(b, +b.dataset.paso < 0 ? s.L <= 0.5 : s.L >= tope - 0.5);
      const frase = `${lin(s.lado, s.L)} ${S.nombre}: ${o ? `${pct(o.p)}, vale ${cuota(o.vale)}. ` : ''}${veces}${ig ? `, ${ig} igual` : ''}.`;
      tir.setAttribute('aria-label', `Línea de ${S.nombre}`); tir.setAttribute('aria-valuemin', 0.5); tir.setAttribute('aria-valuemax', tope - 0.5); tir.setAttribute('aria-valuenow', s.L); tir.setAttribute('aria-valuetext', frase);
      if (habla) { clearTimeout(reloj); reloj = setTimeout(() => { if (document.activeElement !== tir) estadoTxt.textContent = frase; }, 500); }
      if (!geo) return;
      const yl = geo.y(s.L); raya.style.transform = `translateY(${yl}px)`;
      for (const b of dib.querySelectorAll('g[data-i]')) b.setAttribute('class', `${et[+b.dataset.i]}${+b.dataset.i === s.sel ? ' sel' : ''}`);
      const be = dib.querySelector('.betano'), lejos = be && P.linea !== s.L; if (be) { be.classList.toggle('ver-r', lejos); be.classList.toggle('ver-t', Math.abs(+be.dataset.y - yl) > 42); }
      for (const t of dib.querySelectorAll('.eje')) t.style.visibility = Math.abs(+t.dataset.y - yl) < 34 || (lejos && Math.abs(+t.dataset.y - be.dataset.y) < 26) ? 'hidden' : '';
      cuentaJuego();
    };
    const cuentaJuego = () => {
      const q = lista[s.sel], t = $('.juego p'); if (!q) { t.innerHTML = h`Prueba con otra ventana o con todos los juegos.`; return; }
      const v = q[ix], min = q[C.min], f = dia(q[C.fecha], viejo(q[C.fecha]));
      t.innerHTML = h`<b>${v}</b> ${v === 1 ? UNO[S.nombre] ?? S.nombre : S.nombre}${min == null ? '' : ` en ${Math.round(min)} min`}. ${palabra(estadoDe(v))}.<span>${ten ? `${f}, ${q[C.gano] ? 'ganó' : 'perdió'} ${q[C.marcador]} con ${q[C.rival]}` : `${f}, contra ${q[C.rival]} ${q[C.casa] ? 'en casa' : 'de visita'}${q[C.marcador] && GANO[q[C.resultado]] ? `, ${GANO[q[C.resultado]]} ${q[C.marcador]}` : ''}`}</span>`;
    };
    const eligeJuego = (i) => {
      s.sel = Math.max(0, Math.min(lista.length - 1, i)); for (const b of dib.querySelectorAll('g[data-i]')) b.classList.toggle('sel', +b.dataset.i === s.sel);
      const pico = $('.pico'); pico.hidden = !lista.length; if (geo && lista.length) pico.style.left = `${geo.x(s.sel)}px`;
      apaga($('[data-juego="1"]'), s.sel >= lista.length - 1); apaga($('[data-juego="-1"]'), s.sel <= 0); cuentaJuego();
    };
    const pinDecide = () => { const c = puesta() ?? P; repinta($('.decide'), h`${c ? decision(cara(c, s.lado), D) : sinLinea(D)}<p><a class="racha" href="#rachas">¿Sirve fijarse en la racha? Lo medimos</a></p>`); };
    const ponLinea = (v) => { const L = Math.max(0.5, Math.min(tope - 0.5, Math.round(v * 2) / 2)); if (L === s.L) return; const antes = puesta(); s.L = L; mueve(); if (puesta() !== antes && puesta()) pinDecide(); };
    const filtra = () => {
      const l = D.juegos.filter((q) => Number.isFinite(q[ix]) && (!formatos || q[C.a] === s.a) && (!gusto.lugar || (ten ? q[C.superficie] === gusto.lugar : Boolean(q[C.casa]) === (gusto.lugar === 'casa')))), temp = Math.max(...D.juegos.map((q) => q[C.temporada] ?? 0)); // primero el lugar y luego la ventana: «10 en casa» = sus últimos 10 en casa
      lista = gusto.ventana === 'temp' ? l.filter((q) => q[C.temporada] === temp) : gusto.ventana === 'todo' ? l : l.slice(0, +gusto.ventana); s.sel = 0;
      for (const [k, v] of [['ventana', gusto.ventana], ['lugar', gusto.lugar], ['a', String(s.a)]]) for (const b of $$(`[data-${k}]`)) b.setAttribute('aria-pressed', b.dataset[k] === v); dibuja();
    };
    const ponLado = () => { for (const b of $$('[data-lado]')) b.setAttribute('aria-pressed', b.dataset.lado === s.lado); pinDecide(); };
    const otras = () => { const l = D.lineas.filter((o) => o !== P).slice(0, 8), sec = $('.lineas'); sec.innerHTML = !l.length ? '' : tablaLineas(l, `Más líneas de ${apodo}`, ten); };
    // Tenista sin línea hoy: la raya arranca en su partido típico de ese formato (a 5 sets se ganan más juegos que a 3)
    const mitad = () => { const v = ten ? D.juegos.filter((g) => g[C.a] === s.a && Number.isFinite(g[ix])).map((g) => g[ix]).sort((a, b) => a - b) : []; return v.length > 4 ? Math.max(0.5, v[v.length >> 1] - 0.5) : null; };
    // Cambiar de estadística sin salir de la pantalla: la dirección queda lista para compartir
    const ponStat = (stat, linea = null) => {
      s.stat = stat; S = D.stats.find((d) => d.stat === stat); ix = C[stat]; refs = D.lineas.filter((l) => grafico(l) === stat); P = linea ?? refs[0] ?? null; s.lado = P?.lado ?? 'mas'; s.L = P?.linea ?? mitad() ?? S.linea;
      tope = Math.max(...D.juegos.map((q) => q[ix] ?? 0), Math.ceil(s.L) + 1); // la escala no se mueve al cambiar de ventana
      titula(`${D.nombre}, ${S.nombre}`); pon('stat', ten && P ? 'sets' : S.nombre); for (const b of $$('.filtro')) b.setAttribute('aria-pressed', b.dataset.stat === stat);
      ponLado(); filtra(); mueve(false); otras();
      const chip = $('.filtro[aria-pressed=true]'), fila = $('.filtros'); if (chip && fila) fila.scrollLeft = chip.offsetLeft - fila.offsetLeft - (fila.clientWidth - chip.offsetWidth) / 2;
    };

    el.addEventListener('click', (e) => {
      const a = e.target.closest('[data-linea]'); if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); const l = D.lineas.find((o) => o.stat === a.dataset.linea); ponStat(grafico(l), l); history.replaceState(null, '', `#jugador-${l.id}`); $('.tablero').scrollIntoView({ block: 'start' }); tir.focus({ preventScroll: true }); return; }
      const b = e.target.closest('button'); if (!b || apagado(b)) return; const d = b.dataset;
      if (d.stat) { ponStat(d.stat); history.replaceState(null, '', `#jugador-${D.liga}-${D.id}-${P?.stat ?? d.stat}`); }
      else if (d.lado) { s.lado = d.lado; ponLado(); mueve(); } else if (d.paso) ponLinea(s.L + +d.paso); else if ('volver' in d) { ponLinea(P.linea); tir.focus({ preventScroll: true }); }
      else if (d.ventana) { gusto.ventana = d.ventana; filtra(); mueve(); } else if ('lugar' in d) { gusto.lugar = d.lugar; filtra(); mueve(); } else if (d.a) { s.a = +d.a; if (!P) s.L = Math.min(tope - 0.5, mitad() ?? s.L); filtra(); mueve(); } else if (d.juego) { eligeJuego(s.sel + +d.juego); estadoTxt.textContent = $('.juego p').innerText; }
    });
    tir.addEventListener('keydown', (e) => { const v = { ArrowUp: s.L + 0.5, ArrowRight: s.L + 0.5, ArrowDown: s.L - 0.5, ArrowLeft: s.L - 0.5, PageUp: s.L + 2.5, PageDown: s.L - 2.5, Home: 0.5, End: tope }[e.key]; if (v == null) return; e.preventDefault(); ponLinea(v); });
    // Arrastre: con el dedo solo desde el tirador (el resto de la gráfica deja bajar la página); con el mouse, desde toda la línea.
    let agarre = null;
    raya.addEventListener('pointerdown', (e) => { if (!geo || e.button || (e.pointerType !== 'mouse' && !e.target.closest('.tirador'))) return; agarre = e.clientY - graf.getBoundingClientRect().top - geo.y(s.L); raya.setPointerCapture(e.pointerId); raya.classList.add('va'); tir.focus({ preventScroll: true }); e.preventDefault(); });
    raya.addEventListener('pointermove', (e) => { if (agarre == null) return; ponLinea(((geo.B - (e.clientY - graf.getBoundingClientRect().top - agarre)) / geo.alto) * tope); });
    const suelta = () => { agarre = null; raya.classList.remove('va'); }; for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) raya.addEventListener(t, suelta);
    const enBarra = (e) => { if (!geo?.n) return null; const px = e.clientX - graf.getBoundingClientRect().left; return px < 0 || px > geo.hueco * geo.n ? null : geo.n - 1 - Math.floor(px / geo.hueco); };
    dib.addEventListener('click', (e) => { const i = enBarra(e); if (i != null) eligeJuego(i); });
    dib.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' || agarre != null) return; const i = enBarra(e); if (i != null && i !== s.sel) eligeJuego(i); });

    const primera = pedida ?? (hay(m[3]) ? null : D.lineas[0]) ?? null;
    ponStat(primera ? grafico(primera) : hay(m[3]) ? m[3] : D.stats[0].stat, primera);
    const ro = new ResizeObserver(() => { if (!geo || Math.round(graf.clientWidth) !== geo.W) dibuja(); }); ro.observe(graf);
    return () => { ro.disconnect(); clearTimeout(reloj); };
  },
};

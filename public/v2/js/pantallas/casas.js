// ¿Vale la pena?: la persona trae el precio de SU casa y le decimos al instante si conviene, cuánto le pagan de menos y por
// qué una combinada pierde más. Rutas: #casas · #casas-<clave> (el partido) · #casas-<clave>-<mercado>-<k> (la opción k de ese
// mercado) · #casas-linea-<liga>-<jid>-<stat>-<mas|menos> · #casas-combinada. Solo Betano se lee; el otro precio es el que escribe la persona.
import { h, datos, pct, cuota, cuando, hora, num, veredicto, porque, botonAviso, escudo, mejorCasa, enfoca, anuncia } from '../base.js';
import { reglaDe } from '../avisos.js';
import { elige, deOpcion, deLinea, dibujaJugador, paga, partir } from '../elegir.js';
import { anota, distintos, leeCuota, pesos } from '../apuestas.js';

const K = 'oddsy2.combinada', MAX = 5, DIEZ = 10_000, SOSPECHA = 1.25; // pagar 25 % más de lo que vale casi nunca es un regalo: es otro número u otro mercado
const combi = { lee: () => { try { const l = JSON.parse(sessionStorage.getItem(K) || '[]'); return Array.isArray(l) ? l.filter((s) => s?.p > 0 && s.partido && Date.parse(s.inicio) > Date.now()) : []; } catch { return []; } }, pon: (l) => { try { sessionStorage.setItem(K, JSON.stringify(l)); } catch { /* sin almacenamiento no hay combinada */ } } };
const igual = (a, b) => ['partido', 'mercado', 'seleccion', 'linea', 'jugador', 'stat'].every((k) => (a[k] ?? null) === (b[k] ?? null));
const mult = (l, f) => l.reduce((x, s) => x * f(s), 1), r2 = (x) => Math.round(x * 100) / 100;
export const vuelven = (c, p) => Math.round(DIEZ * c * p); // de cada 10.000 apostados, lo que vuelve en promedio
/** Dos o tres precios del mismo mercado → { queda: lo que se guarda la casa de cada 10.000, justos } */
export function tajada(cs) { const s = cs.reduce((a, c) => a + 1 / c, 0); return { queda: Math.round(DIEZ * (1 - 1 / s)), justos: cs.map((c) => r2(c * s)) }; }

const razon = (c, s, quien) => porque(c, s).replace('Betano paga', quien); // la misma frase en toda la app; aquí a veces paga tu casa
/** Lo que oye quien no ve la pantalla cuando deja de escribir: el veredicto en una frase, no el bloque entero. */
export const dicho = (c, s, quien) => `${veredicto(c, s).texto}. ${razon(c, s, quien)}`;
const MAL = 'Escribe la cuota con decimales, por ejemplo';
// La respuesta, pegada al campo: cambia de color, de dibujo y de palabras. Sin tono todavía no hay veredicto.
const SENA = { si: 'm5 12.500 4.500 4.500L19 7.500', justo: 'M6 9.500h12M6 14.500h12', no: 'M7 7l10 10M17 7 7 17' };
const respuesta = (tono, titulo, porque) => h`<div class="fallo ${tono}">${SENA[tono] ? h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SENA[tono]}"/></svg>` : ''}<h2>${titulo}</h2>${porque ? h`<p>${porque}</p>` : ''}</div>`;
const fallo = (c, s, quien) => { const v = veredicto(c, s); return respuesta(v.tono, v.texto, razon(c, s, quien)); };
const campoPrecio = (texto, ejemplo, valor = '') => h`<label class="precio" for="mio"><span>${texto}</span><input id="mio" data-mio inputmode="decimal" autocomplete="off" placeholder="${ejemplo ? cuota(ejemplo) : '0.00'}" value="${valor}"></label>`; // de ejemplo va lo que paga Betano: es el precio del que habla la respuesta mientras no escriba
function enPesos(c, { vale, p }) {
  const menos = Math.round((vale - c) * DIEZ), vuelve = vuelven(c, p);
  return h`<dl class="pesos"><div><dt>Si ganas con $&nbsp;10.000</dt><dd class="num">${pesos(c * DIEZ)}</dd><dd class="menor">${menos > 0 ? `Lo justo serían ${pesos(vale * DIEZ)}: ${pesos(menos)} de menos.` : menos < 0 ? `Lo justo serían ${pesos(vale * DIEZ)}: ${pesos(-menos)} de más.` : 'Es justo lo que vale.'}</dd></div>
      <div><dt>De cada $&nbsp;10.000 vuelven</dt><dd class="num ${vuelve < DIEZ ? 'no' : 'si'}">${pesos(vuelve)}</dd><dd class="menor">En promedio, jugándola muchas veces, si nuestra estimación es correcta.</dd></div></dl>`;
}

// Escribió algo que no es una cuota (o va por la primera cifra): se le dice, sin mostrar mientras tanto el veredicto de otro precio.
function raro(i, c) { const mal = !c && i.value.trim() !== ''; i.setAttribute('aria-invalid', String(mal)); return mal ? respuesta('', 'Escríbela como 1.85', 'Es lo que recibes por cada peso si ganas.') : ''; }
let traida = ''; // la cuota que escribió antes de escoger la jugada: viaja a la pantalla de esa jugada, una sola vez

// Calculadora para cualquier evento: con los precios de los dos (o tres) resultados sale cuánto se guarda la casa.
const calculadora = () => h`<details class="calcu"><summary>No encuentro mi partido</summary><p>Escribe lo que tu casa paga por cada resultado. No sabemos quién gana, pero sí cuánto se está quedando ella.</p><div class="tres">${['Gana uno', 'Empate (si hay)', 'Gana el otro'].map((t, i) => h`<label class="campo">${t}<input inputmode="decimal" autocomplete="off" data-t="${i}" placeholder="${['1.85', '–', '1.85'][i]}"></label>`)}</div><div data-tajada></div></details>`;
function pintaTajada(el) {
  const cs = [...el.querySelectorAll('[data-t]')].map((i) => leeCuota(i.value)), caja = el.querySelector('[data-tajada]'); if (!caja) return;
  if (!cs[0] || !cs[2]) { caja.innerHTML = ''; return; } const l = cs.filter(Boolean), { queda, justos } = tajada(l);
  caja.innerHTML = queda > 0 ? h`<p class="queda"><b class="num">${pesos(queda)}</b> de cada $&nbsp;10.000 se los queda tu casa.</p><p class="nota">Sin esa tajada pagaría ${justos.map(cuota).join(' / ')}. Haz lo mismo con otra casa: la que se quede con menos paga mejor.</p>` : h`<p class="queda">Esos precios no cuadran: juntos te darían plata pase lo que pase.</p><p class="nota">Revisa que sean del mismo partido y del mismo mercado.</p>`;
  anuncia(caja.querySelector('.queda').textContent);
}

export default { titulo: (p) => (p === 'combinada' ? 'Tu combinada' : '¿Vale la pena?'), async render(el, { param, ir }) {
  const pie = () => { const l = combi.lee(); return l.length ? h`<a class="bandeja" href="#casas-combinada"><b>Combinada: ${l.length} ${l.length === 1 ? 'jugada' : 'jugadas'}</b><span>${l.length === 1 ? 'Escoge otra para comparar' : 'Ver cuánto debería pagar'}</span></a>` : ''; };
  const m = /^([a-z0-9]{2,14}-(?:ls)?\d{1,12})(?:-([a-z0-9_]+)-(\d{1,2}))?$/.exec(param), linea = /^linea-([a-z0-9]{2,14})-((?:ls)?\d{1,12})-([a-z0-9]{2,8})(?:-(mas|menos))?$/.exec(param);
  const aRuta = (s) => { if (s.mercado === 'jugador') return `casas-linea-${s.liga}-${s.jid}-${s.stat}-${s.seleccion === 'Más' ? 'mas' : 'menos'}`; return null; };

  // ── buscar ──
  if (param !== 'combinada' && !(m && m[2]) && !linea) {
    el.innerHTML = h`<header class="titular"><h1>¿Vale la pena?</h1><p>Escribe lo que te paga tu casa, escoge la jugada y te decimos.</p></header>${pie()}<div class="calcula antes">${campoPrecio('¿Cuánto te paga tu casa?', 1.85)}<p data-pide></p></div><h2 class="solo-lector">Escoge la jugada</h2><div data-elige></div>${calculadora()}`;
    const pide = (habla = false) => { const i = el.querySelector('[data-mio]'), c = leeCuota(i.value), mal = !c && i.value.trim() !== '', caja = el.querySelector('[data-pide]'); traida = c ? i.value : ''; i.setAttribute('aria-invalid', String(mal));
      caja.innerHTML = c ? h`Así, tiene que cumplirse más de <b class="num">${Math.max(1, Math.round(100 / c))} de cada 100</b> veces para no perder plata a la larga. Escoge la jugada y te decimos si llega.` : mal ? h`${MAL} <b>1.85</b>.` : 'Es la cuota: lo que recibes por cada peso si ganas.'; if (habla) anuncia(caja.textContent); };
    pide(); el.addEventListener('input', (e) => { if (e.target.matches('[data-t]')) pintaTajada(el); else if (e.target.matches('[data-mio]')) pide(true); });
    const parar = await elige(el.querySelector('[data-elige]'), { inicial: m?.[1] ?? null, alPartido: (c) => history.replaceState(null, '', c ? `#casas-${c}` : '#casas'),
      alElegir: async (s) => { const r = aRuta(s); if (r) { ir(r); return; } const g = await datos('partido', partir(s.partido)), k = g.mercados.filter((x) => x.key === s.mercado).flatMap((x) => x.opciones.map((o) => deOpcion(g, x, o))).findIndex((o) => igual(o, s)); ir(`casas-${s.partido}-${s.mercado}-${k}`); } });
    return () => { parar(); if (!location.hash.startsWith('#casas-')) traida = ''; };
  }

  // ── combinada ──
  if (param === 'combinada') {
    traida = ''; let casa = null; const pinta = () => {
      const l = combi.lee(), ok = distintos(l), p = mult(l, (s) => s.p), justo = 1 / p, precios = l.map((s) => mejorCasa(s.casas)?.precio ?? null), todas = precios.every(Boolean), betano = todas ? mult(precios, (x) => x) : null, desde = r2(justo * 1.05);
      el.innerHTML = h`<header class="titular"><h1>${l.length < 2 ? 'Arma tu combinada' : `Combinada de ${l.length}`}</h1><p>${l.length < 2 ? 'Escoge de dos a cinco jugadas y te mostramos cuánto debería pagar.' : ok ? 'Escribe lo que te pagan por todas juntas y te decimos.' : 'Hay dos del mismo partido.'}</p></header>
        <div class="dos-col"><div class="col">${l.length ? h`<ol class="patas">${l.map((s, i) => h`<li class="dep-${s.deporte}"><span class="aro-p num">${pct(s.p)}</span><div><b>${s.texto}</b><span class="menor">${s.local} vs ${s.visitante}, ${cuando(s.inicio)}</span></div><button type="button" class="ico" data-fuera="${i}" aria-label="Sacar ${s.texto}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></li>`)}</ol>` : ''}${l.length >= 2 && ok ? h`<p class="sale"><b class="num">${pct(p, p < 0.1 ? 1 : 0)}</b><span>de que salgan todas: más o menos 1 de cada ${num(Math.max(1, Math.round(justo)))}.</span></p>` : ''}
          ${l.length < MAX ? h`<a class="boton ${l.length < 2 ? '' : 'suave'} ancho" href="#casas">${l.length ? 'Sumar otra jugada' : 'Buscar jugadas'}</a>` : h`<p class="nota">Hasta cinco. Con más, casi nunca sale.</p>`}</div>
        ${l.length < 2 ? '' : !ok ? h`<section class="col"><div class="calcula">${respuesta('', 'Aquí no te damos veredicto', 'Lo que pasa en una jugada cambia la otra cuando son del mismo partido, así que multiplicarlas da un número falso. Deja una por partido.')}</div></section>`
          : h`<section class="col"><div class="calcula">${campoPrecio('¿Cuánto te paga tu casa por todas?', betano, casa ?? '')}<div data-respuesta></div></div><div data-fallo></div></section>`}</div>
        ${l.length >= 2 && ok ? h`<section class="seccion baja"><header><h2>Por qué una combinada pierde más</h2></header><p>La casa se queda con un pedacito de cada jugada. Al combinar, esos pedacitos se multiplican.</p><div data-escalera></div></section>` : ''}`;
      if (l.length < 2 || !ok) return;
      const falla = (habla = false) => { const c = leeCuota(el.querySelector('[data-mio]').value), pagan = c ?? betano, caja = el.querySelector('[data-fallo]'), dice = el.querySelector('[data-respuesta]'), mal = raro(el.querySelector('[data-mio]'), c); if (mal) { dice.innerHTML = mal; caja.innerHTML = ''; if (habla) anuncia(`${MAL} 1.85`); return; }
        if (habla && pagan) anuncia(dicho(pagan, { vale: justo, desde }, c ? 'Te paga' : 'Betano pagaría'));
        dice.innerHTML = pagan ? fallo(pagan, { vale: justo, desde }, c ? 'Te paga' : 'Betano pagaría') : respuesta('', `Vale la pena desde ${cuota(desde)}`, `Debería pagar ${cuota(justo)}. Todavía no hemos leído el precio de Betano de todas: escribe el de tu casa.`);
        caja.innerHTML = pagan ? h`<div class="botones"><button type="button" class="boton chico suave" data-anotar="${r2(pagan)}">Anotar esta combinada</button></div>${reglaDe({ vale: r2(justo), desde, marcas: [['Vale', r2(justo)], ['Desde', desde]], puntos: [...(betano ? [['Betano', betano]] : []), ...(c ? [['Tu casa', c]] : [])] })}${enPesos(pagan, { vale: justo, p })}${c ? '' : h`<p class="nota">Multiplicando lo que Betano paga por cada una. Escribe el precio de tu casa para comparar.</p>`}` : '';
        // La escalera: con los precios de cada una si se leyeron; si no, con la tajada media que sale del total que escribió la persona.
        const media = c ? (c * p) ** (1 / l.length) : null, pasos = todas ? l.map((_, i) => vuelven(mult(precios.slice(0, i + 1), (x) => x), mult(l.slice(0, i + 1), (s) => s.p))) : media ? l.map((_, i) => Math.round(DIEZ * media ** (i + 1))) : null, esc = el.querySelector('[data-escalera]');
        const tope = pasos && Math.max(DIEZ, ...pasos); esc.innerHTML = pasos ? h`<ol class="escalera">${pasos.map((v, i) => h`<li><span>${i ? `Con ${i + 1}` : 'Solo la primera'}</span><i class="${v >= DIEZ ? 'sube' : ''}" style="width:${(v / tope) * 100}%"></i><b class="num">${pesos(v)}</b></li>`)}</ol><p class="nota">Lo que vuelve en promedio de cada $&nbsp;10.000, ${todas ? 'con lo que paga Betano' : 'con lo que paga tu casa, repartido por igual'} y nuestra estimación. ${pasos.at(-1) < pasos[0] ? `Pasar de una a ${l.length} te cuesta ${pesos(pasos[0] - pasos.at(-1))} más.` : 'Estas pagan más de lo que valen, y por eso aquí no baja. Es raro: mira bien los precios.'}</p>` : h`<p class="nota">Escribe el precio de tu casa y te mostramos cuánto se va en cada paso.</p>`; };
      falla(); el.querySelector('[data-mio]').addEventListener('input', (e) => { casa = e.target.value; falla(true); });
    };
    el.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; const l = combi.lee(); if (b.dataset.fuera) { combi.pon(l.filter((_, i) => i !== +b.dataset.fuera)); pinta(); enfoca([...el.querySelectorAll('[data-fuera]')].at(Math.min(+b.dataset.fuera, l.length - 2)) ?? el.querySelector('a.boton')); } if (b.dataset.anotar) anota(l.map((s) => ({ ...s, cuota: mejorCasa(s.casas)?.precio ?? null })), { cuota: +b.dataset.anotar }); });
    pinta(); return undefined;
  }

  // ── una jugada ──
  let s, equipos = null, jugador = null, otras = [];
  if (linea) { const [, liga, jid, stat, lado] = linea, r = await datos('lineas', { liga, stat, jugador: jid }), l = r.lineas.find((x) => x.id === `${liga}-${jid}-${stat}`); if (l) { s = { ...deLinea(l, lado), leida: r.leida ?? null }; jugador = l; } }
  else { const g = await datos('partido', partir(m[1])), ops = (g.mercados ?? []).filter((x) => x.key === m[2]).flatMap((x) => x.opciones.map((o) => deOpcion({ clave: m[1], ...g }, x, o))); s = ops[+m[3]]; equipos = [g.local, g.visitante]; otras = ops.map((o, k) => ({ o, k })).filter(({ k }) => k !== +m[3]).slice(0, 6); if (s && g.estado !== 'previa') s.empezo = true; }
  if (!s) { el.innerHTML = h`<header class="titular"><h1>Esa jugada ya no está</h1><p>${linea ? 'El número cambió o el partido ya empezó.' : 'El mercado cambió desde que guardaste el enlace.'}</p></header><p><a class="boton" href="${m ? `#casas-${m[1]}` : '#casas'}">${m ? 'Ver las de ese partido' : 'Buscar otra'}</a></p>`; return undefined; }
  const bet = mejorCasa(s.casas), duda = s.semaforo === 'desconfia' || bet?.precio * s.p > SOSPECHA, seLee = !jugador || s.deporte === 'basket' || s.stat === 'gana', enCombi = () => combi.lee().some((x) => igual(x, s));
  const aviso = { clave: `${s.partido}-${s.mercado}`, texto: s.texto, sub: `${s.local} vs ${s.visitante}`, vale: s.vale, desde: s.desde, casas: s.casas, href: jugador ? `#jugador-${s.liga}-${s.jid}-${s.stat}` : `#partido-${s.partido}`, partido: s.partido, inicio: s.inicio, local: s.local, visitante: s.visitante, mercado: s.mercado, seleccion: s.seleccion, linea: s.linea, ...(jugador && { stat: s.stat, jugador: s.jugador }) };
  el.innerHTML = h`<div class="dos-col una"><div class="col"><section class="campo-j dep-${s.deporte}"><span class="duo" aria-hidden="true">${jugador ? dibujaJugador(jugador, 48) : h`${escudo(equipos[0], 40)}${escudo(equipos[1], 40)}`}</span><a class="boton oscuro chico" href="${m ? `#casas-${m[1]}` : '#casas'}">Cambiar<span class="solo-lector"> de jugada</span></a><h1>${s.texto}</h1><p>${s.local} vs ${s.visitante}<br>${s.ligaNombre}, ${cuando(s.inicio)}</p></section>
    ${s.empezo ? h`<p class="ojo">El partido ya empezó: esta cuenta es de antes del pitazo y no sirve para apostar en vivo.</p>` : ''}${duda ? h`<p class="ojo">Aquí estamos muy lejos de la casa, y cuando pasa eso casi siempre sabe algo que nosotros no. No la tomes como oportunidad.</p>` : ''}
      <div class="calcula">${campoPrecio('¿Cuánto te paga tu casa?', bet?.precio, traida)}<div data-respuesta></div></div><div data-acciones></div></div><section class="col porque"><h2>Por qué</h2><p>La vemos en <b class="num">${pct(s.p)}</b>. Por eso vale <b class="num">${cuota(s.vale)}</b> y vale la pena desde <b class="num">${cuota(s.desde)}</b>.</p><div data-fallo></div></section></div>
    ${otras.length ? h`<section class="seccion"><header><h2>Las otras de ese mercado</h2></header><div class="el-ops">${otras.map(({ o, k }) => h`<a class="el-op" href="#casas-${m[1]}-${m[2]}-${k}"><span>${o.texto}</span>${paga(o)}</a>`)}</div></section>` : ''}<div data-pie>${pie()}</div>`;
  traida = ''; const mio = el.querySelector('[data-mio]'), caja = el.querySelector('[data-fallo]'), dice = el.querySelector('[data-respuesta]'), hace = el.querySelector('[data-acciones]');
  const pinta = (habla = false) => {
    const c = leeCuota(mio.value), precio = c ?? bet?.precio ?? null, mal = raro(mio, c); if (mal) { dice.innerHTML = mal; hace.innerHTML = ''; if (habla) anuncia(`${MAL} 1.85`); return; }
    if (habla && precio) anuncia(s.empezo ? 'El partido ya empezó: esta cuenta no sirve para apostar.' : duda ? 'Mejor desconfía: aquí estamos muy lejos de la casa.' : dicho(precio, s, c ? 'Te paga' : 'Betano paga'));
    dice.innerHTML = s.empezo ? respuesta('', 'Ya no hay veredicto', `Antes del partido valía ${cuota(s.vale)}, y valía la pena desde ${cuota(s.desde)}.`) /* un «Vale la pena» en grande invitaría a apostar en vivo */ : !precio ? respuesta('', `Vale la pena desde ${cuota(s.desde)}`, `${seLee ? 'Todavía no hemos leído el precio de Betano.' : 'De esta no leemos precio, así que tampoco podemos avisarte.'} Escribe el de tu casa y te decimos.`) : duda ? respuesta('justo', 'Mejor desconfía', `Según nuestra cuenta ${precio >= s.desde ? 'paga de más' : 'paga de menos'}, pero ${bet ? 'Betano la ve muy distinta' : 'no nos fiamos'}.`) : fallo(precio, s, c ? 'Te paga' : 'Betano paga');
    hace.innerHTML = h`${c * s.p > SOSPECHA ? h`<p class="ojo">Es muchísimo más de lo que vale. Antes de creerlo, revisa que sea la misma jugada, con el mismo número.</p>` : ''}${s.empezo ? '' : h`<div class="botones">${(precio == null || precio < s.desde) && seLee ? botonAviso(aviso, 'chico') : ''}<button type="button" class="boton chico ${precio == null || precio < s.desde ? 'suave' : ''}" data-anotar>Anotar apuesta</button><button type="button" class="boton chico suave" data-sumar aria-disabled="${enCombi()}">${enCombi() ? 'Ya está en la combinada' : 'Sumar a una combinada'}</button></div>`}`;
    caja.innerHTML = h`${reglaDe({ vale: s.vale, desde: s.desde, marcas: [['Vale', s.vale], ['Desde', s.desde]], puntos: [...(bet ? [['Betano', bet.precio]] : []), ...(c ? [['Tu casa', c]] : [])] })}
      ${bet ? h`<p class="nota">${c ? h`Betano${s.leida ? ` (leído a las ${hora(s.leida)})` : ''} paga ${c > bet.precio ? 'menos' : c < bet.precio ? 'más' : 'lo mismo'}: ${cuota(bet.precio)}.` : h`Precio de Betano${s.leida ? ` leído a las ${hora(s.leida)}` : ''}; puede haber cambiado. Si juegas en otra casa, escribe el tuyo.`}</p>` : ''}${precio && !s.empezo ? enPesos(precio, s) : ''}`;
  };
  mio.addEventListener('input', () => pinta(true)); pinta();
  hace.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return;
    if ('anotar' in b.dataset) anota({ ...s, cuota: leeCuota(mio.value) ?? bet?.precio ?? null }, { casa: leeCuota(mio.value) ? null : bet?.nombre });
    if ('sumar' in b.dataset && !enCombi()) { const l = combi.lee(); if (l.length >= MAX) { ir('casas-combinada'); return; } const { semaforo, empezo, ...pata } = s; combi.pon([...l, pata]); if (l.length) ir('casas-combinada'); else { pinta(); el.querySelector('[data-pie]').innerHTML = pie(); el.querySelector('.bandeja').focus(); } } });
  return undefined;
} };

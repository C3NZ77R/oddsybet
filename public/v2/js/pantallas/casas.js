// ¿Vale la pena?: la persona trae el precio de SU casa y le decimos al instante si conviene, cuánto le pagan de menos y por
// qué una combinada pierde más. Rutas: #casas · #casas-<clave> (el partido) · #casas-<clave>-<mercado>-<k> (la opción k de ese
// mercado) · #casas-linea-<liga>-<jid>-<stat>-<mas|menos> · #casas-combinada. Solo Betano se lee; el otro precio es el que escribe la persona.
import { h, datos, pct, cuota, cuando, hora, num, veredicto, botonAviso, escudo, mejorCasa } from '../base.js';
import { reglaDe } from '../avisos.js';
import { elige, deOpcion, deLinea, dibujaJugador, paga, partir } from '../elegir.js';
import { anota, distintos, leeCuota, pesos } from '../apuestas.js';

const K = 'oddsy2.combinada', MAX = 5, DIEZ = 10_000, SOSPECHA = 1.25; // pagar 25 % más de lo que vale casi nunca es un regalo: es otra línea u otro mercado
const combi = { lee: () => { try { const l = JSON.parse(sessionStorage.getItem(K) || '[]'); return Array.isArray(l) ? l.filter((s) => s?.p > 0 && s.partido && Date.parse(s.inicio) > Date.now()) : []; } catch { return []; } }, pon: (l) => { try { sessionStorage.setItem(K, JSON.stringify(l)); } catch { /* sin almacenamiento no hay combinada */ } } };
const igual = (a, b) => ['partido', 'mercado', 'seleccion', 'linea', 'jugador', 'stat'].every((k) => (a[k] ?? null) === (b[k] ?? null));
const mult = (l, f) => l.reduce((x, s) => x * f(s), 1), r2 = (x) => Math.round(x * 100) / 100;
export const vuelven = (c, p) => Math.round(DIEZ * c * p); // de cada 10.000 apostados, lo que vuelve en promedio
/** Dos o tres precios del mismo mercado → { queda: lo que se guarda la casa de cada 10.000, justos } */
export function tajada(cs) { const s = cs.reduce((a, c) => a + 1 / c, 0); return { queda: Math.round(DIEZ * (1 - 1 / s)), justos: cs.map((c) => r2(c * s)) }; }

const TITULO = { si: 'Sí, vale la pena', justo: 'Paga lo justo', no: 'No vale la pena' };
function fallo(c, { vale, desde, p }, quien) { // el veredicto en grande y en pesos
  const v = veredicto(c, { vale, desde }), menos = Math.round((vale - c) * DIEZ), vuelve = vuelven(c, p);
  return h`<h2 class="fallo ${v.tono}">${TITULO[v.tono]}</h2><p class="razon">${v.tono === 'si' ? h`${quien} ${cuota(c)} y para nosotros vale ${cuota(vale)}.` : v.tono === 'justo' ? h`${quien} ${cuota(c)}, un poco más de lo que vale (${cuota(vale)}). Si nos equivocamos por poquito, ya no conviene: espera ${cuota(desde)}.` : h`${quien} ${cuota(c)} y vale ${cuota(vale)}. Pide ${cuota(desde)} o más.`}</p>
    <dl class="pesos"><div><dt>Si ganas con $&nbsp;10.000</dt><dd class="num">${pesos(c * DIEZ)}</dd><dd class="menor">${menos > 0 ? `Lo justo serían ${pesos(vale * DIEZ)}: ${pesos(menos)} de menos.` : menos < 0 ? `Lo justo serían ${pesos(vale * DIEZ)}: ${pesos(-menos)} de más.` : 'Es justo lo que vale.'}</dd></div>
      <div><dt>De cada $&nbsp;10.000 vuelven</dt><dd class="num ${vuelve < DIEZ ? 'no' : 'si'}">${pesos(vuelve)}</dd><dd class="menor">En promedio, jugándola muchas veces, si nuestra estimación es correcta.</dd></div></dl>`;
}

// Escribió algo que no es una cuota (o va por la primera cifra): se le dice, sin mostrar mientras tanto el veredicto de otro precio.
function raro(i, c) { const mal = !c && i.value.trim() !== ''; i.setAttribute('aria-invalid', String(mal)); return mal ? h`<p class="razon">Escribe la cuota con decimales, por ejemplo <b>1.85</b>. Es lo que recibes por cada peso si ganas.</p>` : ''; }

// Calculadora para cualquier evento: con los precios de los dos (o tres) resultados sale cuánto se guarda la casa.
const calculadora = () => h`<details class="calcu"><summary>No encuentro mi partido</summary><p>Escribe lo que tu casa paga por cada resultado. No sabemos quién gana, pero sí cuánto se está quedando ella.</p><div class="tres">${['Gana uno', 'Empate (si hay)', 'Gana el otro'].map((t, i) => h`<label class="campo">${t}<input inputmode="decimal" autocomplete="off" data-t="${i}" placeholder="${['1.85', '–', '1.85'][i]}"></label>`)}</div><div data-tajada aria-live="polite"></div></details>`;
function pintaTajada(el) {
  const cs = [...el.querySelectorAll('[data-t]')].map((i) => leeCuota(i.value)), caja = el.querySelector('[data-tajada]'); if (!caja) return;
  if (!cs[0] || !cs[2]) { caja.innerHTML = ''; return; } const l = cs.filter(Boolean), { queda, justos } = tajada(l);
  caja.innerHTML = queda > 0 ? h`<p class="queda"><b class="num">${pesos(queda)}</b> de cada $&nbsp;10.000 se los queda tu casa.</p><p class="nota">Sin esa tajada pagaría ${justos.map(cuota).join(' / ')}. Haz lo mismo con otra casa: la que se quede con menos paga mejor.</p>` : h`<p class="queda">Esos precios no cuadran: juntos te darían plata pase lo que pase.</p><p class="nota">Revisa que sean del mismo partido y del mismo mercado.</p>`;
}

export default { titulo: (p) => (p === 'combinada' ? 'Tu combinada' : '¿Vale la pena?'), async render(el, { param, ir }) {
  const pie = () => { const l = combi.lee(); return l.length ? h`<a class="bandeja" href="#casas-combinada"><b>Combinada: ${l.length} ${l.length === 1 ? 'jugada' : 'jugadas'}</b><span>${l.length === 1 ? 'Escoge otra para comparar' : 'Ver cuánto debería pagar'}</span></a>` : ''; };
  const m = /^([a-z0-9]{2,14}-(?:ls)?\d{1,12})(?:-([a-z0-9_]+)-(\d{1,2}))?$/.exec(param), linea = /^linea-([a-z0-9]{2,14})-((?:ls)?\d{1,12})-([a-z0-9]{2,8})(?:-(mas|menos))?$/.exec(param);
  const aRuta = (s) => { if (s.mercado === 'jugador') return `casas-linea-${s.liga}-${s.jid}-${s.stat}-${s.seleccion === 'Más' ? 'mas' : 'menos'}`; return null; };

  // ── buscar ──
  if (param !== 'combinada' && !(m && m[2]) && !linea) {
    el.innerHTML = h`<header class="titular"><h1>¿Vale la pena?</h1><p>Busca la jugada, escribe lo que te paga tu casa y te decimos.</p></header>${pie()}<div data-elige></div>${calculadora()}`;
    el.addEventListener('input', (e) => { if (e.target.matches('[data-t]')) pintaTajada(el); });
    return elige(el.querySelector('[data-elige]'), { inicial: m?.[1] ?? null, alPartido: (c) => history.replaceState(null, '', c ? `#casas-${c}` : '#casas'),
      alElegir: async (s) => { const r = aRuta(s); if (r) { ir(r); return; } const g = await datos('partido', partir(s.partido)), k = g.mercados.filter((x) => x.key === s.mercado).flatMap((x) => x.opciones.map((o) => deOpcion(g, x, o))).findIndex((o) => igual(o, s)); ir(`casas-${s.partido}-${s.mercado}-${k}`); } });
  }

  // ── combinada ──
  if (param === 'combinada') {
    let casa = null; const pinta = () => {
      const l = combi.lee(), ok = distintos(l), p = mult(l, (s) => s.p), justo = 1 / p, precios = l.map((s) => mejorCasa(s.casas)?.precio ?? null), todas = precios.every(Boolean), betano = todas ? mult(precios, (x) => x) : null, desde = r2(justo * 1.05);
      el.innerHTML = h`<header class="titular"><h1>${l.length < 2 ? 'Arma tu combinada' : `Combinada de ${l.length}`}</h1><p>${l.length < 2 ? 'Escoge de dos a cinco jugadas y te mostramos cuánto debería pagar.' : ok ? 'Tienen que salir todas.' : 'Hay dos del mismo partido.'}</p></header>
        <div class="dos-col"><div class="col">${l.length ? h`<ol class="patas">${l.map((s, i) => h`<li class="dep-${s.deporte}"><span class="aro-p num">${pct(s.p)}</span><div><b>${s.texto}</b><span class="menor">${s.local} vs ${s.visitante}, ${cuando(s.inicio)}</span></div><button type="button" class="ico" data-fuera="${i}" aria-label="Sacar ${s.texto}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></li>`)}</ol>` : ''}
          ${l.length < MAX ? h`<a class="boton ${l.length < 2 ? '' : 'suave'} ancho" href="#casas">${l.length ? 'Sumar otra jugada' : 'Buscar jugadas'}</a>` : h`<p class="nota">Hasta cinco. Con más, casi nunca sale.</p>`}</div>
        ${l.length < 2 ? '' : !ok ? h`<section class="col"><h2 class="fallo justo">Aquí no te damos veredicto</h2><p class="razon">Lo que pasa en una jugada cambia la otra cuando son del mismo partido, así que multiplicarlas da un número falso. Deja una por partido.</p></section>`
          : h`<section class="col"><p class="sale"><b class="num gigante">${pct(p, p < 0.1 ? 1 : 0)}</b><span>de que salgan todas: más o menos 1 de cada ${num(Math.max(1, Math.round(justo)))}.</span></p>
            <label class="precio" for="mio"><span>¿Cuánto te paga tu casa por todas?</span><input id="mio" data-mio inputmode="decimal" autocomplete="off" placeholder="0.00" value="${casa ?? ''}"></label><div data-fallo aria-live="polite"></div></section>`}</div>
        ${l.length >= 2 && ok ? h`<section class="seccion baja"><header><h2>Por qué una combinada pierde más</h2></header><p>La casa se queda con un pedacito de cada jugada. Al combinar, esos pedacitos se multiplican.</p><div data-escalera></div></section>` : ''}`;
      if (l.length < 2 || !ok) return;
      const falla = () => { const c = leeCuota(el.querySelector('[data-mio]').value), pagan = c ?? betano, caja = el.querySelector('[data-fallo]'), mal = raro(el.querySelector('[data-mio]'), c); if (mal) { caja.innerHTML = mal; return; }
        caja.innerHTML = pagan ? h`${fallo(pagan, { vale: justo, desde, p }, c ? 'Te paga' : 'Betano pagaría')}${reglaDe({ vale: r2(justo), desde, marcas: [['Vale', r2(justo)], ['Desde', desde]], puntos: [...(betano ? [['Betano', betano]] : []), ...(c ? [['Tu casa', c]] : [])] })}${c ? '' : h`<p class="nota">Multiplicando lo que Betano paga por cada una. Escribe el precio de tu casa para comparar.</p>`}
          <div class="botones"><button type="button" class="boton chico suave" data-anotar="${r2(pagan)}">Anotar esta combinada</button></div>` : h`<p class="razon">Debería pagar <b>${cuota(justo)}</b>, y conviene desde <b>${cuota(desde)}</b>. No tenemos el precio de Betano para todas: escribe el de tu casa.</p>`;
        // La escalera: con los precios de cada una si se leyeron; si no, con la tajada media que sale del total que escribió la persona.
        const media = c ? (c * p) ** (1 / l.length) : null, pasos = todas ? l.map((_, i) => vuelven(mult(precios.slice(0, i + 1), (x) => x), mult(l.slice(0, i + 1), (s) => s.p))) : media ? l.map((_, i) => Math.round(DIEZ * media ** (i + 1))) : null, esc = el.querySelector('[data-escalera]');
        const tope = pasos && Math.max(DIEZ, ...pasos); esc.innerHTML = pasos ? h`<ol class="escalera">${pasos.map((v, i) => h`<li><span>${i ? `Con ${i + 1}` : 'Solo la primera'}</span><i class="${v >= DIEZ ? 'sube' : ''}" style="width:${(v / tope) * 100}%"></i><b class="num">${pesos(v)}</b></li>`)}</ol><p class="nota">Lo que vuelve en promedio de cada $&nbsp;10.000, ${todas ? 'con lo que paga Betano' : 'con lo que paga tu casa, repartido por igual'} y nuestra estimación. ${pasos.at(-1) < pasos[0] ? `Pasar de una a ${l.length} te cuesta ${pesos(pasos[0] - pasos.at(-1))} más.` : 'Estas pagan más de lo que valen, y por eso aquí no baja. Es raro: mira bien los precios.'}</p>` : h`<p class="nota">Escribe el precio de tu casa y te mostramos cuánto se va en cada paso.</p>`; };
      falla(); el.querySelector('[data-mio]').addEventListener('input', (e) => { casa = e.target.value; falla(); });
    };
    el.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; const l = combi.lee(); if (b.dataset.fuera) { combi.pon(l.filter((_, i) => i !== +b.dataset.fuera)); pinta(); el.querySelector('a.boton,[data-mio]')?.focus(); } if (b.dataset.anotar) anota(l.map((s) => ({ ...s, cuota: mejorCasa(s.casas)?.precio ?? null })), { cuota: +b.dataset.anotar }); });
    pinta(); return undefined;
  }

  // ── una jugada ──
  let s, equipos = null, jugador = null, otras = [];
  if (linea) { const [, liga, jid, stat, lado] = linea, r = await datos('lineas', { liga, stat, jugador: jid }), l = r.lineas.find((x) => x.id === `${liga}-${jid}-${stat}`); if (l) { s = { ...deLinea(l, lado), leida: r.leida ?? null }; jugador = l; } }
  else { const g = await datos('partido', partir(m[1])), ops = (g.mercados ?? []).filter((x) => x.key === m[2]).flatMap((x) => x.opciones.map((o) => deOpcion({ clave: m[1], ...g }, x, o))); s = ops[+m[3]]; equipos = [g.local, g.visitante]; otras = ops.map((o, k) => ({ o, k })).filter(({ k }) => k !== +m[3]).slice(0, 6); if (s && g.estado !== 'previa') s.empezo = true; }
  if (!s) { el.innerHTML = h`<header class="titular"><h1>Esa jugada ya no está</h1><p>${linea ? 'La línea cambió o el partido ya empezó.' : 'El mercado cambió desde que guardaste el enlace.'}</p></header><p><a class="boton" href="${m ? `#casas-${m[1]}` : '#casas'}">${m ? 'Ver las de ese partido' : 'Buscar otra'}</a></p>`; return undefined; }
  const bet = mejorCasa(s.casas), duda = s.semaforo === 'desconfia' || bet?.precio * s.p > SOSPECHA, seLee = !jugador || s.deporte === 'basket' || s.stat === 'gana', enCombi = () => combi.lee().some((x) => igual(x, s));
  const aviso = { clave: `${s.partido}-${s.mercado}`, texto: s.texto, sub: `${s.local} vs ${s.visitante}`, vale: s.vale, desde: s.desde, casas: s.casas, href: jugador ? `#jugador-${s.liga}-${s.jid}-${s.stat}` : `#partido-${s.partido}`, partido: s.partido, inicio: s.inicio, local: s.local, visitante: s.visitante, mercado: s.mercado, seleccion: s.seleccion, linea: s.linea, ...(jugador && { stat: s.stat, jugador: s.jugador }) };
  el.innerHTML = h`<div class="dos-col una"><section class="campo-j dep-${s.deporte}"><span class="duo" aria-hidden="true">${jugador ? dibujaJugador(jugador, 64) : h`${escudo(equipos[0], 54)}${escudo(equipos[1], 54)}`}</span><h1>${s.texto}</h1><p>${s.local} vs ${s.visitante}<br>${s.ligaNombre}, ${cuando(s.inicio)}</p>
      <p class="vale"><span>Vale</span><b class="num">${cuota(s.vale)}</b><span>La vemos en ${pct(s.p)}. Conviene desde <b class="num">${cuota(s.desde)}</b>.</span></p><a class="boton oscuro" href="${m ? `#casas-${m[1]}` : '#casas'}">Cambiar jugada</a></section>
    <section class="col">${s.empezo ? h`<p class="ojo">El partido ya empezó: esta cuenta es de antes del pitazo y no sirve para apostar en vivo.</p>` : ''}${duda ? h`<p class="ojo">Aquí estamos muy lejos de la casa, y cuando pasa eso casi siempre sabe algo que nosotros no. No la tomes como oportunidad.</p>` : ''}
      <label class="precio" for="mio"><span>¿Cuánto te paga tu casa?</span><input id="mio" data-mio inputmode="decimal" autocomplete="off" placeholder="0.00"></label><div data-fallo aria-live="polite"></div></section></div>
    ${otras.length ? h`<section class="seccion"><header><h2>Las otras de ese mercado</h2></header><div class="el-ops">${otras.map(({ o, k }) => h`<a class="el-op" href="#casas-${m[1]}-${m[2]}-${k}"><span>${o.texto}</span>${paga(o)}</a>`)}</div></section>` : ''}<div data-pie>${pie()}</div>`;
  const mio = el.querySelector('[data-mio]'), caja = el.querySelector('[data-fallo]');
  const pinta = () => {
    const c = leeCuota(mio.value), precio = c ?? bet?.precio ?? null, mal = raro(mio, c); if (mal) { caja.innerHTML = mal; return; }
    caja.innerHTML = h`${precio ? h`${duda ? h`<h2 class="fallo justo">Mejor desconfía</h2><p class="razon">Según nuestra cuenta ${precio >= s.desde ? 'paga de más' : 'paga de menos'}, pero ${bet ? 'Betano la ve muy distinta' : 'no nos fiamos'}.</p>` : fallo(precio, s, c ? 'Te paga' : 'Betano paga')}${c * s.p > SOSPECHA ? h`<p class="ojo">Es muchísimo más de lo que vale. Antes de creerlo, revisa que sea la misma jugada y la misma línea.</p>` : ''}` : h`<p class="razon">${seLee ? 'No hemos leído el precio de Betano para esta.' : 'De esta no leemos precio, así que tampoco podemos avisarte.'} Escribe el de tu casa y te decimos.</p>`}
      ${reglaDe({ vale: s.vale, desde: s.desde, marcas: [['Vale', s.vale], ['Desde', s.desde]], puntos: [...(bet ? [['Betano', bet.precio]] : []), ...(c ? [['Tu casa', c]] : [])] })}
      ${bet ? h`<p class="nota">${c ? h`Betano${s.leida ? ` (leído a las ${hora(s.leida)})` : ''} paga ${c > bet.precio ? 'menos' : c < bet.precio ? 'más' : 'lo mismo'}: ${cuota(bet.precio)}.` : h`Precio de Betano${s.leida ? ` leído a las ${hora(s.leida)}` : ''}; puede haber cambiado. Si juegas en otra casa, escribe el tuyo.`}</p>` : ''}
      ${s.empezo ? '' : h`<div class="botones">${(precio == null || precio < s.desde) && seLee ? botonAviso(aviso, 'chico') : ''}<button type="button" class="boton chico ${precio == null || precio < s.desde ? 'suave' : ''}" data-anotar>Anotar apuesta</button><button type="button" class="boton chico suave" data-sumar ${enCombi() ? 'disabled' : ''}>${enCombi() ? 'Ya está en la combinada' : 'Sumar a una combinada'}</button></div>`}`;
  };
  mio.addEventListener('input', pinta); pinta();
  caja.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return;
    if ('anotar' in b.dataset) anota({ ...s, cuota: leeCuota(mio.value) ?? bet?.precio ?? null }, { casa: leeCuota(mio.value) ? null : bet?.nombre });
    if ('sumar' in b.dataset) { const l = combi.lee(); if (l.length >= MAX) { ir('casas-combinada'); return; } const { semaforo, empezo, ...pata } = s; combi.pon([...l, pata]); if (l.length) ir('casas-combinada'); else { pinta(); el.querySelector('[data-pie]').innerHTML = pie(); el.querySelector('.bandeja').focus(); } } });
  return undefined;
} };

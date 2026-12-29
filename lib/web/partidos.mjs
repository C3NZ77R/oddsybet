// Las páginas con datos: lo de hoy, cada deporte, cada liga y cada partido. Los números son los mismos de la app
// (lib/app2/cartelera.mjs): aquí solo se escriben. La jugada estrella ya viene oculta de allá y no se insinúa.
import { DIA } from '../app2/comun.mjs';
import { escudo } from '../../public/v2/js/base.js';
import { comoSeCalcula, DEPORTES, LIGAS, ligaPorId, rutaDeporte, rutaMesa, rutaPartido } from './ligas.mjs';
import { crudo, cuota, diaISO, fechaCorta, fechaLarga, h, hora, lista, mayus, NOMBRE, pagina, pct, preguntasLd, sitio } from './plantilla.mjs';

const LADOS = ['local', 'empate', 'visitante'];
/** El resultado más probable → { lado, p, nombre } o null si no hay cálculo. */
export function favorito(p) {
  if (!p.gana) return null;
  const [lado, v] = Object.entries(p.gana).sort((a, b) => b[1] - a[1])[0];
  return { lado, p: v, nombre: lado === 'empate' ? 'Empate' : p[lado].corto };
}
const dice = (p) => { const f = favorito(p); return !f ? (p.estado === 'vivo' ? 'Ya empezó' : p.deporte === 'mesa' ? 'Todavía sin precio leído' : 'Todavía sin cálculo') : f.lado === 'empate' ? 'Lo más probable: empate' : `Favorito: ${f.nombre}`; };
const abiertos = (ps, now) => ps.filter((p) => p.estado === 'vivo' || (p.estado === 'previa' && Date.parse(p.inicio) > now));
const nombreDia = (dia, now) => (dia === diaISO(new Date(now).toISOString()) ? 'Hoy' : dia === diaISO(new Date(now + DIA).toISOString()) ? 'Mañana' : null);

/** Primero lo que todavía se puede mirar antes de que empiece; lo que ya está en juego, al final. */
const porJugarse = (xs) => [...xs].sort((a, b) => (a.estado === 'vivo') - (b.estado === 'vivo'));
/** dato(p) → { p, dicho }: la cifra grande de cada fila y su frase; si no se dice, quién gana. */
export function listaPartidos(ps, now, { conLiga = true, dato = (p) => ({ p: favorito(p)?.p, dicho: dice(p) }) } = {}) {
  const dias = new Map();
  for (const p of ps) { const d = diaISO(p.inicio); (dias.get(d) ?? dias.set(d, []).get(d)).push(p); }
  return [...dias].map(([dia, xs]) => { const n = nombreDia(dia, now), f = fechaLarga(xs[0].inicio); return h`<section class="dia"><h2>${n ? `${n}, ${f}` : mayus(f)}</h2><ul class="partidos">${porJugarse(xs).map((p) => { const d = dato(p); return h`<li><a class="${DEPORTES[p.deporte].clase}" href="${rutaPartido(p)}"><h3>${p.local.corto} vs. ${p.visitante.corto}</h3><span class="hora"><time datetime="${p.inicio}">${p.estado === 'vivo' ? 'En juego' : hora(p.inicio)}</time></span><span class="dicho">${conLiga && h`<span class="liga">${p.ligaNombre}</span> · `}${d.dicho}</span>${d.p != null && h`<span class="cifra num">${pct(d.p)}</span>`}</a></li>`; })}</ul></section>`; });
}
/** «El próximo partido de la WNBA es Aces vs. Liberty, el viernes 14 de mayo a las 7:00 p. m.» De un torneo sin cuadro solo se sabe el día. */
const proxima = (x, { conLiga = false } = {}) => `El próximo ${x.sinHora ? 'torneo' : 'partido'} es ${x.texto}${conLiga && x.ligaNombre ? ` (${x.ligaNombre})` : ''}, el ${fechaLarga(x.inicio)}${x.sinHora ? '' : ` a las ${hora(x.inicio)}, hora de Colombia`}.`;
export const vacio = (que, proximo, o) => (proximo ? h`<section class="tramo"><h2>Lo próximo de ${que}</h2><p class="texto"><time datetime="${proximo.inicio}">${proxima(proximo, o)}</time> Aquí verás el porcentaje de cada uno antes de que empiece.</p></section>`
  : h`<section class="tramo"><h2>No hay partidos de ${que} en estos días</h2><p class="texto">Cuando haya calendario, los partidos y nuestro cálculo salen aquí.</p></section>`);
/** Los que ya terminaron hoy, con lo que habíamos dicho: solo cuando no queda ninguno por jugar. */
const jugados = (ps) => { const xs = ps.filter((p) => p.estado === 'final' && remate(p)); return xs.length > 0 && h`<section class="tramo"><h2>Los que ya se jugaron</h2><ul class="partidos">${xs.slice(-12).reverse().map((p) => { const f = favorito(p), r = remate(p); return h`<li><a class="${DEPORTES[p.deporte].clase}" href="${rutaPartido(p)}"><h3>${p.local.corto} vs. ${p.visitante.corto}</h3><span class="hora"><time datetime="${p.inicio}">${fechaCorta(p.inicio)}</time></span><span class="dicho">${mayus(r.texto)}${f && (r.bien ? '. Era lo más probable' : '. No era lo más probable')}</span></a></li>`; })}</ul></section>`; };
export const caida = h`<section class="tramo"><h2>Los partidos no cargaron</h2><p class="texto">La fuente de los partidos no respondió. Vuelve a abrir esta página en un minuto.</p></section>`;
const filtros = (ruta) => h`<nav class="deportes" aria-label="Deportes">${[['/pronosticos', 'Todos'], ...Object.keys(DEPORTES).map((d) => [rutaDeporte(d), d === 'mesa' ? 'Mesa' /* cinco botones caben en el celular solo así */ : mayus(DEPORTES[d].nombre)])].map(([r, t]) => (r === ruta ? h`<a href="${r}" aria-current="page">${t}</a>` : h`<a href="${r}">${t}</a>`))}</nav>`;
/** Lo que hay además de quién gana: los goles en fútbol, los jugadores en la NBA. */
const masDe = (d, liga) => { const xs = d === 'futbol' ? [['/pronosticos/ambos-marcan', 'Ambos marcan hoy'], ['/pronosticos/mas-de-2-5-goles', 'Más de 2.5 goles hoy']] : d === 'basket' && (!liga || liga === 'nba') ? [['/jugadores/nba', 'Jugadores de la NBA: puntos, rebotes y más']] : d === 'mesa' ? [['/#mesa', 'Jugadores de la Czech Liga Pro y sus rachas']] : []; return xs.length ? h`<section class="tramo"><h2>Además de quién gana</h2><nav class="filtros" aria-label="Más pronósticos">${xs.map(([r, t]) => h`<a href="${r}">${t}</a>`)}</nav></section>` : ''; };
const ligasDe = (d, menos) => h`<section class="tramo"><h2>${d ? `Ligas de ${DEPORTES[d].nombre}` : 'Pronósticos por liga'}</h2><nav class="filtros" aria-label="Ligas">${LIGAS.filter((l) => (!d || l.deporte === d) && l.id !== menos).map((l) => h`<a href="${l.ruta}">${l.nombre}</a>`)}</nav></section>`;
export const preguntas = (ps) => h`<section class="tramo"><h2>Preguntas frecuentes</h2><div class="preguntas">${ps.map(([q, a]) => h`<div><h3>${q}</h3><p>${a}</p></div>`)}</div></section>`;
/** Lo dicho contra lo que pasó, en una frase. g: un grupo de «resumen» (lib/app2/registro.mjs). */
const cumplio = (g, que) => (!g || g.n < 30 ? null : `En ${que} hemos cerrado ${g.n.toLocaleString('es-CO')} jugadas: dijimos que se cumpliría el ${pct(g.dicho)} y se cumplió el ${pct(g.salio)}.`);
const LEE = h`<p class="mudo texto">El porcentaje es nuestra estimación de que gane el favorito. Un 60 % falla 4 de cada 10 veces: no es una garantía. <a href="/que-es-oddsybet">Cómo lo calculamos</a>.</p>`;
const COMO = [['¿Qué significa el porcentaje?', 'Es nuestra estimación de qué tan probable es ese resultado. Un 60 % quiere decir que, en partidos como ese, se cumple 6 de cada 10 veces y falla las otras 4. No es una garantía.'],
  ['¿De dónde salen estas predicciones?', 'De un modelo propio que aprende de partidos ya jugados y de los precios del mercado sin la ganancia de la casa. En tenis de mesa, solo de esos precios. No son corazonadas ni las escribe un tipster.'],
  ['¿Cuesta algo?', 'No. Ver los pronósticos es gratis y no hace falta crear una cuenta.']];

/** /pronosticos y /pronosticos/<deporte>. d: null = todos. datos y resumen: null si no cargaron. */
export function paginaDia({ d = null, datos, resumen, now }) {
  const dep = d && DEPORTES[d], ruta = d ? rutaDeporte(d) : '/pronosticos', hoy = new Date(now).toISOString();
  const ps = abiertos(datos?.partidos ?? [], now).filter((p) => !d || p.deporte === d), ligas = [...new Set(ps.map((p) => p.ligaNombre))];
  const g = d ? resumen?.deportes?.find((x) => x.clave === d) : resumen?.total, nota = cumplio(g, dep?.nombre ?? 'todos los deportes');
  const prox = d ? [datos?.proximos?.[d]] : [], ps1 = [...(d ? [] : COMO), ...(nota ? [[d ? `¿Qué tanto aciertan en ${dep.nombre}?` : '¿Qué tanto aciertan?', `${nota} Todas, las que se cumplieron y las que no, están en la página de aciertos.`]] : [])];
  return pagina({ ruta, titulo: d ? `${dep.titulo}, ${fechaCorta(hoy)} | ${NOMBRE}` : `Predicciones deportivas de hoy, ${fechaCorta(hoy)} | ${NOMBRE}`,
    descripcion: `Pronósticos ${d ? `de ${dep.nombre}` : 'de fútbol, baloncesto, tenis y tenis de mesa'} gratis${ps.length ? `: la probabilidad de cada resultado en ${ps.length} ${ps.length === 1 ? 'partido' : 'partidos'} de ${lista(ligas.slice(0, 3))}` : ': quién gana, con qué probabilidad y desde qué cuota vale la pena'}. Con todos los aciertos y fallos.`,
    migas: d ? [['/pronosticos', 'Pronósticos']] : [], aqui: d ? mayus(dep.nombre) : 'Pronósticos', ld: ps1.length ? [preguntasLd(ps1)] : [],
    cuerpo: h`<div class="entrada"><h1>${d ? dep.titulo : 'Predicciones deportivas de hoy'}</h1><p>${d ? dep.texto : 'La probabilidad de cada resultado en los partidos de fútbol, baloncesto, tenis y tenis de mesa de hoy y los próximos días. Toca un partido para ver cuánto vale cada jugada y desde qué cuota vale la pena.'}</p>${filtros(ruta)}</div>
${!datos ? caida : ps.length ? [...listaPartidos(ps, now), LEE] : [vacio(dep?.nombre ?? 'fútbol, baloncesto, tenis ni tenis de mesa', prox[0], { conLiga: true }), jugados((datos.partidos ?? []).filter((p) => !d || p.deporte === d))]}
${d && h`<section class="tramo"><h2>Antes de apostar en ${dep.nombre}</h2><p class="texto">${dep.ojo}</p></section>`}
${masDe(d)}${ligasDe(d)}${ps1.length > 0 && preguntas(ps1)}
<section class="tramo"><h2>¿Empezando?</h2><p class="texto">Lee <a href="/guias/que-es-una-cuota">qué es una cuota</a>, los <a href="/guias/tipos-de-apuestas">tipos de apuestas</a> y <a href="/guias/vale-la-pena">cómo saber si una apuesta vale la pena</a>, o mira <a href="/videos">los videos de menos de 30 segundos</a>.</p></section>` });
}

export function paginaLiga({ liga, datos, resumen, now }) {
  const dep = DEPORTES[liga.deporte], ps = abiertos(datos?.partidos ?? [], now), nota = cumplio(resumen?.ligas?.find((x) => x.clave === liga.id), liga.nombre);
  const prox = !ps.length && datos?.proximos?.[liga.deporte]?.liga === liga.id ? datos.proximos[liga.deporte] : null, [como, ojo] = comoSeCalcula(liga);
  const ps1 = [...(prox ? [[`¿Cuándo se vuelve a jugar ${liga.nombre}?`, proxima(prox)]] : []), ...(nota ? [[`¿Qué tanto aciertan en ${liga.nombre}?`, nota]] : [])], duelos = ps.slice(0, 2).map((p) => `${p.local.corto} vs. ${p.visitante.corto}`);
  return pagina({ ruta: liga.ruta, titulo: `Pronósticos ${liga.nombre}: predicciones y probabilidades | ${NOMBRE}`,
    descripcion: `Predicciones de ${liga.nombre}${ps.length ? `: ${lista(ps.length > 2 ? [...duelos, `${ps.length - 2} más`] : duelos)}` : ''}. ${prox ? `Lo próximo: ${prox.texto}, el ${fechaCorta(prox.inicio)}. ` : ''}La probabilidad de cada resultado y desde qué cuota vale la pena. Gratis.`,
    migas: [['/pronosticos', 'Pronósticos'], [rutaDeporte(liga.deporte), mayus(dep.nombre)]], aqui: liga.nombre, ld: ps1.length ? [preguntasLd(ps1)] : [],
    cuerpo: h`<div class="entrada"><h1>Pronósticos de ${liga.nombre}</h1><p>${liga.texto}</p></div>
${!datos ? caida : ps.length ? [...listaPartidos(ps, now, { conLiga: false }), LEE] : [vacio(liga.nombre, prox), jugados(datos.partidos ?? [])]}
${masDe(liga.deporte, liga.id)}
<section class="tramo"><h2>Cómo calculamos ${liga.nombre}</h2><p class="texto">${como}</p><p class="texto">${ojo}</p></section>
${ps1.length > 0 && preguntas(ps1)}${ligasDe(liga.deporte, liga.id)}` });
}

// ── un partido ──
const TITULO = { '1x2': 'Resultado', ml: 'Ganador', dc: 'Doble oportunidad', dnb: 'Ganador, con devolución si empatan', btts: 'Ambos marcan', ou: 'Total', ou_games: 'Total de juegos', spread: 'Hándicap', games_hcp: 'Hándicap de juegos', first_set: 'Primer set', ou_sets: 'Total de sets', corners_ou: 'Tiros de esquina', cards_ou: 'Tarjetas' };
/** De cada mercado, una sola línea: la más pareja, que es la que de verdad se discute. */
export function mercadosClave(ms = []) {
  const por = new Map(), lejos = (m) => Math.abs(m.opciones[0].p - 0.5);
  for (const m of ms) if (TITULO[m.key] && (!por.has(m.key) || lejos(m) < lejos(por.get(m.key)))) por.set(m.key, m);
  return Object.keys(TITULO).flatMap((k) => por.get(k) ?? []);
}
const RES = { G: 'ganó', E: 'empató', P: 'perdió' };
// El rival viene con su sigla (BOU): se escribe el nombre solo si los conocemos todos. En tenis ya viene el nombre.
const forma = (e, f, nombres) => { const xs = (f ?? []).filter((x) => RES[x.resultado]).slice(0, 5), de = (x) => nombres.get(x.rival) ?? (/[a-z]/.test(x.rival ?? '') ? x.rival : null), todos = xs.slice(0, 3).every(de); return xs.length ? h`<div class="tramo"><h3>${e.nombre}</h3><p class="forma" role="img" aria-label="Del más reciente al más viejo: ${xs.map((x) => RES[x.resultado]).join(', ')}">${xs.map((x) => h`<span class="${x.resultado}">${x.resultado}</span>`)}</p><p class="mudo">${mayus(lista(xs.slice(0, 3).map((x) => `${RES[x.resultado]} ${String(x.marcador ?? '').replaceAll('-', '–')}${todos ? ` contra ${de(x)}` : ''}`)))}.</p></div>` : ''; };
const NUMEROS = /^(Goles por partido|Goles recibidos por partido|Posesión|Tiros a puerta por partido|Córners por partido|xG por partido|Puntos por partido|Puntos recibidos|Rebotes por partido|Asistencias por partido|3P%|Pérdidas)/;
const DATO = { '3P%': 'Triples (%)', 'xG por partido': 'Goles esperados (xG) por partido', 'Pérdidas por partido': 'Balones perdidos por partido', 'Posesión %': 'Posesión (%)', 'Córners por partido': 'Tiros de esquina por partido' };
const conComa = (v) => String(v).replace(/^(-?\d+)\.(\d+)$/, '$1,$2');
const SUP = { cemento: 'cemento', arcilla: 'arcilla', cesped: 'césped' };

function remate(p) { // cómo terminó lo que habíamos dicho
  const f = favorito(p), [a, b] = [p.local.puntos, p.visitante.puntos];
  if (a == null || b == null) return null;
  const gano = a > b ? 'local' : a < b ? 'visitante' : 'empate', texto = gano === 'empate' ? `empataron ${a}–${b}` : `ganó ${p[gano].corto} ${Math.max(a, b)}–${Math.min(a, b)}`;
  return { gano, texto, bien: f && gano === f.lado };
}

const deUno = (p) => p.deporte === 'tenis' || p.deporte === 'mesa';
/** El partido para los buscadores: solo lo que se sabe. Sin sede, porque ninguna fuente nos la da siempre: no se inventa. */
const eventoLd = (p, ruta, dep) => {
  const de = (e) => ({ '@type': deUno(p) ? 'Person' : 'SportsTeam', name: e.nombre }), [a, b] = [de(p.local), de(p.visitante)];
  return { '@type': 'SportsEvent', '@id': `${sitio()}${ruta}#partido`, url: sitio() + ruta, name: `${p.local.nombre} vs. ${p.visitante.nombre}`, startDate: p.inicio, sport: mayus(dep.nombre),
    eventStatus: `https://schema.org/${p.estado === 'aplazado' ? 'EventPostponed' : 'EventScheduled'}`, ...(deUno(p) ? { competitor: [a, b] } : { homeTeam: a, awayTeam: b }) };
};

export function paginaPartido({ p, otros = [], nombres = new Map(), now, jugadores = '' }) {
  const liga = ligaPorId(p.liga), dep = DEPORTES[p.deporte], ruta = rutaPartido(p), f = favorito(p), [L, V] = [p.local, p.visitante], duelo = `${L.nombre} vs. ${V.nombre}`;
  const final = p.estado === 'final', fin = final ? remate(p) : null, viejo = now - Date.parse(p.inicio) > 10 * DIA, cuando = `${fechaLarga(p.inicio)} a las ${hora(p.inicio)}`;
  const ms = mercadosClave(p.mercados), principal = ms.find((m) => m.key === '1x2' || m.key === 'ml'), op = f && principal?.opciones[principal.opciones.length === 3 ? LADOS.indexOf(f.lado) : f.lado === 'local' ? 0 : 1];
  const goles = ms.find((m) => m.key === 'ou'), gol = goles && [...goles.opciones].sort((a, b) => b.p - a.p)[0], conPrecio = p.leida && ms.some((m) => m.opciones.some((o) => o.betano));
  const corta = [`${L.corto} vs. ${V.corto}`, fechaCorta(p.inicio)];
  const quien = !f ? p.parcial ? 'El cálculo de este partido no cargó. Vuelve a abrir la página en un minuto.' : p.deporte === 'mesa' ? 'Todavía no hemos leído el precio de este partido. Lo leemos unas horas antes de algunos, no de todos.' : 'Todavía no tenemos el cálculo de este partido. Sale unos días antes, cuando hay datos suficientes de los dos.'
    : f.lado === 'empate' ? `Es un partido muy parejo: lo más probable es el empate, con un ${pct(f.p)}.`
      : `${final ? 'Antes del partido, el favorito era' : 'El favorito es'} ${p[f.lado].nombre}, con un ${pct(f.p)} de probabilidad de ganar${p.gana.empate != null ? `. El empate ${final ? 'tenía' : 'tiene'} un ${pct(p.gana.empate)}` : ''}. ${f.p < 0.55 ? 'Es un partido parejo.' : `Aun así, ${f.lado === 'local' ? V.corto : L.corto} ${final ? 'podía dar' : 'puede dar'} la sorpresa.`}`;
  const ps1 = [[`¿Quién va a ganar, ${L.corto} o ${V.corto}?`, quien], ...(!final ? [[`¿A qué hora juegan ${L.corto} y ${V.corto}?`, `El ${cuando}, hora de Colombia. Es un partido de ${p.torneo ?? liga.nombre}.`]] : []),
    ...(gol && !final ? [[p.deporte === 'futbol' ? '¿Cuántos goles puede haber?' : '¿Cuántos puntos puede haber?', `${gol.p < 0.53 ? `«${gol.texto}» y «${goles.opciones.find((o) => o !== gol).texto.toLowerCase()}» están casi igual, así que esperamos un total cerca de ahí` : `Lo más probable es ${gol.texto.charAt(0).toLowerCase() + gol.texto.slice(1)}, con un ${pct(gol.p)}`}.`]] : [])];
  const stats = (p.contexto?.stats?.local ?? []).flatMap((s) => { const v = p.contexto.stats.visitante?.find((x) => x.label === s.label); return v && NUMEROS.test(s.label) ? [[DATO[s.label] ?? s.label, s.valor, v.valor]] : []; });
  const bajas = [L, V].map((e) => [e, (p.contexto?.bajas ?? []).filter((b) => b.equipo === e.abbr || b.equipo === e.nombre)]).filter(([, b]) => b.length), j = p.jugada;
  const ultimos = [forma(L, p.contexto?.forma?.local, nombres), forma(V, p.contexto?.forma?.visitante, nombres)], elo = p.tenis?.elo, sup = SUP[p.superficie ?? p.tenis?.superficie];
  return { ruta, html: pagina({ ruta, app: `/#partido-${p.clave}`, indexar: p.estado !== 'aplazado' && !(final && viejo) && (!!p.gana || (final && p.deporte !== 'mesa')),
    titulo: final ? `${corta[0]}: resultado y pronóstico, ${corta[1]} | ${NOMBRE}` : `${corta[0]}: pronóstico del ${corta[1]} | ${NOMBRE}`,
    descripcion: `Pronóstico ${duelo} (${liga.nombre}, ${corta[1]}). ${f ? (f.lado === 'empate' ? `Lo más probable es el empate, ${pct(f.p)}. ` : `${p[f.lado].corto} gana con un ${pct(f.p)}. `) : ''}${fin ? `Al final ${fin.texto}.` : 'Probabilidades, cuota justa y cómo llegan los dos.'}`,
    migas: [['/pronosticos', 'Pronósticos'], [rutaDeporte(p.deporte), mayus(dep.nombre)], [liga.ruta, liga.nombre]], aqui: `${L.corto} vs. ${V.corto}`, ld: [eventoLd(p, ruta, dep), preguntasLd(ps1)],
    cuerpo: h`<div class="entrada"><h1>${duelo}: pronóstico</h1><p><time datetime="${p.inicio}">${mayus(cuando)}</time>, hora de Colombia. ${liga.nombre}${p.torneo && p.torneo !== liga.nombre && `, ${p.torneo}`}${sup && `, en ${sup}`}.</p></div>
${p.estado === 'aplazado' && h`<section class="tramo"><h2>El partido se aplazó</h2><p class="texto">Cuando tenga nueva fecha volvemos a calcularlo.</p></section>`}
${p.gana && h`<section class="campo ${dep.clase}"><h2>${final ? 'Lo que dijimos antes del partido' : 'Quién gana'}</h2><div class="lados num">${LADOS.filter((k) => p.gana[k] != null).map((k) => h`<div>${k === 'empate' ? '' : crudo(escudo(p[k], 44))}<span>${k === 'empate' ? 'Empate' : p[k].corto}</span><b>${Math.round(p.gana[k] * 100)}<small>%</small></b></div>`)}</div><div class="barra" aria-hidden="true">${LADOS.filter((k) => p.gana[k] != null).map((k) => h`<i style="--p:${p.gana[k]}"></i>`)}</div>${fin && h`<p><b>Al final ${fin.texto}.</b> ${fin.bien ? 'Se cumplió lo que veíamos más probable.' : 'Esta vez no se cumplió lo que veíamos más probable.'}</p>`}</section>`}
${op && !final && h`<section class="tramo"><h2>Desde qué cuota vale la pena</h2><p class="texto">${op.texto.startsWith('Gana') ? `Que gane ${p[f.lado]?.corto}` : 'El empate'} vale una cuota de <b class="num">${cuota(op.vale)}</b>: es el precio justo para un ${pct(op.p)}. Como nos podemos equivocar, nosotros pedimos al menos <b class="num">${cuota(op.desde)}</b>.${conPrecio && op.betano ? ` Cuando la leímos, Betano pagaba ${cuota(op.betano)}: ${op.betano >= op.desde ? 'vale la pena' : op.betano >= op.vale ? 'paga lo justo' : 'paga menos de lo que vale'}.` : ''}</p>${j && j.texto !== op.texto && h`<p class="texto">La jugada que mejor vemos en este partido: <b>${j.texto}</b>, con un ${pct(j.p)}. Vale ${cuota(j.vale)} y la tomaríamos desde ${cuota(j.desde)}.</p>`}</section>`}
${ms.length > 0 && !final && h`<section class="tramo${stats.length > 0 && ' media'}"><h2>Probabilidad de cada jugada</h2><div class="cuadro"><table><thead><tr><th scope="col">Jugada</th><th scope="col" class="num">Probabilidad</th><th scope="col" class="num">Cuota justa</th></tr></thead><tbody>${ms.flatMap((m) => m.opciones.slice(0, 3).map((o) => h`<tr><th scope="row">${o.texto}</th><td class="num"><span class="nivel" style="--p:${o.p.toFixed(3)}">${pct(o.p)}</span></td><td class="num">${cuota(o.vale)}</td></tr>`))}</tbody></table></div><p class="mudo texto">La cuota justa es la que ni gana ni pierde a la larga. <a href="/guias/tipos-de-apuestas">Qué significa cada jugada</a>.</p></section>`}
${p.deporte === 'mesa' && h`<section class="tramo"><h2>De dónde sale el porcentaje</h2><p class="texto">${dep.texto}</p><nav class="filtros" aria-label="Los jugadores">${[L, V].map((e) => h`<a href="${rutaMesa(e)}">Partidos de ${e.nombre}</a>`)}</nav></section>`}
${ultimos.some(String) && h`<section class="tramo"><h2>Cómo llegan</h2><div class="dos">${ultimos}</div></section>`}
${elo?.local && elo.visitante && h`<section class="tramo"><h2>Fuerza${sup && ` en ${sup}`}</h2><p class="texto">Según todos sus resultados, ${L.nombre} tiene una fuerza de <b class="num">${elo.local}</b> y ${V.nombre} de <b class="num">${elo.visitante}</b>. Entre más alta, mejor.</p></section>`}
${stats.length > 0 && h`<section class="tramo${ms.length > 0 && !final && ' media'}"><h2>Los números de la temporada</h2><div class="cuadro"><table><thead><tr><th scope="col">Dato</th><th scope="col" class="num">${L.corto}</th><th scope="col" class="num">${V.corto}</th></tr></thead><tbody>${stats.map(([t, a, b]) => h`<tr><th scope="row">${t}</th><td class="num">${conComa(a)}</td><td class="num">${conComa(b)}</td></tr>`)}</tbody></table></div></section>`}
${bajas.length > 0 && !final && h`<section class="tramo"><h2>Bajas y dudas</h2><div class="dos">${bajas.map(([e, b]) => h`<div class="tramo"><h3>${e.nombre}</h3><p>${b.slice(0, 10).map((x) => `${x.jugador} (${String(x.estado ?? 'en duda').toLowerCase()})`).join(', ')}.</p></div>`)}</div></section>`}
${jugadores}
<section class="tramo"><h2>Preguntas sobre el partido</h2><div class="preguntas">${ps1.map(([q, a]) => h`<div><h3>${q}</h3><p>${a}</p></div>`)}</div></section>
<section class="tramo"><h2>${final ? 'Predice el próximo' : '¿Y tú quién crees que gana?'}</h2><p class="texto">En la app puedes predecir gratis, sin apostar, y armar tu racha de aciertos.</p><p class="botones"><a class="boton" href="${final ? '/#predice' : `/#partido-${p.clave}`}">${final ? 'Ir a predecir' : 'Predecir este partido'}</a><a class="boton suave" href="${liga.ruta}">Más de ${liga.nombre}</a></p></section>
${otros.length > 0 && h`<section class="tramo"><h2>Otros partidos de ${liga.nombre}</h2><ul class="partidos">${porJugarse(otros).slice(0, 6).map((x) => { const g = favorito(x); return h`<li><a class="${dep.clase}" href="${rutaPartido(x)}"><h3>${x.local.corto} vs. ${x.visitante.corto}</h3><span class="hora"><time datetime="${x.inicio}">${fechaCorta(x.inicio)}</time></span><span class="dicho">${dice(x)}</span>${g && h`<span class="cifra num">${pct(g.p)}</span>`}</a></li>`; })}</ul></section>`}` }) };
}
export { abiertos, sitio };

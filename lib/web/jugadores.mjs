// /jugadores/nba (lo que esperamos hoy de cada uno) y /jugador/<nombre>-nba-<id> (sus últimos partidos y lo que esperamos en
// el próximo). Los números son los de la app (lib/app2/jugadores.mjs). Solo la NBA: es la que la gente busca y la que trae
// minutos y todas las estadísticas; otra liga necesita, además de CON_FICHA, su propia lista.
import { DIA } from '../app2/comun.mjs';
import { ligaPorId, rutaDeporte, rutaPartido, slug } from './ligas.mjs';
import { caida, preguntas } from './partidos.mjs';
import { crudo, cuota, diaISO, fechaCorta, fechaLarga, h, hora, lista, mayus, NOMBRE, ORGANIZACION, pagina, pct, preguntasLd, sitio } from './plantilla.mjs';

export const CON_FICHA = ['nba'];
export const RUTA_JUGADORES = '/jugadores/nba';
export const rutaJugador = (j) => `/jugador/${slug(j.jugador ?? j.nombre)}-${j.liga}-${j.jid ?? j.id}`;
/** Las estadísticas de la página de la liga, en el orden en que se buscan. */
export const STATS = [['pts', 'Puntos', 'puntos'], ['reb', 'Rebotes', 'rebotes'], ['ast', 'Asistencias', 'asistencias'], ['3pm', 'Triples', 'triples']];
const POR_STAT = 25, PRINCIPALES = 12; // cuántos por tabla; y con cuántos puntos esperados entra al mapa del sitio
const coma = (x, d = 1) => Number(x).toFixed(d).replace('.', ',');
const dia = (iso, now) => (diaISO(iso) === diaISO(new Date(now).toISOString()) ? 'hoy' : diaISO(iso) === diaISO(new Date(now + DIA).toISOString()) ? 'mañana' : `el ${fechaLarga(iso)}`);
/** El lado más probable de una línea, que no siempre es el que la app muestra (ahí manda el precio). */
export const probable = (l) => { const mas = l.lado === 'mas' ? l.p : 1 - l.p, si = mas >= 0.5, p = si ? mas : 1 - mas; return { p, texto: `${si ? 'Más' : 'Menos'} de\u00a0${coma(l.linea)}`, vale: cuota(1 / p) }; };
const enDuda = (l) => /duda/.test(l.aviso ?? '');
const porJugar = (ls, now) => ls.filter((l) => Date.parse(l.inicio) > now);
/** Los que más hacen de esa estadística, uno por jugador (si juega hoy y mañana, el partido de hoy). */
const arriba = (ls, now, n = POR_STAT) => { const van = new Map(); for (const l of porJugar(ls ?? [], now).sort((a, b) => a.inicio.localeCompare(b.inicio))) if (!van.has(l.jid)) van.set(l.jid, l); return [...van.values()].sort((a, b) => b.media - a.media).slice(0, n); };
export const principales = (ls, now) => arriba(ls, now, 200).filter((l) => l.media >= PRINCIPALES);

/** por: { pts: lineas | null, reb, … } (null si no cargó). */
export function paginaJugadores({ por, now }) {
  const tablas = STATS.map(([k, titulo, que]) => [titulo, que, arriba(por[k]?.lineas, now)]), puntos = tablas[0][2], partidos = new Map(Object.values(por).flatMap((d) => d?.partidos ?? []).filter((p) => Date.parse(p.inicio) > now).map((p) => [p.partido, p]));
  const hay = tablas.some(([, , ls]) => ls.length), lider = puntos[0], nada = Object.values(por).every((d) => !d);
  const ps1 = [...(lider ? [['¿Quién puede hacer más puntos en la NBA hoy?', `${lista(puntos.slice(0, 3).map((l) => `${l.jugador} (${coma(l.media)})`))} son los que más puntos esperamos entre los partidos de hoy y mañana.`]] : []),
    ['¿Qué es la línea de un jugador?', 'Es la raya que pone la casa. Si la línea de puntos es 22,5, «más» se cobra con 23 o más y «menos» con 22 o menos. No importa si jugó bien: importa si la pasó.'],
    ['¿De dónde salen estos números?', 'De los partidos que ha jugado cada uno (los recientes pesan más), de lo que suele permitir el rival y de quién falta en su equipo. Es una estimación: un jugador puede descansar o cargarse de faltas y todo cambia.']];
  return pagina({ ruta: RUTA_JUGADORES, app: '/#jugadores', titulo: `Pronósticos de jugadores de la NBA para hoy, ${fechaCorta(new Date(now).toISOString())} | ${NOMBRE}`, aqui: 'Jugadores', migas: [['/pronosticos', 'Pronósticos'], [ligaPorId('nba').ruta, 'NBA']], ld: [preguntasLd(ps1)],
    descripcion: `Puntos, rebotes, asistencias y triples que esperamos de cada jugador de la NBA${lider ? `: ${puntos.slice(0, 3).map((l) => l.jugador).join(', ')} y más` : ' en su próximo partido'}. Con su línea y la probabilidad.`,
    cuerpo: h`<div class="entrada"><h1>Jugadores de la NBA: qué esperamos hoy</h1><p>Cuántos puntos, rebotes, asistencias y triples esperamos de cada uno en los partidos de hoy y mañana. Toca un nombre para ver sus últimos partidos.</p>${hay && h`<nav class="filtros" aria-label="Estadísticas">${tablas.filter(([, , ls]) => ls.length).map(([t, que]) => h`<a href="#${que}">${t}</a>`)}</nav>`}</div>
${nada ? caida : !hay ? h`<section class="tramo"><h2>${partidos.size ? 'Todavía no están los números de hoy' : 'No hay partidos de la NBA hoy ni mañana'}</h2><p class="texto">${partidos.size ? 'Los estamos calculando. Vuelve a abrir la página en unos minutos.' : 'Cuando haya, aquí verás lo que esperamos de cada jugador.'}</p></section>` : ''}
${tablas.filter(([, , ls]) => ls.length).map(([t, que, ls]) => h`<section class="tramo" id="${que}"><h2>${t}</h2><div class="cuadro"><table><thead><tr><th scope="col">Jugador</th><th scope="col" class="num">Esperamos</th><th scope="col" class="num">Lo más probable</th></tr></thead><tbody>${ls.map((l) => { const x = probable(l); return h`<tr><th scope="row"><a href="${rutaJugador(l)}">${l.jugador}</a><small>${l.equipo} contra ${l.rival}, ${dia(l.inicio, now)}${enDuda(l) && '. En duda'}</small></th><td class="num">${coma(l.media)}</td><td class="num"><b>${x.texto}</b><small>${pct(x.p)}</small></td></tr>`; })}</tbody></table></div></section>`)}
${hay && h`<p class="mudo texto">«Esperamos» es el promedio que le calculamos para ese partido. Estas líneas no entran en <a href="/aciertos">nuestra página de aciertos</a>, que solo cuenta partidos.</p>`}
<section class="tramo"><h2>Antes de apostar a un jugador</h2><p class="texto">Mira quién falta. Un equipo reparte 240 minutos y, si sale un titular, cambian los números de todos los demás. Lo contamos en <a href="/videos/basket-minutos">un video de 24 segundos</a>. Y ojo con las rachas: <a href="/videos/basket-racha">9 de 10 no es 90 %</a>.</p></section>
${preguntas(ps1)}
<section class="tramo"><h2>Para seguir</h2><nav class="filtros" aria-label="Relacionado"><a href="${ligaPorId('nba').ruta}">Quién gana hoy en la NBA</a><a href="${rutaDeporte('basket')}">Todo el baloncesto</a><a href="/videos/basket-linea">Qué es una línea de puntos</a></nav></section>` , css: CSS });
}
const CSS = 'td.num b { font-weight: 700; } td.num small { display: block; font-size: 14px; color: var(--muted); } tbody th a { display: inline-block; padding-block: 2px; }\n@media (max-width: 420px) { th, td { padding-inline: 5px; } td.num b { white-space: normal; } tbody th small, td.num small { font-size: 13px; } } @media (max-width: 350px) { th, td { padding-inline: 3px; font-size: 14px; } thead th { font-size: 12px; } }';

const VEN = ['pts', 'reb', 'ast', '3pm'], RES = { G: 'Ganó', P: 'Perdió', E: 'Empató' };
/** d: lo de /api/app/jugador. */
export function paginaJugador({ d, now }) {
  const col = (k) => d.columnas.indexOf(k), v = (j, k) => j[col(k)], js = d.juegos, liga = ligaPorId(d.liga), ruta = rutaJugador(d), stat = (k) => d.stats.find((s) => s.stat === k);
  const media = (k, n) => { const xs = js.slice(0, n).map((j) => v(j, k)).filter((x) => x != null); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  const px = d.proximo && Date.parse(d.proximo.inicio) > now ? d.proximo : null, cuando = px && `${dia(px.inicio, now)}${/^(hoy|mañana)$/.test(dia(px.inicio, now)) ? `, ${fechaLarga(px.inicio)},` : ''} a las ${hora(px.inicio)}`;
  const lineas = VEN.flatMap((k) => d.lineas.find((l) => l.stat === k) ?? []), espera = lineas.length > 0 && d.estado !== 'fuera', suyas = STATS.filter(([k]) => stat(k) && col(k) >= 0), diez = js.slice(0, 10);
  const pp = media('pts', 20), n20 = Math.min(20, js.length), estado = d.estado === 'fuera' ? 'Está de baja por lesión.' : d.estado === 'duda' ? 'Está en duda por lesión: confirma que juegue.' : '';
  const promedios = lista(suyas.map(([k, , que]) => `${coma(media(k, 20))} ${que}`)), linea = lineas.find((l) => l.stat === 'pts');
  const ps1 = [[`¿Cuántos puntos promedia ${d.nombre}?`, `En sus últimos ${n20} partidos, ${promedios} por partido.`],
    ...(px ? [[`¿Cuándo juega ${d.nombre}?`, `${mayus(cuando)}, hora de Colombia: ${px.casa ? `recibe a ${px.rival}` : `visita a ${px.rival}`}. ${estado}`.trim()]] : []),
    ...(espera && linea ? [[`¿Cuántos puntos puede hacer ${d.nombre} contra ${d.proximo.rival}?`, `Esperamos cerca de ${coma(linea.media)}. Con la línea en ${coma(linea.linea)}, lo más probable es «${probable(linea).texto.toLowerCase()}», con un ${pct(probable(linea).p)}. Es una estimación, no una garantía.`]] : [])];
  const paso = (k) => { const s = lineas.find((l) => l.stat === k)?.linea ?? stat(k)?.linea; return s == null ? null : { linea: s, n: diez.filter((j) => v(j, k) > s).length }; };
  const pasadas = diez.length < 5 ? [] : suyas.flatMap(([k, , que]) => { const x = paso(k); return x ? [[x, que]] : []; }).map(([x, que], i) => `de ${coma(x.linea)} ${que} en ${x.n}${i ? '' : ` de sus últimos ${diez.length} partidos`}`);
  return pagina({ ruta, css: CSS, app: `/#jugador-${d.liga}-${d.id}`, indexar: js.length >= 10, titulo: `${d.nombre}: estadísticas, últimos partidos y pronóstico | ${NOMBRE}`, aqui: d.nombre,
    migas: [['/pronosticos', 'Pronósticos'], [liga.ruta, liga.nombre], [RUTA_JUGADORES, 'Jugadores']],
    descripcion: `${d.nombre} (${d.equipoNombre}): ${promedios} en sus últimos ${n20} partidos.${px ? ` Qué esperamos contra ${px.rival} y desde qué cuota vale la pena.` : ' Partido por partido y cuántas veces pasó su línea.'}`,
    ld: [preguntasLd(ps1), { '@type': 'ProfilePage', url: sitio() + ruta, publisher: { '@id': ORGANIZACION()['@id'] }, mainEntity: { '@type': 'Person', name: d.nombre, jobTitle: 'Jugador de baloncesto', memberOf: { '@type': 'SportsTeam', name: d.equipoNombre, sport: 'Basketball' } } }],
    cuerpo: h`<div class="entrada"><h1>${d.nombre}: estadísticas y pronóstico</h1><p>${d.pos ? `${d.pos} de` : 'Juega en'} ${d.equipoNombre}${d.dorsal && `, número ${d.dorsal}`}. ${px ? h`Su próximo partido es ${cuando} contra ${px.rival}.` : 'Todavía no tiene próximo partido en el calendario.'}${estado && h` <b>${estado}</b>`}</p></div>
${espera && h`<section class="tramo"><h2>Qué esperamos contra ${d.proximo.rival}</h2><div class="cuadro"><table><thead><tr><th scope="col">Estadística</th><th scope="col" class="num">Esperamos</th><th scope="col" class="num">Lo más probable</th><th scope="col" class="num">Cuota justa</th></tr></thead><tbody>${lineas.map((l) => { const x = probable(l); return h`<tr><th scope="row">${mayus(l.statNombre)}</th><td class="num">${coma(l.media)}</td><td class="num"><b>${x.texto}</b><small>${pct(x.p)}</small></td><td class="num">${x.vale}</td></tr>`; })}</tbody></table></div><p class="mudo texto">La cuota justa es la que ni gana ni pierde a la larga. Como nos podemos equivocar, pide al menos un 5 % más. <a href="/videos/basket-linea">Qué es una línea</a>.</p></section>`}
<section class="tramo"><h2>Sus promedios</h2><div class="cuadro"><table><thead><tr><th scope="col">Por partido</th><th scope="col" class="num">Últimos 5</th><th scope="col" class="num">Últimos 10</th>${js.length >= 20 && crudo('<th scope="col" class="num">Últimos 20</th>')}</tr></thead><tbody>${suyas.map(([k, t]) => h`<tr><th scope="row">${t}</th>${[5, 10, ...(js.length >= 20 ? [20] : [])].map((n) => h`<td class="num">${coma(media(k, n))}</td>`)}</tr>`)}</tbody></table></div></section>
<section class="tramo"><h2>Sus últimos ${diez.length} partidos</h2><div class="cuadro"><table class="ultimos"><thead><tr><th scope="col">Partido</th>${[['Min.', 'Minutos'], ['Pts.', 'Puntos'], ['Reb.', 'Rebotes'], ['Ast.', 'Asistencias'], ['Trip.', 'Triples']].map(([c, t]) => h`<th scope="col" class="num"><abbr title="${t}">${c}</abbr></th>`)}</tr></thead><tbody>${diez.map((j) => h`<tr><th scope="row">${v(j, 'casa') ? 'vs.' : 'en'} ${v(j, 'rival')}<small><time datetime="${v(j, 'fecha')}">${fechaCorta(v(j, 'fecha'))}</time>${v(j, 'marcador') && `. ${RES[v(j, 'resultado')] ?? 'Quedó'} ${String(v(j, 'marcador')).replace('-', '–')}`}</small></th>${['min', ...VEN].map((k) => h`<td class="num">${v(j, k) ?? '–'}</td>`)}</tr>`)}</tbody></table></div>
<p class="texto">${pasadas.length > 0 && `Pasó ${lista(pasadas)}. `}Una racha es una pista, no una promesa: <a href="/videos/basket-racha">lo medimos</a>.</p></section>
${preguntas(ps1)}
<section class="tramo"><h2>Para seguir</h2><nav class="filtros" aria-label="Relacionado">${px && h`<a href="${rutaPartido({ clave: px.partido, local: { nombre: px.local }, visitante: { nombre: px.visitante } })}">Quién gana, ${px.casa ? `${d.equipo} o ${px.rival}` : `${px.rival} o ${d.equipo}`}</a>`}<a href="${RUTA_JUGADORES}">Más jugadores de la NBA</a><a href="${liga.ruta}">Pronósticos de la NBA</a></nav></section>` });
}

/** Los nombres de los que juegan, con enlace, para la página del partido. quien: el índice de /api/app/lineas. */
export function jugadoresDe(p, quien) {
  const equipos = [p.local, p.visitante].map((e) => [e, (quien ?? []).filter((j) => j.partido === p.clave && j.equipo === e.corto).slice(0, 8)]).filter(([, js]) => js.length);
  return equipos.length ? h`<section class="tramo"><h2>Jugadores</h2><p class="texto">Los últimos partidos de cada uno y lo que esperamos en este.</p>${equipos.map(([e, js]) => h`<h3>${e.nombre}</h3><nav class="filtros" aria-label="Jugadores de ${e.corto}">${js.map((j) => h`<a href="${rutaJugador(j)}">${j.jugador}</a>`)}</nav>`)}</section>` : '';
}

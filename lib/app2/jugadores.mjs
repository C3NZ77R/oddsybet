// Jugadores: GET /api/app/lineas (lo que puede hacer cada uno hoy y mañana) y /api/app/jugador (su ficha).
// Básquet y fútbol salen de lib/props.mjs (los juegos de cada uno en ESPN); el tenis, del modelo del partido
// (lib/markets.mjs). La Euroliga y la EuroCup no publican datos de jugadores: no aparecen aquí.
import { LEAGUES, leagueById } from '../../public/leagues.js';
import { STATS, statOf } from '../../public/stats.js';
import { propLine, propOver, MIN_GAMES, NORMAL } from '../../public/betmath.js';
import { fetchJson, getGames, getGamelog, getInjuries, getRoster, getSeasonResults, httpError, mapLimit, TTL } from '../espn.mjs';
import { getProps, playerProps, sideContexts, descansan, CONTEXT, SEGUNDA, absentMate, isBinary, juegaHoy, played, OPP, oppSnapshot } from '../props.mjs';
import { hoyDe } from '../futbol-hoy.mjs';
import { ABSENCE, ABSENCE_LAB } from '../absences.mjs';
import { marcaBanca, minutosDe } from '../alineacion.mjs';
import { loadReads, withLines } from '../betano-read.mjs';
import { getMarkets, tourElo } from '../markets.mjs';
import { getForm, getRankings, idsByName, lastMatches } from '../tennis.mjs';
import { circuitSnapshot, getCircuitForm } from '../challenger.mjs';
import { DEPORTE, DIA, HORA, SPORT, claveDe, corto, deporteDe, desde, diaBogota, equipoDe, nombreLiga, r2, r3, vale, ymd } from './comun.mjs';

const finManana = (now) => Date.parse(`${diaBogota(now + DIA)}T23:59:59-05:00`); // se muestra lo de hoy y lo de mañana
const MAX_PARTIDOS = 14, A_LA_VEZ = 2, ESPERA_MS = 8000; // cada partido son ~70 pedidos a ESPN: lo que no alcance queda para la próxima vuelta
const JUEGO_S = 90 * 60; // lo ya calculado de un partido se comparte entre vueltas; Betano se cruza siempre al servir. Poco antes de
// un partido de la NBA dura 10 minutos, hasta que salen los dos quintetos
const PESO = 140_000; // tope de la lista en bytes (el contrato pide ≤ 150 KB)
const BAJAS_OJO = 3, RECIENTE = 40 * DIA; // con tantas bajas de rotación el modelo suele fallar; una baja vieja ya está en los números
const FUERA = new Set(['Out', 'Suspension']);
// Si no caben todos los partidos, primero las ligas que más se siguen en Colombia.
const PRIMERO = ['nba', 'colombia', 'epl', 'laliga', 'ucl', 'libertadores', 'sudamericana', 'seriea', 'bundesliga', 'ligue1', 'europa', 'copacolombia', 'copadelrey', 'wnba'];
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports', CORE = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues';

// ---------- palabras ----------
export const NOMBRE = {
  basket: { pts: 'puntos', reb: 'rebotes', ast: 'asistencias', '3pm': 'triples', pra: 'puntos + rebotes + asistencias', pr: 'puntos + rebotes', pa: 'puntos + asistencias', ra: 'rebotes + asistencias',
    stl: 'robos', blk: 'tapones', sb: 'robos + tapones', to: 'pérdidas', fgm: 'canastas', ftm: 'tiros libres anotados', fta: 'tiros libres intentados' },
  futbol: { shots: 'remates', sot: 'remates al arco', goals: 'goles', assists: 'asistencias', yc: 'tarjetas', fc: 'faltas cometidas', fs: 'faltas recibidas' },
  tenis: { gana: 'sets', set: 'sets', juegos: 'juegos ganados', sets: 'sets ganados', total: 'juegos en el partido' },
};
const ORDEN = { basket: Object.keys(NOMBRE.basket), futbol: Object.keys(NOMBRE.futbol), tenis: ['gana', 'set'] };
const POS = { basket: { PG: 'Base', SG: 'Escolta', SF: 'Alero', PF: 'Ala-pívot', C: 'Pívot', G: 'Base o escolta', F: 'Alero' }, futbol: { G: 'Arquero', D: 'Defensa', M: 'Volante', F: 'Delantero' } };
const posDe = (dep, pos) => POS[dep]?.[pos] ?? null;
const SUPERFICIE = { hard: 'dura', clay: 'polvo', grass: 'pasto' };
export const ID = /^(?:ls)?\d{1,12}$/;
const conJugadores = (dep) => LEAGUES.filter((l) => DEPORTE[l.sport] === dep && !l.src).map((l) => l.id);
const NO_HAY = 'No encontramos a ese jugador';
export { minutosDe }; // vive en lib/alineacion.mjs: los props del partido la usan igual

// ---------- fuentes (las pruebas las cambian) ----------
export const FUENTES = {
  juegos: getGames, calendario: (liga, id) => getSeasonResults(liga, { teamIds: [id] }), props: getProps, plantilla: getRoster, lesiones: getInjuries,
  log: (liga, id, quien = null) => getGamelog(liga, id, null, quien ? { athlete: quien } : {}),
  equipo: async (liga, id) => { const l = leagueById(liga); return (await fetchJson(`${ESPN}/${l.sport}/${l.espn}/teams/${id}`, TTL.slow))?.team ?? null; },
  equipos: async (liga) => { const l = leagueById(liga), b = await fetchJson(`${ESPN}/${l.sport}/${l.espn}/teams?limit=200`, TTL.sched); return new Map((b?.sports?.[0]?.leagues?.[0]?.teams ?? []).map(({ team: t }) => [String(t.id), t.displayName])); },
  // Una fila de la alineación (1 KB): titular, a qué minuto entró y a qué minuto salió. El game log de fútbol no trae minutos.
  alineacion: (liga, juego, equipo, id) => fetchJson(`${CORE}/${leagueById(liga).espn}/events/${juego}/competitions/${juego}/competitors/${equipo}/roster/${id}`, TTL.sched),
  hoy: (liga, g) => hoyDe(liga, g), // goles esperados, faltas del rival, suspendidos y alineación
  libro: (db, now) => (db ? loadReads(db, { now }) : null),
  mercados: (liga, dia, book) => getMarkets(liga, { date: dia, book }),
  ranking: getRankings, elo: tourElo, forma: getForm, circuito: getCircuitForm, nombres: (c) => circuitSnapshot(c).names,
};

// ---------- agenda ----------
const porJugar = (g, now) => g.status?.state === 'pre' && Date.parse(g.start) > now && Date.parse(g.start) <= finManana(now);
async function agenda(f, ligas, now) {
  const dias = [now, now + DIA].map(ymd), vistos = new Set(); let fallas = 0;
  const lista = (await mapLimit(ligas.flatMap((l) => dias.map((d) => [l, d])), 6, ([l, d]) => f.juegos(l, d).then((gs) => gs.map((g) => ({ ...g, liga: l }))).catch(() => { fallas++; return []; }))).flat()
    .filter((g) => porJugar(g, now) && g.home?.id && g.away?.id && !vistos.has(claveDe(g.liga, g.id)) && vistos.add(claveDe(g.liga, g.id)));
  const puesto = (l) => { const i = PRIMERO.indexOf(l); return i < 0 ? 99 : i; };
  return { fallas, juegos: lista.sort((a, b) => diaBogota(Date.parse(a.start)).localeCompare(diaBogota(Date.parse(b.start))) || puesto(a.liga) - puesto(b.liga) || a.start.localeCompare(b.start)) };
}

// ---------- bajas ----------
// Cuántos de los que más minutos juegan no van a estar, por equipo: { [equipo]: n }. Solo ligas con reporte de lesiones.
export async function bajasDe(f, liga, equipos, lesiones, now) {
  const cfg = ABSENCE[liga] ?? ABSENCE_LAB[liga]; if (!cfg) return {};
  const fuera = lesiones.filter((i) => FUERA.has(i.status) && i.athlete?.id && equipos.includes(String(i.teamId)));
  const cuenta = await mapLimit(fuera, 4, async (i) => {
    const suyos = ((await f.log(liga, i.athlete.id, i.athlete).catch(() => null))?.games ?? []).filter((g) => g.minutes > 0);
    return suyos.length > 0 && now - Date.parse(suyos[0].date) < RECIENTE && absentMate(suyos, [], cfg) != null;
  });
  return fuera.reduce((o, i, k) => (cuenta[k] ? { ...o, [i.teamId]: (o[i.teamId] ?? 0) + 1 } : o), {});
}
const ojoBajas = (equipo, n) => `${equipo} tiene ${n} bajas entre los que más minutos juegan. Con tantas, nuestro número suele fallar.`;
const OJO_DUDA = 'Está en duda por lesión: confirma que juegue.';
const ojoDescansa = ([no, de]) => `Su equipo jugó anoche. En noches seguidas suele descansar: faltó a ${no} de las últimas ${de}.`;
const POCOS_JUEGOS = 8, ojoPocos = (n) => `Lleva ${n} partidos: con tan pocos, nuestro número es menos firme.`;

// ---------- lo calculado de un partido, compacto ----------
// { quien: { [jid]: [nombre, dorsal, pos, 1 si es del local] }, props: [[jid, stat, forma, línea, p del Más, media, varianza, n]], bajas: { [equipo]: n }, duda: [jid],
// descansa: { [jid]: [faltó, segundas noches] } }
const compactas = (data) => data.filter((p) => p.side === 'Over').map((p) => [String(p.athleteId), p.stat, p.kind, p.line, p.p, p.mean, p.variance, p.n]);
async function calcula(f, g, { db, now }) {
  const k = `app2:props-juego:${g.liga}-${g.id}`, ya = db ? await db.cacheGet(k).catch(() => null) : null;
  if (ya) return ya;
  const { data, conQuinteto = [], descansa = {} } = await f.props(g.liga, g.id), falta = Date.parse(g.start) - now, equipos = [String(g.home.id), String(g.away.id)];
  const [plantillas, lesiones] = await Promise.all([Promise.all(equipos.map((t) => f.plantilla(g.liga, t).catch(() => []))), f.lesiones(g.liga).catch(() => [])]);
  const con = new Set(data.map((p) => String(p.athleteId)));
  const c = {
    quien: Object.fromEntries(plantillas.flatMap((pl, i) => pl.filter((a) => con.has(String(a.id))).map((a) => [String(a.id), [a.name, a.jersey, a.pos, i ? 0 : 1]]))),
    props: compactas(data), descansa, bajas: await bajasDe(f, g.liga, equipos, lesiones, now),
    duda: lesiones.filter((i) => !FUERA.has(i.status) && con.has(String(i.athlete?.id))).map((i) => String(i.athlete.id)),
  };
  if (db && data.length) await db.cacheSet(k, c, g.liga === 'nba' && falta < 1.5 * HORA && !conQuinteto.includes(String(g.id)) ? 10 * 60 : falta < 3 * HORA ? JUEGO_S / 3 : JUEGO_S).catch(() => {});
  return c;
}

// ---------- la línea ----------
// Cuánto nos separamos de la casa: hasta 5 puntos, hasta 10, o más (ahí casi siempre el equivocado es nuestro número).
export const semaforoDe = (brecha) => (Math.abs(brecha) <= 0.05 ? 'cerca' : Math.abs(brecha) <= 0.1 ? 'distinto' : 'desconfia');
// Cuánto pesa nuestro número contra el de la casa, en logit. Creerle entero ponía 136 de 137 líneas «a favor» (27 dic 2026)
// y arriba las que más se apartaban; en tenis ese mismo desacuerdo perdía (lib/app2/cartelera.mjs). 0.3 es un punto de
// partida prudente, sin medir: prop_log todavía no guarda la cuota (supabase/migrations/20261228000200_proplog_v.sql).
export const PESO_NUESTRO = 0.3;
const logit = (p) => Math.log(p / (1 - p));
export const acerca = (p, m, peso = PESO_NUESTRO) => (peso >= 1 || !(p > 0 && p < 1) ? p : 1 / (1 + Math.exp(-(peso * logit(p) + (1 - peso) * logit(m)))));
// pMas: nuestra p del lado Más; mas y menos: lo que paga Betano por cada lado. Sin las dos cuotas no se puede quitar la
// ganancia de la casa, así que no hay comparación ni veredicto: queda como si no la ofreciera. El semáforo mira nuestro
// número solo; lo demás, el ya acercado. Un precio que llega a «desde» no es un regalo mientras no haya otra casa contra
// qué compararlo: también es de no creer.
export function lados(pMas, mas, menos, peso = PESO_NUESTRO) {
  if (!(mas > 1 && menos > 1)) return { lado: 'mas', p: r3(pMas), vale: vale(pMas), desde: desde(pMas), casas: { betano: null } };
  const m = 1 / mas / (1 / mas + 1 / menos), q = acerca(pMas, m, peso), si = q * mas >= (1 - q) * menos, p = si ? q : 1 - q, pMercado = si ? m : 1 - m, precio = si ? mas : menos;
  return { lado: si ? 'mas' : 'menos', p: r3(p), vale: vale(p), desde: desde(p), casas: { betano: precio }, betanoMas: mas, betanoMenos: menos, pMercado: r3(pMercado), brecha: r3(p - pMercado), semaforo: precio >= desde(p) ? 'desconfia' : semaforoDe(pMas - m) };
}
// La media con la que esa línea da pMas: al mover la línea en la ficha, el número sale de la misma cuenta que el de la lista.
export function mediaPara(kind, media, varianza, linea, pMas) {
  if (kind === 'binary') return pMas;
  let a = 0, b = Math.max(2 * media, 2 * linea + 1);
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (propOver(kind, m, varianza, linea) < pMas) a = m; else b = m; }
  return (a + b) / 2;
}
export function lineasDe(g, c, libro, now) {
  const dep = deporteDe(g.liga), L = equipoDe(g.home, g.liga), V = equipoDe(g.away, g.liga);
  return c.props.flatMap(([jid, stat, kind, line, p, mean, variance, n]) => {
    const nombre = NOMBRE[dep][stat], q = c.quien[jid]; if (!nombre || !q) return [];
    const base = { gameId: g.id, start: g.start, player: q[0], athleteId: jid, market: stat, stat, kind, line, mean, variance, side: 'Over', p };
    const [mas, menos] = withLines([base, { ...base, side: 'Under', p: 1 - p }], libro, now), [yo, otro] = q[3] ? [L, V] : [V, L];
    const l = lados(mas.p, mas.betano, menos.betano), cuenta = l.casas.betano ? mediaPara(kind, mean, variance, mas.line, l.lado === 'mas' ? l.p : 1 - l.p) : mean;
    const bajas = c.bajas[yo.id] ?? 0, aviso = [bajas >= BAJAS_OJO && ojoBajas(yo.corto, bajas), c.duda.includes(jid) && OJO_DUDA, c.descansa?.[jid] && ojoDescansa(c.descansa[jid]), g.liga === 'nba' && n < POCOS_JUEGOS && ojoPocos(n)].filter(Boolean).join(' ');
    return [{ id: `${g.liga}-${jid}-${stat}`, liga: g.liga, ligaNombre: nombreLiga(g.liga), deporte: dep, jugador: q[0], jid, dorsal: q[1], pos: posDe(dep, q[2]), equipo: yo.corto, color: yo.color, rival: otro.corto,
      partido: claveDe(g.liga, g.id), inicio: g.start, local: L.nombre, visitante: V.nombre, stat, statNombre: nombre, linea: mas.line, ...l, media: r2(cuenta), n, ...(aviso && { aviso }) }];
  });
}

// ---------- tenis ----------
// Dos por tenista, del modelo del partido. Ganar el partido es ganar más de 1,5 sets (2,5 a cinco): ahí sí hay cuota de Betano.
export function lineasTenis(liga, d) {
  const g = d.game, de = (k) => d.markets.filter((m) => m.key === k), ml = de('ml')[0], set = de('win_set'), exacto = de('sets')[0]; if (!ml) return [];
  const [A, B] = [g.home, g.away].map((t) => ({ ...equipoDe({ id: t.id, name: t.name }, liga), ranking: Number(String(t.record ?? '').slice(1)) || null }));
  const base = { liga, ligaNombre: nombreLiga(liga), deporte: 'tenis', dorsal: null, pos: null, partido: claveDe(liga, g.id), inicio: g.start, local: A.nombre, visitante: B.nombre, statNombre: 'sets' };
  return [[A, B], [B, A]].flatMap(([yo, otro], i) => {
    const gana = ml.selections[i], rival = ml.selections[1 - i], uno = set[i]?.selections[0];
    const media = exacto ? r2(exacto.selections.reduce((s, x) => s + x.p * (Number(x.name.split('-')[i]) || 0), 0)) : null;
    const quien = { ...base, jugador: yo.nombre, jid: String(yo.id), equipo: yo.corto, color: yo.color, ranking: yo.ranking, rival: otro.corto, media, n: null, ...(d.x?.few && { aviso: 'Uno de los dos tiene pocos partidos en nuestra base: tómalo con calma.' }) };
    const l = lados(gana.p, gana.betano, rival.betano, 1), solo = l.lado === 'mas' ? l : { ...l, lado: 'mas', p: r3(gana.p), vale: vale(gana.p), desde: desde(gana.p), casas: { betano: gana.betano }, pMercado: r3(1 - l.pMercado), brecha: r3(-l.brecha) }; // «que pierda» es la línea del otro
    return [{ ...quien, id: `${liga}-${yo.id}-gana`, stat: 'gana', linea: g.bestOf === 5 ? 2.5 : 1.5, ...solo, seleccion: gana.name },
      ...(uno ? [{ ...quien, id: `${liga}-${yo.id}-set`, stat: 'set', linea: 0.5, ...lados(uno.p) }] : [])];
  });
}
async function tenisPorJugar(f, ligas, now, libro) {
  const dias = [now, now + DIA].map(ymd), vistos = new Set(); let fallas = 0;
  const data = (await mapLimit(ligas.flatMap((l) => dias.map((d) => [l, d])), 3, ([l, d]) => f.mercados(l, d, libro).then((r) => r.data.map((x) => ({ ...x, liga: l }))).catch(() => { fallas++; return []; }))).flat()
    .filter((x) => porJugar(x.game, now) && x.game.home?.name && x.game.away?.name && !vistos.has(claveDe(x.liga, x.gameId)) && vistos.add(claveDe(x.liga, x.gameId)));
  return { fallas, data };
}

// ---------- orden y tamaño ----------
// Primero lo que tiene precio y nos creemos (lo que mejor paga para lo que vale); después lo que no tiene precio, por lo que
// más se mira de cada deporte y por los que más hacen; al final, donde estamos muy lejos de la casa.
const piso = (l) => (l.semaforo === 'desconfia' ? 3 : !l.casas.betano ? 2 : l.aviso ? 1 : 0);
const puestoStat = (l) => ORDEN[l.deporte].indexOf(l.stat);
export const mejores = (a, b) => piso(a) - piso(b) || (piso(a) < 2 ? b.p * b.casas.betano - a.p * a.casas.betano : piso(a) === 3 ? Math.abs(a.brecha) - Math.abs(b.brecha)
  : puestoStat(a) - puestoStat(b) || (a.deporte === 'tenis' ? b.p - a.p : b.media - a.media)) || a.id.localeCompare(b.id);
/** Lo mejor primero sin pasarse del peso: la mejor línea de cada jugador, las que tienen precio y luego las demás por vueltas. */
export function repartir(lineas, tope = PESO) {
  const orden = [...lineas].sort(mejores), vuelta = new Map(), van = new Map();
  for (const l of orden) { const k = `${l.liga}-${l.jid}`, n = van.get(k) ?? 0; van.set(k, n + 1); vuelta.set(l, n); }
  const turno = (l) => (vuelta.get(l) && !(piso(l) < 2) ? 1 + vuelta.get(l) : vuelta.get(l) && 1);
  let peso = 0; const caben = new Set();
  for (const l of [...orden].sort((a, b) => turno(a) - turno(b))) { peso += Buffer.byteLength(JSON.stringify(l)) + 1; if (peso > tope) break; caben.add(l); }
  return orden.filter((l) => caben.has(l));
}

/** Uno por jugador y partido, para buscar por nombre: las líneas van recortadas y ahí no están todos. */
export const quienes = (ls) => [...new Map(ls.map((l) => [`${l.partido}|${l.jid}`, { liga: l.liga, jid: l.jid, jugador: l.jugador, equipo: l.equipo, rival: l.rival, color: l.color, dorsal: l.dorsal, partido: l.partido, inicio: l.inicio, ...(l.ranking && { ranking: l.ranking }) }])).values()];

// ---------- /api/app/lineas ----------
export async function lineas({ q, db = null, now, plazo = ESPERA_MS }, f = FUENTES) {
  const pedida = q('liga', /^[a-z0-9]{2,14}$/), dicho = q('deporte', /^(futbol|basket|tenis)$/), stat = q('stat', /^[a-z0-9]{2,8}$/), partido = q('partido', /^[a-z0-9]{2,14}-(?:ls)?\d{1,12}$/), jid = q('jugador', ID), indice = q('indice', /^1$/);
  if (pedida && !leagueById(pedida)) throw httpError(400, 'Parámetro inválido: liga');
  // Con un partido no hay que armar los tres deportes para saber cuál es.
  let deporte = pedida ? deporteDe(pedida) : dicho ?? (partido && deporteDe(partido.split('-')[0])) ?? null, fallas = 0;
  if (dicho && dicho !== deporte) throw httpError(400, 'Esa liga es de otro deporte');
  const ligasDe = (d) => (pedida ? conJugadores(d).filter((l) => l === pedida) : conJugadores(d));
  const agendas = {}, libro = await f.libro(db, now);
  if (libro?.failed) fallas++;
  const mira = async (d) => (agendas[d] ??= d === 'tenis' ? await tenisPorJugar(f, ligasDe(d), now, libro).then((r) => ({ ...r, juegos: r.data.map((x) => ({ ...x.game, liga: x.liga })) })) : await agenda(f, ligasDe(d), now));
  if (!deporte) { // sin pedir nada: el que tenga partidos hoy; si ninguno, el que juegue antes
    const hoy = diaBogota(now), todos = Object.keys(SPORT).filter((d) => d !== 'mesa'); await Promise.all(todos.map(mira));
    const primero = (d) => agendas[d].juegos.map((g) => g.start).sort()[0];
    deporte = todos.find((d) => agendas[d].juegos.some((g) => diaBogota(Date.parse(g.start)) === hoy)) ?? todos.filter(primero).sort((a, b) => primero(a).localeCompare(primero(b)))[0] ?? 'futbol';
  }
  const a = await mira(deporte), t0 = Date.now(), todas = [], bajas = []; let listos = 0;
  if (deporte === 'tenis') { todas.push(...a.data.flatMap((x) => lineasTenis(x.liga, x))); listos = a.juegos.length; } else {
    // Con liga y partido se calcula solo ese (con deporte y partido, la pantalla filtra y necesita la cuenta de todos); si alguien espera (plazo corto) sale lo que alcance y el resto sigue por detrás.
    const hay = !partido || a.juegos.some((g) => claveDe(g.liga, g.id) === partido); // un partido que no está (o ya empezó) no hace calcular los demás
    const van = !hay ? [] : partido && pedida ? a.juegos.filter((g) => claveDe(g.liga, g.id) === partido) : a.juegos.slice(0, MAX_PARTIDOS);
    const hechos = await mapLimit(van, A_LA_VEZ, async (g) => (Date.now() - t0 > plazo ? undefined : calcula(f, g, { db, now }).catch((e) => { console.error('lineas:', g.liga, g.id, e.message); return null; })));
    for (const [i, g] of van.entries()) {
      const c = hechos[i]; if (c === undefined) continue;
      if (!c) { fallas++; continue; }
      listos++; todas.push(...lineasDe(g, c, libro, now));
      for (const t of [g.home, g.away]) if (c.bajas[t.id] >= BAJAS_OJO) bajas.push({ equipo: corto(t.name, g.liga), partido: claveDe(g.liga, g.id), n: c.bajas[t.id] });
    }
    if (hechos.includes(undefined)) fallas++; // se acabó el tiempo: la próxima vuelta sigue
  }
  const pide = todas.filter((l) => (!stat || l.stat === stat) && (!partido || l.partido === partido) && (!jid || l.jid === jid)), ids = [...new Set(a.juegos.map((g) => g.liga))];
  const leidas = (libro?.games ?? []).filter((x) => todas.some((l) => l.casas.betano && Math.abs(Date.parse(l.inicio) - x.t) < 3 * HORA)).map((x) => x.at).filter(Number.isFinite);
  return {
    deporte, ligas: ids.map((liga) => ({ liga, ligaNombre: nombreLiga(liga), deporte, n: todas.filter((l) => l.liga === liga).length, partidos: a.juegos.filter((g) => g.liga === liga).length })),
    partidos: a.juegos.map((g) => ({ partido: claveDe(g.liga, g.id), liga: g.liga, inicio: g.start, local: corto(g.home.name, g.liga), visitante: corto(g.away.name, g.liga), n: todas.filter((l) => l.partido === claveDe(g.liga, g.id)).length })),
    stats: ORDEN[deporte].map((s) => ({ stat: s, nombre: NOMBRE[deporte][s], n: todas.filter((l) => l.stat === s).length })).filter((s) => s.n),
    lineas: indice ? [] : repartir(pide), ...(indice && { quien: quienes(pide) }), total: pide.length, bajas, leida: leidas.length ? new Date(Math.max(...leidas)).toISOString() : null,
    ...(deporte === 'tenis' && !todas.length && { gente: await losDeArriba(f, pedida) }),
    ...(!pide.length && (partido || jid) && { vacio: true }), // no se guarda: con números al azar llenarían la caché
    ...((fallas + (a.fallas ?? 0)) && { parcial: true }),
  };
}
// Sin partidos de tenis, los primeros del ranking para abrir su ficha.
async function losDeArriba(f, pedida) {
  const de = async (tour) => (await f.ranking(tour).catch(() => [])).slice(0, 12).map((r) => { const e = equipoDe({ id: r.player.id, name: r.player.name, rank: r.rank }, tour); return { liga: tour, ligaNombre: nombreLiga(tour), jid: e.id, jugador: e.nombre, abbr: e.abbr, color: e.color, ranking: r.rank, puntos: r.points }; });
  return (await Promise.all((pedida ? [/^wta/.test(pedida) ? 'wta' : 'atp'] : ['atp', 'wta']).map(de))).flat();
}

// ---------- /api/app/jugador: fútbol y básquet ----------
const JUEGOS = 40;
const GEP = { W: 'G', L: 'P', T: 'E' };

async function fichaEquipo(f, liga, id, { db, now }) {
  const lg = leagueById(liga), dep = deporteDe(liga);
  let log = await f.log(liga, id).catch((e) => { throw e.status === 404 || / 400$/.test(e.message) ? httpError(404, NO_HAY) : e; }), a = log.athlete;
  if (!a?.name) throw httpError(404, NO_HAY);
  let parcial = false; const cae = (vacio) => () => { parcial = true; return vacio; };
  const [t, reporte, nombres, libro] = await Promise.all([a.teamId ? f.equipo(liga, a.teamId).catch(cae(null)) : null, f.lesiones(liga).catch(cae(null)), f.equipos(liga).catch(() => new Map()), f.libro(db, now)]);
  if (libro?.failed) parcial = true;
  const lesiones = reporte ?? [];
  // Los partidos en la banca no cuentan: la misma cuenta que hacen los props del partido (getProps).
  if (dep === 'futbol' && a.teamId) [log] = await marcaBanca([log], async (ev, eq) => new Map([[String(id), await f.alineacion(liga, ev, eq, id)]]), { equipos: [String(a.teamId)] });
  const equipo = equipoDe({ id: a.teamId, name: t?.displayName ?? nombres.get(a.teamId) ?? a.teamAbbr ?? '', abbr: t?.abbreviation ?? a.teamAbbr, color: t?.color }, liga);
  const lesion = lesiones.find((i) => String(i.athlete?.id) === id), fuera = FUERA.has(lesion?.status);
  // Su próximo partido, tal como lo da ESPN en la ficha del equipo (puede ser dentro de semanas).
  const ev = t?.nextEvent?.[0], lado = (x) => { const c = ev?.competitions?.[0]?.competitors?.find((k) => k.homeAway === x)?.team; return c && { id: String(c.id), name: c.displayName, abbr: c.abbreviation, color: String(c.id) === a.teamId ? t.color : c.color }; };
  const g = ev && lado('home') && lado('away') && Date.parse(ev.date) > now ? { liga, id: String(ev.id), start: new Date(ev.date).toISOString(), status: { state: 'pre' }, home: lado('home'), away: lado('away') } : null;
  const casa = g && g.home.id === a.teamId, rival = g && equipoDe(casa ? g.away : g.home, liga);

  let suyas = [], calc = [], aviso = null, descansa = {};
  const bajas = g && porJugar(g, now) ? await bajasDe(f, liga, [String(a.teamId)], lesiones, now).catch(() => ({})) : {};
  if (g) {
    const cfg = OPP[liga], snap = cfg && oppSnapshot(liga); // el mismo cálculo de getProps, solo para él
    const de = dep === 'futbol' ? (await f.hoy(liga, g).catch(() => null))?.[a.teamId] : null;
    const [context] = await sideContexts(lg, [[g, { id: a.teamId }, { id: rival.id }]], reporte?.filter((i) => String(i.athlete?.id) !== id) ?? null, CONTEXT[liga], f.log, now).catch(() => null) ?? [];
    calc = !juegaHoy(log, de, liga) ? [] : compactas(playerProps(log, lg.sport, { hoy: de && { goles: de.goles, faltas: de.faltas, titular: de.alineacion?.get(id) ?? null }, league: liga, gameId: g.id, start: g.start, team: equipo.abbr, opp: rival.abbr, oppId: rival.id, oppStats: snap ? { cfg, totals: snap[rival.id] } : undefined, context, contextCfg: CONTEXT[liga] }));
    if (SEGUNDA[liga] && f.calendario) descansa = descansan([log], await f.calendario(liga, a.teamId).catch(() => []), a.teamId, g.start, SEGUNDA[liga]);
    if (porJugar(g, now) && !fuera) suyas = lineasDe(g, { quien: { [id]: [a.name, a.jersey, a.pos, casa ? 1 : 0] }, props: calc, bajas, descansa, duda: lesion ? [id] : [] }, libro, now).sort(mejores);
    aviso = suyas[0]?.aviso ?? null;
  }
  const jugados = log.games.filter(played), defs = STATS[lg.sport].filter((d) => NOMBRE[dep][d.key]).sort((x, y) => ORDEN[dep].indexOf(x.key) - ORDEN[dep].indexOf(y.key));
  const stats = defs.flatMap((d) => {
    const vs = jugados.map((x) => statOf(lg.sport, d.key, x.stats)).filter((v) => v != null); if (!vs.some((v) => v > 0)) return [];
    const c = calc.find((x) => x[1] === d.key), forma = isBinary(lg.sport, d) ? 'binary' : NORMAL.has(d.key) ? 'normal' : 'count', r = d.market && vs.length >= MIN_GAMES && !c && forma !== 'binary' ? propLine(vs, forma, lg.sport, d.key) : null;
    // Sin media (pocos juegos, o algo que no estimamos, como las faltas) la pantalla solo cuenta juegos: no hay probabilidad.
    return [{ stat: d.key, nombre: NOMBRE[dep][d.key], forma, linea: c?.[3] ?? r?.line ?? medio(vs), media: suyas.find((l) => l.stat === d.key)?.media ?? r2(c?.[5] ?? r?.mean), varianza: r2(c?.[6] ?? r?.variance), promedio: r2(vs.slice(0, 20).reduce((s, v) => s + v, 0) / Math.min(20, vs.length)) }];
  });
  const ultimos = jugados.slice(0, JUEGOS);
  return {
    liga, ligaNombre: nombreLiga(liga), deporte: dep, id, nombre: a.name, dorsal: a.jersey, pos: posDe(dep, a.pos), equipo: equipo.corto, equipoNombre: equipo.nombre, abbr: equipo.abbr, color: equipo.color,
    estado: fuera ? 'fuera' : lesion ? 'duda' : null, aviso, bajas: bajas[a.teamId] ?? 0,
    proximo: g && { partido: claveDe(liga, g.id), inicio: g.start, local: g.home.name, visitante: g.away.name, rival: rival.corto, casa },
    columnas: ['fecha', 'abbr', 'rival', 'casa', 'temporada', 'marcador', 'resultado', 'min', ...stats.map((s) => s.stat)],
    juegos: ultimos.map((x) => [x.date, x.opp.abbr, corto(nombres.get(x.opp.id) ?? x.opp.abbr, liga), x.home ? 1 : 0, x.season, x.teamScore == null ? null : `${x.teamScore}-${x.oppScore}`, GEP[x.result] ?? null, x.minutes ?? null, ...stats.map((s) => statOf(lg.sport, s.stat, x.stats))]),
    stats, lineas: suyas, ...(parcial && { parcial }),
  };
}
// La media línea que parte sus juegos en dos: donde arranca el control cuando no estimamos esa estadística.
const medio = (vs) => { const o = [...vs].slice(0, 20).sort((x, y) => x - y); return Math.max(0.5, Math.floor(o[Math.floor((o.length - 1) / 2)]) + 0.5); };

// ---------- /api/app/jugador: tenis ----------
// «6-4 3-6 7-6(5)», con lo suyo primero → { juegos, sets, total, a: al mejor de 3 o de 5 }; null si no se jugó completo.
export function delMarcador(s) {
  if (!s || /ret|w\/o|\[/i.test(s)) return null;
  const sets = [...s.matchAll(/(\d+)-(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]); if (!sets.length) return null;
  const mios = sets.filter((x) => x[0] > x[1]).length;
  return { juegos: sets.reduce((n, x) => n + x[0], 0), sets: mios, a: Math.max(mios, sets.length - mios) > 2 ? 5 : 3, total: sets.reduce((n, x) => n + x[0] + x[1], 0) };
}
async function fichaTenis(f, liga, id, { db, now }) {
  const mujer = /^wta/.test(liga), tour = mujer ? 'wta' : 'atp', circuito = mujer ? 'women' : 'men', ls = id.startsWith('ls');
  if (ls !== !leagueById(liga).espn) throw httpError(400, 'Parámetro inválido: id'); // el circuito grande viene de ESPN; el Challenger y el WTA 125, de LiveScore
  let parcial = false; const cae = (vacio) => () => { parcial = true; return vacio; }, nada = { singles: [], doubles: [] };
  const [ranking, elos, espn, live, libro] = await Promise.all([f.ranking(tour).catch(cae([])), f.elo(tour).catch(cae(null)), f.forma(tour).catch(() => f.forma(tour, { offline: true })).catch(cae(nada)), f.circuito(circuito).catch(() => f.circuito(circuito, { offline: true })).catch(cae(nada)), f.libro(db, now)]);
  const dueno = (m) => [m.a, m.b].find((p) => p.id === id);
  const fila = ls ? null : ranking.find((r) => r.player.id === id), nombre = fila?.player.name ?? (ls ? f.nombres(circuito)[id] : null) ?? dueno((ls ? live : espn).singles.findLast((m) => dueno(m)?.name) ?? { a: {}, b: {} })?.name;
  if (!nombre) throw httpError(404, NO_HAY);
  const enEspn = ls ? idsByName([...ranking.map((r) => r.player), ...espn.singles.flatMap((m) => [m.a, m.b])])(nombre) ?? null : id; // el mismo tenista en la otra fuente
  const orden = [{ ...espn, by: ls ? 'name' : 'id' }, { ...live, by: ls ? 'id' : 'name' }];
  const partidos = lastMatches({ id, name: nombre }, ls ? orden.reverse() : orden, { before: now, n: 400 }).filter((m) => !m.doubles && now - Date.parse(m.date) < 730 * DIA);
  const puesto = fila ?? ranking.find((r) => r.player.id === enEspn) ?? null, elo = elos?.ratings.get(enEspn) ?? elos?.ratings.get(id) ?? null;
  // En qué cancha juega mejor: su puesto por nuestro puntaje entre los 150 del ranking, y cómo le ha ido en dos años.
  const pares = ranking.map((r) => elos?.ratings.get(r.player.id)).filter(Boolean), superficies = Object.entries(SUPERFICIE).map(([k, superficie]) => {
    const suyos = partidos.filter((m) => m.surface === k && !/w\/o/i.test(m.score));
    return { superficie, jugados: suyos.length, ganados: suyos.filter((m) => m.won).length, elo: elo && Math.round(elo[k]), puesto: elo && puesto ? pares.filter((x) => x[k] > elo[k]).length + 1 : null };
  });
  const data = (await tenisPorJugar(f, [liga], now, libro).catch(cae({ data: [] }))).data.find((x) => [x.game.home.id, x.game.away.id].includes(id));
  const suyas = data ? lineasTenis(liga, data).filter((l) => l.jid === id) : [], e = equipoDe({ id, name: nombre, rank: puesto?.rank }, liga), anio = diaBogota(now).slice(0, 4), de = partidos.filter((m) => m.date.startsWith(anio));
  const con = partidos.map((m) => [m, delMarcador(m.score)]).filter(([, x]) => x).slice(0, 60), a = data?.game.bestOf ?? 3, vs = (k) => con.filter(([, x]) => x.a === a).map(([, x]) => x[k]);
  return {
    liga, ligaNombre: nombreLiga(liga), deporte: 'tenis', id, nombre, corto: e.corto, abbr: e.abbr, color: e.color, ranking: puesto?.rank ?? null, puntos: puesto?.points ?? null, elo: elo && Math.round(elo.all),
    anio: { ganados: de.filter((m) => m.won).length, jugados: de.length }, superficies,
    proximo: data ? { partido: suyas[0]?.partido ?? claveDe(liga, data.gameId), inicio: data.game.start, local: data.game.home.name, visitante: data.game.away.name, rival: suyas[0]?.rival ?? null, torneo: data.game.tournament ?? null, superficie: SUPERFICIE[data.game.surface] ?? null, a } : null,
    columnas: ['fecha', 'rival', 'gano', 'marcador', 'torneo', 'superficie', 'a', 'juegos', 'sets', 'total'],
    juegos: con.map(([m, x]) => [m.date, m.opp, m.won ? 1 : 0, m.score, m.tour, SUPERFICIE[m.surface] ?? null, x.a, x.juegos, x.sets, x.total]),
    stats: vs('juegos').length ? ['juegos', 'total', 'sets'].map((k) => ({ stat: k, nombre: NOMBRE.tenis[k], linea: medio(vs(k)), media: null, varianza: null })) : [],
    ultimos: partidos.slice(0, 10).map((m) => ({ fecha: m.date, rival: m.opp, gano: m.won, marcador: m.score, torneo: m.tour, superficie: SUPERFICIE[m.surface] ?? null })), lineas: suyas, ...(parcial && { parcial }),
  };
}

export async function jugador({ q, db = null, now }, f = FUENTES) {
  const liga = q('liga', /^[a-z0-9]{2,14}$/, true), id = q('id', ID, true), lg = leagueById(liga);
  if (!lg) throw httpError(400, 'Parámetro inválido: liga');
  if (lg.src) throw httpError(404, `De la ${lg.title} no tenemos datos de jugadores`);
  if (lg.sport !== 'tennis' && id.startsWith('ls')) throw httpError(400, 'Parámetro inválido: id');
  return (lg.sport === 'tennis' ? fichaTenis : fichaEquipo)(f, liga, id, { db, now });
}

export const rutas = {
  lineas: { params: ['deporte', 'indice', 'jugador', 'liga', 'partido', 'stat'], cdn: 300, l2: 900, tibio: ['', '?deporte=futbol', '?deporte=basket', '?deporte=tenis', '?deporte=futbol&indice=1', '?deporte=basket&indice=1', '?deporte=tenis&indice=1'], armar: (x) => lineas(x) },
  jugador: { params: ['liga', 'id'], cdn: 300, l2: 900, armar: (x) => jugador(x) },
};

// Rachas (/api/app/rachas): las de los partidos por jugar y, al lado, la verdad medida de cuántas siguen
// (data/rachas-estudio.json, que genera scripts/rachas-estudio.mjs con estas mismas reglas de conteo).
import { readFileSync } from 'node:fs';
import { LEAGUES, leagueById } from '../../public/leagues.js';
import { statOf } from '../../public/stats.js';
import { fetchJson, getGames, getGamelog, getSeasonResults, mapLimit, TTL } from '../espn.mjs';
import { getMarkets } from '../markets.mjs';
import { loadReads } from '../betano-read.mjs';
import { currentModel } from '../learn.mjs';
import { formRow, getForm, getRankings, lastMatches } from '../tennis.mjs';
import { getCircuitForm } from '../challenger.mjs';
import { calculoDe, dentro } from './cartelera.mjs';
import { DEPORTE, DIA, claveDe, corto, deporteDe, desde, equipoDe, nombreLiga, r3, vale, ymd, esEstrella } from './comun.mjs';
import { lineasDe } from './jugadores.mjs';
import { torneosDe } from './tenis.mjs';

// ---------- qué es una racha ----------
export const N = 10; // la racha se cuenta sobre los últimos 10
export const VENTANA = 365 * DIA; // y esos 10 caben en un año: un equipo que vuelve de otra división no arrastra lo viejo
export const DESDE = 7, SOBRE = 0.2; // se muestra desde 7 de 10 y si le saca 20 puntos a lo que pasa siempre

// 0.7 − 0.5 da 0.19999999999999996: sin el margen, ganar 7 de 10 en tenis nunca salía.
const sobresale = (k, base) => k / N - base >= SOBRE - 1e-9;

// Un partido visto desde un lado: { t, id, pf, pa, casa, rival, marcador }; en tenis { gano, juegos } (juegos null a 5 sets).
const total = (v) => v.pf + v.pa;
// Lo que puede repetirse: si(v) = pasó o no; valor(v) = se cuenta contra la línea de HOY, como lo muestra cualquier app.
// lados: por el Más y por el Menos (en «marcan los dos», el Menos es que alguno no marque).
const DOS = ['mas', 'menos'], UNO = ['mas'];
export const EVENTOS = {
  futbol: { gana: { mercado: '1x2', lados: UNO, si: (v) => v.pf > v.pa }, mas15: { mercado: 'ou', linea: 1.5, lados: DOS, si: (v) => total(v) > 1.5 },
    mas25: { mercado: 'ou', linea: 2.5, lados: DOS, si: (v) => total(v) > 2.5 }, btts: { mercado: 'btts', lados: DOS, si: (v) => v.pf > 0 && v.pa > 0 } },
  basket: { gana: { mercado: 'ml', lados: UNO, si: (v) => v.pf > v.pa }, total: { mercado: 'ou', lados: DOS, valor: total }, jugador: { mercado: 'jugador', lados: DOS, valor: (v) => v.valor } },
  tenis: { gana: { mercado: 'ml', lados: UNO, si: (v) => v.gano }, total: { mercado: 'ou_games', lados: DOS, valor: (v) => v.juegos } },
};
/** ¿Se cumplió en ese partido? true | false | null (no cuenta: sin dato o empatado con la línea). */
export function resultado(v, ev, linea = null, lado = 'mas') {
  const x = ev.valor?.(v), r = !ev.valor ? ev.si(v) : Number.isFinite(x) && x !== linea ? x > linea : null;
  return r == null ? null : r === (lado !== 'menos');
}
/** Los últimos N antes de `antes` (ms) y dentro del año, del más nuevo al más viejo, cada uno con si: true|false. null si no hay N. */
export function ultimos(vistas, ev, { antes, linea = null, lado = 'mas' }) {
  const out = [];
  for (const v of vistas) { // vistas: del más nuevo al más viejo
    if (!(v.t < antes)) continue; // ni el propio partido ni nada posterior
    if (v.t < antes - VENTANA) break;
    const si = resultado(v, ev, linea, lado);
    if (si != null) out.push({ ...v, si });
    if (out.length === N) return out;
  }
  return null;
}
export const cuantos = (us) => us.reduce((n, u) => n + (u.si ? 1 : 0), 0);

/** Resultados de liga ({ id, date, homeId, awayId, homeScore, awayScore }) → Map equipo → sus partidos, del más nuevo al más viejo. */
export function porEquipo(resultados) {
  const m = new Map(), pon = (id, v) => (m.get(id) ?? m.set(id, []).get(id)).push(v);
  for (const r of resultados) {
    const t = Date.parse(r.date), [h, a] = [r.homeScore, r.awayScore];
    pon(r.homeId, { t, id: r.id, pf: h, pa: a, casa: true, rival: r.awayId, marcador: `${h}-${a}` });
    pon(r.awayId, { t, id: r.id, pf: a, pa: h, casa: false, rival: r.homeId, marcador: `${a}-${h}` });
  }
  for (const vs of m.values()) vs.sort((x, y) => y.t - x.t);
  return m;
}
/** Fila de formRow (lib/tennis.mjs) → partido visto desde ese tenista; null si es de dobles o no se jugó completo. */
export function vistaTenis(r) {
  if (r.doubles || /ret\.|W\/O/.test(r.score)) return null;
  const sets = r.score.split(' ').map((s) => s.split('-').map((x) => parseInt(x, 10))), tres = sets.filter(([x, y]) => (r.won ? x > y : y > x)).length < 3; // con tres sets ganados era a cinco
  return { t: Date.parse(r.date), gano: r.won, juegos: tres ? sets.reduce((s, [x, y]) => s + x + y, 0) : null, rival: r.opp, marcador: r.score };
}
/** Cada cuánto pasa en toda la liga, en el último año (n = partidos vistos desde cada lado). null con menos de 100. */
export function baseDe(equipos, ev, { antes, linea = null, lado = 'mas' }) {
  let n = 0, si = 0;
  for (const vs of equipos.values()) for (const v of vs) if (v.t < antes && v.t >= antes - VENTANA) { const r = resultado(v, ev, linea, lado); if (r != null) n++, si += r ? 1 : 0; }
  return n >= 100 ? si / n : null;
}

// ---------- cuántas salen por pura suerte ----------
/** Con una base así, qué tan seguido 10 partidos al azar dan una racha que mostraríamos (DESDE de 10 y SOBRE por encima de la base). */
export function porSuerte(base) {
  let s = 0, c = 1; // c: combinaciones de N en k
  for (let k = 0; k <= N; k++) { if (k >= DESDE && sobresale(k, base)) s += c * base ** k * (1 - base) ** (N - k); c = (c * (N - k)) / (k + 1); }
  return s;
}

// ---------- la verdad de la racha ----------
/** Con k de 10, cuántas veces siguió: { casos, salio, margen, pesa } o null si no lo hemos medido lo suficiente. pesa: false si con el orden de los
 *  partidos revuelto salía igual (porAzar en scripts/rachas-estudio.mjs): la racha no dice nada que la estimación no sepa. */
export function siguen(estudio, deporte, evento, k, lado = 'mas') {
  const m = estudio?.deportes?.[deporte]?.mercados?.[evento]; if (!m) return null;
  // En los de sí o no solo se midió el sí: «no pasó en 8 de 10» es la fila de 2 de 10 al revés.
  const alreves = lado === 'menos' && !EVENTOS[deporte][evento].valor, f = m.filas.find((x) => x.de10 === (alreves ? N - k : k));
  return f?.salio == null ? null : { casos: f.casos, salio: r3(alreves ? 1 - f.salio : f.salio), margen: r3(f.margen), ...(m.pesa != null && { pesa: m.pesa }) };
}
const LEJOS = 0.1; // más de 10 puntos por encima de lo que dice Betano: casi siempre el equivocado es nuestro número
/** Dos preguntas en una frase: ¿hoy pesa la racha?, ¿la pagan? */
export function fallo({ p, base, betano = null }) {
  const racha = p < 0.47 ? 'corta' : p <= 0.53 ? 'moneda' : p - base >= 0.05 ? 'verdad' : 'comun', c = (x) => x.toFixed(2);
  const precio = betano == null ? null : p - 1 / betano > LEJOS ? 'desconfia' : betano >= desde(p) ? 'si' : betano >= vale(p) ? 'justo' : 'no', pide = `${c(desde(p))} o más`;
  if (precio === 'desconfia') return { racha, precio, texto: 'Betano la paga muy por encima de nuestra cuenta. Algo no estamos viendo: desconfía.' };
  const T = {
    verdad: { null: `La racha es de verdad. Vale la pena solo si pagan ${pide}.`, si: 'La racha es de verdad y todavía la pagan bien.', justo: `La racha es de verdad y la pagan justo. Espera ${pide}.`, no: 'La racha es de verdad, pero ya la cobran.' },
    comun: { null: `Esta vez la racha pesa poco: pasa casi lo mismo que siempre. Vale la pena solo si pagan ${pide}.`, si: 'Esta vez la racha pesa poco, aunque la pagan bien.', justo: `Esta vez la racha pesa poco y la pagan justo. Espera ${pide}.`, no: 'Esta vez la racha pesa poco y encima la cobran.' },
    moneda: { null: `Es cara o sello, con racha y todo. Vale la pena solo si pagan ${pide}.`, si: 'Es cara o sello, pero la pagan bien.', justo: `Es cara o sello y la pagan justo. Espera ${pide}.`, no: 'Es cara o sello y encima la cobran.' },
    corta: { null: `Lo más probable es que se corte. Vale la pena solo si pagan ${pide}.`, si: 'Lo más probable es que se corte, pero pagan más de lo que vale.', justo: 'Lo más probable es que se corte y la pagan justo.', no: 'Lo más probable es que se corte y encima la cobran.' },
  };
  return { racha, precio, texto: T[racha][precio] };
}
const lin = (x) => String(x).replace('.', ',');
/** Lo que viene pasando, para completar «8 de los últimos 10»: qué hizo o qué hubo. */
export function hechoDe(evento, { deporte, lado, linea, statNombre }) {
  const u = { futbol: 'goles', basket: 'puntos', tenis: 'juegos' }[deporte], q = lado === 'menos' ? 'menos' : 'más';
  if (evento === 'gana') return 'ganó';
  if (evento === 'btts') return lado === 'menos' ? 'alguno se quedó sin marcar' : 'marcaron los dos';
  if (evento === 'jugador') return `hizo ${q} de ${lin(linea)} ${statNombre}`;
  return `hubo ${q} de ${lin(linea)} ${u}`;
}

// ---------- rachas de un partido ----------
const LADO = ['local', 'visitante'];
const pareja = (m) => Math.abs(m.opciones[0].p - 0.5);
/** La opción que corresponde al evento: { m, s } o null si no la calculamos para este partido. */
function eleccion(mercados, ev, lado, i) {
  const de = mercados.filter((m) => m.key === ev.mercado && m.opciones.length === (m.key === '1x2' ? 3 : 2)); if (!de.length) return null;
  const m = ev.linea != null ? de.find((x) => x.opciones[0].linea === ev.linea) : de.reduce((a, b) => (pareja(b) < pareja(a) ? b : a)); if (!m) return null;
  return { m, s: m.opciones.at(ev.lados === UNO ? -i : lado === 'menos' ? 1 : 0) }; // -1: el visitante es la última
}
/**
 * g: partido (normEvent) · equipos: Map equipo → vistas (de su liga) · mercados: los de calculoDe (lib/app2/cartelera.mjs)
 * nombre(id): cómo se llama un rival · estrella: la jugada que no se puede contar → a lo más dos rachas, las que hoy es más probable que sigan.
 * cuenta: si viene, se le suma { esperadas, salieron }: las que daría la pura suerte y las que hubo, antes de quitar repetidas.
 */
export function rachasDelPartido({ liga, g, vistas, equipos, mercados, nombre = (x) => x, estudio, leida = null, estrella = null, cuenta = null }) {
  const deporte = deporteDe(liga), antes = Date.parse(g.start), local = equipoDe(g.home, liga), visitante = equipoDe(g.away, liga), out = [];
  for (const [clave, ev] of Object.entries(EVENTOS[deporte])) for (const lado of ev.lados) for (const i of [0, 1]) {
    const e = eleccion(mercados, ev, lado, i); if (!e) continue;
    if (estrella && (!estrella.mercado || !estrella.seleccion || esEstrella(estrella, e.m.key, e.s.nombre))) continue;
    const { linea, p, betano } = e.s, us = ultimos(vistas[i] ?? [], ev, { antes, linea, lado }); if (!us) continue;
    const k = cuantos(us), base = deporte === 'tenis' && clave === 'gana' ? 0.5 : baseDe(equipos, ev, { antes, linea, lado });
    if (cuenta && base != null) cuenta.esperadas += porSuerte(base);
    if (k < DESDE || base == null || !sobresale(k, base)) continue;
    if (cuenta) cuenta.salieron++;
    // El id dice también el lado: un aviso del Más no es un aviso del Menos
    out.push({ id: `${claveDe(liga, g.id)}-${e.m.key}-${ev.lados === UNO ? LADO[i] : `${lado}${linea ?? ''}`}`, partido: claveDe(liga, g.id), liga, ligaNombre: nombreLiga(liga), deporte, inicio: g.start, local, visitante, ...(g.tournament && { torneo: g.tournament }),
      mercado: e.m.key, seleccion: e.s.nombre, linea, texto: e.s.texto,
      p, vale: e.s.vale, desde: e.s.desde, casas: { betano }, leida: betano ? leida : null,
      evento: clave, lado, de: LADO[i], hecho: hechoDe(clave, { deporte, lado, linea }), k, n: N, ultimos: us.map((u) => ({ fecha: new Date(u.t).toISOString(), rival: nombre(u.rival), casa: u.casa ?? null, marcador: u.marcador, si: u.si })),
      base: r3(base), siguen: siguen(estudio, deporte, clave, k, lado), fallo: fallo({ p, base, betano }) });
  }
  // Si a los dos equipos les viene pasando lo mismo, queda el que más; y de un partido, máximo dos.
  const vistos = new Set();
  return out.sort(orden).filter((r) => { const q = `${r.mercado}|${r.seleccion}`; return !vistos.has(q) && vistos.add(q); }).slice(0, 2);
}
// Primero la que hoy es más probable que siga, no la más larga: de 1 417 rachas de fútbol (6 ligas, julio de 2024 a diciembre de 2026, a lo
// más dos por partido y cuatro por día) siguieron 61 de cada 100; ordenadas por cuántas van de 10, 57; por la tabla del estudio, 58.
const orden = (a, b) => b.p - a.p || b.k - a.k || a.base - b.base || a.inicio.localeCompare(b.inicio) || a.id.localeCompare(b.id);

/** Línea de jugador (la de /api/app/lineas) + sus juegos → racha o null. base: lo que hace siempre, en todo lo que tenemos de él. */
export function rachaDeJugador(l, juegos, estudio) {
  const ev = EVENTOS.basket.jugador, antes = Date.parse(l.inicio), vistas = juegos.filter((j) => j.minutes !== 0).map((j) => ({ t: Date.parse(j.date), valor: statOf('basketball', l.stat, j.stats), casa: j.home, rival: j.opp?.name ?? j.opp?.abbr ?? null }));
  let mejor = null;
  for (const lado of ev.lados) {
    const o = { antes, linea: l.linea, lado }, us = ultimos(vistas, ev, o), todos = vistas.map((v) => resultado(v, ev, l.linea, lado)).filter((x) => x != null); if (!us || todos.length < 20) continue;
    const k = cuantos(us), base = todos.filter(Boolean).length / todos.length; if (k < 8 || !sobresale(k, base) || (mejor && mejor.k >= k)) continue;
    const p = lado === l.lado ? l.p : r3(1 - l.p), betano = l.betanoMas ? (lado === 'mas' ? l.betanoMas : l.betanoMenos) : null;
    mejor = { ...l, id: lado === l.lado ? l.id : `${l.id}-${lado}`, mercado: 'jugador', seleccion: lado === 'mas' ? 'Más' : 'Menos', texto: `${lado === 'mas' ? 'Más' : 'Menos'} de ${lin(l.linea)} ${l.statNombre}`, lado, p, vale: vale(p), desde: desde(p), casas: { betano },
      evento: 'jugador', hecho: hechoDe('jugador', { deporte: 'basket', lado, linea: l.linea, statNombre: l.statNombre }), k, n: N, ultimos: us.map((u) => ({ fecha: new Date(u.t).toISOString(), rival: u.rival, casa: u.casa ?? null, marcador: String(u.valor), si: u.si })),
      base: r3(base), siguen: siguen(estudio, 'basket', 'jugador', k, lado), fallo: fallo({ p, base, betano }) };
  }
  return mejor;
}

// ---------- fuentes (las pruebas las cambian) ----------
let guardado; const leerEstudio = () => (guardado ??= JSON.parse(readFileSync(new URL('../../data/rachas-estudio.json', import.meta.url), 'utf8')));
const SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const FUENTES = {
  estudio: leerEstudio, juegos: getGames, mercados: getMarkets, resultados: getSeasonResults, libro: (db, now) => (db ? loadReads(db, { now }) : null), modelo: (db, now) => currentModel({ db, now }),
  // Lo que la cartelera ya calculó de ese día: la misma cifra en todas las pantallas y sin repetir la cuenta (25 min).
  dia: (db, liga, d, now) => (db ? db.cacheGet(`app2:dia:${liga}:${d}`).then((v) => (now - v?.at < 25 * 60_000 ? v.partidos : null)).catch(() => null) : null), estrellas,
  // La misma dirección que pide getSeasonResults: sale de su memoria. La Euroliga ya usa la sigla del club como id.
  nombres: async (liga) => { const l = leagueById(liga); return l.src ? new Map() : new Map(((await fetchJson(`${SITE}/${l.sport}/${l.espn}/teams`, TTL.sched))?.sports?.[0]?.leagues?.[0]?.teams ?? []).map(({ team: t }) => [String(t.id), t.displayName])); },
  forma: async (tour) => { const c = tour === 'wta' ? 'women' : 'men', [own, ls] = await Promise.all([getForm(tour).catch(() => getForm(tour, { offline: true })), getCircuitForm(c).catch(() => getCircuitForm(c, { offline: true }))]); return { own, ls }; },
  ranking: getRankings, torneos: (tour, now) => fetchJson(`${SITE}/tennis/${tour}/scoreboard?dates=${ymd(now)}-${ymd(now + 36 * DIA)}`, 0),
  // Lo que ya calculó /api/app/lineas de ese partido. Si no está, no se calcula aquí: serían ~70 pedidos por partido.
  props: (db, liga, id) => (db ? db.cacheGet(`app2:props-juego:${liga}-${id}`) : null), log: (liga, id) => getGamelog(liga, id, null, { athlete: { id } }),
};

// La jugada estrella de un partido no se cuenta: si es la misma de una racha, la racha no sale. Si no contesta, las últimas que se vieron.
let sabidas = [];
async function estrellas(db) {
  if (db?.rest) sabidas = await db.rest('oddsy_stars?status=eq.pendiente&select=league,game_id,pick').then((x) => (Array.isArray(x) ? x : [])).catch(() => sabidas);
  return new Map(sabidas.map((e) => [claveDe(e.league, e.game_id), e.pick ?? {}]));
}

const DIAS = 3, TOPE = 12, AL_TIEMPO = 3; // hoy y dos días más; hasta 12 rachas por deporte: ninguno tapa a los otros
const LIGAS = LEAGUES.filter((l) => !['tennis', 'tabletennis'].includes(l.sport)), TENIS = LEAGUES.filter((l) => l.sport === 'tennis');
const JUGADORES = { partidos: 4, porEquipo: 4, stats: ['pts', 'reb', 'ast', '3pm', 'pra'], tope: 6 };

// Cada una va dejando lo que encuentra en juegos (Map clave → partido) y rachas: si se acaba el plazo, sale lo que haya.
async function deEquipos(f, { db, now, libro, modelo, estudio, ocultas, falla, juegos, rachas, suerte }) {
  const dias = Array.from({ length: DIAS }, (_, i) => ymd(now + i * DIA)), porJugar = (g) => g.status?.state === 'pre' && Date.parse(g.start) > now && g.home?.id && g.away?.id;
  const agenda = (await mapLimit(LIGAS.flatMap((l) => dias.map((d) => [l, d])), 6, ([l, d]) => f.juegos(l.id, d).then((gs) => ({ l, d, gs: gs.filter(porJugar) })).catch(falla(null)))).filter((x) => x?.gs.length);
  for (const { l, gs } of agenda) for (const g of gs) juegos.set(claveDe(l.id, g.id), { ...g, liga: l.id });
  const ligas = [...new Set(agenda.map((x) => x.l))], vistos = new Set();
  await mapLimit(ligas, AL_TIEMPO, async (l) => {
    const fuentes = [l.id, ...(l.sport === 'soccer' ? l.with ?? [] : [])]; // en una copa cuentan también los de su liga
    const [rs, ns] = await Promise.all([Promise.all(fuentes.map((id) => f.resultados(id).catch(falla([])))), Promise.all(fuentes.map((id) => f.nombres(id).catch(() => new Map())))]);
    const equipos = porEquipo(rs.flat()), nombres = new Map(ns.flatMap((m) => [...m]));
    for (const { d, gs } of agenda.filter((x) => x.l === l)) {
      const ya = await f.dia(db, l.id, d, now), data = ya && gs.every((g) => ya[g.id]) ? null : (await f.mercados(l.id, { date: d, book: libro, now }).catch(falla(null)))?.data ?? [], de = new Map(data?.map((x) => [x.gameId, x]));
      for (const g of gs) {
        const clave = claveDe(l.id, g.id); if (vistos.has(clave)) continue; vistos.add(clave);
        const c = ya?.[g.id] ?? (de.has(g.id) ? calculoDe(l.id, g, de.get(g.id), { book: libro, model: modelo, now }) : null); if (!c) continue;
        for (const t of [g.home, g.away]) nombres.set(String(t.id), t.name);
        rachas.push(...rachasDelPartido({ liga: l.id, g, vistas: [g.home, g.away].map((t) => equipos.get(String(t.id))), equipos, mercados: c.mercados, nombre: (id) => (nombres.has(id) ? corto(nombres.get(id), l.id) : l.src ? id : null), estudio, leida: c.leida, estrella: ocultas.get(clave), cuenta: suerte[deporteDe(l.id)] }));
      }
    }
  });
}

async function deTenis(f, { now, libro, modelo, estudio, ocultas, falla, juegos, rachas, suerte }) {
  const dias = Array.from({ length: DIAS }, (_, i) => ymd(now + i * DIA));
  const hay = (await mapLimit(TENIS.flatMap((l) => dias.map((d) => [l, d])), AL_TIEMPO, ([l, d]) => f.mercados(l.id, { date: d, book: libro, now }).then((r) => r.data.map((x) => ({ ...x, l }))).catch(falla([])))).flat().filter((x) => x.game?.status?.state === 'pre' && Date.parse(x.game.start) > now);
  const formas = new Map();
  for (const x of hay) {
    const clave = claveDe(x.l.id, x.gameId); if (juegos.has(clave) || !x.game.home?.name || !x.game.away?.name) continue; juegos.set(clave, { ...x.game, liga: x.l.id });
    const tour = /^wta/.test(x.l.id) ? 'wta' : 'atp'; if (!formas.has(tour)) formas.set(tour, await f.forma(tour).then((s) => ({ ...s, equipos: circuito(s.own.singles) })).catch(falla(null)));
    const s = formas.get(tour); if (!s) continue;
    const sinRanking = (t) => ({ ...t, rank: Number(String(t.record ?? '').replace('#', '')) || null, record: null }), g = { ...x.game, home: sinRanking(x.game.home), away: sinRanking(x.game.away) };
    const c = calculoDe(x.l.id, x.game, x, { book: libro, model: modelo, now });
    rachas.push(...rachasDelPartido({ liga: x.l.id, g, vistas: [g.home, g.away].map((t) => vistasDe(t, s, x.l.espn)), equipos: s.equipos, mercados: c.mercados, estudio, leida: c.leida, estrella: ocultas.get(clave), cuenta: suerte.tenis }));
  }
}
const vistasDe = (p, { own, ls }, espn = true) => lastMatches(p, espn ? [{ ...own, by: 'id' }, { ...ls, by: 'name' }] : [{ ...ls, by: 'id' }], { n: 40 }).map(vistaTenis).filter(Boolean);
const circuito = (singles) => new Map([['todos', singles.map((m) => vistaTenis(formRow(m, 0))).filter(Boolean)]]); // un lado basta: el total de juegos es el mismo para los dos

async function deJugadores(f, { db, now, libro, estudio }, juegos) {
  const partidos = juegos.filter((g) => g.liga === 'nba' || g.liga === 'wnba').sort((a, b) => a.start.localeCompare(b.start)).slice(0, JUGADORES.partidos), lineas = [];
  for (const g of partidos) {
    const c = await Promise.resolve(f.props(db, g.liga, g.id)).catch(() => null); if (!c) continue;
    const ls = lineasDe(g, c, libro, now).filter((l) => JUGADORES.stats.includes(l.stat)), van = new Map();
    const figuras = new Set(ls.filter((l) => l.stat === 'pts').sort((a, b) => b.media - a.media).filter((l) => { const n = van.get(l.equipo) ?? 0; van.set(l.equipo, n + 1); return n < JUGADORES.porEquipo; }).map((l) => l.jid));
    lineas.push(...ls.filter((l) => figuras.has(l.jid)));
  }
  const ids = [...new Set(lineas.map((l) => `${l.liga}|${l.jid}`))], logs = new Map(await mapLimit(ids, 4, async (k) => [k, await f.log(...k.split('|')).catch(() => null)])), vistos = new Set();
  return lineas.map((l) => rachaDeJugador(l, logs.get(`${l.liga}|${l.jid}`)?.games ?? [], estudio)).filter(Boolean).sort(orden).filter((r) => !vistos.has(r.jid) && vistos.add(r.jid)).slice(0, JUGADORES.tope);
}

// ---------- sin partidos: lo próximo de verdad ----------
const PRINCIPALES = { futbol: ['colombia', 'laliga', 'epl', 'ucl', 'libertadores', 'seriea'], basket: ['nba', 'wnba'] };
async function proximoDe(f, deporte, now) {
  if (deporte === 'tenis') {
    const ts = (await Promise.all(['atp', 'wta'].map((t) => f.torneos(t, now).then((b) => torneosDe(b, now).map((x) => ({ ...x, liga: t }))).catch(() => [])))).flat().filter((t) => Date.parse(t.inicio) > now).sort((a, b) => a.inicio.localeCompare(b.inicio)), t = ts[0];
    return t ? { inicio: t.inicio, liga: t.liga, ligaNombre: nombreLiga(t.liga), texto: t.nombre } : null;
  }
  for (const mes of [0, 1, 2].map((i) => { const d = new Date(now); return ymd(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 15)).slice(0, 6); })) {
    const gs = (await mapLimit(PRINCIPALES[deporte], AL_TIEMPO, (l) => f.juegos(l, mes).then((x) => x.map((g) => ({ ...g, liga: l }))).catch(() => []))).flat().filter((g) => g.status?.state === 'pre' && Date.parse(g.start) > now).sort((a, b) => a.start.localeCompare(b.start)), g = gs[0];
    if (g) return { inicio: g.start, liga: g.liga, ligaNombre: nombreLiga(g.liga), texto: `${corto(g.home.name, g.liga)} vs. ${corto(g.away.name, g.liga)}` };
  }
  return null;
}
/** Sin tenis en la agenda: cómo llegan los mejores del ranking a su próximo torneo. */
async function llegan(f, now, estudio) {
  const de = async (tour) => { const [rk, s] = await Promise.all([f.ranking(tour), f.forma(tour)]);
    return rk.slice(0, 20).flatMap((x) => { const us = ultimos(vistasDe(x.player, s), EVENTOS.tenis.gana, { antes: now }), k = us ? cuantos(us) : 0; if (k < DESDE) return [];
      return [{ ...equipoDe({ id: x.player.id, name: x.player.name, rank: x.rank }, tour), liga: tour, ligaNombre: nombreLiga(tour), deporte: 'tenis', k, n: N, hecho: 'ganó', base: 0.5, siguen: siguen(estudio, 'tenis', 'gana', k), ultimos: us.map((u) => ({ fecha: new Date(u.t).toISOString(), rival: u.rival, casa: null, marcador: u.marcador, si: u.si })) }]; })
      .sort((a, b) => b.k - a.k || a.ranking - b.ranking).slice(0, 3); };
  const [h, m] = await Promise.all(['atp', 'wta'].map((t) => de(t).catch(() => []))); return h.flatMap((x, i) => [x, m[i]]).concat(m.slice(h.length)).filter(Boolean);
}

const DEPS = Object.values(DEPORTE).filter((d) => d !== 'mesa'); // las del tenis de mesa salen en su pantalla (lib/app2/mesa.mjs)
export async function armarRachas({ db = null, now = Date.now(), de = {}, plazo = 25_000 }) {
  const tope = Date.now() + plazo, aTiempo = (promesa, v) => dentro(promesa, tope - Date.now()).then((r) => (r.ok ? r.v ?? v : falla(v)(r.error ?? new Error('se acabó el plazo'))));
  const f = { ...FUENTES, ...de }; let fallas = 0; const falla = (v) => (e) => { console.error('rachas:', e.message); fallas++; return v; };
  const estudio = f.estudio(), [libro, modelo, ocultas] = await Promise.all([f.libro(db, now), Promise.resolve(f.modelo(db, now)).catch(() => null), f.estrellas(db)]); if (libro?.failed) fallas++;
  const partidos = new Map(), todas = [], x = { db, now, libro, modelo, estudio, ocultas, falla, juegos: partidos, rachas: todas, suerte: Object.fromEntries(DEPS.map((d) => [d, { esperadas: 0, salieron: 0 }])) };
  await Promise.all([aTiempo(deEquipos(f, x)), aTiempo(deTenis(f, x))]);
  const juegos = [...partidos.values()], ju = await aTiempo(deJugadores(f, x, juegos), []);
  const deportes = Object.fromEntries(await Promise.all(DEPS.map(async (d) => { const n = juegos.filter((g) => deporteDe(g.liga) === d).length;
    const s = x.suerte[d]; // de cuántas rachas hubo, cuántas habría dado la pura suerte
    return [d, { partidos: n, ...(s.esperadas > 0 && { suerte: { esperadas: Math.round(s.esperadas * 100) / 100, salieron: s.salieron } }), proximo: n ? null : await aTiempo(proximoDe(f, d, now), null), ...(d === 'tenis' && !n && { llegan: await aTiempo(llegan(f, now, estudio), []) }) }]; })));
  const rachas = DEPS.flatMap((d) => [...todas.filter((r) => r.deporte === d).sort(orden).slice(0, TOPE), ...(d === 'basket' ? ju : [])]);
  return { estudio, rachas, deportes, ...(fallas && { parcial: true }) };
}
export const rutas = { rachas: { cdn: 600, l2: 5400, /* el cron la rehace cada 30 min: a nadie le toca esperarla */ tibio: true, armar: ({ db, now, plazo = 9000 /* con alguien esperando: sale lo que haya y el resto sigue por detrás */ }) => armarRachas({ db, now, plazo }) } };

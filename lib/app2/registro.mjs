// El registro público: todo lo que la app ha dicho y cómo terminó. Sale de pick_log (lib/picklog.mjs lo guarda antes de
// cada partido y lo cierra con el resultado); aquí solo se lee, y solo lo que de verdad se mostró (source = live).
//
// GET registro ?deporte ?liga ?resultado=ganada|perdida|nula|pendiente ?todas=1 ?desde=<sigue> ?partido=<clave>
//   → { filas:[Fila], sigue:cursor|null }. De la más nueva a la más vieja y solo de partidos que ya empezaron. Sin `todas`
//   va la jugada principal de cada partido, la que cuenta en las cuentas; con `partido`, todas las de ese partido.
//   Fila { id:'<clave>-<mercado>', partido:clave, liga, ligaNombre, deporte, inicio, guardada, local, visitante, localCorto,
//          visitanteCorto, mercado, mercadoNombre, seleccion, linea, texto, p, vale, principal, estado:'ganada'|'perdida'|'nula'|'pendiente',
//          marcador, motivo, betano:cuota|null, sello:'<sha-256 de textoSello>' }
// GET resumen → { hecho, desde, hasta, total:G, sinTenis:G, todas:G, nulas, deportes:[{ clave, nombre, …G }] (siempre los
//   tres, en el mismo orden), ligas:[{ clave, nombre, deporte, …G }], conCuota:{ todo, futbol, basket, tenis: C|null },
//   dias:[{ dia, …G }] }. Todo cuenta la principal de cada partido, menos `todas` y `conCuota`.
//   G { n, ganadas, esperadas, dicho, salio, error, faltan, juicio:'pocas'|'cumple'|'encima'|'debajo' }: esperadas = suma de p;
//     error = lo que se mueve `salio` solo por suerte; las anuladas no cuentan. faltan = cuántas más hacen falta para notar 3
//     puntos de diferencia. En las listas (deportes, ligas, dias, tramos) el juicio descuenta que se mira más de una (sinSuerte).
//   C { n, ganadas, partidos, unidades, roi, error, entre:[a, b], juicio:'pocos'|'suerte'|'gana'|'pierde' }: siempre lo
//     mismo en cada jugada, al precio que tenía Betano; roi = lo ganado por cada peso apostado.
// GET calibracion → { todo, futbol, basket, tenis: [{ desde, hasta, …G }], partes:{ todo, futbol, basket, tenis: P|null } }: lo
//   que dijimos y lo que pasó, de a 10 puntos. P { n, azar, punteria, desajuste, error }: ver partes().
import { createHash } from 'node:crypto';
import { httpError } from '../espn.mjs';
import { bh, dosColas, paraSaber, suerteDelMejor } from '../pruebas.mjs';
import { leagueById } from '../../public/leagues.js';
import { DIA, SPORT, MERCADO, claveDe, corto, deporteDe, diaBogota, nombreLiga, partirClave, textoJugada, vale } from './comun.mjs';

export const PAGINA = 60;
const DEPS = ['futbol', 'basket', 'tenis', 'mesa'], NOMBRE = { futbol: 'Fútbol', basket: 'Básquet', tenis: 'Tenis', mesa: 'Tenis de mesa' };
const HISTORIA = 400 * DIA; // lo que guarda la base (pick_log se purga a los 400 días)
const MIN_JUGADAS = 30, MIN_PARTIDOS = 100; // con menos no se concluye nada
const NOTABLE = 0.03; // la diferencia que ya importa: decir 65 % y que salga 62 %
const e = encodeURIComponent, enGrupo = (v) => e(`"${v}"`); // dentro de or=(…) los valores van entre comillas
const r1 = (x) => Math.round(x * 10) / 10, r4 = (x) => Math.round(x * 1e4) / 1e4;
const suma = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const leer = (p) => p.catch(() => { throw httpError(502, 'No pudimos leer el registro. Intenta de nuevo en un momento.'); });

// ── la huella ──
// Solo datos guardados, sin el texto en palabras (que se puede reescribir). La pantalla arma el mismo texto y lo compara.
export const textoSello = (f) => ['oddsy', f.id, f.inicio, f.local, f.visitante, f.seleccion, f.linea ?? '-', f.p].join('|');
const huella = (t) => createHash('sha256').update(t).digest('hex');

// ── una por una ──
const COLS = 'id,league,game_id,game_start,home,away,market,label,name,line,p,featured,status,score,reason,logged_at,betano_odds';
const iso = (s) => new Date(s).toISOString();
export function filaDe(r) {
  const liga = r.league, partido = claveDe(liga, r.game_id), linea = r.line == null ? null : Number(r.line), p = Number(r.p);
  const f = { id: `${partido}-${r.market}`, partido, liga, ligaNombre: nombreLiga(liga), deporte: deporteDe(liga), inicio: iso(r.game_start), guardada: iso(r.logged_at), local: r.home, visitante: r.away, localCorto: corto(r.home, liga), visitanteCorto: corto(r.away, liga),
    mercado: r.market, mercadoNombre: MERCADO[r.market] ?? r.label, seleccion: r.name, linea, texto: textoJugada({ liga, key: r.market, label: r.label, nombre: r.name, linea, local: r.home, visitante: r.away }),
    p, vale: vale(p), principal: r.featured, estado: r.status, marcador: r.score, motivo: r.reason, betano: r.betano_odds == null ? null : Number(r.betano_odds) };
  return { ...f, sello: huella(textoSello(f)) };
}

// Cursor: '<game_start tal cual>~<deporte>~<id>' de la última fila. El orden es hora (nueva → vieja), deporte (DEPS) e id.
// Se lee por deporte, cada uno con su índice (sport, game_start), y se juntan aquí: así nunca se ordena la tabla entera.
// Los id los compara solo la base: con su alfabeto, que no es el de JavaScript, no se repite ni se salta ninguna.
const CURSOR = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00))~(futbol|basket|tenis|mesa)~([a-z0-9]{2,14}:[\w.-]{1,40}:\w{1,20})$/;
function tras(dep, c) {
  if (!c) return '';
  const [, t, dc, id] = c, va = DEPS.indexOf(dep) - DEPS.indexOf(dc);
  if (va) return `&game_start=${va < 0 ? 'lt' : 'lte'}.${e(t)}`; // a esa hora, los deportes de antes ya salieron y los de después faltan
  return `&game_start=lte.${e(t)}&or=(game_start.lt.${enGrupo(t)},and(game_start.eq.${enGrupo(t)},id.lt.${enGrupo(id)}))`;
}
async function registro({ q, db, now }) {
  const deporte = q('deporte', /^(futbol|basket|tenis|mesa)$/), liga = q('liga', /^[a-z0-9]{2,14}$/), resultado = q('resultado', /^(ganada|perdida|nula|pendiente)$/), todas = q('todas', /^1$/);
  const partido = q('partido', /^[a-z0-9]{2,14}-(?:ls)?\d{1,12}$/), desde = q('desde', CURSOR);
  if (liga && !leagueById(liga)) throw httpError(400, 'Parámetro inválido: liga');
  if (!db) return { filas: [], sigue: null };
  const base = `pick_log?select=${COLS}&source=eq.live&game_start=lte.${e(iso(now))}`;
  if (partido) { // un partido: por la llave de la tabla, un id por mercado
    const c = partirClave(partido);
    if (!c) throw httpError(400, 'Parámetro inválido: partido');
    const rows = await leer(db.rest(`${base}&id=in.(${Object.keys(MERCADO).map((m) => enGrupo(`${c.liga}:${c.id}:${m}`)).join(',')})&order=featured.desc,p.desc`));
    return { filas: rows.map(filaDe), sigue: null };
  }
  if (liga && deporte && deporteDe(liga) !== deporte) return { filas: [], sigue: null };
  const deps = liga ? [deporteDe(liga)] : deporte ? [deporte] : DEPS, c = desde && CURSOR.exec(desde);
  const filtros = `${resultado ? `&status=eq.${resultado}` : ''}${todas ? '' : '&featured=is.true'}`;
  const tandas = await leer(Promise.all(deps.map((d) => db.rest(`${base}&${liga ? `league=eq.${e(liga)}` : `sport=eq.${SPORT[d]}`}${filtros}${tras(d, c)}&order=game_start.desc,id.desc&limit=${PAGINA + 1}`))));
  // sort es estable: a la misma hora quedan por deporte y, dentro de él, en el orden de la base.
  const rows = tandas.flatMap((t, i) => t.map((r) => ({ r, dep: deps[i], t: Date.parse(r.game_start) }))).sort((a, b) => b.t - a.t), u = rows[PAGINA - 1];
  return { filas: rows.slice(0, PAGINA).map((x) => filaDe(x.r)), sigue: rows.length > PAGINA ? `${u.r.game_start}~${u.dep}~${u.r.id}` : null };
}

// ── las cuentas ──
// La duda: lo que se movería por azar un pronóstico perfecto. Varias jugadas de un mismo partido ganan y pierden juntas: con
// ellas como sueltas, un modelo perfecto daba alarma 18 % de las veces en vez de 5 %. Desde 30 partidos se mide por partido.
function duda(xs) {
  const por = new Map(), sueltas = suma(xs, (r) => Number(r.p) * (1 - Number(r.p)));
  xs.forEach((r, i) => { const k = r.gameId == null ? i : `${r.league}:${r.gameId}`; por.set(k, (por.get(k) ?? 0) + (r.status === 'ganada') - Number(r.p)); });
  return Math.sqrt(por.size < xs.length && por.size >= 30 ? Math.max(sueltas, suma([...por.values()], (v) => v * v)) : sueltas) / xs.length;
}
export function cuentas(rs) {
  const xs = rs.filter((r) => r.status !== 'nula'), n = xs.length;
  if (!n) return { n: 0, ganadas: 0, esperadas: 0, dicho: null, salio: null, error: null, faltan: paraSaber(0.6, NOTABLE), juicio: 'pocas' };
  const ganadas = xs.filter((r) => r.status === 'ganada').length, esperadas = suma(xs, (r) => Number(r.p)), error = duda(xs), d = (ganadas - esperadas) / n;
  // Con el error de hoy a cuestas (ya trae si las jugadas de un partido salen juntas): baja con la raíz de n.
  const faltan = Math.max(0, Math.ceil(n * (((2 + 0.8416) * error) / NOTABLE) ** 2) - n);
  return { n, ganadas, esperadas: r1(esperadas), dicho: r4(esperadas / n), salio: r4(ganadas / n), error: r4(error), faltan, juicio: n < MIN_JUGADAS ? 'pocas' : Math.abs(d) <= 2 * error ? 'cumple' : d > 0 ? 'encima' : 'debajo' };
}
/** Una lista de cuentas que se miran juntas. Con ocho ligas perfectas, la regla de los dos errores señala alguna 3 de cada 10
 *  días: Benjamini-Hochberg al 5 % deja «encima» o «debajo» solo a las que no se explican por haber mirado tantas. */
export function sinSuerte(gs) {
  const con = gs.filter((g) => g.juicio !== 'pocas'), pasa = bh(con.map((g) => (g.error > 0 ? dosColas((g.salio - g.dicho) / g.error) : 1)), 0.05);
  const no = new Set(con.filter((g, i) => !pasa[i]));
  return gs.map((g) => (no.has(g) ? { ...g, juicio: 'cumple' } : g));
}
/** De dónde sale el error de nuestros números (en cuadrados, Murphy): azar = lo que tendría decir siempre el promedio; punteria =
 *  cuánto le quitamos por separar las que salen de las que no; desajuste = cuánto se pierde porque la cifra dicha no es la que
 *  sale, ya sin lo que pondría la suerte (puede dar negativo: no hay nada que corregir). error: el del desajuste. En diez grupos iguales. */
export function partes(rs) {
  const xs = rs.filter((r) => r.status !== 'nula').map((r) => [Number(r.p), r.status === 'ganada' ? 1 : 0]).sort((a, b) => a[0] - b[0]), n = xs.length;
  if (n < 200) return null;
  const base = suma(xs, (x) => x[1]) / n;
  let punteria = 0, desajuste = 0, v2 = 0;
  for (let i = 0; i < 10; i++) {
    const g = xs.slice(Math.floor((i * n) / 10), Math.floor(((i + 1) * n) / 10)), k = g.length, hit = suma(g, (x) => x[1]) / k, v = suma(g, (x) => x[0] * (1 - x[0])) / k ** 2;
    desajuste += (k / n) * ((suma(g, (x) => x[0]) / k - hit) ** 2 - v);
    punteria += (k / n) * ((hit - base) ** 2 - v);
    v2 += 2 * ((k / n) * v) ** 2;
  }
  const r5 = (x) => Math.round(x * 1e5) / 1e5;
  return { n, azar: r5(base * (1 - base)), punteria: r5(punteria), desajuste: r5(desajuste), error: r5(Math.sqrt(v2)) };
}
// Lo mismo en cada jugada con precio de Betano. Las del mismo partido ganan y pierden juntas: la duda se mide por partido.
// miradas: cuántas cuentas de plata se enseñan a la vez (todo y los tres deportes). La mejor de cuatro parece buena por azar más
// seguido que una sola: para decir «gana» la suerte tiene que caber menos de 2.3 % de las veces contando las cuatro.
export function plata(rs, miradas = 1) {
  const xs = rs.filter((r) => r.status !== 'nula' && Number(r.betanoOdds) > 1), n = xs.length;
  if (!n) return null;
  const gan = xs.map((r) => (r.status === 'ganada' ? Number(r.betanoOdds) - 1 : -1)), unidades = suma(gan, (g) => g), roi = unidades / n, por = new Map();
  xs.forEach((r, i) => { const k = `${r.league}:${r.gameId}`; por.set(k, (por.get(k) ?? 0) + gan[i] - roi); });
  const partidos = por.size, error = partidos > 1 ? Math.sqrt((suma([...por.values()], (v) => v * v) * partidos) / (partidos - 1)) / n : null;
  return { n, ganadas: xs.filter((r) => r.status === 'ganada').length, partidos, unidades: r4(unidades), roi: r4(roi), error: error && r4(error), entre: error && [r4(Math.max(-1, roi - 2 * error)), r4(roi + 2 * error)],
    juicio: partidos < MIN_PARTIDOS ? 'pocos' : suerteDelMejor(Math.abs(roi) / error, miradas) >= 0.02275 ? 'suerte' : roi > 0 ? 'gana' : 'pierde' };
}
const TRAMOS = [[0, 50], [50, 60], [60, 70], [70, 80], [80, 100]];
export const tramos = (rs) => TRAMOS.map(([desde, hasta]) => ({ desde, hasta, ...cuentas(rs.filter((r) => Number(r.p) * 100 >= desde && (Number(r.p) * 100 < hasta || hasta === 100))) })).filter((t) => t.n);

// Todas las filas cerradas, solo con lo que piden las cuentas. Son miles: por eso resumen y calibracion se guardan (l2) y las
// rehace el cron (tibio). Las dos se arman seguidas con la misma db: comparten la lectura un minuto.
const leidas = new WeakMap();
function cerradas(db, now) {
  if (!db) return Promise.resolve([]);
  const ya = leidas.get(db);
  if (ya && Math.abs(now - ya.now) < 60_000) return ya.p;
  const p = leer(Promise.all(DEPS.map((d) => db.paged(`pick_log?select=id,league,game_id,game_start,p,featured,status,betano_odds&source=eq.live&sport=eq.${SPORT[d]}&status=in.(ganada,perdida,nula)&game_start=gte.${e(iso(now - HISTORIA))}&order=game_start,id`)
    .then((rs) => rs.map((r) => ({ ...r, dep: d }))))).then((t) => t.flat()));
  leidas.set(db, { now, p });
  p.catch(() => leidas.delete(db));
  return p;
}
const grupos = (rs, f) => { const m = new Map(); for (const r of rs) { const k = f(r); (m.get(k) ?? m.set(k, []).get(k)).push(r); } return [...m]; };

async function resumen({ db, now }) {
  const rs = await cerradas(db, now), una = rs.filter((r) => r.featured), de = (xs, d) => xs.filter((r) => r.dep === d), horas = una.map((r) => Date.parse(r.gameStart));
  return {
    hecho: iso(now), desde: horas.length ? iso(horas.reduce((a, b) => Math.min(a, b))) : null, hasta: horas.length ? iso(horas.reduce((a, b) => Math.max(a, b))) : null,
    total: cuentas(una), sinTenis: cuentas(una.filter((r) => r.dep !== 'tenis')), todas: cuentas(rs), nulas: una.filter((r) => r.status === 'nula').length,
    deportes: sinSuerte(DEPS.map((d) => ({ clave: d, nombre: NOMBRE[d], ...cuentas(de(una, d)) }))),
    ligas: sinSuerte(grupos(una, (r) => r.league).map(([l, xs]) => ({ clave: l, nombre: nombreLiga(l), deporte: xs[0].dep, ...cuentas(xs) })).filter((l) => l.n)).sort((a, b) => b.n - a.n),
    conCuota: { todo: plata(rs, 1 + DEPS.length), ...Object.fromEntries(DEPS.map((d) => [d, plata(de(rs, d), 1 + DEPS.length)])) },
    dias: sinSuerte(grupos(una, (r) => diaBogota(Date.parse(r.gameStart))).map(([dia, xs]) => ({ dia, ...cuentas(xs) })).filter((d) => d.n).sort((a, b) => b.dia.localeCompare(a.dia)).slice(0, 30)),
  };
}
async function calibracion({ db, now }) {
  const una = (await cerradas(db, now)).filter((r) => r.featured);
  // Los tramos de los cuatro cuadros se miran juntos: el descuento por mirar muchos es uno solo.
  const cuadros = Object.fromEntries(['todo', ...DEPS].map((d) => [d, una.filter((r) => d === 'todo' || r.dep === d)]));
  const ts = sinSuerte(Object.entries(cuadros).flatMap(([d, xs]) => tramos(xs).map((t) => ({ d, ...t }))));
  return { ...Object.fromEntries(Object.keys(cuadros).map((k) => [k, ts.filter((t) => t.d === k).map(({ d, ...t }) => t)])), partes: Object.fromEntries(Object.entries(cuadros).map(([d, xs]) => [d, partes(xs)])) };
}

export const rutas = {
  registro: { params: ['deporte', 'desde', 'liga', 'partido', 'resultado', 'todas'], cdn: 120, l2: 0, armar: registro },
  resumen: { cdn: 900, l2: 3 * 3600, tibio: true, armar: resumen },
  calibracion: { cdn: 900, l2: 3 * 3600, tibio: true, armar: calibracion },
};

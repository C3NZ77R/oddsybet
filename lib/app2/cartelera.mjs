// Cartelera de Oddsy 2.0: jugadas, partidos, marcadores y la ficha de un partido, para todas las ligas y los cuatro deportes.
// Todo sale de dos piezas: los partidos de un día de una liga (con su propia caché en lib/espn.mjs) y lo que calculamos
// de ese día (días.*, abajo), que es lo caro. Cada pedido tiene un plazo: la liga que no llega sale sin cálculo y la
// respuesta va con parcial: true; el cálculo sigue y queda guardado para el siguiente.
import { LEAGUES, leagueById } from '../../public/leagues.js';
import { gameFor } from '../../public/betano.js';
import { fetchJson, getEvent, getGame, getGames, getLiveGame, httpError, mapLimit, normScoreboard, TTL } from '../espn.mjs';
import { ajustadas, freshness, getMarkets, getTennisGames, inSync, picksOf, tennisDay, tennisGame, tourElo, valueOf } from '../markets.mjs';
import { normScoreboard as cuadroTenis, ratingOf } from '../tennis.mjs';
import { loadReads } from '../betano-read.mjs';
import { dudaBetano } from '../ancla.mjs';
import { currentModel } from '../learn.mjs';
import { getMicro } from '../micro.mjs';
import { antesDeApp, enVivoDe } from '../en-vivo.mjs';
import { celdasDe, conjunta, ladoDe, notaDe, rangoDe } from '../conjunta.mjs';
import { mitadesDe } from '../mitades.mjs';
import { fuerzaEn, nombreTorneo, SUPERFICIE } from './tenis.mjs';
import { claveDe, corto, DEPORTE, deporteDe, desde, DIA, diaBogota, equipoDe, HORA, MERCADO, nombreLiga, r3, SPORT, textoJugada, vale, ymd, esEstrella } from './comun.mjs';

const FUENTES = { fetchJson, getEvent, getGame, getGames, getLiveGame, getMarkets, getMicro, getTennisGames, tennisDay, tourElo, loadReads, currentModel };
const DEPORTES = Object.keys(SPORT); // ['futbol', 'basket', 'tenis', 'mesa']
const BUSCA_MS = 12_000; // un partido suelto: la Euroliga baja la temporada entera y en frío pasaba de 40 s
const LIGA_MS = 4000; // lo que se esperan los partidos de una liga; el plazo de toda la respuesta, 4,5 s, va en cartelera()
// Un cálculo se rehace a los 25 min (el cron de precalentado pasa cada 30 y siempre lo renueva); si no alcanza, sirve el anterior hasta 3 h.
const FRESCO = 25 * 60_000, VIEJO = 3 * HORA;
const GUARDA_S = 3 * 86_400; // lo dicho antes de empezar se conserva para mostrarlo durante y después del partido
const CONTEXTO_S = 1800, PROXIMO_MS = 6 * HORA, BUSCA_DIAS = 30;
const SITIO = 'https://site.api.espn.com/apis/site/v2/sports';

const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : null);
const prob = (x) => { const p = r4(x); return p > 0 && p < 1 ? p : null; }; // nunca NaN, 0 ni 1
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const mas = (dia, n) => ymd(Date.parse(`${dia.slice(0, 4)}-${dia.slice(4, 6)}-${dia.slice(6)}T12:00:00-05:00`) + n * DIA);
const conGuiones = (dia) => `${dia.slice(0, 4)}-${dia.slice(4, 6)}-${dia.slice(6)}`;
const esTenis = (liga) => leagueById(liga)?.sport === 'tennis';
// ESPN parte los días en hora de Nueva York; el tenis, la Euroliga y LiveScore ya vienen en días de Bogotá.
const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
const diaFuente = (liga, ms) => { const l = leagueById(liga); return l.sport === 'tennis' || l.src ? ymd(ms) : NY.format(ms).replaceAll('-', ''); };
const diasFuente = (liga, ini, fin) => { const out = []; for (let d = diaFuente(liga, ini), u = diaFuente(liga, fin - 1); d <= u; d = mas(d, 1)) out.push(d); return out; };
const inicioDia = (ms) => Date.parse(`${diaBogota(ms)}T00:00:00-05:00`);

// Espera hasta ms: → { ok, v } · { ok: false, error } · { ok: false } si no llegó.
export const dentro = (promesa, ms) => new Promise((fin) => {
  const t = setTimeout(() => fin({ ok: false }), Math.max(0, ms));
  promesa.then((v) => { clearTimeout(t); fin({ ok: true, v }); }, (error) => { clearTimeout(t); fin({ ok: false, error }); });
});

// ── el partido ──
const CAIDO = /POSTPONED|CANCEL|SUSPENDED|ABANDONED|FORFEIT/;
const setsDe = (detalle) => [...String(detalle ?? '').matchAll(/(\d+)-(\d+)/g)].map((m) => [+m[1], +m[2]]);
/** 'previa' | 'vivo' | 'final' | 'aplazado' de un Game (lib/espn.mjs) o de un partido de tenis (tennisGame). */
export function estadoDe(g) {
  const { state, name, detail } = g.status ?? {};
  if (CAIDO.test(name ?? '')) return 'aplazado';
  // En tenis no hay nombre de estado: terminado sin que nadie gane más sets (y sin retiro) es que no se jugó o quedó suspendido.
  if (esTenis(g.league) && state === 'post' && !/\(ret\.\)/.test(detail ?? '') && !(Math.abs((g.home?.score ?? 0) - (g.away?.score ?? 0)) > 0)) return 'aplazado';
  return { in: 'vivo', post: 'final' }[state] ?? 'previa';
}
const CUARTO = ['', '1.er', '2.º', '3.er', '4.º'];
/** Por dónde va, en español: «67′», «3.er cuarto, 4:12», «Descanso», «Set 2». null si no hay nada que decir. */
export function detalleDe(g, estado = estadoDe(g)) {
  const d = String(g.status?.detail ?? '').trim(), dep = deporteDe(g.league), n = g.status?.name ?? '';
  if (dep === 'tenis') { const s = setsDe(d).length; return estado === 'vivo' ? `Set ${Math.max(1, s)}` : estado === 'final' && /\(ret\.\)/.test(d) ? 'Por retiro' : null; }
  if (estado === 'final') return /PEN/.test(n) || /pens?\b/i.test(d) ? 'Por penales' : /AET|\bOT\b|\/\d?OT|prórroga/i.test(`${n} ${d}`) ? 'Con prórroga' : /sin resultado/i.test(d) ? 'Sin resultado' : null;
  if (estado !== 'vivo') return null;
  if (/half\s?time|^HT$|descanso/i.test(d)) return 'Descanso';
  if (dep === 'futbol') {
    const m = /^(\d+)['’′]?(?:\s*\+\s*(\d+))?/.exec(d);
    return m ? `${m[1]}${m[2] ? `+${m[2]}` : ''}′` : /pen|shootout/i.test(d) ? 'Penales' : /extra|^ET|overtime/i.test(d) ? 'Prórroga' : /end/i.test(d) ? 'Fin del tiempo' : 'En juego';
  }
  const reloj = /(\d{0,2}:\d{2}|\d{1,2}\.\d)/.exec(d)?.[1], q = /([1-4])(?:st|nd|rd|th)/i.exec(d)?.[1], ot = /(\d)?\s?OT/.exec(d);
  const donde = q ? `${CUARTO[q]} cuarto` : ot ? `${ot[1] ? `${ot[1]}.ª ` : ''}prórroga` : null;
  if (!donde) return 'En juego';
  return /^end/i.test(d) ? `Fin ${q ? 'del' : 'de la'} ${donde}` : reloj ? `${donde}, ${reloj.replace(/^:/, '0:')}` : donde[0].toUpperCase() + donde.slice(1);
}
const porEmpezar = (g, now) => (g.status?.state ?? 'pre') === 'pre' && Date.parse(g.start) > now;
const conNombre = (t) => t?.id != null && t.name && !/^(tbd|tba|bye|por definir)$/i.test(t.name.trim());
/** Game → Partido ligero, sin cálculo todavía (gana y jugada en null). null si falta la hora o un equipo. */
export function partidoDe(g, liga = g?.league) {
  if (!g || !leagueById(liga) || !Number.isFinite(Date.parse(g.start)) || !conNombre(g.home) || !conNombre(g.away)) return null;
  const juego = { ...g, league: liga }, estado = estadoDe(juego), tenis = esTenis(liga), sets = tenis ? setsDe(g.status?.detail) : [];
  return { clave: claveDe(liga, g.id), id: String(g.id), liga, ligaNombre: nombreLiga(liga), deporte: deporteDe(liga),
    ...(g.tournament && { torneo: nombreTorneo(g.tournament) }), ...(tenis && { superficie: SUPERFICIE[g.surface] ?? null }),
    inicio: iso(Date.parse(g.start)), estado, detalle: detalleDe(juego, estado), local: equipoDe(g.home, liga), visitante: equipoDe(g.away, liga),
    ...(sets.length && { sets }), gana: null, jugada: null };
}

// ── el cálculo ──
/** Probabilidades de cada lado que suman 1 exacto con 4 decimales: lo que sobra al redondear va al más probable. */
export function gana100(ps) {
  const s = ps.reduce((a, b) => a + b, 0);
  if (!ps.every((p) => p > 0) || !(s > 0)) return null;
  const e = ps.map((p) => Math.round((p / s) * 1e4)), i = e.indexOf(Math.max(...e));
  e[i] += 1e4 - e.reduce((a, b) => a + b, 0);
  return e.every((x) => x > 0) ? e.map((x) => x / 1e4) : null;
}
const POR_LADO = new Set(['ml', 'first_set', 'games_hcp']); // en tenis van con el nombre del jugador: primero el local
const POR_POSICION = new Set(['ml', '1x2', 'dnb', 'spread', 'first_set']); // lo que Betano entrega sin decir de quién es cada cuota
const sinPrecio = (m) => ({ ...m, selections: m.selections.map(({ betano, edge, suspect, ...s }) => s) });
const POR_NOMBRE = new Set(['ou', 'aou', 'ou_games', 'btts']); // no dependen de quién es el local

const unaLinea = (ops) => { const l = ops.map((o) => o.linea); return l[0] != null && l.every((x) => Math.abs(x) === Math.abs(l[0])) ? l[0] : null; };

/** Lo que calculamos de un partido (r: uno de getMarkets) → { at, leida, gana, mercados, jugadas }. jugadas apunta a
 *  mercados ({ m, o }) para que la cifra sea la misma en todas las pantallas; valor: Betano pagaba más de lo que vale. */
export function calculoDe(liga, juego, r, { book = null, model = null, now }) {
  const sport = leagueById(liga).sport, tenis = sport === 'tennis', x = r.x ?? {};
  const local = juego.home.name, visitante = juego.away.name;
  // La p que se publica: la del motor con lo aprendido del registro (la misma cuenta que pickOf en lib/markets.mjs).
  const psDe = new Map(), pDe = (m, s) => (psDe.get(m) ?? psDe.set(m, ajustadas(sport, m, { model, league: liga, x })).get(m))[m.selections.indexOf(s)];
  const principal = r.markets.find((m) => m.key === '1x2' && m.selections.length === 3) ?? r.markets.find((m) => m.key === 'ml' && m.selections.length === 2);
  const lados = principal && gana100(principal.selections.map((s) => pDe(principal, s)));
  const gana = !lados ? null : lados.length === 3 ? { local: lados[0], empate: lados[1], visitante: lados[2] } : { local: lados[0], visitante: lados[1] };

  const leida = r.betano?.fresh ? r.betano.at : null;
  const duda = leida == null ? null : dudaBetano(gameFor(book, juego), juego, gana && gana.local / (gana.local + gana.visitante));
  const crudos = !duda ? r.markets : r.markets.map((m) => (duda === 'todo' ? !POR_NOMBRE.has(m.key) : POR_POSICION.has(m.key)) ? sinPrecio(m) : m);

  const opts = { model, league: liga, x }, alDia = inSync(r.lineAt, r.betano?.at, now);
  // Más ventaja que el 10 % casi nunca es un regalo: es un mal cruce (lib/markets.mjs). Sin la línea de otra casa a la misma
  // hora no hay contra qué comparar y el «regalo» somos nosotros equivocados: en tenis esas jugadas dijeron 57 % y cumplieron
  // 41 % (166, diciembre de 2026). Ahí un precio que llega a «desde» no se muestra (duda: tampoco es jugada estrella).
  const creible = (p, precio, minimo) => (x.mkt && !x.bk && alDia ? p * precio - 1 <= 0.10 : precio < minimo);
  const mercados = [], donde = new Map(), casas = sport === 'tabletennis' && x.casas ? x.casas : null; // de cuántas casas sale la p
  for (const m of crudos) {
    const opciones = m.selections.flatMap((s, i) => {
      const p = prob(pDe(m, s)); if (p == null) return [];
      const minimo = desde(Math.min(p, s.pPow ?? p)), leido = Number.isFinite(s.betano) && s.betano > 1 ? s.betano : null, precio = leido && creible(p, leido, minimo) ? leido : null, linea = Number.isFinite(s.line) ? s.line : null;
      const nombre = tenis && POR_LADO.has(m.key) ? ['Local', 'Visitante'][i] : s.name;
      return [{ nombre: s.name, texto: textoJugada({ liga, key: m.key, label: m.label, nombre, linea, local, visitante }), linea, p, vale: vale(p), desde: minimo, pModelo: prob(s.pModel), pApertura: prob(s.pOpen), betano: precio, ...(leido && !precio && { duda: true }) }];
    });
    if (opciones.length < 2) continue;
    donde.set(m, mercados.push({ key: m.key, label: m.label, nombre: MERCADO[m.key] ?? m.label, linea: unaLinea(opciones), opciones }) - 1);
  }
  const busca = (pick) => { for (const [m, i] of donde) if (m.key === pick.market && m.label === pick.label) { const o = mercados[i].opciones.findIndex((s) => s.nombre === pick.name && s.linea === (pick.line ?? null)); if (o >= 0) return { m: i, o }; } return null; };
  const jugadas = [
    ...valueOf(sport, crudos, { ...opts, stale: !alDia }).map((k) => [k, true]),
    ...picksOf(sport, crudos, opts).filter((k) => !k.suspect && k.p >= 0.5).map((k) => [k, false]),
  ].flatMap(([k, valor]) => { const y = busca(k); return y ? [{ ...y, ...(valor && { valor }) }] : []; });
  return { at: now, leida: iso(leida), gana, mercados, jugadas, ...(casas && { fuentes: casas }) };
}

/** Los precios de Betano vencen: a las 6 h (1 h si el partido está cerca) y siempre que ya empezó. */
const vigente = (c, p, now) => c?.leida != null && p.estado === 'previa' && Date.parse(p.inicio) > now && freshness(Date.parse(c.leida), Date.parse(p.inicio), now) === true;
const mercadosDe = (c, p, now) => (vigente(c, p, now) ? c.mercados : c.mercados.map((m) => ({ ...m, opciones: m.opciones.map((o) => ({ ...o, betano: null })) })));
/** Las jugadas de un partido, la mejor primero: la que Betano paga por encima de lo que vale o, si no hay, la más probable
 *  (la que queda en el registro). Una por mercado. oculta: la jugada estrella de ese partido (oddsy_stars.pick), que se
 *  salta como si no existiera; si no se entiende cuál es, no sale ninguna. */
export function jugadasDe(p, c, now, oculta = null) {
  if (!c || (oculta && !(oculta.mercado && oculta.seleccion))) return [];
  const fresca = vigente(c, p, now), por = new Map();
  for (const { m, o, valor } of c.jugadas) {
    const k = c.mercados[m], s = k?.opciones[o];
    if (!s || por.has(k.key) || (oculta && esEstrella(oculta, k.key, s.nombre)) || (valor && !(fresca && s.betano >= s.desde))) continue;
    por.set(k.key, { id: `${p.clave}-${k.key}`, partido: p.clave, liga: p.liga, ligaNombre: p.ligaNombre, deporte: p.deporte, inicio: p.inicio, local: p.local, visitante: p.visitante,
      mercado: k.key, seleccion: s.nombre, linea: s.linea, texto: s.texto, p: s.p, vale: s.vale, desde: s.desde, pModelo: s.pModelo, pApertura: s.pApertura, casas: { betano: fresca ? s.betano : null }, leida: fresca && s.betano ? c.leida : null, ...(s.duda && { duda: true }) });
  }
  return [...por.values()];
}
const conCalculo = (p, c, now, oculta) => (p.estado === 'aplazado' ? p : { ...p, gana: c?.gana ?? null, jugada: jugadasDe(p, c, now, oculta)[0] ?? null });

/** Mezcla los deportes: una de cada uno por turno; dentro de cada uno, primero lo que vale la pena y luego lo más probable. */
export function mezcla(jugadas) {
  const nota = (j) => (j.casas.betano && j.casas.betano >= j.desde ? 1 + j.p * j.casas.betano : j.p);
  const filas = DEPORTES.map((d) => jugadas.filter((j) => j.deporte === d).sort((a, b) => nota(b) - nota(a) || a.inicio.localeCompare(b.inicio))), out = [];
  for (let i = 0; filas.some((f) => f[i]); i++) out.push(...filas.flatMap((f) => f[i] ?? []));
  return out;
}

// ── contexto de la ficha ──
const BAJA = { Out: 'Baja', Doubtful: 'Muy en duda', Questionable: 'En duda', 'Day-To-Day': 'Día a día', Probable: 'Probable', Suspension: 'Suspendido', 'Injured Reserve': 'Baja larga' };
const RESULTADO = { W: 'G', L: 'P', T: 'E', D: 'E' };
const porLado = (f) => ({ local: f('home'), visitante: f('away') });
const VACIO = { bajas: [], forma: { local: [], visitante: [] }, stats: { local: [], visitante: [] } };
export function contextoDe(d) {
  if (!d) return VACIO;
  const nombre = { [d.home?.id]: d.home?.name, [d.away?.id]: d.away?.name };
  return {
    bajas: (d.injuries ?? []).filter((i) => i.athlete?.name).map((i) => ({ jugador: i.athlete.name, equipo: i.teamAbbr ?? nombre[i.teamId] ?? null, estado: BAJA[i.status] ?? i.status ?? null, reporte: i.date ?? null })), // reporte: cuándo lo publicó ESPN; hay de hace meses
    forma: porLado((k) => (d.lastFive?.[k] ?? []).map((f) => ({ fecha: f.date, rival: f.opp?.abbr ?? null, casa: f.home, marcador: f.score, resultado: RESULTADO[f.result] ?? null }))),
    stats: porLado((k) => (d.teamStats?.[k] ?? []).filter((s) => s.display != null).map((s) => ({ label: s.label, valor: /%/.test(s.label) && +s.display <= 1 ? String(Math.round(+s.display * 100)) : String(s.display) }))),
  };
}
const formaTenis = (t) => (t?.last5 ?? []).map((f) => ({ fecha: iso(Date.parse(f.date)), rival: f.opp, casa: null, marcador: f.score, resultado: f.won ? 'G' : 'P', torneo: nombreTorneo(f.tour) || null, superficie: SUPERFICIE[f.surface] ?? null }));
const tramosDe = (m) => { const uno = (e) => ({ n: e?.n ?? null, favor: e?.gf ?? e?.pf ?? [], contra: e?.ga ?? e?.pa ?? [] }); return { etiquetas: m.buckets ?? ['C1', 'C2', 'C3', 'C4'], local: uno(m.home), visitante: uno(m.away) }; };
// enVivo: nuestras probabilidades con el marcador de ahora; parten de lo que dijimos antes de empezar (c). null si no lo guardamos.
const vivoDe = (L, p, c) => ({ detalle: p.detalle, enVivo: enVivoDe(p.liga, L, antesDeApp(c)), periodo: L.period ?? null, reloj: L.clock ?? null, avance: r3(L.progress), probLocal: L.winProb == null ? null : r3(L.winProb), ultima: L.lastPlay ?? null,
  jugadores: (L.players ?? []).filter((j) => Number.isFinite(j.stats?.pts)).sort((a, b) => b.stats.pts - a.stats.pts).slice(0, 6)
    .map((j) => ({ nombre: j.name, equipo: j.teamId === L.home?.id ? p.local.abbr : p.visitante.abbr, min: j.stats.min ?? null, pts: j.stats.pts, reb: j.stats.reb ?? null, ast: j.stats.ast ?? null })) });

/** Un cálculo sirve hasta 3 h; el de un partido que ya empezó, siempre (es lo que dijimos). */
const util = (c, p, now) => (c && (p.estado !== 'previa' || now - c.at < VIEJO) ? c : null);
/** Cola de a lo sumo n trabajos a la vez, y uno por liga; fin() espera a que terminen todos. */
function porTurnos(n) {
  const espera = [], andan = new Set(), todos = [];
  const sigue = () => { for (let i = 0; i < espera.length && andan.size < n;) { if (andan.has(espera[i].liga)) { i++; continue; } const [{ liga, entra }] = espera.splice(i, 1); andan.add(liga); entra(); } };
  const pon = (liga, fn) => { todos.push(new Promise((entra) => espera.push({ liga, entra })).then(fn).finally(() => { andan.delete(liga); sigue(); })); sigue(); };
  return Object.assign(pon, { fin: () => Promise.all(todos) });
}

/** El tenis de mesa trae unos 200 partidos al día: en la lista general van los que se juegan, los que ya tienen número y los
 *  más cercanos. Los demás se abren igual por su dirección y salen en #mesa. */
export function recorta(lista, now, { siguen = 12, acabaron = 8 } = {}) {
  const mesa = lista.filter(({ p }) => p.deporte === 'mesa'); if (!mesa.length) return lista;
  const quedan = new Set([...mesa.filter(({ p, c }) => p.estado === 'vivo' || (p.estado === 'previa' && c?.gana)), ...mesa.filter(({ p }) => p.estado === 'previa' && Date.parse(p.inicio) > now).slice(0, siguen), ...mesa.filter(({ p }) => p.estado === 'final').slice(-acabaron)]);
  return lista.filter((x) => x.p.deporte !== 'mesa' || quedan.has(x));
}

/** Las rutas con sus fuentes (en las pruebas, de mentira), su plazo y su propia memoria. */
export function cartelera(fuentes = {}, { plazo: PLAZO = 4500 } = {}) {
  const F = { ...FUENTES, ...fuentes };
  const dias = new Map(), enCurso = new Map(), proximos = new Map(); // '<liga>|<día>' → { at, partidos: { id: cálculo } }
  const recuerda = (mapa, k, v, max) => { mapa.delete(k); mapa.set(k, v); if (mapa.size > max) mapa.delete(mapa.keys().next().value); return v; };
  // getTennisGames carga además el historial de los dos circuitos (segundos en frío): solo si ese día hay partidos.
  const juegosDe = async (liga, dia) => (!esTenis(liga) ? F.getGames(liga, dia) : (await F.tennisDay(liga, conGuiones(dia))).length ? F.getTennisGames(liga, dia) : []);

  async function rehace(liga, dia, juegos, { db, now, previo }) {
    const [book, model] = db ? await Promise.all([F.loadReads(db, { now }), F.currentModel({ db, now }).catch(() => null)]) : [null, null];
    const r = await F.getMarkets(liga, { date: dia, book, now }), de = new Map(juegos.map((g) => [String(g.id), g])), partidos = {};
    // Lo que ya empezó se queda con lo que dijimos antes de empezar: recalcularlo sería hablar con el partido andando.
    for (const [id, c] of Object.entries(previo?.partidos ?? {})) if (de.has(id) && !porEmpezar(de.get(id), now)) partidos[id] = c;
    for (const x of r.data ?? []) {
      const g = de.get(String(x.gameId)) ?? x.game;
      if (g && conNombre(g.home) && conNombre(g.away) && porEmpezar(g, now)) partidos[x.gameId] = calculoDe(liga, g, x, { book, model, now });
    }
    const v = { at: book?.failed ? now - FRESCO + 60_000 : now, partidos }; // sin leer a Betano: se rehace en un minuto
    recuerda(dias, `${liga}|${dia}`, v, 150);
    if (db && !book?.failed) await db.cacheSet(`app2:dia:${liga}:${dia}`, v, GUARDA_S).catch(() => {});
    return v;
  }
  /** Lo calculado de un día → { v, nuevo }: v, lo que hay (puede ser viejo o null); nuevo, la promesa si se está rehaciendo.
   *  Sin tiempo (queda) no se empieza otro: sirve lo que hay y nuevo es una promesa que no llega. */
  async function calculo(liga, dia, juegos, { db, now, queda }) {
    const k = `${liga}|${dia}`, porJugar = juegos.some((g) => porEmpezar(g, now));
    let v = dias.get(k) ?? null;
    if (db && !(v && now - v.at < FRESCO)) {
      const l2 = await db.cacheGet(`app2:dia:${liga}:${dia}`).catch(() => null);
      if (l2?.partidos && l2.at > (v?.at ?? 0)) v = recuerda(dias, k, l2, 150);
    }
    if (!porJugar || (v && now - v.at < FRESCO)) return { v, nuevo: null };
    if (!enCurso.has(k) && queda() <= 0) return { v, nuevo: new Promise(() => {}) };
    if (!enCurso.has(k)) enCurso.set(k, rehace(liga, dia, juegos, { db, now, previo: v }).finally(() => enCurso.delete(k)));
    return { v, nuevo: enCurso.get(k) };
  }

  /** Partidos de esas ligas entre ini y fin (más los que siguen vivos desde ayer), cada uno con su cálculo (c), que
   *  empieza apenas llegan los de ese día. → { lista: [{ p, c }], parcial, queda } */
  async function panorama({ ligas, ini, fin, db, now, plazo = PLAZO }) {
    const tope = Date.now() + plazo, queda = () => tope - Date.now(), vistos = new Map(), cola = porTurnos(3); let parcial = false;
    const desdeMs = ini <= now && now - inicioDia(now) < 6 * HORA ? Math.min(ini, now - 6 * HORA) : ini; // de madrugada, lo de anoche
    const pares = ligas.flatMap((liga) => diasFuente(liga, desdeMs, fin).map((dia) => ({ liga, dia }))).sort((a, b) => a.dia.localeCompare(b.dia));
    await mapLimit(pares, 8, async ({ liga, dia }) => {
      const r = await dentro(juegosDe(liga, dia), Math.min(Math.max(LIGA_MS, plazo / 3), queda()));
      if (!r.ok) { parcial = true; return; }
      const suyos = r.v.flatMap((g) => { const p = partidoDe(g, liga), t = p && Date.parse(p.inicio); return p && !vistos.has(p.clave) && ((t >= ini && t < fin) || (p.estado === 'vivo' && t < ini)) ? [{ p, c: null }] : []; });
      for (const s of suyos) vistos.set(s.p.clave, s);
      // Un día de una liga después del otro: comparten los resultados de la temporada, que es lo que más tarda.
      if (suyos.length) cola(liga, async () => {
        const { v, nuevo } = await calculo(liga, dia, r.v, { db, now, queda }), h = nuevo && await dentro(nuevo, queda());
        if (h && !h.ok) { parcial = true; if (h.error) console.error(`cartelera ${liga} ${dia}:`, h.error.message); }
        for (const s of suyos) s.c = util((h?.ok ? h.v : v)?.partidos[s.p.id], s.p, now);
      });
    });
    await cola.fin();
    return { lista: [...vistos.values()].sort((a, b) => a.p.inicio.localeCompare(b.p.inicio) || a.p.clave.localeCompare(b.p.clave)), parcial, queda };
  }

  // ── la jugada estrella: se sabe que hay una por deporte y a qué hora; ni cuál es ni de qué partido ──
  // de: '<clave>' → su jugada, para saltársela en silencio (el partido sale con su siguiente mejor). Si la tabla no existe,
  // sin estrellas; si falla un momento, las últimas que se vieron: mejor eso que regalar la jugada.
  let ultimas = [];
  async function estrellas(db) {
    const filas = db?.rest ? await db.rest('oddsy_stars?status=eq.pendiente&select=id,sport,league,game_id,game_start,pick').catch(() => ultimas) : [];
    ultimas = Array.isArray(filas) ? filas : [];
    const suyas = ultimas.filter((e) => leagueById(e.league));
    return { de: new Map(suyas.map((e) => [claveDe(e.league, e.game_id), e.pick ?? {}])),
      lista: suyas.map((e) => ({ id: e.id, deporte: DEPORTE[e.sport] ?? deporteDe(e.league), liga: e.league, ligaNombre: nombreLiga(e.league), inicio: iso(Date.parse(e.game_start)) })) };
  }

  // ── lo próximo de cada deporte ──
  const proximoDe = (p) => ({ inicio: p.inicio, liga: p.liga, ligaNombre: p.ligaNombre, texto: `${p.local.corto} vs. ${p.visitante.corto}` });
  const primero = (juegos, liga, desdeMs) => juegos.map((g) => partidoDe(g, liga)).filter((p) => p?.estado === 'previa' && Date.parse(p.inicio) >= desdeMs).sort((a, b) => a.inicio.localeCompare(b.inicio))[0] ?? null;
  const menor = (xs) => xs.filter(Boolean).sort((a, b) => a.inicio.localeCompare(b.inicio))[0] ?? null;

  // El calendario que trae el scoreboard dice qué días hay partidos; las copas y las ligas sin calendario, por meses.
  async function proximoEspn(ligas, fin, limite, suave) {
    const cal = (await mapLimit(ligas, 4, (l) => suave(async () => {
      const url = `${SITIO}/${l.sport}/${l.espn}/scoreboard`, c = (await F.fetchJson(`${url}?dates=${diaFuente(l.id, fin - 1)}&limit=300`, TTL.board))?.leagues?.[0]?.calendar ?? [];
      const uno = c.find((d) => typeof d === 'string' && d.slice(0, 10).replaceAll('-', '') >= diaFuente(l.id, fin) && Date.parse(d) < limite);
      const ronda = c.flatMap((d) => d?.entries ?? []).find((e) => Date.parse(e.endDate) > fin);
      return { l, url, dia: uno?.slice(0, 10).replaceAll('-', '') ?? null, piso: Math.max(fin, Date.parse(ronda?.startDate) || 0) };
    }))).filter(Boolean);
    let mejor = null;
    for (const x of cal.filter((y) => y.dia).sort((a, b) => a.dia.localeCompare(b.dia))) {
      if (mejor && x.dia > diaFuente(x.l.id, Date.parse(mejor.inicio))) break;
      mejor = menor([mejor, await suave(async () => primero(await F.getGames(x.l.id, x.dia), x.l.id, fin))]);
    }
    await mapLimit(cal.filter((y) => !y.dia), 3, (x) => suave(async () => {
      const hasta = () => (mejor ? Date.parse(mejor.inicio) : limite);
      for (let d = new Date(x.piso); d < hasta(); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
        const p = primero(normScoreboard(await F.fetchJson(`${x.url}?dates=${iso(+d).slice(0, 7).replace('-', '')}&limit=300`, TTL.sched), x.l.id), x.l.id, fin);
        if (p) { if (Date.parse(p.inicio) < limite) mejor = menor([mejor, p]); break; }
      }
    }));
    return mejor && proximoDe(mejor);
  }
  async function proximoEuro(ligas, fin, limite, suave) {
    const uno = async (l) => { for (let t = fin; t < limite; t += DIA) { const p = primero(await F.getGames(l.id, ymd(t)), l.id, fin); if (p) return p; } return null; };
    const p = menor(await Promise.all(ligas.map((l) => suave(() => uno(l)))));
    return p && proximoDe(p);
  }
  // ATP y WTA: los cuadros de ESPN salen semanas antes, primero sin nombres: si no hay partido con dos jugadores, el torneo
  // (sinHora: es el día, la hora no se sabe). Challenger y WTA 125: LiveScore, día por día, sin pasar de lo ya encontrado.
  async function proximoTenis(ligas, fin, limite, suave) {
    let mejor = null;
    for (const dias_ of [14, BUSCA_DIAS]) {
      const tope = Math.min(limite, fin + dias_ * DIA);
      const xs = await Promise.all(ligas.filter((l) => l.espn).map((l) => suave(async () => {
        const cuerpo = await F.fetchJson(`${SITIO}/tennis/${l.espn}/scoreboard?dates=${ymd(fin)}-${ymd(tope)}`, TTL.sched), cuadro = l.id === 'wta' ? 'womens-singles' : 'mens-singles';
        const partido = primero(cuadroTenis(cuerpo, l.id).map((m) => tennisGame(m, new Map(), l.id)), l.id, fin);
        const torneo = menor((cuerpo?.events ?? []).map((ev) => { const t = Date.parse((ev.groupings ?? []).find((g) => g.grouping?.slug === cuadro)?.competitions?.map((c) => c.date).sort()[0]); return t >= fin ? { inicio: iso(t), liga: l.id, ligaNombre: nombreLiga(l.id), texto: nombreTorneo(ev.name), sinHora: true } : null; }));
        return torneo && partido && diaBogota(Date.parse(torneo.inicio)) < diaBogota(Date.parse(partido.inicio)) ? torneo : partido ? proximoDe(partido) : torneo;
      })));
      if ((mejor = menor(xs)) || tope === limite) break;
    }
    const otras = ligas.filter((l) => !l.espn);
    for (let t = fin, n = 0; otras.length && n < 14 && t < (mejor ? Date.parse(mejor.inicio) : limite); t += DIA, n++) {
      const p = menor(await Promise.all(otras.map((l) => suave(async () => primero((await F.tennisDay(l.id, conGuiones(ymd(t)))).map((m) => tennisGame(m, new Map(), l.id)), l.id, fin)))));
      if (p) { mejor = menor([mejor, proximoDe(p)]); break; }
    }
    return mejor;
  }
  /** El siguiente partido real después de fin, buscando hasta 30 días. Se guarda 6 h: cambia poco y cuesta varias consultas. */
  function buscaProximo(deporte, ligas, fin, { db, now }) {
    const k = `app2:proximo:${ligas.length === 1 ? ligas[0] : deporte}:${ymd(fin)}`, hit = proximos.get(k);
    if (hit && now - hit.at < PROXIMO_MS) return hit.promesa;
    const limite = now + BUSCA_DIAS * DIA, ls = ligas.map(leagueById);
    const promesa = (async () => {
      const l2 = db && await db.cacheGet(k).catch(() => null);
      if (l2) return l2.proximo;
      let falla = null; // una liga caída no tumba a las demás, pero lo que salga sin ella no se guarda
      const suave = (fn) => fn().catch((e) => { falla = e; return null; });
      const euro = ls.filter((l) => l.src), espn = ls.filter((l) => !l.src);
      const proximo = deporte === 'tenis' ? await proximoTenis(ls, fin, limite, suave) : menor(await Promise.all([espn.length ? proximoEspn(espn, fin, limite, suave) : null, euro.length ? proximoEuro(euro, fin, limite, suave) : null]));
      if (falla) { proximos.delete(k); if (!proximo) throw falla; return proximo; }
      if (db) await db.cacheSet(k, { proximo }, PROXIMO_MS / 1000).catch(() => {});
      return proximo;
    })();
    recuerda(proximos, k, { at: now, promesa }, 60);
    promesa.catch(() => proximos.delete(k));
    return promesa;
  }
  /** Por deporte: el próximo de lo que ya se cargó o, si no queda nada por jugar, el siguiente del calendario. */
  async function losProximos(lista, ligas, fin, { db, now, queda }) {
    let parcial = false;
    const out = Object.fromEntries(await Promise.all(DEPORTES.map(async (d) => {
      const suyas = ligas.filter((l) => deporteDe(l) === d), cerca = lista.find(({ p }) => p.deporte === d && p.estado === 'previa' && Date.parse(p.inicio) > now);
      if (cerca || !suyas.length) return [d, cerca ? proximoDe(cerca.p) : null];
      const r = await dentro(buscaProximo(d, suyas, fin, { db, now }), Math.max(400, queda()));
      if (!r.ok) { parcial = true; if (r.error) console.error(`cartelera, próximo de ${d}:`, r.error.message); }
      return [d, r.v ?? null];
    })));
    return { proximos: out, parcial };
  }

  const TODAS = LEAGUES.map((l) => l.id);
  const filtradas = (q) => {
    const dep = q('deporte', /^(futbol|basket|tenis|mesa)$/), liga = q('liga', /^[a-z0-9]{2,14}$/);
    if (liga && !leagueById(liga)) throw httpError(400, 'Liga inválida');
    return TODAS.filter((l) => (!dep || deporteDe(l) === dep) && (!liga || l === liga));
  };

  async function jugadas({ db, now, plazo }) {
    const ini = inicioDia(now), fin = ini + 2 * DIA;
    const [pan, star] = await Promise.all([panorama({ ligas: TODAS, ini, fin, db, now, plazo }), estrellas(db)]);
    const pr = await losProximos(pan.lista, TODAS, fin, { db, now, queda: pan.queda });
    const js = pan.lista.filter(({ p }) => p.estado === 'previa' && Date.parse(p.inicio) > now).flatMap(({ p, c }) => jugadasDe(p, c, now, star.de.get(p.clave)).slice(0, 1));
    // n = jugadas que recomendamos; hoy = partidos de hoy, los haya jugada o no (vivos: los que van andando). Cero jugadas no es «hoy no hay partidos».
    const deHoy = (d) => pan.lista.filter(({ p }) => p.deporte === d && p.estado !== 'aplazado' && Date.parse(p.inicio) < ini + DIA), vivos = (l) => l.filter(({ p }) => p.estado === 'vivo').length;
    return { jugadas: mezcla(js), deportes: Object.fromEntries(DEPORTES.map((d) => [d, { n: js.filter((j) => j.deporte === d).length, hoy: deHoy(d).length, vivos: vivos(deHoy(d)), proximo: pr.proximos[d] }])),
      ...(star.lista.length && { estrellas: star.lista }), ...((pan.parcial || pr.parcial) && { parcial: true }) };
  }

  async function partidos({ q, db, now, plazo }) {
    const ligas = filtradas(q), n = Number(q('dias', /^[0-6]$/) ?? 2), ini = inicioDia(now), fin = ini + (n + 1) * DIA;
    const [pan, star] = await Promise.all([panorama({ ligas, ini, fin, db, now, plazo }), estrellas(db)]);
    const pr = await losProximos(pan.lista, ligas, fin, { db, now, queda: pan.queda });
    return { partidos: recorta(pan.lista, now).map(({ p, c }) => conCalculo(p, c, now, star.de.get(p.clave))), proximos: pr.proximos, ...((pan.parcial || pr.parcial) && { parcial: true }) };
  }

  // Fútbol por jugar, con lo de goles de cada partido, para /pronosticos/ambos-marcan y /pronosticos/mas-de-2-5-goles (lib/web):
  // las probabilidades de todos, sin elegir ninguna. La jugada no va: ahí nadie puede deducir cuál es la estrella.
  async function goles({ q, db, now, plazo }) {
    const ligas = TODAS.filter((l) => deporteDe(l) === 'futbol'), ini = inicioDia(now), fin = ini + (Number(q('dias', /^[0-6]$/) ?? 2) + 1) * DIA;
    const pan = await panorama({ ligas, ini, fin, db, now, plazo }), pr = await losProximos(pan.lista, ligas, fin, { db, now, queda: pan.queda });
    const de = (c, key, linea, nombre) => c?.mercados.find((m) => m.key === key && m.linea === linea)?.opciones.find((o) => o.nombre === nombre)?.p ?? null;
    return { partidos: pan.lista.filter(({ p }) => p.estado === 'previa' && Date.parse(p.inicio) > now).map(({ p, c }) => ({ ...p, gana: c?.gana ?? null, marcan: de(c, 'btts', null, 'Sí'), mas25: de(c, 'ou', 2.5, 'Más') })),
      proximo: pr.proximos.futbol, ...((pan.parcial || pr.parcial) && { parcial: true }) };
  }

  // Solo lo que se mueve: se pide cada 15 s. En tenis, sin ranking ni últimos partidos (tennisDay en vez de getTennisGames).
  async function marcadores({ now }) {
    const ini = inicioDia(now), desdeMs = now - ini < 6 * HORA ? now - 6 * HORA : ini, vivos = {}; let parcial = false;
    await mapLimit(TODAS.flatMap((liga) => diasFuente(liga, desdeMs, now + 1).map((dia) => ({ liga, dia }))), 10, async ({ liga, dia }) => {
      const pide = esTenis(liga) ? F.tennisDay(liga, conGuiones(dia)).then((ms) => ms.map((m) => tennisGame(m, new Map(), liga))) : F.getGames(liga, dia);
      const r = await dentro(pide, LIGA_MS);
      if (!r.ok) { parcial = true; return; }
      for (const g of r.v) {
        const p = partidoDe(g, liga);
        if (!p || p.estado === 'previa' || !(Date.parse(p.inicio) >= desdeMs || p.estado === 'vivo')) continue; // de madrugada también lo que empezó anoche y ya acabó
        vivos[p.clave] = { estado: p.estado, detalle: p.detalle, local: p.local.puntos, visitante: p.visitante.puntos, ...(p.sets && { sets: p.sets }) };
      }
    });
    return { vivos, ...(parcial && { parcial: true }) };
  }

  /** El partido tal como lo da la fuente → { p, g, dia } o null si no existe. Si la fuente falla, el error. */
  async function busca(liga, id, now) {
    const noEsta = (e) => { if (e.status === 404 || e.status === 400 || / 400$/.test(e.message)) return null; throw e; }; // ESPN contesta 400 a un id que no es suyo
    if (!esTenis(liga)) {
      const r = await dentro(F.getEvent(liga, id).catch(noEsta), BUSCA_MS); if (!r.ok) throw r.error ?? httpError(503, 'La fuente del partido está lenta. Intenta de nuevo en un momento.');
      const g = r.v, p = partidoDe(g, liga); return p && { p, g, dia: diaFuente(liga, Date.parse(p.inicio)) };
    }
    // El tenis se busca por día: hoy, los dos que siguen y ayer; si no, en el historial del circuito (lib/markets.mjs).
    const fallas = [];
    const cerca = await Promise.all([0, 1, 2, -1].map((n) => ymd(now + n * DIA)).map(async (dia) => ({ dia, g: (await juegosDe(liga, dia).catch((e) => { fallas.push(e); return []; })).find((x) => String(x.id) === id) })));
    const hit = cerca.find((x) => x.g);
    if (hit) { const p = partidoDe(hit.g, liga); return p && { p, ...hit }; }
    if (fallas.length) throw fallas[0];
    const r = await F.getMarkets(liga, { game: id, date: ymd(now), now }).catch(noEsta), p = partidoDe(r?.data?.game, liga);
    return p && { p, g: r.data.game, dia: diaFuente(liga, Date.parse(p.inicio)) };
  }
  // El cálculo de un partido es el de su día completo: así la cifra es la misma aquí y en las listas.
  async function calculoUno({ p, dia }, { db, now, queda }) {
    const juegos = await dentro(juegosDe(p.liga, dia), queda());
    if (!juegos.ok) return { c: util(dias.get(`${p.liga}|${dia}`)?.partidos[p.id], p, now), tarde: true };
    const { v, nuevo } = await calculo(p.liga, dia, juegos.v, { db, now, queda }), h = nuevo && await dentro(nuevo, queda());
    return { c: util((h?.ok ? h.v : v)?.partidos[p.id], p, now), tarde: !!h && !h.ok };
  }
  /** Bajas, forma, números y tramos: cambian poco y cuestan media docena de consultas; completos se guardan 30 min. */
  async function contexto({ p, g }, { db, now, ya }) {
    if (p.deporte === 'tenis') return { ...VACIO, forma: { local: formaTenis(g.home), visitante: formaTenis(g.away) } };
    const k = `app2:contexto:${p.clave}`, l2 = db && p.estado !== 'vivo' ? await db.cacheGet(k).catch(() => null) : null;
    if (l2) return l2;
    const [d, m] = await Promise.all([ya(F.getGame(p.liga, p.id)), leagueById(p.liga).espn ? ya(F.getMicro(p.liga, p.id, { now })) : null]);
    const x = { ...contextoDe(d.v), ...(m?.ok && { tramos: tramosDe(m.v) }), ...(d.v?.entreEllos?.length && { entreEllos: d.v.entreEllos.map((y) => ({ fecha: iso(y.t), local: y.sets[0], visitante: y.sets[1] })) }) };
    if (db && d.ok && (!m || m.ok)) await db.cacheSet(k, x, CONTEXTO_S).catch(() => {});
    return d.ok ? x : { ...x, incompleto: true };
  }

  async function partido({ q, db, now }) {
    const liga = q('liga', /^[a-z0-9]{2,14}$/, true), id = q('id', /^(ls)?\d{1,12}$/, true), tope = Date.now() + PLAZO, queda = () => tope - Date.now();
    if (!leagueById(liga)) throw httpError(400, 'Liga inválida');
    const x = await busca(liga, id, now);
    if (!x) throw httpError(404, 'No encontramos ese partido');
    const { p, g } = x, tenis = p.deporte === 'tenis', { espn } = leagueById(liga), ya = (promesa) => dentro(promesa, queda());
    const [{ c, tarde }, { incompleto, ...ctx }, vivo, elo, star] = await Promise.all([
      calculoUno(x, { db, now, queda }), contexto(x, { db, now, ya }), p.estado === 'vivo' && espn && !tenis ? ya(F.getLiveGame(liga, id)) : null, tenis && espn ? ya(F.tourElo(liga)) : null, estrellas(db),
    ]);
    const fuerza = (t) => { const r = elo?.ok && elo.v.rid?.(t); return r ? fuerzaEn(ratingOf(elo.v.ratings, r), g.surface ?? 'hard') : null; };
    const rango = c && p.estado === 'previa' ? rangoDe(leagueById(liga).sport, liga, c.mercados) : null; // entre cuánto y cuánto termina 8 de cada 10 veces
    const tiempos = c && p.estado === 'previa' && p.deporte === 'futbol' ? mitadesDe(liga, c.mercados) : null; // descanso, descanso/final, quién marca primero
    return { ...conCalculo(p, c, now, star.de.get(p.clave)), ...(c?.fuentes && { fuentes: c.fuentes }), mercados: c ? mercadosDe(c, p, now) : [], leida: vigente(c, p, now) ? c.leida : null, ...(rango && { rango }), ...(tiempos && { tiempos }), ...(vivo?.ok && { vivo: vivoDe(vivo.v, p, c) }), contexto: ctx,
      ...(tenis && p.estado === 'vivo' && { vivo: { detalle: p.detalle, enVivo: enVivoDe(liga, { sets: p.sets ?? [], bestOf: g.bestOf ?? 3, tournament: g.tournament }, antesDeApp(c)) } }),
      ...(tenis && { tenis: { superficie: p.superficie, elo: { local: fuerza(g.home), visitante: fuerza(g.away) }, ronda: g.round ?? null, mejorDe: g.bestOf ?? null } }),
      ...((tarde || incompleto || (vivo && !vivo.ok)) && { parcial: true }) };
  }

  /** Dos a cinco jugadas del mismo partido → cuánto vale la combinada. jugadas: 'mercado:k:línea' separadas por comas (k = posición de
   *  la opción en su mercado; línea vacía si no tiene). p null: hay un mercado que no sale del marcador, y no se da número. */
  async function combina({ q, db, now }) {
    const liga = q('liga', /^[a-z0-9]{2,14}$/, true), id = q('id', /^(ls)?\d{1,12}$/, true), tope = Date.now() + PLAZO;
    const pedidas = [...new Set(q('jugadas', /^[a-z0-9_]{2,16}:\d{1,2}:(-?\d{1,3}(\.\d{1,2})?)?(,[a-z0-9_]{2,16}:\d{1,2}:(-?\d{1,3}(\.\d{1,2})?)?){1,4}$/, true).split(','))];
    if (!leagueById(liga)) throw httpError(400, 'Liga inválida');
    const x = await busca(liga, id, now);
    if (!x) throw httpError(404, 'No encontramos ese partido');
    if (x.p.estado !== 'previa' || Date.parse(x.p.inicio) <= now) throw httpError(409, 'Ese partido ya empezó');
    const { c, tarde } = await calculoUno(x, { db, now, queda: () => tope - Date.now() });
    if (!c) return { p: null, jugadas: [], nota: 'Todavía no tenemos números de este partido.', ...(tarde && { parcial: true }) };
    const js = pedidas.map((t) => {
      const [key, k, l] = t.split(':'), linea = l === '' ? null : Number(l), o = c.mercados.find((m) => m.key === key && m.opciones[k]?.linea === linea)?.opciones[k];
      if (!o) throw httpError(400, 'Esa jugada ya no está en el partido');
      return { key, lado: ladoDe(key, o.nombre, Number(k)), linea, nombre: o.nombre, p: o.p, texto: o.texto };
    });
    if (js.length < 2) throw httpError(400, 'Escoge al menos dos jugadas distintas');
    const { sport } = leagueById(liga), r = conjunta(sport, celdasDe(sport, liga, c.mercados), js), jugadas = js.map(({ texto, p }) => ({ texto, p }));
    if (!r) return { p: null, jugadas, nota: 'Con una de esas jugadas todavía no sabemos cuánto cambia la probabilidad de las otras.' };
    if (r.p < 1e-4) return { p: null, jugadas, imposible: true, nota: 'No se pueden dar las dos a la vez.' };
    const p = Math.min(0.9999, r.p);
    return { p: r4(p), vale: vale(p), desde: desde(p), porSeparado: r4(r.producto), jugadas, nota: notaDe(p, r.producto), ...(tarde && { parcial: true }) };
  }

  // Cuánto vale la copia guardada de un partido (segundos): andando, nada; antes de empezar, poco, menos mientras más cerca y nada pasada la hora; terminado, bastante.
  const vidaPartido = (p, now) => { const falta = (Date.parse(p.inicio) - now) / 1000; return p.estado === 'final' ? { fresca: 3600, sirve: 3 * 3600 } : p.estado === 'previa' && falta > 0 ? { fresca: 90, sirve: Math.min(600, falta) } : { fresca: 0, sirve: 0 }; };

  /** [Jugada] de lo que empieza en las próximas 36 h: todas las de cada partido, una por mercado y la mejor primero. Para
   *  trabajos del servidor (la jugada estrella, los avisos): incluye el partido de la estrella; no se manda a la pantalla. */
  async function todasLasJugadas({ db = null, now = Date.now(), plazo = 25_000 } = {}) {
    const { lista } = await panorama({ ligas: TODAS, ini: now, fin: now + 36 * HORA, db, now, plazo });
    return lista.filter(({ p }) => p.estado === 'previa' && Date.parse(p.inicio) > now).flatMap(({ p, c }) => jugadasDe(p, c, now));
  }
  /** Partido con su inicio, estado y equipos reales (y gana, si alcanza a estar), o null si no existe. Nunca trae la jugada.
   *  Si la fuente no responde, lanza: quien acepta una predicción debe pedir que lo intenten de nuevo. */
  async function partidoLigero({ liga, id, db = null, now = Date.now() }) {
    if (!leagueById(liga) || !/^(ls)?\d{1,12}$/.test(String(id ?? ''))) return null;
    const x = await busca(liga, String(id), now);
    if (!x) return null;
    const tope = Date.now() + PLAZO, { c } = x.p.estado === 'aplazado' ? {} : await calculoUno(x, { db, now, queda: () => tope - Date.now() }).catch(() => ({}));
    return { ...x.p, gana: c?.gana ?? null };
  }

  return { todasLasJugadas, partidoLigero, rutas: {
    jugadas: { cdn: 60, l2: 120, tibio: true, armar: jugadas },
    partidos: { params: ['deporte', 'liga', 'dias'], cdn: 60, l2: 120, tibio: true, armar: partidos },
    goles: { params: ['dias'], cdn: 300, l2: 900, armar: goles },
    marcadores: { cdn: 15, l2: 0, armar: marcadores },
    partido: { params: ['liga', 'id'], cdn: 30, l2: 90, vida: vidaPartido, armar: partido },
    combina: { params: ['liga', 'id', 'jugadas'], cdn: 60, l2: 0, armar: combina },
  } };
}
export const { rutas, todasLasJugadas, partidoLigero } = cartelera();

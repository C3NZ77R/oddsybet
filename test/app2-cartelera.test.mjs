// Cartelera de Oddsy 2.0 (lib/app2/cartelera.mjs) sin red: fuentes, base y hora de mentira; el motor de jugadas (picksOf,
// valueOf) y el cruce con Betano son los de verdad.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculoDe, cartelera, contextoDe, detalleDe, estadoDe, gana100, partidoDe } from '../lib/app2/cartelera.mjs';
import { dudaBetano } from '../lib/ancla.mjs';
import { equipoDe, textoJugada } from '../lib/app2/comun.mjs';
import { gameFor, priceFor } from '../public/betano.js';
import { marketsFor } from '../lib/markets.mjs';

const H = 3_600_000, NOW = Date.parse('2026-12-27T15:00:00Z'); // 10:00 en Bogotá
const en = (h) => new Date(NOW + h * H).toISOString();
const q = (p = {}) => (n, rx, oblig) => { const v = p[n] ?? null; if (v == null) { if (oblig) throw Object.assign(new Error('falta'), { status: 400 }); return null; } if (rx && !rx.test(v)) throw Object.assign(new Error('mal'), { status: 400 }); return v; };
const lado = (id, name, x = {}) => ({ id: String(id), name, abbr: name.slice(0, 3).toUpperCase(), color: '#112233', record: '1-0', score: null, ...x });
const juego = (league, id, start, home, away, status = { state: 'pre', detail: null, name: 'STATUS_SCHEDULED' }) => ({ id: String(id), league, start, status, home, away });
const sel = (name, p, x = {}) => ({ name, p, oddsy: Math.round(100 / p) / 100, ...x });

// Un mundo con un partido de cada deporte. El motor devuelve lo que devolvería getMarkets, ya con la cuota leída (priceFor).
const NBA = juego('nba', 101, en(5), lado(8, 'Detroit Pistons'), lado(14, 'Miami Heat'));
const EPL = juego('epl', 201, en(3), lado(388, 'Coventry City'), lado(363, 'Chelsea FC'));
const ATP = { ...juego('atp', 301, en(7), lado(3, 'Jannik Sinner', { abbr: 'J. Sinner', record: '#2', last5: [{ won: true, opp: 'Alex Michelsen', score: '6-4 6-4', date: en(-48), tour: 'Brisbane International presented by ANZ', surface: 'hard' }] }), lado(4, 'Zhizhen Zhang', { abbr: 'Z. Zhang', record: null, last5: [] }), { state: 'pre', detail: null }), tournament: 'Brisbane International presented by ANZ', surface: 'hard', round: 'Final', bestOf: 3 };
const MERCADOS = {
  101: { x: { mkt: 1, few: 0, abs: 0 }, lineAt: NOW, markets: [
    { key: 'ml', label: 'Ganador', selections: [sel('Local', 0.62004, { pModel: 0.64 }), sel('Visitante', 0.37996)] },
    { key: 'spread', label: 'Hándicap local -4.5', selections: [sel('Local', 0.51, { line: -4.5 }), sel('Visitante', 0.49, { line: 4.5 })] },
    { key: 'ou', label: 'Total de puntos 221.5', selections: [sel('Más', 0.44, { line: 221.5 }), sel('Menos', 0.56, { line: 221.5 })] }] },
  201: { x: { mkt: 1, few: 0, abs: 0 }, lineAt: NOW, markets: [
    { key: '1x2', label: 'Resultado (1X2)', selections: [sel('Local', 0.20202), sel('Empate', 0.22082), sel('Visitante', 0.57716)] },
    { key: 'dc', label: 'Doble oportunidad', selections: [sel('Local o empate', 0.42284), sel('Local o visitante', 0.77918), sel('Empate o visitante', 0.79798)] },
    { key: 'btts', label: 'Ambos marcan', selections: [sel('Sí', 0.5877), sel('No', 0.4123)] }] },
  301: { x: { few: 0, abs: 0 }, markets: [
    { key: 'ml', label: 'Ganador', selections: [sel('J. Sinner', 0.7), sel('Z. Zhang', 0.3)] },
    { key: 'games_hcp', label: 'Hándicap de games J. Sinner -3.5', selections: [sel('J. Sinner', 0.52, { line: -3.5 }), sel('Z. Zhang', 0.48, { line: 3.5 })] },
    { key: 'win_set', label: 'Z. Zhang gana al menos un set', selections: [sel('Sí', 0.55), sel('No', 0.45)] }] },
};
const LEE = { t: Date.parse(EPL.start), teams: ['Coventry City', 'Chelsea FC'], ml: [4.5, 4.15, 1.85], btts: [1.6, 2.25], ou: [], at: NOW - 10 * 60_000 };
const motor = (book, now) => (g) => {
  const r = structuredClone(MERCADOS[g.id]); if (!r) return { gameId: g.id, x: {}, markets: [] };
  const hit = gameFor(book, g), fresh = !!hit && now - hit.g.at < 6 * H;
  if (fresh) for (const m of r.markets) for (const s of m.selections) { const b = priceFor(hit, m, s); if (b != null) s.betano = b; }
  return { gameId: g.id, ...r, ...(book && { betano: hit ? { at: hit.g.at, fresh } : null }) };
};
/** fuentes de mentira: juegos por liga; lo que no está no tiene partidos. */
function mundo({ juegos = [NBA, EPL, ATP], book = null, sobre = {}, plazo } = {}) {
  const dia = (iso) => new Date(Date.parse(iso) - 5 * H).toISOString().slice(0, 10).replaceAll('-', ''), pedidos = [];
  const de = async (liga, d) => { pedidos.push(`${liga} ${d}`); return juegos.filter((g) => g.league === liga && dia(g.start) === d); };
  const F = { getGames: de, getTennisGames: de, tennisDay: (liga, d) => de(liga, d.replaceAll('-', '')), loadReads: async () => book ?? { games: [] }, currentModel: async () => null, tourElo: async () => ({ ratings: new Map(), rid: () => null }),
    getMarkets: async (liga, { date, game, book: b, now }) => { const gs = game ? [] : await de(liga, date); return { data: game ? null : gs.map(motor(b, now)) }; },
    getEvent: async (liga, id) => juegos.find((g) => g.league === liga && g.id === id) ?? (() => { throw Object.assign(new Error('no'), { status: 404 }); })(),
    getGame: async (liga, id) => juegos.find((g) => g.league === liga && g.id === id), getMicro: async () => { throw new Error('sin tramos'); }, getLiveGame: async () => null, fetchJson: async () => ({ leagues: [{ calendar: [] }], events: [] }), ...sobre };
  return { ...cartelera(F, plazo ? { plazo } : {}), pedidos };
}
const base = (estrellas = null, x = {}) => { const l2 = new Map(); return { l2, cacheGet: async (k) => l2.get(k) ?? null, cacheSet: async (k, v) => { l2.set(k, structuredClone(v)); }, rest: async (r) => { assert.match(r, /^oddsy_stars\?status=eq\.pendiente/); if (!estrellas) throw new Error('relation "oddsy_stars" does not exist'); return estrellas; }, ...x }; };
const sinRotos = (x, ruta = '') => { if (typeof x === 'number') assert.ok(Number.isFinite(x), ruta); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (['p', 'pModelo', 'pApertura'].includes(k) && v != null) assert.ok(v > 0 && v < 1, `${ruta}.${k} = ${v}`); assert.notEqual(v, undefined, `${ruta}.${k}`); sinRotos(v, `${ruta}.${k}`); } };

test('jugadas: la mejor de cada partido, los tres deportes mezclados, con su forma completa', async () => {
  const { rutas } = mundo(), d = await rutas.jugadas.armar({ q: q(), db: null, now: NOW });
  assert.deepEqual(d.jugadas.map((j) => j.deporte), ['futbol', 'basket', 'tenis']);
  assert.equal(d.parcial, undefined);
  sinRotos(d);
  const j = d.jugadas.find((x) => x.deporte === 'basket');
  assert.deepEqual(j, { id: 'nba-101-ml', partido: 'nba-101', liga: 'nba', ligaNombre: j.ligaNombre, deporte: 'basket', inicio: NBA.start,
    local: { id: '8', nombre: 'Detroit Pistons', corto: 'Pistons', abbr: 'DET', color: '#112233', record: '1-0', puntos: null }, visitante: { id: '14', nombre: 'Miami Heat', corto: 'Heat', abbr: 'MIA', color: '#112233', record: '1-0', puntos: null },
    mercado: 'ml', seleccion: 'Local', linea: null, texto: 'Gana Pistons', p: 0.62, vale: 1.61, desde: 1.7, pModelo: 0.64, pApertura: null, casas: { betano: null }, leida: null });
  assert.equal(d.deportes.futbol.n, 1);
  assert.deepEqual(d.deportes.tenis.proximo, { inicio: ATP.start, liga: 'atp', ligaNombre: d.deportes.tenis.proximo.ligaNombre, texto: 'Sinner vs. Zhang' });
});

test('goles: lo de ambos marcan y más de 2.5 de cada partido de fútbol por jugar, sin la jugada', async () => {
  const conTotal = structuredClone(MERCADOS[201]); conTotal.markets.push(...[1.5, 2.5].map((l) => ({ key: 'ou', label: `Total de goles ${l}`, selections: [sel('Más', l === 2.5 ? 0.55 : 0.8, { line: l }), sel('Menos', l === 2.5 ? 0.45 : 0.2, { line: l })] })));
  const { rutas, pedidos } = mundo({ sobre: { getMarkets: async (liga) => ({ data: liga === 'epl' ? [{ gameId: '201', ...conTotal }] : [] }) } }), d = await rutas.goles.armar({ q: q(), db: null, now: NOW });
  assert.deepEqual(d.partidos.map((p) => [p.clave, p.marcan, p.mas25, p.jugada ?? null]), [['epl-201', 0.5877, 0.55, null]]); assert.ok(pedidos.every((p) => !/^(nba|atp|wta)/.test(p)));
  assert.deepEqual((await mundo().rutas.goles.armar({ q: q(), db: null, now: Date.parse(EPL.start) + H })).partidos, []); // ya empezó
  await assert.rejects(rutas.goles.armar({ q: q({ dias: '9' }), db: null, now: NOW }), { status: 400 });
});

test('partidos: gana suma 1 con empate en fútbol, tenis con ranking, torneo y superficie; filtros y parámetros malos', async () => {
  const { rutas, pedidos } = mundo(), d = await rutas.partidos.armar({ q: q(), db: null, now: NOW });
  sinRotos(d);
  assert.deepEqual(d.partidos.map((p) => p.clave), ['epl-201', 'nba-101', 'atp-301'], 'por hora');
  const [f, b, t] = d.partidos;
  assert.deepEqual(f.gana, { local: 0.202, empate: 0.2208, visitante: 0.5772 });
  for (const p of d.partidos) assert.equal(Math.round(Object.values(p.gana).reduce((x, y) => x + y, 0) * 1e4), 1e4);
  assert.equal(b.gana.empate, undefined);
  assert.equal(t.torneo, 'Brisbane International');
  assert.equal(t.superficie, 'cemento');
  assert.equal(t.local.ranking, 2);
  assert.equal(t.visitante.ranking, null);
  assert.equal(t.jugada.texto, 'Gana Sinner');
  assert.equal(t.jugada.seleccion, 'J. Sinner');
  assert.ok(pedidos.length > 40);
  const solo = mundo(), s = await solo.rutas.partidos.armar({ q: q({ deporte: 'basket', dias: '0' }), db: null, now: NOW });
  assert.deepEqual(s.partidos.map((p) => p.clave), ['nba-101']);
  assert.ok(solo.pedidos.every((x) => /^(nba|wnba|euroliga|eurocup) /.test(x)), 'solo pide las ligas del filtro');
  await assert.rejects(rutas.partidos.armar({ q: q({ liga: 'mls' }), db: null, now: NOW }), { status: 400 });
  await assert.rejects(rutas.partidos.armar({ q: q({ dias: '99' }), db: null, now: NOW }), { status: 400 });
});

test('Betano: precio leído con su hora; vencido o sin leer, null', async () => {
  const { rutas } = mundo({ book: { games: [LEE] } }), db = base();
  const f = async (now) => (await rutas.partido.armar({ q: q({ liga: 'epl', id: '201' }), db, now }));
  const a = await f(NOW), res = a.mercados.find((m) => m.key === '1x2');
  assert.deepEqual(res.opciones.map((o) => o.betano), [4.5, 4.15, 1.85]);
  assert.equal(a.leida, new Date(LEE.at).toISOString());
  assert.equal(a.jugada.casas.betano, 1.85, 'paga 1.85 y vale 1.73: es la jugada aunque la doble oportunidad sea más probable');
  assert.equal(a.jugada.mercado, '1x2');
  sinRotos(a);
  // A la hora de la lectura el partido está a menos de 3 h y la lectura ya no vale: sin precio, y la jugada vuelve a ser la más probable.
  const b = await f(NOW + 1.2 * H);
  assert.equal(b.leida, null);
  assert.ok(b.mercados.flatMap((m) => m.opciones).every((o) => o.betano === null));
  assert.equal(b.jugada.mercado, 'dc');
  assert.deepEqual(b.jugada.casas, { betano: null });
});

test('Betano al revés: por posición no vale si contradice lo que se lee por nombre o nuestra cuenta', () => {
  const at = (g) => ({ g: { teams: ['Coventry City', 'Chelsea FC'], ou: [], ...g }, flip: false });
  assert.equal(dudaBetano(at({ ml: [4.5, 4.15, 1.7], dc: [2.12, 1.23, 1.25] }), EPL, 0.26), null);
  assert.equal(dudaBetano(at({ ml: [1.7, 4.15, 4.5], dc: [2.12, 1.23, 1.25] }), EPL), 'posicion', 'la doble oportunidad dice que el favorito es el otro');
  assert.equal(dudaBetano(at({ ml: [1.7, 4.15, 4.5] }), EPL, 0.26), 'posicion', 'nuestra cuenta cuadra solo si se cruzan');
  assert.equal(dudaBetano({ ...at({ ml: [4.5, 4.15, 1.7] }), flip: true }, EPL), 'todo', 'los nombres dicen lo contrario del cruce');
  const tenis = (g) => ({ g: { teams: ['Jannik Sinner', 'Zhizhen Zhang'], ou: [], ...g }, flip: false });
  assert.equal(dudaBetano(tenis({ ml: [1.2, 4.6], gh: [[-5.5, 1.85, 1.9]], s1: [1.3, 3.4] }), ATP, 0.8), null);
  assert.equal(dudaBetano(tenis({ ml: [1.2, 4.6], gh: [[-5.5, 1.85, 1.9]], s1: [3.4, 1.3] }), ATP, 0.8), 'posicion', 'el primer set, al revés');
  // Con duda de posición se borran ganador y primer set; ambos marcan (no depende del lado) queda.
  const book = { games: [{ ...LEE, ml: [1.8, 4.15, 4.5] }] }, c = calculoDe('epl', EPL, motor(book, NOW)(EPL), { book, now: NOW });
  assert.ok(c.mercados.find((m) => m.key === '1x2').opciones.every((o) => o.betano === null));
  assert.deepEqual(c.mercados.find((m) => m.key === 'btts').opciones.map((o) => o.betano), [1.6, 2.25]);
  assert.ok(c.jugadas.every((j) => !j.valor || c.mercados[j.m].key === 'btts'));
});

test('una ventaja demasiado buena es un mal cruce: sin precio', () => {
  const book = { games: [{ ...LEE, ml: [6.5, 4.15, 1.8] }] }, c = calculoDe('epl', EPL, motor(book, NOW)(EPL), { book, now: NOW });
  assert.deepEqual(c.mercados.find((m) => m.key === '1x2').opciones.map((o) => o.betano), [null, 4.15, 1.8]);
});

test('p rota, 0 o 1: esa opción no sale, y un mercado con una sola tampoco', () => {
  const r = { x: {}, markets: [{ key: '1x2', label: 'R', selections: [sel('Local', NaN), sel('Empate', 0.3), sel('Visitante', 0.7)] }, { key: 'ou', label: 'T', selections: [sel('Más', 1, { line: 0.5 }), sel('Menos', 0, { line: 0.5 })] }] };
  const c = calculoDe('epl', EPL, r, { now: NOW });
  assert.equal(c.gana, null);
  assert.deepEqual(c.mercados.map((m) => m.key), ['1x2']);
  sinRotos(c.mercados);
  assert.equal(gana100([0.5, 0]), null);
  assert.deepEqual(gana100([1 / 3, 1 / 3, 1 / 3]), [0.3334, 0.3333, 0.3333]);
});

test('estado y detalle en español, por deporte', () => {
  const e = (league, state, detail, name) => { const g = { league, home: {}, away: {}, status: { state, detail, name } }; return [estadoDe(g), detalleDe(g)]; };
  assert.deepEqual(e('epl', 'in', "67'", 'STATUS_SECOND_HALF'), ['vivo', '67′']);
  assert.deepEqual(e('epl', 'in', "90'+3'", 'STATUS_SECOND_HALF'), ['vivo', '90+3′']);
  assert.deepEqual(e('epl', 'in', 'HT', 'STATUS_HALFTIME'), ['vivo', 'Descanso']);
  assert.deepEqual(e('nba', 'in', '4:12 - 3rd', 'STATUS_IN_PROGRESS'), ['vivo', '3.er cuarto, 4:12']);
  assert.deepEqual(e('nba', 'in', '45.3 - 4th', 'STATUS_IN_PROGRESS'), ['vivo', '4.º cuarto, 45.3']);
  assert.deepEqual(e('nba', 'in', 'End of 1st', 'STATUS_END_PERIOD'), ['vivo', 'Fin del 1.er cuarto']);
  assert.deepEqual(e('nba', 'in', '2:01 - 2OT', 'STATUS_IN_PROGRESS'), ['vivo', '2.ª prórroga, 2:01']);
  assert.deepEqual(e('euroliga', 'in', 'En juego', 'STATUS_IN_PROGRESS'), ['vivo', 'En juego']);
  assert.deepEqual(e('nba', 'post', 'Final/OT', 'STATUS_FINAL'), ['final', 'Con prórroga']);
  assert.deepEqual(e('nba', 'post', 'Final', 'STATUS_FINAL'), ['final', null]);
  assert.deepEqual(e('ucl', 'post', 'FT-Pens', 'STATUS_FINAL_PEN'), ['final', 'Por penales']);
  assert.deepEqual(e('epl', 'post', 'Postponed', 'STATUS_POSTPONED'), ['aplazado', null]);
  const t = (state, detail, a, b) => { const g = { league: 'atp', home: { score: a }, away: { score: b }, status: { state, detail } }; return [estadoDe(g), detalleDe(g)]; };
  assert.deepEqual(t('in', '6-4 3-2', 1, 0), ['vivo', 'Set 2']);
  assert.deepEqual(t('post', '6-4 6-7(5) 6-3', 2, 1), ['final', null]);
  assert.deepEqual(t('post', '6-4 2-1 (ret.)', 1, 0), ['final', 'Por retiro']);
  assert.deepEqual(t('post', null, 0, 0), ['aplazado', null], 'cancelado: nadie ganó un set');
});

test('partidoDe: equipos sin definir o sin hora, fuera; el lado local no se voltea', () => {
  assert.equal(partidoDe({ ...EPL, away: lado(1, 'TBD') }), null);
  assert.equal(partidoDe({ ...EPL, start: null }), null);
  assert.equal(partidoDe({ ...NBA, league: 'mls' }), null);
  assert.equal(partidoDe(NBA).local.nombre, 'Detroit Pistons');
  assert.deepEqual(partidoDe({ ...ATP, status: { state: 'in', detail: '6-7(5) 3-2' }, home: { ...ATP.home, score: 0 }, away: { ...ATP.away, score: 1 } }).sets, [[6, 7], [3, 2]]);
});

test('aplazado: sale marcado y sin jugada', async () => {
  const g = juego('laliga', 202, en(4), lado(83, 'FC Barcelona'), lado(86, 'Real Madrid'), { state: 'post', detail: 'Postponed', name: 'STATUS_POSTPONED' });
  const { rutas } = mundo({ juegos: [g] }), d = await rutas.partidos.armar({ q: q(), db: null, now: NOW });
  assert.equal(d.partidos[0].estado, 'aplazado');
  assert.equal(d.partidos[0].jugada, null);
  assert.deepEqual((await rutas.jugadas.armar({ q: q(), db: null, now: NOW })).jugadas, []);
});

test('una liga caída o lenta: parcial, y lo demás sale', async (t) => {
  t.mock.method(console, 'error', () => {});
  const cae = mundo({ sobre: { getGames: async (l) => { if (l === 'nba') throw new Error('ESPN 403'); return l === 'epl' ? [EPL] : []; } } });
  const d = await cae.rutas.partidos.armar({ q: q(), db: null, now: NOW });
  assert.equal(d.parcial, true);
  assert.deepEqual(d.partidos.map((p) => p.clave), ['epl-201', 'atp-301']);
  // El cálculo que no alcanza: el partido sale sin él, y al siguiente pedido ya está.
  let suelta; const espera = new Promise((ok) => { suelta = ok; });
  const lento = mundo({ plazo: 800, sobre: { getMarkets: async (liga, { book, now }) => { if (liga === 'nba') await espera; return { data: [NBA, EPL, ATP].filter((g) => g.league === liga).map(motor(book, now)) }; } } });
  const a = await lento.rutas.partidos.armar({ q: q({ dias: '0' }), db: null, now: NOW });
  assert.equal(a.parcial, true);
  assert.deepEqual(a.partidos.map((p) => [p.clave, !!p.jugada]), [['epl-201', true], ['nba-101', false], ['atp-301', true]]);
  suelta(); let b; // lo que tarde: con el computador ocupado, unos milisegundos fijos fallaban a veces
  for (let i = 0; i < 50 && (!b || b.parcial); i++) { await new Promise((r) => setTimeout(r, 20)); b = await lento.rutas.partidos.armar({ q: q({ dias: '0' }), db: null, now: NOW }); }
  assert.equal(b.parcial, undefined);
  assert.ok(b.partidos.every((p) => p.jugada));
});

test('la estrella escondida: ni su jugada ni ninguna señal de qué partido es', async () => {
  const pick = { mercado: 'dc', seleccion: 'Empate o visitante', linea: null }, fila = { id: '2026-12-27-futbol', sport: 'soccer', league: 'epl', game_id: '201', game_start: EPL.start, pick };
  const { rutas, todasLasJugadas } = mundo(), db = base([fila]), libre = mundo().rutas;
  const antes = (await libre.partidos.armar({ q: q(), db: null, now: NOW })).partidos.find((x) => x.clave === 'epl-201');
  assert.equal(antes.jugada.mercado, 'dc', 'sin estrella, la mejor es justo esa');
  const d = await rutas.jugadas.armar({ q: q(), db, now: NOW });
  assert.deepEqual(d.jugadas.filter((j) => j.partido === 'epl-201').map((j) => j.mercado), ['btts'], 'sale otra del mismo partido');
  assert.deepEqual(d.estrellas, [{ id: '2026-12-27-futbol', deporte: 'futbol', liga: 'epl', ligaNombre: d.estrellas[0].ligaNombre, inicio: EPL.start }]);
  const p = (await rutas.partidos.armar({ q: q(), db, now: NOW })).partidos.find((x) => x.clave === 'epl-201');
  assert.deepEqual(Object.keys(p), Object.keys(antes), 'la misma forma que cualquier partido');
  assert.equal(p.jugada.mercado, 'btts');
  const u = await rutas.partido.armar({ q: q({ liga: 'epl', id: '201' }), db, now: NOW });
  assert.equal(u.jugada.mercado, 'btts');
  assert.ok(!JSON.stringify([p, u]).includes('estrella'));
  assert.equal(u.mercados.length, 3, 'los mercados van como están');
  assert.ok((await todasLasJugadas({ db, now: NOW })).some((j) => j.id === 'epl-201-dc'), 'el servidor sí la necesita');
  // Otra selección del mismo mercado no es la estrella, otra línea sí; una estrella ilegible no deja salir ninguna de ese partido.
  const con = async (x) => (await mundo().rutas.partidos.armar({ q: q(), db: base([{ ...fila, pick: x }]), now: NOW })).partidos.find((y) => y.clave === 'epl-201').jugada?.mercado ?? null;
  assert.equal(await con({ ...pick, seleccion: 'Local o empate' }), 'dc');
  assert.equal(await con({ ...pick, linea: 1.5 }), 'btts');
  assert.equal(await con(null), null);
  const sin = await rutas.jugadas.armar({ q: q(), db: base(null), now: NOW });
  assert.ok(sin.estrellas, 'si la tabla falla un momento, siguen las últimas que se vieron');
  const nada = await mundo().rutas.jugadas.armar({ q: q(), db: base(null), now: NOW });
  assert.equal(nada.estrellas, undefined);
  assert.equal(nada.jugadas.length, 3, 'si la tabla no existe, sin estrellas');
});

test('ya empezó: se queda lo que dijimos antes, sin precio; si no lo dijimos, nada', async () => {
  const vivo = { ...EPL, status: { state: 'in', detail: "67'", name: 'STATUS_SECOND_HALF' }, home: { ...EPL.home, score: 1 }, away: { ...EPL.away, score: 0 } };
  const db = base(), antes = mundo({ book: { games: [LEE] } });
  await antes.rutas.partidos.armar({ q: q({ liga: 'epl' }), db, now: NOW });
  const otra = mundo({ juegos: [vivo], sobre: { getMarkets: async () => { throw new Error('no se recalcula'); } } }); // otra instancia: lo lee de la base
  const [p] = (await otra.rutas.partidos.armar({ q: q({ liga: 'epl' }), db, now: NOW + 4.2 * H })).partidos;
  assert.deepEqual([p.estado, p.detalle, p.local.puntos], ['vivo', '67′', 1]);
  assert.equal(p.gana.visitante, 0.5772);
  assert.equal(p.jugada.casas.betano, null);
  const [n] = (await mundo({ juegos: [vivo] }).rutas.partidos.armar({ q: q({ liga: 'epl' }), db: null, now: NOW + 4.2 * H })).partidos;
  assert.deepEqual([n.gana, n.jugada], [null, null]);
});

test('la ficha de un partido en juego dice cómo va cada lado ahora, partiendo de lo que dijimos antes; sin eso, null', async () => {
  const mas = { key: 'ou', label: 'Total de goles 2.5', selections: [sel('Más', 0.55, { line: 2.5 }), sel('Menos', 0.45, { line: 2.5 })] };
  const con = { getMarkets: async (liga) => ({ data: [{ gameId: '201', ...MERCADOS[201], markets: [...MERCADOS[201].markets, mas] }, { gameId: '301', ...MERCADOS[301] }].filter((x) => (liga === 'atp') === (x.gameId === '301')) }) };
  const db = base(), antes = mundo({ sobre: con });
  await antes.rutas.partidos.armar({ q: q(), db, now: NOW });
  const status = { state: 'in', detail: "67'", name: 'STATUS_SECOND_HALF' }, epl = { ...EPL, status, home: { ...EPL.home, score: 1 }, away: { ...EPL.away, score: 0 } };
  const atp = { ...ATP, status: { state: 'in', detail: '6-4 2-3' }, home: { ...ATP.home, score: 1 }, away: { ...ATP.away, score: 0 } };
  const L = { ...epl, period: 2, clock: 4020, progress: 67 / 90, winProb: null, players: [], reds: { home: 0, away: 1 } };
  const pide = (liga, id, db) => mundo({ juegos: [epl, atp], sobre: { ...con, getLiveGame: async () => L } }).rutas.partido.armar({ q: q({ liga, id }), db, now: NOW + 4.2 * H });
  const f = (await pide('epl', '201', db)).vivo.enVivo, t = (await pide('atp', '301', db)).vivo;
  assert.equal(f.de, 'Oddsy');
  assert.ok(f.gana.local > 0.75, 'gana 1-0 al 67 con uno más: ' + f.gana.local); // antes del partido, 20 %
  assert.equal(Math.round((f.gana.local + f.gana.empate + f.gana.visitante) * 1000), 1000);
  assert.equal(t.detalle, 'Set 2');
  assert.ok(t.enVivo.gana.local > 0.8 && t.enVivo.set.local < 0.7);
  assert.equal((await pide('epl', '201', null)).vivo.enVivo, null, 'no lo dijimos antes: no se inventa');
});

test('marcadores: solo lo que se juega o acabó hoy, con números y sets', async () => {
  const a = { ...NBA, start: en(-3), status: { state: 'post', detail: 'Final', name: 'STATUS_FINAL' }, home: { ...NBA.home, score: 110 }, away: { ...NBA.away, score: 104 } };
  const m = { id: '301', date: en(-1), tournament: 'X', surface: 'hard', state: 'in', winner: null, sets: [[6, 4], [2, 3]], a: { id: '3', name: 'Jannik Sinner' }, b: { id: '4', name: 'Zhizhen Zhang' } };
  const { rutas } = mundo({ juegos: [a, EPL], sobre: { tennisDay: async (l) => (l === 'atp' ? [m] : []) } });
  const { vivos, parcial } = await rutas.marcadores.armar({ q: q(), db: null, now: NOW });
  assert.equal(parcial, undefined);
  assert.deepEqual(vivos, { 'nba-101': { estado: 'final', detalle: null, local: 110, visitante: 104 }, 'atp-301': { estado: 'vivo', detalle: 'Set 2', local: 1, visitante: 0, sets: [[6, 4], [2, 3]] } });
});

test('jugadas: cuántos partidos hay hoy no es lo mismo que cuántas jugadas; el que va andando cuenta', async () => {
  const vivo = { ...EPL, start: en(-1), status: { state: 'in', detail: '60\'', name: 'STATUS_IN_PROGRESS' } }, manana = { ...NBA, id: '102', start: en(26) };
  const { deportes } = await mundo({ juegos: [vivo, manana] }).rutas.jugadas.armar({ q: q(), db: null, now: NOW });
  assert.deepEqual([deportes.futbol.n, deportes.futbol.hoy, deportes.futbol.vivos], [0, 1, 1]);
  assert.deepEqual([deportes.basket.hoy, deportes.basket.vivos, deportes.tenis.hoy], [0, 0, 0]);
});
test('marcadores: de madrugada también sale lo que empezó anoche y ya acabó', async () => {
  const noche = Date.parse('2026-12-28T05:40:00Z'), g = { ...NBA, start: '2026-12-28T01:00:00Z', status: { state: 'post', detail: 'Final', name: 'STATUS_FINAL' }, home: { ...NBA.home, score: 99 }, away: { ...NBA.away, score: 98 } };
  assert.equal((await mundo({ juegos: [g] }).rutas.marcadores.armar({ q: q(), db: null, now: noche })).vivos['nba-101']?.estado, 'final');
  assert.equal((await mundo({ juegos: [g] }).rutas.marcadores.armar({ q: q(), db: null, now: noche + 10 * H })).vivos['nba-101'], undefined);
});
test('partido: la copia guardada dura según cómo vaya', () => {
  const { vida } = mundo().rutas.partido, v = (estado, h) => vida({ estado, inicio: en(h) }, NOW);
  assert.deepEqual([v('vivo', -1).sirve, v('previa', -0.1).sirve, v('aplazado', 3).sirve], [0, 0, 0]);
  assert.equal(v('previa', 5).sirve, 600); assert.equal(v('previa', 0.05).sirve, 180); assert.ok(v('final', -3).fresca >= 3600);
});

test('partido: ficha de tenis con forma y superficie; el que no existe, 404', async () => {
  const { rutas } = mundo({ sobre: { tourElo: async () => ({ ratings: new Map([['3', { all: 2100, hard: 2150, clay: 2000, grass: 2050, n: 300, ns: { hard: 1, clay: 1, grass: 1 } }]]), rid: (p) => (p.id === '3' ? '3' : null) }) } });
  const d = await rutas.partido.armar({ q: q({ liga: 'atp', id: '301' }), db: null, now: NOW });
  sinRotos(d);
  assert.equal(d.tenis.superficie, 'cemento');
  assert.ok(d.tenis.elo.local > 2000);
  assert.equal(d.tenis.elo.visitante, null);
  assert.deepEqual(d.contexto.forma.local, [{ fecha: en(-48), rival: 'Alex Michelsen', casa: null, marcador: '6-4 6-4', resultado: 'G', torneo: 'Brisbane International', superficie: 'cemento' }]);
  assert.deepEqual(d.mercados.map((m) => m.opciones[0].texto), ['Gana Sinner', 'Sinner −3,5 juegos', 'Zhang gana al menos un set']);
  assert.equal(d.tiempos, undefined); // los dos tiempos son de fútbol
  await assert.rejects(rutas.partido.armar({ q: q({ liga: 'epl', id: '999' }), db: null, now: NOW }), { status: 404 });
});

test('partido: en fútbol trae los dos tiempos, y descanso/final suma el mismo 1X2 publicado; sin total no los inventa', async () => {
  const ficha = async (markets) => (await mundo({ sobre: { getMarkets: async (liga) => ({ data: liga === 'epl' ? [{ ...MERCADOS[201], gameId: '201', markets }] : [] }) } }).rutas.partido.armar({ q: q({ liga: 'epl', id: '201' }), db: null, now: NOW }));
  const ms = marketsFor('soccer', { kind: 'poisson', lh: 1.6, la: 1.1 }), f = await ficha(ms), gana = f.mercados.find((m) => m.key === '1x2').opciones.map((o) => o.p);
  sinRotos(f); for (const [i, k] of ['local', 'empate', 'visitante'].entries()) assert.ok(Math.abs(Object.entries(f.tiempos.descansoFinal).reduce((s, [x, p]) => (x.endsWith('/' + k) ? s + p : s), 0) - gana[i]) < 0.01, 'descanso/final contradice al ' + k);
  assert.equal((await ficha(ms.filter((m) => m.key !== 'ou'))).tiempos, undefined);
});

test('contexto: bajas, forma y números en español', () => {
  const c = contextoDe({ home: { id: '1', name: 'A' }, away: { id: '2', name: 'B' }, injuries: [{ athlete: { name: 'Fulano' }, teamId: '2', teamAbbr: null, status: 'Out', date: '2026-12-04T10:00:00Z' }, { athlete: null, status: 'Out' }],
    lastFive: { home: [{ date: 'x', opp: { abbr: 'CHE' }, home: true, score: '2-1', result: 'W' }], away: [{ date: 'y', opp: { abbr: 'ARS' }, home: false, score: '0-0', result: 'T' }] }, teamStats: { home: [{ label: '% de tiros', display: '0.47' }, { label: 'Puntos', display: '113.2' }], away: [] } });
  assert.deepEqual(c.bajas, [{ jugador: 'Fulano', equipo: 'B', estado: 'Baja', reporte: '2026-12-04T10:00:00Z' }]);
  assert.deepEqual([c.forma.local[0].resultado, c.forma.visitante[0].resultado], ['G', 'E']);
  assert.deepEqual(c.stats.local, [{ label: '% de tiros', valor: '47' }, { label: 'Puntos', valor: '113.2' }]);
});

test('lo próximo: calendario de la liga, copas por meses, y en tenis el torneo si aún no hay cuadro', async () => {
  const PSG = juego('ligue1', 601, '2027-01-09T19:00:00Z', lado(160, 'Paris Saint-Germain'), lado(176, 'Marseille')), pedidos = [];
  const copa = { id: '701', competitions: [{ id: '701', date: '2027-01-05T20:00Z', competitors: [{ homeAway: 'home', id: '1', team: { id: '1', displayName: 'Rayo Majadahonda' } }, { homeAway: 'away', id: '2', team: { id: '2', displayName: 'Atlético Madrid' } }] }], status: { type: { state: 'pre', name: 'STATUS_SCHEDULED' } } };
  const fetchJson = async (u) => {
    pedidos.push(u); const url = new URL(u), d = url.searchParams.get('dates');
    if (/tennis\/atp/.test(u)) return { events: [{ name: 'Brisbane International presented by ANZ', groupings: [{ grouping: { slug: 'mens-singles' }, competitions: [{ id: '1', date: '2027-01-04T05:00Z', competitors: [{ id: '-1' }, { id: '-2' }] }] }] }] };
    if (/tennis/.test(u)) return { events: [] };
    if (/fra\.1/.test(u)) return { leagues: [{ calendar: ['2026-12-20T08:00Z', '2027-01-09T08:00Z', '2027-01-10T08:00Z'] }], events: [] };
    if (/copa_del_rey/.test(u)) return d === '202701' ? { events: [copa] } : { leagues: [{ calendar: [{ entries: [{ startDate: '2026-12-16T08:00Z', endDate: '2027-01-01T07:59Z' }] }] }], events: [] };
    return { leagues: [{ calendar: [] }], events: [] };
  };
  const { rutas } = mundo({ juegos: [NBA, PSG], sobre: { fetchJson } }), db = base(), d = await rutas.jugadas.armar({ q: q(), db, now: NOW });
  assert.equal(d.parcial, undefined);
  assert.equal(d.deportes.basket.proximo.texto, 'Pistons vs. Heat');
  assert.deepEqual([d.deportes.futbol.proximo.liga, d.deportes.futbol.proximo.texto], ['copadelrey', 'Rayo Majadahonda vs. Atlético Madrid'], 'la copa es antes que la liga');
  assert.deepEqual(d.deportes.tenis.proximo, { inicio: '2027-01-04T05:00:00.000Z', liga: 'atp', ligaNombre: d.deportes.tenis.proximo.ligaNombre, texto: 'Brisbane International', sinHora: true });
  const n = pedidos.length;
  const otra = mundo({ juegos: [NBA], sobre: { fetchJson: async () => { throw new Error('no debe pedir'); } } });
  assert.equal((await otra.rutas.jugadas.armar({ q: q(), db, now: NOW + H })).deportes.futbol.proximo.liga, 'copadelrey', 'otra instancia lo lee de la base');
  assert.ok(n < 60);
});

test('todasLasJugadas: 36 h, varias por partido, una por mercado; partidoLigero: lo real y sin jugada', async () => {
  const lejos = { ...EPL, id: '299', start: en(40) }, paso = { ...EPL, id: '298', start: en(-1) }, { todasLasJugadas, partidoLigero } = mundo({ juegos: [NBA, EPL, ATP, lejos, paso] });
  const js = await todasLasJugadas({ now: NOW });
  sinRotos(js);
  assert.deepEqual([...new Set(js.map((j) => j.partido))], ['epl-201', 'nba-101', 'atp-301']);
  assert.ok(js.filter((j) => j.partido === 'epl-201').length >= 2);
  assert.equal(new Set(js.map((j) => j.id)).size, js.length);
  const p = await partidoLigero({ liga: 'epl', id: '201', now: NOW });
  assert.deepEqual([p.clave, p.inicio, p.estado, p.jugada, p.gana.empate], ['epl-201', EPL.start, 'previa', null, 0.2208]);
  assert.equal((await partidoLigero({ liga: 'atp', id: '301', now: NOW })).visitante.nombre, 'Zhizhen Zhang');
  assert.equal(await partidoLigero({ liga: 'epl', id: '999', now: NOW }), null);
  assert.equal(await partidoLigero({ liga: 'mls', id: '1', now: NOW }), null);
  assert.equal(await partidoLigero({ liga: 'epl', id: '1;drop', now: NOW }), null);
  await assert.rejects(mundo({ sobre: { getEvent: async () => { throw Object.assign(new Error('ESPN'), { status: 502 }); } } }).partidoLigero({ liga: 'epl', id: '201', now: NOW }), { status: 502 });
});

test('comun: el tenista por su nombre corto, la línea en 0 y los tiros de esquina', () => {
  const t = (x) => textoJugada({ liga: 'atp', local: 'Jannik Sinner', visitante: 'Zhizhen Zhang', ...x }), f = (x) => textoJugada({ liga: 'epl', local: 'Coventry City', visitante: 'Chelsea FC', ...x });
  assert.equal(t({ key: 'ml', nombre: 'Z. Zhang' }), 'Gana Zhang');
  assert.equal(t({ key: 'sets', nombre: '1-2' }), 'Zhang gana 2-1 en sets');
  assert.equal(t({ key: 'win_set', label: 'J. Sinner gana al menos un set', nombre: 'No' }), 'Sinner no gana ningún set');
  assert.equal(f({ key: 'ah', nombre: 'Visitante', linea: 0 }), 'Gana Chelsea (si empatan, te devuelven)');
  assert.equal(f({ key: 'corners_away_ou', nombre: 'Más', linea: 4.5 }), 'Chelsea: más de 4,5 tiros de esquina');
  assert.equal(f({ key: 'fouls_1x2', nombre: 'Local' }), 'Coventry City: más faltas');
  assert.deepEqual([f({ key: 'ou_t1', nombre: 'Más', linea: 0.5 }), f({ key: 'first_goal', nombre: 'Visitante' }), f({ key: 'first_goal', nombre: 'Ninguno' }), f({ key: 'wtn_home', nombre: 'Sí' }), f({ key: 'wtn_away', nombre: 'No' })],
    ['Más de 0,5 goles en el primer tiempo', 'Chelsea marca primero', 'No hay goles', 'Coventry City gana sin que le marquen', 'Chelsea no gana, o le marcan']);
  assert.equal(equipoDe({ id: 1, name: 'X', score: 'abc' }, 'epl').puntos, null);
});

test('combina: dos jugadas del mismo partido con su número verdadero, sin inventar cuando no se puede', async () => {
  const { rutas } = mundo(), pide = (liga, id, jugadas) => rutas.combina.armar({ q: q({ liga, id, jugadas }), db: null, now: NOW });
  const t = await pide('atp', '301', 'ml:0:,games_hcp:0:-3.5');
  assert.ok(Math.abs(t.p - 0.52) < 0.01, `ganar por 4 games o más es casi siempre ganar: ${t.p}`); assert.equal(t.porSeparado, 0.364); assert.match(t.nota, /Van juntas/);
  assert.equal(t.vale, Math.round(100 / t.p) / 100); assert.ok(t.desde > t.vale); assert.equal(t.jugadas.length, 2);
  const b = await pide('nba', '101', 'ml:0:,ou:0:221.5'); assert.match(b.nota, /multiplicar las cuotas da lo mismo/); assert.ok(Math.abs(b.p - b.porSeparado) < 1e-3);
  assert.equal((await pide('atp', '301', 'ml:0:,ml:1:')).imposible, true);
  assert.equal((await pide('atp', '301', 'ml:0:,win_set:0:')).p, null, 'sin saber de quién es el set no hay número');
  assert.equal((await pide('epl', '201', '1x2:2:,btts:0:')).p, null, 'sin total no se pueden sacar los goles');
  for (const [j, s] of [['ml:0:', 400], ['ml:0:,ml:0:', 400], ['ml:0:,ou:0:200.5', 400]]) await assert.rejects(pide('nba', '101', j), (e) => e.status === s, j);
});

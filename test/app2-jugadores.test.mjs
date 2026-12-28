// Jugadores de Oddsy 2.0 (lib/app2/jugadores.mjs): el armado de la lista y de la ficha, con fuentes de mentira (sin red).
import test from 'node:test';
import assert from 'node:assert/strict';
import { delMarcador, jugador, lados, lineas, minutosDe, repartir, semaforoDe } from '../lib/app2/jugadores.mjs';
import { pedir } from '../lib/app2/index.mjs';

const NOW = Date.parse('2026-12-27T03:00:00Z'); // 26 de diciembre, 10 de la noche en Bogotá
const DIA = 864e5, iso = (ms) => new Date(ms).toISOString();
const qDe = (o) => (n, rx, obligatorio) => { const v = o[n] ?? null; if (v == null) { if (obligatorio) throw Object.assign(new Error(`Falta ${n}`), { status: 400 }); return null; } if (!rx.test(v)) throw Object.assign(new Error(`Parámetro inválido: ${n}`), { status: 400 }); return v; };
const pide = (fn, o, f) => fn({ q: qDe(o), db: null, now: NOW }, f);

const equipo = (id, name, abbr, color) => ({ id, name, abbr, color });
const juego = (id, start, home, away) => ({ id, start, status: { state: 'pre' }, home, away });
const CHE = equipo('363', 'Chelsea', 'CHE', '#144992'), COV = equipo('388', 'Coventry City', 'COV', '#59cbe8'), HOU = equipo('10', 'Houston Rockets', 'HOU', '#ce0e2d'), OKC = equipo('25', 'Oklahoma City Thunder', 'OKC', '#007ac1');
const EPL = juego('401', '2026-12-27T14:00:00.000Z', COV, CHE), NBA = juego('501', '2026-12-27T20:30:00.000Z', HOU, OKC);
const persona = (id, name, t, pos = 'F', jersey = '9') => ({ id, name, short: name, pos, jersey, teamId: t.id, teamAbbr: t.abbr });
const prop = (g, a, stat, kind, line, p, mean, variance) => ['Over', 'Under'].map((side) => ({ id: `${g.id}|${stat}|${a.id}|${line}|${side}`, gameId: g.id, start: g.start, player: a.name, athleteId: a.id, market: stat, stat, line, side, p: side === 'Over' ? p : 1 - p, mean, variance, kind, n: 30 }));
const PALMER = persona('296395', 'Cole Palmer', CHE, 'M', '10'), DURANT = persona('3202', 'Kevin Durant', HOU, 'F', '7'), WILLIAMS = persona('4593803', 'Jalen Williams', OKC, 'G', '8');
// 30 juegos, uno cada dos días hacia atrás desde ayer
const bitacora = (a, stats, n = 30, desde = NOW - DIA) => ({ athlete: a, games: Array.from({ length: n }, (_, i) => ({ eventId: String(9000 + i), date: iso(desde - i * 2 * DIA), season: 2027, opp: { id: OKC.id, abbr: 'OKC' }, home: i % 2 === 0, result: i % 3 ? 'W' : 'L', teamScore: 2, oppScore: 1, minutes: stats(i).min ?? null, stats: stats(i) })) });
const nada = async () => [];
const base = { juegos: nada, props: async () => ({ data: [] }), plantilla: nada, lesiones: nada, log: async () => { throw Object.assign(new Error('ESPN respondió 404'), { status: 404 }); }, equipo: async () => null, equipos: async () => new Map(), alineacion: async () => { throw new Error('sin fila'); }, hoy: async () => null,
  libro: async () => null, mercados: async () => ({ data: [] }), ranking: nada, elo: async () => ({ ratings: new Map() }), forma: async () => ({ singles: [], doubles: [] }), circuito: async () => ({ singles: [], doubles: [] }), nombres: () => ({}) };
const solo = (liga, g) => async (l, d) => (l === liga && d === '20261227' ? [g] : []);
const FUTBOL = { ...base, juegos: solo('epl', EPL), plantilla: async (l, t) => (t === CHE.id ? [PALMER] : []), props: async () => ({ data: [...prop(EPL, PALMER, 'shots', 'count', 2.5, 0.46, 2.6, 2.9), ...prop(EPL, PALMER, 'yc', 'binary', 0.5, 0.2, 0.2, 0.16)] }) };
const libro = (props) => async () => ({ games: [{ t: Date.parse(NBA.start), at: NOW - 6e5, props }] });
const BASKET = { ...base, juegos: solo('nba', NBA), plantilla: async (l, t) => (t === HOU.id ? [DURANT] : [WILLIAMS]),
  props: async () => ({ data: [...prop(NBA, DURANT, 'pts', 'normal', 25.5, 0.5, 25.5, 49), ...prop(NBA, DURANT, 'reb', 'count', 4.5, 0.5, 4.7, 5), ...prop(NBA, WILLIAMS, 'pts', 'normal', 20.5, 0.5, 20.5, 49)] }) };

test('fútbol: líneas con sus palabras y, sin precio de Betano, ni veredicto ni comparación', async () => {
  const d = await pide(lineas, { deporte: 'futbol' }, FUTBOL), l = d.lineas[0];
  assert.deepEqual([d.deporte, d.lineas.length, d.total, d.parcial], ['futbol', 2, 2, undefined]);
  assert.deepEqual(d.ligas, [{ liga: 'epl', ligaNombre: 'Premier League', deporte: 'futbol', n: 2, partidos: 1 }]);
  assert.deepEqual([l.id, l.jid, l.partido, l.stat, l.statNombre, l.linea, l.lado, l.p, l.vale, l.desde], ['epl-296395-shots', '296395', 'epl-401', 'shots', 'remates', 2.5, 'mas', 0.46, 2.17, 2.29]);
  assert.deepEqual([l.jugador, l.dorsal, l.pos, l.equipo, l.rival, l.local, l.visitante, l.color], ['Cole Palmer', '10', 'Volante', 'Chelsea', 'Coventry City', 'Coventry City', 'Chelsea', '#144992']);
  assert.deepEqual(l.casas, { betano: null });
  for (const k of ['pMercado', 'brecha', 'semaforo', 'betanoMas', 'aviso']) assert.ok(!(k in l), k);
});

test('básquet: con las dos cuotas de Betano se elige lado, se le quita su ganancia y se dice qué tan lejos quedamos', async () => {
  const d = await pide(lineas, { deporte: 'basket' }, { ...BASKET, libro: libro({ 'kevindurant|pts': [24.5, 1.9, 1.9], 'kevindurant|reb': [4.5, 3.4, 1.3] }) });
  const pts = d.lineas.find((l) => l.id === 'nba-3202-pts'), reb = d.lineas.find((l) => l.id === 'nba-3202-reb'), otro = d.lineas.find((l) => l.jid === WILLIAMS.id);
  assert.deepEqual([pts.linea, pts.lado, pts.casas.betano, pts.betanoMas, pts.betanoMenos, pts.pMercado], [24.5, 'mas', 1.9, 1.9, 1.9, 0.5]); // se mueve a la línea de Betano
  assert.ok(pts.p > 0.5 && pts.p < 0.6 && Math.abs(pts.brecha - (pts.p - 0.5)) < 1e-9);
  assert.equal(pts.semaforo, 'cerca'); // era 'distinto': con la asimetría de los puntos un punto por encima de la línea ya no vale 6 puntos de probabilidad
  assert.equal(reb.semaforo, 'desconfia'); // creemos 50 % donde Betano dice 28 %
  assert.equal(d.lineas.at(-1), reb, 'lo que no nos creemos va al final');
  assert.equal(otro.casas.betano, null);
  assert.equal(d.leida, iso(NOW - 6e5));
});

test('una sola cuota de Betano no alcanza para comparar: queda sin precio', () => {
  const l = lados(0.6, 1.9, null);
  assert.deepEqual([l.lado, l.casas.betano, 'semaforo' in l], ['mas', null, false]);
  assert.deepEqual([0.05, -0.05, 0.08, -0.1, 0.11, -0.3].map(semaforoDe), ['cerca', 'cerca', 'distinto', 'distinto', 'desconfia', 'desconfia']);
});

test('muchas bajas: el aviso sale en las líneas de ese equipo y en la lista; el que está en duda también', async () => {
  const fuera = (id, status = 'Out') => ({ teamId: OKC.id, teamAbbr: 'OKC', status, athlete: { id, name: `Titular ${id}` } }), log = async (l, id) => bitacora({ id }, () => ({ min: id === '14' ? 6 : 32, pts: 20 }), 30, id === '15' ? NOW - 90 * DIA : NOW - DIA);
  const f = { ...BASKET, log, lesiones: async () => [fuera('11'), fuera('12'), fuera('13'), fuera('14'), fuera('15'), { ...fuera(DURANT.id, 'Day-To-Day'), teamId: HOU.id }] };
  const d = await pide(lineas, { deporte: 'basket' }, f);
  assert.deepEqual(d.bajas, [{ equipo: 'Thunder', partido: 'nba-501', n: 3 }]); // no cuentan el suplente ni el que lleva tres meses fuera
  assert.match(d.lineas.find((l) => l.jid === WILLIAMS.id).aviso, /Thunder tiene 3 bajas/);
  assert.match(d.lineas.find((l) => l.jid === DURANT.id).aviso, /duda/);
  const dos = await pide(lineas, { deporte: 'basket' }, { ...f, lesiones: async () => [fuera('11'), fuera('12')] });
  assert.deepEqual([dos.bajas, dos.lineas.some((l) => l.aviso)], [[], false]);
});

const lado = (id, name, n) => ({ id, name, record: `#${n}`, color: null });
const TENIS = { gameId: '777', game: { id: '777', start: '2026-12-27T15:00:00.000Z', status: { state: 'pre' }, home: lado('2375', 'Alexander Zverev', 1), away: lado('3782', 'Carlos Alcaraz', 3), tournament: 'Brisbane', surface: 'hard', bestOf: 3 }, x: { few: false },
  markets: [{ key: 'ml', selections: [{ name: 'A. Zverev', p: 0.45, betano: 2.4 }, { name: 'C. Alcaraz', p: 0.55, betano: 1.6 }] }, { key: 'win_set', selections: [{ name: 'Sí', p: 0.7 }, { name: 'No', p: 0.3 }] }, { key: 'win_set', selections: [{ name: 'Sí', p: 0.8 }, { name: 'No', p: 0.2 }] }] };
const partido = (i, gano, surface = 'hard') => ({ id: String(100 + i), date: iso(NOW - (i + 1) * 5 * DIA), tournament: 'Un torneo', surface, bestOf: 3, state: 'post', a: { id: '2375', name: 'Alexander Zverev' }, b: { id: String(800 + i), name: `Rival ${'abcdefghijklmnop'[i]}` }, winner: gano ? 'a' : 'b', sets: gano ? [[6, 4], [7, 6, 7, 5]] : [[4, 6], [6, 3], [2, 6]], retired: false });
const CANCHA = { ...base, mercados: async (l, dia) => ({ data: l === 'atp' && dia === '20261227' ? [TENIS] : [] }), ranking: async (t) => (t === 'atp' ? [{ rank: 1, points: 9000, player: { id: '2375', name: 'Alexander Zverev' } }, { rank: 3, points: 7000, player: { id: '3782', name: 'Carlos Alcaraz' } }] : []),
  elo: async () => ({ ratings: new Map([['2375', { all: 2000, hard: 1990, clay: 1900, grass: 1800 }], ['3782', { all: 2050, hard: 1980, clay: 2080, grass: 1990 }]]) }), forma: async () => ({ singles: Array.from({ length: 14 }, (_, i) => partido(i, i % 3 !== 0, i < 9 ? 'hard' : 'clay')).reverse(), doubles: [] }) };

test('tenis: ganar el partido y llevarse un set, siempre dichos por el lado del jugador', async () => {
  const d = await pide(lineas, { deporte: 'tenis' }, CANCHA), z = d.lineas.find((l) => l.id === 'atp-2375-gana'), a = d.lineas.find((l) => l.id === 'atp-3782-set');
  assert.equal(d.lineas.length, 4);
  assert.deepEqual([z.linea, z.lado, z.p, z.casas.betano, z.pMercado, z.ranking, z.rival], [1.5, 'mas', 0.45, 2.4, 0.4, 1, 'Alcaraz']);
  assert.deepEqual([a.linea, a.p, a.casas.betano], [0.5, 0.8, null]);
});

test('tenis en receso: sin líneas, los primeros del ranking para no dejar la pantalla en blanco', async () => {
  const d = await pide(lineas, { deporte: 'tenis' }, { ...CANCHA, mercados: async () => ({ data: [] }) });
  assert.deepEqual([d.lineas.length, d.gente.map((g) => g.jid)], [0, ['2375', '3782']]);
});

test('sin pedir deporte abre en uno con partidos; lo que no es de hoy ni de mañana no entra', async () => {
  assert.equal((await pide(lineas, {}, { ...base, ...BASKET })).deporte, 'basket');
  const mayo = juego('601', '2027-05-08T17:00:00.000Z', HOU, OKC); // ESPN devuelve el primer día de la temporada si hoy no hay
  assert.deepEqual((await pide(lineas, { liga: 'wnba' }, { ...BASKET, juegos: solo('wnba', mayo) })).lineas, []);
});

test('si una liga o un partido no carga, sale lo demás marcado como parcial', async () => {
  const d = await pide(lineas, { deporte: 'futbol' }, { ...FUTBOL, juegos: async (l, dia) => { if (l === 'laliga') throw new Error('ESPN respondió 403'); return FUTBOL.juegos(l, dia); } });
  assert.deepEqual([d.lineas.length, d.parcial], [2, true]);
  const e = await pide(lineas, { deporte: 'futbol' }, { ...FUTBOL, props: async () => { throw new Error('ESPN respondió 502'); } });
  assert.deepEqual([e.lineas.length, e.parcial, e.partidos.length], [0, true, 1]);
});

test('la lista pesa poco y aun así salen todos los jugadores, primero los que tienen precio', async () => {
  const l = (await pide(lineas, { deporte: 'basket' }, BASKET)).lineas[0], muchas = Array.from({ length: 180 }, (_, j) => ['pts', 'reb', 'ast', 'stl', 'blk', 'to'].map((stat, k) => ({ ...l, id: `nba-${j}-${stat}`, jid: String(j), stat, casas: { betano: j < 5 ? 1.9 : null }, ...(j < 5 && { semaforo: k ? 'cerca' : 'desconfia', brecha: 0.2 }) }))).flat();
  const r = repartir(muchas), peso = Buffer.byteLength(JSON.stringify(r));
  assert.ok(peso <= 150_000 && peso > 100_000, String(peso));
  assert.equal(new Set(r.map((x) => x.jid)).size, 180);
  assert.equal(r.filter((x) => x.casas.betano && x.semaforo === 'cerca').length, 25);
  assert.ok(r.slice(0, 25).every((x) => x.semaforo === 'cerca') && r.slice(-5).every((x) => x.semaforo === 'desconfia' || !x.casas.betano));
});

test('ficha del futbolista: sus últimos juegos con minutos, y la misma línea de la lista', async () => {
  const ev = { id: EPL.id, date: EPL.start, competitions: [{ competitors: [{ homeAway: 'home', team: { id: '388', displayName: 'Coventry City', abbreviation: 'COV' } }, { homeAway: 'away', team: { id: '363', displayName: 'Chelsea', abbreviation: 'CHE' } }] }] };
  const f = { ...FUTBOL, log: async () => bitacora(PALMER, (i) => ({ shots: i % 5, sot: i % 2, goals: 0, assists: 0, yc: i === 3 ? 1 : 0, rc: i === 2 ? 1 : 0, fc: 1, fs: 2 })), equipo: async () => ({ displayName: 'Chelsea', abbreviation: 'CHE', color: '144992', nextEvent: [ev] }), alineacion: async () => ({ starter: true, subbedOut: { didSub: true, clock: { displayValue: "72'" } } }) };
  const d = await pide(jugador, { liga: 'epl', id: '296395' }, f), C = (k) => d.columnas.indexOf(k);
  assert.deepEqual([d.nombre, d.equipo, d.pos, d.proximo.partido, d.proximo.casa, d.proximo.rival], ['Cole Palmer', 'Chelsea', 'Volante', 'epl-401', false, 'Coventry City']);
  assert.equal(d.juegos.length, 30);
  assert.deepEqual([d.juegos[0][C('min')], d.juegos[2][C('min')], d.juegos[20][C('min')]], [72, null, null]); // con roja no se sabe; los viejos no se piden
  assert.equal(d.juegos[4][C('shots')], 4);
  assert.ok(!d.stats.some((s) => s.stat === 'goals'), 'lo que nunca hizo no se ofrece');
  const l = d.lineas.find((x) => x.stat === 'shots'), s = d.stats.find((x) => x.stat === 'shots');
  assert.equal(l.linea, s.linea);
  assert.ok(l.p > 0 && l.p < 1 && l.casas.betano === null && s.media > 0 && s.varianza > 0);
});

test('ficha de la NBA: si falta un titular, sus compañeros suben como en la lista del partido', async () => {
  const ev = { id: NBA.id, date: NBA.start, competitions: [{ competitors: [{ homeAway: 'home', team: { id: HOU.id, displayName: HOU.name, abbreviation: 'HOU' } }, { homeAway: 'away', team: { id: OKC.id, displayName: OKC.name, abbreviation: 'OKC' } }] }] };
  const log = async (l, id) => bitacora({ ...WILLIAMS, id }, (i) => ({ min: 34, pts: 18 + (i % 7), reb: 5, ast: 5 })), t = { displayName: OKC.name, abbreviation: 'OKC', color: '007ac1', nextEvent: [ev] };
  const f = { ...BASKET, log, equipo: async () => t }, media = async (lesiones) => (await pide(jugador, { liga: 'nba', id: WILLIAMS.id }, { ...f, lesiones: async () => lesiones })).stats.find((s) => s.stat === 'pts').media;
  const sin = await media([]), con = await media([{ teamId: OKC.id, status: 'Out', athlete: { id: '11', name: 'Titular' } }]);
  assert.ok(con > sin * 1.07 && con < sin * 1.1, `${sin} → ${con}`); // 0.5 × 21 puntos / 115
});

test('minutos: titular, el que entró, el que salió antes, el que no jugó y el expulsado', () => {
  const sub = (min) => ({ didSub: true, clock: { displayValue: `${min}'` } }), no = { didSub: false, clock: { displayValue: "10'" } };
  assert.deepEqual([minutosDe({ starter: true, subbedOut: no }), minutosDe({ starter: false, subbedIn: sub(72) }), minutosDe({ starter: false, subbedIn: sub(46), subbedOut: sub(80) }), minutosDe({ starter: false, subbedIn: no }), minutosDe({ starter: true }, true), minutosDe(null)], [90, 18, 34, 0, null, null]);
});

test('ficha del tenista: ranking, canchas, últimos partidos y su línea', async () => {
  const d = await pide(jugador, { liga: 'atp', id: '2375' }, CANCHA), dura = d.superficies.find((s) => s.superficie === 'dura'), polvo = d.superficies.find((s) => s.superficie === 'polvo');
  assert.deepEqual([d.nombre, d.ranking, d.puntos, d.elo, d.juegos.length, d.ultimos.length], ['Alexander Zverev', 1, 9000, 2000, 14, 10]);
  assert.deepEqual([dura.jugados, dura.ganados, dura.puesto, polvo.puesto], [9, 6, 1, 2]);
  assert.deepEqual(d.lineas.map((l) => l.stat).sort(), ['gana', 'set']);
  assert.deepEqual([d.proximo.rival, d.proximo.a, d.proximo.superficie], ['Alcaraz', 3, 'dura']);
  assert.deepEqual(delMarcador('6-4 3-6 7-6(5)'), { juegos: 16, sets: 2, a: 3, total: 32 });
  assert.deepEqual([delMarcador('6-4 2-1 (ret.)'), delMarcador('W/O'), delMarcador('3-6 6-3 [10-8]')], [null, null, null]);
  assert.equal(delMarcador('6-4 4-6 6-3 3-6 6-4').a, 5);
});

test('jid o liga inválidos se rechazan antes de preguntarle a nadie', async () => {
  const codigo = (u) => pedir(new URL(`http://localhost/api/app/${u}`), { db: null, now: NOW }).then(() => 200, (e) => e.status);
  for (const [u, s] of [['jugador?liga=nba&id=../../3202', 400], ['jugador?liga=nba&id=3202%27', 400], ['jugador?liga=nba', 400], ['jugador?liga=inventada&id=1', 400], ['jugador?liga=nba&id=ls12', 400], ['jugador?liga=atp&id=ls12', 400], ['jugador?liga=challenger&id=2375', 400], ['jugador?liga=euroliga&id=12', 404], ['lineas?deporte=golf', 400], ['lineas?liga=inventada', 400], ['lineas?liga=nba&deporte=tenis', 400], ['lineas?partido=x', 400]]) assert.equal(await codigo(u), s, u);
  await assert.rejects(pide(jugador, { liga: 'epl', id: '999' }, base), { status: 404 });
  await assert.rejects(pide(jugador, { liga: 'atp', id: '999' }, base), { status: 404 });
});

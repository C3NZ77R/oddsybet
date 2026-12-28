// Tenis y «Busca o pregunta» de Oddsy 2.0: sin red, con fuentes de mentira y la fecha puesta a mano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armarTenis, balance, conCalculo, dueloDe, esperado, fuerzaEn, nombreTorneo, porJugar, rankingDe, rutas, sinRanking, torneosDe } from '../lib/app2/tenis.mjs';
import { calibrate } from '../lib/challenger.mjs';
import { matchProb } from '../lib/tennis.mjs';
import { gana, leerRuta, ojos, porSuperficie, reparte, vuelta } from '../public/v2/js/pantallas/tenis.js';
import { armaIndice, bloques, busca, comoVa, consulto, enlaza, esPregunta, ideas, nombrados, pares, queFallo, traduce, viaja } from '../public/v2/js/pantallas/preguntar.js';

const NOW = Date.parse('2026-12-27T15:00:00Z');
const R = (all, hard, clay, grass, n = 80) => ({ all, hard, clay, grass, n, ns: { hard: n / 2, clay: n / 4, grass: n / 8 } });
const J = (id, name, country = 'Spain') => ({ id, name, short: name, country });
const ana = J('1', 'Ana Uno', 'Spain'), bea = J('2', 'Bea Dos', 'Germany'), caro = J('3', 'Caro Tres', 'USA');
const M = (id, date, surface, a, b, winner, tournament, sets = [[6, 4], [6, 3]]) => ({ id, date, surface, tournament, a, b, winner, sets: winner === 'a' ? sets : sets.map(([x, y]) => [y, x]), state: 'post' });
const history = [M('m1', '2025-10-20T10:00Z', 'hard', ana, bea, 'a', 'Erste Bank Open'), M('m2', '2026-05-01T10:00Z', 'clay', bea, ana, 'a', 'Roma'), M('m3', '2026-06-30T10:00Z', 'grass', ana, caro, 'a', 'Wimbledon')];
const ratings = new Map([['1', R(2000, 2100, 1900, 1950)], ['2', R(1900, 1850, 2250, 1800)], ['3', R(1700, 1700, 1700, 1700, 12)]]);
const filas = [ana, bea, caro].map((player, i) => ({ rank: i + 1, prev: i + 2, points: 900 - i, player }));
const evento = (id, name, date, endDate, cuadros, x = {}) => ({ id, name, date, endDate, venue: { displayName: 'Brisbane, Australia' }, groupings: cuadros.map((slug) => ({ grouping: { slug }, competitions: [{ competitors: [{ id: '-4', athlete: { displayName: 'TBD' } }] }] })), ...x });
const ESPN = { events: [evento('970', 'Brisbane International presented by ANZ', '2027-01-03T05:00Z', '2027-01-11T04:59Z', ['womens-singles', 'mens-singles', 'mens-doubles'], { previousWinners: [{ displayName: 'Ana Uno', type: { slug: 'womens-singles' } }, { displayName: 'X / Y', type: { slug: 'mens-doubles' } }] }),
  evento('9', 'Torneo viejo', '2026-11-01T05:00Z', '2026-11-08T04:59Z', ['mens-singles']), evento('8', 'Solo dobles', '2027-01-04T05:00Z', '2027-01-08T04:59Z', ['mens-doubles']), evento('7', '125 Manila Open', '2027-01-25T05:00Z', '2027-01-31T04:59Z', ['womens-singles'])] };
const LS = { Stages: [{ Cnm: 'United Cup', Snm: 'United Cup: Group A', Events: [{ Eps: 'NS', Esd: 20261231220000, T1: [{ Nm: 'Ana Uno' }], T2: [{ Nm: 'Bea Dos' }] }, { Eps: 'NS', Esd: 20261231220000, T1: [{ Nm: 'Ana Uno' }, { Nm: 'Bea Dos' }], T2: [{ Nm: 'Caro Tres' }, { Nm: 'Otra' }] }, { Eps: 'FT', Esd: 20261231200000, T1: [{ Nm: 'Ana Uno' }], T2: [{ Nm: 'Caro Tres' }] }] }, { Cnm: 'Exhibición', Snm: 'Amistoso', Events: [{ Eps: 'NS', Esd: 20261231220000, T1: [{ Nm: 'Ana Uno' }], T2: [{ Nm: 'Bea Dos' }] }] }] };
const fuentes = (x = {}) => ({ ranking: async () => filas, elo: async () => ({ history, ratings }), medidas: () => ({ atp: { slope: 0.9, markets: { after: { ml: { n: 100, said: 0.62, hit: 0.64 } } } }, wta: { slope: 1 } }), largo: () => [M('v1', '2019-03-01T10:00Z', 'hard', ana, bea, 'a')], torneos: async () => ESPN, dia: async (d) => (d === '20261231' ? LS : { Stages: [] }), forma: async () => () => [], ...x });
const q = (o) => (k, re, falta) => { const v = o[k]; if (v == null) { if (falta) throw Object.assign(new Error(k), { status: 400 }); return null; } if (!re.test(v)) throw Object.assign(new Error(k), { status: 400 }); return v; };

test('ranking: la fuerza de cada superficie da la misma probabilidad que el modelo, en el servidor y en la pantalla', () => {
  const l = rankingDe(filas, ratings, 'atp'), claves = { hard: 'cemento', clay: 'arcilla', grass: 'cesped' };
  assert.equal(l[0].pais, 'España'); assert.equal(l[1].pais, 'Alemania'); assert.equal(l[0].corto, 'Uno'); assert.equal(l[0].ranking, 1);
  for (const [s, k] of Object.entries(claves)) for (const c of [1, 0.66, 1.18]) {
    const p = calibrate(matchProb(ratings, '1', '2', s), c);
    assert.ok(Math.abs(gana(l[0].fuerza[k], l[1].fuerza[k], c) - p) < 0.003, `${k} ${c}`);
  }
  assert.equal(fuerzaEn(R(1500, 1500, 1500, 1500), 'clay'), 1500);
});

test('torneos: solo los que no han terminado y tienen sencillos; sin patrocinador y sin inventar campeones de dobles', () => {
  const l = torneosDe(ESPN, NOW);
  assert.deepEqual(l.map((t) => t.nombre), ['Brisbane International', 'Manila Open']);
  assert.deepEqual(l[0].circuitos, ['atp', 'wta']); assert.deepEqual(l[1].circuitos, ['wta125']);
  assert.deepEqual(l[0].campeones, [{ circuito: 'wta', nombre: 'Ana Uno' }]); assert.deepEqual(l[0].sede, { ciudad: 'Brisbane', pais: 'Australia' });
  assert.deepEqual(torneosDe(null, NOW), []); assert.equal(nombreTorneo('Abierto presentado por X'), 'Abierto');
});

test('por jugar: sencillos sin empezar de torneos que cubrimos o copas, con la hora de Colombia', () => {
  const l = porJugar(LS); assert.equal(l.length, 1);
  assert.deepEqual(l[0], { torneo: 'United Cup', nivel: 'copa', inicio: '2027-01-01T03:00:00.000Z', a: 'Ana Uno', b: 'Bea Dos' });
  const c = (tour, gente) => ({ tour, ratings, pendiente: 1, busca: (n) => gente.find((x) => x.name === n) ?? null });
  assert.equal(conCalculo(l, [c('atp', [caro]), c('wta', [ana, bea])])[0].circuito, 'wta', 'el circuito es donde aparecen los dos');
  assert.deepEqual(conCalculo(l, [c('atp', [ana])]), [], 'sin uno de los dos no hay cálculo');
});

test('lo esperado: los marcadores suman uno y el favorito gana más sets', () => {
  for (const n of [3, 5]) {
    const e = esperado(0.7, 'atp', n), v = Object.entries(e.marcadores), a = v.filter(([k]) => +k[0] > +k[2]).reduce((s, [, p]) => s + p, 0);
    assert.ok(Math.abs(v.reduce((s, [, p]) => s + p, 0) - 1) < 0.01); assert.ok(Math.abs(a - 0.7) < 0.02);
    assert.ok(e.sets > n / 2 && e.sets < n); assert.ok(e.entre[0] < e.juegos && e.juegos < e.entre[1]); assert.ok(e.primerSet > 0.5 && e.primerSet < 0.7);
  }
});

test('duelo: frente a frente sin repetir, balance por superficie y bajo techo aparte', () => {
  const quien = (id) => ({ 1: { id: '1', nombre: 'Ana Uno' }, 2: { id: '2', nombre: 'Bea Dos' } })[id] ?? null, base = { tour: 'wta', a: '1', b: '2', mejorDe: 3, elo: { history, ratings }, largo: [history[0], M('v1', '2019-03-01T10:00Z', 'hard', ana, bea, 'a')], quien };
  const d = dueloDe(base);
  assert.equal(d.cara.n, 3); assert.equal(d.cara.a, 2); assert.equal(d.cara.partidos[0].torneo, 'Roma'); assert.equal(d.cara.partidos[0].gano, 'b'); assert.equal(d.cara.partidos[2].torneo, null);
  assert.deepEqual(d.a.balance, { cemento: [1, 0], arcilla: [0, 1], cesped: [1, 0], techo: [1, 0] }); assert.deepEqual(balance([], '1').techo, [0, 0]);
  assert.ok(d.superficies.cemento.p > 0.5 && d.superficies.arcilla.p < d.superficies.cemento.p);
  const alReves = dueloDe({ ...base, a: '2', b: '1' }); assert.ok(Math.abs(alReves.superficies.cesped.p + d.superficies.cesped.p - 1) < 0.002);
  assert.throws(() => dueloDe({ ...base, b: '99' }), { status: 404 });
});

test('la pantalla entera: receso con lo que viene; si una fuente cae, lo demás sale como parcial', async () => {
  const d = await armarTenis({ now: NOW, de: fuentes() });
  assert.equal(d.parcial, undefined); assert.equal(d.oficial, true); assert.deepEqual(d.torneos.map((t) => t.nombre), ['United Cup', 'Brisbane International', 'Manila Open']);
  assert.equal(d.proximos.length, 1); assert.equal(d.proximos[0].a.nombre, 'Ana Uno'); assert.equal(d.duelo.a.id, '1'); assert.deepEqual(d.medido, [{ liga: 'atp', ligaNombre: 'ATP', n: 100, dicho: 0.62, salio: 0.64 }]);
  const cae = async () => { throw new Error('ESPN respondió 403'); }, error = console.error; console.error = () => {};
  try {
    const x = await armarTenis({ now: NOW, de: fuentes({ ranking: cae, torneos: cae }) });
    assert.equal(x.parcial, true); assert.equal(x.oficial, false); assert.equal(x.ranking.atp[0].nombre, 'Ana Uno'); assert.equal(x.ranking.atp[0].ranking, null); assert.deepEqual(x.torneos.map((t) => t.nombre), ['United Cup']);
  } finally { console.error = error; }
  assert.deepEqual(sinRanking({ history, ratings }).map((x) => x.player.id), ['1', '2', '3']);
});

test('tenis-duelo: valida lo que llega y a cinco sets solo juegan los hombres', async () => {
  const pide = (o) => rutas['tenis-duelo'].armar({ q: q(o), de: fuentes() });
  assert.equal((await pide({ tour: 'atp', a: '1', b: '2', sets: '5' })).mejorDe, 5); assert.equal((await pide({ tour: 'wta', a: '1', b: '2', sets: '5' })).mejorDe, 3);
  for (const o of [{ tour: 'atp', a: '1', b: '1' }, { tour: 'x', a: '1', b: '2' }, { tour: 'atp', a: '1' }, { tour: 'atp', a: '1&x=1', b: '2' }]) await assert.rejects(pide(o), { status: 400 });
  await assert.rejects(pide({ tour: 'atp', a: '1', b: '404' }), { status: 404 });
});

test('pantalla de tenis: ruta, orden por superficie, avisos y reparto que suma', () => {
  assert.deepEqual(leerRuta('atp-3623-3782-arcilla'), { tour: 'atp', a: '3623', b: '3782', sup: 'arcilla' });
  for (const x of ['', undefined, 'nba-1-2', 'atp-1-<b>', 'atp-1-2-hielo']) assert.equal(leerRuta(x).tour, null); assert.equal(leerRuta('wta-5-5').a, null);
  const l = porSuperficie(rankingDe(filas, ratings, 'atp'), 'arcilla'); assert.deepEqual(l.map((x) => [x.id, x.lugar, x.cambio]), [['2', 1, 1], ['1', 2, -1], ['3', 3, 0]]);
  const x = (corto, fecha, n) => ({ corto, jugados: { cemento: n, arcilla: n, cesped: n }, ultimos: fecha ? [{ fecha }] : [] }), d = { a: x('Uno', '2026-07-12T15:00Z', 40), b: x('Dos', '2026-12-01T15:00Z', 3) };
  assert.equal(ojos(d, 'cemento', NOW).length, 2); assert.equal(ojos(d, 'techo', NOW).length, 3); assert.deepEqual(ojos(null, 'cemento', NOW), []);
  for (const [ps, t] of [[[0.27, 0.19], 46], [[0.205, 0.335], 54], [[1 / 3, 1 / 3, 1 / 3], 100], [[0, 0], 1]]) assert.equal(reparte(ps, t).reduce((a, b) => a + b, 0), t);
});

test('cuándo vuelve: la copa y el torneo con jugadas en la misma frase, con las fechas de los datos', () => {
  const copa = { nombre: 'United Cup', inicio: '2027-01-01T03:00:00Z', copa: true }, bris = { nombre: 'Brisbane International', inicio: '2027-01-03T05:00:00Z', copa: false }, px = { texto: 'Brisbane International', inicio: '2027-01-03T05:00:00Z' };
  const dos = 'La United Cup empieza el jueves, 31 de diciembre; las jugadas vuelven el domingo, 3 de enero con Brisbane International. ';
  assert.equal(vuelta([copa, bris], px, NOW), dos); assert.equal(vuelta([copa, bris], null, NOW), dos, 'sin la cartelera sale de los torneos');
  assert.equal(vuelta([bris], px, NOW), 'El tenis vuelve el domingo, 3 de enero con Brisbane International. '); assert.equal(vuelta([], px, NOW), vuelta([bris], null, NOW)); assert.equal(vuelta([], null, NOW), '');
  assert.equal(vuelta([copa], null, NOW), 'El tenis vuelve el jueves, 31 de diciembre con la United Cup. ');
});

const E = (nombre, corto = nombre) => ({ nombre, corto, abbr: nombre.slice(0, 3).toUpperCase(), color: '#112233', puntos: null });
const P = (clave, deporte, a, b, x = {}) => ({ clave, deporte, ligaNombre: 'Liga', inicio: '2026-12-28T00:00:00Z', estado: 'previa', local: a, visitante: b, gana: { local: 0.4, visitante: 0.6 }, ...x });
const partidos = [P('nba-1', 'basket', E('New York Knicks', 'Knicks'), E('San Antonio Spurs', 'Spurs')), P('epl-2', 'futbol', E('Aston Villa'), E('Leeds United'))];
const ix = armaIndice({ partidos, lineas: [{ liga: 'nba', ligaNombre: 'NBA', deporte: 'basket', jugador: 'Luka Dončić', jid: '9', dorsal: 77, equipo: 'Lakers', color: '#552583' }], ranking: { atp: [{ id: '3782', nombre: 'Carlos Alcaraz', ranking: 3, pais: 'España' }] } });

test('buscar: por el comienzo, sin tildes, como suena y con todas las palabras', () => {
  const uno = (t) => busca(t, ix)[0]?.href;
  assert.equal(uno('knic'), '#partido-nba-1'); assert.equal(uno('los espurs'), '#partido-nba-1'); assert.equal(uno('villa leeds'), '#partido-epl-2'); assert.equal(uno('doncic'), '#jugador-nba-9');
  assert.deepEqual(busca('al', armaIndice({ ranking: { atp: [{ id: '1', nombre: 'Carlos Alcaraz', ranking: 3 }, { id: '2', nombre: 'Alex Lejos', ranking: 90 }] } })).filter((x) => x.tipo === 'jugador').map((x) => x.titulo), ['Carlos Alcaraz', 'Alex Lejos']);
  assert.equal(uno('alcaras'), '#jugador-atp-3782'); assert.equal(uno('props'), '#jugadores'); assert.equal(uno('knicks leeds'), undefined); assert.equal(uno('   '), undefined); assert.equal(uno('.*('), undefined);
  assert.ok(esPregunta('¿quién gana?') && esPregunta('como viene alcaraz') && !esPregunta('aston villa') && !esPregunta('que'));
  assert.equal(nombrados('¿Qué tal los Knicks esta noche?', ix)[0].href, '#partido-nba-1'); assert.deepEqual(nombrados('¿Qué es un hándicap?', ix), []);
});

test('respuesta: nada de lo que escriba el modelo sale de los trozos permitidos', () => {
  const b = bloques('## Título\n**Knicks** ✅ segura 🏀, *ojo*\n- uno\n- [dos](#/nba/picks) [tres](https://malo.com) [cuatro](javascript:alert) <img src=x onerror=alert(1)>\n1. fin');
  assert.deepEqual(b.map((x) => x.t), ['p', 'ul', 'ol']); assert.deepEqual(b[0].l[1], [{ t: 'b', v: 'Knicks' }, { t: 'x', v: ' muy probable, ' }, { t: 'i', v: 'ojo' }]);
  assert.deepEqual(b[1].l[1].filter((x) => x.t === 'a'), [{ t: 'a', v: 'dos', href: '#hoy' }]); assert.ok(b[1].l[1].at(-1).v.includes('<img'), 'el html queda como texto: h lo escapa');
  assert.deepEqual(['#/nba/props', '#/nba/insights', '#/mis-apuestas', '#/tennis-rankings', '#/atp/games', '#/epl/live', '#partido-epl-2', '#/nba/otra', '#malo', 'https://x.co', '#/constructor'].map(traduce), ['#jugadores', '#rachas', '#mias', '#tenis', '#tenis', '#hoy', '#partido-epl-2', null, null, null, null]);
});

test('respuesta: enlaza el partido y el jugador la primera vez que los nombra', () => {
  const r = enlaza(bloques('**New York Knicks vs San Antonio Spurs**: parejo.\nCarlos Alcaraz y luego Carlos Alcaraz. Un Leeds suelto no es un partido.'), ix), a = r.bloques.flatMap((b) => b.l.flat()).filter((x) => x.t === 'a');
  assert.deepEqual(a.map((x) => [x.v, x.href]), [['New York Knicks vs San Antonio Spurs', '#partido-nba-1'], ['Carlos Alcaraz', '#jugador-atp-3782']]); assert.deepEqual(r.partidos.map((x) => x.href), ['#partido-nba-1']);
});

test('charla: la forma de la clásica, los fallos no viajan y cada error dice algo útil', () => {
  const m = [{ role: 'user', text: 'a' }, { role: 'model', text: 'b' }, { role: 'user', text: 'c', error: true }, { role: 'model', text: 'falló', error: true }];
  assert.deepEqual(viaja(m, 'x'.repeat(1500)).map((x) => [x.role, x.text.length]), [['user', 1], ['model', 1], ['user', 1000]]);
  assert.equal(viaja(Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'model' : 'user', text: 'h' })), 'q').length, 12);
  assert.deepEqual(pares(m).map((p) => [p.q.text, p.r.text]), [['c', 'falló'], ['a', 'b']]); assert.equal(pares([{ role: 'user', text: 'sola' }])[0].r, null);
  assert.equal(queFallo(429, 'Demasiados mensajes seguidos. Espera un minuto.'), 'Demasiados mensajes seguidos. Espera un minuto.'); for (const s of [0, 413, 429, 500, 503, 504]) assert.ok(queFallo(s).length > 10);
  assert.equal(consulto(['get_games', 'get_games', 'constructor', 'get_record']), 'Consultó los partidos y nuestros aciertos y fallos.'); assert.equal(consulto(null), '');
});

test('«¿cómo les fue con…?» sale de las cuentas del registro, por liga, deporte o día', () => {
  const g = (n, dicho, salio) => ({ n, ganadas: Math.round(n * salio), dicho, salio }), R2 = { total: g(300, 0.63, 0.64), deportes: [{ clave: 'tenis', nombre: 'Tenis', ...g(90, 0.6, 0.61) }], ligas: [{ clave: 'nba', nombre: 'NBA', deporte: 'basket', ...g(120, 0.64, 0.6) }], dias: [{ dia: '2026-12-26', ...g(4, 0.6, 0.75) }] };
  assert.equal(comoVa('¿Cómo les fue con la NBA?', R2).href, '#registro-basket'); assert.equal(comoVa('cómo va el tenis', R2).href, '#registro-tenis'); assert.equal(comoVa('¿Cómo le fue ayer a Oddsy?', R2, NOW).sub, 'Se cumplieron 3 de 4'); assert.equal(comoVa('aciertos', R2).href, '#registro');
  for (const x of ['¿Cómo le va a Alcaraz?', 'knicks', '']) assert.equal(comoVa(x, R2), null); assert.equal(comoVa('aciertos', null), null);
});

test('ideas: de los tres deportes, de lo que se juega; en receso, de quien manda en el ranking', () => {
  const luego = new Date(Date.now() + 864e5).toISOString(), l = ideas({ partidos: partidos.map((x) => ({ ...x, inicio: luego })), lineas: [], ranking: { atp: [{ nombre: 'Ana Uno', ranking: 1 }], wta: [] } });
  assert.deepEqual(l.map((x) => x.deporte), ['futbol', 'basket', 'tenis']); assert.equal(l[1].l[0].q, '¿Quién gana, Knicks o Spurs?'); assert.equal(l[2].l[0].q, '¿Cómo viene Ana Uno?'); assert.deepEqual(ideas(), []);
});

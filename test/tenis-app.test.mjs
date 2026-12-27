// Tenis en la app: un solo porcentaje por partido, la superficie que se sabe (o ninguna), de dónde sale el número y el cuadro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armarCuadros, armarTenis, conCalculo, dueloDe, esperado, porque } from '../lib/app2/tenis.mjs';
import { anclaTenis } from '../lib/ancla.mjs';
import { calibrate } from '../lib/challenger.mjs';
import { desempate, matchDist, matchDistFrom, matchProb, normScoreboard, nuevoElo, eloStep, shapeOf } from '../lib/tennis.mjs';
import { tennisGame } from '../lib/markets.mjs';

const H = 3_600_000, DIA = 24 * H, NOW = Date.parse('2027-01-12T15:00:00Z');
const J = (id, name) => ({ id, name, short: name, country: 'Spain' }), ana = J('1', 'Ana Uno'), bea = J('2', 'Bea Dos');
const iso = (t) => new Date(t).toISOString();
// Una historia de verdad para el Elo de la WTA: Ana gana casi siempre y viene jugando; Bea lleva dos meses parada.
const historia = Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, date: iso(NOW - (90 - 2 * i) * DIA), surface: i % 3 ? 'hard' : 'clay', tournament: 'Torneo', a: ana, b: bea, winner: i % 4 ? 'a' : 'b', sets: [[6, 4], [6, 3]], state: 'post' }));
historia.push(...Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, date: iso(NOW - (9 - i) * DIA), surface: 'hard', tournament: 'Torneo', a: ana, b: J('3', 'Caro Tres'), winner: 'a', sets: [[6, 4], [6, 3]], state: 'post' })));
const ratings = nuevoElo('wta'); for (const m of historia) eloStep(ratings, m);
const c = { tour: 'wta', ratings, pendiente: 0.9, busca: (n) => [ana, bea].find((x) => x.name === n) ?? null };
const partido = { torneo: 'Brisbane International', nivel: 'wta', inicio: iso(NOW + 5 * H), a: 'Ana Uno', b: 'Bea Dos' };
const T = Date.parse(partido.inicio), book = { games: [{ t: T, teams: ['Bea Dos', 'Ana Uno'], ou: [], gou: [], ml: [2.6, 1.5], at: NOW - H }] };
const D = { start: partido.inicio, home: { name: 'Ana Uno' }, away: { name: 'Bea Dos' } };

test('un solo porcentaje: sin cuota, el Elo de la cartelera (con quién viene jugando y la pendiente)', () => {
  const [m] = conCalculo([partido], [c], { now: NOW }), elo = calibrate(matchProb(ratings, '1', '2', 'hard', T), 0.9);
  assert.ok(Math.abs(m.p - elo) < 6e-4); assert.equal(m.ancla, undefined);
  assert.ok(Math.abs(elo - calibrate(matchProb(ratings, '1', '2', 'hard'), 0.9)) > 0.005, 'la actividad cuenta: sin la hora salía otro número');
});

test('un solo porcentaje: con lectura fresca de Betano la lista dice la anclada, y el duelo repite la de la lista en los dos órdenes', () => {
  const [m] = conCalculo([partido], [c], { book, now: NOW }), solo = Math.round(calibrate(matchProb(ratings, '1', '2', 'hard', T), 0.9) * 1e4) / 1e4;
  assert.equal(m.ancla, true); assert.ok(Math.abs(m.p - anclaTenis(book, D, solo, NOW).p) < 6e-4);
  const quien = (id) => ({ 1: { id: '1', nombre: 'Ana Uno' }, 2: { id: '2', nombre: 'Bea Dos' } })[id] ?? null, base = { tour: 'wta', a: '1', b: '2', mejorDe: 3, elo: { history: historia, ratings }, quien, pendiente: 0.9, programado: m };
  const d = dueloDe(base), v = dueloDe({ ...base, a: '2', b: '1' });
  assert.equal(d.superficies.cemento.p, m.p); assert.equal(d.partido.p, m.p); assert.equal(d.partido.ancla, true);
  assert.ok(Math.abs(v.superficies.cemento.p + m.p - 1) < 1e-9); assert.ok(Math.abs(v.partido.p + m.p - 1) < 1e-9);
  assert.deepEqual(v.partido.porque.map((x) => x.puntos), d.partido.porque.map((x) => -x.puntos));
  assert.equal(conCalculo([partido], [c], { book: { games: [{ ...book.games[0], at: NOW - 30 * H }] }, now: NOW })[0].ancla, undefined, 'una lectura vieja no ancla');
});

test('porque: las partes suman la probabilidad y la actividad dice los días y los partidos', () => {
  for (const b of [null, book]) {
    const [m] = conCalculo([partido], [c], { book: b, now: NOW });
    assert.ok(Math.abs(50 + m.porque.reduce((s, x) => s + x.puntos, 0) - 100 * m.p) < 0.21, JSON.stringify(m.porque));
    assert.equal(m.porque.some((x) => x.que === 'ajuste' && Math.abs(x.puntos) > 0.2), !!b);
  }
  const act = porque(ratings, '1', '2', { s: 'hard', t: T, pendiente: 0.9 }).find((x) => x.que === 'actividad');
  assert.ok(act.puntos > 0); assert.equal(act.partidos[1], 0); assert.ok(act.partidos[0] >= 5 && act.dias[1] > act.dias[0]);
});

test('superficie: la de la sede en el Challenger; en Davis y Billie Jean King no se sabe y no se inventa', () => {
  const de = (x) => conCalculo([{ ...partido, ...x }], [c], { now: NOW })[0];
  assert.equal(de({ nivel: 'wta125', torneo: 'Sopo, Colombia' }).superficie, 'arcilla'); assert.equal(de({ nivel: 'copa', torneo: 'United Cup' }).superficie, 'cemento');
  const copa = de({ nivel: 'copa', torneo: 'Billie Jean King Cup' }); assert.equal(copa.superficie, null);
  assert.ok(Math.abs(copa.p - calibrate(matchProb(ratings, '1', '2', null, T), 0.9)) < 6e-4, 'con el puntaje general');
});

test('desempate: solo en la WTA, ajustado y con la superficie; en la ATP no pasó la prueba', () => {
  const tb = matchDistFrom(0.55, 3, shapeOf('wta', 3)).tb;
  assert.ok(tb > 0.15 && tb < 0.3); assert.ok(desempate('wta', tb, 'clay') < desempate('wta', tb, 'hard') && desempate('wta', tb, 'hard') < desempate('wta', tb, 'grass'));
  assert.equal(desempate('atp', 0.38, 'hard'), null); assert.equal(desempate('challenger', 0.3), null); assert.equal(desempate('wta', NaN), null);
  assert.ok(esperado(0.6, 'wta', 3, 'clay').desempate > 0.1); assert.equal('desempate' in esperado(0.6, 'atp', 3, 'clay'), false);
});

test('desempate: el motor cuenta lo mismo que jugar el partido punto a punto', () => {
  let s = 7; const azar = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; // generador fijo: la prueba da siempre lo mismo
  const juego = (p) => { let a = 0, b = 0; for (;;) { azar() < p ? a++ : b++; if (a >= 4 && a - b >= 2) return true; if (b >= 4 && b - a >= 2) return false; } };
  const tie = (pa, pb, saca) => { let a = 0, b = 0, k = 0; for (;;) { const deA = (Math.floor((k + 1) / 2) % 2 === 0) === saca; (azar() < (deA ? pa : 1 - pb)) ? a++ : b++; k++; if (a >= 7 && a - b >= 2) return true; if (b >= 7 && b - a >= 2) return false; } };
  const pa = 0.62, pb = 0.58; let con = 0; const N = 6000;
  for (let i = 0; i < N; i++) { let A = 0, B = 0, saca = azar() < 0.5, hubo = false; while (A < 2 && B < 2) { let x = 0, y = 0; for (;;) { if (x === 6 && y === 6) { hubo = true; tie(pa, pb, saca) ? A++ : B++; saca = !saca; break; } (saca ? juego(pa) : !juego(pb)) ? x++ : y++; saca = !saca; if (x >= 6 && x - y >= 2) { A++; break; } if (y >= 6 && y - x >= 2) { B++; break; } } } con += hubo; }
  const m = matchDist(pa, pb, 3).tb; assert.ok(Math.abs(m - con / N) < 0.02, `motor ${m}, jugado ${con / N}`);
});

test('hora por confirmar: cuando ESPN dice que no es la definitiva, el partido lo lleva; terminado, ya no', () => {
  const comp = (x, estado) => ({ events: [{ id: '1', name: 'Brisbane International', date: '2027-01-12T05:00Z', groupings: [{ grouping: { slug: 'womens-singles' }, competitions: [{ id: '9', date: '2027-01-13T05:00Z', status: { type: { state: estado, name: estado === 'pre' ? 'STATUS_SCHEDULED' : 'STATUS_FINAL', completed: estado === 'post' } }, competitors: ['1', '2'].map((id, i) => ({ id, homeAway: i ? 'away' : 'home', order: i + 1, winner: !i, athlete: { displayName: id }, linescores: [{ value: i ? 3 : 6 }, { value: i ? 4 : 6 }] })), ...x }] }] }] });
  const uno = (x, estado = 'pre') => normScoreboard(comp(x, estado), 'wta')[0];
  assert.equal(uno({ timeValid: false }).horaPorConfirmar, true); assert.equal(tennisGame(uno({ timeValid: false }), new Map(), 'wta').horaPorConfirmar, true);
  assert.equal('horaPorConfirmar' in uno({ timeValid: true }), false); assert.equal('horaPorConfirmar' in uno({ timeValid: false }, 'post'), false);
});

// ── el torneo en juego, con respuestas como las de LiveScore ──
const ev = (inf, a, b, gana = null, dia = '20270112', hora = '100000') => ({ Eid: `${inf}${a}`, Eps: gana ? 'FT' : 'NS', Esd: Number(dia + hora), ErnInf: inf, Ewt: gana === 'a' ? 1 : gana === 'b' ? 2 : 0, T1: [{ ID: a, Nm: `Jugadora ${a}` }], T2: [{ ID: b, Nm: `Jugadora ${b}` }], ...(gana && { Tr1: gana === 'a' ? '2' : '0', Tr2: gana === 'a' ? '0' : '2', Tr1S1: gana === 'a' ? '6' : '3', Tr2S1: gana === 'a' ? '3' : '6', Tr1S2: gana === 'a' ? '6' : '3', Tr2S2: gana === 'a' ? '3' : '6' }) });
const cuerpo = (xs) => ({ Stages: [{ Cnm: 'WTA Challenger', Snm: 'Sopo, Colombia', Events: xs }] });
const elo = nuevoElo('wta125'); for (let i = 0; i < 12; i++) eloStep(elo, { date: iso(NOW - (60 - i) * DIA), surface: 'clay', a: J('a', 'a'), b: J('b', 'b'), winner: 'a', sets: [[6, 1], [6, 1]] });
const fuente = (xs, x = {}) => ({ dia: async (d) => (d === '20270112' ? cuerpo(xs) : { Stages: [] }), eloLiga: async () => ({ ratings: elo, rid: (p) => p?.id }), medidas: () => ({ wta125: { slope: 1 } }), ...x });

test('cuadros: el torneo en juego dice quién llega lejos y los títulos suman 100 %; con el cuadro incompleto o la final jugada no sale', async () => {
  const semis = [ev('7001', 'a', 'c'), ev('7002', 'b', 'd')], r = await armarCuadros({ now: NOW, de: fuente(semis) }), t = r.torneos[0];
  assert.equal(r.torneos.length, 1); assert.equal(t.torneo, 'Sopo, Colombia'); assert.equal(t.superficie, 'arcilla'); assert.equal(t.vivos, 4); assert.equal(t.favoritos[0].nombre, 'Jugadora a');
  assert.ok(Math.abs(t.favoritos.reduce((s, x) => s + x.titulo, 0) - 1) < 0.003); assert.ok(t.favoritos.every((x) => x.semi === 1 && x.titulo <= x.final));
  assert.deepEqual((await armarCuadros({ now: NOW, de: fuente(semis.slice(0, 1)) })).torneos, []);
  assert.deepEqual((await armarCuadros({ now: NOW, de: fuente([ev('final', 'a', 'b', 'a')]) })).torneos, []);
  const error = console.error; console.error = () => {};
  try { const x = await armarCuadros({ now: NOW, de: fuente(semis, { eloLiga: async () => { throw new Error('LiveScore cayó'); } }) }); assert.equal(x.parcial, true); assert.deepEqual(x.torneos, []); } finally { console.error = error; }
});

test('la pantalla dice hasta qué día llegan los datos', async () => {
  const nada = async () => null, d = await armarTenis({ now: NOW, de: { ranking: async () => [{ rank: 1, prev: 1, points: 1, player: ana }, { rank: 2, prev: 2, points: 1, player: bea }], elo: async () => ({ history: historia, ratings }), medidas: () => ({}), largo: () => [], torneos: nada, dia: nada, forma: async () => () => [] } });
  assert.deepEqual(d.hasta, { atp: historia.at(-1).date, wta: historia.at(-1).date });
});

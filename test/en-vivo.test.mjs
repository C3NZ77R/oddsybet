// Probabilidades con el partido andando: public/live.js (fútbol y básquet), lib/tennis-vivo.mjs y lib/en-vivo.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { basketEnVivo, futbolEnVivo } from '../public/live.js';
import { probEnVivo } from '../lib/tennis-vivo.mjs';
import { matchDistFrom, shapeOf } from '../lib/tennis.mjs';
import { antesDe, antesDeApp, enVivoDe } from '../lib/en-vivo.mjs';
import { normLive } from '../lib/espn.mjs';
import { evaluateSelection } from '../lib/track.mjs';
import { liveText } from '../lib/chat-tools.mjs';

const cerca = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) <= e, a + ' ≠ ' + b);
const ANTES = { local: 0.5, empate: 0.27, visitante: 0.23, mas25: 0.52, ambos: 0.51 };
const fut = (progress, h, a, reds = { home: 0, away: 0 }, period = progress > 0.5 ? 2 : 1) => ({ period, progress, home: { score: h }, away: { score: a }, reds });

test('fútbol: en el minuto 0 da lo mismo que ya habíamos publicado', () => {
  const x = futbolEnVivo(fut(0, 0, 0), ANTES);
  for (const k of ['local', 'empate', 'visitante', 'ambos']) cerca(x[k], ANTES[k]);
  cerca(x.mas[2.5], ANTES.mas25);
});
test('fútbol: los tres lados suman 1 y el reloj empuja hacia el marcador', () => {
  let previa = 0;
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) { const x = futbolEnVivo(fut(f, 1, 0), ANTES); cerca(x.local + x.empate + x.visitante, 1, 1e-6); assert.ok(x.local > previa); previa = x.local; }
  assert.ok(futbolEnVivo(fut(1, 1, 0), ANTES).local > 0.9); // al 90 falta el tiempo añadido, que trae el 8 % de los goles
});
test('fútbol: la roja del local le baja la opción de ganar y le sube la del rival; una por lado se cancela', () => {
  const igual = futbolEnVivo(fut(0.4, 0, 0), ANTES), roja = futbolEnVivo(fut(0.4, 0, 0, { home: 1, away: 0 }), ANTES), dos = futbolEnVivo(fut(0.4, 0, 0, { home: 1, away: 1 }), ANTES);
  assert.ok(roja.local < igual.local - 0.12 && roja.visitante > igual.visitante + 0.1, JSON.stringify([igual, roja]));
  cerca(dos.local, igual.local, 1e-9);
});
test('fútbol: lo ya cumplido queda en 1, y en la prórroga o sin la previa no hay número', () => {
  const x = futbolEnVivo(fut(0.6, 2, 1), ANTES);
  assert.equal(x.ambos, 1); assert.equal(x.mas[2.5], 1);
  assert.equal(futbolEnVivo(fut(1, 1, 1, undefined, 3), ANTES), null);
  assert.equal(futbolEnVivo(fut(0.5, 1, 1), null), null);
  assert.equal(futbolEnVivo({ period: 1, progress: 0.2, home: {}, away: {} }, ANTES), null);
});

test('básquet: al empezar es la previa; con el partido andando manda el marcador; empatados al final, casi mitad y mitad', () => {
  const g = (progress, h, a) => ({ progress, home: { score: h }, away: { score: a } });
  cerca(basketEnVivo(g(0, 0, 0), 0.7), 0.7, 1e-6);
  assert.ok(basketEnVivo(g(0.5, 60, 50), 0.7) > 0.8 && basketEnVivo(g(0.9, 100, 90), 0.5) > 0.9);
  assert.ok(Math.abs(basketEnVivo(g(1, 100, 100), 0.7) - 0.5) < 0.1);
  assert.equal(basketEnVivo(g(1, 101, 100), 0.7), 1);
  cerca(basketEnVivo(g(0, 0, 0), 0.7, -12.5 * 0.5244), 0.5, 0.01); // la línea pareja: se cubre la mitad de las veces
  assert.equal(basketEnVivo(g(0.5, 60, 50), null), null);
});

test('tenis: sin jugar es lo publicado; coincide con la cadena de antes del partido', () => {
  for (const [p, bestOf, league] of [[0.62, 3, 'atp'], [0.35, 3, 'wta'], [0.8, 5, 'atp']]) cerca(probEnVivo(p, { sets: [], bestOf, league }).p, p, 2e-3);
  const d = matchDistFrom(0.62, 3, { ...shapeOf('atp', 3), slam: false }), s = probEnVivo(0.62, { sets: [[0, 0]], league: 'atp' }).set;
  cerca(s, d.firstSet, 0.01);
});
test('tenis: ganar un set sube la opción, y un 6-1 la sube más que un 7-6 (el primer set cambia lo que esperamos del resto)', () => {
  const de = (sets) => probEnVivo(0.5, { sets, league: 'wta' }).p;
  assert.ok(de([[6, 1]]) > de([[6, 4]]) && de([[6, 4]]) > de([[7, 6]]) && de([[7, 6]]) > 0.5);
  const fijo = probEnVivo(0.5, { sets: [[6, 1]], league: 'wta', forma: { ...shapeOf('wta', 3), sigma: 0 } }).p;
  assert.ok(de([[6, 1]]) > fijo + 0.05); cerca(fijo, 0.75, 0.01); // sin la forma del día: gana uno de los dos sets que faltan
  cerca(de([[6, 4]]) + de([[4, 6]]), 1, 0.01);
});
test('tenis: marcadores que no se entienden no dan número', () => {
  assert.equal(probEnVivo(0.5, { sets: [[6, 4], [6, 3]] }), null); // ya terminó
  assert.equal(probEnVivo(0.5, { sets: [[3, 2], [6, 3]] }), null);
  assert.equal(probEnVivo(0.5, { sets: [[9, 7]] }), null);
  assert.equal(probEnVivo(null, { sets: [] }), null);
});

const MERCADOS = [{ key: '1x2', selections: [{ p: 0.5 }, { p: 0.27 }, { p: 0.23 }] }, { key: 'ou', selections: [{ p: 0.75, line: 1.5 }] }, { key: 'ou', selections: [{ p: 0.52, line: 2.5 }] }, { key: 'btts', selections: [{ p: 0.51 }] }];
test('en-vivo: lee la previa del motor y de la app, y devuelve lados que suman 1 exacto', () => {
  assert.deepEqual(antesDe(MERCADOS), { gana: { local: 0.5, empate: 0.27, visitante: 0.23 }, mas25: 0.52, ambos: 0.51 });
  const c = { gana: { local: 0.5, empate: 0.27, visitante: 0.23 }, mercados: MERCADOS.map((m) => ({ key: m.key, opciones: m.selections.map((s) => ({ p: s.p, linea: s.line ?? null })) })) };
  assert.deepEqual(antesDeApp(c), antesDe(MERCADOS));
  const x = enVivoDe('epl', fut(0.55, 1, 0), antesDe(MERCADOS));
  assert.equal(x.de, 'Oddsy');
  assert.equal(Math.round((x.gana.local + x.gana.empate + x.gana.visitante) * 1000), 1000);
  assert.deepEqual(Object.keys(x.mas), ['1.5', '2.5', '3.5']);
  assert.equal(enVivoDe('epl', fut(0.6, 2, 1), antesDe(MERCADOS)).ambos, undefined); // ya se cumplió: no es una probabilidad
  assert.equal(enVivoDe('epl', fut(0.55, 1, 0), null), null);
});
test('en-vivo: en básquet manda la de ESPN; si no viene, la nuestra; en tenis los sets del marcador', () => {
  const v = { progress: 0.5, home: { score: 60 }, away: { score: 50 } }, antes = { gana: { local: 0.6, visitante: 0.4 } };
  assert.deepEqual(enVivoDe('nba', { ...v, winProb: 0.81 }, antes), { gana: { local: 0.81, visitante: 0.19 }, de: 'ESPN' });
  assert.equal(enVivoDe('nba', { ...v, winProb: null }, antes).de, 'Oddsy');
  const t = enVivoDe('atp', { sets: [[6, 4], [2, 3]], bestOf: 3 }, antes);
  assert.ok(t.gana.local > 0.6 && t.set.local < 0.6);
  assert.equal(enVivoDe('atp', { sets: [], bestOf: 3 }, null), null);
});

test('normLive cuenta los expulsados de cada equipo en fútbol', () => {
  const lado = (homeAway, id) => ({ homeAway, id, score: '1', team: { id, displayName: 'E' + id, abbreviation: 'E' + id } }), ev = (id, redCard) => ({ redCard, team: { id }, clock: { displayValue: "40'" } });
  const comp = { id: '9', date: '2026-12-20T20:00Z', competitors: [lado('home', '1'), lado('away', '2')], details: [ev('2', true), ev('1', false), ev('2', true)], status: { period: 2, clock: 3000, displayClock: "50'", type: { state: 'in', name: 'STATUS_SECOND_HALF' } } };
  assert.deepEqual(normLive({ header: { id: '9', competitions: [comp] } }, 'epl').reds, { home: 0, away: 2 });
  assert.equal(normLive({ header: { id: '9', competitions: [comp] } }, 'nba').reds, undefined);
});

test('seguimiento: el hándicap dice cuánto le queda de cubrir, y ganador usa lo nuestro solo si ESPN calla', () => {
  const g = { id: '1', league: 'nba', period: 2, clock: 0, progress: 0.5, winProb: null, status: { state: 'in' }, home: { id: '1', name: 'A', score: 60 }, away: { id: '2', name: 'B', score: 50 }, players: [] };
  const sel = (o) => ({ id: 's', gameId: '1', label: 'A -4.5', market: 'spread', side: 'home', line: -4.5, prior: { mean: 0.6, variance: null, kind: 'gana' }, status: 'en_juego', state: { q: 1 }, ...o });
  const texto = (s, x = g) => evaluateSelection(s, x, 0).alerts[0].text, p = Math.round(100 * basketEnVivo(g, 0.6, -4.5));
  assert.match(texto(sel()), new RegExp(p + ' % de cubrir según Oddsy'));
  assert.match(texto(sel({ side: 'away', line: 4.5 })), new RegExp((100 - p) + ' % de cubrir según Oddsy'));
  assert.match(texto(sel({ market: 'ml', line: null })), /% de ganar según Oddsy/);
  assert.match(texto(sel({ market: 'ml', line: null }), { ...g, winProb: 0.8 }), /80 % de ganar según ESPN/);
  assert.doesNotMatch(texto(sel({ prior: null })), /%/); // apuestas viejas, sin la previa guardada: como antes
});

test('asistente: el partido en juego llega en palabras, con de dónde sale', () => {
  const g = { home: { name: 'Junior' }, away: { name: 'Millonarios' } };
  assert.deepEqual(liveText({ gana: { local: 0.62, empate: 0.22, visitante: 0.16 }, de: 'Oddsy', ambos: 0.4, mas: { 2.5: 0.55 } }, g).win, 'Junior 62 % · Empate 22 % · Millonarios 16 %');
  assert.equal(liveText(null, g), null);
});

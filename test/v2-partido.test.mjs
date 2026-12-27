// La pantalla de un partido (public/v2/js/pantallas/partido.js): cada mercado en palabras y las razones, en los tres deportes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ganasSi, grupos, ladoDe, razones, textoOp, tramoDe, ventajas } from '../public/v2/js/pantallas/partido.js';

const eq = (nombre, corto, x) => ({ id: '1', nombre, corto, abbr: corto.slice(0, 3).toUpperCase(), color: '#123456', record: null, puntos: null, ...x });
const F = (x) => ({ clave: 'epl-1', deporte: 'futbol', inicio: '2026-12-27T14:00:00Z', estado: 'previa', local: eq('Coventry City', 'Coventry City', { record: '5-1-10' }), visitante: eq('Chelsea', 'Chelsea', { record: '9-2-5' }), mercados: [], contexto: { bajas: [], forma: { local: [], visitante: [] }, stats: { local: [], visitante: [] } }, ...x });
const T = (x) => ({ ...F(), clave: 'atp-1', deporte: 'tenis', superficie: 'cemento', local: eq('Jannik Sinner', 'Sinner', { ranking: 2 }), visitante: eq('Alexander Zverev', 'Zverev', { ranking: 1 }), ...x });
const op = (nombre, p = 0.5) => ({ nombre, texto: nombre, p, vale: 1 / p, desde: 1.05 / p, betano: null });
const m = (key, linea = null, label = key, ...ops) => ({ key, label, nombre: label, linea, opciones: ops });
const jugada = (x) => ({ p: 0.6, seleccion: 'Visitante', linea: null, mercado: '1x2', pModelo: null, pApertura: null, ...x });

test('reconoce a quién le va la selección, con lado o con nombre', () => {
  assert.equal(ladoDe(F(), 'Local'), 'local'); assert.equal(ladoDe(F(), 'Empate'), 'empate'); assert.equal(ladoDe(F(), 'Más'), null); assert.equal(ladoDe(F(), null), null);
  assert.equal(ladoDe(T(), 'A. Zverev'), 'visitante'); assert.equal(ladoDe(T(), 'J. Sinner'), 'local');
});
test('tenis: sets y ganar un set se dicen con el nombre de quien es', () => {
  assert.equal(textoOp(T(), m('sets'), op('0-2')), 'Zverev gana 2–0'); assert.equal(textoOp(T(), m('sets'), op('2-1')), 'Sinner gana 2–1');
  const w = m('win_set', null, 'A. Zverev gana al menos un set');
  assert.equal(textoOp(T(), w, op('Sí')), 'Zverev gana al menos un set'); assert.equal(textoOp(T(), w, op('No')), 'Sinner gana en sets corridos');
  assert.match(ganasSi(T(), w, op('No')), /Sinner gana el partido sin perder un solo set/);
});
test('cada línea se explica con el número entero que de verdad hace falta', () => {
  assert.equal(ganasSi(F(), m('ou', 2.5), op('Más')), 'Ganas si hay 3 goles o más en el partido.');
  assert.equal(ganasSi(F(), m('ou', 2.5), op('Menos')), 'Ganas si hay 2 goles o menos en el partido.');
  assert.equal(ganasSi(F(), m('ou_home', 0.5), op('Menos')), 'Ganas si Coventry City no mete goles.');
  assert.equal(ganasSi({ ...F(), deporte: 'basket' }, m('spread', -9.5), op('Visitante')), 'Ganas si Chelsea gana, o si pierde por 9 o menos.');
  assert.equal(ganasSi({ ...F(), deporte: 'basket' }, m('spread', -9.5), op('Local')), 'Ganas si Coventry City gana por 10 o más.');
  assert.match(ganasSi(T(), m('games_hcp', 0.5), op('J. Sinner')), /o si quedan iguales\.$/);
  assert.match(ganasSi(T(), m('games_hcp', 0.5), op('A. Zverev')), /al menos 1 juego más que el rival\.$/);
});
test('el hándicap asiático se lee desde el lado que se escogió', () => {
  assert.match(ganasSi(F(), m('ah', -0.25), op('Local')), /Coventry City gana\. Si empatan, pierdes la mitad/);
  assert.match(ganasSi(F(), m('ah', -0.25), op('Visitante')), /Chelsea gana\. Si empatan, ganas la mitad/);
  assert.match(ganasSi(F(), m('ah', -1), op('Visitante')), /Si pierde por 1, te devuelven/);
});
test('un mercado que no conocemos sale igual, sin inventar cómo se gana', () => {
  assert.equal(ganasSi(F(), m('cards', 4.5), op('Más')), ''); assert.equal(grupos(F({ mercados: [m('cards', 4.5, 'Tarjetas', op('Más'), op('Menos'))] }))[0].titulo, 'Tarjetas');
});
test('los mercados se agrupan una vez, con 2,5 goles de entrada y el mapa aparte', () => {
  const g = grupos(F({ mercados: [m('1x2', null, 'Resultado', op('Local'), op('Empate'), op('Visitante')), m('ou', 3.5, 'x', op('Más'), op('Menos')), m('ou', 2.5, 'x', op('Más'), op('Menos')), m('cs', null, 'x', op('1-0')), m('btts', null, 'x')] }));
  assert.deepEqual(g.map((x) => x.key), ['1x2', 'ou']); assert.equal(g[1].ms[g[1].i].linea, 2.5);
});
test('las razones salen de datos: lo bueno a favor y lo malo en contra', () => {
  const g = F({ mercados: [m('1x2', null, 'x', op('Local', 0.2), op('Empate', 0.22), op('Visitante', 0.58))], contexto: { bajas: [{ jugador: 'Uno', equipo: 'CHE', estado: 'Baja' }, { jugador: 'Dos', equipo: 'CHE', estado: 'Probable' }], forma: null, stats: { local: [{ label: 'Goles por partido', valor: '1.06' }], visitante: [{ label: 'Goles por partido', valor: '1.88' }] } } });
  const r = razones(g, jugada()), a = r.favor.map((x) => x.t), b = r.contra.map((x) => x.t);
  assert.ok(a.includes('Chelsea mete más goles') && a.includes('Chelsea viene mejor en la temporada'));
  assert.ok(b.includes('Con empate pierdes') && b.includes('A Chelsea le falta un jugador')); assert.ok(!JSON.stringify(r).includes('Dos'), 'un «Probable» no es baja');
});
test('tenis: fuerza, ranking, historia y superficie', () => {
  const r = razones(T({ tenis: { elo: { local: 2210, visitante: 2050 } } }), jugada({ mercado: 'ml', seleccion: 'J. Sinner' }), { duelo: { a: { balance: { cemento: [58, 5] } }, b: { balance: { cemento: [65, 24] } }, cara: { a: 11, n: 15 }, superficies: { cemento: { p: 0.8 }, arcilla: { p: 0.73 }, cesped: { p: 0.75 } } } });
  assert.deepEqual(new Set(r.favor.map((x) => x.t)), new Set(['Sinner es más fuerte en cemento', 'Sinner le ha ganado más veces', 'El cemento le conviene', 'Sinner gana más en cemento']));
  assert.deepEqual(r.contra.map((x) => x.t), ['Zverev está más arriba en el ranking']); assert.ok(JSON.stringify(r).includes('2.210'), 'los miles van con punto');
});
test('sin contexto no hay razones ni se cae', () => {
  for (const g of [F({ contexto: null, local: eq('A', 'A'), visitante: eq('B', 'B') }), T({ contexto: { bajas: null, forma: null, stats: null }, local: eq('A A', 'A A'), visitante: eq('B B', 'B B') })]) for (const j of [jugada({ mercado: 'ml', seleccion: 'Local' }), jugada({ mercado: 'ou', seleccion: 'Más', linea: 2.5 })]) assert.doesNotThrow(() => razones(g, j));
  assert.equal(ventajas(F({ contexto: null })), null); assert.equal(tramoDe({ todo: [], futbol: [] }, F(), 0.6), null); assert.equal(tramoDe(null, F(), 0.6), null);
  assert.deepEqual(tramoDe({ futbol: [{ desde: 60, hasta: 70, n: 9 }] }, F(), 0.6), { desde: 60, hasta: 70, n: 9 });
});
test('una opción con uno solo va en singular: +1 gol, −1 punto, +1 juego', () => {
  const t = (texto) => textoOp({ local: {}, visitante: {} }, { key: 'hcp' }, { texto });
  assert.deepEqual(['Arsenal +1 goles', 'Arsenal -1 goles', 'Spurs +1 puntos', 'Sinner -1 juegos', 'Arsenal +1.5 goles', 'Spurs +11 puntos'].map(t),
    ['Arsenal +1 gol', 'Arsenal −1 gol', 'Spurs +1 punto', 'Sinner −1 juego', 'Arsenal +1,5 goles', 'Spurs +11 puntos']);
});

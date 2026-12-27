// «Mis apuestas» (public/v2/js/apuestas.js y calificar.js): calificar, cuentas, límites e importar. Sin red ni pantalla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { califica, ladoDe, textoMarcador } from '../public/v2/js/calificar.js';
import { deLinea, ladosDe } from '../public/v2/js/elegir.js';
import { balance, cierra, cruza, deHoy, exporta, frente, importa, leeCuota, leeMonto, marcaA, marcadorDe, resuelve, seleccionDe, volvio } from '../public/v2/js/apuestas.js';
import { trozos } from '../public/v2/js/elegir.js';
import { claveDe } from '../public/v2/js/avisos.js';

const T = Date.parse('2026-12-26T20:00:00Z');
const f = (mercado, seleccion, linea = null) => ({ deporte: 'futbol', mercado, seleccion, linea, local: 'Arsenal', visitante: 'Brighton & Hove Albion' });
const b = (mercado, seleccion, linea = null) => ({ deporte: 'basket', mercado, seleccion, linea, local: 'Denver Nuggets', visitante: 'Los Angeles Lakers' });
const t = (mercado, seleccion, linea = null) => ({ deporte: 'tenis', mercado, seleccion, linea, local: 'Jannik Sinner', visitante: 'Carlos Alcaraz' });
const fin = (local, visitante, detalle = 'Final') => ({ estado: 'final', detalle, local, visitante });
const sets = (s, detalle = 'Final') => ({ estado: 'final', detalle, local: null, visitante: null, sets: s });

test('fútbol: resultado, empate no válido, doble oportunidad, goles y hándicap', () => {
  const casos = [
    [f('1x2', 'Local'), 2, 1, 'ganada'], [f('1x2', 'Local'), 1, 1, 'perdida'], [f('1x2', 'Empate'), 1, 1, 'ganada'], [f('1x2', 'Visitante'), 0, 1, 'ganada'],
    [f('dnb', 'Local'), 1, 1, 'devuelta'], [f('dnb', 'Visitante'), 2, 0, 'perdida'], [f('dc', 'Local o empate'), 0, 0, 'ganada'], [f('dc', 'Local o visitante'), 0, 0, 'perdida'], [f('dc', 'Empate o visitante'), 1, 0, 'perdida'],
    [f('btts', 'Sí'), 1, 1, 'ganada'], [f('btts', 'No'), 3, 0, 'ganada'], [f('ou', 'Más', 2.5), 2, 1, 'ganada'], [f('ou', 'Menos', 3), 2, 1, 'devuelta'], [f('ah', 'Local', -1), 2, 1, 'devuelta'], [f('ah', 'Visitante', 1.5), 2, 1, 'ganada'],
    [f('ou_home', 'Más', 1.5), 2, 0, 'ganada'], [f('ou_away', 'Más', 0.5), 2, 0, 'perdida'], [f('cs', '2-1'), 2, 1, 'ganada'], [f('cs', '1-1'), 2, 1, 'perdida'],
    [f('wtn_home', 'Sí'), 2, 0, 'ganada'], [f('wtn_home', 'Sí'), 2, 1, 'perdida'], [f('wtn_home', 'No'), 0, 0, 'ganada'], [f('wtn_away', 'Sí'), 0, 1, 'ganada'], [f('wtn_away', 'No'), 0, 1, 'perdida'], [f('ou_t1', 'Más', 0.5), 2, 1, null],
  ];
  for (const [j, l, v, e] of casos) assert.equal(califica(j, fin(l, v)), e, `${j.mercado} ${j.seleccion} ${j.linea ?? ''} con ${l}-${v}`);
});

test('básquet y tenis: con el mismo cuidado que el fútbol', () => {
  assert.equal(califica(b('ml', 'Visitante'), fin(101, 110)), 'ganada');
  assert.equal(califica(b('spread', 'Local', -6.5), fin(110, 104)), 'perdida');
  assert.equal(califica(b('spread', 'Local', -6), fin(110, 104)), 'devuelta');
  assert.equal(califica(b('ou', 'Menos', 228.5), fin(110, 104)), 'ganada');
  assert.equal(califica(b('ml', 'Local'), fin(120, 118, 'Final/OT')), 'ganada'); // en básquet la prórroga cuenta
  const m = sets([[6, 4], [3, 6], [7, 6]]);
  assert.equal(califica(t('ml', 'J. Sinner'), m), 'ganada'); assert.equal(califica(t('ml', 'C. Alcaraz'), m), 'perdida');
  assert.equal(califica(t('first_set', 'C. Alcaraz'), m), 'perdida');
  assert.equal(califica(t('ou_games', 'Más', 31.5), m), 'ganada'); // 32 juegos
  assert.equal(califica(t('games_hcp', 'C. Alcaraz', 1.5), m), 'ganada'); // 16 a 16
  assert.equal(califica(t('ou_sets', 'Menos', 2.5), m), 'perdida');
  assert.equal(textoMarcador(m), '6-4 3-6 7-6');
  const j = (stat, jugador) => ({ ...t('jugador', 'Más', 1.5), stat, jugador });
  assert.deepEqual([califica(j('gana', 'Jannik Sinner'), m), califica(j('gana', 'Carlos Alcaraz'), m), califica(j('set', 'Carlos Alcaraz'), m), califica(j('aces', 'Carlos Alcaraz'), m)], ['ganada', 'perdida', 'ganada', null]);
});

test('lo que no se puede saber no se inventa: se pregunta', () => {
  assert.equal(califica(f('1x2', 'Local'), fin(2, 1, 'Final (prórroga)')), null); // el mercado es a 90 minutos
  assert.equal(califica(f('1x2', 'Local'), fin(1, 1, 'FT-Pens')), null);
  assert.equal(califica(f('ah', 'Local', -0.75), fin(2, 1)), null); // se paga por mitades
  assert.equal(califica(t('ml', 'J. Sinner'), sets([[6, 4], [2, 1]], 'Retiro')), null);
  assert.equal(califica(t('ml', 'J. Sinner'), sets([[6, 4], [2, 1]])), null); // nadie ganó dos sets
  assert.equal(califica(f('jugador', 'Más', 1.5), fin(2, 1)), null);
  assert.equal(califica(f('1x2', 'Local'), { estado: 'aplazado', local: 0, visitante: 0 }), null);
  assert.equal(califica(f('1x2', 'Local'), fin(null, null)), null);
  assert.equal(califica(f('1x2', 'Chelsea'), fin(2, 1)), null);
  assert.equal(ladoDe('Más', 'Arsenal', 'Brighton'), 'Más');
});

const apuesta = (o = {}) => ({ id: 'x', creada: new Date(T).toISOString(), casa: null, cuota: 2, monto: 10_000, estado: 'pendiente', pago: null, cerrada: null, auto: false, selecciones: [seleccionDe({ ...f('1x2', 'Local'), partido: 'epl-1', liga: 'epl', inicio: new Date(T).toISOString(), texto: 'Gana Arsenal', p: 0.55, vale: 1.82, desde: 1.91, cuota: 2 })], ...o });

test('se cierran solas con el marcador; las combinadas esperan a todas o caen con una', () => {
  const r = cierra(apuesta(), { 'epl-1': fin(2, 0) }, T);
  assert.deepEqual([r.cambio, r.apuesta.estado, r.apuesta.selecciones[0].marcador, r.apuesta.auto, volvio(r.apuesta)], [true, 'ganada', '2-0', true, 20_000]);
  assert.equal(cierra(apuesta(), { 'epl-1': { ...fin(2, 0), estado: 'vivo' } }).cambio, false); // en juego no cierra
  const s2 = seleccionDe({ ...b('ml', 'Local'), partido: 'nba-2', liga: 'nba', texto: 'Gana Nuggets', cuota: 1.5 }), combi = apuesta({ cuota: 3, selecciones: [apuesta().selecciones[0], s2] });
  const mitad = cierra(combi, { 'epl-1': fin(2, 0) }).apuesta; assert.deepEqual([mitad.estado, mitad.selecciones.map((s) => s.estado)], ['pendiente', ['ganada', 'pendiente']]);
  assert.equal(cierra(mitad, { 'nba-2': fin(90, 100) }).apuesta.estado, 'perdida');
  assert.equal(cierra(combi, { 'epl-1': fin(0, 1) }).apuesta.estado, 'perdida');
  // Una devuelta baja la cuota a la de las que quedan; sin las cuotas por separado, se mira a mano.
  const dev = resuelve({ ...combi, selecciones: [{ ...combi.selecciones[0], estado: 'devuelta' }, { ...s2, estado: 'ganada' }] }); assert.deepEqual([dev.estado, volvio(dev)], ['ganada', 15_000]);
  assert.equal(resuelve({ ...combi, selecciones: [{ ...combi.selecciones[0], estado: 'devuelta' }, { ...s2, cuota: null, estado: 'ganada' }] }).porMirar, true);
  // Acabó pero no se puede calificar: queda pendiente, con el marcador, y no se vuelve a pedir.
  const duda = cierra(apuesta(), { 'epl-1': fin(1, 1, 'Penales') }); assert.deepEqual([duda.apuesta.estado, duda.apuesta.selecciones[0].acabo, duda.apuesta.selecciones[0].marcador], ['pendiente', true, '1-1']);
  assert.equal(cierra(duda.apuesta, { 'epl-1': fin(1, 1, 'Penales') }).cambio, false);
  assert.deepEqual(marcadorDe({ estado: 'final', local: { puntos: 2 }, visitante: { puntos: 1 } }), { estado: 'final', detalle: null, local: 2, visitante: 1, sets: null });
});

test('a mano: ganada, cerrada antes de tiempo y volver a abrir', () => {
  assert.equal(volvio(marcaA(apuesta(), 'ganada')), 20_000);
  assert.equal(volvio(marcaA(apuesta(), 'ganada', null, 14_000)), 14_000);
  assert.equal(volvio(marcaA(apuesta(), 'devuelta')), 10_000);
  const otra = marcaA(marcaA(apuesta(), 'perdida'), 'pendiente'); assert.deepEqual([otra.estado, otra.cerrada, volvio(otra)], ['pendiente', null, null]);
});

test('cuentas sin adornos', () => {
  const l = [marcaA(apuesta({ id: '1' }), 'ganada'), marcaA(apuesta({ id: '2', monto: 30_000 }), 'perdida'), marcaA(apuesta({ id: '3' }), 'devuelta'), apuesta({ id: '4', monto: 5000 })], x = balance(l);
  assert.deepEqual([x.n, x.cerradas, x.pendientes, x.ganadas, x.perdidas, x.puesto, x.ganado, x.perdido, x.neto, x.enJuego], [4, 3, 1, 1, 1, 50_000, 10_000, 30_000, -20_000, 5000]);
  assert.equal(x.esperado, 5000); // 50.000 × (2 × 0,55 − 1)
  assert.deepEqual([balance([]).neto, balance([]).perdido], [0, 0]);
});

test('límite por día: cuenta lo de hoy en Colombia', () => {
  const l = [apuesta({ monto: 15_000 }), apuesta({ monto: 8000, creada: '2026-12-26T04:59:00Z' })]; // la segunda fue ayer a las 11:59 p. m. en Bogotá
  assert.equal(deHoy(l, T), 15_000);
  assert.deepEqual(frente(l, 10_000, 20_000, T), { hoy: 25_000, queda: 0, pasa: 5000 });
  assert.deepEqual(frente(l, 5000, 20_000, T), { hoy: 20_000, queda: 0, pasa: 0 });
  assert.equal(frente(l, 5000, null, T), null);
});

test('lo que se escribe: cuotas con coma, pesos con puntos', () => {
  assert.deepEqual(['1,85', '1.85', ' 2 ', '1', '0,9', 'x', ''].map(leeCuota), [1.85, 1.85, 2, null, null, null, null]);
  assert.deepEqual(['20.000', '$ 5000', '0', '', 'mil'].map(leeMonto), [20_000, 5000, null, null, null]);
  assert.deepEqual(trozos('Arsenal vs Brighton'), ['arsenal', 'brighton']);
});

test('exportar e importar: no repite, y lo que no sirve no entra', () => {
  const hay = [apuesta({ id: 'a' })], copia = exporta([apuesta({ id: 'a' }), marcaA(apuesta({ id: 'b' }), 'ganada')]), r = importa(copia, hay);
  assert.deepEqual([r.nuevas, r.malas, r.apuestas.length], [1, 0, 2]);
  const b2 = r.apuestas.find((a) => a.id === 'b'); assert.deepEqual([b2.estado, volvio(b2), b2.selecciones[0].partido, b2.selecciones[0].p], ['ganada', 20_000, 'epl-1', 0.55]);
  const mala = importa(JSON.stringify([{ id: 'c' }, { ...apuesta({ id: 'd' }), monto: -5 }, { ...apuesta({ id: 'e' }), selecciones: [{ texto: '<b>x</b>', partido: '../../etc', estado: 'hackeada' }] }]), hay);
  assert.deepEqual([mala.nuevas, mala.malas], [1, 2]);
  const e = mala.apuestas.find((a) => a.id === 'e').selecciones[0]; assert.deepEqual([e.partido, e.estado], [null, 'pendiente']);
  assert.throws(() => importa('no es json', hay), /no es una copia/); assert.throws(() => importa('{"a":1}', hay), /no es una copia/);
});

test('ticket: cruza con el partido correcto en los tres deportes o lo deja para que la persona diga', () => {
  const eq = (nombre, corto = nombre) => ({ nombre, corto }), ps = [
    { clave: 'epl-1', liga: 'epl', deporte: 'futbol', inicio: '2026-12-27T01:00Z', local: eq('Arsenal'), visitante: eq('Brighton & Hove Albion', 'Brighton') }, { clave: 'nba-2', liga: 'nba', deporte: 'basket', inicio: '2026-12-27T01:00Z', local: eq('Denver Nuggets', 'Nuggets'), visitante: eq('Los Angeles Lakers', 'Lakers') },
    { clave: 'atp-3', liga: 'atp', deporte: 'tenis', inicio: '2026-12-27T01:00Z', local: eq('Jannik Sinner', 'Sinner'), visitante: eq('Carlos Alcaraz', 'Alcaraz') }];
  const c = (o) => { const s = cruza({ texto: 'x', equipos: [], equipo: null, jugador: null, mercado: null, lado: null, linea: null, cuota: 1.8, ...o }, ps); return [s.partido, s.mercado, s.seleccion, s.linea]; };
  assert.deepEqual(c({ equipos: ['Arsenal FC', 'Brighton'], equipo: 'Brighton', mercado: 'ml' }), ['epl-1', '1x2', 'Visitante', null]);
  assert.deepEqual(c({ texto: 'Empate', equipos: ['Arsenal', 'Brighton'], mercado: 'ml' }), ['epl-1', '1x2', 'Empate', null]);
  assert.deepEqual(c({ equipos: ['Lakers', 'Nuggets'], equipo: 'Lakers', mercado: 'spread', linea: 6.5 }), ['nba-2', 'spread', 'Visitante', 6.5]);
  assert.deepEqual(c({ equipos: ['Lakers', 'Nuggets'], mercado: 'total', lado: 'Under', linea: 228.5 }), ['nba-2', 'ou', 'Menos', 228.5]);
  assert.deepEqual(c({ equipos: ['C. Alcaraz', 'J. Sinner'], equipo: 'C. Alcaraz', mercado: 'ml' }), ['atp-3', 'ml', 'Visitante', null]);
  assert.deepEqual(c({ equipos: ['Boca', 'River'], equipo: 'Boca', mercado: 'ml' }), [null, null, null, null]); // no lo tenemos
  assert.deepEqual(c({ equipos: ['Arsenal', 'Brighton'], equipo: 'Arsenal' }), ['epl-1', null, null, null]); // un mercado que no conocemos: el partido sí, la nota la pone la persona
});

test('línea de jugador: el otro lado lleva su propia probabilidad, su valor y su precio', () => {
  const l = { partido: 'nba-2', liga: 'nba', deporte: 'basket', jugador: 'Nikola Jokić', jid: '15', stat: 'pts', statNombre: 'puntos', linea: 27.5, lado: 'mas', p: 0.55, vale: 1.82, desde: 1.91, casas: { betano: 1.88 }, betanoMas: 1.88, betanoMenos: 1.86 };
  const mas = deLinea(l), menos = deLinea(l, 'menos');
  assert.deepEqual([mas.seleccion, mas.p, mas.vale, mas.desde, mas.casas.betano], ['Más', 0.55, 1.82, 1.91, 1.88]);
  assert.deepEqual([menos.seleccion, Math.round(menos.p * 100), menos.vale, menos.desde, menos.casas.betano, menos.texto], ['Menos', 45, 2.22, 2.33, 1.86, 'Nikola Jokić: menos de 27,5 puntos']);
  assert.equal(deLinea({ ...l, betanoMas: undefined, betanoMenos: undefined, casas: { betano: null } }, 'menos').casas.betano, null);
  assert.deepEqual([ladosDe(l), ladosDe({ ...l, deporte: 'tenis', stat: 'gana' })], [['mas', 'menos'], ['mas']]);
});

test('una selección sale igual de una jugada, una línea de jugador o lo de un aviso', () => {
  const j = seleccionDe({ id: 'epl-1-1x2', partido: 'epl-1', liga: 'epl', ligaNombre: 'Premier League', deporte: 'futbol', inicio: '2026-12-26T20:00Z', local: { nombre: 'Arsenal' }, visitante: { nombre: 'Brighton' }, mercado: '1x2', seleccion: 'Local', linea: null, texto: 'Gana Arsenal', p: 0.6, vale: 1.67, desde: 1.75 });
  assert.deepEqual([j.partido, j.local, j.visitante, j.inicio], ['epl-1', 'Arsenal', 'Brighton', '2026-12-26T20:00:00.000Z']);
  const l = seleccionDe({ id: 'nba-3-pts', partido: 'nba-2', liga: 'nba', deporte: 'basket', local: 'Denver Nuggets', visitante: 'Lakers', jugador: 'Nikola Jokić', jid: 3, stat: 'pts', statNombre: 'puntos', linea: 27.5, lado: 'mas' });
  assert.deepEqual([l.mercado, l.seleccion, l.texto, l.jid], ['jugador', 'Más', 'Nikola Jokić: más de 27,5 puntos', '3']);
  const g = seleccionDe({ partido: { clave: 'atp-9', liga: 'atp', deporte: 'tenis', local: { nombre: 'A B' }, visitante: { nombre: 'C D' }, inicio: '2026-12-27T01:00Z' }, texto: 'Gana B', mercado: 'ml', seleccion: 'A. B', cuota: 1.8 });
  assert.deepEqual([g.partido, g.liga, g.deporte, g.cuota], ['atp-9', 'atp', 'tenis', 1.8]);
  assert.notEqual(claveDe({ partido: 'epl-1', mercado: 'ou', seleccion: 'Más', linea: 2.5 }), claveDe({ partido: 'epl-1', mercado: 'ou', seleccion: 'Menos', linea: 2.5 }));
});

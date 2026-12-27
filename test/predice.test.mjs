// «¿Quién gana?» en el navegador: los premios que se muestran son los que paga el servidor, los tres deportes se turnan y
// los botones salen bien pintados en cada momento del partido.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PREMIOS } from '../lib/cuenta/premios.mjs';

globalThis.location ??= { hash: '' };
const { RACHAS, ACIERTO, premio, intercala } = await import('../public/v2/js/pantallas/predice.js');
const { voto, gano, fase, recuerda, resumen } = await import('../public/v2/js/voto.js');

const eq = (nombre, x = {}) => ({ id: '1', nombre, corto: nombre, abbr: nombre.slice(0, 3).toUpperCase(), color: '#112233', record: null, puntos: null, ...x });
const partido = (x = {}) => ({ clave: 'epl-1', id: '1', liga: 'epl', ligaNombre: 'Premier League', deporte: 'futbol', inicio: new Date(Date.now() + 36e5).toISOString(), estado: 'previa', detalle: null, local: eq('Arsenal'), visitante: eq('Chelsea'), gana: { local: 0.5, empate: 0.3, visitante: 0.2 }, jugada: null, ...x });
const con = (a, b, x) => partido({ estado: 'final', local: eq('Arsenal', { puntos: a }), visitante: eq('Chelsea', { puntos: b }), ...x });

test('los premios que muestra Predice son los del servidor', () => {
  assert.deepEqual(RACHAS, { ...PREMIOS.rachas });
  assert.equal(ACIERTO, PREMIOS.acierto);
  assert.deepEqual(premio(0), { faltan: 3, gemas: PREMIOS.rachas[3] });
  assert.deepEqual(premio(3), { faltan: 2, gemas: PREMIOS.rachas[5] });
  assert.equal(premio(10), null);
});

test('fútbol, básquet y tenis se turnan dentro del mismo día', () => {
  const g = (clave, deporte, inicio) => ({ clave, deporte, inicio });
  const l = [g('n1', 'basket', '2026-12-27T17:00:00Z'), g('n2', 'basket', '2026-12-27T18:00:00Z'), g('n3', 'basket', '2026-12-27T19:00:00Z'), g('f1', 'futbol', '2026-12-27T20:00:00Z'), g('t1', 'tenis', '2026-12-27T21:00:00Z'), g('f2', 'futbol', '2026-12-28T15:00:00Z')];
  assert.deepEqual(intercala(l).map((x) => x.clave), ['n1', 'f1', 't1', 'n2', 'n3', 'f2']);
});

test('quién ganó: solo si el marcador no deja dudas', () => {
  assert.equal(gano(con(2, 1)), 'local');
  assert.equal(gano(con(1, 1)), 'empate');
  assert.equal(gano(con(1, 1, { deporte: 'basket' })), null);
  assert.equal(gano(con(99, 101, { deporte: 'basket', detalle: 'Con prórroga' })), 'visitante');
  assert.equal(gano(con(2, 1, { detalle: 'Con prórroga' })), null); // el fútbol cuenta a los 90 minutos
  assert.equal(gano(con(0, 1, { deporte: 'tenis', detalle: 'Por retiro' })), null);
  assert.equal(gano(partido()), null);
});

test('los botones: empate solo en fútbol, nombres completos y todo escapado', () => {
  const f = String(voto(partido({ clave: 'epl-10' })));
  assert.equal(f.match(/data-voto="/g).length, 3);
  assert.match(f, /aria-label="Gana Arsenal, nuestra estimación 50/);
  assert.match(f, /role="group" aria-label="¿Quién gana\? Arsenal contra Chelsea/);
  assert.equal(String(voto(partido({ clave: 'nba-1', deporte: 'basket', gana: null }))).match(/data-voto="/g).length, 2);
  assert.doesNotMatch(String(voto(partido({ clave: 'epl-11', local: eq('<img src=x>') }))), /<img/);
});

test('empezado o terminado no se puede tocar y dice cómo le fue', () => {
  const vivo = partido({ clave: 'epl-20', estado: 'vivo' }), fin = con(0, 2, { clave: 'epl-21' });
  assert.equal(fase(partido({ inicio: new Date(Date.now() - 1000).toISOString() })), 'vivo'); // ya es la hora aunque el marcador no lo diga
  recuerda([{ partido: 'epl-20', lado: 'empate', estado: 'pendiente' }, { partido: 'epl-21', lado: 'visitante', estado: 'ganada' }, { partido: 'epl-22', lado: 'local', estado: 'nula' }]);
  assert.doesNotMatch(String(voto(vivo)), /<button/);
  assert.match(resumen(vivo).texto, /por el empate/);
  assert.deepEqual(resumen(fin), { tono: 'si', texto: 'Acertaste: ganó Chelsea.' });
  assert.equal(resumen(con(1, 0, { clave: 'epl-22' })).tono, 'nula');
});

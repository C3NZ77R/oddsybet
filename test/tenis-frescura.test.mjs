// La alarma de datos viejos del tenis (scripts/tennis-frescura.mjs). El reloj va fijo: si esta prueba mirara la fecha de hoy,
// un trabajo semanal caído dejaría a Vercel sin publicar nada, que es peor que el dato viejo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ARCHIVOS, viejos } from '../scripts/tennis-frescura.mjs';
import { sumaSemana } from '../scripts/tennis-snapshot.mjs';
import { debutantes, rankSeed } from '../lib/challenger.mjs';

const dia = (iso) => Date.parse(`${iso}T12:00:00Z`);
const datos = (at, ultimo = at) => (f) => (f === 'rank-seed.json' ? { at: '2025-10-29', semanas: [{ at }] } : f.endsWith('history.json') ? { at, matches: [{ date: ultimo }] } : { at, rows: [['x', ultimo]] });

test('datos viejos: 21 días quietos avisan en los cinco archivos; al día, ninguno', () => {
  assert.equal(viejos(datos('2026-05-01'), dia('2026-05-22')).length, 5);
  assert.deepEqual(viejos(datos('2026-05-15'), dia('2026-05-22')), []);
  assert.match(viejos(datos('2026-05-01'), dia('2026-05-22'))[0], /ATP: .* lleva 21 días sin renovarse/);
});
test('datos viejos: se renueva pero no trae partidos nuevos, avisa en temporada y calla en el descanso', () => {
  const v = viejos(datos('2026-05-21', '2026-04-20'), dia('2026-05-22'));
  assert.equal(v.length, 4); assert.match(v[0], /último partido es del 2026-04-20/);
  assert.deepEqual(viejos(datos('2026-12-26', '2026-11-29'), dia('2026-12-27')), []);
});
test('datos viejos: un archivo que falta o que no se puede leer también avisa', () => {
  assert.equal(viejos(() => { throw new Error('no está'); }, dia('2026-05-22')).length, Object.keys(ARCHIVOS).length);
});
test('los archivos de verdad tienen la forma que la alarma espera', () => {
  const leer = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
  for (const [f, a] of Object.entries(ARCHIVOS)) { const d = leer(f); assert.ok(Date.parse(a.at ? a.at(d) : d.at) > dia('2026-12-20'), f); if (a.ultimo) assert.ok(Date.parse(a.ultimo(d)) > dia('2026-11-15'), f); }
});

test('ranking semanal: una semana más cada 6 días, sin guardar uno a medias', () => {
  const l = Array.from({ length: 150 }, (_, i) => `J ${i}`), f = { at: '2025-10-29', atp: l, wta: l };
  const uno = sumaSemana(f, { at: '2026-12-27', atp: l, wta: l });
  assert.equal(uno.semanas.length, 1); assert.deepEqual(uno.atp, l, 'el de la semana 44 de 2025 no se toca');
  assert.equal(sumaSemana(uno, { at: '2026-12-30', atp: l, wta: l }), null);
  assert.equal(sumaSemana(uno, { at: '2027-01-04', atp: l.slice(0, 20), wta: l }), null);
  assert.equal(sumaSemana(uno, { at: '2027-01-04', atp: l, wta: l }, 1).semanas[0].at, '2027-01-04');
});
test('el que debuta en 2027 arranca con el ranking más nuevo que había ese día, no con el de octubre de 2025', () => {
  const f = JSON.parse(readFileSync(new URL('../data/rank-seed.json', import.meta.url), 'utf8')), s = f.semanas[0];
  const nuevo = s.atp.slice(20).find((n) => !f.atp.includes(n)); // está hoy en el top 150 y no estaba en 2025
  const de = (date, name) => rankSeed('men', debutantes([{ date, a: { id: 'ls1', name }, b: { id: 'ls2', name: 'Nadie Nuevo' } }])).get('ls1');
  assert.ok(nuevo && de('2027-02-01T10:00:00Z', nuevo) > 1800, nuevo);
  assert.equal(de('2026-05-01T10:00:00Z', nuevo), undefined, 'en mayo de 2026 ese ranking no existía');
  const p = debutantes([{ date: '2026-03-02', a: { id: '1', name: 'A B' }, b: { id: '2', name: 'C D' } }, { date: '2026-01-02', a: { id: '2', name: 'C D' }, b: { id: '3', name: 'E F' } }]);
  assert.deepEqual(p.map((x) => [x.id, x.desde]), [['1', '2026-03-02'], ['2', '2026-01-02'], ['3', '2026-01-02']]);
});

// La edad en el Elo del tenis: de dónde sale, cuándo cuenta y cuándo no.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ELO, eloStep, matchProb, nacidos, nuevoElo } from '../lib/tennis.mjs';
import { calibrate } from '../lib/challenger.mjs';
import { porque } from '../lib/app2/tenis.mjs';
import { completa, faltan, nacio } from '../scripts/tennis-edades.mjs';

const DIA = 86_400_000, T = Date.parse('2027-01-12T15:00:00Z'), J = (id) => ({ id, name: id }), ano = (n) => T - n * 365.25 * DIA;
const elo = (liga) => { const e = nuevoElo(liga, { nac: new Map([['joven', ano(20)], ['mayor', ano(35)]]) }); eloStep(e, { date: new Date(T - 9 * DIA).toISOString(), surface: 'hard', a: J('x'), b: J('y'), winner: 'a', sets: [[6, 4], [6, 4]] }); return e; };

test('edad: a igual puntaje el menor sale favorito, en espejo, y solo con la hora del partido', () => {
  for (const liga of ['atp', 'wta']) {
    const e = elo(liga), p = matchProb(e, 'joven', 'mayor', 'hard', T);
    assert.ok(ELO[liga].edad < 0); assert.ok(p > 0.53 && p < 0.65, `${liga} ${p}`); assert.ok(Math.abs(p + matchProb(e, 'mayor', 'joven', 'hard', T) - 1) < 1e-12);
    assert.ok(Math.abs(Math.log(p / (1 - p)) + 15 * ELO[liga].edad) < 1e-9, '15 años de diferencia');
    assert.equal(matchProb(e, 'joven', 'mayor', 'hard'), 0.5); assert.equal(matchProb(e, 'joven', 'mayor', 'hard', T, { conEdad: false }), 0.5);
    assert.equal(matchProb(e, 'joven', 'nadie sabe', 'hard', T), 0.5, 'sin la edad de uno de los dos no se supone nada');
  }
  for (const liga of ['challenger', 'wta125']) { assert.equal(ELO[liga].edad, undefined, `${liga}: no pasó la prueba`); assert.equal(matchProb(elo(liga), 'joven', 'mayor', 'hard', T), 0.5); }
});

test('edad: el porqué la dice aparte, con los años, y las partes siguen sumando la p', () => {
  const e = elo('atp'), p = calibrate(matchProb(e, 'joven', 'mayor', 'hard', T), 0.95), x = porque(e, 'joven', 'mayor', { s: 'hard', t: T, pendiente: 0.95, p });
  assert.deepEqual(x.map((y) => y.que), ['edad']); assert.deepEqual(x[0].anos, [20, 35]); assert.ok(Math.abs(50 + x[0].puntos - 100 * p) < 0.06);
});

test('edad: el archivo guardado trae a casi todos los que juegan y fechas posibles', () => {
  for (const t of ['atp', 'wta']) { const m = nacidos(t); assert.ok(m.size > 700, `${t} ${m.size}`); for (const x of m.values()) { const a = (Date.now() - x) / (365.25 * DIA); assert.ok(a > 12 && a < 61); } }
  const sinner = new Date(nacidos('atp').get('3623')).toISOString().slice(0, 10); assert.equal(sinner, '2001-08-16');
  assert.equal(nuevoElo('wta').nac, nacidos('wta')); assert.equal(nuevoElo('challenger').nac, undefined);
});

test('edades: pide solo a los que faltan, primero los que más juegan; con un 403 guarda lo que tenía y para', async () => {
  const ms = [[1, 2], [1, 3], [1, 2]].map(([a, b]) => ({ a: { id: String(a) }, b: { id: String(b) } })).concat({ a: { id: 'ls9' }, b: { id: '1' } });
  assert.deepEqual(faltan(ms), ['1', '2', '3']); assert.deepEqual(faltan(ms, { 1: '2000-01-01', 2: null }), ['3']);
  assert.equal(nacio({ dateOfBirth: '2001-08-16T07:00Z' }), '2001-08-16'); for (const f of [null, {}, { dateOfBirth: 'ayer' }, { dateOfBirth: '1900-01-01T00:00Z' }, { dateOfBirth: new Date().toISOString() }]) assert.equal(nacio(f), null);
  const pedidas = [], resp = (status, f) => ({ status, ok: status === 200, json: async () => f });
  const r = await completa({ atp: { 1: '2000-01-01' } }, { atp: ms, wta: [] }, async (u) => { pedidas.push(u.split('/').at(-1)); return u.endsWith('/2') ? resp(200, { dateOfBirth: '1999-05-05T07:00Z' }) : resp(403); });
  assert.deepEqual(pedidas, ['2', '3']); assert.deepEqual(r.out.atp, { 1: '2000-01-01', 2: '1999-05-05' }); assert.equal(r.corte, 403);
  assert.equal((await completa({}, { atp: ms, wta: ms }, async () => resp(404), { max: 4 })).out.wta['1'], null, 'cuatro peticiones: tres de la ATP y una de la WTA');
});

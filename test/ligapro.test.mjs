import test from 'node:test';
import assert from 'node:assert/strict';
import { CUPO, estadoDe, filaDe, fuente, idDe, precioDe, setsDe, sumaHistoria } from '../lib/ligapro.mjs';
import { mesaDe } from '../lib/markets.mjs';
import { gradePick } from '../lib/picklog.mjs';
import { recorta } from '../lib/app2/cartelera.mjs';
import { crearMesa } from '../lib/app2/mesa.mjs';
import { paginaMesa } from '../lib/web/mesa.mjs';
import { califica } from '../public/v2/js/calificar.js';

const NOW = Date.parse('2026-12-29T15:00:00Z'), MIN = 60_000, HORA = 60 * MIN;
const P = { ana: ['pk_00000000aaaa', 'Ana Uno'], bea: ['pk_00000000bbbb', 'Bea Dos'], cea: ['pk_00000000cccc', 'Cea Tres'] };
const crudo = (n, h, a, t, x = {}) => ({ id: `mk_${String(n).padStart(16, '0')}`, kickoff: new Date(t).toISOString(), status: 'scheduled', home_id: P[h][0], home_name: P[h][1], away_id: P[a][0], away_name: P[a][1], sets_home: null, sets_away: null, duplicate_of: null, ...x });
const fin = (sh, sa) => ({ status: 'finished', sets_home: sh, sets_away: sa });
const casa = (home, away, x = {}) => ({ markets: [{ market: 'winner', current: { home, away, in_play: false, ...x } }] });
const baseDe = () => { const m = new Map(); return { m, cacheGet: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), cacheSet: async (k, v) => { m.set(k, JSON.stringify(v)); } }; };
function armada({ hoy = [], ayer = [], odds = { books: [casa(1.8, 2)] }, db = baseDe(), falla = null } = {}) {
  const pedidas = [], reloj = { t: NOW };
  const f = fuente({ llave: () => 'prueba', base: () => db, reloj: () => reloj.t, pide: async (r) => { pedidas.push(r); if (falla?.()) throw new Error('caída'); return r.includes('/odds') ? odds : { matches: r.includes('day=') ? ayer : hoy }; } });
  return { f, db, pedidas, reloj };
}

test('mesa: ids estables de hasta 12 cifras y filas sin lo que no sirve', () => {
  assert.match(idDe('mk_1e218d7ab64e271e'), /^\d{1,12}$/); assert.equal(idDe('mk_1e218d7ab64e271e'), idDe('mk_1e218d7ab64e271e')); assert.equal(idDe('otro'), null);
  assert.equal(filaDe(crudo(1, 'ana', 'bea', NOW, { duplicate_of: 'mk_2' })), null); assert.equal(filaDe({ ...crudo(1, 'ana', 'bea', NOW), home_id: null }), null);
});

test('mesa: el estado nunca inventa un final', () => {
  const de = (t, x) => estadoDe(filaDe(crudo(1, 'ana', 'bea', t, x)), NOW).name;
  assert.equal(de(NOW + HORA), 'STATUS_SCHEDULED'); assert.equal(de(NOW - 20 * MIN), 'STATUS_IN_PROGRESS'); assert.equal(de(NOW - 3 * HORA), 'STATUS_UNKNOWN');
  assert.equal(de(NOW - HORA, fin(3, 1)), 'STATUS_FINAL'); assert.equal(de(NOW - HORA, fin(2, 1)), 'STATUS_CANCELED', 'se cortó antes del tercer set'); assert.equal(de(NOW, { status: 'cancelled' }), 'STATUS_CANCELED');
});

test('mesa: el precio es la mediana sin la ganancia de la casa y no toma el de un partido andando', () => {
  assert.deepEqual(precioDe({ books: [casa(2, 2), casa(1.5, 3), casa(1.9, 1.9)] }), { p: 0.5, n: 3 });
  assert.equal(precioDe({ books: [casa(1.2, 5, { in_play: true })] }), null); assert.equal(precioDe({}), null);
  const suma = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  for (const p of [0.2, 0.5, 0.73]) { const s = setsDe(p); assert.ok(Math.abs(suma(s) - 1) < 1e-6); assert.ok(Math.abs(s['3-0'] + s['3-1'] + s['3-2'] - p) < 1e-6); }
});

test('mesa: los mercados cuadran entre sí y se califican con los sets', () => {
  const ms = mesaDe(0.6), de = (k, l) => ms.find((m) => m.key === k && (l == null || m.selections[0].line === l)).selections;
  assert.ok(Math.abs(de('ml')[0].p - 0.6) < 1e-3); assert.ok(de('ou_sets', 3.5)[0].p > de('ou_sets', 4.5)[0].p);
  const g = (market, name, line) => gradePick({ sport: 'tabletennis', market, side: ['Visitante', 'Menos'].includes(name) ? 1 : 0, line }, { home: 3, away: 1, name: 'STATUS_FINAL' }).status;
  assert.deepEqual([g('ml', 'Local', null), g('ml', 'Visitante', null), g('ou_sets', 'Más', 3.5), g('ou_sets', 'Más', 4.5)], ['ganada', 'perdida', 'ganada', 'perdida']);
  const m = { estado: 'final', local: 3, visitante: 1 }, c = (mercado, seleccion, linea = null) => califica({ deporte: 'mesa', mercado, seleccion, linea, local: 'Ana Uno', visitante: 'Bea Dos' }, m);
  assert.deepEqual([c('ml', 'Local'), c('ou_sets', 'Menos', 4.5), c('sets', '3-1'), c('sets', '3-0')], ['ganada', 'ganada', 'ganada', 'perdida']);
});

test('mesa: una consulta de calendario cada media hora, compartida, y si falla sirve lo guardado', async () => {
  let cae = false; const { f, db, pedidas, reloj } = armada({ hoy: [crudo(1, 'ana', 'bea', NOW + HORA)], falla: () => cae });
  await Promise.all([f.getGames(null), f.getGames('20261229'), f.getGames('20261230')]);
  assert.equal(pedidas.filter((r) => !r.includes('day=')).length, 1);
  const otra = armada({ db }); await otra.f.getGames(null); assert.equal(otra.pedidas.length, 0, 'otra instancia usa lo guardado');
  reloj.t += 31 * MIN; cae = true; assert.equal((await f.getGames('20261229')).length, 1);
  const nada = armada({ falla: () => true }); await assert.rejects(nada.f.getGames(null));
});

test('mesa: sin llave no hay partidos ni consultas, y tampoco error', async () => {
  const f = fuente({ llave: () => undefined, base: () => null, pide: () => assert.fail('no debe pedir'), reloj: () => NOW });
  assert.deepEqual(await f.getGames(null), []); assert.deepEqual(await f.precios(), {});
});

test('mesa: los precios no pasan del cupo del día ni se compran dos veces', async () => {
  const hoy = Array.from({ length: 200 }, (_, i) => crudo(i + 1, 'ana', 'bea', Date.parse('2026-12-29T00:10:00Z') + i * 14 * MIN));
  const { f, pedidas, reloj } = armada({ hoy }); reloj.t = Date.parse('2026-12-29T00:01:00Z');
  for (let i = 0; i < 48; i++) { await f.getGames(null, reloj.t); await f.precios(reloj.t); reloj.t += 30 * MIN - (i === 47 ? 2 * MIN : 0); }
  const odds = pedidas.filter((r) => r.includes('/odds'));
  assert.equal(new Set(odds).size, odds.length); assert.ok(pedidas.length <= CUPO, `${pedidas.length} consultas`); assert.ok(odds.length >= 35, `${odds.length} precios`);
});

test('mesa: la historia se suma sin repetir y se corta por fecha', () => {
  const a = filaDe(crudo(1, 'ana', 'bea', NOW - HORA, fin(3, 0))), viejo = filaDe(crudo(2, 'cea', 'bea', NOW - 90 * 24 * HORA, fin(3, 0)));
  const h = sumaHistoria(sumaHistoria(null, [a, viejo], '2026-12-28', NOW), [a], '2026-12-28', NOW);
  assert.equal(h.r.length, 1); assert.deepEqual(h.dias, ['2026-12-28']); assert.deepEqual(Object.values(h.j).sort(), ['Ana Uno', 'Bea Dos']);
});

test('mesa: la ficha, los cara a cara y su página cuentan solo lo guardado', async () => {
  const { f } = armada({ hoy: [crudo(9, 'ana', 'bea', NOW + HORA)], ayer: [crudo(1, 'ana', 'bea', NOW - 24 * HORA, fin(3, 1)), crudo(2, 'bea', 'ana', NOW - 23 * HORA, fin(3, 2)), crudo(3, 'ana', 'cea', NOW - 22 * HORA, fin(3, 0))] });
  const id = idDe(P.ana[0]), ruta = crearMesa({ f }).mesa, q = (v) => () => v, j = await ruta.armar({ q: q(id), now: NOW });
  assert.deepEqual([j.jugados, j.ganados, j.partidos[0].sets, j.sigue.length], [3, 2, [3, 0], 1]);
  const g = await f.getGame(idDe('mk_0000000000000009')); assert.deepEqual(g.entreEllos.map((x) => x.sets), [[2, 3], [3, 1]]); assert.equal(g.lastFive.home.length, 3);
  await assert.rejects(ruta.armar({ q: q('5'), now: NOW }), { status: 404 });
  const html = paginaMesa({ j, now: NOW }); assert.equal(html.match(/<h1/g).length, 1); assert.match(html, /noindex/, 'tres partidos no alcanzan'); assert.doesNotMatch(html, /undefined|null|NaN/);
});

test('mesa: en la lista general no tapa a los demás deportes', () => {
  const x = (deporte, estado, i, gana = null) => ({ p: { deporte, estado, inicio: new Date(NOW + (i + 1) * MIN).toISOString() }, c: gana && { gana } });
  const l = [...Array.from({ length: 100 }, (_, i) => x('mesa', 'previa', i)), ...Array.from({ length: 50 }, (_, i) => x('mesa', 'final', -i - 2)), x('mesa', 'previa', 500, { local: 0.5 }), x('futbol', 'previa', 3)];
  const r = recorta(l, NOW); assert.equal(r.length, 12 + 8 + 1 + 1); assert.ok(r.some((y) => y.p.deporte === 'futbol'));
});

test('mesa: su hoja está en la página y «gana un set» dice el nombre', async () => {
  const { readdirSync, readFileSync } = await import('node:fs'), { textoJugada } = await import('../lib/app2/comun.mjs');
  const raiz = new URL('../public/', import.meta.url), html = readFileSync(new URL('index.html', raiz), 'utf8');
  for (const f of readdirSync(new URL('v2/css/', raiz)).filter((x) => x !== 'anuncio.css')) assert.ok(html.includes(`v2/css/${f}"`), f);
  assert.equal(textoJugada({ liga: 'ligapro', key: 'win_set', label: 'Visitante gana al menos un set', nombre: 'Sí', local: 'Ana Uno', visitante: 'Bea Dos' }), 'Dos gana al menos un set');
});

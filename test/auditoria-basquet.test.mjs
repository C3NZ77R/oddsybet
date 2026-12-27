// Fallos de la auditoría de básquet (2026-12-27): cada prueba es el caso que fallaba. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { acerca, lados, mediaPara, lineasDe } from '../lib/app2/jugadores.mjs';
import { twoWay } from '../lib/book.mjs';
import { getMarkets, getPicks, marketsFor } from '../lib/markets.mjs';
import { conLoDicho } from '../lib/picklog.mjs';
import { propRows, runPropsTick } from '../lib/proplog.mjs';
import { SIGMA, SIGMA_T } from '../lib/ratings.mjs';
import { propOver } from '../public/betmath.js';
import { propCase } from '../public/propcase.js';
import { predict } from '../scripts/backtest.mjs';

const fx = (f) => JSON.parse(readFileSync(new URL(`fixtures/${f}`, import.meta.url), 'utf8'));
const H = 3_600_000, copia = (x) => JSON.parse(JSON.stringify(x));

// Un tablero de la NBA con el mismo partido en juego (sin cuotas, como lo deja ESPN) o terminado, y su resumen con la línea.
function conEspn(estado, fn) {
  const real = globalThis.fetch, tablero = fx('scoreboard-nba.json'), pick = fx('summary-nba-post.json').pickcenter, e = tablero.events[0], c = e.competitions[0], pedidos = [];
  for (const s of [e.status, c.status].filter(Boolean)) s.type = { ...s.type, state: estado, completed: estado === 'post' };
  c.competitors.forEach((x, i) => { x.score = estado === 'post' ? String(100 + i) : '20'; });
  delete c.odds;
  const cuando = new Date(Date.now() - 24 * H).toISOString();
  e.date = c.date = cuando;
  globalThis.fetch = async (url) => {
    const u = String(url); pedidos.push(u);
    const r = /\/scoreboard/.test(u) ? tablero : /\/summary/.test(u) ? { header: { id: e.id, competitions: [{ ...copia(c), id: e.id }] }, pickcenter: pick } : /\/teams$/.test(u) ? { sports: [{ leagues: [{ teams: [{ team: { id: '8' } }, { team: { id: '2' } }] }] }] } : {};
    return new Response(JSON.stringify(r), { headers: { 'content-type': 'application/json' } });
  };
  return fn({ id: e.id, pedidos }).finally(() => { globalThis.fetch = real; });
}

test('un partido en juego dice lo mismo en la lista y en el detalle: los dos con la línea de cierre', () => conEspn('in', async ({ id }) => {
  const [lista] = (await getMarkets('nba', { date: '20260101' })).data, detalle = (await getMarkets('nba', { game: id })).data;
  assert.equal(lista.x.mkt, 1, 'la lista perdía la línea al empezar el partido');
  const p = (g) => g.markets.map((m) => [m.key, m.selections.map((s) => [s.line, s.p])]);
  assert.deepEqual(p(lista), p(detalle));
}));

test('un partido terminado muestra lo que se dijo antes de empezar, no un recálculo sin la línea', () => conEspn('post', async ({ id }) => {
  const { data } = await getPicks('nba', { date: '20260102' });
  assert.equal(data[0].fin, true);
  const fila = { gameId: id, market: 'spread', label: 'Hándicap local -4.5', name: 'Local', side: 0, line: '-4.5', pRaw: '0.561', p: '0.56', minOdds: '1.88', x: { mkt: 1 }, featured: true, status: 'ganada', score: '100-101' };
  const [g] = await conLoDicho({ picksDe: async (liga, ids) => (assert.deepEqual([liga, ids], ['nba', [id]]), [fila]) }, 'nba', data);
  assert.deepEqual(g.picks.map((p) => [p.market, p.line, p.p, p.featured, p.status]), [['spread', -4.5, 0.56, true, 'ganada']]);
  assert.equal(g.x.mkt, 1);
  assert.deepEqual((await conLoDicho({ picksDe: async () => [] }, 'nba', data))[0].picks, [], 'si ese día no se dijo nada, no se inventa');
  const pre = [{ gameId: '1', picks: [1] }];
  assert.equal(await conLoDicho({ picksDe: async () => { throw new Error('no se pide'); } }, 'nba', pre), pre);
}));

test('total entero: caer justo en la línea se devuelve, no cuenta como Menos', () => {
  const [mas, menos] = marketsFor('basketball', { kind: 'normal', mu: 3, sigma: 12.5, total: 230, sigmaT: 19.1 }, { total: 230 }).find((m) => m.key === 'ou').selections;
  assert.deepEqual([mas.p, menos.p].map((p) => +p.toFixed(4)), [0.5, 0.5]); // antes 48.96 y 51.04
  assert.equal(marketsFor('basketball', { kind: 'normal', mu: 3, sigma: 12.5, total: 230, sigmaT: 19.1 }, { total: 228.5 }).find((m) => m.key === 'ou').selections[0].p, twoWay(230, 19.1, 228.5));
});

test('el texto a favor y en contra no cuenta las devoluciones como intentos', () => {
  const vals = [6, 5, 5, 7, 6, 5, 5, 8, 5, 7], { pro } = propCase({ vals, line: 5, side: 'Over', loc: { where: 'home', vals } });
  assert.match(pro.find((r) => r.key === 'form').text, /Superó 5 en 5 de sus últimos 5 /);
  assert.match(pro.find((r) => r.key === 'loc').text, /en 5 de sus últimos 5$/);
});

test('el backtest mide la WNBA con sus propias constantes', () => {
  const dia = (n) => new Date(Date.UTC(2026, 4, 1 + n)).toISOString(), juegos = Array.from({ length: 40 }, (_, i) => ({ id: String(i), date: dia(i), homeId: i % 2 ? 'a' : 'b', awayId: i % 2 ? 'b' : 'a', homeScore: 90 + (i % 7), awayScore: 80 }));
  const ultimo = (id) => predict('basketball', [], juegos, { lg: { id, sport: 'basketball' } }).at(-1).model;
  assert.deepEqual([ultimo('wnba').sigma, ultimo('wnba').sigmaT, ultimo('nba').sigma], [SIGMA.wnba, SIGMA_T.wnba, SIGMA.basketball]);
  assert.ok(ultimo('wnba').mu / ultimo('nba').mu > 1.2, 'al final de la temporada la WNBA encoge menos (shrinkOf)');
});

test('jugadores: nuestro número pesa menos que el de la casa y separarse de ella no pone una línea arriba', () => {
  const l = lados(0.75, 1.87, 1.87); // decimos 75 % donde Betano dice 50 %
  assert.equal(l.p, +acerca(0.75, 0.5).toFixed(3));
  assert.ok(l.p > 0.5 && l.p < 0.6, String(l.p));
  assert.equal(l.semaforo, 'desconfia', 'el semáforo mira nuestro número solo');
  // Un precio que llega a «desde» tampoco se recomienda: no hay otra casa contra qué compararlo.
  const raro = lados(0.27, 5.2, 1.13);
  assert.ok(raro.casas.betano >= raro.desde && Math.abs(0.27 - raro.pMercado) <= 0.1);
  assert.equal(raro.semaforo, 'desconfia');
  for (let p = 0.02; p < 1; p += 0.01) for (const [a, b] of [[1.87, 1.87], [1.5, 2.45], [3.4, 1.28]]) {
    const x = lados(p, a, b);
    assert.ok(x.semaforo === 'desconfia' || x.casas.betano < x.desde, `${p} ${a}: ninguna sale como que vale la pena`);
  }
  assert.equal(lados(0.6, 1.9, null).p, 0.6, 'sin las dos cuotas queda nuestro número');
});

test('jugadores: mover la línea en la ficha sale de la misma cuenta que el número de la lista', () => {
  for (const [k, m, v, l, p] of [['count', 5.2, 6, 5.5, 0.44], ['normal', 22, 60, 24.5, 0.41], ['count', 0.8, 1, 0.5, 0.6]]) assert.ok(Math.abs(propOver(k, mediaPara(k, m, v, l, p), v, l) - p) < 1e-6);
  const eq = (id, name) => ({ id, name, abbr: name.slice(0, 3), color: '#112233' }), t = Date.now() + 2 * H, g = { id: '9', liga: 'nba', start: new Date(t).toISOString(), home: eq('10', 'Houston Rockets'), away: eq('25', 'Oklahoma City Thunder') };
  const c = { quien: { 7: ['Kevin Durant', '7', 'F', 1] }, props: [['7', 'pts', 'normal', 25.5, 0.5, 25.5, 49, 30]], bajas: {}, duda: [] };
  const [x] = lineasDe(g, c, { games: [{ t, at: Date.now(), props: { 'kevindurant|pts': [24.5, 1.9, 1.9] } }] }, Date.now()), pMas = x.lado === 'mas' ? x.p : 1 - x.p;
  assert.ok(Math.abs(propOver('normal', x.media, 49, 24.5) - pMas) < 2e-3);
});

test('registro de jugadores: guarda la versión y la cuota de la casa, y funciona igual sin esas columnas', async () => {
  const p = { gameId: '9', athleteId: '7', stat: 'pts', market: 'pts', kind: 'normal', line: 25.5, p: 0.5, mean: 25.5, variance: 49, n: 30, start: new Date(Date.now() + H).toISOString(), player: 'Kevin Durant' };
  const datos = [{ ...p, side: 'Over' }, { ...p, side: 'Under' }], casa = [{ ...p, side: 'Over', line: 24.5, betano: 1.9 }, { ...p, side: 'Under', line: 24.5, betano: 1.85 }];
  assert.deepEqual(propRows(datos, 'nba', casa).map((r) => [r.line, r.casa, typeof r.v]), [[25.5, [24.5, 1.9, 1.85], 'number']]);
  assert.equal(propRows(datos, 'nba')[0].casa, null);
  const guardadas = [], db = { pendingProps: async () => [], upsertProps: async (rows) => { if ('v' in rows[0]) throw new Error('no existe la columna v'); guardadas.push(...rows); } };
  const r = await runPropsTick({ db, games: async () => [{ id: '9', start: p.start, status: { state: 'pre' } }], props: async () => ({ data: datos }), box: async () => null });
  assert.deepEqual([r.frozen, guardadas.length, 'casa' in guardadas[0]], [1, 1, false]);
});

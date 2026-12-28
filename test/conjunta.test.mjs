// Combinadas del mismo partido (lib/conjunta.mjs): cuadran con los mercados sueltos y con lo que se puede contar a mano. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RANGO, celdasBasket, celdasDe, celdasFutbol, celdasTenis, conjunta, ladoDe, rangoDe } from '../lib/conjunta.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { matchDistFrom } from '../lib/tennis.mjs';

const cerca = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const app = (ms) => ms.map((m) => ({ key: m.key, opciones: m.selections.map((s) => ({ nombre: s.name, linea: s.line ?? null, p: s.p })) }));
const L = { key: '1x2', lado: 0 }, MAS = { key: 'ou', lado: 0, linea: 2.5 };

test('fútbol: gana local y Más 2.5 sale de la grilla, no de multiplicar', () => {
  const r = conjunta('soccer', celdasFutbol(1.9, 0.9), [L, MAS]);
  cerca(r.p, 0.3831, 1e-3); cerca(r.producto, 0.3173, 1e-3);
});

test('fútbol: gana sin que le marquen y marcador exacto también se cuentan', () => {
  const c = celdasFutbol(1.6, 1.1), wtn = { key: 'wtn_home', lado: 0 }, uno = { key: 'cs', lado: 0, nombre: '1-0' };
  cerca(conjunta('soccer', c, [wtn, L]).p, conjunta('soccer', c, [wtn]).p); // si gana sin que le marquen, gana
  cerca(conjunta('soccer', c, [wtn, { key: 'btts', lado: 0 }]).p, 0); // y no pueden marcar los dos
  cerca(conjunta('soccer', c, [uno, wtn]).p, conjunta('soccer', c, [uno]).p);
  assert.equal(conjunta('soccer', c, [{ key: 'cs', lado: 9, nombre: 'Otro' }, L]), null);
  assert.equal(conjunta('soccer', c, [{ key: 'ou_t1', lado: 0, linea: 0.5 }, L]), null);
});

test('sueltas: contar los finales da lo mismo que cada mercado publicado, en los tres deportes', () => {
  const casos = [['soccer', celdasFutbol(1.6, 1.1), marketsFor('soccer', { kind: 'poisson', lh: 1.6, la: 1.1 })], ['tennis', celdasTenis(0.63, 3, { c: 0.64, sigma: 0.04 }), marketsFor('tennis', { kind: 'tennis', dist: matchDistFrom(0.63, 3, { c: 0.64, sigma: 0.04 }) })]];
  let vistos = 0;
  for (const [dep, celdas, ms] of casos) for (const m of app(ms)) m.opciones.forEach((o, k) => {
    const r = conjunta(dep, celdas, [{ key: m.key, lado: ladoDe(m.key, o.nombre, k), linea: o.linea, nombre: o.nombre }]);
    if (r) { cerca(r.p, o.p, 2e-4); vistos++; }
  });
  assert.ok(vistos > 40, String(vistos));
});

test('con las p publicadas: cada una sola queda en lo publicado y la conjunta cabe entre sus límites', () => {
  const c = celdasFutbol(1.5, 1.2), a = { ...L, p: 0.52 }, b = { ...MAS, p: 0.47 }, no = { ...MAS, lado: 1, p: 0.53 };
  cerca(conjunta('soccer', c, [a]).p, 0.52, 1e-5);
  cerca(conjunta('soccer', c, [a, b]).p + conjunta('soccer', c, [a, no]).p, 0.52, 1e-4);
  const r = conjunta('soccer', c, [a, b]); assert.ok(r.p > r.producto && r.p < 0.47); cerca(r.producto, 0.52 * 0.47);
});

test('lo imposible da cero, la línea entera no cuenta la devolución y lo que no sale del marcador no se inventa', () => {
  const c = celdasFutbol(1.5, 1.2);
  cerca(conjunta('soccer', c, [{ key: 'btts', lado: 0, p: 0.5 }, { key: 'ou', lado: 1, linea: 1.5, p: 0.3 }]).p, 0);
  const g = celdasBasket({ mu: 3, sigma: 12, total: 220, sigmaT: 18 }), s = (lado, linea) => conjunta('basketball', g, [{ key: 'spread', lado, linea }]).p;
  cerca(s(0, -3) + s(1, 3), 1, 1e-9);
  for (const j of [{ key: 'corners_ou', lado: 0, linea: 9.5 }, { key: 'ah', lado: 0, linea: -0.75 }]) assert.equal(conjunta('soccer', c, [L, j]), null);
  assert.equal(conjunta('soccer', [], [L, MAS]), null);
});

test('básquet: ganador y total se multiplican; ganador y hándicap del mismo lado no', () => {
  const ms = app(marketsFor('basketball', { kind: 'normal', mu: 5, sigma: 12.5, total: 226, sigmaT: 19.1 }, { spread: -4.5, total: 226.5 })), c = celdasDe('basketball', 'nba', ms), p = (k, i) => ms.find((m) => m.key === k).opciones[i].p;
  const r = conjunta('basketball', c, [{ key: 'ml', lado: 0, p: p('ml', 0) }, { key: 'ou', lado: 0, linea: 226.5, p: p('ou', 0) }]); cerca(r.p, r.producto, 1e-6);
  cerca(conjunta('basketball', c, [{ key: 'ml', lado: 0, p: p('ml', 0) }, { key: 'spread', lado: 0, linea: -4.5, p: p('spread', 0) }]).p, p('spread', 0), 1e-4);
});

test('celdasDe: desde lo publicado se recupera el partido (fútbol y tenis)', () => {
  const f = celdasDe('soccer', 'epl', app(marketsFor('soccer', { kind: 'poisson', lh: 1.9, la: 0.9 })));
  cerca(conjunta('soccer', f, [L, MAS]).p, 0.3831, 2e-3);
  const t = celdasDe('tennis', 'atp', app(marketsFor('tennis', { kind: 'tennis', dist: matchDistFrom(0.7, 3) })));
  const r = conjunta('tennis', t, [{ key: 'ml', lado: 0 }, { key: 'first_set', lado: 0 }]); assert.ok(r.p > r.producto + 0.08); cerca(r.p, 0.58, 0.03);
  assert.deepEqual(celdasDe('soccer', 'epl', []), []);
});

test('conjunta con un jugador de la NBA: suma lo mismo que él solo, y va del lado que se midió', () => {
  const celdas = celdasBasket({ mu: 4, sigma: 12.5, total: 226, sigmaT: 19.1 }), pts = (x) => ({ key: 'jugador', liga: 'nba', quien: '1', stat: 'pts', local: true, lado: 0, p: 0.55, ...x }), ml = (lado) => ({ key: 'ml', lado, linea: null, p: lado ? 0.4 : 0.6 }), ou = (lado) => ({ key: 'ou', lado, linea: 226.5, p: 0.5 });
  const p = (...js) => conjunta('basketball', celdas, js).p, cerca = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, a + ' vs ' + b);
  cerca(p(pts({}), ml(0)) + p(pts({}), ml(1)), 0.55); cerca(p(pts({}), ou(0)) + p(pts({ lado: 1, p: 0.45 }), ou(0)), 0.5); // las partes suman lo publicado
  assert.ok(p(pts({}), ml(0)) > 0.55 * 0.6 + 0.01 && p(pts({ local: false }), ml(0)) < 0.55 * 0.6 - 0.01); assert.ok(p(pts({ stat: 'reb' }), ou(0)) < 0.55 * 0.5); assert.ok(p(pts({}), ml(0), ou(0)) > 0.55 * 0.3 + 0.02);
  for (const js of [[pts({ stat: '3pm' }), ml(0)], [pts({ liga: 'wnba' }), ml(0)], [pts({}), pts({ stat: 'reb' }), ml(0)]]) assert.equal(conjunta('basketball', celdas, js), null);
  assert.equal(conjunta('soccer', celdasFutbol(1.5, 1), [pts({}), { key: 'btts', lado: 0, p: 0.5 }]), null);
});

test('rangoDe: centrado en lo publicado, con el ancho medido; sin medida o sin mercados no se dice', () => {
  const nba = app(marketsFor('basketball', { kind: 'normal', mu: 5.2, sigma: 12.5, total: 226.2, sigmaT: 19.1 }, { spread: -4.5, total: 222.5 })), r = rangoDe('basketball', 'nba', nba);
  assert.deepEqual(r, { margen: { desde: Math.round(5.2 - RANGO.nba.margen), hasta: Math.round(5.2 + RANGO.nba.margen), p: 0.8 }, total: { desde: Math.round(226.2 - RANGO.nba.total), hasta: Math.round(226.2 + RANGO.nba.total), p: 0.8 } });
  assert.equal(rangoDe('basketball', 'euroliga', nba), null); assert.equal(rangoDe('soccer', 'epl', []), null);
  const f = rangoDe('soccer', 'epl', app(marketsFor('soccer', { kind: 'poisson', lh: 1.6, la: 1.1 }))).total; assert.deepEqual([f.desde, f.hasta], [1, 5]); assert.ok(f.p >= 0.8 && f.p < 0.9);
  const t = rangoDe('tennis', 'atp', app(marketsFor('tennis', { kind: 'tennis', dist: matchDistFrom(0.6, 3) }))).total; assert.ok(t.desde >= 15 && t.hasta <= 36 && t.p >= 0.8);
});

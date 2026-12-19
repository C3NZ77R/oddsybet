// Lógica pura del gráfico del detalle de un prop: acierto por ventana y recálculo al mover la línea.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as bm from '../public/betmath.js';
import { TABS, tabFromParam, tabGames, hitsAt, tabsModel, modelAt, lineBounds, snapLine, scaleMax, yOf, lineAtY, outcome, spreadLabels, summaryText, pctText } from '../public/prop-chart.js';

// 30 partidos, del más reciente al más antiguo: 24 de la temporada 2027 y 6 de la 2026; local/visita alternados; rival BOS cada 6.
const games = Array.from({ length: 30 }, (_, i) => ({
  eventId: `e${i}`, date: new Date(Date.UTC(2026, 11, 18) - i * 2 * 864e5).toISOString(), season: i < 24 ? 2027 : 2026,
  home: i % 2 === 0, opp: { id: i % 6 === 0 ? '2' : String(10 + (i % 5)), abbr: i % 6 === 0 ? 'BOS' : 'XXX' },
  result: i % 3 ? 'W' : 'L', stats: { pts: 10 + (i % 10) * 3 }, // 10, 13, …, 37, y se repite
}));
const valueOf = (g) => g.stats.pts;
const by = (list) => Object.fromEntries(list.map((t) => [t.id, t]));

test('tabGames: cada pestaña toma su ventana de splitGames', () => {
  assert.equal(tabGames(games, 'l5').length, 5);
  assert.equal(tabGames(games, 'l20').length, 20);
  assert.equal(tabGames(games, 'season').length, 24);
  assert.equal(tabGames(games, 'prev').length, 6);
  assert.equal(tabGames(games, 'home').length, 12);
  assert.ok(tabGames(games, 'away').every((g) => !g.home && g.season === 2027));
  assert.deepEqual(tabGames(games, 'h2h', { oppId: '2' }).map((g) => g.eventId), ['e0', 'e6', 'e12', 'e18', 'e24']);
  assert.equal(tabGames(games, 'h2h').length, 0);
  // Los filtros del detalle se aplican antes que la ventana.
  assert.ok(tabGames(games, 'l5', { base: { result: 'W' } }).every((g) => g.result === 'W'));
  assert.deepEqual(tabGames(games, 'l10'), bm.splitGames(games, { window: 'l10' }));
});

test('hitsAt: los empates con la línea no cuentan en la muestra', () => {
  assert.deepEqual(hitsAt([10, 20, 25, 30], 20, 'Over'), { hits: 2, n: 3, pushes: 1, games: 4, pct: 2 / 3 });
  assert.deepEqual(hitsAt([10, 20, 25, 30], 20, 'Under'), { hits: 1, n: 3, pushes: 1, games: 4, pct: 1 / 3 });
  assert.equal(hitsAt([], 20).pct, null);
});

test('tabsModel: % de acierto por pestaña y pestañas sin datos deshabilitadas con motivo', () => {
  const t = by(tabsModel({ games, valueOf, line: 20.5, side: 'Over', oppId: '2', oppAbbr: 'BOS', venue: 'home' }));
  assert.deepEqual(Object.keys(t), TABS.map((x) => x.id));
  assert.deepEqual([t.l5.hits, t.l5.n, t.l5.pct], [1, 5, 0.2]); // 10,13,16,19,22
  assert.deepEqual([t.l10.hits, t.l10.n], [6, 10]);
  assert.deepEqual([t.l20.hits, t.l20.n], [12, 20]);
  assert.equal(t.season.n, 24);
  assert.equal(t.h2h.label, 'vs BOS');
  assert.equal(t.h2h.n, 5);
  assert.equal(t.home.today, true);
  assert.equal(t.away.today, false);
  assert.ok(Object.values(t).every((x) => !x.disabled));

  const none = by(tabsModel({ games: games.slice(0, 24), valueOf, line: 20.5 }));
  assert.equal(none.h2h.disabled, true);
  assert.match(none.h2h.reason, /Sin partido próximo/);
  assert.equal(none.prev.disabled, true);
  assert.match(none.prev.reason, /temporada anterior/);
  assert.equal(none.prev.pct, null);
  const noRival = by(tabsModel({ games, valueOf, line: 20.5, oppId: '99', oppAbbr: 'LAL' }));
  assert.match(noRival.h2h.reason, /contra LAL/);
});

test('tabsModel: al mover la línea cambia el acierto de todas las pestañas', () => {
  const at = (line, side) => by(tabsModel({ games, valueOf, line, side, oppId: '2' }));
  assert.equal(at(9.5).l10.pct, 1);
  assert.equal(at(37.5).l10.pct, 0);
  assert.equal(at(24.5).l10.pct, 0.5);
  assert.equal(at(24.5, 'Under').l10.pct, 0.5);
  assert.equal(at(15.5, 'Under').l5.hits, 2);
  const push = at(22).l10; // un 22 en los últimos 10
  assert.deepEqual([push.pushes, push.n, push.hits], [1, 9, 5]);
  for (const line of [12.5, 20.5, 30.5]) assert.ok(at(line).season.pct >= at(line + 3).season.pct);
});

test('modelAt: la probabilidad y la cuota justa salen de betmath, sin otra cuenta', () => {
  const m = { kind: 'normal', mean: 24, variance: 36 };
  for (const line of [18.5, 24.5, 30.5, 25]) {
    const over = bm.propOver('normal', 24, 36, line);
    assert.deepEqual(modelAt(m, line, 'Over'), { p: over, fair: bm.price(over).fair });
    assert.equal(modelAt(m, line, 'Under').p, 1 - over);
  }
  assert.ok(modelAt(m, 20.5).p > modelAt(m, 28.5).p);
  const c = { kind: 'count', mean: 2.4, variance: 3 };
  assert.equal(modelAt(c, 2.5).p, bm.propOver('count', 2.4, 3, 2.5));
  assert.equal(modelAt(null, 24.5), null);
  assert.equal(modelAt({ kind: 'normal', mean: 24 }, 24.5), null);
  assert.equal(modelAt(m, NaN), null);
});

test('línea: rango, ajuste a medio punto y conversión de píxel a línea', () => {
  const b = lineBounds([12, 31, 27], 24.5);
  assert.deepEqual(b, { min: 0.5, max: 31.5, step: 0.5 });
  assert.equal(lineBounds([], undefined).max, 1.5);
  assert.equal(lineBounds([3], 8.5).max, 9.5);
  assert.equal(snapLine(24.3, b), 24.5);
  assert.equal(snapLine(24.2, b), 24);
  assert.equal(snapLine(-3, b), 0.5);
  assert.equal(snapLine(99, b), 31.5);
  assert.equal(snapLine(NaN, b), 0.5);
  const geo = { top: 20, plot: 200, max: 40 };
  assert.equal(scaleMax([10, 30], 20, 35), 35 * 1.1);
  assert.equal(yOf(0, geo), 220);
  assert.equal(yOf(40, geo), 20);
  assert.equal(yOf(20, geo), 120);
  assert.equal(yOf(400, geo), 20);
  assert.equal(lineAtY(120, geo, b), 20);
  assert.equal(lineAtY(yOf(24.5, geo), geo, b), 24.5);
  assert.equal(lineAtY(999, geo, b), 0.5);
  assert.equal(lineAtY(-50, geo, b), 31.5);
});

test('outcome y resumen textual', () => {
  assert.deepEqual([outcome(25, 24.5), outcome(24, 24.5), outcome(24, 24), outcome(24, 24.5, 'Under')], ['pos', 'neg', 'push', 'pos']);
  assert.equal(pctText(0.7), '70%');
  assert.equal(pctText(null), '—');
  assert.equal(summaryText({ title: 'Últimos 10 partidos', hits: 7, n: 10, pct: 0.7, line: 24.5, stat: 'puntos', avg: 25.14, median: 26 }), 'Últimos 10 partidos: superó 24.5 puntos en 7 de 10 partidos (70%). Promedio 25.1, mediana 26.');
  assert.match(summaryText({ title: 'L5', hits: 1, n: 4, pushes: 1, pct: 0.25, line: 22, side: 'Under', stat: 'puntos', avg: 20, median: 22 }), /quedó por debajo de 22 puntos en 1 de 4 partidos \(25%\) \(1 empate con la línea, no cuenta\)/);
  assert.equal(summaryText({ title: 'vs BOS', hits: 0, n: 0, pct: null }), 'vs BOS: sin partidos.');
});

test('spreadLabels: la línea queda en su sitio y las demás etiquetas se apartan sin salirse', () => {
  const far = spreadLabels([{ k: 'line', y: 50 }, { k: 'avg', y: 120 }, { k: 'med', y: 180 }], 18, 9, 210);
  assert.deepEqual(far.map((x) => x.y), [50, 120, 180]);
  const near = spreadLabels([{ k: 'line', y: 100 }, { k: 'avg', y: 104 }, { k: 'med', y: 98 }], 18, 9, 210);
  assert.equal(near[0].y, 100);
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(Math.abs(near[i].y - near[j].y) >= 18, JSON.stringify(near));
  const edge = spreadLabels([{ k: 'line', y: 205 }, { k: 'avg', y: 208 }, { k: 'med', y: 209 }], 18, 9, 210);
  assert.ok(edge.every((x) => x.y >= 9 && x.y <= 210));
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(Math.abs(edge[i].y - edge[j].y) >= 18, JSON.stringify(edge));
});

test('tabFromParam: pestaña de la URL', () => {
  assert.equal(tabFromParam('h2h'), 'h2h');
  assert.equal(tabFromParam('away'), 'away');
  assert.equal(tabFromParam(undefined), 'l10');
  assert.equal(tabFromParam('<x>'), 'l10');
});

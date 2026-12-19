// Backtest de props con la línea de producción: PROD reproduce propLine, filas sin fuga, variantes y comparación pareada. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base, moments, logRows, pAt, bets, paired, split, variants, statEntry, PROD, BEFORE, MINUTES } from '../scripts/props-backtest.mjs';
import { propLine, minutesMean } from '../lib/props.mjs';

const ten = [10, 14, 11, 18, 12, 16, 13, 19, 15, 17, 9, 20];
const day = (d) => `2026-01-${String(d).padStart(2, '0')}T00:00:00.000Z`;
// Del más reciente al más viejo, como getGamelog; el partido e11 es de 0 minutos.
const games = ten.map((v, i) => ({ eventId: `e${i + 1}`, date: day(i + 1), season: 2026, minutes: i === 10 ? 0 : 30, stats: { pts: i === 10 ? 0 : v, reb: i === 10 ? 0 : v % 7 } })).reverse();

test('PROD es propLine de hoy: misma media, varianza y línea en la normal y en los conteos', () => {
  const played = games.filter((g) => g.minutes > 0);
  for (const [stat, kind] of [['pts', 'normal'], ['reb', 'count']]) {
    const r = propLine(played.map((g) => g.stats[stat]), kind, 'basketball'), m = moments(base(games, stat, false), PROD[kind]);
    assert.ok(Math.abs(m.mean - r.mean) < 1e-12 && Math.abs(m.variance - r.variance) < 1e-12, stat);
  }
  // BEFORE cuenta el partido de 0 minutos y no lleva factor: la media baja.
  assert.ok(moments(base(games, 'pts', true), BEFORE).mean < moments(base(games, 'pts', false), PROD.normal).mean);
  assert.equal(base(games.slice(0, 7), 'pts', true), null);
  assert.equal(MINUTES.min5x10, minutesMean);
});

test('logRows: solo el game log previo, sin los partidos sin minutos ni los de la banca, con la línea de producción y su escalera', () => {
  const bench = games.map((g) => ({ ...g, eventId: `b${g.eventId}`, minutes: g.minutes && 10 }));
  const rows = logRows(new Map([['a', games], ['b', bench]]), 2026, ['pts', 'reb']);
  // e1..e8 tienen menos de 8 previos, e11 no jugó; b promedia 10 min.
  assert.deepEqual([...new Set(rows.map((r) => r.game))], ['e9', 'e10', 'e12']);
  assert.equal(logRows(new Map([['a', games]]), 2027, ['pts']).length, 0);
  const r = rows.find((x) => x.game === 'e12' && x.stat === 'pts');
  const before = games.filter((g) => g.date < day(12) && g.minutes > 0).map((g) => g.stats.pts);
  const own = propLine(before, 'normal', 'basketball');
  assert.equal(r.line, own.line);
  assert.equal(pAt(r, PROD.normal), own.pOver);
  assert.equal(r.final, 20);
  assert.ok(r.lines.length === 4 && r.lines.every((l) => l !== r.line && l > 0));
  assert.equal(bets([r], PROD.normal, 'line').length, 1);
  const ladder = bets([r], PROD.normal, 'ladder');
  assert.deepEqual(ladder.map((x) => x.won), [r.line, ...r.lines].map((l) => 20 > l));
  assert.ok(pAt(r, { ...PROD.normal, factor: 2 }, r.lines[3]) > ladder[4].p); // más varianza: más probable pasar una línea alta
});

test('paired, split y statEntry: diferencia por partido con su error; cada variante cambia un solo factor de PROD', () => {
  const rows = [['a', true], ['a', false], ['b', true]].map(([game, won]) => ({ game, won }));
  const loss = (p, w) => -Math.log(w ? p : 1 - p);
  const d = [(loss(0.6, true) - loss(0.5, true) + loss(0.6, false) - loss(0.5, false)) / 2, loss(0.6, true) - loss(0.5, true)];
  const p = paired(rows.map((r) => ({ ...r, p: 0.6 })), rows.map((r) => ({ ...r, p: 0.5 })));
  assert.ok(Math.abs(p.diff - (d[0] + d[1]) / 2) < 1e-12);
  assert.ok(Math.abs(p.se - Math.abs(d[0] - d[1]) / 2) < 1e-12);
  const s = split(['g1', 'g1', 'g2', 'g3', 'g4'].map((game) => ({ game })));
  assert.deepEqual([s.fit.length, s.test.length], [3, 2]);
  for (const kind of ['normal', 'count']) {
    const vs = variants(kind);
    assert.ok(!Object.values(vs).some((v) => JSON.stringify(v) === JSON.stringify(PROD[kind])));
    assert.ok(Object.entries(vs).every(([k, v]) => k === 'before' || Object.keys(v).filter((x) => v[x] !== PROD[kind][x]).length <= 2), kind);
    assert.ok(['var:all×1.2', 'var:all×1.8', 'var:blend×1', 'mean:half:min5x10', 'zero:true'].every((k) => vs[k]));
  }
  const all = logRows(new Map([['a', games]]), 2026, ['reb']);
  const e = statEntry({ fit: all.slice(0, 2), test: all.slice(2), hold: [] });
  assert.equal(e.kind, 'count');
  assert.equal(e.hold, undefined);
  assert.equal(e.fit.n, 2);
  assert.ok(e.variants['var:all×1'].test.ladder.diff !== 0 && e.variants.before.fit.line);
});

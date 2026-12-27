// Correcciones de la auditoría de fútbol (diciembre de 2026): cada prueba falla sin su arreglo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normEvent, normSchedule, sedeNeutral } from '../lib/espn.mjs';
import { jointGrid, statRates } from '../lib/corners.mjs';
import { marketsFor, picksOf, LINE_MIN_DC } from '../lib/markets.mjs';
import { tuneSoccer } from '../lib/soccer-tune.mjs';

const equipo = (homeAway, id, value) => ({ homeAway, team: { id }, score: { value } });
const evento = (o = {}) => ({ id: '1', date: '2026-05-30T19:00Z', seasonType: { name: o.ronda ?? 'Round of 16' }, season: { slug: o.slug }, competitions: [{ date: '2026-05-30T19:00Z', neutralSite: false, ...(o.leg && { leg: { value: o.leg } }),
  competitors: [equipo('home', '10', o.h ?? 1), equipo('away', '20', o.a ?? 0)], status: { period: 2, clock: 5400, type: { name: 'STATUS_FULL_TIME', state: 'post', completed: true }, ...o.status } }] });

test('final a un partido: sin ventaja de local en el historial ni en el partido por jugar; a ida y vuelta sí hay local', () => {
  const [f] = normSchedule({ events: [evento({ ronda: 'Final' })] }, 'soccer', 'ucl');
  assert.equal(f.neutral, true);
  assert.equal(normSchedule({ events: [evento({ ronda: 'Final', leg: 2 })] }, 'soccer', 'sudamericana')[0].neutral, false);
  assert.equal(normSchedule({ events: [evento({ ronda: 'Semifinals' })] }, 'soccer', 'ucl')[0].neutral, false);
  assert.equal(normSchedule({ events: [evento({ ronda: 'Final' })] }, 'soccer', 'copacolombia')[0].neutral, false); // su final se juega en casa de uno
  assert.equal(normEvent(evento({ slug: 'final' }), 'libertadores').neutral, true);
  assert.equal(normEvent(evento({ slug: 'semifinals' }), 'libertadores').neutral, false);
  assert.ok(sedeNeutral({}, '2025-26 Spanish Copa del Rey, Final', 'copadelrey') && !sedeNeutral({}, '2025 CONMEBOL Libertadores, Quarterfinals', 'libertadores') && sedeNeutral({ neutralSite: true }, null, 'nba'));
});

test('directo a penales: el marcador es el de los 90 y el partido cuenta; con prórroga no', () => {
  const con = (name, clock, period = 5) => normSchedule({ events: [evento({ status: { period, clock, type: { name, state: 'post', completed: true } } })] }, 'soccer', 'libertadores').length;
  assert.equal(con('STATUS_FINAL_PEN', 5640), 1);
  assert.equal(con('STATUS_FINAL_PEN', 7200), 0);
  assert.equal(con('STATUS_FINAL_PEN', undefined), 0); // sin reloj no se sabe
  assert.equal(con('STATUS_FINAL_AET', 7200, 4), 0);
});

test('ambos marcan sin línea: nunca más probable que el gol del que menos marca', () => {
  const de = (lh, la) => { const ms = marketsFor('soccer', tuneSoccer({ kind: 'poisson', lh, la }, 'epl')); return { b: ms.find((m) => m.key === 'btts').selections[0].p, v: ms.find((m) => m.key === 'ou_away' && m.selections[0].line === 0.5)?.selections[0].p ?? 1 - Math.exp(-la) }; };
  for (const [lh, la] of [[4, 0.2], [3.2, 0.35], [2.5, 0.3]]) { const { b, v } = de(lh, la); assert.ok(b <= v + 1e-9, `${lh}-${la}: ambos ${b}, visita ${v}`); }
  assert.ok(de(1.5, 1.2).b > 0.4); // lo normal no cambia
});

test('doble oportunidad con línea: bajo 70 % es una moneda al aire de dos en tres y no sale como pick', () => {
  const dc = (p) => [{ key: 'dc', label: 'Doble oportunidad', selections: [{ name: 'Local o empate', p, oddsy: 1.36, fair: 1 / p }, { name: 'Local o visitante', p: 0.65, oddsy: 1.4, fair: 1.54 }, { name: 'Empate o visitante', p: 0.6, oddsy: 1.5, fair: 1.67 }] }];
  assert.ok(Math.abs(LINE_MIN_DC - 0.7) < 1e-9);
  assert.equal(picksOf('soccer', dc(0.68), { league: 'epl', x: { mkt: 1 } }).length, 0);
  assert.equal(picksOf('soccer', dc(0.72), { league: 'epl', x: { mkt: 1 } }).length, 1);
  assert.equal(picksOf('soccer', dc(0.68), { league: 'epl', x: {} }).length, 1); // sin línea manda el registro, no este piso
});

test('conjunta de córners con θ enorme: probabilidades de verdad, no NaN', () => {
  const p = [0.2, 0.3, 0.3, 0.2];
  for (const t of [-900, -40, 40, 900]) { const g = jointGrid(p, p, t).flat(); assert.ok(g.every((x) => x >= 0 && Number.isFinite(x)) && Math.abs(g.reduce((s, x) => s + x, 0) - 1) < 1e-9, `θ ${t}`); }
});

test('statRates con el corte en texto: los mismos partidos que con el número; una fecha mala da error', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ date: `2026-0${1 + (i % 6)}-10T00:00:00Z`, homeId: 'a', awayId: 'b', corners: [5 + (i % 3), 4] })), corte = '2026-04-01T00:00:00Z';
  assert.equal(statRates(rows, 'corners', { asOf: corte }).league.n, 6); // antes: 0
  assert.deepEqual(statRates(rows, 'corners', { asOf: corte }), statRates(rows, 'corners', { asOf: Date.parse(corte) }));
  assert.throws(() => statRates(rows, 'corners', { asOf: 'ayer' }), TypeError);
});

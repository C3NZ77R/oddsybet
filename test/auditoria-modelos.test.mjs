// Fallos de la auditoría de cuotas y registro (2026-12-27): cada prueba es el caso que fallaba. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculoDe, jugadasDe, partidoDe } from '../lib/app2/cartelera.mjs';
import { desde, esEstrella } from '../lib/app2/comun.mjs';
import { cuentas } from '../lib/app2/registro.mjs';
import { selectionClv } from '../lib/bet-clv.mjs';
import { anchor, impliedPoisson } from '../lib/book.mjs';
import { sirve } from '../lib/cuenta/estrella.mjs';
import { ajustadas, marketsFor, minOdds } from '../lib/markets.mjs';
import { closing } from '../lib/picklog.mjs';
import { MODEL_V } from '../lib/learn.mjs';
import { bookLine, propLine } from '../public/betmath.js';
import { veredicto } from '../public/v2/js/base.js';

const H = 3_600_000, NOW = Date.parse('2026-12-27T15:00:00Z');
const juego = (league, id, l, v) => ({ id, league, start: new Date(NOW + 5 * H).toISOString(), status: { state: 'pre' }, home: { id: '1', name: l }, away: { id: '2', name: v } });

test('CLV: si Betano se volvió a leer y la cuota no se movió, el cierre se sabe y el CLV es 0; sin lectura nueva, null', () => {
  const g = (ml) => ({ t: NOW, teams: ['Miami Heat', 'Boston Celtics'], ml }), lee = (h, ml) => ({ key: 'k', readAt: new Date(NOW - h * H).toISOString(), game: g(ml) });
  const row = { gameStart: new Date(NOW).toISOString(), sport: 'basketball', market: 'ml', name: 'Local', side: 0, line: null, home: 'Miami Heat', away: 'Boston Celtics' }, hist = [lee(30, [2.1, 1.75]), lee(5, [1.9, 1.9])];
  assert.equal(closing(row, hist), null, 'la última lectura es de 5 h antes: no se sabe el cierre');
  assert.equal(closing(row, hist, [lee(5, [1.9, 1.9])]), null);
  assert.equal(closing(row, hist, [lee(-1, [1.2, 4])]), null, 'una lectura con el partido empezado no dice nada');
  const quieto = closing(row, hist, [lee(0.5, [1.9, 1.9])]);
  assert.deepEqual([quieto.take, quieto.close], [1.9, 1.9]);
  // La apuesta de la persona: tomó 2.10 un día antes y cerró en 1.90. Basta con el cierre.
  const partido = { home: { name: row.home }, away: { name: row.away }, start: row.gameStart }, sel = { market: 'ml', side: 'home', odds: 2.1, gameStart: row.gameStart };
  assert.deepEqual(selectionClv(sel, partido, hist, [lee(0.5, [1.9, 1.9])]), { close: 1.9, clv: 0.1053 });
  assert.deepEqual(selectionClv(sel, partido, [lee(1, [1.9, 1.9])]), { close: 1.9, clv: 0.1053 }, 'con una sola lectura, si es de las últimas 3 h');
  assert.equal(selectionClv(sel, partido, hist), null);
});

test('«Vale la pena» solo con la línea de otra casa a la misma hora; si no, ni precio ni jugada estrella', () => {
  const ms = () => [{ key: 'ml', label: 'Ganador', selections: [{ name: 'A. Uno', p: 0.62, oddsy: 1.61, betano: 1.52 }, { name: 'B. Dos', p: 0.38, oddsy: 2.63, betano: 2.4 }] },
    { key: 'ou_games', label: 'Total de games 22.5', selections: [{ name: 'Más', p: 0.39, oddsy: 2.56, line: 22.5, betano: 1.9 }, { name: 'Menos', p: 0.61, oddsy: 1.64, line: 22.5, betano: 1.78 }] }];
  const j = juego('challenger', 'ls77', 'Alan Uno', 'Beto Dos'), p = partidoDe(j, 'challenger'), betano = { at: NOW - 0.5 * H, fresh: true };
  const de = (x, lineAt) => jugadasDe(p, calculoDe('challenger', j, { x, markets: ms(), betano, lineAt }, { now: NOW }), NOW);
  for (const x of [{ few: 0, abs: 0, mkt: 1, bk: 1 }, { few: 0, abs: 0 }]) {
    const l = de(x), total = l.find((k) => k.mercado === 'ou_games');
    assert.ok(l.every((k) => !k.casas.betano || veredicto(k.casas.betano, k).tono !== 'si'), JSON.stringify(l));
    assert.deepEqual([total.casas.betano, total.duda, sirve(total, NOW)], [null, true, null]);
    assert.equal(l.find((k) => k.mercado === 'ml').casas.betano, 1.52, 'el precio que no contradice se sigue viendo');
  }
  const conLinea = de({ few: 0, abs: 0, mkt: 1 }, NOW), t = conLinea.find((k) => k.mercado === 'ou_games');
  assert.deepEqual([t, conLinea.find((k) => k.mercado === 'ml').casas.betano].map((k) => k?.duda), [undefined, undefined]);
  assert.equal(de({ few: 0, abs: 0, mkt: 1 }, NOW - 4 * H).find((k) => k.mercado === 'ou_games').casas.betano, null, 'línea y lectura de horas distintas');
});

test('la estrella no se adivina aunque la línea se mueva medio punto', () => {
  const j = juego('nba', '9', 'Detroit Pistons', 'Miami Heat'), ou = (l) => [{ key: 'ou', label: `Total de puntos ${l}`, selections: [{ name: 'Más', p: 0.43, oddsy: 2.33, line: l }, { name: 'Menos', p: 0.57, oddsy: 1.75, line: l }] }];
  const c = calculoDe('nba', j, { x: { mkt: 1 }, markets: ou(221.5), lineAt: NOW }, { now: NOW }), p = partidoDe(j, 'nba');
  assert.equal(jugadasDe(p, c, NOW).length, 1);
  assert.deepEqual(jugadasDe(p, c, NOW, { mercado: 'ou', seleccion: 'Menos', linea: 220.5 }), []);
  assert.deepEqual([esEstrella({ mercado: 'spread', seleccion: 'Local' }, 'spread', 'Visitante'), esEstrella({ mercado: 'ml', seleccion: 'Local' }, 'ml', 'Visitante'), esEstrella({ mercado: 'ml', seleccion: 'Local' }, 'ml', 'Local')], [true, false, true]);
});

test('un ajuste aprendido deja el 1X2 sumando 1, y los picks y las pantallas dicen lo mismo', () => {
  const model = { version: 1, sports: { soccer: { status: 'en_uso', v: MODEL_V.soccer, method: 'logit', sym: 1, markets: { '1x2': { a: 0, b: 1.25, s: 0 } }, leagues: {}, w: { few: 0, abs: 0 } } } };
  const markets = marketsFor('soccer', { kind: 'poisson', lh: 1.6, la: 1.0 }), x = { few: 0, abs: 0 }, m = markets.find((k) => k.key === '1x2'), ps = ajustadas('soccer', m, { model, league: 'epl', x });
  assert.ok(Math.abs(ps.reduce((a, b) => a + b) - 1) < 3e-4, String(ps));
  assert.ok(ps[0] > m.selections[0].p, 'el ajuste sí se nota');
  const op = calculoDe('epl', juego('epl', '9', 'Arsenal', 'Everton'), { x, markets }, { model, now: NOW }).mercados.find((k) => k.key === '1x2').opciones.map((o) => o.p);
  assert.deepEqual(op, ps);
  assert.deepEqual(ajustadas('soccer', m, { league: 'epl', x }), m.selections.map((s) => s.p), 'sin modelo, las mismas');
});

test('una línea que solo trae el total clava el total y respeta la proporción del modelo', () => {
  const model = { kind: 'poisson', lh: 1.5, la: 1.0 }, line = { total: { line: 2.5, p: 0.65 } }, { lh, la } = impliedPoisson(line, model);
  assert.ok(Math.abs(lh / la - 1.5) < 1e-9);
  const m = anchor('soccer', model, line, 0), over = marketsFor('soccer', m).find((k) => k.key === 'ou' && k.selections[0].line === 2.5).selections[0].p;
  assert.ok(Math.abs(over - 0.65) < 1e-3, String(over));
  assert.equal(m.p1x2, undefined);
});

test('«desde» es la cuota mínima del motor: nunca deja menos del 5 %', () => {
  for (let i = 500; i < 9500; i++) { const p = i / 10_000; assert.equal(desde(p), minOdds(p)); }
});

test('cuentas: varias jugadas de un partido no cuentan como sueltas', () => {
  // 100 partidos, cada uno con 4 jugadas al 50 % que caen todas igual; ganan 56. Sueltas parecerían 224 de 400 (2.4 errores).
  const rs = Array.from({ length: 400 }, (_, i) => ({ league: 'nba', gameId: String(i >> 2), p: 0.5, status: (i >> 2) < 56 ? 'ganada' : 'perdida' }));
  assert.equal(cuentas(rs).juicio, 'cumple');
  assert.equal(cuentas(rs).error, 0.05);
  assert.equal(cuentas(rs.map((r, i) => ({ ...r, gameId: String(i) }))).juicio, 'encima');
});

test('un dato que no es número no deja la línea del jugador dando vueltas', () => {
  assert.equal(bookLine('count', NaN, 2), null);
  const v = [5, 7, NaN, 4, 6, 8, 5, 6, 7, 5, 6, 4];
  assert.deepEqual(propLine(v, 'count', 'basketball'), propLine(v.filter(Number.isFinite), 'count', 'basketball'));
});

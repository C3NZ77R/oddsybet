// Los dos tiempos de un partido de fútbol (lib/mitades.mjs): suman uno, cuadran con lo publicado y con jugarlo muchas veces. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mitades, mitadesDe, PRIMERA } from '../lib/mitades.mjs';
import { celdasFutbol } from '../lib/conjunta.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { azar } from '../lib/pruebas.mjs';

const suma = (o) => Object.values(o).reduce((a, b) => a + b, 0), cerca = (a, b, e, m) => assert.ok(Math.abs(a - b) < e, m + ': ' + a + ' vs ' + b);
const celdas = celdasFutbol(1.6, 1.1), m = mitades(celdas);

test('cada grupo suma uno y el final es el mismo 1X2 de siempre', () => {
  for (const k of ['descanso', 'segundo', 'descansoFinal', 'primero']) cerca(suma(m[k]), 1, 1e-9, k);
  const fin = (f) => celdas.reduce((s, [i, j, p]) => (f(i, j) ? s + p : s), 0), total = fin(() => true);
  for (const [k, f] of [['local', (i, j) => i > j], ['empate', (i, j) => i === j], ['visitante', (i, j) => i < j]]) cerca(['local', 'empate', 'visitante'].reduce((s, d) => s + m.descansoFinal[d + '/' + k], 0), fin(f) / total, 1e-9, k);
  cerca(m.primero.nadie, fin((i, j) => i + j === 0) / total, 1e-9, 'nadie marca es el 0-0');
});
test('da lo mismo que jugar el partido 200.000 veces', () => {
  const dado = azar(7), N = 200_000, v = { descanso: 0, voltea: 0, primero: 0, algun: 0, mas: 0 }; let ac = 0; const tope = celdas.map((c) => (ac += c[2]));
  for (let n = 0; n < N; n++) {
    const u = dado() * ac; let lo = 0, hi = tope.length - 1; while (lo < hi) { const c = (lo + hi) >> 1; if (tope[c] < u) lo = c + 1; else hi = c; }
    const [i, j] = celdas[lo], goles = [...Array(i).fill(1), ...Array(j).fill(0)].map((h) => ({ h, t: dado() })), a = goles.filter((g) => g.h && g.t < PRIMERA).length, b = goles.filter((g) => !g.h && g.t < PRIMERA).length;
    if (a > b) v.descanso++; if (a < b && i > j) v.voltea++; if (a + b > 1.5) v.mas++; if (a > b || i - a > j - b) v.algun++;
    if (goles.length && goles.reduce((x, y) => (y.t < x.t ? y : x)).h) v.primero++;
  }
  for (const [k, p] of [['descanso', m.descanso.local], ['voltea', m.descansoFinal['visitante/local']], ['primero', m.primero.local], ['algun', m.algunTiempo.local], ['mas', m.masDescanso[1.5]]]) cerca(v[k] / N, p, 0.005, k);
});
test('mitadesDe: lo que ya es un mercado (primer gol, goles del primer tiempo) va con ese mismo número', () => {
  const de = (t1, p1x2) => marketsFor('soccer', { kind: 'poisson', lh: 1.6, la: 1.1, t1, p1x2 }).map((x) => ({ key: x.key, opciones: x.selections.map((s) => ({ nombre: s.name, p: s.p, linea: s.line ?? 0 })) }));
  const ms = de(0.45, [0.48, 0.27, 0.25]), x = mitadesDe('epl', ms), t = ms.filter((m) => m.key === 'ou_t1'), gol = ms.find((m) => m.key === 'first_goal').opciones;
  assert.deepEqual([x.masDescanso[0.5], x.masDescanso[1.5]], t.map((m) => m.opciones[0].p)); assert.deepEqual([x.primero.local, x.primero.nadie, x.primero.visitante], gol.map((o) => o.p));
  const sin = mitadesDe('epl', de()); assert.ok(Math.abs(sin.masDescanso[0.5] - x.masDescanso[0.5]) < 0.02, 'la cuenta propia queda cerca de la publicada');
});

test('mitadesDe: desde los mercados publicados; sin 1X2 o sin total no se dice nada', () => {
  const ms = marketsFor('soccer', { kind: 'poisson', lh: 1.6, la: 1.1 }).map((x) => ({ key: x.key, opciones: x.selections.map((s) => ({ nombre: s.name, p: s.p, linea: s.line ?? 0 })) })), x = mitadesDe('epl', ms);
  const local = ms.find((k) => k.key === '1x2').opciones[0].p;
  cerca(['local', 'empate', 'visitante'].reduce((s, d) => s + x.descansoFinal[d + '/local'], 0), local, 0.005, 'el mismo 1X2 publicado');
  assert.ok(x.descanso.empate > m.descansoFinal['empate/empate']); assert.equal(mitadesDe('epl', []), null); assert.equal(mitadesDe('epl', ms.filter((k) => k.key !== 'ou')), null);
});

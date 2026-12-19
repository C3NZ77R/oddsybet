// Córners y tarjetas: normalizador del summary (fixture real de col.1), tasas por equipo y mercados. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normMatchStats, statRates, expectedStat, statDist, cardsMarkets, cornersMarkets, leagueMatchIds, jointGrid, sidesOf, fitShape, statConfig, statMarketsFor } from '../lib/corners.mjs';
import { evaluate, paired, scores, cutOf } from '../scripts/stats-backtest.mjs';
import { MAX_P } from '../lib/pricing.mjs';

const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const R = (id, d, homeId, awayId, corners, cards = [2, 2]) => ({ id, date: `2026-01-${String(d).padStart(2, '0')}T20:00Z`, homeId, awayId, corners, cards });

test('córners: el summary de ESPN se normaliza a córners y tarjetas por lado', () => {
  const r = normMatchStats(fx('summary-col-stats.json'));
  assert.deepEqual(r, { id: '401843153', date: r.date, homeId: '4928', awayId: '9761', corners: [2, 2], cards: [1, 1], ref: r.ref });
  const j = fx('summary-col-stats.json');
  j.gameInfo = { officials: [{ fullName: 'Asistente Uno', order: 2 }, { fullName: ' Edwin Trujillo ', order: 1 }] };
  assert.equal(normMatchStats(j).ref, 'Edwin Trujillo'); // el central es order 1
  delete j.gameInfo;
  assert.equal(normMatchStats(j).ref, null);
  assert.ok(Date.parse(r.date));
});

test('córners: partido sin terminar o sin estadísticas devuelve null', () => {
  const j = fx('summary-col-stats.json');
  j.header.competitions[0].status.type.completed = false;
  assert.equal(normMatchStats(j), null);
  const k = fx('summary-col-stats.json');
  k.boxscore.teams[0].statistics = k.boxscore.teams[0].statistics.filter((s) => s.name !== 'wonCorners');
  assert.equal(normMatchStats(k), null);
  assert.equal(normMatchStats(null), null);
});

test('córners: el equipo que más genera tiene fuerza > 1 y el desconocido es la media', () => {
  // A saca 8 por partido, el resto 4
  const rows = [R('1', 1, 'A', 'B', [8, 4]), R('2', 2, 'C', 'A', [4, 8]), R('3', 3, 'B', 'C', [4, 4]), R('4', 4, 'A', 'C', [8, 4])];
  const rates = statRates(rows, 'corners', { prior: 2 });
  assert.ok(rates.teams.get('A').for > 1 && rates.teams.get('B').for < 1);
  assert.equal(rates.teams.get('A').n, 3);
  const e = expectedStat(rates, 'X', 'Y');
  close(e.home, rates.league.home);
  close(e.away, rates.league.away);
  assert.ok(expectedStat(rates, 'A', 'B').home > e.home);
  // asOf deja fuera lo posterior
  assert.equal(statRates(rows, 'corners', { asOf: Date.parse('2026-01-02T00:00Z') }).league.n, 1);
});

test('córners: las distribuciones suman 1 y el total es la suma de lados', () => {
  const d = statDist({ home: 5.4, away: 4.1, dispHome: 1.3, dispAway: 1.2 }, 25);
  close(sum(d.home), 1);
  close(sum(d.total), 1);
  close(sum(d.total.map((p, k) => p * k)), sum(d.home.map((p, k) => p * k)) + sum(d.away.map((p, k) => p * k)));
});

test('tarjetas: mercados con forma Market y probabilidades coherentes', () => {
  const ms = cardsMarkets({ home: 2.3, away: 2.6, dispHome: 1.1, dispAway: 1.1 });
  assert.ok(ms.length === 4);
  for (const m of ms) {
    assert.ok(m.key && m.label && m.selections.length);
    for (const s of m.selections) assert.ok(s.p > 0 && s.p < 1 && s.oddsy < s.fair, `${m.key} ${s.name}`);
  }
  const x12 = ms.find((m) => m.key.endsWith('_1x2'));
  close(sum(x12.selections.map((s) => s.p)), 1);
  const ou = ms.find((m) => m.key.endsWith('_ou'));
  for (let i = 0; i < ou.selections.length; i += 2) close(ou.selections[i].p + ou.selections[i + 1].p, 1);
  assert.ok(x12.selections[0].p < x12.selections[2].p); // la visita saca más
});

test('tarjetas: nada por encima de MAX_P; en un total cae la línea entera (Más y Menos)', () => {
  const ms = cardsMarkets({ home: 0.3, away: 4, dispHome: 1.1, dispAway: 1.1 });
  for (const m of ms) for (const s of m.selections) assert.ok(s.p <= MAX_P, `${m.key} ${s.name} ${s.line}`);
  const home = ms.find((m) => m.key === 'cards_home_ou'); // Menos 1.5 con media 0.3 sale al 96%
  assert.deepEqual(home.selections.map((s) => [s.name, s.line]), [['Más', 0.5], ['Menos', 0.5]]);
});

test('leagueMatchIds: a lo sumo 6 calendarios en vuelo y solo ids numéricos en la URL', async (t) => {
  const reply = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  const ids = [...Array.from({ length: 20 }, (_, i) => String(100 + i)), '../x', null];
  const urls = [];
  let active = 0, peak = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/teams')) return reply({ sports: [{ leagues: [{ teams: ids.map((id) => ({ team: { id } })) }] }] });
    urls.push(u.pathname);
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 2));
    active--;
    return reply({ events: [] });
  });
  assert.deepEqual(await leagueMatchIds('epl'), []);
  assert.equal(urls.length, 20);
  assert.ok(urls.every((p) => /\/teams\/\d+\/schedule$/.test(p)), urls.join());
  assert.ok(peak > 1 && peak <= 6, `pico ${peak}`);
});

// ---------- conjunta, árbitro, puerta y backtest ----------
const meanOf = (ps) => sum(ps.map((p, k) => p * k));
const varOf = (ps) => sum(ps.map((p, k) => p * (k - meanOf(ps)) ** 2));

test('conjunta: la cópula deja las marginales intactas; θ > 0 sube el empate y ensancha el total, θ < 0 lo estrecha', () => {
  const exp = { home: 2.4, away: 2.7, dispHome: 1.1, dispAway: 1.2 };
  const ind = statDist(exp, 15);
  const pos = statDist({ ...exp, shape: { theta: 2 } }, 15);
  const neg = statDist({ ...exp, shape: { theta: -2 } }, 15);
  for (const d of [pos, neg]) {
    close(sum(d.total), 1);
    d.home.forEach((p, k) => close(p, ind.home[k], 1e-6));
    d.away.forEach((p, k) => close(p, ind.away[k], 1e-6));
    assert.ok(d.grid.every((row) => row.every((p) => p >= 0)));
  }
  assert.ok(sidesOf(pos.grid)[1] > sidesOf(ind.grid)[1] && sidesOf(ind.grid)[1] > sidesOf(neg.grid)[1]);
  assert.ok(varOf(pos.total) > varOf(ind.total) && varOf(ind.total) > varOf(neg.total));
  close(sum(sidesOf(pos.grid)), 1);
  // θ = 0 es el producto de las marginales
  assert.deepEqual(jointGrid([0.5, 0.5], [0.25, 0.75], 0), [[0.125, 0.375], [0.125, 0.375]]);
});

// Generador determinista: f compartido por los dos lados (rho > 0) o repartido (rho < 0).
function synth(n, sign) {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pois = (m) => { let k = 0, p = Math.exp(-m), s = p; const u = rnd(); while (u > s && k < 40) { k++; p *= m / k; s += p; } return k; };
  const teams = ['A', 'B', 'C', 'D', 'E', 'F'];
  return Array.from({ length: n }, (_, i) => {
    const f = 0.4 + 1.2 * rnd();
    const d = new Date(Date.UTC(2025, 0, 1 + i, 20)).toISOString();
    const h = teams[i % 6], a = teams[(i + 1 + (i % 5)) % 6 === i % 6 ? (i + 2) % 6 : (i + 1 + (i % 5)) % 6];
    return { id: String(i), date: d, homeId: h, awayId: a, cards: [pois(2.5 * f), pois(2.5 * (sign > 0 ? f : 1.6 - f))], corners: [pois(5), pois(4)], ref: i % 2 ? 'Duro' : 'Blando' };
  });
}

test('fitShape: recupera el signo de la dependencia; con pocos partidos, independientes', () => {
  assert.ok(fitShape(synth(400, 1), 'cards').theta > 0.5);
  assert.ok(fitShape(synth(400, -1), 'cards').theta < -0.5);
  assert.deepEqual(fitShape(synth(10, 1), 'cards'), { theta: 0 });
});

test('árbitro: apagado por defecto; con refPrior el que saca más escala los dos lados y se encoge a 1', () => {
  const rows = Array.from({ length: 40 }, (_, i) => R(String(i), 1 + (i % 28), 'A', 'B', [5, 4], i % 2 ? [4, 4] : [1, 1])).map((r, i) => ({ ...r, ref: i % 2 ? 'Duro' : 'Blando' }));
  const off = statRates(rows, 'cards');
  assert.equal(off.refs.size, 0);
  close(expectedStat(off, 'X', 'Y', { ref: 'Duro' }).home, off.league.home);
  const on = statRates(rows, 'cards', { refPrior: 20, prior: Infinity });
  const k = on.refs.get('Duro').k;
  close(k, (20 * 1.6 + 20) / 40); // 20 partidos a 8 con media 5 → 1.6, encogido con 20 ficticios
  assert.ok(on.refs.get('Blando').k < 1);
  close(expectedStat(on, 'X', 'Y', { ref: 'Duro' }).home, on.league.home * k);
  close(expectedStat(on, 'X', 'Y', { ref: 'Nuevo' }).away, on.league.away); // desconocido o null: sin efecto
  close(expectedStat(on, 'X', 'Y').away, on.league.away);
  // prior Infinity: todos los equipos en la media (la línea base)
  assert.equal(on.teams.get('A').for, 1);
});

test('minDisp < 1 deja pasar la infradispersión y la pmf conserva la media con menos varianza', () => {
  const rows = Array.from({ length: 30 }, (_, i) => R(String(i), 1 + (i % 28), 'A', 'B', [5, 4], [2 + (i % 2), 3]));
  assert.equal(statRates(rows, 'cards').league.dispHome, 1);
  assert.ok(statRates(rows, 'cards', { minDisp: 0.5 }).league.dispHome === 0.5);
  const under = statDist({ home: 2.5, away: 2.5, dispHome: 0.6, dispAway: 1 }, 15);
  close(meanOf(under.home), 2.5, 1e-6);
  assert.ok(varOf(under.home) < varOf(under.away) && Math.abs(varOf(under.home) - 1.5) < 0.2);
});

test('puerta: sin configuración no se publica ni se pide nada; con ella, solo las claves aprobadas', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => { throw new Error('sin red'); });
  assert.deepEqual(statConfig('colombia', {}), []);
  assert.deepEqual(statConfig('colombia', { colombia: { cards: { publish: [] }, corners: { publish: [] } } }), []);
  assert.equal(await statMarketsFor('colombia', { config: [] }), null);
  assert.equal(fetched.mock.callCount(), 0);
  const config = statConfig('colombia', { colombia: { cards: { publish: [] }, corners: { prior: 48, shape: { theta: -1.5 }, publish: ['corners_away_ou', 'corners_1x2'] } } }, new Set());
  assert.deepEqual(statConfig('colombia', { colombia: { corners: { publish: ['corners_1x2'] } } }), []); // cerrados a mano (HELD)
  assert.deepEqual(config.map((c) => c.stat), ['corners']);
  const history = synth(120, 1);
  const mk = await statMarketsFor('colombia', { config, history });
  const ms = mk(Infinity, 'A', 'B');
  assert.deepEqual(ms.map((m) => m.key), ['corners_away_ou', 'corners_1x2']);
  for (const m of ms) for (const s of m.selections) assert.ok(s.p > 0 && s.p <= MAX_P && s.oddsy < s.fair);
  assert.equal(await statMarketsFor('colombia', { config, history: [] }), null);
  assert.equal(cornersMarkets({ home: 5, away: 4, dispHome: 1.4, dispAway: 1.3 }).length, 4);
});

test('data/stats-gate.json: lo publicado es exactamente lo que supera 2 EE contra la media de liga', () => {
  const gate = JSON.parse(readFileSync(new URL('../data/stats-gate.json', import.meta.url), 'utf8'));
  for (const lg of Object.values(gate)) for (const stat of ['cards', 'corners']) {
    const g = lg[stat];
    const pass = Object.entries(g.vsBase).filter(([, v]) => v.diff < 0 && -v.diff > lg.gateSe * v.se).map(([m]) => `${stat}_${m}`);
    assert.deepEqual([...g.publish].sort(), pass.sort());
  }
  assert.deepEqual(gate.colombia.cards.publish, []); // tarjetas: 0.5 EE, no se publican
});

test('backtest: paired da diferencia, error estándar y z; el corte es el día de inicio − 6 h', () => {
  const p = paired([1, 2, 3, 4], [2, 2, 5, 5]);
  assert.deepEqual([p.n, p.a, p.b, p.diff], [4, 2.5, 3.5, -1]);
  close(p.se, 0.4082, 1e-4);
  assert.equal(cutOf('2026-03-10T01:00Z'), Date.parse('2026-03-09T00:00Z'));
  assert.equal(cutOf('2026-03-10T20:00Z'), Date.parse('2026-03-10T00:00Z'));
});

test('backtest: walk-forward sin fuga, y la puerta abre solo con ventaja clara sobre la media de liga', () => {
  const rows = synth(420, 1);
  const split = rows[260].date.slice(0, 10);
  // Sin fuga: cambiar el resultado de un partido no mueve su propia predicción
  const test1 = rows.slice(300, 302);
  const a = scores(rows, test1, 'cards', { prior: 20 });
  const mut = rows.map((r) => (r.id === test1[1].id ? { ...r, cards: [9, 9] } : r));
  const b = scores(mut, [mut[300]], 'cards', { prior: 20 });
  close(a.ou[0], b.ou[0]);
  // Equipos sin efecto propio: nada pasa la puerta
  const flat = evaluate(rows, 'corners', { split, burn: 100 });
  assert.deepEqual(flat.publish, []);
  assert.equal(flat.n.fit + flat.n.test, rows.length);
  // El equipo A saca el triple de córners como visitante: el mercado de la visita pasa
  const strong = rows.map((r) => (r.awayId === 'A' ? { ...r, corners: [r.corners[0], r.corners[1] * 3] } : r));
  const e = evaluate(strong, 'corners', { split, burn: 100 });
  assert.ok(e.publish.includes('corners_away_ou'), JSON.stringify(e.teamVsBase));
  assert.ok(e.teamVsBase.away_ou.diff < 0 && -e.teamVsBase.away_ou.z > 2);
});

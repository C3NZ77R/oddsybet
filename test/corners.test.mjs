// Córners, tarjetas, remates y faltas: filas del marcador (fixture real de col.1), tasas por equipo y mercados. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTEOS, DOMINIO, MESES_VIVO, STAT_LEAGUES, desempacar, empacar, filasDe, getStatsHistory, mesesDesde, statRates, expectedStat, statDist, cardsMarkets, cornersMarkets, jointGrid, sidesOf, fitShape, statConfig, statMarketsFor } from '../lib/corners.mjs';
import { MERCADOS, VENTANAS, camina, cutOf, midePor, puerta, resumen } from '../scripts/stats-backtest.mjs';
import { dosColas, holm } from '../lib/pruebas.mjs';
import { MAX_P } from '../lib/pricing.mjs';

const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const R = (id, d, homeId, awayId, corners, cards = [2, 2]) => ({ id, date: `2026-01-${String(d).padStart(2, '0')}T20:00Z`, homeId, awayId, corners, cards });

// Un partido como llega en el marcador. cards: [equipo, jugador, 'a' (amarilla) o 'r' (roja)]; jugador null = cuerpo técnico.
const partido = ({ id = '1', completed = true, stats = [[5, 12, 4, 10], [3, 8, 2, 14]], cards = [], period = 2, name = 'STATUS_FULL_TIME', clock = 5400 } = {}) => ({ id, date: '2026-03-01T20:00Z', season: { year: 2026 }, competitions: [{ date: '2026-03-01T20:00Z', status: { period, clock, type: { completed, name } },
  competitors: ['home', 'away'].map((homeAway, i) => ({ homeAway, score: String(i), team: { id: String(10 + i) }, statistics: ['wonCorners', 'totalShots', 'shotsOnTarget', 'foulsCommitted'].map((n, k) => ({ name: n, displayValue: String(stats[i][k]) })) })),
  details: cards.map(([t, j, c]) => ({ team: { id: String(10 + t) }, yellowCard: c === 'a', redCard: c === 'r', ...(j && { athletesInvolved: [{ id: j }] }) })) }] });
const fila = (o) => filasDe({ events: [partido(o)] })[0];

test('marcador de ESPN: una fila por partido terminado, con los seis conteos por lado', () => {
  assert.deepEqual(fila({}), { id: '1', date: '2026-03-01T20:00:00.000Z', season: 2026, homeId: '10', awayId: '11', homeScore: 0, awayScore: 1, aet: false, corners: [5, 3], shots: [12, 8], sot: [4, 2], fouls: [10, 14], cards: [0, 0], saves: [1, 4] });
  assert.equal(fila({ completed: false }), undefined);
  assert.deepEqual(filasDe(null), []);
  // Los dos en cero es que ESPN no lo contó; sin faltas ni detalles tampoco se sabe si hubo tarjetas.
  const vacio = fila({ stats: [[0, 0, 0, 0], [0, 0, 0, 0]] });
  assert.deepEqual(CONTEOS.map((k) => vacio[k]), [null, null, null, null, null, null]);
  // Prórroga: números de 120 minutos. Directo a penales: de 90.
  assert.deepEqual([fila({ period: 4 }).aet, fila({ period: 5, name: 'STATUS_FINAL_PEN', clock: 7200 }).aet, fila({ period: 5, name: 'STATUS_FINAL_PEN' }).aet], [true, true, false]);
  const real = filasDe(fx('scoreboard-year-colombia.json'));
  assert.ok(real.length > 5 && real.every((r) => r.homeId && Date.parse(r.date) && Number.isInteger(r.homeScore) && r.cards && !r.corners), String(real.length));
});

test('tarjetas como las paga Betano: roja 2, la segunda amarilla no suma, el cuerpo técnico no cuenta', () => {
  assert.deepEqual(fila({ cards: [[0, 'x', 'a'], [0, 'y', 'a'], [1, 'z', 'r']] }).cards, [2, 2]);
  assert.deepEqual(fila({ cards: [[0, 'x', 'a'], [0, 'x', 'a'], [0, 'x', 'r']] }).cards, [3, 0]); // doble amarilla: tope de 3
  assert.deepEqual(fila({ cards: [[0, null, 'a'], [1, null, 'r']] }).cards, [0, 0]);
});

test('foto compacta: empacar y desempacar devuelve lo mismo, con los huecos', () => {
  const rows = [fila({}), { ...fila({ id: '2' }), corners: null, date: '2026-03-02T01:30:00.000Z' }];
  const vuelta = desempacar(JSON.parse(JSON.stringify(empacar(rows, 'x'))));
  for (const [i, r] of vuelta.entries()) assert.deepEqual(r, Object.fromEntries(Object.keys(r).map((k) => [k, rows[i][k]])));
  assert.deepEqual(desempacar(undefined), []);
  for (const l of STAT_LEAGUES) { // las fotos publicadas: con partidos y con los seis conteos
    const j = JSON.parse(readFileSync(new URL(`../data/stats-${l}.json`, import.meta.url), 'utf8')), rs = desempacar(j);
    assert.ok(rs.length > 200 && Date.parse(j.at) && CONTEOS.every((k) => rs.filter((r) => r[k]).length > 0.9 * rs.length), l);
  }
});

test('historial: la foto más los meses que falten, sin prórrogas; un mes caído deja la foto', async (t) => {
  assert.deepEqual(mesesDesde('2026-11-20T00:00Z', Date.parse('2027-01-03T00:00Z')), ['202611', '202612', '202701']);
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url));
    if (urls.length > 1) return new Response('{}', { status: 500 });
    return new Response(JSON.stringify({ events: [partido({ id: '900001' }), partido({ id: '900002', period: 4 })] }), { headers: { 'content-type': 'application/json' } });
  });
  const rows = await getStatsHistory('sudamericana'), foto = JSON.parse(readFileSync(new URL('../data/stats-sudamericana.json', import.meta.url), 'utf8'));
  assert.equal(rows.length, foto.rows.length + 1);
  assert.ok(rows.some((r) => r.id === '900001') && !rows.some((r) => r.id === '900002'));
  assert.ok(new Set(urls).size <= MESES_VIVO && urls.every((u) => /scoreboard\?dates=\d{6}&limit=1000$/.test(u)), urls.join());
});

test('dominio: con más goles esperados el local saca más córners y el visitante menos; sin dif no cambia nada', () => {
  const rates = statRates([R('1', 1, 'A', 'B', [6, 4]), R('2', 2, 'B', 'A', [6, 4])], 'corners'), e = (o) => expectedStat(rates, 'A', 'B', o), base = e();
  close(e({ mul: DOMINIO.corners, dif: 1 }).home / base.home, Math.exp(DOMINIO.corners / 2));
  close(e({ mul: DOMINIO.corners, dif: 1 }).away / base.away, Math.exp(-DOMINIO.corners / 2));
  assert.deepEqual([e({ mul: 0.2 }).home, e({ mul: 0.2, dif: NaN }).home], [base.home, base.home]);
});

test('conteos: un partido sin esa estadística no entra en sus tasas', () => {
  const rows = [R('1', 1, 'A', 'B', [6, 4]), { ...R('2', 2, 'B', 'A', [6, 4]), corners: null }];
  assert.deepEqual([statRates(rows, 'corners').league.n, statRates(rows, 'cards').league.n], [1, 2]);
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
  assert.deepEqual(statConfig('colombia', { colombia: { corners: { publish: ['corners_1x2'] } } }, new Set(['corners'])), []); // cerrados a mano (HELD)
  assert.deepEqual(config.map((c) => c.stat), ['corners']);
  const history = synth(120, 1);
  const mk = await statMarketsFor('colombia', { config, history });
  const ms = mk(Infinity, 'A', 'B');
  assert.deepEqual(ms.map((m) => m.key), ['corners_away_ou', 'corners_1x2']);
  const dom = await statMarketsFor('colombia', { config: [{ ...config[0], mul: 0.2 }], history }), gana = (dif) => dom(Infinity, 'A', 'B', dif)[1].selections[0].p;
  assert.ok(gana(1.5) > gana(0) && gana(0) > gana(-1.5));
  for (const m of ms) for (const s of m.selections) assert.ok(s.p > 0 && s.p <= MAX_P && s.oddsy < s.fair);
  assert.equal(await statMarketsFor('colombia', { config, history: [] }), null);
  assert.equal(cornersMarkets({ home: 5, away: 4, dispHome: 1.4, dispAway: 1.3 }).length, 4);
});

test('data/stats-gate.json: lo publicado es exactamente lo que pasa la puerta, y los parámetros son los de hoy', () => {
  const gate = JSON.parse(readFileSync(new URL('../data/stats-gate.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(gate), STAT_LEAGUES);
  const pasa = puerta(Object.fromEntries(Object.entries(gate).map(([l, g]) => [l, Object.fromEntries(CONTEOS.map((s) => [s, g[s].vsBase]))])));
  for (const l of STAT_LEAGUES) for (const s of CONTEOS) {
    assert.deepEqual(gate[l][s].publish, pasa[l][s], `${l} ${s}`);
    assert.equal(gate[l][s].mul, DOMINIO[s]);
  }
});

test('puerta: hay que ganar en las tres ventanas y pasar Holm entre todos los medidos', () => {
  const v = (diff, z) => ({ diff, z }), m = (a, p, r, z) => ({ ajuste: v(a), prueba: v(p), reciente: v(r), fuera: v(0, z) });
  const una = (x) => puerta({ l: { corners: { ou: x, '1x2': m(-1, -1, -1, -9) } } }).l.corners;
  assert.deepEqual(una(m(-1, -1, -1, -5)), ['corners_ou', 'corners_1x2']);
  assert.deepEqual(una(m(1, -1, -1, -5)), ['corners_1x2']); // perdía en el ajuste
  assert.deepEqual(una(m(-1, -1, 1, -5)), ['corners_1x2']); // y en lo más reciente
  assert.deepEqual(una(m(-1, -1, -1, -1.5)), ['corners_1x2']);
  assert.deepEqual(holm([dosColas(-9), dosColas(-2.1), dosColas(-0.1)]), [true, false, false]); // −2,1 solo no alcanza entre tres
});

test('backtest: resumen con el error por partido o por semana, el mayor; el corte es el día de inicio − 6 h', () => {
  const x = (v, d, id) => ({ v, date: `2026-03-${d}T20:00Z`, id }), p = resumen([x(-1, '02', 'a'), x(0, '03', 'b'), x(-2, '10', 'c'), x(-1, '11', 'd')]);
  assert.deepEqual([p.n, p.diff], [4, -1]);
  close(p.se, Math.sqrt(2) / 4, 1e-4);
  assert.equal(cutOf('2026-03-10T01:00Z'), Date.parse('2026-03-09T00:00Z'));
  assert.equal(cutOf('2026-03-10T20:00Z'), Date.parse('2026-03-10T00:00Z'));
});

test('backtest: camina sin ver el futuro, y la ventaja sale solo donde el equipo de verdad saca más', () => {
  const rows = synth(420, 1).map((r, i) => ({ ...r, season: 2022 + Math.floor(i / 140), homeScore: 1, awayScore: 1 })), o = { mul: 0, burn: 100 };
  const a = camina(rows, 'cards', 'epl', o), k = a.findIndex((x) => x.id === '301');
  const mut = camina(rows.map((r) => (Number(r.id) >= 301 ? { ...r, cards: [9, 9] } : r)), 'cards', 'epl', o);
  assert.deepEqual(a.slice(0, k), mut.slice(0, k));
  assert.ok(a.length > 300 && a.every((x) => MERCADOS.every((m) => Number.isFinite(x.dif[m]))));
  const z = (rs) => midePor(camina(rs, 'corners', 'epl', o)).away_ou.fuera.z;
  assert.ok(z(rows) > -2.5); // equipos iguales: nada que ganarle a la media
  assert.ok(z(rows.map((r) => (r.awayId === 'A' ? { ...r, corners: [r.corners[0], r.corners[1] * 3] } : r))) < -2.5); // el visitante A saca el triple
  assert.deepEqual(Object.keys(VENTANAS), ['ajuste', 'prueba', 'reciente']);
});

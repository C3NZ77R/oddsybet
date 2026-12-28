import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lectura, lee, RACHA } from '../public/v2/js/pantallas/rachas.js';
import { calculoDe } from '../lib/app2/cartelera.mjs';
import { armarRachas, baseDe, cuantos, EVENTOS, fallo, porEquipo, porSuerte, rachaDeJugador, rachasDelPartido, resultado, siguen, ultimos, vistaTenis } from '../lib/app2/rachas.mjs';
import { antesDeCada, conPeso, filasDe, mercado, porAzar, resumen } from '../scripts/rachas-estudio.mjs';
import { azar } from '../lib/pruebas.mjs';

const DIA = 86_400_000, T0 = Date.parse('2026-12-26T18:00:00Z'), iso = (t) => new Date(t).toISOString();
// n partidos del equipo 1 (uno por semana hacia atrás desde T0), con marcador según f(i); i = 0 es el más reciente
const serie = (n, f, paso = 7) => Array.from({ length: n }, (_, i) => { const [h, a] = f(i); return { id: `r${i}`, date: iso(T0 - (i + 1) * paso * DIA), homeId: '1', awayId: `9${i % 5}`, homeScore: h, awayScore: a, neutral: false }; });
const { gana, mas25, btts } = EVENTOS.futbol;

test('ultimos: cuenta los 10 anteriores y nunca el propio partido ni los de después', () => {
  const vs = porEquipo(serie(14, (i) => (i === 3 ? [0, 1] : [2, 0]))).get('1');
  const us = ultimos(vs, gana, { antes: T0 });
  assert.equal(us.length, 10); assert.equal(cuantos(us), 9);
  assert.deepEqual(us.map((u) => u.si), [true, true, true, false, true, true, true, true, true, true]);
  const corte = vs[2].t, antes = ultimos(vs, gana, { antes: corte }); // parado en el tercer partido
  assert.ok(antes.every((u) => u.t < corte)); assert.equal(antes[0].id, 'r3');
});
test('ultimos: sin 10 partidos, o con más de un año, no hay racha', () => {
  assert.equal(ultimos(porEquipo(serie(9, () => [2, 0])).get('1'), gana, { antes: T0 }), null);
  assert.equal(ultimos(porEquipo(serie(12, () => [2, 0], 40)).get('1'), gana, { antes: T0 }), null); // el décimo es de hace 400 días
});
test('resultado: el empate no es ganar, el Menos es el revés y lo igual a la línea no cuenta', () => {
  const v = { pf: 1, pa: 1 };
  assert.equal(resultado(v, gana), false); assert.equal(resultado(v, btts), true); assert.equal(resultado(v, btts, null, 'menos'), false); assert.equal(resultado(v, mas25), false); assert.equal(resultado(v, mas25, 2.5, 'menos'), true);
  const nba = EVENTOS.basket.total; assert.equal(resultado({ pf: 110, pa: 100 }, nba, 210), null); assert.equal(resultado({ pf: 110, pa: 101 }, nba, 210.5), true); assert.equal(resultado({ pf: 110, pa: 101 }, nba, 210.5, 'menos'), false);
});
test('vistaTenis: sin dobles ni retiros, y el total de juegos solo a tres sets', () => {
  const r = { won: true, opp: 'B', date: iso(T0), doubles: false };
  assert.equal(vistaTenis({ ...r, score: '6-4 7-6(5)' }).juegos, 23);
  assert.equal(vistaTenis({ ...r, score: '6-4 3-6 7-6(5) 6-2' }).juegos, null); assert.equal(vistaTenis({ ...r, won: false, score: '4-6 3-6 1-6' }).juegos, null);
  assert.equal(vistaTenis({ ...r, score: '6-4 (ret.)' }), null); assert.equal(vistaTenis({ ...r, score: 'W/O' }), null); assert.equal(vistaTenis({ ...r, score: '6-4 6-4', doubles: true }), null);
});

test('estudio: cada fila usa solo lo anterior; cambiar el futuro no cambia ni la racha ni la estimación', () => {
  const pasado = serie(60, (i) => (i % 3 === 1 ? [0, 1] : [2, 1]), 5), futuro = pasado.map((r, i) => (i < 5 ? { ...r, homeScore: 9, awayScore: 0 } : r));
  const filas = (rs) => filasDe('1', porEquipo(rs).get('1'), mas25, () => ({ p: 0.5 }));
  const [a, b] = [filas(pasado), filas(futuro)];
  assert.equal(a.length, 50); // 60 partidos − los 10 primeros
  assert.deepEqual(a.slice(5), b.slice(5)); // los que se jugaron antes del cambio
  assert.equal(a[4].k, b[4].k); // y el primero cambiado: cambia si se cumplió, no la racha que traía
  assert.notEqual(a[4].w, b[4].w);
  const en = (rs) => antesDeCada([...rs].reverse(), 'soccer', 'epl'), [x, y] = [en(pasado), en(futuro)];
  assert.ok(x.size > 10); assert.deepEqual(x.get('r5'), y.get('r5')); assert.deepEqual(x.get('r4'), y.get('r4')); // el r4 se estima antes de jugarse
});
test('estudio: con menos de 200 casos dice cuántos son y no da número', () => {
  const f = (n) => Array.from({ length: n }, (_, i) => ({ quien: `e${i % 20}`, partido: i, k: 9, w: i % 4 ? 1 : 0, p: 0.7 }));
  assert.deepEqual(resumen(f(199)), { casos: 199, salio: null, modelo: null, margen: null });
  const m = mercado(f(400)); assert.equal(m.filas[9].salio, 0.75); assert.equal(m.filas[9].casos, 400); assert.equal(m.alta.casos, 400); assert.equal(m.base, 0.75); assert.ok(m.filas[9].margen > 0);
  assert.equal(m.pagan.alta.casos, 0); // a 0,70 la cuota justa no llega a 1,70
});
test('estudio guardado: los tres deportes, con fuente, fechas, casos y sin números de muestras chicas', () => {
  const e = JSON.parse(readFileSync(new URL('../data/rachas-estudio.json', import.meta.url), 'utf8'));
  for (const d of ['futbol', 'basket', 'tenis']) for (const [k, m] of Object.entries(e.deportes[d].mercados)) {
    const de = { ...e.deportes[d], ...m }; assert.ok(EVENTOS[d][k], `${d} ${k}`); assert.ok(de.fuente && de.desde < de.hasta && de.sujetos > 0, `${d} ${k}: procedencia`); assert.equal(m.filas.length, 11);
    assert.equal(m.filas.reduce((s, f) => s + f.casos, 0), m.casos); for (const f of [...m.filas, m.alta, ...m.pagan.filas, m.pagan.alta]) assert.equal(f.salio == null, f.casos < e.minimo);
  }
});

const ESTUDIO = { deportes: { futbol: { mercados: { gana: { filas: [{ de10: 9, casos: 300, salio: 0.62, margen: 0.05 }] }, mas25: { filas: [{ de10: 1, casos: 250, salio: 0.4, margen: 0.06 }, { de10: 10, casos: 40, salio: null, margen: null }] } } } } };
test('siguen: dice si la racha pesa solo cuando ya se midió revolviendo', () => {
  const con = (pesa) => { const e = structuredClone(ESTUDIO); e.deportes.futbol.mercados.gana.pesa = pesa; return siguen(e, 'futbol', 'gana', 9); };
  assert.equal(con(false).pesa, false); assert.equal(con(true).pesa, true); assert.equal('pesa' in siguen(ESTUDIO, 'futbol', 'gana', 9), false);
});

test('porAzar: con partidos sin memoria no ve nada, y si de verdad sigue la racha la ve', () => {
  const dado = azar(7), filas = (empuje) => Array.from({ length: 40 }, (_, q) => { const ult = []; return Array.from({ length: 70 }, (_, i) => { const p = 0.55, racha = ult.length === 10 && ult.reduce((a, b) => a + b, 0) >= 8, w = dado() < p + (racha ? empuje : 0) ? 1 : 0; ult.push(w); if (ult.length > 10) ult.shift(); return { quien: q, partido: q + '-' + i, t: i, w, p }; }); }).flat();
  const [nada, sigue] = [porAzar(filas(0), { veces: 200 }), porAzar(filas(0.25), { veces: 200 })]; assert.ok(nada > 0.05, 'sin memoria: ' + nada); assert.ok(sigue < 0.02, 'con memoria: ' + sigue);
  const d = conPeso({ futbol: { mercados: { a: { azar: 0.001 }, b: { azar: 0.03 }, c: {} } }, tenis: { mercados: { d: { azar: 0.6 } } } }).futbol.mercados;
  assert.deepEqual([d.a.pesa, d.b.pesa, d.c.pesa], [true, false, undefined]); // 0,03 sola pasaría; mirando tres, no
});

test('siguen: la fila de k, el «no» al revés y null cuando no hay muestra', () => {
  assert.deepEqual(siguen(ESTUDIO, 'futbol', 'gana', 9), { casos: 300, salio: 0.62, margen: 0.05 });
  assert.equal(siguen(ESTUDIO, 'futbol', 'mas25', 9, 'menos').salio, 0.6); assert.equal(siguen(ESTUDIO, 'futbol', 'mas25', 10), null); assert.equal(siguen(ESTUDIO, 'tenis', 'gana', 9), null);
});
test('fallo: sin precio leído no juzga el precio; muy por encima de nuestra cuenta, desconfía', () => {
  const p = 0.7, base = 0.4; // vale 1,43 y vale la pena desde 1,50
  assert.equal(fallo({ p, base }).precio, null); assert.match(fallo({ p, base }).texto, /1\.50 o más/);
  assert.equal(fallo({ p, base, betano: 1.3 }).texto, 'La racha es de verdad, pero ya la cobran.');
  assert.equal(fallo({ p, base, betano: 1.45 }).precio, 'justo'); assert.equal(fallo({ p, base, betano: 1.55 }).precio, 'si'); assert.equal(fallo({ p, base, betano: 2 }).precio, 'desconfia');
  assert.equal(fallo({ p: 0.56, base: 0.54 }).racha, 'comun'); assert.equal(fallo({ p: 0.45, base: 0.3 }).racha, 'corta'); assert.equal(fallo({ p: 0.502, base: 0.33 }).racha, 'moneda');
});

// Una liga de 6 equipos donde el 1 gana casi siempre
const liga = () => { const out = []; for (let k = 0; k < 60; k++) { const [a, b] = [(k % 5) + 2, ((k + 2) % 5) + 2]; if (a !== b) out.push({ id: `x${k}`, date: iso(T0 - (k + 1) * 4 * DIA), homeId: String(a), awayId: String(b), homeScore: k % 2, awayScore: 1, neutral: false }); } return [...serie(12, (i) => (i === 2 ? [0, 1] : [1, 0])), ...out]; };
const partido = { id: '500', start: iso(T0 + DIA), status: { state: 'pre' }, home: { id: '1', name: 'Arsenal' }, away: { id: '3', name: 'Fulham' } };
const m1x2 = (betano) => ({ key: '1x2', label: 'Resultado', selections: [{ name: 'Local', p: 0.7, betano }, { name: 'Empate', p: 0.18 }, { name: 'Visitante', p: 0.12 }] });
const cuenta = (betano) => calculoDe('epl', partido, { markets: [m1x2(betano)], x: { mkt: 1 }, betano: betano ? { at: T0, fresh: true } : null }, { now: T0 }).mercados;
test('rachasDelPartido: la jugada, sus 10 con rival y marcador, la base de su liga y nuestra estimación (no la racha)', () => {
  const equipos = porEquipo(liga()), [r, ...mas] = rachasDelPartido({ liga: 'epl', g: partido, vistas: [equipos.get('1'), equipos.get('3')], equipos, mercados: cuenta(1.3), nombre: (id) => `Equipo ${id}`, estudio: ESTUDIO, leida: iso(T0) });
  assert.equal(mas.length, 0); assert.equal(r.id, 'epl-500-1x2-local'); assert.equal(r.partido, 'epl-500'); assert.equal(r.texto, 'Gana Arsenal'); assert.equal(r.de, 'local'); assert.equal(r.k, 9); assert.equal(r.p, 0.7);
  assert.equal(r.ultimos.length, 10); assert.deepEqual(r.ultimos[2], { fecha: iso(T0 - 21 * DIA), rival: 'Equipo 92', casa: true, marcador: '0-1', si: false });
  assert.equal(r.base, Math.round(baseDe(equipos, gana, { antes: T0 + DIA }) * 1000) / 1000); assert.ok(r.base < 0.6); assert.equal(r.siguen.salio, 0.62); assert.deepEqual(r.casas, { betano: 1.3 }); assert.equal(r.fallo.precio, 'no');
});
test('porSuerte: cuántas rachas daría el azar con las reglas de la app', () => {
  const cerca = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
  cerca(porSuerte(0.5), 176 / 1024); // 7, 8, 9 o 10 de 10 con una moneda (7 de 10 le saca 20 puntos justos: cuenta)
  cerca(porSuerte(0.75), 0.75 ** 10); // pasa siempre: solo 10 de 10 le saca 20 puntos
  assert.equal(porSuerte(0.85), 0); // aquí ninguna racha dice nada
  let salen = 0; const N = 20_000; let x = 7; const azar = () => (x = (x * 48271) % 2147483647) / 2147483647; // la misma cuenta, tirando la moneda
  for (let i = 0; i < N; i++) { let k = 0; for (let j = 0; j < 10; j++) k += azar() < 0.4 ? 1 : 0; if (k >= 7 && k / 10 - 0.4 >= 0.2) salen++; }
  assert.ok(Math.abs(salen / N - porSuerte(0.4)) < 0.006);
});
test('de un partido salen primero las rachas que hoy es más probable que sigan, no las más largas', () => {
  const equipos = porEquipo(liga()), ou = { key: 'ou', label: 'Total de goles 2.5', selections: [{ name: 'Más', p: 0.2, line: 2.5 }, { name: 'Menos', p: 0.8, line: 2.5 }] };
  const mercados = calculoDe('epl', partido, { markets: [m1x2(), ou], x: { mkt: 1 }, betano: null }, { now: T0 }).mercados, cuenta2 = { esperadas: 0, salieron: 0 };
  const mucho = new Map([...equipos, ...Array.from({ length: 12 }, (_, i) => [`g${i}`, Array.from({ length: 12 }, (_, j) => ({ t: T0 - (j + 1) * DIA, id: `g${i}-${j}`, pf: 3, pa: 2, casa: true, rival: 'z', marcador: '3-2' }))])]); // una liga de muchos goles: los pocos goles del 1 sí son racha
  const rs = rachasDelPartido({ liga: 'epl', g: partido, vistas: [equipos.get('1'), []], equipos: mucho, mercados, estudio: ESTUDIO, cuenta: cuenta2 });
  assert.deepEqual(rs.map((r) => [r.evento, r.k, r.p]), [['mas25', 10, 0.8], ['gana', 9, 0.7]]);
  const alreves = rachasDelPartido({ liga: 'epl', g: partido, vistas: [equipos.get('1'), []], equipos: mucho, mercados: mercados.map((m) => (m.key === 'ou' ? { ...m, opciones: m.opciones.map((o) => ({ ...o, p: 0.5 })) } : m)), estudio: ESTUDIO });
  assert.deepEqual(alreves.map((r) => [r.evento, r.k]), [['gana', 9], ['mas25', 10]]);
  assert.equal(cuenta2.salieron, 2); assert.ok(cuenta2.esperadas > 0);
});
test('rachaDeJugador: contra la línea de hoy, en el lado de la racha', () => {
  const juegos = Array.from({ length: 30 }, (_, i) => ({ date: iso(T0 - (i + 1) * 2 * DIA), minutes: 30, home: i % 2 === 0, opp: { abbr: 'LAL' }, stats: { pts: i < 10 ? (i === 4 ? 30 : 18) : i % 2 ? 30 : 18 } }));
  const l = { id: 'nba-7-pts', stat: 'pts', statNombre: 'puntos', linea: 24.5, lado: 'mas', p: 0.42, inicio: iso(T0 + DIA), partido: 'nba-1', deporte: 'basket', liga: 'nba', jid: '7', casas: { betano: null } };
  const r = rachaDeJugador(l, juegos, ESTUDIO); assert.equal(r.lado, 'menos'); assert.equal(r.id, 'nba-7-pts-menos'); assert.equal(r.k, 9); assert.equal(r.p, 0.58); assert.equal(r.hecho, 'hizo menos de 24,5 puntos'); assert.equal(r.ultimos[4].si, false); assert.equal(r.siguen, null);
  assert.equal(rachaDeJugador(l, juegos.slice(0, 12), ESTUDIO), null); // con tan pocos no se sabe qué hace siempre
});

// Dobles de las fuentes: nada sale a la red
const vacio = { estudio: () => ESTUDIO, juegos: async () => [], mercados: async () => ({ data: [] }), resultados: async () => [], libro: async () => null, modelo: async () => null, dia: async () => null, estrellas: async () => new Map(), nombres: async () => new Map(), forma: async () => ({ own: { singles: [], doubles: [] }, ls: { singles: [], doubles: [] } }), ranking: async () => [], torneos: async () => ({ events: [] }), props: async () => null, log: async () => null };
test('ruta: con partido, la racha sale con la p que se publica; los otros deportes dicen lo próximo', async () => {
  const de = { ...vacio, juegos: async (l, d) => (l === 'epl' && d === '20261227' ? [partido] : l === 'nba' && d === '202612' ? [{ ...partido, id: '9', start: iso(T0 + 4 * DIA), home: { id: '1', name: 'New York Knicks' }, away: { id: '2', name: 'Boston Celtics' } }] : []),
    mercados: async (l) => ({ data: l === 'epl' ? [{ gameId: '500', markets: [m1x2()], betano: null }] : [] }), resultados: async (l) => (l === 'epl' ? liga() : []), nombres: async () => new Map([['92', 'Chelsea FC']]),
    torneos: async (t) => ({ events: t === 'atp' ? [{ id: '1', name: 'Brisbane International', date: '2027-01-03T05:00Z', endDate: '2027-01-11T05:00Z', groupings: [{ grouping: { slug: 'mens-singles' } }] }] : [] }) };
  const r = await armarRachas({ now: T0, de });
  assert.equal(r.parcial, undefined); assert.equal(r.rachas.length, 1); assert.equal(r.rachas[0].ultimos[2].rival, 'Chelsea'); assert.equal(r.rachas[0].casas.betano, null); assert.equal(r.rachas[0].leida, null);
  const { suerte, ...fut } = r.deportes.futbol; assert.deepEqual(fut, { partidos: 1, proximo: null }); assert.equal(suerte.salieron, 1); assert.ok(suerte.esperadas > 0 && suerte.esperadas < 0.3); assert.equal(r.deportes.basket.suerte, undefined); assert.equal(r.deportes.basket.proximo.texto, 'Knicks vs. Celtics'); assert.equal(r.deportes.tenis.proximo.texto, 'Brisbane International'); assert.equal(r.deportes.tenis.proximo.liga, 'atp');
  // Lo que ya calculó la cartelera se usa tal cual, sin repetir la cuenta
  const ya = await armarRachas({ now: T0, de: { ...de, mercados: async (l) => { if (l === 'epl') throw new Error('no hacía falta'); return { data: [] }; }, dia: async (db, l) => (l === 'epl' ? { 500: { mercados: cuenta().map((m) => ({ ...m, opciones: m.opciones.map((o) => ({ ...o, p: 0.66 })) })), leida: null } } : null) } });
  assert.equal(ya.parcial, undefined); assert.equal(ya.rachas[0].p, 0.66);
  // La jugada estrella no se cuenta por aquí; si no se entiende cuál es, ese partido no sale
  const con = (pick) => armarRachas({ now: T0, de: { ...de, estrellas: async () => new Map([['epl-500', pick]]) } }).then((x) => x.rachas.length);
  assert.equal(await con({ mercado: '1x2', seleccion: 'Local', linea: null }), 0); assert.equal(await con({}), 0); assert.equal(await con({ mercado: 'btts', seleccion: 'Sí' }), 1);
});
test('ruta: sin nada que jugar no inventa; con una fuente caída responde lo demás y lo marca', async () => {
  const r = await armarRachas({ now: T0, de: vacio }); assert.deepEqual(r.rachas, []); assert.equal(r.deportes.futbol.proximo, null); assert.deepEqual(r.deportes.tenis.llegan, []); assert.equal(r.estudio, ESTUDIO);
  const c = await armarRachas({ now: T0, de: { ...vacio, juegos: async (l) => { if (l === 'nba') throw new Error('ESPN respondió 403'); return []; } } }); assert.equal(c.parcial, true); assert.deepEqual(c.rachas, []);
  // Una fuente que no contesta no deja esperando a nadie
  const lenta = await armarRachas({ now: T0, plazo: 30, de: { ...vacio, juegos: (l) => (l === 'nba' ? new Promise(() => {}) : Promise.resolve([])) } }); assert.equal(lenta.parcial, true); assert.equal(lenta.deportes.futbol.partidos, 0);
});

test('pantalla: lee la fila de la racha, junta las de 8 o más solo si hace falta y dice cuánto promete de más', () => {
  const fila = (de10, casos, salio, modelo = null) => ({ de10, casos, salio, modelo, margen: 0.02 }), E = { deportes: { tenis: { mercados: { gana: { base: 0.5, filas: [fila(2, 900, 0.42), fila(9, 2457, 0.658)], alta: { desde: 8, casos: 10578, salio: 0.62 }, pagan: { filas: [fila(2, 500, 0.3, 0.31), fila(9, 90, null)], alta: { desde: 8, casos: 3811, salio: 0.4, modelo: 0.39 } } } } } } };
  const nueve = lee(E, 'tenis', 'gana', 9); assert.equal(nueve.salio, 0.658); assert.equal(nueve.normal, 0.5); assert.equal(nueve.junta, null);
  assert.equal(lectura(nueve, 9, 200), 'La racha promete 24 puntos de más. Frente a lo normal, la racha suma 16 puntos.');
  const paga = lee(E, 'tenis', 'gana', 9, true); assert.equal(paga.junta, 8); assert.equal(paga.casos, 3811); assert.equal(paga.normal, 0.39); assert.match(lectura(paga, 9, 200), /ya lo decía/);
  assert.equal(lee(E, 'tenis', 'gana', 2, true).junta, null); assert.match(lectura({ salio: null, normal: null, casos: 43 }, 9, 200), /43 casos así\. Con menos de 200/); assert.equal(lee(E, 'tenis', 'total', 9), null);
  for (const [d, m] of Object.entries(EVENTOS)) assert.deepEqual(Object.keys(RACHA[d]).sort(), Object.keys(m).sort());
});

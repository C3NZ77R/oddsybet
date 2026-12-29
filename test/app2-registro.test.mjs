import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGINA, cuentas, filaDe, partes, plata, rutas, sinSuerte, textoSello, tramos } from '../lib/app2/registro.mjs';
import { azar } from '../lib/pruebas.mjs';
import { textoSello as textoPantalla } from '../public/v2/js/pantallas/registro.js';

const HORA = 3_600_000, NOW = Date.parse('2026-12-26T18:00:00Z'), pg = (t) => new Date(t).toISOString().replace('.000Z', '+00:00'); // como responde PostgREST
const DEP = { epl: 'soccer', laliga: 'soccer', nba: 'basketball', atp: 'tennis', challenger: 'tennis' };
let serie = 0;
const fila = (x = {}) => { const league = x.league ?? 'epl', game_id = x.game_id ?? String(1000 + serie++), market = x.market ?? 'ml';
  return { id: `${league}:${game_id}:${market}`, source: 'live', league, sport: DEP[league], game_id, game_start: pg(NOW - 5 * HORA), home: 'Local FC', away: 'Visita FC', market, label: 'Ganador', name: 'Local', line: null, p: 0.6, featured: true, status: 'ganada', score: '2-0', reason: null, logged_at: pg(NOW - 9 * HORA), betano_odds: null, ...x }; };

// Una base de mentira que entiende las rutas que arma el registro. Los id los ordena a su manera (sin mirar los signos), como
// Postgres con su alfabeto: si el módulo los comparara en JavaScript, la paginación se rompería aquí.
const orden = (a, b) => { const l = (s) => s.replace(/[^a-z0-9]/g, ''); return l(a) < l(b) ? -1 : l(a) > l(b) ? 1 : a < b ? -1 : a > b ? 1 : 0; };
const partir = (s) => { const out = ['']; let n = 0, c = false; for (const x of s) { if (x === '"') c = !c; if (!c && x === '(') n++; if (!c && x === ')') n--; if (x === ',' && !n && !c) out.push(''); else out[out.length - 1] += x; } return out; };
function baseDe(tabla) {
  const pedidas = [], cmp = (col, a, b) => (col === 'game_start' ? Date.parse(a) - Date.parse(b) : col === 'id' ? orden(a, b) : a < b ? -1 : a > b ? 1 : 0);
  const cumple = (r, col, op) => { const m = /^(eq|lt|lte|gte|is|in)\.(.*)$/s.exec(op), v = m[2].replace(/^"|"$/g, '');
    if (m[1] === 'is') return String(r[col]) === v;
    if (m[1] === 'in') return partir(m[2].slice(1, -1)).some((x) => x.replaceAll('"', '') === String(r[col]));
    const d = cmp(col, r[col], v); return { eq: d === 0, lt: d < 0, lte: d <= 0, gte: d >= 0 }[m[1]]; };
  const cond = (r, s) => (s.startsWith('and(') ? partir(s.slice(4, -1)).every((x) => cond(r, x)) : cumple(r, s.slice(0, s.indexOf('.')), s.slice(s.indexOf('.') + 1)));
  const rest = async (ruta) => {
    pedidas.push(ruta);
    const [t, qs] = ruta.split('?'), ps = qs.split('&').map((x) => { const i = x.indexOf('='); return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))]; }), uno = (k) => ps.find((p) => p[0] === k)?.[1];
    assert.equal(t, 'pick_log');
    const cols = uno('select').split(','), por = (uno('order') ?? '').split(',').filter(Boolean).map((o) => o.split('.'));
    const rs = tabla.filter((r) => ps.every(([k, v]) => (['select', 'order', 'limit', 'offset'].includes(k) ? true : k === 'or' ? partir(v.slice(1, -1)).some((x) => cond(r, x)) : cumple(r, k, v))))
      .sort((a, b) => { for (const [c, d] of por) { const x = cmp(c, a[c], b[c]); if (x) return d === 'desc' ? -x : x; } return 0; });
    const des = Number(uno('offset') ?? 0);
    return rs.slice(des, des + Number(uno('limit') ?? 1000)).map((r) => Object.fromEntries(cols.map((c) => { assert.ok(c in r, `columna ${c}`); return [c, r[c]]; })));
  };
  const camel = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]));
  return { pedidas, rest, paged: async (ruta) => (await rest(ruta)).map(camel) };
}
const q = (ps) => (n, re, ob) => { const v = ps[n] ?? ''; if (!v && !ob) return ''; if (!re.test(v)) throw Object.assign(new Error(`Parámetro inválido: ${n}`), { status: 400 }); return v; };
const pide = (nombre, db, ps = {}) => rutas[nombre].armar({ q: q(ps), db, now: NOW });
async function todo(db, ps) { const filas = [], tandas = []; let desde = ''; do { const r = await pide('registro', db, { ...ps, desde }); filas.push(...r.filas); tandas.push(r.filas.length); desde = r.sigue; assert.ok(tandas.length < 60, 'no termina'); } while (desde); return { filas, tandas }; }

// 400 partidos amontonados en muy pocas horas y con id que el alfabeto de JavaScript ordena distinto
const LIGAS = Object.keys(DEP), ESTADOS = ['ganada', 'perdida', 'ganada', 'nula', 'ganada', 'perdida', 'pendiente'];
const MUCHAS = Array.from({ length: 400 }, (_, i) => fila({ league: LIGAS[i % 5], game_id: `${DEP[LIGAS[i % 5]] === 'tennis' ? 'ls' : ''}${7000 + ((i * 37) % 400)}`, market: ['ml', 'ou', 'ou_games', 'dnb'][i % 4], game_start: pg(NOW - (1 + (i % 3)) * HORA), status: ESTADOS[i % 7], p: 0.5 + (i % 40) / 100, featured: i % 6 !== 0 }));

test('registro: pasa por todas, sin repetir ni saltarse ninguna, con muchas a la misma hora', async () => {
  const db = baseDe(MUCHAS), { filas, tandas } = await todo(db, { todas: '1' });
  assert.equal(filas.length, 400); assert.equal(new Set(filas.map((f) => f.id)).size, 400);
  assert.deepEqual(tandas, [60, 60, 60, 60, 60, 60, 40]);
  for (let i = 1; i < filas.length; i++) assert.ok(filas[i - 1].inicio >= filas[i].inicio);
  assert.ok(db.pedidas.every((r) => /&limit=61$/.test(r) && /&sport=eq\./.test(r)), 'cada consulta va por deporte y con tope');
});
test('registro: una fila que entra arriba mientras se baja no descuadra lo que sigue', async () => {
  const tabla = [...MUCHAS], db = baseDe(tabla), una = await pide('registro', db, { todas: '1' });
  tabla.push(fila({ game_start: pg(NOW - 60_000) }));
  const dos = await pide('registro', db, { todas: '1', desde: una.sigue }), vistas = new Set(una.filas.map((f) => f.id));
  assert.equal(dos.filas.length, PAGINA); assert.ok(dos.filas.every((f) => !vistas.has(f.id)));
});
test('registro: justo una página llena no promete otra', async () => {
  const r = await pide('registro', baseDe(MUCHAS.slice(0, PAGINA)), { todas: '1' });
  assert.equal(r.filas.length, PAGINA); assert.equal(r.sigue, null);
});
test('registro: cada filtro trae lo suyo y todo lo suyo', async () => {
  const db = baseDe(MUCHAS), ve = async (ps, f) => { const { filas } = await todo(db, ps); assert.equal(filas.length, MUCHAS.filter(f).length, JSON.stringify(ps)); return filas; };
  await ve({}, (r) => r.featured);
  assert.ok((await ve({ deporte: 'tenis' }, (r) => r.featured && r.sport === 'tennis')).every((f) => f.deporte === 'tenis'));
  assert.ok((await ve({ liga: 'nba', todas: '1' }, (r) => r.league === 'nba')).every((f) => f.liga === 'nba'));
  for (const estado of ['ganada', 'perdida', 'nula', 'pendiente']) assert.ok((await ve({ resultado: estado }, (r) => r.featured && r.status === estado)).every((f) => f.estado === estado));
  await ve({ deporte: 'futbol', liga: 'laliga', resultado: 'perdida' }, (r) => r.featured && r.league === 'laliga' && r.status === 'perdida');
  assert.deepEqual(await pide('registro', db, { deporte: 'tenis', liga: 'nba' }), { filas: [], sigue: null });
});
test('registro: ni lo que no se mostró ni lo que no ha empezado', async () => {
  const db = baseDe([fila({ game_id: '1' }), fila({ game_id: '2', source: 'shadow' }), fila({ game_id: '3', game_start: pg(NOW + HORA), status: 'pendiente' })]);
  assert.deepEqual((await pide('registro', db, { todas: '1' })).filas.map((f) => f.partido), ['epl-1']);
  for (const id of ['epl-2', 'epl-3']) assert.deepEqual((await pide('registro', db, { partido: id })).filas, []);
});
test('registro: un partido trae sus jugadas, la principal primero, y nada de otro', async () => {
  const db = baseDe([fila({ game_id: '7', market: 'ou', featured: false, line: 2.5, p: 0.8 }), fila({ game_id: '7', market: 'dnb', p: 0.6 }), fila({ game_id: '77' })]);
  assert.deepEqual((await pide('registro', db, { partido: 'epl-7' })).filas.map((f) => f.id), ['epl-7-dnb', 'epl-7-ou']);
});
test('registro: lo que no entiende lo rechaza', async () => {
  const db = baseDe(MUCHAS), corte = `${pg(NOW)}~futbol~epl:1:ml`;
  for (const ps of [{ deporte: 'golf' }, { liga: 'noexiste' }, { liga: 'epl&x=1' }, { resultado: 'casi' }, { todas: 'si' }, { partido: 'epl-../1' }, { desde: 'ayer' }, { desde: `${corte}),or=(id.gt.0` }, { desde: corte.replace('futbol', 'golf') }])
    await assert.rejects(pide('registro', db, ps), (err) => err.status === 400, JSON.stringify(ps));
  assert.equal(db.pedidas.length, 0);
});
test('registro: si la base falla, lo dice sin contar por qué', async () => {
  const rota = { rest: async () => { throw new Error('clave secreta'); }, paged: async () => { throw new Error('clave secreta'); } };
  for (const n of ['registro', 'resumen', 'calibracion']) await assert.rejects(pide(n, rota), (err) => err.status === 502 && !/secreta/.test(err.message));
});

test('huella: servidor y pantalla arman el mismo texto, y un punto la cambia', () => {
  const r = fila({ game_id: '9', market: 'spread', line: '-4.50', p: '0.6123' }), f = filaDe(r);
  assert.equal(textoSello(f), 'oddsy|epl-9-spread|2026-12-26T13:00:00.000Z|Local FC|Visita FC|Local|-4.5|0.6123');
  assert.equal(textoPantalla(JSON.parse(JSON.stringify(f))), textoSello(f));
  assert.match(f.sello, /^[0-9a-f]{64}$/); assert.equal(filaDe({ ...r }).sello, f.sello);
  assert.notEqual(filaDe({ ...r, p: 0.6223 }).sello, f.sello); assert.notEqual(filaDe({ ...r, line: -5.5 }).sello, f.sello);
  assert.equal(filaDe({ ...r, status: 'perdida', score: '0-3' }).sello, f.sello); // el resultado llega después: no la toca
});

test('cuentas: las anuladas no suman ni restan', () => {
  const g = cuentas([fila({ p: 0.7 }), fila({ p: 0.5, status: 'perdida' }), fila({ p: 0.9, status: 'nula' })]);
  assert.deepEqual([g.n, g.ganadas, g.esperadas, g.dicho, g.salio], [2, 1, 1.2, 0.6, 0.5]);
  assert.equal(cuentas([fila({ status: 'nula' })]).n, 0);
});
test('cuentas: con pocas no hay veredicto; con muchas, solo si la suerte no alcanza', () => {
  const de = (n, g, p = 0.6) => cuentas(Array.from({ length: n }, (_, i) => fila({ p, status: i < g ? 'ganada' : 'perdida' }))).juicio;
  assert.equal(de(29, 29), 'pocas'); assert.equal(de(100, 60), 'cumple'); assert.equal(de(100, 52), 'cumple'); // ±9,8 puntos caben por suerte
  assert.equal(de(100, 50), 'debajo'); assert.equal(de(100, 70), 'encima');
});
test('plata: siempre lo mismo, al precio de Betano, y la duda se mide por partido', () => {
  const j = (gameId, betanoOdds, status) => ({ league: 'epl', gameId, betanoOdds, status });
  assert.equal(plata([j('1', null, 'ganada'), j('2', 2, 'nula')]), null);
  const c = plata([j('1', 2, 'ganada'), j('1', '1.5', 'ganada'), j('2', 1.8, 'perdida'), j('3', 3, 'nula')]);
  assert.deepEqual([c.n, c.ganadas, c.partidos, c.unidades, c.roi, c.juicio], [3, 2, 2, 0.5, 0.1667, 'pocos']);
  const juntas = plata(Array.from({ length: 40 }, (_, i) => j(String(i % 4), 2, i % 4 < 2 ? 'ganada' : 'perdida'))), sueltas = plata(Array.from({ length: 40 }, (_, i) => j(String(i), 2, i % 4 < 2 ? 'ganada' : 'perdida')));
  assert.equal(juntas.roi, sueltas.roi); assert.ok(juntas.error > 3 * sueltas.error); // diez jugadas de un partido no son diez pruebas
  assert.equal(plata([j('1', 2, 'ganada')]).entre, null); assert.ok(plata([j('1', 2, 'perdida'), j('2', 1.5, 'ganada')]).entre[0] >= -1); // nadie pierde más de lo que apuesta
});
test('plata: ni con muchos partidos se canta victoria si cabe la suerte', () => {
  const de = (g) => plata(Array.from({ length: 200 }, (_, i) => ({ league: 'nba', gameId: String(i), betanoOdds: 2, status: i < g ? 'ganada' : 'perdida' }))).juicio;
  assert.equal(de(105), 'suerte'); assert.equal(de(130), 'gana'); assert.equal(de(70), 'pierde');
});

// Un modelo perfecto: cada jugada se da justo con la probabilidad dicha.
const perfecto = (r, n, p = () => 0.5 + 0.35 * r()) => Array.from({ length: n }, (_, i) => { const q = p(); return { league: 'epl', gameId: String(i), p: q, status: r() < q ? 'ganada' : 'perdida' }; });
test('sinSuerte: con ocho ligas perfectas casi nunca se señala una; la que falla de verdad sí', () => {
  const r = azar(7);
  let antes = 0, ahora = 0, pillada = 0;
  for (let k = 0; k < 400; k++) {
    const gs = Array.from({ length: 8 }, () => cuentas(perfecto(r, 60))), mala = cuentas(perfecto(r, 300).map((x) => ({ ...x, p: Math.min(0.97, x.p + 0.12) })));
    antes += gs.some((g) => g.juicio !== 'cumple'); ahora += sinSuerte(gs).some((g) => g.juicio !== 'cumple'); pillada += sinSuerte([...gs, mala]).at(-1).juicio === 'debajo';
  }
  assert.ok(antes / 400 > 0.2, `sin descuento ${antes / 400}`); assert.ok(ahora / 400 < 0.08, `con descuento ${ahora / 400}`); assert.ok(pillada / 400 > 0.9, `la mala ${pillada / 400}`);
  assert.deepEqual(sinSuerte([cuentas([])]), [cuentas([])]);
});
test('faltan: las que hacen falta para notar 3 puntos, y con esas se notan 8 de cada 10 veces', () => {
  assert.ok(Math.abs(cuentas([]).faltan - 2154) < 3); // 60 %: 2.84² · 0.24 / 0.03²
  const r = azar(3), g = cuentas(perfecto(r, 200, () => 0.65)), n = 200 + g.faltan;
  assert.ok(n > 1900 && n < 2150, String(n));
  let ve = 0; for (let k = 0; k < 300; k++) ve += cuentas(perfecto(r, n, () => 0.62).map((x) => ({ ...x, p: 0.65 }))).juicio === 'debajo';
  assert.ok(ve / 300 > 0.72 && ve / 300 < 0.88, String(ve / 300));
  assert.equal(cuentas(perfecto(r, 6000, () => 0.65)).faltan, 0);
});
test('partes: en un modelo perfecto el desajuste es cero; exagerar lo sube y no toca la puntería', () => {
  const xs = perfecto(azar(11), 8000), a = partes(xs), b = partes(xs.map((x) => ({ ...x, p: 0.5 + (x.p - 0.5) * 1.4 })));
  assert.ok(Math.abs(a.desajuste) < 3 * a.error, JSON.stringify(a)); assert.ok(b.desajuste > 10 * b.error, JSON.stringify(b)); assert.ok(Math.abs(a.punteria - b.punteria) < 1e-3);
  assert.equal(partes(xs.slice(0, 199)), null);
});
test('plata: de cuatro cuentas a la vez, la mejor necesita más para cantar victoria', () => {
  const de = (g, m) => plata(Array.from({ length: 200 }, (_, i) => ({ league: 'nba', gameId: String(i), betanoOdds: 2, status: i < g ? 'ganada' : 'perdida' })), m).juicio;
  assert.deepEqual([de(116, 1), de(116, 4), de(120, 4)], ['gana', 'suerte', 'gana']);
});

test('resumen: todos los deportes siempre, y las partes suman el total', async () => {
  const s = await pide('resumen', baseDe(MUCHAS)), cierra = MUCHAS.filter((r) => r.featured && ['ganada', 'perdida'].includes(r.status)), sumar = (xs, k) => xs.reduce((a, x) => a + x[k], 0);
  assert.deepEqual(s.deportes.map((d) => d.clave), ['futbol', 'basket', 'tenis', 'mesa']);
  assert.equal(s.total.n, cierra.length); assert.equal(s.total.ganadas, cierra.filter((r) => r.status === 'ganada').length);
  for (const partes of [s.deportes, s.ligas, s.dias]) for (const k of ['n', 'ganadas']) assert.equal(sumar(partes, k), s.total[k]);
  assert.equal(s.sinTenis.n, s.total.n - s.deportes[2].n); assert.equal(s.nulas, MUCHAS.filter((r) => r.featured && r.status === 'nula').length);
  assert.ok(s.todas.n > s.total.n); assert.ok(Math.abs(s.total.esperadas - cierra.reduce((a, r) => a + r.p, 0)) < 0.06);
  assert.deepEqual(s.conCuota, { todo: null, futbol: null, basket: null, tenis: null, mesa: null });
});
test('calibracion: ninguna se queda sin tramo ni cae en dos', async () => {
  const c = await pide('calibracion', baseDe(MUCHAS)), n = (ts) => ts.reduce((a, t) => a + t.n, 0);
  assert.equal(n(c.todo), MUCHAS.filter((r) => r.featured && ['ganada', 'perdida'].includes(r.status)).length); assert.equal(n(c.todo), n(c.futbol) + n(c.basket) + n(c.tenis));
  assert.deepEqual(tramos([0.3, 0.5, 0.6, 0.7, 0.8, 1].map((p) => fila({ p }))).map((t) => [t.desde, t.n]), [[0, 1], [50, 1], [60, 1], [70, 1], [80, 2]]);
});
test('sin base o sin nada guardado: vacío, no error', async () => {
  for (const db of [null, baseDe([])]) {
    assert.deepEqual(await pide('registro', db), { filas: [], sigue: null });
    const s = await pide('resumen', db); assert.equal(s.total.n, 0); assert.equal(s.desde, null); assert.equal(s.deportes.length, 4); assert.deepEqual(s.ligas, []);
    assert.deepEqual(await pide('calibracion', db), { todo: [], futbol: [], basket: [], tenis: [], mesa: [], partes: { todo: null, futbol: null, basket: null, tenis: null, mesa: null } });
  }
});

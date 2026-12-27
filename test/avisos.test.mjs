// «Avísame cuando pague» (lib/avisos.mjs) con una base de mentira que entiende los filtros de PostgREST que usa. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filaDe, llega, mensajeDe, mirarAvisos, precioDe, TOPE } from '../lib/avisos.mjs';
import { ladoDe } from '../public/v2/js/calificar.js';
import { createTrack } from '../lib/track-routes.mjs';

const NOW = Date.parse('2026-12-26T20:00:00Z'), MIN = 60_000, HORA = 60 * MIN;
const EPL = NOW + 5 * HORA, NBA = NOW + 6 * HORA, ATP = NOW + 20 * HORA;

// ---------- lecturas de Betano ----------
const lectura = (o = {}) => ({ games: [
  { t: EPL, at: NOW - 20 * MIN, teams: ['Arsenal FC', 'Brighton'], ml: [1.62, 4.1, 5.4], ou: [[2.5, 1.8, 2.02]], btts: [1.7, 2.05], dc: [1.15, 2.3, 1.22], ah: [[-1, 2.05, 1.8]], tt1: [[1.5, 1.7, 2.1]], tt2: [[0.5, 1.5, 2.4]] },
  // Betano escribe este al revés de como lo trae ESPN: el equipo 1 es el visitante.
  { t: NBA, at: NOW - 30 * MIN, teams: ['LA Lakers', 'Denver Nuggets'], ml: [2.7, 1.48], spread: [6.5, 1.9, 1.92], ou: [[228.5, 1.9, 1.9]], props: { 'nikolajokic|pts': [27.5, 1.88, 1.86], 'lebronjames|pts': [22.5, 1.95, 1.8] } },
  { t: ATP, at: NOW - 40 * MIN, teams: ['Alcaraz, Carlos', 'Sinner, Jannik'], ml: [2.15, 1.72], gou: [[22.5, 1.85, 1.9]], gh: [[2.5, 1.83, 1.9]], s1: [2.05, 1.75], ou: [] },
].map((g) => ({ ...g, ...o })) });

const epl = (o = {}) => ({ clave: 'a1', partido: 'epl-740123', inicio: new Date(EPL).toISOString(), local: 'Arsenal', visitante: 'Brighton & Hove Albion', mercado: '1x2', seleccion: 'Local', linea: null, texto: 'Gana Arsenal', href: '#partido-epl-740123', cuota: 1.6, ...o });
const nba = (o = {}) => ({ clave: 'n1', partido: 'nba-401', inicio: new Date(NBA).toISOString(), local: 'Denver Nuggets', visitante: 'Los Angeles Lakers', mercado: 'ml', seleccion: 'Local', linea: null, texto: 'Gana Nuggets', href: '#partido-nba-401', cuota: 1.45, ...o });
const atp = (o = {}) => ({ clave: 't1', partido: 'atp-178', inicio: new Date(ATP).toISOString(), local: 'Jannik Sinner', visitante: 'Carlos Alcaraz', mercado: 'ml', seleccion: 'C. Alcaraz', linea: null, texto: 'Gana Alcaraz', href: '#partido-atp-178', cuota: 2.1, ...o });
const camel = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]));
const precio = (b, libro = lectura(), opts = {}) => precioDe(camel(filaDe(b, NOW)), libro, { now: NOW, ...opts })?.precio ?? null;

// ---------- base de mentira ----------
function base() {
  const T = { oddsy_alerts: [], track_devices: [] }; let n = 0; const reads = new Map();
  const cmp = { eq: (a, b) => String(a) === b, neq: (a, b) => String(a) !== b, lte: (a, b) => (isNaN(b) ? String(a) <= b : Number(a) <= Number(b)), lt: (a, b) => String(a) < b, gt: (a, b) => String(a) > b, in: (a, b) => b.slice(1, -1).split(',').includes(String(a)) };
  const db = {
    T, borrados: [],
    async rest(ruta, { method = 'GET', body } = {}) {
      const [tabla, qs = ''] = ruta.split('?'), q = new URLSearchParams(qs), filas = T[tabla];
      const pasa = (f) => [...q].every(([k, v]) => { if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) return true; const i = v.indexOf('.'); return cmp[v.slice(0, i)](f[k], v.slice(i + 1)); });
      if (method === 'GET') return filas.filter(pasa).slice(Number(q.get('offset') ?? 0)).slice(0, Number(q.get('limit') ?? 1000)).map((f) => ({ ...f, ...(/track_devices\(/.test(q.get('select')) && { track_devices: T.track_devices.find((d) => d.id === f.device_id) }) }));
      if (method === 'POST') { const [ca, cb] = q.get('on_conflict').split(','), ya = filas.find((f) => f[ca] === body[ca] && f[cb] === body[cb]); if (ya) return [Object.assign(ya, body)]; const f = { id: `al${++n}`, ...body }; filas.push(f); return [f]; }
      const toca = filas.filter(pasa);
      if (method === 'PATCH') { toca.forEach((f) => Object.assign(f, body)); return toca.map((f) => ({ ...f })); }
      T[tabla] = filas.filter((f) => !toca.includes(f)); return null;
    },
    async paged(ruta) { return (await db.rest(ruta)).map(camel); },
    async createDevice(d) { const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; T.track_devices.push({ id, prefs: {}, ...d, lastSeenAt: new Date(NOW).toISOString() }); return { id }; },
    async getDevice(id) { return T.track_devices.find((d) => d.id === id) ?? null; },
    async touchDevice() {},
    async deleteDevice(id) { db.borrados.push(id); T.track_devices = T.track_devices.filter((d) => d.id !== id); T.oddsy_alerts = T.oddsy_alerts.filter((f) => f.device_id !== id); },
    async bumpReads(dia, [k], [tope]) { const v = (reads.get(k) ?? 0) + 1; if (v > tope) return false; reads.set(k, v); return true; },
  };
  return db;
}
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p', auth: 'a' } };
function monta({ libro = lectura(), manda = async () => ({ ok: true, gone: false }) } = {}) {
  const db = base(), enviados = [], push = { send: async (sub, msg) => { enviados.push(msg); return manda(msg); } }, reloj = { now: NOW };
  const track = createTrack({ db, push, readTicket: null, nba: {}, limits: {}, tickSecret: 's', now: () => reloj.now, lecturas: async () => libro });
  const pide = (metodo, ruta, headers = {}, body = null) => track.handle({ method: metodo, path: ruta, headers, body });
  const celular = async () => { const r = await pide('POST', 'device', {}, { subscription: SUB, platform: 'android', para: 'avisos' }); enviados.length = 0; return { 'x-device-id': r.body.deviceId, 'x-device-secret': r.body.secret }; };
  const ronda = (o = {}) => mirarAvisos({ db, now: reloj.now, push, lecturas: async () => libro, ...o });
  return { db, enviados, pide, celular, ronda, reloj };
}

// ---------- casar ----------
test('casa la jugada con el precio de Betano por nombres: fútbol, básquet y tenis, también con los lados cruzados', () => {
  assert.equal(precio(epl()), 1.62);
  assert.equal(precio(epl({ seleccion: 'Empate' })), 4.1);
  assert.equal(precio(epl({ mercado: 'dc', seleccion: 'Empate o visitante' })), 2.3);
  assert.equal(precio(epl({ mercado: 'btts', seleccion: 'No' })), 2.05);
  assert.equal(precio(epl({ mercado: 'ou', seleccion: 'Menos', linea: 2.5 })), 2.02);
  assert.equal(precio(epl({ mercado: 'ou_away', seleccion: 'Más', linea: 0.5 })), 1.5);
  // Lakers va primero en Betano y de visitante en Oddsy.
  assert.equal(precio(nba()), 1.48);
  assert.equal(precio(nba({ seleccion: 'Visitante' })), 2.7);
  assert.equal(precio(nba({ mercado: 'spread', seleccion: 'Local', linea: -6.5 })), 1.92);
  assert.equal(precio(nba({ mercado: 'spread', seleccion: 'Visitante', linea: 6.5 })), 1.9);
  // Tenis: la selección es el nombre corto del jugador, y Betano lo trae al revés.
  assert.equal(precio(atp()), 2.15);
  assert.equal(precio(atp({ seleccion: 'J. Sinner' })), 1.72);
  assert.equal(precio(atp({ mercado: 'first_set', seleccion: 'Sinner' })), 1.75);
  assert.equal(precio(atp({ mercado: 'games_hcp', seleccion: 'C. Alcaraz', linea: 2.5 })), 1.83);
  assert.equal(precio(atp({ mercado: 'ou_games', seleccion: 'Más', linea: 22.5 })), 1.85);
  assert.equal(precio(atp({ mercado: 'jugador', seleccion: 'Más', linea: 1.5, stat: 'gana', jugador: 'Carlos Alcaraz' })), 2.15); // la línea «gana» de un tenista
});

test('si las cuotas de Betano parecen venir en otro orden, las que van por posición no avisan', () => {
  // El ganador dice que el favorito es el visitante y el hándicap dice que es el local: no se sabe de quién es cada cuota.
  const raro = { games: [{ ...lectura().games[0], ml: [5.4, 4.1, 1.62], ah: [[-1, 1.9, 1.95]] }] };
  assert.equal(precio(epl({ seleccion: 'Local' }), raro), null);
  assert.equal(precio(epl({ mercado: 'ou', seleccion: 'Más', linea: 2.5 }), raro), 1.8); // el total no depende del lado
});

test('líneas de jugador: mismo partido, jugador, estadística y línea', () => {
  const p = (o = {}) => nba({ mercado: 'jugador', seleccion: 'Más', linea: 27.5, stat: 'pts', jugador: 'Nikola Jokić', ...o });
  assert.equal(precio(p()), 1.88);
  assert.equal(precio(p({ seleccion: 'Menos' })), 1.86);
  assert.equal(precio(p({ linea: 26.5 })), null); // Betano movió la línea: ya no es la misma jugada
  assert.equal(precio(p({ stat: 'reb' })), null);
  assert.equal(precio(p({ jugador: 'Jamal Murray' })), null);
  assert.equal(precio(p({ local: 'Boston Celtics' })), null); // otro partido a la misma hora
});

test('no casa: otra línea, otro mercado, otro equipo u otro día', () => {
  assert.equal(precio(epl({ mercado: 'ou', seleccion: 'Más', linea: 3.5 })), null);
  assert.equal(precio(epl({ mercado: 'dnb', seleccion: 'Local' })), null); // Betano no lo trajo
  assert.equal(precio(epl({ visitante: 'Chelsea' })), null);
  assert.equal(precio(epl({ inicio: new Date(EPL + 3 * 24 * HORA).toISOString() })), null);
  assert.equal(ladoDe('Alexander', 'Alexander Zverev', 'Alexander Bublik'), 'Alexander'); // los dos se llaman así: no se adivina
});

test('precio viejo: no cuenta', () => {
  assert.equal(precio(epl(), lectura({ at: NOW - 2 * HORA })), null);
  assert.equal(precio(epl(), lectura({ at: NOW - 2 * HORA }), { maximo: 6 * HORA }), 1.62); // para mostrar en pantalla sí, con su hora
  assert.equal(precio(epl({ inicio: new Date(NOW + 2 * HORA).toISOString() }), { games: [{ ...lectura().games[0], t: NOW + 2 * HORA, at: NOW - 70 * MIN }] }), null); // cerca del inicio, una hora
  assert.ok(llega(1.9, 1.9) && llega(1.95, 1.9) && !llega(1.89, 1.9));
});

test('lo que llega del navegador se valida', () => {
  const mal = (b, rx) => assert.throws(() => filaDe(b, NOW), (e) => e.status === 400 && (!rx || rx.test(e.message)));
  mal(null); mal(epl({ partido: 'otra-1' })); mal(epl({ partido: "epl-1' or 1=1" })); mal(epl({ inicio: new Date(NOW - 1).toISOString() }), /ya empezó/);
  mal(epl({ cuota: 1 })); mal(epl({ cuota: 'mucho' })); mal(epl({ cuota: 900 })); mal(epl({ mercado: 'cs', seleccion: '2-1' }), /no leemos precio/);
  mal(epl({ mercado: 'constructor' })); mal(epl({ seleccion: 'Chelsea' })); mal(epl({ mercado: 'ou', seleccion: 'Más' })); mal(epl({ linea: 2.5 })); mal(epl({ texto: 'x'.repeat(200) }));
  mal(nba({ mercado: 'jugador', seleccion: 'Más', linea: 20.5, stat: 'inventada', jugador: 'X' }));
  assert.equal(filaDe(epl({ href: 'https://otro.sitio' }), NOW).href, '#partido-epl-740123');
  assert.equal(filaDe(epl({ texto: 'Gana\nArsenal' }), NOW).text, 'Gana Arsenal');
  assert.equal(filaDe(atp(), NOW).name, 'Visitante');
});

// ---------- la ronda ----------
test('avisa una sola vez, con el precio de verdad y el partido para abrir', async () => {
  const t = monta(), yo = await t.celular();
  const r = await t.pide('POST', 'avisos', yo, epl());
  assert.equal(r.status, 200); assert.deepEqual([r.body.aviso.estado, r.body.aviso.paga], ['activo', 1.62]);
  await t.pide('POST', 'avisos', yo, epl({ clave: 'a2', seleccion: 'Empate', texto: 'Empate', cuota: 4.5 })); // todavía no paga eso
  assert.equal((await t.ronda()).avisados, 1);
  assert.equal(t.enviados.length, 1);
  assert.equal(t.enviados[0].title, 'Ya paga 1.62: Gana Arsenal');
  assert.match(t.enviados[0].body, /Arsenal vs Brighton & Hove Albion\. Pediste desde 1\.60\. Leído en Betano a las 2:40 p\. m\., puede haber cambiado\.$/);
  assert.equal(t.enviados[0].url, '/#partido-epl-740123');
  assert.equal((await t.ronda()).avisados, 0); // ya avisado
  assert.equal(t.enviados.length, 1);
  const mios = (await t.pide('GET', 'avisos', yo)).body.avisos;
  assert.deepEqual(mios.map((a) => [a.clave, a.estado, a.pagaba]), [['a1', 'avisado', 1.62], ['a2', 'activo', null]]);
  await t.pide('POST', 'avisos', yo, epl({ cuota: 1.61 })); // al cambiarlo vuelve a vigilar
  assert.equal((await t.ronda()).avisados, 1);
  assert.equal(t.db.T.oddsy_alerts.length, 2);
});

test('dos rondas a la vez no repiten, y dos jugadas a la vez llegan en una sola notificación', async () => {
  const t = monta(), yo = await t.celular(), otro = await t.celular();
  await t.pide('POST', 'avisos', yo, epl()); await t.pide('POST', 'avisos', yo, nba()); await t.pide('POST', 'avisos', otro, epl());
  const [a, b] = await Promise.all([t.ronda(), t.ronda()]);
  assert.equal(a.avisados + b.avisados, 3);
  assert.equal(t.enviados.length, 2);
  const juntas = t.enviados.find((m) => m.url === '/#avisos');
  assert.equal(juntas.title, '2 jugadas ya pagan lo que pediste');
  assert.deepEqual(juntas.body.split('\n'), ['Gana Arsenal: 1.62', 'Gana Nuggets: 1.48']);
  assert.equal(mensajeDe([{ a: { id: 'x', text: 'T', home: 'A', away: 'B', minOdds: 2, href: '#partido-nba-1' }, precio: 2, at: NOW }], NOW).tag, 'aviso-x');
});

test('empezado el partido queda vencido y no suena', async () => {
  const t = monta(), yo = await t.celular();
  await t.pide('POST', 'avisos', yo, epl());
  t.reloj.now = EPL + MIN;
  assert.equal((await t.pide('GET', 'avisos', yo)).body.avisos[0].estado, 'vencido'); // aunque la ronda no haya pasado
  await t.ronda();
  assert.equal(t.db.T.oddsy_alerts[0].status, 'vencido'); assert.equal(t.enviados.length, 0);
  t.reloj.now = EPL + 8 * 24 * HORA; await t.ronda();
  assert.equal(t.db.T.oddsy_alerts.length, 0);
});

test('suscripción muerta: se borra el celular con sus avisos; un fallo pasajero se reintenta', async () => {
  const muerto = monta({ manda: async (m) => (m.tag === 'aviso-prueba' ? { ok: true } : { ok: false, gone: true }) }), yo = await muerto.celular();
  await muerto.pide('POST', 'avisos', yo, epl());
  assert.equal((await muerto.ronda()).muertos, 1);
  assert.deepEqual([muerto.db.borrados.length, muerto.db.T.oddsy_alerts.length], [1, 0]);
  assert.equal((await muerto.pide('GET', 'avisos', yo)).status, 401);

  let falla = true; const t = monta({ manda: async (m) => (m.tag === 'aviso-prueba' || !falla ? { ok: true } : { ok: false, gone: false }) }), tu = await t.celular();
  await t.pide('POST', 'avisos', tu, epl());
  assert.deepEqual([(await t.ronda()).fallidos, t.db.T.oddsy_alerts[0].status, t.db.T.oddsy_alerts[0].fired_at], [1, 'activo', null]);
  falla = false; assert.equal((await t.ronda()).avisados, 1);
});

test('horas de silencio: espera y suena después; sin precios, sin base o sin tiempo no marca nada', async () => {
  const t = monta(), yo = await t.celular(); // 20:00Z = 3 p. m. en Bogotá
  await t.pide('POST', 'avisos', yo, epl());
  t.db.T.track_devices[0].prefs = { quietFrom: 14, quietTo: 16 };
  assert.equal((await t.ronda()).callados, 1); assert.equal(t.db.T.oddsy_alerts[0].status, 'activo');
  t.db.T.track_devices[0].prefs = {};
  assert.equal((await t.ronda({ lecturas: async () => ({ games: [], failed: true }) })).sinPrecio, 1);
  await t.ronda({ left: () => false });
  assert.equal(t.enviados.length, 0); assert.equal(t.db.T.oddsy_alerts[0].status, 'activo');
  assert.equal((await t.ronda({ push: null })).omitido, 'sin llaves de notificaciones');
  assert.equal((await mirarAvisos({ db: null })).omitido, 'sin base');
  assert.equal((await t.ronda()).avisados, 1);
});

// ---------- permisos ----------
test('cada celular ve, cambia y quita solo lo suyo', async () => {
  const t = monta(), yo = await t.celular(), otro = await t.celular();
  await t.pide('POST', 'avisos', yo, epl());
  assert.equal((await t.pide('GET', 'avisos', otro)).body.avisos.length, 0);
  await t.pide('POST', 'avisos-quitar', otro, { clave: 'a1' });
  await t.pide('POST', 'avisos', otro, epl({ cuota: 9 }));
  assert.deepEqual((await t.pide('GET', 'avisos', yo)).body.avisos.map((a) => a.cuota), [1.6]);
  for (const h of [{}, { ...yo, 'x-device-secret': 'otro' }, { 'x-device-id': yo['x-device-id'] }, { 'x-device-id': yo['x-device-id'], 'x-device-secret': otro['x-device-secret'] }]) {
    for (const [m, r, b] of [['GET', 'avisos'], ['POST', 'avisos', epl()], ['POST', 'avisos-quitar', { clave: 'a1' }], ['POST', 'prueba']]) assert.equal((await t.pide(m, r, h, b)).status, 401);
  }
  assert.equal((await t.pide('DELETE', 'avisos', yo)).status, 405);
  await t.pide('POST', 'avisos-quitar', yo, { clave: 'a1' });
  assert.equal((await t.pide('GET', 'avisos', yo)).body.avisos.length, 0);
  assert.equal((await t.pide('GET', 'avisos', otro)).body.avisos.length, 1);
});

test('tope de avisos por celular y de pruebas por día', async () => {
  const t = monta(), yo = await t.celular();
  for (let i = 0; i < TOPE; i++) assert.equal((await t.pide('POST', 'avisos', yo, epl({ clave: `k${i}` }))).status, 200);
  assert.match((await t.pide('POST', 'avisos', yo, epl({ clave: 'uno más' }))).body.error, /hasta 40 avisos/);
  assert.equal((await t.pide('POST', 'avisos', yo, epl({ clave: 'k3', cuota: 1.7 }))).status, 200); // cambiar uno sí se puede
  const otro = await t.celular(), juntos = await Promise.all(Array.from({ length: TOPE + 20 }, (_, i) => t.pide('POST', 'avisos', otro, epl({ clave: `j${i}` })))); // todos a la vez
  assert.equal(juntos.filter((r) => r.status === 200).length, TOPE);
  assert.equal((await t.pide('GET', 'avisos', otro)).body.avisos.length, TOPE);
  for (let i = 0; i < 8; i++) assert.equal((await t.pide('POST', 'prueba', yo)).status, 200);
  assert.equal((await t.pide('POST', 'prueba', yo)).status, 429);
  assert.equal(t.enviados.length, 8);
});

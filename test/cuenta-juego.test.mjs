// Predicciones, rachas, gemas, videos y jugada estrella (lib/cuenta) sobre una base en memoria que habla como PostgREST
// y hace lo mismo que las funciones oddsy_* de la migración. Sin red, sin hora real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createCuenta } from '../lib/cuenta/index.mjs';
import { ACCESS_COOKIE } from '../lib/jwt.mjs';
import { califica, crearPredicciones, hitosDe, rachaDe } from '../lib/cuenta/predicciones.mjs';
import { crearGemas } from '../lib/cuenta/gemas.mjs';
import { anuncioDe, anunciosDe, crearAnuncios, firmaBuena } from '../lib/cuenta/anuncios.mjs';
import { analiza, crearEstrella, escoge, ladoDe, sirve } from '../lib/cuenta/estrella.mjs';
import { COSTO_ESTRELLA, PREDICCIONES_POR_DIA, PREMIOS } from '../lib/cuenta/premios.mjs';
import { pasos } from '../lib/cuenta/tick.mjs';

const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const NOW = Date.parse('2026-12-26T20:00:00Z'); // 3 p. m. en Bogotá
const iso = (ms) => new Date(ms).toISOString();

// ---------- la base ----------
function parte(s) { const out = ['']; let n = 0, q = false; for (const c of s) { if (c === '"') q = !q; else if (!q && c === '(') n++; else if (!q && c === ')') n--; if (c === ',' && !n && !q) out.push(''); else out[out.length - 1] += c; } return out; }
const limpia = (v) => String(v).replace(/^"|"$/g, '');
const vale = (x) => (typeof x === 'string' && /^\d{4}-\d\d-\d\dT/.test(x) ? Date.parse(x) : x);
const cmp = (a, b) => { const x = vale(a), y = typeof x === 'number' ? (vale(b) === b ? Number(b) : vale(b)) : String(b); return x < y ? -1 : x > y ? 1 : 0; };
function pasa(f, col, e) {
  if (e.startsWith('not.')) return !pasa(f, col, e.slice(4));
  const i = e.indexOf('.'), op = e.slice(0, i), v = e.slice(i + 1), x = f[col] ?? null;
  if (op === 'is') return x === null;
  if (op === 'in') return parte(v.slice(1, -1)).some((y) => String(x) === limpia(y));
  if (op === 'like') return new RegExp(`^${limpia(v).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`).test(String(x));
  const c = cmp(x, limpia(v));
  return { eq: c === 0, neq: c !== 0, lt: c < 0, lte: c <= 0, gt: c > 0, gte: c >= 0 }[op];
}
const grupo = (f, y, v) => parte(v.slice(1, -1))[y === 'or' ? 'some' : 'every']((x) => { const g = x.match(/^(and|or)(\(.*\))$/), i = x.indexOf('.'); return g ? grupo(f, g[1], g[2]) : pasa(f, x.slice(0, i), x.slice(i + 1)); });
const UNICA = { oddsy_gems: ['user_id', 'reason', 'ref'], oddsy_stars: ['id'] };

function memoria({ now = NOW } = {}) {
  const cupos = new Map(), T = { oddsy_predictions: [], oddsy_gems: [], oddsy_video_views: [], oddsy_stars: [], oddsy_star_opens: [], oddsy_accounts: [], api_cache: [] };
  let n = 0;
  const reloj = { now }, turno = () => new Promise((r) => { setImmediate(r); }); // cede el turno: las peticiones a la vez se entrelazan
  const saldo = (u) => T.oddsy_gems.filter((g) => g.user_id === u).reduce((s, g) => s + g.delta, 0);
  const suma = (g) => { if (T.oddsy_gems.some((x) => x.user_id === g.user_id && x.reason === g.reason && x.ref === g.ref)) return false; T.oddsy_gems.push({ id: ++n, at: iso(reloj.now), ...g }); return true; };
  const RPC = {
    oddsy_gem_balance: ({ p_user }) => saldo(p_user),
    oddsy_gem_add: (a) => ({ added: suma({ user_id: a.p_user, delta: a.p_delta, reason: a.p_reason, ref: a.p_ref }), balance: saldo(a.p_user) }),
    oddsy_votes: ({ p_league, p_game }) => { const l = T.oddsy_predictions.filter((f) => f.league === p_league && f.game_id === p_game), c = (s) => l.filter((f) => f.side === s).length; return { local: c('local'), empate: c('empate'), visitante: c('visitante'), total: l.length }; },
    oddsy_predict(a) {
      if (Date.parse(a.p_start) <= reloj.now) return null;
      const ya = T.oddsy_predictions.find((f) => f.user_id === a.p_user && f.league === a.p_league && f.game_id === a.p_game), cambia = { side: a.p_side, p: a.p_p, game_start: a.p_start, espn_date: a.p_date };
      if (!ya && T.oddsy_predictions.filter((f) => f.user_id === a.p_user && Date.parse(f.created_at) >= Math.floor((reloj.now - 5 * H) / (24 * H)) * 24 * H + 5 * H).length >= a.p_max) return { error: 'tope' };
      if (ya) return ya.status === 'pendiente' && Date.parse(ya.game_start) > reloj.now ? Object.assign(ya, cambia) : null;
      const f = { id: ++n, user_id: a.p_user, league: a.p_league, sport: a.p_sport, game_id: a.p_game, home: a.p_home, away: a.p_away, status: 'pendiente', score: null, created_at: iso(reloj.now), settled_at: null, ...cambia };
      T.oddsy_predictions.push(f);
      return f;
    },
    oddsy_ranking: () => T.oddsy_accounts.map((a) => { const r = rachaDe(T.oddsy_predictions.filter((f) => f.user_id === a.user_id).sort((x, y) => cmp(x.game_start, y.game_start))); return { user_id: a.user_id, username: a.username, apodo: a.apodo, avatar: a.avatar, ganadas: r.ganadas, perdidas: r.perdidas, racha: r.actual }; }).filter((r) => r.ganadas + r.perdidas).sort((a, b) => b.racha - a.racha),
    oddsy_video_start(a) {
      T.oddsy_video_views = T.oddsy_video_views.filter((v) => v.user_id !== a.p_user || v.done_at || v.video === a.p_video);
      const v = T.oddsy_video_views.find((x) => x.user_id === a.p_user && x.video === a.p_video && x.day === a.p_day);
      if (!v) T.oddsy_video_views.push({ user_id: a.p_user, video: a.p_video, day: a.p_day, started_at: iso(reloj.now), done_at: null }); else if (!v.done_at) v.started_at = iso(reloj.now);
      return { ya: Boolean(v?.done_at) };
    },
    oddsy_video_finish(a) {
      const v = T.oddsy_video_views.find((x) => x.user_id === a.p_user && x.video === a.p_video && x.day === a.p_day), hechos = T.oddsy_video_views.filter((x) => x.user_id === a.p_user && x.day === a.p_day && x.done_at).length;
      if (!v) return { error: 'sin-empezar' };
      if (v.done_at) return { error: 'ya-visto', balance: saldo(a.p_user) };
      if (reloj.now - Date.parse(v.started_at) < a.p_min_s * 1000) return { error: 'muy-pronto' };
      if (hechos >= a.p_max_day) return { error: 'tope', balance: saldo(a.p_user) };
      v.done_at = iso(reloj.now);
      return { ...RPC.oddsy_gem_add({ p_user: a.p_user, p_delta: a.p_gems, p_reason: 'video', p_ref: `${a.p_day}:${a.p_video}` }), gems: a.p_gems, hoy: hechos + 1 };
    },
    oddsy_star_open(a) {
      const s = T.oddsy_stars.find((x) => x.id === a.p_star), balance = saldo(a.p_user);
      if (!s) return { error: 'no-existe' };
      if (T.oddsy_star_opens.some((o) => o.user_id === a.p_user && o.star_id === a.p_star)) return { ok: true, balance };
      if (!a.p_free) {
        if (s.status !== 'pendiente' || Date.parse(s.game_start) <= reloj.now) return { error: 'ya-empezo', balance };
        if (balance < a.p_cost) return { error: 'sin-gemas', balance };
        suma({ user_id: a.p_user, delta: -a.p_cost, reason: 'estrella', ref: a.p_star });
      }
      T.oddsy_star_opens.push({ user_id: a.p_user, star_id: a.p_star, cost: a.p_free ? 0 : a.p_cost, at: iso(reloj.now) });
      return { ok: true, balance: saldo(a.p_user) };
    },
    oddsy_star_settle(a) {
      const s = T.oddsy_stars.find((x) => x.id === a.p_star && x.status === 'pendiente');
      if (!s) return 0;
      Object.assign(s, { status: a.p_status, score: a.p_score });
      return ['perdida', 'nula'].includes(a.p_status) ? T.oddsy_star_opens.filter((o) => o.star_id === s.id && o.cost > 0).filter((o) => suma({ user_id: o.user_id, delta: o.cost, reason: 'devolucion', ref: s.id })).length : 0;
    },
  };
  const db = {
    T, reloj, saldo, dar: (u, delta) => suma({ user_id: u, delta, reason: 'bienvenida', ref: '1' }),
    async rpc(fn, args) { await turno(); assert.ok(RPC[fn], fn); return structuredClone(RPC[fn](args)); },
    async rest(path, { method = 'GET', body, prefer = '' } = {}) {
      await turno();
      const [tabla, qs = ''] = path.split('?'), q = new URLSearchParams(qs), lista = T[tabla];
      assert.ok(lista, `tabla ${tabla}`);
      if (method === 'POST') {
        assert.ok(prefer.includes('ignore-duplicates'));
        for (const f of body) if (tabla === 'oddsy_gems') suma(f); else if (!lista.some((x) => UNICA[tabla].every((k) => x[k] === f[k]))) lista.push({ status: 'pendiente', score: null, ...f });
        return null;
      }
      const RES = new Set(['select', 'order', 'limit', 'offset', 'on_conflict']);
      let filas = lista.filter((f) => [...q].every(([k, v]) => RES.has(k) || (k === 'or' ? grupo(f, 'or', v) : pasa(f, k, v))));
      if (method === 'PATCH') { for (const f of filas) Object.assign(f, body); return filas.map((f) => ({ id: f.id })); }
      for (const o of (q.get('order') ?? '').split(',').filter(Boolean).reverse()) { const [c, d] = o.split('.'); filas = [...filas].sort((a, b) => cmp(a[c], b[c]) * (d === 'desc' ? -1 : 1)); }
      filas = filas.slice(Number(q.get('offset') ?? 0)).slice(0, Number(q.get('limit') ?? 1000));
      return structuredClone(filas).map((f) => ({ ...f, ...(tabla === 'oddsy_stars' && { p: String(f.pick?.p), oddsy_star_opens: [{ count: T.oddsy_star_opens.filter((o) => o.star_id === f.id).length }] }) }));
    },
    async bumpReads(dia, [k], [tope]) { const c = `${dia}|${k}`, v = (cupos.get(c) ?? 0) + 1; if (v > tope) return false; cupos.set(c, v); return true; },
    async paged(path) { return (await db.rest(path)).map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]))); },
  };
  return db;
}

// ---------- montaje ----------
const persona = (id, mas = {}) => ({ user_id: id, username: `u_${id}`, apodo: `Apodo ${id}`, avatar: 'a1', nombre: 'Nombre Real', role: 'usuario', publico: true, avatar_path: 'foto.webp', ...mas });
const equipo = (nombre, mas = {}) => ({ id: '1', nombre, corto: nombre, abbr: nombre.slice(0, 3).toUpperCase(), color: '#112233', record: '1-0', puntos: null, ...mas });
const juego = (liga, id, falta, mas = {}) => ({ clave: `${liga}-${id}`, liga, id, inicio: iso(NOW + falta), estado: 'previa', local: equipo('Uno'), visitante: equipo('Dos'), gana: { local: 0.5, empate: 0.2, visitante: 0.3 }, ...mas });
const VIDEOS = Array.from({ length: 7 }, (_, i) => ({ id: `v${i}`, titulo: `Video ${i}`, deporte: 'futbol', segundos: 40, archivo: `/v2/video/v${i}.mp4`, pregunta: { texto: '¿Cuál?', opciones: ['a', 'b', 'c'], correcta: 1, porque: 'la razón' }, secreto: 'x' }));

function monta({ partidos = [], resultados = async () => new Map(), jugadas = async () => [], cuentas = [persona('ana'), persona('beto'), persona('crea', { role: 'creador' })], limite = async () => true, cerradas = new Set(), anuncios = null } = {}) {
  const db = memoria();
  db.T.oddsy_accounts = cuentas;
  const P = crearPredicciones({ partido: async ({ liga, id }) => partidos.find((g) => g.liga === liga && g.id === id) ?? null, resultados, limite });
  const G = crearGemas({ videos: async () => VIDEOS, anuncios: (db_, u, t) => anuncioDe(db_, u, t, anuncios), limite }), A = crearAnuncios({ config: () => anuncios, limite }), E = crearEstrella({ jugadas, resultados, limite });
  const auth = { verify: async (t) => (t ? { sub: t, email: `${t}@prueba.test` } : null), vivo: async (t) => !cerradas.has(t) };
  const app = createCuenta({ auth, db, rutas: { ...P.rutas, ...G.rutas, ...A.rutas, ...E.rutas }, now: () => db.reloj.now });
  const va = async (quien, metodo, ruta, body) => {
    const [path, qs = ''] = ruta.split('?');
    return (await app.handle({ method: metodo, path, query: new URLSearchParams(qs), headers: { cookie: quien ? `${ACCESS_COOKIE}=${quien}` : '' }, body, ip: '1.1.1.1' })).body;
  };
  const llama = async (qs, headers = {}) => (await app.handle({ method: 'GET', path: 'anuncio-visto', query: new URLSearchParams(qs), headers })).body; // el servidor de la empresa: sin sesión
  return { db, P, G, E, va, llama, trae: (q, r) => va(q, 'GET', r), manda: (q, r, b = {}) => va(q, 'POST', r, b) };
}
const codigo = (code, status = 409) => (e) => { assert.equal(e.status, status, e.message); if (code) assert.equal(e.code, code); return true; };
const fut = (home, away, mas = {}) => ({ home, away, name: 'STATUS_FULL_TIME', ...mas });

// ---------- predecir ----------
test('predecir: el servidor pone el partido, se cambia hasta que empieza y no hay empate fuera del fútbol', async () => {
  const m = monta({ partidos: [juego('epl', '10', 2 * H), juego('nba', '20', 3 * H, { gana: { local: 0.6, visitante: 0.4 } }), juego('epl', '11', -MIN), juego('epl', '12', H, { estado: 'aplazado' })] });
  const r = await m.manda('ana', 'predecir', { partido: 'epl-10', lado: 'local', inicio: '2030-01-01', p: 0.99, home: 'x' });
  assert.equal(r.prediccion.partido, 'epl-10');
  assert.equal(r.prediccion.texto, 'Gana Uno');
  assert.equal(r.prediccion.p, 0.5);
  assert.equal(r.prediccion.inicio, iso(NOW + 2 * H));
  assert.equal(r.racha.pendientes, 1);
  assert.equal((await m.manda('ana', 'predecir', { partido: 'epl-10', lado: 'empate' })).prediccion.texto, 'Empate');
  assert.equal(m.db.T.oddsy_predictions.length, 1);
  assert.deepEqual(await m.trae('ana', 'mis-votos'), { 'epl-10': 'empate' });
  await assert.rejects(m.manda('ana', 'predecir', { partido: 'nba-20', lado: 'empate' }), codigo(null, 400));
  await assert.rejects(m.manda('ana', 'predecir', { partido: 'epl-11', lado: 'local' }), codigo('empezo'));
  await assert.rejects(m.manda('ana', 'predecir', { partido: 'epl-12', lado: 'local' }), codigo('aplazado'));
  await assert.rejects(m.manda('ana', 'predecir', { partido: 'epl-99', lado: 'local' }), codigo(null, 404));
  for (const partido of ['x', null, {}, 'epl-1;drop']) await assert.rejects(m.manda('ana', 'predecir', { partido, lado: 'local' }), codigo(null, 400));
  await assert.rejects(m.manda('ana', 'predecir', { partido: 'epl-10', lado: 'los dos' }), codigo(null, 400));
  await assert.rejects(m.manda(null, 'predecir', { partido: 'epl-10', lado: 'local' }), codigo('sesion', 401));
  m.db.reloj.now = NOW + 2 * H; // empezó entre que se leyó y se guardó
  await assert.rejects(m.manda('ana', 'predecir', { partido: 'epl-10', lado: 'local' }), codigo('empezo'));
  assert.equal(m.db.T.oddsy_predictions[0].side, 'empate');
});

test('predecir: veinte a la vez dejan una sola; hay tope por día y límite de ritmo', async () => {
  const partidos = Array.from({ length: PREDICCIONES_POR_DIA + 1 }, (_, i) => juego('epl', String(100 + i), 5 * H)), m = monta({ partidos });
  await Promise.all(Array.from({ length: 20 }, (_, i) => m.manda('ana', 'predecir', { partido: 'epl-100', lado: ['local', 'empate', 'visitante'][i % 3] })));
  assert.equal(m.db.T.oddsy_predictions.length, 1);
  for (let i = 1; i < PREDICCIONES_POR_DIA; i++) await m.manda('ana', 'predecir', { partido: `epl-${100 + i}`, lado: 'local' });
  await assert.rejects(m.manda('ana', 'predecir', { partido: `epl-${100 + PREDICCIONES_POR_DIA}`, lado: 'local' }), codigo('tope', 429));
  await m.manda('ana', 'predecir', { partido: 'epl-100', lado: 'visitante' }); // cambiar una de hoy sí se puede
  await m.manda('beto', 'predecir', { partido: `epl-${100 + PREDICCIONES_POR_DIA}`, lado: 'local' }); // el tope es de cada quien
  const lento = monta({ partidos, limite: async () => false });
  await assert.rejects(lento.manda('ana', 'predecir', { partido: 'epl-100', lado: 'local' }), codigo('ritmo', 429));
});

test('predecir: si la fuente del partido no responde se dice claro y no se guarda nada', async () => {
  const db = memoria(), { rutas } = crearPredicciones({ partido: async () => { throw new Error('ESPN respondió 403'); }, limite: async () => true });
  const callado = console.error; console.error = () => {};
  try { await assert.rejects(rutas['POST predecir']({ yo: { id: 'ana' }, db, now: NOW, body: { partido: 'epl-10', lado: 'local' } }), (e) => codigo('fuente', 503)(e) && !/ESPN|403/.test(e.message)); } finally { console.error = callado; }
  assert.equal(db.T.oddsy_predictions.length, 0);
});

// ---------- cerrar ----------
test('califica: fútbol a 90 minutos, tenis con retiro y aplazados', () => {
  assert.deepEqual(califica('soccer', 'local', fut(2, 1)), { estado: 'ganada', marcador: '2-1' });
  assert.deepEqual(califica('soccer', 'local', fut(1, 1)), { estado: 'perdida', marcador: '1-1' });
  assert.deepEqual(califica('soccer', 'empate', fut(3, 2, { name: 'STATUS_FINAL_AET', reg: [2, 2] })), { estado: 'ganada', marcador: '2-2' });
  assert.equal(califica('soccer', 'local', fut(3, 2, { name: 'STATUS_FINAL_AET', reg: null, leg: 2 })).estado, 'nula');
  assert.deepEqual(califica('soccer', 'local', fut(0, 0, { name: 'STATUS_POSTPONED' })), { estado: 'nula', marcador: null });
  assert.deepEqual(califica('basketball', 'visitante', { home: 99, away: 101, name: 'STATUS_FINAL' }), { estado: 'ganada', marcador: '99-101' });
  assert.deepEqual(califica('tennis', 'local', { sets: [[6, 4], [6, 3]], winner: 'x', retired: false }), { estado: 'ganada', marcador: '6-4 6-3' });
  assert.equal(califica('tennis', 'local', { sets: [[6, 4], [2, 0]], winner: 'x', retired: true }).estado, 'nula');
});

// n partidos jugados hace rato, con lo que eligió la persona y cómo quedó cada uno ('G' acierto, 'P' fallo, '-' sin resultado).
function historia(m, quien, letras, { hace = 60 * H, cada = 2 * H, liga = 'epl', base = 500 } = {}) {
  [...letras].forEach((c, i) => m.db.T.oddsy_predictions.push({ id: base + i, user_id: quien, league: liga, sport: 'soccer', game_id: String(base + i), espn_date: '20261224', game_start: iso(NOW - hace + i * cada), home: { nombre: 'Uno' }, away: { nombre: 'Dos' }, side: 'local', p: 0.5, status: 'pendiente', score: null, created_at: iso(NOW - hace - H), settled_at: null }));
  return new Map([...letras].map((c, i) => [String(base + i), c]).filter(([, c]) => c !== '-').map(([id, c]) => [id, c === 'G' ? fut(1, 0) : c === 'P' ? fut(0, 1) : fut(0, 0, { name: 'STATUS_POSTPONED' })]));
}

test('cerrar: gemas por acierto y por racha una sola vez, aunque corran dos a la vez', async () => {
  let res; const m = monta({ resultados: async () => res });
  res = historia(m, 'ana', 'GGXGGPG');
  const dos = await Promise.all([m.P.cerrar({ db: m.db, now: NOW }), m.P.cerrar({ db: m.db, now: NOW })]);
  assert.equal(dos[0].cerradas + dos[1].cerradas, 7);
  await m.P.cerrar({ db: m.db, now: NOW });
  const g = (r) => m.db.T.oddsy_gems.filter((x) => x.reason === r);
  assert.equal(g('acierto').length, 5);
  assert.deepEqual(g('racha').map((x) => [x.ref, x.delta]), [['500:3', PREMIOS.rachas[3]]]); // la nula no corta: van 4
  assert.equal(m.db.saldo('ana'), 5 * PREMIOS.acierto + PREMIOS.rachas[3]);
  const r = await m.trae('ana', 'predicciones');
  assert.deepEqual(r.racha, { actual: 1, mejor: 4, ganadas: 5, perdidas: 1, nulas: 1, pendientes: 0 });
  assert.deepEqual(r.deportes, { futbol: { ganadas: 5, perdidas: 1 }, basket: { ganadas: 0, perdidas: 0 }, tenis: { ganadas: 0, perdidas: 0 }, mesa: { ganadas: 0, perdidas: 0 } });
  assert.equal(r.filas.find((f) => f.estado === 'ganada').gemas, PREMIOS.acierto);
  assert.equal(r.filas.find((f) => f.estado === 'nula').gemas, 0);
});

test('cerrar: sin resultado espera tres días y luego anula; ESPN caído nunca anula; el tick respeta el tiempo', async () => {
  let res = new Map(), cae = false; const m = monta({ resultados: async () => { if (cae) throw new Error('403'); return res; } });
  historia(m, 'ana', '-', { hace: 70 * H });
  historia(m, 'ana', '-', { hace: 80 * H, base: 600 });
  cae = true;
  const callado = console.error; console.error = () => {};
  try { assert.deepEqual(await m.P.cerrar({ db: m.db, now: NOW }), { cerradas: 0, ganadas: 0, nulas: 0, rachas: 0, fallas: 1 }); } finally { console.error = callado; }
  cae = false;
  assert.equal((await m.P.cerrar({ db: m.db, now: NOW, left: () => false })).cerradas, 0);
  await m.P.cerrar({ db: m.db, now: NOW });
  assert.deepEqual(m.db.T.oddsy_predictions.map((f) => f.status), ['pendiente', 'nula']);
  res = new Map([['500', fut(1, 0)]]);
  await m.P.cerrar({ db: m.db, now: NOW });
  assert.equal(m.db.T.oddsy_predictions[0].status, 'ganada');
});

test('cerrar: un partido que ESPN pasó al día siguiente se busca ahí', async () => {
  const dias = [], m = monta({ resultados: async (lg, d) => { dias.push(d); return new Map(d === '20261225' ? [['500', fut(1, 0)]] : []); } });
  historia(m, 'ana', '-', { hace: 40 * H });
  await m.P.cerrar({ db: m.db, now: NOW });
  assert.deepEqual(dias, ['20261224', '20261225']);
  assert.equal(m.db.T.oddsy_predictions[0].status, 'ganada');
});

test('racha: un partido que cierra tarde no premia dos veces la misma', async () => {
  let res; const m = monta({ resultados: async () => res });
  res = historia(m, 'ana', '-GGG');
  await m.P.cerrar({ db: m.db, now: NOW });
  assert.equal(m.db.T.oddsy_gems.filter((g) => g.reason === 'racha').length, 0); // falta saber cómo quedó el primero
  assert.equal((await m.trae('ana', 'predicciones')).racha.actual, 3);
  res.set('500', fut(1, 0));
  await m.P.cerrar({ db: m.db, now: NOW });
  assert.deepEqual(m.db.T.oddsy_gems.filter((g) => g.reason === 'racha').map((g) => g.ref), ['500:3']);
});

test('racha: hitos en 3, 5 y 10, y cada racha nueva vuelve a empezar', () => {
  const f = (s) => [...s].map((c, i) => ({ id: i + 1, status: { G: 'ganada', P: 'perdida', X: 'nula', '-': 'pendiente' }[c] }));
  assert.deepEqual(hitosDe(f('GGGGGGGGGG')).map((x) => x.ref), ['1:3', '1:5', '1:10']);
  assert.deepEqual(hitosDe(f('GGPGGG-GG')).map((x) => x.ref), ['4:3']);
  assert.deepEqual(rachaDe(f('GGPGXG-')), { actual: 2, mejor: 2, ganadas: 4, perdidas: 1, nulas: 1, pendientes: 1 });
});

test('predicciones: cierra lo suyo al leer, sin tocar lo de los demás, y pagina sin repetir', async () => {
  let res; const m = monta({ resultados: async () => res });
  res = historia(m, 'ana', 'G'.repeat(33), { cada: H }); historia(m, 'beto', 'G', { base: 900 }); res.set('900', fut(1, 0));
  const a = await m.trae('ana', 'predicciones');
  assert.equal(a.racha.ganadas, 33);
  assert.equal(m.db.T.oddsy_predictions.find((f) => f.user_id === 'beto').status, 'pendiente');
  assert.equal(a.filas.length, 30);
  const b = await m.trae('ana', `predicciones?desde=${a.sigue}`);
  assert.equal(b.filas.length, 3);
  assert.equal(b.sigue, null);
  assert.equal(new Set([...a.filas, ...b.filas].map((f) => f.id)).size, 33);
  assert.equal((await m.trae('ana', 'predicciones?estado=perdida')).filas.length, 0);
  await assert.rejects(m.trae('ana', 'predicciones?estado=otra'), codigo(null, 400));
  await assert.rejects(m.trae('ana', 'predicciones?desde=1)'), codigo(null, 400));
});

test('votos y tabla: públicos, sin datos personales y sin contar cuando son pocos', async () => {
  const gente = Array.from({ length: 10 }, (_, i) => persona(`p${i}`)), m = monta({ partidos: [juego('epl', '10', 2 * H)], cuentas: gente });
  for (let i = 0; i < 9; i++) await m.manda(`p${i}`, 'predecir', { partido: 'epl-10', lado: i < 6 ? 'local' : 'empate' });
  assert.deepEqual(await m.trae('p0', 'votos?partido=epl-10'), { mio: 'local', votos: null });
  await m.manda('p9', 'predecir', { partido: 'epl-10', lado: 'visitante' });
  assert.deepEqual(await m.trae(null, 'votos?partido=epl-10'), { mio: null, votos: { local: 6, empate: 3, visitante: 1, total: 10 } });
  await assert.rejects(m.trae(null, 'votos?partido=nada'), codigo(null, 400));
  m.db.T.oddsy_predictions.forEach((f, i) => Object.assign(f, { status: i < 6 ? 'ganada' : 'perdida', game_start: iso(NOW - H) }));
  const t = await m.trae('p0', 'ranking');
  assert.deepEqual(t.filas[0], { puesto: 1, username: 'u_p0', apodo: 'Apodo p0', avatar: 'a1', ganadas: 1, perdidas: 0, racha: 1, yo: true });
  assert.deepEqual(t.mio, t.filas[0]);
  assert.doesNotMatch(JSON.stringify(await m.trae(null, 'ranking')), /user_id|Nombre Real|webp|@/);
  await assert.rejects(m.trae(null, 'ranking?periodo=ayer'), codigo(null, 400));
});

// ---------- gemas ----------
test('gemas: la visita suma una vez por día de Bogotá, aunque lleguen veinte', async () => {
  const m = monta(), l = await Promise.all(Array.from({ length: 20 }, () => m.manda('ana', 'visita')));
  assert.equal(l.reduce((s, r) => s + r.sumo, 0), PREMIOS.visita);
  m.db.reloj.now = Date.parse('2026-12-27T04:59:00Z'); // todavía es 26 en Bogotá
  assert.equal((await m.manda('ana', 'visita')).sumo, 0);
  m.db.reloj.now = Date.parse('2026-12-27T05:01:00Z');
  assert.deepEqual(await m.manda('ana', 'visita'), { sumo: PREMIOS.visita, saldo: 2 * PREMIOS.visita });
});

test('videos: tiempo medido en el servidor, respuesta equivocada sin castigo y gemas una sola vez', async () => {
  const m = monta(), fin = (respuesta, video = 'v0') => m.manda('ana', 'video-termina', { video, respuesta });
  const g = await m.trae('ana', 'gemas');
  assert.equal(g.videos.length, 7);
  assert.doesNotMatch(JSON.stringify(g), /correcta|porque|la razón|secreto/); // nada que delate la respuesta
  assert.deepEqual([g.videos[0].pregunta, g.videos[0].opciones, g.videos[0].segundos, g.videos[0].visto], ['¿Cuál?', ['a', 'b', 'c'], 40, false]);
  assert.deepEqual(g.hoy, { videos: 0, tope: PREMIOS.videosPorDia, visita: false });
  await assert.rejects(fin(1), codigo('sin-empezar'));
  assert.deepEqual(await m.manda('ana', 'video-empieza', { video: 'v0' }), { video: 'v0', visto: false, espera: 36 });
  m.db.reloj.now += 35_000;
  await assert.rejects(fin(0), codigo('muy-pronto')); // ni siquiera dice si acertó
  await assert.rejects(fin(1), codigo('muy-pronto'));
  m.db.reloj.now += 2000;
  await assert.rejects(fin(2), codigo('respuesta'));
  await assert.rejects(m.manda('ana', 'video-termina', { video: 'v0', respuesta: '1' }), codigo(null, 400));
  await assert.rejects(fin(1, 'nada'), codigo(null, 404));
  const l = await Promise.allSettled(Array.from({ length: 20 }, () => fin(1)));
  assert.equal(l.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(l.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'ya-visto'));
  assert.deepEqual(l.find((r) => r.status === 'fulfilled').value, { gemas: PREMIOS.video, saldo: PREMIOS.video, hoy: { videos: 1, tope: PREMIOS.videosPorDia, visita: false }, explicacion: 'la razón' });
  assert.equal((await m.trae('ana', 'gemas')).movimientos[0].texto, 'Viste «Video 0»');
});

test('videos: tope del día, uno a la vez, y el que cruza la medianoche cuenta', async () => {
  const m = monta(), ve = async (v) => { await m.manda('ana', 'video-empieza', { video: v }); m.db.reloj.now += 40_000; return m.manda('ana', 'video-termina', { video: v, respuesta: 1 }); };
  await m.manda('ana', 'video-empieza', { video: 'v1' }); await m.manda('ana', 'video-empieza', { video: 'v0' }); m.db.reloj.now += 40_000;
  await assert.rejects(m.manda('ana', 'video-termina', { video: 'v1', respuesta: 1 }), codigo('sin-empezar')); // dos a la vez no
  for (let i = 0; i < PREMIOS.videosPorDia; i++) assert.equal((await ve(`v${i}`)).gemas, PREMIOS.video);
  await assert.rejects(ve('v5'), codigo('tope'));
  m.db.reloj.now = Date.parse('2026-12-27T04:59:40Z');
  await m.manda('beto', 'video-empieza', { video: 'v0' }); m.db.reloj.now += 40_000;
  assert.equal((await m.manda('beto', 'video-termina', { video: 'v0', respuesta: 1 })).gemas, PREMIOS.video);
});

// ---------- anuncios ----------
const AD = { lugar: 77, espacio: 'gemas', clave: 'clave-de-prueba' }, ANA = '11111111-2222-4333-8444-555555555555';
// La firma como la arma el ejemplo de ayeT: parámetros ordenados, codificados como en una URL, HMAC-SHA256 en hexadecimal.
const avisoDe = (vista, persona = ANA, mas = {}, clave = AD.clave) => { const p = { transaction_id: vista, external_identifier: persona, network: 'ayetstudios', payout_usd: '0.004', ...mas }, orden = Object.keys(p).sort().map((k) => `${k}=${encodeURIComponent(p[k]).replace(/%20/g, '+')}`).join('&');
  return [new URLSearchParams(p).toString(), { 'x-ayetstudios-security-hash': createHmac('sha256', clave).update(orden).digest('hex') }]; };
const conAnuncios = (mas = {}) => monta({ anuncios: AD, cuentas: [persona(ANA), persona('beto')], ...mas });

test('anuncios: apagados sin las tres variables, y entonces nadie suma por ahí', async () => {
  const v = { AYET_PLACEMENT: '77', AYET_ADSLOT: 'gemas', AYET_API_KEY: 'k' };
  assert.deepEqual(anunciosDe(v), { lugar: 77, espacio: 'gemas', clave: 'k' });
  for (const k of Object.keys(v)) assert.equal(anunciosDe({ ...v, [k]: '' }), null, k);
  assert.equal(anunciosDe({ ...v, AYET_PLACEMENT: 'x1' }), null); assert.equal(anunciosDe({}), null);
  const m = conAnuncios({ anuncios: null });
  assert.deepEqual(await m.trae(ANA, 'anuncio'), { hay: false }); assert.equal((await m.trae(ANA, 'gemas')).anuncio, null);
  await assert.rejects(m.llama(...avisoDe('tx-000001')), codigo(null, 404)); assert.equal(m.db.saldo(ANA), 0);
});

test('anuncios: solo suma el aviso firmado; repetido o veinte a la vez, una sola vez', async () => {
  const m = conAnuncios(), [qs, firma] = avisoDe('tx-000001', ANA, { offer_name: 'Un anuncio & más' });
  assert.deepEqual(await m.trae(ANA, 'anuncio'), { hay: true, gemas: PREMIOS.anuncio, vistos: 0, tope: PREMIOS.anunciosPorDia, saldo: 0, infinitas: false, lugar: 77, espacio: 'gemas', persona: ANA });
  assert.doesNotMatch(JSON.stringify([await m.trae(ANA, 'anuncio'), await m.trae(ANA, 'gemas')]), /clave-de-prueba/);
  for (const [q, h] of [[qs, {}], [qs, { 'x-ayetstudios-security-hash': 'zz' }], [qs.replace('tx-000001', 'tx-000002'), firma], [`${qs}&extra=1`, firma], avisoDe('tx-000001', ANA, {}, 'otra')]) await assert.rejects(m.llama(q, h), codigo('firma', 403));
  assert.equal(m.db.saldo(ANA), 0);
  const l = await Promise.all(Array.from({ length: 20 }, () => m.llama(qs, firma)));
  assert.equal(l.reduce((s, r) => s + r.sumo, 0), PREMIOS.anuncio); assert.equal(m.db.saldo(ANA), PREMIOS.anuncio);
  m.db.reloj.now += D; assert.deepEqual(await m.llama(qs, firma), { sumo: 0 }); // el mismo, reintentado al otro día
  assert.equal((await m.trae(ANA, 'gemas')).movimientos[0].texto, 'Viste un anuncio');
  await assert.rejects(m.llama(...avisoDe('tx-9', 'beto')), codigo(null, 400));
  assert.deepEqual(await m.llama(...avisoDe('tx-000009', ANA.replaceAll('1', '9'))), { sumo: 0 }); // no existe: 200, para que no insista
});

test('anuncios: tope por día de Colombia, aparte del de los videos', async () => {
  const m = conAnuncios(); let n = 0; const otro = () => m.llama(...avisoDe(`tx-${String(++n).padStart(6, '0')}`));
  for (let i = 0; i < PREMIOS.anunciosPorDia; i++) assert.equal((await otro()).sumo, PREMIOS.anuncio);
  assert.equal((await otro()).sumo, 0);
  const g = await m.trae(ANA, 'gemas'); assert.deepEqual(g.anuncio, { gemas: PREMIOS.anuncio, vistos: PREMIOS.anunciosPorDia, tope: PREMIOS.anunciosPorDia }); assert.equal(g.hoy.videos, 0);
  m.db.reloj.now = Date.parse('2026-12-27T04:59:00Z'); assert.equal((await otro()).sumo, 0);
  m.db.reloj.now = Date.parse('2026-12-27T05:01:00Z'); assert.equal((await otro()).sumo, PREMIOS.anuncio);
  m.db.reloj.now = Date.parse('2026-12-28T15:00:00Z'); // ocho avisos distintos a la vez: se pagan los del cupo
  assert.equal((await Promise.all(Array.from({ length: 8 }, otro))).filter((r) => r.sumo).length, PREMIOS.anunciosPorDia);
  assert.equal(firmaBuena(new URLSearchParams('b=2&a=1'), createHmac('sha256', 'k').update('a=1&b=2').digest('hex'), 'k'), true);
});

// ---------- estrella ----------
const jugada = (mas = {}) => ({ id: 'epl-50-1x2', partido: 'epl-50', liga: 'epl', ligaNombre: 'Premier League', deporte: 'futbol', inicio: iso(NOW + 6 * H), local: equipo('Arsenal'), visitante: equipo('Everton'), mercado: '1x2', seleccion: 'Local', linea: null, texto: 'Gana Arsenal',
  p: 0.62, vale: 1.61, desde: 1.69, pModelo: 0.61, pApertura: 0.6, casas: { betano: 1.75 }, leida: iso(NOW - H), ...mas });

test('estrella: reglas para elegir y para no elegir', () => {
  assert.equal(sirve(jugada(), NOW), 'precio');
  for (const mal of [{ casas: { betano: 1.6 } }, { inicio: iso(NOW + 30 * MIN) }, { inicio: iso(NOW + 31 * H) }, { p: 0.5, desde: 2.1, casas: { betano: 2.2 } }, { p: 0.85, vale: 1.18, desde: 1.24, casas: { betano: 1.35 } },
    { casas: { betano: 2.4 } }, { pApertura: 0.5 }, { mercado: 'cs', seleccion: '2-1' }, { mercado: 'ou', seleccion: 'Más', linea: null }]) assert.equal(sirve(jugada(mal), NOW), null, JSON.stringify(mal));
  assert.equal(sirve(jugada({ leida: iso(NOW - 7 * H) }), NOW), 'sin-precio'); // lectura vieja: como si no hubiera
  assert.equal(sirve(jugada({ casas: { betano: null }, p: 0.58 }), NOW), null);
  assert.equal(sirve(jugada({ casas: { betano: null }, p: 0.8, vale: 1.25 }), NOW), null);
  const l = [jugada({ casas: { betano: null }, p: 0.7, partido: 'epl-51' }), jugada(), jugada({ partido: 'epl-52', p: 0.6, desde: 1.75, casas: { betano: 1.8 } }), jugada({ partido: 'nba-5', liga: 'nba', deporte: 'basket', mercado: 'ml', seleccion: 'Visitante', casas: { betano: null } })];
  const e = escoge(l, { now: NOW });
  assert.equal(e.futbol.partido, 'epl-50'); // con precio va antes que sin precio, aunque la otra tenga más confianza
  assert.equal(e.basket.partido, 'nba-5');
  assert.equal(e.tenis, undefined);
  assert.equal(escoge(l, { now: NOW, usados: new Set(['epl-50']) }).futbol.partido, 'epl-52');
  assert.deepEqual(escoge(l, { now: Date.parse('2026-12-26T07:00:00Z') }), {}); // de madrugada no
  assert.equal(ladoDe(jugada({ mercado: 'ml', deporte: 'tenis', visitante: equipo('Carlos Alcaraz', { corto: 'Alcaraz', abbr: 'C. Alcaraz' }), seleccion: 'C. Alcaraz' })), 1);
});

test('estrella: el análisis usa los números de la jugada y no promete', () => {
  const a = analiza(jugada(), 'precio'), b = analiza(jugada({ casas: { betano: null } }), 'sin-precio');
  assert.match(a.porque, /62 de cada 100.*1\.61.*1\.75/);
  assert.match(a.riesgo, /38 de cada 100/);
  assert.match(a.limite, /baja de 1\.69/);
  assert.match(b.limite, /No tenemos un precio reciente/);
  assert.doesNotMatch(JSON.stringify([a, b]), /segur|garantiz|\bfija\b/i);
});

test('estrella: cerrada no filtra nada; se abre pagando una vez; el creador no paga', async () => {
  const m = monta({ jugadas: async () => [jugada()] });
  assert.deepEqual(await Promise.all([m.E.elegir({ db: m.db, now: NOW }), m.E.elegir({ db: m.db, now: NOW })]).then((l) => l[0]), { nuevas: ['2026-12-26-futbol'] });
  assert.equal(m.db.T.oddsy_stars.length, 1);
  const id = '2026-12-26-futbol', fuera = await m.trae(null, 'estrellas');
  assert.deepEqual(fuera, { costo: COSTO_ESTRELLA, estrellas: [{ id, deporte: 'futbol', liga: 'epl', ligaNombre: 'Premier League', inicio: iso(NOW + 6 * H), dia: '2026-12-26', estado: 'pendiente', abierta: false, abiertas: 0 }], historial: { n: 0, ganadas: 0, dicho: null } });
  assert.deepEqual((await m.trae('ana', 'estrellas')).estrellas, fuera.estrellas);
  await assert.rejects(m.manda('ana', 'estrella-abrir', { id }), (e) => codigo('sin-gemas')(e) && !/Arsenal|Everton|62/.test(e.message));
  m.db.dar('ana', 95);
  const l = await Promise.all(Array.from({ length: 20 }, () => m.manda('ana', 'estrella-abrir', { id })));
  assert.equal(m.db.saldo('ana'), 95 - COSTO_ESTRELLA);
  assert.equal(l[0].jugada.texto, 'Gana Arsenal');
  assert.equal(l[0].saldo, 95 - COSTO_ESTRELLA);
  assert.ok(l[0].jugada.analisis.porque && !('side' in l[0].jugada));
  assert.equal((await m.trae('ana', 'estrellas')).estrellas[0].abiertas, 1);
  assert.equal((await m.trae('beto', 'estrellas')).estrellas[0].jugada, undefined);
  const c = await m.trae('crea', 'estrellas');
  assert.equal(c.estrellas[0].jugada.texto, 'Gana Arsenal');
  assert.equal((await m.manda('crea', 'estrella-abrir', { id })).saldo, 0);
  await assert.rejects(m.manda('ana', 'estrella-abrir', { id: '2026-12-26-basket' }), codigo(null, 404));
  await assert.rejects(m.manda('ana', 'estrella-abrir', { id: "x' or 1=1" }), codigo(null, 400));
  await assert.rejects(m.manda(null, 'estrella-abrir', { id }), codigo('sesion', 401));
});

test('estrella: si falla vuelven las gemas, cerrada la ven todos y el historial cuenta los fallos', async () => {
  let res = new Map(); const m = monta({ jugadas: async () => [jugada()], resultados: async () => res }), id = '2026-12-26-futbol';
  await m.E.elegir({ db: m.db, now: NOW });
  m.db.dar('ana', 40); m.db.dar('beto', 40);
  await m.manda('ana', 'estrella-abrir', { id });
  m.db.reloj.now = NOW + 6 * H + MIN;
  await assert.rejects(m.manda('beto', 'estrella-abrir', { id }), codigo('empezo'));
  assert.equal(m.db.saldo('beto'), 40);
  res = new Map([['50', fut(1, 1)]]);
  assert.equal((await m.E.cerrar({ db: m.db, now: NOW + 7 * H })).cerradas, 0); // aún no pudo acabar
  const dos = await Promise.all([1, 2].map(() => m.E.cerrar({ db: m.db, now: NOW + 9 * H })));
  assert.equal(dos[0].devueltas + dos[1].devueltas, 1);
  assert.equal(m.db.saldo('ana'), 40);
  m.db.reloj.now = NOW + 9 * H;
  const r = await m.trae(null, 'estrellas');
  assert.equal(r.estrellas[0].estado, 'perdida');
  assert.equal(r.estrellas[0].jugada.marcador, '1-1');
  assert.deepEqual(r.historial, { n: 1, ganadas: 0, dicho: 0.62 });
  assert.equal((await m.manda('beto', 'estrella-abrir', { id })).jugada.texto, 'Gana Arsenal'); // ya cerrada: gratis
  assert.equal(m.db.saldo('beto'), 40);
  assert.deepEqual((await m.trae('ana', 'gemas')).movimientos.map((x) => x.texto), ['Volvieron las gemas de la estrella de fútbol', 'Abriste la estrella de fútbol', 'Regalo de bienvenida']);
});

test('estrella: aplazada antes de empezar se anula y nadie más la paga; si nada cumple, no hay', async () => {
  const m = monta({ jugadas: async () => [jugada()], resultados: async () => new Map([['50', fut(0, 0, { name: 'STATUS_POSTPONED' })]]) }), id = '2026-12-26-futbol';
  await m.E.elegir({ db: m.db, now: NOW });
  m.db.dar('ana', 40); m.db.dar('beto', 40);
  await m.manda('ana', 'estrella-abrir', { id });
  await m.E.cerrar({ db: m.db, now: NOW + H });
  assert.equal(m.db.T.oddsy_stars[0].status, 'nula');
  await m.manda('beto', 'estrella-abrir', { id });
  assert.deepEqual([m.db.saldo('ana'), m.db.saldo('beto')], [40, 40]);
  const nada = monta({ jugadas: async () => [jugada({ casas: { betano: 1.5 } })] });
  assert.deepEqual(await nada.E.elegir({ db: nada.db, now: NOW }), { nuevas: [] });
  assert.deepEqual((await nada.trae(null, 'estrellas')).estrellas, []);
});

// ---------- tick ----------
test('tick: un paso que falla o se cuelga no tumba a los demás, y sin tiempo no empieza', async () => {
  const callado = console.error; console.error = () => {};
  try {
    let queda = true;
    const r = await pasos([['a', async () => { throw new Error('zas'); }], ['b', async () => 1], ['c', () => { queda = false; return new Promise(() => {}); }], ['d', async () => 2]], { left: () => queda, gracia: 20, cada: 5 });
    assert.deepEqual(r, { a: { error: 'zas' }, b: 1, c: { error: 'tardó demasiado' }, d: { omitido: 'sin tiempo' } });
  } finally { console.error = callado; }
});

test('videos reales: cada uno tiene una respuesta válida y no sale al navegador', async () => {
  const { VIDEOS: reales } = await import('../lib/videos.mjs'), db = memoria();
  const g = await crearGemas({ limite: async () => true }).rutas['GET gemas']({ yo: { id: 'ana' }, db, now: NOW });
  assert.equal(g.videos.length, reales.length);
  assert.doesNotMatch(JSON.stringify(g), /"(correcta|porque)"/);
  for (const v of reales) {
    assert.ok(v.segundos > 0 && Number.isInteger(v.pregunta.correcta) && v.pregunta.opciones[v.pregunta.correcta], v.id);
    assert.ok(!JSON.stringify(g).includes(v.pregunta.porque), v.id);
  }
});

test('creador: con la sesión ya cerrada en Supabase deja de serlo aunque el token no haya vencido', async () => {
  const cerradas = new Set(), m = monta({ cerradas });
  assert.equal((await m.trae('crea', 'gemas')).infinitas, true);
  cerradas.add('crea');
  assert.equal((await m.trae('crea', 'gemas')).infinitas, false);
});

// «Avísame cuando pague»: la persona pone el precio y el celular le suena cuando Betano lo paga (tabla oddsy_alerts, una
// fila por jugada y celular). rutasAvisos cuelga de /api/track (el dueño es el dispositivo, como en las apuestas seguidas);
// mirarAvisos la llama lib/cuenta/tick.mjs cada 15 minutos con las lecturas de Betano.
import { httpError, mapLimit } from './espn.mjs';
import { deporteDe, partirClave } from './app2/comun.mjs';
import { dudaBetano } from './ancla.mjs';
import { loadReads } from './betano-read.mjs';
import { freshness } from './markets.mjs';
import { createPush } from './push.mjs';
import { gameFor, lineFor, priceFor, TITLES } from '../public/betano.js';
import { normNotify, shouldNotify } from '../public/quiet.js';
import { ladoDe } from '../public/v2/js/calificar.js'; // en tenis la selección llega con el nombre del jugador

const MIN = 60_000, HORA = 60 * MIN, DIA = 24 * HORA;
export const TOPE = 40; // avisos activos por celular
const FRESCO_MS = 90 * MIN; // el lector pasa cada hora: un precio más viejo ya pudo cambiar y no despierta a nadie
const bad = (m) => httpError(400, m);
const eq = (v) => `eq.${encodeURIComponent(v)}`;

// ---------- qué se puede vigilar: los mercados que Betano trae y priceFor sabe leer ----------
const LADOS = ['Local', 'Visitante'], TOTAL = ['Más', 'Menos'];
const MERCADOS = {
  ml: { de: LADOS }, '1x2': { de: [...LADOS, 'Empate'] }, dnb: { de: LADOS }, first_set: { de: LADOS }, btts: { de: ['Sí', 'No'] },
  dc: { de: ['Local o empate', 'Empate o visitante', 'Local o visitante'] },
  spread: { de: LADOS, linea: true }, ah: { de: LADOS, linea: true }, games_hcp: { de: LADOS, linea: true },
  ou: { de: TOTAL, linea: true }, aou: { de: TOTAL, linea: true }, ou_games: { de: TOTAL, linea: true }, ou_home: { de: TOTAL, linea: true }, ou_away: { de: TOTAL, linea: true },
};
const STATS = new Set(Object.values(TITLES));
// Betano entrega algunas cuotas sin decir de quién son. Con el orden en duda (dudaBetano) esas no despiertan a nadie, igual que no se muestran.
const SIN_LADO = new Set(['ou', 'aou', 'ou_games', 'btts']), POR_POSICION = new Set(['ml', '1x2', 'dnb', 'spread', 'first_set']);

const texto = (v, max, que) => { const s = typeof v === 'string' ? v.replace(/\p{Cc}+/gu, ' ').trim() : ''; if (!s || s.length > max) throw bad(`Falta ${que} o no es válido`); return s; };

/** Lo que mandan datosAviso / datosAvisoProp (public/v2/js/base.js) + cuota → fila de oddsy_alerts. Nada se da por bueno. */
export function filaDe(b, now) {
  const p = partirClave(b?.partido), inicio = Date.parse(b?.inicio), cuota = Math.round(Number(b?.cuota) * 100) / 100;
  if (!p) throw bad('No reconocimos el partido');
  if (!Number.isFinite(inicio) || inicio > now + 10 * DIA) throw bad('La hora del partido no es válida');
  if (inicio <= now) throw bad('Ese partido ya empezó');
  if (!(cuota >= 1.01 && cuota <= 500)) throw bad('Escribe un precio entre 1.01 y 500');
  const home = texto(b.local, 80, 'el equipo local'), away = texto(b.visitante, 80, 'el equipo visitante');
  const linea = b.linea == null || b.linea === '' ? null : Number(b.linea);
  if (linea !== null && !(Number.isFinite(linea) && Math.abs(linea) <= 400)) throw bad('La línea no es válida');
  let market = String(b.mercado ?? ''), name, stat = null;
  if (market === 'jugador' && b.stat === 'gana' && b.seleccion === 'Más' && deporteDe(p.liga) === 'tenis') { // la línea «gana» de un tenista es el ganador del partido
    [market, name] = ['ml', ladoDe(texto(b.jugador, 60, 'el jugador'), home, away)];
    if (!LADOS.includes(name)) throw bad('No reconocimos la selección');
    return arma(null);
  }
  if (market === 'jugador') {
    if (!TOTAL.includes(b.seleccion) || linea === null || !STATS.has(b.stat)) throw bad('De esa línea de jugador no leemos precio');
    [market, name, stat] = [`jugador-${b.seleccion === 'Más' ? 'mas' : 'menos'}`, texto(b.jugador, 60, 'el jugador'), b.stat];
  } else {
    const m = Object.hasOwn(MERCADOS, market) ? MERCADOS[market] : null;
    if (!m) throw bad('De ese mercado no leemos precio, así que no podemos avisarte');
    name = ladoDe(b.seleccion, home, away);
    if (!m.de.includes(name)) throw bad('No reconocimos la selección');
    if (Boolean(m.linea) !== (linea !== null)) throw bad('La línea no es válida');
  }
  return arma(linea);

  function arma(line) {
    const href = String(b.href ?? '');
    return {
      key: texto(b.clave, 200, 'la jugada'), league: p.liga, game_id: p.id, game_start: new Date(inicio).toISOString(), home, away, market, name, line, stat,
      text: texto(b.texto, 140, 'la jugada'), href: /^#(partido|jugador)-[\w.-]{3,90}$/.test(href) ? href : `#partido-${p.liga}-${p.id}`, min_odds: cuota,
    };
  }
}

// ---------- cruce con lo que leímos de Betano ----------
/** a: fila en camelCase. → { precio, at } de esa misma selección y línea, o null. Por nombres de equipos, nunca por posición. */
export function precioDe(a, libro, { now = Date.now(), maximo = FRESCO_MS } = {}) {
  const d = { start: a.gameStart, home: { name: a.home }, away: { name: a.away } }, linea = a.line == null ? undefined : Number(a.line), inicio = Date.parse(a.gameStart);
  const vale = (g) => Number.isFinite(g?.at) && now - g.at <= maximo && freshness(g.at, inicio, now);
  if (a.stat) { // línea de jugador: del mismo partido (los dos equipos), el mismo jugador, estadística y línea
    const g = (libro?.games ?? []).filter((x) => x.props && vale(x) && gameFor({ games: [x] }, d)).sort((x, y) => y.at - x.at)[0], l = g && lineFor({ lines: g.props }, a.name, a.stat);
    const precio = l && l[0] === linea ? (a.market === 'jugador-mas' ? l[1] : l[2]) : null;
    return precio > 1 ? { precio, at: g.at } : null;
  }
  const hit = gameFor(libro, d), duda = dudaBetano(hit, d);
  if (duda === 'todo' ? !SIN_LADO.has(a.market) : duda && POR_POSICION.has(a.market)) return null;
  const precio = vale(hit?.g) ? priceFor(hit, { key: a.market }, { name: a.name, line: linea }) : null;
  return precio > 1 ? { precio, at: hit.g.at } : null;
}
export const llega = (precio, minimo) => Math.round(precio * 100) >= Math.round(Number(minimo) * 100); // 1.9 pagado y 1.90 pedido son lo mismo

// ---------- rutas (/api/track/avisos, avisos-quitar, prueba) ----------
const camel = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]));
const iso = (ms) => new Date(ms).toISOString();
function publico(a, libro, now) { // lo que ve su dueño
  const empezo = Date.parse(a.gameStart) <= now, hay = a.status === 'activo' && !empezo && libro ? precioDe(a, libro, { now, maximo: 6 * HORA }) : null, prop = a.market.startsWith('jugador-');
  return { clave: a.key, partido: `${a.league}-${a.gameId}`, inicio: a.gameStart, local: a.home, visitante: a.away, mercado: prop ? 'jugador' : a.market, seleccion: prop ? (a.market === 'jugador-mas' ? 'Más' : 'Menos') : a.name,
    linea: a.line == null ? null : Number(a.line), ...(prop && { stat: a.stat, jugador: a.name }), texto: a.text, href: a.href, cuota: Number(a.minOdds), estado: a.status === 'activo' && empezo ? 'vencido' : a.status,
    creado: a.createdAt, avisado: a.firedAt, pagaba: a.firedOdds == null ? null : Number(a.firedOdds), paga: hay?.precio ?? null, leida: hay ? iso(hay.at) : null };
}

export function rutasAvisos({ db, push, auth, now = Date.now, lecturas = loadReads }) {
  const suyos = (id, filtro = '') => db.rest(`oddsy_alerts?device_id=${eq(id)}${filtro}`);
  const libro = () => lecturas(db, { now: now() }).catch(() => null); // sin precios el aviso se guarda igual
  return {
    'GET avisos': async ({ headers }) => {
      const dev = await auth(headers), [filas, l] = await Promise.all([suyos(dev.id, '&select=*&order=game_start&limit=200'), libro()]);
      return { avisos: filas.map((f) => publico(camel(f), l, now())), prefs: normNotify(dev.prefs) };
    },
    // Crear o cambiar: la misma jugada del mismo celular se pisa, y si ya había avisado vuelve a vigilar.
    'POST avisos': async ({ headers, body }) => {
      const dev = await auth(headers), fila = filaDe(body, now()), otros = await suyos(dev.id, `&status=eq.activo&key=neq.${encodeURIComponent(fila.key)}&select=id&limit=${TOPE}`);
      if (otros.length >= TOPE) throw bad(`Puedes tener hasta ${TOPE} avisos a la vez. Quita alguno para poner este.`);
      const [r] = await db.rest('oddsy_alerts?on_conflict=device_id,key', { method: 'POST', body: { device_id: dev.id, ...fila, status: 'activo', created_at: iso(now()), fired_at: null, fired_odds: null }, prefer: 'resolution=merge-duplicates,return=representation' });
      // Varios a la vez pasaban todos la cuenta de arriba: se mira otra vez con el aviso ya puesto y sale el que sobra.
      if ((await suyos(dev.id, `&status=eq.activo&select=id&order=created_at,id&offset=${TOPE}`)).some((x) => x.id === r.id)) {
        await db.rest(`oddsy_alerts?id=${eq(r.id)}`, { method: 'DELETE' });
        throw bad(`Puedes tener hasta ${TOPE} avisos a la vez. Quita alguno para poner este.`);
      }
      return { aviso: publico(camel(r), await libro(), now()) };
    },
    'POST avisos-quitar': async ({ headers, body }) => {
      const dev = await auth(headers), clave = texto(body?.clave, 200, 'el aviso');
      await db.rest(`oddsy_alerts?device_id=${eq(dev.id)}&key=${eq(clave)}`, { method: 'DELETE' }); // si ya no estaba, da igual
      return { ok: true };
    },
    'POST prueba': async ({ headers }) => {
      const dev = await auth(headers);
      if (!(await db.bumpReads(new Date(now() - 5 * HORA).toISOString().slice(0, 10), [`prueba:${dev.id}`], [8]))) throw httpError(429, 'Ya hiciste varias pruebas hoy. Mañana puedes probar de nuevo.');
      const r = await push.send(dev.subscription, { title: 'Así te llega un aviso de Oddsy', body: 'Cuando una jugada pague lo que pediste, te suena igual.', tag: 'aviso-prueba', url: '/#avisos' });
      if (r.gone) { await db.deleteDevice(dev.id); throw httpError(401, 'Este celular dejó de recibir avisos. Actívalos otra vez.'); }
      if (!r.ok) throw httpError(502, 'No pudimos mandar la prueba. Intenta en un momento.');
      return { ok: true };
    },
  };
}

// ---------- la ronda de cada 15 minutos ----------
const horaBogota = (ms) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ms)).replace(/\s/g, ' ');
/** hits: [{ a, precio, at }] de un mismo celular → la notificación. Varias a la vez van en una sola, para no sonar cinco veces. */
export function mensajeDe(hits, now) {
  if (hits.length > 1) return { title: `${hits.length} jugadas ya pagan lo que pediste`, body: hits.map(({ a, precio }) => `${a.text}: ${precio.toFixed(2)}`).join('\n'), tag: `avisos-${now}`, url: '/#avisos' };
  const [{ a, precio, at }] = hits;
  return { title: `Ya paga ${precio.toFixed(2)}: ${a.text}`, body: `${a.home} vs ${a.away}. Pediste desde ${Number(a.minOdds).toFixed(2)}. Leído en Betano a las ${horaBogota(at)}, puede haber cambiado.`, tag: `aviso-${a.id}`, url: `/${a.href}` };
}
const pushFromEnv = (env = process.env) => (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? createPush({ publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT }) : null);

export async function mirarAvisos({ db, now = Date.now(), left = () => true, push = pushFromEnv(), lecturas = loadReads }) {
  if (!db) return { omitido: 'sin base' };
  const out = { mirados: 0, avisados: 0, callados: 0, sinPrecio: 0 }, hoy = encodeURIComponent(iso(now));
  // Empezó el partido: ese precio ya no existe. A la semana se borra la fila.
  await db.rest(`oddsy_alerts?status=eq.activo&game_start=lte.${hoy}`, { method: 'PATCH', body: { status: 'vencido' } });
  await db.rest(`oddsy_alerts?game_start=lt.${encodeURIComponent(iso(now - 7 * DIA))}`, { method: 'DELETE' });
  if (!push) return { ...out, omitido: 'sin llaves de notificaciones' };
  const activos = await db.paged(`oddsy_alerts?status=eq.activo&game_start=gt.${hoy}&select=*,track_devices(id,subscription,prefs)&order=game_start,id`);
  if (!activos.length) return out;
  const libro = await lecturas(db, { now });
  const porCelular = new Map();
  for (const a of activos) {
    out.mirados++;
    const hay = precioDe(a, libro, { now }), dev = a.trackDevices;
    if (!hay) { out.sinPrecio++; continue; }
    if (!dev || !llega(hay.precio, a.minOdds)) continue;
    if (!shouldNotify(dev.prefs, 'aviso', now)) { out.callados++; continue; } // horas de silencio: sigue activo y suena después, si todavía paga
    (porCelular.get(dev.id) ?? porCelular.set(dev.id, { dev, hits: [] }).get(dev.id)).hits.push({ a, ...hay });
  }
  await mapLimit([...porCelular.values()], 6, async ({ dev, hits }) => {
    if (!left()) return;
    const suyos = [];
    // Se marca antes de mandar y solo si seguía activo y con ese mínimo: dos rondas a la vez, o un cambio de última hora, no repiten.
    for (const x of hits) {
      const r = await db.rest(`oddsy_alerts?id=${eq(x.a.id)}&status=eq.activo&min_odds=lte.${x.precio}`, { method: 'PATCH', body: { status: 'avisado', fired_at: iso(now), fired_odds: x.precio }, prefer: 'return=representation' }).catch(() => null);
      if (r?.length) suyos.push(x);
    }
    if (!suyos.length) return;
    try {
      const r = await push.send(dev.subscription, { ...mensajeDe(suyos, now), ttl: 3600 });
      if (r.ok) out.avisados += suyos.length;
      else if (r.gone) { await db.deleteDevice(dev.id); out.muertos = (out.muertos ?? 0) + 1; } // con el dispositivo se van sus avisos
      else { // no salió: vuelve a quedar activo y la próxima ronda lo intenta
        await db.rest(`oddsy_alerts?id=in.(${suyos.map((x) => encodeURIComponent(x.a.id)).join(',')})&status=eq.avisado`, { method: 'PATCH', body: { status: 'activo', fired_at: null, fired_odds: null } });
        out.fallidos = (out.fallidos ?? 0) + suyos.length;
      }
    } catch (e) { console.error('avisos: celular sin avisar', e.message); }
  });
  return out;
}

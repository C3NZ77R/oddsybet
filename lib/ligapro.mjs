// Tenis de mesa: Czech Liga Pro desde la API de Lossbeater (api.tt-lossbeater.com, llave en TT_API_KEY). El plan gratis da 100
// consultas al día y solo el día anterior de historia, y de ahí sale todo lo de este archivo:
//   · el calendario se pide cada 30 minutos y lo comparten todas las instancias (tabla api_cache): 48 al día;
//   · el precio de las casas cuesta una consulta por partido y hay unos 200 partidos al día: se compran los de los que están por
//     empezar, repartidos en lo que queda del día. Los demás salen sin porcentaje, nunca con uno inventado;
//   · los resultados de cada día se van guardando aquí: es la única historia que hay para la ficha de cada jugador.
// La probabilidad es la de las casas sin su ganancia (la mediana de las que hay). Medido con 372 partidos (15 ene y 10 dic 2026,
// scripts/mesa-lab.mjs): al favorito se le daba 57,9 % y ganó el 57,3 %. No hay modelo propio de fuerza: con tan poca historia no se puede medir.
// El marcador en vivo llegaría con media hora de atraso: «En juego» sin puntos hasta que se sepa el final.
import { dbFromEnv } from './db.mjs';
import { httpError, timedFetch } from './espn.mjs';

const API = 'https://api.tt-lossbeater.com/v1';
export const LIGA = 'ligapro';
const MIN = 60_000, HORA = 60 * MIN, DIA = 24 * HORA, BOGOTA = 5 * HORA;
export const CUPO = 100, CADA = 30 * MIN;
const RESERVA = 6;            // consultas que no se gastan en precios: la del día anterior y las repetidas por dos instancias a la vez
const MAX_VEZ = 3;            // precios por vuelta
const DESDE = 25 * MIN, HASTA = 3.5 * HORA; // a cuánto de empezar se compra el precio
const JUEGA = 90 * MIN;       // sin resultado pasado este rato, ya no se dice «en juego»
const RELEE = 4 * MIN;        // cada cuánto se mira lo que guardó otra instancia
const VIEJO = 36 * HORA;      // el calendario trae también el día siguiente: si la fuente falla, sirve hasta aquí
const HISTORIA_DIAS = 60, GUARDA_S = 120 * 86_400;
const K = { calendario: 'tt:calendario', precios: 'tt:precios', historia: 'tt:historia' };

// ── formas ──
// Las rutas y la base esperan ids de hasta 12 cifras y la fuente usa «mk_» o «pk_» y letras: siempre el mismo número para el mismo id.
export const idDe = (k) => { const h = /^[a-z]{2}_([0-9a-f]{8,20})$/.exec(k ?? '')?.[1]; return h ? String(BigInt(`0x${h}`) % 10n ** 12n) : null; };
const entero = (x) => (Number.isInteger(x) && x >= 0 ? x : null);
/** Un partido de la fuente → fila corta { id, k, t, s, h, hn, a, an, sh, sa }; null si le falta algo. */
export function filaDe(m) {
  const t = Date.parse(m?.kickoff ?? ''), id = idDe(m?.id), h = idDe(m?.home_id), a = idDe(m?.away_id);
  if (!id || !h || !a || !m.home_name || !m.away_name || !Number.isFinite(t) || m.duplicate_of) return null;
  return { id, k: m.id, t, s: m.status, h, hn: m.home_name, a, an: m.away_name, sh: entero(m.sets_home), sa: entero(m.sets_away) };
}
// Se juega al mejor de cinco: terminado es que uno llegó a tres. Uno que se cortó antes no tiene ganador de verdad.
const termino = (f) => f.s === 'finished' && Math.max(f.sh ?? 0, f.sa ?? 0) === 3 && Math.min(f.sh, f.sa) < 3;
export function estadoDe(f, now) {
  if (termino(f)) return { state: 'post', detail: 'Final', name: 'STATUS_FINAL' };
  if (f.s === 'cancelled' || f.s === 'finished') return { state: 'post', detail: 'Aplazado', name: 'STATUS_CANCELED' };
  if (f.s === 'scheduled' && f.t > now) return { state: 'pre', detail: null, name: 'STATUS_SCHEDULED' };
  return now - f.t < JUEGA ? { state: 'in', detail: 'En juego', name: 'STATUS_IN_PROGRESS' } : { state: 'post', detail: 'Sin resultado', name: 'STATUS_UNKNOWN' };
}
export function juegoDe(f, now, balance = () => null) {
  const status = estadoDe(f, now), fin = status.name === 'STATUS_FINAL';
  const de = (id, name, score) => ({ id, abbr: null, name, logo: null, record: balance(id), score: fin ? score : null, color: null });
  return { id: f.id, league: LIGA, start: new Date(f.t).toISOString(), status, home: de(f.h, f.hn, f.sh), away: de(f.a, f.an, f.sa), neutral: true };
}

// ── de los precios a la probabilidad ──
const mediana = (xs) => { const a = [...xs].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const r4 = (x) => Math.round(x * 1e4) / 1e4;
/** Lo que dicen las casas del ganador, sin su ganancia: { p, n } del local, o null. Un precio tomado con el partido andando no cuenta. */
export function precioDe(data) {
  const ps = (data?.books ?? []).flatMap((b) => {
    const c = b.markets?.find((m) => m.market === 'winner')?.current;
    return c && !c.in_play && c.home > 1 && c.away > 1 && 1 / c.home + 1 / c.away < 1.25 ? [(1 / c.home) / (1 / c.home + 1 / c.away)] : [];
  });
  return ps.length ? { p: r4(mediana(ps)), n: ps.length } : null;
}
const ganaCon = (q) => { const r = 1 - q; return q ** 3 * (1 + 3 * r + 6 * r * r); };
/** p de ganar el partido → cómo termina en sets, al mejor de cinco y con la misma probabilidad en cada set. En los mismos 372
 *  partidos: tres sets 25,9 % dicho y 26,3 % visto; cuatro, 37,5 y 37,1; cinco, 36,7 y 36,6. */
export function setsDe(p) {
  let a = 1e-4, b = 1 - 1e-4; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (ganaCon(m) < p) a = m; else b = m; }
  const q = (a + b) / 2, r = 1 - q;
  return { '3-0': q ** 3, '3-1': 3 * q ** 3 * r, '3-2': 6 * q ** 3 * r * r, '2-3': 6 * r ** 3 * q * q, '1-3': 3 * r ** 3 * q, '0-3': r ** 3 };
}

// ── la historia ──
/** Suma a la historia los terminados de unas filas. Se guarda en corto: j = nombres por id; r = [id, minuto, local, visitante, sets, sets]. */
export function sumaHistoria(antes, filas, dia, now) {
  const j = { ...antes?.j }, r = new Map((antes?.r ?? []).map((x) => [x[0], x])), corte = (now - HISTORIA_DIAS * DIA) / MIN;
  for (const f of filas) if (termino(f)) { j[f.h] = f.hn; j[f.a] = f.an; r.set(f.id, [f.id, Math.round(f.t / MIN), f.h, f.a, f.sh, f.sa]); }
  const quedan = [...r.values()].filter((x) => x[1] >= corte).sort((x, y) => x[1] - y[1]), estan = new Set(quedan.flatMap((x) => [x[2], x[3]]));
  return { dias: [...new Set([...(antes?.dias ?? []), dia])].sort().slice(-HISTORIA_DIAS), j: Object.fromEntries(Object.entries(j).filter(([id]) => estan.has(id))), r: quedan };
}
const deVuelta = (x, j) => ({ id: x[0], t: x[1] * MIN, s: 'finished', h: x[2], hn: j[x[2]], a: x[3], an: j[x[3]], sh: x[4], sa: x[5] });
const diaDe = (ms) => new Date(ms - 6 * HORA).toISOString().slice(0, 10); // el día de la liga va de 06:00 a 06:00 UTC
const bogota = (ms) => new Date(ms - BOGOTA).toISOString().slice(0, 10).replaceAll('-', '');

/** La fuente con su memoria. En las pruebas: llave, base, pide(ruta) y reloj de mentira. */
export function fuente({ llave = () => process.env.TT_API_KEY, base = () => dbFromEnv(), pide = null, reloj = () => Date.now() } = {}) {
  const mem = new Map(), corren = new Map(); // clave → { v, visto } · trabajo → promesa
  const unaVez = (k, fn) => { if (!corren.has(k)) corren.set(k, fn().finally(() => corren.delete(k))); return corren.get(k); };
  async function lee(k, now, siempre = false) {
    const m = mem.get(k), db = base();
    if (m && (!db || (!siempre && now - m.visto < RELEE))) return m.v;
    const v = db ? await db.cacheGet(k).catch(() => undefined) : null; // undefined: la base no contestó, sirve lo que ya había
    const queda = v === undefined || (v == null && m?.v) ? m?.v ?? null : v;
    mem.set(k, { v: queda, visto: now, ...(v === undefined && { duda: true }) });
    return queda;
  }
  async function guarda(k, v, ttlS, now) { mem.set(k, { v, visto: now }); await base()?.cacheSet(k, v, ttlS).catch((e) => console.error('ligapro, guardar', k, e.message)); return v; }

  const kCupo = (now) => `tt:cupo:${new Date(now).toISOString().slice(0, 10)}`; // el cupo se renueva a las 00:00 UTC
  async function llama(ruta, now) {
    const k = kCupo(now), n = (await lee(k, now, true))?.n ?? 0;
    if (n >= CUPO) throw httpError(503, 'Ya usamos las consultas de tenis de mesa de hoy');
    await guarda(k, { n: n + 1 }, 2 * 86_400, now); // se cuenta antes de pedir: una que falla también gasta
    if (pide) return pide(ruta);
    const res = await timedFetch(`${API}${ruta}`, { headers: { accept: 'application/json', 'x-api-key': llave() }, signal: AbortSignal.timeout(12_000) }, 'La fuente de tenis de mesa');
    if (res.status === 429) await guarda(k, { n: CUPO }, 2 * 86_400, now).catch(() => {});
    if (!res.ok) throw httpError(502, `La fuente de tenis de mesa respondió ${res.status}`);
    return (await res.json())?.data;
  }
  const filasDe = (data) => { const l = Array.isArray(data) ? data : data?.matches; if (!Array.isArray(l)) throw httpError(502, 'La fuente de tenis de mesa respondió sin partidos'); return l.map(filaDe).filter(Boolean); };

  /** El calendario de hoy y lo que sigue. Cada media hora se renueva; si no se puede, sirve el de antes. */
  async function calendario(now) {
    const v = await lee(K.calendario, now);
    if (v && now - v.at < CADA) return v.filas;
    if (!llave()) return v?.filas ?? [];
    return unaVez('calendario', async () => {
      const otra = await lee(K.calendario, now, true); // quizá otra instancia ya lo trajo
      if (otra && now - otra.at < CADA) return otra.filas;
      try {
        const filas = filasDe(await llama('/matches?league=czech&per_page=500', now));
        await guarda(K.calendario, { at: now, filas }, VIEJO / 1000, now);
        await diaAnterior(now).catch((e) => console.error('ligapro, día anterior:', e.message));
        return filas;
      } catch (e) { if (otra && now - otra.at < VIEJO) { mem.set(K.calendario, { v: { ...otra, at: now - CADA + 5 * MIN }, visto: now }); return otra.filas; } throw e; }
    });
  }
  // Los resultados completos del día que terminó: se piden una vez, con media hora de espera por los últimos.
  async function diaAnterior(now) {
    const dia = diaDe(now - DIA), h = await lee(K.historia, now, true);
    if (h?.dias.includes(dia) || diaDe(now - 30 * MIN) !== diaDe(now) || mem.get(K.historia)?.duda) return; // con la base caída no se escribe encima de lo guardado
    await guarda(K.historia, sumaHistoria(h, filasDe(await llama(`/matches?league=czech&day=${dia}&per_page=500`, now)), dia, now), GUARDA_S, now);
  }

  /** Los precios guardados, comprando los que toquen en esta vuelta: { id: { p, n, at } }. */
  async function precios(now = reloj()) {
    const v = await lee(K.precios, now);
    if (!llave() || (v && now - v.at < CADA)) return v?.de ?? {};
    return unaVez('precios', async () => {
      const antes = await lee(K.precios, now, true);
      if (antes && now - antes.at < CADA) return antes.de;
      const de = Object.fromEntries(Object.entries(antes?.de ?? {}).filter(([, x]) => now - x.at < 2 * DIA));
      const filas = await calendario(now), usado = (await lee(kCupo(now), now, true))?.n ?? 0, vueltas = Math.max(1, Math.ceil((DIA - (now % DIA)) / CADA));
      const n = Math.min(MAX_VEZ, Math.max(0, Math.round((CUPO - RESERVA - usado - vueltas) / vueltas)));
      const toca = filas.filter((f) => f.s === 'scheduled' && f.t - now >= DESDE && f.t - now <= HASTA && !de[f.id]).sort((a, b) => a.t - b.t).slice(0, n);
      await guarda(K.precios, { at: now, de }, 2 * 86_400, now); // antes de pedir: así otra instancia no compra los mismos
      for (const f of toca) {
        const x = await llama(`/matches/${f.k}/odds`, now).then(precioDe, (e) => { console.error('ligapro, precio:', e.message); return null; });
        de[f.id] = x ? { ...x, at: now } : { at: now }; // sin precio también se anota, para no volver a gastar
      }
      return (await guarda(K.precios, { at: now, de }, 2 * 86_400, now)).de;
    });
  }

  /** Todo lo que se sabe: la historia y encima el calendario. */
  async function todos(now) {
    const [filas, h] = await Promise.all([calendario(now), lee(K.historia, now)]), m = new Map((h?.r ?? []).map((x) => [x[0], deVuelta(x, h.j)]));
    for (const f of filas) m.set(f.id, f);
    return [...m.values()].sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
  }
  const jugados = (filas) => filas.filter(termino), de = (id) => (f) => f.h === id || f.a === id;
  function balances(filas) {
    const b = new Map(), pon = (id, g) => { const x = b.get(id) ?? b.set(id, [0, 0]).get(id); x[g ? 0 : 1]++; };
    for (const f of jugados(filas)) { pon(f.h, f.sh > f.sa); pon(f.a, f.sa > f.sh); }
    return (id) => { const x = b.get(id); return x && x[0] + x[1] >= 5 ? `${x[0]}-${x[1]}` : null; }; // con menos de cinco no dice nada
  }
  const vista = (f, id) => { const casa = f.h === id, [yo, el] = casa ? [f.sh, f.sa] : [f.sa, f.sh]; return { id: f.id, t: f.t, rival: { id: casa ? f.a : f.h, nombre: casa ? f.an : f.hn }, casa, sets: [yo, el], gano: yo > el }; };

  return {
    precios,
    hayLlave: () => Boolean(llave()),
    /** date: YYYYMMDD en día de Colombia; sin fecha, hoy. */
    async getGames(date, now = reloj()) {
      const dia = date ?? bogota(now), filas = await todos(now), b = balances(filas);
      return filas.filter((f) => bogota(f.t) === dia).map((f) => juegoDe(f, now, b));
    },
    async getEvent(id, now = reloj()) {
      const filas = await todos(now), f = filas.find((x) => x.id === String(id));
      if (!f) throw httpError(404, 'Partido no encontrado');
      return juegoDe(f, now, balances(filas));
    },
    /** Detalle del partido con la forma de getGame (lib/espn.mjs): los últimos cinco de cada uno y lo que ha pasado entre ellos. */
    async getGame(id, now = reloj()) {
      const filas = await todos(now), f = filas.find((x) => x.id === String(id));
      if (!f) throw httpError(404, 'Partido no encontrado');
      const antes = jugados(filas).filter((x) => x.t < f.t).reverse();
      const cinco = (yo) => antes.filter(de(yo)).slice(0, 5).map((x) => { const v = vista(x, yo); return { eventId: v.id, date: new Date(v.t).toISOString(), opp: { id: v.rival.id, abbr: v.rival.nombre, logo: null }, home: null, score: v.sets.join('-'), result: v.gano ? 'W' : 'L' }; });
      const none = { home: [], away: [] };
      return { ...juegoDe(f, now, balances(filas)), injuries: [], rosters: none, starters: null, teamStats: none, teamStatsSeason: null, records: none, ats: null,
        lastFive: { home: cinco(f.h), away: cinco(f.a) }, entreEllos: antes.filter((x) => de(f.h)(x) && de(f.a)(x)).slice(0, 10).map((x) => vista(x, f.h)), predictor: null, publicBetting: null };
    },
    async getSeasonResults(now = reloj()) {
      return jugados(await todos(now)).map((f) => ({ id: f.id, date: new Date(f.t).toISOString(), homeId: f.h, awayId: f.a, homeScore: f.sh, awayScore: f.sa, neutral: true }));
    },
    /** Los que han jugado, por cuánto ganan: [{ id, nombre, ganados, jugados, racha, sets }]; desde: el primer partido que tenemos. */
    async jugadores(now = reloj()) {
      const js = jugados(await todos(now)), m = new Map();
      for (const f of js) for (const [id, nombre] of [[f.h, f.hn], [f.a, f.an]]) { const x = m.get(id) ?? m.set(id, { id, nombre, ps: [] }).get(id); x.nombre = nombre; x.ps.push(vista(f, id)); }
      const lista = [...m.values()].map(({ id, nombre, ps }) => { const u = ps.at(-1).gano, i = ps.findLastIndex((p) => p.gano !== u); return { id, nombre, jugados: ps.length, ganados: ps.filter((p) => p.gano).length, racha: { gana: u, n: ps.length - 1 - i }, sets: [0, 1].map((k) => ps.reduce((s, p) => s + p.sets[k], 0)) }; });
      return { desde: js.length ? new Date(js[0].t).toISOString() : null, partidos: js.length, lista };
    },
    /** La ficha de uno: sus partidos (el más reciente primero) y el que sigue. null si no lo tenemos. */
    async jugador(id, now = reloj()) {
      const filas = (await todos(now)).filter(de(String(id))); if (!filas.length) return null;
      const ps = jugados(filas).reverse().map((f) => vista(f, String(id))), u = filas.at(-1), sigue = filas.filter((f) => f.s === 'scheduled' && f.t > now);
      return { id: String(id), nombre: u.h === String(id) ? u.hn : u.an, partidos: ps, sigue: sigue.slice(0, 5).map((f) => juegoDe(f, now)) };
    },
  };
}
export const ligapro = fuente();

// Tenis de ESPN (singles de la ATP y la WTA): normalizadores puros del scoreboard y rankings, envoltorios de fetch,
// últimos partidos de cada jugador, Elo por superficie y cadena de Markov punto → game → set → partido. Lo que llega de
// ESPN es dato no confiable: solo se copian campos conocidos, como texto o número.
import { readFileSync } from 'node:fs';
import { fetchJson, TTL, uniqueById } from './espn.mjs';
import { tableSurface } from './surfaces.mjs';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/tennis';
// Circuitos de ESPN: cuadro de singles, cuadros de dobles (el mixto cuenta para los dos) y snapshots de data/. Todo lo
// que recibe `tour` usa 'atp' por defecto: así era antes de la WTA.
export const TOURS = {
  atp: { singles: 'mens-singles', doubles: ['mens-doubles', 'mixed-doubles'], history: 'atp-history.json', elo: 'atp-elo.json' },
  wta: { singles: 'womens-singles', doubles: ['womens-doubles', 'mixed-doubles'], history: 'wta-history.json', elo: 'wta-elo.json' },
};
const base = (tour) => `${SITE}/${TOURS[tour] ? tour : 'atp'}`;
const DAY = 24 * 3_600_000;
const str = (v) => (v == null ? null : String(v));
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

// ---------- superficie ----------
// shortcut: ESPN no trae la superficie; se deduce del nombre del torneo. Cambiar si aparece una fuente.
const CLAY = /roland garros|french|monte|madrid|rome|italia|barcelona|hamburg|munich|geneva|lyon|estoril|buenos aires|rio|santiago|bastad|båstad|gstaad|kitzb|umag|houston|marrakech|bucharest/i;
const GRASS = /wimbledon|\bhalle\b|queen|hertogenbosch|stuttgart|mallorca|eastbourne|newport/i; // \b: «Challenger» lleva «halle» dentro
// La WTA va con su propia lista: comparte sedes con la ATP en otra superficie (Stuttgart es hierba en la ATP y arcilla en la WTA).
const CLAY_W = /roland garros|french|madrid|rome|italia|charleston|porsche|stuttgart|strasbourg|rabat|lalla meryem|morocco|colsanitas|bogot|palermo|lausanne|budapest|hungarian|iasi|parma|emilia|rouen|hamburg|bucharest|bastad|båstad|swedish|istanbul|gdynia|poland open|belgrade|serbia|saint-malo|makarska|la bisbal|catalonia|valencia|paris 125|clarins|oeiras|bari\b|contrex|ljubljana|montreux|quito|cali\b|oster|florian|buenos aires|tucum|colina|antalya|grado|san luis open|vic open|barranquilla|chieti|rende|caserta|foggia|kozerki|warsaw open clay/i;
const GRASS_W = /wimbledon|hertogenbosch|libema|birmingham|nottingham|berlin|bett1|bad homburg|eastbourne|queen|hsbc championships|mallorca|ilkley|surbiton|gaiba|veneto/i;
// Por las regex (lo de antes): queda para los torneos que la tabla de lib/surfaces.mjs no conoce.
export const surfaceByRegex = (name = '', tour = 'atp') => (tour === 'wta'
  ? (CLAY_W.test(name) ? 'clay' : GRASS_W.test(name) ? 'grass' : 'hard')
  : (CLAY.test(name) ? 'clay' : GRASS.test(name) ? 'grass' : 'hard'));
// Primero la tabla explícita (los nombres de patrocinador no dicen la sede); date: para las sedes que cambian con el mes.
export const SURFACE = (name = '', tour = 'atp', date = null) => tableSurface(name, tour, date) ?? surfaceByRegex(name, tour);
// Partidos leídos de data/*-history.json con la superficie de hoy (la guardada puede venir de antes de la tabla).
export const resurface = (ms, tour = 'atp') => ms.map((m) => (m.tournament ? { ...m, surface: SURFACE(m.tournament, tour, m.date) } : m));

// ---------- normalizadores ----------
const photoOf = (a) => str(typeof a.headshot === 'string' ? a.headshot : a.headshot?.href);
const player = (a = {}) => ({
  id: str(a.id),
  name: str(a.displayName),
  short: str(a.shortName ?? a.shortname),
  country: str(a.flag?.alt ?? a.flagAltText ?? a.citizenshipCountry),
  flag: str(typeof a.flag === 'string' ? a.flag : a.flag?.href),
  ...(photoOf(a) && { photo: photoOf(a) }), // solo el ranking la trae (y no de todos)
});

const RET = /\bret\b|w\/o|walkover/i;

// Marcador, ganador y retiro de un partido, de singles o de dobles (ca, cb: los dos lados ya ordenados).
function result(c, ca, cb, bestOf) {
  const state = str(c.status?.type?.state);
  const la = ca.linescores ?? [];
  const lb = cb.linescores ?? [];
  const sets = [];
  for (let i = 0; i < Math.min(la.length, lb.length); i++) {
    const s = [num(la[i].value), num(lb[i].value)];
    if (s.some((v) => v == null)) break;
    if (la[i].tiebreak != null && lb[i].tiebreak != null) s.push(num(la[i].tiebreak), num(lb[i].tiebreak));
    sets.push(s);
  }
  const winner = state === 'post' ? (ca.winner ? 'a' : cb.winner ? 'b' : null) : null;
  const retired =
    /RETIRED|WALKOVER/.test(c.status?.type?.name ?? '') ||
    (c.notes ?? []).some((n) => RET.test(n?.text ?? '')) ||
    unfinished(sets, winner, bestOf);
  return { state, winner, sets, retired };
}
const sides = (c) => [...(c.competitors ?? [])].sort((x, y) => (x.order ?? 0) - (y.order ?? 0));

// A 5 sets: el cuadro de hombres de un Grand Slam y, en Wimbledon, también la ronda final de su qualy. Las mujeres, siempre a 3.
const bestOfOf = (mens, slam, tournament, round) => (mens && slam && (!/qualif/i.test(round ?? '') || (/wimbledon/i.test(tournament ?? '') && /qualifying final/i.test(round))) ? 5 : 3);

function normMatch(ev, c, mens = true) {
  const [ca, cb] = sides(c);
  if (!ca?.id || !cb?.id || !ca.athlete || !cb.athlete) return null; // cuadro con rival por definir
  const slam = ev.major === true;
  const bestOf = bestOfOf(mens, slam, ev.name, c.round?.displayName);
  const { state, winner, sets, retired } = result(c, ca, cb, bestOf);
  return {
    id: str(c.id),
    date: str(c.date),
    tournament: str(ev.name),
    surface: SURFACE(ev.name, mens ? 'atp' : 'wta', c.date),
    round: str(c.round?.displayName),
    bestOf,
    slam,
    state,
    a: player({ ...ca.athlete, id: ca.id }), // en el scoreboard el id del jugador está en el competidor
    b: player({ ...cb.athlete, id: cb.id }),
    winner,
    sets,
    retired,
    // timeValid en falso (0,6 % de los partidos desde 2018): ESPN puso una hora cualquiera del día. wasSuspended no apareció nunca.
    ...(state === 'pre' && c.timeValid === false && { horaPorConfirmar: true }),
  };
}

// Un partido de dobles: cada lado es una pareja ({ ids, name, short }); el id del jugador sale del enlace a su ficha.
const idOf = (a) => /\/id\/(\d+)/.exec((a?.links ?? []).map((l) => l?.href ?? '').join(' '))?.[1] ?? null;
function normPair(ev, c, tour = 'atp') {
  const [ca, cb] = sides(c);
  const pair = (x) => {
    const as = x?.roster?.athletes ?? [];
    const ids = as.map(idOf).filter(Boolean);
    return as.length === 2 && ids.length === 2 ? { ids, name: as.map((a) => str(a.displayName)).join(' / '), short: as.map((a) => str(a.shortName ?? a.displayName)).join(' / ') } : null;
  };
  const [a, b] = [pair(ca), pair(cb)];
  if (!a || !b) return null;
  const { state, winner, sets, retired } = result(c, ca, cb, 3);
  // El dobles se define con supertiebreak: retiro solo si ESPN lo dice (dos sets ganados no hacen falta).
  const ret = /RETIRED|WALKOVER/.test(c.status?.type?.name ?? '') || (c.notes ?? []).some((n) => RET.test(n?.text ?? ''));
  return { id: str(c.id), date: str(c.date), tournament: str(ev.name), surface: SURFACE(ev.name, tour, c.date), round: str(c.round?.displayName), state, a, b, winner, sets, retired: retired && ret, doubles: true };
}

function board(body, slugs, norm) {
  const out = [];
  for (const ev of body?.events ?? [])
    for (const g of ev.groupings ?? [])
      if (slugs.includes(g.grouping?.slug))
        for (const c of g.competitions ?? []) {
          const m = norm(ev, c);
          if (m?.id) out.push(m);
        }
  return out;
}
const tourOf = (tour) => TOURS[tour] ?? TOURS.atp;
export const normScoreboard = (body, tour = 'atp') => board(body, [tourOf(tour).singles], (ev, c) => normMatch(ev, c, tourOf(tour) === TOURS.atp));
export const normDoubles = (body, tour = 'atp') => board(body, tourOf(tour).doubles, (ev, c) => normPair(ev, c, tourOf(tour) === TOURS.wta ? 'wta' : 'atp'));

export function normRankings(body) {
  return (body?.rankings?.[0]?.ranks ?? [])
    .map((r) => ({ rank: num(r.current), prev: num(r.previous), points: num(r.points), player: player(r.athlete) }))
    .filter((r) => r.rank != null && r.player.id)
    .sort((x, y) => x.rank - y.rank)
    .slice(0, 150); // ESPN publica hasta el 150
}

// ---------- fetch ----------
const ym = (d) => d.toISOString().slice(0, 7).replace('-', '');
const months = new Map(); // circuito|yyyymm -> { at, ttl, promise } con la versión normalizada (un mes crudo pesa ~4 MB)

// Un mes del circuito, normalizado: { singles, doubles }.
function monthOf(yyyymm, tour = 'atp') {
  const y = Number(yyyymm.slice(0, 4));
  const m = Number(yyyymm.slice(4, 6));
  const ttl = yyyymm === ym(new Date()) ? TTL.board : DAY;
  const key = `${tour}|${yyyymm}`;
  const hit = months.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.promise;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const promise = fetchJson(`${base(tour)}/scoreboard?dates=${yyyymm}01-${yyyymm}${last}`, 0).then((body) => ({ singles: normScoreboard(body, tour), doubles: normDoubles(body, tour) }));
  months.set(key, { at: Date.now(), ttl, promise });
  promise.catch(() => months.delete(key));
  return promise;
}
export const getMonth = (yyyymm, tour = 'atp') => monthOf(yyyymm, tour).then((x) => x.singles);
export const getMonthDoubles = (yyyymm, tour = 'atp') => monthOf(yyyymm, tour).then((x) => x.doubles);

// Snapshot de meses pasados (scripts/tennis-snapshot.mjs): { matches, doubles }; si falta, solo se usan los meses en vivo.
const snapshots = new Map();
const loadSnapshot = (tour = 'atp') => {
  if (snapshots.has(tour)) return snapshots.get(tour);
  let snap = { matches: [], doubles: [] };
  try {
    const j = JSON.parse(readFileSync(new URL(`../data/${tourOf(tour).history}`, import.meta.url), 'utf8'));
    // El formato y el retiro se recalculan al leer: el snapshot guarda los de cuando se bajó.
    const fix = (m, bestOf) => ({ ...m, bestOf, retired: m.retired || unfinished(m.sets, m.winner, bestOf) });
    // La superficie también: la guardada puede venir de antes de la tabla de lib/surfaces.mjs.
    const surf = (m) => (m.tournament ? { ...m, surface: SURFACE(m.tournament, tourOf(tour) === TOURS.wta ? 'wta' : 'atp', m.date) } : m);
    snap = { matches: (j.matches ?? []).map((m) => surf(fix(m, bestOfOf(tourOf(tour) === TOURS.atp, m.slam, m.tournament, m.round)))), doubles: (j.doubles ?? []).map(surf) };
  } catch { /* sin snapshot */ }
  snapshots.set(tour, snap);
  return snap;
};

export { uniqueById }; // scripts/tennis-snapshot.mjs lo importa de aquí
export const finished = (ms) => ms.filter((m) => m.state === 'post' && m.winner).sort((x, y) => Date.parse(x.date) - Date.parse(y.date));

// Meses que se piden en vivo: desde el del último partido del snapshot (a lo sumo el anterior al actual) hasta hoy; si el
// snapshot envejece, los meses del medio no se pierden.
function liveMonths(snap, n, now) {
  const prev = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n + 1, 1);
  const start = new Date(Math.max(from, Math.min(prev, Date.parse(snap.at(-1)?.date) || prev)));
  const yms = [];
  for (let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)); d <= now; d.setUTCMonth(d.getUTCMonth() + 1)) yms.push(ym(d));
  return { yms, from };
}

// Un mes que ESPN no entrega no tumba el circuito: se sigue con lo guardado y se avisa en el log. Solo falla si no hay nada
// guardado (sin historia el Elo diría 50 % para todos). Antes un 500 en un mes dejaba a la ATP y la WTA sin pronósticos.
const enVivo = async (yms, get, tour, hay) => (await Promise.all(yms.map((k) => get(k, tour).catch((err) => {
  if (!hay) throw err;
  console.error(`tenis: ${tour} ${k} no cargó (${err.message}); se sigue con lo guardado`);
  return [];
})))).flat();
export async function getHistory(n = 24, now = new Date(), tour = 'atp') {
  const snap = loadSnapshot(tour).matches;
  const { yms, from } = liveMonths(snap, n, now);
  const live = await enVivo(yms, getMonth, tour, snap.length);
  return finished(uniqueById([...snap, ...live])).filter((m) => Date.parse(m.date) >= from);
}

// Dobles terminados (para completar los últimos partidos de un jugador): los del snapshot y los de los meses en vivo.
export async function getDoubles(now = new Date(), tour = 'atp') {
  const snap = loadSnapshot(tour);
  const live = await enVivo(liveMonths(snap.matches, 24, now).yms, getMonthDoubles, tour, snap.doubles.length);
  return finished(uniqueById([...snap.doubles, ...live]));
}
// Lo que hay sin red (el snapshot): si ESPN falla, los últimos partidos salen de aquí.
export const offlineForm = (tour = 'atp') => ({ singles: finished(loadSnapshot(tour).matches), doubles: finished(loadSnapshot(tour).doubles) });

// Historia larga para el Elo (scripts/tennis-elo-snapshot.mjs): filas compactas → partidos con lo que usa eloStep. Con
// `torneos` ([nombre, Grand Slam 0|1]) la superficie y el formato se recalculan al leer, como en loadSnapshot; las filas de
// un archivo viejo, sin torneo, traen la superficie que se adivinó el día que se bajaron.
const SURF = { h: 'hard', c: 'clay', g: 'grass' };
const eloRows = new Map();
export function eloSnapshot(tour = 'atp') {
  if (eloRows.has(tour)) return eloRows.get(tour);
  let rows = [];
  try {
    const j = JSON.parse(readFileSync(new URL(`../data/${tourOf(tour).elo}`, import.meta.url), 'utf8')), mens = tourOf(tour) === TOURS.atp;
    const donde = new Map(); // torneo|año-mes → superficie: la tabla se consulta una vez por torneo y mes, no una por fila
    const surf = (name, date) => { const k = `${name}|${date.slice(0, 7)}`; return donde.get(k) ?? donde.set(k, SURFACE(name, mens ? 'atp' : 'wta', date)).get(k); };
    // El retiro se recalcula al leer (el guardado puede venir de antes de contar solo los sets terminados). En la ATP, con
    // más de 3 sets fue a 5 (en la WTA, un cuarto set es basura del marcador: 7-6 7-6 0-0).
    rows = j.rows.map(([id, date, sf, a, b, winner, sets, ret, t, q]) => {
      const ss = sets ? sets.split(' ').map((x) => x.split('-').map(Number)) : [], [tournament, slam] = j.torneos?.[t] ?? [];
      const bestOf = Math.max(tournament ? bestOfOf(mens, slam === 1, tournament, q ? 'Qualifying' : '') : 3, mens && ss.length > 3 ? 5 : 3);
      return { id, date, surface: tournament ? surf(tournament, date) : SURF[sf], state: 'post', winner, retired: ret === 1 || unfinished(ss, winner, bestOf), a: { id: a }, b: { id: b }, sets: ss,
        ...(tournament && { tournament, slam: slam === 1, bestOf, qualy: q === 1 }) };
    });
  } catch { /* sin historia larga */ }
  eloRows.set(tour, rows);
  return rows;
}

// Partidos para el Elo: la historia larga más getHistory (completo y en vivo), que gana en los ids repetidos.
export async function getEloHistory(tour = 'atp') {
  return finished(uniqueById([...eloSnapshot(tour), ...(await getHistory(24, new Date(), tour))]));
}

export async function getRankings(tour = 'atp') {
  return normRankings(await fetchJson(`${base(tour)}/rankings`, TTL.sched));
}

const bogota = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

// date = 'YYYY-MM-DD' en hora de Colombia. ESPN devuelve el torneo completo: se filtra al día pedido.
export async function getToday(date = bogota(Date.now()), tour = 'atp') {
  const body = await fetchJson(`${base(tour)}/scoreboard?dates=${date.replaceAll('-', '')}`, TTL.board);
  return normScoreboard(body, tour).filter((m) => m.date && bogota(m.date) === date);
}

export async function getPlayer(id, tour = 'atp') {
  const [history, rankings] = await Promise.all([getHistory(24, new Date(), tour), getRankings(tour)]);
  const matches = history.filter((m) => m.a.id === id || m.b.id === id).reverse();
  const r = rankings.find((x) => x.player.id === id);
  const p = r?.player ?? (matches[0] ? (matches[0].a.id === id ? matches[0].a : matches[0].b) : null);
  return { player: p, rank: r?.rank ?? null, matches };
}

// ---------- últimos partidos de un jugador ----------
// Fila de «últimos 5» (contrato de /api/games): el partido visto desde el lado i (0 = a, 1 = b), con el marcador propio primero.
export function formRow(m, i) {
  const opp = i ? m.a : m.b;
  // ESPN da el súper tiebreak de dobles como un set 1-0 con el desempate aparte: se muestra [10-8].
  const score = m.sets.map((s) => (s.length > 2 && Math.max(s[0], s[1]) <= 1 ? `[${s[2 + i]}-${s[3 - i]}]` : `${s[i]}-${s[1 - i]}${s.length > 2 ? `(${Math.min(s[2], s[3])})` : ''}`)).join(' ');
  return { won: m.winner === 'ab'[i], opp: opp.name ?? opp.short ?? 'Rival sin nombre', score: `${score || 'W/O'}${m.retired && score ? ' (ret.)' : ''}`, date: m.date,
    tour: m.tournament ?? null, surface: m.surface ?? null, doubles: m.doubles === true };
}
// Nombre comparable entre fuentes: sin tildes ni mayúsculas y solo letras (ø, ł, đ y ß no se descomponen con NFD).
const PLAIN = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', þ: 'th' };
export const normName = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øłđðßæœıþ]/g, (c) => PLAIN[c]).replace(/[^a-z]+/g, ' ').trim();
// Claves de un nombre entre proveedores: sin orden (ESPN «Zhang Zhizhen», LiveScore «Zhizhen Zhang») y con el guion como
// espacio o pegado («Auger-Aliassime» = «Auger Aliassime», «Soon-Woo» = «SoonWoo»). Dos nombres son el mismo jugador si
// comparten una clave.
export const nameKeys = (s) => [...new Set([s, String(s ?? '').replace(/-/g, '')].map((x) => normName(x).split(' ').sort().join(' ')))];
// Nombre → id de una lista de jugadores: undefined si no está, null si dos ids lo usan (no se une a ninguno).
export function idsByName(players) {
  const ix = new Map();
  for (const p of players) if (p?.name) for (const k of nameKeys(p.name)) ix.set(k, ix.has(k) && ix.get(k) !== p.id ? null : p.id);
  return (name) => {
    const hit = new Set(nameKeys(name).filter((k) => ix.has(k)).map((k) => ix.get(k)));
    return hit.size > 1 ? null : hit.values().next().value;
  };
}
const dayOf = (iso) => Math.floor(Date.parse(iso) / DAY);

// Índice de una fuente { singles, doubles } (partidos terminados): clave → [[partido, lado]], del más reciente al más viejo.
// keysOf(lado, partido) da las claves del lado: el id del jugador (o los dos de la pareja) y, con byName, su nombre.
const indexes = new WeakMap();
function indexOf(list) {
  if (indexes.has(list)) return indexes.get(list);
  const ix = { id: new Map(), name: new Map() };
  const add = (map, k, row) => { if (k) (map.get(k) ?? map.set(k, []).get(k)).push(row); };
  for (const m of [...list].sort((x, y) => Date.parse(y.date) - Date.parse(x.date))) {
    [m.a, m.b].forEach((s, i) => {
      const row = [m, i];
      for (const id of s.ids ?? [s.id]) add(ix.id, id, row);
      for (const n of s.names ?? (s.ids ? String(s.name ?? '').split(' / ') : [s.name])) for (const k of nameKeys(n)) add(ix.name, k, row);
    });
  }
  indexes.set(list, ix);
  return ix;
}

// Últimos n partidos de un jugador antes de `before` (ms), del más reciente al más viejo: los singles de todas las
// fuentes; si no alcanzan, se completa con dobles. sources: [{ singles, doubles, by }] en orden de preferencia; by = 'id'
// (la fuente del partido) o 'name' (otro proveedor: se busca por nombre y se salta lo repetido, mismo día y mismo rival).
export function lastMatches(p, sources, { before = Infinity, n = 5 } = {}) {
  const out = [];
  const newest = (x, y) => Date.parse(y.date) - Date.parse(x.date);
  const last = (n) => normName(n).split(' ').at(-1);
  const sameOpp = (x, y) => last(x) === last(y) || nameKeys(x).some((k) => nameKeys(y).includes(k));
  const same = (o, r) => Math.abs(dayOf(o.date) - dayOf(r.date)) <= 1 && o.doubles === r.doubles && sameOpp(o.opp, r.opp);
  for (const kind of ['singles', 'doubles']) {
    if (out.length >= n) break;
    const found = [];
    for (const src of sources) {
      const by = src.by === 'name' ? 'name' : 'id';
      let k = 0;
      const ix = indexOf(src[kind] ?? [])[by];
      // Por nombre, las filas de todas sus claves (una sola vez cada una), del más reciente al más viejo.
      const rows = by === 'name' ? [...new Set(nameKeys(p.name).flatMap((k) => ix.get(k) ?? []))].sort(([x], [y]) => Date.parse(y.date) - Date.parse(x.date)) : ix.get(p.id) ?? [];
      for (const [m, i] of rows) {
        if (k >= n) break; // con n de cada fuente alcanza para los n más recientes
        if (!(Date.parse(m.date) < before)) continue;
        const r = formRow(m, i);
        if (!found.some((o) => same(o, r))) found.push(r), k++;
      }
    }
    out.push(...found.sort(newest).slice(0, n - out.length));
  }
  return out.sort(newest);
}

// Fuente de los últimos partidos del circuito: singles de 24 meses y dobles recientes; offline, solo el snapshot (si ESPN
// falla). Devuelve el mismo objeto mientras no cambien los partidos: lastMatches lo indexa una sola vez.
const forms = new Map(); // circuito -> { key, form }
export async function getForm(tour = 'atp', { now = new Date(), offline = false } = {}) {
  const f = offline ? offlineForm(tour) : { singles: await getHistory(24, now, tour), doubles: await getDoubles(now, tour) };
  const key = `${offline}:${f.singles.length}:${f.singles.at(-1)?.id}:${f.doubles.length}:${f.doubles.at(-1)?.id}`;
  if (forms.get(tour)?.key !== key) forms.set(tour, { key, form: f });
  return forms.get(tour).form;
}

// ---------- Elo por superficie ----------
// Ajustado en 2025 y medido en 2026 con la historia desde 2018 (scripts/backtest.mjs atp): Brier de 2026 0.2273 (24 meses,
// K = 250/(n+5)^0.4, mitad superficie) → 0.2202. Lo que más suma es la historia larga; después, que un jugador que aparece
// cuando la historia ya lleva BURN días arranque NEW puntos abajo (suele venir de la qualy) y el margen en games.
const START = 1500;
const NEW = 100;
const BURN = 180 * DAY;
const SURF_W = 0.4; // peso del Elo de la superficie frente al general
const MOV = 0.25; // K × (1 + MOV·(proporción de games del ganador − 0.55)/0.15), con piso 0.3
const K = (n) => 200 / (n + 5) ** 0.45;
// Dos variantes medidas con scripts/tennis-lab.mjs (`inactivo` y `margen`), las dos apagadas. Inactivo no pasó la regla
// de entrada en desarrollo; margen (0.001) la pasó en desarrollo pero en el sellado subió el log-loss de la ATP. Se
// prenden por partido con el tercer argumento de eloStep o aquí.
// Inactividad: quien vuelve tras IDLE_DAYS sin jugar actualiza con K × IDLE_K sus IDLE_N partidos siguientes (1 = apagado).
// Margen: el multiplicador por games se corrige con 2.2/(MOV_ELO·Δ + 2.2), Δ = Elo del ganador − Elo del perdedor antes del
// partido (el favorito gana por más y, sin esto, cobra dos veces); 0 = apagado, 0.001 = la corrección clásica.
const IDLE_DAYS = 60, IDLE_K = 1, IDLE_N = 1, MOV_ELO = 0;
// Lo propio de cada circuito (el resto usa los valores de arriba). sets: el resultado del que gana baja medio punto por la
// parte de sets que perdió (un 2-1 vale 0.83). mov: el peso de los games (sin él, MOV). newDrop: cuánto más abajo arranca
// quien debuta.
// act: lo que se suma al logit por venir jugando, [por ln(1 + días sin jugar, tope 200), por partido en los últimos 30 días].
// edad: lo que se suma por cada año que un jugador le lleva al otro (el joven sube más rápido de lo que ve el puntaje).
// sets, act y newDrop se escogieron con 2025 y 2026 y se probaron congelados en 2022–2024, que nadie había mirado
// (scripts/tenis-examen.json y scripts/tennis-examen.mjs). La edad se ajustó con 2022 y se probó en 2023–2024 (ATP −0.0022,
// z −3.5; WTA −0.0017, z −4.7) y en 2025–2026 (−0.0032, z −4.1; −0.0014, z −4.8). Todo junto, log-loss del ganador en 2022–2024
// con la pendiente móvil: ATP 0.6223 → 0.6149 (z −5.5, n 12.349), WTA 0.6191 → 0.6072 (z −9.3, n 15.177) y WTA 125, con los que
// ESPN trae esos años, 0.6471 → 0.6281 (z −6.5, n 3.270). Primer set, hándicap y total de games también bajan. En la ATP, act
// solo no pasaba Holm con esos tres años (z −2.9); con 2020 y 2021, que tampoco se habían mirado, sí (z −3.6, los cinco años).
// Ojo: esos dos años se agregaron después de ver que no pasaba. Solos dan lo mismo (−0.0035, z −2.1, n 3.945) y dentro del modelo
// final los cinco dan −0.0026 (z −2.8); por eso se queda, y vuelve a examen con los partidos de enero a marzo de 2027.
// El Challenger sigue igual: no hay años viejos para probarlo y su examen es enero a marzo de 2027.
// Probado y descartado (ajuste 2022, prueba 2023–2024; ATP / WTA, z): contar retiros −0.8/−1.9, más peso a los games encima de
// lo demás −1.0/−2.1, cabeza de serie −0.2/+2.5, en casa +0.4/−1.3, experiencia +1.2/+1.3, últimos partidos en la superficie
// +1.8/−1.9, cinco sets 0.0, K de Grand Slam −1.6/−0.7, debut en la clasificación −2.6/−0.3, acercar al promedio al que para
// (empeora en el ajuste), Glicko +0.9/+0.3, logística semanal +1.9/+0.8, curva en el tiempo +1.1/+1.0, árboles −1.4/+0.8, y la
// edad en el WTA 125 (+0.4) y en el Challenger (−1.8, 2026).
export const ELO = {
  atp: { sets: 0.5, act: [-0.11, 0.04], edad: -0.0217 },
  wta: { sets: 0.5, act: [-0.13, 0.032], edad: -0.0126, newDrop: 250 },
  challenger: { newDrop: 200 },
  wta125: { sets: 0.5, act: [-0.13, 0.032], newDrop: 250 },
};
// Cuándo nació cada tenista (scripts/tennis-edades.mjs, de la ficha pública de ESPN): id → ms. Sin el archivo, nadie tiene edad.
const nacen = new Map();
export function nacidos(tour = 'atp') {
  if (nacen.has(tour)) return nacen.get(tour);
  let out = new Map();
  try {
    const j = JSON.parse(readFileSync(new URL('../data/tenis-edades.json', import.meta.url), 'utf8'));
    out = new Map(Object.entries(j[tour] ?? {}).filter(([, d]) => d).map(([id, d]) => [id, Date.parse(d)]));
  } catch { /* sin edades: el término vale 0 */ }
  nacen.set(tour, out);
  return out;
}
/** Elo vacío de una liga, con sus valores (par), las fechas de nacimiento si las usa (nac) y los extra del llamador (seed). */
export function nuevoElo(liga, extra = {}) {
  const { newDrop, ...par } = ELO[liga] ?? {};
  return Object.assign(new Map(), { par }, newDrop != null && { newDrop }, par.edad && { nac: nacidos(liga.startsWith('wta') ? 'wta' : 'atp') }, extra);
}
const ANO = 365.25 * DAY;
const ACT_TOPE = 200, ACT_MES = 30, ACT_HOY = 0.3; // días; ACT_HOY: el partido de hoy mismo no cuenta como «venir jugando»
/** [ln(1 + días sin jugar), partidos del último mes] de un rating a la hora t (ms). Los retiros no cuentan, como en el Elo. */
export const actividad = (r, t) => [Math.log(1 + Math.min(ACT_TOPE, r.u == null ? ACT_TOPE : Math.max(0, (t - r.u) / DAY))),
  (r.rec ?? []).filter((x) => t - x < ACT_MES * DAY && t - x > ACT_HOY * DAY).length];
const movFix = (c, d) => (c ? Math.min(2, Math.max(0.5, 2.2 / Math.max(0.1, c * d + 2.2))) : 1);
const pElo = (ra, rb) => 1 / (1 + 10 ** ((rb - ra) / 400));
const fresh = (start = START) => ({ all: start, hard: start, clay: start, grass: start, n: 0, ns: { hard: 0, clay: 0, grass: 0 } });
// Arranque de un jugador nuevo: el de todos al principio de la historia; pasado BURN, NEW abajo (o elo.newDrop, el del
// circuito: lib/challenger.mjs). elo.t0 y elo.last los lleva eloStep (primer y último partido visto).
// elo.seed (Map id → rating de arranque, opcional): quien esté ahí arranca con ese valor (lib/challenger.mjs: rankSeed).
const startOf = (elo, t, id) => elo.seed?.get(id) ?? (elo.t0 != null && t - elo.t0 > BURN ? START - (elo.newDrop ?? NEW) : START);

// Actualiza elo (Map id → rating) con un partido terminado; los retiros no cuentan para el rating.
export function eloStep(elo, m, { idleDays = IDLE_DAYS, idleK = IDLE_K, idleN = IDLE_N, movElo = MOV_ELO } = {}) {
  const t = Date.parse(m.date);
  elo.t0 ??= t;
  elo.last = Math.max(elo.last ?? t, t);
  if (m.retired || !m.winner) return;
  const get = (id) => elo.get(id) ?? elo.set(id, fresh(startOf(elo, t, id))).get(id);
  const [w, l] = m.winner === 'a' ? [get(m.a.id), get(m.b.id)] : [get(m.b.id), get(m.a.id)];
  const won = (x) => (m.winner === 'a' ? x[0] : x[1]);
  const sets = m.sets ?? [];
  const gw = sets.reduce((s, x) => s + won(x), 0), gl = sets.reduce((s, x) => s + x[0] + x[1] - won(x), 0);
  const { sets: pesoSets = 0, mov = MOV } = elo.par ?? {};
  const mult = gw + gl ? Math.max(0.3, 1 + (mov * (gw / (gw + gl) - 0.55)) / 0.15) : 1;
  const y = pesoSets && sets.length ? 1 - pesoSets * (sets.filter((x) => 2 * won(x) <= x[0] + x[1]).length / sets.length) : 1; // el resultado del que ganó
  // Solo con la inactividad prendida: los ratings no cargan campos de más (r.t, r.idle) con el modelo publicado.
  const rust = (r) => {
    if (idleK === 1) return 1;
    if (r.t != null && t - r.t >= idleDays * DAY) r.idle = idleN;
    r.t = t;
    return r.idle > 0 ? (r.idle--, idleK) : 1;
  };
  const kw = rust(w), kl = rust(l);
  const e = pElo(w.all, l.all);
  const ma = mult * movFix(movElo, w.all - l.all);
  [w.all, l.all] = [w.all + kw * ma * K(w.n) * (y - e), l.all - kl * ma * K(l.n) * (y - e)];
  if (elo.par) for (const r of [w, l]) r.u = t, r.rec = [...(r.rec ?? []).filter((x) => t - x < (ACT_MES + 10) * DAY), t]; // para actividad()
  w.n++, l.n++;
  const s = m.surface;
  if (!(s in w.ns)) return; // sin superficie conocida (copas por países): solo el rating general
  const es = pElo(w[s], l[s]);
  const ms = mult * movFix(movElo, w[s] - l[s]);
  [w[s], l[s]] = [w[s] + kw * ms * K(w.ns[s]) * (y - es), l[s] - kl * ms * K(l.ns[s]) * (y - es)];
  w.ns[s]++, l.ns[s]++;
}

export function eloFrom(matches, { asOf = Infinity, elo = new Map() } = {}) {
  for (const m of [...matches].sort((x, y) => Date.parse(x.date) - Date.parse(y.date))) if (Date.parse(m.date) < asOf) eloStep(elo, m);
  return elo;
}

export const ratingOf = (elo, id) => elo.get(id) ?? fresh(startOf(elo, elo.last ?? 0, id));
const blend = (r, surface) => (1 - SURF_W) * r.all + SURF_W * (r[surface] ?? r.all);
/** P(gana a). t: la hora del partido (ms); con ella cuentan, en los circuitos que los usan, quién viene jugando (`act`) y la
 *  edad de los dos (`edad`; si falta la de alguno, nada). conEdad false: sin la edad, para decir cuánto pone (porque). */
export function matchProb(elo, aId, bId, surface = 'hard', t = null, { conEdad = true } = {}) {
  const A = ratingOf(elo, aId), B = ratingOf(elo, bId), p = pElo(blend(A, surface), blend(B, surface)), { act, edad } = elo.par ?? {};
  if (!Number.isFinite(t)) return p;
  let z = 0;
  if (act) { const [da, na] = actividad(A, t), [db, nb] = actividad(B, t); z += act[0] * (da - db) + act[1] * (na - nb); }
  if (edad && conEdad) { const a = elo.nac?.get(aId), b = elo.nac?.get(bId); if (a != null && b != null) z += edad * ((b - a) / ANO); }
  return z ? 1 / (1 + ((1 - p) / p) * Math.exp(-z)) : p;
}

// ---------- Markov ----------
// P(gana el game quien saca), con deuce cerrado.
export const holdP = (p) => {
  const q = 1 - p;
  return p ** 4 * (1 + 4 * q + 10 * q * q) + (20 * p ** 3 * q ** 3 * p * p) / (1 - 2 * p * q);
};

// P(A gana el tiebreak a `to` puntos) con A sacando el primer punto; luego saques de a dos (B, B, A, A, …).
export function tiebreakP(sa, sb, to) {
  // g[i * to + j]: probabilidad de ir i-j; k = i + j puntos jugados
  const g = new Float64Array(to * to); g[0] = 1; let win = 0;
  for (let k = 0; k <= 2 * (to - 1); k++) {
    const pa = ((k + 1) >> 1) % 2 === 0 ? sa : 1 - sb;
    for (let i = Math.max(0, k - to + 1); i <= Math.min(k, to - 1); i++) {
      const j = k - i, pr = g[i * to + j];
      // empate: cada par de puntos tiene un saque de cada uno
      if (i === to - 1 && j === to - 1) { const x = sa * (1 - sb); win += (pr * x) / (x + (1 - sa) * sb); continue; }
      if (i + 1 === to) win += pr * pa; else g[(i + 1) * to + j] += pr * pa;
      if (j + 1 < to) g[i * to + j + 1] += pr * (1 - pa);
    }
  }
  return win;
}

// Marcadores finales de un set: [[ga, gb, p, aSacaElSiguiente]]. `aFirst`: A saca el primer game.
export function setDist(sa, sb, aFirst, tbTo) {
  const ha = holdP(sa), hb = holdP(sb), tbA = aFirst ? tiebreakP(sa, sb, tbTo) : 1 - tiebreakP(sb, sa, tbTo);
  // g[i * 7 + j]: probabilidad de ir i-j en games; n = i + j
  const out = [], g = new Float64Array(49); g[0] = 1;
  const pon = (x, y, q) => { const hi = Math.max(x, y); if ((hi === 6 && Math.abs(x - y) >= 2) || hi === 7) out.push([x, y, q, aFirst === ((x + y) % 2 === 0)]); else g[x * 7 + y] += q; };
  for (let n = 0; n <= 12; n++) for (let i = Math.max(0, n - 6); i <= Math.min(n, 6); i++) {
    const j = n - i, pr = g[i * 7 + j]; if (!pr) continue;
    // el tiebreak cuenta como game 13: el siguiente set lo empieza el otro
    if (n === 12) { out.push([7, 6, pr * tbA, !aFirst], [6, 7, pr * (1 - tbA), !aFirst]); continue; }
    const pa = aFirst === (n % 2 === 0) ? ha : 1 - hb;
    pon(i + 1, j, pr * pa); pon(i, j + 1, pr * (1 - pa));
  }
  return out;
}

// Total de games de un set (tiebreak a 7): P[k], k = 0..13, promediando quién saca primero.
export function setGames(sa, sb) {
  const out = Array(14).fill(0);
  for (const aFirst of [true, false]) for (const [x, y, p] of setDist(sa, sb, aFirst, 7)) out[x + y] += p / 2;
  return out;
}

// Los estados (sets de A, sets de B, quién saca, games, margen) van en arreglos fijos y no en un Map con llaves de texto: es
// unas 20 veces más rápido y matchDistFrom llama esto 60 veces por partido. Se reutilizan: nada aquí es asíncrono.
//   CELDAS[((a·need + b)·2 + saca)·53·49 + games·49 + margen + 24]   ·   JG games   ·   MG margen + 33   ·   ST sets a·4 + b
const plano = (d) => { const o = new Float64Array(d.length * 4); d.forEach(([x, y, p, nf], i) => { o[i * 4] = x; o[i * 4 + 1] = y; o[i * 4 + 2] = p; o[i * 4 + 3] = nf ? 1 : 0; }); return o; };
const CELDAS = new Float64Array(3 * 3 * 2 * 53 * 49), JG = new Float64Array(66), MG = new Float64Array(67), ST = new Float64Array(16);
// sa, sb: P(ganar el punto con el propio saque). Promedia sobre quién saca primero.
// slam: el set decisivo se define con tiebreak a 10 en 6-6 (regla de Grand Slam desde 2022).
export function matchDist(sa, sb, bestOf = 3, { slam = bestOf === 5 } = {}) {
  const need = Math.ceil(bestOf / 2), SM = 49, T = 53 * SM, st = CELDAS;
  const s7 = [plano(setDist(sa, sb, false, 7)), plano(setDist(sa, sb, true, 7))], s10 = slam ? [plano(setDist(sa, sb, false, 10)), plano(setDist(sa, sb, true, 10))] : s7;
  st.fill(0); JG.fill(0); MG.fill(0); ST.fill(0);
  let pA = 0, firstSet = 0;
  for (let f = 0; f < 2; f++) { const o = s7[f]; for (let i = 0; i < o.length; i += 4) if (o[i] > o[i + 1]) firstSet += 0.5 * o[i + 2]; st[f * T + 24] = 0.5; }
  for (let t = 0; t <= 2 * (need - 1); t++) for (let a = Math.max(0, t - need + 1); a <= Math.min(t, need - 1); a++) for (let f = 0; f < 2; f++) {
    const b = t - a, base = ((a * need + b) * 2 + f) * T, o = a === need - 1 && b === need - 1 ? s10[f] : s7[f], gMax = 13 * t, mMax = 6 * t;
    for (let g = 6 * t; g <= gMax; g++) for (let m = 24 - mMax; m <= 24 + mMax; m++) {
      const pr = st[base + g * SM + m]; if (pr === 0) continue;
      for (let i = 0; i < o.length; i += 4) {
        const x = o[i], y = o[i + 1], q = pr * o[i + 2], w = x > y ? 1 : 0, na = a + w, nb = b + 1 - w, G = g + x + y, D = m + x - y;
        if (na === need || nb === need) { if (na === need) pA += q; ST[na * 4 + nb] += q; JG[G] += q; MG[D + 9] += q; }
        else st[((na * need + nb) * 2 + o[i + 3]) * T + G * SM + D] += q;
      }
    }
  }
  const res = { pA, firstSet, sets: {}, games: [], margin: {} };
  for (let a = need; a >= 0; a--) for (let b = 0; b <= need; b++) if ((a === need) !== (b === need) && a + b >= need) res.sets[`${a}-${b}`] = ST[a * 4 + b];
  let n = 65; while (n > 0 && !JG[n]) n--;
  res.games = Array.from(JG.subarray(0, n + 1));
  for (let k = 0; k < 67; k++) if (MG[k]) res.margin[k - 33] = MG[k];
  // tb: que haya al menos un 7-6 (el desempate largo del último set de un Grand Slam también cuenta) = 1 − ninguno. Cada set sin
  // desempate se resume en quién lo gana y quién saca el siguiente, como en winProb.
  const sinTb = (o) => { const r = [0, 0, 0, 0]; for (let i = 0; i < o.length; i += 4) if (o[i] + o[i + 1] !== 13) r[(o[i] > o[i + 1] ? 2 : 0) + o[i + 3]] += o[i + 2]; return r; };
  const r7 = s7.map(sinTb), r10 = slam ? s10.map(sinTb) : r7;
  const sin = (a, b, f) => { if (a === need || b === need) return 1; const r = (a === need - 1 && b === need - 1 ? r10 : r7)[f]; return r[0] * sin(a, b + 1, 0) + r[1] * sin(a, b + 1, 1) + r[2] * sin(a + 1, b, 0) + r[3] * sin(a + 1, b, 1); };
  res.tb = 1 - 0.5 * (sin(0, 0, 1) + sin(0, 0, 0));
  return res;
}

// Solo P(gana A), igual a matchDist(...).pA sin contar games: cada set se resume en (gana A, A saca el siguiente).
export function winProb(sa, sb, bestOf = 3, { slam = bestOf === 5 } = {}) {
  const need = Math.ceil(bestOf / 2);
  const resume = (f, to) => { const r = [0, 0, 0, 0]; for (const [x, y, p, nf] of setDist(sa, sb, f, to)) r[(x > y ? 2 : 0) + (nf ? 1 : 0)] += p; return r; };
  const s7 = [resume(false, 7), resume(true, 7)], s10 = slam ? [resume(false, 10), resume(true, 10)] : s7;
  const go = (a, b, f) => {
    if (a === need) return 1; if (b === need) return 0;
    const r = (a === need - 1 && b === need - 1 ? s10 : s7)[f];
    return r[0] * go(a, b + 1, 0) + r[1] * go(a, b + 1, 1) + r[2] * go(a + 1, b, 0) + r[3] * go(a + 1, b, 1);
  };
  return 0.5 * (go(0, 0, 1) + go(0, 0, 0));
}

// Saques sa = c + d, sb = c − d que reproducen la probabilidad de partido p (bisección; pA crece con d).
// c: P(punto con saque) media del partido (0.64 por defecto; el total de games la mueve por superficie y jugadores).
export function serveFromMatchProb(p, bestOf = 3, opts, c = 0.64) {
  let lo = -0.3, hi = 0.3;
  for (let i = 0; i < 20; i++) { // 0.6 / 2^20 ≈ 6e-7 en d: sobra para 4 decimales de pA
    const d = (lo + hi) / 2;
    if (winProb(c + d, c - d, bestOf, opts) < p) lo = d;
    else hi = d;
  }
  const d = (lo + hi) / 2;
  return { sa: c + d, sb: c - d };
}

// ---------- forma del día ----------
// Los sets de un partido no son independientes: quien llega mejor ese día lo está en todos. Con la cadena sola (puntos
// independientes y la misma brecha de saque en cada set) el modelo daba 2-0 o 0-2 en el 52–54 % de los partidos a tres
// sets y la realidad es 64 %; por eso el Menos de games y de sets se cumplía 60–67 % cuando el modelo decía 51–52 %
// (docs/auditoria-modelos-2026-12-05.md). La brecha del día es d ~ N(d0, DAY_FORM²) con 3 nodos de Gauss-Hermite, y d0 el
// que deja la mezcla en la p del partido. DAY_FORM se eligió con ATP 2025 (0.04) y Challenger feb–abr 2026 (0.05) y se
// midió en ATP 2026 y Challenger may–nov 2026 (scripts/tennis-markets-backtest.mjs): log-loss de "termina en dos sets"
// 0.676 → 0.655 y 0.684 → 0.654, y la media de games del partido de 25.1 a 23.3 (real 23.4).
export const DAY_FORM = 0.045;
// Centro del saque (c) y forma del día (sigma) de cada liga, donde se apartan de 0.64 y DAY_FORM. Con 0.64 el modelo daba
// 23.4 games a tres sets en todas: la WTA juega 21.7 y el Challenger 22.9, y el Menos de games se cumplía 61–65 % diciendo
// 58–59 %. Se ajustaron juntos por log-loss del total exacto de games más el marcador en sets (WTA en 2025, las otras en
// ene–abr 2026) y se midieron después (WTA 2026, las otras desde mayo de 2026): ese log-loss bajó de 4.356 a 4.276 (WTA, n 6290),
// de 4.386 a 4.284 (WTA 125, n 1020) y de 4.355 a 4.344 (Challenger, n 4907), y el de Más/Menos en líneas fijas de 19.5 a
// 24.5 de 0.678 a 0.662, de 0.680 a 0.666 y de 0.674 a 0.672 (cifras con el Elo unido, la tabla de superficies y la
// pendiente móvil; con ellos el mejor ajuste siguió en los mismos valores). El WTA 125 usa lo de la WTA (430 partidos de ajuste no dan
// para el suyo). La ATP queda igual: su mejor ajuste (sigma 0.04) movía 0.001. sigma5 (la forma del día a cinco sets) existe
// pero no se usa: 0.04 ajustada en los Slam de 2025 no mejoró las líneas fijas en los de 2026 (n 485). El centro por
// superficie tampoco entra: fuera de muestra no movió nada (±0.002) en ninguna liga.
export const MATCH_SHAPE = { challenger: { c: 0.61 }, wta: { c: 0.56, sigma: 0.05 }, wta125: { c: 0.56, sigma: 0.05 } };
export function shapeOf(league, bestOf = 3) {
  const s = MATCH_SHAPE[league] ?? {};
  return { c: s.c ?? 0.64, sigma: (bestOf === 5 ? s.sigma5 : undefined) ?? s.sigma ?? DAY_FORM };
}
const serve = (x) => Math.min(0.99, Math.max(0.01, x));

// Los saques [de A, de B, peso] que dan esa p de ganar, con la forma del día. sigma 0: la cadena sola.
// Una p que no es una probabilidad (NaN, null) lanza: antes salía 99.99 % para el segundo jugador, casi un hecho inventado.
export function serviciosDe(p, bestOf = 3, { slam = bestOf === 5, c = 0.64, sigma = DAY_FORM } = {}) {
  if (!(Number.isFinite(p) && p >= 0 && p <= 1)) throw new Error(`probabilidad inválida: ${p}`);
  const nodes = sigma > 0 ? GH3 : [[0, 1]];
  const at = (d0, z) => [serve(c + d0 + sigma * z), serve(c - d0 - sigma * z)];
  const pA = (d0) => nodes.reduce((s, [z, w]) => s + w * winProb(...at(d0, z), bestOf, { slam }), 0);
  let lo = -0.3, hi = 0.3;
  for (let i = 0; i < 20; i++) {
    const d = (lo + hi) / 2;
    if (pA(d) < p) lo = d;
    else hi = d;
  }
  return nodes.map(([z, w]) => [...at((lo + hi) / 2, z), w]);
}
// La distribución del partido (la forma de matchDist) para una p de ganar.
export function matchDistFrom(p, bestOf = 3, { slam = bestOf === 5, c, sigma } = {}) {
  const out = { pA: 0, firstSet: 0, tb: 0, sets: {}, games: [], margin: {} };
  for (const [sa, sb, w] of serviciosDe(p, bestOf, { slam, c, sigma })) {
    const d = matchDist(sa, sb, bestOf, { slam });
    out.pA += w * d.pA;
    out.firstSet += w * d.firstSet;
    out.tb += w * d.tb;
    for (const [k, v] of Object.entries(d.sets)) out.sets[k] = (out.sets[k] ?? 0) + w * v;
    d.games.forEach((v, k) => (out.games[k] = (out.games[k] ?? 0) + w * v));
    for (const [k, v] of Object.entries(d.margin)) out.margin[k] = (out.margin[k] ?? 0) + w * v;
  }
  out.games = Array.from(out.games, (v) => v ?? 0);
  return out;
}

// «Habrá desempate» (al menos un 7-6) en la WTA: la cadena se queda corta con los partidos parejos y larga con los otros, y la
// superficie cuenta. Ajustado en 2022: en 2023–2024 (n 10.035) y en 2025–2026 (n 11.917) ningún tramo se aparta más de 1 punto y el
// log-loss baja frente a decir siempre el promedio (0,5276 → 0,5248; 0,5224 → 0,5195). En la ATP no se da: en los Grand Slam de
// 2025–2026 decía 50 y salió 57 (606 partidos). En el Challenger no le gana al promedio (0,6199 contra 0,6202).
const DESEMPATE = { wta: { a: -0.3, b: 0.71, clay: -0.14, grass: 0.15 } };
/** P(al menos un desempate) a partir del tb de matchDistFrom; null donde no pasó la prueba. */
export function desempate(liga, tb, superficie = null) {
  const w = DESEMPATE[liga];
  return !w || !(tb > 0 && tb < 1) ? null : 1 / (1 + Math.exp(-(w.a + w.b * Math.log(tb / (1 - tb)) + (w[superficie] ?? 0))));
}

// ---------- largo del set: total de games ----------
// Un set con saques c ± d (la cadena de arriba): el centro c = P(punto con saque) media fija el largo (más alto, más
// tiebreaks) y la brecha d sale de la p de Elo. c = base de la superficie + α_superficie + T_torneo + D_a + D_b, con α,
// T (velocidad del torneo) y D (estilo: sacador > 0, restador < 0) de una regresión ridge con decaimiento sobre todos los
// sets terminados del historial (β absorbe que los sets 2 en adelante son más cortos), ajustada por IRLS: cada set se
// linealiza en su centro con la pendiente dE[games]/dc y pesa pendiente²/varianza. Ajuste y predicción usan la misma
// distribución: la del set promediada sobre c ~ N(c, sigma²) y d ~ N(d, sigmaD²), lo que un partido varía alrededor de
// lo esperado (sin la mezcla en el ajuste, la convexidad de los games en c subía la media predicha). Penalizaciones,
// vida media, kd y desvíos elegidos en mar–dic 2025 y medidos en 2026 (scripts/tennis-set1-backtest.mjs); base = el centro
// de cada superficie ajustado con los sets hasta dic 2025 (α queda cerca de 0 y sigue la deriva).
export const SET_LEN = { base: { hard: 0.6409, clay: 0.6059, grass: 0.6404 }, kd: 0.73, sigma: 0.02, sigmaD: 0.03, lP: 1500, lT: 4000, lA: 2000, half: 160 };
export const shortSets = (m) => /next gen/i.test(m.tournament ?? ''); // sets a 4 games: el modelo no aplica
// Set terminado: a 6 con dos de ventaja o por tiebreak (7-6; 13-12 en el quinto de Wimbledon 2019-21). short: sets a 4
// (Next Gen), con tiebreak en 3-3. Va en un objeto porque filter y every pasan el índice como segundo argumento.
export const setDone = ([x, y], { short = false } = {}) => {
  const [hi, lo] = [Math.max(x, y), Math.min(x, y)];
  return short ? hi === 4 : (hi >= 6 && hi - lo >= 2) || (hi - lo === 1 && (lo === 6 || lo === 12));
};
// Retiro que el proveedor no marcó: el ganador no tiene los sets terminados que pide el formato (7-5 5-3 es retiro aunque
// vaya arriba). Sets cortos si ninguno pasa de 4 games: un partido normal así no termina (y con un set, igual da retiro).
export function unfinished(sets, winner, bestOf = 3) {
  if (winner == null) return false;
  const short = sets.every(([x, y]) => Math.max(x, y) <= 4), w = winner === 'a' ? 0 : 1;
  return sets.filter((s) => setDone(s, { short }) && s[w] > s[1 - w]).length < Math.ceil(bestOf / 2);
}

// d que da la p de partido con centro c: ajuste de serveFromMatchProb (error < 2.5% con p ≤ 0.97), sin la cadena.
const GAP = { 3: [39.642, -37.726, 0.532, -0.406], 5: [49.787, -45.358, 0.67, -0.528] };
export function gapOf(p, c, bestOf = 3) {
  const q = Math.min(0.97, Math.max(0.03, p)), L = Math.log(q / (1 - q)), x = c - 0.64;
  const [r0, r1, r2, r3] = GAP[bestOf === 5 ? 5 : 3];
  return L / (r0 + r1 * x + (r2 + r3 * x) * L * L);
}

// Grillas cada 0.005 en c y |d|, llenadas a demanda, con interpolación bilineal: setGames y su mezcla (Gauss-Hermite
// 5 × 3 sobre c y d).
const STEP = 0.005;
const GH5 = [[0, 0.533333333], [1.35562618, 0.222075922], [-1.35562618, 0.222075922], [2.85697001, 0.011257411], [-2.85697001, 0.011257411]];
const GH3 = [[0, 2 / 3], [1.7320508, 1 / 6], [-1.7320508, 1 / 6]];
const grid = (f) => {
  const cells = new Map();
  const cell = (i, j) => cells.get(i * 1000 + j) ?? cells.set(i * 1000 + j, f(i * STEP, j * STEP)).get(i * 1000 + j);
  return (c, d) => {
    const x = Math.min(0.8, Math.max(0.45, c)) / STEP, y = Math.min(0.15, Math.abs(d)) / STEP;
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const [a, b, e, g] = [cell(i, j), cell(i + 1, j), cell(i, j + 1), cell(i + 1, j + 1)];
    return a.map((v, k) => (1 - fx) * (1 - fy) * v + fx * (1 - fy) * b[k] + (1 - fx) * fy * e[k] + fx * fy * g[k]);
  };
};
const plain = grid((c, d) => setGames(c + d, c - d));
const mixed = grid((c, d) => {
  const out = Array(14).fill(0);
  for (const [z, w] of GH5) for (const [zd, wd] of GH3) plain(c + SET_LEN.sigma * z, d + SET_LEN.sigmaD * zd).forEach((v, k) => (out[k] += w * wd * v));
  return out;
});
const meanOf = (P) => P.reduce((s, p, k) => s + p * k, 0);

// α, β, T y D con los partidos terminados antes de asOf (ms); p de cada partido con el Elo de ese momento.
export function setLengthFrom(matches, { asOf = Date.now() } = {}) {
  const K = SET_LEN, elo = new Map(), rows = [];
  for (const m of finished(matches)) {
    const t = Date.parse(m.date);
    if (!(t < asOf)) break;
    const p = matchProb(elo, m.a.id, m.b.id, m.surface);
    eloStep(elo, m);
    if (shortSets(m)) continue;
    const w = 0.5 ** ((asOf - t) / (K.half * DAY));
    m.sets.filter(setDone).forEach((s, k) => rows.push({ s: m.surface, tn: m.tournament, a: m.a.id, b: m.b.id, p, bo: m.bestOf, later: k > 0, g: s[0] + s[1], w }));
  }
  // Cada grupo (superficie, set posterior al primero, torneo, jugador) es una posición de un arreglo, no la llave de un Map:
  // son miles de sets por muchas pasadas.
  const n = rows.length, SUP = ['hard', 'clay', 'grass'], T = new Map(), D = new Map();
  const ix = (m, k) => { let i = m.get(k); if (i === undefined) m.set(k, (i = m.size)); return i; };
  const S = new Uint8Array(n), Lt = new Uint8Array(n), Tn = new Uint32Array(n), A = new Uint32Array(n), B = new Uint32Array(n), Y = new Float64Array(n), W = new Float64Array(n);
  rows.forEach((r, i) => { S[i] = SUP.indexOf(r.s); Lt[i] = r.later ? 1 : 0; Tn[i] = ix(T, r.tn); A[i] = ix(D, r.a); B[i] = ix(D, r.b); });
  const eS = new Float64Array(3), eL = new Float64Array(2), eT = new Float64Array(T.size), eD = new Float64Array(D.size);
  const eff = (i) => eS[S[i]] + eL[Lt[i]] + eT[Tn[i]] + eD[A[i]] + eD[B[i]];
  // Una pasada de backfitting: g1 (y g2) dan el grupo de cada fila; el efecto de cada grupo = Σw·residuo / (Σw + λ). solo: únicamente los sets posteriores.
  const solve = (e, g1, g2, lambda, solo = false) => {
    const num = new Float64Array(e.length), den = new Float64Array(e.length);
    for (let i = 0; i < n; i++) {
      if (solo && !Lt[i]) continue;
      const w = W[i], r = Y[i] - eff(i), k = g1[i]; num[k] += w * (r + e[k]); den[k] += w;
      if (g2) { const j = g2[i]; num[j] += w * (r + e[j]); den[j] += w; }
    }
    for (let k = 0; k < e.length; k++) e[k] = den[k] + lambda > 0 ? num[k] / (den[k] + lambda) : 0;
  };
  for (let outer = 0; outer < 3; outer++) {
    for (let i = 0; i < n; i++) { // linealizar en el centro actual del set
      const r = rows[i], e = eff(i), c = K.base[r.s] + e, d = K.kd * gapOf(r.p, c, r.bo), h = 0.005;
      const [E, E2, m0] = momentos(c, d), V = E2 - 2 * E * E + E * E * m0, slope = (momentos(c + h, d)[0] - momentos(c - h, d)[0]) / (2 * h);
      const ok = slope > 1 && V > 0; // en el borde de la grilla la pendiente es 0: ese set no informa
      Y[i] = ok ? e + (r.g - E) / slope : e;
      W[i] = ok ? (r.w * slope * slope) / V : 0;
    }
    for (let it = 0; it < 6; it++) { solve(eS, S, null, K.lA); solve(eL, Lt, null, 0, true); solve(eT, Tn, null, K.lT); solve(eD, A, B, K.lP); }
  }
  for (const [k, i] of T) T.set(k, eT[i]);
  for (const [k, i] of D) D.set(k, eD[i]);
  return { al: { hard: eS[0], clay: eS[1], grass: eS[2] }, be: eL[1], T, D };
}
// Media, segundo momento y masa de la mezcla en (c, d): son lineales en la celda, así que se interpolan sin armar los 14 valores.
const momentos = grid((c, d) => { const P = mixed(c, d); return [meanOf(P), P.reduce((s, p, k) => s + p * k * k, 0), P.reduce((s, p) => s + p, 0)]; });

// El mismo estilo, para todo el partido: el centro del saque es el de la liga (shapeOf) + nivel + peso × (D del uno + D del otro). Antes
// solo se usaba en el primer set, y el total de juegos salía igual para dos sacadores que para dos restadores. Escogido con julio de 2024 a
// septiembre de 2025 y probado hasta diciembre de 2026, a tres sets (scripts/tennis-largo-lab.mjs, con la edad ya en el Elo): log-loss del
// Más/Menos de la ATP 0.6929 → 0.6858 (z −4.6, 3.374 partidos); el hándicap de juegos y el marcador en sets también mejoran. Dijo Más el 52.9 %
// y salió 53.3 %; antes, 49.3 %. No entran: la WTA (peso 1.5 y nivel 0.03: 0.6926 → 0.6907, z −2.7 en 6.494 partidos; con todo lo que se probó
// a la vez hacía falta más) ni los cinco sets (0.6975 → 0.6988, 496 partidos).
export const LARGO = { atp: { peso: 0.75, nivel: 0.02 } };
/** Centro del saque de todo el partido, en pasos de 0.005 (cada distribución cuesta ~100 ms y así se repiten). undefined: el de la liga. */
export function centroDe(league, fit, m) {
  const L = LARGO[league];
  if (!L || !fit || (m.bestOf ?? 3) !== 3 || shortSets(m)) return undefined;
  const c = shapeOf(league, 3).c + L.nivel + L.peso * ((fit.D.get(m.a.id) ?? 0) + (fit.D.get(m.b.id) ?? 0));
  return Math.round(200 * Math.min(0.75, Math.max(0.5, c))) / 200;
}

// P[k] de k games en el primer set (k = 0..13; 13 = tiebreak), o null en formatos de sets cortos o sin superficie conocida.
export function firstSetGames(fit, m, p) {
  if (shortSets(m) || !(m.surface in SET_LEN.base)) return null;
  const K = SET_LEN;
  const c = K.base[m.surface] + fit.al[m.surface] + (fit.T.get(m.tournament) ?? 0) + (fit.D.get(m.a.id) ?? 0) + (fit.D.get(m.b.id) ?? 0);
  return mixed(c, K.kd * gapOf(p, c, m.bestOf));
}

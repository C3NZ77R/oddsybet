// ATP Challenger y WTA 125 («WTA Challenger») desde el JSON público de LiveScore, sin clave: ESPN no cubre el Challenger
// y mezcla los WTA 125 con el circuito. Los partidos salen con la forma de los de lib/tennis.mjs para reusar el Elo y los
// mercados; sus ids llevan "ls" delante para no chocar con los de ESPN. De aquí salen también los dobles y los nombres con
// los que se arman los «últimos 5» de cada jugador. Lo que llega es dato no confiable: solo se copian campos conocidos.
import { readFileSync } from 'node:fs';
import { fetchJson, mapLimit, TTL } from './espn.mjs';
import { tableSurface } from './surfaces.mjs';
import { surfaceByRegex, finished, uniqueById, idsByName, unfinished } from './tennis.mjs';

const BASE = 'https://prod-public-api.livescore.com/v1/api/app/date/tennis';
const TZ = -5; // el día del pedido y las horas (Esd) en hora de Bogotá
const DAY = 86_400_000;
// Días que se piden en vivo desde el último del snapshot (data/challenger-elo.json, que .github/workflows/challenger.yml
// refresca cada lunes): con el workflow al día son ~9; si deja de correr, hasta este tope antes de perder partidos.
export const MAX_LIVE_DAYS = 60;
// Elo del Challenger (scripts/backtest.mjs → accuracy.challenger): los nuevos arrancan 200 abajo (no 100 como en la ATP;
// muchos suben de los ITF y entraban sobrevalorados) y la P(gana) se aplana con la pendiente que mide el backtest.
export const NEW_DROP = 200;
// σ(c·logit p): c < 1 acerca p a 0.5 (el Elo del Challenger se pasa de confiado: dijo 74 %, salió 65 %).
export const calibrate = (p, c = 1) => 1 / (1 + ((1 - p) / p) ** c);
const str = (v) => (v == null ? null : String(v));
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// shortcut: LiveScore no trae la superficie; arcilla por la sede (las de Sudamérica y Europa en arcilla), el resto
// dura. Cambiar si aparece una fuente.
const CLAY = /lima|santiago|buenos aires|montevideo|guayaquil|campinas|sao paulo|são paulo|florianopolis|cordoba|córdoba|bogota|bogotá|medellin|medellín|cali\b|asuncion|asunción|tigre|temuco|santa cruz|la paz|santa fe|piracicaba|rosario|concepcion|concepción|curitiba|brasilia|sarasota|tallahassee|savannah|rome|roma|naples|napoli|prague|praha|ostrava|heilbronn|bordeaux|aix|mauthausen|braunschweig|todi|perugia|milan|verona|trieste|modena|salzburg|iasi|cordenons|szczecin|genoa|genova|como\b|barletta|francavilla|sanremo|oeiras|tunis|split|zagreb|banja luka|seville|sevilla|murcia|madrid|valencia|girona|alicante|san marino|bastad|båstad|tampere|amersfoort|meerbusch|ludenscheid|lüdenscheid|liberec|pullach|poznan|poznań|bratislava|prostejov|prostějov|sibiu|cagliari|mestre|vicenza|turin|torino|bergamo|bad waltersdorf|kitzbuhel|kitzbühel|marbella|tenerife clay|skopje|belgrade|sarajevo|porto|lisbon|lisboa|estoril|knokke|troyes|blois|santos|marburg|augsburg|karlsruhe|ilkley clay/i;
// Mujeres: la lista de la WTA de lib/tennis.mjs (las sedes del Challenger masculino no valen: Ostrava o Praga son duras en la WTA).
// Primero la tabla de lib/surfaces.mjs (sedes y torneos; date: las sedes que cambian con el mes); las regex, para lo que no conoce.
export const surfaceByRegexOf = (name = '', circuit = 'men') => (circuit === 'women' ? surfaceByRegex(name, 'wta') : CLAY.test(name) ? 'clay' : surfaceByRegex(name));
export const surfaceOf = (name = '', circuit = 'men', date = null) => tableSurface(name, circuit === 'women' ? 'wta' : 'atp', date, { sedes: true }) ?? surfaceByRegexOf(name, circuit);

const RET = /ret|w\.?\s?o|walk|aband/i;
const VOID = /canc|postp|susp|delay|aband/i;
const short = (n) => {
  const p = String(n ?? '').trim().split(/\s+/);
  return p.length > 1 ? `${p[0][0]}. ${p.slice(1).join(' ')}` : p[0] || null;
};
const iso = (esd) => {
  const s = String(esd ?? '');
  return /^\d{14}$/.test(s) ? new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:00-05:00`).toISOString() : null;
};

// Circuitos de LiveScore. level(categoría, etapa) clasifica cada etapa del día: el nivel principal (la liga de Oddsy), el
// circuito grande (su Elo queda en la misma escala), Grand Slam o copa por equipos (Davis, Billie Jean King). elo: niveles que entran al Elo; los demás solo cuentan
// para los últimos partidos (el Elo del Challenger se calibró sin los Grand Slam: no se le agregan).
const SLAM = /^(Australian Open|French Open|Wimbledon|US Open)$/;
const LETTER = { challenger: 'c', wta125: 'c', atp: 'a', wta: 'a', slam: 's', team: 't' };
// shortcut: LiveScore archivó el Madrid Open de 2026 (WTA 1000) bajo «WTA Challenger»; se corrige por nombre. Si aparece otro, va aquí.
const NOT_125 = /^Madrid Open$/;
export const CIRCUITS = {
  men: { file: 'challenger-elo.json', main: 'challenger', tour: 'atp', elo: ['challenger', 'atp'],
    level: (c, s) => (c === 'ATP Challenger' ? 'challenger' : /^ATP\b/.test(c) ? 'atp' : SLAM.test(c) && /^(Men's|Mixed) /.test(s) ? 'slam' : c === 'Davis Cup' ? 'team' : null) },
  women: { file: 'wta125-elo.json', main: 'wta125', tour: 'wta', elo: ['wta125', 'wta', 'slam'],
    level: (c, s) => (c === 'WTA Challenger' && !NOT_125.test(s) ? 'wta125' : /^WTA\b/.test(c) ? 'wta' : SLAM.test(c) && /^(Women's|Mixed) /.test(s) ? 'slam' : c === 'Billie Jean King Cup' ? 'team' : null) },
};
const levelOf = (circuit, letter) => (letter === 's' ? 'slam' : letter === 't' ? 'team' : letter === 'a' ? CIRCUITS[circuit].tour : CIRCUITS[circuit].main);
export const letterOf = (level) => LETTER[level];

// Marcador, estado y ganador de un evento, de singles o de dobles.
function resultOf(e) {
  const eps = String(e.Eps ?? '');
  const sets = [];
  for (let i = 1; i <= 5; i++) {
    const s = [num(e[`Tr1S${i}`]), num(e[`Tr2S${i}`])];
    if (s.some((v) => v == null)) break;
    const tb = [num(e[`Tr1S${i}T`]), num(e[`Tr2S${i}T`])];
    sets.push(tb.every((v) => v != null) ? [...s, ...tb] : s);
  }
  const done = eps === 'FT' || RET.test(eps);
  const state = done || VOID.test(eps) ? 'post' : eps === 'NS' ? 'pre' : 'in';
  const won = num(e.Ewt) === 1 ? 'a' : num(e.Ewt) === 2 ? 'b' : num(e.Tr1) > num(e.Tr2) ? 'a' : num(e.Tr2) > num(e.Tr1) ? 'b' : null;
  return { eps, sets, state, winner: done ? won : null };
}
// En un Grand Slam la etapa se llama "Men's Singles" y en la Copa Davis "World Group II": el torneo es la categoría. La
// superficie sale del nombre del torneo; la de una serie de copa por equipos no se sabe (null).
const whereOf = (st, level) => (level === 'slam' || level === 'team' ? str(st.Cnm) : str(st.Snm));
const surfaceAt = (st, level, circuit, date) => (level === 'team' ? null : surfaceOf(whereOf(st, level), circuit, date));

// Un partido de singles; null en dobles o sin jugadores. level: 'challenger', 'atp', 'wta125', 'wta' o 'slam'.
function normEvent(st, e, level, circuit = 'men') {
  const [p1, p2] = [e.T1, e.T2];
  if (p1?.length !== 1 || p2?.length !== 1 || !p1[0]?.ID || !p2[0]?.ID) return null;
  const { eps, sets, state, winner } = resultOf(e);
  const player = (t) => ({ id: `ls${t.ID}`, name: str(t.Nm), short: short(t.Nm), country: null, flag: null });
  return {
    id: `ls${e.Eid}`,
    date: iso(e.Esd),
    tournament: whereOf(st, level),
    surface: surfaceAt(st, level, circuit, iso(e.Esd)),
    round: null,
    bestOf: 3,
    slam: false,
    state,
    a: player(p1[0]),
    b: player(p2[0]),
    winner,
    sets,
    retired: RET.test(eps) || unfinished(sets, winner),
    level,
  };
}

// Un partido de dobles (dos jugadores por lado), con la forma de los dobles de lib/tennis.mjs.
function normPairEvent(st, e, level, circuit = 'men') {
  const [p1, p2] = [e.T1, e.T2];
  if (p1?.length !== 2 || p2?.length !== 2 || ![...p1, ...p2].every((t) => t?.ID)) return null;
  const { eps, sets, state, winner } = resultOf(e);
  const pair = (ts) => ({ ids: ts.map((t) => `ls${t.ID}`), name: ts.map((t) => str(t.Nm)).join(' / '), short: ts.map((t) => short(t.Nm)).join(' / ') });
  return { id: `ls${e.Eid}`, date: iso(e.Esd), tournament: whereOf(st, level), surface: surfaceAt(st, level, circuit, iso(e.Esd)), round: null, state, a: pair(p1), b: pair(p2), winner, sets,
    retired: RET.test(eps), level, doubles: true };
}

// Un día de LiveScore para un circuito: { singles, doubles } con todos sus niveles (sin juveniles, ITF ni copas por equipos).
export function normCircuit(body, circuit = 'men') {
  const out = { singles: [], doubles: [] };
  for (const st of body?.Stages ?? []) {
    const level = CIRCUITS[circuit].level(String(st.Cnm ?? ''), String(st.Snm ?? ''));
    if (!level) continue;
    const pairs = /doubles/i.test(String(st.Snm)); // etapa de dobles: de ahí nunca sale un singles
    for (const e of st.Events ?? []) {
      const m = pairs ? null : normEvent(st, e, level, circuit), d = m ? null : normPairEvent(st, e, level, circuit);
      if (m?.id && m.date) out.singles.push(m);
      if (d?.id && d.date) out.doubles.push(d);
    }
  }
  return out;
}

// Singles del Challenger de un día y, con atp, también los del circuito ATP (no WTA, ITF, Grand Slam ni dobles).
export function normDay(body, { atp = false } = {}) {
  return normCircuit(body, 'men').singles.filter((m) => m.level === 'challenger' || (atp && m.level === 'atp'));
}

// Un día (YYYYMMDD, Bogotá). Hoy y mañana como el scoreboard (en vivo); los pasados, un día.
export const dayUrl = (yyyymmdd) => `${BASE}/${yyyymmdd}/${TZ}?MD=1`;
const dayBody = (yyyymmdd) => {
  const ttl = Date.parse(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6)}T23:59:59-05:00`) < Date.now() - DAY ? DAY : TTL.live;
  return fetchJson(dayUrl(yyyymmdd), ttl);
};
// Todo el circuito ese día: { singles, doubles }. El JSON del día es uno solo para los dos circuitos (misma URL, misma caché).
export const getCircuitDay = async (yyyymmdd, circuit = 'men') => normCircuit(await dayBody(yyyymmdd), circuit);
// Los singles que entran al Elo del circuito ese día (hombres: ATP y Challenger).
export const getEloDay = async (yyyymmdd, circuit = 'men') => (await getCircuitDay(yyyymmdd, circuit)).singles.filter((m) => CIRCUITS[circuit].elo.includes(m.level));
export const getDay = (yyyymmdd) => getEloDay(yyyymmdd, 'men');

const bogota = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).replaceAll('-', '');
// Los partidos de la liga (el nivel principal del circuito) en un día (YYYY-MM-DD de Bogotá; por defecto hoy).
export async function getCircuitToday(circuit = 'men', date = null) {
  return (await getCircuitDay(date ? date.replaceAll('-', '') : bogota(Date.now()), circuit)).singles.filter((m) => m.level === CIRCUITS[circuit].main);
}
export const getChallengerToday = (date = null) => getCircuitToday('men', date);
export const getWta125Today = (date = null) => getCircuitToday('women', date);

// Snapshot del circuito (scripts/challenger-snapshot.mjs): rows = filas compactas como las de atp-elo.json más el torneo
// y el nivel (los partidos del Elo); extra = singles que solo cuentan para los últimos partidos (Grand Slam de hombres);
// doubles = dobles recientes; names = id → nombre (las filas solo llevan ids).
const SURF = { h: 'hard', c: 'clay', g: 'grass' };
const setsOf = (sets) => (sets ? sets.split(' ').map((x) => x.split('-').map(Number)) : []);
const snaps = new Map();
export function circuitSnapshot(circuit = 'men') {
  if (snaps.has(circuit)) return snaps.get(circuit);
  let snap = { rows: [], extra: [], doubles: [], names: {} };
  try {
    const j = JSON.parse(readFileSync(new URL(`../data/${CIRCUITS[circuit].file}`, import.meta.url), 'utf8'));
    const names = j.names ?? {};
    const who = (id) => ({ id, ...(names[id] && { name: names[id] }) });
    // Superficie y retiro se recalculan al leer (los guardados pueden venir de código viejo); la superficie de una copa por
    // equipos no se sabe.
    const single = ([id, date, sf, a, b, winner, sets, ret, tournament, lv]) => ({ id, date, surface: tournament && lv !== 't' ? surfaceOf(tournament, circuit, date) : SURF[sf], state: 'post', winner, retired: ret === 1 || unfinished(setsOf(sets), winner),
      a: who(a), b: who(b), sets: setsOf(sets), tournament, bestOf: 3, level: levelOf(circuit, lv) });
    const pair = (ids) => ({ ids, name: ids.map((id) => names[id] ?? 'Rival sin nombre').join(' / ') });
    snap = { names, rows: (j.rows ?? []).map(single), extra: (j.extra ?? []).map(single),
      doubles: (j.doubles ?? []).map(([id, date, sf, a, b, winner, sets, ret, tournament]) => ({ id, date, surface: SURF[sf], state: 'post', winner, retired: ret === 1, a: pair(a), b: pair(b), sets: setsOf(sets), tournament, doubles: true })) };
  } catch { /* sin snapshot */ }
  snaps.set(circuit, snap);
  return snap;
}
export const challengerSnapshot = () => circuitSnapshot('men').rows;

// Días a pedir en vivo: desde dos antes del último partido del snapshot (o MAX_LIVE_DAYS atrás, si es más reciente)
// hasta hoy, en hora de Bogotá.
export function liveDays(snap, now = Date.now()) {
  const from = Math.max((Date.parse(snap.at(-1)?.date) || 0) - 2 * DAY, now - MAX_LIVE_DAYS * DAY);
  const days = new Set();
  for (let t = from; t < now; t += DAY) days.add(bogota(t));
  return [...days.add(bogota(now))];
}
// Los días en vivo del circuito, ya normalizados (un día que falla se salta).
const liveOf = async (circuit, now) => mapLimit(liveDays(circuitSnapshot(circuit).rows, now), 6, (d) => getCircuitDay(d, circuit).catch(() => ({ singles: [], doubles: [] })));

// Historia para el Elo: el snapshot más los días que le faltan, en vivo (un día que falla se salta: el Elo pierde esos
// partidos pero los de hoy se cotizan igual).
export async function getCircuitHistory(circuit = 'men', now = Date.now()) {
  const live = (await liveOf(circuit, now)).flatMap((d) => d.singles).filter((m) => CIRCUITS[circuit].elo.includes(m.level));
  return finished(uniqueById([...circuitSnapshot(circuit).rows, ...live]));
}
export const getChallengerHistory = (now = Date.now()) => getCircuitHistory('men', now);
export const getWta125History = (now = Date.now()) => getCircuitHistory('women', now);

// Fuente de los últimos partidos del circuito (lastMatches de lib/tennis.mjs): singles de todos los niveles y dobles,
// snapshot más días en vivo. offline: solo el snapshot (si LiveScore falla).
const forms = new Map(); // circuito -> { key, form }: el mismo objeto mientras no cambien los partidos (lastMatches lo indexa una vez)
export async function getCircuitForm(circuit = 'men', { now = Date.now(), offline = false } = {}) {
  const snap = circuitSnapshot(circuit);
  const live = offline ? [] : await liveOf(circuit, now);
  const singles = finished(uniqueById([...snap.rows, ...snap.extra, ...live.flatMap((d) => d.singles)]));
  const doubles = finished(uniqueById([...snap.doubles, ...live.flatMap((d) => d.doubles)]));
  const key = `${singles.length}:${singles.at(-1)?.id}:${doubles.length}:${doubles.at(-1)?.id}`;
  if (forms.get(circuit)?.key !== key) forms.set(circuit, { key, form: { singles, doubles } });
  return forms.get(circuit).form;
}

// Historia ATP (ESPN) + partidos del Challenger (LiveScore), para que quien sube del Challenger llegue al ATP con su
// rating (plan 2026-12-07, Task 4). Los jugadores se unen por nombre completo (nameKeys: sin orden ni guiones); un nombre
// que en ESPN tienen dos ids no se une (queda con su id de LiveScore). Solo entran los partidos de nivel challenger: los
// del ATP ya están.
export function mergedHistory(atp, ch) {
  const espnId = idsByName(atp.flatMap((m) => [m.a, m.b]));
  const map = (p) => ({ ...p, id: (p.name && espnId(p.name)) || p.id });
  const extra = ch.filter((m) => m.level === 'challenger').map((m) => ({ ...m, a: map(m.a), b: map(m.b) }));
  return [...atp, ...extra].sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
}

// El id con el que se busca el rating de un jugador de ESPN que juega hoy: el suyo o, si todavía no tiene (subió del
// Challenger y es su primer partido de ESPN: mergedHistory solo lo une con partidos de ESPN terminados), el de LiveScore
// por nombre. Misma regla de mergedHistory: un nombre que en ESPN es de otro id (o de dos) no se une.
export function ratingIdOf(long, ratings) {
  const ps = long.flatMap((m) => [m.a, m.b]);
  const lsId = idsByName(ps.filter((p) => p.id?.startsWith('ls'))), espnId = idsByName(ps.filter((p) => !p.id?.startsWith('ls')));
  return (p) => {
    if (ratings.has(p.id) || !p.name) return p.id;
    const e = espnId(p.name);
    return ((e === undefined || e === p.id) && lsId(p.name)) || p.id;
  };
}

// El Challenger que ve el Elo ATP: el de LiveScore, o el snapshot si falla o tarda más de ms (que no frene el ATP).
export function challengerForAtp({ get = getChallengerHistory, ms = 3000 } = {}) {
  let timer;
  const late = new Promise((ok) => { timer = setTimeout(() => ok(challengerSnapshot()), ms); });
  return Promise.race([get().catch(() => challengerSnapshot()), late]).finally(() => clearTimeout(timer));
}

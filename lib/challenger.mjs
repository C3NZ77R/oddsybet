// ATP Challenger y WTA 125 («WTA Challenger») desde el JSON público de LiveScore, sin clave: ESPN no cubre el Challenger
// y mezcla los WTA 125 con el circuito. Los partidos salen con la forma de los de lib/tennis.mjs para reusar el Elo y los
// mercados; sus ids llevan "ls" delante para no chocar con los de ESPN. De aquí salen también los dobles y los nombres con
// los que se arman los «últimos 5» de cada jugador. Lo que llega es dato no confiable: solo se copian campos conocidos.
import { readFileSync } from 'node:fs';
import { fetchJson, mapLimit, TTL } from './espn.mjs';
import { tableSurface } from './surfaces.mjs';
import { surfaceByRegex, finished, uniqueById, idsByName, unfinished, normName, nameKeys, ELO, nuevoElo } from './tennis.mjs';

const BASE = 'https://prod-public-api.livescore.com/v1/api/app/date/tennis';
const TZ = -5; // el día del pedido y las horas (Esd) en hora de Bogotá
const DAY = 86_400_000;
// Días que se piden en vivo desde el último del snapshot (data/challenger-elo.json, que .github/workflows/challenger.yml
// refresca cada lunes): con el workflow al día son ~9; si deja de correr, hasta este tope antes de perder partidos.
export const MAX_LIVE_DAYS = 60;
// Elo del Challenger (scripts/backtest.mjs → accuracy.challenger): los nuevos arrancan 200 abajo (no 100 como en la ATP;
// muchos suben de los ITF y entraban sobrevalorados) y la P(gana) se aplana con la pendiente que mide el backtest.
export const NEW_DROP = ELO.challenger.newDrop;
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

const RET = /ret|w\.?\s?o|walk/i; // «Aband.» (lluvia) no va aquí: no tiene ganador y se anula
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
// A cinco sets solo el cuadro principal de los Grand Slam de hombres. LiveScore también trae su clasificación («Men's
// Qualification»), que va a tres.
const formatOf = (circuit, level, qualy = false) => ({ bestOf: level === 'slam' && circuit === 'men' && !qualy ? 5 : 3, slam: level === 'slam' });
// Ronda: ErnInf trae el tamaño del cuadro y el partido («4012» es el 12 de la ronda de 32) o «final». letra → nombre.
export const RONDAS = { Q: 'Qualifying', 2: 'Round of 128', 3: 'Round of 64', 4: 'Round of 32', 5: 'Round of 16', 6: 'Quarterfinal', 7: 'Semifinal', F: 'Final' };
// El número es el puesto en el cuadro: el que gana el 2k−1 y el que gana el 2k se cruzan en el k de la ronda siguiente
// (149 de 149 en los torneos de diciembre de 2026); con eso se arma lo que falta (lib/tennis-cuadro.mjs).
const letraRonda = (st, e) => (/qualif/i.test(String(st.Snm)) ? 'Q' : /^final$/i.test(String(e.ErnInf)) ? 'F' : /^[2-7]\d{3}$/.test(String(e.ErnInf)) ? String(e.ErnInf)[0] : null);
const LETRA_RONDA = Object.fromEntries(Object.entries(RONDAS).map(([k, v]) => [v, k]));
/** La ronda y el puesto de un partido para el snapshot: «4.12», «F», «Q»; null si no se sabe. */
export const roundLetter = ({ round, pos }) => (LETRA_RONDA[round] ? `${LETRA_RONDA[round]}${pos ? `.${pos}` : ''}` : null);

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
  const { eps, sets, state, winner } = resultOf(e), ronda = letraRonda(st, e), formato = formatOf(circuit, level, ronda === 'Q');
  const player = (t) => ({ id: `ls${t.ID}`, name: str(t.Nm), short: short(t.Nm), country: null, flag: null });
  return {
    id: `ls${e.Eid}`,
    date: iso(e.Esd),
    tournament: whereOf(st, level),
    surface: surfaceAt(st, level, circuit, iso(e.Esd)),
    round: RONDAS[ronda] ?? null,
    ...(/^[2-7]$/.test(ronda) && { pos: Number(String(e.ErnInf).slice(1)) }),
    ...formato,
    state,
    a: player(p1[0]),
    b: player(p2[0]),
    winner,
    sets,
    retired: RET.test(eps) || unfinished(sets, winner, formato.bestOf),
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
    // Las filas de antes de guardar la ronda (la última columna) no dicen si un Grand Slam era la clasificación: lo era si
    // alguien ganó con dos sets y nadie se retiró.
    const single = ([id, date, sf, a, b, winner, sets, ret, tournament, lv, r = null]) => {
      const ss = setsOf(sets), level = levelOf(circuit, lv), [ronda, pos] = String(r ?? '').split('.'), formato = formatOf(circuit, level, r ? ronda === 'Q' : ret !== 1 && ss.length <= 3 && !unfinished(ss, winner, 3) && unfinished(ss, winner, 5));
      return { id, date, surface: tournament && lv !== 't' ? surfaceOf(tournament, circuit, date) : SURF[sf], state: 'post', winner, retired: ret === 1 || unfinished(ss, winner, formato.bestOf),
        a: who(a), b: who(b), sets: ss, tournament, ...formato, level, ...(r && { round: RONDAS[ronda] }), ...(pos && { pos: Number(pos) }) };
    };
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

// ---------- el mismo jugador en ESPN y en LiveScore ----------
// Nombres que ninguna regla une (apodo, transliteración, apellido compuesto o nombre de pila distinto): cada fila es un
// jugador con todas sus grafías. Si aparece otro, va aquí.
export const ALIASES = [
  ['J.J. Wolf', 'JJ Wolf', 'Jeffrey John Wolf'],
  ['Aleksandr Shevchenko', 'Alexander Shevchenko'],
  ['Diego Dedura', 'Diego Dedura-Palomero'],
  ['Tomas Barrios Vera', 'Marcelo Barrios'],
  ['Daniel Merida', 'Daniel Merida Aguilar'],
  ['Andy Andrade', 'Andres Andrade'],
  ['Manas Dhamne', 'Manoj Dhamne Manas'],
  ['Nicolas Moreno De Alboran', 'Nicolas Moreno'],
  ['Inaki Montes-De La Torre', 'Inaki Montes'],
  ['Abdullah Shelbayh', 'Abedallah Shelbayh'],
  ['Alan Fernando Rubio Fierros', 'Alan Rubio'],
  ['Younes Lalami', 'Younes Laaroussi'],
  ['Luis Carlos Alvarez', 'Luis Carlos Alvarez Valdes'],
  ['Roger Pascual Ferra', 'Roger Pascual'],
  ['Sander Jong', 'Alexander Maarten Jong'],
  ['Joao Lucas Reis Da Silva', 'Joao Lucas Da Silva'], // sin esto es ambiguo: también casa con «Joao Silva»
  ['Alvaro Guillen Meza', 'Alvaro Guilen Meza'],
  ['Khumoyun Sultanov', 'Khumoun Sultanov'],
  // WTA
  ['Maria Urrutia', 'Marria Urrutia'],
  ['Martina Capurro Taborda', 'Martina Capurro'],
  ['Irene Burillo', 'Irene Burillo Escorihuela'],
  ['Elena-Gabriela Ruse', 'Gabriela Ruse'],
  ['Yuliia Starodubtseva', 'Yulia Starodubtsewa', 'Yulia Starodubtseva'],
  ['Catherine McNally', 'Caty McNally'],
  ['Camila Osorio', 'Maria Osorio', 'Maria Camila Osorio Serrano'],
  ['Raluka Serban', 'Raluca Serban'],
  ['Adelina Lacinova', 'Adelina Lachinova'],
  ['Yara Bartashevich', 'Yaroslava Bartashevich'],
  ['Giorgia Pedone', 'Georgia Pedone'],
  ['Justina Gonzalez Daniele', 'Justina Gonzalez'],
  ['Mimi Xu', 'Mingge Xu'],
  ['Anastasiia Sobolieva', 'Anastasiya Soboleva'],
  ['Maria Camila Torres Murcia', 'Maria Torres'],
  ['Aran Teixido Garcia', 'Maria Aran Teixido Garcia'],
  ['Maria Herazo Gonzalez', 'Maria Herazo'],
];
const aliasIx = new Map();
for (const g of ALIASES) for (const n of g) for (const k of nameKeys(n)) aliasIx.set(k, g);
const aliasesOf = (name) => [...new Set(nameKeys(name).flatMap((k) => aliasIx.get(k) ?? []))];
const tokens = (name) => normName(name).split(' ').filter(Boolean);
// Un nombre es el otro con palabras de menos («Tomas Martin Etcheverry» = «Tomas Etcheverry», «Chak Lam Coleman Wong» =
// «Chak Wong»): la primera y la última palabra son las mismas (en cualquier orden: «Zhang Zhizhen») y todas las del corto
// están en el largo.
function subsetName(x, y) {
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  if (s.length < 2 || s.length === l.length) return false;
  const ends = (s[0] === l[0] && s.at(-1) === l.at(-1)) || (s[0] === l.at(-1) && s.at(-1) === l[0]);
  return ends && s.every((w) => l.includes(w));
}
// Nombre → id de una lista de jugadores, como idsByName pero uniendo además por alias y por subconjunto de palabras.
// undefined si no está; null si es ambiguo (dos ids con ese nombre, o dos candidatos casan): no se une a ninguno.
export function joinByName(players) {
  const exact = idsByName(players);
  const byEnd = new Map(), seen = new Map(), memo = new Map(); // palabra del borde → [{ toks, id }]
  for (const p of players) {
    if (!p?.name || seen.get(p.name) === p.id) continue;
    seen.set(p.name, p.id);
    const toks = tokens(p.name);
    for (const w of new Set([toks[0], toks.at(-1)])) if (w) (byEnd.get(w) ?? byEnd.set(w, []).get(w)).push({ toks, id: p.id });
  }
  const one = (ids) => (ids.size > 1 || ids.has(null) ? null : ids.values().next().value);
  const find = (name) => {
    const e = exact(name);
    if (e !== undefined) return e;
    const al = new Set(aliasesOf(name).map(exact).filter((x) => x !== undefined));
    if (al.size) return one(al);
    const t = tokens(name), hits = new Set();
    for (const w of new Set([t[0], t.at(-1)])) for (const c of byEnd.get(w) ?? []) if (subsetName(t, c.toks)) hits.add(c.id);
    return one(hits);
  };
  return (name) => (memo.has(name) ? memo.get(name) : memo.set(name, find(name)).get(name));
}

// Historia de ESPN (ATP o WTA) + partidos del nivel de abajo de LiveScore (Challenger o WTA 125), para que quien sube
// llegue con su rating (plan 2026-12-07, Task 4). Los jugadores se unen por nombre (joinByName: sin orden ni guiones, por
// alias o por subconjunto de palabras); un nombre ambiguo no se une (queda con su id de LiveScore), y tampoco dos
// jugadores de LiveScore que solo por aproximación caerían en el mismo id de ESPN. Solo entran los partidos de `level`:
// los del circuito grande ya están. dedupe: quita los que ESPN ya trae (su feed de WTA mezcla los WTA 125): mismos dos
// jugadores a menos de 36 horas.
export function mergedHistory(atp, ch, { level = 'challenger', dedupe = false } = {}) {
  const ps = atp.flatMap((m) => [m.a, m.b]);
  const exact = idsByName(ps), join = joinByName(ps);
  const low = ch.filter((m) => m.level === level);
  // id de LiveScore → id de ESPN; los unidos por aproximación ceden ante uno exacto y entre sí se anulan.
  const to = new Map(), claims = new Map();
  for (const p of low.flatMap((m) => [m.a, m.b])) {
    if (!p.name || to.has(p.id)) continue;
    const id = join(p.name);
    to.set(p.id, id ?? null);
    if (id) (claims.get(id) ?? claims.set(id, []).get(id)).push({ ls: p.id, exact: exact(p.name) === id });
  }
  for (const cs of claims.values()) {
    if (cs.length < 2) continue;
    const keep = cs.some((c) => c.exact) ? (c) => c.exact : () => false;
    for (const c of cs) if (!keep(c)) to.set(c.ls, null);
  }
  const map = (p) => ({ ...p, id: to.get(p.id) || p.id });
  let extra = low.map((m) => ({ ...m, a: map(m.a), b: map(m.b) }));
  if (dedupe) {
    // El partido de ESPN queda con ls = el id del mismo partido en LiveScore (la liga de LiveScore lo busca por ese id) y
    // lsSwap si allá los lados están al revés.
    const key = (m) => [m.a.id, m.b.id].sort().join('|');
    const at = new Map(), ls = new Map();
    for (const m of atp) (at.get(key(m)) ?? at.set(key(m), []).get(key(m))).push(m);
    extra = extra.filter((m) => {
      const hit = (at.get(key(m)) ?? []).find((x) => Math.abs(Date.parse(x.date) - Date.parse(m.date)) < 1.5 * DAY);
      if (hit) ls.set(hit, { ls: m.id, lsSwap: hit.a.id !== m.a.id });
      return !hit;
    });
    atp = atp.map((m) => (ls.has(m) ? { ...m, ...ls.get(m) } : m));
  }
  return [...atp, ...extra].sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
}

// Id del rating de un jugador de LiveScore en una historia unida (mergedHistory): el de ESPN por nombre, o el suyo.
export function espnIdOf(long) {
  const join = joinByName(long.flatMap((m) => [m.a, m.b]).filter((p) => !p.id?.startsWith('ls')));
  return (p) => (p.name && join(p.name)) || p.id;
}

// Siembra por ranking: rating de arranque de los jugadores de LiveScore que estaban en el top 150 de ESPN cuando empieza
// la historia de LiveScore (data/rank-seed.json, semana 44 de 2025): 1500 + base + gain·ln(151/ranking). Sin esto todos
// arrancaban en 1500 y el Elo tardaba meses en separar al 30 del mundo del 400. Devuelve un Map id de LiveScore → rating
// para elo.seed (lib/tennis.mjs: startOf). base y gain se ajustaron en feb–abr de 2026 y se midieron en may–ago
// (scripts/tennis-lab.mjs --identidad): log-loss del Challenger 0.6678 → 0.6547. { base: 0, gain: 0 } la apaga.
// Quien debuta después usa el ranking guardado más nuevo que sea anterior a su primer partido (`semanas`, uno por semana:
// scripts/tennis-snapshot.mjs): el de octubre de 2025 no dice nada de quien aparece en 2027.
export const SEED = { base: 300, gain: 200 };
let seedFile;
// Los jugadores de unos partidos con la fecha de su primer partido (desde), que es lo que decide qué ranking le toca.
export const debutantes = (matches) => { const ps = new Map(); for (const m of matches) for (const p of [m.a, m.b]) if (!ps.has(p.id) || m.date < ps.get(p.id).desde) ps.set(p.id, { ...p, desde: m.date }); return [...ps.values()]; };
export function rankSeed(circuit, players, { base, gain } = SEED, ranked = null) {
  const seed = new Map();
  if (!base && !gain) return seed;
  let listas; // [[fecha, nombres en orden de ranking]], de la más vieja a la más nueva
  try {
    const { tour } = CIRCUITS[circuit], f = ranked ? null : (seedFile ??= JSON.parse(readFileSync(new URL('../data/rank-seed.json', import.meta.url), 'utf8')));
    listas = [['', ranked ?? f[tour] ?? []], ...(f?.semanas ?? []).map((s) => [s.at, s[tour] ?? []])];
  } catch { return seed; }
  const unir = new Map(), ranking = (at, nombres) => unir.get(at) ?? unir.set(at, joinByName(nombres.map((name, i) => ({ id: i + 1, name })))).get(at);
  const done = new Set();
  for (const p of players) {
    if (!p?.name || done.has(p.id)) continue;
    done.add(p.id);
    const r = ranking(...(p.desde && listas.findLast(([at, l]) => l.length && at <= p.desde.slice(0, 10)) || listas[0]))(p.name);
    if (r) seed.set(p.id, 1500 + base + gain * Math.log(151 / r));
  }
  return seed;
}
// El Elo vacío con el que arranca una liga de LiveScore sola (hoy el Challenger): su caída de nuevos y la siembra.
export const circuitElo = (circuit, matches) => nuevoElo(CIRCUITS[circuit].main, { seed: rankSeed(circuit, debutantes(matches)) });

// El id con el que se busca el rating de un jugador de ESPN que juega hoy: el suyo o, si todavía no tiene (subió del
// Challenger y es su primer partido de ESPN: mergedHistory solo lo une con partidos de ESPN terminados), el de LiveScore
// por nombre (joinByName). Un nombre que en ESPN es de otro id (o de dos) no se une.
export function ratingIdOf(long, ratings) {
  const ps = long.flatMap((m) => [m.a, m.b]);
  const lsId = joinByName(ps.filter((p) => p.id?.startsWith('ls'))), espnId = idsByName(ps.filter((p) => !p.id?.startsWith('ls')));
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

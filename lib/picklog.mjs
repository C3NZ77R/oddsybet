// Registro de picks de Mejores apuestas: congela cada pick antes de su partido, lo cierra con el resultado de ESPN,
// reconstruye el pasado para aprender (relleno sombra) y arma el registro público. Lo dispara pg_cron de Supabase: POST
// /api/picklog/tick cada 15 min y /api/picklog/learn a diario. Las dependencias se inyectan para probar sin red;
// picklogFromEnv arma las reales. Spec: docs/superpowers/specs/2026-11-03-registro-picks-design.md
import { createHash, timingSafeEqual } from 'node:crypto';
import { LEAGUES, leagueById } from '../public/leagues.js';
import { getGames } from './espn.mjs';
import { getPicks, getTennisGames, tennisDay } from './markets.mjs';
import { setDone } from './tennis.mjs';
import { learnModel, currentModel, binsOf, sameVersion, versionOf, LEARN } from './learn.mjs';
import { dbFromEnv } from './db.mjs';
import { loadReads } from './betano-read.mjs';
import { gameFor, priceFor } from '../public/betano.js';
import { fairPower } from './book.mjs';
import { price } from './pricing.mjs';

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const FREEZE_MS = 3 * HOUR; // se congela desde 3 h antes del inicio; la última foto antes del inicio gana
export const SETTLE_AFTER_MS = 2 * HOUR;
export const VOID_AFTER_MS = 3 * DAY;
export const BACKFILL_DAYS = 120;
export const BACKFILL_STEPS = 8; // días por tick: el relleno no puede ir en ráfagas (ESPN responde 403 a las ráfagas)
export const BUDGET_MS = 40_000; // del tick, contra los 60 s de Vercel
const PICKS_TIMEOUT_MS = 50_000;

// Día en Colombia (UTC−5, sin horario de verano): 'YYYY-MM-DD' y 'YYYYMMDD' (el parámetro dates de ESPN).
export const dayOf = (ms) => new Date(ms - 5 * HOUR).toISOString().slice(0, 10);
const ymd = (ms) => dayOf(ms).replaceAll('-', '');
const msOf = (date) => Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T12:00:00-05:00`);
const r4 = (x) => Math.round(x * 1e4) / 1e4;

// ---------- calificar ----------
const VOID_NAME = /POSTPONED|CANCELED|CANCELLED|SUSPENDED|ABANDONED|FORFEIT/;
// Fútbol: los mercados son a 90 minutos y el scoreboard trae el marcador con la prórroga. A penales sin prórroga
// (Libertadores y finales de la BetPlay a dos partidos) el marcador es el de los 90 y se califica tal cual. Con prórroga
// (o sin saberlo, aet null) se califica con el marcador a los 90' (r.reg, de los goles de ESPN: regOf en lib/espn.mjs).
// Sin él, un partido único que va a prórroga fue empate a los 90': se califican los mercados de resultado y los de
// goles se anulan. En la vuelta de una eliminatoria (r.leg 2) la prórroga sale del global, no de un empate: todo nulo.
const extraTime = (r) => /FINAL_AET/.test(r.name ?? '') || (/FINAL_PEN/.test(r.name ?? '') && r.aet !== false);
const TOTALS = { ou: 1, ou_sets: 1, ou_games: 1, ou_set1: 1 };
const sum = (xs) => xs.reduce((s, v) => s + v, 0);

// Margen desde el lado 0 (Local/A/Más/Sí) o el propio: > 0 ganó por eso, < 0 perdió, 0 devolvió. null: no se califica.
function marginOf({ sport, market, side, line }, r) {
  const total = (t) => (side ? line - t : t - line);
  const diff = (d) => (side ? -d : d);
  if (sport === 'tennis') {
    const s1 = r.sets[0], a = r.sets.filter((s) => s[0] > s[1]).length, b = r.sets.length - a;
    const ga = sum(r.sets.map((s) => s[0])), gb = sum(r.sets.map((s) => s[1]));
    return { ml: diff(a - b), first_set: diff(s1[0] - s1[1]), games_hcp: diff(ga - gb) + line, ou_sets: total(r.sets.length),
      ou_games: total(ga + gb), ou_set1: total(s1[0] + s1[1]) }[market] ?? null;
  }
  const d = r.home - r.away;
  if (market in TOTALS) return total(r.home + r.away);
  if (market === 'ou_home' || market === 'ou_away') return total(market === 'ou_home' ? r.home : r.away);
  const both = r.home > 0 && r.away > 0;
  return {
    '1x2': [d || -1, d === 0 ? 1 : -Math.abs(d), -d || -1][side], // con empate, Local y Visitante pierden por 1 gol (no devuelven)
    dc: [d + 0.5, Math.abs(d) - 0.5, -d + 0.5][side],
    dnb: diff(d),
    btts: side ? (both ? -Math.min(r.home, r.away) : 1) : (both ? 1 : -[r.home, r.away].filter((v) => v === 0).length),
    ml: diff(d),
    spread: diff(d) + line,
  }[market] ?? null;
}

const DRAW_MARKETS = new Set(['1x2', 'dc', 'dnb']); // se deciden con saber que a los 90' iban empatados
// Retiro en tenis: lo ya decidido se paga (regla de las casas) y el resto se anula. Decidido: los mercados del primer
// set si ese set terminó, y el total de games si lo jugado ya pasó la línea (el Más ganó y el Menos perdió).
const decidedOnRetire = ({ market, line }, r) => {
  const s1 = r.sets?.[0];
  if (market === 'first_set' || market === 'ou_set1') return Boolean(s1 && setDone(s1));
  return market === 'ou_games' && line != null && sum((r.sets ?? []).map((s) => s[0] + s[1])) > line;
};

// [motivo de la anulación | null, resultado con el que se califica].
const SIN_RESULTADO = 'La fuente no dio el resultado';
function voidOf(pick, r) {
  const { sport } = pick;
  if (sport === 'tennis') {
    if (r.retired) return [decidedOnRetire(pick, r) ? null : 'Retiro o walkover: anulada', r];
    return [!r.winner || !r.sets?.length ? SIN_RESULTADO : null, r];
  }
  if (VOID_NAME.test(r.name ?? '')) return ['Partido aplazado o cancelado', r];
  if (!Number.isFinite(r.home) || !Number.isFinite(r.away)) return [SIN_RESULTADO, r];
  if (sport === 'soccer' && extraTime(r)) {
    if (Array.isArray(r.reg) && r.reg.every(Number.isFinite)) return [null, { ...r, home: r.reg[0], away: r.reg[1] }];
    if (DRAW_MARKETS.has(pick.market) && r.leg !== 2) return [null, { ...r, home: 0, away: 0 }]; // empate a los 90', goles sin saber
    return ['Fue a prórroga: los mercados son a 90 minutos', r];
  }
  return [null, r];
}

// r: { home, away, name, aet, reg, leg } (goles o puntos; status.name, aet, reg y leg de ESPN) o { sets, winner, retired } en tenis.
export function gradePick(pick, res) {
  pick = { ...pick, line: pick.line == null ? null : Number(pick.line) };
  const [why, r] = voidOf(pick, res);
  if (why) return { status: 'nula', margin: null, reason: why };
  const margin = marginOf(pick, r);
  if (!Number.isFinite(margin)) return { status: 'nula', margin: null, reason: 'Mercado sin calificación' };
  if (margin === 0) return { status: 'nula', margin, reason: 'Devuelta: quedó justo en la línea' };
  return { status: margin > 0 ? 'ganada' : 'perdida', margin, reason: null };
}

export const scoreOf = (r) => (r.sets?.length ? r.sets.map((s) => `${s[0]}-${s[1]}`).join(' ')
  : Number.isFinite(r.home) && Number.isFinite(r.away) ? `${r.home}-${r.away}` : null);

// El marcador con el que se calificó: en fútbol, el de los 90 minutos (sin la prórroga); ninguno si no se jugó o si fue a
// prórroga y ESPN no dijo cómo iba. Con el de la prórroga, una jugada bien calificada parecía mal calificada.
export function marcadorDe(sport, r) {
  if (sport === 'tennis') return r.winner || r.retired ? scoreOf(r) : null;
  if (VOID_NAME.test(r.name ?? '')) return null;
  if (sport !== 'soccer' || !extraTime(r)) return scoreOf(r);
  return Array.isArray(r.reg) && r.reg.every(Number.isFinite) ? `${r.reg[0]}-${r.reg[1]}` : null;
}

const SET_MARKETS = new Set(['ml', 'ou_sets']); // en tenis se miden en sets; los demás en games
// Una frase por pick perdido: por poco o lejos, y las señales raras que tenía.
export function reasonOf({ sport, market, x }, margin) {
  const miss = Math.ceil(Math.abs(margin)); // goles, puntos, sets o games que faltaron para ganarlo
  const [near, one, many] = sport === 'soccer' ? [1, 'gol', 'goles'] : sport === 'basketball' ? [5, 'punto', 'puntos']
    : sport === 'tabletennis' || SET_MARKETS.has(market) ? [1, 'set', 'sets'] : [2, 'game', 'games'];
  const parts = [miss <= near ? `Se perdió por poco (por ${miss} ${miss === 1 ? one : many})` : 'Resultado lejos de lo esperado'];
  if ((x?.few ?? 0) >= 0.5) parts.push('inicio de temporada: pocos partidos para medir');
  if ((x?.abs ?? 0) >= 0.4) parts.push('bajas importantes');
  return parts.join('; ');
}

const graded = (row, r, now) => {
  const g = gradePick(row, r);
  return { ...row, status: g.status, margin: g.margin, score: marcadorDe(row.sport, r), reason: g.status === 'perdida' ? reasonOf(row, g.margin) : g.reason,
    settledAt: new Date(now).toISOString() };
};

// ---------- filas ----------
// Todas con las mismas claves (PostgREST lo exige en un insert de varias filas).
const rowOf = (lg, date, game, x, p, source) => ({
  id: `${lg.id}:${game.id}:${p.market}`, source, league: lg.id, sport: lg.sport, gameId: game.id, espnDate: date, gameStart: game.start,
  home: game.home?.name ?? null, away: game.away?.name ?? null, market: p.market, label: p.label, name: p.name, side: p.side,
  line: p.line ?? null, pRaw: p.raw ?? p.p, p: p.p, minOdds: p.minOdds,
  // pm: la p del modelo solo en un pick cotizado con la línea. Va en x (jsonb), sin columna nueva, para medir applyLine.
  // po: lo que decía la casa al abrir, para medir si vale la pena ir contra el movimiento (scripts/lineas-lab.mjs).
  x: { ...x, ...(x?.mkt && p.pModel != null && { pm: r4(p.pModel) }), ...(x?.mkt && p.pOpen != null && { po: r4(p.pOpen) }) }, featured: Boolean(p.featured),
  // Cuota de Betano al congelar y su ventaja con esa p; null sin lectura fresca (y en el relleno).
  betanoOdds: p.betano ?? null, betanoEdge: p.edge == null ? null : r4(p.edge),
  closeOdds: null, clv: null, // se llenan al cerrar (withClose)
  // Pendiente otra vez: un partido aplazado (nula) que ESPN reprograma con el mismo id se vuelve a jugar y a calificar.
  status: 'pendiente', margin: null, score: null, reason: null, settledAt: null,
});
const gradable = (p) => Number.isInteger(p.side) && p.side >= 0; // una respuesta vieja de la CDN, sin side, no se guarda

// ---------- valor contra el cierre (CLV) ----------
// betano_history guarda una fila cada vez que cambian las cuotas, con la hora desde la que rigen. take: la cuota de la
// selección cuando el pick entró al registro (FREEZE_MS antes del inicio); close: la última antes del inicio. La cuota
// guardada en el pick no sirve de entrada: el tick la vuelve a fotografiar hasta el inicio, así que ya es casi el cierre.
// null si falta alguna de las dos o Betano no tenía esa selección. Si las dos salen de la misma fila del historial, la
// cuota no cambió: es un CLV 0 de verdad solo si reads (betano_read: la última lectura de cada partido) dice que se volvió
// a leer entre la toma y el inicio; si no, no se sabe el cierre y va null. pTake y pClose: la p sin margen de Betano (por potencias, como lo carga: docs/betano-audit.md) en
// cada momento, o null si el mercado no se puede completar (falta el otro lado).
export const closeOf = (row, history, reads) => { const c = closing(row, history, reads); return c?.take && c.close ? { take: c.take, close: c.close } : null; };
// Las selecciones que completan el mercado del pick, la suya primero; null si no suman 1.
function rivals(market, name, line) {
  const other = { Local: 'Visitante', Visitante: 'Local', A: 'B', B: 'A', Más: 'Menos', Menos: 'Más', Sí: 'No', No: 'Sí' }[name];
  if (market === '1x2') return ['Local', 'Empate', 'Visitante'].includes(name) ? [name, ...['Local', 'Empate', 'Visitante'].filter((n) => n !== name)].map((n) => ({ name: n })) : null;
  if (!other || market === 'dc') return null;
  const sign = ['spread', 'ah', 'games_hcp'].includes(market) ? -1 : 1; // en un hándicap el otro lado lleva la línea contraria
  return [{ name, line: line ?? undefined }, { name: other, line: line == null ? undefined : sign * line }];
}
const equipos = (row) => ({ start: row.gameStart, home: { name: row.home }, away: { name: row.away } });
// ¿Se leyó Betano en las 3 h antes del inicio? Una lectura ya empezado no dice nada del cierre.
function releido(row, reads) {
  const start = Date.parse(row.gameStart), hit = gameFor({ games: (reads ?? []).map((r) => ({ ...r.game, at: Date.parse(r.readAt) })) }, equipos(row));
  return hit?.g.at > start - FREEZE_MS && hit.g.at <= start;
}
/** La cuota de la selección que regía al empezar, si Betano se leyó en las 3 h antes; null si no se sabe. */
export function closeAt(row, history, reads = []) { const c = cuotas(row, history, reads).cierre; return c?.odds ? c : null; }
export function closing(row, history, reads = []) {
  const { take, cierre } = cuotas(row, history, reads);
  return take && cierre ? { take: take.odds, close: cierre.odds, pTake: take.p, pClose: cierre.p } : null;
}
const DOBLE = { 'Local o empate': [0, 1], 'Local o visitante': [0, 2], 'Empate o visitante': [1, 2] };
function cuotas(row, history, reads) {
  const start = Date.parse(row.gameStart);
  // En tenis el pick guarda el nombre del jugador; priceFor lee el lado como A o B.
  const name = row.sport === 'tennis' && (row.side === 0 || row.side === 1) && !/^(Más|Menos)$/.test(row.name) ? 'AB'[row.side] : row.name;
  const at = (ms) => {
    const last = new Map(); // por partido de Betano, la cuota que regía en ms
    for (const h of history) {
      const t = Date.parse(h.readAt);
      if (t <= ms && !(last.get(h.key)?.t > t)) last.set(h.key, { t, game: h.game });
    }
    const hit = gameFor({ games: [...last.values()].map((x) => x.game) }, equipos(row));
    const odds = priceFor(hit, { key: row.market }, { name, line: row.line ?? undefined }) ?? null;
    const all = odds && rivals(row.market, name, row.line)?.map((s) => priceFor(hit, { key: row.market }, s));
    // La doble oportunidad no suma 1 y la lectura de Betano casi nunca la trae: su p es la de los dos resultados que cubre, con
    // el 1X2 de la misma lectura. Sin su cuota (odds null) hay p del cierre, pero no CLV en plata.
    const cubre = row.market === 'dc' && hit ? DOBLE[name] : null, tres = cubre ? ['Local', 'Empate', 'Visitante'].map((n) => priceFor(hit, { key: '1x2' }, { name: n })) : null;
    const doble = tres?.every((o) => o > 1) ? sum(fairPower(tres).filter((_, i) => cubre.includes(i))) : null;
    // t: desde cuándo rige la fila de ese partido de Betano.
    return (odds || doble) && { odds, t: [...last.values()].find((x) => x.game === hit.g)?.t, p: doble != null ? r4(doble) : all?.every((o) => o > 1) ? r4(fairPower(all)[0]) : null };
  };
  const take = at(start - FREEZE_MS), close = at(start - 1);
  return { take, cierre: close && (close.t > start - FREEZE_MS || releido(row, reads)) ? close : null };
}
// clv = take / close − 1: positivo si al entrar el pick Betano pagaba más que al cierre. Solo picks que tuvieron cuota
// de Betano. Un historial caído o sin la tabla no frena el cierre: quedan en null. La p sin margen de la toma y del cierre
// van en x (pt, pc: jsonb, sin columna nueva): el CLV en probabilidad es pc − pt y no arrastra el margen de Betano.
async function withClose(db, done) {
  const need = done.filter((r) => (r.betanoOdds != null || r.market === 'dc') && r.status !== 'nula');
  if (!need.length || !db.betanoCloses) return done;
  const t = need.map((r) => Date.parse(r.gameStart));
  const desde = new Date(Math.min(...t) - 12 * HOUR).toISOString(), hasta = new Date(Math.max(...t) + 12 * HOUR).toISOString();
  const sinDato = (err) => {
    console.error('picklog: sin historial de Betano para el cierre:', err.message);
    return [];
  };
  const [history, reads] = await Promise.all([db.betanoCloses(desde, hasta, new Date(Math.max(...t)).toISOString()).catch(sinDato), db.betanoReads?.(desde, hasta).catch(sinDato) ?? []]);
  return done.map((r) => {
    const c = need.includes(r) ? closing(r, history, reads) : null;
    return c ? { ...r, closeOdds: c.close, clv: c.take && c.close ? r4(c.take / c.close - 1) : null, ...(c.pTake != null && c.pClose != null && { x: { ...r.x, pt: c.pTake, pc: c.pClose } }) } : r;
  });
}

// ---------- el tick ----------
// Congelar: ligas y fechas con partidos en pre que empiezan en menos de 3 h. Cada una pide sus picks aparte y en paralelo.
async function freeze(deps, now) {
  const dates = [...new Set([ymd(now), ymd(now + DAY)])];
  const boards = await Promise.all(LEAGUES.flatMap((lg) => dates.map(async (date) => ({ lg, date, games: await deps.games(lg, date).catch(() => []) }))));
  const due = boards.map((b) => ({ ...b, games: b.games.filter((g) => g.status?.state === 'pre' && Date.parse(g.start) > now && Date.parse(g.start) - now <= FREEZE_MS) }))
    .filter((b) => b.games.length);
  const counts = await Promise.all(due.map(async ({ lg, date, games }) => {
    try {
      const { data } = await deps.picks(lg, date);
      let n = 0;
      for (const g of games) {
        const item = data?.find((d) => d.gameId === g.id);
        if (!item) continue;
        // x.in: lo que entró en la cuenta (lib/markets.mjs → rehace). Es lo mismo para todo el partido: va en un solo pick.
        const rows = item.picks.filter(gradable).map((p, i) => rowOf(lg, date, g, i || !item.entradas ? item.x : { ...item.x, in: item.entradas }, p, 'live'));
        if (!rows.length) continue; // foto vieja de la CDN, sin side: borrar con ella dejaría el partido sin picks
        await deps.db.upsertPicks(rows);
        await deps.db.dropMissing(lg.id, g.id, rows.map((r) => r.id));
        n += rows.length;
      }
      return n;
    } catch (err) {
      console.error('picklog: no se congeló', lg.id, date, err.message);
      return 0;
    }
  }));
  return sum(counts);
}

// Cerrar: pendientes que empezaron hace más de 2 h, un scoreboard por liga y fecha de ESPN.
async function settle(deps, now, left) {
  const groups = new Map();
  for (const row of await deps.db.pendingPicks(new Date(now - SETTLE_AFTER_MS).toISOString())) {
    const key = `${row.league}|${row.espnDate}`;
    (groups.get(key) ?? groups.set(key, []).get(key)).push(row);
  }
  let n = 0;
  for (const rows of groups.values()) {
    if (!left()) break;
    const lg = leagueById(rows[0].league);
    let results;
    try {
      results = lg ? await deps.results(lg, rows[0].espnDate) : new Map();
    } catch (err) {
      console.error('picklog: no se cerró', rows[0].league, rows[0].espnDate, err.message);
      continue; // ESPN caído no es "sin resultado": nunca anula, se reintenta en el próximo tick
    }
    const done = rows.map((row) => (results.has(row.gameId) ? graded(row, results.get(row.gameId), now)
      : now - Date.parse(row.gameStart) > VOID_AFTER_MS ? { ...row, status: 'nula', margin: null, score: null, reason: SIN_RESULTADO, settledAt: new Date(now).toISOString() }
        : null)).filter(Boolean);
    if (done.length) await deps.db.upsertPicks(await withClose(deps.db, done));
    n += done.length;
  }
  return n;
}

// Relleno sombra: picks del modelo solo (sin línea de casa ni lo aprendido) de partidos ya jugados, ya calificados, solo
// para aprender (source 'shadow', nunca en el registro público). El id lleva la versión del modelo base
// ('<liga>:<partido>:<mercado>:s<versión>'): al subir MODEL_V (lib/learn.mjs) las filas nuevas no chocan con las viejas y
// la historia se rehace sola. Reemplaza al relleno de una pasada ('backfill', ids sin versión), cuyas filas se siguen
// leyendo. El cursor va en pick_state.backfill.shadow (las claves viejas del estado no se tocan):
//   cov: { liga: versión } con pasada completa hecha; done: último día ('YYYYMMDD') con la pasada diaria hecha;
//   pass: la pasada en curso { full, ids, vs, i, day, from, until, fails }.
// Pasada completa (120 días hacia atrás): ligas sin cov o con cov de otra versión, o sea la primera vez, las ligas que
// se agregan después (con su ventana contada desde su alta, no desde el primer relleno) y las de un deporte cuya
// versión subió; estas últimas primero, que son las que se quedaron sin historia. Pasada diaria: todas las ligas, de
// ayer hasta el día siguiente a done. Una liga entera y después la siguiente, un día por paso y hasta BACKFILL_STEPS
// por tick: cada tick reusa los calendarios de ESPN que ya bajó y no va en ráfagas.
export const SHADOW_LAG_MS = 6 * HOUR; // «ayer» cuenta desde las 06:00 de Colombia: antes puede faltar algún resultado
// El tenis de mesa no se rellena hacia atrás: no se guarda el precio de los partidos viejos.
const CON_RELLENO = LEAGUES.filter((l) => l.sport !== 'tabletennis');
const needOf = (sh) => CON_RELLENO.filter((l) => sh.cov?.[l.id] !== versionOf(l.sport)).sort((x, y) => versionOf(y.sport) - versionOf(x.sport));
function nextPass(sh, now) {
  const target = ymd(now - DAY - SHADOW_LAG_MS), floor = ymd(now - BACKFILL_DAYS * DAY), need = needOf(sh);
  const pass = (extra) => ({ i: 0, day: target, from: target, fails: 0, ...extra });
  if (need.length) return pass({ full: true, ids: need.map((l) => l.id), vs: Object.fromEntries(need.map((l) => [l.id, versionOf(l.sport)])), until: floor });
  if (sh.done >= target) return null;
  const until = sh.done ? ymd(msOf(sh.done) + DAY) : target;
  return pass({ full: false, ids: CON_RELLENO.map((l) => l.id), until: until > floor ? until : floor });
}
const stepPass = (p) => (p.day > p.until ? { ...p, day: ymd(msOf(p.day) - DAY), fails: 0 } : { ...p, i: p.i + 1, day: p.from, fails: 0 });
// Paso dado: si la pasada terminó, se anota (cov de sus ligas con la versión con la que empezó; done) y se suelta.
function afterStep(sh, p) {
  if (p.i < p.ids.length) return { ...sh, pass: p };
  const { pass: _, ...rest } = sh;
  return p.full ? { ...rest, cov: { ...sh.cov, ...p.vs }, done: sh.done ?? p.from } : { ...rest, done: p.from };
}
async function shadow(deps, now, left) {
  const st = (await deps.db.getState()) ?? {};
  let sh = st.shadow ?? {}, n = 0;
  const save = () => deps.db.setState({ ...st, shadow: sh });
  for (let step = 0; step < BACKFILL_STEPS && left(); step++) {
    // Una pasada diaria cede ante una completa pendiente (versión nueva o liga nueva); done no avanzó, así que se rehace.
    if (!sh.pass || (!sh.pass.full && needOf(sh).length)) {
      const pass = nextPass(sh, now);
      if (!pass) break;
      sh = { ...sh, pass };
    }
    const p = sh.pass, lg = leagueById(p.ids[p.i]);
    if (!lg) { // liga que ya no existe
      sh = afterStep(sh, { ...p, i: p.i + 1, day: p.from, fails: 0 });
      await save();
      continue;
    }
    try {
      const [{ data }, games, results] = await Promise.all([deps.pastPicks(lg, p.day), deps.games(lg, p.day), deps.results(lg, p.day)]);
      const rows = [];
      for (const item of data ?? []) {
        const g = games.find((x) => x.id === item.gameId);
        if (!g || !results.has(item.gameId)) continue;
        for (const pk of item.picks.filter(gradable)) {
          rows.push(graded({ ...rowOf(lg, p.day, g, item.x, pk, 'shadow'), id: `${lg.id}:${g.id}:${pk.market}:s${versionOf(lg.sport)}` }, results.get(item.gameId), now));
        }
      }
      await deps.db.insertPicks(rows); // ignora los ids que ya están: repetir un paso no duplica
      n += rows.length;
      sh = afterStep(sh, stepPass(p));
    } catch (err) {
      // ESPN o Supabase caídos: se reintenta en el próximo tick; a las 3 fallas seguidas ese paso se salta.
      console.error('picklog: relleno', lg.id, p.day, err.message);
      sh = p.fails + 1 >= 3 ? afterStep(sh, stepPass(p)) : { ...sh, pass: { ...p, fails: p.fails + 1 } };
      await save();
      break;
    }
    await save();
  }
  return n;
}

// Alarma de lecturas de Betano. games: los de loadReads ({ t: inicio, at: cuándo se leyó }). Avisa si hay partidos de hoy
// (día de Colombia) por jugar y la lectura más reciente tiene más de 8 h: el lector se cayó y las cuotas ya no salen.
// shortcut: solo un console.warn en el log del servidor y solo ve partidos que alguna vez se leyeron (con el lector
// caído más de 7 días o nunca corrido no hay filas y no avisa); pasar a push o a una tabla si el aviso no se mira.
export const STALE_READS_MS = 8 * HOUR;
export function staleReads(games, now = Date.now()) {
  const today = (games ?? []).filter((g) => g.t > now && dayOf(g.t) === dayOf(now)).length;
  const last = Math.max(...(games ?? []).map((g) => g.at).filter(Number.isFinite));
  return today && now - last > STALE_READS_MS ? `betano-alerta: ${today} partidos de hoy por jugar y la última lectura es de hace ${Math.round((now - last) / HOUR)} h` : null;
}

export async function runTick(deps, { now = Date.now(), budgetMs = BUDGET_MS } = {}) {
  const start = Date.now(), left = () => Date.now() - start < budgetMs;
  const stale = staleReads((await deps.reads?.())?.games, now);
  if (stale) console.warn(stale);
  const frozen = await freeze(deps, now);
  const settled = await settle(deps, now, left);
  const backfilled = left() ? await shadow(deps, now, left) : 0;
  return { frozen, settled, backfilled, ms: Date.now() - start };
}

// ---------- aprender ----------
const SOURCE_RANK = { live: 3, shadow: 2, backfill: 1 };
export async function runLearn({ db }, { now = Date.now() } = {}) {
  const since = new Date(now - LEARN.days * DAY).toISOString();
  const bySport = {}, lines = {}, bins = {}, binsBase = {};
  const won = (r) => r.status === 'ganada';
  for (const sport of new Set(CON_RELLENO.map((l) => l.sport))) { // en tenis de mesa la p es la del mercado: no hay nada que corregir
    // Solo las filas de la versión vigente del modelo base (x.v): las de otra versión miden a otro modelo. Las ligas de
    // otra fuente (src: Euroliga y EuroCup) quedan fuera: tienen otras constantes y getPicks no les aplica ni lo
    // aprendido ni el acierto del registro, así que solo torcerían los de la NBA y la WNBA.
    const rows = (await db.rowsSince({ since, sport, settled: true, select: 'league,game_id,source,market,side,p_raw,p,x,status,game_start' }))
      .filter((r) => sameVersion(sport, r.x?.v) && !leagueById(r.league)?.src);
    // Los cotizados con la línea de la casa (x.mkt) no entran: lo aprendido corrige al modelo solo y no se les aplica.
    // Un pick por partido y mercado: el que se mostró antes que su copia del relleno sombra, y esta antes que la del viejo.
    const best = new Map(), loose = [];
    for (const r of rows.filter((x) => !x.x?.mkt)) {
      const key = r.gameId == null ? null : `${r.league}:${r.gameId}:${r.market}`, old = best.get(key);
      if (key == null) loose.push(r);
      else if (!old || (SOURCE_RANK[r.source] ?? 0) > (SOURCE_RANK[old.source] ?? 0)) best.set(key, r);
    }
    bySport[sport] = [...best.values(), ...loose].map((r) => ({ league: r.league, market: r.market, side: r.side, pRaw: Number(r.pRaw), x: r.x ?? {}, won: won(r), gameStart: r.gameStart, gameId: r.gameId, ...(r.x?.pc != null && { pCierre: Number(r.x.pc) }) }));
    // Los cotizados con línea y con la p del modelo solo (x.pm): se ajustan y se miden cada noche aparte (fitLineSport). Con
    // LINE.on en false el resultado solo se guarda en pick_model.lines: no cambia ningún pick.
    lines[sport] = rows.filter((r) => r.x?.mkt && r.x.pm != null && (r.source ?? 'live') === 'live')
      .map((r) => ({ league: r.league, market: r.market, side: r.side, pRaw: Number(r.pRaw), pModel: Number(r.x.pm), won: won(r), gameStart: r.gameStart, gameId: r.gameId }));
    // El acierto histórico que se muestra junto a cada pick: solo lo que se mostró (live), con línea o sin ella, por la
    // p mostrada. Con el relleno mezclado (la gran mayoría de las filas) medía al modelo solo, no al registro.
    bins[sport] = binsOf(rows.filter((r) => (r.source ?? 'live') === 'live').map((r) => ({ market: r.market, p: Number(r.p ?? r.pRaw), won: won(r) })));
    // Aparte, el del modelo solo en los rellenos (por p_raw): no se muestra, queda en el modelo para comparar.
    binsBase[sport] = binsOf(rows.filter((r) => (r.source ?? 'live') !== 'live').map((r) => ({ market: r.market, p: Number(r.pRaw), won: won(r) })));
  }
  // La ficha de cada deporte sigue desde la de anoche (vigila). Si la base no responde aquí, se corta: volver a 1 borraría lo acumulado.
  const vigia = (await db.latestModel?.())?.vigia ?? {};
  const model = { ...learnModel(bySport, { now, bins, lines, vigia }), binsBase };
  await db.saveModel(model);
  return Object.fromEntries(Object.entries(model.sports).map(([s, m]) => [s, { status: m.status, n: m.n, llBase: m.llBase ?? null, llModel: m.llModel ?? null }]));
}

// ---------- registro público ----------
const tally = (rows) => {
  const won = rows.filter((r) => r.status === 'ganada').length, lost = rows.filter((r) => r.status === 'perdida').length;
  const closed = rows.filter((r) => r.status === 'ganada' || r.status === 'perdida');
  const clvs = rows.map((r) => r.clv).filter((v) => v != null).map(Number);
  return { won, lost, voided: rows.filter((r) => r.status === 'nula').length, clv: clvs.length ? r4(sum(clvs) / clvs.length) : null, clvN: clvs.length,
    promised: closed.length ? r4(sum(closed.map((r) => Number(r.p))) / closed.length) : null, hit: closed.length ? r4(won / closed.length) : null };
};

// rows: filas live de la liga (31 días); model: el último pick_model. Solo los picks del partido cuentan en el "7 de 10".
export function recordOf(rows, model, league, now = Date.now()) {
  const live = rows.filter((r) => r.source === 'live');
  const dayKey = (r) => dayOf(Date.parse(r.gameStart));
  const since = live.length ? dayOf(Math.min(...live.map((r) => Date.parse(r.gameStart)))) : null;
  const featured = live.filter((r) => r.featured);
  const today = dayOf(now), week = dayOf(now - 7 * DAY);
  const last = [...new Set(featured.filter((r) => r.status !== 'pendiente').map(dayKey))].filter((d) => d < today && d >= week).sort().at(-1) ?? null;
  const within = (rs, days) => rs.filter((r) => Date.parse(r.gameStart) >= now - days * DAY);
  const shown = within(live.filter((r) => Number(r.p) >= 0.5), 30);
  const byMarket = new Map();
  for (const r of shown) (byMarket.get(r.market) ?? byMarket.set(r.market, []).get(r.market)).push(r);
  const s = model?.sports?.[leagueById(league)?.sport];
  return {
    since,
    day: last && { date: last, yesterday: last === dayOf(now - DAY), picks: featured.filter((r) => dayKey(r) === last).sort((a, b) => a.gameStart.localeCompare(b.gameStart))
      .map((r) => ({ home: r.home, away: r.away, market: r.market, label: r.label, name: r.name, line: r.line, p: Number(r.p), status: r.status, score: r.score, reason: r.reason })) },
    windows: [7, 30].map((days) => ({ days, ...tally(within(featured, days)) })),
    all: { days: 30, ...tally(shown) },
    markets: [...byMarket].map(([market, rs]) => ({ market, ...tally(rs) })).map(({ market, won, lost, promised, hit }) => ({ market, n: won + lost, promised, hit }))
      .filter((m) => m.n).sort((a, b) => b.n - a.n),
    model: s ? { at: model.at, status: s.status, n: s.n, nTest: s.nTest, llBase: s.llBase ?? null, llModel: s.llModel ?? null } : null,
  };
}

/** Los partidos terminados de una respuesta de getPicks, con lo que se dijo antes de empezar (pick_log) en vez del recálculo
 *  sin la línea de la casa, que nadie vio. Sin fila guardada no se dijo nada: sale vacío. */
export async function conLoDicho(db, league, data) {
  const ids = data.filter((g) => g.fin).map((g) => String(g.gameId));
  if (!ids.length) return data;
  const filas = Map.groupBy(await db.picksDe(league, ids), (r) => String(r.gameId));
  return data.map((g) => (!g.fin ? g : { ...g, x: filas.get(String(g.gameId))?.[0].x ?? {}, picks: (filas.get(String(g.gameId)) ?? []).map((r) => {
    const p = Number(r.p);
    return { market: r.market, label: r.label, name: r.name, line: r.line == null ? null : Number(r.line), side: r.side, raw: Number(r.pRaw), p, fair: price(p).fair,
      minOdds: Number(r.minOdds), record: null, status: r.status, score: r.score, ...(r.featured && { featured: true }) };
  }).sort((a, b) => b.p - a.p) }));
}

export async function getRecord(db, league, { now = Date.now() } = {}) {
  const [rows, model] = await Promise.all([db.rowsSince({ since: new Date(now - 31 * DAY).toISOString(), league, source: 'live' }), db.latestModel().catch(() => null)]);
  return recordOf(rows, model, league, now);
}

// ---------- dependencias reales ----------
export const sameSecret = (a, b) => {
  const h = (s) => createHash('sha256').update(String(s ?? '')).digest();
  return Boolean(a && b) && timingSafeEqual(h(a), h(b));
};

// Resultados terminados de una liga y fecha de ESPN. Tenis: ese día y el siguiente (la lluvia corre partidos).
export async function resultsOf(lg, date) {
  if (lg.sport === 'tennis') {
    const days = [date, ymd(msOf(date) + DAY)].map((d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`);
    const ms = (await Promise.all(days.map((d) => tennisDay(lg.id, d)))).flat(); // una caída lanza: settle y backfill reintentan, no anulan
    return new Map(ms.filter((m) => m.state === 'post').map((m) => [m.id, { sets: m.sets, winner: m.winner, retired: m.retired }]));
  }
  const games = await getGames(lg.id, date);
  // STATUS_UNKNOWN (tenis de mesa): ya debió terminar y la fuente no lo ha dicho; se espera, no se anula.
  return new Map(games.filter((g) => g.status?.state === 'post' && g.status.name !== 'STATUS_UNKNOWN').map((g) => [g.id, { home: g.home?.score, away: g.away?.score, name: g.status.name, aet: g.status.aet,
    ...(g.status.reg !== undefined && { reg: g.status.reg, leg: g.status.leg }) }]));
}

// Lo que sirve la CDN en producción (lo que ve la gente): los mismos parámetros en el mismo orden que la vista.
// todo=1 con el secreto: también la jugada estrella, que a los demás les sale oculta. El registro las cuenta todas.
async function servedPicks(host, lg, date, secret) {
  const res = await fetch(`https://${host}/api/picks?league=${lg.id}&date=${date}&todo=1`, { headers: { 'x-tick-secret': secret }, signal: AbortSignal.timeout(PICKS_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`/api/picks respondió ${res.status}`);
  return res.json();
}

export function picklogFromEnv(env = process.env) {
  const db = dbFromEnv(env);
  if (!db || !env.TRACK_TICK_SECRET) return null;
  const host = env.VERCEL_PROJECT_PRODUCTION_URL;
  const deps = {
    db,
    games: (lg, date) => (lg.sport === 'tennis' ? getTennisGames(lg.id, date) : getGames(lg.id, date)),
    results: resultsOf,
    picks: host ? (lg, date) => servedPicks(host, lg, date, env.TRACK_TICK_SECRET) : async (lg, date) => getPicks(lg.id, { date, model: await currentModel({ db }), book: await loadReads(db) }),
    reads: () => loadReads(db),
    pastPicks: (lg, date) => getPicks(lg.id, { date }),
  };
  return { secret: env.TRACK_TICK_SECRET, tick: () => runTick(deps), learn: () => runLearn(deps), record: (league) => getRecord(db, league) };
}

// Detalles finos de un partido: cómo le va a cada equipo por tramos (goles cada 15 minutos, puntos por cuarto) y según
// cómo va el marcador (marca primero, va ganando al descanso). Solo describe lo que pasó en sus últimos partidos: no
// toca ninguna probabilidad del modelo (un ajuste solo entra si un backtest lo aprueba, ver docs/architecture.md).
// Fuente: el scoreboard de ESPN de un año entero (fútbol: `details` con el minuto de cada gol y tarjeta) o de un mes
// (básquet: `linescores` por periodo). Todo lo que llega de ESPN es dato no confiable: solo ids, números y fechas.
import { fetchJson, getEvent, httpError, mapLimit, uniqueById, TTL } from './espn.mjs';
import { leagueById } from '../public/leagues.js';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports';
export const LAST_N = 20; // partidos por equipo
export const MAX_AGE_MS = 400 * 86_400_000; // nada de hace más de ~13 meses
export const BUCKETS = ['1-15', '16-30', '31-45', '46-60', '61-75', '76-90'];
const LATE = 5; // índice del tramo 76-90

const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (v == null || v === '' ? null : String(v));
const num = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const iso = (d) => {
  const t = Date.parse(d);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

// Partido terminado del scoreboard: ids, fecha y marcador. null si falta algo o no terminó (aplazados llegan 0-0).
function baseOf(ev) {
  const c = ev?.competitions?.[0];
  if (c?.status?.type?.completed !== true) return null;
  const side = (ha) => arr(c.competitors).find((x) => x?.homeAway === ha);
  const [h, a] = [side('home'), side('away')];
  const [homeId, awayId] = [str(h?.team?.id ?? h?.id), str(a?.team?.id ?? a?.id)];
  const [hs, as] = [num(h?.score), num(a?.score)];
  const date = iso(c.date ?? ev.date);
  if (!homeId || !awayId || hs == null || as == null || !date || ev.id == null) return null;
  return { c, h, a, row: { id: String(ev.id), date, homeId, awayId, score: [hs, as] } };
}

// ---------- fútbol ----------
// Minuto base de «45'+2'» = 45: el añadido cuenta en el tramo de su tiempo.
const minuteOf = (d) => {
  const m = parseInt(d?.clock?.displayValue, 10);
  return Number.isFinite(m) ? m : null;
};
export const bucketOf = (min) => Math.min(LATE, Math.max(0, Math.floor((min - 1) / 15)));

// Partidos con sus goles y tarjetas del tiempo reglamentario: goals/yellows/reds = [[minuto, lado]] con lado 0 local y
// 1 visitante. ESPN anota el autogol al equipo que suma. Si los goles listados no cuadran con el marcador final, el
// partido se descarta (como regOf en lib/espn.mjs): mejor un partido menos que un tramo equivocado. `score` queda a los 90'.
export function normSoccerYear(json) {
  const out = [];
  for (const ev of arr(json?.events)) {
    const b = baseOf(ev);
    if (!b) continue;
    const ids = [b.row.homeId, b.row.awayId];
    const events = arr(b.c.details).filter((d) => !d?.shootout).map((d) => ({ d, min: minuteOf(d), side: ids.indexOf(str(d?.team?.id)) }));
    const goals = events.filter((e) => e.d.scoringPlay);
    if (goals.some((e) => e.min == null || e.side < 0) || [0, 1].some((s) => goals.filter((e) => e.side === s).length !== b.row.score[s])) continue;
    const pick = (list) => list.filter((e) => e.min != null && e.side >= 0 && e.min <= 90).map((e) => [e.min, e.side]).sort((x, y) => x[0] - y[0]);
    const reg = pick(goals);
    out.push({
      ...b.row,
      score: [0, 1].map((s) => reg.filter((g) => g[1] === s).length),
      goals: reg,
      yellows: pick(events.filter((e) => e.d.yellowCard && !e.d.redCard)),
      reds: pick(events.filter((e) => e.d.redCard)),
    });
  }
  return out;
}

const wdl = () => ({ n: 0, w: 0, d: 0, l: 0 });
const add = (rec, gf, ga) => {
  rec.n++;
  rec[gf > ga ? 'w' : gf < ga ? 'l' : 'd']++;
};
const lastOf = (matches, teamId, n, now) => matches
  .filter((m) => (m.homeId === teamId || m.awayId === teamId) && now - Date.parse(m.date) <= MAX_AGE_MS && Date.parse(m.date) < now)
  .sort((x, y) => Date.parse(y.date) - Date.parse(x.date)).slice(0, n);

// Lo que hizo el equipo en sus últimos n partidos. Todo son conteos con su muestra, para que la vista diga «k de n».
export function soccerMicro(matches, teamId, { n = LAST_N, now = Date.now() } = {}) {
  const out = {
    teamId, n: 0, gf: BUCKETS.map(() => 0), ga: BUCKETS.map(() => 0), half: { gf: [0, 0], ga: [0, 0] },
    scoredFirst: wdl(), concededFirst: wdl(), goalless: 0, htLead: wdl(), htLevel: wdl(), htTrail: wdl(),
    lateFor: 0, lateAgainst: 0, bothHalves: 0, yellows: 0, yellowsHalf: [0, 0], reds: 0,
  };
  for (const m of lastOf(matches, teamId, n, now)) {
    const me = m.homeId === teamId ? 0 : 1;
    const [gf, ga] = [m.score[me], m.score[1 - me]];
    out.n++;
    const ht = [0, 0], mine = [0, 0];
    for (const [min, side] of m.goals) {
      const key = side === me ? 'gf' : 'ga', h = min <= 45 ? 0 : 1;
      out[key][bucketOf(min)]++;
      out.half[key][h]++;
      if (h === 0) ht[side === me ? 0 : 1]++;
      if (side === me) mine[h]++;
    }
    if (!m.goals.length) out.goalless++;
    else add(m.goals[0][1] === me ? out.scoredFirst : out.concededFirst, gf, ga);
    add(ht[0] > ht[1] ? out.htLead : ht[0] < ht[1] ? out.htTrail : out.htLevel, gf, ga);
    if (m.goals.some(([min, side]) => side === me && bucketOf(min) === LATE)) out.lateFor++;
    if (m.goals.some(([min, side]) => side !== me && bucketOf(min) === LATE)) out.lateAgainst++;
    if (mine[0] && mine[1]) out.bothHalves++;
    for (const [min, side] of m.yellows) if (side === me) { out.yellows++; out.yellowsHalf[min <= 45 ? 0 : 1]++; }
    out.reds += m.reds.filter(([, side]) => side === me).length;
  }
  return out;
}

// ---------- básquet ----------
// Puntos por periodo: q = [[local…], [visitante…]] con los cuatro cuartos y, si hubo, las prórrogas.
export function normBasketMonth(json) {
  const out = [];
  for (const ev of arr(json?.events)) {
    if (ev?.season?.type === 1) continue; // pretemporada
    const b = baseOf(ev);
    if (!b) continue;
    const q = [b.h, b.a].map((t) => arr(t.linescores).map((l) => num(l?.value)));
    if (q.some((l) => l.length < 4 || l.some((v) => v == null)) || q[0].length !== q[1].length) continue;
    if ([0, 1].some((s) => q[s].reduce((t, v) => t + v, 0) !== b.row.score[s])) continue; // parciales que no suman el final
    out.push({ ...b.row, q });
  }
  return out;
}

export function basketMicro(matches, teamId, { n = LAST_N, now = Date.now() } = {}) {
  const out = { teamId, n: 0, pf: [0, 0, 0, 0], pa: [0, 0, 0, 0], qWon: [0, 0, 0, 0], htLead: { n: 0, w: 0 }, htTrail: { n: 0, w: 0 }, ot: 0, secondHalf: 0 };
  for (const m of lastOf(matches, teamId, n, now)) {
    const me = m.homeId === teamId ? 0 : 1;
    const [mine, theirs] = [m.q[me], m.q[1 - me]];
    out.n++;
    for (let i = 0; i < 4; i++) {
      out.pf[i] += mine[i];
      out.pa[i] += theirs[i];
      if (mine[i] > theirs[i]) out.qWon[i]++;
    }
    const half = mine[0] + mine[1] - theirs[0] - theirs[1], won = m.score[me] > m.score[1 - me];
    if (half > 0) { out.htLead.n++; if (won) out.htLead.w++; }
    if (half < 0) { out.htTrail.n++; if (won) out.htTrail.w++; }
    if (mine[2] + mine[3] > theirs[2] + theirs[3]) out.secondHalf++;
    if (mine.length > 4) out.ot++;
  }
  return out;
}

// ---------- ESPN ----------
// Un año (o mes) de scoreboard pesa 300 KB–1 MB: se guarda ya reducido, 6 h, como los calendarios.
const memo = new Map(); // url -> { at, promise }
function reduced(url, norm) {
  const hit = memo.get(url);
  if (hit && Date.now() - hit.at < TTL.sched) return hit.promise;
  const promise = fetchJson(url, 0).then(norm);
  memo.set(url, { at: Date.now(), promise });
  promise.catch(() => memo.delete(url));
  return promise;
}
export const clearMicroCache = () => memo.clear(); // tests

const ym = (t) => { const d = new Date(t); return d.getUTCFullYear() * 100 + d.getUTCMonth() + 1; };
const MONTHS_BACK = 3; // básquet: el mes en curso y los tres anteriores dan 20+ partidos por equipo

// Detalles finos de los dos equipos de un partido. En las copas (lg.with) cuentan también los partidos de sus ligas:
// la copa sola deja dos o tres partidos por equipo. Una fuente que falla se salta; si fallan todas, 502.
export async function getMicro(league, id, { now = Date.now() } = {}) {
  const lg = leagueById(league);
  if (!lg?.espn || (lg.sport !== 'soccer' && lg.sport !== 'basketball')) throw httpError(400, 'Ruta no disponible para esta liga');
  const game = await getEvent(lg.id, id);
  const soccer = lg.sport === 'soccer';
  const year = new Date(now).getUTCFullYear();
  const periods = soccer ? [year, year - 1] : Array.from({ length: MONTHS_BACK + 1 }, (_, k) => { const d = new Date(now); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k); return ym(d); });
  const leagues = soccer ? [lg, ...arr(lg.with).map(leagueById).filter((l) => l?.espn && l.sport === 'soccer')] : [lg];
  const urls = leagues.flatMap((l) => periods.map((p) => `${SITE}/${l.sport}/${l.espn}/scoreboard?dates=${p}&limit=1000`));
  const got = await mapLimit(urls, 3, (url) => reduced(url, soccer ? normSoccerYear : normBasketMonth).catch(() => null));
  if (got.every((g) => !g)) throw httpError(502, 'ESPN no devolvió los partidos anteriores');
  const matches = uniqueById(got.filter(Boolean).flat());
  const cut = Math.min(now, Date.parse(game.start) || now); // un partido ya jugado se describe con lo de antes
  const micro = (teamId) => (soccer ? soccerMicro : basketMicro)(matches, String(teamId), { now: cut });
  return { gameId: game.id, sport: lg.sport, last: LAST_N, ...(soccer && { buckets: BUCKETS }), home: micro(game.home.id), away: micro(game.away.id) };
}

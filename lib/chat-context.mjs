// Lo que el asistente «aprende» con cada jornada: un resumen que se rehace solo (registro real de ayer y de hoy, acierto
// de 7 y 30 días por deporte y por mercado, estado del ajuste aprendido y destacados de hoy) y entra al contexto de cada
// conversación. No reentrena nada ni escribe en la base: una consulta de solo lectura y caché en memoria de 10 minutos.
import { leagueById } from '../public/leagues.js';
import { pickText } from '../public/picktext.js';
import { dayOf } from './picklog.mjs';
import { nowText, shortDay } from './chat-time.mjs';

const DAY = 86_400_000;
export const TTL_MS = 10 * 60_000;
export const MAX_CHARS = 4000; // ≈ 1.100 tokens: entra en cada mensaje, así que va corto
const WAIT_MS = 5000; // la primera vez el chat espera el resumen hasta aquí; si no llega, responde sin él
const RETRY_MS = 60_000; // tras un fallo no se reintenta en cada mensaje
const WINDOWS = [7, 30];

export const SPORT_NAMES = { soccer: 'Fútbol', basketball: 'Básquet', tennis: 'Tenis', tabletennis: 'Tenis de mesa' };
export const MARKET_NAMES = { '1x2': 'Resultado', dc: 'Doble oportunidad', dnb: 'Empate no válido', ou: 'Totales', btts: 'Ambos marcan', ml: 'Ganador', spread: 'Hándicap',
  ah: 'Hándicap asiático', aou: 'Total asiático', ou_home: 'Goles del local', ou_away: 'Goles del visitante', cs: 'Marcador exacto', cards: 'Tarjetas',
  qualify: 'Quién pasa la llave', ou_t1: 'Goles del primer tiempo', first_goal: 'Quién marca primero', wtn_home: 'Local gana sin que le marquen', wtn_away: 'Visitante gana sin que le marquen',
  sets: 'Resultado en sets', win_set: 'Gana un set', games_hcp: 'Hándicap de games', first_set: 'Primer set', ou_sets: 'Total de sets', ou_games: 'Total de games', ou_set1: 'Games del 1er set' };

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const pct = (p) => `${Math.round(p * 100)} %`;
const o2 = (x) => Number(x).toFixed(2);
const signed = (x) => (x > 0 ? `+${x}` : `${x}`);
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const won = (r) => r.status === 'ganada';
const titleOf = (league) => leagueById(league)?.title ?? league;

/** Estado del ajuste aprendido de un deporte, en palabras (lib/learn.mjs). */
export function modelText(sport, m) {
  const name = SPORT_NAMES[sport] ?? sport;
  if (m?.status === 'en_uso') return `${name}: ajuste en uso, aprendido de ${m.n} picks cerrados (error ${m.llModel} contra ${m.llBase} del modelo solo; más bajo es mejor)`;
  if (m?.status === 'sin_mejora') return `${name}: lo aprendido no acertó mejor que el modelo solo en las últimas 4 semanas, así que sigue sin ajuste`;
  return `${name}: todavía junta picks cerrados para aprender (lleva ${m?.n ?? 0})`;
}

// ---------- estadísticas del registro ----------
const starOf = (rows) => ({ won: rows.filter(won).length, lost: rows.length - rows.filter(won).length, hit: rows.length ? r4(rows.filter(won).length / rows.length) : null,
  promised: rows.length ? r4(mean(rows.map((r) => Number(r.p)))) : null });
const marketOf = (rows) => ({ n: rows.length, hit: rows.length ? r4(rows.filter(won).length / rows.length) : null, promised: rows.length ? r4(mean(rows.map((r) => Number(r.p)))) : null });
const pickLine = (r) => `${won(r) ? '✓' : '✗'} ${r.home} vs ${r.away} · ${pickText(r, { home: { name: r.home }, away: { name: r.away } })} (${pct(Number(r.p))})${r.score ? ` · ${r.score}` : ''}`;

/**
 * rows: picks cerrados (ganada o perdida) del registro en vivo de los últimos 31 días.
 * groups: por 'all', 'sport:x' y 'league:y' → { star: { 7, 30 } (picks del partido ★), markets: { ml: { 7, 30 } } (todos los de 50 % o más) }.
 * yesterday y today: los picks del partido cerrados ese día de Colombia, uno por uno.
 */
export function statsOf(rows, now = Date.now()) {
  const closed = rows.filter((r) => (r.status === 'ganada' || r.status === 'perdida') && Number.isFinite(Date.parse(r.gameStart)));
  const inWindow = (r, days) => Date.parse(r.gameStart) >= now - days * DAY && Date.parse(r.gameStart) <= now;
  const buckets = new Map();
  for (const r of closed) {
    if (!inWindow(r, 30)) continue;
    for (const key of ['all', `sport:${r.sport}`, `league:${r.league}`]) (buckets.get(key) ?? buckets.set(key, []).get(key)).push(r);
  }
  const groups = {};
  for (const [key, rs] of buckets) {
    const featured = rs.filter((r) => r.featured), shown = rs.filter((r) => Number(r.p) >= 0.5);
    const markets = {};
    for (const m of [...new Set(shown.map((r) => r.market))]) markets[m] = Object.fromEntries(WINDOWS.map((d) => [d, marketOf(shown.filter((r) => r.market === m && inWindow(r, d)))]));
    groups[key] = { star: Object.fromEntries(WINDOWS.map((d) => [d, starOf(featured.filter((r) => inWindow(r, d)))])), markets };
  }
  const dayPicks = (date) => {
    const rs = closed.filter((r) => r.featured && dayOf(Date.parse(r.gameStart)) === date).sort((a, b) => String(a.gameStart).localeCompare(String(b.gameStart)));
    return rs.length ? { date, won: rs.filter(won).length, lost: rs.length - rs.filter(won).length, picks: rs.map((r) => ({ league: r.league, won: won(r), text: pickLine(r) })) } : null;
  };
  return { since: closed.length ? dayOf(Math.min(...closed.map((r) => Date.parse(r.gameStart)))) : null, groups, yesterday: dayPicks(dayOf(now - DAY)), today: dayPicks(dayOf(now)) };
}

// ---------- texto ----------
const tallyText = (t) => `${t.won} de ${t.won + t.lost} (${pct(t.hit)}; prometía ${pct(t.promised)})`;
const byLeague = (picks) => {
  const by = new Map();
  for (const p of picks) by.set(p.league, [...(by.get(p.league) ?? []), p]);
  return [...by].map(([league, ps]) => `${titleOf(league)} ${ps.filter((p) => p.won).length} de ${ps.length}`).join(' · ');
};
const listed = (lines, max) => [...lines.slice(0, max).map((l) => `  ${l}`), ...(lines.length > max && max > 0 ? [`  (y ${lines.length - max} más)`] : [])];
function dayLines(label, day, max) {
  if (!day) return [];
  return [`- ${label}: ${day.won} de ${day.won + day.lost}. ${byLeague(day.picks)}.`, ...listed(day.picks.map((p) => p.text), max)];
}
const featuredLine = (p) => `- ${[p.leagueTitle ?? titleOf(p.league), p.game, p.when, p.pick, pct(p.p), `mínima ${o2(p.minOdds)}`,
  p.betano != null && `Betano ${o2(p.betano)}${p.edge != null ? ` (${signed(Math.round(p.edge * 100) || 0)} %)` : ''}`].filter(Boolean).join(' · ')}`;

// caps: cuántos picks de ayer, de hoy, destacados y mercados por deporte caben en esta pasada.
function compose({ stats, model, featured, now }, [maxYesterday, maxToday, maxFeatured, maxMarkets]) {
  const out = [];
  const sports = Object.keys(SPORT_NAMES);
  if (stats) {
    const today = dayOf(now), yesterday = dayOf(now - DAY);
    const reg = ['REGISTRO REAL (picks del partido ★ ya cerrados; «prometía» es la probabilidad media que daba Oddsy):',
      ...(stats.yesterday ? dayLines(`Ayer (${shortDay(yesterday)})`, stats.yesterday, maxYesterday) : [`- Ayer (${shortDay(yesterday)}): sin picks del partido cerrados.`]),
      ...dayLines(`Hoy (${shortDay(today)}), cerrados hasta ahora`, stats.today, maxToday)];
    for (const d of WINDOWS) {
      const parts = [...sports.map((s) => [SPORT_NAMES[s], stats.groups[`sport:${s}`]]), ['Todo', stats.groups.all]]
        .filter(([, g]) => g?.star[d].won + g?.star[d].lost > 0).map(([name, g]) => `${name} ${tallyText(g.star[d])}`);
      if (parts.length) reg.push(`- Últimos ${d} días: ${parts.join(' · ')}`);
    }
    out.push(reg.join('\n'));
    const mk = sports.map((s) => {
      const ms = Object.entries(stats.groups[`sport:${s}`]?.markets ?? {}).filter(([, w]) => w[30].n).sort((a, b) => b[1][30].n - a[1][30].n).slice(0, maxMarkets);
      return ms.length ? `- ${SPORT_NAMES[s]}: ${ms.map(([m, w]) => `${MARKET_NAMES[m] ?? m} ${w[7].n ? pct(w[7].hit) : '—'} / ${pct(w[30].hit)} (prometía ${pct(w[30].promised)}, ${w[30].n} ${w[30].n === 1 ? 'pick' : 'picks'})`).join(' · ')}` : '';
    }).filter(Boolean);
    if (mk.length) out.push(['ACIERTO POR MERCADO, 7 días / 30 días (todos los picks de 50 % o más):', ...mk].join('\n'));
  }
  const learned = sports.filter((s) => model?.sports?.[s]?.status).map((s) => `- ${modelText(s, model.sports[s])}`);
  if (learned.length) out.push(['AJUSTE APRENDIDO (cada día el modelo se compara con sus picks cerrados y corrige sus probabilidades):', ...learned].join('\n'));
  if (featured) {
    out.push(featured.length
      ? ['DESTACADOS DE HOY (por jugar, los más probables; el resto sale con find_picks):', ...featured.slice(0, maxFeatured).map(featuredLine),
        ...(featured.length > maxFeatured ? [`  (y ${featured.length - maxFeatured} más)`] : [])].join('\n')
      : 'DESTACADOS DE HOY: No quedan partidos por jugar hoy con pick. Para mañana, find_picks con day=mañana.');
  }
  if (!out.length) return '';
  return [`RESUMEN DE ODDSY (armado el ${nowText(now)}, hora de Colombia; se rehace cada 10 minutos)`, ...out].join('\n\n');
}

const CAPS = [[10, 6, 8, 6], [6, 4, 6, 4], [4, 3, 5, 3], [2, 2, 4, 2], [0, 0, 3, 1]];
/** El resumen en texto para el contexto de Gemini: recorta listas, no secciones, hasta caber en MAX_CHARS. */
export function digestText(parts) {
  let text = '';
  for (const caps of CAPS) if ((text = compose(parts, caps)).length <= MAX_CHARS) return text;
  return text.slice(0, MAX_CHARS);
}

// ---------- armado ----------
const safe = async (fn) => { try { return (await fn?.()) ?? null; } catch { return null; } };
const MODEL_KEYS = ['status', 'n', 'nTest', 'llBase', 'llModel'];
const slimModel = (model) => (model?.sports ? Object.fromEntries(Object.entries(model.sports).map(([s, m]) => [s, Object.fromEntries(MODEL_KEYS.filter((k) => m?.[k] != null).map((k) => [k, m[k]]))])) : null);

/**
 * rows(since) → picks cerrados (o null sin base); model() → último ajuste aprendido; featured() → destacados de hoy.
 * Cada parte puede fallar sin tumbar las demás. data es lo que lee get_record; suggest, las preguntas que propone la interfaz.
 */
export async function buildDigest({ rows = null, model = null, featured = null, now = Date.now() } = {}) {
  const [rs, learned, feat] = await Promise.all([safe(rows && (() => rows(new Date(now - 31 * DAY).toISOString()))), safe(model), safe(featured)]);
  const stats = rs ? statsOf(rs, now) : null;
  return {
    at: new Date(now).toISOString(), day: dayOf(now),
    text: digestText({ stats, model: learned, featured: feat, now }),
    data: { since: stats?.since ?? null, groups: stats?.groups ?? null, yesterday: stats?.yesterday ?? null, today: stats?.today ?? null, model: slimModel(learned), featured: feat ?? [] },
    suggest: (feat ?? []).slice(0, 3).map((p) => `¿Qué opinas de ${p.game}?`),
  };
}

/**
 * Caché del resumen: 10 minutos, y al vencer sale el viejo mientras se rehace por detrás. served() es el mismo resumen ya
 * armado por otra instancia (GET /api/chat por el CDN): si está reciente se usa y no se consulta la base otra vez.
 */
export function createDigest({ build, served = null, now = Date.now, ttlMs = TTL_MS, waitMs = WAIT_MS } = {}) {
  let cached = null, cachedAt = -Infinity, flying = null, failedAt = -Infinity;
  const fresh = (d) => d && typeof d.text === 'string' && now() - Date.parse(d.at) < 3 * ttlMs;
  const refresh = () => (flying ??= (async () => {
    try {
      const remote = served ? await safe(served) : null;
      cached = fresh(remote) ? remote : await build();
      cachedAt = now();
    } catch { failedAt = now(); } finally { flying = null; }
    return cached;
  })());
  return async function get() {
    if (cached && now() - cachedAt < ttlMs) return cached;
    if (now() - failedAt < RETRY_MS && !flying) return cached;
    const job = refresh();
    if (cached) return cached;
    let t;
    return Promise.race([job, new Promise((ok) => { t = setTimeout(ok, waitMs, null); t.unref?.(); })]).finally(() => clearTimeout(t));
  };
}

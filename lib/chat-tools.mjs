// Herramientas que Gemini puede llamar desde el chat (lib/chat.mjs): cada una consulta datos reales y los devuelve ya
// resumidos y en palabras (horas de Colombia, porcentajes, cuotas con 2 decimales), para que el modelo copie y no calcule.
// Las respuestas van recortadas: la capa gratis de Gemini cuenta los tokens. Los datos llegan por src (lib/chat-data.mjs).
import { searchAthletes, getGamelog, httpError } from './espn.mjs';
import { LEAGUES, leagueById } from '../public/leagues.js';
import { STATS, statOf } from '../public/stats.js';
import { played } from './props.mjs';
import { findPicks, normName, unanswered } from './predict.mjs';
import { whenOf, dateOf, dayMonth } from './chat-time.mjs';
import { helpFor, TOPICS } from './chat-help.mjs';
import { MARKET_NAMES, SPORT_NAMES, modelText } from './chat-context.mjs';
import { jugadaDe, jugadorDe } from './chat-combina.mjs';
import { celdasDe, conjunta, JUNTO, ladoDe, notaDe } from './conjunta.mjs';
import { desde, vale } from './app2/comun.mjs';
import { mitadesDe } from './mitades.mjs';

const TIMEOUT_MS = 8_000; // por liga o consulta: una lenta se descarta y el resto responde
const MAX_GAMES = 25, MAX_INJURIES = 30, MAX_MATCHES = 8, MAX_LINES = 12;
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const pctOf = (n, d) => Math.round((100 * n) / d);
const pct = (p) => `${Math.round(p * 100)} %`;
const o2 = (x) => Number(x).toFixed(2);
const signed = (x) => (x > 0 ? `+${x}` : `${x}`);
const within = (promise, ms = TIMEOUT_MS) => {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(no, ms, new Error('Sin respuesta a tiempo')); t.unref?.(); })]).finally(() => clearTimeout(t));
};
const leaguesOf = (league, sport) => (leagueById(league) ? [leagueById(league)] : LEAGUES.filter((l) => !sport || l.sport === sport));
const vs = (g) => `${g.home?.name} vs ${g.away?.name}`;
const hasTeam = (g, t) => !t || normName(vs(g)).includes(t) || [g.home?.abbr, g.away?.abbr].some((a) => normName(a) === t);

// ---------- línea de un jugador (ESPN) ----------
/** Hechos de una línea: cuántas veces el jugador la superó en sus últimos partidos. */
export async function lineCheck({ league, player, stat, line, side }) {
  const lg = leagueById(league);
  if (!lg || lg.sport === 'tennis' || lg.src) throw httpError(400, 'Liga sin props de jugador');
  const def = STATS[lg.sport]?.find((d) => d.key === stat);
  if (!def) throw httpError(400, 'Estadística inválida');
  const pool = await searchAthletes(league, player), found = pool[0];
  if (!found) throw httpError(404, `No encontré a «${player}»`);
  // «Williams» son veinte: si el texto no es el nombre completo, se dice quiénes más hay.
  const others = normName(found.name) === normName(player) ? [] : pool.slice(1, 5).map((a) => [a.name, a.teamAbbr].filter(Boolean).join(' · '));
  const under = /^(under|menos)/i.test(String(side ?? ''));
  const log = await getGamelog(league, found.id, undefined, { athlete: found });
  const rows = log.games.filter(played).map((g) => ({ v: statOf(lg.sport, stat, g.stats), season: g.season })).filter((r) => r.v != null), vals = rows.map((r) => r.v);
  if (!vals.length) throw httpError(404, 'Sin partidos recientes para esa estadística');
  const over = (v) => (under ? v < line : v > line);
  // Quedar justo en la línea se devuelve: ni cumplió ni falló, y no entra en la cuenta.
  const de = (w) => { if (!Number.isFinite(line)) return { games: w.length }; const j = w.filter((v) => v !== line), hits = j.filter(over).length; return { games: j.length, hits, pct: pctOf(hits, j.length), ...(j.length < w.length && { pushes: w.length - j.length }) }; };
  const win = (n) => de(vals.slice(0, n)), actual = rows.reduce((a, r) => Math.max(a, r.season ?? 0), 0), por = (s) => rows.filter((r) => (r.season ?? 0) === s).map((r) => r.v), antes = actual ? por(actual - 1) : [];
  return {
    player: found.name, team: found.teamAbbr, stat: def.name, line, side: under ? 'Under' : 'Over', games: vals.length,
    last5: win(5), last10: win(10), season: de(por(actual)), ...(antes.length && { seasonPrev: de(antes) }), avg10: +mean(vals.slice(0, 10)).toFixed(2), recent: vals.slice(0, 10),
    ...(others.length && { others }),
  };
}

// ---------- partidos ----------
const STATE = { pre: 'por jugar', in: 'en juego', post: 'terminado', off: 'aplazado' };
// ESPN deja un aplazado como «post» y 0-0: sin esto el asistente decía que terminó cero a cero.
const stateOf = (g) => (/POSTPONED|CANCEL|SUSPENDED|ABANDONED|FORFEIT/.test(g.status?.name ?? '') ? 'off' : g.status?.state ?? 'pre');
const STATE_ORDER = { in: 0, pre: 1, post: 2 };
const formOf = (side) => (side?.last5?.length ? `${side.name}: ${side.last5.map((m) => (m.won ? 'G' : 'P')).join(' ')}` : '');
function gameRow(g, lg, now) {
  const tennis = lg.sport === 'tennis', state = stateOf(g);
  const name = (s) => (tennis && s?.record ? `${s.name} (${s.record})` : s?.name);
  const score = state === 'pre' || state === 'off' ? null : tennis ? g.status?.detail : g.home?.score != null && g.away?.score != null ? `${g.home.score}-${g.away.score}` : null;
  const form = tennis ? [formOf(g.home), formOf(g.away)].filter(Boolean).join(' | ') : '';
  return {
    league: lg.title, game: `${name(g.home)} vs ${name(g.away)}`, when: whenOf(g.start, now), state: STATE[state] ?? state,
    ...(score && { score }), ...(!tennis && state !== 'pre' && g.status?.detail && { detail: g.status.detail }),
    ...(tennis && g.tournament && { event: [g.tournament, g.round].filter(Boolean).join(' · ') }), ...(form && { form }), id: g.id,
  };
}

// ---------- mercados de un partido ----------
const MAIN = new Set(['1x2', 'dc', 'dnb', 'ml', 'spread', 'ou', 'btts', 'ah', 'cs', 'sets', 'ou_games', 'games_hcp', 'first_set']);
const WITH_LINE = new Set(['ah', 'spread', 'games_hcp', 'h1_spread', 'q1_spread']); // el nombre no trae la línea: se le pega
const named = (text, g) => String(text).replace(/\blocal\b/gi, g.home?.name ?? 'Local').replace(/\bvisitante\b/gi, g.away?.name ?? 'Visitante');
const evenness = (m) => Math.abs((m.selections[0]?.p ?? 0) - 0.5);
function optionOf(m, s, g, tennis) {
  const name = `${tennis ? s.name : named(s.name, g)}${WITH_LINE.has(m.key) && s.line != null ? ` ${signed(s.line)}` : ''}`;
  const e = s.edge == null ? '' : ` (${signed(Math.round(s.edge * 100) || 0)} %)`;
  const betano = s.betano == null ? '' : ` · Betano ${o2(s.betano)}${s.suspect ? ' (por verificar)' : e}`;
  return `${name}: ${pct(s.p)} · justa ${o2(s.fair)} · Oddsy ${o2(s.oddsy)}${betano}`;
}
const CONTEO = new Set(['corners', 'cards', 'shots', 'sot', 'fouls', 'saves']); // varios mercados cada uno: cards_ou, cards_home_ou…
// Sin market: los mercados principales y, de cada escalera de líneas, la más pareja. Con market: todas sus líneas.
function pickMarkets(markets, market) {
  if (market) return markets.filter((m) => m.key === market || (CONTEO.has(market) && m.key.startsWith(`${market}_`))).slice(0, MAX_LINES);
  const best = new Map();
  for (const m of markets) if (MAIN.has(m.key) && !(best.has(m.key) && evenness(best.get(m.key)) <= evenness(m))) best.set(m.key, m);
  return markets.filter((m) => best.get(m.key) === m);
}

// Los dos tiempos en palabras (lib/mitades.mjs): salen del 1X2 y el total que publicamos. No son mercados de Oddsy: van sin cuota.
function halvesOf(liga, markets, g) {
  const m = mitadesDe(liga, markets.map((x) => ({ key: x.key, opciones: x.selections.map((s) => ({ p: s.p, linea: s.line ?? 0 })) }))); if (!m) return null;
  const L = { local: g.home?.name, empate: 'Empate', visitante: g.away?.name, nadie: 'Nadie marca' }, de = (o) => Object.entries(o).map(([k, p]) => `${L[k]} ${pct(p)}`).join(' · ');
  return { halfTime: de(m.descanso), secondHalf: de(m.segundo), firstToScore: de(m.primero), winsAnyHalf: de(m.algunTiempo), goalBeforeHalfTime: pct(m.masDescanso[0.5]),
    halfTimeFullTime: Object.entries(m.descansoFinal).map(([k, p]) => `${k.split('/').map((x) => L[x]).join(' / ')}: ${pct(p)}`), note: 'Salen de lo que damos para el partido entero. No tenemos cuota de Betano de estos mercados.' };
}

// ---------- en juego ----------
/** Lo de lib/en-vivo.mjs en palabras: cómo va cada lado con el marcador de ahora. */
export function liveText(x, g) {
  if (!x?.gana) return null;
  const de = (o) => [`${g.home?.name} ${pct(o.local)}`, o.empate != null && `Empate ${pct(o.empate)}`, `${g.away?.name} ${pct(o.visitante)}`].filter(Boolean).join(' · ');
  return { win: de(x.gana), source: x.de, ...(x.set && { set: de(x.set) }), ...(x.ambos != null && { btts: pct(x.ambos) }),
    ...(x.mas && { totals: Object.entries(x.mas).map(([l, p]) => `Más de ${l}: ${pct(p)}`) }), note: 'Con el marcador y el tiempo de ahora. El dato puede llegar unos minutos tarde: la casa ya movió su cuota.' };
}

// ---------- tenis ----------
const SURFACE = { hard: 'dura', clay: 'arcilla', grass: 'hierba' };
// Partido del historial de ESPN visto desde el jugador id: 'G 6-4 6-3 vs Rival · 3 dic · Torneo (dura)'.
function matchLine(m, id) {
  const mine = m.a?.id === id ? 0 : 1, opp = mine ? m.a : m.b;
  const won = m.winner === 'ab'[mine];
  const sets = (m.sets ?? []).map((s) => `${s[mine]}-${s[1 - mine]}`).join(' ');
  return { won, text: `${won ? 'G' : 'P'} ${sets}${m.retired ? ' (ret.)' : ''} vs ${opp?.name ?? '—'} · ${dayMonth(m.date)} · ${m.tournament}${SURFACE[m.surface] ? ` (${SURFACE[m.surface]})` : ''}` };
}
// Uno de los last5 que trae cada lado de un partido de tenis en /api/games.
const last5Line = (m) => ({ won: Boolean(m.won), text: `${m.won ? 'G' : 'P'} ${m.score ?? ''} vs ${m.opp ?? '—'} · ${dayMonth(m.date)}${m.tour ? ` · ${m.tour}` : ''}${SURFACE[m.surface] ? ` (${SURFACE[m.surface]})` : ''}${m.doubles ? ' · dobles' : ''}`.replace(/\s+/g, ' ') });
const recordText = (lines) => (lines.length ? `${lines.filter((l) => l.won).length} ganados de ${lines.length}` : null);

// ---------- registro ----------
const tallyText = (t) => (t && t.won + t.lost ? `${t.won} de ${t.won + t.lost} (${pct(t.hit)}; prometía ${pct(t.promised)})` : 'sin picks cerrados');
const marketText = (m) => (m?.n ? `${pct(m.hit)} de ${m.n} (prometía ${pct(m.promised)})` : 'sin picks');

export function createTools({ src, now = Date.now, digest = async () => null, find = findPicks, timeoutMs = TIMEOUT_MS } = {}) {
  const gamesOn = (lgs, ymd) => Promise.allSettled(lgs.map((lg) => within(src.games(lg.id, ymd), timeoutMs)));

  async function get_games({ league = '', sport = '', day = 'hoy', team = '', state = '' } = {}) {
    const at = now(), { iso, ymd } = dateOf(day, at), lgs = leaguesOf(league, sport), t = normName(team);
    const lists = await gamesOn(lgs, ymd);
    const rows = lists.flatMap((r, i) => (r.status === 'fulfilled' ? r.value.filter((g) => hasTeam(g, t)).map((g) => ({ g, lg: lgs[i] })) : []))
      .filter(({ g }) => !state || STATE[stateOf(g)] === state)
      .sort((a, b) => (STATE_ORDER[a.g.status?.state] ?? 1) - (STATE_ORDER[b.g.status?.state] ?? 1) || String(a.g.start).localeCompare(String(b.g.start)));
    return { day: iso, leagues: lgs.filter((_, i) => lists[i].status === 'fulfilled').map((l) => l.title), games: rows.slice(0, MAX_GAMES).map(({ g, lg }) => gameRow(g, lg, at)),
      ...(rows.length > MAX_GAMES && { more: rows.length - MAX_GAMES }), ...unanswered(lists) };
  }

  // El partido: por id o por equipo, en el día pedido o de hoy a pasado mañana (el primero que aparezca, por jugar antes que terminado).
  async function findGame({ league, sport, team, gameId, day }) {
    const lgs = leaguesOf(league, sport), t = normName(team);
    for (const d of day ? [day] : ['hoy', 'mañana', 'pasado mañana']) {
      const { ymd } = dateOf(d, now());
      const lists = await gamesOn(lgs, ymd);
      const hit = lists.flatMap((r, i) => (r.status === 'fulfilled' ? r.value.map((g) => ({ g, lg: lgs[i], ymd })) : []))
        .filter(({ g }) => (gameId ? g.id === gameId : hasTeam(g, t)))
        .sort((a, b) => (STATE_ORDER[a.g.status?.state] ?? 1) - (STATE_ORDER[b.g.status?.state] ?? 1))[0];
      if (hit) return hit;
    }
    return null;
  }

  async function game_markets({ league = '', sport = '', team = '', gameId = '', day = '', market = '' } = {}) {
    if (!team && !gameId) throw httpError(400, 'Falta el equipo o el partido');
    const hit = await findGame({ league, sport, team, gameId, day });
    if (!hit) return { error: `No encontré un partido ${team ? `de «${team}»` : 'con ese id'} ${day ? `para ${day}` : 'de hoy a pasado mañana'}${league ? ` en ${leagueById(league)?.title}` : ''}.` };
    const { g, lg, ymd } = hit, tennis = lg.sport === 'tennis';
    const head = { league: lg.title, game: vs(g), ...(!tennis && { local: g.home?.name }), when: whenOf(g.start, now()), state: STATE[stateOf(g)] ?? 'por jugar' };
    if (head.state === 'en juego') { const { score, detail } = gameRow(g, lg, now()); Object.assign(head, { ...(score && { score }), ...(detail && { detail }) }); } // el % de ahora sin el marcador no se entiende
    const enJuego = g.status?.state === 'in' && src.live ? within(src.live(lg.id, g.id), timeoutMs).catch(() => null) : null;
    const mk = await within(src.markets(lg.id, g.id, ymd), Math.max(timeoutMs, 12_000)), live = liveText(await enJuego, g);
    if (live) Object.assign(head, { live });
    if (market === 'halves') { const h = lg.sport === 'soccer' && stateOf(g) === 'pre' ? halvesOf(lg.id, mk?.markets ?? [], g) : null; return { ...head, ...(h ?? { error: 'Los números por tiempo son solo de fútbol y antes de empezar.' }) }; }
    const list = pickMarkets(mk?.markets ?? [], market);
    if (!list.length) return { ...head, error: market ? 'Ese mercado no está disponible para este partido.' : 'Oddsy no tiene mercados para este partido.' };
    return { ...head,
      markets: list.map((m) => ({ market: m.label, options: (m.key === 'cs' && !market ? m.selections.slice(0, 3) : m.selections.slice(0, 10)).map((s) => optionOf(m, s, g, tennis)) })),
      ...(mk.betano?.fresh && { betano: 'cuotas de Betano leídas hace poco' }),
      ...(!market && { note: 'Son los mercados principales, cada uno en su línea más pareja. Para todas las líneas de uno, repite la llamada con market.' }) };
  }

  // Dos a cinco jugadas del MISMO partido: multiplicarlas está mal, porque una cambia a la otra. La cuenta es la de lib/conjunta.mjs.
  async function same_game({ league = '', sport = '', team = '', gameId = '', day = '', legs = [] } = {}) {
    if (!team && !gameId) throw httpError(400, 'Falta el equipo o el partido');
    if (legs.length < 2) throw httpError(400, 'Hacen falta al menos dos jugadas del mismo partido');
    const hit = await findGame({ league, sport, team, gameId, day });
    if (!hit) return { noMultiply: true, error: 'No encontré ese partido de hoy a pasado mañana.' };
    const { g, lg } = hit, head = { league: lg.title, game: vs(g), when: whenOf(g.start, now()), noMultiply: true }, NO = 'No sabemos cuánto se afectan esas jugadas entre sí, así que no damos la probabilidad de juntarlas. No la calcules ni la multipliques.';
    if (stateOf(g) !== 'pre') return { ...head, error: 'Ese partido ya empezó o no se juega: la cuenta solo vale antes de empezar.' };
    const deJugador = legs.filter((l) => l.market === 'player'); if (deJugador.length && !JUNTO[lg.id]) return { ...head, p: null, note: NO };
    const pide = () => within(src.partido(lg.id, g.id), Math.max(timeoutMs, 12_000)), uno = await pide(), partido = uno?.parcial && !uno.mercados?.length ? await pide() : uno; // la primera vez del día puede no alcanzar
    if (!partido?.mercados?.length) return { ...head, p: null, note: 'Todavía no tenemos números de este partido: prueba en un momento.' };
    const lineas = deJugador.length ? (await within(src.lineas(lg.id, `${lg.id}-${g.id}`), Math.max(timeoutMs, 12_000)))?.lineas ?? [] : [];
    if (deJugador.length && !lineas.length) return { ...head, p: null, note: 'Todavía no tenemos las líneas de los jugadores de este partido: prueba más tarde.' };
    const js = legs.map((l) => (l.market === 'player' ? { ...jugadorDe(l, lineas), id: `${normName(l.player || l.pick)}:${l.stat}` } : jugadaDe(l, partido.mercados, g)));
    const mal = js.filter((j) => j.error).map((j) => j.error);
    if (mal.length) return { ...head, error: [...new Set(mal)].join(' ') };
    if (new Set(js.map((j) => j.id)).size < 2) return { ...head, error: 'Es la misma jugada dos veces.' };
    if (deJugador.length) { // la app no ofrece todavía jugadores en su combinada: se cuenta aquí, con sus mismos finales posibles
      const con = js.map((j) => { if (j.key) return j; const [key, k, l] = j.id.split(':'), linea = l === '' ? null : Number(l), o = partido.mercados.find((m) => m.key === key && (m.opciones[k]?.linea ?? null) === linea).opciones[k]; return { key, lado: ladoDe(key, o.nombre, Number(k)), linea, nombre: o.nombre, p: o.p, texto: o.texto }; });
      const c = conjunta(lg.sport, celdasDe(lg.sport, lg.id, partido.mercados), con), cada = con.map((j) => `${j.texto}: ${pct(j.p)}`);
      if (!c || c.p < 1e-4) return { ...head, legs: cada, p: null, note: c ? 'Esas jugadas no se pueden dar a la vez.' : NO };
      return { ...head, legs: cada, p: pct(c.p), fair: o2(vale(c.p)), minOdds: o2(desde(c.p)), multiplied: pct(c.producto), note: notaDe(c.p, c.producto) };
    }
    const r = await within(src.combina(lg.id, g.id, js.map((j) => j.id).join(',')), Math.max(timeoutMs, 12_000));
    const cada = (r.jugadas ?? []).map((j) => `${j.texto}: ${pct(j.p)}`);
    if (r.p == null) return { ...head, legs: cada, p: null, note: r.imposible ? 'Esas jugadas no se pueden dar a la vez.' : cada.length ? NO : 'Todavía no tenemos números de este partido.' };
    return { ...head, legs: cada, p: pct(r.p), fair: o2(r.vale), minOdds: o2(r.desde), multiplied: pct(r.porSeparado), note: r.nota };
  }

  async function get_injuries({ league = 'nba', team = '', player = '' } = {}) {
    const lg = leagueById(league);
    if (!lg || lg.sport === 'tennis' || lg.src) throw httpError(400, 'Liga sin reporte de lesiones');
    const [list, today] = await Promise.all([within(src.injuries(lg.id), timeoutMs), within(src.games(lg.id, dateOf('hoy', now()).ymd), timeoutMs).catch(() => [])]);
    if (!list?.length) return { league: lg.title, injuries: [], note: `ESPN no publica reporte de lesiones de ${lg.title} ahora. No hay bajas confirmadas en Oddsy para esta liga.` };
    const names = new Map(today.flatMap((g) => [g.home, g.away]).filter((s) => s?.abbr).map((s) => [s.abbr, normName(s.name)]));
    const t = normName(team), p = normName(player);
    const rows = list.filter((i) => (!t || normName(i.teamAbbr) === t || names.get(i.teamAbbr)?.includes(t)) && (!p || normName(i.athlete?.name).includes(p)))
      .sort((a, b) => Number(names.has(b.teamAbbr)) - Number(names.has(a.teamAbbr))); // primero los equipos que juegan hoy
    const line = (i) => [i.teamAbbr, i.athlete?.name, i.status, i.detail, i.returnDate && `vuelve ${i.returnDate}`, reportado(i.date)].filter(Boolean).join(' · ');
    // Uno de cada diez reportes tiene más de dos meses: sin la fecha, uno viejo parece de hoy.
    function reportado(d) { const dia = dayMonth(d); return dia && `reportado el ${dia}${now() - Date.parse(d) > 14 * 864e5 ? ' (viejo: puede haber cambiado)' : ''}`; }
    const teams = [...new Set(list.map((i) => i.teamAbbr).filter(Boolean))];
    return { league: lg.title, injuries: rows.slice(0, MAX_INJURIES).map(line), total: rows.length,
      ...(!rows.length && { note: `Sin bajas reportadas para «${team || player}», o no reconocí el nombre: prueba con la abreviatura del equipo (con bajas ahora: ${teams.slice(0, 30).join(', ')}).` }) };
  }

  async function tennis_player({ player = '', league = '' } = {}) {
    const q = normName(player);
    if (q.length < 2) throw httpError(400, 'Falta el nombre del jugador');
    const at = now(), lgs = LEAGUES.filter((l) => l.sport === 'tennis' && (!league || l.id === league));
    const days = ['hoy', 'mañana'].map((d) => dateOf(d, at).ymd);
    const [ranks, ...boards] = await Promise.all([within(src.rankings(), timeoutMs).catch(() => []),
      ...lgs.flatMap((lg) => days.map((ymd) => within(src.games(lg.id, ymd), timeoutMs).then((gs) => gs.map((g) => ({ g, lg })), () => [])))]);
    const seen = new Set();
    const sides = boards.flat().filter(({ g }) => !seen.has(g.id) && seen.add(g.id))
      .flatMap(({ g, lg }) => [[g.home, g.away], [g.away, g.home]].map(([me, opp]) => ({ me, opp, g, lg })))
      .filter(({ me }) => normName(me?.name).includes(q))
      .sort((a, b) => (STATE_ORDER[a.g.status?.state] ?? 1) - (STATE_ORDER[b.g.status?.state] ?? 1) || String(a.g.start).localeCompare(String(b.g.start)));
    const nextOf = (s) => (s && s.g.status?.state !== 'post' ? `vs ${s.opp?.name} · ${whenOf(s.g.start, at)}${s.g.tournament ? ` · ${[s.g.tournament, s.g.round].filter(Boolean).join(' · ')}` : ''}` : null);
    const ranked = (ranks ?? []).filter((r) => normName(r.player?.name).includes(q));
    if (ranked.length) {
      const top = ranked[0], id = top.player.id;
      const p = await within(src.tennisPlayer(id), timeoutMs).catch(() => null);
      const lines = (p?.matches ?? []).slice(0, MAX_MATCHES).map((m) => matchLine(m, id));
      const next = nextOf(sides.find((s) => s.me.id === id));
      const elo = p?.elo && Object.fromEntries(['all', 'hard', 'clay', 'grass'].filter((k) => Number.isFinite(p.elo[k])).map((k) => [k, Math.round(p.elo[k])]));
      return { player: top.player.name, league: 'ATP', ...(top.player.country && { country: top.player.country }), rank: top.rank, ...(top.points && { points: top.points }),
        ...(elo && { elo }), ...(next && { next }), last: lines.map((l) => l.text), ...(recordText(lines) && { record: recordText(lines) }),
        ...(ranked.length > 1 && { others: ranked.slice(1, 5).map((r) => r.player.name) }) };
    }
    const s = sides[0];
    if (!s) return { error: `No encontré a «${player}» en el ranking ATP (top 150) ni en los partidos de tenis de hoy y mañana.` };
    const lines = (s.me.last5 ?? []).map(last5Line);
    const others = [...new Set(sides.map((x) => x.me.name))].filter((n) => n !== s.me.name);
    return { player: s.me.name, league: s.lg.title, ...(s.me.record && { rank: s.me.record }), ...(nextOf(s) && { next: nextOf(s) }), last: lines.map((l) => l.text),
      ...(recordText(lines) && { record: recordText(lines) }), ...(!lines.length && { note: 'Sin partidos previos registrados para este jugador.' }), ...(others.length && { others: others.slice(0, 4) }) };
  }

  async function get_record({ league = '', sport = '' } = {}) {
    const d = (await digest())?.data;
    if (!d?.groups) return { error: 'El registro de picks no está disponible ahora.' };
    const lg = leagueById(league), sp = lg?.sport ?? (SPORT_NAMES[sport] ? sport : '');
    const g = d.groups[lg ? `league:${lg.id}` : sp ? `sport:${sp}` : 'all'];
    const scope = lg ? lg.title : sp ? SPORT_NAMES[sp] : 'Todos los deportes';
    if (!g) return { scope, error: 'Sin picks cerrados en los últimos 30 días para ese filtro.' };
    const mine = (p) => (lg ? p.league === lg.id : !sp || leagueById(p.league)?.sport === sp);
    const dayOut = (day) => (day ? { date: day.date, picks: day.picks.filter(mine).slice(0, MAX_LINES).map((p) => p.text) } : null);
    const models = Object.entries(d.model ?? {}).filter(([s, m]) => SPORT_NAMES[s] && m?.status && (!sp || s === sp)).map(([s, m]) => modelText(s, m));
    return { scope, ...(d.since && { since: d.since }), star: { d7: tallyText(g.star?.[7]), d30: tallyText(g.star?.[30]) },
      markets: Object.entries(g.markets ?? {}).map(([m, w]) => `${MARKET_NAMES[m] ?? m}: 7 días ${marketText(w[7])} · 30 días ${marketText(w[30])}`),
      ...(dayOut(d.yesterday) && { yesterday: dayOut(d.yesterday) }), ...(dayOut(d.today) && { today: dayOut(d.today) }),
      ...(models.length && { model: models.join(' · ') }),
      note: 'star: picks del partido (★) ganados de los cerrados. markets: todos los picks de 50 % o más. «Prometía» es la probabilidad media que daba Oddsy.' };
  }

  return {
    check_line: lineCheck,
    find_picks: (a) => find(a, { picksOf: (id, { date }) => src.picks(id, date), gamesOf: (id, date) => src.games(id, date), now: now() }),
    get_games, game_markets, same_game, get_injuries, tennis_player, get_record,
    app_help: async ({ topic = '' } = {}) => helpFor(topic),
  };
}

// ---------- declaraciones para Gemini ----------
const MARKET_STATS = Object.entries(STATS).filter(([s]) => s !== 'tennis').flatMap(([sport, defs]) => defs.filter((d) => d.market).map((d) => ({ sport, ...d })));
const ALL = LEAGUES.map((l) => l.id), TEAM = LEAGUES.filter((l) => l.sport !== 'tennis' && !l.src).map((l) => l.id), TENNIS = LEAGUES.filter((l) => l.sport === 'tennis').map((l) => l.id);
const SPORTS = ['soccer', 'basketball', 'tennis', 'tabletennis'];
const DAY3 = ['hoy', 'mañana', 'pasado mañana'];
const GAME_MARKETS = ['1x2', 'dc', 'dnb', 'ou', 'btts', 'ah', 'aou', 'ou_home', 'ou_away', 'cs', 'cards', 'corners', 'shots', 'sot', 'fouls', 'saves', 'qualify', 'ou_t1', 'first_goal', 'wtn_home', 'wtn_away', 'ml', 'spread', 'sets', 'ou_games', 'games_hcp', 'first_set', 'win_set',
  'pts_home', 'pts_away', 'h1_ml', 'h1_spread', 'h1_ou', 'q1_ml', 'q1_spread', 'q1_ou'];
const S = (description, extra = {}) => ({ type: 'STRING', description, ...extra });
const fn = (name, description, properties, required = []) => ({ name, description, parameters: { type: 'OBJECT', properties, ...(required.length && { required }) } });

export const TOOLS = [{ functionDeclarations: [
  fn('check_line', 'Estadísticas reales de un jugador de fútbol o básquet (ESPN) en sus últimos partidos. Con "line" cuenta cuántas veces la superó (Over) o quedó por debajo (Under). Sin "line" solo da promedio y últimos valores. Úsala siempre que el usuario hable de un jugador o de una línea.', {
    league: S('nba y wnba son básquet; el resto fútbol. Si no se sabe, nba para básquet.', { enum: TEAM }),
    player: S('Nombre del jugador'),
    stat: S(MARKET_STATS.map((d) => `${d.key}=${d.name} (${d.sport === 'soccer' ? 'fútbol' : 'básquet'})`).join('; '), { enum: [...new Set(MARKET_STATS.map((d) => d.key))] }),
    line: { type: 'NUMBER', description: 'La línea de la casa de apuestas, ej. 3.5' },
    side: S('Over = más de, Under = menos de', { enum: ['Over', 'Under'] }),
  }, ['league', 'player', 'stat']),
  fn('find_picks', 'Predicciones de Oddsy para los partidos por jugar: por partido, el pick más probable según el modelo propio, con su probabilidad (p, con lo aprendido del registro), la hora de Colombia (when), la cuota mínima a la que vale la pena (minOdds), la cuota justa (fair), el acierto histórico de ese tipo de predicción (record) y, si hay lectura, la cuota de Betano (betano), su ventaja (edge) y si paga más que la justa (value). Úsala siempre que el usuario pida predicciones, picks, "algo seguro", quién gana un partido o apuestas para hoy, mañana o pasado mañana. Sin league ni sport busca en todas las ligas de una vez: haz una sola llamada, nunca una por liga.', {
    league: S('Solo si el usuario nombra una liga', { enum: ALL }),
    sport: S('Solo si pide un deporte entero (fútbol, básquet, tenis): una sola llamada cubre todas sus ligas', { enum: SPORTS }),
    day: S('Por defecto hoy', { enum: DAY3 }),
    minP: { type: 'NUMBER', description: 'Probabilidad mínima, de 0 a 1 (0.8 = 80 %)' },
    team: S('Equipo o jugador del partido que pregunta el usuario'),
    market: S('1x2/ml ganador; ou total; btts ambos anotan; dc doble oportunidad; dnb empate devuelve', { enum: ['1x2', 'dc', 'dnb', 'btts', 'ou', 'ml', 'spread', 'ou_games', 'first_set', 'games_hcp'] }),
    odds: { type: 'NUMBER', description: 'Cuota decimal que pide el usuario, ej. 1.70; la respuesta trae una nota si no cuadra con la probabilidad' },
  }),
  fn('get_games', 'Partidos reales de un día: la hora de Colombia ya convertida (when), el estado (por jugar, en juego, terminado), el marcador y, en tenis, torneo, ronda, ranking y racha reciente (G ganó, P perdió). Úsala para horarios, calendario, resultados y marcadores en juego. Sin league ni sport consulta todas las ligas en una sola llamada. No trae picks: para eso find_picks.', {
    league: S('Solo si el usuario nombra una liga', { enum: ALL }),
    sport: S('Solo si pide un deporte entero', { enum: SPORTS }),
    day: S('Por defecto hoy', { enum: ['ayer', ...DAY3] }),
    team: S('Equipo o jugador, para quedarse solo con sus partidos'),
    state: S('Para quedarse solo con un estado', { enum: Object.values(STATE) }),
  }),
  fn('game_markets', 'Todos los mercados de UN partido (si ya se está jugando, live trae cómo va cada lado con el marcador de ahora) con la probabilidad, la cuota justa y la cuota Oddsy de cada opción, y la de Betano si se leyó. Fútbol: resultado, doble oportunidad, totales, goles por equipo, ambos marcan, hándicap asiático, marcador exacto, quién pasa la llave, primer tiempo, quién marca primero, gana sin que le marquen, tarjetas, córners, remates, faltas y atajadas. Básquet: ganador, hándicap, total, puntos de cada equipo, primera mitad y primer cuarto. Tenis: ganador, sets, games, primer set. Úsala cuando pregunten por un mercado concreto de un partido, por «qué más hay» o por una cuota que no sea el pick principal. Busca el partido de hoy a pasado mañana. Sin market devuelve los principales; con market, todas las líneas de ese.', {
    league: S('La liga del partido, si se sabe', { enum: ALL }),
    sport: S('El deporte, si no se sabe la liga', { enum: SPORTS }),
    team: S('Un equipo o jugador del partido'),
    gameId: S('El id del partido (de get_games o de la página actual), en vez de team'),
    day: S('Solo si el usuario dice el día', { enum: DAY3 }),
    market: S('ou total; ah hándicap asiático; aou total asiático; ou_home y ou_away goles por equipo; cs marcador exacto; qualify quién pasa la llave de ida y vuelta; ou_t1 goles del primer tiempo; first_goal quién marca primero; wtn_home y wtn_away gana sin que le marquen; cards tarjetas; corners córners; shots remates; sot remates al arco; fouls faltas; saves atajadas; sets resultado en sets; win_set gana un set; en básquet pts_home y pts_away puntos de un equipo, h1_ml, h1_spread y h1_ou la primera mitad, q1_ml, q1_spread y q1_ou el primer cuarto; halves quién gana al descanso y descanso/final', { enum: [...GAME_MARKETS, 'halves'] }),
  }),
  fn('same_game', 'Cuánto vale juntar de dos a cinco jugadas del MISMO partido (gana el local y más de 2.5 goles, por ejemplo). Da la probabilidad de que se den todas (p), la cuota justa (fair), desde qué cuota vale la pena (minOdds), lo que daría multiplicarlas (multiplied) y una nota lista. Úsala siempre que la combinada tenga dos o más jugadas de un mismo partido. Si p viene null, no hay número: dilo.', {
    league: S('La liga del partido, si se sabe', { enum: ALL }),
    sport: S('El deporte, si no se sabe la liga', { enum: SPORTS }),
    team: S('Un equipo o jugador del partido'),
    gameId: S('El id del partido (de get_games o de la página actual), en vez de team'),
    day: S('Solo si el usuario dice el día', { enum: DAY3 }),
    legs: { type: 'ARRAY', description: 'Las jugadas', items: { type: 'OBJECT', required: ['market', 'pick'], properties: {
      market: S('1x2 o ml quién gana; dc doble oportunidad; dnb empate devuelve; ou total del partido; ou_home y ou_away goles de un equipo; btts ambos marcan; ah o spread hándicap; en tenis ou_games total de juegos, games_hcp hándicap de juegos, sets resultado en sets, first_set primer set; player si es de un jugador (solo NBA: puntos, rebotes o asistencias; manda player, stat y pick más o menos)', { enum: [...GAME_MARKETS, 'player'] }),
      pick: S('Lo que escogió: el nombre del equipo o jugador, empate, más, menos, sí, no, «Equipo o empate» o el marcador (2-0)'),
      line: { type: 'NUMBER', description: 'La línea si la hay: 2.5, -5.5' },
      player: S('Con market player: el nombre del jugador'),
      stat: S('Con market player: pts puntos, reb rebotes, ast asistencias', { enum: Object.keys(JUNTO.nba) }),
    } } },
  }, ['legs']),
  fn('get_injuries', 'Lesionados y bajas que reporta ESPN en una liga (confiable en NBA y WNBA; en fútbol casi nunca hay reporte). Una línea por jugador: equipo, estado y detalle. Úsala cuando pregunten por lesiones, bajas o si alguien juega.', {
    league: S('Por defecto nba', { enum: TEAM }),
    team: S('Nombre o abreviatura del equipo (Lakers o LAL)'),
    player: S('Jugador, si preguntan por uno'),
  }),
  fn('tennis_player', 'Forma de un tenista: ranking, Elo de Oddsy por superficie, próximo partido y últimos partidos con rival, marcador, fecha y torneo. Úsala cuando pregunten cómo viene un jugador de tenis.', {
    player: S('Nombre o apellido del jugador'),
    league: S('Solo si el usuario nombra el circuito', { enum: TENNIS }),
  }, ['player']),
  fn('get_record', 'Cómo le ha ido de verdad a Oddsy: picks del partido (★) cerrados ayer y hoy uno por uno, acierto de 7 y 30 días contra lo que prometía, el acierto por mercado y el estado del ajuste aprendido. El RESUMEN del contexto ya trae los totales por deporte: llámala cuando pidan una liga concreta, un mercado o el detalle pick por pick.', {
    league: S('Una liga', { enum: ALL }),
    sport: S('Un deporte entero', { enum: SPORTS }),
  }),
  fn('app_help', 'Paso a paso de un tema de la app Oddsy. La GUÍA del contexto ya explica lo básico: llámala cuando pidan cómo hacer algo (activar avisos, registrar una apuesta, compartir, instalar) o más detalle de una sección.', {
    topic: S('El tema', { enum: TOPICS }),
  }, ['topic']),
] }];

// Argumentos de Gemini recortados y tipados antes de tocar datos: vienen del modelo, no del código.
const str = (v, n) => String(v ?? '').slice(0, n);
const lgId = (v) => (leagueById(String(v ?? '')) ? String(v) : '');
const sportId = (v) => (SPORTS.includes(v) ? v : '');
export const CLEAN = {
  check_line: (a) => ({ ...a, player: str(a?.player, 40), line: a?.line == null ? NaN : Number(a.line) }),
  find_picks: (a) => ({ league: lgId(a?.league), sport: sportId(a?.sport), day: str(a?.day, 16), minP: Number(a?.minP) || 0, team: str(a?.team, 40), market: str(a?.market, 12), odds: Number(a?.odds) || 0 }),
  get_games: (a) => ({ league: lgId(a?.league), sport: sportId(a?.sport), day: str(a?.day, 16), team: str(a?.team, 40), state: str(a?.state, 12) }),
  game_markets: (a) => ({ league: lgId(a?.league), sport: sportId(a?.sport), team: str(a?.team, 40), gameId: /^(ls)?\d{1,12}$/.test(String(a?.gameId ?? '')) ? String(a.gameId) : '', day: str(a?.day, 16), market: str(a?.market, 12) }),
  same_game: (a) => ({ league: lgId(a?.league), sport: sportId(a?.sport), team: str(a?.team, 40), gameId: /^(ls)?\d{1,12}$/.test(String(a?.gameId ?? '')) ? String(a.gameId) : '', day: str(a?.day, 16),
    legs: (Array.isArray(a?.legs) ? a.legs : []).slice(0, 5).map((l) => ({ market: str(l?.market, 12), pick: str(l?.pick, 60), line: l?.line == null ? NaN : Number(l.line), player: str(l?.player, 40), stat: str(l?.stat, 8) })) }),
  get_injuries: (a) => ({ league: lgId(a?.league) || 'nba', team: str(a?.team, 40), player: str(a?.player, 40) }),
  tennis_player: (a) => ({ player: str(a?.player, 40), league: lgId(a?.league) }),
  get_record: (a) => ({ league: lgId(a?.league), sport: sportId(a?.sport) }),
  app_help: (a) => ({ topic: str(a?.topic, 24).trim().toLowerCase() }),
};

// Tope de una respuesta de herramienta: textos de 300 caracteres, listas de 40 y, si aún no cabe, listas cada vez más cortas.
const shrink = (v, chars, items) => (typeof v === 'string' ? v.slice(0, chars) : Array.isArray(v) ? v.slice(0, items).map((x) => shrink(x, chars, items))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shrink(x, chars, items)])) : v);
// Textos que deben llegar enteros: el paso a paso de app_help mide hasta ~800 caracteres.
export const TEXT_MAX = { app_help: 1200 };
export function clip(value, max = 6000, chars = 300) {
  let out = shrink(value, chars, 40);
  for (let items = 20; JSON.stringify(out).length > max && items >= 1; items = Math.floor(items / 2)) out = shrink(out, 200, items);
  return JSON.stringify(out).length > max ? { error: 'La respuesta es demasiado larga: pide algo más concreto (una liga, un equipo o un mercado).' } : out;
}

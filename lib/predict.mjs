// Predicciones para el asistente (lib/chat.mjs): busca entre las Mejores apuestas (getPicks) de las ligas pedidas los
// partidos por jugar y devuelve cada pick en palabras con su hora de Colombia, probabilidad, cuota mínima, cuota justa y
// acierto. No guarda nada.
import { LEAGUES, leagueById } from '../public/leagues.js';
import { pickText } from '../public/picktext.js';
import { getPicks, getTennisGames } from './markets.mjs';
import { getGames } from './espn.mjs';
import { whenOf, dateOf } from './chat-time.mjs';

export const MAX_PICKS = 8; // tokens de la capa gratis de Gemini
export const TIMEOUT_MS = 12_000; // por liga: Gemini espera 20 s por ronda y Vercel corta a 60 s; una liga lenta se descarta
const r2 = (x) => Math.round(x * 100) / 100; // p con 2 decimales: lo que lee Gemini es lo que filtra y califica

export const normName = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const defaultGamesOf = (league, date) => (leagueById(league)?.sport === 'tennis' ? getTennisGames(league, date) : getGames(league, date));

// Veredicto fijo en código: Gemini lo copia en vez de calcularlo (en pruebas exageraba un 74 %). Ninguna apuesta se llama «segura».
export const verdictOf = (p) => (p >= 0.8 ? 'muy probable' : p >= 0.6 ? 'probable' : 'arriesgada');
const fmtOdds = (x) => x.toFixed(2), fmtPct = (p) => `${Math.round(p * 100)} %`;
// El usuario pide «80 % a cuota 1.70»: a ese porcentaje la justa ronda 1.25, así que se avisa con el pick más probable.
export function oddsNote(picks, odds) {
  const top = picks[0];
  if (!top || !(odds > 1) || picks.some((p) => p.fair >= odds)) return '';
  return `Ningún pick llega a la cuota ${fmtOdds(odds)} con su probabilidad: a ${fmtPct(top.p)} la cuota justa ronda ${fmtOdds(top.fair)}. Una casa rara vez paga más que la justa.`;
}

// Ligas que no respondieron (ESPN en 403, CDN lento): sin el aviso, una lista vacía se leía como «no hay partidos».
export const unanswered = (settled) => {
  const n = settled.filter((r) => r.status !== 'fulfilled').length;
  return n ? { warning: `No pude consultar ${n} de ${settled.length} ligas: no digas que no hay partidos o picks ahí, di que no se pudo consultar.` } : {};
};

export function filterPicks(rows, { minP = 0, team = '', market = '' } = {}) {
  const t = normName(team);
  return rows.filter((r) => r.p >= minP && (!t || normName(r.game).includes(t)) && (!market || r.market === market));
}

export async function findPicks({ league = '', sport = '', day = 'hoy', minP = 0, team = '', market = '', odds = 0 } = {},
  { model = null, book = null, picksOf = getPicks, gamesOf = defaultGamesOf, now = Date.now(), timeoutMs = TIMEOUT_MS, keep = () => true } = {}) {
  const { iso, ymd: date } = dateOf(day, now); // hoy, mañana o pasado mañana, en días de Colombia
  const ids = league ? [league] : LEAGUES.filter((l) => !sport || l.sport === sport).map((l) => l.id);
  const late = new Promise((_, rej) => setTimeout(() => rej(new Error('Liga sin respuesta a tiempo')), timeoutMs).unref?.());
  late.catch(() => {}); // sin ligas nadie compite con el plazo: su rechazo quedaría sin manejar y tumbaría el proceso
  const byLeague = await Promise.allSettled(ids.map((id) => Promise.race([late, (async () => {
    const [{ data }, games] = await Promise.all([picksOf(id, { date, model, book }), gamesOf(id, date)]);
    const gameOf = new Map(games.map((g) => [g.id, g]));
    return data.flatMap(({ gameId, picks }) => {
      const g = gameOf.get(gameId);
      if (g?.status?.state !== 'pre') return [];
      // Un pick por partido, el más probable del mercado pedido (o de todos): variedad y menos tokens. Uno suspect
      // (ventaja contra Betano demasiado alta: probable mal emparejamiento nuestro) no se recomienda. keep: filtro extra
      // (el canal de Telegram pide cuota de Betano de 1.55 o más), antes de escoger para no perder otro pick del partido.
      const top = picks.filter((p) => !p.suspect && (!market || p.market === market) && keep(p)).sort((a, b) => b.p - a.p)[0];
      return top ? [{ league: id, gameId, side: top.side, line: top.line, leagueTitle: leagueById(id)?.title ?? id, game: `${g.home?.name} vs ${g.away?.name}`, start: g.start, when: whenOf(g.start, now), pick: pickText(top, g),
        market: top.market, p: r2(top.p), verdict: verdictOf(r2(top.p)), minOdds: top.minOdds, fair: top.fair, record: top.record ?? null, featured: Boolean(top.featured),
        ...(top.betano != null && { betano: top.betano, edge: r2(top.edge), value: top.value }) }] : [];
    });
  })()])));
  const leagues = ids.filter((_, i) => byLeague[i].status === 'fulfilled');
  const rows = byLeague.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const want = minP > 1 ? minP / 100 : minP;
  const byP = (a, b) => b.p - a.p;
  let picks = filterPicks(rows, { minP: want, team, market }).sort(byP).slice(0, MAX_PICKS);
  // «Segura» en un día flojo: en vez de lista vacía, las 3 más altas marcadas belowMinP para que Gemini lo diga.
  const belowMinP = !picks.length && want > 0 && filterPicks(rows, { team, market }).length > 0;
  if (belowMinP) picks = filterPicks(rows, { team, market }).sort(byP).slice(0, 3);
  return { day: iso, leagues, picks, belowMinP, note: oddsNote(picks, Number(odds)), ...unanswered(byLeague) };
}

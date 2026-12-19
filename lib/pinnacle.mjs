// La línea de Pinnacle (la casa más afilada) por The Odds API, para los partidos que ESPN no trae con línea de DraftKings
// (jornadas de más adelante, ligas que ESPN no cubre). Mismo formato que lineOf de lib/book.mjs: insumo del modelo,
// nunca se muestra. Plan gratis: 500 créditos al mes y cada mercado cuesta 1 por llamada, así que una llamada por liga
// cada 12 h en memoria y se frena sola cuando quedan pocos.
import { fair as FAIR, fairPower, totalOk } from './book.mjs';

const SPORT_KEY = { nba: 'basketball_nba', laliga: 'soccer_spain_la_liga', epl: 'soccer_epl', ucl: 'soccer_uefa_champs_league', libertadores: 'soccer_conmebol_copa_libertadores' };
const TTL = 12 * 3_600_000, FAIL_TTL = 10 * 60_000, MIN_CREDITS = 50, MAX_GAP = 6 * 3_600_000;
const memo = new Map(); // liga -> { at, ttl, promise de eventos }

const words = (s) => new Set(String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter((w) => w.length >= 3));
// Palabras que comparten equipos distintos: solas no identifican a nadie ("Newcastle United" / "Manchester United").
const GENERIC = new Set(['united', 'city', 'real', 'atletico', 'club', 'deportivo', 'sporting', 'new', 'los', 'angeles', 'universidad', 'independiente']);
// El mismo equipo: un nombre contiene al otro ("LA Clippers" / "Los Angeles Clippers"), o comparten una palabra propia y
// lo que sobra no es genérico en los dos ("Manchester City" / "Manchester United" no; "Bayern Munich" / "Bayern München" sí).
const same = (a, b) => {
  const x = [...words(a)], y = words(b);
  const shared = x.filter((w) => y.has(w));
  if (!shared.length) return false;
  if (shared.length === Math.min(x.length, y.size)) return true;
  const generic = (ws) => ws.some((w) => GENERIC.has(w));
  return shared.some((w) => !GENERIC.has(w)) && !(generic(x.filter((w) => !y.has(w))) && generic([...y].filter((w) => !x.includes(w))));
};

// Línea de un evento de The Odds API → { ml, spread: { line /*local*/, p }, total: { line, p /*Más*/ } } sin margen, o null.
// Las líneas de cuarto (3.25) se saltan: lib/book.mjs las trataría como la media línea y sesgaría la cuota. Salvo el
// total de goles del fútbol (totalOk de lib/book.mjs), que sí se ajusta repartido en sus dos vecinas.
export const pinnacleLine = (ev, fair = FAIR) => bookLine(ev, ev?.bookmakers?.find((b) => b.key === 'pinnacle'), fair);
function bookLine(ev, book, fair = FAIR) {
  if (!book) return null;
  const outs = (k) => book.markets?.find((m) => m.key === k)?.outcomes ?? [];
  const get = (k, name) => outs(k).find((o) => o.name === name);
  const half = (x) => Number.isFinite(x) && (x * 4) % 2 === 0;
  const [h, d, a] = [get('h2h', ev.home_team), get('h2h', 'Draw'), get('h2h', ev.away_team)];
  const ml = fair([h?.price, ...(d ? [d.price] : []), a?.price]);
  const [sh, sa, over, under] = [get('spreads', ev.home_team), get('spreads', ev.away_team), get('totals', 'Over'), get('totals', 'Under')];
  const sp = half(sh?.point) ? fair([sh.price, sa?.price]) : null;
  const tp = totalOk(over?.point, ml) ? fair([over.price, under?.price]) : null;
  const out = { ...(ml && { ml }), ...(sp && { spread: { line: sh.point, p: sp[0] } }), ...(tp && { total: { line: over.point, p: tp[0] } }) };
  return Object.keys(out).length ? out : null;
}

// Casas que se piden (10 cuestan los mismos créditos que una, medido el 2026-11-20) y mínimo de precios distintos.
export const BOOKS = 'pinnacle,betfair_ex_eu,williamhill,unibet_eu,betsson,marathonbet,sport888,betclic,nordicbet,matchbook';
export const MIN_BOOKS = 3;
// Qué línea se usa para cotizar (close): false = Pinnacle sola, true = el consenso. Apagado: sin clave ni historial no se
// pudo medir que el consenso prediga mejor. Las casas se piden igual (mismos créditos) y las dos líneas salen en
// pinnacleLines (pin y consensus) para poder medirlo.
export const USE_CONSENSUS = false;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Consenso: mediana, por mercado, de las casas con precio distinto (varias marcas publican la misma cuota: cuentan
// una vez). Pinnacle fija qué hándicap y qué total se comparan; con menos de MIN_BOOKS queda su precio. Sin Pinnacle, null.
export function consensusLine(ev, fair = FAIR) {
  const pin = pinnacleLine(ev, fair);
  if (!pin) return null;
  const seen = new Set();
  const lines = ev.bookmakers.map((b) => bookLine(ev, b, fair)).filter((l) => l && !seen.has(JSON.stringify(l)) && seen.add(JSON.stringify(l)));
  const med = (pick) => { const xs = lines.map(pick).filter(Number.isFinite); return xs.length >= MIN_BOOKS ? median(xs) : null; };
  const ml = pin.ml?.map((_, i) => med((l) => (l.ml?.length === pin.ml.length ? l.ml[i] : NaN)));
  const sum = ml?.every((x) => x != null) ? ml.reduce((s, x) => s + x, 0) : 0; // las medianas no suman 1: se reparten
  const two = (k) => { const p = med((l) => (l[k]?.line === pin[k].line ? l[k].p : NaN)); return p == null ? pin[k] : { line: pin[k].line, p }; };
  return { ...(pin.ml && { ml: sum ? ml.map((x) => x / sum) : pin.ml }), ...(pin.spread && { spread: two('spread') }), ...(pin.total && { total: two('total') }) };
}

function eventsOf(league, { key, fetch, now }) {
  const hit = memo.get(league);
  if (hit && now() - hit.at < hit.ttl) return hit.promise;
  const markets = SPORT_KEY[league].startsWith('basketball') ? 'h2h,spreads,totals' : 'h2h,totals';
  const url = `https://api.the-odds-api.com/v4/sports/${SPORT_KEY[league]}/odds/?apiKey=${key}&bookmakers=${BOOKS}&markets=${markets}&oddsFormat=decimal`;
  const entry = { at: now(), ttl: TTL };
  entry.promise = fetch(url, { signal: AbortSignal.timeout(8000) }).then(async (res) => {
    if (!res.ok) throw new Error(`The Odds API ${res.status}`);
    // Con pocos créditos se espera un día entre llamadas: mejor sin línea que sin créditos para el resto del mes.
    if (Number(res.headers.get('x-requests-remaining')) < MIN_CREDITS) entry.ttl = 24 * 3_600_000;
    return res.json();
  }).catch(() => Object.assign(entry, { ttl: FAIL_TTL }) && []);
  memo.set(league, entry);
  return entry.promise;
}

// Con el margen quitado proporcional y, en pow, por potencias (como lineOf de lib/book.mjs).
const withPow = (f) => { const line = f(FAIR); return line && { ...line, pow: f(fairPower) }; };

// Líneas por id de partido de ESPN, { close, pin, consensus, at }: solo los partidos que se piden. Sin clave o sin liga,
// vacío. close: la que cotiza (USE_CONSENSUS); pin y consensus: las dos, siempre; at: de cuándo es la línea (la última
// actualización de Pinnacle o, sin ella, la hora de la llamada): está hasta 12–24 h en caché y el valor contra Betano
// solo se marca con una línea de la misma hora que la lectura (inSync en lib/markets.mjs).
export async function pinnacleLines(league, games, { key = process.env.ODDS_API_KEY ?? process.env.COFLAS_ODDS_API_KEY, fetch = globalThis.fetch, now = Date.now, consensus = USE_CONSENSUS } = {}) {
  const out = new Map();
  if (!key || !SPORT_KEY[league] || !games?.length) return out;
  const events = await eventsOf(league, { key, fetch, now });
  const fetchedAt = memo.get(league)?.at ?? now();
  for (const g of games) {
    const t = Date.parse(g.start);
    const ev = events.find((e) => Math.abs(Date.parse(e.commence_time) - t) <= MAX_GAP && same(e.home_team, g.home?.name) && same(e.away_team, g.away?.name));
    const pin = ev && withPow((f) => pinnacleLine(ev, f));
    if (!pin) continue;
    const cons = withPow((f) => consensusLine(ev, f));
    const upd = Date.parse(ev.bookmakers.find((b) => b.key === 'pinnacle').last_update);
    out.set(g.id, { close: consensus && cons ? cons : pin, open: null, pin, consensus: cons, at: Math.min(fetchedAt, Number.isFinite(upd) ? upd : fetchedAt) });
  }
  return out;
}
export const _reset = () => memo.clear();

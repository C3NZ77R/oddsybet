// Matemática de apuestas compartida por el navegador y los tests. Todas las cuotas en formato decimal.
// Convención: los datos inválidos devuelven null en vez de lanzar.

const sum = (xs) => xs.reduce((s, x) => s + x, 0);

// ---------- Cuotas ----------

export const decimalToAmerican = (d) => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));

export const americanToDecimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);

export const expectedValue = (prob, odds) => prob * odds - 1;

export const parlayOdds = (oddsList) => oddsList.reduce((p, o) => p * o, 1);

// ---------- cuánto poner (Ajustes y Telegram) ----------
export const TOPE_JUGADA = 0.02; // de una sola jugada, sobre el banco
// Lo que nuestro número se equivoca, en probabilidad: contra el cierre de la casa se aparta de 1.5 a 2.8 puntos (585 jugadas de 2026-27).
export const DUDA_P = 0.03;
/** Parte del banco para una jugada: f = frac · ventaja/(cuota − 1), con tope del 2 %, encogida por ventaja²/(ventaja² + error²). Kelly
 *  supone que la p es exacta: con ventaja igual al error queda en la mitad. Simulado con 400 apuestas y errores de 3 puntos, la caída
 *  típica del banco baja de 29 a 21 % y lo que crece, de 12.7 a 11.3 %; si la ventaja no era real, pierde la mitad. 0 sin ventaja. */
export function fraccion(p, odds, frac = 0.25, duda = DUDA_P) {
  const v = p * odds - 1;
  return p > 0 && p < 1 && odds > 1 && v > 0 ? Math.min(TOPE_JUGADA, (frac * v) / (odds - 1)) * (v * v / (v * v + (duda * odds) ** 2)) : 0;
}
/** Lo mismo para varias a la vez, [{ p, odds, partido }] → [fracción]: las de un partido ganan o pierden juntas y entre todas no pasan
 *  del tope de una sola; las del día, de `tope`. Con las 176 jugadas del registro que Betano pagaba con ventaja, sorteando 60 días, la
 *  caída del banco en el peor 5 % baja de 90 a 44 % (scripts/mercado-lab.mjs, banco). */
export function repartir(jugadas, { frac = 0.25, tope = 0.05 } = {}) {
  let f = jugadas.map((j) => fraccion(j.p, j.odds, frac));
  const suma = (de) => f.reduce((s, x, i) => s + (de(jugadas[i]) ? x : 0), 0), mayor = (g) => Math.max(...f.filter((_, i) => jugadas[i].partido === g));
  const cabe = new Map([...new Set(jugadas.map((j) => j.partido))].map((g) => [g, g == null ? 1 : Math.min(1, mayor(g) / suma((j) => j.partido === g) || 0)]));
  f = f.map((x, i) => x * cabe.get(jugadas[i].partido));
  const dia = Math.min(1, tope / suma(() => true) || 0);
  return f.map((x) => x * dia);
}

// ---------- Acierto, splits e insights ----------

const fin = (values) => (values ?? []).filter(Number.isFinite);
const isUnder = (side) => String(side).toLowerCase() === 'under';
const beats = (v, line, side) => (isUnder(side) ? v < line : v > line);

// pct excluye los push; null si no hay partidos decididos.
export function hitRate(values, line, side = 'Over') {
  const xs = fin(values);
  const hits = xs.filter((v) => beats(v, line, side)).length, pushes = xs.filter((v) => v === line).length;
  return { hits, pushes, n: xs.length, pct: xs.length > pushes ? hits / (xs.length - pushes) : null };
}

// Resultado de cada partido en el mismo orden de values: true = acierto, false = fallo, null = push (igual a la línea),
// como lo espera ui.hitBar (que lo quiere del más viejo al más reciente: invertir si values va del más reciente).
export const hitSeq = (values, line, side = 'Over') => fin(values).map((v) => (v === line ? null : beats(v, line, side)));

// Aciertos seguidos desde el más reciente (values[0]); un push corta la racha.
export function streak(values, line, side = 'Over') {
  let n = 0;
  for (const v of fin(values)) {
    if (!beats(v, line, side)) break;
    n++;
  }
  return n;
}

export function summarize(values) {
  const xs = fin(values).sort((a, b) => a - b), n = xs.length;
  if (!n) return { n, avg: null, median: null, min: null, max: null };
  return { n, avg: sum(xs) / n, median: n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2, min: xs[0], max: xs[n - 1] };
}

const DAY = 864e5;
// Partidos de otro jugador (su GameLog, una lista de partidos o de eventIds) → Set de eventIds.
const idSet = (x) => x && new Set([...(x.games ?? x)].map((g) => String(typeof g === 'object' ? g.eventId : g)));
export const totalOf = (g) => (Number.isFinite(g.teamScore) && Number.isFinite(g.oppScore) ? g.teamScore + g.oppScore : NaN);

// games: GameLog.games (del más reciente al más antiguo). Primero filtra y luego aplica la ventana,
// así "L10 de local" = los últimos 10 partidos de local. window: l5 | l10 | l20 | lN | h2h (con oppId) |
// season | prev | YYYY | all. daysRest: número exacto o '3+'. withAthlete/withoutAthlete: GameLog del
// compañero, o lista/Set de eventId en los que jugó. minTotal/maxTotal: puntos o goles del partido (totalOf).
/** @param {any[]} games @param {Record<string, any>} [opts] */
export function splitGames(games, { window = 'all', oppId, location = 'all', minMinutes, maxMinutes, daysRest, withAthlete, withoutAthlete, result = 'all', maxMargin, minTotal, maxTotal } = {}) {
  const list = games ?? [];
  const withSet = idSet(withAthlete), withoutSet = idSet(withoutAthlete);
  const rest = new Map(list.map((g, i) => [g, list[i + 1] ? Math.round((Date.parse(g.date) - Date.parse(list[i + 1].date)) / DAY) - 1 : null]));
  const restOk = (r) => daysRest == null || daysRest === '' || (Number.isFinite(r) && (String(daysRest).endsWith('+') ? r >= parseInt(daysRest, 10) : r === Number(daysRest)));
  const out = list.filter((g) =>
    (location === 'all' || g.home === (location === 'home')) &&
    (minMinutes == null || (g.minutes != null && g.minutes >= minMinutes)) &&
    (maxMinutes == null || (g.minutes != null && g.minutes <= maxMinutes)) &&
    restOk(rest.get(g)) &&
    (!withSet || withSet.has(String(g.eventId))) &&
    (!withoutSet || !withoutSet.has(String(g.eventId))) &&
    (result === 'all' || g.result === result) &&
    (maxMargin == null || (g.margin != null && Math.abs(g.margin) <= maxMargin)) &&
    (minTotal == null || totalOf(g) >= minTotal) &&
    (maxTotal == null || totalOf(g) <= maxTotal));
  const w = String(window).toLowerCase();
  const season = Math.max(...list.map((g) => g.season).filter(Number.isFinite));
  const lastN = /^l(\d+)$/.exec(w);
  if (lastN) return out.slice(0, +lastN[1]);
  if (w === 'h2h') return oppId == null ? [] : out.filter((g) => String(g.opp?.id) === String(oppId));
  if (w === 'season') return out.filter((g) => g.season === season);
  if (w === 'prev') return out.filter((g) => g.season === season - 1);
  if (/^\d{4}$/.test(w)) return out.filter((g) => g.season === +w);
  return out;
}

// Promedio y acierto con y sin un compañero, solo en las temporadas en que jugaron juntos.
// shortcut: un traspaso a mitad de temporada cuenta como "sin él" los partidos previos; afinar con el equipo de cada partido si molesta.
export function onOff(games, mate, valueOf, line, side = 'Over') {
  const list = games ?? [], ids = idSet(mate) ?? new Set();
  const seasons = new Set(list.filter((g) => ids.has(String(g.eventId))).map((g) => g.season));
  const part = (on) => {
    const vals = list.filter((g) => seasons.has(g.season) && ids.has(String(g.eventId)) === on).map(valueOf);
    const s = summarize(vals);
    return { n: s.n, avg: s.avg, pct: hitRate(vals, line, side).pct };
  };
  return { with: part(true), without: part(false) };
}

// Dos props ({ games, valueOf, line, side }) en los partidos que jugaron ambos, sin los push de ninguno.
export function pairHits(a, b) {
  const bv = new Map((b.games ?? []).map((g) => [String(g.eventId), b.valueOf(g)]));
  let n = 0, aHits = 0, bHits = 0, both = 0;
  for (const g of a.games ?? []) {
    const va = a.valueOf(g), vb = bv.get(String(g.eventId));
    if (!Number.isFinite(va) || !Number.isFinite(vb) || va === a.line || vb === b.line) continue;
    const ha = beats(va, a.line, a.side), hb = beats(vb, b.line, b.side);
    n++; aHits += +ha; bHits += +hb; both += +(ha && hb);
  }
  return { n, aHits, bHits, both };
}

const num = (x) => String(Math.round(x * 10) / 10);
const LOC = { all: '', home: ' de local', away: ' de visitante' };

// Insights de un jugador para la línea del prop, en ambos lados: racha seguida, k de los últimos n
// (total, local, visita) y promedio vs. línea. statDef: { key, name, from? } de stats.js.
/** @param {Record<string, any>} [args] */
export function insightsFor({ athlete, gamelog, prop, statDef } = {}) {
  const line = Number(prop?.line);
  const games = gamelog?.games ?? [];
  if (prop?.line == null || !Number.isFinite(line) || !games.length) return [];
  const key = statDef?.key ?? prop?.stat;
  const valueOf = (g) => {
    try {
      return statDef?.from ? statDef.from(g.stats ?? {}) : g.stats?.[key];
    } catch {
      return null;
    }
  };
  const who = athlete?.name ?? gamelog?.athlete?.name ?? prop?.player ?? 'El jugador';
  const stat = String(statDef?.name ?? statDef?.label ?? key ?? '').toLowerCase();
  const out = [];
  for (const location of ['all', 'home', 'away']) {
    const vals = fin(splitGames(games, { location }).map(valueOf));
    for (const side of ['Over', 'Under']) {
      const verb = side === 'Over' ? 'superó' : 'quedó por debajo de';
      const base = { side, line, location, stat: key };
      const s = streak(vals, line, side);
      if (s >= 4) {
        const avg = summarize(vals.slice(0, s)).avg;
        out.push({ ...base, type: 'streak', k: s, n: s, pct: 1, avg, text: `${who} ${verb} ${num(line)} ${stat} en ${s} partidos seguidos${LOC[location]} (promedio ${num(avg)})` });
        continue;
      }
      const top = [10, 20, 5]
        .filter((n) => vals.length >= n)
        .map((n) => ({ n, ...hitRate(vals.slice(0, n), line, side) }))
        .filter((r) => r.pct >= 0.7)
        .sort((a, b) => b.pct - a.pct || b.n - a.n)[0];
      if (top) {
        const avg = summarize(vals.slice(0, top.n)).avg;
        out.push({ ...base, type: 'kofn', k: top.hits, n: top.n, pct: top.pct, avg, text: `${who} ${verb} ${num(line)} ${stat} en ${top.hits} de sus últimos ${top.n} partidos${LOC[location]} (promedio ${num(avg)})` });
      }
    }
    // Promedio de los últimos 10 al menos un 20% lejos de la línea.
    const l10 = vals.slice(0, 10), avg = summarize(l10).avg;
    if (location === 'all' && l10.length >= 5 && line > 0 && Math.abs(avg - line) / line >= 0.2) {
      const side = avg > line ? 'Over' : 'Under', hr = hitRate(l10, line, side);
      out.push({ side, line, location, stat: key, type: 'avg', k: hr.hits, n: l10.length, pct: hr.pct, avg, text: `${who} promedia ${num(avg)} ${stat} en sus últimos ${l10.length} partidos, ${avg > line ? 'por encima' : 'por debajo'} de la línea de ${num(line)}` });
    }
  }
  const rank = { streak: 2, kofn: 1, avg: 0 };
  return out.sort((a, b) => rank[b.type] - rank[a.type] || b.pct - a.pct || b.n - a.n);
}

// ---------- Defensa rival (Opp Rank) ----------

// Favorabilidad de la defensa rival por tercios del rango [1..of] (1 = la que menos permite), según el lado: para Más,
// la defensa generosa (rank alto) es FAVORABLE y la tacaña UNFAVORABLE; para Menos, al revés. of < 3 → NEUTRAL (muy
// pocos equipos). La comparten el servidor (lib/opp-rank.mjs) y la vista de props, para que nunca den cosas distintas.
/** @returns {'FAVORABLE' | 'NEUTRAL' | 'UNFAVORABLE'} */
export function oppFavorability(rank, of, side) {
  if (!Number.isFinite(rank) || !Number.isFinite(of) || of < 3) return 'NEUTRAL';
  const frac = (rank - 1) / (of - 1); // 0 = la más tacaña, 1 = la más generosa
  const tier = frac >= 2 / 3 ? 'FAVORABLE' : frac <= 1 / 3 ? 'UNFAVORABLE' : 'NEUTRAL';
  if (!isUnder(side) || tier === 'NEUTRAL') return tier;
  return tier === 'FAVORABLE' ? 'UNFAVORABLE' : 'FAVORABLE';
}

const parseRec = (s) => {
  const m = /^(\d+)-(\d+)(?:-(\d+))?/.exec(String(s ?? '').trim());
  return m && { w: +m[1], l: +m[2], t: +(m[3] ?? 0) };
};
const recText = ({ w, l, t }) => `${w}-${l}${t ? `-${t}` : ''}`;
const recContext = (rec) => {
  const s = `${rec.key ?? ''} ${rec.label ?? ''}`.toLowerCase();
  if (/underdog|\bdog|no fav/.test(s)) return 'como no favorito';
  if (/fav/.test(s)) return 'como favorito';
  if (/home|local|casa/.test(s)) return 'de local';
  if (/road|away|visit/.test(s)) return 'de visitante';
  return /overall|total|general|^ats\b/.test(s) ? 'en la temporada' : null;
};

// Insights de equipo desde GameDetail: ATS de la temporada (total, local, visita, favorito, no favorito),
// récord como favorito/no favorito, ATS, over/under y ganados/perdidos en los últimos 5.
export function teamInsights(game) {
  const out = [];
  for (const team of ['home', 'away']) {
    const t = game?.[team];
    if (!t) continue;
    const name = t.name ?? t.abbr ?? (team === 'home' ? 'El local' : 'El visitante');
    const base = { team, teamId: t.id ?? null };
    for (const rec of game.ats?.[team] ?? []) {
      const ctx = recContext(rec), r = parseRec(rec.summary);
      if (!ctx || !r || r.w + r.l < 3) continue;
      const pct = r.w / (r.w + r.l);
      out.push({ ...base, type: 'ats', market: 'spread', k: r.w, n: r.w + r.l, pct, text: `${name} va ${recText(r)} (${Math.round(pct * 100)}%) contra el hándicap ${ctx}` });
    }
    for (const rec of game.records?.[team] ?? []) {
      const ctx = recContext(rec), r = parseRec(rec.summary);
      if ((ctx !== 'como favorito' && ctx !== 'como no favorito') || !r || r.w + r.l < 3) continue;
      const pct = r.w / (r.w + r.l);
      out.push({ ...base, type: ctx === 'como favorito' ? 'favorite' : 'underdog', market: 'moneyline', k: r.w, n: r.w + r.l, pct, text: `${name} va ${recText(r)} (${Math.round(pct * 100)}%) ${ctx} esta temporada` });
    }
    const last = game.lastFive?.[team] ?? [];
    const count = (xs, f, v) => xs.filter((g) => g[f] === v).length;
    const ats = last.filter((g) => ['W', 'L', 'P'].includes(g.ats));
    if (ats.length >= 3) {
      const r = { w: count(ats, 'ats', 'W'), l: count(ats, 'ats', 'L'), t: count(ats, 'ats', 'P') };
      if (r.w + r.l) out.push({ ...base, type: 'ats-last', market: 'spread', k: r.w, n: r.w + r.l, pct: r.w / (r.w + r.l), text: `${name} va ${recText(r)} contra el hándicap en sus últimos ${ats.length} partidos` });
    }
    const ou = last.filter((g) => ['O', 'U', 'P'].includes(g.ou));
    if (ou.length >= 3) {
      const o = count(ou, 'ou', 'O'), u = count(ou, 'ou', 'U');
      const [k, side] = o >= u ? [o, 'Over'] : [u, 'Under'];
      if (k / ou.length >= 0.6) out.push({ ...base, type: 'ou', market: 'total', side, k, n: ou.length, pct: k / ou.length, text: `Los partidos de ${name} terminaron ${side === 'Over' ? 'por encima' : 'por debajo'} del total en ${k} de los últimos ${ou.length}` });
    }
    const su = last.filter((g) => g.result === 'W' || g.result === 'L');
    const w = count(su, 'result', 'W'), l = su.length - w;
    if (su.length >= 3 && Math.max(w, l) / su.length >= 0.8) {
      out.push({ ...base, type: 'form', market: 'moneyline', k: w, n: su.length, pct: w / su.length, text: `${name} ${w >= l ? `ganó ${w}` : `perdió ${l}`} de sus últimos ${su.length} partidos` });
    }
  }
  return out;
}

// ---------- Distribuciones ----------

// Φ(x) con el algoritmo de Hart (West 2005), error ~1e-15.
export function normCdf(x) {
  const ax = Math.abs(x);
  let c = 0;
  if (ax <= 37) {
    const e = Math.exp(-ax * ax / 2);
    if (ax < 7.07106781186547) {
      let n = 3.52624965998911e-2 * ax + 0.700383064443688;
      n = n * ax + 6.37396220353165; n = n * ax + 33.912866078383; n = n * ax + 112.079291497871;
      n = n * ax + 221.213596169931; n = n * ax + 220.206867912376;
      let d = 8.83883476483184e-2 * ax + 1.75566716318264;
      d = d * ax + 16.064177579207; d = d * ax + 86.7807322029461; d = d * ax + 296.564248779674;
      d = d * ax + 637.333633378831; d = d * ax + 793.826512519948; d = d * ax + 440.413735824752;
      c = (e * n) / d;
    } else {
      c = e / (ax + 1 / (ax + 2 / (ax + 3 / (ax + 4 / (ax + 0.65))))) / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}

// En espacio logarítmico: sin desbordes por factoriales grandes.
const lnFactorial = (n) => {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
};

export function poissonPmf(k, lambda) {
  if (!Number.isInteger(k) || k < 0 || !(lambda >= 0)) return 0;
  if (lambda === 0) return k === 0 ? 1 : 0;
  return Math.exp(-lambda + k * Math.log(lambda) - lnFactorial(k));
}

// ---------- Precios del modelo Oddsy (lib/pricing.mjs los reexporta; el navegador cotiza líneas personalizadas) ----------
export const MARGIN = 0.05;
// Por encima, la cuota Oddsy topa en 1.01 y deja de cobrar el margen: esas selecciones no se publican.
export const MAX_P = 1 / (1.01 * (1 + MARGIN));
const clampOdds = (o) => Math.min(101, Math.max(1.01, o));
// La Oddsy se trunca a 2 decimales: redondeando hacia arriba, p·cuota pasaba de 1/(1 + MARGIN).
export const price = (p) => ({ p, fair: Math.round(clampOdds(1 / p) * 100) / 100, oddsy: Math.floor(clampOdds(1 / (p * (1 + MARGIN))) * 100 + 1e-9) / 100 }); // + 1e-9: 1.13 llega como 112.999…

// Binomial negativa por recurrencia; sin sobredispersión cae a Poisson.
export function negBinPmf(k, mean, variance) {
  if (!(variance > mean)) return poissonPmf(k, mean);
  const r = (mean * mean) / (variance - mean);
  const q = variance > 0 ? mean / (r + mean) : 0;
  let pk = Math.pow(1 - q, r);
  for (let i = 1; i <= k; i++) pk *= ((i - 1 + r) / i) * q;
  return pk;
}

// P(X > line); con línea entera usa P(X >= line + 0.5) (sin push).
export function normalOver(mu, sigma, line) {
  const cut = Number.isInteger(line) ? line + 0.5 : line;
  return 1 - normCdf((cut - mu) / sigma);
}

// Asimetría de los puntos y sus sumas: k · desvío / media, con tope. Con la normal a secas, a un jugador de menos de 8 puntos
// de media le dábamos 50 % al Más y salía 43 %. scripts/jugadores-lab.mjs, NBA 2025-26 para ajustar y 2026-27 para medir.
export const PROP_ASIM = { k: 0.4, max: 0.5 };

// P(más de line) de un prop (lib/props.mjs): normal o binomial negativa con la media y la varianza del jugador. En una
// línea entera el push se descuenta (la apuesta se devuelve); acotada a [0.01, 0.99].
export function propOver(kind, mean, variance, line) {
  if (kind === 'binary') return Math.min(0.99, Math.max(0.01, line < 1 ? mean : 0)); // 0/1 por partido (doble-doble): la media es P(Más 0.5)
  let over, under;
  if (kind === 'normal') {
    // Con asimetría (Edgeworth de primer orden): los puntos tienen cola hacia arriba y la mediana queda por debajo de la media.
    const sd = Math.max(Math.sqrt(variance), 1), g = mean > 0 ? Math.min(PROP_ASIM.max, PROP_ASIM.k * sd / mean) : 0;
    const cola = (cut) => { const z = (cut - mean) / sd, zc = Math.max(-2.5, Math.min(2.5, z)); return 1 - normCdf(z) + g / 6 * (zc * zc - 1) * Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI); };
    over = cola(Number.isInteger(line) ? line + 0.5 : line);
    under = Number.isInteger(line) ? 1 - cola(line - 0.5) : 1 - over;
  } else {
    // P(X ≤ k) sumando la misma recurrencia de negBinPmf de una pasada (antes la repetía desde cero por cada valor).
    const r = variance > mean ? (mean * mean) / (variance - mean) : 0, q = r ? mean / (r + mean) : 0, p0 = r ? Math.pow(1 - q, r) : Math.exp(-mean);
    const cdf = (k) => { let pk = p0, t = p0; for (let i = 1; i <= k; i++) { pk *= r ? ((i - 1 + r) / i) * q : mean / i; t += pk; } return t; };
    over = 1 - cdf(line);
    under = Number.isInteger(line) ? (line > 0 ? cdf(line - 1) : 0) : 1 - over;
  }
  return Math.min(0.99, Math.max(0.01, over / (over + under)));
}

export const MIN_GAMES = 8;
export const NORMAL = new Set(['pts', 'pra', 'pr', 'pa']); // volúmenes altos: normal; el resto, binomial negativa

// La línea .5 donde Más queda más cerca del 50 %, como la pone Betano (una línea por jugador, 2026-11-04). Con la mediana
// + 0.5, un jugador de 1 robo quedaba en 1.5 con el Menos al 75 %, y Betano lo tiene en 0.5.
export function bookLine(kind, mean, variance) {
  if (!Number.isFinite(mean) || !Number.isFinite(variance)) return null; // con NaN el ciclo de abajo no termina
  const off = (l) => Math.abs(propOver(kind, mean, variance, l) - 0.5);
  let line = 0.5;
  while (propOver(kind, mean, variance, line + 1) >= 0.5) line += 1;
  return off(line + 1) < off(line) ? line + 1 : line;
}

// Factor de la varianza por deporte y forma, y centro de la varianza: 'all' (la media de todos los partidos) o 'blend'
// (la media mezclada m). scripts/props-backtest.mjs → docs/accuracy.json → props.nba (NBA 2025-26 y lo que va de 2026-27):
// en los conteos la varianza muestral de dos temporadas es mayor que la del partido siguiente (incluye los cambios de
// rol) y ×0.7 baja el log-loss en la prueba y en la reserva (casi todo en la línea propia; lejos de ella las colas quedan
// algo confiadas); en la normal ×1 es el mínimo (×0.9 y ×1.1 pierden, y de ×1.2 a ×1.8, más). Centrar en la mezcla sube la
// varianza y pierde: queda apagado.
// Medido otra vez el 2026-12-27 en una escalera de líneas (de 0.6 a 1.6 veces la propia) y con 530 jugadores
// (scripts/jugadores-lab.mjs): el ×0.7 parejo dejaba cortas las colas de los rebotes, las asistencias, los triples y los tiros
// libres. Ahora va por estadística, ajustado en la 2025-26: −0.0016 ± 0.0001 allá y −0.0023 ± 0.0002 en la 2026-27.
/** @type {Record<string, Record<string, number>>} */
export const PROP_VAR = { basketball: { normal: 1, count: 0.7, reb: 0.9, ast: 0.9, '3pm': 1, ra: 0.9, stl: 0.7, blk: 0.7, sb: 0.8, to: 0.8, fgm: 0.9, ftm: 1.1, fta: 1.1 } };
// Varianza / media típica de cada estadística en la rotación de la NBA 2025-26. La varianza de cada jugador se encoge hacia
// ella con peso k partidos: con 10 partidos la suya sola es casi ruido. Conteos −0.0003 ± 0.0001 y puntos −0.0004 ± 0.0001 en la prueba.
/** @type {Record<string, { k: number, razon: Record<string, number> }>} */
export const PROP_LIGA = { basketball: { k: 40, razon: { pts: 3.26, reb: 1.44, ast: 1.28, '3pm': 1.18, pra: 3.43, pr: 3.36, pa: 3.22, ra: 1.68, stl: 1.07, blk: 1.11, sb: 1.13, to: 1.03, fgm: 1.3, ftm: 1.95, fta: 2.15 } } };
export const PROP_CENTER = /** @type {'all' | 'blend'} */ ('all');

// Pesos de la media por deporte y forma: [últimos 5, últimos 10, últimos 20, todos]. Sin pesos medidos (fútbol, los
// binarios), los de siempre: 0.2 de los últimos 5, 0.5 de los 10 y 0.3 de todos. Baloncesto: scripts/props-outlier-backtest.mjs
// (NBA 2025-26 para ajustar, 2026-27 hasta el 2026-12-20 para medir, log-loss pareado por partido contra producción en su
// línea, docs/accuracy.json → props.nbaOutlier): la forma reciente pesaba de más; con más peso a los 20 y a todos, −0.00447
// ± 0.00064 en la prueba (−0.00470 ± 0.00039 en el ajuste), parecido en las dos mitades. Los conteos (rebotes, robos,
// tapones, tiros libres) ganan más. La WNBA usa los mismos, sin medir aparte (como PROP_VAR).
export const PROP_MIX = { basketball: { normal: [0.2, 0.2, 0.3, 0.3], count: [0.1, 0.2, 0.2, 0.5] } };
// Sesgo de la media: en la línea que el modelo ponía al 50 % el Más salía menos (NBA 2025-26: 47.1 % en la normal; 2026-27:
// 43.6 % en los puntos). Media × este factor: −0.00049 ± 0.00020 en la prueba y −0.00045 ± 0.00015 en el ajuste (casi todo
// en la primera mitad de la temporada: en la segunda, −0.00002 ± 0.00025).
export const PROP_BIAS = { basketball: { normal: 0.98, count: 0.99 } };
// La media del prop. values: del más reciente al más viejo.
export function propMean(values, kind, sport) {
  const avg = (xs) => sum(xs) / xs.length, w = PROP_MIX[sport]?.[kind], bias = PROP_BIAS[sport]?.[kind] ?? 1;
  if (!w) return (0.5 * avg(values.slice(0, 10)) + 0.3 * avg(values) + 0.2 * avg(values.slice(0, 5))) * bias;
  return (w[0] * avg(values.slice(0, 5)) + w[1] * avg(values.slice(0, 10)) + w[2] * avg(values.slice(0, 20)) + w[3] * avg(values)) * bias;
}

// values: del más reciente al más viejo. null con menos de MIN_GAMES partidos. kind 'binary': la media es P(Más 0.5).
// sport: para los pesos de la media y el factor de la varianza (sin él, o en un deporte sin medir, los de siempre y ×1).
// stat: la estadística, para su factor de varianza y la razón de la liga (sin ella, los de su forma).
export function propLine(values, kind = 'count', sport, stat) {
  values = values.filter(Number.isFinite);
  if (values.length < MIN_GAMES) return null;
  const avg = (xs) => sum(xs) / xs.length;
  const m = propMean(values, kind, sport);
  const c = PROP_CENTER === 'blend' ? m : avg(values);
  const liga = PROP_LIGA[sport], razon = kind === 'binary' ? undefined : liga?.razon[stat], n = values.length;
  const propia = values.reduce((s, x) => s + (x - c) ** 2, 0) / (n - 1);
  const variance = (PROP_VAR[sport]?.[stat] ?? PROP_VAR[sport]?.[kind] ?? 1) * (razon ? (n * propia + liga.k * razon * m) / (n + liga.k) : propia);
  const line = kind === 'binary' ? 0.5 : bookLine(kind, m, variance);
  return { line, mean: m, variance, pOver: propOver(kind, m, variance, line) };
}

// Lógica de la portada «Hoy» (views/hoy.js), sin DOM: puntuar picks, juntar las ligas del día y repartirlas en
// «En vivo ahora», «Empiezan pronto» y «Mejores del día», el resumen de arriba y el registro reciente sumado.

export const MIN_P = 0.5; // por debajo no es un pick (igual que Mejores apuestas)
export const SOON_MS = 3 * 3600_000; // «Empiezan pronto»: lo que arranca en las próximas 3 horas
export const PER_GAME = 2; // picks que se muestran por partido en la portada
export const EXTRA_MIN_P = 0.55; // el segundo pick de un partido solo entra si pasa de aquí: un 51 % es ruido en una portada
export const BEST_FIRST = 8; // «Mejores del día» muestra estos y el resto queda tras «Ver más»
export const RECORD_MIN_N = 30; // tramo del backtest con muestra suficiente (igual que views/picks.js)

const MEASURED_BONUS = 0.05; // liga con precisión medida fuera de muestra: su 60 % vale más que el de una sin medir
const EDGE_CAP = 0.15; // una ventaja mayor casi siempre es un mal emparejamiento; no suma más
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Calidad de un pick: su probabilidad, más la ventaja contra la cuota leída (solo si no es sospechosa), más lo que
// la evidencia sostiene (liga medida; tramo del backtest que cumplió o no lo que prometía). Más alto = mejor.
export function scorePick(p, acc = null) {
  if (!p) return 0;
  let s = num(p.p);
  if (p.betano != null && !p.suspect && num(p.edge) > 0) s += Math.min(num(p.edge), EDGE_CAP) * 0.5;
  if (acc?.measured === true) s += MEASURED_BONUS;
  const r = p.record;
  if (r && num(r.n) >= RECORD_MIN_N && r.hit != null && r.said != null) s += clamp(num(r.hit) - num(r.said), -0.03, 0.03);
  return Math.round(s * 1e4) / 1e4;
}

// 'in' = en juego; un partido «pre» cuya hora ya pasó se trata como por empezar (ESPN tarda en cambiarlo).
export const stateOf = (g) => g?.status?.state ?? null;
const startMs = (g) => Date.parse(g?.start);

// Los picks que la portada enseña de un partido: el del partido (★) primero y luego por calidad.
export function topPicks(picks, acc, max = PER_GAME) {
  return (picks ?? []).filter((p) => num(p?.p) >= MIN_P)
    .map((p) => ({ p, s: scorePick(p, acc) }))
    .sort((a, b) => Number(Boolean(b.p.featured)) - Number(Boolean(a.p.featured)) || b.s - a.s)
    .slice(0, Math.max(1, max)).map((x) => x.p).filter((p, i) => i === 0 || num(p.p) >= EXTRA_MIN_P);
}

// entries: [{ lg: { id, title, sport }, games: [...] (/api/games), picks: [...] (/api/picks .data), acc (/api/picks .accuracy), day }]
// → { live, soon, best, counts }. Cada elemento: { lg, g, picks, all, x, score, day, starts }.
//   live: en juego (con o sin pick), por liga y hora. soon: empiezan en SOON_MS, por hora. best: el resto del día, por calidad.
//   Una liga con acc.publish === false no aporta picks (sus partidos sí cuentan en el resumen).
export function buildDay(entries, now = Date.now()) {
  const live = [], soon = [], best = [];
  const counts = { games: 0, picks: 0, live: 0, leagues: 0, done: 0, hidden: 0 };
  for (const e of entries ?? []) {
    const games = e?.games ?? [];
    if (!games.length) continue;
    counts.leagues += 1;
    counts.games += games.length;
    const show = e.acc?.publish !== false;
    const byGame = new Map((e.picks ?? []).map((x) => [String(x.gameId), x]));
    for (const g of games) {
      const st = stateOf(g);
      if (st === 'post') counts.done += 1;
      const x = byGame.get(String(g.id));
      const all = show ? (x?.picks ?? []).filter((p) => num(p?.p) >= MIN_P) : [];
      if (!show && (x?.picks ?? []).some((p) => num(p?.p) >= MIN_P) && st === 'pre') counts.hidden += 1;
      const picks = topPicks(all, e.acc);
      const item = { lg: e.lg, g, picks, all, x: x?.x ?? null, day: e.day ?? null, starts: startMs(g), score: picks.length ? Math.max(...picks.map((p) => scorePick(p, e.acc))) : 0 };
      if (st === 'in') { counts.live += 1; live.push(item); continue; }
      if (st !== 'pre' || !picks.length) continue;
      counts.picks += picks.length; // los que se ven
      (Number.isFinite(item.starts) && item.starts - now <= SOON_MS ? soon : best).push(item);
    }
  }
  const byStart = (a, b) => (a.starts || 0) - (b.starts || 0) || b.score - a.score;
  live.sort((a, b) => Number(b.picks.length > 0) - Number(a.picks.length > 0) || byStart(a, b));
  soon.sort(byStart);
  best.sort((a, b) => b.score - a.score || byStart(a, b));
  return { live, soon, best, counts };
}

// «en 25 min», «en 2 h 10 min», «ya empieza» (la hora pasó y aún figura como por jugar).
export function startsIn(start, now = Date.now()) {
  const ms = (typeof start === 'number' ? start : Date.parse(start)) - now;
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'ya empieza';
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `en ${min} min`;
  const hrs = Math.floor(min / 60), rest = min % 60;
  return rest ? `en ${hrs} h ${rest} min` : `en ${hrs} h`;
}

// Registro reciente de todas las ligas (/api/record de cada una; null = sin registro) sumado.
// → { week, month: { won, lost, n, hit, promised } | null, yesterday: { won, n } | null } | null
export function mergeRecords(records) {
  const list = (records ?? []).filter((r) => r && r.since);
  if (!list.length) return null;
  const sum = (i) => {
    let won = 0, lost = 0, prom = 0;
    for (const r of list) {
      const w = r.windows?.[i];
      const n = num(w?.won) + num(w?.lost);
      if (!n) continue;
      won += num(w.won); lost += num(w.lost); prom += num(w.promised) * n;
    }
    const n = won + lost;
    return n ? { won, lost, n, hit: won / n, promised: prom / n } : null;
  };
  // El último día cerrado de cada liga: «ayer» solo si todas las que aportan lo marcan como ayer.
  const closed = list.flatMap((r) => (r.day?.yesterday ? r.day.picks ?? [] : [])).filter((p) => p.status === 'ganada' || p.status === 'perdida');
  const yesterday = closed.length ? { won: closed.filter((p) => p.status === 'ganada').length, n: closed.length } : null;
  const week = sum(0), month = sum(1);
  return week || month || yesterday ? { week, month, yesterday } : null;
}

// Tono de un tramo del registro: cumplió lo prometido, quedó cerca o por debajo (igual que el registro de la liga).
export const recordTone = (w) => (!w ? 'neutral' : w.hit >= w.promised ? 'pos' : w.hit >= w.promised - 0.05 ? 'warn' : 'neg');

// El pick para el boleto (store.addPick), con el mismo id que arma Partidos para la misma selección: así no se duplica
// si se añade desde las dos pantallas. price: la cuota justa del modelo (la portada no trae la de Oddsy con margen).
export function slipPick(lg, g, p, text) {
  const tennis = lg.sport === 'tennis';
  const short = (t) => t?.abbr || t?.name || '';
  const matchup = tennis ? `${short(g.home)} vs ${short(g.away)}` : `${short(g.away)} @ ${short(g.home)}`;
  const line = p.line != null ? ` ${Math.abs(p.line)}` : '';
  return { id: `oddsy:${lg.id}:${g.id}:${p.market}:${p.label}${line}:${p.name}`, label: `${text} · ${matchup}`, price: p.fair ?? p.minOdds, book: 'oddsy', league: lg.id, gameId: g.id };
}

// Texto del pie de carga: qué falta y qué falló. titles: id → nombre de la liga.
export function loadText({ pending = [], failed = [] }, total, titleOf = (id) => id) {
  const names = (ids) => ids.map(titleOf).join(', ');
  if (pending.length) return `Cargando ${total - pending.length} de ${total} ligas…`;
  if (failed.length) return failed.length === total ? 'Ninguna liga respondió.' : `No ${failed.length === 1 ? 'respondió' : 'respondieron'}: ${names(failed)}.`;
  return '';
}

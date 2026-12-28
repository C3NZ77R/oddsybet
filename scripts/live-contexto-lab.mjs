// ¿Cuánto menos le falta a un jugador cuando el partido ya está decidido o cuando tiene muchas faltas? Mide minutesLeft (public/live.js)
// jugada a jugada en la NBA: puntos, rebotes y asistencias al final del 1.º, 2.º y 3.er cuarto, con la línea que habría salido del historial
// de antes del partido. Se escoge con una muestra de la temporada pasada y se prueba con una de la actual.
// Uso: node scripts/live-contexto-lab.mjs   Todo queda en .cache/espn vía politeFetch (la primera vez baja unos 540 resúmenes: varios minutos).
import { fileURLToPath } from 'node:url';
import { boxPlayers, getGamelog, getPastSeason, getSeasonResults } from '../lib/espn.mjs';
import { propLine } from '../public/betmath.js';
import { CONTEXT, clockSecs, foulTrouble, liveOver, minutesLeft, playerShare, remaining } from '../public/live.js';
import { zPorGrupo } from '../lib/pruebas.mjs';
import { politeFetch } from './backtest.mjs';
import { cumulative } from './live-props-backtest.mjs';

const RESUMEN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=', JUGADORES = 200, CORTES = [1, 2, 3];
const media = (xs, f) => xs.reduce((s, x) => s + f(x), 0) / xs.length, acota = (p) => Math.min(1 - 1e-4, Math.max(1e-4, p)), ll = (p, si) => -Math.log(si ? p : 1 - p);

/** Minutos en cancha al final de cada corte. ESPN no los da: salen de los cambios (error mediano 0,3 min contra la planilla). */
export function minutosPorCorte(plays) {
  const out = new Map();
  for (const q of new Set(plays.map((p) => p.period?.number))) {
    const largo = q > 4 ? 300 : 720, dentro = new Map(), mins = new Map(), suma = (id, s) => mins.set(id, (mins.get(id) ?? 0) + s);
    for (const p of plays.filter((x) => x.period?.number === q)) {
      const t = largo - Math.min(largo, clockSecs(p.clock?.displayValue) ?? 0), ids = (p.participants ?? []).map((x) => x.athlete?.id).filter(Boolean);
      if (p.type?.text === 'Substitution') {
        const [entra, sale] = ids;
        if (sale) { if (dentro.has(sale)) { suma(sale, t - dentro.get(sale)); dentro.delete(sale); } else if (!mins.has(sale)) suma(sale, t); } // salió sin haber actuado: estaba desde el inicio
        if (entra) dentro.set(entra, t);
      } else if (!/technical/i.test(p.type?.text ?? '')) for (const id of ids) if (!dentro.has(id) && !mins.has(id)) dentro.set(id, 0);
    }
    for (const [id, t] of dentro) suma(id, largo - t);
    for (const [id, s] of mins) { const v = out.get(id) ?? [0, 0, 0]; CORTES.forEach((k, i) => { if (q <= k) v[i] += s / 60; }); out.set(id, v); }
  }
  return out;
}
/** Faltas personales al final de cada corte (las técnicas no cuentan para salir). */
export function faltasPorCorte(plays) {
  const out = new Map();
  for (const p of plays) {
    const id = p.participants?.[0]?.athlete?.id, t = p.type?.text ?? '';
    if (!id || !/foul/i.test(t) || /technical|turnover|flopping|defensive 3/i.test(t)) continue;
    const v = out.get(id) ?? [0, 0, 0]; CORTES.forEach((k, i) => { if (p.period?.number <= k) v[i]++; }); out.set(id, v);
  }
  return out;
}

/** Los partidos de la muestra (300 de la temporada pasada y 230 de la actual) y los jugadores con más minutos en ellos. lee(json, partido): qué guardar de cada uno. */
export async function muestraNba(lee = () => null) {
  const pide = politeFetch(globalThis.fetch, { dir: fileURLToPath(new URL('../.cache/espn/', import.meta.url)), timeoutMs: 15_000 }); globalThis.fetch = pide;
  const orden = (rs) => rs.sort((a, b) => a.date.localeCompare(b.date)), muestra = (xs, n) => xs.filter((_, i) => i % Math.max(1, Math.floor(xs.length / n)) === 0);
  const actual = orden((await getSeasonResults('nba')).filter((r) => r.date > '2026-10-20')), pasada = orden((await getPastSeason('nba', 1)).results);
  const juegos = [...muestra(pasada, 300).map((r) => ({ ...r, prueba: false })), ...muestra(actual, 230).map((r) => ({ ...r, prueba: true }))], jugados = new Map();
  for (const g of juegos) {
    const r = await pide(RESUMEN + g.id).catch(() => null), j = r?.ok ? await r.json() : null; if (!j?.plays?.length) continue;
    const box = boxPlayers(j, 'basketball'); lee(j, g, box);
    for (const p of box) if (p.stats.min > 0) jugados.set(p.id, (jugados.get(p.id) ?? 0) + p.stats.min);
  }
  return { juegos, ids: [...jugados].sort((a, b) => b[1] - a[1]).slice(0, JUGADORES).map(([id]) => id) };
}
async function filas() {
  const planillas = new Map(), { juegos, ids } = await muestraNba((j, g, box) => {
    planillas.set(g.id, { box, casa: String(j.header.competitions[0].competitors.find((c) => c.homeAway === 'home')?.team?.id), cum: cumulative(j.plays), mins: minutosPorCorte(j.plays), faltas: faltasPorCorte(j.plays), marca: CORTES.map((k) => j.plays.filter((p) => p.period?.number <= k).at(-1)) });
  });
  const historial = new Map();
  for (const id of ids) { const gs = []; for (const s of [2025, 2026, 2027]) gs.push(...(await getGamelog('nba', id, s, { athlete: { id } }).catch(() => ({ games: [] }))).games); historial.set(id, gs); }
  const out = [];
  for (const g of juegos) {
    const x = planillas.get(g.id); if (!x) continue;
    const desde = g.prueba ? '2025-10-01' : '2024-10-01'; // la temporada en curso y la anterior, como la app
    for (const p of x.box) {
      const antes = (historial.get(p.id) ?? []).filter((h) => h.date < g.date && h.date >= desde && h.eventId !== g.id).sort((a, b) => b.date.localeCompare(a.date));
      if (!(p.stats.min > 0) || antes.length < 10) continue;
      for (const [s, kind] of [['pts', 'normal'], ['reb', 'count'], ['ast', 'count']]) {
        const c = x.cum.get(p.id)?.[s] ?? [0, 0, 0, 0], l = propLine(antes.map((h) => h.stats[s]).filter((v) => v != null), kind, 'basketball');
        if (!l || l.pOver < 0.03 || l.pOver > 0.97 || c.at(-1) !== p.stats[s]) continue; // si las jugadas no suman la planilla, no se usa
        CORTES.forEach((k, i) => { if (c[i] <= l.line) out.push({ g: g.id, prueba: g.prueba, s, kind, k, current: c[i], line: l.line, mean: l.mean, variance: l.variance, si: c.at(-1) > l.line,
          margin: (p.teamId === x.casa ? 1 : -1) * (x.marca[i].homeScore - x.marca[i].awayScore), fouls: x.faltas.get(p.id)?.[i] ?? 0, played: x.mins.get(p.id)?.[i] ?? 0 }); });
      }
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = (r, m) => acota(liveOver(r.kind, r.current, remaining({ current: r.current, progress: playerShare('basketball', r.k / 4), mean: r.mean, variance: r.variance, ...m }), r.line));
  const nada = { minutes: 1, inflate: 1 }, ctx = (r) => ({ fouls: r.fouls, period: r.k, league: 'nba', margin: r.margin, progress: r.k / 4, played: r.played });
  const REGLAS = { 'paliza (lo que usa la app)': (r) => minutesLeft({ ...ctx(r), fouls: 0 }), 'solo faltas (apagado)': (r) => minutesLeft({ ...ctx(r), margin: 0 }, { ...CONTEXT, on: true }), 'las dos': (r) => minutesLeft(ctx(r), { ...CONTEXT, on: true }) };
  const ece = (xs, f) => [...Map.groupBy(xs, (r) => Math.min(9, Math.floor(f(r) * 10))).values()].reduce((s, v) => s + v.length * Math.abs(media(v, f) - media(v, (r) => +r.si)), 0) / xs.length;
  const rs = await filas(); for (const r of rs) r.p0 = p(r, nada);
  for (const [n, xs] of [['ajuste', rs.filter((r) => !r.prueba)], ['prueba', rs.filter((r) => r.prueba)]]) {
    console.log(n + ':', new Set(xs.map((r) => r.g)).size, 'partidos,', xs.length, 'líneas vivas;', xs.filter((r) => foulTrouble(r.fouls, r.k, 'nba')).length, 'con problema de faltas');
    for (const [k, m] of Object.entries(REGLAS)) {
      const una = (ys) => { const de = media(ys, (r) => ll(r.p0, r.si)), a = media(ys, (r) => ll(p(r, m(r)), r.si)); return de.toFixed(4) + ' → ' + a.toFixed(4) + ' z ' + zPorGrupo(ys.map((r) => { const d = ll(p(r, m(r)), r.si) - ll(r.p0, r.si); return { g: r.g, d, v: d * d }; })).toFixed(2); };
      console.log('  ' + k.padEnd(28), una(xs), '| ECE', ece(xs, (r) => r.p0).toFixed(4), '→', ece(xs, (r) => p(r, m(r))).toFixed(4), '|', ['pts', 'reb', 'ast'].map((s) => s + ' ' + una(xs.filter((r) => r.s === s)).split('z ')[1]).join(', '));
    }
  }
}

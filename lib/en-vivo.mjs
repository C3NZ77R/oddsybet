// Lo que decimos de un partido mientras se juega: la misma respuesta para la app (/api/app/partido) y para el asistente.
// Siempre parte de lo que publicamos antes del partido y le suma el reloj y el marcador. Lo que no se puede calcular queda en null.
import { futbolEnVivo, basketEnVivo } from '../public/live.js';
import { leagueById } from '../public/leagues.js';
import { shortSets } from './tennis.mjs';
import { probEnVivo } from './tennis-vivo.mjs';

const r3 = (x) => Math.round(Math.min(0.999, Math.max(0.001, x)) * 1000) / 1000; // hasta que acabe, nadie está en 0 ni en 100 %
/** Lados que suman 1 exacto: lo que sobra al redondear va al más probable. */
function lados(o) {
  const e = Object.entries(o).map(([k, p]) => [k, r3(p)]), i = e.reduce((m, x, j) => (x[1] > e[m][1] ? j : m), 0);
  e[i][1] = Math.round((1 - e.reduce((s, x, j) => (j === i ? s : s + x[1]), 0)) * 1000) / 1000;
  return Object.fromEntries(e);
}
/** Lo de antes, desde los mercados del motor (getMarkets): { gana, mas25?, ambos? } o null. */
export function antesDe(markets) {
  const de = (k, linea) => (markets ?? []).find((m) => m.key === k && (linea == null || m.selections[0]?.line === linea))?.selections, x = de('1x2'), g = de('ml');
  if (x?.length === 3) return { gana: { local: x[0].p, empate: x[1].p, visitante: x[2].p }, mas25: de('ou', 2.5)?.[0].p ?? null, ambos: de('btts')?.[0].p ?? null };
  return g?.length === 2 ? { gana: { local: g[0].p, visitante: g[1].p } } : null;
}
/** Lo mismo, desde lo que ya guardó la app (calculoDe de lib/app2/cartelera.mjs). */
export function antesDeApp(c) {
  const de = (k, linea) => (c?.mercados ?? []).find((m) => m.key === k && (linea == null || m.opciones[0]?.linea === linea))?.opciones[0]?.p ?? null;
  return c?.gana ? { gana: c.gana, mas25: de('ou', 2.5), ambos: de('btts') } : null;
}
/**
 * liga · antes: { gana, mas25, ambos } · vivo: LiveGame de normLive (fútbol y básquet) o { sets, bestOf, tournament } (tenis).
 * → { gana: { local, empate?, visitante }, de: 'Oddsy' | 'ESPN', ambos?, mas?: { '1.5', '2.5', '3.5' }, set? } | null
 */
export function enVivoDe(liga, vivo, antes) {
  const { sport } = leagueById(liga) ?? {};
  if (!vivo) return null;
  if (sport === 'soccer') {
    const x = antes?.gana && futbolEnVivo(vivo, { ...antes.gana, mas25: antes.mas25, ambos: antes.ambos }); if (!x) return null;
    const mas = Object.fromEntries(Object.entries(x.mas).filter(([, p]) => p < 1).map(([l, p]) => [l, r3(p)])); // una línea ya cumplida no es una probabilidad
    return { gana: lados({ local: x.local, empate: x.empate, visitante: x.visitante }), de: 'Oddsy', ...(x.ambos < 1 && { ambos: r3(x.ambos) }), ...(Object.keys(mas).length && { mas }) };
  }
  if (sport === 'basketball') {
    if (vivo.winProb > 0 && vivo.winProb < 1) return { gana: lados({ local: vivo.winProb, visitante: 1 - vivo.winProb }), de: 'ESPN' };
    const p = basketEnVivo(vivo, antes?.gana?.local);
    return p == null ? null : { gana: lados({ local: p, visitante: 1 - p }), de: 'Oddsy' };
  }
  if (sport !== 'tennis' || shortSets(vivo)) return null;
  const x = probEnVivo(antes?.gana?.local, { sets: vivo.sets, bestOf: vivo.bestOf, league: liga });
  return x && { gana: lados({ local: x.p, visitante: 1 - x.p }), de: 'Oddsy', ...(x.set != null && { set: lados({ local: x.set, visitante: 1 - x.set }) }) };
}

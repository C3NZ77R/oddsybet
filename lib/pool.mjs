// Ratings de fútbol con varias fuentes de resultados: la liga pedida más las de lg.with (public/leagues.js), cuyos
// equipos comparten id en ESPN. Sobre ratingsFromResults añade tres ajustes, cada uno con su constante por liga:
//  - OUTSIDER: prior de los equipos que no juegan en ninguna liga asociada (los de categorías inferiores en una copa).
//  - STRENGTH: fuerza de cada liga de origen, estimada en los cruces entre equipos de ligas distintas.
//  - HOME_EDGE: localía propia de cada equipo, encogida a la de la liga (altura).
// Una liga sin constante no lleva ese ajuste. Medidas (laboratorio 2026-12-19): 1X2 con ratings de antes de cada partido,
// temporada vigente + anterior de cada liga como en vivo; se ajustó en la temporada 2024-25 (2024 en Colombia y
// Conmebol) y se midió en lo jugado después. Brier de 3 resultados, ajuste → prueba (n).
import { ratingsFromResults } from './ratings.mjs';

// Prior del equipo sin partidos en la liga asociada, en múltiplos de la media, con peso w en partidos.
// Peso bajo en la Copa del Rey: "fuera de LaLiga" va de Segunda a regional y sus partidos de copa los separan.
// copadelrey (empates = partidos que fueron a prórroga): 0.5890 → 0.5398 (126) y 0.6077 → 0.5977 (257).
// copacolombia: 0.5787 → 0.5480 (61) y 0.5843 → 0.5760 (150).
export const OUTSIDER = { copadelrey: { gf: 0.45, ga: 1.6, w: 3 }, copacolombia: { gf: 0.6, ga: 1.6, w: 12 } };
// Pseudo-goles que encogen a 1 la fuerza de liga. Sin entrada = apagado.
// europa con las cinco ligas grandes: sola 0.6176 / 0.6052 → 0.6147 (184) / 0.5858 (292); pareado −0.013 ± 0.009.
// No adoptado (la liga queda sin with): ucl 0.5638 → 0.5460 en el ajuste pero 0.5505 → 0.5503 y peor log-loss
// (0.9383 → 0.9430) en la prueba (294); libertadores con colombia 0.5662 → 0.5699 (149) y 0.6233 → 0.6160 (290);
// sudamericana 0.6217 → 0.6269 (147) y 0.6306 → 0.6306 (291).
export const STRENGTH = { europa: 10 };
// Pseudo-goles que encogen a 1 la localía propia. Sin entrada = apagado.
// libertadores: 0.5662 → 0.5622 (149) y 0.6233 → 0.6203 (290); sudamericana: 0.6217 → 0.6140 (147) y 0.6306 → 0.6293 (291).
// Apagado en el resto, donde empeora: con k = 40, colombia 0.6267 → 0.6285 y 0.6087 → 0.6093 (431 y 869), y lo mismo
// en laliga, epl, seriea, ucl y copacolombia.
export const HOME_EDGE = { libertadores: 20, sudamericana: 20 };

const before = (rs, cut) => rs.filter((r) => Date.parse(r.date) < cut);
const lam = (ratings, r) => {
  const { teams, avgHome, avgAway } = ratings;
  const avg = (avgHome + avgAway) / 2;
  const [h, a] = [teams.get(r.homeId), teams.get(r.awayId)];
  const [vh, va] = r.neutral ? [avg, avg] : [avgHome, avgAway];
  return [vh * (h.gf / avg) * (a.ga / avg), va * (a.gf / avg) * (h.ga / avg)];
};

// Liga asociada de cada equipo: aquella de lists (sin la propia) donde más partidos jugó. Sin partidos: no está.
export function originOf(withLists) {
  const n = new Map(); // id -> [partidos por liga]
  withLists.forEach((rs, i) => {
    for (const r of rs) for (const id of [r.homeId, r.awayId]) {
      const c = n.get(id) ?? n.set(id, withLists.map(() => 0)).get(id);
      c[i]++;
    }
  });
  return new Map([...n].map(([id, c]) => [id, c.indexOf(Math.max(...c))]));
}

// Fuerza s de cada liga de origen: en los cruces, sus equipos marcan s veces lo esperado y reciben 1/s. Los equipos
// sin liga asociada son la referencia (s = 1). k pseudo-goles encogen a 1. Devuelve los s en el orden de las ligas.
export function leagueStrength(ratings, results, origin, k, groups) {
  let s = Array.from({ length: groups }, () => 1);
  const cross = results.filter((r) => origin.get(r.homeId) !== origin.get(r.awayId) && ratings.teams.has(r.homeId) && ratings.teams.has(r.awayId));
  const of = (id) => s[origin.get(id)] ?? 1;
  for (let it = 0; it < 20; it++) {
    const acc = s.map(() => ({ f: 0, ef: 0, a: 0, ea: 0 }));
    for (const r of cross) {
      const [lh, la] = lam(ratings, r);
      const [gh, ga] = [origin.get(r.homeId), origin.get(r.awayId)];
      if (gh != null) Object.entries({ f: r.homeScore, ef: lh / of(r.awayId), a: r.awayScore, ea: la * of(r.awayId) }).forEach(([key, v]) => (acc[gh][key] += v));
      if (ga != null) Object.entries({ f: r.awayScore, ef: la / of(r.homeId), a: r.homeScore, ea: lh * of(r.homeId) }).forEach(([key, v]) => (acc[ga][key] += v));
    }
    s = acc.map((x) => Math.sqrt(((x.f + k) / (x.ef + k)) / ((x.a + k) / (x.ea + k))));
  }
  return s;
}

// Localía propia: hf = cuánto más marca el equipo en casa (y menos fuera) de lo que dicen sus ratings; ha, lo mismo
// con los goles que recibe (< 1 = fortín). k pseudo-goles encogen a 1, que es la localía media de la liga.
export function homeEdges(ratings, results, k) {
  const acc = new Map();
  const at = (id) => acc.get(id) ?? acc.set(id, { fh: 0, efh: 0, ah: 0, eah: 0, fa: 0, efa: 0, aa: 0, eaa: 0 }).get(id);
  for (const r of results) {
    if (r.neutral || !ratings.teams.has(r.homeId) || !ratings.teams.has(r.awayId)) continue;
    const [lh, la] = lam(ratings, r);
    const [h, a] = [at(r.homeId), at(r.awayId)];
    h.fh += r.homeScore, h.efh += lh, h.ah += r.awayScore, h.eah += la;
    a.fa += r.awayScore, a.efa += la, a.aa += r.homeScore, a.eaa += lh;
  }
  const ratio = (x, ex, y, ey) => Math.sqrt(((x + k) / (ex + k)) / ((y + k) / (ey + k)));
  return new Map([...acc].map(([id, x]) => [id, { hf: ratio(x.fh, x.efh, x.fa, x.efa), ha: ratio(x.ah, x.eah, x.aa, x.eaa) }]));
}

// lists[0] = resultados de la liga; lists[1…] = los de cada liga de lg.with, en su orden (vacío si esa liga falló).
// El resto de opciones va a ratingsFromResults. Otros deportes: ratingsFromResults sin más.
export function poolRatings(lg, lists, { asOf = Infinity, outsider = OUTSIDER[lg.id], strength = STRENGTH[lg.id], homeEdge = HOME_EDGE[lg.id], ...rest } = {}) {
  const all = lists.flat();
  if (lg.sport !== 'soccer') return ratingsFromResults(all, { sport: lg.sport, asOf, ...rest });
  const cut = typeof asOf === 'string' ? Date.parse(asOf) : Number(asOf);
  const origin = originOf(lists.slice(1).map((rs) => before(rs, cut)));
  // Sin ninguna liga asociada con partidos (falló o no tiene), nadie es de categoría inferior.
  const centers = outsider && origin.size ? (id) => (origin.has(id) ? undefined : outsider) : undefined;
  const ratings = ratingsFromResults(all, { sport: lg.sport, asOf, centers, ...rest });
  if (centers) ratings.unknown = outsider; // sin partidos en la copa ni en la liga: también de categoría inferior
  if (!(strength > 0 && origin.size) && !(homeEdge > 0)) return ratings;
  const done = before(all, cut);
  const teams = new Map(ratings.teams);
  if (strength > 0 && origin.size) {
    const s = leagueStrength(ratings, done, origin, strength, lists.length - 1);
    for (const [id, t] of teams) if (origin.has(id)) teams.set(id, { ...t, gf: t.gf * s[origin.get(id)], ga: t.ga / s[origin.get(id)] });
    ratings.strength = s;
  }
  const out = { ...ratings, teams };
  if (homeEdge > 0) for (const [id, e] of homeEdges(out, done, homeEdge)) teams.set(id, { ...teams.get(id), ...e });
  return out;
}

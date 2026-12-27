// Tenis de Oddsy 2.0: el ranking con la fuerza de cada uno por superficie (el Elo de lib/tennis.mjs), lo que viene (torneos
// de ESPN; los partidos con hora y las copas por países, de LiveScore) y el duelo entre dos tenistas en cada superficie.
import { fetchJson, httpError, mapLimit, uniqueById, TTL } from '../espn.mjs';
import { getAccuracy, tourElo } from '../markets.mjs';
import { eloFrom, eloSnapshot, finished, formRow, getForm, getRankings, lastMatches, matchDistFrom, matchProb, offlineForm, ratingOf, shapeOf, SURFACE } from '../tennis.mjs';
import { calibrate, CIRCUITS, dayUrl, getCircuitForm, joinByName } from '../challenger.mjs';
import { DIA, diaBogota, equipoDe, nombreLiga, r2, r3, ymd } from './comun.mjs';

const TOURS = ['atp', 'wta'];
export const SUPERFICIE = { hard: 'cemento', clay: 'arcilla', grass: 'cesped' };
const SUP = Object.entries(SUPERFICIE); // [['hard', 'cemento'], …]
// Torneos bajo techo de los que tenemos partidos. El cálculo es el del cemento: medido caminando hacia adelante (ajuste con
// 2025, prueba con los 2026: ATP n 458, WTA n 262), corregir a cada uno por cómo le va bajo techo empeoró el log-loss
// (ATP 0,6085 → 0,6092; WTA 0,6227 → 0,6316). Sirve para mostrar el balance bajo techo de cada tenista.
export const TECHO = /open occitanie|sud de france|dallas open|abn amro|rotterdam|auvergne|almaty|stockholm|european open|swiss indoors|erste bank|paris masters|hellenic|moselle|atp finals|upper austria|transylvania|ostrava|angers|limoges|sables d'olonne|jamor indoor/i;
const COPA = /^(United Cup|Davis Cup|Billie Jean King Cup|Laver Cup)$/; // por países o equipos: el torneo es la categoría de LiveScore
const PAIS = { Algeria: 'Argelia', Belarus: 'Bielorrusia', Belgium: 'Bélgica', 'Bosnia and Herzegovina': 'Bosnia', Brazil: 'Brasil', Canada: 'Canadá', 'Chinese Taipei': 'Taiwán', Croatia: 'Croacia', Cyprus: 'Chipre', Denmark: 'Dinamarca', 'Dominican Republic': 'República Dominicana', Egypt: 'Egipto', Finland: 'Finlandia', France: 'Francia', Germany: 'Alemania', 'Great Britain': 'Gran Bretaña', Greece: 'Grecia', Hungary: 'Hungría', Ireland: 'Irlanda', Italy: 'Italia', Japan: 'Japón', Jordan: 'Jordania', Kazakhstan: 'Kazajistán', Kenya: 'Kenia', Korea: 'Corea del Sur', Latvia: 'Letonia', Lebanon: 'Líbano', Lithuania: 'Lituania', Luxembourg: 'Luxemburgo', Macedonia: 'Macedonia del Norte', Mexico: 'México', Moldova: 'Moldavia', Monaco: 'Mónaco', Netherlands: 'Países Bajos', 'New Zealand': 'Nueva Zelanda', Norway: 'Noruega', Peru: 'Perú', Philippines: 'Filipinas', Poland: 'Polonia', Qatar: 'Catar', Romania: 'Rumania', Russia: 'Rusia', Singapore: 'Singapur', Slovakia: 'Eslovaquia', Slovenia: 'Eslovenia', 'South Africa': 'Sudáfrica', Spain: 'España', Sweden: 'Suecia', Switzerland: 'Suiza', Syria: 'Siria', Thailand: 'Tailandia', Tunisia: 'Túnez', Türkiye: 'Turquía', Turkey: 'Turquía', USA: 'Estados Unidos', 'United States': 'Estados Unidos', Ukraine: 'Ucrania', 'United Arab Emirates': 'Emiratos Árabes', Uzbekistan: 'Uzbekistán', 'United Kingdom': 'Reino Unido', Czechia: 'Chequia' };
const pais = (p) => (p ? PAIS[p] ?? p : null);

// ── quién es quién ──
// Fuerza en una superficie: el rating que usa matchProb (general y de la superficie mezclados), leído contra un rival de 1500.
const BASE = { all: 1500, hard: 1500, clay: 1500, grass: 1500 };
export const fuerzaEn = (r, s) => { const p = matchProb(new Map([['a', r], ['b', BASE]]), 'a', 'b', s); return Math.round(1500 + 400 * Math.log10(p / (1 - p))); };
const persona = (p, tour, puesto = null) => { const { record, puntos, ...e } = equipoDe({ id: p.id, name: p.name, rank: puesto }, tour); return { ...e, pais: pais(p.country) }; };

/** Filas del ranking de ESPN + ratings → tenistas con puesto, puntos, fuerza y partidos en cada superficie. */
export const rankingDe = (filas, ratings, tour) => filas.map((x) => {
  const r = ratingOf(ratings, x.player.id);
  return { ...persona(x.player, tour, x.rank), antes: x.prev, puntos: x.points, fuerza: Object.fromEntries(SUP.map(([s, k]) => [k, fuerzaEn(r, s)])), jugados: Object.fromEntries(SUP.map(([s, k]) => [k, r.ns[s]])) };
});

// ── lo que viene ──
export const nombreTorneo = (n) => String(n ?? '').replace(/^125 /, '').replace(/\s+(presented|powered|presentado|présenté)\s+(by|por|par)\s.*$/i, '').trim();
const sede = (v) => { const [ciudad, ...resto] = String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean); return ciudad ? { ciudad, pais: resto[0] === ciudad ? null : pais(resto.at(-1)) } : null; };
const CUADRO = { 'mens-singles': 'atp', 'womens-singles': 'wta' };
/** Scoreboard de ESPN (un mes largo) → torneos sin terminar, con quién ganó el último. Los cuadros llegan antes con «TBD». */
export function torneosDe(cuerpo, now) {
  return (cuerpo?.events ?? []).flatMap((ev) => {
    const chico = /^125 /.test(ev.name ?? ''), cuadros = (ev.groupings ?? []).map((g) => CUADRO[g.grouping?.slug]).filter(Boolean).sort(), circuitos = chico ? ['wta125'] : cuadros, fin = Date.parse(ev.endDate), ini = Date.parse(ev.date);
    if (!cuadros.length || !(fin > now) || !Number.isFinite(ini)) return [];
    return [{ id: String(ev.id), nombre: nombreTorneo(ev.name), sede: sede(ev.venue?.displayName), inicio: new Date(ini).toISOString(), fin: new Date(fin).toISOString(), circuitos, grande: ev.major === true, copa: false,
      superficie: SUPERFICIE[SURFACE(ev.name, cuadros[0], ev.date)], techo: TECHO.test(ev.name),
      campeones: (ev.previousWinners ?? []).flatMap((w) => (CUADRO[w.type?.slug] && w.displayName ? [{ circuito: CUADRO[w.type.slug], nombre: String(w.displayName) }] : [])) }];
  });
}
const nivelDe = (st) => ['men', 'women'].map((c) => CIRCUITS[c].level(String(st.Cnm ?? ''), String(st.Snm ?? ''))).find(Boolean);
/** Un día de LiveScore → sencillos por jugar, con hora: circuito grande, Challenger, WTA 125 y copas. */
export function porJugar(cuerpo) {
  return (cuerpo?.Stages ?? []).flatMap((st) => {
    const copa = COPA.test(st.Cnm ?? ''), nivel = copa ? 'copa' : nivelDe(st); if (!nivel) return [];
    const torneo = copa || nivel === 'slam' ? String(st.Cnm) : String(st.Snm).split(':')[0];
    return (st.Events ?? []).flatMap((e) => { const d = String(e.Esd ?? ''); return e.Eps === 'NS' && /^\d{14}$/.test(d) && e.T1?.length === 1 && e.T2?.length === 1 && e.T1[0].Nm && e.T2[0].Nm
      ? [{ torneo: nombreTorneo(torneo), nivel, inicio: new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(8, 10)}:${d.slice(10, 12)}:00-05:00`).toISOString(), a: String(e.T1[0].Nm), b: String(e.T2[0].Nm) }] : []; });
  }).sort((x, y) => x.inicio.localeCompare(y.inicio));
}
// Une los nombres de LiveScore con los tenistas de cada circuito. En una copa mixta no dicen si es de hombres o de mujeres:
// es el circuito donde aparecen los dos.
export function conCalculo(partidos, circuitos) {
  return partidos.flatMap((m) => {
    for (const c of circuitos) {
      const a = c.busca(m.a), b = c.busca(m.b); if (!a || !b || a.id === b.id) continue;
      const s = SURFACE(m.torneo, c.tour, m.inicio);
      return [{ torneo: m.torneo, inicio: m.inicio, circuito: c.tour, superficie: SUPERFICIE[s], a, b, p: r3(calibrate(matchProb(c.ratings, a.id, b.id, s), c.pendiente)) }];
    }
    return [];
  });
}

// ── duelo ──
const media = (d) => Object.entries(d).reduce((s, [k, v]) => s + v * (typeof k === 'string' && k.includes('-') ? k.split('-').reduce((x, y) => x + +y, 0) : +k), 0);
/** p de ganar → lo esperado del partido: marcadores en sets, sets y juegos (la mitad de los partidos cae en `entre`). */
export function esperado(p, tour, mejorDe = 3) {
  const d = matchDistFrom(p, mejorDe, { slam: mejorDe === 5, ...shapeOf(tour, mejorDe) });
  const corte = (q) => { let s = 0; for (let k = 0; k < d.games.length; k++) if ((s += d.games[k]) >= q) return k; return d.games.length - 1; };
  return { marcadores: Object.fromEntries(Object.entries(d.sets).map(([k, v]) => [k, r3(v)])), sets: r2(media(d.sets)), juegos: r2(media(d.games)), entre: [corte(0.25), corte(0.75)], primerSet: r3(d.firstSet) };
}
const lado = (m, id) => (m.a.id === id ? 0 : m.b.id === id ? 1 : -1);
export function balance(partidos, id) {
  const out = { cemento: [0, 0], arcilla: [0, 0], cesped: [0, 0], techo: [0, 0] };
  for (const m of partidos) {
    const i = lado(m, id); if (i < 0 || !m.sets?.length) continue; // sin sets fue un retiro antes de jugar
    const k = m.winner === 'ab'[i] ? 0 : 1; out[SUPERFICIE[m.surface]][k]++; if (m.surface === 'hard' && TECHO.test(m.tournament ?? '')) out.techo[k]++;
  }
  return out;
}
/** elo: lo de tourElo · largo: partidos desde 2018 (sin nombre de torneo) · forma(p): sus últimos partidos. */
export function dueloDe({ tour, a, b, mejorDe, elo, largo = [], forma = () => [], quien, pendiente = 1 }) {
  const [A, B] = [quien(a), quien(b)]; if (!A || !B) throw httpError(404, 'No encontramos a ese tenista');
  const superficies = Object.fromEntries(SUP.map(([s, k]) => { const p = r3(calibrate(matchProb(elo.ratings, a, b, s), pendiente)); return [k, { p, ...esperado(p, tour, mejorDe) }]; }));
  const cara = finished(uniqueById([...largo, ...elo.history])).filter((m) => lado(m, a) >= 0 && lado(m, b) >= 0 && m.sets?.length).reverse();
  const uno = (id, x) => { const u = forma(x).filter((r) => !r.doubles).slice(0, 5); return { ...x, jugados: Object.fromEntries(SUP.map(([s, k]) => [k, ratingOf(elo.ratings, id).ns[s]])), balance: balance(elo.history, id), ultimos: u.map((r) => ({ gano: r.won, rival: r.opp, marcador: r.score, fecha: r.date, torneo: nombreTorneo(r.tour) })) }; };
  return { tour, mejorDe, a: uno(a, A), b: uno(b, B), superficies,
    cara: { a: cara.filter((m) => m.winner === 'ab'[lado(m, a)]).length, n: cara.length, partidos: cara.slice(0, 6).map((m) => ({ fecha: m.date, torneo: m.tournament ? nombreTorneo(m.tournament) : null, superficie: SUPERFICIE[m.surface], gano: m.winner === 'ab'[lado(m, a)] ? 'a' : 'b', marcador: formRow(m, m.winner === 'a' ? 0 : 1).score })) } };
}

// ── de dónde salen ──
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/tennis';
const LEJOS = 36, CERCA = 12; // días hacia adelante: torneos (ESPN) y partidos con hora (LiveScore)
// Con ESPN caído: los ratings salen de los partidos guardados en data/ y la lista, de los que más fuerza tienen y jugaron en
// los últimos seis meses (sin puesto oficial). La respuesta va como parcial.
const eloGuardado = (tour) => { const history = offlineForm(tour).singles; return { history, ratings: eloFrom(uniqueById([...eloSnapshot(tour), ...history])), guardado: true }; };
export function sinRanking({ history, ratings }) {
  const desde = (Date.parse(history.at(-1)?.date) || 0) - 182 * DIA, ps = new Map(history.filter((m) => Date.parse(m.date) >= desde).flatMap((m) => [m.a, m.b]).filter((p) => ratings.has(p.id)).map((p) => [p.id, p]));
  return [...ps.values()].sort((x, y) => ratings.get(y.id).all - ratings.get(x.id).all).slice(0, 150).map((player) => ({ rank: null, prev: null, points: null, player }));
}
const FUENTES = {
  ranking: getRankings, elo: (tour) => tourElo(tour).catch(() => eloGuardado(tour)), medidas: getAccuracy, largo: eloSnapshot,
  torneos: (tour, now) => fetchJson(`${ESPN}/${tour}/scoreboard?dates=${ymd(now)}-${ymd(now + LEJOS * DIA)}`, 0), // ~1 MB: no se deja en memoria
  dia: (d) => fetchJson(dayUrl(d), TTL.slow),
  forma: async (tour) => { const c = tour === 'wta' ? 'women' : 'men', [own, ls] = await Promise.all([getForm(tour).catch(() => getForm(tour, { offline: true })), getCircuitForm(c).catch(() => getCircuitForm(c, { offline: true }))]); return (p) => lastMatches({ id: p.id, name: p.nombre }, [{ ...own, by: 'id' }, { ...ls, by: 'name' }]); },
};
const pendienteDe = (de, tour) => de.medidas()?.[tour]?.slope ?? 1;
// id → tenista: el del ranking o, si está más abajo del 150, el de sus partidos.
function buscador(ranking, history) {
  const de = new Map(ranking.map((x) => [x.id, x]));
  return (id, tour) => { if (de.has(id)) { const { antes, puntos, fuerza, jugados, ...x } = de.get(id); return x; } for (let i = history.length - 1; i >= 0; i--) { const l = lado(history[i], id); if (l >= 0) return persona(l ? history[i].b : history[i].a, tour); } return null; };
}
async function duelo({ tour, a, b, mejorDe, de, filas = null }) {
  const [elo, ranking, forma] = await Promise.all([de.elo(tour), filas ?? de.ranking(tour).catch(() => []), de.forma(tour).catch(() => () => [])]);
  const quien = buscador(rankingDe(ranking, elo.ratings, tour), elo.history);
  return dueloDe({ tour, a, b, mejorDe, elo, largo: de.largo(tour), forma, quien: (id) => quien(id, tour), pendiente: pendienteDe(de, tour) });
}

export async function armarTenis({ now = Date.now(), de = FUENTES } = {}) {
  let falta = false; const vacio = (v) => (e) => { console.error('tenis:', e.message); falta = true; return v; };
  const dias = Array.from({ length: CERCA }, (_, i) => ymd(now + i * DIA));
  const [oficial, elos, cuerpos, jornadas] = await Promise.all([Promise.all(TOURS.map((t) => de.ranking(t).catch(vacio(null)))), Promise.all(TOURS.map((t) => de.elo(t))),
    Promise.all(TOURS.map((t) => de.torneos(t, now).catch(vacio(null)))), mapLimit(dias, 4, (d) => de.dia(d).catch(vacio(null)))]);
  const filas = oficial.map((f, i) => (f?.length ? f : sinRanking(elos[i]))); if (elos.some((e) => e.guardado)) falta = true;
  const ranking = Object.fromEntries(TOURS.map((t, i) => [t, rankingDe(filas[i], elos[i].ratings, t)]));
  const hoy = jornadas.flatMap(porJugar).filter((m) => Date.parse(m.inicio) > now);
  // Los torneos de ESPN de los dos circuitos (los mixtos vienen repetidos) y los que solo trae LiveScore
  const torneos = [...new Map(cuerpos.flatMap((c) => torneosDe(c, now)).map((t) => [t.id, t])).values()];
  for (const m of hoy) {
    if (!['copa', 'challenger', 'wta125'].includes(m.nivel)) continue;
    const id = `ls-${m.torneo}`, t = torneos.find((x) => x.id === id), tour = m.nivel === 'wta125' ? 'wta' : 'atp';
    if (t) { if (m.inicio > t.fin) t.fin = m.inicio; continue; }
    torneos.push({ id, nombre: m.torneo, sede: null, inicio: m.inicio, conHora: true, fin: m.inicio, circuitos: m.nivel === 'copa' ? [] : [m.nivel], grande: false, copa: m.nivel === 'copa', superficie: /davis|king/i.test(m.torneo) ? null : SUPERFICIE[SURFACE(m.torneo, tour, m.inicio)], techo: false, campeones: [] });
  }
  torneos.sort((x, y) => x.inicio.localeCompare(y.inicio));
  const circuitos = TOURS.map((tour, i) => { const q = buscador(ranking[tour], elos[i].history), une = joinByName(uniqueById([...elos[i].history.flatMap((m) => [m.a, m.b]).filter((p) => p.id && !p.id.startsWith('ls')), ...filas[i].map((x) => x.player)])); return { tour, ratings: elos[i].ratings, pendiente: pendienteDe(de, tour), busca: (n) => { const id = une(n); return id ? q(id, tour) : null; } }; });
  const proximos = conCalculo(hoy.filter((m) => !['challenger', 'wta125'].includes(m.nivel)), circuitos).slice(0, 12);
  const med = de.medidas() ?? {}, medido = ['atp', 'wta', 'challenger', 'wta125'].flatMap((l) => { const x = med[l]?.markets?.after?.ml; return x?.n ? [{ liga: l, ligaNombre: nombreLiga(l), n: x.n, dicho: r3(x.said), salio: r3(x.hit) }] : []; });
  const [uno, dos] = filas[0];
  return { ranking, oficial: oficial.every((f) => f?.length), torneos: torneos.slice(0, 14), proximos, medido, pendiente: Object.fromEntries(TOURS.map((t) => [t, pendienteDe(de, t)])), duelo: uno && dos ? await duelo({ tour: 'atp', a: uno.player.id, b: dos.player.id, mejorDe: 3, de, filas: filas[0] }) : null, hoy: diaBogota(now), ...(falta && { parcial: true }) };
}

const ID = /^\d{1,12}$/;
export const rutas = {
  tenis: { cdn: 900, l2: 7200, tibio: true, armar: ({ now }) => armarTenis({ now }) },
  // ?tour=atp|wta&a=<id>&b=<id>&sets=3|5 (a cinco solo juegan los hombres, en los Grand Slam)
  'tenis-duelo': { params: ['tour', 'a', 'b', 'sets'], cdn: 3600, l2: 21600, async armar({ q, de = FUENTES }) {
    const tour = q('tour', /^(atp|wta)$/, true), a = q('a', ID, true), b = q('b', ID, true), sets = q('sets', /^[35]$/) ?? '3';
    if (a === b) throw httpError(400, 'Elige dos tenistas distintos');
    return duelo({ tour, a, b, mejorDe: tour === 'atp' && sets === '5' ? 5 : 3, de });
  } },
};

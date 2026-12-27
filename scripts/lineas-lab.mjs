// Lo que se puede aprender de la línea de la casa de ESPN con apertura y cierre (salida de scripts/lineas-fetch.mjs) y del modelo solo
// de antes de cada partido. Uso: node scripts/lineas-lab.mjs lineas.json [registro.json] [prueba…]   Sin red: los calendarios salen de .cache/espn.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { leagueById } from '../public/leagues.js';
import { getPastSeason, getSeasonResults } from '../lib/espn.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { coverAt, impliedNormal, impliedPoisson } from '../lib/book.mjs';
import { SIGMA } from '../lib/ratings.mjs';
import { scoreGrid } from '../lib/pricing.mjs';
import { celdasFutbol, conjunta } from '../lib/conjunta.mjs';
import { dosVentanas, pareada, spa } from '../lib/pruebas.mjs';
import { politeFetch, predict } from './backtest.mjs';
import { adelante, baja, DIA, ll, logit, sig } from './mercado-lab.mjs';
import { anota } from './examen.mjs';

const suma = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0), media = (xs, f) => suma(xs, f) / xs.length, pc = (x) => (100 * x).toFixed(1);
const NOM = { basketball: 'básquet', soccer: 'fútbol' };

/** Partidos con línea y, si se puede, el modelo solo de antes de empezar: [{ k, liga, sport, t, h, a, close, open, modelo? }] por fecha. */
async function carga(archivo, conModelo) {
  const L = JSON.parse(await readFile(archivo, 'utf8')), modelo = new Map();
  if (conModelo) for (const liga of ['nba', 'epl', 'laliga']) {
    const [s1, s2] = await Promise.all([1, 2].map((b) => getPastSeason(liga, b))), sport = leagueById(liga).sport;
    for (const r of predict(sport, s2.results, s1.results, { lg: { id: liga, sport } })) modelo.set(`${liga}:${r.id}`, r.model);
  }
  return Object.entries(L).map(([k, v]) => { const liga = k.split(':')[0]; return { k, g: k, liga, sport: leagueById(liga).sport, ...v, modelo: modelo.get(k) }; }).sort((x, y) => x.t - y.t);
}
// Filas por partido y mercado, del lado favorito al cierre: p (cierre), po (apertura), pm (modelo solo), y.
function filasDe(ps) {
  const out = [];
  for (const g of ps) {
    const d = g.h - g.a, s = g.h + g.a, ms = g.modelo && marketsFor(g.sport, g.modelo), pon = (mercado, c, o, m, y) => { if (y == null || !(c > 0 && c < 1)) return; const lado = c >= 0.5; out.push({ g: g.k, t: g.t, sport: g.sport, liga: g.liga, mercado, local: lado, p: lado ? c : 1 - c, po: o == null ? null : lado ? o : 1 - o, pm: m == null ? null : lado ? m : 1 - m, y: lado ? y : !y }); };
    const de = (key, i, l) => ms?.find((x) => x.key === key && (l == null || x.selections[0].line === l))?.selections[i].p;
    if (g.sport === 'basketball') {
      if (g.close.ml) pon('ganador', g.close.ml[0], g.open?.ml?.[0], de('ml', 0), d > 0);
      const mismo = (k) => g.open?.[k]?.line === g.close[k]?.line ? g.open[k].p : null;
      if (g.close.spread) pon('hándicap', g.close.spread.p, mismo('spread'), null, d + g.close.spread.line === 0 ? null : d + g.close.spread.line > 0);
      if (g.close.total) pon('total', g.close.total.p, mismo('total'), null, s === g.close.total.line ? null : s > g.close.total.line);
    } else {
      const c = g.close.ml, o = g.open?.ml;
      if (c?.length === 3) { const i = c[0] >= c[2] ? 0 : 2, y = i ? d < 0 : d > 0; out.push({ g: g.k, t: g.t, sport: g.sport, liga: g.liga, mercado: '1X2, el favorito', local: i === 0, p: c[i], po: o?.[i], pm: de('1x2', i), y }); }
      if (g.close.total) pon('total', g.close.total.p, g.open?.total?.line === g.close.total.line ? g.open.total.p : null, de('ou', 0, g.close.total.line), s === g.close.total.line ? null : s > g.close.total.line);
    }
  }
  return out;
}
const porMercado = (fs) => [...Map.groupBy(fs, (r) => `${NOM[r.sport]}, ${r.mercado}`)];

export const PRUEBAS = {
  // 10: cuando la cuota se movió en contra de la jugada, ¿sale menos de lo que dice el cierre? ¿y seguir el movimiento más allá?
  movimiento({ filas }) {
    const out = [];
    for (const [mercado, v] of porMercado(filas.filter((r) => r.po != null && r.po !== r.p))) {
      if (v.length < 150) continue;
      for (const [n, f] of [['en contra 3 puntos o más', (r) => r.p - r.po <= -0.03], ['en contra, menos de 3', (r) => r.p - r.po > -0.03 && r.p < r.po], ['a favor, menos de 3', (r) => r.p > r.po && r.p - r.po < 0.03], ['a favor 3 o más', (r) => r.p - r.po >= 0.03]]) {
        const x = v.filter(f); if (x.length > 20) console.log(`   10 ${mercado}, ${n}: n ${x.length}, cierre ${pc(media(x, (r) => r.p))}, apertura ${pc(media(x, (r) => r.po))}, salió ${pc(media(x, (r) => +r.y))} ± ${pc(Math.sqrt(suma(x, (r) => r.p * (1 - r.p))) / x.length)}`);
      }
      for (const w of [0.25, 0.5]) out.push({ idea: 10, que: `seguir el movimiento un ${100 * w} % más allá del cierre`, mercado, filas: v.map((r) => ({ g: r.g, t: r.t, d: ll(sig(logit(r.p) + w * (logit(r.p) - logit(r.po))), r.y) - ll(r.p, r.y) })) });
      out.push({ idea: 10, que: 'la apertura en vez del cierre', mercado, filas: v.map((r) => ({ g: r.g, t: r.t, d: ll(r.po, r.y) - ll(r.p, r.y) })) });
    }
    return out;
  },
  // 1: el mismo cambio (mezclar un poco de modelo en la apertura) juzgado por el marcador y por el cierre.
  juez({ filas }) {
    for (const [mercado, v] of porMercado(filas.filter((r) => r.po != null && r.pm != null))) for (const w of [0.1, 0.3]) {
      const q = (r) => sig((1 - w) * logit(r.po) + w * logit(r.pm)), ce = (p, c) => -(c * Math.log(p) + (1 - c) * Math.log(1 - p));
      const m = pareada(v.map((r) => ({ g: r.g, d: ll(q(r), r.y) - ll(r.po, r.y) }))), c = pareada(v.map((r) => ({ g: r.g, d: ce(q(r), r.p) - ce(r.po, r.p) })));
      console.log(`   1 ${mercado}, modelo con peso ${w} sobre la apertura (n ${v.length}): con el marcador ${m.d.toFixed(5)} ± ${m.se.toFixed(5)} (z ${m.z}); con el cierre ${c.d.toFixed(5)} ± ${c.se.toFixed(5)} (z ${c.z}); error ${(m.se / c.se).toFixed(1)} veces menor`);
    }
    return [];
  },
  // 12, 36: el modelo solo contra la casa.
  modelo({ filas }) {
    const out = [];
    for (const [mercado, v] of porMercado(filas.filter((r) => r.pm != null && r.po != null))) {
      for (const [a, b] of [[-1, -0.05], [-0.05, 0.05], [0.05, 0.1], [0.1, 0.15], [0.15, 1]]) { const x = v.filter((r) => r.p - r.pm >= a && r.p - r.pm < b); if (x.length > 15) console.log(`   12 ${mercado}, la casa menos el modelo ${100 * a}…${100 * b} puntos: n ${x.length}, casa ${pc(media(x, (r) => r.p))}, modelo ${pc(media(x, (r) => r.pm))}, salió ${pc(media(x, (r) => +r.y))} ± ${pc(Math.sqrt(suma(x, (r) => r.p * (1 - r.p))) / x.length)}`); }
      for (const [cual, base] of [['el cierre', (r) => r.p], ['la apertura', (r) => r.po]]) for (const w of [0.1, 0.2, 0.3]) out.push({ idea: 36, que: `modelo con peso ${w} sobre ${cual}`, mercado, filas: v.map((r) => ({ g: r.g, t: r.t, d: ll(sig((1 - w) * logit(base(r)) + w * logit(r.pm)), r.y) - ll(base(r), r.y) })) });
      const mv = v.filter((r) => Math.abs(logit(r.p) - logit(r.po)) > 0.02);
      for (const g of [0.1, 0.3, 0.5]) { const x = mv.filter((r) => Math.abs(logit(r.pm) - logit(r.po)) > g), k = x.filter((r) => (r.pm - r.po) * (r.p - r.po) > 0).length; if (x.length > 30) console.log(`   37 ${mercado}, modelo y apertura difieren > ${g}: la cuota se fue hacia el modelo ${k} de ${x.length} (${pc(k / x.length)} % ± ${pc(0.5 / Math.sqrt(x.length))}), movimiento medio ${media(x, (r) => Math.sign(r.pm - r.po) * (logit(r.p) - logit(r.po))).toFixed(3)}`); }
    }
    return out;
  },
  // 37: ¿para dónde se va la cuota desde la apertura? Hacia el modelo solo, si se le aparta. Ajuste: la temporada pasada; prueba: la de
  // ahora, con el modelo solo que quedó en el registro (sus filas de relleno). d = lo que se movió en contra de esa idea (en logit).
  momento({ filas, partidos, registro }) {
    const viejas = filas.filter((r) => r.pm != null && r.po != null).map((r) => ({ ...r, nueva: false })), por = new Map(partidos.map((g) => [g.k, g])), nuevas = [];
    for (const r of registro) {
      const [id, source, , sport, , , , market, name, , line, raw] = r, g = por.get(id.split(':').slice(0, 2).join(':'));
      if (source !== 'shadow' || !g?.open || g.home) continue;
      const i = { Local: 0, Visitante: -1 }[name], par = market === '1x2' || market === 'ml' ? i != null && g.open.ml && [g.open.ml.at(i), g.close.ml?.at(i)] : market === 'ou' && g.open.total?.line === Number(line) && g.close.total?.line === Number(line) ? [g.open.total.p, g.close.total.p].map((p) => (name === 'Más' ? p : 1 - p)) : null;
      if (par && par[1] != null) nuevas.push({ g: g.k, t: g.t, sport, mercado: market === 'ou' ? 'total' : 'ganador', po: par[0], p: par[1], pm: Number(raw), nueva: true });
    }
    const out = [];
    for (const sport of ['soccer', 'basketball']) for (const corte of [0.2, 0.3]) {
      const v = [...viejas, ...nuevas].filter((r) => r.sport === sport && Math.abs(logit(r.pm) - logit(r.po)) > corte), hacia = (r) => Math.sign(r.pm - r.po) * (logit(r.p) - logit(r.po));
      for (const [n, x] of [['temporada pasada', v.filter((r) => !r.nueva)], ['esta temporada', v.filter((r) => r.nueva)]]) if (x.length) { const m = x.filter((r) => Math.abs(hacia(r)) > 0.02), s = pareada(x.map((r) => ({ g: r.g, d: hacia(r) }))); console.log(`   37 ${NOM[sport]}, difieren > ${corte}, ${n}: ${x.length} mercados de ${s.grupos} partidos; se movió en ${m.length} y fue hacia el modelo en ${pc(m.filter((r) => hacia(r) > 0).length / m.length)} %; en promedio ${s.d.toFixed(4)} ± ${s.se.toFixed(4)} (z ${s.z}), la cuota cambia ${pc(media(x, (r) => { const q = r.pm > r.po ? [r.po, r.p] : [1 - r.po, 1 - r.p]; return q[1] / q[0] - 1; }))} %`); }
      out.push({ idea: 37, que: `la cuota se va hacia el modelo si difieren más de ${corte}`, mercado: NOM[sport], medida: 'movimiento (logit)', corte: Math.min(...nuevas.map((r) => r.t)), filas: v.map((r) => ({ g: r.g, t: r.t, d: -hacia(r) })) });
    }
    return out;
  },
  // 9 y 25 en la línea de la casa: ¿se puede corregir el cierre?
  corregir({ filas }) {
    const out = [];
    for (const [mercado, v] of porMercado(filas)) {
      if (v.length < 400) continue;
      const beta = (antes) => { const x = baja(([a, b, c]) => suma(antes, (r) => ll(sig(a * Math.log(r.p) - b * Math.log(1 - r.p) + c), r.y)) + 25 * ((a - 1) ** 2 + (b - 1) ** 2 + c * c), [1, 1, 0]); return (r) => sig(x[0] * Math.log(r.p) - x[1] * Math.log(1 - r.p) + x[2]); };
      const tramo = (antes) => { const b = {}; for (const r of antes) { const c = (b[Math.floor(r.p * 10)] ??= [0, 0, 0]); c[0]++; c[1] += r.p; c[2] += r.y; } return (r) => { const c = b[Math.floor(r.p * 10)]; return c ? r.p + (c[2] - c[1]) / (c[0] + 200) : r.p; }; };
      const lado = (antes) => { const [b, s] = baja(([b, s]) => suma(antes, (r) => ll(sig(b * logit(r.p) + s * (r.local ? 1 : -1)), r.y)) + 25 * ((b - 1) ** 2 + s * s), [1, 0]); return (r) => sig(b * logit(r.p) + s * (r.local ? 1 : -1)); };
      const op = { minimo: 56, paso: 28 }, dias = (o) => ({ minimo: o.minimo * DIA, paso: o.paso * DIA });
      out.push({ idea: 25, que: 'calibración beta sobre el cierre', mercado, filas: adelante(v, beta, dias(op)) }, { idea: 9, que: 'corregir el cierre por tramo (200)', mercado, filas: adelante(v, tramo, dias(op)) }, { idea: 9, que: 'corregir el cierre con pendiente y sesgo local', mercado, filas: adelante(v, lado, dias(op)) });
    }
    return out;
  },
  // 31: partir de la cuota y aprender solo correcciones: descanso, noche seguida, pocos partidos, movimiento y modelo. Semana a semana.
  senales({ partidos, filas }) {
    const de = new Map(partidos.map((g) => [g.k, g])), ult = new Map(), jug = new Map(), X = new Map();
    for (const g of partidos.filter((x) => x.home)) {
      const f = [g.home, g.away].map((e) => { const k = `${g.liga}|${e}`, d = ult.has(k) ? Math.min(5, (g.t - ult.get(k)) / DIA) : 5, n = jug.get(k) ?? 0; ult.set(k, g.t); jug.set(k, n + 1); return { seguida: d < 1.4 ? 1 : 0, d, n }; });
      X.set(g.k, [f[1].seguida - f[0].seguida, (f[0].d - f[1].d) / 3]); g.pocos = Math.exp(-Math.min(f[0].n, f[1].n) / 8);
    }
    const out = [];
    for (const [mercado, v] of porMercado(filas.filter((r) => X.has(r.g) && r.pm != null && r.po != null && r.mercado !== 'total'))) {
      const col = (r) => { const s = r.local ? 1 : -1, [a, b] = X.get(r.g), m = logit(r.pm) - logit(r.p); return [s, s * a, s * b, logit(r.p) - logit(r.po), m, m * de.get(r.g).pocos]; };
      for (const r of v) r.c = col(r);
      const ajusta = (antes) => { const x = baja((w) => suma(antes, (r) => ll(sig(logit(r.p) + w.reduce((s, z, i) => s + z * r.c[i], 0)), r.y)) + 20 * suma(w, (z) => z * z), [0, 0, 0, 0, 0, 0], 0.2); ajusta.ultimo = x; return (r) => sig(logit(r.p) + x.reduce((s, z, i) => s + z * r.c[i], 0)); };
      out.push({ idea: 31, que: 'correcciones a la cuota (local, noche seguida, descanso, movimiento, modelo)', mercado, filas: adelante(v, ajusta, { minimo: 56 * DIA, paso: 28 * DIA }) });
      console.log(`   31 ${mercado}: últimos coeficientes ${ajusta.ultimo?.map((z) => z.toFixed(2)).join(' ')}`);
    }
    return out;
  },
  // 24 y 33: cuánto se aleja el resultado de la línea y si margen y total van juntos.
  lejos({ partidos }) {
    const v = partidos.filter((g) => g.sport === 'basketball' && g.close.spread && g.close.total), c80 = (xs) => [...xs].map(Math.abs).sort((a, b) => a - b)[Math.ceil(0.8 * (xs.length + 1)) - 1];
    const mitad = v.findIndex((g) => g.t > Date.parse('2026-08-01') / 1000), x = (gs) => [gs.map((g) => g.h - g.a + g.close.spread.line), gs.map((g) => g.h + g.a - g.close.total.line)], sd = (xs) => Math.sqrt(media(xs, (z) => z * z));
    const [a, b] = [x(v.slice(0, mitad)), x(v.slice(mitad))];
    for (const [k, i] of [['margen', 0], ['total', 1]]) { const q = c80(a[i]); console.log(`   24 NBA ${k}: 2025-26 desvío ${sd(a[i]).toFixed(1)}, 80 % a menos de ${q}; en 2026-27 eso cubre ${pc(media(b[i], (z) => Math.abs(z) <= q))} % de ${b[i].length} (desvío ${sd(b[i]).toFixed(1)})`); }
    const r = (m, t) => { const [p, q] = [media(m, (z) => z), media(t, (z) => z)]; return media(m, (z, i) => 0) || m.reduce((s, z, i) => s + (z - p) * (t[i] - q), 0) / m.length / (sd(m.map((z) => z - p)) * sd(t.map((z) => z - q))); };
    console.log(`   33 NBA correlación de lo que sobra tras la línea: ${r(...a).toFixed(3)} y ${r(...b).toFixed(3)} (± ${(1 / Math.sqrt(a[0].length)).toFixed(3)} y ± ${(1 / Math.sqrt(b[0].length)).toFixed(3)})`);
    return [];
  },
  // Básquet: el ganador sale del hándicap con σ 12.5 (lib/book.mjs, ML_BLEND 0). ¿Mejor el moneyline de la casa, o la mezcla? Y otra σ.
  ganador({ partidos }) {
    const v = partidos.filter((g) => g.sport === 'basketball' && g.close.ml && g.close.spread), out = [], CORTE = Date.parse('2026-08-01') / 1000;
    const con = (g, s) => { const { mu } = impliedNormal(g.close, { sigma: s, sigmaT: 19.1 }); return coverAt(mu, s, 0); }, lo = (p) => Math.min(0.995, Math.max(0.005, p));
    for (const r of v) { r.y = r.h > r.a; r.hoy = lo(con(r, SIGMA.basketball)); }
    const VAR = { 'moneyline de la casa': (g) => g.close.ml[0], 'mitad hándicap, mitad moneyline': (g) => (g.hoy + g.close.ml[0]) / 2, 'moneyline por potencias': (g) => g.close.pow.ml[0], ...Object.fromEntries([13, 13.5, 14].map((s) => [`σ ${s}`, (g) => lo(con(g, s))])) };
    for (const [n, x] of [['2025-26', v.filter((g) => g.t < CORTE)], ['2026-27', v.filter((g) => g.t >= CORTE)]]) for (const [q, f] of [['σ 12.5 (hoy)', (g) => g.hoy], ...Object.entries(VAR)]) { const fav = x.map((g) => { const p = f(g); return p >= 0.5 ? [p, g.y] : [1 - p, !g.y]; }), b = fav.filter(([p]) => p >= 0.6 && p < 0.8); console.log(`   NBA ${n} ${q}: el favorito dijo ${pc(media(fav, (z) => z[0]))} salió ${pc(media(fav, (z) => +z[1]))} (n ${x.length}); entre 60 y 80: ${pc(media(b, (z) => z[0]))} → ${pc(media(b, (z) => +z[1]))} (${b.length}); log-loss ${media(x, (g) => ll(f(g), g.y)).toFixed(4)}`); }
    for (const [q, f] of Object.entries(VAR)) out.push({ idea: 22, que: `ganador desde: ${q}`, mercado: 'NBA, ganador con línea', corte: CORTE, filas: v.map((g) => ({ g: g.k, t: g.t, d: ll(f(g), g.y) - ll(g.hoy, g.y) })) });
    return out;
  },
  // 5 y 19: ρ propia del partido para clavar el empate, y las combinadas con los goles que da la línea.
  goles({ partidos }) {
    const F = {}, pon = (k, g, p, q, y) => (F[k] ??= []).push({ g: g.k, t: g.t, d: ll(p, y) - ll(q, y), p, q, y }), G = (gr, f) => gr.reduce((s, row, i) => s + row.reduce((u, p, j) => u + (f(i, j) ? p : 0), 0), 0);
    const C = { 'gana local y Más 2.5': [{ key: '1x2', lado: 0 }, { key: 'ou', lado: 0, linea: 2.5 }], 'gana visitante y Más 2.5': [{ key: '1x2', lado: 2 }, { key: 'ou', lado: 0, linea: 2.5 }], 'gana local y ambos marcan': [{ key: '1x2', lado: 0 }, { key: 'btts', lado: 0 }], 'Más 2.5 y ambos marcan': [{ key: 'ou', lado: 0, linea: 2.5 }, { key: 'btts', lado: 0 }] };
    for (const g of partidos) {
      if (g.sport !== 'soccer' || g.close.ml?.length !== 3 || !g.close.total) continue;
      const { lh, la } = impliedPoisson(g.close), base = scoreGrid(lh, la), D = g.close.ml[1], b = (gr) => G(gr, (i, j) => i && j);
      let [lo, hi] = [-0.3, 0.15]; for (let i = 0; i < 30; i++) { const r = (lo + hi) / 2; if (G(scoreGrid(lh, la, { rho: r }), (i2, j) => i2 === j) > D) lo = r; else hi = r; }
      const propia = scoreGrid(lh, la, { rho: (lo + hi) / 2 });
      pon('5|ρ propia para clavar el empate|fútbol, ambos marcan', g, b(propia), b(base), g.h > 0 && g.a > 0);
      const c = celdasFutbol(lh, la);
      for (const [k, js] of Object.entries(C)) { const x = conjunta('soccer', c, js); pon(`19|contar los marcadores en vez de multiplicar|fútbol con línea, ${k}`, g, x.p, x.producto, conjunta('soccer', [[g.h, g.a, 1]], js).p === 1); }
    }
    return Object.entries(F).map(([k, filas]) => { const [idea, que, mercado] = k.split('|'); console.log(`   ${idea} ${mercado}: dijo ${pc(media(filas, (f) => f.p))}, antes ${pc(media(filas, (f) => f.q))}, salió ${pc(media(filas, (f) => +f.y))} (n ${filas.length})`); return { idea: +idea, que, mercado, filas }; });
  },
};

if (process.argv[1]?.endsWith('lineas-lab.mjs')) {
  const [archivo, ...resto] = process.argv.slice(2), cuales = resto.filter((x) => !x.endsWith('.json')), reg = resto.find((x) => x.endsWith('.json'));
  if (!archivo) throw new Error('Uso: node scripts/lineas-lab.mjs lineas.json [prueba…]');
  globalThis.fetch = politeFetch(async () => new Response('{}', { status: 404 }), { dir: fileURLToPath(new URL('../.cache/espn/', import.meta.url)), delayMs: 0, tries: 1 });
  const van = cuales.length ? cuales : Object.keys(PRUEBAS), partidos = await carga(archivo, van.some((k) => ['juez', 'modelo', 'senales', 'momento'].includes(k))), datos = { partidos, filas: filasDe(partidos), registro: reg ? JSON.parse(await readFile(reg, 'utf8')) : [] }, hechas = [];
  for (const k of van) for (const { filas, corte, ...v } of PRUEBAS[k](datos)) {
    const ts = filas.map((f) => f.t).sort((a, b) => a - b), r = { ...v, medida: 'log-loss', ...dosVentanas(filas, corte ?? ts[ts.length >> 1]) }, n = ({ d, se, n: m, z }) => `${d >= 0 ? '+' : ''}${d.toFixed(4)} ± ${se.toFixed(4)} (n ${m}, z ${z})`;
    hechas.push(r); console.log(`${v.idea} ${v.que} · ${v.mercado}\n     antes ${n(r.ajuste)}\n     prueba ${n(r.prueba)}`);
  }
  if (hechas.length) await anota('mercado', hechas);
}

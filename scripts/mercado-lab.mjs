// Laboratorio de mercado: mide ideas de cuotas, calibración y elección contra el registro real y las lecturas de Betano, ya
// bajados a un JSON (sin red ni base). Cada variante queda en docs/variantes/mercado.jsonl con sus dos ventanas, gane o pierda:
// scripts/examen.mjs las mira todas juntas (Holm). Uso: node scripts/mercado-lab.mjs registro.json betano.json [prueba…]
import { readFile } from 'node:fs/promises';
import { gameFor, priceFor } from '../public/betano.js';
import { marginOf } from '../lib/pricing.mjs';
import { fair } from '../lib/book.mjs';
import { matchDistFrom, shapeOf } from '../lib/tennis.mjs';
import { fairPower, impliedPoisson } from '../lib/book.mjs';
import { scoreGrid } from '../lib/pricing.mjs';
import { rangoDe } from '../lib/conjunta.mjs';
import { fraccion, repartir } from '../public/betmath.js';
import { azar } from '../lib/pruebas.mjs';
import { isoFit, isoLookup } from '../lib/learn.mjs';
import { dosVentanas, partidoDe } from '../lib/pruebas.mjs';
import { anota } from './examen.mjs';

export const H = 3600, DIA = 24 * H; // las horas de los archivos van en segundos
export const logit = (p) => Math.log(p / (1 - p)), sig = (z) => 1 / (1 + Math.exp(-z));
export const ll = (p, y) => -Math.log(Math.min(0.999, Math.max(0.001, y ? p : 1 - p)));
const CAMPOS = ['id', 'source', 'league', 'sport', 'start', 'home', 'away', 'market', 'name', 'side', 'line', 'raw', 'p', 'status', 'featured', 'x', 'bo', 'score'];

export async function carga(reg, bet) {
  const [R, B] = await Promise.all([reg, bet].map(async (f) => JSON.parse(await readFile(f, 'utf8'))));
  const filas = R.map((r) => { const o = Object.fromEntries(CAMPOS.map((k, i) => [k, r[i]])); return { ...o, x: o.x ?? {}, g: partidoDe(o.id), y: o.status === 'ganada', t: o.start }; })
    .filter((r) => ['ganada', 'perdida'].includes(r.status)).sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
  const por = new Map();
  for (const [key, start, at, game] of B) (por.get(key) ?? por.set(key, []).get(key)).push({ start, at, game });
  const series = [...por.values()].map((v) => v.sort((a, b) => a.at - b.at));
  return { filas, series };
}

/** Las lecturas de Betano de antes de empezar un partido del registro, de la primera a la última: { flip, serie: [{ at, game }] } o null. */
export function lecturasDe(series, r) {
  const cerca = series.filter((s) => Math.abs(s[0].start - r.start) < 12 * H).map((s) => s.filter((h) => h.at < Math.min(r.start, h.start))).filter((s) => s.length);
  const hit = gameFor({ games: cerca.map((s) => ({ ...s.at(-1).game, at: s.at(-1).at, s })) }, { start: new Date(r.start * 1e3).toISOString(), home: { name: r.home }, away: { name: r.away } });
  return hit && { flip: hit.flip, serie: hit.g.s };
}

// ── herramientas de medir ──
const DEP = { basketball: 'básquet', soccer: 'fútbol', tennis: 'tenis' };
/** Semana a semana: `ajusta(antes)` solo ve lo cerrado hasta seis horas antes de la semana que predice. → filas { g, t, m: mercado, d }. */
export function adelante(rows, ajusta, { base = (r) => r.p, minimo = 14 * DIA, paso = 7 * DIA } = {}) {
  if (!rows.length) return [];
  const t0 = rows[0].t, cache = new Map(), out = [];
  for (const r of rows) {
    if (r.t < t0 + minimo) continue;
    const k = Math.floor((r.t - t0) / paso);
    if (!cache.has(k)) cache.set(k, ajusta(rows.filter((z) => z.t < t0 + k * paso - 6 * H)));
    out.push({ g: r.g, t: r.t, m: r.market, d: ll(cache.get(k)(r), r.y) - ll(base(r), r.y) });
  }
  return out;
}
// Mínimo por coordenadas, para ajustes de dos o tres números.
export function baja(e, x, paso = 0.4) {
  let c = e(x);
  while (paso > 0.01) { let mov = false; for (let i = 0; i < x.length; i++) for (const g of [paso, -paso]) { const v = [...x]; v[i] += g; const n = e(v); if (n < c) [x, c, mov] = [v, n, true]; } if (!mov) paso /= 2; }
  return x;
}
const suma = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0);
/** Una jugada por partido y mercado del modelo solo: la que se mostró antes que su copia del relleno (como runLearn). */
export function soloModelo(filas, sport) {
  const m = new Map(), rango = { live: 3, shadow: 2, backfill: 1 };
  for (const r of filas) if (r.sport === sport && !r.x.mkt) { const k = `${r.g}|${r.market}`, v = m.get(k); if (!v || rango[r.source] > rango[v.source]) m.set(k, r); }
  return [...m.values()].map((r) => ({ ...r, p: r.raw })).sort((a, b) => a.t - b.t);
}

// Venn-Abers inductivo en una rejilla de 100 puntos: para cada p, la curva isotónica con un caso más ahí que sale 0 y otro que sale 1.
export function vennTabla(pts, paso = 0.02) {
  const t = [];
  for (let s = paso; s < 1 - 1e-9; s += paso) t.push([s, ...[0, 1].map((y) => isoLookup(isoFit([...pts, [s, y]], 0), s))]);
  return t;
}
export function vennDe(t, p) {
  const i = Math.max(1, Math.min(t.length - 1, t.findIndex(([s]) => s >= p))), [a, b] = [t[i - 1], t[i]], w = Math.max(0, Math.min(1, (p - a[0]) / (b[0] - a[0])));
  return [1, 2].map((k) => Math.min(0.999, Math.max(0.001, a[k] + w * (b[k] - a[k]))));
}

// ── las pruebas ── cada una: (datos) → [{ idea, que, mercado, medida, filas }]
export const PRUEBAS = {
  // 9 y 25: corregir la cifra por tramo, con calibración beta o con una sola pendiente.
  calibra({ filas }) {
    const out = [];
    for (const sport of Object.keys(DEP)) for (const linea of [true, false]) {
      const X = filas.filter((r) => r.sport === sport && r.source === 'live' && Boolean(r.x.mkt) === linea);
      if (X.length < 300) continue;
      const mercado = `${DEP[sport]} ${linea ? 'con línea' : 'modelo solo'}`;
      const tramo = (K) => (antes) => { const b = {}; for (const r of antes) { const c = (b[Math.floor(r.p * 10)] ??= [0, 0, 0]); c[0]++; c[1] += r.p; c[2] += r.y; } return (r) => { const c = b[Math.floor(r.p * 10)]; return c ? r.p + (c[2] - c[1]) / (c[0] + K) : r.p; }; };
      const curva = (f, x0) => (antes) => { const x = baja((v) => suma(antes, (r) => ll(f(v, r.p), r.y)) + 25 * suma(v.map((a, i) => (a - x0[i]) ** 2)), x0); return (r) => f(x, r.p); };
      out.push({ idea: 9, que: 'corregir por tramo (200)', mercado, filas: adelante(X, tramo(200)) }, { idea: 9, que: 'corregir por tramo (50)', mercado, filas: adelante(X, tramo(50)) },
        { idea: 25, que: 'calibración beta', mercado, filas: adelante(X, curva((v, p) => sig(v[0] * Math.log(p) - v[1] * Math.log(1 - p) + v[2]), [1, 1, 0])) },
        { idea: 9, que: 'una sola pendiente', mercado, filas: adelante(X, curva((v, p) => sig(v[0] * logit(p)), [1])) });
      if (sport === 'basketball' && linea) for (const [k, f] of [['solo el ganador', (r) => r.market === 'ml'], ['total y hándicap', (r) => r.market !== 'ml']]) out.push({ idea: 9, que: 'corregir por tramo (200)', mercado: `${mercado}, ${k}`, filas: adelante(X.filter(f), tramo(200)) });
    }
    return out;
  },

  // 26: lo reciente pesa más al aprender. Pendiente y sesgo de lado por mercado, con vida media de 30, 45 y 90 días contra pesar todo igual.
  vida({ filas }) {
    const out = [];
    for (const sport of Object.keys(DEP)) {
      const X = soloModelo(filas, sport), dia = (r) => r.t / DIA;
      const ajusta = (vida) => (antes) => {
        const hoy = Math.max(...antes.map(dia)), por = {};
        for (const r of antes) (por[r.market] ??= []).push([logit(r.p), r.side ? -1 : 1, r.y, vida ? 0.5 ** ((hoy - dia(r)) / vida) : 1]);
        const th = Object.fromEntries(Object.entries(por).filter(([, v]) => v.length >= 30).map(([k, v]) => [k, baja(([b, s]) => suma(v, ([L, l, y, w]) => w * ll(sig(b * L + s * l), y)) + 2.5 * ((b - 1) ** 2 + s * s), [1, 0])]));
        return (r) => { const x = th[r.market]; return x ? sig(x[0] * logit(r.p) + x[1] * (r.side ? -1 : 1)) : r.p; };
      };
      const igual = adelante(X, ajusta(0), { minimo: 28 * DIA });
      for (const v of [30, 45, 90]) out.push({ idea: 26, que: `lo reciente pesa más, vida ${v} días`, mercado: `${DEP[sport]} modelo solo`, filas: adelante(X, ajusta(v), { minimo: 28 * DIA }).map((f, i) => ({ ...f, d: f.d - igual[i].d })) });
      out.push({ idea: 26, que: 'aprender pesando todo igual', mercado: `${DEP[sport]} modelo solo`, filas: igual });
    }
    return out;
  },

  // 32: Venn-Abers en tabla. Dos curvas isotónicas (el caso nuevo sale 0 o 1); p = p1 / (1 − p0 + p1) y el ancho p1 − p0 es la duda.
  venn({ filas }) {
    const out = [];
    for (const sport of Object.keys(DEP)) {
      const X = soloModelo(filas, sport), anchos = new Map();
      const f = adelante(X, (antes) => { const t = vennTabla(antes.map((r) => [r.p, +r.y])); return (r) => { const [a, b] = vennDe(t, r.p); anchos.set(r, b - a); return b / (1 - a + b); }; }, { minimo: 28 * DIA });
      out.push({ idea: 32, que: 'Venn-Abers en tabla', mercado: `${DEP[sport]} modelo solo`, filas: f });
      const xs = [...anchos].sort((a, b) => a[1] - b[1]), m = xs.length >> 1, L = (v) => suma(v, ([r]) => ll(r.p, r.y)) / v.length, E = (v) => suma(v, ([r]) => -(r.p * Math.log(r.p) + (1 - r.p) * Math.log(1 - r.p))) / v.length;
      if (m) console.log(`   ancho en ${DEP[sport]}: angostas log-loss ${L(xs.slice(0, m)).toFixed(4)} (esperado ${E(xs.slice(0, m)).toFixed(4)}), anchas ${L(xs.slice(m)).toFixed(4)} (esperado ${E(xs.slice(m)).toFixed(4)}); ancho medio ${(suma(xs, (x) => x[1]) / xs.length).toFixed(4)}`);
    }
    return out;
  },

  // 12, 31 y 36: con línea, ¿el modelo solo del mismo partido (su copia del relleno) aporta algo? Y ¿las que más se pelean fallan más?
  contraModelo({ filas }) {
    const som = new Map(filas.filter((r) => r.source === 'shadow').map((r) => [`${r.g}|${r.market}`, r])), out = [];
    for (const sport of ['basketball', 'soccer']) {
      const X = filas.filter((r) => r.sport === sport && r.source === 'live' && r.x.mkt).flatMap((r) => { const s = som.get(`${r.g}|${r.market}`); if (!s || (r.line != null && Math.abs(r.line) !== Math.abs(s.line) && r.market !== 'ml')) return []; if (s.side !== r.side && ['1x2', 'dc'].includes(r.market)) return []; return [{ ...r, pm: s.side === r.side ? s.raw : 1 - s.raw }]; });
      const d = (p) => X.map((r) => ({ g: r.g, t: r.t, d: ll(p(r), r.y) - ll(r.p, r.y) })), mercado = `${DEP[sport]} con línea`;
      for (const w of [0.1, 0.2, 0.3]) out.push({ idea: 36, que: `modelo con peso ${w}`, mercado, filas: d((r) => sig(w * logit(r.pm) + (1 - w) * logit(r.p))) });
      const pocos = X.filter((r) => r.x.few > 0); // al arranque la casa también sabe menos
      if (pocos.length >= 40) out.push({ idea: 36, que: 'modelo con peso 0.2 donde hay pocos partidos', mercado, filas: pocos.map((r) => ({ g: r.g, t: r.t, d: ll(sig(0.2 * logit(r.pm) + 0.8 * logit(r.p)), r.y) - ll(r.p, r.y) })) });
      const senales = (antes) => { const x = baja((v) => suma(antes, (r) => ll(sig(v[0] * logit(r.p) + v[1] * logit(r.pm) + (v[2] * r.x.few + v[3] * r.x.abs) * logit(r.p)), r.y)) + 5 * ((v[0] - 1) ** 2 + v[1] ** 2 + v[2] ** 2 + v[3] ** 2), [1, 0, 0, 0]); return (r) => sig(x[0] * logit(r.p) + x[1] * logit(r.pm) + (x[2] * r.x.few + x[3] * r.x.abs) * logit(r.p)); };
      out.push({ idea: 31, que: 'corregir la cuota con el modelo, bajas y pocos partidos', mercado, filas: adelante(X, senales) });
      for (const [a, b] of [[0, 0.05], [0.05, 0.1], [0.1, 0.15], [0.15, 1]]) { const v = X.filter((r) => r.p >= 0.5 && r.p - r.pm >= a && r.p - r.pm < b); if (v.length) console.log(`   ${DEP[sport]}: la casa le ve ${100 * a}–${100 * b} puntos más que el modelo: n ${v.length}, dijo ${(100 * suma(v, (r) => r.p) / v.length).toFixed(1)} salió ${(100 * suma(v, (r) => +r.y) / v.length).toFixed(1)} ± ${(100 * Math.sqrt(suma(v, (r) => r.p * (1 - r.p))) / v.length).toFixed(1)}`); }
    }
    return out;
  },

  // 7, 14, 15 y 34: otra regla para la jugada principal, con las mismas jugadas de cada partido. d = acierto que se pierde (o plata, en la 15).
  elige({ filas, series }) {
    const out = [], live = filas.filter((r) => r.source === 'live');
    for (const sport of Object.keys(DEP)) for (const linea of [true, false]) {
      const X = live.filter((r) => r.sport === sport && Boolean(r.x.mkt) === linea), mercado = `${DEP[sport]} ${linea ? 'con línea' : 'modelo solo'}`;
      if (X.length < 200) continue;
      const por = [...Map.groupBy(X, (r) => r.g).values()].filter((v) => v.length > 1), t0 = X[0].t;
      const hechos = (t) => X.filter((r) => r.t < t - 6 * H), cache = new Map();
      const antes = (t) => { const k = Math.floor((t - t0) / (7 * DIA)); return cache.get(k) ?? cache.set(k, hechos(t0 + k * 7 * DIA)).get(k); };
      const mejor = (v, nota) => v.reduce((a, b) => (nota(b) > nota(a) ? b : a));
      // 7: lo que ese mercado ha dicho de más (encogido con 100 jugadas) se resta antes de ordenar.
      const inflado = (r) => { const v = antes(r.t).filter((z) => z.market === r.market); return suma(v, (z) => z.p - z.y) / (v.length + 100); };
      // 14: la parte baja de lo que ha cumplido ese mercado en ese tramo, encogido hacia lo que dice la cifra.
      const piso = (r) => { const v = antes(r.t).filter((z) => z.market === r.market && Math.floor(z.p * 10) === Math.floor(r.p * 10)), n = v.length + 50, h = (suma(v, (z) => +z.y) + 50 * r.p) / n; return h - Math.sqrt((h * (1 - h)) / n); };
      for (const [idea, que, nota] of [[7, 'restar lo que infla cada mercado', (r) => r.p - inflado(r)], [14, 'la parte baja de lo cumplido', piso]]) {
        const v = por.filter((x) => x[0].t > t0 + 14 * DIA).map((x) => [mejor(x, (r) => r.p), mejor(x, nota)]), cambia = v.filter(([a, b]) => a !== b);
        const c = (k) => `dijo ${(100 * suma(v, (x) => x[k].p) / v.length).toFixed(1)} salió ${(100 * suma(v, (x) => +x[k].y) / v.length).toFixed(1)}`;
        if (v.length) console.log(`   ${mercado}, ${que}: ${v.length} partidos, cambia ${cambia.length}; hoy ${c(0)}, con la regla ${c(1)}`);
        out.push({ idea, que, mercado, medida: 'acierto', filas: v.map(([a, b]) => ({ g: a.g, t: a.t, d: a.y - b.y })) });
      }
      // 15: probabilidad menos lo que se queda la casa. La plata, al precio que Betano tenía antes de empezar.
      const conPrecio = por.map((v) => { const h = lecturasDe(series, v[0]); return h && v.map((r) => ({ ...r, o: priceFor({ g: h.serie.at(-1).game, flip: h.flip }, { key: r.market }, { name: sport === 'tennis' && !/^(Más|Menos)$/.test(r.name) ? 'AB'[r.side] : r.name, line: r.line ?? undefined }) })).filter((r) => r.o > 1); }).filter((v) => v?.length > 1);
      const gana = (r) => (r.y ? r.o - 1 : -1), v = conPrecio.map((x) => [mejor(x, (r) => r.p), mejor(x, (r) => (r.p >= 0.55 ? 1 : 0) + r.p - 3 * marginOf(r.market))]);
      if (v.length) console.log(`   ${mercado}, menos margen: ${v.length} partidos con precio; hoy ROI ${(100 * suma(v, ([a]) => gana(a)) / v.length).toFixed(1)} % acierto ${(100 * suma(v, ([a]) => +a.y) / v.length).toFixed(1)}; con la regla ${(100 * suma(v, ([, b]) => gana(b)) / v.length).toFixed(1)} % y ${(100 * suma(v, ([, b]) => +b.y) / v.length).toFixed(1)}`);
      out.push({ idea: 15, que: 'principal: probabilidad menos el margen', mercado, medida: 'plata', filas: v.map(([a, b]) => ({ g: a.g, t: a.t, d: gana(a) - gana(b) })) });
      // 34: el corte más bajo que, con lo de antes, asegura al 95 % que lo publicado no exagera más de 3 puntos.
      const cortes = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75], dentro = [];
      for (const r of X) { if (r.t < t0 + 21 * DIA) continue; const A = antes(r.t).filter((z) => z.league === r.league); const u = cortes.find((c) => { const z = A.filter((q) => q.p >= c), n = z.length; return n >= 60 && (suma(z, (q) => q.p - q.y) / n + 1.645 * Math.sqrt(suma(z, (q) => q.p * (1 - q.p))) / n) <= 0.03 + 0.1 * (n < 200); }); dentro.push([r, u != null && r.p >= u]); }
      const T = (f) => { const z = dentro.filter(f).map(([r]) => r); return z.length ? `n ${z.length} dijo ${(100 * suma(z, (r) => r.p) / z.length).toFixed(1)} salió ${(100 * suma(z, (r) => +r.y) / z.length).toFixed(1)}` : 'n 0'; };
      console.log(`   34 ${mercado}: publica ${T((x) => x[1])} · calla ${T((x) => !x[1])}`);
    }
    return out;
  },
  // 3 y 16: el tenis anclado a Betano. Punto de partida: solo su ganador (lib/ancla.mjs). Variantes: quitarle el margen de otra forma,
  // mover además el centro del saque hasta clavar su total de games, y tomar sin margen el precio del mismo mercado.
  tenis({ filas, series }) {
    const por = [...Map.groupBy(filas.filter((r) => r.sport === 'tennis' && r.source === 'live'), (r) => r.g).values()], memo = new Map(), F = {};
    const dist = (p, liga, dc = 0) => { const q = Math.round(p * 200) / 200, s = shapeOf(liga, 3), k = `${liga}|${q}|${dc}`; return memo.get(k) ?? memo.set(k, matchDistFrom(q, 3, { ...s, c: s.c + dc })).get(k); };
    const over = (d, l) => d.games.reduce((s, p, k) => (k > l ? s + p : s), 0), cubre = (d, l) => suma(Object.entries(d.margin), ([g, p]) => (+g + l > 0 ? p : 0));
    const pDe = (d, r) => { const a = r.market === 'ml' ? d.pA : r.market === 'first_set' ? d.firstSet : r.market === 'ou_games' ? over(d, r.line) : cubre(d, r.side === 0 ? +r.line : -r.line); return r.side === 0 ? a : 1 - a; };
    for (const v of por) {
      const h = lecturasDe(series, v[0]), g = h?.serie.at(-1).game;
      if (g?.ml?.length !== 2 || !g.ml.every((o) => o > 1) || v[0].start - h.serie.at(-1).at > DIA) continue;
      const lado = ([a, b]) => (h.flip ? b : a), p = lado(fair(g.ml)), liga = v[0].league, base = dist(p, liga);
      const lineas = (g.gou ?? []).filter((r) => r[1] > 1 && r[2] > 1 && r[0] % 1).map((r) => [r[0], fair([r[1], r[2]])[0]]).filter((r) => r[1] > 0.3 && r[1] < 0.7);
      const err = (dc) => suma(lineas, ([l, q]) => (over(dist(p, liga, dc), l) - q) ** 2), dc = lineas.length ? [-0.08, -0.06, -0.04, -0.02, 0, 0.02, 0.04, 0.06, 0.08].reduce((a, b) => (err(b) < err(a) ? b : a)) : null;
      const [sa, sb] = g.ml.map((o) => 1 / o), T = sa + sb, z = ((T - 1) * ((sa - sb) ** 2 - T)) / (T * ((sa - sb) ** 2 - 1)), shin = (x) => (Math.sqrt(z * z + (4 * (1 - z) * x * x) / T) - z) / (2 * (1 - z)); // Shin de dos salidas, fórmula cerrada
      const pSh = lado([shin(sa), shin(sb)]);
      for (const r of v) {
        const nombre = /^(Más|Menos)$/.test(r.name) ? r.name : 'AB'[r.side], otro = { A: 'B', B: 'A', Más: 'Menos', Menos: 'Más' }[nombre], pr = (n, l) => priceFor({ g, flip: h.flip }, { key: r.market }, { name: n, line: l ?? undefined });
        const o1 = pr(nombre, r.line), o2 = pr(otro, r.line == null ? null : r.market === 'games_hcp' ? -r.line : r.line), hoy = pDe(base, r), pon = (k, q) => (F[`${k}|${r.market}`] ??= []).push({ g: r.g, t: r.t, d: ll(q, r.y) - ll(hoy, r.y) });
        if (r.market === 'ml') pon('3 margen a la Shin', r.side === 0 ? pSh : 1 - pSh);
        if (dc != null && r.market !== 'ml') pon('16 saque ajustado a su total de games', pDe(dist(p, liga, dc), r));
        if (o1 > 1 && o2 > 1 && r.market !== 'ml') { const q = fair([o1, o2])[0]; pon('16 el precio del mismo mercado sin margen', q); pon('16 mitad cadena y mitad su precio', sig((logit(q) + logit(hoy)) / 2)); }
      }
    }
    return Object.entries(F).map(([k, f]) => { const [q, mercado] = k.split('|'), [idea, ...que] = q.split(' '); return { idea: +idea, que: que.join(' '), mercado: `tenis con ancla, ${mercado}`, filas: f }; });
  },

  // 22, 28 y 30: lo que Betano agrega a la línea de ESPN, cómo reparte el margen en cada mercado y si «ambos marcan» y los goles por
  // equipo ayudan a sacar los goles esperados. El resultado sale del marcador del registro.
  casas({ filas, series }) {
    const F = {}, pon = (k, r, q, hoy, y = r.y) => (F[k] ??= []).push({ g: r.g, t: r.t, d: ll(q, y) - ll(hoy, y) }), hechos = new Set();
    for (const r of filas) {
      if (r.source !== 'live' || !r.x.mkt || r.sport === 'tennis') continue;
      const h = lecturasDe(series, r), g = h?.serie.at(-1).game;
      if (!g) continue;
      const hit = { g, flip: h.flip }, lados = r.market === '1x2' ? ['Local', 'Empate', 'Visitante'] : r.market === 'ml' ? ['Local', 'Visitante'] : r.market === 'btts' ? ['Sí', 'No'] : r.market === 'ou' ? ['Más', 'Menos'] : null;
      const os = lados?.map((name) => priceFor(hit, { key: r.market }, { name, line: r.line ?? undefined }));
      if (os?.every((o) => o > 1)) {
        const q = fair(os)[lados.indexOf(r.name)], w = r.sport === 'soccer' ? 'fútbol' : 'básquet';
        pon(`22 ESPN y Betano juntas, mitad y mitad|${w} con línea`, r, sig((logit(q) + logit(r.p)) / 2), r.p); pon(`22 solo Betano|${w} con línea`, r, q, r.p);
      }
      if (r.sport !== 'soccer' || hechos.has(r.g) || !/^\d+-\d+$/.test(r.score ?? '') || g.ml?.length !== 3) continue;
      hechos.add(r.g);
      const [a, b] = r.score.split('-').map(Number), [ga, gb] = h.flip ? [b, a] : [a, b]; // en el orden de Betano
      const pares = [...(g.ou ?? []).map((x) => ['total de goles', x, ga + gb]), ...(g.tt1 ?? []).map((x) => ['goles por equipo', x, ga]), ...(g.tt2 ?? []).map((x) => ['goles por equipo', x, gb]), ...(g.btts ? [['ambos marcan', [0.5, ...g.btts], ga && gb ? 1 : 0]] : [])]
        .filter(([, [l, o1, o2], n]) => o1 > 1 && o2 > 1 && l !== n);
      for (const [m, [l, o1, o2], n] of pares) { const y = n > l, p = fair([o1, o2])[0]; pon(`28 margen por potencias|fútbol, ${m}`, r, fairPower([o1, o2])[0], p, y); }
      const [H1, D1, A1] = fair(g.ml), ouP = (g.ou ?? []).filter((x) => x[0] % 1 && x[1] > 1 && x[2] > 1).map((x) => [x[0], fair([x[1], x[2]])[0]]), main = ouP.reduce((x, y) => (!x || Math.abs(y[1] - 0.5) < Math.abs(x[1] - 0.5) ? y : x), null);
      if (!main) continue;
      const hoy = impliedPoisson({ ml: [H1, D1, A1], total: { line: main[0], p: main[1] } }), q = (lh, la) => { const G = scoreGrid(lh, la), s = (f) => G.reduce((t, row, i) => t + row.reduce((u, p, j) => u + (f(i, j) ? p : 0), 0), 0); return { H: s((i, j) => i > j), D: s((i, j) => i === j), b: s((i, j) => i && j), over: (l) => s((i, j) => i + j > l), t1: (l) => s((i) => i > l), t2: (l) => s((i, j) => j > l) }; };
      const tt = [...(g.tt1 ?? []).map((x) => ['t1', ...x]), ...(g.tt2 ?? []).map((x) => ['t2', ...x])].filter((x) => x[2] > 1 && x[3] > 1 && x[1] % 1).map(([k, l, o1, o2]) => [k, l, fair([o1, o2])[0]]).filter((x) => x[2] > 0.15 && x[2] < 0.85), bt = g.btts?.every((o) => o > 1) ? fair(g.btts)[0] : null;
      if (!tt.length && bt == null) continue;
      const [u, v] = baja(([x, y]) => { const z = q(Math.exp(x), Math.exp(y)); return (z.H - H1) ** 2 + (z.D - D1) ** 2 + (1 - z.H - z.D - A1) ** 2 + (z.over(main[0]) - main[1]) ** 2 + (bt == null ? 0 : (z.b - bt) ** 2) + suma(tt, ([k, l, p]) => (z[k](l) - p) ** 2) / Math.max(1, tt.length / 2); }, [Math.log(hoy.lh), Math.log(hoy.la)], 0.1);
      const A = q(hoy.lh, hoy.la), B = q(Math.exp(u), Math.exp(v));
      pon('30 goles esperados con ambos marcan y goles por equipo|fútbol, ambos marcan', r, B.b, A.b, ga > 0 && gb > 0);
      for (const [k, x] of [['t1', ga], ['t2', gb]]) for (const l of [0.5, 1.5]) pon('30 goles esperados con ambos marcan y goles por equipo|fútbol, goles por equipo', r, B[k](l), A[k](l), x > l);
    }
    return Object.entries(F).map(([k, f]) => { const [q, mercado] = k.split('|'), [idea, ...que] = q.split(' '); return { idea: +idea, que: que.join(' '), mercado, filas: f }; });
  },

  // 10, 13 y 37: ¿para dónde se mueve la cuota de Betano? Y cuando se movió en contra de una jugada, ¿la jugada falla más de lo que dice el cierre?
  movimiento({ filas, series }) {
    const pares = { ml: (g) => (g.ml?.every((o) => o > 1) ? fair(g.ml)[0] : null) }, out = [], tipo = (g) => (g.ml?.length === 3 ? 'fútbol' : g.gh || g.gou || g.s1 ? 'tenis' : 'básquet');
    const S = series.map((s) => s.filter((h) => h.at < h.start).map((h) => ({ ...h, p: pares.ml(h.game), m: h.game.ml ? suma(h.game.ml, (o) => 1 / o) - 1 : null })).filter((h) => h.p != null)).filter((s) => s.length > 1);
    const cuenta = (xs) => { const n = xs.length, k = suma(xs, (x) => +x); return `${k} de ${n} (${(100 * k / Math.max(1, n)).toFixed(0)} % ± ${(50 / Math.sqrt(Math.max(1, n))).toFixed(0)})`; };
    const mueve = (a, b) => logit(b) - logit(a), sigue = S.filter((s) => s.length > 2).map((s) => [mueve(s[0].p, s[1].p), mueve(s[1].p, s.at(-1).p), tipo(s[0].game)]).filter(([a, b]) => Math.abs(a) > 0.02 && Math.abs(b) > 0.02);
    console.log(`   37 el primer movimiento sigue para el mismo lado: ${cuenta(sigue.map(([a, b]) => a * b > 0))}`);
    const marg = (t) => { const v = S.filter((s) => tipo(s[0].game) === t).flatMap((s) => s.map((h) => h.m)).sort((a, b) => a - b); return v[v.length >> 1]; }, med = Object.fromEntries(['fútbol', 'tenis', 'básquet'].map((t) => [t, marg(t)])), pasos = S.flatMap((s) => s.slice(1).map((h, i) => [s[i].m - med[tipo(s[i].game)], Math.abs(mueve(s[i].p, h.p))]));
    for (const [n, f] of [['margen normal', (x) => x[0] < 0.01], ['1 a 2 puntos de más', (x) => x[0] >= 0.01 && x[0] < 0.02], ['2 puntos de más o más', (x) => x[0] >= 0.02]]) { const v = pasos.filter(f); console.log(`   13 ${n}: ${v.length} lecturas; después se movió ${(v.length ? suma(v, (x) => x[1]) / v.length : 0).toFixed(3)} (logit)`); }
    // Cuánto escogió Betano el lado de nuestro número: la brecha con el modelo (o con la línea de ESPN) al principio contra el movimiento.
    const vistos = new Set(), brecha = [], sesgo = [];
    for (const r of filas) {
      if (r.source !== 'live' || !['ml', '1x2'].includes(r.market) || r.name === 'Empate' || vistos.has(r.g)) continue;
      const h = lecturasDe(series, r); if (!h) continue; vistos.add(r.g);
      const v = h.serie.map((x) => (x.game.ml?.every((o) => o > 1) ? fair(x.game.ml) : null)).filter(Boolean); if (v.length < 2) continue;
      const i = (r.side === 0) !== h.flip ? 0 : v[0].length - 1, a = v[0][i], b = v.at(-1)[i], m = mueve(a, b);
      if (Math.abs(m) > 0.02 && Math.abs(mueve(a, r.p)) > 0.1) brecha.push([mueve(a, r.p) * m > 0, r.sport]);
      sesgo.push({ g: r.g, t: r.t, m, b, y: r.y });
      out.push({ g: r.g, t: r.t, k: m, d: ll(sig(logit(b) + m), r.y) - ll(b, r.y) });
    }
    console.log(`   37 la cuota se mueve hacia nuestro número cuando difieren: ${cuenta(brecha.map((x) => x[0]))}`);
    for (const [n, f] of [['en contra (3 puntos o más)', (x) => x.m < -0.12], ['quieta', (x) => Math.abs(x.m) <= 0.12], ['a favor (3 puntos o más)', (x) => x.m > 0.12]]) { const v = sesgo.filter(f); if (v.length) console.log(`   10 ${n}: ${v.length} partidos; el cierre decía ${(100 * suma(v, (x) => x.b) / v.length).toFixed(1)}, salió ${(100 * suma(v, (x) => +x.y) / v.length).toFixed(1)} ± ${(100 * Math.sqrt(suma(v, (x) => x.b * (1 - x.b))) / v.length).toFixed(1)}`); }
    return [{ idea: 10, que: 'seguir el movimiento más allá del cierre', mercado: 'ganador, con dos lecturas de Betano', filas: out }];
  },

  // 24: ¿el rango del 80 % cubre 80 %? Con los partidos de básquet que tienen línea, y ganador y total en el registro.
  rango({ filas }) {
    const c = {};
    for (const v of Map.groupBy(filas.filter((r) => r.sport === 'basketball' && r.source === 'live' && r.x.mkt), (r) => r.g).values()) {
      const de = (k) => v.find((r) => r.market === k), ml = de('ml'), ou = de('ou'); if (!ml || !/^\d+-\d+$/.test(ml.score ?? '')) continue;
      const op = (r, s, l) => { const p = r.name === s ? r.p : 1 - r.p; return { key: r.market, opciones: [{ p, linea: l }, { p: 1 - p, linea: l }] }; };
      const R = rangoDe('basketball', ml.league, [op(ml, 'Local', null), ...(ou ? [op(ou, 'Más', ou.line)] : [])]), [a, b] = ml.score.split('-').map(Number);
      for (const [k, x] of [['margen', a - b], ['total', a + b]]) if (R?.[k]) (c[`${ml.league} ${k}`] ??= []).push([x >= R[k].desde && x <= R[k].hasta, R[k].hasta - R[k].desde]);
    }
    for (const [k, v] of Object.entries(c)) console.log(`   24 ${k}: cubre ${(100 * suma(v, (x) => +x[0]) / v.length).toFixed(1)} % de ${v.length}, ancho ${v[0][1]}`);
    return [];
  },

  // 4, 11 y 40: las jugadas del registro que Betano pagaba con ventaja. 4: pedir más cuota cuanto más se duda (pocos partidos, tramo con
  // poca muestra) contra el 5 % fijo, con las mismas jugadas en cada bando. 11 y 40: el banco con cada forma de decidir cuánto poner,
  // sorteando días del registro.
  banco({ filas, series }) {
    const out = [], js = [], live = filas.filter((r) => r.source === 'live'), tramo = (r) => `${r.sport}|${r.market}|${Math.floor(r.p * 10)}`;
    for (const r of live) {
      const h = lecturasDe(series, r); if (!h) continue;
      const nom = r.sport === 'tennis' && !/^(Más|Menos)$/.test(r.name) ? 'AB'[r.side] : r.name, precio = (x) => priceFor({ g: x.game, flip: h.flip }, { key: r.market }, { name: nom, line: r.line ?? undefined });
      const antes = h.serie.filter((x) => x.at <= r.t - 3 * H).at(-1), o = precio(antes ?? h.serie.at(-1)), c = precio(h.serie.at(-1));
      if (o > 1) js.push({ ...r, o, clv: antes && c > 1 ? o / c - 1 : null, duda: 0.06 * (r.x.few ?? 0) + 0.5 / Math.sqrt(1 + live.filter((z) => z.t < r.t - 6 * H && tramo(z) === tramo(r)).length) });
    }
    const gana = (r) => (r.y ? r.o - 1 : -1), con = js.filter((r) => r.p * r.o >= 1.05), nota = (r) => r.p * r.o - 1.03 - r.duda, otra = [...js].filter((r) => r.p * r.o > 1).sort((a, b) => nota(b) - nota(a)).slice(0, con.length);
    for (const [n, v] of [['5 % fijo', con], ['3 % más la duda', otra]]) { const c = v.filter((r) => r.clv != null); console.log(`   4 ${n}: ${v.length} jugadas de ${new Set(v.map((r) => r.g)).size} partidos, retorno ${(100 * suma(v, gana) / v.length).toFixed(1)} %, cuota tomada contra la última ${(100 * suma(c, (r) => r.clv) / c.length).toFixed(2)} % (${c.length})`); }
    const A = new Set(con), B = new Set(otra), dif = js.filter((r) => A.has(r) !== B.has(r));
    out.push({ idea: 4, que: 'cuota mínima: 3 % más la duda', mercado: 'todas, con ventaja en Betano', medida: 'plata', filas: dif.map((r) => ({ g: r.g, t: r.t, d: A.has(r) ? gana(r) : -gana(r) })) });
    const viejo = (p, o) => Math.max(0, Math.min(0.02, (0.25 * (p * o - 1)) / (o - 1))), dias = [...Map.groupBy(con, (r) => Math.floor(r.t / DIA)).values()], r = azar(20261227);
    const REGLAS = { 'regla vieja': (v) => v.map((j) => viejo(j.p, j.o)), encogida: (v) => v.map((j) => fraccion(j.p, j.o)), repartida: (v) => repartir(v.map((j) => ({ p: j.p, odds: j.o, partido: j.g }))) }, R = {};
    for (let k = 0; k < 2000; k++) {
      const sorteo = Array.from({ length: 60 }, () => dias[Math.floor(r() * dias.length)]);
      for (const [n, f] of Object.entries(REGLAS)) { let b = 1, mx = 1, dd = 0; for (const v of sorteo) { const fs = f(v); b *= 1 + suma(v.map((j, i) => fs[i] * gana(j))); mx = Math.max(mx, b); dd = Math.max(dd, 1 - b / mx); } (R[n] ??= []).push([b - 1, dd]); }
    }
    for (const [n, x] of Object.entries(R)) { const d = x.map((z) => z[1]).sort((a, b) => a - b), g = x.map((z) => z[0]).sort((a, b) => a - b); console.log(`   11 y 40 ${n}: 60 días sorteados de ${dias.length} con ${con.length} jugadas; el banco crece ${(100 * g[1000]).toFixed(1)} % (típico), caída típica ${(100 * d[1000]).toFixed(1)} %, en el peor 5 % ${(100 * d[1900]).toFixed(1)} %`); }
    return out;
  },

  // 18: corregir el partido (la p de ganar) y volver a sacar de ahí el primer set, el hándicap y el total, contra corregir cada mercado
  // por su lado. Tenis sin ancla, semana a semana; la p del ganador se corrige con una pendiente por circuito.
  partido({ filas }) {
    const v = soloModelo(filas, 'tennis'), ml = new Map(v.filter((r) => r.market === 'ml').map((r) => [r.g, r.side === 0 ? r.p : 1 - r.p])), memo = new Map(), MK = ['ml', 'first_set', 'games_hcp', 'ou_games'];
    const X = v.filter((r) => MK.includes(r.market) && ml.has(r.g)), pend = (rs, k) => { const m = new Map(); for (const [c, x] of Map.groupBy(rs, k)) m.set(c, baja(([b]) => suma(x, (r) => ll(sig(b * logit(r.p)), r.y)) + 25 * (b - 1) ** 2, [1], 0.2)[0]); return (r) => m.get(k(r)) ?? 1; };
    const dist = (p, liga) => { const q = Math.round(p * 200) / 200, k = `${liga}|${q}`; return memo.get(k) ?? memo.set(k, matchDistFrom(q, 3, shapeOf(liga, 3))).get(k); };
    const pDe = (d, r) => { const a = r.market === 'first_set' ? d.firstSet : r.market === 'ou_games' ? d.games.reduce((s, p, k) => (k > r.line ? s + p : s), 0) : suma(Object.entries(d.margin), ([g, p]) => (+g + (r.side === 0 ? +r.line : -r.line) > 0 ? p : 0)); return Math.min(0.99, Math.max(0.01, r.side === 0 ? a : 1 - a)); };
    const partido = (antes) => { const b = pend(antes.filter((r) => r.market === 'ml'), (r) => r.league); return (r) => { if (r.market === 'ml') return sig(b(r) * logit(r.p)); const p = ml.get(r.g), q = sig(b(r) * logit(p)); return sig(logit(r.p) + logit(pDe(dist(q, r.league), r)) - logit(pDe(dist(p, r.league), r))); }; };
    const suelto = (antes) => { const b = pend(antes, (r) => `${r.league}|${r.market}`); return (r) => sig(b(r) * logit(r.p)); };
    const a = adelante(X, partido), b = adelante(X, suelto);
    return ['todos', ...MK].flatMap((k) => { const f = (z) => z.filter((r) => k === 'todos' || r.m === k); return [{ idea: 18, que: 'corregir el partido y volver a derivar', mercado: `tenis sin ancla, ${k}`, filas: f(a) }, { idea: 18, que: 'corregir cada mercado por su lado', mercado: `tenis sin ancla, ${k}`, filas: f(b) }]; });
  },

  // 29: 1X2, empate no válido y doble oportunidad de Betano hablan de las mismas tres probabilidades. ¿Juntas se acercan más al cierre que
  // el 1X2 solo? Lectura de 3 h antes o más contra la última.
  conjunto({ filas, series }) {
    const out = [], vistos = new Set();
    for (const r of filas) {
      if (r.sport !== 'soccer' || vistos.has(r.g)) continue; vistos.add(r.g);
      const h = lecturasDe(series, r), a = h?.serie.filter((x) => x.at <= r.t - 3 * H).at(-1)?.game, c = h?.serie.at(-1).game;
      if (!(a?.ml?.length === 3 && a.dnb?.length === 2 && a.dc?.length === 3 && c?.ml?.length === 3) || a === c) continue;
      const m = fairPower(a.ml), d = fairPower(a.dnb)[0], q = a.dc.map((o) => 1 / o), k = 2 / suma(q), dc = q.map((x) => Math.min(0.99, x * k)), F = fairPower(c.ml); // dc: [local o empate, local o visita, empate o visita]
      const p = (z) => { const e = [Math.exp(z[0]), 1, Math.exp(z[1])], s = suma(e); return e.map((x) => x / s); }, dif = (x, y) => (logit(x) - logit(y)) ** 2;
      const x = p(baja((z) => { const [L, E, V] = p(z); return dif(L, m[0]) + dif(E, m[1]) + dif(V, m[2]) + dif(L / (L + V), d) + dif(L + E, dc[0]) + dif(L + V, dc[1]) + dif(E + V, dc[2]); }, [Math.log(m[0] / m[1]), Math.log(m[2] / m[1])], 0.2));
      const err = (y) => suma(y.map((v, i) => Math.abs(v - F[i]))) / 3;
      out.push({ g: r.g, t: r.t, d: err(x) - err(m), m: err(m) });
    }
    console.log(`   29: ${out.length} partidos con los tres mercados y otra lectura al cierre${out.length ? `; error contra el cierre ${(100 * suma(out, (z) => z.m) / out.length).toFixed(2)} puntos solo con el 1X2, juntando cambia ${(100 * suma(out, (z) => z.d) / out.length).toFixed(3)}` : ''}. Hacen falta 150.`);
    return [{ idea: 29, que: '1X2, empate no válido y doble oportunidad a la vez', mercado: 'fútbol', medida: 'puntos contra el cierre', filas: out }];
  },

  // ── fin de las pruebas ──
};

if (process.argv[1]?.endsWith('mercado-lab.mjs')) {
  const [reg, bet, ...cuales] = process.argv.slice(2);
  if (!bet) throw new Error('Uso: node scripts/mercado-lab.mjs registro.json betano.json [prueba…]');
  const datos = await carga(reg, bet), hechas = [];
  for (const k of cuales.length ? cuales : Object.keys(PRUEBAS)) {
    for (const { filas, corte, ...v } of await PRUEBAS[k](datos)) {
      if (filas.length < 40) { console.log(`${k}: ${v.que} · ${v.mercado}: solo ${filas.length} filas, no se mide`); continue; }
      const ts = filas.map((f) => f.t).sort((a, b) => a - b), r = { ...v, medida: v.medida ?? 'log-loss', ...dosVentanas(filas, corte ?? ts[ts.length >> 1]) };
      hechas.push(r);
      const n = ({ d, se, n, grupos }) => `${d >= 0 ? '+' : ''}${d.toFixed(4)} ± ${se.toFixed(4)} (n ${n}, partidos ${grupos})`;
      console.log(`${String(v.idea).padStart(2)} ${v.que} · ${v.mercado}\n     ajuste ${n(r.ajuste)}\n     prueba ${n(r.prueba)}  z ${r.prueba.z}`);
    }
  }
  await anota('mercado', hechas);
}

// Lo que el modelo aprende de sus picks cerrados (registro en lib/picklog.mjs). Señales por partido y un ajuste
// logístico por deporte sobre la p del modelo: logit p' = a_mercado + b_mercado·logit p + c_liga + w·señales.
// Sin ajuste en uso (o sin base), p' = p: nada de esto puede tumbar Mejores apuestas.

// Partidos desde los que la muestra ya no es "poca": del equipo con menos desde su último parón de temporada (gpNow de
// lib/ratings.mjs), o de la historia Elo del tenista con menos.
export const FEW_N = { soccer: 10, basketball: 10, tennis: 20 };
export const fewOf = (sport, n) => Math.round(Math.max(0, 1 - (n ?? 0) / FEW_N[sport]) * 1e4) / 1e4;

import { MAX_P } from '../public/betmath.js';
import { dbFromEnv } from './db.mjs';

const DAY = 86_400_000;
// days: ventana de filas; testDays: las más recientes, aparte para validar; minRows: filas para que un mercado o una liga
// tengan término propio; minTrain/minTest: mínimos para ajustar; lambda: L2 hacia "no cambiar nada".
// minBin: picks cerrados para que un tramo del registro reemplace al del backtest en el acierto histórico (binsOf).
export const LEARN = { days: 120, testDays: 14, minRows: 30, minTrain: 100, minTest: 40, lambda: 5, iters: 25, minBin: 100, minGain: 0.002, isoPrior: 10 };
// Versión del modelo base de cada deporte (sin entrada, 1). Lo aprendido corrige a un modelo concreto: cuando el modelo
// base cambia de fondo, el ajuste viejo lo corregiría dos veces. Cada pick guarda la suya en x.v (getPicks), el
// aprendizaje solo mira filas de la versión vigente y un ajuste de otra versión no se aplica. Tenis 2 (2026-12): forma
// del día en los sets y pendiente de la ATP (lib/tennis.mjs, DAY_FORM); el ajuste de la versión 1 le subía el Menos de
// games de 52 % a 66 %, que es justo lo que la versión 2 ya dice sola.
// Subidas a mano, una por cada cambio de las p base (test/picklog.test.mjs lo vigila con la huella de las constantes).
// Básquet 2 y tenis 3 (2026-12-19): los cambios del 2026-12-07 (cfe7168 vida media 365, k 0.83 y σ_T 19.1 del básquet;
// 6879f30 el Elo ATP ve el Challenger) salieron sin subirla. El relleno sombra (lib/picklog.mjs) rehace la historia.
export const MODEL_V = { basketball: 2, tennis: 3 };
export const versionOf = (sport) => MODEL_V[sport] ?? 1;
export const sameVersion = (sport, v) => (v ?? 1) === versionOf(sport);
export const MAX_SHIFT = 1; // en logit: de 70 % no sube de 86 % ni baja de 46 %
export const STATUS = ['en_uso', 'sin_mejora', 'pocos_datos'];
const SIGNALS = ['few', 'abs'];

const logit = (p) => Math.log(p / (1 - p));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const r4 = (x) => Math.round(x * 1e4) / 1e4;

// Lado del pick para el término s del mercado: +1 en Local/A/Más/Sí, −1 en el otro y 0 en el del medio de los de tres
// (1X2: empate; doble oportunidad: local o visitante). Sin él, a y b no ven sesgos de un lado: en el tenis el Menos de games
// prometía 53 % y salía 64 %, y el Más prometía 50 % y salía 37 %.
const THREE_WAY = new Set(['1x2', 'dc']);
export const sideSign = (market, side) => (side === 0 ? 1 : THREE_WAY.has(market) && side === 1 ? 0 : side == null ? 0 : -1);

// Retador isotónico: una escalera creciente p_raw → acierto por mercado y lado (la clave del lado como sideSign), sin
// forma fija. Cada escalón [hasta, p]: vale para p_raw ≤ hasta; pasado el último, el último.
const isoKey = (market, side) => `${market}|${sideSign(market, side)}`;
export function isoLookup(steps, p) {
  if (!steps?.length) return p;
  return (steps.find(([hi]) => p <= hi) ?? steps.at(-1))[1];
}
// Pool adjacent violators sobre [x, y] ordenados por x. Cada bloque se encoge hacia su p_raw media con isoPrior picks
// ficticios: un escalón de 3 picks no salta a 0 % o 100 %. Se junta por el valor ya encogido: por la media cruda, un
// escalón chico encogido podía quedar por debajo del anterior.
export function isoFit(points, k = LEARN.isoPrior) {
  const blocks = [], v = (b) => (b.sy + k * (b.sx / b.n)) / (b.n + k);
  for (const [x, y] of [...points].sort((a, b) => a[0] - b[0])) {
    blocks.push({ hi: x, n: 1, sy: y, sx: x });
    while (blocks.length > 1 && v(blocks.at(-2)) >= v(blocks.at(-1))) {
      const b = blocks.pop(), a = blocks.at(-1);
      Object.assign(a, { hi: b.hi, n: a.n + b.n, sy: a.sy + b.sy, sx: a.sx + b.sx });
    }
  }
  return blocks.map((b) => [r4(b.hi), r4(v(b))]);
}
function isoTables(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = isoKey(r.market, r.side);
    (by.get(k) ?? by.set(k, []).get(k)).push([r.pRaw, r.won ? 1 : 0]);
  }
  return Object.fromEntries([...by].filter(([, pts]) => pts.length >= LEARN.minRows).map(([k, pts]) => [k, isoFit(pts)]));
}

// p ajustada de un pick con los parámetros de su deporte, con el tope de ±MAX_SHIFT y MAX_P.
function adjust(s, { league, market, side, p, x = {} }) {
  const L = logit(Math.min(1 - 1e-6, Math.max(1e-6, p)));
  if (s.method === 'iso') {
    const q = Math.min(1 - 1e-6, Math.max(1e-6, isoLookup(s.iso?.[isoKey(market, side)], p)));
    return Math.min(MAX_P, sigmoid(L + Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, logit(q) - L))));
  }
  const m = s.markets?.[market];
  const eta = (m ? m.a + m.b * L + (m.s ?? 0) * sideSign(market, side) : L) + (s.leagues?.[league] ?? 0) + SIGNALS.reduce((t, k) => t + (s.w?.[k] ?? 0) * (x[k] ?? 0), 0);
  return Math.min(MAX_P, sigmoid(L + Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, eta - L))));
}

// ¿Hay ajuste aprendido para este deporte, y es de la versión vigente del modelo base?
export const inUse = (model, sport) => {
  const s = model?.sports?.[sport];
  return s?.status === 'en_uso' && sameVersion(sport, s.v);
};

export function applyModel(model, { sport, ...pick }) {
  return inUse(model, sport) ? Math.min(MAX_P, r4(adjust(model.sports[sport], pick))) : pick.p;
}

// Acierto real del registro por mercado y tramo de 10 en 10 de la p mostrada: { mercado: [{ from, n, said, hit }] }, la
// forma de _bins en docs/accuracy.json. rows: [{ market, p, won }] de un deporte (picks cerrados, sin anuladas).
export function binsOf(rows) {
  const by = {};
  for (const r of rows) {
    if (!(r.p > 0 && r.p < 1)) continue;
    const b = ((by[r.market] ??= {})[Math.min(9, Math.floor(r.p * 10))] ??= { n: 0, said: 0, hit: 0 });
    b.n++, (b.said += r.p), (b.hit += r.won ? 1 : 0);
  }
  return Object.fromEntries(Object.entries(by).map(([k, bs]) => [k, Object.entries(bs).map(([i, b]) => ({ from: Number(i) * 10, n: b.n, said: r4(b.said / b.n), hit: r4(b.hit / b.n) }))]));
}
const validBins = (bins) => (bins && typeof bins === 'object' && Object.values(bins).every((ms) => ms && typeof ms === 'object' && Object.values(ms).every((bs) => Array.isArray(bs)
  && bs.every((b) => Number.isFinite(b?.from) && Number.isFinite(b.n) && Number.isFinite(b.hit)))) ? bins : undefined);

// Lo que viene de la base se valida antes de usarlo: un modelo roto sería peor que ninguno.
export function parseModel(raw) {
  if (!raw || typeof raw !== 'object' || !raw.sports || typeof raw.sports !== 'object') return null;
  for (const s of Object.values(raw.sports)) {
    if (!STATUS.includes(s?.status)) return null;
    if (s.status !== 'en_uso') continue;
    if (s.method === 'iso') {
      const steps = Object.values(s.iso ?? {});
      if (!steps.length || !steps.every((t) => Array.isArray(t) && t.length && t.every((st) => Array.isArray(st) && st.length === 2 && st.every(Number.isFinite) && st[1] > 0 && st[1] < 1))) return null;
      continue;
    }
    if (s.method !== undefined && s.method !== 'logit') return null;
    const ok = Object.values(s.markets ?? {}).every((m) => Number.isFinite(m?.a) && Number.isFinite(m?.b) && (m.s === undefined || Number.isFinite(m.s)))
      && Object.values(s.leagues ?? {}).every(Number.isFinite) && SIGNALS.every((k) => Number.isFinite(s.w?.[k] ?? 0));
    if (!ok) return null;
  }
  // Los tramos del registro son un adorno del modelo: rotos se descartan ellos, no el ajuste.
  const { bins, ...rest } = raw;
  const ok = validBins(bins);
  return ok ? { ...rest, bins: ok } : rest;
}

// Ax = b por eliminación gaussiana con pivoteo parcial (A chica y simétrica definida positiva por el λ).
function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) x[r] = (M[r][n] - M[r].slice(r + 1, n).reduce((s, v, k) => s + v * x[r + 1 + k], 0)) / M[r][r];
  return x;
}

// Regresión logística con L2 hacia (a 0, b 1, s 0, c 0, w 0), por Newton. Mercados y ligas con pocas filas quedan fijos.
function fit(rows) {
  const count = (k) => rows.reduce((m, r) => m.set(r[k], (m.get(r[k]) ?? 0) + 1), new Map());
  const markets = [...count('market')].filter(([, n]) => n >= LEARN.minRows).map(([k]) => k);
  const leagues = [...count('league')].filter(([, n]) => n >= LEARN.minRows).map(([k]) => k);
  const at = new Map([...markets.map((m, i) => [`m:${m}`, 3 * i]), ...leagues.map((l, i) => [`l:${l}`, 3 * markets.length + i])]);
  const W = 3 * markets.length + leagues.length, dim = W + SIGNALS.length;
  const theta0 = Array.from({ length: dim }, (_, i) => (i < 3 * markets.length && i % 3 === 1 ? 1 : 0));
  // Cada fila: offset (logit p si su mercado no tiene término propio) y los índices/valores de sus columnas.
  const data = rows.map((r) => {
    const L = logit(Math.min(1 - 1e-6, Math.max(1e-6, r.pRaw)));
    const z = [], mi = at.get(`m:${r.market}`), li = at.get(`l:${r.league}`);
    if (mi !== undefined) z.push([mi, 1], [mi + 1, L], [mi + 2, sideSign(r.market, r.side)]);
    if (li !== undefined) z.push([li, 1]);
    SIGNALS.forEach((k, i) => z.push([W + i, r.x?.[k] ?? 0]));
    return { off: mi === undefined ? L : 0, z, y: r.won ? 1 : 0 };
  });
  let theta = [...theta0];
  for (let it = 0; it < LEARN.iters; it++) {
    const g = theta.map((t, i) => -LEARN.lambda * (t - theta0[i]));
    const H = Array.from({ length: dim }, (_, i) => Array.from({ length: dim }, (_, j) => (i === j ? LEARN.lambda : 0)));
    for (const d of data) {
      const p = sigmoid(d.off + d.z.reduce((s, [i, v]) => s + theta[i] * v, 0));
      for (const [i, v] of d.z) {
        g[i] += (d.y - p) * v;
        for (const [j, u] of d.z) H[i][j] += p * (1 - p) * v * u;
      }
    }
    const step = solve(H, g);
    theta = theta.map((t, i) => t + step[i]);
    if (Math.max(...step.map(Math.abs)) < 1e-8) break;
  }
  const n = count('market');
  return {
    markets: Object.fromEntries(markets.map((m, i) => [m, { a: r4(theta[3 * i]), b: r4(theta[3 * i + 1]), s: r4(theta[3 * i + 2]), n: n.get(m) }])),
    leagues: Object.fromEntries(leagues.map((l, i) => [l, r4(theta[3 * markets.length + i])])),
    w: Object.fromEntries(SIGNALS.map((k, i) => [k, r4(theta[W + i])])),
  };
}

const logLoss = (rows, s) => rows.reduce((t, r) => {
  const p = s ? adjust(s, { ...r, p: r.pRaw }) : r.pRaw;
  return t - Math.log(Math.max(1e-12, r.won ? p : 1 - p));
}, 0) / rows.length;

// rows = [{ league, market, side, pRaw, x, won, gameStart }] de un deporte. Aprende sin los últimos testDays y solo se usa si
// en esos días acierta mejor que el modelo solo; entonces se vuelve a ajustar con todas las filas. Campeón: el ajuste
// logístico. Retador: la escalera isotónica, que solo lo reemplaza si en la prueba le gana por LEARN.minGain de log-loss
// (menos que eso es ruido). Como se revalida a diario con los últimos 14 días, uno que empeora sale solo al día siguiente.
// Venn-Abers no entra: necesita el conjunto de calibración entero al cotizar cada pick, y la escalera ya cubre lo mismo.
export function fitSport(rows, { now = Date.now() } = {}) {
  const cut = now - LEARN.testDays * DAY;
  const train = rows.filter((r) => Date.parse(r.gameStart) < cut), test = rows.filter((r) => Date.parse(r.gameStart) >= cut);
  const base = { n: rows.length, nTest: test.length };
  if (train.length < LEARN.minTrain || test.length < LEARN.minTest) return { status: 'pocos_datos', ...base };
  const llBase = logLoss(test, null), llModel = logLoss(test, fit(train)), llIso = logLoss(test, { method: 'iso', iso: isoTables(train) });
  const iso = llIso < Math.min(llModel, llBase) - LEARN.minGain;
  const scores = { llBase: r4(llBase), llModel: r4(iso ? llIso : llModel), llLogit: r4(llModel), llIso: r4(llIso) };
  if (iso) return { status: 'en_uso', ...base, ...scores, method: 'iso', iso: isoTables(rows) };
  return llModel < llBase ? { status: 'en_uso', ...base, ...scores, method: 'logit', ...fit(rows) } : { status: 'sin_mejora', ...base, ...scores };
}

// binsBySport (opcional): { deporte: binsOf(...) }, el acierto real del registro que acompaña al modelo.
export const learnModel = (rowsBySport, { now = Date.now(), bins = null } = {}) => ({
  version: 1,
  at: new Date(now).toISOString(),
  sports: Object.fromEntries(Object.entries(rowsBySport).map(([sport, rows]) => [sport, { ...fitSport(rows, { now }), v: versionOf(sport) }])),
  ...(bins && { bins }),
});

// El último modelo guardado, 10 min en memoria. Sin base, con error, lento (3 s) o roto: el último bueno, o null.
let memo = { at: -Infinity, model: null, loading: null };
// La base falló y no hay un modelo bueno anterior: los picks salen sin lo aprendido y no conviene guardarlos 30 min.
export const modelDegraded = () => Boolean(memo.failed && !memo.model);
export async function currentModel({ db = dbFromEnv(), now = Date.now() } = {}) {
  if (!db) return null;
  // Quien llega mientras otro carga espera esa misma carga: antes recibía null y la CDN guardaba 30 min picks sin lo aprendido.
  if (now - memo.at < 10 * 60_000) return memo.loading ?? memo.model;
  memo.at = now; // un fallo tampoco se reintenta en cada visita
  memo.loading = (async () => {
    let t;
    try {
      const raw = await Promise.race([db.latestModel(), new Promise((_, no) => { t = setTimeout(no, 3000, new Error('lento')); t.unref?.(); })]);
      memo.model = parseModel(raw) ?? memo.model;
      memo.failed = false;
    } catch (err) {
      memo.failed = true;
      console.error('currentModel:', err.message);
    } finally {
      clearTimeout(t);
      memo.loading = null;
    }
    return memo.model;
  })();
  return memo.loading;
}

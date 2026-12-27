// Lo que el modelo aprende de sus picks cerrados (registro en lib/picklog.mjs). Señales por partido y un ajuste
// logístico por deporte sobre la p del modelo: logit p' = a_mercado + b_mercado·logit p + c_liga + w·señales.
// Sin ajuste en uso (o sin base), p' = p: nada de esto puede tumbar Mejores apuestas.

// Partidos desde los que la muestra ya no es "poca": del equipo con menos desde su último parón de temporada (gpNow de
// lib/ratings.mjs), o de la historia Elo del tenista con menos.
export const FEW_N = { soccer: 10, basketball: 10, tennis: 20 };
export const fewOf = (sport, n) => Math.round(Math.max(0, 1 - (n ?? 0) / FEW_N[sport]) * 1e4) / 1e4;

import { MAX_P } from '../public/betmath.js';
import { dbFromEnv } from './db.mjs';
import { azar } from './pruebas.mjs';

const DAY = 86_400_000;
// days: ventana de filas; testDays: los más recientes, en folds tramos, para validar (rollingCheck; boot remuestras y
// alpha el cuantil del límite inferior); minRows: filas para que un mercado o una liga
// tengan término propio; minTrain/minTest: mínimos para ajustar; lambda: L2 hacia "no cambiar nada".
// minBin: picks cerrados para que un tramo del registro reemplace al del backtest en el acierto histórico (binsOf).
export const LEARN = { days: 120, testDays: 28, minRows: 30, minTrain: 100, minTest: 40, lambda: 5, iters: 25, minBin: 100, minGain: 0.002, isoPrior: 10, folds: 4, boot: 400, alpha: 0.05 };
// Versión del modelo base de cada deporte (sin entrada, 1). Lo aprendido corrige a un modelo concreto: cuando el modelo
// base cambia de fondo, el ajuste viejo lo corregiría dos veces. Cada pick guarda la suya en x.v (getPicks), el
// aprendizaje solo mira filas de la versión vigente y un ajuste de otra versión no se aplica. Tenis 2 (2026-12): forma
// del día en los sets y pendiente de la ATP (lib/tennis.mjs, DAY_FORM); el ajuste de la versión 1 le subía el Menos de
// games de 52 % a 66 %, que es justo lo que la versión 2 ya dice sola.
// Subidas a mano, una por cada cambio de las p base (test/picklog.test.mjs lo vigila con la huella de las constantes).
// Básquet 2 y tenis 3 (2026-12-19): los cambios del 2026-12-07 (cfe7168 vida media 365, k 0.83 y σ_T 19.1 del básquet;
// 6879f30 el Elo ATP ve el Challenger) salieron sin subirla. El relleno sombra (lib/picklog.mjs) rehace la historia.
// Básquet 3 (2026-12-27): el total de la NBA con su propia vida media (HALF_LIFE_T) y el σ_T de la WNBA.
// Fútbol 2 (2026-12-27): sin línea, la suma de goles va a medio camino de la media de la liga (TOTAL_SHRINK) y cada equipo
// arranca desde su nivel de hace dos temporadas (lib/soccer-prior.mjs).
// Tenis 4 (2026-12-27): el Elo de la ATP y la WTA mira los sets, la edad y quién viene jugando, y las superficies de 2018 a 2024
// quedaron corregidas (ELO en lib/tennis.mjs).
export const MODEL_V = { soccer: 2, basketball: 3, tennis: 4 };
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

// Retador isotónico: una curva creciente p_raw → acierto por mercado, sin forma fija. Nudos [p_raw, acierto]: cada tramo
// plano de la escalera deja sus dos extremos y entre tramos se interpola en línea recta (antes saltaba, y toda p bajo el
// primer escalón recibía el valor del primero: una tabla [[0.55, 0.60], …] convertía 0.45 en 0.60). Fuera del rango que
// se vio al entrenar, en línea recta hasta (0, 0) y (1, 1): devolver p tal cual saltaba en el borde (80.0 % → 70 %, 80.1 % → 80 %).
// Con s.sym (lo que guarda hoy fitSport) un mercado de dos lados tiene una sola tabla, la del lado 0: el otro lado se
// mira al revés (1 − tabla(1 − p)) y los dos suman 1. Los de tres lados llevan una por signo, como antes.
const isoKey = (market, side) => `${market}|${sideSign(market, side)}`;
const mirrored = (market, side) => !THREE_WAY.has(market) && sideSign(market, side) < 0;
export function isoLookup(steps, p) {
  if (!steps?.length || !(p >= 0 && p <= 1)) return p;
  const [a0, b0] = steps[0], [an, bn] = steps.at(-1);
  if (p < a0) return (b0 * p) / a0;
  if (p > an) return bn + ((1 - bn) * (p - an)) / (1 - an);
  const i = steps.findIndex(([x]) => p <= x), [x1, y1] = steps[i], [x0, y0] = steps[i - 1] ?? steps[i];
  return x1 > x0 ? y0 + ((y1 - y0) * (p - x0)) / (x1 - x0) : y1;
}
// Pool adjacent violators sobre [x, y]. Los puntos con la misma x (p a 4 decimales: lo habitual) entran juntos, como uno
// solo con su peso: ordenando solo por x, el resultado dependía del orden en que llegaban los empates. Cada bloque se
// encoge hacia su p_raw media con isoPrior picks ficticios: un escalón de 3 picks no salta a 0 % o 100 %. Se junta por el
// valor ya encogido: por la media cruda, un escalón chico encogido podía quedar por debajo del anterior.
export function isoFit(points, k = LEARN.isoPrior) {
  const ties = new Map();
  for (const [x, y] of points) {
    const t = ties.get(x) ?? ties.set(x, { lo: x, hi: x, n: 0, sy: 0, sx: 0 }).get(x);
    t.n++, (t.sy += y), (t.sx += x);
  }
  const blocks = [], v = (b) => (b.sy + k * (b.sx / b.n)) / (b.n + k);
  for (const t of [...ties.values()].sort((a, b) => a.lo - b.lo)) {
    blocks.push(t);
    while (blocks.length > 1 && v(blocks.at(-2)) >= v(blocks.at(-1))) {
      const b = blocks.pop(), a = blocks.at(-1);
      Object.assign(a, { hi: b.hi, n: a.n + b.n, sy: a.sy + b.sy, sx: a.sx + b.sx });
    }
  }
  return blocks.flatMap((b) => (r4(b.hi) > r4(b.lo) ? [[r4(b.lo), r4(v(b))], [r4(b.hi), r4(v(b))]] : [[r4(b.lo), r4(v(b))]]));
}
function isoTables(rows) {
  const by = new Map();
  for (const r of rows) {
    const flip = mirrored(r.market, r.side), k = flip ? `${r.market}|1` : isoKey(r.market, r.side), y = r.won ? 1 : 0;
    (by.get(k) ?? by.set(k, []).get(k)).push(flip ? [1 - r.pRaw, 1 - y] : [r.pRaw, y]);
  }
  return Object.fromEntries([...by].filter(([, pts]) => pts.length >= LEARN.minRows).map(([k, pts]) => [k, isoFit(pts)]));
}

// p ajustada de un pick con los parámetros de su deporte, con el tope de ±MAX_SHIFT y MAX_P.
// s.sym: ajuste simétrico (el que guarda hoy fitSport). Todo término cambia de signo con el lado: s por el signo del lado y
// b, la liga y las señales como pendiente sobre logit p. Así logit p'(lado 0) = −logit p'(lado 1) y los dos lados de un
// mercado suman 1. Sin sym (modelos guardados antes): a, la liga y las señales se sumaban igual a los dos lados, y con
// a = 0.3 un 52/48 quedaba en 59/56.
function adjust(s, { league, market, side, p, x = {} }) {
  const L = logit(Math.min(1 - 1e-6, Math.max(1e-6, p)));
  const capped = (eta) => Math.min(MAX_P, sigmoid(L + Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, eta - L))));
  if (s.method === 'iso') {
    const flip = Boolean(s.sym) && mirrored(market, side), t = s.iso?.[flip ? `${market}|1` : isoKey(market, side)];
    const q = flip ? 1 - isoLookup(t, 1 - p) : isoLookup(t, p);
    return capped(logit(Math.min(1 - 1e-6, Math.max(1e-6, q))));
  }
  const m = s.markets?.[market], sig = SIGNALS.reduce((t, k) => t + (s.w?.[k] ?? 0) * (x[k] ?? 0), 0);
  if (s.sym) return capped(((m?.b ?? 1) + (s.leagues?.[league] ?? 0) + sig) * L + (m?.s ?? 0) * sideSign(market, side));
  return capped((m ? m.a + m.b * L + (m.s ?? 0) * sideSign(market, side) : L) + (s.leagues?.[league] ?? 0) + sig);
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
  // Los tramos del registro y el ajuste de los picks con línea son aparte: rotos se descartan ellos, no el ajuste.
  const { bins, lines, ...rest } = raw;
  const okBins = validBins(bins), okLines = validLines(lines);
  return { ...rest, ...(okBins && { bins: okBins }), ...(okLines && { lines: okLines }) };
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

// Newton para una logística con L2 hacia theta0. data: [{ off, z: [[columna, valor]], y }].
function newton(data, theta0) {
  const dim = theta0.length;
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
  return theta;
}
const clampL = (p) => logit(Math.min(1 - 1e-6, Math.max(1e-6, p)));

// Regresión logística simétrica con L2 hacia (s 0, b 1, c 0, w 0). Una fila por mercado y partido (el lado que se
// publicó), y todas sus columnas cambian de signo con el lado: el signo del lado (s) y logit p (b del mercado, c de la
// liga y w de las señales, que son pendientes). La misma fila vista desde el otro lado (−L, signo contrario, resultado
// contrario) pesa igual, así que lo aprendido vale para los dos lados y suman 1. Antes había un a por mercado y la liga y
// las señales se sumaban: se aprendían del lado elegido y se aplicaban a los dos. Mercados y ligas con pocas filas quedan fijos.
function fit(rows) {
  const count = (k) => rows.reduce((m, r) => m.set(r[k], (m.get(r[k]) ?? 0) + 1), new Map());
  const markets = [...count('market')].filter(([, n]) => n >= LEARN.minRows).map(([k]) => k);
  const leagues = [...count('league')].filter(([, n]) => n >= LEARN.minRows).map(([k]) => k);
  const at = new Map([...markets.map((m, i) => [`m:${m}`, 2 * i]), ...leagues.map((l, i) => [`l:${l}`, 2 * markets.length + i])]);
  const W = 2 * markets.length + leagues.length;
  const theta0 = Array.from({ length: W + SIGNALS.length }, (_, i) => (i < 2 * markets.length && i % 2 === 1 ? 1 : 0));
  // Cada fila: offset (logit p si su mercado no tiene término propio) y los índices/valores de sus columnas.
  const theta = newton(rows.map((r) => {
    const L = clampL(r.pRaw);
    const z = [], mi = at.get(`m:${r.market}`), li = at.get(`l:${r.league}`);
    if (mi !== undefined) z.push([mi, sideSign(r.market, r.side)], [mi + 1, L]);
    if (li !== undefined) z.push([li, L]);
    SIGNALS.forEach((k, i) => z.push([W + i, (r.x?.[k] ?? 0) * L]));
    return { off: mi === undefined ? L : 0, z, y: r.won ? 1 : 0 };
  }), theta0);
  const n = count('market');
  return {
    sym: 1,
    markets: Object.fromEntries(markets.map((m, i) => [m, { a: 0, b: r4(theta[2 * i + 1]), s: r4(theta[2 * i]), n: n.get(m) }])),
    leagues: Object.fromEntries(leagues.map((l, i) => [l, r4(theta[2 * markets.length + i])])),
    w: Object.fromEntries(SIGNALS.map((k, i) => [k, r4(theta[W + i])])),
  };
}

const lossOf = (p, y) => -(y * Math.log(Math.max(1e-12, p)) + (1 - y) * Math.log(Math.max(1e-12, 1 - p))); // y: 1, 0 o la p del cierre
const gameKey = (r) => r.gameId ?? `${r.league}|${r.gameStart}`;

// Validación con orígenes móviles. Los últimos LEARN.testDays se parten en LEARN.folds tramos seguidos; en cada uno el
// candidato se ajusta solo con lo anterior al tramo y se mide en él. La ganancia (log-loss del modelo solo menos el del
// candidato, por fila) se junta por partido, porque un partido trae hasta 4 mercados que salen juntos y contarlos como
// filas sueltas hacía parecer firme lo que no lo era, y se remuestrea por partido (bootstrap). lo = el cuantil
// LEARN.alpha de esa ganancia: si no pasa de 0, la mejora cabe en el ruido.
// candidates: { nombre: (train) => (fila) => p }. base: (fila) => p del modelo solo.
// juez 'cierre': en vez del marcador, la p justa de Betano al empezar (r.pCierre, x.pc del registro), y solo cuentan las filas que la
// tienen. Trae mucha menos suerte adentro: en 1.225 partidos de la NBA y 1.319 pronósticos de fútbol el mismo cambio se mide con un
// error de 5 a 15 veces menor (scripts/lineas-lab.mjs, juez).
// → null sin datos, o { nTest, games, folds, llBase, by: { nombre: { ll, gain, lo } }, loDiff(a, b) }.
export function rollingCheck(rows, candidates, { now = Date.now(), base = (r) => r.pRaw, juez = 'marcador' } = {}) {
  const y = juez === 'cierre' ? (r) => r.pCierre : (r) => (r.won ? 1 : 0);
  const names = Object.keys(candidates), span = (LEARN.testDays / LEARN.folds) * DAY;
  const games = new Map();
  let nTest = 0, used = 0, llBase = 0;
  const timed = rows.map((r) => [Date.parse(r.gameStart), r]);
  for (let k = LEARN.folds; k >= 1; k--) {
    const from = now - k * span, to = k === 1 ? Infinity : from + span;
    const train = timed.filter(([t]) => t < from).map(([, r]) => r), test = timed.filter(([t, r]) => t >= from && t < to && y(r) >= 0).map(([, r]) => r);
    if (train.length < LEARN.minTrain || !test.length) continue;
    const preds = names.map((c) => candidates[c](train));
    used++;
    for (const r of test) {
      const g = games.get(gameKey(r)) ?? games.set(gameKey(r), { n: 0, d: names.map(() => 0) }).get(gameKey(r));
      const lb = lossOf(base(r), y(r));
      g.n++, nTest++, (llBase += lb);
      preds.forEach((f, i) => { g.d[i] += lb - lossOf(f(r), y(r)); });
    }
  }
  if (nTest < LEARN.minTest) return null;
  const G = [...games.values()], rnd = azar(20261219); // semilla fija: el mismo registro da siempre el mismo veredicto
  // Las mismas remuestras para todos los candidatos: sus diferencias se comparan partido a partido.
  const draws = Array.from({ length: LEARN.boot }, () => {
    const n = { n: 0, d: names.map(() => 0) };
    for (let i = 0; i < G.length; i++) {
      const g = G[Math.floor(rnd() * G.length)];
      n.n += g.n, g.d.forEach((v, j) => { n.d[j] += v; });
    }
    return n;
  });
  const lower = (f) => draws.map((d) => f(d.d) / d.n).sort((a, b) => a - b)[Math.floor(LEARN.alpha * LEARN.boot)];
  const total = names.map((_, i) => G.reduce((t, g) => t + g.d[i], 0));
  return {
    nTest, games: G.length, folds: used, llBase: llBase / nTest,
    by: Object.fromEntries(names.map((c, i) => [c, { ll: (llBase - total[i]) / nTest, gain: total[i] / nTest, lo: lower((d) => d[i]) }])),
    loDiff: (a, b) => lower((d) => d[names.indexOf(a)] - d[names.indexOf(b)]),
  };
}

// rows = [{ league, market, side, pRaw, x, won, gameStart, gameId }] de un deporte. Campeón: el ajuste logístico. Retador:
// la curva isotónica. Los dos pasan por rollingCheck (varios orígenes, por partido) y un ajuste solo queda en uso si el
// límite inferior de su ganancia es > 0: antes los mismos 14 días elegían el método y daban la cifra, y bastaba cualquier
// llModel < llBase (con un modelo base bien calibrado se activaba casi la mitad de las veces). El isotónico reemplaza al
// logístico solo si además le gana por LEARN.minGain y esa ventaja tampoco cabe en el ruido. Lo que queda en uso se
// vuelve a ajustar con todas las filas: ese ajuste final no tiene datos posteriores con qué medirse; lo validado es el
// procedimiento, en cada origen, y se revalida a diario.
// Venn-Abers no entra: necesita el conjunto de calibración entero al cotizar cada pick, y la curva ya cubre lo mismo.
export function fitSport(rows, { now = Date.now() } = {}) {
  const base = { n: rows.length, nTest: 0 };
  const firstCut = now - LEARN.testDays * DAY;
  if (rows.filter((r) => Date.parse(r.gameStart) < firstCut + (LEARN.testDays / LEARN.folds) * DAY * (LEARN.folds - 1)).length < LEARN.minTrain) {
    return { status: 'pocos_datos', ...base, nTest: rows.filter((r) => Date.parse(r.gameStart) >= firstCut).length };
  }
  const iso = (train) => ({ sym: 1, method: 'iso', iso: isoTables(train) });
  const pred = (s) => (r) => adjust(s, { ...r, p: r.pRaw });
  const candidatos = { logit: (t) => pred(fit(t)), iso: (t) => pred(iso(t)) }, v = rollingCheck(rows, candidatos, { now });
  if (!v) return { status: 'pocos_datos', ...base, nTest: rows.filter((r) => Date.parse(r.gameStart) >= firstCut).length };
  const { logit: lg, iso: is } = v.by;
  const useIso = is.lo > 0 && is.gain > Math.max(0, lg.gain) + LEARN.minGain && v.loDiff('iso', 'logit') > 0;
  const win = useIso ? is : lg;
  const scores = { nTest: v.nTest, games: v.games, folds: v.folds, llBase: r4(v.llBase), llModel: r4(win.ll), llLogit: r4(lg.ll), llIso: r4(is.ll), gain: r4(win.gain), gainLo: r4(win.lo) };
  // Con cierres de Betano suficientes, además tiene que acercarse al cierre: lo que mejora el marcador y se aleja del cierre es suerte.
  const c = win.lo > 0 ? rollingCheck(rows, { x: candidatos[useIso ? 'iso' : 'logit'] }, { now, juez: 'cierre' }) : null;
  if (c) Object.assign(scores, { cierreN: c.nTest, cierreGain: r4(c.by.x.gain), cierreLo: r4(c.by.x.lo) });
  if (c && !(c.by.x.gain > 0)) return { status: 'sin_mejora', ...base, ...scores };
  if (useIso) return { status: 'en_uso', ...base, ...scores, ...iso(rows) };
  return lg.lo > 0 ? { status: 'en_uso', ...base, ...scores, method: 'logit', ...fit(rows) } : { status: 'sin_mejora', ...base, ...scores };
}

// ---------- la prueba que se puede mirar todas las noches ----------
// rollingCheck decide a diario con un 95 % pensado para mirar una sola vez: con meses de noches, alguna acierta por suerte. Esto
// acumula: una ficha apostada a que el ajuste describe los partidos mejor que la p de hoy. Cada partido la multiplica por lo que el
// ajuste le daba a lo que pasó entre lo que le daba la p (promedio de sus mercados, que salen juntos), jugando media ficha. Si la p de
// hoy está bien, la ficha llega algún día a 20 en menos de 1 de cada 20 casos, se mire cuando se mire (desigualdad de Ville).
// El ajuste que se juzga salió solo de partidos anteriores a los que se le muestran.
// Simulado con 90 noches: con la p bien puesta no se prendió en ninguna de 40 historias (rollingCheck, mirado cada tres noches, en 2 de
// 15); con un corrimiento de verdad (gana 0.01 de log-loss) y 8 partidos al día, en 20 de 20, hacia el día 40; con 4 al día, en 22 de 40.
// Con el registro del 4 de noviembre al 27 de diciembre va en 1.1 en tenis, 1.0 en básquet y 0.2 en fútbol: hoy no hay nada que corregir.
export const VIGIA = { ficha: 0.5, prende: 20, espera: DAY };
const okVigia = (s, sport) => s && Number.isFinite(s.e) && s.e > 0 && Number.isFinite(Date.parse(s.hasta)) && sameVersion(sport, s.v) && s.cand?.markets;
/** Una noche más. antes: el estado guardado la noche anterior (o nada: arranca en 1). → { v, e, tope, juegos, desde, hasta, cand }. */
export function vigila(antes, rows, sport, { now = Date.now() } = {}) {
  const hasta = now - VIGIA.espera, t = (r) => Date.parse(r.gameStart), viejo = okVigia(antes, sport) ? antes : null; // un día para que cierren
  let e = viejo?.e ?? 1, tope = viejo?.tope ?? 1, juegos = viejo?.juegos ?? 0;
  if (viejo) {
    const desde = Date.parse(viejo.hasta), por = new Map();
    for (const r of rows) if (t(r) > desde && t(r) <= hasta) (por.get(gameKey(r)) ?? por.set(gameKey(r), []).get(gameKey(r))).push(r);
    for (const v of por.values()) {
      const lr = v.map((r) => { const q = adjust(viejo.cand, { ...r, p: r.pRaw }), y = (p) => Math.max(1e-6, r.won ? p : 1 - p); return y(q) / y(r.pRaw); });
      e *= 1 + VIGIA.ficha * (lr.reduce((s, x) => s + x, 0) / lr.length - 1);
      tope = Math.max(tope, e), juegos++;
    }
  }
  const train = rows.filter((r) => t(r) <= hasta);
  return { v: versionOf(sport), e: Number(e.toPrecision(6)), tope: Number(tope.toPrecision(6)), juegos, desde: viejo?.desde ?? new Date(hasta).toISOString(), hasta: new Date(Math.max(hasta, viejo ? Date.parse(viejo.hasta) : 0)).toISOString(), cand: fit(train) };
}

// ---------- picks cotizados con la línea de la casa (x.mkt) ----------
// Con la línea, la p publicada (p_raw) es casi la del mercado sin margen (lib/book.mjs, MODEL_WEIGHT), y lo aprendido de
// arriba no se les aplica. Este ajuste aparte mira cuánto pesa cada fuente: logit p' = s·signo + b1·logit(p_mercado) +
// b2·logit(p_modelo), con L2 hacia (s 0, b1 1, b2 0) = "dejar la p publicada". Simétrico como el otro: las tres columnas
// cambian de signo con el lado (la constante a va multiplicada por el signo del lado, es s), y los dos lados suman 1.
// APAGADO (LINE.on), pero midiéndose: desde el 2026-12-26 cada pick con línea guarda la p del modelo solo en x.pm
// (rowOf de lib/picklog.mjs) y runLearn ajusta y valida esto cada noche en pick_model.lines. Prenderlo cuando un deporte
// lleve varias semanas en «en_uso» ahí. La columna de 20261219000000_picklog_p_model.sql ya no hace falta.
export const LINE = { on: false };
function fitLine(rows) {
  const count = rows.reduce((m, r) => m.set(r.market, (m.get(r.market) ?? 0) + 1), new Map());
  const markets = [...count].filter(([, n]) => n >= LEARN.minRows).map(([k]) => k);
  const at = new Map(markets.map((m, i) => [m, 3 * i]));
  const theta = newton(rows.map((r) => {
    const L = clampL(r.pRaw), mi = at.get(r.market);
    return mi === undefined ? { off: L, z: [], y: r.won ? 1 : 0 }
      : { off: 0, z: [[mi, sideSign(r.market, r.side)], [mi + 1, L], [mi + 2, clampL(r.pModel)]], y: r.won ? 1 : 0 };
  }), markets.flatMap(() => [0, 1, 0]));
  return { markets: Object.fromEntries(markets.map((m, i) => [m, { s: r4(theta[3 * i]), b1: r4(theta[3 * i + 1]), b2: r4(theta[3 * i + 2]), n: count.get(m) }])) };
}
function adjustLine(s, { market, side, p, pModel }) {
  const m = s.markets?.[market];
  if (!m || !(pModel > 0 && pModel < 1)) return p;
  const L = clampL(p), eta = m.s * sideSign(market, side) + m.b1 * L + m.b2 * clampL(pModel);
  return Math.min(MAX_P, sigmoid(L + Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, eta - L))));
}
// rows = [{ market, side, pRaw (la publicada, con la línea), pModel (el modelo solo), won, gameStart, gameId }]; las filas
// sin pModel no entran. Misma validación que fitSport.
export function fitLineSport(rows, { now = Date.now() } = {}) {
  rows = rows.filter((r) => r.pModel > 0 && r.pModel < 1);
  const v = rollingCheck(rows, { line: (t) => { const s = fitLine(t); return (r) => adjustLine(s, { ...r, p: r.pRaw }); } }, { now });
  if (!v) return { status: 'pocos_datos', n: rows.length, nTest: 0 };
  const { ll, gain, lo } = v.by.line;
  const scores = { n: rows.length, nTest: v.nTest, games: v.games, folds: v.folds, llBase: r4(v.llBase), llModel: r4(ll), gain: r4(gain), gainLo: r4(lo) };
  return lo > 0 ? { status: 'en_uso', ...scores, ...fitLine(rows) } : { status: 'sin_mejora', ...scores };
}
export const lineInUse = (model, sport) => {
  const s = model?.lines?.[sport];
  return LINE.on && s?.status === 'en_uso' && sameVersion(sport, s.v);
};
// p de un pick con línea: la publicada, salvo con LINE.on y un ajuste de línea en uso para su deporte.
export function applyLine(model, { sport, ...pick }) {
  return lineInUse(model, sport) ? Math.min(MAX_P, r4(adjustLine(model.lines[sport], pick))) : pick.p;
}
const validLines = (lines) => (lines && typeof lines === 'object' && Object.values(lines).every((s) => STATUS.includes(s?.status)
  && Object.values(s.markets ?? {}).every((m) => ['s', 'b1', 'b2'].every((k) => Number.isFinite(m?.[k])))) ? lines : undefined);

// bins (opcional): { deporte: binsOf(...) }, el acierto real del registro que acompaña al modelo.
// lines (opcional): { deporte: filas con línea para fitLineSport }.
// vigia (opcional): { deporte: el estado de vigila guardado anoche }. Con él, un ajuste solo se prende si su ficha ya llegó alguna noche
// a VIGIA.prende; mientras tanto queda en «sin_mejora» con falta: 'ficha'.
export const learnModel = (rowsBySport, { now = Date.now(), bins = null, lines = null, vigia = null } = {}) => {
  const fichas = vigia && Object.fromEntries(Object.entries(rowsBySport).map(([sport, rows]) => [sport, vigila(vigia[sport], rows, sport, { now })]));
  const ajuste = (sport, rows) => { const s = fitSport(rows, { now }); return s.status === 'en_uso' && fichas && fichas[sport].tope < VIGIA.prende ? { ...s, status: 'sin_mejora', falta: 'ficha' } : s; };
  return ({
  version: 1,
  at: new Date(now).toISOString(),
  sports: Object.fromEntries(Object.entries(rowsBySport).map(([sport, rows]) => [sport, { ...ajuste(sport, rows), v: versionOf(sport) }])),
  ...(fichas && { vigia: fichas }),
  ...(bins && { bins }),
  ...(lines && { lines: Object.fromEntries(Object.entries(lines).map(([sport, rows]) => [sport, { ...fitLineSport(rows, { now }), v: versionOf(sport) }])) }),
  });
};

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

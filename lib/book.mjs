// La línea de la casa que trae ESPN (DraftKings: odds del scoreboard y pickcenter del summary) como insumo de las cuotas
// propias. El mercado predice mejor que el modelo solo (scripts/market-backtest.mjs → docs/accuracy.json → market), así
// que cada partido con línea se cotiza con una mezcla de los parámetros del modelo y los que reproducen la línea. La
// línea nunca se muestra: Oddsy no muestra precios ajenos (Ruling 11).
import { normalOver } from '../public/betmath.js';
import { scoreGrid, spreadCover } from './pricing.mjs';
import { shrinkTotal } from './soccer-tune.mjs';

// Peso del modelo en la mezcla (0 = solo el mercado), de scripts/market-backtest.mjs. Fútbol: en log de las λ.
// Backtest de 2026-11-09 (docs/accuracy.json → anchor): NBA 2025-26 (246 partidos), LaLiga, Premier y Champions 2025-26
// (587) y Libertadores 2026 (141). Ganador y hándicap: 0 en toda la temporada y en cada mitad. Fútbol: 0 en LaLiga,
// Premier y Libertadores, 0.3 en Champions (96). Total de puntos: el backtest daba 0.2 (mitades 0 y 0.9, ganancia de
// 0.001 en log-loss) y fuera de muestra no aguantó: en el registro de picks de noviembre de 2026 el lado que elegía se
// cumplió 73 de 173 (42 %; log-loss 0.699 contra 0.693 de la línea sola). Queda en 0, la línea sola
// (docs/auditoria-modelos-2026-12-05.md).
export const MODEL_WEIGHT = { basketball: { mu: 0, total: 0 }, soccer: 0 };

const american = (v) => {
  const s = String(v ?? '').trim().toUpperCase();
  const n = s === 'EVEN' ? 100 : Number(s);
  return s && Number.isFinite(n) && Math.abs(n) >= 100 ? (n > 0 ? 1 + n / 100 : 1 + 100 / -n) : null;
};
const number = (v) => (v == null || v === '' ? null : Number.isFinite(Number(String(v).replace(/^[ou]/i, ''))) ? Number(String(v).replace(/^[ou]/i, '')) : null);
// Sin margen, proporcional; null si falta alguna cuota. Potencias y Shin empatan con él en los 1 607 cierres de
// .cache/espn/ (ganador/1X2 −0.0006 de log-loss por partido, totales +0.001): no vale la complejidad.
export const fair = (odds) => (odds.every(Boolean) ? odds.map((o) => (1 / o) / odds.reduce((s, x) => s + 1 / x, 0)) : null);
// Sin margen por potencias: p = (1/cuota)ᵏ con Σp = 1, el inverso de powerOdds (lib/pricing.mjs) y lo que hace Betano
// (docs/betano-audit.md §2). El no favorito carga más margen: 1.25/6.5/11 deja al visitante en 0.077 y no en 0.087.
// No reemplaza a fair en la p que se publica (no se midió mejor): alimenta la cuota mínima y el valor (line.pow).
const FAIR = fair;
export function fairPower(odds) {
  if (!odds.every(Boolean)) return null;
  const q = odds.map((o) => 1 / o);
  if (q.reduce((s, x) => s + x, 0) <= 1 || q.some((x) => x >= 1)) return fair(odds); // sin margen que repartir
  let lo = 1, hi = 8;
  for (let i = 0; i < 60; i++) {
    const k = (lo + hi) / 2;
    if (q.reduce((s, x) => s + x ** k, 0) > 1) lo = k; else hi = k;
  }
  const ps = q.map((x) => x ** hi), sum = ps.reduce((s, x) => s + x, 0);
  return ps.map((x) => x / sum);
}
/** El margen de una escalera de un solo lado (25+, 27+, 29+ puntos): con una cuota no se ve, con tres peldaños o más sí, porque la
 *  forma del jugador ya la sabemos. peldanos: [[línea, cuota del Más]]; over(media, línea) → P(Más). Busca la media y el margen que
 *  mejor explican todas las cuotas. → { media, margen, error (en logaritmo de la cuota) } o null. Sin uso todavía: el lector de Betano
 *  guarda un solo peldaño por jugador (public/betano.js, linesOf). */
export function margenEscalera(peldanos, over, [desde, hasta]) {
  const xs = peldanos.filter(([l, o]) => Number.isFinite(l) && o > 1);
  if (new Set(xs.map(([l]) => l)).size < 3) return null;
  // Con la media fija, el mejor margen es el promedio de lo que falta: ln(1/cuota) = ln P + ln(1 + margen).
  const con = (media) => { const d = xs.map(([l, o]) => -Math.log(o) - Math.log(Math.max(1e-9, over(media, l)))), m = d.reduce((s, x) => s + x, 0) / d.length; return { media, margen: Math.exp(m) - 1, error: Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / d.length) }; };
  let a = desde, b = hasta, r = null;
  for (let v = 0; v < 4; v++) { const paso = (b - a) / 40; for (let i = 0; i <= 40; i++) { const c = con(a + i * paso); if (!r || c.error < r.error) r = c; } a = Math.max(desde, r.media - paso); b = Math.min(hasta, r.media + paso); }
  return r;
}
// La línea sin margen por potencias, si cambia algo frente a la proporcional (en un hándicap parejo son la misma).
export const powOf = (line) => {
  const d = (a, b) => (a == null || b == null ? 0 : Math.abs(a - b)), w = line?.pow;
  return w && Math.max(...(line.ml ?? []).map((x, i) => d(x, w.ml?.[i])), d(line.spread?.p, w.spread?.p), d(line.total?.p, w.total?.p)) > 1e-3 ? w : null;
};

// Totales de cuarto (2.25, 2.75) en fútbol: el total principal de Pinnacle suele serlo y sin él las λ salían solo del
// 1X2. gridProbs lo reparte en sus dos líneas vecinas. No se midió fuera de muestra (no hay cierres de cuarto guardados):
// false vuelve a descartarlos.
export const QUARTER_TOTALS = false; // implementado y sin medir (no hay cierres de cuarto con resultado): apagado
// ¿Sirve la línea x del total? Entera o de media siempre; de cuarto solo con 1X2 de tres salidas (fútbol).
export const totalOk = (x, ml) => x != null && Number.isFinite(x) && ((x * 4) % 2 === 0 || (QUARTER_TOTALS && ml?.length === 3 && Number.isInteger(x * 4)));

// Línea de una entrada de odds de ESPN (scoreboard competitions[0].odds[i] o summary pickcenter[i]), la última previa
// al partido: los campos planos y, si faltan, close u open. Nunca current: en juego es la cuota en vivo.
// → { ml: [local, visita] | [local, empate, visita], spread: { line /*local*/, p /*cubre el local*/ }, total: { line, p /*Más*/ } }
// en probabilidades sin margen, o null sin ninguna. open: la de apertura (para el movimiento de la línea).
// pow: la misma línea con el margen quitado por potencias (fairPower), para la cuota mínima y el valor.
export function lineOf(o, opts) {
  const line = lineWith(o, opts);
  return line && { ...line, pow: lineWith(o, opts, fairPower) };
}
function lineWith(o, { open = false } = {}, fair = FAIR) {
  if (!o) return null;
  const at = (x) => (open ? x?.open : x?.close ?? x?.open);
  const flat = (v) => (open ? null : v);
  const ml = fair([american(flat(o.homeTeamOdds?.moneyLine) ?? at(o.moneyline?.home)?.odds),
    ...(o.drawOdds || o.moneyline?.draw ? [american(flat(o.drawOdds?.moneyLine) ?? at(o.moneyline?.draw)?.odds)] : []),
    american(flat(o.awayTeamOdds?.moneyLine) ?? at(o.moneyline?.away)?.odds)]);
  const sLine = number(flat(o.spread) ?? at(o.pointSpread?.home)?.line);
  const sp = fair([american(flat(o.homeTeamOdds?.spreadOdds) ?? at(o.pointSpread?.home)?.odds), american(flat(o.awayTeamOdds?.spreadOdds) ?? at(o.pointSpread?.away)?.odds)]);
  const tLine = number(flat(o.overUnder) ?? at(o.total?.over)?.line);
  const tp = fair([american(flat(o.overOdds) ?? at(o.total?.over)?.odds), american(flat(o.underOdds) ?? at(o.total?.under)?.odds)]);
  // Solo líneas enteras o de media: una de cuarto (2.75) reparte la apuesta en dos y no se puede ajustar como una sola.
  // Salvo el total de goles (totalOk): la grilla sí la reparte.
  const half = (x) => x != null && Number.isFinite(x) && (x * 4) % 2 === 0;
  const out = { ...(ml && { ml }), ...(sp && half(sLine) && { spread: { line: sLine, p: sp[0] } }), ...(tp && totalOk(tLine, ml) && { total: { line: tLine, p: tp[0] } }) };
  return Object.keys(out).length ? out : null;
}

// La primera entrada con alguna línea (ESPN ordena por prioridad del proveedor).
export const lineFrom = (list, opts) => (Array.isArray(list) ? list : []).reduce((got, o) => got ?? lineOf(o, opts), null);

// x con f(x) = target, f creciente en [lo, hi].
function solve(f, target, lo, hi) {
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// P(Más de x) sin la devolución, como la cuota sin margen de la casa: en una línea entera el push no cuenta.
export const twoWay = (m, sd, x) => {
  const over = normalOver(m, sd, x), under = Number.isInteger(x) ? 1 - normalOver(m, sd, x - 1) : 1 - over;
  return over / (over + under);
};

// P(el local cubre el hándicap l) como se publica y como se invierte la línea: una sola función para normal()
// (lib/markets.mjs), el ancla y los backtests. Media línea: spreadCover (sin el margen 0). Entera: sin la devolución,
// como la cuota sin margen de la casa (antes normal() publicaba spreadCover también ahí y no reproducía la línea), y sin
// el margen 0 (en básquet no hay empates), que cuenta del lado que lo contiene: con él, −6 parejo daba casi lo mismo que
// −6.5 (69.0 y 69.1 % de ganar) y el favorito salía hasta 1.6 puntos de más.
export const coverAt = (mu, sigma, l) => {
  if (!Number.isInteger(l) || l === 0) return l === 0 ? twoWay(mu, sigma, 0) : spreadCover(mu, sigma, l);
  const tie = 1 - normalOver(mu, sigma, 0) - normalOver(-mu, sigma, 0);
  const over = normalOver(mu, sigma, -l) - (l > 0 ? tie : 0), under = normalOver(-mu, sigma, l) - (l < 0 ? tie : 0);
  return over / (over + under);
};
// Hándicap del modelo solo, simétrico: el favorito da el medio punto de más (con mu entero, halfLine(-mu) se lo daba
// siempre al local: mu 5 → −4.5 y mu −5 → +5.5).
export const modelSpread = (mu) => (mu < 0 ? 1 : -1) * (Math.floor(Math.abs(mu)) + 0.5);

// Ganador: peso del moneyline sin margen frente a la p que implica el hándicap cuando la línea trae los dos (idea:
// 0.5). APAGADO (0): en 399 partidos de la NBA 2026-27 (20 oct–17 dic, cierre de DraftKings en ESPN) el log-loss del
// ganador fue 0.5980 solo con el hándicap, 0.5987 con la mezcla 50/50 y 0.5996 solo con el moneyline; en la segunda
// mitad (200) 0.6510, 0.6516 y 0.6525. No mejora fuera de muestra.
export const ML_BLEND = 0;
// Bandera: el moneyline y el hándicap de la misma línea difieren en más de esto sobre quién gana (x.gap en el registro).
export const ML_GAP = 0.03;

// mu (margen del local) y total del modelo normal que reproducen la línea con los σ del modelo; null lo que falte. El
// hándicap manda sobre el ganador porque su cuota es pareja (el ganador del favorito grande casi no informa).
// Con hándicap y moneyline de dos salidas, además: pWin (P de que gane el local, mezcla con ML_BLEND o blend) y gap
// (true si las dos fuentes difieren en más de ML_GAP).
export function impliedNormal(line, { sigma, sigmaT }, blend = ML_BLEND) {
  // Hándicap de media línea: con la misma p que publica normal() (coverAt); el twoWay crudo daba ~1.5 puntos más al
  // favorito. Medido: esa inversión (−5.5 parejo → mu ≈ 5.04) queda a 1.0 puntos del moneyline de la casa en promedio y
  // la normal cruda (mu ≈ 5.5) a 2.1, con log-loss del ganador 0.5980 contra 0.5989 (399 partidos, NBA 2026-27).
  const l = line?.spread?.line;
  const mu = line?.spread ? solve((m) => coverAt(m, sigma, l), line.spread.p, -80, 80)
    : line?.ml?.length === 2 ? solve((m) => twoWay(m, sigma, 0), line.ml[0], -80, 80) : null;
  const total = line?.total ? solve((t) => twoWay(t, sigmaT, line.total.line), line.total.p, 0, 400) : null;
  if (!line?.spread || line?.ml?.length !== 2) return { mu, total };
  const fromSpread = twoWay(mu, sigma, 0);
  return { mu, total, ...(blend > 0 && { pWin: blend * line.ml[0] + (1 - blend) * fromSpread }), ...(Math.abs(line.ml[0] - fromSpread) > ML_GAP && { gap: true }) };
}

// Probabilidades de la grilla de Dixon-Coles que se comparan con la línea: 1X2 y Más de la línea de goles.
function gridProbs(lh, la, tLine) {
  const g = scoreGrid(lh, la);
  // Línea de cuarto: media apuesta en cada vecina (2.75 → 2.5 y 3), así que cada celda pesa la mitad en cada una.
  const ts = (tLine * 4) % 2 ? [tLine - 0.25, tLine + 0.25] : [tLine];
  let H = 0, D = 0, over = 0, under = 0;
  g.forEach((row, i) => row.forEach((p, j) => {
    if (i > j) H += p; else if (i === j) D += p;
    for (const t of ts) if (i + j > t) over += p; else if (i + j < t) under += p; // en una línea entera el push no cuenta
  }));
  return { H, D, A: 1 - H - D, over: over / (over + under) };
}

// λ local y visitante que mejor reproducen el 1X2 y el total de la línea (mínimos cuadrados, búsqueda por coordenadas
// en log). null sin 1X2 de tres salidas. Con ρ fijo dos λ no clavan el empate de la casa (hasta ~0.015 de diferencia):
// sirven para los mercados derivados; el 1X2 se publica del mercado (anchor → p1x2). Con solo el total: la proporción
// entre los dos equipos es la del modelo y se mueve la suma hasta clavarlo. Con solo el 1X2 los goles quedaban colgados de la
// cuota del empate (de 23 % a 31 % de empate, de 3.75 a 2.29 goles): goals0 (lo que espera el modelo) entra con poco peso.
// GOALS_PRIOR elegido en 2025 y medido en 2026 (inglesa, española y colombiana, cierres con las dos cosas): distancia al total
// que daba la casa 0.115 → 0.093 goles (−0.022 ± 0.005, n 760); el 1X2 se corre 0.1 puntos.
export const GOALS_PRIOR = 0.01;
export function impliedPoisson(line, start = { lh: 1.4, la: 1.1 }, goals0 = null) {
  if (line?.ml?.length !== 3) {
    if (!line?.total) return null;
    const r = start.lh / (start.lh + start.la), t = solve((x) => gridProbs(x * r, x * (1 - r), line.total.line).over, line.total.p, 0.1, 10);
    return { lh: t * r, la: t * (1 - r) };
  }
  const [H, D, A] = line.ml;
  const err = (lh, la) => {
    const q = gridProbs(lh, la, line.total?.line);
    return (q.H - H) ** 2 + (q.D - D) ** 2 + (q.A - A) ** 2 + (line.total ? (q.over - line.total.p) ** 2 : goals0 > 0 ? GOALS_PRIOR * Math.log((lh + la) / goals0) ** 2 : 0);
  };
  let x = [Math.log(start.lh), Math.log(start.la)], e = err(...x.map(Math.exp));
  for (let step = 0.3; step > 1e-4; step /= 2) {
    for (let moved = true, k = 0; moved && k < 50; k++) {
      moved = false;
      for (const d of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const y = [x[0] + d[0], x[1] + d[1]].map((v) => Math.max(Math.log(0.05), Math.min(Math.log(6), v)));
        const ey = err(...y.map(Math.exp));
        if (ey < e) [x, e, moved] = [y, ey, true];
      }
    }
  }
  return { lh: Math.exp(x[0]), la: Math.exp(x[1]) };
}

// El modelo anclado a la línea: mezcla de parámetros con MODEL_WEIGHT (o w). Sin línea útil, el modelo igual.
export function anchor(sport, model, line, w = MODEL_WEIGHT[sport]) {
  if (!line || w == null) return model;
  if (model.kind === 'normal') {
    const imp = impliedNormal(line, model);
    const mix = (k, a, b) => (b == null ? a : k * a + (1 - k) * b);
    // pWin solo con el mercado puro en mu (w.mu = 0): con peso del modelo, el ganador sale de la mu mezclada.
    return { ...model, mu: mix(w.mu, model.mu, imp.mu), total: mix(w.total, model.total, imp.total),
      ...(imp.pWin != null && !w.mu && { pWin: imp.pWin }), ...(imp.gap && { gap: true }) };
  }
  const imp = impliedPoisson(line, model, shrinkTotal(model.lh + model.la, model.avgT));
  if (!imp) return model;
  const lams = { lh: model.lh ** w * imp.lh ** (1 - w), la: model.la ** w * imp.la ** (1 - w) };
  if (line.ml?.length !== 3) return { ...model, ...lams };
  // p1x2: el 1X2 que se publica (y la doble oportunidad y el empate no válido, lib/markets.mjs → soccer). Con peso 0, el
  // de la casa sin margen tal cual; con peso intermedio, mezcla geométrica con el del modelo; con peso 1, el modelo igual.
  const own = w > 0 && w < 1 ? gridProbs(model.lh, model.la) : null;
  const mix = own ? line.ml.map((p, i) => [own.H, own.D, own.A][i] ** w * p ** (1 - w)) : line.ml;
  const sum = mix.reduce((s, p) => s + p, 0);
  return { ...model, ...lams, ...(w < 1 && { p1x2: mix.map((p) => p / sum) }) };
}

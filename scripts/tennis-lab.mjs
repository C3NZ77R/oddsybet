// Laboratorio del tenis: corre el Elo actual y una variante sobre los mismos tramos y decide con una regla fija si la
// variante entra (docs/superpowers/plans/2026-12-07-tenis-elo-excelente.md). Tramos: ajuste (pendiente y parámetros),
// desarrollo (la regla) y sellado (se abre una sola vez, con --sellado). La pendiente que aplana la P se ajusta en el
// tramo de ajuste para cada modelo por separado.
// Uso: node scripts/tennis-lab.mjs <variante> [--sellado] [--todo-2026]
//      node scripts/tennis-lab.mjs --identidad   (unión de jugadores, siembra por ranking y Elo unido del WTA 125: antes → después)
//      node scripts/tennis-lab.mjs --pendiente   (pendiente móvil contra la cruda y la fija, en las cuatro ligas)
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { finished, uniqueById, ELO, eloStep, matchProb, eloSnapshot, idsByName, SURFACE } from '../lib/tennis.mjs';
import { challengerSnapshot, circuitSnapshot, NEW_DROP, calibrate, mergedHistory, rankSeed, SEED } from '../lib/challenger.mjs';
import { bestSlope, rollingSlope, walkSlope } from '../lib/tennis-slope.mjs';

const DAY = 86_400_000, WEEK = 7 * DAY;

// [desde, hasta) por circuito; null = sin límite.
const WINDOWS = {
  atp: { fit: ['2025-01-01', '2026-01-01'], dev: ['2026-01-01', '2026-10-01'], sealed: ['2026-10-01', '2026-12-01'] },
  wta: { fit: ['2025-01-01', '2026-01-01'], dev: ['2026-01-01', '2026-10-01'], sealed: ['2026-10-01', '2026-12-01'] },
  challenger: { fit: ['2026-02-01', '2026-05-01'], dev: ['2026-05-01', '2026-09-01'], sealed: ['2026-09-01', '2026-12-01'] },
  wta125: { fit: ['2026-02-01', '2026-05-01'], dev: ['2026-05-01', '2026-09-01'], sealed: ['2026-09-01', '2026-12-01'] },
};

// Predicado del tramo. El sellado lanza si no se pidió explícitamente.
export function window(circuit, name, { sealed = false } = {}) {
  if (name === 'sealed' && !sealed) throw new Error('El tramo sellado solo se abre con --sellado (Task 8).');
  const [from, to] = WINDOWS[circuit][name];
  // En ATP/WTA no se predicen los partidos del Challenger que la variante «unido» mete en la historia.
  const lvl = circuit === 'challenger' ? (m) => m.level === 'challenger' : circuit === 'wta125' ? (m) => m.level === 'wta125' : (m) => m.level !== 'challenger';
  return (m) => lvl(m) && m.date >= from && m.date < to;
}

// Una pasada cronológica: cada partido de un tramo se predice con el Elo de ese momento; después actualiza el Elo.
// opts llega a eloStep (la variante); par, lo propio del circuito (ELO de lib/tennis.mjs); sin nada, el Elo de base.
export function predictWith(matches, inWin, { opts, newDrop, seed, par } = {}) {
  const elo = Object.assign(new Map(), par && { par }, newDrop != null && { newDrop }, seed && { seed });
  const out = [];
  for (const m of matches) {
    if (!m.retired && m.winner && inWin(m)) out.push({ id: m.id, p: matchProb(elo, m.a.id, m.b.id, m.surface, Date.parse(m.date)), y: m.winner === 'a' ? 1 : 0, t: Date.parse(m.date) });
    eloStep(elo, m, opts);
  }
  return out;
}

const EPS = 1e-12;
const ll = (p, y) => -Math.log(Math.max(EPS, y ? p : 1 - p));

// Métricas con la pendiente aplicada. ece: error de calibración en 10 bins iguales de p.
export function score(preds, slope = 1) {
  const ps = preds.map((r) => ({ ...r, q: calibrate(r.p, slope) }));
  const n = ps.length;
  const bins = Array.from({ length: 10 }, () => ({ n: 0, q: 0, y: 0 }));
  for (const r of ps) {
    const b = bins[Math.min(9, Math.floor(r.q * 10))];
    b.n++, b.q += r.q, b.y += r.y;
  }
  return {
    n,
    logloss: ps.reduce((s, r) => s + ll(r.q, r.y), 0) / n,
    brier: ps.reduce((s, r) => s + (r.q - r.y) ** 2, 0) / n,
    ece: bins.reduce((s, b) => s + (b.n ? Math.abs(b.q - b.y) : 0), 0) / n,
  };
}

// Error estándar de una pendiente: 1/√Σ logit(p)²·q(1−q), con q la p ya calibrada.
export const slopeSe = (preds, c) => 1 / Math.sqrt(preds.reduce((s, { p }) => { const z = Math.log(p / (1 - p)), q = calibrate(p, c); return s + z * z * q * (1 - q); }, 0));
export const slopeFit = bestSlope; // la rejilla común (0.4 a 1.4) de lib/tennis-slope.mjs

// PRNG con semilla (mulberry32): el bootstrap da lo mismo cada vez.
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Diferencia de log-loss B − A (negativa = B mejor) con intervalo al 95 %, remuestreando semanas enteras: los partidos
// de una semana comparten jugadores y no son independientes. A y B se emparejan por id.
export function bootDiff(a, b, n = 1000, seed = 1) {
  const byId = new Map(b.map((r) => [r.id, r]));
  const weeks = new Map();
  for (const r of a) {
    const s = byId.get(r.id);
    if (!s) continue;
    const w = Math.floor(r.t / WEEK);
    const cell = weeks.get(w) ?? weeks.set(w, { d: 0, n: 0 }).get(w);
    cell.d += ll(s.p, s.y) - ll(r.p, r.y), cell.n++;
  }
  const cells = [...weeks.values()];
  const tot = (xs) => xs.reduce((s, c) => s + c.d, 0) / xs.reduce((s, c) => s + c.n, 0);
  const mean = tot(cells);
  if (cells.every((c) => c.d === 0)) return { mean: 0, lo: 0, hi: 0 };
  const r = rng(seed), stats = [];
  for (let i = 0; i < n; i++) stats.push(tot(Array.from(cells, () => cells[Math.floor(r() * cells.length)])));
  stats.sort((x, y) => x - y);
  return { mean, lo: stats[Math.floor(0.025 * n)], hi: stats[Math.ceil(0.975 * n) - 1] };
}

// Regla de entrada: ATP y Challenger bajan ≥ 0.001; WTA no sube más de 0.0005; algún intervalo entero bajo 0; la
// pendiente de cada circuito no se aleja de 1 más que su error estándar (slopeSe). Antes pedía «igual o más cerca» y habría
// rechazado una mejora clara de la ATP porque la pendiente pasó de 0,99 a 1,04 con un error de 0,05: puro azar.
// results[c] = { diff, lo, hi, slopeOld, slopeNew, slopeSe }.
export function passes(results) {
  const { atp, challenger, wta } = results;
  if (!(atp.diff <= -0.001 && challenger.diff <= -0.001)) return false;
  if (wta && wta.diff > 0.0005) return false;
  if (![atp, challenger, wta].filter(Boolean).some((r) => r.hi < 0)) return false;
  return [atp, challenger, wta].filter(Boolean).every((r) => Math.abs(1 - r.slopeNew) <= Math.abs(1 - r.slopeOld) + (r.slopeSe ?? 0) + 1e-9);
}

// ---------- datos ----------
async function circuits() {
  // La superficie se recalcula como en producción (loadSnapshot): la guardada puede venir de antes de lib/surfaces.mjs.
  const read = async (t) => JSON.parse(await readFile(new URL(`../data/${t}-history.json`, import.meta.url), 'utf8')).matches.map((m) => ({ ...m, surface: SURFACE(m.tournament, t, m.date) }));
  const atpFull = await read('atp'), wtaFull = await read('wta');
  return {
    // El ATP de producción: con el Challenger (Task 4, ya en el modelo).
    atp: { matches: finished(uniqueById(mergedHistory([...eloSnapshot('atp'), ...atpFull], challengerSnapshot()))), par: ELO.atp },
    wta: { matches: finished(uniqueById([...eloSnapshot('wta'), ...wtaFull])), par: ELO.wta, newDrop: ELO.wta.newDrop },
    // El Challenger de producción: con la siembra por ranking (lib/challenger.mjs: SEED).
    challenger: { matches: finished(uniqueById(challengerSnapshot())), newDrop: NEW_DROP, seed: rankSeed('men', challengerSnapshot().flatMap((m) => [m.a, m.b])) },
  };
}

// Corre el modelo publicado y la variante en un circuito: pendiente en el ajuste, métricas y bootstrap en el tramo.
export function compare(c, circuit, variant, { test = 'dev', sealed = false, testWin } = {}) {
  const fit = window(circuit, 'fit');
  const inTest = testWin ?? window(circuit, test, { sealed });
  // Una historia alterna puede traer su propio arranque: { matches, newDrop, seed } en vez de la lista sola.
  const run = (opts, alt = c) => {
    const { matches: ms, newDrop, seed, par } = Array.isArray(alt) ? { ...c, matches: alt } : alt;
    const f = predictWith(ms, fit, { opts, newDrop, seed, par });
    const t = predictWith(ms, inTest, { opts, newDrop, seed, par });
    const slope = slopeFit(f);
    return { slope, se: slopeSe(f, slope), preds: t.map((r) => ({ ...r, p: calibrate(r.p, slope) })), m: score(t, slope) };
  };
  // Una variante de datos ({ data: 'unido' }) cambia la historia del circuito que la tenga; los demás quedan iguales.
  const old = run(undefined);
  const neu = variant === undefined ? old : variant.data ? (c[variant.data] ? run(undefined, c[variant.data]) : old) : run(variant);
  const boot = bootDiff(old.preds, neu.preds);
  return { n: old.m.n, old: old.m, neu: neu.m, slopeOld: old.slope, slopeNew: neu.slope, slopeSe: neu.se, diff: boot.mean, lo: boot.lo, hi: boot.hi };
}

// Variantes: lo que se compara contra el modelo publicado. Los valores salen de --ajustar (solo el tramo de ajuste).
export const VARIANTS = { actual: undefined, inactivo: { idleDays: 90, idleK: 1.25, idleN: 1 }, margen: { movElo: 0.001 } };

// Grillas de --ajustar: cada combinación sobre el valor base de la variante.
const GRIDS = { inactivo: { idleDays: [45, 60, 90], idleK: [1.25, 1.5, 2, 3], idleN: [1, 3, 5] }, margen: { movElo: [0.0005, 0.001, 0.002, 0.004, 0.006, 0.008] } };
// hc/hg/cg de la grilla → rho del Elo.
const asOpts = ({ hc, hg, cg, ...o }) => (hc == null ? o : { ...o, rho: { 'hard-clay': hc, 'hard-grass': hg, 'clay-grass': cg } });
// uMin ≥ u0 deja la duda fija para todos (un K más grande disfrazado): esas combinaciones no cuentan.
const combos = (grid) => Object.entries(grid).reduce((acc, [k, vs]) => acc.flatMap((o) => vs.map((v) => ({ ...o, [k]: v }))), [{}]).filter((o) => !(o.uMin >= o.u0));

// Elige los parámetros con la suma de log-loss (con su pendiente) de los tres circuitos en el tramo de ajuste.
export function tune(data, base, grid) {
  let best = null;
  for (const c of combos(grid)) {
    const o = asOpts({ ...base, ...c });
    const ll = ['atp', 'challenger', 'wta'].reduce((s, k) => {
      const f = predictWith(data[k].matches, window(k, 'fit'), { opts: o, newDrop: data[k].newDrop, seed: data[k].seed });
      return s + score(f, slopeFit(f)).logloss;
    }, 0);
    if (!best || ll < best.ll) best = { ll, o };
  }
  return best;
}

// ---------- identidad de jugadores (ideas 18, 22 y 23) ----------
// Cada fila: el modelo de antes (matches) contra el de ahora (unido), con compare() y sus mismos tramos.
//   atp: unión de nombres exacta → por alias y subconjunto de palabras (lib/challenger.mjs: joinByName).
//   challenger: todos arrancan en 1500 → siembra por ranking (SEED). --ajustar-siembra busca base y gain en el tramo de ajuste.
//   wta125: Elo solo de LiveScore → el de la WTA (ESPN) más los 125 que solo trae LiveScore.
//   wta: ESPN solo → más esos 125 (casi todos ya estaban: no cambia).
export async function identity() {
  const J = async (f) => JSON.parse(await readFile(new URL(`../data/${f}`, import.meta.url), 'utf8')).matches;
  const atpE = finished(uniqueById([...eloSnapshot('atp'), ...(await J('atp-history.json'))])), wtaE = finished(uniqueById([...eloSnapshot('wta'), ...(await J('wta-history.json'))]));
  const men = finished(uniqueById(challengerSnapshot())), women = finished(uniqueById(circuitSnapshot('women').rows));
  const sorted = (ms) => ms.sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
  // La unión de antes: solo el nombre completo.
  const espnId = idsByName(atpE.flatMap((m) => [m.a, m.b]));
  const exact = (p) => ({ ...p, id: (p.name && espnId(p.name)) || p.id });
  const oldAtp = sorted([...atpE, ...men.filter((m) => m.level === 'challenger').map((m) => ({ ...m, a: exact(m.a), b: exact(m.b) }))]);
  // El partido de ESPN que LiveScore tiene como WTA 125 se mide con el id de LiveScore, para emparejarlo con el de antes.
  const wtaU = finished(uniqueById(mergedHistory(wtaE, women, { level: 'wta125', dedupe: true })));
  const as125 = wtaU.map((m) => (m.ls ? { ...m, id: m.ls, level: 'wta125' } : m));
  return {
    atp: { matches: oldAtp, unido: finished(uniqueById(mergedHistory(atpE, men))) },
    challenger: { matches: men, newDrop: NEW_DROP, unido: { matches: men, newDrop: NEW_DROP, seed: rankSeed('men', men.flatMap((m) => [m.a, m.b])) } },
    wta125: { matches: women, newDrop: NEW_DROP, unido: { matches: as125 } },
    wta: { matches: wtaE, unido: wtaU.filter((m) => m.level !== 'wta125') },
  };
}
const line = (circuit, r) => {
  const f = (x) => x.toFixed(4);
  console.log(`${circuit.padEnd(10)} n=${r.n}  log-loss ${f(r.old.logloss)} → ${f(r.neu.logloss)}  (Δ ${f(r.diff)} [${f(r.lo)}, ${f(r.hi)}])  `
    + `brier ${f(r.old.brier)} → ${f(r.neu.brier)}  ece ${f(r.old.ece)} → ${f(r.neu.ece)}  pendiente ${r.slopeOld.toFixed(2)} → ${r.slopeNew.toFixed(2)}`);
};
async function identityMain(args) {
  const data = await identity();
  if (args.includes('--ajustar-siembra')) {
    const { matches, newDrop } = data.challenger, ps = matches.flatMap((m) => [m.a, m.b]);
    let best = null;
    for (const base of [0, 100, 200, 300, 400]) for (const gain of [0, 50, 100, 150, 200, 300]) {
      const f = predictWith(matches, window('challenger', 'fit'), { newDrop, seed: rankSeed('men', ps, { base, gain }) });
      const ll = score(f, slopeFit(f)).logloss;
      if (!best || ll < best.ll) best = { base, gain, ll };
    }
    console.log(`siembra: en el tramo de ajuste gana base ${best.base}, gain ${best.gain} (log-loss ${best.ll.toFixed(4)}); lib/challenger.mjs tiene`, SEED);
    return;
  }
  for (const circuit of ['atp', 'challenger', 'wta125', 'wta']) line(circuit, compare(data[circuit], circuit, { data: 'unido' }));
}

// Pendiente móvil de las cuatro ligas: log-loss de la p cruda, de una pendiente fija (la ajustada antes de `from`) y de
// la móvil, semana a semana, sobre los mismos partidos; y la que se publicaría hoy.
export function slopeReport(preds, from) {
  const walked = walkSlope(preds, from), n = walked.length;
  const fixed = bestSlope(preds.filter((r) => r.t < from));
  const raw = walked.map((r) => ({ ...r, p: r.raw }));
  return { n, raw: score(raw).logloss, fixed, fixedLL: score(raw, fixed).logloss, rolling: score(walked).logloss, now: rollingSlope(preds) };
}
const SLOPE_FROM = { atp: ['2025-01-01', '2026-01-01'], wta: ['2025-01-01', '2026-01-01'], challenger: ['2026-02-01', '2026-05-01'], wta125: ['2026-02-01', '2026-05-01'] };
function slopes(data) {
  // El WTA 125 de producción: el Elo de la WTA (ESPN) más los 125 que solo trae LiveScore; los que ESPN ya trae llevan ls.
  const w125 = { matches: finished(uniqueById(mergedHistory(data.wta.matches, circuitSnapshot('women').rows, { level: 'wta125', dedupe: true }))).map((m) => (m.ls ? { ...m, level: 'wta125' } : m)) };
  for (const [k, c] of Object.entries({ ...data, wta125: w125 })) {
    const [since, from] = SLOPE_FROM[k];
    const lvl = k === 'challenger' ? (m) => m.level === 'challenger' : k === 'wta125' ? (m) => m.level === 'wta125' : (m) => m.level !== 'challenger';
    const r = slopeReport(predictWith(c.matches, (m) => lvl(m) && m.date >= since, { newDrop: k === 'wta125' ? ELO.wta125.newDrop : c.newDrop, seed: c.seed, par: k === 'wta125' ? ELO.wta125 : c.par }), Date.parse(from));
    console.log(`${k.padEnd(10)} n=${r.n} desde ${from}  log-loss cruda ${r.raw.toFixed(4)}  fija (${r.fixed}) ${r.fixedLL.toFixed(4)}  móvil ${r.rolling.toFixed(4)}  pendiente de hoy ${r.now}`);
  }
}

async function main(args) {
  if (args.includes('--identidad')) return identityMain(args);
  if (args.includes('--pendiente')) return slopes(await circuits());
  const name = args.find((a) => !a.startsWith('--')) ?? 'actual';
  if (!(name in VARIANTS)) throw new Error(`Variante desconocida: ${name}. Hay: ${Object.keys(VARIANTS).join(', ')}`);
  const sealed = args.includes('--sellado'), all = args.includes('--todo-2026');
  const data = await circuits();
  if (args.includes('--ajustar')) {
    const base = tune(data, VARIANTS[name], {});
    const best = tune(data, VARIANTS[name], GRIDS[name]);
    console.log(`ajuste ${name}: log-loss sumado ${base.ll.toFixed(5)} con los valores actuales → ${best.ll.toFixed(5)} con`, best.o);
    return;
  }
  const results = {};
  for (const circuit of ['atp', 'challenger', 'wta']) {
    // --todo-2026: el tramo que publica docs/accuracy.json (desarrollo + sellado), solo para reproducir esos números.
    const testWin = all ? ((d, s) => (m) => d(m) || s(m))(window(circuit, 'dev'), window(circuit, 'sealed', { sealed })) : undefined;
    const r = compare(data[circuit], circuit, VARIANTS[name], { test: sealed && !all ? 'sealed' : 'dev', sealed, testWin });
    results[circuit] = r;
    const f = (x) => x.toFixed(4);
    console.log(`${circuit.padEnd(10)} n=${r.n}  log-loss ${f(r.old.logloss)} → ${f(r.neu.logloss)}  (Δ ${f(r.diff)} [${f(r.lo)}, ${f(r.hi)}])  `
      + `brier ${f(r.old.brier)} → ${f(r.neu.brier)}  ece ${f(r.old.ece)} → ${f(r.neu.ece)}  pendiente ${r.slopeOld.toFixed(2)} → ${r.slopeNew.toFixed(2)}`);
  }
  if (name !== 'actual') console.log(passes(results) ? 'ENTRA: cumple la regla de entrada.' : 'NO ENTRA: no cumple la regla de entrada.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });

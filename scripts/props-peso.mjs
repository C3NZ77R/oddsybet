// Lo que dice el registro de jugadores (prop_log) sobre dos preguntas que los game logs no contestan:
//  1. ¿Hay alguna estadística en la que el Más salga menos (o más) de lo que decimos? Y si se corrige con lo ya visto, ¿mejora lo que viene?
//  2. ¿Cuánto pesar nuestro número contra el de Betano? (PESO_NUESTRO en lib/app2/jugadores.mjs, hoy 0.3 sin medir). Necesita las
//     columnas v y casa de supabase/migrations/20261228000000_proplog_v.sql.
// No escribe ni consulta nada: lee un archivo JSON con las filas de prop_log. Uso: node scripts/props-peso.mjs filas.json [--v=3]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dosColas, holm, zPorGrupo } from '../lib/pruebas.mjs';
import { acerca } from '../lib/app2/jugadores.mjs';
import { propOver } from '../public/betmath.js';

const DIA = 86_400_000, logit = (p) => Math.log(p / (1 - p)), sig = (x) => 1 / (1 + Math.exp(-x)), ll = (p, si) => -Math.log(Math.max(1e-12, si ? p : 1 - p));
const media = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Filas calificadas de prop_log (camello o serpiente) en la forma que se usa aquí, de la más vieja a la más nueva. */
export function calificadas(filas, v = null) {
  return filas.map((r) => ({ g: String(r.gameId ?? r.game_id), t: Date.parse(r.gameStart ?? r.game_start), stat: r.stat, kind: r.kind, line: Number(r.line), p: Number(r.pOver ?? r.p_over), mean: Number(r.mean), variance: Number(r.variance), status: r.status, final: r.final == null ? null : Number(r.final), v: r.v ?? null, casa: r.casa ?? null }))
    .filter((r) => (r.status === 'mas' || r.status === 'menos') && r.p > 0 && r.p < 1 && (v == null || Number(r.v) === v)).map((r) => ({ ...r, y: r.status === 'mas' ? 1 : 0 })).sort((a, b) => a.t - b.t);
}

/** Cuánto se corre cada estadística, en logit, con freno: como si ya hubiera `freno` filas en las que acertamos. */
export function corrimientos(rs, freno = 1500) {
  const o = {};
  for (const r of rs) { const c = (o[r.stat] ??= [0, 0]); c[0] += r.y - r.p; c[1] += r.p * (1 - r.p); }
  return Object.fromEntries(Object.entries(o).map(([s, [d, v]]) => [s, d / (v + freno / 4)]));
}

/** Diferencia de log-loss (nueva − publicada) agrupada por partido. */
export function pareada(rs, nueva) {
  const g = new Map(); let tot = 0;
  for (const r of rs) { const d = ll(nueva(r), r.y) - ll(r.p, r.y); tot += d; const c = g.get(r.g) ?? [0, 0]; c[0] += d; c[1]++; g.set(r.g, c); }
  const m = tot / rs.length; let s2 = 0; for (const [d, k] of g.values()) s2 += (d - m * k) ** 2;
  const se = g.size > 1 ? Math.sqrt(s2 * g.size / (g.size - 1)) / rs.length : Infinity;
  return { n: rs.length, partidos: g.size, d: m, se, z: se > 0 ? m / se : 0 };
}

/** Hacia adelante: cada día se corrige con lo cerrado antes, nunca con lo de ese día. */
export function haciaAdelante(rs, freno) {
  const dias = new Map(); for (const r of rs) { const d = Math.floor((r.t - 6 * 3_600_000) / DIA); (dias.get(d) ?? dias.set(d, []).get(d)).push(r); }
  const van = [], out = [];
  for (const [, xs] of [...dias].sort((a, b) => a[0] - b[0])) { if (van.length) { const c = corrimientos(van, freno); for (const r of xs) out.push({ ...r, q: sig(logit(r.p) + (c[r.stat] ?? 0)) }); } van.push(...xs); }
  return out.length ? pareada(out, (r) => r.q) : null;
}

/** Peso de nuestro número contra la casa, en la línea de la casa: el que menos falla en la primera mitad de los partidos, y cómo le va en la segunda. */
export function pesoDe(rs, pesos = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.75, 1]) {
  const con = rs.filter((r) => Array.isArray(r.casa) && r.casa[1] > 1 && r.casa[2] > 1 && r.final != null && r.final !== Number(r.casa[0])).map((r) => {
    const [L, mas, menos] = r.casa.map(Number), casa = 1 / mas / (1 / mas + 1 / menos);
    return { ...r, y: r.final > L ? 1 : 0, nuestra: propOver(r.kind, r.mean, r.variance, L), p: casa };
  });
  if (con.length < 200) return { n: con.length, falta: true };
  const medio = con[Math.floor(con.length / 2)].t, [a, b] = [con.filter((r) => r.t < medio), con.filter((r) => r.t >= medio)];
  const falla = (xs, w) => media(xs.map((r) => ll(acerca(r.nuestra, r.p, w), r.y))), w = pesos.reduce((m, x) => (falla(a, x) < falla(a, m) - 1e-9 ? x : m), 0);
  return { n: con.length, peso: w, ajuste: pareada(a, (r) => acerca(r.nuestra, r.p, w)), prueba: pareada(b, (r) => acerca(r.nuestra, r.p, w)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [archivo] = process.argv.slice(2).filter((a) => !a.startsWith('--')), v = process.argv.find((a) => a.startsWith('--v='))?.slice(4);
  if (!archivo) throw new Error('Falta el archivo con las filas de prop_log (JSON)');
  const rs = calificadas(JSON.parse(readFileSync(archivo, 'utf8')), v ? Number(v) : null), stats = [...new Set(rs.map((r) => r.stat))];
  if (!rs.length) { console.log('Ninguna fila calificada con esa versión.'); process.exit(0); }
  const zs = stats.map((s) => zPorGrupo(rs.filter((r) => r.stat === s).map((r) => ({ g: r.g, d: r.y - r.p, v: r.p * (1 - r.p) })))), pasa = holm(zs.map(dosColas)), t = (x) => `${(1e4 * x.d).toFixed(1)}±${(1e4 * x.se).toFixed(1)} (z ${x.z.toFixed(1)}, ${x.partidos} partidos)`;
  console.log(`${rs.length} líneas de ${new Set(rs.map((r) => r.g)).size} partidos`);
  stats.forEach((s, i) => { const x = rs.filter((r) => r.stat === s); console.log(`  ${s.padEnd(4)} dijimos ${media(x.map((r) => r.p)).toFixed(3)} salió ${media(x.map((r) => r.y)).toFixed(3)} z ${zs[i].toFixed(1)}${pasa[i] ? ' ← se corre de verdad' : ''} (n ${x.length})`); });
  for (const freno of [500, 1500, 5000]) { const x = haciaAdelante(rs, freno); if (x) console.log(`corregir con lo ya visto, freno ${freno}: log-loss × 10 000 ${t(x)}`); }
  const w = pesoDe(rs);
  console.log(w.falta ? `peso contra Betano: ${w.n} líneas con sus dos cuotas; hacen falta 200` : `peso nuestro ${w.peso}: contra la casa sola, ajuste ${t(w.ajuste)}, prueba ${t(w.prueba)} (${w.n} líneas)`);
}

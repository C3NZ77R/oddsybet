// Laboratorio de jugadores de básquet: rehace cada partido con lo que se sabía antes de jugarlo y la misma cuenta que publica
// lib/props.mjs (medias por ventanas, minutos, rival y varianza), y compara variantes contra ella. La muestra son los game
// logs de las plantillas de hoy (.cache/espn; con --red baja los que falten, de a dos). Ajuste: NBA 2025-26; prueba: 2026-27.
// Cada variante se mide en la línea propia y en una escalera de líneas alrededor (lo que la persona ve al mover la línea),
// con log-loss pareado y el error agrupado por partido. Puerta: mejora en las dos ventanas, z ≤ −2.5 en la prueba y Holm.
// 2026-12-27, PROP_V 2 contra 1 (530 jugadores, 407 504 líneas propias): escalera −0.0029 ± 0.0003 en el ajuste y −0.0057 ± 0.0005
// en la prueba (466 partidos, z −11.7); línea propia −0.0022 ± 0.0003 y −0.0054 ± 0.0006; calibración 0.0255 → 0.0083. Las 15
// estadísticas mejoran en las dos ventanas; los tapones, dentro del error (−0.0004 ± 0.0004).
// No entraron: una memoria distinta por estadística (+0.0006 ± 0.0002 en la prueba), tiros libres = intentos × acierto (+0.0001 ±
// 0.0002), puntos armados con tiros (−0.0004 ± 0.0004 y peor en el ajuste), triples = intentos × acierto (−0.0005 ± 0.0004), 4 % de
// salida temprana (−0.0001 ± 0.0000 encima de lo demás, z −2.3), noche seguida (z −2.1), ritmo con el total de la casa (−0.0001 ±
// 0.0002), puntos del equipo según la casa (+0.0009 ± 0.0002) y menos minutos en palizas previstas (+0.0002 ± 0.0002).
// Después (PROP_V 3: ausentes, quinteto, eliminados y novatos; los números están en CONTEXT y POCOS de lib/props.mjs) tampoco entraron:
// bajarle al que juega segunda noche y suele descansar (empeora; queda como aviso), descontar los primeros partidos tras un traspaso
// (−0.0010 ± 0.0016 en el ajuste y −0.0081 ± 0.0019 en la prueba: no se repite), subir a los interiores si falta el que tapona
// (−0.0016 ± 0.0006 y −0.0003 ± 0.0010) y usar la receta de los novatos con 8 a 12 partidos (z −1.2 y −2.0).
// Uso: node scripts/jugadores-lab.mjs [--red] [--liga=wnba] [--curva]: con --curva, además la distribución entera (una fila de cada 12).
import { fileURLToPath } from 'node:url';
import { getGamelog, getRoster, fetchJson, mapLimit } from '../lib/espn.mjs';
import { oppFactor, played, OPP, statLine } from '../lib/props.mjs';
import { STATS as TODAS, statOf } from '../public/stats.js';
import { normalOver, propOver, MAX_P, MIN_GAMES, NORMAL } from '../public/betmath.js';
import { politeFetch } from './backtest.mjs';
import { holm, dosColas } from '../lib/pruebas.mjs';

const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url)), DIA = 86_400_000, EPS = 1e-12;
export const STATS = TODAS.basketball.filter((d) => d.market && !d.binary).map((d) => d.key);
export const kindDe = (s) => (NORMAL.has(s) ? 'normal' : 'count');
const valor = (s, g) => statOf('basketball', s, g.stats);
const media = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
export const ESCALERA = [0.6, 0.8, 1, 1.25, 1.6]; // veces la línea propia, a la media línea más cercana

/** Game logs de la liga: Map id → partidos (del más nuevo al más viejo), y la posición de cada uno. */
export async function bajar(liga = 'nba', { red = false, temporadas = 3 } = {}) {
  const real = globalThis.fetch, polite = politeFetch(red ? real : async () => new Response('{}', { status: 404 }), { dir: CACHE, timeoutMs: 20_000 });
  const pide = async (url) => { const r = await polite(url).catch(() => null); return r?.ok ? r.json() : null; };
  globalThis.fetch = polite;
  try {
    const equipos = (await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/basketball/${liga}/teams`))?.sports?.[0]?.leagues?.[0]?.teams ?? [];
    const gente = (await mapLimit(equipos, 2, (t) => getRoster(liga, t.team.id).catch(() => []))).flat(), logs = new Map(), pos = new Map();
    await mapLimit(gente, 2, async (a) => {
      const hoy = await getGamelog(liga, a.id, null, { athlete: a }).catch(() => null); if (!hoy) return;
      const vistos = new Set(hoy.games.map((g) => g.eventId)), viejos = [];
      const ultima = Math.max(0, ...hoy.games.map((g) => g.season));
      for (let k = 2; k < temporadas && ultima; k++) viejos.push(...((await getGamelog(liga, a.id, ultima - k, { athlete: a }).catch(() => null))?.games ?? []).filter((g) => !vistos.has(g.eventId)));
      logs.set(String(a.id), [...hoy.games, ...viejos]); if (a.pos) pos.set(String(a.id), a.pos);
    });
    return { logs, pos, pide };
  } finally { globalThis.fetch = real; }
}

// Lo permitido por cada rival hasta ayer, con la vida media de OPP (la misma cuenta que data/opp-nba.json, día a día).
function rivales(logs, h, desde) {
  const ev = [];
  for (const gs of logs.values()) {
    const js = gs.filter((g) => g.minutes > 0);
    js.forEach((g, i) => { if (g.season < desde) return; for (const s of STATS) { const v = statOf('basketball', s, g.stats); if (v == null) continue; let n = 0, t = 0; for (let j = i + 1; j < js.length && n < 20; j++) { const x = statOf('basketball', s, js[j].stats); if (x != null) { t += x; n++; } } if (n >= 8) ev.push([Date.parse(g.date), String(g.opp?.id), s, v, t / n]); } });
  }
  ev.sort((a, b) => a[0] - b[0]);
  const celdas = new Map(); let k = 0;
  // Se pide en orden de fecha: cada consulta suma lo de antes de ese día.
  return { hasta(ms) { for (; k < ev.length && ev[k][0] < ms; k++) { const [t, o, s, v, e] = ev[k], id = `${o}|${s}`, c = celdas.get(id) ?? { v: 0, e: 0, t }, w = 0.5 ** ((t - c.t) / (h * DIA)); celdas.set(id, { v: c.v * w + v, e: c.e * w + e, t }); } },
    de: (o, s, ms) => { const c = celdas.get(`${o}|${s}`); if (!c) return null; const w = 0.5 ** ((ms - c.t) / (h * DIA)); return { v: c.v * w, e: c.e * w }; } };
}

/** Una fila por jugador de rotación, partido y estadística, con lo publicado (M, V, L, p), el factor del rival f y sus partidos previos. */
export function filas(logs, { pos = new Map(), liga = 'nba', minimo = 16, temporadas = null } = {}) {
  const jugadores = [...logs].map(([pid, gs]) => ({ pid, js: gs.filter(played).sort((a, b) => b.date.localeCompare(a.date)) }));
  const ult = jugadores.reduce((m, j) => j.js.reduce((x, g) => Math.max(x, g.season), m), 0), van = temporadas ?? [ult - 1, ult], cfg = OPP[liga] ?? null;
  const R = cfg && rivales(logs, cfg.h, van[0] - 1), citas = [];
  for (const j of jugadores) { j.val = Object.fromEntries(STATS.map((s) => [s, j.js.map((g) => statOf('basketball', s, g.stats))])); j.js.forEach((g, i) => { if (van.includes(g.season) && g.minutes > 0) citas.push({ j, i, g, t: Date.parse(g.date) }); }); }
  citas.sort((a, b) => a.t - b.t);
  const out = []; let dia = null;
  for (const { j, i, g, t } of citas) {
    const d = Math.floor((t - 9 * 3_600_000) / DIA); if (d !== dia) { dia = d; R?.hasta(d * DIA + 9 * 3_600_000); }
    let fin = i + 1; while (fin < j.js.length && j.js[fin].season >= g.season - 1) fin++;
    const prev = j.js.slice(i + 1, fin), mins = prev.slice(0, 10).map((x) => x.minutes ?? 0); if (prev.length < MIN_GAMES || media(mins) < minimo) continue;
    const cita = { prev, g, pid: j.pid, pos: pos.get(j.pid) ?? null, t, vals: {} };
    for (const s of STATS) {
      const final = j.val[s][i]; if (final == null) continue;
      const kind = kindDe(s), xs = j.val[s].slice(i + 1, fin), vs = xs.filter((v) => v != null); if (vs.length < MIN_GAMES || !vs.some((v) => v > 0)) continue;
      cita.vals[s] = vs;
      const c = media(vs), var1 = vs.reduce((a, x) => a + (x - c) ** 2, 0) / (vs.length - 1);
      const m20 = media(vs.slice(0, 20)), f = cfg?.stats.includes(s) ? oppFactor(R.de(String(g.opp?.id), s, t), m20, cfg) : 1;
      const { mean: M, variance: V, line: L, pOver: p } = statLine(s, kind, 'basketball', prev, (x) => valor(s, x), { league: liga, f, start: g.date });
      if (p < 1 - MAX_P || p > MAX_P) continue;
      out.push({ g: g.eventId, season: g.season, t, pid: j.pid, s, kind, var1, f, m20, M, V, L, p, y: final, cita });
    }
  }
  return out;
}
export const lineasDe = (r) => (r.ls ??= [...new Set(ESCALERA.map((k) => Math.max(0.5, Math.floor(r.L * k) + 0.5)))]);
const ll = (p, si) => -Math.log(Math.max(EPS, si ? p : 1 - p));

/** Diferencia media (variante − publicada) con error agrupado por partido. f(r, L) → P(Más de L). modo: 'propia' | 'escalera'. */
export function mide(rs, f, base = (r, L) => (L === r.L ? r.p : propOver(r.kind, r.M, r.V, L)), modo = 'escalera') {
  const por = new Map(); let n = 0, tot = 0;
  for (const r of rs) for (const L of modo === 'propia' ? [r.L] : lineasDe(r)) {
    const b = base(r, L), d = ll(f(r, L), r.y > L) - ll(b, r.y > L), c = por.get(r.g) ?? [0, 0];
    c[0] += d; c[1]++; por.set(r.g, c); n++; tot += d;
  }
  const m = tot / n, G = por.size; let s2 = 0; for (const [d, k] of por.values()) s2 += (d - m * k) ** 2;
  const se = Math.sqrt(s2 * G / (G - 1)) / n;
  return { n, partidos: G, d: m, se, z: m / se };
}
/** Error de calibración en deciles. */
export function ece(rs, f, modo = 'escalera') {
  const b = Array.from({ length: 10 }, () => [0, 0, 0]);
  for (const r of rs) for (const L of modo === 'propia' ? [r.L] : lineasDe(r)) { const p = f(r, L), c = b[Math.min(9, Math.floor(p * 10))]; c[0]++; c[1] += p; c[2] += r.y > L; }
  const n = b.reduce((s, c) => s + c[0], 0); return b.reduce((s, c) => s + Math.abs(c[1] - c[2]), 0) / n;
}
/**
 * Toda la curva, no solo la línea: CRPS (error de la distribución completa, en unidades de la estadística) y dónde cae lo que pasó
 * dentro de lo que dijimos, en diez cajones que deberían llevar 10 % cada uno (un conteo ocupa un escalón: se reparte entre los cajones
 * que toca, en proporción).
 */
export function curva(rs, f) {
  const cajas = Array(10).fill(0); let crps = 0;
  for (const r of rs) {
    let antes = 0; // P(≤ k − 1)
    const tope = Math.max(r.y + 1, Math.ceil(r.M + 5 * Math.sqrt(r.V)));
    for (let k = 0; k <= tope; k++) {
      const F = 1 - f(r, k + 0.5); crps += (F - (r.y <= k ? 1 : 0)) ** 2;
      if (k === r.y) { const ancho = Math.max(F - antes, 1e-9); for (let b = Math.floor(10 * antes); b < 10 && b / 10 < antes + ancho; b++) cajas[b] += Math.max(0, Math.min((b + 1) / 10, antes + ancho) - Math.max(b / 10, antes)) / ancho; }
      antes = F;
    }
  }
  return { n: rs.length, crps: crps / rs.length, cajas: cajas.map((c) => c / rs.length) };
}
// Lo que se publicaba hasta el 2026-12-27 (PROP_V 1): normal sin asimetría, conteos con ×0.7 parejo, sin encoger la varianza,
// minutos siempre a un cuarto y sin regreso. Para ver cuánto se ganó.
const MEZCLA1 = { normal: [0.2, 0.2, 0.3, 0.3, 0.98], count: [0.1, 0.2, 0.2, 0.5, 0.99] };
export function anterior(liga) {
  return (r, L) => {
    const q = (r.v1 ??= (() => {
      const vs = r.cita.vals[r.s], w = MEZCLA1[r.kind], mins = r.cita.prev.filter((g) => valor(r.s, g) != null && g.minutes > 0), t = (k) => mins.reduce((s, g) => s + k(g), 0);
      const m1 = w[0] * media(vs.slice(0, 5)) + w[1] * media(vs.slice(0, 10)) + w[2] * media(vs.slice(0, 20)) + w[3] * media(vs);
      const m2 = media(mins.slice(0, 3).map((g) => g.minutes)) * t((g) => valor(r.s, g)) / t((g) => g.minutes);
      return { m: (liga === 'nba' ? 0.75 * m1 + 0.25 * m2 : m1) * w[4] * r.f, v: r.var1 * (r.kind === 'normal' ? r.f * r.f : 0.7 * r.f) };
    })());
    if (r.kind === 'count') return propOver('count', q.m, q.v, L);
    return Math.min(0.99, Math.max(0.01, normalOver(q.m, Math.max(1, Math.sqrt(q.v)), L)));
  };
}
export const publicada = (r, L) => (L === r.L ? r.p : propOver(r.kind, r.M, r.V, L));
/** La puerta de la segunda etapa para una lista de { nombre, f, de(r) }: ajuste y prueba, propia y escalera, ECE y Holm. */
export function puerta(rs, variantes, { log = console.log } = {}) {
  const ult = rs.reduce((m, r) => Math.max(m, r.season), 0), res = variantes.map(({ nombre, f, de = () => true }) => {
    const [a, b] = [rs.filter((r) => r.season < ult && de(r)), rs.filter((r) => r.season === ult && de(r))], x = { nombre };
    for (const [k, q, modo] of [['ajuste', a, 'escalera'], ['prueba', b, 'escalera'], ['ajusteP', a, 'propia'], ['pruebaP', b, 'propia']]) x[k] = mide(q, f, undefined, modo);
    x.ece = ece(b, f) - ece(b, publicada);
    x.peor = Math.max(...STATS.map((s) => { const q = b.filter((r) => r.s === s); return q.length ? mide(q, f, undefined, 'escalera').d : -1; }));
    return x;
  });
  const h = holm(res.map((x) => dosColas(x.prueba.z)));
  res.forEach((x, i) => { x.holm = h[i]; x.entra = x.ajuste.d < 0 && x.prueba.z <= -2.5 && h[i] && x.pruebaP.d <= 0.001 && x.ajusteP.d <= 0.001 && x.ece <= 0.005 && x.peor <= 0.001;
    const t = (r) => `${(1e4 * r.d).toFixed(1)}±${(1e4 * r.se).toFixed(1)}`; log(`${x.entra ? 'ENTRA ' : '      '}${x.nombre.padEnd(34)} escalera ajuste ${t(x.ajuste)} prueba ${t(x.prueba)} z ${x.prueba.z.toFixed(1)} | propia ${t(x.ajusteP)} / ${t(x.pruebaP)} | ece ${(1e4 * x.ece).toFixed(0)} peor ${(1e4 * x.peor).toFixed(1)} n ${x.prueba.n} (${x.prueba.partidos})`); });
  return res;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const liga = process.argv.find((a) => a.startsWith('--liga='))?.slice(7) ?? 'nba', { logs, pos } = await bajar(liga, { red: process.argv.includes('--red') });
  console.log(`${liga}: ${logs.size} jugadores`);
  if (!logs.size) { console.log('Sin game logs guardados: corre con --red.'); process.exit(0); }
  const rs = filas(logs, { pos, liga }), antes = anterior(liga), ult = rs.reduce((m, r) => Math.max(m, r.season), 0), t = (x) => `${(1e4 * x.d).toFixed(1)}±${(1e4 * x.se).toFixed(1)} (z ${x.z.toFixed(1)})`;
  console.log(`${rs.length} líneas. Publicado hoy menos lo de antes (log-loss × 10 000; negativo = mejor), en la escalera y en la línea propia; calibración antes → hoy`);
  for (const [nombre, q] of [['ajuste', rs.filter((r) => r.season < ult)], ['prueba', rs.filter((r) => r.season === ult)]]) {
    if (!q.length) continue;
    console.log(`${nombre} todo: ${t(mide(q, publicada, antes))} · propia ${t(mide(q, publicada, antes, 'propia'))} · ece ${ece(q, antes).toFixed(4)} → ${ece(q, publicada).toFixed(4)}`);
    if (process.argv.includes('--curva')) for (const s of STATS) {
      const x = q.filter((r) => r.s === s).filter((_, i) => i % 12 === 0); if (!x.length) continue;
      const [c, v] = [curva(x, publicada), curva(x, antes)];
      console.log(`  ${s.padEnd(4)} error de la curva ${v.crps.toFixed(3)} → ${c.crps.toFixed(3)} · cajones ${c.cajas.map((k) => Math.round(100 * k)).join(' ')} (n ${c.n})`);
    }
    for (const s of STATS) { const x = q.filter((r) => r.s === s); if (x.length) console.log(`  ${s.padEnd(4)} ${t(mide(x, publicada, antes))} · dijo ${media(x.map((r) => r.p)).toFixed(3)} salió ${media(x.map((r) => Number(r.y > r.L))).toFixed(3)} (n ${x.length})`); }
  }
}

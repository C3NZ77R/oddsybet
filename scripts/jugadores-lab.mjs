// Laboratorio de jugadores de básquet: rehace cada partido con lo que se sabía antes de jugarlo y la misma cuenta que publica
// lib/props.mjs (medias por ventanas, minutos, rival y varianza), y compara variantes contra ella. La muestra son los game
// logs de las plantillas de hoy (.cache/espn; con --red baja los que falten, de a dos). Ajuste: NBA 2025-26; prueba: 2026-27.
// Cada variante se mide en la línea propia y en una escalera de líneas alrededor (lo que la persona ve al mover la línea),
// con log-loss pareado y el error agrupado por partido. Puerta: mejora en las dos ventanas, z ≤ −2.5 en la prueba y Holm.
// Uso: node scripts/jugadores-lab.mjs [--red] [--liga=wnba]
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getGamelog, getRoster, fetchJson, mapLimit } from '../lib/espn.mjs';
import { oppFactor, twoStepMean, played, MINUTES_MIX, OPP } from '../lib/props.mjs';
import { STATS as TODAS, statOf } from '../public/stats.js';
import { bookLine, propMean, propOver, MAX_P, MIN_GAMES, NORMAL, PROP_BIAS, PROP_VAR } from '../public/betmath.js';
import { politeFetch } from './backtest.mjs';
import { holm, dosColas } from '../lib/pruebas.mjs';

const CACHE = fileURLToPath(new URL('../.cache/espn/', import.meta.url)), DIA = 86_400_000, EPS = 1e-12;
export const STATS = TODAS.basketball.filter((d) => d.market && !d.binary).map((d) => d.key);
export const kindDe = (s) => (NORMAL.has(s) ? 'normal' : 'count');
const media = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
export const ESCALERA = [0.6, 0.8, 1, 1.25, 1.6]; // veces la línea propia, a la media línea más cercana

/** Game logs de la liga: Map id → partidos (del más nuevo al más viejo), y la posición de cada uno. */
export async function bajar(liga = 'nba', { red = false, temporadas = 3 } = {}) {
  const real = globalThis.fetch, polite = politeFetch(red ? real : async () => new Response('{}', { status: 504 }), { dir: CACHE, timeoutMs: 20_000 });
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

/** Una fila por jugador de rotación, partido y estadística, con lo publicado (m, v, f, L, p) y sus partidos previos. */
export function filas(logs, { pos = new Map(), liga = 'nba', minimo = 16, temporadas = null } = {}) {
  const jugadores = [...logs].map(([pid, gs]) => ({ pid, js: gs.filter(played).sort((a, b) => b.date.localeCompare(a.date)) }));
  const ult = jugadores.reduce((m, j) => j.js.reduce((x, g) => Math.max(x, g.season), m), 0), van = temporadas ?? [ult - 1, ult], cfg = OPP[liga] ?? null, mezcla = MINUTES_MIX[liga] ?? 0;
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
      const bias = PROP_BIAS.basketball[kind], c = media(vs), var1 = vs.reduce((a, x) => a + (x - c) ** 2, 0) / (vs.length - 1), v = PROP_VAR.basketball[kind] * var1;
      const dos = mezcla ? twoStepMean(prev.map((x, k) => [xs[k], x.minutes]).filter((p) => p[0] != null && p[1] > 0)) : null, m1 = propMean(vs, kind, 'basketball'), m = dos == null ? m1 : (1 - mezcla) * m1 + mezcla * bias * dos;
      const m20 = media(vs.slice(0, 20)), f = cfg?.stats.includes(s) ? oppFactor(R.de(String(g.opp?.id), s, t), m20, cfg) : 1, M = m * f, V = v * (kind === 'normal' ? f * f : f), L = bookLine(kind, M, V), p = propOver(kind, M, V, L);
      if (p < 1 - MAX_P || p > MAX_P) continue;
      out.push({ g: g.eventId, season: g.season, t, pid: j.pid, s, kind, m, v, var1, f, m20, M, V, L, p, y: final, cita });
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
    const k = `${r.s}|${L}`, b = (r.base ??= {})[k] ??= base(r, L), d = ll(f(r, L), r.y > L) - ll(b, r.y > L), c = por.get(r.g) ?? [0, 0];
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

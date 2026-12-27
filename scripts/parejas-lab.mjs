// Dos jugadores del mismo partido: ¿salen juntos más (o menos) de lo que da multiplicar? Idea 38 de mercado. Sin red.
// Uso: node scripts/parejas-lab.mjs props.json   filas [liga, partido, inicio, jugador, equipo, rival, stat, tipo, línea, p, media, varianza, muestra, estado, final].
// La relación ρ (cópula gaussiana) sale de los partidos anteriores y se encoge: con pocos partidos juntos, casi se multiplica.
import { readFile } from 'node:fs/promises';
import { dosVentanas, pareada } from '../lib/pruebas.mjs';
import { ll } from './mercado-lab.mjs';
import { anota } from './examen.mjs';

const PAR = [['pts', 'pts'], ['pts', 'ast'], ['reb', 'reb'], ['ast', 'ast'], ['3pm', 'ast'], ['reb', 'pts']], PRIOR = 40; // partidos imaginarios con ρ 0
const phi = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
const Phi = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), q = phi(x) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x > 0 ? 1 - q : q; };
const inversa = (p) => { let lo = -6, hi = 6; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (Phi(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; };
/** P(los dos) con ρ: P(a)·P(b) más la integral de la densidad doble de 0 a ρ (Simpson). */
export function juntos(p, q, rho) {
  const a = inversa(p), b = inversa(q), f = (r) => Math.exp(-(a * a - 2 * r * a * b + b * b) / (2 * (1 - r * r))) / (2 * Math.PI * Math.sqrt(1 - r * r)), n = 8, h = rho / n;
  let s = f(0) + f(rho);
  for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(i * h);
  return Math.min(0.999, Math.max(0.001, p * q + (s * h) / 3));
}

if (process.argv[1]?.endsWith('parejas-lab.mjs')) {
  const filas = JSON.parse(await readFile(process.argv[2], 'utf8')).map((x) => (typeof x === 'string' ? JSON.parse(x) : x))
    .map(([, g, t, jugador, equipo, , stat, , linea, p, media, v, , , final]) => ({ g, t, jugador, equipo, stat, p: Number(p), y: Number(final) > Number(linea), z: (Number(final) - Number(media)) / Math.sqrt(Number(v)) })).filter((r) => r.p > 0.03 && r.p < 0.97);
  const hechas = [], ts = [...new Map(filas.map((r) => [r.g, r.t])).values()].sort((a, b) => a - b), corte = ts[ts.length >> 1];
  for (const mismo of [true, false]) for (const [a, b] of PAR) {
    const v = [];
    for (const gs of Map.groupBy(filas, (r) => r.g).values()) for (const x of gs) for (const y of gs) if (x.stat === a && y.stat === b && x.jugador !== y.jugador && (x.equipo === y.equipo) === mismo && (a !== b || x.jugador < y.jugador)) v.push({ g: x.g, t: x.t, p: x.p, q: y.p, y: x.y && y.y, c: x.z * y.z });
    const rhoDe = (xs) => { const G = new Set(xs.map((r) => r.g)).size; return G ? (xs.reduce((s, r) => s + r.c, 0) / xs.length) * (G / (G + PRIOR)) : 0; };
    const antes = v.filter((r) => r.t < corte), rho = Math.max(-0.5, Math.min(0.5, rhoDe(antes))), cr = pareada(v.map((r) => ({ g: r.g, d: r.c }))), mercado = `NBA, ${mismo ? 'compañeros' : 'rivales'}: ${a} y ${b}`;
    const r = dosVentanas(v.map((x) => ({ g: x.g, t: x.t, d: ll(juntos(x.p, x.q, rho), x.y) - ll(x.p * x.q, x.y) })), corte), pc = (f) => (100 * v.reduce((s, x) => s + f(x), 0) / v.length).toFixed(1);
    console.log(`38 ${mercado}: ${v.length} parejas de ${cr.grupos} partidos; relación ${cr.d.toFixed(3)} ± ${cr.se.toFixed(3)}; multiplicar da ${pc((x) => x.p * x.q)} y salió ${pc((x) => +x.y)}; con ρ ${rho.toFixed(3)} la prueba ${r.prueba.d.toFixed(4)} ± ${r.prueba.se.toFixed(4)} (z ${r.prueba.z})`);
    hechas.push({ idea: 38, que: 'relación entre jugadores del mismo partido', mercado, medida: 'log-loss', ...r });
  }
  await anota('mercado', hechas);
}

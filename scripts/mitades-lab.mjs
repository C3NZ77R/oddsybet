// ¿Están bien los números de los dos tiempos (lib/mitades.mjs)? Descanso, descanso/final, quién marca primero y quién gana algún tiempo, con lo
// que la app habría publicado antes de cada partido. Para el descanso/final, contra multiplicar los dos como si no tuvieran que ver.
// Uso: node scripts/mitades-lab.mjs --datos partidos.json   (el archivo que deja scripts/live-futbol-lab.mjs en .cache/live-futbol.json)
import { readFileSync } from 'node:fs';
import { celdasFutbol } from '../lib/conjunta.mjs';
import { impliedPoisson } from '../lib/book.mjs';
import { mitades, PRIMERA } from '../lib/mitades.mjs';
import { zPorGrupo } from '../lib/pruebas.mjs';

const i = process.argv.indexOf('--datos'), partidos = JSON.parse(readFileSync(i > 0 ? process.argv[i + 1] : '.cache/live-futbol.json', 'utf8'));
const ll = (p) => -Math.log(Math.max(1e-9, p)), media = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length, pct = (x) => (100 * x).toFixed(1);
const quien = (a, b) => (a > b ? 'local' : a < b ? 'visitante' : 'empate');
for (const [n, gs] of [['2025', partidos.filter((g) => g.d < '2026')], ['2026', partidos.filter((g) => g.d >= '2026')]]) {
  const goles = gs.flatMap((g) => g.goals), filas = gs.map((g) => {
    const { lh, la } = impliedPoisson({ ml: [g.antes.local, g.antes.empate, g.antes.visitante], total: { line: 2.5, p: g.antes.mas25 } }), m = mitades(celdasFutbol(lh, la));
    const [h1, a1] = [true, false].map((h) => g.goals.filter((x) => x.h === h && x.t <= 45).length), t = [...g.goals].sort((x, y) => x.t - y.t), empatados = t.length > 1 && t[0].t === t[1].t && t[0].h !== t[1].h;
    return { g, m, descanso: quien(h1, a1), segundo: quien(g.hs - h1, g.as - a1), fin: quien(g.hs, g.as), primero: empatados ? null : !t.length ? 'nadie' : t[0].h ? 'local' : 'visitante', antes: h1 + a1 };
  });
  console.log(n + ':', gs.length, 'partidos. Goles antes del descanso', pct(media(goles.map((x) => (x.t <= 45 ? 1 : 0)))), '% (usamos', pct(PRIMERA) + ')');
  const tabla = (nombre, claves, p, si) => { const xs = filas.filter((f) => si(f) != null); console.log('  ' + nombre + ':', claves.map((k) => k + ' ' + pct(media(xs.map((f) => p(f)[k]))) + '→' + pct(media(xs.map((f) => (si(f) === k ? 1 : 0))))).join(' · ')); };
  tabla('descanso', ['local', 'empate', 'visitante'], (f) => f.m.descanso, (f) => f.descanso);
  tabla('marca primero', ['local', 'visitante', 'nadie'], (f) => f.m.primero, (f) => f.primero);
  tabla('descanso/final', Object.keys(filas[0].m.descansoFinal), (f) => f.m.descansoFinal, (f) => f.descanso + '/' + f.fin);
  for (const l of ['local', 'visitante']) console.log('  gana algún tiempo', l + ':', pct(media(filas.map((f) => f.m.algunTiempo[l]))) + '→' + pct(media(filas.map((f) => (f.descanso === l || f.segundo === l ? 1 : 0)))));
  for (const l of [0.5, 1.5]) console.log('  más de', l, 'al descanso:', pct(media(filas.map((f) => f.m.masDescanso[l]))) + '→' + pct(media(filas.map((f) => (f.antes > l ? 1 : 0)))));
  // Contra multiplicar descanso y final; y contra decir siempre lo de la liga (lo que salió en 2025).
  const d = filas.map((f) => { const k = f.descanso + '/' + f.fin, x = ll(f.m.descansoFinal[k]) - ll(f.m.descanso[f.descanso] * f.g.antes[f.fin]); return { g: f.g.id, d: x, v: x * x }; });
  console.log('  descanso/final, log-loss:', media(filas.map((f) => ll(f.m.descansoFinal[f.descanso + '/' + f.fin]))).toFixed(4), 'contra', media(filas.map((f) => ll(f.m.descanso[f.descanso] * f.g.antes[f.fin]))).toFixed(4), 'de multiplicar, z', zPorGrupo(d).toFixed(1));
  const cajas = new Map(); for (const f of filas) for (const [k, p] of Object.entries(f.m.descansoFinal)) { const b = Math.min(9, Math.floor(p * 20)), c = cajas.get(b) ?? cajas.set(b, [0, 0, 0]).get(b); c[0]++; c[1] += p; c[2] += k === f.descanso + '/' + f.fin ? 1 : 0; }
  console.log('  calibración del descanso/final:', [...cajas].sort((a, b) => a[0] - b[0]).map(([, [c, p, s]]) => pct(p / c) + '→' + pct(s / c) + ' (' + c + ')').join(' '));
  console.log('  1X2 de los finales contra el publicado:', pct(media(filas.map((f) => Math.max(...['local', 'empate', 'visitante'].map((k) => Math.abs(Object.entries(f.m.descansoFinal).reduce((s, [x, p]) => (x.endsWith('/' + k) ? s + p : s), 0) - f.g.antes[k])))))), 'puntos de diferencia media');
}

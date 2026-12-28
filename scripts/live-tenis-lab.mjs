// ¿Cuánto acierta la probabilidad del tenis en vivo (probEnVivo de lib/tennis-vivo.mjs) al terminar cada set, y cuánto suma que los sets
// jugados cambien lo que se espera del resto? Parte de la p que publicaba la app ese día (Elo del día anterior y la pendiente aprendida
// hasta esa semana). No se ajustó nada: 2025 y 2026 son las dos de prueba. z agrupada por partido. Datos del repositorio, sin red.
// Uso: node scripts/live-tenis-lab.mjs [atp|wta]   (cerca de un minuto por circuito)
import { eloSnapshot, eloStep, finished, matchProb, offlineForm, setDone, shapeOf, shortSets, uniqueById } from '../lib/tennis.mjs';
import { walkSlope } from '../lib/tennis-slope.mjs';
import { probEnVivo } from '../lib/tennis-vivo.mjs';
import { zPorGrupo } from '../lib/pruebas.mjs';

const DESDE = Date.parse('2025-01-01'), MIN = 5; // con menos partidos previos la app no publica
const L = (p, y) => -Math.log(Math.max(1e-9, y ? p : 1 - p));
const media = (R, f) => R.reduce((s, r) => s + f(r), 0) / R.length;
const ece = (R, k) => { const c = Array.from({ length: 10 }, () => [0, 0]); for (const r of R) { const b = c[Math.min(9, Math.floor(r[k] * 10))]; b[0] += r[k]; b[1] += r.y; } return c.reduce((s, b) => s + Math.abs(b[0] - b[1]), 0) / R.length; };

for (const tour of process.argv[2] ? [process.argv[2]] : ['atp', 'wta']) {
  const elo = new Map(), previas = [];
  for (const m of finished(uniqueById([...eloSnapshot(tour), ...offlineForm(tour).singles]))) {
    if (m.a?.id && m.b?.id && m.sets?.length && Math.min(elo.get(m.a.id)?.n ?? 0, elo.get(m.b.id)?.n ?? 0) >= MIN) previas.push({ m, p: matchProb(elo, m.a.id, m.b.id, m.surface), t: Date.parse(m.date), y: m.winner === 'a' ? 1 : 0 });
    eloStep(elo, m);
  }
  const filas = [];
  for (const { m, p, y } of walkSlope(previas, DESDE)) {
    if (m.retired || shortSets(m) || !m.sets.every((s) => setDone(s))) continue;
    for (let k = 1; k < m.sets.length; k++) {
      const o = { sets: m.sets.slice(0, k).map((s) => [s[0], s[1]]), bestOf: m.bestOf, league: tour }, x = probEnVivo(p, o), fijo = probEnVivo(p, { ...o, forma: { ...shapeOf(tour, m.bestOf), sigma: 0 } }); // fijo: cada set, igual al anterior
      if (x) filas.push({ id: m.id, d: m.date, y, previa: p, fijo: fijo.p, vivo: x.p });
    }
  }
  for (const [n, f] of [['2025', (r) => r.d < '2026'], ['2026', (r) => r.d >= '2026']]) {
    const R = filas.filter(f), z = (a, b) => zPorGrupo(R.map((r) => ({ g: r.id, d: L(r[a], r.y) - L(r[b], r.y), v: 0 }))).toFixed(2);
    console.log(tour + ' ' + n + ' (' + R.length + ' cortes): ' + ['previa', 'fijo', 'vivo'].map((k) => k + ' ' + media(R, (r) => L(r[k], r.y)).toFixed(4) + ' (ECE ' + ece(R, k).toFixed(3) + ')').join(' · ') + ' · z marcador ' + z('fijo', 'previa') + ', aprender de los sets ' + z('vivo', 'fijo'));
  }
}

// Los dos tiempos de un partido de fútbol: descanso y final, quién marca primero, quién gana algún tiempo. Todo sale de los mismos finales
// posibles que ya publicamos (celdasDe en lib/conjunta.mjs), así que nunca contradice al ganador ni al total. No hace falta jugarlo
// 10.000 veces: con el resultado final fijo, cada gol cae en el primer tiempo con probabilidad PRIMERA y la cuenta es exacta (menos de 1 ms).
// Medido con lo que habríamos dicho antes de cada partido (scripts/mitades-lab.mjs, 2.130 de 2025 y 2.064 de 2026): gana el local al descanso
// 33.1 → 34.4 %, marca primero 50.6 → 52.4, gana algún tiempo 56.0 → 58.7, más de medio gol al descanso 69.4 → 70.9; las nueve opciones de
// descanso/final quedan a menos de 2 puntos (log-loss 1.876 contra 2.039 de multiplicar descanso y final, z −12).
import { scoringShare } from '../public/live.js';
import { celdasDe } from './conjunta.mjs';
import { PRIMER_TIEMPO } from './soccer-tune.mjs';

export const PRIMERA = scoringShare('soccer', 0.5); // la curva de goles de la app: 44,5 % antes del descanso
const binomial = (n, p) => { const out = [(1 - p) ** n]; for (let k = 1; k <= n; k++) out[k] = (out[k - 1] * (n - k + 1) * p) / (k * (1 - p)); return out; };
const LADO = ['visitante', 'empate', 'local'], quien = (a, b) => LADO[Math.sign(a - b) + 1];

/** Lo mismo desde los mercados publicados de un partido ({ key, opciones: [{ p, linea }] }), con la parte de goles de su torneo. Quién marca primero
 *  y los goles del primer tiempo, si ya son un mercado, van con su número: la misma pregunta no puede tener dos respuestas. null si falta el 1X2 o el total. */
export function mitadesDe(liga, mercados) {
  const m = mitades(celdasDe('soccer', liga, mercados), { primera: PRIMER_TIEMPO[liga] ?? PRIMERA }); if (!m) return null;
  const gol = mercados.find((x) => x.key === 'first_goal')?.opciones; if (gol?.length === 3) m.primero = { local: gol[0].p, visitante: gol[2].p, nadie: gol[1].p };
  for (const x of mercados) if (x.key === 'ou_t1' && x.opciones[0].linea in m.masDescanso) m.masDescanso[x.opciones[0].linea] = x.opciones[0].p;
  return m;
}

/** celdas: [goles local, goles visita, p] de todo el partido. → { descanso, segundo, descansoFinal: { 'local/empate': p… }, primero, algunTiempo, masDescanso } o null. */
export function mitades(celdas, { primera = PRIMERA } = {}) {
  const total = celdas.reduce((s, c) => s + c[2], 0); if (!(total > 0)) return null;
  const tres = () => ({ local: 0, empate: 0, visitante: 0 }), out = { descanso: tres(), segundo: tres(), descansoFinal: {}, primero: { local: 0, visitante: 0, nadie: 0 }, algunTiempo: { local: 0, visitante: 0 }, masDescanso: { 0.5: 0, 1.5: 0 } };
  for (const d of ['local', 'empate', 'visitante']) for (const f of ['local', 'empate', 'visitante']) out.descansoFinal[d + '/' + f] = 0;
  for (const [i, j, pp] of celdas) {
    const p = pp / total, ph = binomial(i, primera), pa = binomial(j, primera), fin = quien(i, j);
    if (i + j) { out.primero.local += (p * i) / (i + j); out.primero.visitante += (p * j) / (i + j); } else out.primero.nadie += p; // con el final fijo, cualquier orden de goles es igual de probable
    for (let a = 0; a <= i; a++) for (let b = 0; b <= j; b++) {
      const q = p * ph[a] * pa[b], d = quien(a, b), s = quien(i - a, j - b);
      out.descanso[d] += q; out.segundo[s] += q; out.descansoFinal[d + '/' + fin] += q;
      for (const l of ['local', 'visitante']) if (d === l || s === l) out.algunTiempo[l] += q;
      for (const l of [0.5, 1.5]) if (a + b > l) out.masDescanso[l] += q;
    }
  }
  return out;
}

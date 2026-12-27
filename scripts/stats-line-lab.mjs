// Examen de «mezclar nuestros córners y tarjetas con la línea de la casa» (en los goles manda la casa; en los conteos vamos
// solos). Está escrito antes de tener los datos: Betano no trae estas líneas en la página de la liga, hay que abrir cada
// partido, y eso no se lee todavía.
//
// Uso: node scripts/stats-line-lab.mjs lineas.json [--peso 0.5]
// lineas.json: [{ game: 'epl:401878735', date, stat: 'corners', line: 9.5, over: 1.85, under: 1.95, p, total }], con la última
// cuota leída antes del partido, p = nuestra P(Más) en esa línea congelada a la misma hora y total = lo que salió.
//
// Regla (fijada aquí, sin mirar nada): entra si con 200 partidos o más la mezcla mitad y mitad le gana en log-loss al modelo
// solo con z ≤ −2.5 por partido, y no es peor que la casa sola. Si la casa sola gana, se usa la casa.
import { readFileSync } from 'node:fs';
import { fairPower } from '../lib/book.mjs';
import { zPorGrupo } from '../lib/pruebas.mjs';

export const MIN_PARTIDOS = 200, Z = -2.5;
const nl = (p, y) => -Math.log(Math.max(1e-9, y ? p : 1 - p));
const logit = (p) => Math.log(p / (1 - p));
/** Mezcla en log-cuotas: peso 1 = la casa. */
export const mezcla = (p, casa, peso = 0.5) => 1 / (1 + Math.exp(-(peso * logit(casa) + (1 - peso) * logit(p))));

// → por estadística: { stat, n, partidos, modelo, casa, mezcla (log-loss), contraModelo, contraCasa: { d, z }, entra }
export function examen(filas, { peso = 0.5 } = {}) {
  const por = new Map();
  for (const f of filas) {
    if (!(f.over > 1 && f.under > 1 && f.p > 0 && f.p < 1) || !Number.isFinite(f.total) || f.total === f.line) continue; // justo en la línea: se devuelve
    const y = f.total > f.line, casa = fairPower([f.over, f.under])[0];
    (por.get(f.stat) ?? por.set(f.stat, []).get(f.stat)).push({ g: f.game, modelo: nl(f.p, y), casa: nl(casa, y), mezcla: nl(mezcla(f.p, casa, peso), y) });
  }
  return [...por].map(([stat, xs]) => {
    const media = (k) => xs.reduce((s, x) => s + x[k], 0) / xs.length, partidos = new Set(xs.map((x) => x.g)).size;
    const contra = (k) => ({ d: media('mezcla') - media(k), z: zPorGrupo(xs.map((x) => ({ g: x.g, d: x.mezcla - x[k], v: 0 }))) });
    const contraModelo = contra('modelo'), contraCasa = contra('casa');
    return { stat, n: xs.length, partidos, modelo: media('modelo'), casa: media('casa'), mezcla: media('mezcla'), contraModelo, contraCasa,
      entra: partidos >= MIN_PARTIDOS && contraModelo.z <= Z && contraCasa.d <= 0 };
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2), i = args.indexOf('--peso'), peso = i < 0 ? 0.5 : Number(args[i + 1]);
  const f4 = (x) => x.toFixed(4);
  for (const r of examen(JSON.parse(readFileSync(args[0], 'utf8')), { peso })) {
    console.log(`${r.stat}: ${r.n} líneas de ${r.partidos} partidos · log-loss modelo ${f4(r.modelo)}, casa ${f4(r.casa)}, mezcla ${f4(r.mezcla)} · contra el modelo z ${r.contraModelo.z?.toFixed(2)} · ${r.entra ? 'ENTRA' : r.partidos < MIN_PARTIDOS ? `faltan ${MIN_PARTIDOS - r.partidos} partidos` : 'no entra'}`);
  }
}

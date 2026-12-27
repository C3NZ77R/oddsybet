// Punto de partida de cada equipo en los ratings de fútbol: a mitad de camino entre la media de la liga y su nivel de hace
// dos temporadas (la anterior ya entra en el historial). Sin esto todos arrancaban iguales y los grandes tardaban meses en
// separarse. Niveles en data/soccer-prior.json (scripts/soccer-snapshot.mjs); quien no jugó esa temporada sigue como antes.
// Siete torneos, 1X2 sin línea y ratings de antes de cada partido (log-loss, negativo = mejora): ajuste 2018–2021
// −0.0016 ± 0.0004 (n 8 977), prueba 2022–2023 −0.0014 ± 0.0004 (n 4 727), 2024–2025 −0.0014 ± 0.0006, 2026 −0.0024 ± 0.0011;
// marcador exacto en la prueba −0.0016 ± 0.0005 y Más de 2.5 sin cambio. CONSERVA: cuánto del nivel viejo queda.
import { readFileSync } from 'node:fs';

export const CONSERVA = 0.5;
export const MAX_HUECO = 200 * 86_400_000; // del último partido de aquel nivel al primero del historial: más, el archivo está viejo
let archivo = null;
const cargar = () => {
  if (!archivo) try { archivo = JSON.parse(readFileSync(new URL('../data/soccer-prior.json', import.meta.url), 'utf8')).ligas; } catch { archivo = {}; }
  return archivo;
};

// centers para ratingsFromResults (id → { gf, ga } en múltiplos de la media) o null si no hay nivel que sirva.
// results: el historial de la liga (temporada vigente y anterior). Los niveles son de antes de que empiece: no ven el futuro.
export function puntoDePartida(league, results, niveles = cargar()) {
  const lista = niveles?.[league];
  if (!lista?.length || !results.length) return null;
  const ini = results.reduce((m, r) => Math.min(m, Date.parse(r.date)), Infinity);
  const n = lista.filter((x) => Date.parse(x.hasta) < ini && ini - Date.parse(x.hasta) < MAX_HUECO).sort((a, b) => b.hasta.localeCompare(a.hasta))[0];
  return n ? (id) => { const t = n.teams[id]; return t && { gf: 1 + CONSERVA * (t[0] - 1), ga: 1 + CONSERVA * (t[1] - 1) }; } : null;
}

// Fútbol: la media de cada estadística de un jugador. La del game log sola es ruido (un delantero con 3 goles en 8 partidos no
// marca 0,38 por partido); aquí se acerca a lo normal de su posición y se mueve con lo que se sabe de hoy: los goles que se
// esperan de su equipo, las faltas que atrae o comete el rival y, con la alineación publicada, si arranca o va al banco.
// Laboratorio: Premier, LaLiga y Liga BetPlay, cada jugador que entró a la cancha con lo jugado antes. Todo se eligió en la
// temporada 2024 y se midió en la 2025 (unas 30 000 filas) y en lo jugado de la 2026. Log-loss por línea contra lo que había
// (solo la media del game log), error por partido y por semana:
//                      2025 (prueba)              2026
//   remates            −0.0104 ± 0.0007           −0.0120 ± 0.0011
//   al arco            −0.0143 ± 0.0009           −0.0176 ± 0.0011
//   goles              −0.0158 ± 0.0010           −0.0157 ± 0.0016
//   asistencias        −0.0211 ± 0.0012           −0.0203 ± 0.0018
//   faltas cometidas   −0.0117 ± 0.0007           −0.0121 ± 0.0011
//   faltas recibidas   −0.0091 ± 0.0006           −0.0100 ± 0.0008
//   tarjeta amarilla   −0.0062 ± 0.0007           −0.0049 ± 0.0009
// y lo dicho queda más cerca de lo que pasa (error de calibración de remates 5.2 → 2.6 puntos, de goles 3.6 → 1.3). Con la
// alineación publicada mejora otro tanto: remates −0.0176 ± 0.0010 y faltas −0.0207 ± 0.0012 sobre lo anterior.
// No pasaron la prueba y quedaron por fuera: remates según lo que concede el rival (con los goles esperados ya puestos),
// asistencias según los goles esperados (−0,0007 ± 0,0003), tarjetas según las que saca el rival, sumarle al que cobra los
// penales (−0,0091 ± 0,0044 en los cobradores) y goles por minuto.

// Por posición (G, D, M, F de ESPN): [por partido jugado, por 90 minutos]. Temporadas 2024 a 2026 de las tres ligas.
export const BASE = {
  shots: { G: [0.006, 0.006], D: [0.491, 0.600], M: [0.962, 1.450], F: [1.522, 2.507] },
  sot: { G: [0.003, 0.003], D: [0.129, 0.158], M: [0.310, 0.468], F: [0.591, 0.973] },
  goals: { G: [0.001, 0.001], D: [0.033, 0.040], M: [0.086, 0.129], F: [0.215, 0.354] },
  assists: { G: [0.004, 0.004], D: [0.037, 0.045], M: [0.079, 0.118], F: [0.073, 0.120] },
  fc: { G: [0.022, 0.022], D: [0.812, 0.993], M: [0.842, 1.270], F: [0.754, 1.242] },
  fs: { G: [0.175, 0.177], D: [0.578, 0.707], M: [0.906, 1.365], F: [0.849, 1.398] },
  yc: { G: [0.092, 0.093], D: [0.193, 0.236], M: [0.163, 0.245], F: [0.126, 0.207] },
};
export const PESO = { shots: 8, goals: 32, assists: 64, fc: 16, fs: 8, yc: 32 }; // partidos de la base de la posición
export const PESO_AL_ARCO = 64; // remates de la base en la parte que va al arco
export const PESO_FALTAS = 0.5; // cuánto mueve la base de la tarjeta cometer más o menos faltas que su posición
// Por minuto: w del camino va a su tasa por 90 (con k partidos completos de la base) por los minutos que suele jugar.
export const POR_MINUTO = { shots: { w: 0.25, k: 4 }, assists: { w: 0.75, k: 32 }, yc: { w: 0.25, k: 32 } };
export const GOLES_HOY = { shots: 0.75, sot: 0.75, goals: 0.75 }; // exponente de (goles esperados hoy / los de siempre)
export const FALTAS_RIVAL = { fc: 1, fs: 1 }; // exponente de lo que hace el rival contra la media de la liga
export const MINUTOS_HOY = { shots: 0.75, sot: 0.75, goals: 0.5, assists: 0.75, fc: 0.75, fs: 0.75, yc: 0.5 }; // (minutos de hoy / de siempre)
const ARRANCA = 82, ENTRA = 24, FICTICIOS = 3; // minutos medios de un titular y de un suplente que entra

const media = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const suma = (gs, k) => gs.reduce((s, g) => s + (k === 'yc' ? (g.stats.yc > 0 || g.stats.rc > 0 ? 1 : 0) : g.stats[k] ?? 0), 0);

// Minutos que suele jugar cuando entra: mitad los últimos 5 y mitad todos los que se saben.
export function minutosDeSiempre(juegos) {
  const m = juegos.map((g) => g.minutes).filter((x) => x > 0);
  return m.length ? 0.5 * media(m.slice(0, 5)) + 0.5 * media(m) : null;
}
// Minutos que se esperan con la alineación en la mano.
export function minutosDeHoy(juegos, titular) {
  const m = juegos.filter((g) => g.minutes > 0 && !!g.titular === titular).map((g) => g.minutes);
  return (m.reduce((s, x) => s + x, 0) + FICTICIOS * (titular ? ARRANCA : ENTRA)) / (m.length + FICTICIOS);
}

// key: estadística; m: media del game log (propLine); juegos: los partidos en que jugó, del más reciente al más viejo; pos: G, D, M o F.
// hoy: { goles (factor), faltas: { fc, fs } (factores del rival), titular (true, false o null si no hay alineación) }.
export function mediaFutbol(key, m, juegos, pos, hoy = {}, base = BASE) {
  const de = (k) => base[k]?.[pos] ?? base[k]?.M, n = juegos.length;
  const cerca = (k, x) => (n * x + PESO[k] * de(k)[0]) / (n + PESO[k]);
  if (!(n > 0) || !de(key)) return m;
  let r;
  if (key === 'sot') { // los que van al arco son una parte de los remates: así las dos líneas cuadran
    const [a, b] = [suma(juegos, 'sot'), suma(juegos, 'shots')];
    if (!(b > 0)) return m;
    r = cerca('shots', hoy.remates) * (a + PESO_AL_ARCO * de('sot')[0] / de('shots')[0]) / (b + PESO_AL_ARCO);
  } else if (key === 'yc') { // el que más faltas comete termina viendo más, aunque lleve pocas
    const f = Math.min(3, suma(juegos, 'fc') / n / de('fc')[0]);
    r = (n * m + PESO.yc * de('yc')[0] * (1 + PESO_FALTAS * (f - 1))) / (n + PESO.yc);
  } else r = cerca(key, m);
  const pm = POR_MINUTO[key], conMin = juegos.filter((g) => g.minutes > 0), siempre = minutosDeSiempre(juegos);
  if (pm && siempre) {
    const partidos = conMin.reduce((s, g) => s + g.minutes, 0) / 90;
    r = (1 - pm.w) * r + pm.w * (suma(conMin, key) + pm.k * de(key)[1]) / (partidos + pm.k) * siempre / 90;
  }
  r *= (hoy.goles ?? 1) ** (GOLES_HOY[key] ?? 0) * (hoy.faltas?.[key] ?? 1) ** (FALTAS_RIVAL[key] ?? 0);
  if (hoy.titular != null && siempre) r *= Math.min(2.5, Math.max(0.15, minutosDeHoy(juegos, hoy.titular) / Math.max(10, siempre))) ** MINUTOS_HOY[key];
  return r;
}

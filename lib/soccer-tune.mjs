// Ajustes del modelo de fútbol SIN línea de la casa (con línea manda el ancla de lib/book.mjs y nada de esto se aplica).
// Medidos con scripts/team-lab.mjs (S4, S5, S6) en laliga, epl, colombia, seriea y bundesliga: ajuste en la temporada
// 2024 (n=1877) y medida en la 2025 entera (n=1897), cada partido con los ratings de antes de jugarlo.
// Solo entra lo que mejoró fuera de muestra; lo demás queda implementado y apagado (valor neutro).

// Ambos marcan: p' = base + k·(p − base). El modelo solo pagaba 0.6931 de log-loss (una moneda): decía 63 % y se cumplía
// 57.6 %. Con k=0.4 hacia la tasa de la liga: 0.6931 → 0.6869 en 2025. k=1 lo apaga.
export const BTTS_K = 0.4;
// Tasa de «ambos marcan» de la última temporada completa de cada liga (2025; en la medida, la 2024 predijo la 2025).
// Liga sin medir: la media de las cinco. Refrescar con `node scripts/team-lab.mjs soccer S4 --bases`.
export const BTTS_BASE = { laliga: 0.566, epl: 0.561, colombia: 0.461, seriea: 0.453, bundesliga: 0.618 };
export const BTTS_BASE_DEFAULT = 0.52;
// Encogimiento del log de la razón λ_local/λ_visita (como MU_SHRINK del básquet), con la suma de goles intacta.
// APAGADO (1): en el ajuste el mejor k fue 1 y en 2025 k=0.9 empeora el 1X2 (1.0042 → 1.0061).
export const RATIO_SHRINK = 1;
// Encogimiento de la suma de goles hacia la media de la liga (avgT de expected), con la razón entre los dos intacta. Sin él
// los totales se iban a los extremos: decía «Menos de 2.5» más de lo que pasaba. Doce torneos de 2018 a 2026, marcador a los
// 90 y ratings de antes de cada partido. El valor se fijó con 2024 y 2025; lo que cuenta es lo que no se había mirado:
//   Más de 2.5, log-loss: 2018–2021 −0.0064 ± 0.0010 (n 12 627), 2022–2023 −0.0037 ± 0.0013 (n 6 018), 2026 −0.0060 ± 0.0025.
//   Marcador exacto 2022–2023: −0.0059 ± 0.0017. El 1X2 no se mueve (+0.0001 ± 0.0005). Con 0.3 y 0.7 también mejora.
export const TOTAL_SHRINK = 0.5;
export const shrinkTotal = (sum, avgT, k = TOTAL_SHRINK) => (avgT > 0 && sum > 0 ? avgT + k * (sum - avgT) : sum);
// Medido con esos mismos partidos y descartado (log-loss en 2022–2023, negativo = mejora): goles ×1.2 en la Copa del Rey
// +0.0073 ± 0.0155 (la diferencia era de botar los que iban a prórroga); ambos marcan con tasa propia en las copas de Conmebol
// −0.0035 ± 0.0021; más goles en las tres primeras fechas 0.0000 ± 0.0008; menos empates al final +0.0031 ± 0.0052; frenar al
// favorito de más de 1.5 goles −0.0017 ± 0.0017; más localía en la vuelta −0.0092 ± 0.0046 y en 2026 al revés (+0.0132);
// ρ −0.05 en el marcador exacto −0.0009 ± 0.0005 y en el empate de Champions y Europa League, z −1.6.
// ρ de Dixon-Coles por liga, ajustado sobre el log-loss del empate. APAGADO (vacío = RHO de lib/pricing.mjs para todas):
// el ρ de cada liga elegido en 2024 empeora el empate en 2025 (0.5730 → 0.5733) y no se repite de un año a otro.
export const LEAGUE_RHO = {};

// Parte de los goles que caen antes del descanso, por torneo (goles con minuto en ESPN, temporadas 2018 a 2025). Con ella salen
// Más de 0.5 y 1.5 del primer tiempo. Contra la frecuencia fija del torneo, con la parte medida hasta 2021 (log-loss, n 10 750):
// 2022–2023 −0.0031 ± 0.0011 y −0.0047 ± 0.0012, 2024–2025 −0.0044 ± 0.0014 y −0.0049 ± 0.0015, 2026 −0.0029 ± 0.0028 y
// −0.0086 ± 0.0032. En noviembre no pasaba: eran 2 000 partidos y el modelo de goles era peor. Torneo sin medir: no se publica.
export const PRIMER_TIEMPO = { epl: 0.45, laliga: 0.436, seriea: 0.436, bundesliga: 0.449, ligue1: 0.445, colombia: 0.469, ucl: 0.441 };

const clamp = (p) => Math.min(1, Math.max(0, p));
// p encogida hacia base; sin ajuste (b nulo o k = 1) devuelve p tal cual.
export const shrinkBtts = (p, b) => (!b || b.k === 1 ? p : clamp(b.base + b.k * (p - b.base)));
// [λ_local, λ_visita] con log(λ_local/λ_visita) multiplicado por k y la misma suma.
export function shrinkRatio(lh, la, k = RATIO_SHRINK) {
  if (k === 1 || !(lh > 0 && la > 0)) return [lh, la];
  const r = (lh / la) ** k, s = lh + la;
  return [(s * r) / (1 + r), s / (1 + r)];
}

// El modelo de expected() con los ajustes de la liga, para cotizar sin línea. o (laboratorio): { ratioK, totalK, rho, bttsK,
// bttsBase } pisan las constantes. Otros deportes y un modelo sin nada que ajustar salen iguales.
export function tuneSoccer(model, league, o = {}) {
  if (model?.kind !== 'poisson') return model;
  const [rh, ra] = shrinkRatio(model.lh, model.la, o.ratioK ?? RATIO_SHRINK);
  const f = shrinkTotal(rh + ra, model.avgT, o.totalK) / (rh + ra), [lh, la] = f === 1 || !Number.isFinite(f) ? [rh, ra] : [rh * f, ra * f];
  const rho = model.rho ?? o.rho?.[league] ?? LEAGUE_RHO[league];
  const k = o.bttsK ?? BTTS_K;
  const base = o.bttsBase?.[league] ?? (o.bttsBase ? o.bttsBase._ : undefined) ?? BTTS_BASE[league] ?? BTTS_BASE_DEFAULT;
  return { ...model, lh, la, ...(rho != null && { rho }), ...(k !== 1 && { btts: { base, k } }) };
}

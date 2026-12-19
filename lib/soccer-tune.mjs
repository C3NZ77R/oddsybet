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
// ρ de Dixon-Coles por liga, ajustado sobre el log-loss del empate. APAGADO (vacío = RHO de lib/pricing.mjs para todas):
// el ρ de cada liga elegido en 2024 empeora el empate en 2025 (0.5730 → 0.5733) y no se repite de un año a otro.
export const LEAGUE_RHO = {};

const clamp = (p) => Math.min(1, Math.max(0, p));
// p encogida hacia base; sin ajuste (b nulo o k = 1) devuelve p tal cual.
export const shrinkBtts = (p, b) => (!b || b.k === 1 ? p : clamp(b.base + b.k * (p - b.base)));
// [λ_local, λ_visita] con log(λ_local/λ_visita) multiplicado por k y la misma suma.
export function shrinkRatio(lh, la, k = RATIO_SHRINK) {
  if (k === 1 || !(lh > 0 && la > 0)) return [lh, la];
  const r = (lh / la) ** k, s = lh + la;
  return [(s * r) / (1 + r), s / (1 + r)];
}

// El modelo de expected() con los ajustes de la liga, para cotizar sin línea. o (laboratorio): { ratioK, rho, bttsK,
// bttsBase } pisan las constantes. Otros deportes y un modelo sin nada que ajustar salen iguales.
export function tuneSoccer(model, league, o = {}) {
  if (model?.kind !== 'poisson') return model;
  const [lh, la] = shrinkRatio(model.lh, model.la, o.ratioK ?? RATIO_SHRINK);
  const rho = model.rho ?? o.rho?.[league] ?? LEAGUE_RHO[league];
  const k = o.bttsK ?? BTTS_K;
  const base = o.bttsBase?.[league] ?? (o.bttsBase ? o.bttsBase._ : undefined) ?? BTTS_BASE[league] ?? BTTS_BASE_DEFAULT;
  return { ...model, lh, la, ...(rho != null && { rho }), ...(k !== 1 && { btts: { base, k } }) };
}

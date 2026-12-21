// Opp Rank: clasificación de la defensa rival por estadística, como la columna "Opp Rank" de Outlier,
// pero con datos gratis. En Outlier el ranking lo calcula su servidor; aquí sale del snapshot
// data/opp-<liga>.json (scripts/opp-snapshot.mjs): por equipo y estadística, { v: lo que permitió, e: lo
// que se esperaba que permitiera }. El cociente r = v/e mide si una defensa permite más (r>1, generosa)
// o menos (r<1, tacaña) de lo esperado — mejor que el total crudo porque descuenta ritmo y calendario.
//
// Convención de rank, igual que la vista (public/views/props.js) y los rankings de ESPN:
// rank 1 = la defensa que MENOS permite (r más bajo, la mejor), rank `of` = la que más permite.
// Favorabilidad por tercios sobre el rango, relativa al lado de la apuesta:
//   Over  → generosa (rank alto) = FAVORABLE; tacaña (rank bajo) = UNFAVORABLE.
//   Under → al revés. Tercio del medio = NEUTRAL.
// Es una señal para mostrar; no toca la proyección (de eso se encarga oppFactor en lib/props.mjs).
// Módulo puro (recibe el snapshot y las estadísticas como argumentos) para no depender de lib/props.mjs.

export const FAVORABILITY = ['FAVORABLE', 'NEUTRAL', 'UNFAVORABLE'];

// Tabla de rankings por estadística a partir de un snapshot { [teamId]: { [stat]: { v, e } } }.
// Devuelve { [stat]: { of, ranks: Map<teamId, { rank, ratio }> } }. Un equipo sin e>0 queda fuera.
export function buildOppRankTable(snapshot, stats) {
  const table = {};
  if (!snapshot) return table;
  for (const stat of stats) {
    const rows = [];
    for (const [id, byStat] of Object.entries(snapshot)) {
      const cell = byStat?.[stat];
      if (cell && cell.e > 0 && Number.isFinite(cell.v)) rows.push({ id: String(id), ratio: cell.v / cell.e });
    }
    if (rows.length < 2) continue; // sin al menos dos equipos no hay ranking
    rows.sort((a, b) => a.ratio - b.ratio); // de la más tacaña (r bajo) a la más generosa
    const ranks = new Map();
    // Rank de competición ("1224"): los empates comparten el menor rank; el siguiente distinto salta.
    rows.forEach((row, i) => {
      const tie = i > 0 && Math.abs(row.ratio - rows[i - 1].ratio) < 1e-12;
      ranks.set(row.id, { rank: tie ? ranks.get(rows[i - 1].id).rank : i + 1, ratio: row.ratio });
    });
    table[stat] = { of: rows.length, ranks };
  }
  return table;
}

// Favorabilidad por tercios del rango [1..of], según el lado. of<3 → NEUTRAL (muy pocos equipos).
export function favorabilityOf(rank, of, side) {
  if (!Number.isFinite(rank) || !Number.isFinite(of) || of < 3) return 'NEUTRAL';
  const frac = (rank - 1) / (of - 1); // 0 = más tacaña, 1 = más generosa
  let tier = frac >= 2 / 3 ? 'FAVORABLE' : frac <= 1 / 3 ? 'UNFAVORABLE' : 'NEUTRAL';
  if (side === 'Under') tier = tier === 'FAVORABLE' ? 'UNFAVORABLE' : tier === 'UNFAVORABLE' ? 'FAVORABLE' : 'NEUTRAL';
  return tier;
}

// Opp Rank de un lado (Over/Under) para el rival `oppId` en `stat`, desde una tabla ya construida.
// { rank, of, ratio, favorability } o null si no hay datos de esa defensa/estadística.
export function oppRankOf(table, oppId, stat, side) {
  const t = table?.[stat];
  const hit = t?.ranks.get(String(oppId));
  if (!hit) return null;
  return { rank: hit.rank, of: t.of, ratio: hit.ratio, favorability: favorabilityOf(hit.rank, t.of, side) };
}

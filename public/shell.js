// Lógica del shell sin DOM (boleto, enlace compartido, toast), aparte de app.js para probarla con node --test.
// Cuota combinada: el producto de las cuotas (la misma de betmath.parlayOdds, sin cargar betmath.js al arrancar).
const parlayOdds = (oddsList) => oddsList.reduce((p, o) => p * o, 1);

export const RG_LINE = '+18. Oddsy no recibe apuestas; juega con responsabilidad.';

// Picks de un enlace: el texto y la cuota los puso quien lo compartió, así que van marcados y aparte.
export function importPicks(current, incoming, max = 50) {
  const have = new Set(current.map((p) => p.id));
  return incoming.filter((p) => !have.has(p.id)).slice(0, Math.max(0, max - have.size))
    .map((p) => ({ ...p, shared: true, addedAt: Date.now() }));
}

// Mercado de un pick según su id. Partidos: 'oddsy:liga:partido:mercado:etiqueta:lado'. Props: propKey (JSON).
function marketOf(id) {
  if (id.startsWith('oddsy:')) {
    if (id.split(':')[3] === 'dc') return null; // doble oportunidad: sus lados se pisan, pueden ganar juntos
    const cut = id.lastIndexOf(':'), side = id.slice(cut + 1);
    // Más/Menos: la línea va en la etiqueta («Total de goles 3.5 3.5»); fuera de la clave, para comparar líneas como en props.
    const ou = /^(.*?)((?: \d+(?:\.\d+)?)+)$/.exec(id.slice(0, cut));
    if (ou && (side === 'Más' || side === 'Menos')) return { m: ou[1], side: side === 'Más' ? 'Over' : 'Under', line: Number(ou[2].trim().split(' ').at(-1)) };
    return { m: id.slice(0, cut), side };
  }
  try {
    const k = JSON.parse(decodeURIComponent(id));
    if (k && (k.o === 'Over' || k.o === 'Under') && Number.isFinite(k.l)) return { m: JSON.stringify(['prop', k.a ?? k.p, k.s, k.g]), side: k.o, line: k.l };
  } catch { /* otro formato de id: no se compara */ }
  return null;
}

// Pares de picks que no pueden ganar juntos: lados distintos del mismo mercado, o Más de X con Menos de Y si X ≥ Y.
export function exclusivePairs(picks) {
  const ms = picks.map((p) => marketOf(String(p.id)));
  const out = [];
  for (let i = 0; i < picks.length; i++) {
    for (let j = i + 1; j < picks.length; j++) {
      const a = ms[i], b = ms[j];
      if (!a || !b || a.m !== b.m || a.side === b.side) continue;
      if (a.line != null && (a.side === 'Over' ? a.line < b.line : b.line < a.line)) continue; // Más de 20.5 y Menos de 25.5 sí pueden
      out.push([picks[i], picks[j]]);
    }
  }
  return out;
}

export const combinedOdds = (list) => {
  const prices = list.map((p) => p.price).filter((x) => x > 1);
  return prices.length ? parlayOdds(prices) : null;
};

// Partido de un pick según su id (el id de ESPN; el de un prop no trae liga), o null si no lo dice.
function gameOf(id) {
  if (id.startsWith('oddsy:')) return id.split(':')[2] || null;
  try {
    const g = JSON.parse(decodeURIComponent(id))?.g;
    return g == null ? null : String(g);
  } catch { return null; }
}

// Pares de picks del mismo partido que no se excluyen: sus resultados van juntos (Local en 1X2 y Local en empate no
// apuesta ganan casi siempre a la vez), así que multiplicar las cuotas promete más de lo que vale: 1.50 × 1.20 = 1.80
// por algo que paga ~1.50. Las casas tampoco las multiplican (las cotizan aparte como "crear apuesta").
export function correlatedPairs(picks) {
  const gs = picks.map((p) => gameOf(String(p.id)));
  const excl = new Set(exclusivePairs(picks).map(([a, b]) => `${a.id}|${b.id}`));
  const out = [];
  for (let i = 0; i < picks.length; i++) {
    for (let j = i + 1; j < picks.length; j++) {
      if (gs[i] && gs[i] === gs[j] && !excl.has(`${picks[i].id}|${picks[j].id}`)) out.push([picks[i], picks[j]]);
    }
  }
  return out;
}

// Lo que muestra el boleto. Los compartidos no entran en la cuota combinada, y no hay combinada (blocked) si hay picks
// que se excluyen o dos del mismo partido. warnings: el aviso de cada caso, listo para mostrar.
export function slipModel(picks) {
  const shared = picks.filter((p) => p.shared), own = picks.filter((p) => !p.shared);
  const conflicts = exclusivePairs(own), correlated = correlatedPairs(own);
  const pairs = (list) => list.map(([a, b]) => `«${a.label}» y «${b.label}»`).join('; ');
  const warnings = [
    ...(conflicts.length ? [`${pairs(conflicts)} no pueden ganar juntas. Quita una para ver la cuota combinada.`] : []),
    ...(correlated.length ? [`${pairs(correlated)} son del mismo partido: sus resultados van juntos y multiplicar las cuotas daría más de lo que vale. No se combinan; deja una por partido para ver la cuota combinada.`] : []),
  ];
  const blocked = warnings.length > 0;
  return { own, shared, conflicts, correlated, warnings, blocked, total: blocked ? null : combinedOdds(own) };
}

// Texto para WhatsApp del boleto.
export function slipText(picks, url, fmt) {
  const lines = picks.slice(0, 10).map((p) => `• ${p.label} @ ${fmt(p.price)}`);
  return `Mis picks en Oddsy Bet (cuotas del modelo):\n${lines.join('\n')}\n${url}\n${RG_LINE}`;
}

// Mínimo 7 s y más para textos largos (~60 ms por carácter).
export const toastMs = (msg) => Math.max(7000, 60 * String(msg).length);

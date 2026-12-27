// Pruebas de «¿es de verdad o es suerte?» cuando se miran muchas cosas a la vez. Funciones puras.
// Mirando 20 mercados bien calibrados al 95 %, casi siempre alguno parece dañado: por eso las correcciones.

/** Cola de la normal, dos lados: qué tan raro es un z así de grande si no pasara nada (Zelen y Severo, error < 1e-7). */
export function dosColas(z) {
  const x = Math.abs(z), t = 1 / (1 + 0.2316419 * x);
  if (!Number.isFinite(x)) return 0;
  const cola = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return Math.min(1, 2 * cola);
}

/** Benjamini-Hochberg: de las que dan true, en promedio a lo sumo q son falsas alarmas. ps en cualquier orden. */
export function bh(ps, q = 0.1) {
  const orden = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  let k = -1;
  orden.forEach(([p], i) => { if (p <= (q * (i + 1)) / ps.length) k = i; });
  const pasa = Array(ps.length).fill(false);
  for (let i = 0; i <= k; i++) pasa[orden[i][1]] = true;
  return pasa;
}

/** Holm: probabilidad de una sola falsa alarma entre todas ≤ alfa. Más exigente: es la puerta para cambiar un modelo. */
export function holm(ps, alfa = 0.05) {
  const orden = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]), pasa = Array(ps.length).fill(false);
  for (let i = 0; i < orden.length && orden[i][0] <= alfa / (ps.length - i); i++) pasa[orden[i][1]] = true;
  return pasa;
}

/**
 * z de una suma de diferencias que vienen en grupos (los picks de un partido fallan juntos). Cada fila { g, d, v }: grupo, diferencia
 * y su varianza si todo estuviera bien. Se usa el error más grande de los dos, el de los grupos o el independiente.
 */
export function zPorGrupo(filas) {
  if (!filas.length) return 0;
  const grupos = new Map();
  let d = 0, v = 0;
  for (const f of filas) { d += f.d; v += f.v; grupos.set(f.g, (grupos.get(f.g) ?? 0) + f.d); }
  const media = d / grupos.size, entre = grupos.size > 1 ? [...grupos.values()].reduce((s, x) => s + (x - media) ** 2, 0) * grupos.size / (grupos.size - 1) : 0;
  const se = Math.sqrt(Math.max(v, entre));
  return se > 0 ? d / se : 0;
}

/**
 * El día en que empezó a fallar. xs: { t, d } en orden, d = lo que pasó menos lo que dijimos. Supone que hasta un punto estaba bien y
 * desde ahí corrido siempre lo mismo, y busca el punto que mejor lo explica. No es una alarma: siempre encuentra alguno, así que solo se
 * usa donde el informe ya suena. min: picks después del quiebre. → { t, n, d } o null.
 */
export function quiebre(xs, min = 30) {
  let s = 0, mejor = null;
  for (let i = xs.length - 1, n = 1; i >= 0; i--, n++) {
    s += xs[i].d;
    if (n >= min && (!mejor || s * s / n > mejor.v)) mejor = { v: s * s / n, t: xs[i].t, n, d: s / n };
  }
  return mejor && { t: mejor.t, n: mejor.n, d: Math.round(mejor.d * 1000) / 1000 };
}

/** «nba:123:ml» → «nba:123»: el partido de un id del registro. */
export const partidoDe = (id) => String(id).split(':').slice(0, 2).join(':');

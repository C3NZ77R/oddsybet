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

/** Números al azar con semilla (mulberry32): la misma semilla da siempre el mismo veredicto. */
export function azar(semilla) {
  return () => {
    semilla = (semilla + 0x6d2b79f5) | 0;
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const redondo = (x) => Math.round(x * 1e5) / 1e5;

/** Diferencia pareada con el error por grupo. filas { g, d }: grupo (partido o semana) y pérdida nueva − pérdida actual.
 *  → { n, grupos, d: media por fila, se, z }. z negativo: la variante es mejor. */
export function pareada(filas) {
  const por = new Map(), n = filas.length;
  let s = 0;
  for (const { g, d } of filas) { const c = por.get(g) ?? por.set(g, [0, 0]).get(g); c[0] += d; c[1]++; s += d; }
  const m = n ? s / n : 0, G = por.size;
  const se = G > 1 ? Math.sqrt([...por.values()].reduce((t, [x, k]) => t + (x - m * k) ** 2, 0) * G / (G - 1)) / n : 0;
  return { n, grupos: G, d: redondo(m), se: redondo(se), z: se > 0 ? Math.round((m / se) * 100) / 100 : 0 };
}

/** Una variante medida en dos ventanas seguidas. filas { g, d, t }; corte: la hora donde empieza la prueba. Lo que se ajustó
 *  con datos tuvo que salir solo de antes del corte. */
export const dosVentanas = (filas, corte) => ({ ajuste: pareada(filas.filter((f) => f.t < corte)), prueba: pareada(filas.filter((f) => f.t >= corte)) });

export const Z_PUERTA = -2.5;
/** La puerta para cambiar un número publicado (docs/variantes): mejora en las dos ventanas, z ≤ −2.5 en la prueba y pasa Holm
 *  entre TODAS las que se midieron, también las que se descartaron. xs: [{ ajuste, prueba }] → [bool] en el mismo orden. */
export function puerta(xs, { alfa = 0.05, z = Z_PUERTA } = {}) {
  const h = holm(xs.map((x) => dosColas(x.prueba.z)), alfa);
  return xs.map((x, i) => h[i] && x.ajuste.d < 0 && x.prueba.d < 0 && x.prueba.z <= z);
}

/**
 * Prueba de Hansen (SPA): de K variantes probadas contra la actual, ¿la mejor le gana de verdad o es la suerte de haber probado
 * K? A diferencia de Holm sabe que las variantes se parecen entre sí. filas: [{ g, d: [d1 … dK] }], d = pérdida nueva − actual;
 * remuestrea grupos enteros. → { p, mejor: índice de la variante con el mejor z, z }. p ≤ 0.05: hay una que mejora.
 */
export function spa(filas, { veces = 1000, semilla = 20261227 } = {}) {
  const K = filas[0]?.d.length ?? 0, por = new Map();
  if (!K) return { p: 1, mejor: -1, z: 0 };
  for (const { g, d } of filas) { const c = por.get(g) ?? por.set(g, { n: 0, s: Array(K).fill(0) }).get(g); c.n++; d.forEach((x, k) => { c.s[k] -= x; }); }
  const G = [...por.values()], n = filas.length, m = Array.from({ length: K }, (_, k) => G.reduce((t, c) => t + c.s[k], 0) / n);
  const se = m.map((x, k) => Math.sqrt(G.reduce((t, c) => t + (c.s[k] - x * c.n) ** 2, 0)) / n || Infinity);
  // Las que van claramente peor no cuentan como rivales (el centrado «consistente» de Hansen): meter basura no tapa a una buena.
  const corte = Math.sqrt(2 * Math.log(Math.log(Math.max(3, G.length)))), centro = m.map((x, k) => (x / se[k] >= -corte ? x : 0));
  const zs = m.map((x, k) => x / se[k]), T = Math.max(0, ...zs), rnd = azar(semilla);
  let pasan = 0;
  for (let b = 0; b < veces; b++) {
    const s = Array(K).fill(0);
    let nb = 0;
    for (let i = 0; i < G.length; i++) { const c = G[Math.floor(rnd() * G.length)]; nb += c.n; for (let k = 0; k < K; k++) s[k] += c.s[k]; }
    if (Math.max(0, ...s.map((x, k) => (x / nb - centro[k]) / se[k])) >= T) pasan++;
  }
  return { p: T > 0 ? pasan / veces : 1, mejor: zs.indexOf(Math.max(...zs)), z: Math.round(-Math.max(...zs) * 100) / 100 };
}

/** Cuántas jugadas hacen falta para notar que un p dicho está corrido en d (80 % de las veces, con la alarma de 2 errores). */
export const paraSaber = (p, d) => Math.ceil(((2 + 0.8416) ** 2 * p * (1 - p)) / d ** 2);

/** De m intentos sin ningún mérito, la probabilidad de que el mejor salga con un z así de alto o más. */
export const suerteDelMejor = (z, m) => 1 - (1 - (z > 0 ? dosColas(z) / 2 : 1 - dosColas(z) / 2)) ** Math.max(1, m);

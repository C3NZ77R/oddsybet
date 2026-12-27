// Quién llega lejos en un torneo: con la p de cada cruce posible, la probabilidad de que cada tenista alcance cada ronda. Se
// calcula exacta, ronda por ronda (no hace falta simular 10.000 torneos: 128 jugadores son 8.128 cruces).
import { calibrate, RONDAS } from './challenger.mjs';
import { matchProb } from './tennis.mjs';

/** hojas: ids en el orden del cuadro (potencia de 2; null = nadie, el otro pasa solo). gana(a, b, ronda) → P(gana a), ronda
 *  desde 0. Devuelve Map id → [P(gana la 1.ª ronda), …, P(título)]. */
export function cuadro(hojas, gana) {
  const n = hojas.length, rondas = Math.log2(n);
  if (!(n >= 2) || !Number.isInteger(rondas)) throw new Error(`Un cuadro de ${n} no se puede armar`);
  const out = new Map(hojas.filter((h) => h != null).map((id) => [id, []]));
  let vivos = hojas.map((h) => (h == null ? 0 : 1)); // P(cada hoja sigue en juego al empezar la ronda)
  for (let r = 0; r < rondas; r++) {
    const lado = 2 ** r, sig = Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      if (hojas[i] == null) continue;
      const otro = (Math.floor(i / lado) ^ 1) * lado; // el bloque con el que se cruza
      let p = 0, rival = 0;
      for (let j = otro; j < otro + lado; j++) if (vivos[j] > 0) { rival += vivos[j]; p += vivos[j] * gana(hojas[i], hojas[j], r); }
      sig[i] = vivos[i] * (p + Math.max(0, 1 - rival)); // sin rival posible pasa solo
      out.get(hojas[i]).push(sig[i]);
    }
    vivos = sig;
  }
  return out;
}

const NUM = Object.fromEntries(Object.entries(RONDAS).map(([k, v]) => [v, k === 'F' ? 8 : Number(k)])); // «Round of 32» → 4 … final 8
const quedan = (r) => 2 ** (8 - r); // partidos de una ronda completa: 4 → 16, 7 → 2, 8 → 1
/** Partidos de un torneo de LiveScore (round y pos de lib/challenger.mjs) → { ronda, hojas, sabido }: la primera ronda que se
 *  conoce entera, sus jugadores en orden y quién ganó cada cruce ya jugado. null si falta alguno. */
export function hojasDe(partidos) {
  const por = new Map(partidos.flatMap((m) => { const r = NUM[m.round]; return r >= 2 && (r === 8 || m.pos) ? [[`${r}.${r === 8 ? 1 : m.pos}`, m]] : []; }));
  const rondas = [...new Set([...por.keys()].map((k) => Number(k.split('.')[0])))].sort((a, b) => a - b);
  for (const r of rondas) {
    const hojas = [];
    let falta = false;
    for (let k = 1; k <= quedan(r); k++) {
      const m = por.get(`${r}.${k}`);
      if (m) { hojas.push(m.a.id, m.b.id); continue; }
      // Sin partido en ese puesto: alguien pasó sin jugar. Se sabe quién es si su cruce de la ronda siguiente ya está.
      const sig = por.get(`${r + 1}.${Math.ceil(k / 2)}`), otro = por.get(`${r}.${k % 2 ? k + 1 : k - 1}`), del = new Set(otro ? [otro.a.id, otro.b.id] : []);
      const libre = sig && [sig.a.id, sig.b.id].filter((id) => !del.has(id));
      if (!libre?.length || (!otro && libre.length !== 2)) { falta = true; break; }
      hojas.push(otro ? libre[0] : libre[k % 2 ? 0 : 1], null);
    }
    if (!falta) return { ronda: r, hojas, sabido: new Map([...por].filter(([, m]) => m.winner).map(([k, m]) => [k, m[m.winner].id])) };
  }
  return null;
}

/** Los que siguen vivos en el torneo, con su p de semifinal, final y título. p(a, b, publicado) → P(gana a) sin saber nada del
 *  marcador; publicado: ese cruce ya está en el programa, no es uno posible. */
export function favoritos(partidos, p) {
  const h = hojasDe(partidos);
  if (!h) return null;
  const { ronda, hojas, sabido } = h, puesto = new Map(hojas.map((id, i) => [id, i])), memo = new Map(), programa = new Set(partidos.flatMap((m) => [`${m.a.id}|${m.b.id}`, `${m.b.id}|${m.a.id}`]));
  const gana = (a, b, r) => {
    const g = sabido.get(`${ronda + r}.${Math.floor(puesto.get(a) / 2 ** (r + 1)) + 1}`);
    if (g === a || g === b) return g === a ? 1 : 0;
    const k = `${a}|${b}`;
    if (!memo.has(k)) { const x = p(a, b, programa.has(k)); memo.set(k, x); memo.set(`${b}|${a}`, 1 - x); }
    return memo.get(k);
  };
  const nombres = new Map(partidos.flatMap((m) => [m.a, m.b]).map((x) => [x.id, x.name])), n = Math.log2(hojas.length);
  return [...cuadro(hojas, gana)].map(([id, v]) => ({ id, nombre: nombres.get(id) ?? null, semi: n >= 3 ? v[n - 3] : 1, final: n >= 2 ? v[n - 2] : 1, titulo: v[n - 1] }))
    .filter((x) => x.titulo > 0).sort((a, b) => b.titulo - a.titulo);
}

/** Cuánto se aplana cada cruce de más. Si el puntaje de alguien está inflado, lo está en todas las rondas a la vez, y multiplicar
 *  las p como si fueran independientes le da un título de más. Medido en 754 torneos rehechos desde la primera ronda con el Elo
 *  de la víspera: aplanar hasta 0,8 bajó el log-loss del campeón en 2022–2023 (ATP 2,576 → 2,548; WTA 2,780 → 2,756) y otra vez
 *  en 2024–2026 (2,616 → 2,592; 2,944 → 2,883). La pendiente publicada ya pone cerca de 0,9; esto, el resto. Dar a todos lo
 *  mismo son 3,62 y 3,59; escoger al primer cabeza de serie acierta el 22 % y el 14 %, y nuestro favorito el 27 % y el 19 %. */
export const APLANA = 0.88;
/** p de un cruce para `favoritos`: el Elo de la cartelera sin cuota (con quién viene jugando) y la pendiente; aplanada si el cruce
 *  todavía es una posibilidad. El que ya está en el programa va sin aplanar, para no decir otro número que la cartelera. */
export const cruce = ({ ratings, rid = (x) => x.id }, { superficie = null, t = null, pendiente = 1, jugadores }) => (a, b, publicado = false) => {
  const id = (x) => rid(jugadores.get(x)) ?? x;
  return calibrate(matchProb(ratings, id(a), id(b), superficie, t), publicado ? pendiente : pendiente * APLANA);
};

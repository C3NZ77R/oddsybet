// Caso a favor y en contra de un prop: el equivalente del «AI Analysis» de Outlier, pero determinista y explicable.
// Outlier le pide a un LLM de pago un texto por prop (docs/outlier-models.md); aquí se juntan las señales que Oddsy ya
// muestra en el detalle (forma, temporada, rival, local/visita, defensa rival, minutos, compañeros fuera y la
// probabilidad del modelo) en razones a favor y en contra del lado elegido, cada una con un peso entre 0 y 1.
// Es una lectura de los datos, no una predicción nueva: no cambia la probabilidad ni la cuota. Una razón por señal,
// para no contar dos veces lo mismo; todas las listas de valores van del partido más reciente al más viejo.
import { hitRate, hitSeq, summarize } from './betmath.js';

/** @typedef {{ key: string, text: string, w: number }} Reason */
/** @typedef {{ n: number, pct: number | null }} Split */

// Umbrales: una señal solo cuenta si se aleja lo bastante del 50 % (o del promedio) y tiene muestra suficiente.
export const CASE = {
  form: { n: 5, hi: 0.6 }, // últimos 10
  season: { n: 10, hi: 0.6 },
  h2h: { n: 2, hi: 0.67 },
  loc: { n: 5, hi: 0.65 },
  minutes: { rel: 0.1, abs: 2.5 }, // últimos 5 contra los 15 anteriores
  mate: { n: 5, diff: 0.15 },
  model: { hi: 0.58 },
  lean: 0.35, // |a favor − en contra| desde el que se dice hacia dónde se inclina
  thin: 15, // menos partidos que esto: muestra corta
};
const OUT = /^(out|doubtful|suspension)$/i; // fuera, dudoso o suspendido: lo más probable es que no juegue

const r1 = (x) => String(Math.round(x * 10) / 10);
const pct = (x) => `${Math.round(x * 100)}%`;
const clamp = (x) => Math.max(0, Math.min(1, x));
const under = (side) => String(side).toLowerCase() === 'under';
// «la superó» / «quedó por debajo», con «solo» delante cuando es una razón en contra.
const verb = (side, con) => `${con ? 'solo ' : ''}${under(side) ? 'quedó por debajo' : 'la superó'}`;
// Fallos seguidos desde el más reciente (un push corta la racha, igual que betmath.streak con los aciertos).
const run = (seq, want) => { let n = 0; for (const x of seq) { if (x !== want) break; n++; } return n; };

/**
 * @param {object} a
 * @param {number[]} a.vals la estadística en todos sus partidos
 * @param {number} a.line
 * @param {'Over' | 'Under'} a.side
 * @param {string} [a.stat] nombre en minúscula («puntos»)
 * @param {number[]} [a.season] la temporada actual
 * @param {{ abbr?: string, vals: number[] }} [a.h2h] contra el rival del próximo partido
 * @param {{ where: 'home' | 'away', vals: number[] }} [a.loc] en la misma condición (local o visita) del próximo partido
 * @param {(number | null)[]} [a.minutes] minutos por partido
 * @param {{ rank: number, of: number, ratio?: number, cls: string, abbr?: string, src?: string }} [a.opp] defensa rival
 * @param {number} [a.p] probabilidad del modelo para el lado elegido
 * @param {{ name: string, status?: string, label?: string, with: Split, without: Split }[]} [a.mates] compañeros lesionados
 * @returns {{ pro: Reason[], con: Reason[], notes: string[], score: number, lean: 'pro' | 'con' | 'split' | 'none' }}
 */
export function propCase({ vals = [], line, side, stat = '', season, h2h, loc, minutes, opp, p, mates } = /** @type {any} */ ({})) {
  /** @type {Reason[]} */ const pro = [];
  /** @type {Reason[]} */ const con = [];
  const notes = [];
  if (!Number.isFinite(line)) return { pro, con, notes, score: 0, lean: 'none' };
  const fin = (xs) => (xs ?? []).filter(Number.isFinite);
  const add = (key, good, w, text) => { if (w > 0) (good ? pro : con).push({ key, text, w: clamp(w) }); };
  // Acierto de un tramo: a favor desde hi, en contra hasta 1 − hi; peso = distancia al 50 % (× 2).
  const split = (key, xs, min, hi, text, scale = 1) => {
    const r = hitRate(xs, line, side), n = r.n - r.pushes;
    if (n < min || r.pct == null || (r.pct < hi && r.pct > 1 - hi)) return null;
    const good = r.pct >= hi;
    add(key, good, Math.abs(r.pct - 0.5) * 2 * scale, text(good, r));
    return r;
  };

  // 1. Forma: los últimos 10, con el promedio y la racha (una sola razón).
  const all = fin(vals), l10 = all.slice(0, 10);
  split('form', l10, CASE.form.n, CASE.form.hi, (good, r) => {
    const seq = hitSeq(l10, line, side), streak = run(seq, good);
    const head = under(side) ? `${good ? 'Quedó' : 'Solo quedó'} por debajo de ${r1(line)}` : `${good ? 'Superó' : 'Solo superó'} ${r1(line)}`;
    const tail = streak >= 3 ? (good ? `, y viene de ${streak} seguidos` : `, y falló los últimos ${streak}`) : '';
    return `${head} en ${r.hits} de sus últimos ${r.n - r.pushes} (promedio ${r1(summarize(l10).avg)})${tail}`;
  });

  // 2. Temporada actual.
  if (season) split('season', fin(season), CASE.season.n, CASE.season.hi, (good, r) => `En la temporada ${verb(side, !good)} en ${r.hits} de ${r.n - r.pushes} (${pct(r.pct)})`, 0.8);

  // 3. Contra este rival: con pocos partidos pesa menos.
  if (h2h) {
    const xs = fin(h2h.vals);
    split('h2h', xs, CASE.h2h.n, CASE.h2h.hi, (good, r) => `Contra ${h2h.abbr ?? 'este rival'} ${verb(side, !good)} en ${r.hits} de ${r.n - r.pushes} (promedio ${r1(summarize(xs).avg)})`, Math.min(1, xs.length / 5));
  }

  // 4. Local o visita, como el próximo partido.
  if (loc) {
    const xs = fin(loc.vals).slice(0, 10);
    split('loc', xs, CASE.loc.n, CASE.loc.hi, (good, r) => `De ${loc.where === 'home' ? 'local' : 'visitante'} ${verb(side, !good)} en ${r.hits} de sus últimos ${r.n - r.pushes}`, 0.6);
  }

  // 5. Defensa rival (Opp Rank): el tercio generoso o tacaño, ya relativo al lado; más peso cuanto más extremo.
  if (opp && Number.isFinite(opp.rank) && opp.of >= 3 && (opp.cls === 'favorable' || opp.cls === 'desfavorable')) {
    const frac = (opp.rank - 1) / (opp.of - 1), d = Number.isFinite(opp.ratio) ? Math.round((opp.ratio - 1) * 100) : null;
    const who = opp.abbr ?? 'El rival', where = `${opp.rank}° de ${opp.of} defensas${opp.src ? ` según ${opp.src}` : ''}`;
    add('opp', opp.cls === 'favorable', Math.abs(frac - 0.5) * 2,
      d ? `${who} permite ${Math.abs(d)}% ${d > 0 ? 'más' : 'menos'} ${stat || 'de esto'} de lo esperado (${where})` : `${who} es la ${where} en ${stat || 'esta estadística'}`);
  }

  // 6. Minutos: los últimos 5 contra los 15 anteriores. Más minutos ayudan al Más y estorban al Menos.
  const mins = fin(minutes), m5 = mins.slice(0, 5), before = mins.slice(5, 20);
  if (m5.length === 5 && before.length >= 5) {
    const a = summarize(m5).avg, b = summarize(before).avg, diff = a - b;
    if (b > 0 && Math.abs(diff) >= CASE.minutes.abs && Math.abs(diff) / b >= CASE.minutes.rel) {
      add('minutes', (diff > 0) !== under(side), Math.min(0.6, (Math.abs(diff) / b) * 2),
        `Sus minutos ${diff > 0 ? 'suben' : 'bajan'}: ${r1(a)} en los últimos 5, frente a ${r1(b)} en los ${before.length} anteriores`);
    }
  }

  // 7. Compañeros que no jugarían: su acierto con y sin cada uno (solo temporadas juntos, como betmath.onOff).
  for (const m of mates ?? []) {
    if (!OUT.test(String(m.status ?? '')) || !(m.with?.n >= CASE.mate.n) || !(m.without?.n >= CASE.mate.n)) continue;
    if (m.with.pct == null || m.without.pct == null) continue;
    const diff = m.without.pct - m.with.pct;
    if (Math.abs(diff) < CASE.mate.diff) continue;
    add(`mate:${m.name}`, diff > 0, Math.min(0.6, Math.abs(diff) * 2) * Math.min(1, m.without.n / 10),
      `Sin ${m.name} (${(m.label ?? m.status).toLowerCase()}): ${pct(m.without.pct)} de acierto en ${m.without.n} partidos, frente a ${pct(m.with.pct)} con él`);
  }

  // 8. La probabilidad del modelo para esta línea (en la línea Oddsy queda cerca del 50 % a propósito).
  if (Number.isFinite(p) && (p >= CASE.model.hi || p <= 1 - CASE.model.hi)) {
    add('model', p >= CASE.model.hi, Math.abs(p - 0.5) * 2, `El modelo de Oddsy le da ${pct(p)} a esta línea`);
  }

  if (all.length && all.length < CASE.thin) notes.push(`Muestra corta: ${all.length} partidos con esta estadística.`);
  const byW = (x, y) => y.w - x.w;
  pro.sort(byW); con.sort(byW);
  const score = pro.reduce((s, x) => s + x.w, 0) - con.reduce((s, x) => s + x.w, 0);
  const lean = !pro.length && !con.length ? 'none' : score >= CASE.lean ? 'pro' : score <= -CASE.lean ? 'con' : 'split';
  return { pro, con, notes, score, lean };
}

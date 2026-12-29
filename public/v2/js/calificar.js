// ¿Cómo quedó (o cómo va) una jugada con este marcador? Puro, sin pantalla ni red: lo usan «Mis apuestas» y las pruebas, y
// ladoDe también el servidor (lib/avisos.mjs). Lo que no se puede saber con certeza devuelve null y se le pregunta a la persona.
const palabras = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
// «C. Alcaraz» y «Carlos Alcaraz», «Arsenal» y «Arsenal FC»: cada palabra del corto está en el largo (o es su inicial) y
// comparten al menos una palabra entera.
export function mismoNombre(a, b) {
  const [x, y] = [palabras(a), palabras(b)].sort((p, q) => p.length - q.length);
  return x.some((w) => w.length > 1 && y.includes(w)) && x.every((w) => y.includes(w) || (w.length === 1 && y.some((v) => v[0] === w)));
}
/** La selección como 'Local' o 'Visitante' si nombra a uno de los dos (en tenis llega el jugador), y solo a uno; si no, tal cual. */
export function ladoDe(seleccion, local, visitante) {
  if (seleccion === 'A') return 'Local';
  if (seleccion === 'B') return 'Visitante';
  const l = mismoNombre(seleccion, local), v = mismoNombre(seleccion, visitante);
  return l !== v ? (l ? 'Local' : 'Visitante') : seleccion;
}

const suma = (xs) => xs.reduce((s, v) => s + v, 0);
const completo = ([a, b]) => { const hi = Math.max(a, b), d = Math.abs(a - b); return hi >= 6 && (d >= 2 || hi === 7); }; // un set a medias en un partido acabado es un retiro
const signo = (x) => (x > 0 ? 'ganada' : x < 0 ? 'perdida' : 'devuelta');
/**
 * j: { deporte, mercado, seleccion, linea, local, visitante } · m: { estado: 'vivo'|'final', detalle, local: n, visitante: n, sets: [[6, 4], …] }
 * → 'ganada' | 'perdida' | 'devuelta' | null (no se puede saber). Con el partido en juego, es cómo iría si acabara ya.
 */
export function califica(j, m) {
  if (!m || !['vivo', 'final'].includes(m.estado)) return null;
  const raro = String(m.detalle ?? ''), lado = ladoDe(j.seleccion, j.local, j.visitante), k = lado === 'Visitante' ? -1 : 1, L = j.linea == null ? null : Number(j.linea);
  const ladoVale = lado === 'Local' || lado === 'Visitante', total = (t) => (L == null || !['Más', 'Menos'].includes(j.seleccion) ? null : signo(j.seleccion === 'Más' ? t - L : L - t));
  const cuarto = L != null && Math.abs(L * 4) % 2 === 1; // 2,25 o −0,75: se paga por mitades, lo dice la casa
  if (cuarto) return null;
  if (j.deporte === 'tenis' && j.mercado === 'jugador') { // «gana» y «gana un set» de un tenista salen del marcador; lo demás de un jugador, no
    const yo = ladoDe(j.jugador, j.local, j.visitante), i = { Local: 0, Visitante: 1 }[yo], suyos = m.sets?.filter((s) => s[i] > s[1 - i]).length;
    const g = i == null || j.seleccion !== 'Más' ? null : califica({ ...j, mercado: 'ml', seleccion: yo, linea: null }, m);
    return !g || !['gana', 'set'].includes(j.stat) ? null : j.stat === 'gana' ? g : suyos > 0 ? 'ganada' : 'perdida';
  }
  if (j.deporte === 'tenis') {
    if (/ret|aband|w\.?\s?o|walk/i.test(raro) || !m.sets?.length) return null; // un retiro se paga distinto en cada casa
    const a = m.sets.filter((s) => s[0] > s[1]).length, b = m.sets.filter((s) => s[1] > s[0]).length, ga = suma(m.sets.map((s) => s[0])), gb = suma(m.sets.map((s) => s[1]));
    if (m.estado === 'final' && (Math.max(a, b) < 2 || !m.sets.every(completo))) return null;
    if (j.mercado === 'ml') return ladoVale ? (a === b ? null : signo(k * (a - b))) : null;
    if (j.mercado === 'first_set') return ladoVale && m.sets[0][0] !== m.sets[0][1] ? signo(k * (m.sets[0][0] - m.sets[0][1])) : null;
    if (j.mercado === 'games_hcp') return ladoVale && L != null ? signo(k * (ga - gb) + L) : null;
    return j.mercado === 'ou_games' ? total(ga + gb) : j.mercado === 'ou_sets' ? total(m.sets.length) : null;
  }
  // Fútbol: los mercados son a 90 minutos; con prórroga o penales el marcador final no sirve.
  if (![m.local, m.visitante].every((x) => Number.isFinite(x)) || (j.deporte === 'futbol' && /pr[oó]rr|penal|\bpens?\b|\baet\b|extra/i.test(raro))) return null;
  const d = m.local - m.visitante;
  if (j.deporte === 'mesa') { // el marcador es en sets; uno que se cortó antes del tercero no se califica
    if (m.estado === 'final' && Math.max(m.local, m.visitante) !== 3) return null;
    if (j.mercado === 'ou_sets') return total(m.local + m.visitante);
    if (j.mercado === 'sets') return /^\d-\d$/.test(lado) ? (lado === `${m.local}-${m.visitante}` ? 'ganada' : 'perdida') : null;
    if (j.mercado !== 'ml') return null;
  }
  switch (j.mercado) {
    case 'ml': return ladoVale ? signo(k * d) : null;
    case '1x2': return lado === 'Empate' ? (d === 0 ? 'ganada' : 'perdida') : ladoVale ? (k * d > 0 ? 'ganada' : 'perdida') : null;
    case 'dnb': return ladoVale ? signo(k * d) : null;
    case 'dc': { const si = { 'Local o empate': d >= 0, 'Empate o visitante': d <= 0, 'Local o visitante': d !== 0 }[lado]; return si == null ? null : si ? 'ganada' : 'perdida'; }
    case 'btts': return ['Sí', 'No'].includes(lado) ? ((m.local > 0 && m.visitante > 0) === (lado === 'Sí') ? 'ganada' : 'perdida') : null;
    case 'spread': case 'ah': return ladoVale && L != null ? signo(k * d + L) : null;
    case 'ou': case 'aou': return total(m.local + m.visitante);
    case 'ou_home': return total(m.local);
    case 'ou_away': return total(m.visitante);
    case 'wtn_home': case 'wtn_away': return ['Sí', 'No'].includes(lado) ? (((j.mercado === 'wtn_home' ? d > 0 && m.visitante === 0 : d < 0 && m.local === 0)) === (lado === 'Sí') ? 'ganada' : 'perdida') : null;
    case 'cs': return /^\d+-\d+$/.test(lado) ? (lado === `${m.local}-${m.visitante}` ? 'ganada' : 'perdida') : null;
    default: return null; // jugador, córners…: se le pregunta a la persona
  }
}
export const textoMarcador = (m) => (m?.sets?.length ? m.sets.map((s) => `${s[0]}-${s[1]}`).join(' ') : Number.isFinite(m?.local) && Number.isFinite(m?.visitante) ? `${m.local}-${m.visitante}` : null);

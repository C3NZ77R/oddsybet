// De cómo nombra una jugada la persona («gana Nacional», «menos de 2.5», «1X») a la opción que publicamos en ese partido, para pedirle
// a /api/app/combina cuánto vale una combinada del mismo partido. Si no se entiende o no la tenemos, se dice cuál y qué sí hay:
// escoger otra parecida daría el número de una apuesta que nadie pidió.
import { ladoDe } from './conjunta.mjs';
import { normName } from './predict.mjs';
import { corto } from './app2/comun.mjs';

const POR_LADO = new Set(['1x2', 'first_goal', 'qualify', 'dnb', 'ml', 'spread', 'ah', 'games_hcp', 'first_set', 'win_set', 'h1_ml', 'h1_spread', 'q1_ml', 'q1_spread']), MAS_MENOS = /^(ou|aou|ou_home|ou_away|ou_t1|ou_games|ou_sets|cards|corners|shots|sot|fouls|saves|pts_home|pts_away|h1_ou|q1_ou)$/;
const palabras = (s) => normName(s).split(/[^a-z0-9]+/).filter(Boolean);
// Lo que distingue a un equipo del otro: «Real Madrid» contra «Real Sociedad» se reconoce por «madrid».
const propias = (yo, otro) => { const ajenas = new Set(palabras(otro?.name)); return new Set([...palabras(yo?.name).filter((w) => w.length > 2 && !ajenas.has(w)), ...palabras(yo?.abbr).filter((w) => w.length > 1 && !ajenas.has(w))]); };

/** 0 local (o primer jugador), 1 empate, 2 visitante; varios si nombra a más de uno. */
function ladosDe(texto, g) {
  const t = normName(texto), solo = ['1', 'x', '2'].indexOf(t); if (solo >= 0) return [solo];
  // «Cavs» es Cavaliers y «Wolves» es Timberwolves.
  const ws = palabras(texto), es = (w, u) => w === u || (w.length > 3 && (u.startsWith(w.replace(/s$/, '')) || u.endsWith(w))), tiene = (xs) => ws.some((w) => [...xs].some((u) => es(w, u))), out = [];
  if (tiene(propias(g.home, g.away)) || ws.includes('local')) out.push(0);
  if (ws.some((w) => w === 'empate' || w === 'empatan' || w === 'ninguno' || w === 'nadie')) out.push(1);
  if (tiene(propias(g.away, g.home)) || ws.includes('visitante')) out.push(2);
  return out;
}
function posicion(key, texto, g, opciones) {
  const t = normName(texto), ws = palabras(texto), lados = ladosDe(texto, g);
  if (MAS_MENOS.test(key)) { const mas = ws.some((w) => w === 'mas' || w === 'over'), menos = ws.some((w) => w === 'menos' || w === 'under'); return mas === menos ? -1 : mas ? 0 : 1; }
  if (key === 'btts') return ws[0] === 'no' || ws.includes('alguno') ? 1 : /^(si|yes|ambos|marcan|los dos)\b/.test(t) ? 0 : -1;
  if (key === 'wtn_home' || key === 'wtn_away') return ws[0] === 'no' ? 1 : /^(si|yes)\b/.test(t) || lados.length === 1 ? 0 : -1; // «el City gana sin que le marquen»
  if (key === 'cs' || key === 'sets') return opciones.findIndex((o) => o.nombre === /\d+-\d+/.exec(t)?.[0]);
  if (key === 'dc') {
    const cual = ws.includes('1x') ? 0 : ws.includes('12') ? 1 : ws.includes('x2') ? 2 : /no empat/.test(t) || (lados.includes(0) && lados.includes(2)) ? 1
      : /no pierde/.test(t) || lados.includes(1) ? (lados.includes(0) ? 0 : lados.includes(2) ? 2 : -1) : -1;
    return cual < 0 ? -1 : opciones.findIndex((o, k) => ladoDe('dc', o.nombre, k) === cual);
  }
  if (!POR_LADO.has(key) || lados.length !== 1) return -1;
  if (key === 'first_goal') return lados[0];
  if (key === '1x2') return opciones.findIndex((o, k) => ladoDe('1x2', o.nombre, k) === lados[0]);
  return lados[0] === 1 ? -1 : lados[0] ? 1 : 0;
}

const coma = (x) => String(x).replace('.', ',');
/** Una jugada de jugador de la NBA: leg { pick, player, stat, line } y las líneas de /api/app/lineas de ese partido → la jugada de lib/conjunta.mjs con su
 *  texto, o { error }. Solo la línea que tenemos: la probabilidad de otra sería inventada. */
export function jugadorDe({ pick, player, stat, line }, lineas) {
  const quien = palabras(player || pick), hay = lineas.filter((l) => { const n = palabras(l.jugador); return player ? quien.length && quien.every((w) => n.includes(w)) : n.some((w) => w.length > 2 && quien.includes(w)); }), nombres = [...new Set(hay.map((l) => l.jugador))];
  if (nombres.length !== 1) return { error: nombres.length ? 'Hay varios que se llaman así: ' + nombres.join(', ') + '. ¿Cuál?' : 'No tenemos líneas de «' + (player || pick) + '» en este partido.' };
  const suyas = stat ? hay.filter((l) => l.stat === stat) : hay, de = (l) => 'Más o menos de ' + coma(l.linea) + ' ' + l.statNombre;
  if (suyas.length !== 1 || (Number.isFinite(line) && line !== suyas[0].linea)) return { error: (suyas.length === 1 ? 'Oddsy no tiene esa línea. De ' : 'De ') + nombres[0] + ' hay: ' + (suyas.length ? suyas : hay).map(de).join('; ') + '.' };
  const l = suyas[0], ws = palabras(pick), menos = ws.some((w) => w === 'menos' || w === 'under'), mas = ws.some((w) => w === 'mas' || w === 'over'); if (menos === mas) return { error: 'Falta decir si es más o menos de ' + coma(l.linea) + ' ' + l.statNombre + '.' };
  const lado = menos ? 1 : 0, p = (l.lado === 'menos') === menos ? l.p : 1 - l.p;
  return { key: 'jugador', liga: l.liga, quien: l.jid, stat: l.stat, local: corto(l.local, l.liga) === l.equipo, lado, p, texto: l.jugador + ': ' + (menos ? 'menos' : 'más') + ' de ' + coma(l.linea) + ' ' + l.statNombre };
}

/** leg: { market, pick, line }. mercados: los de un partido de la app. → { id: 'mercado:k:línea' } o { error }. */
export function jugadaDe({ market, pick, line }, mercados, g) {
  const de = mercados.filter((m) => m.key === market);
  if (!de.length) return { error: 'Oddsy no tiene ese mercado en este partido («' + (pick || market) + '»). Hay: ' + [...new Set(mercados.map((m) => m.label.replace(/ (local )?[+\-−]?\d+([.,]\d+)?$/, '')))].join(', ') + '.' };
  const n = Number.isFinite(line) ? line : /^(cs|sets)$/.test(market) ? NaN : Number(/(?<![\w.,])[+\-−]?\d+(?:[.,]\d+)?(?![\w])/.exec(pick)?.[0].replace('−', '-').replace(',', '.')); // «76ers +5.5» es 5.5
  const con = de.map((m) => ({ m, k: posicion(market, pick, g, m.opciones) })).filter(({ m, k }) => m.opciones[k]);
  if (!con.length) return { error: 'No entendí cuál jugada es «' + (pick || market) + '». Hay: ' + de[0].opciones.slice(0, 6).map((o) => o.texto).join('; ') + '.' };
  const linea = ({ m, k }) => m.opciones[k].linea ?? null, sin = con.find((x) => linea(x) == null);
  const una = sin ?? (Number.isFinite(n) ? con.find((x) => linea(x) === n) : con.length === 1 ? con[0] : null);
  if (!una) return { error: (Number.isFinite(n) ? 'Oddsy no tiene esa línea. Hay: ' : 'Falta la línea. Hay: ') + con.slice(0, 8).map(({ m, k }) => m.opciones[k].texto).join('; ') + '.' };
  return { id: market + ':' + una.k + ':' + (linea(una) ?? '') };
}

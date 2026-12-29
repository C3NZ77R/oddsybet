// Piezas comunes de los datos de Oddsy 2.0 (/api/app/*): formas de equipo y partido, y el nombre de cada jugada en palabras.
import { leagueById } from '../../public/leagues.js';

export const HORA = 3_600_000, DIA = 24 * HORA;
export const DEPORTE = { soccer: 'futbol', basketball: 'basket', tennis: 'tenis', tabletennis: 'mesa' };
export const SPORT = { futbol: 'soccer', basket: 'basketball', tenis: 'tennis', mesa: 'tabletennis' };
export const deporteDe = (liga) => DEPORTE[leagueById(liga)?.sport] ?? null;
export const nombreLiga = (liga) => ({ ucl: 'Champions League' })[liga] ?? leagueById(liga)?.title ?? liga;
export const r2 = (x) => (x == null ? null : +(+x).toFixed(2)), r3 = (x) => (x == null ? null : +(+x).toFixed(3));
// desde: hacia arriba, como minOdds (lib/markets.mjs): redondeando al más cercano, la mitad de las veces dejaba menos del 5 %.
export const vale = (p) => r2(1 / p), desde = (p) => Math.ceil(Math.round(10500 / p) / 100) / 100;
// La jugada estrella no se nombra ni se insinúa. En los mercados con línea se esconde el mercado entero de ese partido: si la
// línea se mueve medio punto, la misma jugada saldría con otro número. En los demás, esa selección.
const CON_LINEA = new Set(['ou', 'ou_games', 'ou_sets', 'ou_set1', 'spread', 'games_hcp', 'pts_home', 'pts_away', 'h1_ou', 'h1_spread', 'q1_ou', 'q1_spread']);
export const esEstrella = (oculta, mercado, seleccion) => mercado === oculta.mercado && (CON_LINEA.has(mercado) || seleccion === oculta.seleccion);
export const diaBogota = (ms) => new Date(ms - 5 * HORA).toISOString().slice(0, 10); // 'YYYY-MM-DD'
export const ymd = (ms) => diaBogota(ms).replaceAll('-', '');
// Un partido se nombra siempre '<liga>-<id>': los ids de dos fuentes o ligas pueden coincidir.
export const claveDe = (liga, id) => `${liga}-${id}`;
export function partirClave(clave) {
  const m = /^([a-z0-9]{2,14})-((?:ls)?\d{1,12})$/.exec(String(clave ?? ''));
  // «ls…» solo lo usan partidos de tenis: en otra liga la fuente respondía con un error en vez de «no existe».
  return m && leagueById(m[1]) && (!m[2].startsWith('ls') || deporteDe(m[1]) === 'tenis') ? { liga: m[1], id: m[2] } : null;
}

const HEX = /^#?[0-9a-f]{6}$/i;
const tono = (s) => { let n = 0; for (const c of String(s ?? '')) n = (n * 31 + c.codePointAt(0)) >>> 0; return `hsl(${n % 360} 45% 38%)`; };
const aHex = (hsl) => { const [h, s, l] = hsl.match(/\d+/g).map(Number), a = (s / 100) * Math.min(l / 100, 1 - l / 100), f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${f(0)}${f(8)}${f(4)}`; };
const sinTilde = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '');
const siglaPersona = (n) => sinTilde(n).split(/[\s-]+/).filter(Boolean).at(-1)?.slice(0, 3).toUpperCase() ?? '?';
// Nombre corto para titulares: en la NBA y la WNBA, el apodo del equipo («Grizzlies»); en tenis, el apellido; en fútbol, sin «FC».
const CIUDADES = /^(LA|Los Angeles|New York|New Orleans|Golden State|San Antonio|Oklahoma City|Portland Trail|Las Vegas|Washington|Minnesota|Atlanta|Boston|Brooklyn|Charlotte|Chicago|Cleveland|Connecticut|Dallas|Denver|Detroit|Houston|Indiana|Memphis|Miami|Milwaukee|Orlando|Philadelphia|Phoenix|Sacramento|Seattle|Toronto|Utah) /;
export function corto(nombre, liga) {
  const n = String(nombre ?? '').trim();
  if (liga === 'nba' || liga === 'wnba') return n.replace(CIUDADES, '') || n;
  if (['tenis', 'mesa'].includes(deporteDe(liga))) return n.includes('/') ? n : n.split(/\s+/).slice(1).join(' ') || n;
  return n.replace(/^(FC|CF|AC|AS|SC|RC) | (FC|CF|AFC|SC)$/g, '').trim() || n;
}
// Equipo o tenista → { id, nombre, corto, abbr, color, record, puntos, ranking? }. En tenis el puesto llega como récord («#12») y
// la sigla como nombre corto («J. Sinner»): lib/markets.mjs, tennisGame.
export function equipoDe(t, liga) {
  if (!t) return null;
  const tenis = deporteDe(liga) === 'tenis', c = HEX.test(t.color ?? '') ? `#${String(t.color).replace('#', '')}` : aHex(tono(t.name)), puesto = t.rank ?? /^#(\d+)$/.exec(t.record ?? '')?.[1];
  const puntos = t.score == null || t.score === '' ? null : Number(t.score);
  return { id: t.id == null ? null : String(t.id), nombre: t.name, corto: corto(t.name, liga), abbr: tenis || deporteDe(liga) === 'mesa' ? siglaPersona(t.name.replace(/ (\d{4}|[SJ]r\.?)$/, '')) : t.abbr || sinTilde(t.name).slice(0, 3).toUpperCase(),
    color: c.toLowerCase(), record: tenis ? null : t.record ?? null, puntos: Number.isFinite(puntos) ? puntos : null, ...(tenis && { ranking: puesto == null ? null : Number(puesto) }) };
}

// La jugada en palabras. nombre = la selección como la nombra Oddsy ('Local', 'Empate', 'Más', el tenista, 'A'…).
export const MERCADO = { ml: 'Ganador', '1x2': 'Resultado', dnb: 'Empate no válido', dc: 'Doble oportunidad', ou: 'Total', aou: 'Total asiático', btts: 'Ambos marcan', spread: 'Hándicap', ah: 'Hándicap', cs: 'Marcador exacto',
  first_set: 'Primer set', games_hcp: 'Hándicap de juegos', ou_games: 'Total de juegos', ou_set1: 'Juegos del primer set', ou_sets: 'Total de sets', ou_home: 'Goles del local', ou_away: 'Goles del visitante',
  pts_home: 'Puntos del local', pts_away: 'Puntos del visitante', h1_ml: 'Quién gana la primera mitad', h1_spread: 'Hándicap de la primera mitad', h1_ou: 'Puntos de la primera mitad',
  q1_ml: 'Quién gana el primer cuarto', q1_spread: 'Hándicap del primer cuarto', q1_ou: 'Puntos del primer cuarto',
  qualify: 'Quién pasa la llave', ou_t1: 'Goles del primer tiempo', first_goal: 'Quién marca primero', wtn_home: 'Local gana sin que le marquen', wtn_away: 'Visitante gana sin que le marquen',
  sets: 'Resultado en sets', win_set: 'Gana al menos un set', corners_ou: 'Tiros de esquina', corners_home_ou: 'Tiros de esquina del local', corners_away_ou: 'Tiros de esquina del visitante', corners_1x2: 'Quién saca más tiros de esquina',
  cards_ou: 'Tarjetas', cards_home_ou: 'Tarjetas del local', cards_away_ou: 'Tarjetas del visitante', cards_1x2: 'Quién recibe más tarjetas',
  shots_ou: 'Remates', shots_home_ou: 'Remates del local', shots_away_ou: 'Remates del visitante', shots_1x2: 'Quién remata más',
  sot_ou: 'Remates al arco', sot_home_ou: 'Remates al arco del local', sot_away_ou: 'Remates al arco del visitante', sot_1x2: 'Quién remata más al arco',
  fouls_ou: 'Faltas', fouls_home_ou: 'Faltas del local', fouls_away_ou: 'Faltas del visitante', fouls_1x2: 'Quién comete más faltas',
  saves_ou: 'Atajadas', saves_home_ou: 'Atajadas del arquero local', saves_away_ou: 'Atajadas del arquero visitante', saves_1x2: 'Qué arquero ataja más' };
const plano = (s) => sinTilde(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// ¿«J. Sinner» es Jannik Sinner? La misma inicial y el mismo final del nombre.
const esCorto = (n, completo) => { const m = /^(\p{L})\.?\s*(?:\p{L}\.\s*)*(.+)$/u.exec(String(n ?? '')), c = plano(completo); return !!m && /^\p{L}\./u.test(n) && c[0] === plano(m[1]) && ` ${c}`.endsWith(` ${plano(m[2])}`); };
const TIRO = { corners: 'tiros de esquina', cards: 'tarjetas', shots: 'remates', sot: 'remates al arco', fouls: 'faltas', saves: 'atajadas' };
export function textoJugada({ liga, key, label, nombre, linea = null, local, visitante }) {
  const dep = deporteDe(liga), L = corto(local, liga), V = corto(visitante, liga), u = { basket: 'puntos', tenis: 'juegos', mesa: 'sets' }[dep] ?? 'goles';
  const esL = ['Local', 'A'].includes(nombre) || nombre === local, esV = ['Visitante', 'Visita', 'B'].includes(nombre) || nombre === visitante;
  const t = esL ? L : esV ? V : dep === 'tenis' && esCorto(nombre, local) ? L : dep === 'tenis' && esCorto(nombre, visitante) ? V : nombre;
  const n = linea == null ? '' : String(linea).replace('.', ',').replace('-', '−'), s = linea > 0 ? `+${n}` : n;
  const tiro = /^(corners|cards|shots|sot|fouls|saves)_(?:(home|away)_)?(ou|1x2)$/.exec(key ?? '');
  if (tiro) {
    const cosa = TIRO[tiro[1]], de = tiro[2] && (tiro[2] === 'home' ? L : V);
    if (tiro[3] === '1x2') return nombre === 'Empate' ? `Igual número de ${cosa}` : `${t}: más ${cosa}`;
    return `${de ? `${de}: ${String(nombre).toLowerCase()}` : nombre} de ${n} ${cosa}`;
  }
  const tramo = /^(h1|q1)_(ml|spread|ou)$/.exec(key ?? '');
  if (tramo) {
    const cual = tramo[1] === 'h1' ? 'la primera mitad' : 'el primer cuarto';
    return tramo[2] === 'ml' ? `${t} gana ${cual} (si empatan, te devuelven)` : tramo[2] === 'ou' ? `${nombre} de ${n} puntos en ${cual}` : `${t} ${s} puntos en ${cual}`;
  }
  switch (key) {
    case 'pts_home': return `${L}: ${String(nombre).toLowerCase()} de ${n} puntos`;
    case 'pts_away': return `${V}: ${String(nombre).toLowerCase()} de ${n} puntos`;
    case 'ml': case '1x2': return nombre === 'Empate' ? 'Empate' : `Gana ${t}`;
    case 'dnb': return `Gana ${t} (si empatan, te devuelven)`;
    case 'dc': return nombre === 'Local o empate' ? `${L} no pierde` : nombre === 'Empate o visitante' ? `${V} no pierde` : 'No empatan';
    case 'btts': return nombre === 'Sí' ? 'Marcan los dos equipos' : 'Alguno se queda sin marcar';
    case 'ou': case 'aou': case 'ou_games': return `${nombre} de ${n} ${u}`;
    case 'ou_sets': return `${nombre} de ${n} sets`;
    case 'ou_set1': return `${nombre} de ${n} juegos en el primer set`;
    case 'ou_home': return `${L}: ${String(nombre).toLowerCase()} de ${n} goles`;
    case 'ou_away': return `${V}: ${String(nombre).toLowerCase()} de ${n} goles`;
    case 'ou_t1': return `${nombre} de ${n} goles en el primer tiempo`;
    case 'qualify': return `Pasa ${t}`;
    case 'first_goal': return nombre === 'Ninguno' ? 'No hay goles' : `${t} marca primero`;
    case 'wtn_home': case 'wtn_away': { const q = key === 'wtn_home' ? L : V; return nombre === 'No' ? `${q} no gana, o le marcan` : `${q} gana sin que le marquen`; }
    case 'first_set': return `${t} gana el primer set`;
    case 'spread': case 'ah': case 'games_hcp': return linea === 0 ? `Gana ${t} (si empatan, te devuelven)` : `${t} ${s} ${u}`;
    case 'cs': return `Marcador ${nombre}`;
    case 'sets': { const m = /^(\d)-(\d)$/.exec(nombre ?? ''); return !m ? `Sets: ${nombre}` : +m[1] > +m[2] ? `${L} gana ${m[1]}-${m[2]} en sets` : `${V} gana ${m[2]}-${m[1]} en sets`; }
    case 'win_set': { // de quién es lo dice la etiqueta: «J. Sinner gana al menos un set»
      const quien = String(label ?? '').replace(/ gana al menos un set$/, ''), q = quien === 'A' || quien === 'Local' || quien === local || esCorto(quien, local) ? L : quien === 'B' || quien === 'Visitante' || quien === visitante || esCorto(quien, visitante) ? V : quien;
      return nombre === 'No' ? `${q} no gana ningún set` : `${q} gana al menos un set`;
    }
    default: return `${label ?? key}: ${t}`;
  }
}

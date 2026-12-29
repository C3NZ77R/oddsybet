// La jugada estrella: como mucho una por deporte y día, elegida con reglas fijas, congelada al crearla y guardada en el
// servidor hasta que cada quien la abre con gemas. Si falla o se anula, las gemas vuelven. Cerrada, la ve todo el mundo,
// también las que fallaron. Si ningún partido cumple, ese día no hay estrella.
import { leagueById } from '../../public/leagues.js';
import { DEPORTE, DIA, HORA, SPORT, diaBogota, nombreLiga, partirClave, r2, ymd } from '../app2/comun.mjs';
import { VOID_AFTER_MS, gradePick, marcadorDe, resultsOf } from '../picklog.mjs';
import { rateOk } from '../ratelimit.mjs';
import { falla, frena, saldoDe } from './gemas.mjs';
import { olvidaCopias } from './oculta.mjs';
import { CERRAR_TRAS_MS, tardeEnEspn } from './predicciones.mjs';
import { COSTO_ESTRELLA } from './premios.mjs';

const enc = encodeURIComponent, iso = (x) => new Date(x).toISOString();

// ---------- reglas ----------
export const REGLAS = Object.freeze({
  antesMin: HORA, antesMax: 30 * HORA, // cuánto falta para que empiece
  cuota: 1.4, p: 0.55, // con precio de Betano, que además pague «desde» o más
  pSinPrecio: 0.6, valeSinPrecio: 1.4,
  brecha: 0.10, // más lejos del mercado casi siempre fallamos nosotros
  margen: 1.05, // lo que la casa se guarda en una cuota, para sacar qué cree de verdad
  horaMin: 7, horaSinPrecio: 12, // en Bogotá: de madrugada casi no hay precios leídos; sin precio, solo desde el mediodía
});
// Leída hace menos de 6 h, o de 1 h si faltan menos de 3: ahí la cuota se mueve (lo mismo que freshness en lib/markets.mjs).
const lecturaFresca = (j, now) => { const t = Date.parse(j.leida); return Number.isFinite(t) && now - t < (Date.parse(j.inicio) - now < 3 * HORA ? HORA : 6 * HORA); };

// Lado con el que se califica (gradePick). null: no se sabe calificar, así que no puede ser estrella.
const DOS = { ou: ['Más', 'Menos'], ou_games: ['Más', 'Menos'], ou_sets: ['Más', 'Menos'], ou_set1: ['Más', 'Menos'], btts: ['Sí', 'No'], dc: ['Local o empate', 'Local o visitante', 'Empate o visitante'], '1x2': ['Local', 'Empate', 'Visitante'] };
const DE_EQUIPO = new Set(['ml', 'dnb', 'spread', 'first_set', 'games_hcp']);
const CON_LINEA = new Set(['ou', 'ou_games', 'ou_sets', 'ou_set1', 'spread', 'games_hcp']);
export function ladoDe(j) {
  if (CON_LINEA.has(j.mercado) && !Number.isFinite(j.linea)) return null;
  if (DOS[j.mercado]) { const i = DOS[j.mercado].indexOf(j.seleccion); return i < 0 ? null : i; }
  if (!DE_EQUIPO.has(j.mercado)) return null;
  const es = (e, letra, lado) => [letra, lado, e?.nombre, e?.corto, e?.abbr].includes(j.seleccion);
  const a = es(j.local, 'A', 'Local'), b = es(j.visitante, 'B', 'Visitante');
  return a === b ? null : a ? 0 : 1;
}

/** ¿Sirve de estrella ahora? → 'precio' | 'sin-precio' | null */
export function sirve(j, now) {
  const falta = Date.parse(j.inicio) - now, precio = j.casas?.betano;
  if (j.duda) return null; // Betano la paga muy distinto a lo que decimos y no hay otra casa para saber quién se equivoca
  if (!(falta >= REGLAS.antesMin && falta <= REGLAS.antesMax) || ladoDe(j) == null || !(j.p > 0 && j.p < 1)) return null;
  if (j.pApertura != null && Math.abs(j.p - j.pApertura) > REGLAS.brecha) return null;
  if (precio > 1 && lecturaFresca(j, now)) return precio >= j.desde && precio >= REGLAS.cuota && j.p >= REGLAS.p && Math.abs(j.p - 1 / (precio * REGLAS.margen)) <= REGLAS.brecha ? 'precio' : null;
  return j.p >= REGLAS.pSinPrecio && j.vale >= REGLAS.valeSinPrecio ? 'sin-precio' : null;
}
// Entre las que cumplen, la que más se da; si empatan, la que mejor paga.
// El tenis de mesa va sin jugada estrella: su porcentaje es el de las propias casas, no hay nada nuestro que destacar.
const CON_ESTRELLA = Object.keys(SPORT).filter((d) => d !== 'mesa');
const mejor = (a, b) => b.p - a.p || (b.casas?.betano ?? 0) - (a.casas?.betano ?? 0) || String(a.id).localeCompare(String(b.id));
export function escoge(jugadas, { now, usados = new Set() }) {
  const hora = new Date(now - 5 * HORA).getUTCHours(), out = {};
  if (hora < REGLAS.horaMin) return out;
  for (const dep of CON_ESTRELLA) {
    const l = jugadas.filter((j) => j.deporte === dep && !usados.has(j.partido)).map((j) => [j, sirve(j, now)]);
    const de = (t) => l.filter(([, x]) => x === t).map(([j]) => j).sort(mejor)[0];
    const j = de('precio') ?? (hora >= REGLAS.horaSinPrecio ? de('sin-precio') : null);
    if (j) out[dep] = j;
  }
  return out;
}

// ---------- el porqué, con los números de la jugada ----------
const c2 = (x) => Number(x).toFixed(2), cien = (p) => Math.round(p * 100);
const RIESGO = {
  '1x2': (j) => (j.seleccion === 'Empate' ? 'Un gol tarde la daña: tiene que quedar empatado a los 90 minutos.' : 'El empate también la hace perder: cuenta el marcador a los 90 minutos.'),
  dnb: () => 'La daña un gol en contra al final. Si empatan, se anula y vuelven tus gemas.',
  dc: () => 'Solo se pierde con un resultado, por eso paga menos. Cuenta el marcador a los 90 minutos.',
  btts: (j) => (j.seleccion === 'Sí' ? 'La daña un equipo que se encierre y no marque.' : 'La daña un partido abierto, con gol de cada lado.'),
  ou: (j) => (j.seleccion === 'Más' ? 'La daña un partido lento, de pocas llegadas.' : j.deporte === 'basket' ? 'La daña un partido rápido, o que se vaya a tiempo extra: esos puntos cuentan.' : 'La daña un gol temprano, que abre el partido.'),
  spread: () => 'No basta con ganar o perder: la diferencia de puntos decide, y se mueve mucho en los últimos minutos.',
  first_set: () => 'Un set es corto: un solo quiebre la puede dañar.',
};
const RIESGO_DEP = { basket: 'Una baja de última hora cambia todo: mira quién juega antes de decidir.', futbol: 'Un gol temprano o una roja cambian el partido.', tenis: 'Un mal día con el saque la puede dañar. Si alguno se retira, puede quedar anulada.' };
export function analiza(j, tipo) {
  const n = cien(j.p), precio = tipo === 'precio' ? j.casas.betano : null;
  const mercado = j.pApertura == null ? '' : ` El mercado abrió dándole ${cien(j.pApertura)} de cada 100${Math.abs(j.p - j.pApertura) <= 0.03 ? ', casi lo mismo que nosotros' : j.p > j.pApertura ? '; nosotros le vemos un poco más' : '; nosotros le vemos un poco menos'}.`;
  return {
    porque: `Nuestra estimación: se da ${n} de cada 100 veces. Por eso vale ${c2(j.vale)}${precio ? `, y Betano la paga a ${c2(precio)}` : ''}.${mercado}`,
    riesgo: `Falla unas ${100 - n} de cada 100 veces. ${RIESGO[j.mercado]?.(j) ?? RIESGO_DEP[j.deporte]}`,
    limite: precio ? `Si la cuota baja de ${c2(j.desde)}, ya no vale la pena: déjala pasar.` : `No tenemos un precio reciente de Betano. Solo vale la pena si te la pagan a ${c2(j.desde)} o más.`,
  };
}

// ---------- formas ----------
const deporteDe = (f) => DEPORTE[f.sport];
// Lo único que se sabe sin abrirla: deporte, liga e inicio. La jugada va aparte, solo si ya se puede ver.
function estrellaDe(f, { abierta, ve }) {
  const base = { id: f.id, deporte: deporteDe(f), liga: f.league, ligaNombre: nombreLiga(f.league), inicio: iso(f.game_start), dia: f.day, estado: f.status, abierta, abiertas: f.abiertas };
  if (!ve) return base;
  const { side, ...jugada } = f.pick;
  return { ...base, jugada: { ...jugada, ...(f.status !== 'pendiente' && { estado: f.status, marcador: f.score }) } };
}
const TODAS = async (x) => (await import('../app2/cartelera.mjs')).todasLasJugadas(x);

export function crearEstrella({ jugadas = TODAS, resultados = resultsOf, limite = rateOk } = {}) {
  // Con la cuenta de cuántas personas la abrieron (nunca quiénes).
  const lee = async (db, filtro) => (await db.rest(`oddsy_stars?${filtro}&select=*,oddsy_star_opens(count)`)).map(({ oddsy_star_opens: n, ...f }) => ({ ...f, abiertas: n?.[0]?.count ?? 0 }));

  async function elegir({ db, now = Date.now(), left = () => true }) {
    if (!left()) return { omitido: 'sin tiempo' };
    const dia = diaBogota(now), previas = await db.rest(`oddsy_stars?day=gte.${diaBogota(now - 3 * DIA)}&select=day,sport,league,game_id`);
    const listas = new Set(previas.filter((f) => f.day === dia).map(deporteDe));
    if (listas.size === CON_ESTRELLA.length || new Date(now - 5 * HORA).getUTCHours() < REGLAS.horaMin) return { nuevas: [] };
    const r = await jugadas({ db, now }), todas = Array.isArray(r) ? r : r?.jugadas ?? [];
    const elegidas = Object.entries(escoge(todas, { now, usados: new Set(previas.map((f) => `${f.league}-${f.game_id}`)) })).filter(([dep]) => !listas.has(dep));
    if (!elegidas.length) return { nuevas: [] };
    const filas = elegidas.map(([dep, j]) => {
      const { id } = partirClave(j.partido), tipo = sirve(j, now);
      return { id: `${dia}-${dep}`, day: dia, sport: SPORT[dep], league: j.liga, game_id: id, espn_date: ymd(Date.parse(j.inicio)), game_start: iso(j.inicio),
        pick: { ...j, casas: { betano: tipo === 'precio' ? j.casas.betano : null }, side: ladoDe(j), analisis: analiza(j, tipo) } };
    });
    await db.rest('oddsy_stars?on_conflict=id', { method: 'POST', body: filas, prefer: 'resolution=ignore-duplicates' }); // dos corridas a la vez: queda la primera
    await olvidaCopias(db);
    return { nuevas: filas.map((f) => f.id) };
  }

  async function cerrar({ db, now = Date.now(), left = () => true }) {
    const out = { cerradas: 0, devueltas: 0, fallas: 0 };
    for (const f of await db.rest('oddsy_stars?status=eq.pendiente&select=id,sport,league,game_id,espn_date,game_start,pick&order=game_start&limit=50')) {
      if (!left()) break;
      const viejo = now - Date.parse(f.game_start);
      try {
        const lg = leagueById(f.league), dia = async (d) => (lg ? (await resultados(lg, d)).get(f.game_id) : null);
        const r = await dia(f.espn_date) ?? (viejo > 6 * HORA || tardeEnEspn(f.game_start, f.espn_date) ? await dia(ymd(Date.parse(f.game_start) + DIA)) : null); // ver predicciones.mjs: ESPN a veces lo pasa al día siguiente
        const g = r ? gradePick({ sport: f.sport, market: f.pick.mercado, side: f.pick.side, line: f.pick.linea }, r) : viejo > VOID_AFTER_MS ? { status: 'nula' } : null;
        // Aplazado antes de empezar: se anula ya, para que nadie más la abra. Lo demás espera a que el partido acabe.
        if (!g || (viejo < CERRAR_TRAS_MS && g.status !== 'nula')) continue;
        out.devueltas += await db.rpc('oddsy_star_settle', { p_star: f.id, p_status: g.status, p_score: r ? marcadorDe(f.sport, r) : null });
        out.cerradas++;
      } catch (e) { out.fallas++; console.error('estrella: no se cerró', f.id, e.message); }
    }
    return out;
  }

  const rutas = {
    'GET estrellas': { publica: true, fn: async ({ yo, db, now, ip }) => {
      await frena(limite, db, `estrellas:${ip}`, 60);
      const [filas, cerradas, mias] = await Promise.all([
        lee(db, `or=(day.gte.${diaBogota(now - 6 * DIA)},status.eq.pendiente)&order=day.desc,game_start&limit=40`),
        db.paged('oddsy_stars?status=in.(ganada,perdida)&select=status,p:pick->>p&order=id'),
        yo ? db.rest(`oddsy_star_opens?user_id=eq.${enc(yo.id)}&select=star_id&order=at.desc&limit=200`) : [],
      ]);
      const abiertas = new Set(mias.map((x) => x.star_id)), n = cerradas.length;
      return {
        costo: COSTO_ESTRELLA,
        estrellas: filas.map((f) => { const abierta = yo?.creador === true || abiertas.has(f.id); return estrellaDe(f, { abierta, ve: abierta || f.status !== 'pendiente' }); }),
        historial: { n, ganadas: cerradas.filter((f) => f.status === 'ganada').length, dicho: n ? r2(cerradas.reduce((s, f) => s + Number(f.p), 0) / n) : null },
      };
    } },
    'POST estrella-abrir': async ({ yo, db, body }) => {
      await frena(limite, db, `estrella:${yo.id}`, 30);
      if (typeof body.id !== 'string' || !/^\d{4}-\d{2}-\d{2}-(futbol|basket|tenis)$/.test(body.id)) throw falla(400, 'No reconocemos esa estrella.');
      const una = async () => (await lee(db, `id=eq.${enc(body.id)}`))[0], antes = await una();
      if (!antes) throw falla(404, 'Esa estrella no existe.');
      if (antes.status !== 'pendiente') { // ya cerró: se ve gratis
        const [suya, saldo] = await Promise.all([db.rest(`oddsy_star_opens?user_id=eq.${enc(yo.id)}&star_id=eq.${enc(body.id)}&select=star_id`), saldoDe(db, yo.id)]);
        return { ...estrellaDe(antes, { abierta: yo.creador || suya.length > 0, ve: true }), saldo };
      }
      const r = await db.rpc('oddsy_star_open', { p_user: yo.id, p_star: body.id, p_cost: COSTO_ESTRELLA, p_free: yo.creador });
      if (r.error === 'sin-gemas') throw falla(409, `Te faltan ${COSTO_ESTRELLA - r.balance} gemas para abrirla.`, 'sin-gemas');
      if (r.error) throw falla(409, 'Ese partido ya empezó: la estrella se destapa para todos cuando termine.', 'empezo');
      return { ...estrellaDe(await una(), { abierta: true, ve: true }), saldo: r.balance };
    },
  };
  return { rutas, elegir, cerrar };
}

export const { rutas, elegir: elegirEstrellas, cerrar: cerrarEstrellas } = crearEstrella();

// Partido: quién gana, la jugada, de dónde sale el número, qué la puede dañar y todo lo que se puede jugar. La misma pantalla
// sirve para todos los deportes, y para antes, durante y después del partido.
import { h, crudo, datos, pct, cuota, num, signo, hora, fecha, formato, cuando, falta, diaISO, ahora, escudo, cancha, anillo, regla, mejorCasa, veredicto, ver, dijimosPaso, repinta, enfoca, botonAviso, datosAviso, brindis, sello, DEPORTE, SUPERFICIE, RESULTADO } from '../base.js';
import { anota } from '../apuestas.js';
import { voto, resumen as miVoto, eleccion } from '../voto.js';
import { balon, CADA, ponMarcadores, proximaVuelta, seFueron, partes } from './hoy.js';

const R = (p) => Math.round(p * 100), coma = (x) => String(x).replace('.', ','), raya = (s) => String(s ?? '').replace(/(\d)-(\d)/g, '$1–$2');
const conComa = (t) => String(t ?? '').replace(/(\d)\.(\d)/g, '$1,$2').replace(/ -(?=\d)/, ' −').replace(/([+−]1) (?:(gol)es|(punto|juego)s)$/, '$1 $2$3'), mm = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${coma(Math.abs(x))}`;
const corto = (e) => e?.corto ?? e?.nombre ?? '', nom = (g, l) => corto(g[l]), otro = (l) => (l === 'local' ? 'visitante' : 'local'), LADOS = ['local', 'visitante'];
const suma = (a) => a.reduce((x, y) => x + y, 0), media = (a) => suma(a) / a.length, lista = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} y ${a.at(-1)}`), algunos = (a, n = 3) => (a.length <= n + 1 ? lista(a) : `${a.slice(0, n).join(', ')} y ${a.length - n} más`);
const UNI = { futbol: ['gol', 'goles'], basket: ['punto', 'puntos'], tenis: ['juego', 'juegos'], mesa: ['set', 'sets'] }, uni = (g, n = 2) => UNI[g.deporte][n === 1 ? 0 : 1];
const SUPER = { hard: 'cemento', dura: 'cemento', cemento: 'cemento', clay: 'arcilla', arcilla: 'arcilla', grass: 'cesped', cesped: 'cesped', 'césped': 'cesped' }, SUPN = Object.fromEntries(Object.entries(SUPERFICIE).map(([k, t]) => [k, t.toLowerCase()]));
const superficie = (g) => SUPER[String(g.superficie ?? g.tenis?.superficie ?? '').toLowerCase()] ?? null;
const principal = (g) => g.mercados?.find((m) => m.key === '1x2' || m.key === 'ml'), mejorOp = (m) => m?.opciones.reduce((a, b) => (b.p > a.p ? b : a));
const limpio = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

// A quién le va una selección: 'local' | 'visitante' | 'empate' | null (totales y demás)
export const ladoDe = (g, sel) => { const s = limpio(sel); if (['local', 'a', 'local o empate'].includes(s)) return 'local'; if (['visitante', 'b', 'empate o visitante'].includes(s)) return 'visitante'; if (s === 'empate') return 'empate';
  return LADOS.find((l) => s && (s === limpio(g[l].nombre) || (corto(g[l]).length > 2 && s.endsWith(limpio(corto(g[l])))))) ?? null; };

// ── cada opción en palabras ──
export const textoOp = (g, m, o) => {
  if (m.key === 'aou') return `${o.nombre} de ${coma(m.linea)} goles`;
  if (m.key === 'sets' && /^\d-\d$/.test(o.nombre)) { const [a, b] = o.nombre.split('-').map(Number); return a > b ? `${nom(g, 'local')} gana ${a}–${b}` : `${nom(g, 'visitante')} gana ${b}–${a}`; }
  if (m.key === 'win_set') { const l = ladoDe(g, String(m.label ?? '').replace(/ gana al menos un set.*$/i, '')) ?? 'local'; return o.nombre === 'Sí' ? `${nom(g, l)} gana al menos un set` : `${nom(g, otro(l))} gana en sets corridos`; }
  return conComa(o.texto || `${m.nombre ?? m.label}: ${o.nombre}`);
};
// Con devolución, el porcentaje deja por fuera lo devuelto; con media línea, ya trae contada la mitad
const notaP = (x) => (x % 1 === 0 ? ' El porcentaje no cuenta las devoluciones.' : Math.abs(x % 1) === 0.5 ? '' : ' El porcentaje ya tiene en cuenta esa mitad.');
export const ganasSi = (g, m, o) => {
  const lado = ladoDe(g, o.nombre), T = lado && lado !== 'empate' ? nom(g, lado) : '', mas = o.nombre === 'Más', x = m.linea ?? 0, n = Math.floor(x), l = lado === 'visitante' ? -x : x, L = nom(g, 'local'), V = nom(g, 'visitante');
  switch (m.key) {
    case 'ml': return `Ganas si ${T} gana el partido${g.deporte === 'basket' ? ', con tiempo extra incluido' : ''}.`;
    case '1x2': return o.nombre === 'Empate' ? 'Ganas si el partido termina empatado.' : `Ganas si ${T} gana en los 90 minutos.`;
    case 'dc': return o.nombre === 'Local o visitante' ? 'Ganas si cualquiera de los dos gana.' : `Ganas si ${T} gana o empata.`;
    case 'dnb': return `Ganas si ${T} gana. Si empatan, te devuelven la plata. El porcentaje no cuenta los empates.`;
    case 'btts': return o.nombre === 'Sí' ? 'Ganas si los dos meten al menos un gol.' : 'Ganas si al menos uno se queda en cero.';
    case 'ou': case 'ou_games': return x % 1 ? `Ganas si hay ${mas ? `${n + 1} ${uni(g)} o más` : `${n} ${uni(g, n)} o menos`}${g.deporte === 'futbol' ? ' en el partido' : ' entre los dos'}.` : `Ganas si hay ${mas ? 'más' : 'menos'} de ${n}. Con ${n} justos, te devuelven.`;
    case 'ou_set1': return `Ganas si el primer set tiene ${mas ? `${n + 1} juegos o más` : `${n} juegos o menos`}.`;
    case 'ou_sets': return mas ? `Ganas si se juegan ${n + 1} sets${n + 1 === 5 || n + 1 === 3 ? '' : ' o más'}.` : `Ganas si se acaba en ${n} sets.`;
    case 'ou_home': case 'ou_away': { const c = m.key === 'ou_home' ? L : V; return !mas && n === 0 ? `Ganas si ${c} no mete goles.` : `Ganas si ${c} mete ${mas ? `${n + 1} ${uni(g, n + 1)} o más` : `${n} ${uni(g, n)} o menos`}.`; }
    case 'first_set': return `Ganas si ${T} se lleva el primer set, pase lo que pase después.`;
    case 'win_set': { const q = ladoDe(g, String(m.label ?? '').replace(/ gana al menos un set.*$/i, '')) ?? 'local'; return o.nombre === 'Sí' ? `Con un set te basta: ganas aunque ${nom(g, q)} pierda el partido.` : `Ganas si ${nom(g, otro(q))} gana el partido sin perder un solo set.`; }
    case 'sets': return `Ganas solo si el partido termina exactamente así: ${textoOp(g, m, o)}.`;
    case 'games_hcp': return l > 0 ? `Sumas los juegos de todo el partido. Ganas si ${T} hace más juegos que el rival${l < 1 ? ' o si quedan iguales' : `, o si se queda a ${Math.floor(l)} o menos`}.` : `Sumas los juegos de todo el partido. Ganas si ${T} hace al menos ${cuantos(Math.ceil(-l), 'juego')} más que el rival.`;
    case 'spread': return l > 0 ? `Ganas si ${T} gana${l < 1 ? '' : `, o si pierde por ${Math.floor(l)} o menos`}.` : `Ganas si ${T} gana por ${Math.ceil(-l)} o más.`;
    case 'ah': return ({ '-1': `Ganas si ${T} gana por 2 o más. Si gana por 1, te devuelven.`, '-0.75': `Ganas completo si ${T} gana por 2 o más. Si gana por 1, ganas la mitad.`, '-0.5': `Ganas si ${T} gana.`, '-0.25': `Ganas si ${T} gana. Si empatan, pierdes la mitad.`, 0: `Ganas si ${T} gana. Si empatan, te devuelven.`, '0.25': `Ganas si ${T} gana. Si empatan, ganas la mitad.`, '0.5': `Ganas si ${T} gana o empata.`, '0.75': `Ganas si ${T} gana o empata. Si pierde por 1, pierdes la mitad.`, 1: `Ganas si ${T} gana o empata. Si pierde por 1, te devuelven.` }[l] ?? `A ${T} se le ${l > 0 ? 'suman' : 'restan'} ${coma(Math.abs(l))} goles al final.`) + notaP(x);
    case 'aou': { const f = x - n; return (f === 0.25 ? (mas ? `Ganas con ${n + 1} goles o más. Con ${n} justos, pierdes la mitad.` : `Ganas con ${n - 1} goles o menos. Con ${n} justos, ganas la mitad.`) : f === 0.75 ? (mas ? `Ganas completo con ${n + 2} goles o más. Con ${n + 1} justos, ganas la mitad.` : `Ganas con ${n} goles o menos. Con ${n + 1} justos, pierdes la mitad.`) : mas ? `Ganas con ${n + 1} goles o más. Con ${n} justos, te devuelven.` : `Ganas con ${n - 1} goles o menos. Con ${n} justos, te devuelven.`) + notaP(x); }
    default: return '';
  }
};

// ── lo que empuja y lo que puede dañar la jugada: solo con datos del partido, en frases ──
const COMPARA = {
  futbol: [['Goles por partido', 'ataque', 0.4, 1, 'mete más goles', 'goles por partido'], ['xG por partido', 'ataque', 0.35, 1, 'crea más peligro', 'goles que debería meter por los tiros que saca'], ['Goles recibidos por partido', 'defensa', 0.4, -1, 'recibe menos goles', 'goles recibidos por partido'], ['Vallas invictas', 'cero', 2, 1, 'termina más veces sin recibir gol', 'partidos con el arco en cero'], ['Tiros a puerta por partido', 'tiros', 1, 1, 'le pega más al arco', 'tiros al arco por partido']],
  basket: [['Puntos por partido', 'ataque', 4, 1, 'anota más', 'puntos por partido'], ['FG%', 'puntería', 1.5, 1, 'tiene mejor puntería', 'de cada 100 tiros de campo entran'], ['3P%', 'triples', 1.5, 1, 'mete más triples', 'de cada 100 triples entran'], ['Rebotes por partido', 'rebotes', 2, 1, 'agarra más rebotes', 'rebotes por partido'], ['Pérdidas por partido', 'balón', 1.2, -1, 'cuida mejor el balón', 'balones perdidos por partido'], ['Puntos en la pintura', 'pintura', 4, 1, 'domina cerca del aro', 'puntos en la zona pintada por partido']],
};
// Cada diferencia se mide contra lo que suele variar entre equipos; una por tema, la más grande primero. z > 0: a favor del local.
export const ventajas = (g) => { const S = g.contexto?.stats; if (!S?.local?.length || !S?.visitante?.length) return null; const tema = new Set(), dato = (l, k) => S[l].find((s) => s.label === k)?.valor, decs = (k) => Math.max(...LADOS.map((l) => String(dato(l, k) ?? '').split('.')[1]?.length ?? 0));
  return (COMPARA[g.deporte] ?? []).map(([k, t, d, s, dice, sub]) => { const a = Number(dato('local', k)), b = Number(dato('visitante', k)); return { t, dice, sub, a, b, dec: decs(k), z: ((a - b) * s) / d }; }).filter((x) => Number.isFinite(x.z) && Math.abs(x.z) >= 0.5).sort((x, y) => Math.abs(y.z) - Math.abs(x.z)).filter((x) => !tema.has(x.t) && tema.add(x.t)); };
const parte = (s) => String(s ?? '').match(/\d+-\d+/g)?.map((x) => x.split('-').map(Number)) ?? [], total = (y) => suma(parte(y.marcador).flat());
const deBaja = (x) => /baja|fuera|no juega|out|suspend|lesion/i.test(x.estado ?? ''), suyas = (g, l) => (g.contexto?.bajas ?? []).filter((x) => x.estado !== 'Probable' && [l, g[l].abbr, g[l].nombre, g[l].corto, g[l].id].includes(x.equipo));
const cuantos = (n, s) => `${n} ${s}${+n === 1 ? '' : 's'}`;
const enPalabras = (g, l) => { const r = String(g[l].record ?? '').split('-').map(Number); return r.length < 2 || r.some((x) => !Number.isFinite(x)) ? null : g.deporte === 'futbol' && r.length > 2 ? { t: `${cuantos(r[0], 'ganado')}, ${cuantos(r[1], 'empatado')} y ${cuantos(r[2], 'perdido')}`, v: (3 * r[0] + r[1]) / (3 * suma(r) || 1), n: suma(r) } : { t: `${cuantos(r[0], 'ganado')} y ${cuantos(r[1], 'perdido')}`, v: r[0] / (r[0] + r[1] || 1), n: r[0] + r[1] }; };
export function razones(g, j, { duelo = null, cal = null, forma = g.contexto?.forma } = {}) {
  const favor = [], contra = [], pon = (bien, peso, t, d = '') => (bien ? favor : contra).push({ t, d, peso }), l = ladoDe(g, j.seleccion), solo = l === 'local' || l === 'visitante', x = (f, y) => f?.[y]?.slice(0, 5) ?? [];
  if (solo) {
    const r = otro(l), [yo, el] = [nom(g, l), nom(g, r)], [a, b] = [enPalabras(g, l), enPalabras(g, r)];
    if (a && b && Math.min(a.n, b.n) >= 5 && Math.abs(a.v - b.v) >= 0.08) pon(a.v > b.v, 5 * Math.abs(a.v - b.v) + 1, `${a.v > b.v ? yo : el} viene mejor en la temporada`, `${yo}: ${a.t}. ${el}: ${b.t}.`);
    const [fa, fb] = [x(forma, l), x(forma, r)], G = (f) => f.filter((y) => y.resultado === 'G').length;
    if (fa.length >= 3 && fb.length >= 3 && Math.abs(G(fa) / fa.length - G(fb) / fb.length) >= 0.35) { const bien = G(fa) / fa.length > G(fb) / fb.length; pon(bien, 2.2, `${bien ? yo : el} llega en mejor momento`, `${yo} ganó ${G(fa)} de sus últimos ${fa.length}; ${el}, ${G(fb)} de ${fb.length}.`); }
    for (const [y, bien] of [[r, true], [l, false]]) { const F = suyas(g, y).filter(deBaja), D = suyas(g, y).filter((z) => !deBaja(z)); if (F.length) pon(bien, 2 + F.length / 3, `A ${nom(g, y)} le falta${F.length === 1 ? '' : 'n'} ${F.length === 1 ? 'un jugador' : `${F.length} jugadores`}`, `${algunos(F.map((z) => z.jugador))}.`); if (!bien && D.length) pon(false, 1.8, `${D.length === 1 ? 'Uno está' : `${D.length} están`} en duda en ${yo}`, `${algunos(D.map((z) => z.jugador))}.`); }
    if (g.deporte === 'basket') { const ayer = (f) => f[0]?.fecha && Math.round((Date.parse(diaISO(g.inicio)) - Date.parse(diaISO(f[0].fecha))) / 864e5) === 1, [ya, yb] = [ayer(fa), ayer(fb)]; if (ya !== yb && fa.length && fb.length) pon(!ya, 2.1, `${ya ? yo : el} jugó el día anterior`, 'Llega con menos descanso que su rival.'); }
    if (!['tenis', 'mesa'].includes(g.deporte)) pon(l === 'local', 0.6, `${nom(g, 'local')} juega en su cancha`);
    for (const v of (ventajas(g) ?? []).slice(0, 4)) { const de = v.z > 0 ? 'local' : 'visitante', [p, q] = de === 'local' ? [v.a, v.b] : [v.b, v.a]; pon(de === l, 0.8 + Math.min(1.6, Math.abs(v.z) * 0.6), `${nom(g, de)} ${v.dice}`, `${num(p, v.dec)} contra ${num(q, v.dec)} ${v.sub}.`); }
    if (g.deporte === 'futbol' && j.mercado === '1x2') { const e = principal(g)?.opciones.find((o) => o.nombre === 'Empate'); if (e) pon(false, 2.4, 'Con empate pierdes', `Empatan ${R(e.p)} de cada 100 veces.`); }
    const [ra, rb] = [g[l].ranking, g[r].ranking]; if (ra && rb && ra !== rb) pon(ra < rb, 1.6, `${ra < rb ? yo : el} está más arriba en el ranking`, `${yo} es el ${ra} y ${el}, el ${rb}.`);
    const [ea, eb] = [g.tenis?.elo?.[l], g.tenis?.elo?.[r]], sup = SUPN[superficie(g)]; if (ea && eb && Math.abs(ea - eb) >= 25) pon(ea > eb, 1 + Math.min(2, Math.abs(ea - eb) / 90), `${ea > eb ? yo : el} es más fuerte${sup ? ` en ${sup}` : ''}`, `Su fuerza según todos sus resultados: ${yo}, ${num(ea)}; ${el}, ${num(eb)}.`);
    if (duelo) { const [ya, yb] = l === 'local' ? ['a', 'b'] : ['b', 'a'], s = superficie(g), n = duelo.cara?.n ?? 0, va = l === 'local' ? duelo.cara?.a : n - duelo.cara?.a, S = duelo.superficies;
      if (n) pon(va * 2 > n, va * 2 === n ? 0.5 : 2.3, va * 2 === n ? 'Entre ellos van parejos' : `${va * 2 > n ? yo : el} le ha ganado más veces`, `Se han enfrentado ${cuantos(n, 'vez').replace('vezs', 'veces')} y ${yo} ganó ${va}.`);
      if (s && S?.[s]) { const de = (k) => (l === 'local' ? S[k].p : 1 - S[k].p), ks = Object.keys(S).filter((k) => S[k]?.p != null), o = ks.filter((k) => k !== s); if (o.length && o.every((k) => de(s) - de(k) >= 0.02)) pon(true, 2, `El ${SUPN[s]} le conviene`.replace('El arcilla', 'La arcilla'), `En otra superficie le daríamos menos: ${lista(o.map((k) => `${pct(de(k))} en ${SUPN[k]}`))}.`); else if (o.length && o.every((k) => de(k) - de(s) >= 0.02)) pon(false, 2, `${s === 'arcilla' ? 'La arcilla' : `El ${SUPN[s]}`} no le conviene`, `En otra superficie le daríamos más: ${lista(o.map((k) => `${pct(de(k))} en ${SUPN[k]}`))}.`);
        const [ba, bb] = [duelo[ya]?.balance?.[s], duelo[yb]?.balance?.[s]], q = (z) => z[0] / (z[0] + z[1]); if (ba && bb && suma(ba) >= 8 && suma(bb) >= 8 && Math.abs(q(ba) - q(bb)) >= 0.08) pon(q(ba) > q(bb), 1.9, `${q(ba) > q(bb) ? yo : el} gana más en ${SUPN[s]}`, `${yo}: ${ba[0]} de ${suma(ba)}. ${el}: ${bb[0]} de ${suma(bb)}.`); } }
  } else if (['ou', 'ou_games', 'btts'].includes(j.mercado)) {
    const ln = j.linea;
    for (const y of LADOS) { const f = x(forma, y).filter((z) => parte(z.marcador).length); if (f.length < 3) continue;
      if (j.mercado === 'btts') { const n = f.filter((z) => parte(z.marcador)[0].every((v) => v > 0)).length; if (Math.abs(n / f.length - 0.5) >= 0.1) pon((n / f.length > 0.5) === (j.seleccion === 'Sí'), 2, `En los partidos de ${nom(g, y)} ${n / f.length > 0.5 ? 'suelen marcar los dos' : 'casi siempre uno se queda en cero'}`, `Marcaron los dos en ${n} de los últimos ${f.length}.`); }
      else if (ln != null) { const m = media(f.map(total)); if (Math.abs(m - ln) >= ln * 0.03) pon((m > ln) === (j.seleccion === 'Más'), 2, `Los partidos de ${nom(g, y)} vienen con ${m > ln ? 'más' : 'menos'} ${uni(g)}`, `${num(m, 1)} en promedio en los últimos ${f.length}; esta jugada es de ${j.seleccion.toLowerCase()} de ${coma(ln)}.`); } }
    const v = (ventajas(g) ?? []).find((z) => z.t === 'ataque'); if (v && j.mercado === 'ou') pon((v.a + v.b > ln) === (j.seleccion === 'Más'), 1.2, `Entre los dos hacen ${num(v.a + v.b, 1)} ${v.sub}`, `Esta jugada es de ${j.seleccion.toLowerCase()} de ${coma(ln)}.`);
  }
  if (j.pApertura != null && Math.abs(j.p - j.pApertura) >= 0.03) pon(j.p > j.pApertura, 1.5, j.p > j.pApertura ? 'Los precios se han movido hacia aquí' : 'Los precios se han alejado de aquí', `Al abrir daban ${pct(j.pApertura)}; ahora, ${pct(j.p)}.`);
  if (j.pModelo != null && Math.abs(j.pModelo - j.p) >= 0.05) pon(j.pModelo > j.p, 1.7, j.pModelo > j.p ? 'Nuestro modelo solo le da más' : 'Nuestro modelo solo le da menos', `${pct(j.pModelo)} sin mirar precios; con los de hoy queda en ${pct(j.p)}.`);
  if (cal?.juicio === 'debajo') pon(false, 2.5, `En ${DEPORTE[g.deporte].toLowerCase()} hemos quedado debiendo`, `Cuando dijimos entre ${cal.desde} y ${cal.hasta} %, se cumplió el ${pct(cal.salio)}.`);
  const o = (a) => a.sort((p, q) => q.peso - p.peso).slice(0, 4); return { favor: o(favor), contra: o(contra) };
}
export const tramoDe = (cal, g, p) => cal?.[g.deporte]?.find((t) => p * 100 >= t.desde && p * 100 < t.hasta && t.n) ?? null;

// ── 1 · cabecera ──
const lugar = (g) => [g.deporte === 'tenis' && g.torneo ? null : g.ligaNombre, g.torneo, superficie(g) && SUPN[superficie(g)]].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ');
const barra = (partes, aria) => { const max = Math.max(...partes.map((x) => x.p)); return h`<div class="tres" role="img" aria-label="${aria}"><div class="cols" style="--max:${max}">${partes.map((x) => h`<div class="seg ${x.lleno ? 'lleno' : ''}" style="--p:${Math.max(x.p, 0.06)}"><b class="num">${R(x.p)}<sup>%</sup></b><span class="losa">${x.nombre}</span></div>`)}</div></div>`; };
const leeGana = (g) => { const p = g.gana; if (!p) return `${nom(g, 'local')} contra ${nom(g, 'visitante')}`; const [k, v] = Object.entries(p).filter(([, x]) => x != null).sort((a, b) => b[1] - a[1])[0]; return k === 'empate' ? 'Lo más probable es el empate' : v < (p.empate == null ? 0.55 : 0.45) ? 'Está parejo' : `${nom(g, k)} gana ${R(v)} de cada 100`; };
const cabeza = (g) => { const [a, b] = LADOS.map((l) => g[l].puntos), dif = (a ?? 0) - (b ?? 0), va = dif > 0 ? 'local' : 'visitante', n = Math.abs(dif), s = g.deporte === 'tenis';
  if (g.estado === 'aplazado') return 'Este partido se aplazó';
  if (a == null || b == null) return g.estado === 'final' ? 'Ya terminó' : 'Se está jugando';
  if (g.estado === 'final') return dif ? `Ganó ${nom(g, va)}${g.deporte === 'basket' ? ` por ${n}` : ''}` : `Empataron a ${a}`;
  return dif ? `${nom(g, va)} va ganando${s ? ` ${n === 1 && a + b === 1 ? 'por un set' : `${Math.max(a, b)} sets a ${Math.min(a, b)}`}` : ` por ${n}`}` : s ? (a ? `Van empatados a ${a === 1 ? 'un set' : `${a} sets`}` : 'Van en el primer set') : `Van empatados a ${a}`; };
const cartel = (g) => { const previa = g.estado === 'previa', jugado = g.estado === 'vivo' || g.estado === 'final', dif = (g.local.puntos ?? 0) - (g.visitante.puntos ?? 0), hay = g.local.puntos != null && g.visitante.puntos != null, menos = (i) => (jugado && hay && (i ? dif > 0 : dif < 0) ? 'menos' : '');
  const pr = g.estado === 'vivo' && g.gana, partes = pr && [['local', g.local], ['empate', null], ['visitante', g.visitante]].filter(([k]) => pr[k] != null), max = partes && Math.max(...partes.map(([k]) => pr[k]));
  return h`<header class="cartel dep-${g.deporte} ${g.estado}">${cancha(g.deporte)}
    <p class="encima"><span>${balon(g.deporte)}${lugar(g)}</span><span class="cuando">${g.estado === 'vivo' ? h`<i class="latido"></i>${g.detalle ?? 'En vivo'}` : g.estado === 'final' ? `Terminado · ${fecha(g.inicio)}` : cuando(g.inicio)}</span></p>
    ${previa ? h`<h1>${leeGana(g)}</h1>${voto(g, 'grande')}<p class="pie-c" data-pie-voto aria-live="polite">${piePrevio(g)}</p>`
      : h`<div class="choque">${LADOS.map((l, i) => h`${i ? (jugado && hay ? h`<p class="medio marcador num"><span class="solo-lector">${g.local.nombre} ${g.local.puntos}, ${g.visitante.nombre} ${g.visitante.puntos}</span><b class="${menos(0)}" aria-hidden="true">${g.local.puntos}</b><i aria-hidden="true">–</i><b class="${menos(1)}" aria-hidden="true">${g.visitante.puntos}</b></p>` : h`<p class="medio"><b class="num">${hora(g.inicio)}</b></p>`) : ''}<div class="eq ${menos(i)}">${escudo(g[l], 84)}<b>${nom(g, l)}</b></div>`)}</div>
      ${g.sets?.length ? h`<table class="sets num"><caption class="solo-lector">Juegos por set</caption><thead><tr><th scope="col"><span class="solo-lector">Tenista</span></th>${g.sets.map((_, k) => h`<th scope="col"><span class="solo-lector">Set ${k + 1}</span></th>`)}</tr></thead>${LADOS.map((l, i) => h`<tr><th scope="row">${nom(g, l)}</th>${g.sets.map((s, k) => h`<td class="${s[i] > s[1 - i] ? 'g' : ''} ${g.estado === 'vivo' && k === g.sets.length - 1 ? 'ya' : ''}">${s[i]}</td>`)}</tr>`)}</table>` : ''}
      <h1>${cabeza(g)}</h1>${partes ? h`<p class="pie-c">Lo que le damos a cada uno ahora mismo</p>${barra(partes.map(([k, e]) => ({ p: pr[k], lleno: pr[k] === max, nombre: k === 'empate' ? 'Empate' : pr[k] >= 0.3 ? corto(e) : e.abbr })), partes.map(([k, e]) => `${k === 'empate' ? 'Empate' : corto(e)}: ${pct(pr[k])}`).join('. '))}` : ''}`}</header>`; };
const piePrevio = (g) => (eleccion(g.clave) ? miVoto(g).texto.replace(/\.\.$/, '.') : Date.parse(g.inicio) <= ahora() ? 'Está por empezar: ya no se reciben predicciones.' : `Toca a quién le vas antes de que empiece${Date.parse(g.inicio) - ahora() < 864e5 ? `, ${falta(g.inicio)}` : ''}.`);

// ── 2 · la jugada ──
const ICO = { nota: crudo('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4ZM12 9.500v5M9.500 12h5"/></svg>'), pasa: crudo('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 7.500 12 3.500l4 4M5 12v7h14v-7"/></svg>') };
// El veredicto en grande (o desde cuánto vale la pena, si no hay precio) y, debajo, solo lo que él no dice
const frase = (j) => { const m = mejorCasa(j.casas), v = m && veredicto(m.precio, j);
  return !m ? h`<p class="va">Vale la pena desde <span class="num">${cuota(j.desde)}</span></p><p>La cuota justa es ${cuota(j.vale)}. Todavía no hemos leído el precio de Betano: mira cuánto te paga tu casa.</p>`
    : h`<p class="va">${v.texto}</p><p>${m.nombre} la tiene en ${cuota(m.precio)} y vale ${cuota(j.vale)}.${v.tono === 'si' ? '' : ` ${v.tono === 'justo' ? 'Mejor espera' : 'Espera a que pague'} ${cuota(j.desde)}.`}</p>`; };
// Lo que hay que saber antes de jugarla: lo que ya trae entre paréntesis o, si es con ventaja, cómo se gana
const condicion = (g, j) => { const [, c] = partes(j.texto); return c ? `${c.replace(/^./, (x) => x.toUpperCase())}.` : conLado(j.mercado) && j.linea != null ? ganasSi(g, { key: j.mercado, linea: ladoDe(g, j.seleccion) === 'visitante' ? -j.linea : j.linea }, { nombre: j.seleccion }) : ''; };
const tuCasa = (o) => h`<label class="campo"><span>¿Cuánto paga tu casa?</span><input type="text" inputmode="decimal" autocomplete="off" maxlength="6" placeholder="Por ejemplo ${cuota(o.vale)}" data-mia="${o.vale}|${o.desde}"></label><p class="mia" aria-live="polite"></p>`;
const compartir = h`<button type="button" class="boton suave" data-comparte>${ICO.pasa}Compartir</button>`;
const reco = (g, j, espera) => { const m = j && mejorCasa(j.casas), v = m && veredicto(m.precio, j), top = mejorOp(principal(g));
  return h`<section class="reco panel">${j ? h`<header>${anillo(j.p, 68)}<div><p class="menor">La jugada de este partido</p><h2>${conComa(partes(j.texto)[0])}</h2>${condicion(g, j) ? h`<p class="cond">${condicion(g, j)}</p>` : ''}</div></header><div class="fallo ${v?.tono ?? ''}">${frase(j)}</div>${regla(j)}
      ${m ? '' : tuCasa(j)}${m && g.leida ? h`<p class="nota">Precio leído ${cuando(g.leida)} Puede haber cambiado.</p>` : ''}
      <div class="acciones">${v?.tono === 'si' ? '' : botonAviso(datosAviso(j), 'ancho')}<button type="button" class="boton ${v?.tono === 'si' ? '' : 'suave'}" data-anotar="reco">${ICO.nota}Anotarla</button>${compartir}</div>`
    : h`<h2>${espera ? 'Haciendo las cuentas' : 'Aquí no destacamos una jugada'}</h2><p class="fallo" role="status">${espera ? 'Tardan unos segundos y aparecen aquí solas.' : top ? `Lo más probable es «${conComa(top.texto)}», con ${pct(top.p)}. Abajo ves cuánto vale cada opción para compararla con lo que paga tu casa.` : g.parcial ? 'No alcanzamos a hacer las cuentas de este partido. Vuelve a abrirlo en un rato.' : 'Todavía no tenemos una estimación de este partido. Vuelve más cerca de la hora.'}</p><div class="acciones">${compartir}</div>`}</section>`; };

// ── 3 · por qué ──
const porque = (g, j, z) => { const { favor, contra } = razones(g, j, z), li = (x) => h`<li><b>${x.t}</b>${x.d ? h`<small>${x.d}</small>` : ''}</li>`;
  return h`<div class="panel razones"><div class="bien"><h3>Lo que la empuja</h3>${favor.length ? h`<ul>${favor.map(li)}</ul>` : h`<p class="nota">${g.deporte === 'mesa' ? 'El porcentaje sale solo de lo que pagan las casas: de esta liga no tenemos un cálculo propio.' : 'Ningún dato se sale de lo normal para esta jugada. El porcentaje sale de los resultados y los precios.'}</p>`}</div><div class="mal"><h3>Lo que la puede dañar</h3>${contra.length ? h`<ul>${contra.map(li)}</ul>` : ''}<p class="${contra.length ? 'nota' : ''}">${j.mercado === 'dnb' ? `Cuando no empatan, falla ${100 - R(j.p)} de cada 100 veces.` : `Falla ${100 - R(j.p)} de cada 100 veces, aunque todo lo demás esté bien.`}</p></div></div>`; };
const camino = (g, o, cal) => {
  const pts = [[o.pModelo, 'Nuestro modelo', 'con los resultados'], [o.pApertura, 'Precios al abrir', 'sin la ganancia de la casa'], [o.p, 'Nuestra estimación', o.pApertura == null ? 'la que usamos' : 'con los precios de hoy']].filter(([p]) => p != null), solo = pts.length < 2 || (o.pApertura == null && Math.abs(o.p - (o.pModelo ?? o.p)) < 0.005);
  const v = pts.map(([p]) => p), c = (Math.max(...v) + Math.min(...v)) / 2, ancho = Math.max(Math.max(...v) - Math.min(...v), 0.16), y = (p) => 50 - ((p - c) / ancho) * 62, x = (i) => ((i + 0.5) / pts.length) * 100, dA = o.pApertura == null ? null : R(o.p) - R(o.pApertura);
  return h`<div class="panel camino">${g.deporte === 'mesa' ? h`<p class="lee">${pct(o.p)} es lo que dicen los precios de <b>${g.fuentes > 1 ? `${g.fuentes} casas de apuestas` : 'una casa de apuestas'}</b>, sin la parte que se ganan ellas. No es un cálculo nuestro: si tu casa paga cerca de ${cuota(o.vale)}, paga lo justo y no hay ventaja.</p>` : solo ? h`<p class="lee">${pct(o.p)} es la cuenta de <b>nuestro modelo</b>${g.deporte === 'tenis' ? ', con los resultados de los dos en cada superficie' : ', con los resultados de la temporada'}. No tenemos otros precios para compararla: tómala con más cuidado.</p>` : h`
    <div class="linea3"><div class="lienzo"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.map(([p], i) => `${x(i)},${y(p)}`).join(' ')}" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>${pts.map(([p], i) => h`<span class="pt ${i === pts.length - 1 ? 'hoy' : ''}" style="left:${x(i)}%;top:${y(p)}%"><b class="num" aria-hidden="true">${R(p)}<small>%</small></b></span>`)}</div>
    <ol style="--n:${pts.length}">${pts.map(([p, a, b]) => h`<li><b>${a}<span class="solo-lector">: ${pct(p)}</span></b><small>${b}</small></li>`)}</ol></div>
    <p class="lee">Usamos los precios de hoy porque en nuestras pruebas aciertan más que el modelo solo.${dA == null ? '' : dA === 0 ? ' Desde que abrieron no se han movido.' : h` Desde que abrieron, <b>${dA > 0 ? 'subió' : 'bajó'} ${cuantos(Math.abs(dA), 'punto')}</b>.`}</p>`}
    <p class="lee">De ahí sale la cuota: 100 ÷ ${coma((o.p * 100).toFixed(1))} es <b class="num">${cuota(o.vale)}</b>. Con un 5 % más, <b class="num">${cuota(o.desde)}</b>, ya vale la pena.</p>
    ${cal ? h`<div class="cumple"><h3>¿Y se cumple cuando decimos eso?</h3>${dijimosPaso(cal.dicho, cal.salio)}<p class="nota">En ${DEPORTE[g.deporte].toLowerCase()}, entre ${cal.desde} y ${cal.hasta} %, van ${num(cal.n)} jugadas cerradas. ${{ pocas: 'Son muy pocas para sacar conclusiones.', debajo: 'Aquí hemos quedado debiendo: descuéntale algo a este porcentaje.', encima: 'Ha salido más de lo que dijimos.' }[cal.juicio] ?? 'La diferencia está dentro de lo normal.'} <a href="#registro">Ver aciertos y fallos</a></p></div>` : ''}</div>`;
};
// La forma: cada barra es la diferencia en el marcador (en tenis, en sets)
const difDe = (g, y) => { const p = parte(y.marcador), s = y.resultado === 'P' ? -1 : y.resultado === 'G' ? 1 : 0; return !p.length ? s : g.deporte === 'tenis' ? s * Math.max(1, Math.abs(suma(p.map(([a, b]) => Math.sign(a - b))))) : s * Math.abs(p[0][0] - p[0][1]); };
const corta = (y) => String(y.rival ?? '').split(' ').at(-1);
const forma = (g, f) => {
  const eqs = LADOS.map((l) => [g[l], f?.[l]?.slice(0, 5)]).filter(([, x]) => x?.length); if (!eqs.length) return '';
  const todas = eqs.flatMap(([, x]) => x.map((y) => difDe(g, y))), sube = Math.max(...todas, 0), baja = Math.max(...todas.map((d) => -d), 0), alto = Math.max(sube + baja, 1), cero = Math.min(94, Math.max(6, (sube / alto) * 100)), T = { G: 'ganó', E: 'empató', P: 'perdió' }, sets = g.deporte === 'tenis', mesa = g.deporte === 'mesa';
  return h`<div class="panel forma"><header><h3>Últimos partidos</h3><p class="nota">El más reciente, a la derecha. La barra es la diferencia ${sets || mesa ? 'en sets' : 'en el marcador'}.</p></header><div class="par">${eqs.map(([e, x]) => { const c = (k) => x.filter((y) => y.resultado === k).length, [G, E, P] = [c('G'), c('E'), c('P')];
    return h`<div><p class="quien">${escudo(e, 30)}<b>${corto(e)}</b><small>${lista([G ? `ganó ${G}` : '', E ? `empató ${E}` : '', P ? `perdió ${P}` : ''].filter(Boolean))}</small></p>
    <ul class="racha ${sets ? 'larga' : ''}">${x.slice().reverse().map((y) => { const d = difDe(g, y); return h`<li class="${y.resultado}"><span class="col" style="--cero:${cero}%" aria-hidden="true"><i style="${d >= 0 ? `bottom:${100 - cero}` : `top:${cero}`}%;height:${(Math.abs(d) / alto) * 88}%"></i></span><b class="letra-r" aria-hidden="true">${y.resultado}</b><span class="num" aria-hidden="true">${sets ? '' : raya(y.marcador)}</span><small aria-hidden="true">${sets || mesa ? corta(y) : `${y.casa === false ? 'en' : 'vs'} ${y.rival ?? ''}`}</small><span class="solo-lector">${y.fecha ? `${fecha(y.fecha)}: ` : ''}${T[y.resultado] ?? ''} ${y.marcador ?? ''} contra ${y.rival ?? ''}</span></li>`; })}</ul></div>`; })}</div></div>`;
};
const bajas = (g) => { const T = LADOS.map((l) => [g[l], suyas(g, l)]); if (g.deporte === 'tenis' || !T.some(([, x]) => x.length)) return '';
  return h`<div class="panel bajas"><h3>Quiénes faltan</h3><div class="par">${T.map(([e, x]) => { const F = x.filter(deBaja), D = x.filter((y) => !deBaja(y)); return h`<div><p class="quien">${escudo(e, 30)}<b>${corto(e)}</b><small>${F.length ? `${F.length} no juega${F.length === 1 ? '' : 'n'}` : 'sin bajas confirmadas'}</small></p>${F.length ? h`<p>${lista(F.map((y) => y.jugador))}.</p>` : ''}${D.length ? h`<p class="mudo">En duda: ${lista(D.map((y) => y.jugador))}.</p>` : ''}</div>`; })}</div></div>`; };
const mano = (g, x) => { const m = Math.max(x.a, x.b) || 1, [i, d] = [x.z > 0, x.z < 0].map((si) => (si ? 'mejor' : '')); return h`<li><h4>${x.titulo}</h4><div class="mano"><b class="num ${i}">${x.ta}</b><span class="lado izq ${i}"><i style="width:${(x.a / m) * 100}%"></i></span><span class="lado ${d}"><i style="width:${(x.b / m) * 100}%"></i></span><b class="num ${d}">${x.tb}</b></div><p class="ref"><span>${g.local.abbr}</span><small>${x.sub}</small><span>${g.visitante.abbr}</span></p></li>`; };
const balanza = (g) => { const v = ventajas(g)?.slice(0, 3); if (!v?.length) return '';
  const nl = v.filter((x) => x.z > 0).length, nv = v.length - nl, [l, w] = LADOS.map((x) => nom(g, x));
  return h`<div class="panel balanza"><header><h3>${nl && nv ? `${nl > nv ? l : w} tiene más a favor, no todo` : `Todo mira hacia ${nl ? l : w}`}</h3><p class="nota">Las diferencias más grandes de la temporada.</p></header><ul>${v.map((x) => mano(g, { ...x, titulo: `${x.z > 0 ? l : w} ${x.dice}`, ta: num(x.a, x.dec), tb: num(x.b, x.dec) }))}</ul></div>`; };
// Tenis: cuánto cambia el partido según la cancha, y lo que ha pasado entre ellos
const duelo = (g, d) => { const S = d?.superficies, s = superficie(g), ks = S ? Object.keys(SUPN).filter((k) => S[k]?.p != null) : [], e = g.contexto?.entreEllos, c = d?.cara ?? (e && { n: e.length, a: e.filter((x) => x.local > x.visitante).length, partidos: e.map((x) => ({ gano: x.local > x.visitante ? 'a' : 'b', marcador: `${Math.max(x.local, x.visitante)}-${Math.min(x.local, x.visitante)}`, fecha: x.fecha })) }), [l, v] = LADOS.map((x) => nom(g, x)); if (!ks.length && !c?.n) return '';
  return h`${ks.length ? h`<div class="panel superficies"><header><h3>Si jugaran en otra cancha</h3><p class="nota">Lo que le daríamos a ${l} contra ${v} solo por los resultados de los dos, sin mirar precios.</p></header><ul>${ks.map((k) => h`<li class="${k === s ? 'es' : ''}"><span>${SUPERFICIE[k]}${k === s ? h`<small>la de hoy</small>` : ''}</span><i style="--w:${S[k].p * 100}%"></i><b class="num">${pct(S[k].p)}</b></li>`)}</ul></div>` : ''}
    ${c?.n ? h`<div class="panel cara"><header><h3>${c.a * 2 === c.n ? 'Entre ellos van parejos' : `${c.a * 2 > c.n ? l : v} manda entre ellos`}</h3></header><p class="tanteo num"><span class="solo-lector">${l} ${c.a}, ${v} ${c.n - c.a}</span>${escudo(g.local, 44)}<b aria-hidden="true">${c.a}–${c.n - c.a}</b>${escudo(g.visitante, 44)}</p><ul>${(c.partidos ?? []).slice(0, 4).map((x) => h`<li><span><b>${x.gano === 'a' ? l : v}</b> <span class="num">${raya(x.marcador)}</span></span><small>${[x.torneo, SUPN[SUPER[x.superficie]], x.fecha && `${fecha(x.fecha)} de ${formato({ year: 'numeric' }).format(new Date(x.fecha))}`].filter(Boolean).join(' · ')}</small></li>`)}</ul></div>` : ''}`; };
// Una sola escala para los dos equipos. En celular cada gráfica ocupa solo el alto que usa; lado a lado comparten la línea de base.
const escala = (eqs) => { const lados = (v) => [Math.max(...v, 0), Math.max(...v.map((y) => -y), 0)], [up, ab] = lados(eqs.flat()), k = 118 / (up + ab || 1), alto = (y) => `${Math.round(y * k + (y ? 24 : 4))}px`; return { px: (y) => +(y * k).toFixed(1), css: (v) => { const [a, b] = lados(v); return `--ar:${alto(a)};--ab:${alto(b)};--ar2:${alto(up)};--ab2:${alto(ab)}`; } }; };
const tramos = (g) => {
  const t = g.contexto?.tramos; if (!t?.local?.favor?.length || !t?.visitante?.favor?.length) return '';
  const eqs = [[g.local, t.local], [g.visitante, t.visitante]];
  if (g.deporte === 'basket') { const net = (x) => x.favor.map((f, i) => (f - x.contra[i]) / x.n), E = escala(eqs.map(([, x]) => net(x))), Q = ['primer', 'segundo', 'tercer', 'último'];
    return h`<div class="panel tramos"><header><h3>En qué cuarto sacan ventaja</h3><p class="nota">Puntos de diferencia por cuarto, en promedio.</p></header><div class="par">${eqs.map(([e, x]) => { const n = net(x), k = n.reduce((a, y, i) => (Math.abs(y) > Math.abs(n[a]) ? i : a), 0);
      return h`<div><p class="quien">${escudo(e, 30)}<b>${corto(e)}</b><small>últimos ${x.n}</small></p><p class="dice">${n[k] < 0 ? 'Pierde' : 'Gana'} el ${Q[k] ?? 'último'} cuarto por ${num(Math.abs(n[k]), 1)} en promedio.</p><ul class="barras neto" style="--n:${n.length};${E.css(n)}">${n.map((y, i) => h`<li class="${i === k ? 'pico' : ''}"><span class="arr"><i class="${y >= 0 ? 'f' : ''}" style="height:${E.px(Math.max(y, 0))}px">${y >= 0 ? h`<b class="num">${signo(y, 1)}</b>` : ''}</i></span><span class="aba"><i class="c" style="height:${E.px(Math.max(-y, 0))}px">${y < 0 ? h`<b class="num">${signo(y, 1)}</b>` : ''}</i></span><small>${i + 1}.º</small></li>`)}</ul></div>`; })}</div></div>`; }
  if (!t.etiquetas?.length) return '';
  const dos = (x) => [...x.favor, ...x.contra.map((y) => -y)], E = escala(eqs.map(([, x]) => dos(x))), pico = (a) => a.indexOf(Math.max(...a)), entre = (i) => { const [a, b] = t.etiquetas[i].split('-'); return `entre el minuto ${a} y el ${b}`; };
  return h`<div class="panel tramos"><header><h3>Cuándo caen los goles</h3><p class="nota">Arriba los que mete, abajo los que recibe, cada 15 minutos. Son pocos: sirve para mirar, no para apostarle.</p></header><div class="par">${eqs.map(([e, x]) => { const kf = pico(x.favor), kc = pico(x.contra), sf = suma(x.favor), sc = suma(x.contra), rec = x.contra[kc] / (sc || 1) >= x.favor[kf] / (sf || 1);
    return h`<div><p class="quien">${escudo(e, 30)}<b>${corto(e)}</b><small>últimos ${x.n}</small></p><p class="dice">${rec ? `Recibe ${x.contra[kc]} de sus ${sc} goles en contra ${entre(kc)}.` : `Mete ${x.favor[kf]} de sus ${sf} goles ${entre(kf)}.`}</p><ul class="barras" style="--n:${t.etiquetas.length};${E.css(dos(x))}">${t.etiquetas.map((q, i) => h`<li class="${rec && i === kc ? 'pico-c' : !rec && i === kf ? 'pico-f' : ''}"><span class="arr"><i class="f" style="height:${E.px(x.favor[i])}px"><b class="num">${x.favor[i]}</b></i></span><span class="aba"><i class="c" style="height:${E.px(x.contra[i])}px"><b class="num">${x.contra[i]}</b></i></span><small class="num"><span class="solo-lector">Minutos ${q}: mete ${x.favor[i]}, recibe ${x.contra[i]}</span><span aria-hidden="true">${q.split('-')[1]}′</span></small></li>`)}</ul></div>`; })}</div></div>`;
};

// ── 4 · mapa de marcadores (fútbol) ──
const leeCS = (g) => { const m = g.mercados?.find((x) => x.key === 'cs'), ops = m?.opciones.filter((o) => /^\d+-\d+$/.test(o.nombre)); if (!ops?.length) return null; const g2 = ops.map((o) => o.nombre.split('-').map(Number)); return { celdas: new Map(ops.map((o) => [o.nombre, o])), fil: Math.max(...g2.map((x) => x[0])) + 1, col: Math.max(...g2.map((x) => x[1])) + 1, max: Math.max(...ops.map((o) => o.p)), min: Math.min(...ops.map((o) => o.p)), top: mejorOp({ opciones: ops }).nombre, suma: suma(ops.map((o) => o.p)), n: ops.length }; };
const mapa = (g, c) => h`<section class="seccion mapa"><header><h2>Mapa de marcadores</h2></header><div class="panel"><p class="lee">El más probable es ${raya(c.top)}, y aun así sale ${R(c.celdas.get(c.top).p)} de cada 100 veces. Toca un marcador.</p>
  <div class="tablero"><div class="rejilla"><span class="eje-v">${escudo(g.visitante, 24)}Goles de ${nom(g, 'visitante')}</span><span class="eje-l"><span>Goles de ${nom(g, 'local')}</span></span><div class="celdas" style="--col:${c.col}"><span></span>${Array.from({ length: c.col }, (_, v) => h`<b class="num cab-c" aria-hidden="true">${v}</b>`)}${Array.from({ length: c.fil }, (_, l) => h`<b class="num cab-c" aria-hidden="true">${l}</b>${Array.from({ length: c.col }, (_, v) => { const k = `${l}-${v}`, o = c.celdas.get(k), t = o ? o.p / c.max : 0; return h`<button type="button" data-cs="${k}" aria-pressed="false" class="${o ? (t >= 0.6 ? 'alto' : '') : 'poco'}" style="--t:${Math.round((!o ? 0 : t >= 0.6 ? 0.66 + 0.85 * (t - 0.6) : 0.12 + 0.6 * t) * 100)}%" aria-label="${nom(g, 'local')} ${l}, ${nom(g, 'visitante')} ${v}: ${o ? pct(o.p, 1) : `menos de ${pct(c.min, 1)}`}"><span class="num">${o ? R(o.p) : '·'}</span></button>`; })}`)}</div></div>
  <div class="lectura" aria-live="polite"></div></div></div></section>`;
const lectura = (g, c, k) => { const [l, v] = k.split('-').map(Number), o = c.celdas.get(k), quien = l > v ? `Gana ${nom(g, 'local')}` : l < v ? `Gana ${nom(g, 'visitante')}` : 'Empate';
  return h`<p class="marc num">${escudo(g.local, 40)}<b>${l}–${v}</b>${escudo(g.visitante, 40)}</p><p><b>${quien}.</b> ${o ? h`Sale ${pct(o.p, 1)} de las veces.` : h`Menos de ${pct(c.min, 1)}: no entra entre los ${c.n} más probables.`}</p>${o ? h`<dl class="num"><div><dt>Vale</dt><dd>${cuota(o.vale)}</dd></div><div><dt>Vale la pena desde</dt><dd>${cuota(o.desde)}</dd></div></dl>` : ''}<p class="nota">Los ${c.n} con número suman ${pct(c.suma)}. Las otras ${100 - R(c.suma)} de cada 100 veces sale uno distinto.</p>`; };

// ── 5 · todos los mercados ──
export const grupos = (g) => {
  const [l, v] = LADOS.map((x) => nom(g, x)), bk = g.deporte === 'basket', emp = (q) => `Uno arranca con ${q} de más o de menos, para emparejar la pelea: gana la jugada quien quede arriba con esa cuenta.`;
  const G = [['1x2', 'Resultado'], ['ml', 'Ganador'], ['dc', 'Doble oportunidad', 'Cubres dos de los tres resultados con una sola jugada.'], ['spread', 'Con ventaja (hándicap)', emp('puntos')], ['first_set', 'Primer set'], ['win_set', 'Ganar al menos un set'], ['ou', bk ? 'Más o menos puntos' : 'Más o menos goles'], ['ou_games', 'Más o menos juegos', 'Los juegos de todo el partido, sumando a los dos.'], ['games_hcp', 'Con ventaja de juegos (hándicap)', emp('juegos')], ['btts', 'Marcan los dos'], ['ah', 'Con ventaja (hándicap)', emp('goles')], ['dnb', 'Sin empate', 'Si empatan, te devuelven la plata.'], ['ou_home', `Goles de ${l}`], ['ou_away', `Goles de ${v}`], ['aou', 'Más o menos, con devolución', 'Según cuántos goles caigan, te devuelven todo o la mitad.'], ['sets', 'Resultado en sets'], ['ou_sets', 'Cuántos sets'], ['ou_set1', 'Juegos del primer set']];
  const ms = (g.mercados ?? []).filter((m) => m.opciones?.length && m.key !== 'cs'), otros = [...new Set(ms.map((m) => m.key))].filter((k) => !G.some(([x]) => x === k)).map((k) => [k, ms.find((m) => m.key === k).nombre ?? ms.find((m) => m.key === k).label]);
  return [...G, ...otros].map(([key, titulo, ayuda]) => { const de = ms.filter((m) => m.key === key).sort((a, b) => (a.linea ?? 0) - (b.linea ?? 0)); if (!de.length) return null;
    const junta = key === 'win_set' || de.some((m) => m.linea == null); // sin línea no hay qué mover: se muestran todas
    if (junta) return { key, titulo, ayuda, ms: [{ key, linea: null, opciones: de.flatMap((m) => m.opciones.map((o) => ({ ...o, _m: m }))) }], i: 0 };
    const parejo = (x) => Math.abs(x.opciones[0].p - 0.5) + (x.linea % 1 && Math.abs(x.linea % 1) !== 0.5 ? 0.2 : 0); let i = de.findIndex((m) => key === 'ou' && g.deporte === 'futbol' && m.linea === 2.5); if (i < 0) i = de.reduce((a, m, k) => (parejo(m) < parejo(de[a]) ? k : a), 0); return { key, titulo, ayuda, ms: de, i }; }).filter(Boolean);
};
const mDe = (m, o) => o._m ?? m, txt = (g, m, o) => textoOp(g, mDe(m, o), o), // La línea de la opción trae su signo: Chelsea −0,5 y Chelsea +0,5 no son la misma jugada
esLa = (m, o, j) => Boolean(j && j.mercado === m.key && j.seleccion === o.nombre && (o.linea !== undefined ? (o.linea ?? null) === (j.linea ?? null) : j.linea == null || m.linea == null || Math.abs(j.linea) === Math.abs(m.linea)));
const conLado = (k) => ['ah', 'spread', 'games_hcp'].includes(k);
const mueve = (gr) => (conLado(gr.key) ? 'Mueve la ventaja' : 'Mueve el número');
const lineaTxt = (g, gr) => { const x = gr.ms[gr.i].linea; return conLado(gr.key) ? `${nom(g, 'local')} ${mm(x)}` : `${coma(x)} ${gr.key === 'ou_sets' ? 'sets' : uni(g)}`; };
// En la tabla el título del grupo ya dice de quién es y qué pasa si empatan: no se repite en cada fila
const enFila = (g, m, o) => { const k = mDe(m, o).key, t = txt(g, m, o); return k === 'dnb' ? partes(t)[0] : k === 'ou_home' || k === 'ou_away' ? t.replace(/^[^:]+: (.)/, (_, x) => x.toUpperCase()) : t; };
const resumenGr = (g, gr) => { const m = gr.ms[gr.i], o = mejorOp(m); return h`<small>${enFila(g, m, o)}</small><b class="num">${pctOp(m, o)}</b>`; };
// En un mercado de dos caras las cifras redondeadas deben sumar 100: se ajusta la menos probable.
const pctOp = (m, o) => { const x = m.opciones.length === 2 && m.opciones.find((y) => y !== o); return x && x.p > o.p && Math.abs(x.p + o.p - 1) < 0.003 ? pct(1 - R(x.p) / 100) : pct(o.p); };
// Una tabla: lo que le damos, lo que vale y lo que paga Betano, siempre en la misma columna. Sin ningún precio leído, la última dice desde cuánto vale la pena.
const conPrecio = (g) => (g.mercados ?? []).filter((m) => m.key !== 'cs').flatMap((m) => m.opciones ?? []).filter((o) => o.betano), dicho = (t) => h`<span class="solo-lector">${t} </span>`;
const celdas = (g, m, o, j, hay) => h`<span class="op-t">${enFila(g, m, o)}${esLa(m, o, j) ? h` <em>La jugada</em>` : ''}</span><b class="num">${pctOp(m, o)}</b><span class="num">${dicho('Vale')}${cuota(o.vale)}</span><span class="num op-c">${dicho(hay ? 'Betano' : 'Vale la pena desde')}${cuota(hay ? o.betano : o.desde)}</span>${hay ? h`<span class="op-v">${o.betano ? ver(veredicto(o.betano, o)) : 'Sin precio'}</span>` : ''}`;
const titulos = (hay) => h`<p class="celdas-op cab-op" aria-hidden="true"><span></span><span>Le damos</span><span>Vale</span><span>${hay ? 'Betano' : 'Desde'}</span>${hay ? h`<span class="op-v"></span>` : ''}</p>`;
const fila = (g, gi, m, o, oi, j, hay) => h`<li class="op"><button type="button" data-op="${gi}-${oi}" aria-expanded="false" aria-controls="op-${gi}-${oi}"><span class="celdas-op">${celdas(g, m, o, j, hay)}</span><i class="relleno" style="width:${o.p * 100}%"></i></button><div class="op-x" id="op-${gi}-${oi}" hidden></div></li>`;
// Cualquier opción, con la forma de una jugada: sirve para el aviso y para anotarla
const comoJugada = (g, m, o, j) => { const M = mDe(m, o); if (esLa(M, o, j)) return j; const ln = o.linea !== undefined ? o.linea : M.linea == null ? null : conLado(M.key) && ladoDe(g, o.nombre) === 'visitante' ? -M.linea : M.linea; return { id: `${g.clave}-${M.key}${ln == null ? '' : `-${ln}`}-${limpio(M.key === 'win_set' ? textoOp(g, M, o) : o.nombre).replace(/\W+/g, '')}`, partido: g.clave, liga: g.liga, ligaNombre: g.ligaNombre, deporte: g.deporte, inicio: g.inicio, local: g.local, visitante: g.visitante, mercado: M.key, seleccion: o.nombre, linea: ln, texto: textoOp(g, M, o), p: o.p, vale: o.vale, desde: o.desde, casas: { betano: o.betano ?? null } }; };
const abierta = (g, gi, oi, m, o, j) => { const x = comoJugada(g, m, o, j), t = ganasSi(g, mDe(m, o), o); return h`${t ? h`<p>${t}</p>` : ''}${regla(x)}${o.betano ? '' : h`<p class="nota">Todavía no hemos leído el precio de Betano para esta opción.</p>`}${tuCasa(o)}<div class="acciones">${o.betano ? botonAviso(datosAviso(x), 'suave ancho') : ''}<button type="button" class="boton suave" data-anotar="${gi}-${oi}">${ICO.nota}Anotarla</button></div>`; };
const mercados = (g, grs, j) => {
  const con = conPrecio(g), hay = con.length > 0, bien = con.filter((o) => o.betano >= o.vale).length, todos = grs.length < 4; // con pocos grupos caben todos abiertos
  return h`<section class="seccion mercados"><header><h2>Todo lo que se puede jugar</h2></header><p class="lee">${con.length ? h`Leímos ${cuantos(con.length, 'precio')} de Betano aquí y ${bien ? `${bien} paga${bien === 1 ? '' : 'n'} lo que vale${bien === 1 ? '' : 'n'} o más` : h`<b>ninguno paga lo que vale</b>. Es lo normal: la diferencia es la ganancia de la casa`}. Toca una opción para ver su cuenta.` : 'Todavía no hemos leído los precios de Betano. Toca una opción y compárala con lo que paga tu casa: si llega a «desde», vale la pena.'}</p>
  <div class="grupos ${hay ? 'con' : ''}">${grs.map((gr, gi) => h`<details class="grupo" data-gr="${gi}" ${gi && !todos ? '' : crudo('open')}><summary><b>${gr.titulo}</b><span class="res" data-res>${resumenGr(g, gr)}</span></summary><div class="dentro">${gr.ayuda ? h`<p class="nota">${gr.ayuda}</p>` : ''}${gr.ms.length > 1 ? h`<label class="linea-s"><span>${mueve(gr)}</span><output class="num" data-lin>${lineaTxt(g, gr)}</output><input type="range" min="0" max="${gr.ms.length - 1}" step="1" value="${gr.i}" data-linea="${gi}" aria-label="${gr.titulo}: ${mueve(gr).toLowerCase()}" aria-valuetext="${lineaTxt(g, gr)}"></label>` : ''}${titulos(hay)}<ul class="ops">${gr.ms[gr.i].opciones.map((o, oi) => fila(g, gi, gr.ms[gr.i], o, oi, j, hay))}</ul></div></details>`)}</div><div data-jugadores></div></section>`;
};

// ── 6 · lo que dijimos (en vivo y terminado) ──
const TONO = { ganada: 'si', perdida: 'no' };
// filas: null = todavía cargan · false = no cargaron · [] = de este partido no dijimos nada
const dijimos = (g, filas, res) => { const p = filas ? filas.find((x) => x.principal) ?? filas[0] : null, otras = (filas || []).filter((x) => x !== p), v = g.estado === 'vivo', dep = Array.isArray(res?.deportes) ? res.deportes.find((x) => x.clave === g.deporte && x.n && x.salio != null) : null, l = p && ladoDe(g, p.seleccion), ahoraP = v && p && ['ml', '1x2'].includes(p.mercado) && l ? g.gana?.[l] : null;
  return h`<section class="seccion"><header><h2>${v ? 'Cómo va lo que dijimos' : 'Qué dijimos y qué pasó'}</h2></header><div class="panel dijimos">${p ? h`<div class="fallo ${v ? '' : TONO[p.estado] ?? ''}">${v || p.estado === 'pendiente' ? h`<p>Antes de empezar dijimos <b>«${conComa(p.texto)}»</b> con ${pct(p.p)}.${ahoraP != null ? ` Ahora va en ${pct(ahoraP)}${ahoraP >= 0.5 ? '.' : ': por ahora se está cayendo.'}` : v ? '' : ' Todavía no hemos cerrado el resultado.'}</p>` : h`<p class="va">${RESULTADO[p.estado]}</p><p>Dijimos «${conComa(p.texto)}» con ${pct(p.p)}. ${p.estado === 'ganada' ? `De cada 100 así fallan ${100 - R(p.p)}; esta no.` : p.estado === 'perdida' ? `Ese ${100 - R(p.p)} % que faltaba también pasa, y esta vez pasó.` : 'No suma ni resta en la cuenta.'}</p>`}</div>
    ${otras.length ? h`<div><h3>Lo demás que dijimos de este partido</h3><ul class="otras">${otras.map((x) => h`<li><span><b>${conComa(x.texto)}</b><small class="num">${pct(x.p)}</small></span><span class="${TONO[x.estado] ?? 'mudo'}">${v && x.estado === 'pendiente' ? 'En juego' : RESULTADO[x.estado] ?? ''}</span></li>`)}</ul></div>` : ''}${p.sello ? sello(p.sello, `#registro-${p.id}`) : ''}` : !filas ? h`<p class="fallo">${filas === null ? 'Buscando lo que dijimos…' : 'No pudimos cargar lo que dijimos de este partido.'}</p>${filas === null ? '' : h`<p><button type="button" class="boton suave" data-registro>Reintentar</button></p>`}` : h`<p class="fallo"><b>De este partido no dijimos nada.</b></p><p class="nota">Si no lo decimos antes de empezar, no lo contamos ni a favor ni en contra.</p>`}
    ${!v && dep ? h`<div class="cumple"><p class="nota">Un partido solo no prueba nada. Así vamos en ${num(dep.n)} jugadas cerradas de ${DEPORTE[g.deporte].toLowerCase()}:</p>${dijimosPaso(dep.dicho, dep.salio)}</div>` : ''}
    ${v ? h`<p class="nota">Con el partido andando no recomendamos jugadas: el precio cambia más rápido de lo que alcanzamos a leerlo.</p>` : ''}<div class="acciones"><a class="boton ancho" href="#hoy">Ver las jugadas que vienen</a><a class="boton suave" href="#registro">Aciertos y fallos</a>${compartir}</div></div></section>`; };
const lideres = (g) => { const js = (g.vivo?.jugadores ?? []).filter((x) => x.pts > 0).slice(0, 5); if (!js.length) return ''; const max = Math.max(...js.map((x) => x.pts)); return h`<section class="seccion"><header><h2>Los que más anotan</h2></header><ol class="panel lideres">${js.map((x) => h`<li>${escudo(x.equipo === g.local.abbr ? g.local : g.visitante, 34)}<span><b>${x.nombre}</b><small class="num">${[x.min != null && `${x.min} min`, x.reb != null && cuantos(x.reb, 'rebote'), x.ast != null && cuantos(x.ast, 'asistencia')].filter(Boolean).join(' · ')}</small><i class="barrita" aria-hidden="true"><i style="width:${(x.pts / max) * 100}%"></i></i></span><b class="num pts">${x.pts}<small> pts</small></b></li>`)}</ol></section>`; };

// ── anotar y compartir ──
const apunta = (j) => { const m = mejorCasa(j.casas); return anota({ ...j, texto: conComa(j.texto), cuota: m?.precio ?? null }, { casa: m?.nombre ?? null }); };
// La página de /partido la hace el servidor: el enlace sale con su título y sus cifras en WhatsApp, y abre sin la app
export const enlace = (g, origen = location.origin) => `${origen}/partido/${g.clave}`;
async function comparte(g, j) {
  const url = enlace(g), text = `${g.local.nombre} contra ${g.visitante.nombre}. ${g.estado === 'previa' && j ? `Oddsy le da ${pct(j.p)} a «${conComa(j.texto)}» y vale la pena desde ${cuota(j.desde)}.` : `${cabeza(g)}.`}`;
  try { if (navigator.share) await navigator.share({ title: 'Oddsy Bet', text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); brindis('Copiado: pégalo donde quieras'); } } catch (e) { if (e?.name !== 'AbortError') brindis('No se pudo compartir', { mal: true }); }
}

export default {
  titulo: 'Partido',
  async render(el, { param }) {
    const m0 = /^([a-z0-9]{2,14})-((?:ls)?\d{1,12})$/.exec(param), nada = () => { el.innerHTML = h`<div class="titular"><h1>No encontramos ese partido</h1><p>Puede que el enlace esté incompleto o que ya no lo tengamos.</p></div><p class="botones"><a class="boton" href="#hoy">Ver los partidos de hoy</a><a class="boton suave" href="#registro">Ver aciertos y fallos</a></p>`; };
    if (!m0) return nada();
    const q = { liga: m0[1], id: m0[2] }, pide = async (o) => { const x = structuredClone(await datos('partido', q, o)); x.clave ??= param; x.mercados ??= []; return x; };
    let g, sirve = true, tic = null, otra = null, intentos = 0, tecleo = 0, pintada = null, puesto = {}, grs = [], j = null, cs = null, filas = null, res = null, cal = null, due = null;
    try { g = await pide(); } catch (e) { if (e.status === 404 || e.status === 400) return nada(); throw e; }
    if (el.isConnected) document.title = `${corto(g.local)} contra ${corto(g.visitante)} · Oddsy Bet`; // app.js pone «Partido» antes de cargar: los nombres se saben después

    const formaDe = () => { const f = g.contexto?.forma; if (f?.local?.length || f?.visitante?.length || !due) return f; const de = (x) => (x?.ultimos ?? []).map((u) => ({ fecha: u.fecha, rival: u.rival, casa: null, marcador: u.marcador, resultado: u.gano ? 'G' : 'P' })); return { local: de(due.a), visitante: de(due.b) }; };
    const baseDe = () => j ?? (mejorOp(principal(g)) && comoJugada(g, principal(g), mejorOp(principal(g)), null));
    const explica = () => { const base = baseDe(); if (!base) return ''; const dicha = LADOS.includes(ladoDe(g, base.seleccion)), o = { ...base, pModelo: base.pModelo ?? mejorOp(principal(g))?.pModelo, pApertura: base.pApertura ?? null }, t = tramoDe(cal, g, base.p);
      return h`<section class="seccion porque"><header><h2>Por qué ${pct(base.p)}</h2><small>${conComa(base.texto)}</small></header>${porque(g, o, { duelo: due, cal: t, forma: formaDe() })}${dicha ? '' : balanza(g)}${camino(g, o, t)}</section>`; }; // si la jugada es de un equipo, sus razones ya traen esas diferencias
    // Los datos de los dos, aparte del porqué
    const fichas = (titulo) => { const x = [forma(g, formaDe()), bajas(g), duelo(g, due), ...(g.estado === 'previa' ? [baseDe() ? '' : balanza(g), tramos(g)] : [])].filter((y) => String(y)); return x.length ? h`<section class="seccion"><header><h2>${titulo}</h2></header><div class="fichas">${x}</div></section>` : ''; };
    // Lo que cambia sin que la persona toque nada va en piezas: cada una se repinta sola, y solo si cambió lo que dice.
    const piezas = () => ({ cartel: cartel(g), ...(pintada === 'previa' ? { porque: explica(), fichas: fichas('Cómo llegan') } : pintada === 'aplazado' ? {} : { dijimos: dijimos(g, filas, res), aparte: h`${eleccion(g.clave) ? h`<section class="seccion"><header><h2>Tu predicción</h2></header><div class="panel">${voto(g, 'sin-titulo')}</div></section>` : ''}${lideres(g)}`, llegan: pintada === 'vivo' ? fichas('Cómo llegaron') : '' }) });
    const pon = (k, html) => { const s = String(html), x = sirve && puesto[k] !== s && el.querySelector(`[data-${k}]`); if (x) { repinta(x, s); puesto[k] = s; } };
    // pintada = la fase que está en la pantalla; g.estado puede ir adelante mientras llega el partido completo (mira cambia())
    const rehaz = () => { if (sirve && (g.estado === pintada || pintada === 'vivo')) for (const [k, html] of Object.entries(piezas())) pon(k, html); };
    const lado = () => { const s = pintada = g.estado, p = piezas(); puesto = Object.fromEntries(Object.entries(p).map(([k, x]) => [k, String(x)])); const portada = h`<div data-cartel>${p.cartel}</div>`; repinta(el, h`${s === 'previa' ? h`<div class="cuerpo dep-${g.deporte}">${portada}${reco(g, j, espera() && !g.mercados.length)}<div data-porque>${p.porque}</div>${grs.length ? mercados(g, grs, j) : ''}<div class="costado">${cs ? mapa(g, cs) : ''}<div data-fichas>${p.fichas}</div></div></div>`
      : s === 'aplazado' ? h`${portada}<section class="seccion"><div class="panel dijimos"><p class="fallo">No sabemos todavía cuándo se juega. Si habías apostado, mira en tu casa cómo tratan los aplazados.</p><div class="acciones"><a class="boton" href="#hoy">Ver las jugadas de hoy</a></div></div></section>`
      : h`${portada}<div class="mitades"><div data-dijimos>${p.dijimos}</div><div data-aparte>${p.aparte}</div></div>${s === 'vivo' ? h`<div class="dep-${g.deporte}" data-llegan>${p.llegan}</div>` : ''}`}`); if (s === 'previa' && cs) marca(cs.top); };
    const marca = (k) => { for (const b of el.querySelectorAll('[data-cs]')) b.setAttribute('aria-pressed', String(b.dataset.cs === k)); el.querySelector('.lectura').innerHTML = lectura(g, cs, k); };
    const arma = () => { j = g.jugada ?? null; grs = grupos(g); cs = g.deporte === 'futbol' ? leeCS(g) : null; };
    const espera = () => Boolean(g.parcial) && intentos < 4 && ['previa', 'vivo'].includes(g.estado);
    arma(); lado();

    // Lo que completa la pantalla llega después, sin hacer esperar lo principal
    const loDicho = (o) => { filas = filas || null; return Promise.all([datos('registro', { partido: g.clave }, o).catch(() => null), datos('resumen').catch(() => null)]).then(([r, s]) => { filas = r?.filas ?? (filas || false); res = s ?? res; rehaz(); }); };
    const completa = (o) => {
      const tour = { atp: 'atp', wta: 'wta' }[g.liga]; if (tour && [g.local.id, g.visitante.id].every((x) => /^\d{1,12}$/.test(x ?? ''))) datos('tenis-duelo', { tour, a: g.local.id, b: g.visitante.id }).then((d) => { due = d; rehaz(); }).catch(() => {});
      if (g.deporte === 'mesa' && g.estado === 'previa') pon('jugadores', h`<nav class="botones" aria-label="Los jugadores">${LADOS.map((l) => h`<a class="boton suave" href="#mesa-${g[l].id}">Partidos de ${nom(g, l)}</a>`)}</nav>`);
      if (g.estado === 'previa' && g.deporte !== 'mesa') { datos('calibracion').then((d) => { cal = d; rehaz(); }).catch(() => {});
        datos('lineas', { liga: g.liga, partido: g.clave }).then((d) => { const n = d?.total ?? 0; if (n) pon('jugadores', h`<a class="boton suave ancho" href="#jugadores-${g.deporte}">Ver ${num(n)} ${n === 1 ? 'jugada' : 'jugadas'} de jugadores</a>`); }).catch(() => {}); }
      else if (!['previa', 'aplazado'].includes(g.estado)) loDicho(o);
    };
    completa();

    // El servidor responde a tiempo aunque no haya acabado las cuentas (parcial): se vuelve a pedir, sin quitar lo que ya se ve.
    const insiste = () => { if (espera()) otra = setTimeout(async () => {
      let x = null; try { x = await pide({ fresco: true }); } catch { /* queda otro intento */ } if (!sirve) return;
      intentos++; const habia = g.mercados.length || g.estado !== pintada; if (x) { g = habia ? { ...g, contexto: x.contexto ?? g.contexto, vivo: x.vivo ?? g.vivo, parcial: x.parcial } : x; }
      if (habia) rehaz(); else if (g.mercados.length || !espera()) { arma(); lado(); completa(); } insiste(); }, 3000 * (intentos + 1)); };
    insiste();

    // En vivo: el marcador cada 20 s, solo con la pestaña a la vista. Al empezar o terminar, se vuelve a pedir todo.
    const pasada = () => g.estado === 'previa' && ahora() - Date.parse(g.inicio) > 3 * 36e5; // debió empezar hace rato: si no está entre los que se juegan, quizá ya acabó
    const espero = () => (g.estado !== pintada ? CADA : proximaVuelta([g]));
    const reloj = () => { clearTimeout(tic); const ms = sirve && !document.hidden && espero(); if (ms) tic = setTimeout(vuelta, ms); };
    // Se cambia de fase solo con el partido entero en la mano. Si el pedido falla, o la caché devuelve todavía la fase vieja,
    // la pintada se queda y se intenta en la próxima vuelta. Tampoco se le quita la pantalla a quien está escribiendo.
    async function cambia(vivos) { if (ahora() - tecleo < CADA) return; const x = await pide({ fresco: true }); if (!sirve || x.estado === pintada) return;
      if (vivos?.[x.clave]?.estado === x.estado) ponMarcadores([x], vivos); g = x; arma(); lado(); completa({ fresco: true }); }
    async function vuelta() { clearTimeout(tic); try { const m = await datos('marcadores', null, { fresco: true }); if (!sirve) return;
      ponMarcadores([g], m.vivos); rehaz(); if (g.estado !== pintada || seFueron([g], m).length || (pasada() && !m.parcial)) await cambia(m.vivos); } catch { /* se intenta en la próxima vuelta */ } reloj(); }
    const vuelve = () => { if (document.hidden) return clearTimeout(tic); rehaz(); if (espero() === CADA) vuelta(); else reloj(); };
    document.addEventListener('visibilitychange', vuelve); reloj();
    const alVotar = (e) => { if (e.detail?.clave && e.detail.clave !== g.clave) return; const p = el.querySelector('[data-pie-voto]'); if (p) p.textContent = piePrevio(g); };
    document.addEventListener('oddsy:voto', alVotar);

    const abre = (gi, oi, si) => { const b = el.querySelector(`[data-op="${gi}-${oi}"]`), x = b?.nextElementSibling; if (!x) return; const m = grs[gi].ms[grs[gi].i]; b.setAttribute('aria-expanded', String(si)); x.hidden = !si; x.innerHTML = si ? abierta(g, gi, oi, m, m.opciones[oi], j) : ''; };
    const dos = (s) => s.split('-').map(Number);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cs],[data-op],[data-anotar],[data-comparte],[data-registro]'); if (!b) return; const d = b.dataset;
      if (d.cs) return marca(d.cs); if ('comparte' in d) return void comparte(g, j); if ('registro' in d) { enfoca(el.querySelector('[data-dijimos] h2')); filas = null; rehaz(); return void loDicho(); }
      if (d.anotar) { if (d.anotar === 'reco') return void apunta(j); const [gi, oi] = dos(d.anotar), m = grs[gi].ms[grs[gi].i]; return void apunta(comoJugada(g, m, m.opciones[oi], j)); }
      const [gi, oi] = dos(d.op), si = b.getAttribute('aria-expanded') !== 'true'; for (const o of el.querySelectorAll('[data-op][aria-expanded=true]')) abre(...dos(o.dataset.op), false); if (si) abre(gi, oi, true);
    });
    el.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.linea != null) { const gi = +t.dataset.linea, gr = grs[gi], caja = t.closest('.grupo'); gr.i = +t.value; const m = gr.ms[gr.i], tx = lineaTxt(g, gr); t.setAttribute('aria-valuetext', tx); caja.querySelector('[data-lin]').textContent = tx; caja.querySelector('[data-res]').innerHTML = resumenGr(g, gr);
        const hay = conPrecio(g).length > 0; m.opciones.forEach((o, oi) => { const b = caja.querySelector(`[data-op="${gi}-${oi}"]`); if (!b) return; b.querySelector('.relleno').style.width = `${o.p * 100}%`; b.querySelector('.celdas-op').innerHTML = celdas(g, m, o, j, hay); if (b.getAttribute('aria-expanded') === 'true') abre(gi, oi, true); }); return; }
      if (t.dataset.mia) { tecleo = ahora(); const [vale, desde] = t.dataset.mia.split('|').map(Number), s = t.value.trim(), x = Number(s.replace(',', '.')), p = t.closest('.campo').nextElementSibling; if (!(x > 1)) { p.textContent = !s || /^1([.,]0*)?$/.test(s) ? '' : 'Eso no parece una cuota. Escríbela así: 1.85.'; return; } // «1.» es una cuota a medio escribir
        const v = veredicto(x, { vale, desde }); p.innerHTML = h`${ver(v)} <span>${v.tono === 'si' ? `Con ${cuota(x)} tienes algo a tu favor.` : v.tono === 'justo' ? `Con ${cuota(x)} no hay nada a tu favor. Espera ${cuota(desde)}.` : `Con ${cuota(x)} te quedan debiendo: vale ${cuota(vale)}.`}</span>`; }
    });
    return () => { sirve = false; clearTimeout(tic); clearTimeout(otra); document.removeEventListener('visibilitychange', vuelve); document.removeEventListener('oddsy:voto', alVotar); };
  },
};

// ¿El total de juegos del tenis mejora si se sabe quién juega sets largos? El primer set ya usa el estilo de cada jugador (D de
// setLengthFrom); aquí se le suma al centro del saque de TODO el partido: c = centro de la liga + nivel + peso × (D del uno + D del otro).
// Sin mirar el futuro: Elo del momento y el estilo ajustado cada mes con los 24 meses anteriores. Se escoge con lo de julio de 2024 a
// septiembre de 2025 y se prueba desde octubre de 2025. Sin red.
// Uso: node scripts/tennis-largo-lab.mjs atp|wta [5]   (5 = partidos a cinco sets, solo ATP)
import { pathToFileURL } from 'node:url';
import { eloSnapshot, eloStep, finished, matchDistFrom, matchProb, offlineForm, setLengthFrom, shapeOf, shortSets, uniqueById } from '../lib/tennis.mjs';
import { calibrate } from '../lib/challenger.mjs';
import { zPorGrupo } from '../lib/pruebas.mjs';

const media = (xs, f) => xs.reduce((s, x) => s + f(x), 0) / xs.length, ll = (p, si) => -Math.log(Math.min(0.999, Math.max(0.001, si ? p : 1 - p)));
const PS = [0.5, 0.54, 0.58, 0.62, 0.66, 0.7, 0.74, 0.78, 0.82, 0.86, 0.9, 0.94, 0.97], PASO = 0.02, LEJOS = 4; // rejilla en p y en el centro

/** Distribución del partido para (p, corrimiento del centro), interpolada: cada una exacta cuesta ~100 ms. */
function rejilla(tour, bo) {
  const forma = shapeOf(tour, bo), c0 = forma.c ?? 0.64, hechas = new Map();
  const una = (i, j) => { const k = i + ',' + j; if (!hechas.has(k)) hechas.set(k, matchDistFrom(PS[i], bo, { ...forma, c: c0 + (j - LEJOS) * PASO })); return hechas.get(k); };
  return (p, dc, lee) => { // lee(dist) con p del favorito
    let i = 0; while (i < PS.length - 2 && PS[i + 1] < p) i++;
    const x = Math.min(LEJOS, Math.max(-LEJOS, dc / PASO)) + LEJOS, j = Math.min(2 * LEJOS - 1, Math.floor(x)), u = (Math.min(0.97, p) - PS[i]) / (PS[i + 1] - PS[i]), v = x - j;
    return (1 - u) * (1 - v) * lee(una(i, j)) + u * (1 - v) * lee(una(i + 1, j)) + (1 - u) * v * lee(una(i, j + 1)) + u * v * lee(una(i + 1, j + 1));
  };
}
const mas = (l) => (d) => d.games.reduce((s, x, k) => (k > l ? s + x : s), 0), barrida = (bo) => (d) => d.sets[bo === 5 ? '3-0' : '2-0'], cubre = (l) => (d) => Object.entries(d.margin).reduce((s, [k, x]) => (+k > l ? s + x : s), 0);

export function filas(tour, bo = 3, { desde = '2024-07' } = {}) {
  const ms = finished(uniqueById([...eloSnapshot(tour), ...offlineForm(tour).singles])), elo = new Map(), out = [], gana = bo === 5 ? 3 : 2; let largo = null, mes = '';
  for (const m of ms) {
    const n = Math.min(elo.get(m.a.id)?.n ?? 0, elo.get(m.b.id)?.n ?? 0), pa = calibrate(matchProb(elo, m.a.id, m.b.id, m.surface)); eloStep(elo, m);
    const s = m.sets ?? [], a = s.filter(([x, y]) => x > y).length, b = s.length - a;
    if (m.date < desde || n < 5 || m.retired || shortSets(m) || Math.max(a, b) !== gana) continue;
    if (m.date.slice(0, 7) !== mes) { mes = m.date.slice(0, 7); const hasta = Date.parse(mes + '-01'); largo = setLengthFrom(ms.filter((x) => Date.parse(x.date) >= hasta - 730 * 864e5), { asOf: hasta }); }
    const p = Math.max(pa, 1 - pa), fav = pa >= 0.5 ? 1 : -1; // todo visto desde el favorito
    out.push({ id: m.id, semana: Math.floor(Date.parse(m.date) / 6048e5), t: m.date, p, estilo: (largo.D.get(m.a.id) ?? 0) + (largo.D.get(m.b.id) ?? 0), juegos: s.reduce((x, [i, j]) => x + i + j, 0), dif: fav * s.reduce((x, [i, j]) => x + i - j, 0), corto: Math.min(a, b) === 0 && (a > b) === (fav > 0) });
  }
  return out;
}

function mide(tour, bo) {
  const rs = filas(tour, bo), de = rejilla(tour, bo), pareja = (r, lee, ls) => ls.reduce((x, l) => (Math.abs(de(r.p, 0, lee(l)) - 0.5) < Math.abs(de(r.p, 0, lee(x)) - 0.5) ? l : x));
  const mitades = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i + 0.5);
  for (const r of rs) { r.l = pareja(r, mas, bo === 5 ? mitades(28, 48) : mitades(16, 28)); r.h = pareja(r, cubre, mitades(-3, 8)); }
  const MERCADOS = { 'total, línea pareja': (r) => [mas(r.l), r.juegos > r.l], 'total, 2 más abajo': (r) => [mas(r.l - 2), r.juegos > r.l - 2], 'total, 3 más arriba': (r) => [mas(r.l + 3), r.juegos > r.l + 3], 'gana sin perder set': (r) => [barrida(bo), r.corto], 'hándicap de juegos': (r) => [cubre(r.h), r.dif > r.h] };
  const ajuste = rs.filter((r) => r.t < '2025-10'), prueba = rs.filter((r) => r.t >= '2025-10'), dc = (r, x) => x.nivel + x.peso * r.estilo;
  const pierde = (r, x, m) => { const [lee, si] = m(r); return ll(de(r.p, x ? dc(r, x) : 0, lee), si); };
  console.log(tour, 'a', bo, 'sets. Ajuste', ajuste.length, 'prueba', prueba.length, '· Más salió', media(prueba, (r) => +(r.juegos > r.l)).toFixed(3), 'dicho', media(prueba, (r) => de(r.p, 0, mas(r.l))).toFixed(3));
  const principal = MERCADOS['total, línea pareja'], escoge = (pesos, niveles) => pesos.flatMap((peso) => niveles.map((nivel) => ({ peso, nivel }))).map((x) => ({ ...x, v: media(ajuste, (r) => pierde(r, x, principal)) })).reduce((a, b) => (b.v < a.v ? b : a));
  for (const [n, x] of [['solo estilo', escoge([0.5, 0.75, 1, 1.25, 1.5, 2], [0])], ['solo nivel', escoge([0], [-0.02, -0.01, 0.01, 0.02, 0.03, 0.04])], ['los dos', escoge([0.5, 0.75, 1, 1.25, 1.5, 2], [-0.01, 0, 0.01, 0.02, 0.03, 0.04])]]) {
    console.log(' ', n, 'peso', x.peso, 'nivel', x.nivel);
    for (const [k, m] of Object.entries(MERCADOS)) {
      const una = (xs, g) => zPorGrupo(xs.map((r) => { const d = pierde(r, x, m) - pierde(r, null, m); return { g: r[g], d, v: d * d }; })).toFixed(2), dos = (xs) => media(xs, (r) => pierde(r, null, m)).toFixed(4) + ' → ' + media(xs, (r) => pierde(r, x, m)).toFixed(4);
      console.log('    ' + k.padEnd(22), 'ajuste', dos(ajuste), 'z', una(ajuste, 'id'), '| prueba', dos(prueba), 'z', una(prueba, 'id'), 'por semana', una(prueba, 'semana'), '| dicho', media(prueba, (r) => de(r.p, dc(r, x), m(r)[0])).toFixed(3), 'salió', media(prueba, (r) => +m(r)[1]).toFixed(3));
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) mide(process.argv[2] === 'wta' ? 'wta' : 'atp', process.argv[3] === '5' ? 5 : 3);

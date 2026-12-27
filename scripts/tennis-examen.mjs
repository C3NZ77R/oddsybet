// El examen del Elo del tenis: el modelo que se publicaba el 27 de diciembre de 2026 (BASE) contra los valores que quedaron
// escritos en scripts/tenis-examen.json antes de mirar los partidos que los juzgan. Los dos llevan la pendiente móvil de
// producción (lib/tennis-slope.mjs) y ven los mismos partidos; la diferencia de log-loss va por partido y su error, por semana.
//   node scripts/tennis-examen.mjs atras               atp, wta y wta125 en 2022–2024 (cerca de 1 min cada una)
//   node scripts/tennis-examen.mjs cerrado             enero a marzo de 2027, las cuatro ligas; antes de abril se niega
//   … [atp|wta|wta125|challenger]                      una sola
// El cerrado se abre una vez: si el Challenger o el WTA 125 pasan, sus valores entran a ELO (lib/tennis.mjs) y sube MODEL_V.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ELO, eloSnapshot, eloStep, finished, matchProb, nacidos, resurface, uniqueById } from '../lib/tennis.mjs';
import { challengerSnapshot, circuitSnapshot, debutantes, joinByName, mergedHistory, rankSeed } from '../lib/challenger.mjs';
import { walkSlope } from '../lib/tennis-slope.mjs';
import { dosColas, holm } from '../lib/pruebas.mjs';
import { score } from './tennis-lab.mjs';

const J = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
export const EXAMEN = J('tenis-examen.json');
const DAY = 86_400_000, WEEK = 7 * DAY;
/** Lo publicado antes: los valores comunes de lib/tennis.mjs y el arranque propio del Challenger. */
export const BASE = { atp: {}, wta: {}, wta125: {}, challenger: { newDrop: 200 } };

/** Una pasada por la historia: la p de cada partido que `mide` acepta, con lo de antes. o: { ret, newDrop, seed, nac, …par }. */
export function pasada(matches, mide, { ret = 0, newDrop, seed, nac, ...par } = {}) {
  const elo = Object.assign(new Map(), { par }, newDrop != null && { newDrop }, seed && { seed }, nac && { nac }), out = [];
  for (const m of matches) {
    if (!m.retired && m.winner && mide(m)) out.push({ id: m.id, t: Date.parse(m.date), y: m.winner === 'a' ? 1 : 0, p: matchProb(elo, m.a.id, m.b.id, m.surface, Date.parse(m.date)) });
    eloStep(elo, ret && m.retired && m.winner && m.sets?.length ? { ...m, retired: false } : m); // ret: el retiro con sets jugados cuenta
  }
  return out;
}

const ll = (r) => -Math.log(Math.max(1e-12, r.y ? r.p : 1 - r.p));
/** B − A: diferencia de log-loss por partido, su error agrupado por semana, z y p. Negativo = B mejor. */
export function compara(A, B) {
  const b = new Map(B.map((r) => [r.id, r])), semanas = new Map();
  let n = 0, d = 0;
  for (const r of A) {
    const s = b.get(r.id); if (!s) continue;
    const k = Math.floor(r.t / WEEK), c = semanas.get(k) ?? semanas.set(k, [0, 0]).get(k), x = ll(s) - ll(r);
    c[0] += x; c[1]++; d += x; n++;
  }
  d /= n;
  const G = semanas.size, se = G > 1 ? Math.sqrt([...semanas.values()].reduce((s, [x, k]) => s + (x - k * d) ** 2, 0) * G / (G - 1)) / n : Infinity, z = se > 0 ? d / se : 0;
  return { n, semanas: G, d, se, z, p: dosColas(z) };
}

const espn = (tour) => finished(uniqueById([...eloSnapshot(tour), ...resurface(J(`../data/${tour}-history.json`).matches, tour)]));
/** Los torneos WTA 125 que ESPN trae dentro de la WTA, por año (la lista está en el examen: ESPN no dice la categoría). */
const de125 = (m) => (EXAMEN.wta125.torneos[m.date.slice(0, 4)] ?? []).some((n) => m.tournament.startsWith(n));
// La edad de los del Challenger: LiveScore no la trae; por nombre, la de los que ESPN conoce.
const nacidosCh = (ms) => { const de = nacidos('atp'), une = joinByName(J('../data/atp-history.json').matches.flatMap((m) => [m.a, m.b])); return new Map(ms.flatMap((m) => [m.a, m.b]).flatMap((p) => { const t = de.get(une(p.name)); return t == null ? [] : [[p.id, t]]; })); };
/** Historia y partidos que se miden de cada liga. `cerrado` usa además LiveScore, como producción. */
export function datos(liga, cerrado = false) {
  if (liga === 'challenger') { const ms = finished(uniqueById(challengerSnapshot())); return { matches: ms, mide: (m) => m.level === 'challenger', seed: rankSeed('men', debutantes(ms)), nac: nacidosCh(ms) }; }
  return { ...datosEspn(liga, cerrado), nac: nacidos(liga === 'atp' ? 'atp' : 'wta') };
}
function datosEspn(liga, cerrado) {
  if (liga === 'atp') return { matches: cerrado ? finished(uniqueById(mergedHistory(espn('atp'), challengerSnapshot()))) : espn('atp'), mide: (m) => m.level !== 'challenger' && m.level !== 'team' };
  if (!cerrado) return { matches: espn('wta'), mide: liga === 'wta125' ? de125 : () => true };
  const ms = finished(uniqueById(mergedHistory(espn('wta'), circuitSnapshot('women').rows, { level: 'wta125', dedupe: true })));
  return { matches: ms, mide: liga === 'wta125' ? (m) => m.ls || m.level === 'wta125' : (m) => !m.ls && m.level !== 'wta125' && m.level !== 'team' };
}
/** Los partidos de la Davis y la Billie Jean King que ya guarda LiveScore, metidos en la historia. Cada serie va en la sede del
 *  local y LiveScore no dice la superficie: sin ella solo mueven el puntaje general. */
export function conCopas(matches, liga) {
  if (liga === 'challenger') return matches;
  const s = circuitSnapshot(liga === 'atp' ? 'men' : 'women'), copas = finished([...s.rows, ...s.extra]).filter((m) => m.level === 'team').map((m) => ({ ...m, surface: null }));
  return finished(uniqueById(mergedHistory(matches, copas, { level: 'team', dedupe: true })));
}

/** Todas las comparaciones de una liga en una ventana: cada valor solo, todos juntos y todos menos uno. */
export function examina(liga, { desde, hasta }, { cerrado = false, congelado = EXAMEN.congelado[liga] } = {}) {
  const { matches, mide, seed, nac } = datos(liga, cerrado), D = Date.parse(desde), H = Date.parse(hasta), antes = (xs) => xs.filter((m) => Date.parse(m.date) < H), ms = antes(matches);
  const caso = (o, xs = ms) => walkSlope(pasada(xs, (m) => mide(m) && Date.parse(m.date) >= D - 200 * DAY, { ...BASE[liga], seed, nac, ...o }), D);
  const base = caso({}), claves = Object.keys(congelado), sin = (k) => Object.fromEntries(Object.entries(congelado).filter(([c]) => c !== k)), out = [];
  const suma = (nombre, o, xs, contra = base) => { const r = caso(o, xs); out.push({ liga, nombre, ...compara(contra, r), ...score(r) }); return r; };
  for (const k of claves) suma(k, { [k]: congelado[k] });
  suma('todos', congelado);
  for (const k of claves) suma(`todos menos ${k}`, sin(k));
  const hoy = suma('lo que hoy está en ELO', ELO[liga]);
  if (cerrado && liga !== 'challenger') suma('ELO con Davis y Billie Jean King', ELO[liga], antes(conCopas(matches, liga)), hoy); // contra lo de hoy, no contra BASE
  return { liga, base: score(base), filas: out };
}

/** ¿Se puede abrir el cerrado? Hace falta que haya pasado la ventana y que los datos guardados la cubran. */
export function listo(ventana, ultimo, ahora = Date.now()) {
  const H = Date.parse(ventana.hasta);
  if (ahora < H) return `El examen cerrado se abre el ${ventana.hasta}: mirarlo antes lo daña.`;
  if (!(Date.parse(ultimo) > H - 3 * DAY)) return `Los datos llegan hasta ${String(ultimo).slice(0, 10)}: refresca con scripts/tennis-snapshot.mjs y scripts/challenger-snapshot.mjs.`;
  return null;
}

function main([modo = 'atras', ...pedidas]) {
  const v = EXAMEN.ventanas[modo], cerrado = modo === 'cerrado';
  if (!v || modo === 'ajuste' || modo === 'prueba') throw new Error('Uso: node scripts/tennis-examen.mjs atras|cerrado [liga]');
  const ligas = pedidas.length ? pedidas : v.ligas, todo = [];
  for (const liga of ligas) {
    const falta = cerrado && listo(v, datos(liga, true).matches.at(-1)?.date);
    if (falta) { console.log(`${liga}: ${falta}`); continue; }
    const r = examina(liga, v, { cerrado });
    console.log(`\n${liga}: ${r.base.n} partidos de ${v.desde} a ${v.hasta}. Publicado antes: log-loss ${r.base.logloss.toFixed(4)}, ECE ${r.base.ece.toFixed(4)}`);
    todo.push(...r.filas);
    for (const f of r.filas) console.log(`  ${f.nombre.padEnd(24)} Δ ${f.d >= 0 ? '+' : ''}${f.d.toFixed(4)} ± ${f.se.toFixed(4)}  z ${f.z.toFixed(1)}  log-loss ${f.logloss.toFixed(4)}  ECE ${f.ece.toFixed(4)}`);
  }
  if (!todo.length) return;
  const pasa = holm(todo.map((f) => f.p));
  console.log('\nPasan la puerta (z ≤ −2,5 y Holm entre lo de esta corrida):', todo.filter((f, i) => pasa[i] && f.z <= -2.5).map((f) => `${f.liga} ${f.nombre}`).join('; ') || 'ninguna');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; } }

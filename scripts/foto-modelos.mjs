// Foto fija de los modelos: 40 partidos ya jugados con lo que entraba (resultados anteriores, línea de una casa) y las probabilidades que
// salían. test/foto-modelos.test.mjs repite la cuenta y falla si algo se movió más de un punto sin que nadie lo dijera.
// ¿Cambiaste un modelo a propósito? node scripts/foto-modelos.mjs --renueva   y guarda test/fixtures/foto-modelos.json en el mismo commit.
// Aquí no entra nada que se actualice solo (docs/accuracy.json, data/*): si no, la prueba se caería sin que nadie toque el código.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ratingsFromResults, expected } from '../lib/ratings.mjs';
import { tuneSoccer } from '../lib/soccer-tune.mjs';
import { anchor } from '../lib/book.mjs';
import { marketsFor } from '../lib/markets.mjs';
import { calculoDe } from '../lib/app2/cartelera.mjs';
import { eloStep, matchProb, matchDistFrom, shapeOf } from '../lib/tennis.mjs';
import { calibrate } from '../lib/challenger.mjs';
import { propLine, propOver } from '../public/betmath.js';
import { enVivoDe, antesDeApp } from '../lib/en-vivo.mjs';

export const FOTO = new URL('../test/fixtures/foto-modelos.json', import.meta.url);
const DIA = 86_400_000, r4 = (x) => Math.round(x * 1e4) / 1e4;
// Una línea por mercado basta: las demás salen de la misma cuenta y solo harían la foto más pesada.
const VAN = { '1x2': 1, ou: 3, btts: 1, ah: 1, dnb: 1, ou_home: 1, ml: 1, spread: 1, first_set: 1, ou_games: 1, games_hcp: 1, win_set: 2, sets: 1 };
function resume(mercados) {
  const van = {}, out = {};
  for (const m of mercados) { if ((van[m.key] = (van[m.key] ?? 0) + 1) > (VAN[m.key] ?? 0)) continue; for (const o of m.opciones) out[m.label + ' · ' + o.nombre + (o.linea == null ? '' : ' ' + o.linea)] = o.p; }
  return out;
}
/** Entradas → { 'liga id': { 'mercado · opción': p } }. La fecha de corte es la del partido: nada posterior entra. */
export function calcula({ equipos, tenis, jugadores }) {
  const out = {};
  for (const { liga, sport, rs, ver, linea, vivo } of equipos) {
    const todos = rs.map(([date, homeId, awayId, homeScore, awayScore], i) => ({ id: String(i), date: new Date(date * 60_000).toISOString(), homeId: String(homeId), awayId: String(awayId), homeScore, awayScore, neutral: false }));
    for (const i of ver) {
      const g = todos[i], t = Date.parse(g.date), corte = t - (t % DIA), ratings = ratingsFromResults(todos.filter((x) => Date.parse(x.date) < corte), { sport, asOf: corte, league: liga });
      const base = expected(sport, ratings, g.homeId, g.awayId, { neutral: false, league: liga }), casa = linea?.[i], listo = casa ? anchor(sport, base, casa) : base;
      // En básquet, línea fija y lejana: en la más pareja todo da cerca de 50 % y un desvío mal puesto no se nota.
      const juego = { id: g.id, league: liga, start: g.date, status: { state: 'pre' }, home: { id: g.homeId, name: 'Uno' }, away: { id: g.awayId, name: 'Dos' } };
      const c = calculoDe(liga, juego, { x: casa ? { mkt: 1 } : {}, markets: marketsFor(sport, sport === 'soccer' ? tuneSoccer(listo, liga) : listo, { total: 240.5, spread: -7.5 }) }, { now: t - DIA }), k = out[liga + ' ' + i] = resume(c.mercados);
      const v = vivo && enVivoDe(liga, vivo, antesDeApp(c)); if (v) for (const [n, p] of Object.entries(v.gana)) k['en vivo · ' + n] = p;
    }
  }
  for (const { liga, historia, ver } of tenis) {
    const elo = new Map();
    for (const [i, [a, b, surface, gana, sets, bestOf]] of historia.entries()) {
      if (ver.includes(i)) {
        const p = r4(calibrate(matchProb(elo, a, b, surface), 0.96)), slam = bestOf === 5, ms = marketsFor('tennis', { kind: 'tennis', dist: matchDistFrom(p, bestOf, { ...shapeOf(liga, bestOf), slam }) }), k = out[liga + ' ' + i] = resume(calculoDe(liga, { id: String(i), league: liga, start: '2026-01-01T00:00:00Z', status: { state: 'pre' }, home: { id: a, name: 'A' }, away: { id: b, name: 'B' } }, { x: {}, markets: ms }, { now: 0 }).mercados);
        const v = enVivoDe(liga, { sets: [[6, 3], [1, 2]], bestOf }, { gana: { local: p, visitante: 1 - p } }); if (v) k['en vivo · 6-3 1-2'] = v.gana.local;
      }
      eloStep(elo, { id: String(i), date: new Date(Date.UTC(2025, 0, 1) + i * 3_600_000).toISOString(), a: { id: a }, b: { id: b }, surface, winner: gana ? 'a' : 'b', sets, bestOf });
    }
  }
  for (const [n, tipo, valores, linea] of jugadores) { const l = propLine(valores, tipo, 'basketball'); out['jugador ' + n] = { ['Más de ' + l.line]: r4(l.pOver), ['Más de ' + linea + ' (fija)']: r4(propOver(tipo, l.mean, l.variance, linea)) }; }
  return out;
}
/** Lo que se movió más de tope → ['epl 370 · Resultado · Local: 0.41 → 0.55', …]. Un mercado que aparece o desaparece también cuenta. */
export function diferencias(antes, ahora, tope = 0.01) {
  const out = [];
  for (const k of new Set([...Object.keys(antes), ...Object.keys(ahora)])) for (const m of new Set([...Object.keys(antes[k] ?? {}), ...Object.keys(ahora[k] ?? {})])) {
    const a = antes[k]?.[m], b = ahora[k]?.[m]; if (a == null || b == null || Math.abs(a - b) > tope + 1e-9) out.push(k + ' · ' + m + ': ' + (a ?? 'no estaba') + ' → ' + (b ?? 'ya no está'));
  }
  return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const f = JSON.parse(readFileSync(FOTO, 'utf8')), ahora = calcula(f.entradas), ds = diferencias(f.salidas ?? {}, ahora);
  console.log(ds.length ? ds.join('\n') + '\n' + ds.length + ' números se movieron más de un punto' : 'Todo igual que en la foto');
  if (process.argv.includes('--renueva')) writeFileSync(FOTO, JSON.stringify({ ...f, salidas: ahora }) + '\n'); else process.exitCode = ds.length ? 1 : 0;
}

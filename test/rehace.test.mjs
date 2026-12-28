// Con lo que se guarda de cada partido (entradas, lib/markets.mjs) se repite la cuenta y sale la misma probabilidad: si un pick falla,
// se sabe si falló el dato o la cuenta. ESPN simulado, sin red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPicks, rehace } from '../lib/markets.mjs';
import { sources } from '../lib/espn.mjs';

const fx = (n) => JSON.parse(readFileSync(new URL('./fixtures/' + n, import.meta.url), 'utf8'));
async function conEspn(ruta, fn) {
  const real = globalThis.fetch; sources.clear();
  globalThis.fetch = async (url) => { const b = await ruta(new URL(url)); return new Response(JSON.stringify(b ?? {}), { status: b ? 200 : 404 }); };
  try { return await fn(); } finally { globalThis.fetch = real; }
}
const equipo = (homeAway, id, value) => ({ homeAway, id, team: { id }, score: { value } });
const ev = (id, date, h, a, hs, as, state, odds) => ({ id, date, seasonType: { type: 2 }, competitions: [{ id, date, neutralSite: false, status: { period: 2, type: { state, completed: state === 'post' } }, ...(odds && { odds: [odds] }), competitors: [equipo('home', h, hs), equipo('away', a, as)] }] });
const liga = (espn, jugados, hoy) => (u) => {
  const p = u.pathname.replace(/^\/apis\/site\/v2\/sports\/[a-z]+\//, ''), t = new RegExp('^' + espn + '/teams/(\\d+)/schedule$').exec(p)?.[1];
  if (p === espn + '/teams') return { sports: [{ leagues: [{ teams: ['1', '2', '3', '4'].map((id) => ({ team: { id } })) }] }] };
  if (t) return { events: jugados.filter((e) => e.competitions[0].competitors.some((c) => c.id === t)) };
  return p === espn + '/scoreboard' ? { events: hoy } : null;
};
// Cada pick guardado, repetido con lo que quedó escrito (pasa por JSON, como en la base).
function revisa(league, sport, data) {
  let n = 0;
  for (const g of data) { const e = JSON.parse(JSON.stringify(g.entradas)); for (const p of g.picks) { const q = rehace({ sport, league, market: p.market, side: p.side, line: p.line }, e); assert.ok(q != null && Math.abs(q - p.raw) < 0.001, league + ' ' + p.market + ' ' + p.name + ': ' + p.raw + ' y al repetir ' + q); n++; } }
  return n;
}

test('rehace: fútbol, NBA y tenis repiten la probabilidad de cada pick con menos de 0,1 puntos de diferencia', async () => {
  const ids = ['1', '2', '3', '4'], dia = (d) => new Date(Date.UTC(2026, 0, 3 + 7 * d, 19)).toISOString(), pares = ids.flatMap((h) => ids.filter((a) => a !== h).map((a) => [h, a]));
  const linea = { provider: { id: '1', priority: 1 }, details: 'x', overUnder: 2.5, overOdds: -120, underOdds: 100, homeTeamOdds: { moneyLine: 120 }, awayTeamOdds: { moneyLine: 210 }, drawOdds: { moneyLine: 240 } };
  const fut = pares.map(([h, a], k) => ev('r' + k, dia(k), h, a, h === '2' ? 2 : 1, a === '3' ? 2 : 1, 'post'));
  await conEspn(liga('esp.1', fut, [ev('g', '2026-04-11T19:00:00.000Z', '1', '2', 0, 0, 'pre', linea), ev('s', '2026-04-11T19:00:00.000Z', '3', '4', 0, 0, 'pre')]), async () => {
    const { data } = await getPicks('laliga', { date: '20260411', now: Date.parse('2026-04-11T12:00:00Z') });
    assert.equal(data.length, 2); assert.ok(revisa('laliga', 'soccer', data) >= 6); assert.ok(data[0].entradas.m.lh > 0);
    assert.ok(JSON.stringify(data[0].entradas).length < 500);
  });
  const nba = pares.map(([h, a], k) => ev('n' + k, dia(k), h, a, 110 + 3 * Number(h), 108 + Number(a), 'post'));
  await conEspn(liga('nba', nba, [ev('g', '2026-04-11T19:00:00.000Z', '1', '2', 0, 0, 'pre', { ...linea, overUnder: 226.5, spread: -3.5, drawOdds: undefined, homeTeamOdds: { moneyLine: -160, spreadOdds: -110 }, awayTeamOdds: { moneyLine: 140, spreadOdds: -110 } })]), async () => {
    const { data } = await getPicks('nba', { date: '20260411', now: Date.parse('2026-04-11T12:00:00Z') });
    assert.ok(revisa('nba', 'basketball', data) >= 1);
  });
  await conEspn((u) => (/\/rankings$/.test(u.pathname) ? fx('atp-rankings.json') : /\/scoreboard$/.test(u.pathname) ? fx('atp-month.json') : null), async () => {
    const { data } = await getPicks('atp', { date: '20260913' }); assert.ok(revisa('atp', 'tennis', data) >= 3);
  });
  assert.equal(rehace({ sport: 'soccer', league: 'epl', market: '1x2', side: 0 }, null), null);
});

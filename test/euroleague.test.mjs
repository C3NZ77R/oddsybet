import test from 'node:test';
import assert from 'node:assert/strict';
import { gameId, normGame, normResults, seasonOf } from '../lib/euroleague.mjs';
import { expected, ratingsFromResults, SIGMA } from '../lib/ratings.mjs';
import { LEAGUES, isLite } from '../public/leagues.js';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const club = (code, name) => ({ club: { code, name, tvCode: code, images: { crest: `https://media-cdn.incrowdsports.com/${code}.png` } } });
const raw = (over = {}) => ({ gameCode: 165, season: { year: 2026 }, played: true, utcDate: '2026-12-15T19:45:00Z', isNeutralVenue: false, gameStatus: 'Confirmed',
  local: { ...club('PRS', 'Paris Basketball'), score: 64, partials: { extraPeriods: {} } }, road: { ...club('OLY', 'Olympiacos Piraeus'), score: 71 }, ...over });

test('euroleague: la temporada arranca en julio y el id del partido lleva solo dígitos', () => {
  assert.equal(seasonOf(Date.parse('2026-12-16T00:00:00Z')), 2026);
  assert.equal(seasonOf(Date.parse('2027-04-16T00:00:00Z')), 2026);
  assert.equal(seasonOf(Date.parse('2027-07-02T00:00:00Z')), 2027);
  assert.match(gameId(raw()), /^\d{1,12}$/);
  assert.equal(gameId(raw()), '20260165');
});

test('euroleague: partido terminado, por jugar, en juego, sin resultado y aplazado', () => {
  const g = normGame(raw(), 'euroliga', NOW);
  assert.deepEqual([g.status.state, g.status.name, g.home.id, g.home.score, g.away.score, g.start], ['post', 'STATUS_FINAL', 'PRS', 64, 71, '2026-12-15T19:45:00.000Z']);
  assert.equal(normGame(raw({ local: { ...raw().local, partials: { extraPeriods: { 1: 9 } } } }), 'euroliga', NOW).status.detail, 'Final (prórroga)');
  const pre = normGame(raw({ played: false, utcDate: '2026-12-16T19:30:00Z' }), 'euroliga', NOW);
  assert.deepEqual([pre.status.state, pre.home.score], ['pre', null]);
  assert.equal(normGame(raw({ played: false, utcDate: '2026-12-16T11:00:00Z' }), 'euroliga', NOW).status.state, 'in');
  assert.equal(normGame(raw({ played: false, utcDate: '2026-12-15T11:00:00Z' }), 'euroliga', NOW).status.name, 'STATUS_UNKNOWN'); // el registro no lo califica: sin puntos
  assert.equal(normGame(raw({ played: false, gameStatus: 'Postponed' }), 'euroliga', NOW).status.name, 'STATUS_POSTPONED');
});

test('euroleague: los resultados alimentan los ratings y el modelo usa las constantes de la liga', () => {
  const rs = normResults([raw(), raw({ gameCode: 166, played: false }), raw({ gameCode: 167, utcDate: '2026-12-10T19:00:00Z', local: { ...club('OLY'), score: 90 }, road: { ...club('PRS'), score: 70 } })]);
  assert.equal(rs.length, 2);
  assert.deepEqual(rs[0], { id: '20260165', date: '2026-12-15T19:45:00.000Z', homeId: 'PRS', awayId: 'OLY', homeScore: 64, awayScore: 71, neutral: false });
  const m = expected('basketball', ratingsFromResults(rs, { sport: 'basketball', now: NOW }), 'OLY', 'PRS', { league: 'euroliga' });
  assert.equal(m.sigma, SIGMA.euroliga);
  assert.ok(m.mu > 0);
  assert.equal(expected('basketball', { teams: new Map() }, 'a', 'b', { league: 'nba' }).sigma, SIGMA.basketball);
});

test('ligas: las de la Euroleague y el tenis son lite; las copas suman la liga de su país', () => {
  assert.deepEqual(LEAGUES.filter((l) => l.src === 'euroleague').map((l) => [l.id, l.code]), [['euroliga', 'E'], ['eurocup', 'U']]);
  assert.ok(LEAGUES.filter((l) => l.src || l.sport === 'tennis').every(isLite));
  assert.ok(!isLite(LEAGUES.find((l) => l.id === 'copadelrey')));
  for (const l of LEAGUES.filter((x) => x.with)) assert.ok(l.with.every((id) => LEAGUES.some((o) => o.id === id && o.sport === l.sport && (o.espn || (o.src && o.src === l.src)))));
  assert.equal(new Set(LEAGUES.map((l) => l.id)).size, LEAGUES.length);
});

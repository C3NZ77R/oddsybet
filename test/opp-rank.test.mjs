import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildOppRankTable, favorabilityOf, oppRankOf } from '../lib/opp-rank.mjs';

// Snapshot de juguete: 3 defensas en 'pts'. ratio = v/e. A tacaña (0.90), B neutral (1.00), C generosa (1.10).
const snap = {
  A: { pts: { v: 90, e: 100 } },
  B: { pts: { v: 100, e: 100 } },
  C: { pts: { v: 110, e: 100 } },
  D: { pts: { v: 0, e: 0 } }, // e=0 → fuera del ranking
};

test('buildOppRankTable: rank 1 = la defensa más tacaña, of = equipos con datos', () => {
  const t = buildOppRankTable(snap, ['pts']);
  assert.equal(t.pts.of, 3); // D queda fuera (e=0)
  assert.equal(t.pts.ranks.get('A').rank, 1); // menos permite
  assert.equal(t.pts.ranks.get('B').rank, 2);
  assert.equal(t.pts.ranks.get('C').rank, 3); // más permite
  assert.ok(Math.abs(t.pts.ranks.get('C').ratio - 1.1) < 1e-9);
  assert.equal(t.pts.ranks.get('D'), undefined);
});

test('buildOppRankTable: empates comparten el menor rank (competición 1-2-2)', () => {
  const tied = { A: { pts: { v: 90, e: 100 } }, B: { pts: { v: 100, e: 100 } }, C: { pts: { v: 100, e: 100 } } };
  const t = buildOppRankTable(tied, ['pts']);
  assert.equal(t.pts.ranks.get('A').rank, 1);
  assert.equal(t.pts.ranks.get('B').rank, 2);
  assert.equal(t.pts.ranks.get('C').rank, 2); // empate con B
});

test('buildOppRankTable: una estadística con menos de 2 equipos no entra', () => {
  const t = buildOppRankTable({ A: { pts: { v: 90, e: 100 } } }, ['pts']);
  assert.equal(t.pts, undefined);
});

test('favorabilityOf: Over favorece a la defensa generosa (rank alto); Under al revés', () => {
  assert.equal(favorabilityOf(3, 3, 'Over'), 'FAVORABLE'); // la más generosa
  assert.equal(favorabilityOf(1, 3, 'Over'), 'UNFAVORABLE'); // la más tacaña
  assert.equal(favorabilityOf(2, 3, 'Over'), 'NEUTRAL');
  assert.equal(favorabilityOf(3, 3, 'Under'), 'UNFAVORABLE');
  assert.equal(favorabilityOf(1, 3, 'Under'), 'FAVORABLE');
});

test('favorabilityOf: con menos de 3 equipos todo es NEUTRAL', () => {
  assert.equal(favorabilityOf(1, 2, 'Over'), 'NEUTRAL');
});

test('oppRankOf: arma {rank, of, ratio, favorability} o null si no hay datos', () => {
  const t = buildOppRankTable(snap, ['pts']);
  assert.deepEqual(oppRankOf(t, 'C', 'pts', 'Over'), { rank: 3, of: 3, ratio: 1.1, favorability: 'FAVORABLE' });
  assert.equal(oppRankOf(t, 'C', 'pts', 'Under').favorability, 'UNFAVORABLE');
  assert.equal(oppRankOf(t, 'Z', 'pts', 'Over'), null); // equipo sin datos
  assert.equal(oppRankOf(t, 'A', 'reb', 'Over'), null); // estadística sin tabla
  assert.equal(oppRankOf(null, 'A', 'pts', 'Over'), null);
});

test('snapshot real data/opp-nba.json: 30 equipos rankeados en cada estadística', () => {
  const real = JSON.parse(readFileSync(new URL('../data/opp-nba.json', import.meta.url), 'utf8'));
  const t = buildOppRankTable(real.teams, ['pts', 'reb', 'ast', '3pm']);
  for (const s of ['pts', 'reb', 'ast', '3pm']) {
    assert.ok(t[s], `falta ${s}`);
    assert.equal(t[s].of, 30, `${s} debería tener 30 equipos`);
    const ranks = [...t[s].ranks.values()].map((x) => x.rank).sort((a, b) => a - b);
    assert.equal(ranks[0], 1);
    assert.equal(ranks[ranks.length - 1], 30);
  }
});

test('combinadas: el ranking suma las partes (Σv/Σe) y sin alguna parte no hay ranking', async () => {
  const { COMBOS, rankStats } = await import('../lib/opp-rank.mjs');
  assert.deepEqual(rankStats(['pts', 'reb', 'ast', '3pm']), ['pts', 'reb', 'ast', '3pm', 'pra', 'pr', 'pa', 'ra']);
  assert.deepEqual(rankStats(['pts', 'reb']), ['pts', 'reb', 'pr']); // sin asistencias no hay PRA, PA ni RA
  assert.deepEqual(COMBOS.pra, ['pts', 'reb', 'ast']);
  const snap = {
    A: { pts: { v: 100, e: 100 }, reb: { v: 50, e: 40 } }, // PR = 150/140: generosa
    B: { pts: { v: 90, e: 100 }, reb: { v: 40, e: 40 } }, // PR = 130/140: tacaña
    C: { pts: { v: 100, e: 100 } }, // sin rebotes: fuera de PR
  };
  const t = buildOppRankTable(snap, rankStats(['pts', 'reb']));
  assert.equal(t.pr.of, 2);
  assert.equal(t.pr.ranks.get('B').rank, 1);
  assert.equal(t.pr.ranks.get('A').rank, 2);
  assert.ok(Math.abs(t.pr.ranks.get('A').ratio - 150 / 140) < 1e-12);
  assert.equal(t.pr.ranks.get('C'), undefined);
});

test('combinadas con el snapshot real: los 30 equipos tienen PRA, PR, PA y RA', () => {
  const snap = JSON.parse(readFileSync(new URL('../data/opp-nba.json', import.meta.url), 'utf8')).teams;
  const t = buildOppRankTable(snap, ['pra', 'pr', 'pa', 'ra']);
  for (const s of ['pra', 'pr', 'pa', 'ra']) {
    assert.equal(t[s].of, 30, s);
    assert.deepEqual([...t[s].ranks.values()].map((x) => x.rank).sort((a, b) => a - b), Array.from({ length: 30 }, (_, i) => i + 1));
  }
});

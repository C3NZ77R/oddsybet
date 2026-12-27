// El modelo del tenis por dentro: lo que se corrigió en la auditoría de diciembre de 2026 (cada caso falla sin su arreglo) y
// las trampas para que ninguna señal vea el futuro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actividad, ELO, eloFrom, eloSnapshot, eloStep, finished, firstSetGames, getHistory, matchDistFrom, matchProb, nuevoElo, ratingOf, setLengthFrom } from '../lib/tennis.mjs';
import { calibrate, circuitSnapshot, joinByName, normCircuit, normDay } from '../lib/challenger.mjs';
import { picksOf } from '../lib/markets.mjs';

const DIA = 86_400_000, T0 = Date.parse('2026-01-05T12:00:00Z');
const m = (k, a, b, winner = 'a', x = {}) => ({ id: `${a}${b}${k}`, date: new Date(T0 + k * DIA).toISOString(), surface: 'hard', state: 'post', winner, a: { id: a }, b: { id: b }, sets: [[6, 4], [6, 3]].map(([p, q]) => (winner === 'a' ? [p, q] : [q, p])), bestOf: 3, retired: false, ...x });
const callado = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };

// ---------- lo que se corrigió ----------
test('historia: un mes caído en ESPN no deja al circuito sin pronósticos', () => callado(async () => {
  const real = globalThis.fetch, pedidos = [];
  globalThis.fetch = async (u) => { pedidos.push(String(u)); return new Response('{}', { status: /dates=202612/.test(String(u)) ? 500 : 200 }); };
  try {
    for (const tour of ['atp', 'wta']) {
      const h = await getHistory(24, new Date('2026-12-27T12:00:00Z'), tour);
      assert.ok(h.length > 5000, `${tour}: ${h.length} partidos con diciembre caído`);
    }
    assert.ok(pedidos.some((u) => /dates=202612/.test(u)));
  } finally { globalThis.fetch = real; }
}));

test('superficie: la historia larga usa la tabla de hoy, no la que se adivinó al bajarla', () => {
  // De mediados de junio a la primera semana de julio el circuito grande se juega en césped, con algo de arcilla.
  for (const tour of ['atp', 'wta']) {
    const rows = eloSnapshot(tour).filter((x) => x.date < '2025' && x.date.slice(5, 10) >= '06-14' && x.date.slice(5, 10) <= '07-05');
    const dura = rows.filter((x) => x.surface === 'hard').length / rows.length;
    assert.ok(rows.length > 1500 && dura < 0.02, `${tour}: ${(100 * dura).toFixed(1)} % en dura de ${rows.length}`); // antes, 48 % de junio
    assert.ok(rows.every((x) => x.tournament && Number.isInteger(x.bestOf)));
  }
  const slams = eloSnapshot('atp').filter((x) => x.slam && !x.qualy);
  assert.ok(slams.length > 3000 && slams.every((x) => x.bestOf === 5));
  assert.ok(eloSnapshot('atp').filter((x) => x.tournament === 'Olympics').every((x) => x.surface === (x.date > '2024' ? 'clay' : 'hard')));
});

test('sin superficie conocida (copas por países) solo se mueve el puntaje general', () => {
  const elo = nuevoElo('atp');
  eloStep(elo, m(0, 'x', 'y', 'a', { surface: null }));
  const r = elo.get('x');
  assert.ok(r.all > 1500 && r.hard === 1500 && r.n === 1 && !('null' in r) && !('null' in r.ns));
  const p = matchProb(elo, 'x', 'y', null); // la del puntaje general, sin mezclar ninguna superficie
  assert.ok(Math.abs(p - 1 / (1 + 10 ** ((elo.get('y').all - r.all) / 400))) < 1e-12);
  assert.equal(firstSetGames(setLengthFrom([], { asOf: T0 }), m(1, 'x', 'y', 'a', { surface: null }), 0.6), null);
});

test('una probabilidad inválida no se vuelve un favorito de 99 %', () => {
  for (const p of [NaN, null, undefined, 1.2]) assert.throws(() => matchDistFrom(p), /probabilidad inválida/);
});

const evento = (x) => ({ Stages: [{ Cid: '1', Sid: '2', Cnm: 'ATP Challenger', Snm: 'Lima', Events: [{ Eid: '77', Esd: 20261109100000, Eps: 'FT', T1: [{ ID: '1', Nm: 'Uno Alfa' }], T2: [{ ID: '2', Nm: 'Dos Beta' }], Tr1: 1, Tr2: 0, Tr1S1: 6, Tr2S1: 3, ...x }] }] });
test('LiveScore: un partido abandonado se anula; un retiro sí tiene ganador', () => {
  const [aband] = normDay(evento({ Eps: 'Aband.' })), [ret] = normDay(evento({ Eps: 'Ret.', Ewt: 1 }));
  assert.deepEqual([aband.state, aband.winner, aband.retired], ['post', null, false]);
  assert.deepEqual([ret.state, ret.winner, ret.retired], ['post', 'a', true]);
});

test('LiveScore: el cuadro de un Grand Slam de hombres va a cinco sets y su clasificación a tres', () => {
  const l = circuitSnapshot('men').extra.filter((x) => x.level === 'slam'), gano = (x) => x.sets.filter(([p, q]) => (x.winner === 'a' ? p > q : q > p)).length;
  assert.ok(l.length > 500 && l.every((x) => x.slam && (gano(x) !== 3 || x.bestOf === 5)));
  assert.ok(l.filter((x) => x.bestOf === 5).length > 400 && l.filter((x) => x.bestOf === 3).length > 300);
  const r = l.filter((x) => x.retired).length; assert.ok(r > 0 && r < l.length * 0.1, `${r} retiros de ${l.length}: ni un 3-0 ni un 2-0 de clasificación lo son`);
  const uno = (Snm, ErnInf) => normCircuit({ Stages: [{ Cnm: "US Open", Snm, Events: [{ Eid: "7", Esd: 20260825100000, Eps: "FT", ErnInf, T1: [{ ID: "1", Nm: "Uno Alfa" }], T2: [{ ID: "2", Nm: "Dos Beta" }], Tr1S1: 6, Tr2S1: 3, Tr1S2: 6, Tr2S2: 3, Ewt: 1 }] }] }, "men").singles[0];
  assert.deepEqual([uno("Men's Qualification", "2004")].map((x) => [x.round, x.bestOf, x.retired])[0], ["Qualifying", 3, false]);
  assert.deepEqual([uno("Men's Singles", "5007")].map((x) => [x.round, x.bestOf, x.retired])[0], ["Round of 16", 5, true]);
  assert.equal(uno("Men's Singles", "final").round, "Final"); assert.equal(uno("Men's Singles", undefined).round, null);
  assert.ok(circuitSnapshot('women').rows.filter((x) => x.level === 'slam').every((x) => x.slam && x.bestOf === 3));
});

test('un jugador con dos nombres es una sola persona, y avisa si aparece otra pareja sin revisar', () => {
  // Mismo apellido y misma inicial, y uno a dos letras del otro, en LiveScore y en ESPN: revisadas a mano, son personas distintas.
  const DISTINTOS = new Set(['brandon nakashima|bryce nakashima', 'dali blanch|darwin blanch', 'jesse delaney|joshua delaney']);
  const h = JSON.parse(readFileSync(new URL('../data/atp-history.json', import.meta.url), 'utf8')).matches.flatMap((x) => [x.a, x.b]);
  const espn = [...new Map(h.map((p) => [p.id, p])).values()], une = joinByName(espn);
  for (const [n, otro] of [['Alvaro Guilen Meza', 'Alvaro Guillen Meza'], ['Khumoun Sultanov', 'Khumoyun Sultanov']]) assert.equal(une(n) ?? une(otro), une(otro), n);
  assert.ok(une('Alvaro Guilen Meza'), 'el de LiveScore encuentra al de ESPN');
  const limpio = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/\s+/);
  const dista = (a, b) => { let f = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const g = [i]; for (let j = 1; j <= b.length; j++) g[j] = Math.min(f[j] + 1, g[j - 1] + 1, f[j - 1] + (a[i - 1] !== b[j - 1])); f = g; } return f[b.length]; };
  const porInicial = new Map(); for (const p of espn) { const t = limpio(p.name ?? ''); if (t.length > 1) { const k = t[0][0] + t.at(-1)[0]; (porInicial.get(k) ?? porInicial.set(k, []).get(k)).push([t.join(' '), p.name]); } }
  const dudas = []; for (const n of new Set(Object.values(circuitSnapshot('men').names))) { const t = limpio(n); if (t.length < 2 || une(n)) continue; for (const [o] of porInicial.get(t[0][0] + t.at(-1)[0]) ?? []) { const par = [t.join(' '), o].sort().join('|'); if (dista(t.join(' '), o) <= 2 && !DISTINTOS.has(par)) dudas.push(par); } }
  assert.deepEqual(dudas, [], 'parejas nuevas: revisar y poner en ALIASES (lib/challenger.mjs) o aquí');
});

// ---------- lo propio de cada circuito ----------
test('el 2-1 mueve menos que el 2-0 y el que viene parado pierde probabilidad (ATP y WTA); el Challenger sigue igual', () => {
  const dos = nuevoElo('atp'), tres = nuevoElo('atp'), base = new Map();
  for (const e of [dos, base]) eloStep(e, m(0, 'x', 'y'));
  eloStep(tres, m(0, 'x', 'y', 'a', { sets: [[6, 4], [4, 6], [6, 3]] }));
  assert.equal(dos.get('x').all, base.get('x').all, 'un 2-0 vale lo de siempre');
  assert.ok(tres.get('x').all < dos.get('x').all && tres.get('x').all > 1500);
  for (const liga of ['atp', 'wta', 'challenger', 'wta125']) {
    const elo = nuevoElo(liga); for (let k = 0; k < 30; k += 3) eloStep(elo, m(k, 'jugando', 'z1')), eloStep(elo, m(k, 'parado', 'z2'));
    for (let k = 33; k < 60; k += 3) eloStep(elo, m(k, 'jugando', `r${k}`, k % 2 ? 'a' : 'b'));
    const t = T0 + 61 * DIA, sin = matchProb(elo, 'parado', 'jugando', 'hard'), con = matchProb(elo, 'parado', 'jugando', 'hard', t);
    if (ELO[liga].act) assert.ok(con < sin - 0.05, `${liga}: ${sin} → ${con}`); else assert.equal(con, sin);
    assert.ok(Math.abs(con + matchProb(elo, 'jugando', 'parado', 'hard', t) - 1) < 1e-12, 'los dos lados suman uno');
  }
});

test('actividad: días sin jugar con tope, partidos del último mes y el de hoy mismo no cuenta', () => {
  const elo = nuevoElo('atp'); for (const k of [0, 10, 20, 39.9]) eloStep(elo, m(k, 'x', 'y'));
  const t = T0 + 40 * DIA, [dias, mes] = actividad(ratingOf(elo, 'x'), t);
  assert.equal(mes, 1, 'el de hace 20 días; ni el de hace 30 ni el de hoy'); assert.ok(dias < 0.2);
  assert.deepEqual(actividad(ratingOf(elo, 'nuevo'), t), [Math.log(201), 0]); assert.equal(actividad(ratingOf(elo, 'x'), t + 900 * DIA)[0], Math.log(201));
});

test('el favorito parado del Challenger no se recomienda, pero queda en el registro', () => {
  const mk = [{ key: 'ml', label: 'Ganador', selections: [{ name: 'A', p: 0.66, oddsy: 1.52, side: 0 }, { name: 'B', p: 0.34, oddsy: 2.94, side: 1 }] }, { key: 'ou_games', label: 'Total', selections: [{ name: 'Más', line: 21.5, p: 0.55, oddsy: 1.82 }, { name: 'Menos', line: 21.5, p: 0.45, oddsy: 2.22 }] }];
  const de = (x, o = {}) => picksOf('tennis', mk, { league: 'challenger', x, ...o }).map((k) => k.market);
  assert.deepEqual(de({}), ['ml', 'ou_games']); assert.deepEqual(de({ parado: 'a' }), ['ou_games']); assert.deepEqual(de({ parado: 'b' }), ['ml', 'ou_games']);
  const todas = picksOf('tennis', mk, { league: 'challenger', x: { parado: 'a' }, todas: true }); assert.equal(todas.find((k) => k.market === 'ml').parado, true);
});

// ---------- trampas: nada ve el futuro ----------
const historia = Array.from({ length: 400 }, (_, i) => { const a = `j${(i * 7) % 23}`, b = `j${(i * 5 + 3) % 23}`; return a === b ? null : m(i / 2, a, b, (i * 13) % 7 < 4 ? 'a' : 'b', { surface: ['hard', 'clay', 'grass'][i % 3], tournament: `T${i % 9}` }); }).filter(Boolean);
const alReves = (x) => ({ ...x, winner: x.winner === 'a' ? 'b' : 'a', sets: x.sets.map(([p, q]) => [q, p]) });
test('trampa: cambiar el resultado de hoy y todo lo de después no mueve la probabilidad de hoy', () => {
  for (const liga of ['atp', 'wta', 'challenger']) for (const k of [120, 250, 380]) {
    const x = historia[k], t = Date.parse(x.date), p = (ms, asOf) => matchProb(eloFrom(ms, { asOf, elo: nuevoElo(liga) }), x.a.id, x.b.id, x.surface, t);
    const futuro = historia.map((y, i) => (i < k ? y : alReves(y))), limpia = p(historia, t);
    assert.equal(p(futuro, t), limpia, 'el modelo no ve el futuro');
    assert.notEqual(p(historia, Infinity), limpia, 'con la trampa puesta (sin corte) la prueba la detecta');
    const elo = nuevoElo(liga); let vivo = null; for (const y of historia) { if (y.id === x.id) { vivo = matchProb(elo, x.a.id, x.b.id, x.surface, t); break; } eloStep(elo, y); }
    assert.ok(Math.abs(vivo - limpia) < 1e-12, 'la pasada partido a partido da lo mismo');
  }
});
test('trampa: el largo del set y la actividad solo usan lo de antes', () => {
  const k = 300, asOf = Date.parse(historia[k].date), futuro = historia.map((y, i) => (i < k ? y : { ...y, sets: [[7, 6], [7, 6]] }));
  assert.deepEqual(setLengthFrom(futuro, { asOf }), setLengthFrom(historia, { asOf })); const fin = T0 + 400 * DIA; assert.notDeepEqual(setLengthFrom(futuro, { asOf: fin }), setLengthFrom(historia, { asOf: fin }));
  const id = historia[k].a.id, con = (n) => actividad(ratingOf(eloFrom(historia.slice(0, n), { elo: nuevoElo('atp') }), id), asOf);
  assert.deepEqual(con(k), actividad(ratingOf(eloFrom(historia, { asOf, elo: nuevoElo('atp') }), id), asOf)); assert.notDeepEqual(con(k), con(k + 1), 'contar el partido de hoy se nota');
});
test('la historia guardada está en orden y sin partidos repetidos', () => {
  for (const tour of ['atp', 'wta']) { const r = eloSnapshot(tour); assert.equal(new Set(r.map((x) => x.id)).size, r.length); assert.equal(finished(r).length, r.length); }
});

// ---------- el cuadro: quién llega lejos ----------
const { cruce, cuadro, favoritos, hojasDe } = await import('../lib/tennis-cuadro.mjs');
test('cuadro: los títulos suman 100 %, cada ronda suma sus cupos y el que pasa sin jugar no pierde nada', () => {
  const f = [9, 1, 5, 4, 8, 2, 6, 3], p = (a, b) => f[a] / (f[a] + f[b]), c = cuadro([0, 1, 2, 3, 4, 5, 6, 7], p), suma = (r) => [...c.values()].reduce((s, v) => s + v[r], 0);
  [4, 2, 1].forEach((n, r) => assert.ok(Math.abs(suma(r) - n) < 1e-12, `ronda ${r}`));
  assert.ok(Math.abs(c.get(0)[0] - 0.9) < 1e-12 && Math.abs(c.get(0)[1] - 0.9 * (5 / 9 * p(0, 2) + 4 / 9 * p(0, 3))) < 1e-12);
  const libre = cuadro(['a', null, 'b', 'c'], () => 0.5); assert.deepEqual(libre.get('a'), [1, 0.5]); assert.deepEqual(libre.get('b'), [0.5, 0.25]);
  assert.throws(() => cuadro(['a', 'b', 'c'], () => 0.5), /no se puede armar/);
});
const cruceDe = (round, pos, a, b, winner = null) => ({ id: `${round}${pos}`, round, pos, a: { id: a, name: a }, b: { id: b, name: b }, winner, state: winner ? 'post' : 'pre' });
test('cuadro: lo ya jugado manda, el eliminado sale y con un cruce sin publicar no se adivina', () => {
  const qf = [cruceDe('Quarterfinal', 1, 'a', 'b', 'a'), cruceDe('Quarterfinal', 2, 'c', 'd'), cruceDe('Quarterfinal', 3, 'e', 'f'), cruceDe('Quarterfinal', 4, 'g', 'h', 'b')];
  const f = favoritos(qf, () => 0.5), de = (id) => f.find((x) => x.id === id);
  assert.equal(f.length, 6); assert.equal(de('b'), undefined); assert.equal(de('g'), undefined);
  assert.deepEqual([de('a').semi, de('a').final, de('a').titulo], [1, 0.5, 0.25]); assert.deepEqual([de('c').semi, de('c').titulo], [0.5, 0.125]);
  assert.equal(favoritos(qf.slice(0, 3), () => 0.5), null);
  // el puesto 3 sin partido pero con su cruce de semifinal ya publicado: 'e' pasó sin jugar
  const h = hojasDe([qf[0], qf[1], qf[3], cruceDe('Semifinal', 2, 'e', 'h')]); assert.deepEqual(h.hojas, ['a', 'b', 'c', 'd', 'e', null, 'g', 'h']);
});
test('cuadro: el cruce que ya está en el programa lleva la misma p de la cartelera; los posibles, aplanada', () => {
  const visto = []; favoritos([cruceDe('Semifinal', 1, 'a', 'b'), cruceDe('Semifinal', 2, 'c', 'd')], (a, b, ya) => { visto.push([a, b, ya]); return 0.7; });
  assert.deepEqual(visto.filter((x) => x[2]).map((x) => x.slice(0, 2).join('')), ['ab', 'cd']); assert.equal(visto.filter((x) => !x[2]).length, 4);
  const elo = nuevoElo('challenger'); for (let k = 0; k < 9; k++) eloStep(elo, m(k, 'a', 'b')); const p = cruce({ ratings: elo }, { superficie: 'hard', pendiente: 0.9, jugadores: new Map([['a', { id: 'a' }], ['b', { id: 'b' }]]) });
  assert.ok(Math.abs(p('a', 'b', true) - calibrate(matchProb(elo, 'a', 'b', 'hard'), 0.9)) < 1e-12); assert.ok(p('a', 'b') < p('a', 'b', true) && p('a', 'b') > 0.5);
});

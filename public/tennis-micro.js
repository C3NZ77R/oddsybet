// Momentos clave de un tenista, desde el marcador en sets de sus partidos: desempates, set decisivo, cómo le va
// después de ganar o perder el primer set y cómo responde tras ceder un set. Son conteos (k de n), sin modelo.
// ESPN no publica el punto a punto, así que lo más fino que hay gratis es el set. Lo usa la ficha del jugador.

const done = ([x, y]) => (Math.max(x, y) >= 6 && Math.abs(x - y) >= 2) || Math.max(x, y) === 7; // set terminado
const short = (m) => /next gen/i.test(m.tournament ?? ''); // sets a 4 games: otras reglas
const rec = () => ({ k: 0, n: 0 });
const hit = (r, ok) => { r.n++; if (ok) r.k++; };

// matches: los de lib/tennis.mjs ({ a, b, winner, sets: [[ga, gb] | [ga, gb, tbA, tbB]], bestOf, retired }).
// Los retiros y los partidos sin terminar no cuentan: su marcador no dice quién habría ganado el set.
export function keyMoments(matches, id) {
  const out = { n: 0, tiebreaks: rec(), decider: rec(), wonFirst: rec(), lostFirst: rec(), afterLostSet: rec(), closeSets: rec(), straight: rec() };
  for (const m of matches ?? []) {
    const i = m?.a?.id === id ? 0 : m?.b?.id === id ? 1 : -1;
    if (i < 0 || m.retired || !m.winner || short(m)) continue;
    const sets = (m.sets ?? []).map((s) => [s[i], s[1 - i], s.length > 2]);
    if (!sets.length || sets.some((s) => !done(s))) continue;
    const won = m.winner === (i ? 'b' : 'a');
    const wins = sets.map(([x, y]) => x > y);
    out.n++;
    hit(wins[0] ? out.wonFirst : out.lostFirst, won);
    hit(out.straight, won && wins.every(Boolean)); // gana sin ceder set
    const bestOf = m.bestOf ?? (sets.length > 3 ? 5 : 3);
    if (sets.length === bestOf) hit(out.decider, won);
    sets.forEach(([x, y, tb], j) => {
      if (tb || (Math.max(x, y) === 7 && Math.min(x, y) === 6)) hit(out.tiebreaks, wins[j]);
      if (Math.max(x, y) === 7) hit(out.closeSets, wins[j]); // 7-5 o 7-6
      if (!wins[j] && j + 1 < sets.length) hit(out.afterLostSet, wins[j + 1]);
    });
  }
  return out;
}

// Filas para pintar: etiqueta, k de n y una nota de qué mide.
export const MOMENTS = [
  ['tiebreaks', 'Desempates ganados', 'sets que llegaron a 6-6'],
  ['closeSets', 'Sets apretados ganados', 'los que terminaron 7-5 o 7-6'],
  ['decider', 'Set decisivo', 'partidos que llegaron al último set'],
  ['wonFirst', 'Gana tras ganar el primer set', 'partidos en que se llevó el primero'],
  ['lostFirst', 'Remonta tras perder el primer set', 'partidos en que cedió el primero'],
  ['afterLostSet', 'Gana el set siguiente a uno perdido', 'sets jugados justo después de ceder uno'],
  ['straight', 'Gana sin ceder set', 'todos sus partidos'],
];

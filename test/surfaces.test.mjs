// Tabla de superficies (lib/surfaces.mjs): los nombres de patrocinador y las sedes que las regex leían mal, y la
// cobertura de todos los torneos de data/*.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableSurface, known, normName, DUDOSOS } from '../lib/surfaces.mjs';
import { SURFACE, surfaceByRegex } from '../lib/tennis.mjs';
import { surfaceOf, surfaceByRegexOf, circuitSnapshot } from '../lib/challenger.mjs';

test('normName quita acentos, mayúsculas y signos', () => {
  assert.equal(normName('Libéma Open'), 'libema open');
  assert.equal(normName("L'Open 35 de Saint-Malo"), 'l open 35 de saint malo');
});

test('ATP: los nombres de patrocinador ya no salen dura', () => {
  for (const n of ['BCI Seguros Chile Open', 'BMW Open by Bitpanda', "Fayez Sarofim & Co. U.S. Men's Clay Court Championship", 'Generali Open',
    'Grand Prix Hassan II', 'IEB+ Argentina Open', 'Nordea Open', 'Tiriac Open presented by UniCredit Bank']) assert.equal(SURFACE(n), 'clay', n);
  for (const n of ['Boss Open', 'HSBC Championships', 'Libéma Open', 'Terra Wortmann Open']) assert.equal(SURFACE(n), 'grass', n);
  for (const n of ['Rolex Paris Masters', 'US Open', 'Grand Prix Auvergne-Rhône-Alpes']) assert.equal(SURFACE(n), 'hard', n);
});

test('WTA: acentos, guiones y sedes compartidas con la ATP', () => {
  for (const n of ['Megasaray Hotels Open 1', 'Megasaray Hotels Open 3', 'Nordea Open', "L'Open 35 de Saint Malo", 'Grand Est Open 88', 'LP Open by IND'])
    assert.equal(SURFACE(n, 'wta'), 'clay', n);
  assert.equal(SURFACE('Libéma Open', 'wta'), 'grass');
  assert.equal(SURFACE("Vanda Pharmaceuticals Mallorca Women's Championships", 'wta', '2025-10-08T10:00Z'), 'clay'); // el de la ATP de junio es hierba
  assert.equal(SURFACE('Vanda Pharmaceuticals Mallorca Championships', 'atp', '2025-06-24T10:00Z'), 'grass');
  assert.equal(SURFACE('Porsche Tennis Grand Prix', 'wta'), 'clay');
  assert.equal(SURFACE('Boss Open', 'atp'), 'grass'); // Stuttgart: hierba en la ATP, arcilla en la WTA
});

test('la superficie cambia con el mes en las sedes que juegan dos veces', () => {
  assert.equal(SURFACE('Upper Austria Ladies Linz', 'wta', '2025-01-30T10:00Z'), 'hard');
  assert.equal(SURFACE('Upper Austria Ladies Linz', 'wta', '2026-04-08T10:00Z'), 'clay');
  assert.equal(surfaceOf('Nottingham, England', 'men', '2026-01-08T10:00Z'), 'hard');
  assert.equal(surfaceOf('Nottingham 2, England', 'men', '2026-06-10T10:00Z'), 'grass');
  assert.equal(surfaceOf('Oeiras 2, Portugal', 'men', '2026-02-01T10:00Z'), 'hard');
  assert.equal(surfaceOf('Oeiras 3, Portugal', 'men', '2026-04-10T10:00Z'), 'clay');
  assert.equal(surfaceOf('Bratislava, Slovakia', 'men', '2026-06-10T10:00Z'), 'clay');
  assert.equal(surfaceOf('Bratislava 2, Slovakia', 'men', '2026-11-05T10:00Z'), 'hard');
  assert.equal(surfaceOf('Mallorca', 'women', '2026-10-07T10:00Z'), 'clay');
});

test('Challenger: sedes que las regex leían mal', () => {
  for (const n of ['Bonn, Germany', 'Braga, Portugal', 'Parma, Italy', 'Plovdiv 3, Bulgaria', 'Kigali 2, Rwanda', 'Tulln, Austria', 'Tucuman, Argentina', 'Villa Maria, Argentina',
    'Swedish Open', 'Argentina Open: Qualification', 'Grand Prix Hassan II (Marrakesh)']) assert.equal(surfaceOf(n), 'clay', n);
  for (const n of ['Ilkley, England', 'Birmingham, Great Britain', 'Libema Open']) assert.equal(surfaceOf(n), 'grass', n);
  assert.equal(surfaceOf('South Africa, Centurion'), 'hard'); // «CentuRIOn» casaba /rio/
  assert.equal(surfaceOf('Monastir 2, Tunisia'), 'hard'); // «TUNISia» casaba /tunis/
  assert.equal(surfaceOf('Tunis, Tunisia'), 'clay');
  assert.equal(surfaceOf('Newport Beach, USA', 'men', '2026-01-20T10:00Z'), 'hard');
  assert.equal(surfaceOf('Newport Beach, USA', 'men', '2026-07-10T10:00Z'), 'grass'); // en julio es el Hall of Fame Open
  assert.equal(surfaceOf('Stuttgart Open', 'men'), 'grass');
  assert.equal(surfaceOf('Stuttgart Open: Qualification', 'women'), 'clay');
});

test('lo que la tabla no conoce y lo dudoso salen por las regex, como antes', () => {
  assert.equal(tableSurface('Torneo Inventado de Marte'), null);
  assert.equal(SURFACE('Torneo Inventado de Marte'), 'hard');
  assert.equal(SURFACE('Open de Roma inventado en Rome'), 'clay');
  assert.equal(tableSurface('Davis Cup: World Group', 'atp', null, { sedes: true }), null); // cada serie va en la sede del local
  assert.equal(surfaceOf('Davis Cup'), surfaceByRegexOf('Davis Cup'));
  for (const n of DUDOSOS.wta) assert.equal(SURFACE(n, 'wta'), surfaceByRegex(n, 'wta'), n);
});

test('las sedes confirmadas en diciembre de 2026 tienen su superficie; las que cambian de club, por fecha', () => {
  const men = (n, d) => tableSurface(n, 'atp', d, { sedes: true }), women = (n, d) => tableSurface(n, 'wta', d, { sedes: true });
  for (const n of ['Menorca, Spain', 'Sion, Switzerland', 'Biella, Italy', 'Blumenau, Brazil', 'Costa do Sauipe, Brazil', 'La Paz 2, Bolivia', 'Sao Paulo, Brazil', 'Targu Mures']) assert.equal(men(n), 'clay', n);
  for (const n of ['Cesenatico, Italy', 'Guanzate, Italy', 'Trnava 2, Slovakia', 'Kingston 2, Jamacia', 'Italy, Taranto', 'Santo Domingo, Dominican Republic']) assert.equal(men(n), 'hard', n);
  assert.equal(men('Dublin, Ireland'), 'grass');
  assert.equal(men('Istanbul, Turkiye', '2026-05-20T10:00Z'), 'clay'); assert.equal(men('Istanbul 2, Turkiye', '2026-08-04T10:00Z'), 'hard');
  assert.equal(men('Porto, Portugal', '2026-09-02T10:00Z'), 'clay'); assert.equal(men('Porto 2, Portugal', '2026-09-29T10:00Z'), 'hard');
  assert.equal(men('Chisinau, Moldova', '2026-05-26T10:00Z'), 'clay'); assert.equal(men('Chisinau 2, Moldova', '2026-12-01T10:00Z'), 'hard');
  assert.equal(women('Istanbul 2', '2026-07-14T10:00Z'), 'hard'); assert.equal(women('Istanbul', '2026-05-05T10:00Z'), 'clay'); assert.equal(women('Barranquilla, Colombia'), 'hard'); assert.equal(women('Sopo, Colombia'), 'clay');
  for (const n of ['Huzhou Open', 'Delta Motors Tolentino Open', 'Queretaro Open', 'Memorial Eugenio Fontana']) assert.equal(SURFACE(n, 'wta'), 'clay', n);
  for (const n of ['Adana Open', 'Enka Open', 'Kia Open', 'Athens Open']) assert.equal(SURFACE(n, 'wta'), 'hard', n);
  assert.deepEqual([DUDOSOS.men, DUDOSOS.wta, DUDOSOS.women], [['Davis Cup'], ['Billie Jean King Cup'], []]);
});

test('todos los torneos de data/*.json están clasificados (tabla o dudosos)', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
  for (const tour of ['atp', 'wta']) {
    const j = read(`${tour}-history.json`);
    const names = new Set([...j.matches, ...(j.doubles ?? [])].map((m) => m.tournament).filter(Boolean));
    assert.ok(names.size > 50);
    for (const n of names) assert.ok(known(n, tour), `${tour}: ${n}`);
  }
  for (const [f, tour] of [['challenger-elo.json', 'atp'], ['wta125-elo.json', 'wta']]) {
    const j = read(f);
    const names = new Set([...j.rows, ...(j.extra ?? []), ...(j.doubles ?? [])].map((r) => r[8]).filter(Boolean));
    assert.ok(names.size > 50);
    for (const n of names) assert.ok(known(n, tour, { sedes: true }), `${f}: ${n}`);
  }
});

test('el snapshot recalcula la superficie al leer', () => {
  const ms = circuitSnapshot('men').rows;
  const kigali = ms.find((m) => /^Kigali/.test(m.tournament ?? ''));
  if (kigali) assert.equal(kigali.surface, 'clay');
});

// Páginas para buscadores (lib/seo.mjs) y su imagen (lib/ogimage.mjs), con datos armados a mano: sin red ni base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { createSeo, slugify, monthsOf, evenest, formOf } from '../lib/seo.mjs';
import { gameImage, fit, widthOf, W, H } from '../lib/ogimage.mjs';
import { httpError } from '../lib/espn.mjs';
import { createDb } from '../lib/db.mjs';

const NOW = Date.parse('2027-01-20T15:00:00Z'), ORIGIN = 'https://ejemplo.co';
const team = (id, name, score = null) => ({ id, name, score });
const NAC = ['1', 'Atlético Nacional'], MIL = ['2', 'Millonarios'];
const game = (id, start, h = NAC, a = MIL, score = null, extra = {}) => ({ id, start, home: team(...h, score?.[0]), away: team(...a, score?.[1]), neutral: false,
  status: { state: score ? 'post' : 'pre', name: score ? 'STATUS_FULL_TIME' : 'STATUS_SCHEDULED' }, ...extra });
const sel = (name, p, line) => ({ name, p, fair: Math.round(100 / p) / 100, ...(line != null && { line }) });
const MARKETS = [
  { key: '1x2', selections: [sel('Local', 0.5), sel('Empate', 0.3), sel('Visitante', 0.2)] },
  { key: 'ou', selections: [sel('Más', 0.8, 1.5), sel('Menos', 0.2, 1.5)] },
  { key: 'ou', selections: [sel('Más', 0.45, 2.5), sel('Menos', 0.55, 2.5)] },
];
const NEXT = game('100', '2027-01-24T01:00:00.000Z');
const PAST = game('90', '2027-01-17T01:00:00.000Z', MIL, NAC, [2, 1]);
const seoOf = (games, over = {}) => createSeo({
  getGames: async (lg, ym) => (lg === 'colombia' ? games.filter((g) => g.start.slice(0, 7).replace('-', '') === ym) : []),
  getEvent: async (_, id) => { const g = games.find((x) => x.id === id); if (!g) throw httpError(404, 'ESPN respondió 404'); return g; },
  getMarkets: async () => ({ data: { markets: MARKETS } }), getMicro: async () => { throw new Error('caído'); },
  getInjuries: async () => [], getRecord: async () => null, getPick: async () => null, ...over,
}, { origin: ORIGIN, now: () => NOW });
const URL_NEXT = '/pronosticos/liga-betplay/atletico-nacional-vs-millonarios-100';
const URL_PAST = '/pronosticos/liga-betplay/millonarios-vs-atletico-nacional-90';

test('slugify y monthsOf: tildes, signos y cambio de año', () => {
  assert.equal(slugify('Águilas Doradas / Ñandú F.C.'), 'aguilas-doradas-nandu-f-c');
  assert.deepEqual(monthsOf(Date.parse('2026-11-30T12:00Z'), Date.parse('2027-01-02T12:00Z')), ['202611', '202612', '202701']);
  assert.deepEqual(monthsOf(NOW, NOW), ['202701']);
  assert.deepEqual(monthsOf(Date.parse('2027-02-01T02:00Z'), Date.parse('2027-02-01T02:00Z')), ['202701']); // aún es 31 de enero en Colombia
});

test('evenest elige la línea más pareja y formOf solo cuenta lo anterior al partido', () => {
  assert.equal(evenest(MARKETS, 'ou').selections[0].line, 2.5);
  assert.equal(evenest(MARKETS, 'spread'), null);
  const late = game('101', '2027-01-26T01:00:00.000Z', NAC, MIL, [5, 0]);
  const off = game('80', '2027-01-10T01:00:00.000Z', NAC, MIL, [0, 0], { status: { state: 'post', name: 'STATUS_POSTPONED' } });
  assert.deepEqual(formOf([PAST, late, off, NEXT], '1', NEXT.start).map((x) => [x.r, x.score, x.rival, x.home]), [['P', '1-2', 'Millonarios', false]]);
});

test('página de un partido por jugar: indexable, con probabilidades, canonical, imagen y datos estructurados', async () => {
  const r = await seoOf([NEXT, PAST]).handle(URL_NEXT);
  assert.equal(r.status, 200);
  assert.match(r.body, /<title>Atlético Nacional vs Millonarios: pronóstico y probabilidades \(23 ene\) \| Oddsy<\/title>/);
  assert.match(r.body, /content="index, follow/);
  assert.match(r.body, new RegExp(`rel="canonical" href="${ORIGIN}${URL_NEXT}"`));
  assert.match(r.body, new RegExp(`og:image" content="${ORIGIN}${URL_NEXT}\\.png"`));
  assert.match(r.body, /sábado 23 de enero de 2027 a las 8:00 p\. m\., hora de Colombia/);
  assert.match(r.body, /Atlético Nacional un 50 % de probabilidad de ganar y un 30 % al empate/);
  assert.match(r.body, /Más de 2,5 goles/);
  assert.doesNotMatch(r.body, /1,5 goles/);
  assert.match(r.body, /Perdió 1-2 de visita contra Millonarios/);
  assert.match(r.body, new RegExp(`href="${URL_PAST}"`)); // enfrentamiento enlazado
  const data = [...r.body.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(data.map((d) => d['@type']), ['BreadcrumbList', 'SportsEvent']);
  assert.match(r.body, /\+18/);
});

test('partido terminado: el pick publicado sale del registro, aunque haya fallado, y lo recalculado se dice', async () => {
  const pick = { market: '1x2', label: 'Resultado (1X2)', name: 'Visitante', line: null, p: 0.61, status: 'perdida' };
  const r = await seoOf([PAST], { getPick: async () => pick }).handle(URL_PAST);
  assert.match(r.body, /<h1>Millonarios 2-1 Atlético Nacional/);
  assert.match(r.body, /Gana Atlético Nacional, con 61 % de probabilidad\. <strong>Falló<\/strong>/);
  assert.match(r.body, /Recalculadas después del partido/);
  const none = await seoOf([PAST]).handle(URL_PAST);
  assert.doesNotMatch(none.body, /Lo que Oddsy publicó/);
});

test('noindex: sin probabilidades o aplazado', async () => {
  const empty = await seoOf([NEXT], { getMarkets: async () => ({ data: null }) }).handle(URL_NEXT);
  assert.match(empty.body, /content="noindex/);
  const late = { ...NEXT, status: { state: 'post', name: 'STATUS_POSTPONED' } };
  const r = await seoOf([late]).handle(URL_NEXT);
  assert.match(r.body, /content="noindex/);
  assert.match(r.body, /no se jugó en la fecha prevista/);
});

test('direcciones: 301 a la buena, 404 lo que no existe y 503 sin caché si falla la fuente', async () => {
  const seo = seoOf([NEXT]);
  for (const p of ['/pronosticos/liga-betplay/otra-cosa-100', '/pronosticos/liga-betplay/100']) {
    const r = await seo.handle(p);
    assert.deepEqual([r.status, r.location], [301, URL_NEXT]);
  }
  for (const p of ['/pronosticos/liga-betplay/x-999', '/pronosticos/epl', '/pronosticos/liga-betplay/abc', `${URL_NEXT}/mas`, '/otra', '/pronosticos/nba/%3Cscript%3E']) {
    const r = await seo.handle(p);
    assert.equal(r.status, 404, p);
    assert.match(r.body, /noindex/);
  }
  const down = async () => { throw httpError(502, 'ESPN respondió 400'); }; // el calendario caído no es un «no existe»
  for (const [over, p] of [[{ getMarkets: down }, URL_NEXT], [{ getGames: down }, '/sitemap.xml'], [{ getGames: down }, '/pronosticos']]) {
    const r = await seoOf([NEXT], over).handle(p);
    assert.deepEqual([r.status, r.edge], [503, 0], p);
  }
});

test('sitemap, robots, liga y portada: partidos con equipos definidos y sin aplazados', async () => {
  const tbd = game('102', '2027-01-25T01:00:00.000Z', ['3', 'TBD'], MIL), off = { ...game('103', '2027-01-25T01:00:00.000Z'), status: { state: 'post', name: 'STATUS_POSTPONED' } };
  const seo = seoOf([NEXT, PAST, tbd, off]);
  const map = await seo.handle('/sitemap.xml');
  assert.deepEqual([...map.body.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].replace(ORIGIN, '')), ['/', '/pronosticos', '/pronosticos/liga-betplay', URL_PAST, URL_NEXT, '/pronosticos/nba']);
  assert.match((await seo.handle('/robots.txt')).body, /Sitemap: https:\/\/ejemplo\.co\/sitemap\.xml/);
  const league = await seo.handle('/pronosticos/liga-betplay');
  assert.match(league.body, new RegExp(`${URL_NEXT}"[^]*Últimos resultados[^]*${URL_PAST}"`));
  assert.match((await seo.handle('/pronosticos/nba')).body, /No hay partidos en los próximos 14 días/);
  assert.match((await seo.handle('/pronosticos')).body, new RegExp(URL_NEXT));
});

test('el registro se muestra con lo prometido al lado, y no con una muestra chica', async () => {
  const of = (won, lost) => ({ windows: [{ days: 30, won, lost, promised: 0.64, hit: won / (won + lost) }] });
  const r = await seoOf([NEXT], { getRecord: async () => of(91, 72) }).handle(URL_NEXT);
  assert.match(r.body, /acertó 91 de 163 \(56 %\)\. El modelo les daba en promedio 64 %/);
  assert.doesNotMatch((await seoOf([NEXT], { getRecord: async () => of(5, 1) }).handle(URL_NEXT)).body, /Cómo le ha ido/);
});

test('un nombre con HTML no se cuela en la página ni en el JSON-LD', async () => {
  const evil = game('104', NEXT.start, ['9', '"><script>alert(1)'], MIL);
  const seo = seoOf([evil]);
  const { location } = await seo.handle('/pronosticos/liga-betplay/104');
  const r = await seo.handle(location);
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.body, /<script>/);
  assert.equal(r.body.match(/<\/script>/g).length, 2);
});

test('imagen: PNG válido de 1200×630, nombres largos recortados', async () => {
  const r = await seoOf([NEXT]).handle(`${URL_NEXT}.png`);
  assert.equal(r.type, 'image/png');
  assert.equal(r.body.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([r.body.readUInt32BE(16), r.body.readUInt32BE(20)], [W, H]);
  const len = r.body.readUInt32BE(33);
  assert.equal(inflateSync(r.body.subarray(41, 41 + len)).length, (W * 3 + 1) * H);
  const long = fit('Un nombre de equipo larguísimo que no cabe de ninguna manera en la imagen', 600);
  assert.match(long.text, /…$/);
  assert.ok(widthOf(long.px, long.text) <= 600);
  assert.ok(gameImage({ league: 'X', home: 'Bešiktaş 东', away: '', when: '' }).length > 0); // caracteres sin dibujo
});

test('db.featuredPick pide solo el pick que se mostró', async () => {
  let asked;
  const db = createDb({ url: 'https://x', key: 'k', fetch: async (u) => { asked = u; return new Response('[{"market":"ml","p":0.6}]'); } });
  assert.deepEqual(await db.featuredPick('nba', '7'), { market: 'ml', p: 0.6 });
  assert.match(asked, /pick_log\?league=eq\.nba&game_id=eq\.7&source=eq\.live&featured=is\.true/);
});

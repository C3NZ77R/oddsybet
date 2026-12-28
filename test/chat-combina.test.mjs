// Combinadas del mismo partido en el asistente: herramienta same_game (lib/chat-combina.mjs) y la revisión de números. Sin red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTools, CLEAN, TOOLS } from '../lib/chat-tools.mjs';
import { createSource } from '../lib/chat-data.mjs';
import { jugadaDe } from '../lib/chat-combina.mjs';
import { chat, SYSTEM } from '../lib/chat.mjs';
import { celdasDe, conjunta, ladoDe } from '../lib/conjunta.mjs';

const NOW = Date.parse('2026-12-28T12:00:00-05:00');
const equipo = (id, name, abbr) => ({ id, name, abbr });
const G = { id: '900', league: 'epl', start: '2026-12-29T00:30:00Z', status: { state: 'pre' }, home: equipo('1', 'Manchester City', 'MNC'), away: equipo('2', 'Manchester United', 'MAN') };
const o = (nombre, p, texto, linea = null) => ({ nombre, texto, p, linea });
const dos = (key, label, linea, p, a, b) => ({ key, label, nombre: label, linea, opciones: [o('Más', p, a, linea), o('Menos', 1 - p, b, linea)] });
// Números publicados de un partido de la Premier (1X2 34/28/38 y Más 2.5 a 53 %).
const MERCADOS = [
  { key: '1x2', label: 'Resultado (1X2)', linea: null, opciones: [o('Local', 0.3423, 'Gana Manchester City'), o('Empate', 0.2819, 'Empate'), o('Visitante', 0.3758, 'Gana Manchester United')] },
  { key: 'dc', label: 'Doble oportunidad', linea: null, opciones: [o('Local o empate', 0.6242, 'Manchester City no pierde'), o('Local o visitante', 0.7181, 'No empatan'), o('Empate o visitante', 0.6577, 'Manchester United no pierde')] },
  dos('ou', 'Total de goles 1.5', 1.5, 0.7836, 'Más de 1,5 goles', 'Menos de 1,5 goles'), dos('ou', 'Total de goles 2.5', 2.5, 0.5345, 'Más de 2,5 goles', 'Menos de 2,5 goles'),
  { key: 'btts', label: 'Ambos marcan', linea: null, opciones: [o('Sí', 0.5822, 'Marcan los dos equipos'), o('No', 0.4178, 'Alguno se queda sin marcar')] },
  { key: 'ah', label: 'Hándicap asiático local -0.5', linea: -0.5, opciones: [o('Local', 0.3423, 'Manchester City −0,5 goles', -0.5), o('Visitante', 0.6577, 'Manchester United +0,5 goles', 0.5)] },
  { key: 'cs', label: 'Marcador exacto', linea: null, opciones: [o('1-1', 0.1304, 'Marcador 1-1'), o('2-1', 0.0813, 'Marcador 2-1')] },
  dos('cards', 'Tarjetas 4.5', 4.5, 0.5, 'Más de 4,5 tarjetas', 'Menos de 4,5 tarjetas'),
];
const pedidas = [];
const src = {
  games: async (l) => (l === 'epl' ? [G] : []),
  partido: async () => ({ clave: 'epl-900', jugada: null, estrella: true, mercados: MERCADOS }), // la jugada estrella llega oculta
  combina: async (liga, id, texto) => { // la misma cuenta de lib/app2/cartelera.mjs
    pedidas.push([liga, id, texto]);
    const js = texto.split(',').map((t) => { const [key, k, l] = t.split(':'), linea = l === '' ? null : +l, x = MERCADOS.find((m) => m.key === key && m.opciones[k]?.linea === linea).opciones[k]; return { key, lado: ladoDe(key, x.nombre, +k), linea, ...x }; });
    const r = conjunta('soccer', celdasDe('soccer', 'epl', MERCADOS), js), jugadas = js.map(({ texto: t, p }) => ({ texto: t, p }));
    if (!r) return { p: null, jugadas, nota: 'x' };
    if (r.p < 1e-4) return { p: null, jugadas, imposible: true, nota: 'x' };
    return { p: r.p, vale: 1 / r.p, desde: 1.05 / r.p, porSeparado: r.producto, jugadas, nota: 'Van juntas: si se da una, la otra es más fácil. Por eso vale menos que multiplicar las cuotas.' };
  },
};
const tools = createTools({ src, now: () => NOW }), junta = (...legs) => tools.same_game(CLEAN.same_game({ league: 'epl', team: 'City', legs }));

test('jugadaDe: entiende el nombre, el lado y la línea; si no la tenemos o no está claro, lo dice y no escoge otra', () => {
  const id = (market, pick, line) => jugadaDe({ market, pick, line: line ?? NaN }, MERCADOS, G).id ?? null;
  assert.deepEqual([id('1x2', 'Gana el City'), id('1x2', 'United'), id('1x2', 'empate'), id('1x2', 'X'), id('1x2', 'visitante')], ['1x2:0:', '1x2:2:', '1x2:1:', '1x2:1:', '1x2:2:']);
  assert.deepEqual([id('dc', '1X'), id('dc', 'City o empate'), id('dc', 'No empatan'), id('dc', 'X2'), id('dc', 'United no pierde')], ['dc:0:', 'dc:0:', 'dc:1:', 'dc:2:', 'dc:2:']);
  assert.deepEqual([id('ou', 'Más de 2.5'), id('ou', 'menos', 1.5), id('ou', 'Menos de 2,5 goles'), id('btts', 'sí'), id('btts', 'No'), id('cs', '2-1')], ['ou:0:2.5', 'ou:1:1.5', 'ou:1:2.5', 'btts:0:', 'btts:1:', 'cs:1:']);
  assert.deepEqual([id('ah', 'United +0.5'), id('ah', 'City', -0.5)], ['ah:1:0.5', 'ah:0:-0.5']);
  assert.deepEqual([id('1x2', 'Manchester'), id('1x2', 'City o United'), id('ou', 'Más de 3.5'), id('ou', 'Más'), id('ah', 'City +0.5'), id('spread', 'City')], [null, null, null, null, null, null]);
  assert.match(jugadaDe({ market: 'ou', pick: 'Más', line: 3.5 }, MERCADOS, G).error, /no tiene esa línea\. Hay: Más de 1,5 goles; Más de 2,5 goles/);
  const nba = { home: equipo('5', 'Cleveland Cavaliers', 'CLE'), away: equipo('20', 'Philadelphia 76ers', 'PHI') }, sp = [{ key: 'spread', label: 'Hándicap local -5.5', opciones: [o('Local', 0.5, 'x', -5.5), o('Visitante', 0.5, 'y', 5.5)] }];
  const mas = [{ key: 'pts_home', label: 'Puntos del local 112.5', opciones: [o('Más', 0.5, 'x', 112.5), o('Menos', 0.5, 'y', 112.5)] }, { key: 'h1_ml', label: 'Ganador de la primera mitad', opciones: [o('Local', 0.6, 'x'), o('Visitante', 0.4, 'y')] }];
  assert.deepEqual([jugadaDe({ market: 'pts_home', pick: 'Más de 112.5', line: NaN }, mas, nba).id, jugadaDe({ market: 'h1_ml', pick: '76ers', line: NaN }, mas, nba).id], ['pts_home:0:112.5', 'h1_ml:1:']);
  assert.deepEqual([jugadaDe({ market: 'spread', pick: '76ers +5.5', line: NaN }, sp, nba).id, jugadaDe({ market: 'spread', pick: 'Cavs', line: -5.5 }, sp, nba).id], ['spread:1:5.5', 'spread:0:-5.5']);
});

test('same_game: la probabilidad de las dos juntas es la contada, no el producto', async () => {
  const r = await junta({ market: '1x2', pick: 'City' }, { market: 'ou', pick: 'Más', line: 2.5 });
  assert.deepEqual(pedidas.at(-1), ['epl', '900', '1x2:0:,ou:0:2.5']);
  assert.deepEqual([r.p, r.multiplied], ['22 %', '18 %']); assert.match(r.note, /Van juntas/); assert.deepEqual(r.legs, ['Gana Manchester City: 34 %', 'Más de 2,5 goles: 53 %']);
  assert.ok(+r.minOdds > +r.fair && +r.fair > 4); assert.doesNotMatch(JSON.stringify(r), /estrella|jugada/i); // ni la nombra ni la insinúa
});

test('same_game: sin número cuando no se sabe, no se puede o ya empezó', async () => {
  const tarjetas = await junta({ market: '1x2', pick: 'City' }, { market: 'cards', pick: 'Más', line: 4.5 }), jugador = await junta({ market: '1x2', pick: 'City' }, { market: 'player', pick: 'Haaland marca' });
  for (const r of [tarjetas, jugador]) { assert.equal(r.p, null); assert.match(r.note, /No sabemos cuánto se afectan/); assert.equal(r.multiplied, undefined); }
  assert.match((await junta({ market: '1x2', pick: 'City' }, { market: '1x2', pick: 'United' })).note, /no se pueden dar a la vez/);
  assert.match((await junta({ market: '1x2', pick: 'City' }, { market: '1x2', pick: 'Manchester City' })).error, /misma jugada/);
  await assert.rejects(junta({ market: '1x2', pick: 'City' }), /al menos dos/);
  const jugando = createTools({ src: { ...src, games: async (l) => (l === 'epl' ? [{ ...G, status: { state: 'in' } }] : []) }, now: () => NOW });
  assert.match((await jugando.same_game(CLEAN.same_game({ team: 'City', legs: [{ market: '1x2', pick: 'City' }, { market: 'btts', pick: 'sí' }] }))).error, /ya empezó/);
  let veces = 0; const lento = createTools({ src: { ...src, partido: async () => (veces++ ? { mercados: MERCADOS } : { mercados: [], parcial: true }) }, now: () => NOW });
  assert.equal((await lento.same_game(CLEAN.same_game({ team: 'City', legs: [{ market: '1x2', pick: 'City' }, { market: 'ou', pick: 'Más', line: 2.5 }] }))).p, '22 %');
});

// Un partido de la NBA con el jugador publicado como lo da /api/app/lineas (lado: el mejor de los dos).
const NBA = { id: '700', league: 'nba', start: '2026-12-29T00:30:00Z', status: { state: 'pre' }, home: equipo('13', 'Los Angeles Lakers', 'LAL'), away: equipo('2', 'Boston Celtics', 'BOS') };
const MNBA = [{ key: 'ml', label: 'Ganador', linea: null, opciones: [o('Local', 0.6, 'Ganan los Lakers'), o('Visitante', 0.4, 'Ganan los Celtics')] }, dos('ou', 'Total de puntos 228.5', 228.5, 0.5, 'Más de 228,5 puntos', 'Menos de 228,5 puntos')];
const linea = (x) => ({ liga: 'nba', jid: '77', jugador: 'Luka Dončić', equipo: 'Lakers', local: 'Los Angeles Lakers', stat: 'pts', statNombre: 'puntos', linea: 30.5, lado: 'mas', p: 0.55, ...x });
const LINEAS = [linea({}), linea({ stat: 'reb', statNombre: 'rebotes', linea: 8.5, lado: 'menos', p: 0.6 }), linea({ stat: '3pm', statNombre: 'triples', linea: 3.5 }), linea({ jid: '88', jugador: 'Jaylen Brown', equipo: 'Celtics', linea: 24.5 }), linea({ jid: '89', jugador: 'Moses Brown', equipo: 'Lakers', linea: 6.5 })];
test('same_game: un jugador de la NBA con el partido se cuenta con lo medido; lo que no se midió, sin número', async () => {
  const pedidas2 = [], t = createTools({ src: { ...src, games: async (l) => (l === 'nba' ? [NBA] : []), partido: async () => ({ mercados: MNBA }), lineas: async (...a) => { pedidas2.push(a); return { lineas: LINEAS }; } }, now: () => NOW });
  const ju = (...legs) => t.same_game(CLEAN.same_game({ league: 'nba', team: 'Lakers', legs })), luka = (x) => ({ market: 'player', player: 'Luka Doncic', pick: 'más', stat: 'pts', line: 30.5, ...x }), n = (r) => parseInt(r.p, 10);
  const gana = await ju(luka({}), { market: 'ml', pick: 'Lakers' }), pierde = await ju(luka({}), { market: 'ml', pick: 'Celtics' });
  assert.deepEqual(pedidas2[0], ['nba', 'nba-700']); assert.deepEqual(gana.legs, ['Luka Dončić: más de 30,5 puntos: 55 %', 'Ganan los Lakers: 60 %']);
  assert.equal(gana.multiplied, '33 %'); assert.equal(n(gana), 35); assert.match(gana.note, /Van juntas/); assert.equal(n(pierde), 20); assert.match(pierde.note, /Se estorban/); // 55 % en total: lo que gana un lado lo pierde el otro
  const reb = await ju(luka({ stat: 'reb', line: 8.5, pick: 'menos' }), { market: 'ou', pick: 'Más', line: 228.5 }); assert.match(reb.legs[0], /menos de 8,5 rebotes: 60 %/); assert.ok(n(reb) >= 30 && n(reb) <= 32, reb.p);
  assert.match((await ju(luka({ line: 32.5 }), { market: 'ml', pick: 'Lakers' })).error, /no tiene esa línea.*30,5 puntos/); assert.match((await ju(luka({ player: 'Brown' }), { market: 'ml', pick: 'Lakers' })).error, /varios/); assert.match((await ju(luka({ player: 'Curry' }), { market: 'ml', pick: 'Lakers' })).error, /No tenemos líneas/);
  assert.equal((await ju(luka({}), luka({ stat: 'reb', line: 8.5 }))).p, null); // dos estadísticas del mismo jugador
  const dosJ = await ju(luka({}), luka({ player: 'Jaylen Brown', line: 24.5 })); assert.ok(Math.abs(n(dosJ) - 30) <= 1, dosJ.p);
});

test('same_game está declarada, y en producción pregunta a las rutas de la app', async () => {
  assert.ok(TOOLS[0].functionDeclarations.some((f) => f.name === 'same_game')); assert.match(SYSTEM, /MISMO partido: nunca multipliques/); assert.match(SYSTEM, /partidos distintos: su probabilidad es el producto/);
  const urls = [], s = createSource({ host: 'x.app', fetch: async (u) => { urls.push(String(u)); return { ok: true, json: async () => ({ data: {} }) }; } });
  await s.partido('epl', '900'); await s.combina('epl', '900', '1x2:0:,ou:0:2.5');
  assert.deepEqual(urls.map((u) => decodeURIComponent(u)), ['https://x.app/api/app/partido?liga=epl&id=900', 'https://x.app/api/app/combina?liga=epl&id=900&jugadas=1x2:0:,ou:0:2.5']);
});

const parte = (p) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ candidates: [{ content: { role: 'model', parts: [p] }, finishReason: 'STOP' }] }) });
const conversa = async (llamada, ...textos) => {
  const cola = [parte({ functionCall: llamada }), ...textos.map((text) => parte({ text }))], todas = { ...tools, game_markets: async () => ({ game: 'Manchester City vs Manchester United', markets: [{ market: 'Resultado', options: ['Manchester City: 34 %', 'Más de 2.5: 53 %'] }] }), find_picks: async () => ({ picks: [{ game: 'A vs B', p: 0.71 }, { game: 'C vs D', p: 0.58 }] }) };
  return (await chat({ messages: [{ role: 'user', text: 'Combíname City y más de 2.5' }], page: '' }, { key: 'x', tools: todas, now: NOW, digest: async () => null, fallbacks: [], hedgeMs: 60_000, fetch: async () => cola.shift() })).reply;
};
const PAR = { name: 'same_game', args: { team: 'City', legs: [{ market: '1x2', pick: 'City' }, { market: 'ou', pick: 'Más', line: 2.5 }] } };
test('chat: el número de same_game pasa la revisión; multiplicar dos jugadas de un mismo partido, no', async () => {
  const bien = 'City (34 %) y más de 2.5 goles (53 %): la combinada queda en 22 %. Van juntas.';
  assert.equal(await conversa(PAR, bien), bien);
  // Solo miró un partido y multiplicó por su cuenta: 34 × 53 = 18 %.
  assert.doesNotMatch(await conversa({ name: 'game_markets', args: { team: 'City' } }, 'City 34 % y más de 2.5 goles 53 %. La combinada queda en 18 %.', 'City 34 % y más de 2.5 goles 53 %. La combinada queda en 18 %.'), /queda en 18 %/);
  // Con tarjetas no hay número: tampoco vale el producto (34 × 50 = 17 %).
  const sin = { name: 'same_game', args: { team: 'City', legs: [{ market: '1x2', pick: 'City' }, { market: 'cards', pick: 'Más', line: 4.5 }] } };
  assert.doesNotMatch(await conversa(sin, 'City 34 % y tarjetas 50 %: la combinada da 17 %. No sabemos cuánto se afectan.', 'La combinada da 17 %. No sabemos cuánto se afectan.'), /17 %/);
  // Entre partidos distintos sí se multiplica.
  const varios = 'Una de 71 % y una de 58 %: la combinada queda en 41 %.';
  assert.equal(await conversa({ name: 'find_picks', args: {} }, varios), varios);
});

// Las pantallas de datos (jugadores, jugador, rachas, registro, casas, preguntar) y elegir.js: que no vuelva lo que ya se arregló.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SUPERFICIE } from '../public/v2/js/base.js';
import { agendaDe, sinNadie } from '../public/v2/js/pantallas/jugadores.js';
import { fallo } from '../public/v2/js/pantallas/jugador.js';
import casas, { dicho } from '../public/v2/js/pantallas/casas.js';
import registro from '../public/v2/js/pantallas/registro.js';
import rachas from '../public/v2/js/pantallas/rachas.js';
import { armaIndice, busca, ideas, traduce } from '../public/v2/js/pantallas/preguntar.js';
import { AYUDA } from '../public/v2/js/elegir.js';
// Estas pruebas leen el código como se escribió: armado para publicar queda comprimido (Vercel arma y después prueba; el CI prueba antes y después).
const ARMADO = !/^const VERSION = 'dev';$/m.test(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'));

const PANTALLAS = ['jugador', 'jugadores', 'registro', 'rachas', 'casas', 'preguntar'], V2 = new URL('../public/v2/', import.meta.url);
const js = Object.fromEntries(await Promise.all([...PANTALLAS.map((p) => [p, `js/pantallas/${p}.js`]), ['elegir', 'js/elegir.js']].map(async ([k, f]) => [k, await readFile(new URL(f, V2), 'utf8')])));
const css = Object.fromEntries(await Promise.all(PANTALLAS.map(async (p) => [p, await readFile(new URL(`css/${p}.css`, V2), 'utf8')])));
const enDias = (n) => ({ inicio: new Date(Date.now() + n * 864e5).toISOString(), texto: 'Arsenal contra Chelsea', ligaNombre: 'Premier League' });
const vale = { vale: 1.8, desde: 1.89 };

test('jugadores: cero jugadas no es «sin partidos»', () => {
  assert.equal(agendaDe({ n: 0, hoy: 3, vivos: 0, proximo: null }), 'hay'); assert.equal(agendaDe({ n: 0, hoy: 0, vivos: 1, proximo: null }), 'hay');
  assert.equal(agendaDe({ n: 0, hoy: 0, vivos: 0, proximo: enDias(1) }), 'hay'); assert.equal(agendaDe({ n: 0, hoy: 0, vivos: 0, proximo: enDias(7) }), 'vuelve'); assert.equal(agendaDe({ n: 0, hoy: 0, vivos: 0, proximo: null }), 'no');
  assert.equal(agendaDe({ n: 0, proximo: null }), null, 'un servidor sin «hoy» no permite decir que no hay'); assert.equal(agendaDe(undefined), null);
  const a = sinNadie('futbol', { n: 0, hoy: 3, vivos: 0, proximo: null }); assert.equal(a.titulo, 'Todavía no hay jugadores de fútbol'); assert.match(a.frase, /^Hoy hay 3 partidos, pero/); assert.match(sinNadie('futbol', { n: 0, hoy: 1 }).frase, /^Hoy hay un partido/);
  assert.match(sinNadie('futbol', { n: 0, hoy: 0, vivos: 0, proximo: enDias(9) }).titulo, /^El fútbol vuelve el \d/); assert.equal(sinNadie('tenis', { n: 0, hoy: 0, proximo: null }).titulo, 'Hoy no hay tenis');
  for (const x of [undefined, { n: 2, hoy: 0, proximo: null }, { vivos: 1 }]) assert.equal(sinNadie('basket', x).frase, '', 'sin fecha no se inventa ninguna');
});

test('el veredicto se dice igual en todas partes, también al que solo lo oye', () => {
  const f = (p) => String(fallo({ ...vale, casas: { betano: p } })).replace(/<[^>]+>/g, '');
  for (const [p, t] of [[2, 'Vale la pena'], [1.85, 'Paga lo justo'], [1.5, 'No vale la pena']]) { assert.ok(f(p).startsWith(t), f(p)); assert.ok(dicho(p, vale, 'Te paga').startsWith(`${t}. Te paga `)); assert.ok(dicho(p, vale, 'Te paga').length < 110); }
  for (const [k, s] of Object.entries(js)) assert.doesNotMatch(s, /Sí, vale la pena|Todavía no vale|Mejor pagado|[Cc]onviene desde/, k);
});

test('cada pantalla se llama igual en el título, en el buscador y en los enlaces', () => {
  const t = (m, p) => (typeof m.titulo === 'function' ? m.titulo(p) : m.titulo), ix = armaIndice(), uno = (q) => busca(q, ix)[0];
  assert.equal(t(registro, ''), 'Aciertos y fallos'); assert.equal(t(registro, 'tenis'), 'Aciertos y fallos'); assert.equal(t(rachas, ''), 'Rachas de equipos'); assert.equal(t(casas, ''), '¿Vale la pena?');
  for (const [href, titulo] of [['#registro', 'Aciertos y fallos'], ['#rachas', 'Rachas de equipos'], ['#ranking', 'Tabla de la gente'], ['#tenis', 'Duelo de tenistas'], ['#mias', 'Mis apuestas']]) assert.equal(ix.find((x) => x.href === href).titulo, titulo);
  assert.equal(uno('registro').href, '#registro', 'el nombre de antes sigue encontrándola'); assert.equal(uno('tenis').href, '#tenis'); assert.equal(uno('ranking').href, '#ranking'); assert.equal(traduce('#registro'), '#registro');
  assert.doesNotMatch(js.registro, />(Ver el r|R)egistro</);
  const g = (a, b, h = 24) => ({ clave: `epl-${a}`, deporte: 'futbol', ligaNombre: 'Liga', inicio: new Date(Date.now() + h * 36e5).toISOString(), estado: 'previa', local: { nombre: a }, visitante: { nombre: b } });
  assert.equal(ideas({ partidos: [g('A', 'B'), g('C', 'D')] })[0].l[1].q, '¿Marcan los dos en C contra D?');
  assert.doesNotMatch(JSON.stringify(ideas({ partidos: [g('Ya', 'Empezo', -0.1), g('A', 'B')] })), /Empezo/, 'no se sugiere preguntar quién gana lo que ya empezó');
});

test('las canchas del tenista salen de SUPERFICIE y lo técnico se explica al lado', () => {
  assert.match(js.jugador, /SUPERFICIE/); assert.doesNotMatch(js.jugador, /['"`>](Dura|Polvo|Pasto)['"`<]/); assert.ok(Object.values(SUPERFICIE).some((x) => /cemento/i.test(JSON.stringify(x))));
  for (const k of ['ah', 'spread', 'games_hcp', 'dnb', 'dc', 'aou']) assert.ok(AYUDA[k]?.length > 20, k); for (const k of ['jugador', 'rachas']) assert.match(js[k], /número que hay que pasar/);
});

if (!ARMADO) test('lector de pantalla: nada de bloques enteros en aria-live; el aviso corto va por anuncia()', () => {
  for (const [k, s] of Object.entries(js)) { assert.doesNotMatch(s, /aria-live/, k); assert.ok([...s.matchAll(/<(\w+)[^<>]*role="status"/g)].every(([x, n]) => n === 'p' && /solo-lector|fallo-h/.test(x)), k); } // quedan dos y son una frase: la raya del jugador y si la huella coincide
  for (const k of ['jugadores', 'registro', 'rachas', 'casas', 'preguntar', 'elegir']) assert.match(js[k], /\banuncia\(/, k);
});

test('un botón que se apaga no pierde el foco: aria-disabled, no disabled', () => {
  for (const [k, s] of Object.entries(js)) assert.doesNotMatch(s.replace(/aria-disabled/g, '').replace(/ \/\/ .*/g, ''), /\bdisabled\b/, k); // sin contar los comentarios
  for (const [k, s] of Object.entries(css)) assert.doesNotMatch(s, /:disabled/, k);
});

test('estilos: el foco se ve, el texto de ejemplo se lee y no hay pesos que la letra no tiene', () => {
  for (const [k, s] of Object.entries(css)) {
    for (const [, sel, d] of s.matchAll(/([^{}]*)\{([^{}]*outline:\s*(?:none|0)[^{}]*)\}/g)) assert.ok(k === 'preguntar' && /textarea/.test(sel), `${k}: ${sel}{${d}}`); // esa caja pinta el anillo alrededor de todo el campo
    for (const [, w] of s.matchAll(/font-weight:\s*(\d+)/g)) assert.ok(+w <= 800, `${k}: ${w}`);
    assert.doesNotMatch(s, /placeholder\{[^}]*var\(--line\)/, k);
  }
  assert.match(css.preguntar, /focus-within::before\{outline:3px/); for (const k of ['jugador', 'jugadores', 'rachas', 'casas', 'preguntar']) assert.match(css[k], /--foco:/, k);
});

if (!ARMADO) test('las fechas usan el formato guardado y ningún pedido espera para siempre', () => {
  for (const [k, s] of Object.entries(js)) { assert.doesNotMatch(s, /new Intl\./, k); assert.doesNotMatch(s, /toLocale(Date|Time)?String/, k); }
  assert.match(js.preguntar, /\/api\/search\?[^\n]*AbortSignal\.timeout\(LIMITE_MS\)/);
});

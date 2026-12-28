// Las páginas para buscadores (lib/web): HTML completo sin JavaScript, títulos propios, direcciones que no cambian y nada inventado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ES_WEB, mapa, rutaWeb, seCayo } from '../lib/web/index.mjs';
import { LIGAS, rutaPartido } from '../lib/web/ligas.mjs';
import { GUIAS } from '../lib/web/guias.mjs';
import { sitio } from '../lib/web/plantilla.mjs';
import { mercadosClave } from '../lib/web/partidos.mjs';
import { probable, rutaJugador } from '../lib/web/jugadores.mjs';
import { MERCADOS as PAGINAS_MERCADO, rutaMercado } from '../lib/web/mercados.mjs';
import { rutaVideo } from '../lib/web/videos.mjs';
import { VIDEOS } from '../lib/videos.mjs';
import { alMenos, combinadas, cuenta, lee as leeCuenta, leeCuota, leeMonto, opciones, queda } from '../public/calculadora.js';
import { LEAGUES } from '../public/leagues.js';
import { CON_DOMINIO, ponDominio, SKIP } from '../scripts/build.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), lee = (f) => readFileSync(path.join(RAIZ, f), 'utf8').replace(/\r\n/g, '\n');
const AHORA = Date.parse('2026-12-27T12:00:00Z'), D = sitio(), rx = (s, f) => new RegExp(s.replaceAll('$D', D.replaceAll('.', '\\.')), f); // en Vercel, el dominio de producción
const eq = (id, nombre, corto, abbr) => ({ id, nombre, corto, abbr, color: null, record: null, puntos: null });
const op = (texto, p, betano) => ({ texto, p, vale: 1 / p, desde: 1.05 / p, betano: betano ?? null });
const base = { liga: 'epl', ligaNombre: 'Premier League', deporte: 'futbol', estado: 'previa', detalle: null, jugada: null };
const A = { ...base, clave: 'epl-1', id: '1', inicio: '2026-12-27T14:00:00.000Z', local: eq('388', 'Coventry City', 'Coventry', 'COV'), visitante: eq('363', 'Atlético <Chelsea>', 'Chelsea', 'CHE'), gana: { local: 0.2, empate: 0.23, visitante: 0.57 } };
const B = { ...base, clave: 'epl-2', id: '2', inicio: '2026-12-29T14:00:00.000Z', local: eq('1', 'Everton', 'Everton', 'EVE'), visitante: eq('2', 'Leeds United', 'Leeds', 'LEE'), gana: { local: 0.4, empate: 0.32, visitante: 0.28 } };
const NBA = { ...base, clave: 'nba-3', id: '3', liga: 'nba', ligaNombre: 'NBA', deporte: 'basket', inicio: '2026-12-28T01:00:00.000Z', local: eq('10', 'Houston Rockets', 'Rockets', 'HOU'), visitante: eq('11', 'Utah Jazz', 'Jazz', 'UTAH'), gana: { local: 0.8, visitante: 0.2 } };
const MERCADOS = [{ key: '1x2', opciones: [op('Gana Coventry', 0.2), op('Empate', 0.23), op('Gana Chelsea', 0.57, 1.7)] }, { key: 'ou', opciones: [op('Más de 1,5 goles', 0.8), op('Menos de 1,5 goles', 0.2)] }, { key: 'ou', opciones: [op('Más de 2,5 goles', 0.56), op('Menos de 2,5 goles', 0.44)] }];
const FORMA = [{ resultado: 'G', marcador: '2-0', rival: 'EVE' }, { resultado: 'P', marcador: '0-1', rival: 'LEE' }];
const FICHA = { ...A, leida: '2026-12-27T11:00:00Z', mercados: MERCADOS, contexto: { bajas: [], forma: { local: FORMA, visitante: [] }, stats: { local: [{ label: 'xG por partido', valor: '1.11' }], visitante: [{ label: 'xG por partido', valor: '1.37' }] } } };
const TENIS = { ...base, clave: 'atp-9', id: '9', liga: 'atp', ligaNombre: 'ATP', deporte: 'tenis', torneo: 'Brisbane International', superficie: 'cemento', inicio: '2027-01-03T05:00:00.000Z', local: eq('a', 'Carlos Alcaraz', 'Alcaraz', 'ALC'), visitante: eq('b', 'Alexander Zverev', 'Zverev', 'ZVE'), gana: { local: 0.62, visitante: 0.38 }, tenis: { elo: { local: 2210, visitante: 2105 } }, mercados: [{ key: 'ml', opciones: [op('Gana Alcaraz', 0.62), op('Gana Zverev', 0.38)] }], contexto: { forma: { local: [{ resultado: 'G', marcador: '6-3 6-2', rival: 'Arthur Fery' }], visitante: [] } } };
const grupo = (clave, nombre, n) => ({ clave, nombre, n, dicho: 0.65, salio: 0.62, juicio: n < 30 ? 'pocas' : 'cumple' });
const RESUMEN = { desde: '2026-11-04T12:00:00Z', hasta: '2026-12-26T12:00:00Z', total: grupo('total', 'Total', 1714), deportes: [grupo('futbol', 'Fútbol', 236)], ligas: [grupo('epl', 'Premier League', 65), grupo('nba', 'NBA', 12)] };
const DATOS = { partidos: { partidos: [A, NBA, B], proximos: { tenis: { inicio: '2027-01-03T05:00:00.000Z', liga: 'wta', ligaNombre: 'WTA', texto: 'Brisbane International', sinHora: true } } }, resumen: RESUMEN };
DATOS.goles = { partidos: [{ ...A, jugada: undefined, marcan: 0.5822, mas25: 0.5344 }, { ...B, jugada: undefined, marcan: 0.44, mas25: null }], proximo: null };
const linea = (jid, jugador, stat, x = {}) => ({ id: `nba-${jid}-${stat}`, liga: 'nba', jugador, jid, equipo: 'Rockets', rival: 'Jazz', partido: 'nba-3', inicio: NBA.inicio, stat, statNombre: { pts: 'puntos', reb: 'rebotes', ast: 'asistencias', '3pm': 'triples' }[stat], linea: 24.5, lado: 'mas', p: 0.58, media: 25.31, casas: { betano: null }, ...x });
const LINEAS = [linea('77', 'Amén <Thompson>', 'pts'), linea('78', 'Alperen Sengun', 'pts', { lado: 'menos', p: 0.41, media: 21, aviso: 'Está en duda por lesión: confirma que juegue.' }), linea('79', 'Uno Que Anota Poco', 'pts', { media: 4 }), linea('77', 'Amén <Thompson>', 'reb', { linea: 8.5, media: 8.2 })];
DATOS.lineas = { lineas: LINEAS, partidos: [{ partido: 'nba-3', inicio: NBA.inicio }], quien: [{ liga: 'nba', jid: '77', jugador: 'Amén <Thompson>', equipo: 'Rockets', partido: 'nba-3' }, { liga: 'nba', jid: '80', jugador: 'De Otro Partido', equipo: 'Rockets', partido: 'nba-4' }] };
const JUEGO = (i, pts) => [new Date(AHORA - (i + 1) * 2 * 864e5).toISOString(), 'UTAH', 'Jazz', i % 2, 2027, '110-104', 'G', 34, pts, 8, 5, 2];
const JUGADOR = { liga: 'nba', id: '77', nombre: 'Amén <Thompson>', dorsal: '1', pos: 'Escolta', equipo: 'Rockets', equipoNombre: 'Houston Rockets', estado: null, proximo: { partido: 'nba-3', inicio: NBA.inicio, local: 'Houston Rockets', visitante: 'Utah Jazz', rival: 'Jazz', casa: true },
  columnas: ['fecha', 'abbr', 'rival', 'casa', 'temporada', 'marcador', 'resultado', 'min', 'pts', 'reb', 'ast', '3pm'], juegos: Array.from({ length: 12 }, (_, i) => JUEGO(i, i < 6 ? 30 : 20)), stats: ['pts', 'reb', 'ast', '3pm'].map((stat) => ({ stat, linea: 24.5 })), lineas: LINEAS.filter((l) => l.jid === '77') };
// Fuera de temporada: de la Liga BetPlay ya hay fecha, de la ATP solo el torneo, y de las demás, nada. La Libertadores no contesta.
const PROXIMOS = { colombia: { futbol: { inicio: '2027-01-17T01:00:00.000Z', liga: 'colombia', ligaNombre: 'Liga BetPlay', texto: 'Nacional vs. Millonarios' } }, atp: { tenis: { inicio: '2027-01-03T05:00:00.000Z', liga: 'atp', ligaNombre: 'ATP', texto: 'Brisbane International', sinHora: true } } };
const pedidos = [];
const pide = async (u) => {
  const n = u.pathname.split('/').pop(), q = u.searchParams; pedidos.push(n + u.search);
  if (n === 'partido') { const x = { 'epl-1': FICHA, 'atp-9': TENIS, 'nba-3': { ...NBA, mercados: [], contexto: null }, 'epl-7': { ...FICHA, clave: 'epl-7', estado: 'final', local: { ...A.local, puntos: 0 }, visitante: { ...A.visitante, puntos: 2 } } }[`${q.get('liga')}-${q.get('id')}`]; if (!x) throw Object.assign(new Error('No existe'), { status: 404 }); return { cuerpo: { data: x } }; }
  if (n === 'jugador') { const x = { 77: JUGADOR, 81: { ...JUGADOR, id: '81', nombre: 'Novato', juegos: JUGADOR.juegos.slice(0, 3), estado: 'fuera', proximo: null, lineas: [] }, 82: { ...JUGADOR, id: '82', juegos: [] } }[q.get('id')]; if (!x) throw Object.assign(new Error('No existe'), { status: 404 }); return { cuerpo: { data: x } }; }
  if (n === 'lineas') return { cuerpo: { data: { ...DATOS.lineas, lineas: LINEAS.filter((l) => l.stat === q.get('stat')) } } };
  const d = DATOS[n], l = q.get('liga'); if (l === 'libertadores') throw new Error('ESPN no responde');
  return { cuerpo: { data: n === 'partidos' && l ? { partidos: d.partidos.filter((p) => p.liga === l), proximos: PROXIMOS[l] ?? {} } : d } };
};
const web = (ruta, o = {}) => rutaWeb(ruta, { pide, now: AHORA, ...o });
const saca = (html, rx) => rx.exec(html)?.[1];
const FIJAS = ['/guias', '/que-es-oddsybet', '/aciertos', '/calculadora-de-apuestas', '/videos', ...VIDEOS.map(rutaVideo), ...Object.keys(GUIAS)], JUG = rutaJugador(JUGADOR);
const CON_DATOS = ['/jugadores/nba', JUG, ...Object.keys(PAGINAS_MERCADO).map(rutaMercado)];

test('cada página: 200, un H1, título y descripción propios, canonical, datos estructurados válidos y ningún script aparte del contador', async () => {
  const titulos = new Set(), descripciones = new Set(), rutas = ['/pronosticos', '/pronosticos/futbol', '/pronosticos/baloncesto', '/pronosticos/tenis', ...LIGAS.map((l) => l.ruta), rutaPartido(A), rutaPartido(TENIS), ...CON_DATOS, ...FIJAS];
  for (const r of rutas) {
    const x = await web(r); assert.equal(x.status, 200, r); assert.ok(ES_WEB.test(r), r);
    assert.equal(x.html.match(/<h1[ >]/g).length, 1, r); assert.equal(saca(x.html, /rel="canonical" href="([^"]+)"/), D + r); assert.match(x.html, /name="robots" content="index, follow/);
    const t = saca(x.html, /<title>([^<]+)<\/title>/), d = saca(x.html, /name="description" content="([^"]+)"/);
    assert.ok(t.length <= 90 && !titulos.has(t), `${r}: ${t}`); assert.ok(d.length >= 60 && d.length <= 200 && !descripciones.has(d), `${r}: ${d.length} ${d}`); titulos.add(t); descripciones.add(d);
    const ld = JSON.parse(saca(x.html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/)); assert.equal(ld['@graph'][0].name, 'Oddsybet');
    assert.equal(x.html.match(/<script/g).length, r === '/calculadora-de-apuestas' ? 3 : 2, r); assert.match(x.html, /<script src="\/contador\.js" defer><\/script>/, r); assert.doesNotMatch(x.html, /undefined|NaN|\[object|null</, r);
    assert.match(x.html, /mayores de 18 años/); assert.match(x.html, /Línea 192/);
    assert.doesNotMatch(x.html.replace(/«[^»]*fijas?[^»]*»|No hay fijas/gi, ''), /garantizad|ganancia asegurada|apuesta fija|outlier/i, r);
  }
});
test('todo enlace interno lleva a algo que existe', async () => {
  const vistos = new Set();
  for (const r of ['/pronosticos', LIGAS[0].ruta, '/pronosticos/nba', rutaPartido(A), rutaPartido(NBA), ...CON_DATOS, ...FIJAS]) for (const [, u] of (await web(r)).html.matchAll(/href="(\/[^"]*)"/g)) vistos.add(u);
  for (const u of vistos) {
    if (/^\/(#|$)/.test(u)) { const n = /^\/#([a-z]+)/.exec(u)?.[1]; if (n) assert.ok(existsSync(path.join(RAIZ, `public/v2/js/pantallas/${n}.js`)), u); continue; }
    if (ES_WEB.test(u)) { if (!/^\/partido\//.test(u) && !/-nba-(78|79)$/.test(u)) assert.equal((await web(u)).status, 200, u); continue; }
    assert.ok(existsSync(path.join(RAIZ, 'public', u)), u);
  }
});
test('un partido: favorito, cuota justa, precio leído y nombres escapados; el rival solo si se sabe quién es', async () => {
  const { html } = await web(rutaPartido(A)), t = html.replace(/<style>[\s\S]*?<\/style>/, '');
  assert.match(t, /El favorito es Atlético &lt;Chelsea&gt;, con un 57\u00a0% de probabilidad/); assert.doesNotMatch(html, /<Chelsea>/);
  assert.match(t, /Betano pagaba 1\.70: paga menos de lo que vale/); assert.match(t, /Ganó 2–0 contra Everton y perdió 0–1 contra Leeds\./); assert.match(t, /Goles esperados \(xG\) por partido/);
  assert.match(t, /Más de 2,5 goles/); assert.doesNotMatch(t, /Más de 1,5 goles/); // de cada mercado, la línea más pareja
  assert.doesNotMatch(t, /estrella|jugada que mejor vemos/i); // jugada: null → ni se insinúa
  const tenis = (await web(rutaPartido(TENIS))).html; assert.match(tenis, /en cemento/); assert.match(tenis, /contra Arthur Fery/); assert.match(tenis, /2210/);
});
test('un partido terminado dice qué pasó, también cuando falla', async () => {
  const r = `/partido/coventry-city-vs-atletico-chelsea-epl-7`, { html } = await web(r); assert.match(html, /Al final ganó Chelsea 2–0\./); assert.match(html, /Se cumplió lo que veíamos/); assert.doesNotMatch(html, /Desde qué cuota/);
  assert.match((await web(r, { now: AHORA + 30 * 864e5 })).html, /noindex/); // viejo: fuera del índice
});
test('direcciones: 301 a la buena, 404 a lo que no existe', async () => {
  assert.deepEqual([(await web('/partido/otra-cosa-epl-1')).status, (await web('/partido/otra-cosa-epl-1')).location], [301, rutaPartido(A)]);
  assert.equal((await web('/partido/epl-1')).location, rutaPartido(A)); assert.equal((await web('/pronosticos/epl')).location, '/pronosticos/premier-league'); assert.equal((await web('/pronosticos/')).status, 200);
  for (const r of ['/pronosticos/curling', '/partido/', '/partido/x', '/partido/a-vs-b-xyz-1', '/partido/a-vs-b-epl-999', '/guias/nada', '/videos/nada', '/jugador/x-nba-999', '/jugador/x-nba-82', '/jugador/x-epl-77', '/jugadores/epl', '/%E0%A4%A']) { const x = await web(r); assert.equal(x.status, 404, r); assert.match(x.html, /noindex/); }
});
test('si la fuente se cae: 503 en el partido; en las listas, la página sale con su texto y no se guarda', async () => {
  const caida = async () => { throw new Error('ESPN no responde'); };
  await assert.rejects(web(rutaPartido(A), { pide: caida })); assert.equal(seCayo(new Error('x')).status, 503); assert.equal(seCayo({ status: 429 }).status, 429); assert.match(seCayo(new Error('x')).html, /noindex/);
  const error = console.error; console.error = () => {}; const x = await web('/pronosticos', { pide: caida }), a = await web('/aciertos', { pide: caida }); console.error = error;
  assert.match(x.html, /Los partidos no cargaron/); assert.ok(x.cdn <= 10 && a.cdn <= 10); assert.match(a.html, /El registro no cargó/);
});
test('preguntas para Google: cada una y su respuesta se leen también en la página', async () => {
  const des = (s) => s.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' '); let n = 0;
  for (const r of ['/apuestas-deportivas', '/pronosticos/nba', rutaPartido(A), ...CON_DATOS, ...FIJAS]) {
    const { html } = await web(r), ld = JSON.parse(saca(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/))['@graph'].find((x) => x['@type'] === 'FAQPage'), t = des(html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>/g, ''));
    for (const q of ld?.mainEntity ?? []) { n++; assert.ok(t.includes(q.name.replace(/\s+/g, ' ')), `${r}: ${q.name}`); assert.ok(t.includes(q.acceptedAnswer.text.replace(/\s+/g, ' ')), `${r}: ${q.acceptedAnswer.text}`); }
  }
  assert.ok(n > 30);
});
test('ambos marcan y más de 2.5: la probabilidad de cada partido, sin recomendar ninguno; el que no tiene cálculo no sale', async () => {
  const a = (await web('/pronosticos/ambos-marcan')).html, m = (await web('/pronosticos/mas-de-2-5-goles')).html;
  assert.match(a, /Coventry vs\. Chelsea/); assert.match(a, /58\u00a0%/); assert.match(a, /Cuota justa 1\.72/); assert.match(a, /Everton vs\. Leeds/); assert.match(a, /44\u00a0%/);
  assert.match(m, /53\u00a0%/); assert.doesNotMatch(m.replace(/<footer[\s\S]*/, ''), /Everton vs/); assert.doesNotMatch(a + m, /estrella|jugada que mejor/i);
  assert.ok(pedidos.includes('goles?dias=6')); // hay pocos: se muestra la semana
  const sinHoy = (await web('/pronosticos/ambos-marcan', { now: Date.parse('2026-12-28T12:00:00Z') })).html; assert.match(sinHoy, /Hoy ya no queda ninguno: los próximos son el martes 29 de diciembre/); assert.doesNotMatch(a, /Hoy ya no queda/);
});
test('jugadores: el lado más probable, el enlace a cada uno y nada de los que ya jugaron', async () => {
  assert.deepEqual(probable(LINEAS[0]), { p: 0.58, texto: 'Más de\u00a024,5', vale: '1.72' }); assert.deepEqual([probable(LINEAS[1]).texto, probable(LINEAS[1]).p.toFixed(2)], ['Más de\u00a024,5', '0.59']);
  const { html } = await web('/jugadores/nba'); assert.match(html, /href="\/jugador\/amen-thompson-nba-77">Amén &lt;Thompson&gt;</); assert.match(html, /25,3/); assert.match(html, /hoy\. En duda|En duda/); assert.match(html, /id="rebotes"/); assert.doesNotMatch(html, /id="triples"/);
  assert.match((await web('/jugadores/nba', { now: Date.parse('2026-12-29T12:00:00Z') })).html, /No hay partidos de la NBA hoy ni mañana/);
  assert.equal((await web('/jugadores')).location, '/jugadores/nba');
  const p = (await web(rutaPartido(NBA))).html; assert.match(p, /amen-thompson-nba-77/); assert.doesNotMatch(p, /De Otro Partido/); assert.doesNotMatch((await web(rutaPartido(A))).html, /<h2>Jugadores/);
});
test('un jugador: promedios y cuentas que cuadran con sus partidos; con pocos, fuera del índice', async () => {
  const { html } = await web(JUG); assert.equal(JUG, '/jugador/amen-thompson-nba-77'); assert.equal((await web('/jugador/nba-77')).location, JUG);
  assert.match(html, /25,0 puntos/); assert.match(html, /Pasó de 24,5 puntos en 6 de sus últimos 10 partidos/); assert.match(html, /Hoy, domingo 27 de diciembre, a las 8:00\u00a0p\.\u00a0m\./); assert.match(html, /recibe a Jazz/); assert.match(html, /Ganó 110–104/); assert.doesNotMatch(html, /<Thompson>/); assert.doesNotMatch(html, /Últimos 20/);
  const x = await web('/jugador/novato-nba-81'); assert.match(x.html, /noindex/); assert.match(x.html, /Está de baja por lesión/); assert.match(x.html, /Todavía no tiene próximo partido/); assert.doesNotMatch(x.html, /Qué esperamos contra/);
});
test('un video: se ve sin JavaScript, con su texto, su ficha para Google y archivos que existen', async () => {
  for (const v of VIDEOS) {
    const { html } = await web(rutaVideo(v)), f = JSON.parse(saca(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/))['@graph'].find((x) => x['@type'] === 'VideoObject');
    assert.equal(f.contentUrl, D + v.archivo); assert.equal(f.duration, `PT${v.segundos}S`); assert.ok(Date.parse(f.uploadDate) < Date.now() + 864e5); assert.ok(html.includes(`<source src="${v.archivo}" type="video/mp4">`)); assert.match(html, /Lo que dice el video/);
    for (const u of [v.archivo, v.portada]) assert.ok(existsSync(path.join(RAIZ, 'public', u)), u);
  }
});
test('calculadora: combinada, sistema y lo que se escribe a mano', async () => {
  assert.deepEqual([leeCuota('1,80'), leeCuota(' 2.1 '), leeCuota('1'), leeCuota('abc'), leeCuota('')], [1.8, 2.1, null, null, null]); assert.deepEqual([leeMonto('$10.000'), leeMonto('5000'), leeMonto(''), leeMonto('0')], [10_000, 5000, null, null]);
  assert.deepEqual(combinadas([2, 3, 4], 2), [6, 8, 12]); assert.equal(combinadas(Array(12).fill(1.5), 6).length, 924);
  assert.ok(Math.abs(alMenos([2, 2, 2], 2) - 0.5) < 1e-12); assert.ok(Math.abs(alMenos([2, 4], 0) - 1) < 1e-12);
  const s = cuenta({ cuotas: [2, 3, 4], monto: 9000, k: 2 }); assert.deepEqual([s.apuestas, s.cada, s.recibes, s.menos, s.mas].map(Math.round), [3, 3000, 78_000, 18_000, 36_000]);
  assert.deepEqual(leeCuenta(s).filas, [['Son', '3 combinadas de $3.000'], ['Si se cumplen las 3', '$78.000'], ['Si solo se cumplen 2', 'Entre $18.000 y $36.000']]); assert.deepEqual(opciones(4).map(([k]) => k), [4, 3, 2]); assert.equal(opciones(1).length, 1);
  assert.deepEqual([queda(0, 4), queda(0, 2), queda(2, 4), queda(2, 2), queda(3, 2), queda(0, 0)], [4, 2, 2, 2, 2, 1]); // agregar una cuota a la combinada la deja combinada; el sistema marcado se respeta
  const { html } = await web('/calculadora-de-apuestas'); assert.match(html, /\$56\.700/); assert.match(html, /5\.67/); assert.match(html, /<script type="module" src="\/calculadora\.js"><\/script>/); assert.ok(existsSync(path.join(RAIZ, 'public/calculadora.js')));
});
test('aciertos: los números del registro, sin maquillar', async () => {
  const { html } = await web('/aciertos'); assert.match(html, /1\.714 jugadas/); assert.match(html, /62\u00a0%/); assert.match(html, /Aún son pocas/);
  assert.doesNotMatch((await web('/pronosticos/nba')).html, /Qué tanto aciertan/); // 12 jugadas no dicen nada
});
test('mercadosClave: una línea por mercado y nada de los que no conoce', () => assert.deepEqual(mercadosClave([...MERCADOS, { key: 'rarisimo', opciones: [op('x', 0.5)] }]).map((m) => [m.key, m.opciones[0].texto]), [['1x2', 'Gana Coventry'], ['ou', 'Más de 2,5 goles']]));
test('toda liga de public/leagues.js tiene dirección y texto propios en lib/web/ligas.mjs', () => {
  assert.deepEqual(LIGAS.map((l) => l.id), LEAGUES.map((l) => l.id)); assert.equal(new Set(LIGAS.map((l) => l.slug)).size, LIGAS.length); assert.equal(new Set(LIGAS.map((l) => l.texto)).size, LIGAS.length);
  assert.equal(LIGAS.find((l) => l.id === 'epl').slug, 'premier-league'); // publicada: no se cambia
});
test('sitemap: lo fijo y los partidos de estos días, sin repetir, y todo responde', async () => {
  const { xml } = await web('/sitemap.xml'), us = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]); assert.equal(new Set(us).size, us.length);
  for (const r of ['/', '/pronosticos', '/que-es-oddsybet', '/apuestas-deportivas', '/pronosticos/liga-betplay', rutaPartido(A), rutaPartido(NBA), ...CON_DATOS, ...FIJAS]) assert.ok(us.includes(D + r), r);
  assert.ok(us.includes(`${D}/jugador/alperen-sengun-nba-78`) && !us.some((u) => /nba-79$/.test(u))); // solo los que más puntos hacen
  assert.ok(!mapa({ partidos: [{ ...A, gana: null }] }, AHORA).includes('/partido/')); assert.match(mapa(null, AHORA), /<\/urlset>/);
  assert.doesNotMatch(xml, /lastmod/); // sin una fecha real, ninguna
});
test('sitemap: una liga sin partidos ni próxima fecha no va; si la fuente no contestó, se queda y el mapa no se guarda', async () => {
  const error = console.error; console.error = () => {}; const x = await web('/sitemap.xml'), caido = await web('/sitemap.xml', { pide: async () => { throw new Error('x'); } }); console.error = error;
  const va = (m, slug) => m.xml.includes(`<loc>${D}/pronosticos/${slug}</loc>`);
  assert.ok(!va(x, 'wnba') && !va(x, 'copa-colombia')); for (const s of ['liga-betplay', 'atp', 'premier-league', 'nba', 'copa-libertadores']) assert.ok(va(x, s), s); assert.equal(x.cdn, 60);
  for (const l of LIGAS) assert.ok(caido.xml.includes(l.ruta), l.id); assert.equal(caido.cdn, 60);
});
test('una liga sin partidos: dice cuándo vuelve, con lo ya jugado, y no habla de otra liga', async () => {
  const l = (await web('/pronosticos/liga-betplay')).html; assert.match(l, /El próximo partido es Nacional vs\. Millonarios, el sábado 16 de enero a las 8:00\u00a0p\.\u00a0m\., hora de Colombia\./); assert.match(l, /¿Cuándo se vuelve a jugar Liga BetPlay\?/); assert.match(saca(l, /name="description" content="([^"]+)"/), /Nacional vs\. Millonarios/);
  assert.match((await web('/pronosticos/atp')).html, /El próximo torneo es Brisbane International, el domingo 3 de enero\./);
  const w = (await web('/pronosticos/wnba')).html.replace(/<(nav|footer)[\s\S]*?<\/\1>/g, ''); assert.doesNotMatch(w, /\bNBA\b/); assert.match(w, /no resta las bajas/); assert.match((await web('/pronosticos/nba')).html, /restamos lo que pesan los jugadores que están de baja/);
  const fin = { ...A, estado: 'final', local: { ...A.local, puntos: 0 }, visitante: { ...A.visitante, puntos: 2 } }, pocos = async (u) => (u.pathname.endsWith('partidos') ? { cuerpo: { data: { partidos: [fin], proximos: {} } } } : pide(u));
  const j = (await web('/pronosticos/premier-league', { pide: pocos })).html; assert.match(j, /Los que ya se jugaron/); assert.match(j, /Ganó Chelsea 2–0\. Era lo más probable/);
});
test('datos del partido para Google: solo lo que se sabe, y sin sede inventada', async () => {
  const de = async (r, o) => JSON.parse(saca((await web(r, o)).html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/))['@graph'].find((x) => x['@type'] === 'SportsEvent');
  const f = await de(rutaPartido(A)); assert.deepEqual([f.name, f.startDate, f.homeTeam, f.awayTeam.name, f.eventStatus], ['Coventry City vs. Atlético <Chelsea>', A.inicio, { '@type': 'SportsTeam', name: 'Coventry City' }, 'Atlético <Chelsea>', 'https://schema.org/EventScheduled']);
  const t = await de(rutaPartido(TENIS)); assert.deepEqual(t.competitor.map((x) => [x['@type'], x.name]), [['Person', 'Carlos Alcaraz'], ['Person', 'Alexander Zverev']]); assert.ok(!t.homeTeam);
  const aplazado = await de(rutaPartido(A), { pide: async (u) => (u.pathname.endsWith('/partido') ? { cuerpo: { data: { ...FICHA, estado: 'aplazado' } } } : pide(u)) }); assert.match(aplazado.eventStatus, /EventPostponed/);
  for (const x of [f, t, aplazado]) assert.ok(!('location' in x) && !('offers' in x));
});
test('los colores de estas páginas son los de la app', () => {
  const de = (css, k) => new RegExp(`--${k}:\\s*(light-dark\\([^)]*\\))`).exec(css)?.[1].replace(/\s/g, ''), app = lee('public/v2/css/base.css'), web = lee('lib/web/estilo.css');
  for (const k of ['si', 'no']) assert.equal(de(web, k), de(app, k), k);
  for (const k of ['futbol', 'basket', 'tenis']) assert.equal(new RegExp(`\\.${k} \\{[^}]*--c: (light-dark\\([^)]*\\))`).exec(web)?.[1].replace(/\s/g, ''), de(app, k), k);
});

test('robots, llms y portada: abiertos a los buscadores, con el mapa del sitio y el nombre bien puesto', async () => {
  const robots = lee('public/robots.txt'); assert.match(robots, /^User-agent: \*$/m); assert.match(robots, /^Allow: \/api\/app\/$/m); assert.doesNotMatch(robots, /^Disallow: \/$/m); assert.match(robots, rx('^Sitemap: $D/sitemap\\.xml$', 'm'));
  for (const [, u] of lee('public/llms.txt').matchAll(rx('\\]\\($D([^)]*)\\)', 'g'))) assert.ok(ES_WEB.test(u) ? (await web(u)).status === 200 : existsSync(path.join(RAIZ, 'public', u)), u);
  const html = lee('public/index.html'); assert.match(html, /<title>Oddsybet \(Oddsy Bet\)[^<]+<\/title>/); assert.match(html, rx('rel="canonical" href="$D/"')); assert.equal(html.match(/<h1[ >]/g).length, 1);
  const g = JSON.parse(saca(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/))['@graph'], sitio = g.find((x) => x['@type'] === 'WebSite'); assert.deepEqual(sitio.alternateName, ['Oddsy Bet', 'Oddsy']);
  for (const [, u] of html.matchAll(/href="(\/[a-z][^"#]*)"/g)) assert.ok(ES_WEB.test(u) ? (await web(u)).status === 200 : existsSync(path.join(RAIZ, 'public', u)), u);
  for (const f of ['favicon.ico', 'icons/compartir.png', '404.html']) assert.ok(existsSync(path.join(RAIZ, 'public', f)), f);
});
test('vercel.json manda cada dirección a /api/web y deja fuera del índice la versión anterior', () => {
  const v = JSON.parse(lee('vercel.json')), a = (r) => v.rewrites.some((x) => new RegExp(`^${x.source.replace(/\/:resto\*/, '(?:/.*)?').replace(/:pagina/, '').replace(/\/:path\*/, '/.*')}$`).test(r) && x.destination.startsWith('/api/web?ruta='));
  for (const r of ['/pronosticos', '/pronosticos/nba', rutaPartido(A), '/guias', '/sitemap.xml', ...CON_DATOS, ...FIJAS]) assert.ok(a(r), r); assert.ok(!a('/') && !a('/p/nba/picks') && !a('/robots.txt'));
  const fuera = (r) => v.headers.some((x) => new RegExp(`^${x.source}$`).test(r) && x.headers.some((k) => k.key === 'X-Robots-Tag')); assert.ok(fuera('/clasica.html') && fuera('/p/nba/picks')); assert.ok(!fuera('/') && !fuera('/pronosticos') && !fuera('/partido/x'));
});
test('build: el dominio propio entra solo, y lo de los buscadores no va al precache', () => {
  for (const f of CON_DOMINIO) { const t = lee(`public/${f}`); assert.ok(t.includes(D), f); assert.ok(!ponDominio(t, 'oddsybet.co').includes('oddsybet.vercel.app'), f); assert.equal(ponDominio(t, undefined), t); }
  const clave = /const KEY = '([0-9a-f]{32})'/.exec(lee('scripts/indexnow.mjs'))[1]; assert.equal(lee(`public/${clave}.txt`), clave);
  for (const f of ['robots.txt', 'llms.txt', '404.html', `${clave}.txt`, 'icons/compartir.png']) assert.match(f, SKIP); assert.doesNotMatch('favicon.ico', SKIP);
});
test('servidor: las páginas salen con su tipo y su caché, y /api/web da lo mismo', async () => {
  const { handler } = await import('../server.mjs');
  const call = (url, method = 'GET') => new Promise((ok) => { const r = { headers: {}, once() {}, writeHead(s, h) { r.status = s; r.headers = h; return r; }, end(b) { ok({ status: r.status, headers: r.headers, body: String(b ?? '') }); } }; handler({ url, method, headers: {}, socket: {} }, r); });
  const a = await call('/guias/que-es-una-cuota'), b = await call('/api/web?ruta=/guias/que-es-una-cuota'); assert.equal(a.status, 200); assert.equal(a.body, b.body); assert.match(a.headers['content-type'], /text\/html/); assert.match(a.headers['cache-control'], /s-maxage=86400/);
  assert.equal((await call('/api/web?ruta=%2Fguias%2F&resto=')).status, 200); // así llega /guias desde el rewrite de Vercel
  assert.equal((await call('/guias/nada')).status, 404); assert.equal((await call('/guias', 'POST')).status, 405); assert.equal((await call('/pronosticos/epl')).headers.location, '/pronosticos/premier-league');
});
test('SEM: los textos caben en Google Ads, todo va en pausa y cada anuncio lleva a una página que existe', async () => {
  const filas = lee('docs/sem/google-ads.csv').replace(/^\ufeff/, '').trim().split('\n').map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replaceAll('""', '"'))), [cab] = filas, i = (k) => cab.indexOf(k);
  for (const f of filas.slice(1)) {
    cab.forEach((k, n) => { const max = k.startsWith('Headline') ? 30 : k.startsWith('Description') ? 90 : k.startsWith('Path') ? 15 : null; if (max) assert.ok((f[n] ?? '').length <= max, `${k}: ${f[n]}`); });
    if (!/Negative/.test(f[i('Criterion Type')] ?? '')) assert.ok(['Campaign Status', 'Ad Group Status', 'Status'].some((k) => f[i(k)] === 'Paused'));
    const u = f[i('Final URL')]; if (u) assert.equal((await web(new URL(u).pathname)).status, 200, u);
  }
});

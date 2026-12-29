// Páginas públicas para buscadores. rutaWeb(ruta) → { status, html | xml | location, cdn } · server.mjs la llama con lo que
// vercel.json reescribe a /api/web?ruta=… (en local, con la dirección tal cual). Los datos salen de lib/app2 y se guardan en
// la CDN: un rastreador que pase por todas las páginas no le pega a ESPN cada vez.
import { pedir } from '../app2/index.mjs';
import { partirClave, DIA } from '../app2/comun.mjs';
import { mapLimit } from '../espn.mjs';
import { VIDEOS } from '../videos.mjs';
import { paginaCalculadora } from './calculadora.mjs';
import { CON_FICHA, RUTA_JUGADORES, STATS, jugadoresDe, paginaJugador, paginaJugadores, principales, rutaJugador } from './jugadores.mjs';
import { DEPORTES, LIGAS, deportePorSlug, ligaPorId, ligaPorSlug, rutaDeporte, rutaMesa, rutaPartido } from './ligas.mjs';
import { GUIAS, paginaAciertos, paginaGuia, paginaGuias, paginaMarca } from './guias.mjs';
import { MERCADOS, paginaMercado, rutaMercado } from './mercados.mjs';
import { INDEXA, paginaMesa } from './mesa.mjs';
import { abiertos, paginaDia, paginaLiga, paginaPartido } from './partidos.mjs';
import { esc, h, pagina, NOMBRE, sitio } from './plantilla.mjs';
import { paginaVideo, paginaVideos, rutaVideo, videoPorId } from './videos.mjs';

export const ES_WEB = /^\/(pronosticos|partido|guias|jugadores|jugador|videos)(\/|$)|^\/(apuestas-deportivas|calculadora-de-apuestas|aciertos|que-es-oddsybet|sitemap\.xml)\/?$/;
const FIJA = 86_400, VIVA = 300, CORTA = 10;

const aviso = (status, cdn, titulo, texto) => ({ status, cdn, html: pagina({ ruta: '/pronosticos', indexar: false, titulo: `${titulo} | ${NOMBRE}`, descripcion: texto,
  cuerpo: h`<div class="entrada"><h1>${titulo}</h1><p>${texto}</p></div><p class="botones"><a class="boton" href="/pronosticos">Pronósticos de hoy</a><a class="boton suave" href="/">Ir al inicio</a></p>` }) });
const noEsta = () => aviso(404, 60, 'Esa página no está', 'Puede que el partido ya haya pasado o que la dirección esté mal escrita.');
/** Lo que se le dice a quien llega cuando algo falla. 503 y no 200: Google vuelve después en vez de guardar la página rota. */
export const seCayo = (e) => (e?.status === 429 ? aviso(429, 0, 'Vas muy rápido', 'Espera un minuto y vuelve a abrir la página.') : aviso(503, 0, 'Esta página no cargó', 'La fuente de los partidos no respondió. Vuelve a abrirla en un minuto.'));

// Las ligas que juegan por fechas muestran la semana; las de todos los días, lo mismo que la app (ya está calculado).
const deLiga = (l) => `?${l.deporte === 'futbol' || ['euroliga', 'eurocup'].includes(l.id) ? 'dias=6&' : ''}liga=${l.id}`;

export async function rutaWeb(cruda, { pide = pedir, now = Date.now(), ip = '' } = {}) {
  let ruta; try { ruta = decodeURIComponent(cruda).replace(/\/+$/, '') || '/'; } catch { return noEsta(); }
  // null si la fuente falló: la página sale igual, con su texto, y no se guarda.
  const datos = async (nombre, q = '') => (await pide(new URL(`http://localhost/api/app/${nombre}${q}`), { ip, now })).cuerpo.data;
  const suave = (...a) => datos(...a).catch((e) => { console.error(`web, ${a.join('')}:`, e.message); return null; });
  const cdnDe = (...ds) => (ds.some((d) => !d || d.parcial) ? CORTA : VIVA);

  if (GUIAS[ruta]) return { status: 200, html: paginaGuia(ruta), cdn: FIJA };
  if (ruta === '/guias') return { status: 200, html: paginaGuias(), cdn: FIJA };
  if (ruta === '/que-es-oddsybet') return { status: 200, html: paginaMarca(), cdn: FIJA };
  if (ruta === '/calculadora-de-apuestas') return { status: 200, html: paginaCalculadora(), cdn: FIJA };
  if (ruta === '/videos') return { status: 200, html: paginaVideos(), cdn: FIJA };
  if (ruta.startsWith('/videos/')) { const v = videoPorId(ruta.slice(8)); return v ? { status: 200, html: paginaVideo(v), cdn: FIJA } : noEsta(); }
  if (ruta === '/aciertos') { const resumen = await suave('resumen'); return { status: 200, html: paginaAciertos({ resumen }), cdn: resumen ? 1800 : CORTA }; }
  if (ruta === '/sitemap.xml') {
    const [d, js, mesa] = await Promise.all([suave('partidos'), suave('lineas', '?liga=nba&stat=pts'), suave('mesa')]), hay = new Set([...(d?.partidos ?? []).map((p) => p.liga), ...Object.values(d?.proximos ?? {}).map((x) => x?.liga)]), fuera = new Set();
    // Las que no salen ahí: se pregunta por cada una lo mismo que su página, de a tres (ESPN corta las ráfagas) y sin pasar de
    // 20 s. Fuera, solo si la fuente contestó que no hay nada: ante la duda, se queda.
    let cojo = !d || !!d.parcial || !js; const t0 = Date.now();
    if (d) await mapLimit(LIGAS.filter((l) => !hay.has(l.id)), 3, async (l) => { const x = Date.now() - t0 < 20_000 ? await suave('partidos', deLiga(l)) : null; if (!x || x.parcial) cojo = true; else if (!x.partidos.length && !x.proximos?.[l.deporte]) fuera.add(l.id); });
    return { status: 200, xml: mapa(d, now, { fuera, lineas: js?.lineas, mesa: mesa?.jugadores }), cdn: cojo ? 60 : 1800 };
  }

  if (ruta === '/jugadores') return { status: 301, location: RUTA_JUGADORES, cdn: FIJA };
  if (ruta === RUTA_JUGADORES) {
    const ds = await Promise.all(STATS.map(([k]) => suave('lineas', `?liga=nba&stat=${k}`)));
    return { status: 200, html: paginaJugadores({ por: Object.fromEntries(STATS.map(([k], i) => [k, ds[i]])), now }), cdn: cdnDe(...ds) };
  }
  const f = /^\/jugador\/(?:[a-z0-9-]{1,80}-)?([a-z0-9]{2,14})-(\d{1,12})$/.exec(ruta);
  if (f) {
    if (f[1] === 'ligapro') {
      let j; try { j = await datos('mesa', `?jugador=${f[2]}`); } catch (e) { if (e.status === 404 || e.status === 400) return noEsta(); throw e; }
      return rutaMesa(j) !== ruta ? { status: 301, location: rutaMesa(j), cdn: FIJA } : { status: 200, html: paginaMesa({ j, now }), cdn: 900 };
    }
    if (!CON_FICHA.includes(f[1])) return noEsta();
    let d; try { d = await datos('jugador', `?liga=${f[1]}&id=${f[2]}`); } catch (e) { if (e.status === 404 || e.status === 400) return noEsta(); throw e; }
    if (!d.juegos.length) return noEsta(); // sin un solo partido no hay nada que contar
    return rutaJugador(d) !== ruta ? { status: 301, location: rutaJugador(d), cdn: FIJA } : { status: 200, html: paginaJugador({ d, now }), cdn: d.parcial ? CORTA : 900 };
  }
  const clave_ = /^\/pronosticos\/([a-z0-9-]+)$/.exec(ruta)?.[1];
  if (Object.hasOwn(MERCADOS, clave_ ?? '')) {
    let d = await suave('goles'); // hoy y dos días más; si hay muy poco, la semana
    if (d && !d.parcial && d.partidos.length < 8) d = (await suave('goles', '?dias=6')) ?? d;
    return { status: 200, html: paginaMercado({ clave: clave_, datos: d, now }), cdn: cdnDe(d) };
  }

  const m = /^\/pronosticos(?:\/([a-z0-9-]{2,30}))?$/.exec(ruta);
  if (m) {
    const d = m[1] ? deportePorSlug(m[1]) : null, liga = m[1] && !d ? ligaPorSlug(m[1]) ?? ligaPorId(m[1]) : null;
    if (m[1] && !d && !liga) return noEsta();
    if (liga && liga.slug !== m[1]) return { status: 301, location: liga.ruta, cdn: FIJA };
    const [ps, resumen] = await Promise.all([suave('partidos', liga ? deLiga(liga) : ''), suave('resumen')]);
    return { status: 200, html: liga ? paginaLiga({ liga, datos: ps, resumen, now }) : paginaDia({ d, datos: ps, resumen, now }), cdn: cdnDe(ps, resumen) };
  }
  const c = /^\/partido\/(?:[a-z0-9-]{1,140}-)?([a-z0-9]{2,14}-(?:ls)?\d{1,12})$/.exec(ruta), clave = c && partirClave(c[1]);
  if (!clave || !ligaPorId(clave.liga)) return noEsta();
  let p; try { p = await datos('partido', `?liga=${clave.liga}&id=${clave.id}`); } catch (e) { if (e.status === 404 || e.status === 400) return noEsta(); throw e; }
  const [hoy, gente] = await Promise.all([suave('partidos'), CON_FICHA.includes(clave.liga) && p.estado === 'previa' ? suave('lineas', '?deporte=basket&indice=1') : null]);
  const todos = hoy?.partidos ?? [], otros = abiertos(todos, now).filter((x) => x.liga === clave.liga && x.clave !== p.clave), nombres = new Map(todos.filter((x) => x.liga === clave.liga).flatMap((x) => [x.local, x.visitante].map((e) => [e.abbr, e.corto]))), r = paginaPartido({ p, otros, nombres, now, jugadores: jugadoresDe(p, gente?.quien) });
  if (r.ruta !== ruta) return { status: 301, location: r.ruta, cdn: FIJA };
  return { status: 200, html: r.html, cdn: p.parcial ? CORTA : p.estado === 'final' ? 3600 : VIVA };
}

/** El mapa del sitio: lo fijo, las ligas que tienen algo (fuera: las que no) los partidos de estos días que ya tienen
 *  cálculo y los jugadores que más puntos hacen.
 *  Sin <lastmod>: no guardamos cuándo cambió cada página, y poner la hora de ahora hace que Google deje de creerle a todas. */
export function mapa(d, now, { fuera = new Set(), lineas = [], mesa = [] } = {}) {
  const url = (ruta) => `<url><loc>${esc(sitio() + ruta)}</loc></url>`;
  const ps = (d?.partidos ?? []).filter((p) => p.gana && p.estado !== 'aplazado' && Math.abs(Date.parse(p.inicio) - now) < 7 * DIA);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[
    url('/'), url('/pronosticos'), ...Object.keys(DEPORTES).map((k) => url(rutaDeporte(k))), ...LIGAS.filter((l) => !fuera.has(l.id)).map((l) => url(l.ruta)), ...Object.keys(MERCADOS).map((k) => url(rutaMercado(k))), url(RUTA_JUGADORES),
    ...['/que-es-oddsybet', '/aciertos', '/guias', ...Object.keys(GUIAS), '/calculadora-de-apuestas', '/videos', ...VIDEOS.map(rutaVideo), '/legal/juego-responsable.html'].map((r) => url(r)), ...ps.map((p) => url(rutaPartido(p))), ...principales(lineas ?? [], now).map((l) => url(rutaJugador(l))),
    ...(mesa ?? []).filter((j) => j.jugados >= INDEXA).map((j) => url(rutaMesa(j))), // los que ya tienen partidos para contar algo
  ].join('\n')}\n</urlset>\n`;
}

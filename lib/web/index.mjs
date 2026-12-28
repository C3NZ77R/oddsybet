// Páginas públicas para buscadores. rutaWeb(ruta) → { status, html | xml | location, cdn } · server.mjs la llama con lo que
// vercel.json reescribe a /api/web?ruta=… (en local, con la dirección tal cual). Los datos salen de lib/app2 y se guardan en
// la CDN: un rastreador que pase por todas las páginas no le pega a ESPN cada vez.
import { pedir } from '../app2/index.mjs';
import { partirClave, DIA } from '../app2/comun.mjs';
import { mapLimit } from '../espn.mjs';
import { DEPORTES, LIGAS, deportePorSlug, ligaPorId, ligaPorSlug, rutaDeporte, rutaPartido } from './ligas.mjs';
import { GUIAS, paginaAciertos, paginaGuia, paginaGuias, paginaMarca } from './guias.mjs';
import { abiertos, paginaDia, paginaLiga, paginaPartido } from './partidos.mjs';
import { esc, h, pagina, NOMBRE, sitio } from './plantilla.mjs';

export const ES_WEB = /^\/(pronosticos|partido|guias)(\/|$)|^\/(apuestas-deportivas|aciertos|que-es-oddsybet|sitemap\.xml)\/?$/;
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
  if (ruta === '/aciertos') { const resumen = await suave('resumen'); return { status: 200, html: paginaAciertos({ resumen }), cdn: resumen ? 1800 : CORTA }; }
  if (ruta === '/sitemap.xml') {
    const d = await suave('partidos'), hay = new Set([...(d?.partidos ?? []).map((p) => p.liga), ...Object.values(d?.proximos ?? {}).map((x) => x?.liga)]), fuera = new Set();
    // Las que no salen ahí: se pregunta por cada una lo mismo que su página, de a tres (ESPN corta las ráfagas) y sin pasar de
    // 20 s. Fuera, solo si la fuente contestó que no hay nada: ante la duda, se queda.
    let cojo = !d || !!d.parcial; const t0 = Date.now();
    if (d) await mapLimit(LIGAS.filter((l) => !hay.has(l.id)), 3, async (l) => { const x = Date.now() - t0 < 20_000 ? await suave('partidos', deLiga(l)) : null; if (!x || x.parcial) cojo = true; else if (!x.partidos.length && !x.proximos?.[l.deporte]) fuera.add(l.id); });
    return { status: 200, xml: mapa(d, now, fuera), cdn: cojo ? 60 : 1800 };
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
  const todos = (await suave('partidos'))?.partidos ?? [], otros = abiertos(todos, now).filter((x) => x.liga === clave.liga && x.clave !== p.clave), nombres = new Map(todos.filter((x) => x.liga === clave.liga).flatMap((x) => [x.local, x.visitante].map((e) => [e.abbr, e.corto]))), r = paginaPartido({ p, otros, nombres, now });
  if (r.ruta !== ruta) return { status: 301, location: r.ruta, cdn: FIJA };
  return { status: 200, html: r.html, cdn: p.parcial ? CORTA : p.estado === 'final' ? 3600 : VIVA };
}

/** El mapa del sitio: lo fijo, las ligas que tienen algo (fuera: las que no) y los partidos de estos días que ya tienen cálculo.
 *  Sin <lastmod>: no guardamos cuándo cambió cada página, y poner la hora de ahora hace que Google deje de creerle a todas. */
export function mapa(d, now, fuera = new Set()) {
  const url = (ruta) => `<url><loc>${esc(sitio() + ruta)}</loc></url>`;
  const ps = (d?.partidos ?? []).filter((p) => p.gana && p.estado !== 'aplazado' && Math.abs(Date.parse(p.inicio) - now) < 7 * DIA);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[
    url('/'), url('/pronosticos'), ...Object.keys(DEPORTES).map((k) => url(rutaDeporte(k))), ...LIGAS.filter((l) => !fuera.has(l.id)).map((l) => url(l.ruta)),
    ...['/que-es-oddsybet', '/aciertos', '/guias', ...Object.keys(GUIAS), '/legal/juego-responsable.html'].map((r) => url(r)), ...ps.map((p) => url(rutaPartido(p))),
  ].join('\n')}\n</urlset>\n`;
}

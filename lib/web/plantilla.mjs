// El armazón de las páginas públicas (/pronosticos, /partido, /guias…): HTML completo hecho en el servidor, sin JavaScript,
// para que Google, WhatsApp y las inteligencias artificiales lo lean tal cual. La app (public/index.html) sigue aparte.
import { readFileSync } from 'node:fs';
import { HORA } from '../app2/comun.mjs';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
export const crudo = (s) => new Html(String(s)); // solo para html propio, nunca para datos
const pinta = (v) => (v == null || v === false ? '' : Array.isArray(v) ? v.map(pinta).join('') : v instanceof Html ? v.s : esc(v));
/** h`<b>${dato}</b>` ya escapa. */
export const h = (t, ...v) => new Html(t.reduce((a, s, i) => a + s + (i < v.length ? pinta(v[i]) : ''), ''));

// El dominio de producción: con uno propio en Vercel, esta variable cambia sola y con ella los canonical y el mapa del sitio.
export const sitio = () => `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'oddsybet.vercel.app'}`;
export const NOMBRE = 'Oddsybet';

// ── palabras ──
const TZ = 'America/Bogota', F = (o) => new Intl.DateTimeFormat('es-CO', { timeZone: TZ, ...o });
export const pct = (p) => `${Math.round(p * 100)}\u00a0%`;
export const cuota = (x) => Number(x).toFixed(2);
export const hora = (iso) => F({ hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).replace(/\s/g, '\u00a0');
export const fechaLarga = (iso) => F({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso)).replace(',', '');
export const fechaCorta = (iso) => F({ day: 'numeric', month: 'long' }).format(new Date(iso));
export const diaISO = (iso) => new Date(Date.parse(iso) - 5 * HORA).toISOString().slice(0, 10); // Colombia no cambia de hora
export const miles = (n) => Number(n).toLocaleString('es-CO');
export const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const lista = (xs, y = 'y') => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${y} ${xs.at(-1)}`);

const ESTILO = readFileSync(new URL('./estilo.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '');
// JSON-LD: datos, no código (la CSP lo deja). «<» escapado para que ningún nombre cierre la etiqueta.
const jsonLd = (x) => crudo(`<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`);

// ── piezas que se repiten en las guías ──
/** Una tabla: la primera columna es el nombre. texto: las celdas llevan palabras, no números (sin alinear a la derecha). */
export const tabla = (cab, filas, texto = false) => { const c = crudo(texto ? '' : ' class="num"'); return h`<div class="cuadro"><table><thead><tr>${cab.map((x, i) => h`<th scope="col"${i > 0 && c}>${x}</th>`)}</tr></thead><tbody>${filas.map(([a, ...xs]) => h`<tr><th scope="row">${a}</th>${xs.map((x) => h`<td${c}>${x}</td>`)}</tr>`)}</tbody></table></div>`; };
export const def = (xs) => h`<dl>${xs.map(([t, d]) => h`<div><dt>${t}</dt><dd>${d}</dd></div>`)}</dl>`;
export const preguntas = (ps) => h`<h2>Preguntas frecuentes</h2>${ps.map(([q, a]) => h`<h3>${q}</h3><p>${a}</p>`)}`;

export const ORGANIZACION = () => ({ '@type': 'Organization', '@id': `${sitio()}/#organizacion`, name: NOMBRE, alternateName: ['Oddsy Bet', 'Oddsy'], url: `${sitio()}/`, logo: `${sitio()}/icons/icon-512.png` });
export const preguntasLd = (ps) => ({ '@type': 'FAQPage', mainEntity: ps.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });

const MENU = [['/pronosticos/futbol', 'Fútbol'], ['/pronosticos/baloncesto', 'Baloncesto'], ['/pronosticos/tenis', 'Tenis'], ['/aciertos', 'Aciertos'], ['/guias', 'Guías']];
const PIE = [
  ['Pronósticos', [['/pronosticos', 'Todos los de hoy'], ['/pronosticos/premier-league', 'Premier League'], ['/pronosticos/laliga', 'LaLiga'], ['/pronosticos/champions-league', 'Champions League'], ['/pronosticos/liga-betplay', 'Liga BetPlay'], ['/pronosticos/nba', 'NBA'], ['/jugadores/nba', 'Jugadores de la NBA'], ['/pronosticos/atp', 'ATP'], ['/pronosticos/tenis-de-mesa', 'Tenis de mesa'], ['/pronosticos/ambos-marcan', 'Ambos marcan hoy'], ['/pronosticos/mas-de-2-5-goles', 'Más de 2.5 goles hoy']]],
  ['Aprende', [['/apuestas-deportivas', 'Apuestas deportivas'], ['/guias/que-es-una-cuota', 'Qué es una cuota'], ['/guias/que-significa-bet', 'Qué significa bet'], ['/guias/tipos-de-apuestas', 'Tipos de apuestas'], ['/guias/que-significa-1x2', 'Qué significa 1X2'], ['/guias/handicap', 'Qué es el hándicap'], ['/guias/vale-la-pena', '¿Vale la pena?'], ['/calculadora-de-apuestas', 'Calculadora de combinadas'], ['/videos', 'Videos cortos']]],
  ['Oddsybet', [['/que-es-oddsybet', 'Qué es Oddsybet'], ['/aciertos', 'Aciertos y fallos'], ['/legal/juego-responsable.html', 'Juego responsable'], ['/legal/terminos.html', 'Términos'], ['/legal/privacidad.html', 'Privacidad']]],
];

/** La página completa. ruta: la dirección canónica; migas: [[ruta, texto], …] sin la actual; ld: más datos estructurados;
 *  css: reglas que solo usa esta página; modulo: su archivo de JavaScript, para lo que mejora con él (la página se entiende sin él). */
export function pagina({ ruta, titulo: entero, descripcion, migas = [], aqui = '', cuerpo, ld = [], indexar = true, app = '/#hoy', css = '', modulo = null }) {
  const titulo = entero.length > 70 ? entero.replace(` | ${NOMBRE}`, '') : entero; // Google corta por ahí y ya pone el nombre del sitio aparte
  const url = sitio() + ruta, camino = [['/', 'Inicio'], ...migas, ...(aqui ? [[ruta, aqui]] : [])];
  const grafo = { '@context': 'https://schema.org', '@graph': [ORGANIZACION(),
    { '@type': 'WebPage', '@id': url, url, name: titulo, description: descripcion, inLanguage: 'es-CO', isPartOf: { '@id': `${sitio()}/#sitio` }, publisher: { '@id': `${sitio()}/#organizacion` } },
    ...(camino.length > 1 ? [{ '@type': 'BreadcrumbList', itemListElement: camino.map(([r, name], i) => ({ '@type': 'ListItem', position: i + 1, name, item: sitio() + r })) }] : []), ...ld] };
  return `<!doctype html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${h`<title>${titulo}</title>
<meta name="description" content="${descripcion}">
<meta name="robots" content="${indexar ? 'index, follow, max-image-preview:large, max-snippet:-1' : 'noindex, follow'}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="${NOMBRE}"><meta property="og:locale" content="es_CO">
<meta property="og:title" content="${titulo}"><meta property="og:description" content="${descripcion}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${sitio()}/icons/compartir.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`}
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f4f6f8"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000">
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/icons/icon-192.png" type="image/png" sizes="192x192"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<style>${ESTILO}${css.replace(/\s*\n\s*/g, '')}</style>
${jsonLd(grafo)}
<script src="/contador.js" defer></script>${modulo ? `
<script type="module" src="${esc(modulo)}"></script>` : ''}
</head>
<body>
<a class="salta" href="#contenido">Saltar al contenido</a>
${h`<header class="arriba"><a class="marca" href="/" aria-label="Oddsybet, inicio"><span class="aro" aria-hidden="true"></span><span>oddsy<b>bet</b></span></a>
<nav aria-label="Principal">${MENU.map(([r, t]) => h`<a href="${r}"${crudo(ruta === r || ruta.startsWith(`${r}/`) ? ' aria-current="page"' : '')}>${t}</a>`)}</nav><a class="boton chico" href="${app}">Abrir la app</a></header>
<main id="contenido">${camino.length > 1 && h`<nav class="migas" aria-label="Estás en"><ol>${camino.slice(0, -1).map(([r, t]) => h`<li><a href="${r}">${t}</a></li>`)}<li aria-current="page">${camino.at(-1)[1]}</li></ol></nav>`}
${cuerpo}</main>
<footer><div class="mapa">${PIE.map(([t, ls]) => h`<section><h2>${t}</h2><ul>${ls.map(([r, x]) => h`<li><a href="${r}">${x}</a></li>`)}</ul></section>`)}</div>
<p><b>Solo para mayores de 18 años.</b> Apostar puede causar adicción; ninguna probabilidad garantiza un resultado. Si necesitas ayuda, la <a href="tel:192">Línea 192</a> (opción 4) orienta gratis en Colombia.</p>
<p>Oddsybet no es una casa de apuestas ni recibe apuestas. Partidos y resultados de ESPN, LiveScore y Euroleague; precios leídos de Betano, que pueden haber cambiado.</p></footer>`}
</body>
</html>`;
}

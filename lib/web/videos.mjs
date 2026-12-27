// Una página por video (/videos/<id>) y la lista. Google solo muestra un video en sus resultados si tiene página propia, con el
// video a la vista y su ficha (VideoObject). El texto es lo mismo que dice el video: se entiende sin verlo.
import { VIDEOS } from '../videos.mjs';
import { DEPORTES, rutaDeporte } from './ligas.mjs';
import { h, mayus, NOMBRE, ORGANIZACION, pagina, sitio } from './plantilla.mjs';

const SUBIDO = { default: '2026-12-26T23:13:49-05:00' }; // cuándo se publicó cada uno: un video nuevo lleva su propia fecha
const DE = { futbol: 'futbol', basket: 'basket', tenis: 'tenis' };
export const rutaVideo = (v) => `/videos/${v.id}`;
export const videoPorId = (id) => VIDEOS.find((v) => v.id === id) ?? null;
// La guía que amplía cada video.
const GUIA = { 'futbol-90': ['/guias/que-significa-1x2', 'Qué significa 1X2'], 'futbol-empate': ['/guias/doble-oportunidad', 'Doble oportunidad y empate no válido'], 'futbol-goles': ['/guias/mas-de-2-5-goles', 'Más y menos de 2.5 goles'],
  'basket-linea': ['/jugadores/nba', 'Lo que esperamos hoy de cada jugador de la NBA'], 'basket-racha': ['/guias/vale-la-pena', 'Cómo saber si una apuesta vale la pena'], 'basket-minutos': ['/jugadores/nba', 'Lo que esperamos hoy de cada jugador de la NBA'],
  'tenis-superficie': ['/pronosticos/tenis', 'Pronósticos de tenis para hoy'], 'tenis-retiro': ['/guias/tipos-de-apuestas', 'Los tipos de apuestas, con ejemplos'], 'tenis-cuota': ['/guias/que-es-una-cuota', 'Qué es una cuota'] };

const CSS = `.pelis { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); }
.pelis a { display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 4px 16px; align-items: center; height: 100%; padding: 12px; border-radius: 20px; background: var(--panel); color: inherit; text-decoration: none; }
.pelis a:hover { background: var(--panel2); } .pelis img { width: 78px; height: auto; border-radius: 12px; display: block; } .pelis div { display: grid; gap: 4px; }
.pelis h3 { text-wrap: balance; } .pelis p { font-size: 15px; line-height: 1.4; color: var(--muted); }
.cine { display: grid; gap: 28px; align-items: start; } .cine video { width: min(100%, 340px); aspect-ratio: 9 / 16; height: auto; border-radius: 28px; background: #000; display: block; margin-inline: auto; }
.cine > div { display: grid; gap: 32px; } .opciones { display: grid; gap: 8px; max-width: 68ch; } .opciones li { padding: 14px 18px; border-radius: 16px; background: var(--panel); }
details { max-width: 68ch; } summary { min-height: 48px; display: flex; align-items: center; font-weight: 700; color: var(--teal); cursor: pointer; }
@media (min-width: 760px) { .cine { grid-template-columns: 340px minmax(0, 1fr); gap: 48px; } .cine video { margin: 0; } }`;

const tarjetas = (vs) => h`<ul class="pelis">${vs.map((v) => h`<li><a href="${rutaVideo(v)}"><img src="${v.portada}" width="720" height="1280" alt="" loading="lazy" decoding="async"><div><h3>${v.titulo}</h3><p>${v.resumen}</p></div></a></li>`)}</ul>`;
const ficha = (v) => ({ '@type': 'VideoObject', '@id': `${sitio()}${rutaVideo(v)}#video`, name: v.titulo, description: v.resumen, thumbnailUrl: [sitio() + v.portada], contentUrl: sitio() + v.archivo, uploadDate: SUBIDO[v.id] ?? SUBIDO.default,
  duration: `PT${v.segundos}S`, transcript: v.texto, inLanguage: 'es-CO', width: 720, height: 1280, isAccessibleForFree: true, publisher: { '@id': ORGANIZACION()['@id'] } });

export function paginaVideo(v) {
  const dep = DEPORTES[DE[v.deporte]], [ruta, texto] = GUIA[v.id] ?? [rutaDeporte(v.deporte), dep.titulo], q = v.pregunta, letra = (i) => 'ABC'[i];
  return pagina({ ruta: rutaVideo(v), css: CSS, titulo: `${v.titulo} (video) | ${NOMBRE}`, aqui: v.titulo, migas: [['/videos', 'Videos']], ld: [ficha(v)],
    descripcion: `Video de ${v.segundos} segundos. ${v.resumen}`,
    cuerpo: h`<div class="entrada"><h1>${v.titulo}</h1><p>${v.resumen}</p></div>
<div class="cine"><video controls playsinline preload="metadata" poster="${v.portada}" width="720" height="1280" aria-label="${v.titulo}"><source src="${v.archivo}" type="video/mp4"></video>
<div><section class="tramo"><h2>Lo que dice el video</h2><p class="texto">${v.texto}</p><p class="texto">Para seguir: <a href="${ruta}">${texto}</a>.</p></section>
<section class="tramo"><h2>¿Lo entendiste?</h2><p class="texto">${q.texto}</p><ol class="opciones">${q.opciones.map((o, i) => h`<li><b>${letra(i)}.</b> ${o}</li>`)}</ol><details><summary>Ver la respuesta</summary><p><b>${letra(q.correcta)}. ${q.opciones[q.correcta]}.</b> ${q.porque}</p></details></section></div></div>
<section class="tramo"><h2>Otros videos de ${dep.nombre}</h2>${tarjetas(VIDEOS.filter((x) => x.deporte === v.deporte && x.id !== v.id))}<p><a href="/videos">Ver todos los videos</a></p></section>` });
}
export const paginaVideos = () => pagina({ ruta: '/videos', css: CSS, titulo: `Videos cortos para entender las apuestas deportivas | ${NOMBRE}`, aqui: 'Videos',
  descripcion: `${VIDEOS.length} videos de menos de 30 segundos sobre fútbol, baloncesto y tenis: qué es una línea, qué significa más de 2,5 goles, qué pasa si un tenista se retira.`,
  cuerpo: h`<div class="entrada"><h1>Una duda de apuestas en menos de 30 segundos</h1><p>Videos cortos hechos por nosotros. Cada uno trae el texto de lo que dice y una pregunta para que compruebes si te quedó claro.</p></div>
${Object.keys(DE).map((d) => h`<section class="tramo"><h2>${mayus(DEPORTES[d].nombre)}</h2>${tarjetas(VIDEOS.filter((v) => v.deporte === d))}</section>`)}` });

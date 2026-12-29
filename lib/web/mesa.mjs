// /jugador/<nombre>-ligapro-<id>: los partidos de un jugador de tenis de mesa y lo que le sigue (lib/app2/mesa.mjs).
import { ligaPorId, rutaDeporte, rutaMesa, rutaPartido } from './ligas.mjs';
import { preguntas } from './partidos.mjs';
import { fechaCorta, fechaLarga, h, hora, NOMBRE, ORGANIZACION, pagina, pct, preguntasLd, sitio } from './plantilla.mjs';

export const INDEXA = 10; // con menos partidos la página no dice casi nada: no se le muestra a los buscadores
/** j: lo de /api/app/mesa?jugador=<id>. */
export function paginaMesa({ j, now }) {
  const liga = ligaPorId('ligapro'), ruta = rutaMesa(j), diez = j.partidos.slice(0, 10), g = diez.filter((p) => p.gano).length, sigue = j.sigue.filter((x) => Date.parse(x.inicio) > now), px = sigue[0];
  const rival = (x) => (x.local.id === j.id ? x.visitante : x.local), da = (x) => (x.local.id === j.id ? x.gana?.local : x.gana?.visitante), cuando = (x) => `${fechaLarga(x.inicio)} a las ${hora(x.inicio)}`;
  const balance = j.jugados ? `Ha ganado ${j.ganados} de ${j.jugados} partidos desde el ${fechaLarga(j.desde)}, cuando empezamos a guardarlos.` : 'Todavía no hemos guardado partidos terminados suyos.';
  const ps1 = [...(j.jugados ? [[`¿Cuántos partidos ha ganado ${j.nombre}?`, balance]] : []), ...(px ? [[`¿Cuándo juega ${j.nombre}?`, `El ${cuando(px)}, hora de Colombia, contra ${rival(px).nombre}.${da(px) != null ? ` Según los precios de las casas, gana con un ${pct(da(px))}. No es una garantía.` : ''}`]] : [])];
  return pagina({ ruta, app: `/#mesa-${j.id}`, indexar: j.jugados >= INDEXA, titulo: `${j.nombre}: resultados y próximo partido | ${NOMBRE}`, aqui: j.nombre,
    migas: [['/pronosticos', 'Pronósticos'], [rutaDeporte('mesa'), 'Tenis de mesa'], [liga.ruta, liga.nombre]],
    descripcion: `${j.nombre}, tenis de mesa (${liga.nombre}). ${j.jugados ? `Ganó ${j.ganados} de ${j.jugados} partidos. ` : ''}Sus últimos resultados${px ? `, y su próximo partido contra ${rival(px).nombre}` : ''}.`,
    ld: [...(ps1.length ? [preguntasLd(ps1)] : []), { '@type': 'ProfilePage', url: sitio() + ruta, publisher: { '@id': ORGANIZACION()['@id'] }, mainEntity: { '@type': 'Person', name: j.nombre, jobTitle: 'Jugador de tenis de mesa' } }],
    cuerpo: h`<div class="entrada"><h1>${j.nombre}: resultados de tenis de mesa</h1><p>Juega en la ${liga.nombre}, de República Checa. ${balance}${j.jugados > 0 && j.jugados < INDEXA && ' Son pocos para decir qué tan bueno es.'}</p></div>
${sigue.length > 0 && h`<section class="tramo"><h2>Lo que le sigue</h2><ul class="partidos">${sigue.map((x) => h`<li><a class="mesa" href="${rutaPartido(x)}"><h3>${x.local.corto} vs. ${x.visitante.corto}</h3><span class="hora"><time datetime="${x.inicio}">${fechaCorta(x.inicio)}, ${hora(x.inicio)}</time></span><span class="dicho">${da(x) != null ? `${j.corto} gana, según las casas` : 'Todavía sin precio leído'}</span>${da(x) != null && h`<span class="cifra num">${pct(da(x))}</span>`}</a></li>`)}</ul></section>`}
${diez.length > 0 && h`<section class="tramo"><h2>Sus últimos ${diez.length} partidos</h2><p class="texto">Ganó ${g} de ${diez.length}. Lo que ya pasó no dice cómo sale el siguiente.</p><div class="cuadro"><table><thead><tr><th scope="col">Rival</th><th scope="col">Fecha</th><th scope="col" class="num">Sets</th></tr></thead><tbody>${diez.map((p) => h`<tr><th scope="row"><a href="${rutaMesa(p.rival)}">${p.rival.nombre}</a></th><td><time datetime="${p.fecha}">${fechaCorta(p.fecha)}</time></td><td class="num">${p.gano ? 'Ganó' : 'Perdió'} ${p.sets.join('–')}</td></tr>`)}</tbody></table></div></section>`}
${ps1.length > 0 && preguntas(ps1)}
<section class="tramo"><h2>Para seguir</h2><nav class="filtros" aria-label="Relacionado"><a href="${liga.ruta}">Pronósticos de la ${liga.nombre}</a><a href="${rutaDeporte('mesa')}">Todo el tenis de mesa</a></nav></section>` });
}

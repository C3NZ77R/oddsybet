// /pronosticos/ambos-marcan y /pronosticos/mas-de-2-5-goles: un solo mercado, todos los partidos de fútbol por jugar. Los
// números son los de la página de cada partido (GET /api/app/goles); aquí no se recomienda ninguno.
import { cuota, diaISO, fechaCorta, fechaLarga, h, lista, NOMBRE, pagina, pct, preguntasLd } from './plantilla.mjs';
import { caida, listaPartidos, preguntas, vacio } from './partidos.mjs';
import { rutaDeporte } from './ligas.mjs';

export const MERCADOS = {
  'ambos-marcan': { campo: 'marcan', nombre: 'Ambos marcan', titulo: 'Ambos marcan hoy', guia: ['/guias/ambos-marcan', 'Qué significa ambos marcan'], si: 'que marquen los dos', no: 'que alguno se quede en cero',
    descripcion: 'Qué tan probable es que marquen los dos equipos', entrada: 'Qué tan probable es que los dos equipos hagan al menos un gol en los partidos de fútbol de hoy y los próximos días.',
    como: 'Calculamos cuántos goles puede hacer cada equipo, con sus resultados de la temporada y la ventaja de jugar en casa, y de ahí qué tan probable es que cada uno haga al menos uno. Después lo cruzamos con los precios del mercado sin la ganancia de la casa.',
    ojo: 'Que un partido tenga muchos goles no quiere decir que marquen los dos: un favorito muy fuerte puede ganar 3-0.' },
  'mas-de-2-5-goles': { campo: 'mas25', nombre: 'Más de 2.5 goles', titulo: 'Más de 2.5 goles hoy', guia: ['/guias/mas-de-2-5-goles', 'Qué significa más de 2.5 goles'], si: 'que haya 3 goles o más', no: 'que haya 2 goles o menos',
    descripcion: 'Qué tan probable es que haya 3 goles o más', entrada: 'Qué tan probable es que haya 3 goles o más, sumando los de los dos equipos, en los partidos de fútbol de hoy y los próximos días.',
    como: 'Calculamos cuántos goles puede hacer cada equipo, con sus resultados de la temporada y la ventaja de jugar en casa, y de ahí la probabilidad de cada marcador. Sumamos los de 3 goles o más y lo cruzamos con los precios del mercado sin la ganancia de la casa.',
    ojo: 'Los últimos partidos engañan: tres goleadas seguidas suelen estar ya contadas en la cuota.' },
};
export const rutaMercado = (k) => `/pronosticos/${k}`;
export const NAV_GOLES = Object.entries(MERCADOS).map(([k, m]) => [rutaMercado(k), m.nombre]);
const vale = (p) => cuota(1 / p);

/** datos: lo de /api/app/goles, o null si no cargó. */
export function paginaMercado({ clave, datos, now }) {
  const m = MERCADOS[clave], ps = (datos?.partidos ?? []).filter((p) => p[m.campo] != null && Date.parse(p.inicio) > now), alto = [...ps].sort((a, b) => b[m.campo] - a[m.campo])[0];
  const duelo = (p) => `${p.local.corto} vs. ${p.visitante.corto}`, ligas = [...new Set(ps.map((p) => p.ligaNombre))], otro = NAV_GOLES.find(([r]) => r !== rutaMercado(clave));
  const hoy = new Date(now).toISOString(), falta = ps.length > 0 && !ps.some((p) => diaISO(p.inicio) === diaISO(hoy));
  const ps1 = [...(alto ? [[`¿En qué partido es más probable ${m.si}?`, `De los que vienen, en ${duelo(alto)} (${alto.ligaNombre}): ${pct(alto[m.campo])}, que equivale a una cuota de ${vale(alto[m.campo])}. Es nuestra estimación, no una garantía.`]] : []),
    ['¿Desde qué cuota vale la pena?', `Desde un 5 % por encima de la cuota justa, porque nos podemos equivocar. Si la cuota justa es ${alto ? vale(alto[m.campo]) : '1.80'}, desde ${cuota(1.05 * (alto ? 1 / alto[m.campo] : 1.8))}.`]];
  return pagina({ ruta: rutaMercado(clave), titulo: `${m.titulo}, ${fechaCorta(hoy)}: probabilidades | ${NOMBRE}`, aqui: m.nombre, migas: [['/pronosticos', 'Pronósticos'], [rutaDeporte('futbol'), 'Fútbol']], ld: [preguntasLd(ps1)],
    descripcion: `${m.descripcion}${ps.length ? ` en ${ps.length} ${ps.length === 1 ? 'partido' : 'partidos'} de ${lista(ligas.slice(0, 3))}` : ' en cada partido de fútbol de hoy y los próximos días'}, y la cuota justa de cada uno. Gratis y sin cuenta.`,
    cuerpo: h`<div class="entrada"><h1>${m.titulo}</h1><p>${m.entrada}${falta && h` <b>Hoy ya no queda ninguno: los próximos son el ${fechaLarga(ps[0].inicio)}.</b>`}</p></div>
${!datos ? caida : ps.length ? [...listaPartidos(ps, now, { dato: (p) => ({ p: p[m.campo], dicho: `Cuota justa ${vale(p[m.campo])}` }) }), h`<p class="mudo texto">El porcentaje es nuestra estimación de ${m.si}. Lo que falta para 100 es ${m.no}. Por debajo del 50 %, lo segundo es más probable.</p>`] : vacio('fútbol', datos.proximo)}
<section class="tramo"><h2>Cómo lo calculamos</h2><p class="texto">${m.como}</p><p class="texto">${m.ojo}</p></section>
${preguntas(ps1)}
<section class="tramo"><h2>Para seguir</h2><nav class="filtros" aria-label="Relacionado"><a href="${m.guia[0]}">${m.guia[1]}</a><a href="${otro[0]}">${otro[1]}</a><a href="${rutaDeporte('futbol')}">Quién gana hoy en fútbol</a><a href="/calculadora-de-apuestas">Calculadora de combinadas</a></nav></section>` });
}

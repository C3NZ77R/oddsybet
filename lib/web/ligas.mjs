// Las direcciones de cada deporte y cada liga, con el texto fijo de su página. Solo hechos que no cambian de una temporada a
// otra: lo que cambia (partidos, aciertos) sale de los datos. Cambiar un slug rompe lo que Google ya guardó: no se tocan.
import { LEAGUES } from '../../public/leagues.js';
import { deporteDe } from '../app2/comun.mjs';

export const DEPORTES = {
  futbol: { slug: 'futbol', nombre: 'fútbol', clase: 'futbol', titulo: 'Pronósticos de fútbol para hoy',
    texto: 'Para cada partido calculamos cuántos goles puede hacer cada equipo, con sus resultados de la temporada y la ventaja de jugar en casa, y lo cruzamos con los precios del mercado sin la ganancia de la casa. De ahí salen quién gana, si hay empate, cuántos goles y si marcan los dos.',
    ojo: 'En fútbol el empate pesa: el favorito de un partido parejo suele estar por debajo del 50 %. Por eso una jugada como «no pierde» puede ser mucho más probable que «gana».' },
  basket: { slug: 'baloncesto', nombre: 'baloncesto', clase: 'basket', titulo: 'Pronósticos de baloncesto y NBA para hoy',
    texto: 'Medimos la fuerza de cada equipo con sus resultados de la temporada, sumamos la ventaja de jugar en casa y, en la NBA, restamos lo que pesan los jugadores que están de baja. El resultado es la probabilidad de ganar, el hándicap y el total de puntos.',
    ojo: 'En baloncesto no hay empate, y una baja de última hora cambia todo. Mira la lista de lesionados antes de decidir: a veces se confirma minutos antes del partido.',
    // Las bajas solo se restan en la NBA (lib/absences.mjs): las demás ligas de baloncesto lo dicen, y no hablan de otra liga.
    sinBajas: ['Medimos la fuerza de cada equipo con sus resultados de la temporada y sumamos la ventaja de jugar en casa. El resultado es la probabilidad de ganar, el hándicap y el total de puntos.',
      'En baloncesto no hay empate, y una baja de última hora cambia todo. En esta liga nuestro cálculo no resta las bajas: mira quién está lesionado antes de decidir.'] },
  tenis: { slug: 'tenis', nombre: 'tenis', clase: 'tenis', titulo: 'Pronósticos de tenis para hoy',
    texto: 'Cada tenista tiene una fuerza distinta en cemento, arcilla y césped, que sube o baja con cada resultado. Comparamos la de los dos en la superficie del torneo para saber quién gana, en cuántos sets y con cuántos juegos.',
    ojo: 'El ranking no lo dice todo: un jugador del puesto 60 puede ser favorito en arcilla contra uno del 30 que gana casi siempre en cemento.' },
  mesa: { slug: 'tenis-de-mesa', nombre: 'tenis de mesa', clase: 'mesa', titulo: 'Pronósticos de tenis de mesa para hoy',
    texto: 'Tomamos lo que pagan varias casas de apuestas por cada jugador, le quitamos la parte que se ganan ellas y queda la probabilidad de cada uno. De ahí sale también en cuántos sets puede terminar. En este deporte no tenemos un cálculo propio: son los precios del mercado, dichos en porcentaje.',
    ojo: 'Son partidos cortos y parejos: el favorito casi nunca pasa del 65 %. Como el porcentaje sale de los mismos precios, no sirve para encontrar una casa equivocada; sirve para saber cuánto te están cobrando.' },
};

// slug, cómo se le dice en un título y el texto propio
const L = {
  epl: ['premier-league', 'Premier League', 'La Premier League la juegan 20 equipos de Inglaterra, todos contra todos, ida y vuelta: 38 fechas entre agosto y mayo. En diciembre casi no para, así que el cansancio y las rotaciones cuentan más que en el resto del año.'],
  laliga: ['laliga', 'LaLiga', 'LaLiga es la primera división de España: 20 equipos y 38 jornadas entre agosto y mayo. Hay mucha distancia entre los de arriba y el resto, y eso se nota en las cuotas: ganar con el favorito suele pagar poco.'],
  ucl: ['champions-league', 'Champions League', 'En la Champions League cada club juega ocho partidos distintos en la fase de liga y después vienen las eliminatorias de ida y vuelta, hasta una final a un solo partido. Se cruzan equipos de ligas distintas, así que comparar su fuerza es más difícil que en un torneo local.'],
  colombia: ['liga-betplay', 'Liga BetPlay', 'La Liga BetPlay es la primera división del fútbol colombiano. Tiene dos torneos al año, cada uno con su campeón. La altura de Bogotá, Tunja o Pasto y los viajes largos hacen que jugar en casa pese bastante.'],
  libertadores: ['copa-libertadores', 'Copa Libertadores', 'La Copa Libertadores reúne a los mejores clubes de Suramérica: fase de grupos, eliminatorias de ida y vuelta y una final a un solo partido. La altura y los viajes pesan como en pocos torneos.'],
  sudamericana: ['copa-sudamericana', 'Copa Sudamericana', 'La Copa Sudamericana es el segundo torneo de clubes de Suramérica. Se juega con fase de grupos y eliminatorias de ida y vuelta, y la final es a un solo partido.'],
  europa: ['europa-league', 'Europa League', 'La Europa League es el segundo torneo de clubes de Europa: ocho partidos en la fase de liga y después eliminatorias. Muchos equipos rotan porque juegan entre semana y el fin de semana vuelven a su liga.'],
  seriea: ['serie-a', 'Serie A', 'La Serie A es la primera división de Italia: 20 equipos y 38 fechas entre agosto y mayo.'],
  bundesliga: ['bundesliga', 'Bundesliga', 'La Bundesliga es la primera división de Alemania: 18 equipos y 34 fechas entre agosto y mayo, con una pausa en invierno.'],
  ligue1: ['ligue-1', 'Ligue 1', 'La Ligue 1 es la primera división de Francia: 18 equipos y 34 fechas entre agosto y mayo.'],
  copadelrey: ['copa-del-rey', 'Copa del Rey', 'La Copa del Rey cruza a los grandes de España con equipos de categorías inferiores, casi siempre a partido único. De los equipos pequeños hay menos datos, así que nuestro cálculo es menos firme que en LaLiga.'],
  copacolombia: ['copa-colombia', 'Copa Colombia', 'La Copa Colombia enfrenta a equipos de la primera y la segunda división. De los de segunda tenemos menos datos: toma nuestro cálculo con más cuidado que en la Liga BetPlay.'],
  nba: ['nba', 'NBA', 'La NBA tiene 30 equipos que juegan 82 partidos cada uno entre octubre y abril, y después los playoffs. Hay partidos casi todos los días, con equipos que juegan dos noches seguidas, y una estrella que descansa cambia el pronóstico.'],
  wnba: ['wnba', 'WNBA', 'La WNBA es la principal liga femenina de baloncesto de Norteamérica. Se juega a mitad de año, y los partidos son de cuatro cuartos de 10 minutos.'],
  euroliga: ['euroliga', 'Euroliga', 'La Euroliga es el torneo de clubes más fuerte de Europa en baloncesto. Los partidos duran 40 minutos, no 48 como en la NBA, así que los totales de puntos son bastante más bajos.'],
  eurocup: ['eurocup', 'EuroCup', 'La EuroCup es el segundo torneo de clubes de Europa en baloncesto, detrás de la Euroliga, con partidos de 40 minutos.'],
  atp: ['atp', 'ATP', 'El circuito ATP es el principal del tenis masculino. Casi todos los torneos son al mejor de tres sets; los cuatro Grand Slam, al mejor de cinco, y ahí el favorito tiene más tiempo para imponerse.'],
  wta: ['wta', 'WTA', 'El circuito WTA es el principal del tenis femenino. Los partidos son al mejor de tres sets, también en los Grand Slam: con menos sets, al favorito le queda menos margen para reponerse de un mal rato.'],
  challenger: ['challenger', 'ATP Challenger', 'El circuito Challenger es el escalón anterior al ATP: jóvenes que suben y veteranos que vuelven. Hay partidos casi todas las semanas del año y las cuotas cambian rápido, porque de muchos jugadores se sabe poco.'],
  wta125: ['wta-125', 'WTA 125', 'Los torneos WTA 125 son el escalón anterior al circuito principal femenino.'],
  ligapro: ['czech-liga-pro', 'Czech Liga Pro', 'La Czech Liga Pro es una liga de tenis de mesa de República Checa. Se juega casi todos los días del año y a casi toda hora, al mejor de cinco sets, y un mismo jugador puede tener varios partidos el mismo día.'],
};
// Una liga nueva sin su entrada en L queda sin página (la prueba test/web.test.mjs lo dice), pero no tumba el servidor.
export const LIGAS = LEAGUES.filter((l) => L[l.id]).map((l) => { const [slug, nombre, texto] = L[l.id]; return { id: l.id, slug, nombre, texto, deporte: deporteDe(l.id), ruta: `/pronosticos/${slug}` }; });
/** Cómo se calcula una liga y qué cuidar → [texto, ojo]. */
export const comoSeCalcula = (liga) => { const d = DEPORTES[liga.deporte]; return liga.id !== 'nba' && d.sinBajas ? d.sinBajas : [d.texto, d.ojo]; };
export const ligaPorId = (id) => LIGAS.find((l) => l.id === id) ?? null;
export const ligaPorSlug = (slug) => LIGAS.find((l) => l.slug === slug) ?? null;
export const deportePorSlug = (slug) => Object.entries(DEPORTES).find(([, d]) => d.slug === slug)?.[0] ?? null;
export const rutaDeporte = (d) => `/pronosticos/${DEPORTES[d].slug}`;
/** «Coventry City», «Atlético-MG» → «coventry-city-vs-atletico-mg»: para que la dirección diga de qué es. */
export const slug = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'equipo';
export const rutaPartido = (p) => `/partido/${slug(p.local.nombre)}-vs-${slug(p.visitante.nombre)}-${p.clave}`;
/** La página de un jugador de tenis de mesa. */
export const rutaMesa = (j) => `/jugador/${slug(j.nombre)}-ligapro-${j.id}`;

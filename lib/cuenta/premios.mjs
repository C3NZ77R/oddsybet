// La economía de las gemas, en un solo sitio. Las gemas no son dinero: no se compran, no se cambian por plata, no se
// pasan a otra cuenta y no dan ninguna apuesta gratis; solo abren la jugada estrella (un análisis).
export const PREMIOS = Object.freeze({
  bienvenida: 40, // alcanza para la primera estrella
  visita: 5, // una vez al día
  video: 10, // cada video, una vez al día
  videosPorDia: 5,
  anuncio: 30, // un anuncio de otra empresa visto completo (lib/cuenta/anuncios.mjs)
  anunciosPorDia: 3, // pocos a propósito: que no canse
  acierto: 5, // cada predicción de quién gana que se cumple
  rachas: Object.freeze({ 3: 15, 5: 30, 10: 80 }), // al llegar a esa racha de aciertos seguidos
});
export const COSTO_ESTRELLA = 40; // si la estrella falla o se anula, vuelven
export const PREDICCIONES_POR_DIA = 20; // partidos nuevos por día: elegir de verdad, no marcar toda la cartelera
export const VISTO_MINIMO = 0.9; // parte del video que debe pasar, medida en el servidor, antes de contestar

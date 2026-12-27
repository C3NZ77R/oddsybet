// Videos cortos propios de Oddsy (se rehacen con scripts/videos/render.mjs). Sin dependencias: sirve en servidor y navegador.
// segundos = duración real del archivo redondeada hacia abajo. pregunta.correcta = índice de la opción correcta.
// texto = todo lo que dice el video, para quien no puede verlo: si cambia una escena, cambia aquí también.
const video = (id, deporte, segundos, titulo, resumen, texto, pregunta) => ({ id, titulo, resumen, texto, deporte, segundos, archivo: `/v2/video/${id}.mp4`, portada: `/v2/video/${id}.jpg`, pregunta });

export const VIDEOS = [
  video('futbol-90', 'futbol', 23, 'En fútbol, la apuesta es a 90 minutos', 'Un gol en la prórroga no te hace cobrar: la apuesta normal se cierra a los 90 minutos más la reposición.', 
    'Minuto 118, el partido va empatado y tu equipo mete gol en la última jugada: habías apostado a que ganaba, pero no cobras. Tu apuesta dura 90 minutos más la reposición; la prórroga y los penales no cuentan, así que para tu apuesta el partido acabó 1–1, empate. Si quieres que cuente todo, busca otro mercado, como «Se clasifica» o «Gana la copa»: ahí sí valen prórroga y penales.', {
    texto: 'Tu equipo empata a los 90 y gana en la prórroga. Apostaste a que ganaba. ¿Qué pasa?',
    opciones: ['Cobras, porque al final ganó', 'No cobras: para tu apuesta fue empate', 'Te devuelven la plata'], correcta: 1,
    porque: 'La apuesta a ganador se cierra a los 90 minutos más la reposición. La prórroga y los penales no cuentan, salvo que el mercado diga otra cosa, como «Se clasifica».' }),
  video('futbol-empate', 'futbol', 25, 'El empate también juega', 'Un partido tiene tres finales, por eso el favorito gana menos de lo que uno cree.', 
    'Un partido tiene tres finales: gana el local (1), empatan (X) o gana la visita (2). Por ejemplo, un favorito claro, en 100 partidos, gana 50, empata 27 y pierde 23: la mitad de las veces no gana. Con «empate no válido», si gana cobras, si empata te devuelven la plata y si pierde pierdes; como cubre el empate, paga menos. Favorito no quiere decir ganador: apuesta solo lo que puedes perder.', {
    texto: 'Con «empate no válido», ¿qué pasa si el partido queda empatado?',
    opciones: ['Pierdes la apuesta', 'Cobras la mitad', 'Te devuelven la plata'], correcta: 2,
    porque: 'El empate anula la apuesta y recuperas lo que pusiste. Como te cubre ese final, paga menos.' }),
  video('futbol-goles', 'futbol', 24, 'Más de 2,5 goles: qué significa', 'El medio gol es una raya: con 3 goles o más gana el Más, con 2 o menos gana el Menos.', 
    'Nadie mete medio gol: el 2,5 es una raya. Con 2 goles no pasa y gana el Menos; con 3 pasa y gana el Más, y se suman los goles de los dos equipos, así que un 2–1 son 3. Si la raya fuera 2 en punto y hubiera 2 goles, quedarían iguales y te devolverían la plata; el medio gol evita ese empate y siempre gana uno de los dos. Más de 2,5 es 3 goles o más; menos de 2,5 es 2 o menos.', {
    texto: 'Apostaste a más de 2,5 goles y el partido quedó 2–1. ¿Qué pasó?',
    opciones: ['Ganaste: se suman y son 3', 'Perdiste: ninguno metió 3', 'Quedó empatada la apuesta'], correcta: 0,
    porque: 'Se suman los goles de los dos equipos: 2 + 1 son 3, y 3 pasa la raya de 2,5.' }),
  video('basket-linea', 'basket', 23, '¿Qué es una línea de puntos?', 'La línea es la raya que pone la casa: no importa si el jugador es bueno, importa si la pasa.', 
    'Un jugador lleva 20 puntos, mete un triple y llega a 23; su línea es 22,5, así que con 23 o más gana el Más y con 22 o menos gana el Menos. La casa pone la línea donde lo ve parejo: en el ejemplo, la pasó en 5 de 10 partidos. Si la baja a 18,5 es más fácil (9 de 10) y paga menos; si la sube a 27,5 es más difícil (2 de 10) y paga más. No es si juega bien, es si pasa la raya.', {
    texto: 'La línea de un jugador es 22,5 puntos y termina con 22. ¿Quién gana?',
    opciones: ['El Más', 'El Menos', 'Ninguno: es empate'], correcta: 1,
    porque: 'Con 22 no pasa la raya de 22,5. Para que gane el Más tiene que hacer 23 o más.' }),
  video('basket-racha', 'basket', 25, '9 de 10 no es 90 %', 'Lo medimos: después de cumplir 9 de 10, la siguiente se cumplió el 67 % de las veces, no el 90 %.', 
    'Un jugador pasó su línea en 9 de sus últimos 10 partidos: ¿la próxima sale 90 de cada 100? Lo medimos: en 708 casos con 9 de 10 cumplidas, la siguiente se cumplió el 67 %; y si pagaban 1.70 o más, el 54 %, casi cara o sello, en 1.126 casos con 8 o más de 10 cumplidas. Diez partidos son muy poquitos, porque en la NBA juegan 82, y la casa también ve esa racha. Una racha es pista, no promesa: apuesta solo lo que puedes perder.', {
    texto: 'Un jugador pasó su línea en 9 de sus últimos 10 partidos. Según lo que medimos, ¿qué tanto se cumple la siguiente?',
    opciones: ['El 90 % de las veces', 'El 67 % de las veces', 'Siempre'], correcta: 1,
    porque: 'En 708 casos con 9 de 10 cumplidas, la siguiente se cumplió el 67 %. Y con 8 o más de 10, cuando la cuota pagaba 1.70 o más, el 54 % en 1.126 casos.' }),
  video('basket-minutos', 'basket', 24, 'Los minutos mandan', 'Si falta un titular, sus minutos se reparten y cambian los números de todos los demás.', 
    'Hoy no juega el titular: ¿quién agarra sus minutos? Un equipo reparte 240 y, si sale uno, se mueven todos: en el ejemplo, el suplente pasa de 24 a 34 minutos y, al mismo ritmo, de 12 a 17 puntos. Cuando vuelve el titular le quitan esos minutos, y su promedio de ayer te engaña. Antes de apostar, mira quién falta hoy.', {
    texto: 'Hoy no juega un titular. ¿Qué pasa con sus minutos?',
    opciones: ['Se reparten entre los demás', 'Se pierden', 'El partido dura menos'], correcta: 0,
    porque: 'El equipo siempre reparte 240 minutos. Si uno falta, otros juegan más, y con más minutos suelen llegar más puntos.' }),
  video('tenis-superficie', 'tenis', 23, 'No es lo mismo arcilla que cemento', 'La misma bola pica distinto en cada cancha, y un mismo tenista puede ser otro según la superficie.', 
    'La misma bola cambia con la cancha: en arcilla frena y pica alto, con peloteos más largos; en cemento sale rápida y bajita, y el saque pesa más. Un tenista real, en 2025 y 2026, ganó 28 de 40 partidos en arcilla (70 de cada 100) y 22 de 49 en cemento (45 de cada 100). Mira cómo le va en esta superficie, no el promedio de todas.', {
    texto: '¿Qué hace la bola cuando pica en arcilla?',
    opciones: ['Sale más rápida y bajita', 'Hace lo mismo que en cemento', 'Frena y pica más alto'], correcta: 2,
    porque: 'En arcilla la bola frena y sube, y los peloteos se alargan. Por eso conviene mirar cómo le va al tenista en esa superficie.' }),
  video('tenis-retiro', 'tenis', 25, '¿Y si se retira?', 'Si un tenista se retira, por lo general se paga solo lo que ya quedó decidido y lo demás se anula.', 
    'Tu tenista va ganando 6–4 y 3–2, y el otro se retira. Lo que ya quedó decidido se paga: quién gana el set 1 o más de 8,5 juegos en el set 1. Lo que quedó a medias se anula y te devuelven la plata: quién gana el partido o si gana 2 sets a 0. Ojo, cada casa pone su regla y unas pagan el ganador con un set terminado: léela antes.', {
    texto: 'Un tenista se retira en el segundo set. ¿Qué pasa, por lo general, con la apuesta a quién ganaba el primer set?',
    opciones: ['Se paga: ya estaba decidida', 'Se anula', 'Se pierde siempre'], correcta: 0,
    porque: 'El primer set ya había terminado. Lo que quedó a medias se anula y te devuelven la plata, pero cada casa pone su regla: revísala antes.' }),
  video('tenis-cuota', 'tenis', 25, 'Lo que vale una cuota', 'Divide 1 por la probabilidad y sabrás cuánto debería pagar una cuota justa.', 
    'El sorteo del saque es cara o sello: mitad y mitad, 50 %. Lo justo es 1 dividido por la probabilidad, y 1 ÷ 0,50 da 2.00; si te pagan 1.80 es menos de lo que vale, y en 10 sorteos pones $100.000 y te vuelven más o menos $90.000. Lo más probable paga menos (80 % vale 1.25) y lo menos probable paga más (25 % vale 4.00). Primero mira cuánto vale y después lo que pagan, y apuesta solo lo que puedes perder.', {
    texto: 'Algo pasa la mitad de las veces y te pagan 1.80. ¿Está bien pago?',
    opciones: ['Sí, 1.80 es más de lo que vale', 'No, porque vale 2.00', 'Da igual lo que paguen'], correcta: 1,
    porque: '1 ÷ 0,50 da 2.00. Si te pagan 1.80, te pagan menos de lo que vale.' }),
];

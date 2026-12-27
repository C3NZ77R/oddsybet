// Ayuda de la app para el asistente. GUIDE va siempre en el contexto (responde lo básico sin gastar una ronda de
// herramienta) y HELP es el paso a paso de cada tema, que Gemini pide con app_help. Describe Oddsy 2.0: inicio en
// Mejores apuestas, «Mis apuestas» dentro del panel «Mis picks» y solo cuota decimal. Si una sección cambia, se
// corrige aquí: el asistente no sabe nada de la app fuera de este archivo.
import { LEAGUES } from '../public/leagues.js';

const SPORT = { soccer: 'fútbol', basketball: 'básquet', tennis: 'tenis' };
const leaguesText = () => Object.entries(SPORT).map(([s, name]) => `${name}: ${LEAGUES.filter((l) => l.sport === s).map((l) => `${l.title} (${l.id})`).join(', ')}`).join('; ');

export const guide = () => `GUÍA DE LA APP (Oddsy Bet, versión 2.0)
Ligas (id para los enlaces): ${leaguesText()}. Otros deportes no están en Oddsy.
Secciones, con su enlace (cambia nba por el id de la liga):
- Mejores apuestas [#/nba/picks]: la entrada de la app. Por partido de hoy a 2 días, las apuestas más probables con su probabilidad, cuota mínima y acierto histórico; arriba, el registro de Oddsy.
- Partidos [#/nba/games]: calendario y, al abrir un partido, todos sus mercados con probabilidad, cuota justa y cuota Oddsy.
- En vivo [#/nba/live]: partidos en juego con señales de ritmo y una calculadora para la línea en vivo de tu casa. Solo fútbol y básquet.
- Props [#/nba/props]: líneas de jugadores con su historial. Tendencias [#/nba/insights] y Populares [#/nba/popular] salen de ahí. Solo fútbol y básquet.
- Mis picks: el botón del boleto. Pestaña «Boleto» (lo que agregaste hoy) y pestaña «Mis apuestas» [#/mis-apuestas] (seguir apuestas hechas en tu casa, con avisos al celular; solo NBA).
- Tenis: Partidos y Mejores apuestas de cada circuito, Ranking ATP [#/tennis-rankings] y la ficha de cada jugador.
Términos:
- Probabilidad: la que calcula el modelo de Oddsy para esa apuesta.
- Cuota justa: 1 ÷ probabilidad. A 60 % es 1.67. Pagada ahí, a la larga ni ganas ni pierdes.
- Cuota mínima: la justa más 5 % de colchón por el error del modelo. A 60 % es 1.75. Apuesta solo si tu casa paga eso o más.
- Cuota Oddsy: la justa con 5 % de margen, como la pondría una casa. A 60 % es 1.58. Oddsy no recibe apuestas: es una referencia.
- ★ Pick del partido: la apuesta más probable de ese partido. Es la que se guarda en el registro.
- Se cumplió / acierto histórico: de las veces que Oddsy dio ese tipo de pick con una probabilidad parecida, cuántas salieron.
- Registro de Oddsy: cada ★ se guarda antes del partido y se cierra con el resultado real (ganada, perdida o anulada). Muestra ayer, 7 y 30 días, y lo que Oddsy prometía contra lo que salió.
- Betano y ventaja: cuando Oddsy leyó la cuota de Betano, muestra la ventaja = probabilidad × cuota − 1. Positiva: paga más que la justa. «Sin valor»: paga menos. «Por verificar»: ventaja de más de 25 %, casi siempre un mal emparejamiento.
- Todas las cuotas son decimales (1.85). Una americana se convierte: +150 es 2.50 y −110 es 1.91.`;

export const HELP = {
  secciones: `Oddsy tiene estas secciones (en el celular, en la barra de abajo; en el computador, a la izquierda). Arriba eliges la liga.
1. Mejores apuestas: la entrada. Tarjetas por partido con los picks de hoy a 2 días.
2. Partidos: calendario; al tocar un partido salen todos sus mercados.
3. En vivo: partidos en juego con señales y calculadora (fútbol y básquet).
4. Props: líneas de jugadores (fútbol y básquet). Tendencias y Populares muestran rachas y lo más visto.
5. Mis picks (botón del boleto): pestaña «Boleto» y pestaña «Mis apuestas».
El asistente (este chat) está en el botón flotante y sigue abierto al cambiar de sección.`,
  mejores_apuestas: `Mejores apuestas es la entrada de la app [#/nba/picks].
- Una tarjeta por partido de hoy a 2 días, con los dos equipos o jugadores, la hora y la liga.
- Cada pick trae su probabilidad (la barra), la cuota mínima y el acierto histórico de ese tipo de pick.
- El pick resaltado con ★ es el pick del partido: el más probable, y el que cuenta en el registro.
- Solo salen apuestas con probabilidad de 50 % o más y que paguen al menos 1.25.
- Si Oddsy leyó Betano, aparece su cuota y la ventaja. «Errores de cuota en Betano» lista lo que Betano paga a la cuota mínima o más.
- Arriba está el registro de Oddsy y el botón «Compartir picks por WhatsApp».
Cómo usarla: mira la cuota de tu casa para ese pick. Si paga la cuota mínima o más, tiene sentido; si paga menos, déjalo pasar aunque la probabilidad sea alta.`,
  cuotas: `Cómo leer las cuotas de Oddsy (siempre decimales):
- Probabilidad: la del modelo para esa apuesta.
- Cuota justa = 1 ÷ probabilidad. Ejemplo: 60 % → 1.67.
- Cuota mínima = la justa más 5 % de colchón. Ejemplo: 60 % → 1.75. Si tu casa paga menos, no vale la pena.
- Cuota Oddsy = la justa con 5 % de margen (60 % → 1.58). Es una referencia de precio: Oddsy no recibe apuestas.
- Ventaja contra una casa = probabilidad × cuota − 1. A 60 % y cuota 1.85: 0.60 × 1.85 − 1 = +11 %.
- Cuota combinada del boleto: el producto de las cuotas. Es una referencia: picks del mismo partido se influyen y cada casa combina a su manera.
Una cuota americana se pasa a decimal así: positiva, 1 + cuota ÷ 100 (+150 → 2.50); negativa, 1 + 100 ÷ cuota sin el signo (−110 → 1.91).`,
  registro: `El registro de Oddsy está arriba de Mejores apuestas, por liga.
- Cada pick del partido (★) se guarda desde 3 horas antes del inicio y no se toca después.
- Al terminar, se cierra con el resultado de ESPN: ganada ✓, perdida ✗ o anulada ↺ (aplazado, retiro en tenis, prórroga en fútbol porque los mercados son a 90 minutos, o quedó justo en la línea).
- Muestra el último día cerrado («Ayer · 7 de 12»), los últimos 7 y 30 días, y lo que Oddsy prometía contra lo que salió.
- «Cómo aprende Oddsy» abre la tabla por mercado y el estado del ajuste aprendido.
- En cada pick perdido dice si fue por poco o lejos.
Nadie lo edita a mano: lo arma el servidor solo.`,
  betano: `Oddsy compara sus probabilidades con las cuotas de Betano Colombia.
- En Mejores apuestas y en el detalle de un partido aparece «Betano 1.85 · +6 %»: la cuota que leyó Oddsy y la ventaja a esa cuota.
- Ventaja positiva: Betano paga más que la cuota justa. «Sin valor»: paga menos de lo justo. «Por verificar»: ventaja de más de 25 %, casi siempre partidos mal emparejados.
- La lectura dice hace cuánto se hizo («Líneas confirmadas en Betano hace 20 minutos»). Revisa la cuota en Betano antes de apostar: pudo cambiar.
- En Props de la NBA puedes traer tus propias líneas con el marcador «Oddsy ← Betano»: Props → filtro «Betano» → sigue los pasos para guardarlo en tus favoritos y ábrelo estando en betano.co. No funciona dentro de la app de Betano.
Oddsy no es de Betano ni recibe apuestas.`,
  mis_apuestas: `«Mis apuestas» sigue las apuestas que hiciste en tu casa y te avisa cómo van. Está en el panel «Mis picks», pestaña «Mis apuestas» [#/mis-apuestas]. Por ahora solo NBA.
1. Activa los avisos (botón «Activar avisos»).
2. Registra la apuesta: sube la foto del ticket o pega su texto y la IA lo lee, o llénala a mano (partido, mercado, jugador, línea y cuota).
3. Revisa lo que leyó, corrige si hace falta y confirma.
4. En «Apuestas que sigues» ves el avance de cada selección. Los avisos llegan aunque Oddsy esté cerrado.
Mercados que sigue: ganador, hándicap, total de puntos y props de jugador. Lo que no es de la NBA se muestra sin seguir.
En Android también puedes compartir el pantallazo del ticket hacia Oddsy desde la galería.`,
  avisos: `Los avisos son para el celular y se activan en Mis picks → «Mis apuestas» [#/mis-apuestas] → «Activar avisos».
- Android: abre Oddsy en Chrome (o la app instalada), toca «Activar avisos» y acepta el permiso.
- iPhone (iOS 16.4 o más nuevo): primero instala Oddsy. En Safari toca Compartir (el cuadro con la flecha) → «Agregar a inicio». Abre Oddsy desde el ícono nuevo, vuelve a «Mis apuestas» y toca «Activar avisos».
- Si dice que están bloqueados: ajustes del celular → Notificaciones → Oddsy → permitir.
- En el computador no hay avisos.
Avisan cuando empieza el partido, cuando una selección se cumple o se cae, y cuando la apuesta se gana o se pierde.`,
  compartir: `Formas de compartir en Oddsy:
- Mejores apuestas → «Compartir picks por WhatsApp»: manda el resumen del día con los ★, su probabilidad y cuota mínima, y el enlace a la vista.
- Mis picks → «Boleto» → «Compartir»: copia un enlace; quien lo abre recibe tus picks, marcados como compartidos y con la cuota sin verificar.
- Mis picks → «Boleto» → «WhatsApp»: manda el boleto como texto con el enlace.
Solo se abren enlaces de WhatsApp: Oddsy no tiene bot ni manda mensajes por ti.`,
  boleto: `El boleto es la pestaña «Boleto» del panel «Mis picks» (el botón con el contador).
- Agregas picks desde Props, Partidos, Tendencias o Populares tocando la cuota del pick.
- Agrupa por casa y muestra la cuota combinada y su probabilidad implícita.
- Avisa si dos picks no pueden ganar juntos (por ejemplo Más y Menos del mismo total).
- «Compartir» copia el enlace, «WhatsApp» lo manda y «Vaciar» lo borra.
El boleto es una libreta: Oddsy no recibe apuestas, la apuesta la haces en tu casa.`,
  en_vivo: `En vivo [#/nba/live] muestra los partidos en juego de fútbol y básquet.
- Señales: cuando un jugador o el marcador van a un ritmo distinto al esperado.
- Pausas del partido y hace cuánto se actualizó.
- Calculadora: escribe la línea y la cuota en vivo de tu casa y te dice la probabilidad y la ventaja.
- Al tocar un partido se abre el Estadio en vivo: la cancha con cada jugada.
ESPN publica las jugadas unos 6 minutos tarde: revisa el precio en tu casa antes de apostar. El tenis no tiene En vivo.`,
  props: `Props [#/nba/props] son las líneas de jugadores (puntos, rebotes, asistencias, triples, goles, remates…) en fútbol y básquet.
- La lista se filtra por estadística, jugador, partido, Más o Menos, cuota, acierto y defensa rival, y puedes guardar tus filtros.
- Empieza en cuota 1.70 o más; para ver los más seguros, borra la mínima en Cuotas. Si Oddsy leyó el partido en Betano, usa la línea y la cuota de Betano y esconde lo que Betano no ofrece.
- Cada prop trae línea, probabilidad, cuota justa y cuota Oddsy.
- Al tocar un jugador ves su historial partido a partido, el gráfico contra la línea y filtros (local o visitante, rival, minutos, con o sin un compañero).
- Tendencias [#/nba/insights]: frases con rachas reales («superó 3.5 triples en 8 de sus últimos 10»).
- Populares [#/nba/popular]: lo que más has visto y agregado en este dispositivo.
Aquí en el chat puedes escribir «Curry más de 3.5 triples» y reviso la línea con sus últimos partidos.`,
  partidos: `Partidos [#/nba/games] es el calendario de la liga (hoy y los próximos 14 días; en tenis, 3).
Al abrir un partido salen todos sus mercados con probabilidad, cuota justa y cuota Oddsy:
- Fútbol: resultado, doble oportunidad, empate no válido, total de goles, goles por equipo, ambos marcan, hándicap asiático, total asiático, marcador exacto y, en la Liga BetPlay, córners (de la visita y quién saca más). Las tarjetas no se publican: el modelo no le gana a la media de la liga.
- Básquet: ganador, hándicap y total de puntos (en la línea de la casa cuando se conoce).
- Tenis: ganador, resultado en sets, total y hándicap de games, primer set.
Si Oddsy leyó Betano, hay una columna con su cuota y la ventaja.`,
  tenis: `Tenis en Oddsy: ATP y Challenger (y los demás circuitos que aparezcan arriba en las ligas).
- Partidos: cada jugador con su bandera o foto, ranking y sus últimos 5 partidos (G ganó, P perdió).
- Detalle del partido: mercados y la tabla de los últimos 5 de cada uno, con rival, marcador, fecha y torneo.
- Mejores apuestas: los picks del día con el Elo por superficie.
- Ranking ATP [#/tennis-rankings]: top 150 con puntos y Elo de Oddsy. Cada fila abre la ficha del jugador.
- Ficha: ranking, Elo general y por superficie, y qué tanto supera líneas de games y sets.
No hay props ni En vivo de tenis. Aquí en el chat puedes preguntar «¿cómo viene Sinner?».`,
  instalar: `Oddsy se instala como app desde el navegador, sin tienda:
- Android: abre oddsybet.vercel.app en Chrome → menú ⋮ → «Instalar app» o «Agregar a pantalla principal».
- iPhone: ábrela en Safari → Compartir (el cuadro con la flecha) → «Agregar a inicio».
Instalada abre directo en Mejores apuestas, recibe avisos y, en Android, acepta pantallazos compartidos desde la galería para «Mis apuestas». Mantener pulsado el ícono muestra atajos.`,
  modelo: `De dónde salen las probabilidades de Oddsy:
- Fútbol: goles esperados de cada equipo según su ataque, su defensa y la localía (modelo de Poisson).
- Básquet: margen y total de puntos esperados; en la NBA se ajusta por las bajas del reporte de lesiones.
- Tenis: Elo por superficie de cada jugador y una simulación punto a punto del partido.
- Cuando hay línea del mercado, la probabilidad parte de ella: en las pruebas acierta más que el modelo solo.
- Aprendizaje: cada día Oddsy ajusta sus probabilidades con los picks cerrados del registro. El ajuste solo se usa si en las últimas 4 semanas acertó mejor que el modelo sin ajustar.
- Cada liga se prueba contra temporadas pasadas antes de publicarse.
Es un modelo estadístico: se equivoca, y por eso la cuota mínima lleva colchón.`,
  datos: `Fuentes de Oddsy:
- Partidos, marcadores, estadísticas de jugadores y lesiones: ESPN. El Challenger viene de LiveScore.
- Probabilidades y cuotas: el modelo propio de Oddsy.
- Cuotas de Betano: lecturas periódicas de betano.co, con la hora de la lectura.
- El asistente usa Gemini para redactar, y solo con esos datos.
No hay cuenta ni registro: el boleto y el chat viven en tu dispositivo. Las apuestas que sigues en «Mis apuestas» se guardan en el servidor, atadas a tu dispositivo, para poder avisarte.`,
  juego_responsable: `Juego responsable en Oddsy:
- Solo para mayores de 18 años.
- Ninguna apuesta es segura. Una probabilidad de 80 % falla 1 de cada 5 veces.
- Apuesta solo plata que puedas perder y ponte un tope por día o por semana antes de empezar.
- No persigas pérdidas ni pidas prestado para apostar.
- Las casas autorizadas por Coljuegos tienen límites de depósito y autoexclusión: úsalos si sientes que se te sale de las manos, y busca ayuda profesional.
Oddsy no recibe apuestas ni dinero: es una herramienta de análisis.`,
};

export const TOPICS = Object.keys(HELP);
export const helpFor = (topic) => (Object.hasOwn(HELP, topic) ? { topic, text: HELP[topic] } : { error: 'Tema desconocido', topics: TOPICS });

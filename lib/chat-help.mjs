// Ayuda de la app para el asistente. GUIDE va siempre en el contexto (responde lo básico sin gastar una ronda de
// herramienta) y HELP es el paso a paso de cada tema, que Gemini pide con app_help. Describe Oddsy 2.0 (pantallas #hoy,
// #predice, #jugadores…; la versión clásica sigue en /clasica.html). Si una sección cambia, se corrige aquí: el asistente
// no sabe nada de la app fuera de este archivo. Los números de las gemas salen de lib/cuenta/premios.mjs.
import { LEAGUES } from '../public/leagues.js';
import { anunciosDe } from './cuenta/anuncios.mjs';
import { COSTO_ESTRELLA, PREDICCIONES_POR_DIA, PREMIOS } from './cuenta/premios.mjs';

const SPORT = { soccer: 'fútbol', basketball: 'básquet', tennis: 'tenis', tabletennis: 'tenis de mesa' };
const leaguesText = () => Object.entries(SPORT).map(([s, name]) => `${name}: ${LEAGUES.filter((l) => l.sport === s).map((l) => l.title).join(', ')}`).join('; ');
const rachas = Object.entries(PREMIOS.rachas).map(([n, g]) => `${n} seguidos, ${g}`).join('; ');

export const guide = () => `GUÍA DE LA APP (Oddsy Bet, versión 2.0)
Cubre fútbol, básquet y tenis por igual. Ligas: ${leaguesText()}. Otros deportes no están en Oddsy.
Secciones, con su enlace (úsalo tal cual):
- Hoy [#hoy]: la entrada. Una jugada por deporte, la jugada estrella y los partidos de hoy y mañana, con filtro por deporte. Al tocar un partido se ve por qué, todos sus mercados y, si ya empezó, cómo va.
- Predice [#predice]: eliges quién gana cada partido; los aciertos seguidos son tu racha y dan gemas. Ranking [#ranking].
- Jugadores [#jugadores]: líneas de jugadores de los tres deportes, con su historial.
- Mías [#mias]: anotas tus apuestas y ves cuánto llevas puesto, ganado y perdido.
- Gemas [#gemas]: videos cortos y premios. Jugada estrella [#estrella]: se abre con ${COSTO_ESTRELLA} gemas.
- Registro [#registro]: todas nuestras jugadas, se hayan cumplido o no.
- Rachas [#rachas]: lo que promete una racha y lo que de verdad cumple. Tenis [#tenis]: ranking y duelos por superficie.
- ¿Vale la pena? [#casas]: escribes la cuota de tu casa y te decimos si conviene, también combinadas.
- Avisos [#avisos]: te suena el celular cuando una jugada pague lo que pides. Mi cuenta [#cuenta]. Más [#mas]: ajustes, pausa, ayuda y escribirnos.
Términos:
- Nuestra estimación: la probabilidad que calcula Oddsy. «60 de cada 100» es 60 %.
- Vale: la cuota justa, 1 ÷ probabilidad. A 60 % es 1.67. Pagada ahí, a la larga ni ganas ni pierdes.
- Desde: la cuota desde la que conviene, 5 % por encima de lo que vale por si nos equivocamos. A 60 % es 1.75.
- Precio de Betano: el último que leímos, con la hora de la lectura. Es la única casa que leemos. Si una cuota paga demasiado más de lo que vale, desconfiamos: casi siempre es otra línea o un partido mal emparejado.
- Registro: cada jugada se guarda antes del partido y se cierra con el resultado real (ganada, perdida o devuelta). Muestra lo que dijimos contra lo que salió.
- Gemas: no son dinero. No se compran, no se cambian por plata ni por apuestas y no se pasan a otra persona.
- Todas las cuotas son decimales (1.85). Una americana se convierte: +150 es 2.50 y −110 es 1.91.`;

export const HELP = {
  secciones: `En el celular, la barra de abajo tiene cinco: Hoy, Predice, Jugadores, Mías y Más. En el computador salen todas a la izquierda.
- Hoy [#hoy]: las jugadas y los partidos de fútbol, básquet y tenis.
- Predice [#predice]: elige quién gana y haz crecer tu racha.
- Jugadores [#jugadores]: líneas de jugadores.
- Mías [#mias]: tus apuestas anotadas.
- Más [#mas]: gemas, estrella, registro, rachas, tenis, ¿vale la pena?, avisos, cuenta, ajustes y ayuda.
Arriba están el buscador (partidos, jugadores y este asistente), la campana de avisos y tu cuenta. En «Más» también está el enlace a la versión clásica.`,
  hoy: `Hoy [#hoy] es la entrada de la app.
- Arriba, una jugada por deporte: la que más nos convence en fútbol, en básquet y en tenis. Si un deporte no tiene partidos, dice cuándo vuelve.
- Cada jugada trae nuestra estimación (el aro), lo que vale, desde cuánto conviene y el precio de Betano si lo leímos.
- «Ver por qué» abre el partido. «Avísame» te deja un aviso para cuando paguen lo que pides.
- Más abajo están la jugada estrella y todos los partidos. Filtra por deporte arriba.
Cómo usarla: mira cuánto paga tu casa por esa jugada. Si paga «desde» o más, tiene sentido; si paga menos, déjala pasar aunque se dé muchas veces.`,
  partido: `Al tocar un partido se abre su pantalla:
- Quién gana, con los porcentajes de cada lado, y los botones para predecir.
- La jugada de ese partido, lo que la empuja y lo que la puede dañar.
- Todos los mercados con su probabilidad, lo que valen y desde cuánto convienen. En fútbol: resultado, doble oportunidad, total de goles, ambos marcan y más. En básquet: ganador, ventaja y total de puntos. En tenis: ganador, sets, games y primer set.
- Si ya empezó, el marcador y cómo va. Las fuentes publican con algunos minutos de retraso.
Cualquier opción se puede anotar en Mías, compartir o dejar con aviso.`,
  predice: `Predice [#predice]: elige quién gana, sin plata de por medio. Hace falta una cuenta.
1. Toca tu ganador antes de que empiece el partido. En fútbol también puedes elegir empate. Se puede cambiar hasta el inicio.
2. Al terminar, la cerramos sola con el resultado. En fútbol cuenta el marcador a los 90 minutos. Si se aplaza o se anula, no rompe la racha.
3. Cada acierto da ${PREMIOS.acierto} gemas, y hay premio por racha: ${rachas}.
Puedes elegir hasta ${PREDICCIONES_POR_DIA} partidos nuevos por día. En «Mis predicciones» ves aciertos, fallos, tu racha y tu mejor racha. En [Ranking](#ranking) sales con tu dibujo y tu apodo, nunca con tu nombre ni tu correo, y puedes elegir no salir.`,
  gemas: `Las gemas [#gemas] abren la jugada estrella. Se ganan así:
- Al completar tu cuenta: ${PREMIOS.bienvenida}, una sola vez.
- Entrando cada día: ${PREMIOS.visita}.
- Viendo un video corto completo y contestando bien su pregunta: ${PREMIOS.video}, hasta ${PREMIOS.videosPorDia} videos por día.
${anunciosDe() ? `- Viendo un anuncio de otra empresa, desde [Gemas](#gemas): ${PREMIOS.anuncio}, hasta ${PREMIOS.anunciosPorDia} por día.\n` : ''}- Acertando quién gana: ${PREMIOS.acierto} por acierto, y premio por racha (${rachas}).
No son dinero: no se compran, no se cambian por plata ni por apuestas y no se pasan a otra persona.`,
  estrella: `La jugada estrella [#estrella] es la que más nos convence del día en cada deporte, como máximo una por deporte. Si nada nos convence, ese día no hay.
- Se abre con ${COSTO_ESTRELLA} gemas y trae el porqué, lo que la puede dañar y desde qué cuota conviene.
- Queda escrita antes del partido y no la cambiamos.
- Si falla o se anula, tus ${COSTO_ESTRELLA} gemas vuelven.
- Cuando el partido termina, la puede ver todo el mundo, se haya cumplido o no.
No es una apuesta segura: también falla, y ahí mismo dice cuántas veces de cada 100.`,
  cuenta: `Tu cuenta [#cuenta] es gratis y solo para mayores de 18 años.
- Crearla: con Google, o con tu correo y una clave de 10 caracteres o más. Con correo hay que abrir el enlace de confirmación que te llega.
- Luego pones nombre, usuario, apodo, fecha de nacimiento y tu imagen: un dibujo o una foto.
- ¿No llegó el correo? Mira en no deseados y pide otro desde la misma pantalla.
- ¿Olvidaste la clave? En [Entrar](#entrar), «Olvidé mi clave».
- Borrarla: en Mi cuenta, al final. Se borra al momento. Ahí también puedes descargar tus datos.
Las predicciones, las gemas y la racha viven en la cuenta. Las apuestas que anotas en Mías viven en el navegador.`,
  cuotas: `Cómo leer las cuotas en Oddsy (siempre decimales):
- Nuestra estimación: cuántas veces de cada 100 se da.
- Vale = 1 ÷ probabilidad. Ejemplo: 60 % → 1.67.
- Desde = lo que vale más 5 % por si nos equivocamos. Ejemplo: 60 % → 1.75. Si tu casa paga menos, no conviene.
- Combinada: se multiplican las cuotas, y también lo que la casa se queda en cada una. Por eso casi siempre conviene menos que apostarlas por separado. Las de un mismo partido se influyen entre sí.
Una cuota americana se pasa a decimal así: positiva, 1 + cuota ÷ 100 (+150 → 2.50); negativa, 1 + 100 ÷ cuota sin el signo (−110 → 1.91).
Para comparar la cuota de tu casa: [¿Vale la pena?](#casas).`,
  vale_la_pena: `¿Vale la pena? [#casas] compara el precio de tu casa con lo que vale la jugada.
1. Busca el partido o el jugador y elige la jugada.
2. Escribe la cuota que te ofrecen.
3. Te decimos si conviene y cuánto te pagan de más o de menos.
También arma combinadas y muestra cuánto se queda la casa en cada una. Leemos solo Betano; la cuota de las demás casas la escribes tú.`,
  registro: `El registro [#registro] guarda todas nuestras jugadas, se hayan cumplido o no.
- Cada una se anota antes de que empiece el partido y no se toca después.
- Al terminar se cierra con el resultado: ganada, perdida o devuelta (aplazado, retiro en tenis o quedó justo en la línea).
- Muestra cuántas se cumplieron contra cuántas dijimos, por deporte.
Nadie lo edita a mano: lo arma el servidor solo.`,
  betano: `Oddsy compara lo que calcula con las cuotas de Betano Colombia.
- El precio dice a qué hora lo leímos. Míralo en Betano antes de decidir: pudo cambiar.
- Si paga «desde» o más, conviene. Si paga menos de lo que vale, te están pagando de menos.
- Si paga muchísimo más de lo que vale, desconfiamos: casi siempre es otra línea o un partido mal emparejado.
- Si no hay precio leído, lo decimos y no damos veredicto.
Oddsy no es de Betano, no tiene trato con ninguna casa ni recibe apuestas.`,
  mis_apuestas: `Mías [#mias] es tu libreta: anotas lo que apostaste en tu casa y llevamos las cuentas.
1. Toca «Anotar», busca el partido o el jugador y elige la jugada. También puedes escribirla a mano, o anotarla desde la pantalla de un partido.
2. Pon la cuota, el monto y la casa.
3. Cuando acaba el partido, la cerramos sola si podemos calificarla; si no, dices tú cómo quedó.
- También lee el pantallazo del ticket: para eso ese celular debe tener los avisos activados.
- Ves cuánto has puesto, cuánto volvió y en qué se fue. Puedes ponerte un tope por día y te avisamos antes de pasarte.
- Todo vive en ese navegador, no en tu cuenta: guarda una copia si cambias de celular.`,
  avisos: `Avisos de precio [#avisos]: eliges una jugada, dices desde qué cuota te sirve y te avisamos cuando Betano la pague.
- Android: abre Oddsy en Chrome (o la app instalada), toca «Activar avisos» y acepta el permiso.
- iPhone (iOS 16.4 o más nuevo): primero instala Oddsy. En Safari toca Compartir (el cuadro con la flecha) → «Agregar a inicio». Abre Oddsy desde el ícono nuevo y activa los avisos ahí.
- Si están bloqueados: ajustes del celular → Notificaciones → Oddsy (o el navegador) → permitir.
- Comparamos cada 15 minutos con lo último que leímos de Betano y paramos cuando empieza el partido. Puedes poner horas de silencio.
Los precios cambian en segundos: cuando te suene, mira el de tu casa antes de decidir.`,
  props: `Jugadores [#jugadores] tiene líneas de los tres deportes: goles, remates y más en fútbol; puntos, rebotes, asistencias y triples en básquet; ganar, sets y games en tenis.
- Busca por nombre y filtra por deporte y por estadística.
- Cada línea trae nuestra estimación, lo que vale y desde cuánto conviene.
- Al tocar un jugador ves sus últimos partidos contra esa línea y puedes moverla.
Aquí en el chat puedes escribir «Curry más de 3.5 triples» y reviso la línea con sus últimos partidos.`,
  rachas: `Rachas [#rachas]: que algo se haya dado 8 de las últimas 10 veces no quiere decir que la próxima se dé 80 de cada 100.
- Arriba, un estudio con miles de partidos ya jugados: qué pasó en el siguiente después de una racha así, contra lo normal.
- Abajo, las rachas de los partidos que vienen, con nuestra estimación al lado y si el precio ya la cobró.
Sirve para no pagar de más por una racha.`,
  tenis: `Tenis [#tenis]: enfrenta a dos jugadores y cambia el piso (cemento, arcilla, césped o bajo techo) para ver cuánto cambia.
- Incluye hombres y mujeres, a tres o a cinco sets.
- También el ranking por superficie y los torneos que vienen.
Los partidos de tenis del día salen en [Hoy](#hoy) y en [Predice](#predice). Entre fines de noviembre y fines de diciembre casi no hay torneos.
Aquí en el chat puedes preguntar «¿cómo viene Sinner?».`,
  compartir: `En la pantalla de un partido, «Compartir» manda el enlace con el menú de tu celular, o lo copia. Quien lo abra ve el mismo partido.
Oddsy no tiene bot ni manda mensajes por ti.`,
  instalar: `Oddsy se instala como app desde el navegador, sin tienda:
- Android: abre oddsybet.vercel.app en Chrome → menú ⋮ → «Instalar app» o «Agregar a pantalla principal».
- iPhone: ábrela en Safari → Compartir (el cuadro con la flecha) → «Agregar a inicio».
Instalada recibe avisos. Mantener pulsado el ícono muestra atajos.`,
  modelo: `De dónde salen los números de Oddsy:
- Fútbol: goles esperados de cada equipo según su ataque, su defensa y la localía.
- Básquet: ventaja y total de puntos esperados; en la NBA se ajusta por las bajas.
- Tenis: el nivel de cada jugador en cada superficie y una simulación punto a punto.
- Cuando se conoce el precio del mercado, parte de ahí, sin la ganancia de la casa: en las pruebas acierta más que el modelo solo.
- Cada día se revisa con lo que ya se cerró en el registro. El ajuste solo se usa si acertó mejor que sin él en las últimas 4 semanas.
Es una estimación y falla. En el [Registro](#registro) están todas las veces.`,
  datos: `Fuentes de Oddsy:
- Partidos, marcadores, estadísticas y lesiones: ESPN, LiveScore y Euroleague.
- Probabilidades: el modelo propio de Oddsy.
- Precios: lecturas de Betano Colombia, con su hora.
- El asistente usa Gemini, de Google, para redactar, y solo con esos datos.
Tu perfil, tus predicciones y tus gemas se guardan en tu cuenta. Las apuestas de Mías se guardan en tu navegador. Puedes ver y descargar lo que guardamos, o borrar la cuenta, en [Mi cuenta](#cuenta).`,
  contacto: `Para escribirle al equipo de Oddsy: Más → «Escríbenos» [#mas-contacto]. Sirve para una duda, un fallo, una idea o un pedido sobre tus datos personales, con cuenta o sin ella. Deja un correo si quieres respuesta. No mandes contraseñas ni datos del banco.`,
  juego_responsable: `Juego responsable en Oddsy:
- Solo para mayores de 18 años.
- Ninguna apuesta es segura. Una probabilidad de 80 % falla 1 de cada 5 veces.
- Apuesta solo plata que puedas perder y ponte un tope: en [Mías](#mias) te avisamos antes de pasarte.
- No persigas pérdidas ni pidas prestado para apostar.
- ¿Necesitas un descanso? En [Más](#mas-pausa) te pones una pausa y Oddsy no te muestra jugadas hasta que termine.
- Las casas autorizadas por Coljuegos tienen límites de depósito y autoexclusión. Si sientes que se te sale de las manos, busca ayuda profesional.
Oddsy no recibe apuestas ni dinero: es una herramienta de análisis.`,
};

export const TOPICS = Object.keys(HELP);
export const helpFor = (topic) => (Object.hasOwn(HELP, topic) ? { topic, text: HELP[topic] } : { error: 'Tema desconocido', topics: TOPICS });

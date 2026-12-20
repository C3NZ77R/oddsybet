# Oddsy en Android

La app de Android es una TWA (Trusted Web Activity) generada con Bubblewrap desde `android/twa-manifest.json`: Chrome abre
`oddsybet.vercel.app` a pantalla completa, sin barra de dirección, verificada por `public/.well-known/assetlinks.json`.
Todo lo que se despliega en Vercel llega a la app sin publicar una versión nueva en Google Play.

## Publicar una versión

1. Guardar en los secretos del repo (Settings → Secrets and variables → Actions):
   - `ANDROID_KEYSTORE_BASE64`: `base64 -w0 oddsy.keystore`
   - `ANDROID_KEYSTORE_PASSWORD` y `ANDROID_KEY_PASSWORD`
2. Actions → **App de Android** → Run workflow, con la versión visible (p. ej. `2.1.0`).
3. Descargar el artefacto `oddsy-android-<versión>` (`.aab` y `.apk` firmados) y subir el `.aab` a Play Console.

El `versionCode` sale del número de corrida + 100: nunca se repite. Solo hace falta una versión nueva en Play cuando cambia
`twa-manifest.json` (íconos, accesos directos, `share_target`, colores): el resto llega con cada despliegue.

Íconos: `node scripts/make-icons.mjs` genera los normales, los maskable (purpose `maskable` aparte), el monocromo de
Android 13+, el ícono chico de los avisos (`badge-96.png`) y uno por acceso directo.

## Política de Google Play para contenido de apuestas

Oddsy no recibe apuestas ni dinero: muestra estadísticas y probabilidades. Aun así Play lo trata como contenido
relacionado con apuestas. Lo que la app ya cumple y lo que hay que hacer en la consola:

| Requisito | Estado |
|---|---|
| Confirmación de mayoría de edad al abrir | Hecho: diálogo +18 en `app.js` (ageGate); sin confirmar no se monta ninguna vista |
| Aviso de juego responsable visible | Hecho: pie de página, boleto (`RG_LINE`), tarjetas compartidas y Ajustes |
| Herramientas de control | Hecho: tope diario, recordatorio de tiempo de uso y pausa voluntaria de 1, 7 o 30 días (Ajustes) |
| Sin dinero real ni enlaces de depósito dentro de la app | Hecho: no hay pagos ni enlaces de afiliado |
| Clasificación de contenido | En Play Console: cuestionario IARC marcando «referencias a apuestas»; público objetivo 18+ |
| Países | En Play Console: publicar solo donde la información sobre apuestas deportivas sea legal (Colombia, por la regulación de Coljuegos) |
| Política de privacidad | En Play Console: URL pública. Datos que se tratan: suscripción de avisos, apuestas seguidas, telemetría anónima (Web Vitals y errores, sin identificadores) |
| Seguridad de los datos | Declarar: sin datos personales; ids de dispositivo aleatorios para los avisos; cifrado en tránsito |

Antes de cada envío conviene revisar la página vigente de la política («Real-Money Gambling, Games, and Contests») porque
cambia; esta tabla es un punto de partida, no asesoría legal.

## ¿Pasar de TWA a Capacitor?

| | TWA (hoy) | Capacitor |
|---|---|---|
| Actualizaciones | Al desplegar en Vercel, al instante | Web al instante (si carga remoto); lo nativo, con versión en Play |
| Widgets en la pantalla de inicio | No | Sí, con código nativo (Kotlin) por widget |
| Avisos | Web Push de Chrome (canales por sitio) | Firebase Cloud Messaging con canales propios por tipo de aviso |
| Peso y mantenimiento | ~1 MB, sin código nativo | Proyecto Android completo, plugins y Gradle que mantener |
| Requisitos | Chrome instalado (casi siempre) | Ninguno |

Recomendación: seguir con la TWA mientras lo que se necesite quepa en la web. Las preferencias de avisos por tipo y las
horas de silencio ya se aplican en el servidor (tick), y eso cubre la mayor parte de lo que darían los canales nativos.
Capacitor vale la pena el día que se quiera un widget con el marcador en vivo o la apuesta seguida en la pantalla de
inicio: ahí la TWA no llega. El paso sería un proyecto Capacitor que carga `oddsybet.vercel.app` (server.url), el plugin
de push con FCM en el servidor (`lib/push.mjs` mandaría por FCM a los celulares nativos y por Web Push al resto) y un
widget nativo que lea `/api/track/bets`.

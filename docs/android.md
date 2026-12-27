# Oddsy en Android

La app (`movil/`) es un proyecto Android con Capacitor. Las pantallas viajan **dentro del APK** y solo los datos van a la red,
así que abre sin cargar una página. Usa la misma dirección de la web (`https://oddsybet.vercel.app`, `server.hostname`):
la cuenta, las cookies y las reglas del servidor son exactamente las mismas.

| Qué | Dónde |
|---|---|
| Arranque, logo y enlaces que abren la app | `MainActivity.java` |
| Qué sale del celular, qué va a la red y qué abre afuera | `Navegador.java`, `Afuera.java`, `Rutas.java` |
| Las pantallas y su actualización | `Paquete.java` |
| Lo que la página le pide a la app | `OddsyPlugin.java` y `public/v2/js/nativa.js` |

La página sabe que está en la app por `self.oddsyApp` (`OddsyApp/1` en el user agent, `public/v2/js/entrada.js`).

## Se actualiza sola

Cada despliegue de la web deja `/app.json` (`scripts/build.mjs`) con la versión y la huella de cada archivo. La app la mira al
abrir, baja por detrás lo que cambió, comprueba las huellas y lo usa la próxima vez que se abre. Si una versión no logra abrir
tres veces seguidas, vuelve a la que trae el APK. Los videos nuevos no se bajan: se ven por la red.

Un APK nuevo solo hace falta si cambia algo de `movil/android` (ícono, permisos, plugins). Si `nativa.js` empieza a necesitar
algo que los APK instalados no tienen, se sube `NATIVA` en `scripts/build.mjs` y en `Paquete.java`: los viejos se quedan en su
última versión buena.

## Compilar

Con Java 21, el kit de Android (plataforma 37) y la llave:

```
cd movil && npm ci
node apk.mjs
```

Deja en `movil/salida/` el `.apk` (para instalar a mano) y el `.aab` (para Google Play). La versión y el `versionCode` están en
`movil/package.json`: el código sube en cada APK que se reparta. También se puede compilar en GitHub: Actions → **App de
Android** → Run workflow.

## La llave de firma

Vive fuera del repositorio, en `~/.oddsy-android/firma/` (`oddsy.keystore` y `firma.properties`; otra ruta con
`ODDSY_FIRMA`). **Hay que guardar una copia de esa carpeta en otro lugar**: sin ella, quien instaló el APK a mano no puede
actualizar. En Play, además, Google firma con una llave suya: su huella SHA-256 (Play Console → Integridad de la app) se agrega
a `public/.well-known/assetlinks.json`.

Para GitHub Actions: secretos `ANDROID_KEYSTORE_BASE64` (`base64 -w0 oddsy.keystore`) y `ANDROID_KEYSTORE_PASSWORD`.

## Entrar con Google

Google no deja entrar desde un WebView: la app abre el ingreso en una pestaña del navegador y vuelve por
`/api/auth/callback/app`, la única dirección de la web que Android le entrega a la app (App Link). El código solo sirve en la
app, que guarda el verificador (PKCE). Si el celular no reconoce el enlace, `public/abrir-app.html` la abre con un botón.

## Lo que falta

- **Notificaciones con la app cerrada**: un WebView no recibe Web Push. Hace falta un proyecto de Firebase y que
  `lib/push.mjs` mande por ahí a los celulares con la app. Mientras tanto la app lo dice y los avisos se revisan al abrir.
- **iPhone**: el mismo proyecto sirve (`npx cap add ios`), con las partes nativas en Swift. Se compila en un Mac o en un
  servicio con Mac, con una cuenta de Apple Developer.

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

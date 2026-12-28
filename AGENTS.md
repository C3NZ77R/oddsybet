# Oddsybet: guía para agentes de código

Sitio de pronósticos deportivos en español de Colombia. JavaScript sin framework (no es React), módulos ES, Node 22 o más,
una sola dependencia en producción. Lo público para IA y buscadores está en `public/llms.txt`; esto es para quien toca el código.

## Comandos

- `npm start`: levanta todo en http://localhost:5173 (`PORT=5180 npm start` si está ocupado).
- `npm test`: todas las pruebas, menos de un minuto, sin red. Vercel las corre y no publica si alguna falla. Van sin la base real: una prueba nunca escribe en ella.
- `npm run typecheck`: tipos.
- `node scripts/build.mjs`: solo corre en Vercel. Con `--force` reescribe `public/` en su lugar: hazlo en una copia.

## Dónde va cada cosa

- `public/index.html` y `public/v2/`: la app. Una sola dirección; las pantallas van detrás del `#`, que Google no ve.
  La hoja de cada pantalla (`css/x.css`) se llama como su módulo (`js/pantallas/x.js`) y el build la baja aparte; las piezas comunes, los colores y las palabras viven en `base`.
- `lib/web/`: las páginas para buscadores (`/pronosticos`, `/partido`, `/jugador`, `/guias`, `/videos`…). HTML completo hecho en el servidor; su único script es el contador, menos en `/calculadora-de-apuestas`, que se entiende también sin el suyo.
- `lib/app2/`: los datos que usan las dos. `docs/oddsy-2.md` dice cómo se calculan.
- `server.mjs`: todas las rutas. En Vercel entra por `api/**/[...path].mjs`; no agregues funciones (el plan admite 12).
- `public/clasica.html`: la versión anterior. No se indexa.
- `public/contador.js`: cuenta las visitas (Vercel Web Analytics, pestaña Analytics del proyecto). Manda la página sin lo que va tras `?` o `#`.
- `movil/`: la app de Android, con las pantallas de `public/` adentro (`docs/android.md`). Lo que hagas en la web le llega sola al publicar.

## Reglas que no se negocian

- Nada inventado: ni números, ni usuarios, ni resultados. Si un dato no cargó, dilo; no lo rellenes.
- Nunca «seguro», «fija», «garantizado» ni promesas de ganar plata. Siempre +18 y la Línea 192.
- La jugada estrella llega oculta del servidor (`jugada: null`): ninguna página la nombra ni la insinúa.
- No salen datos personales. Las gemas no son dinero.
- Textos cortos, de tú, sin jerga: «cuota justa», «vale la pena».

## SEO: cómo no romperlo

- Los slugs de `lib/web/ligas.mjs`, `rutaPartido`, `rutaJugador`, las guías y los videos son para siempre. Si uno cambia, deja un 301.
- Liga nueva en `public/leagues.js`: agrega su slug y su texto en `lib/web/ligas.mjs`. `test/web.test.mjs` te lo recuerda.
- Página nueva: usa `pagina()` de `lib/web/plantilla.mjs`, ponla en `rutaWeb`, en `mapa()` y en `vercel.json`.
- Cada página tiene un solo H1, título y descripción propios, y se entiende sin JavaScript.
- Una página sin contenido va con `indexar: false`; una fuente caída responde 503, nunca 200.
- Video nuevo en `lib/videos.mjs`: su página sale sola; pon su fecha en `SUBIDO` de `lib/web/videos.mjs`.
- El dominio no se escribe a mano: `sitio()` en `lib/web`, y el build lo cambia en `index.html`, `robots.txt` y `llms.txt`.
- Después de publicar un cambio grande: `node scripts/indexnow.mjs https://<dominio>`.

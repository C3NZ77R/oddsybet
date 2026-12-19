# Oddsy sin conexión, instalada y medida

Tres piezas: el service worker con caché (`public/sw.js`), el módulo de la página que lo acompaña (`public/pwa.js`,
`public/css/pwa.css`) y el presupuesto de rendimiento (`scripts/perf-budget.mjs`).

## Qué se guarda y qué no

| Qué | Caché | Estrategia |
| --- | --- | --- |
| Cascarón: `index.html`, todos los `.js` y `.css` de `public/`, íconos, manifiesto | `oddsy-shell-<versión>` | Desplegado: caché primero (no toca la red). En local o sin sellar: red primero, caché si no hay conexión |
| Datos de solo lectura: `/api/picks`, `markets`, `props`, `games`, `game`, `record`, `accuracy`, `leagues`, `gamelog(s)`, `roster`, `injuries`, `tennis/*`, `GET /api/chat` | `oddsy-api-v1` (máx. 80 respuestas) | Lo último visto al instante y se refresca detrás (stale-while-revalidate). Más viejo que 24 h: primero la red |
| En vivo: `/api/live`, `/api/plays`, y cualquier petición con `{ fresh: true }` en `api.js` (manda `cache: 'reload'`) | `oddsy-api-v1` | Red primero (5 s); la copia solo si la red falla o tarda |
| Fuentes de Google | `oddsy-fonts-v1` | Lo guardado al instante, se refresca detrás |
| Pantallazo compartido (`share_target`) | `oddsy-share` | Igual que antes: lo guarda el `POST /compartir-ticket` y lo lee `takeSharedTicket` |

Nunca pasan por la caché: cualquier `POST`/`DELETE`, `/api/track/*` (apuestas, dispositivo y avisos de la persona),
`/api/picklog/*`, `/api/betano/*`, `/api/search` y `/api/photo`. Una ruta nueva de `/api/` tampoco se guarda hasta que
se añada a la lista `API` de `sw.js`: la lista es de permitidos, no de excluidos. Las respuestas 4xx/5xx no se guardan.

## Versiones: cómo se releva el service worker

`sw.js` en git va **sin sellar** (`const BUILD = { version: 'sin-sellar', … } // @@BUILD@@`). `lib/sw-stamp.mjs`
rellena esa línea con la huella del contenido de `public/` y la lista de archivos del cascarón:

- En Vercel, `scripts/sw-stamp.mjs` corre en el build después de los tests (`vercel.json` → `buildCommand`).
- En local, `server.mjs` sella al servir `/sw.js`, en modo desarrollo (red primero: lo editado se ve al recargar).
  `SW_PROD=1` lo sirve como en producción (así mide `perf-budget.mjs`).

Como la huella cambia con cualquier archivo, cada despliegue cambia los bytes de `sw.js`; el navegador lo nota en su
revisión habitual (al navegar, y `pwa.js` la fuerza al volver a la app si pasó una hora) e instala la versión nueva en
su propia caché, sin tocar la que está en uso. Qué pasa después:

- **Primera vez, o viniendo del service worker anterior (que no cacheaba)**: toma el control enseguida.
- **Ya había una versión con caché**: la nueva espera. La página muestra «Hay una versión nueva de Oddsy · Actualizar»;
  al tocarlo, `pwa.js` manda `{ type: 'skip-waiting' }`, el service worker nuevo se activa, borra la caché vieja y la
  página se recarga. Si la persona no lo toca, la versión nueva entra sola la próxima vez que abra Oddsy. Así nadie
  queda con módulos de dos versiones mezclados a media sesión, ni pegado al JS viejo.

Un archivo nuevo en `public/` entra solo al cascarón (no hay lista que mantener). No subas a git un `sw.js` sellado:
`test/pwa.test.mjs` lo detecta.

## Cómo sabe la interfaz de cuándo es un dato

Toda respuesta que sale de la caché de datos lleva dos cabeceras:

- `x-oddsy-cached-at`: cuándo se guardó, en milisegundos (`Date.now()`).
- `x-oddsy-cache: hit`.

Una respuesta que viene de la red no las lleva. Además el service worker le escribe a la página que hizo la petición:

```js
{ type: 'oddsy-data', state, url, cachedAt }   // url = ruta + query, la misma clave que usa api.js
```

| `state` | Significa |
| --- | --- |
| `updated` | Se mostró lo guardado y la red trajo algo distinto: ya está en la caché |
| `current` | Lo mostrado ya es lo último |
| `offline` | La red falló (o respondió 5xx): lo mostrado es lo guardado a las `cachedAt` |
| `cached` | Salió de la caché recién guardado y no se refrescó |

`pwa.js` reemite cada mensaje como evento del navegador, para la vista que quiera pintar su propia marca:

```js
window.addEventListener('oddsy:data', (e) => {
  const { state, url, cachedAt } = e.detail;
  if (state === 'offline' && url.startsWith('/api/picks')) aviso(`Datos de ${agoText(Date.now() - cachedAt)}`); // agoText: public/pwa.js
});
```

Lo que `pwa.js` ya hace con eso, sin que las vistas cambien:

- **Sin conexión**: píldora «Sin conexión · datos de hace X» (el dato más viejo de la vista abierta), abajo a la izquierda.
- **Llegaron datos más nuevos**: si lo mostrado tenía más de un minuto y la persona todavía no tocó nada, la vista se
  vuelve a montar sola una vez (trae lo nuevo a la caché en memoria de `api.js` y dispara `hashchange`). Si ya estaba
  leyendo o tocando, no se le mueve nada: sale la píldora «Hay datos más recientes · Actualizar».

## Instalación

- Manifiesto: íconos `any` y `maskable` por separado (192 y 512), atajos a Mejores apuestas, En vivo y Mis apuestas con
  ícono de 96 px, `display: standalone`. Los íconos salen de `scripts/make-icons.mjs`.
- `theme-color`: `pwa.js` lo iguala al fondo del tema (`--bg`), claro u oscuro, del sistema o forzado con `data-theme`.
- Invitación a instalar: Chrome/Android avisa con `beforeinstallprompt`; se guarda y se ofrece en una tarjeta abajo, nunca
  en la primera visita ni con la app ya instalada. «Instalar» abre el diálogo del sistema; «No mostrar más» la apaga
  para siempre; «✕» la pospone dos semanas. En Safari de iPhone, que no tiene ese evento, la tarjeta explica
  Compartir → «Añadir a pantalla de inicio». Estado en `localStorage` → `oddsy.pwa` (`visits`, `installNever`, `installLater`).

## Rendimiento medido

`node scripts/perf-budget.mjs` arranca el servidor, carga la portada en un Pixel 7 con red 4G rápida y CPU 4× más lenta,
y falla si se pasa de `BUDGET`. La línea base (antes y después de este bloque) está en `BASELINE`, en el mismo script.
No corre con `node --test` (necesita Playwright): lánzalo antes de fusionar algo que añada peso a la portada.

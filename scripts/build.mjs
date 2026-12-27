// Build de despliegue (Vercel corre esto y las pruebas, sin la llave de la base, y publica public/). Solo esbuild (dev):
//   1. Junta las hojas CSS de cada página, en su orden. Oddsy 2.0 (index.html): una sola, css/v2.<hash>.css. La clásica
//      (clasica.html): css/bundle.<hash>.css con lo del shell (bloquea el primer pintado, como debe) y
//      css/views.<hash>.css con lo de las vistas, que baja sin bloquear (boot.js la activa y app.js la espera).
//   2. Minifica los módulos JS y las hojas (esbuild, sin juntar módulos: cada pantalla sigue cargándose aparte).
//   3. Estampa en sw.js la versión (hash de public/) y la lista de precache, sin los videos: cada despliegue es un service
//      worker nuevo con su propia caché, y la app pide «Actualizar» en vez de mezclar módulos de dos versiones.
//   4. Escribe app.json: la versión y la huella de cada archivo. La app de Android (movil/) la lee para ponerse al día sola.
// Reescribe archivos de public/ en su lugar: solo corre en Vercel (VERCEL=1) o con --force, nunca por accidente en local.
// Con --dir=<carpeta> trabaja sobre una copia de public/ (movil/prepara.mjs).
import { readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), COPIA = process.argv.find((a) => a.startsWith('--dir='))?.slice(6);
const PUBLIC = COPIA ? path.resolve(COPIA) : path.join(RAIZ, 'public');
// Lo que la app de Android tiene que saber hacer para esta web (Paquete.java, NATIVA). Sube solo si public/v2/js/nativa.js
// empieza a pedirle algo que un APK ya instalado no tiene: esos se quedan en la versión que ya bajaron.
const NATIVA = 1;
const LINK = /^\s*<link rel="stylesheet" href="([^"]+\.css)" \/>\s*$/gm;
// Lo que no va al precache: el propio sw.js, archivos de verificación, el texto de la licencia, los videos (pesan y el
// service worker no los toca), lo del anuncio, que sin red no sirve, y lo de la app de Android (app.json, abrir-app).
// Tampoco lo que solo leen los buscadores (robots, llms, la clave de IndexNow) ni la imagen de los enlaces compartidos.
export const SKIP = /^(sw\.js$|google[0-9a-f]{16}\.html$|\.well-known\/|fonts\/OFL\.txt$|v2\/video\/|anuncio\.html$|404\.html$|app\.json$|abrir-app\.(html|js)$|icons\/compartir\.png$|[\w-]+\.txt$)/;
// Las páginas de la app y los nombres de sus hojas juntas. vercel.json las guarda un año (llevan huella).
export const PAGES = [{ html: 'index.html', core: 'v2' }, { html: 'clasica.html', core: 'bundle', views: 'views' }];
const BUILT = /^css\/(v2|bundle|views)\.[0-9a-f]+\.css$/;
// Hojas que solo usan las vistas de la clásica (y el chat, que carga después): van en la hoja que no bloquea.
export const VIEW_SHEETS = new Set(['css/props.css', 'css/games.css', 'css/live.css', 'css/insights.css', 'css/popular.css', 'css/tennis.css', 'css/seguir.css', 'css/stadium.css', 'css/chat.css', 'css/auth.css']);

async function walk(dir, base = '') {
  const out = [];
  for (const e of await readdir(path.join(dir, base), { withFileTypes: true })) {
    const rel = path.posix.join(base, e.name);
    if (e.isDirectory()) out.push(...await walk(dir, rel));
    else out.push(rel);
  }
  return out.sort();
}

/** Las hojas de una página en orden y el HTML con un solo <link> a la hoja junta (pura: la prueba test/platform.test.mjs). */
export function bundleCss(html, readCss, name = (css) => `css/bundle.${createHash('sha1').update(css).digest('hex').slice(0, 10)}.css`) {
  const hrefs = [...html.matchAll(LINK)].map((m) => m[1]);
  if (!hrefs.length) return { html, css: null, file: null, hrefs };
  // Las url() relativas de cada hoja se reescriben respecto de css/, donde queda la hoja junta.
  const css = hrefs.map((href) => `/* ${href} */\n${readCss(href).replace(/url\((?!['"]?(data:|https?:|\/))(['"]?)([^'")]+)\2\)/g, (_, _s, q, u) =>
    `url(${q}${path.posix.relative('css', path.posix.normalize(path.posix.join(path.posix.dirname(href), u)))}${q})`)}`).join('\n');
  const file = name(css);
  let first = true;
  const out = html.replace(LINK, () => (first ? ((first = false), `  <link rel="stylesheet" href="${file}" />`) : '')).replace(/\n{3,}/g, '\n\n');
  return { html: out, css, file, hrefs };
}

/**
 * Reparte las hojas en las del shell (core) y las de las vistas (views), sin cambiar la cascada: core va primero y
 * views después, así que una hoja del shell que en la página venía DESPUÉS de una de vistas (app.css, que pisa
 * reglas de las vistas) se repite al final de views para seguir ganando.
 */
export function splitSheets(hrefs, isView = (h) => VIEW_SHEETS.has(h)) {
  const first = hrefs.findIndex(isView);
  if (first < 0) return { core: hrefs, views: [] };
  return { core: hrefs.filter((h) => !isView(h)), views: hrefs.filter((h, i) => isView(h) || i > first) };
}

/** La página con la hoja del shell (bloquea) y la de las vistas (precargada, media=print hasta que boot.js la activa). */
export function linkSheets(html, coreFile, viewsFile) {
  let first = true;
  const tags = `  <link rel="stylesheet" href="${coreFile}" />${viewsFile ? `\n  <link rel="preload" href="${viewsFile}" as="style" />\n  <link rel="stylesheet" href="${viewsFile}" media="print" data-views />` : ''}`;
  return html.replace(LINK, () => (first ? ((first = false), tags) : '')).replace(/\n{3,}/g, '\n\n');
}

/** Con dominio propio, Vercel lo da en VERCEL_PROJECT_PRODUCTION_URL: las direcciones completas de los archivos fijos pasan a
 *  ese dominio en el despliegue. Las páginas de lib/web lo leen solas. */
const DOMINIO = 'https://oddsybet.vercel.app';
export const CON_DOMINIO = ['index.html', 'robots.txt', 'llms.txt'];
export const ponDominio = (txt, host) => (host ? txt.replaceAll(DOMINIO, `https://${host}`) : txt);

/** sw.js con VERSION y PRECACHE estampados. */
export function stampSw(sw, version, files) {
  return sw.replace(/^const VERSION = '[^']*';$/m, `const VERSION = '${version}';`)
    .replace(/^const PRECACHE = \[[^\]]*\];$/m, `const PRECACHE = ${JSON.stringify(['/', ...files.map((f) => `/${f}`)])};`);
}

async function main() {
  if (!process.env.VERCEL && !COPIA && !process.argv.includes('--force')) {
    console.log('build: solo corre en Vercel (o con --force): reescribe public/ en su lugar.');
    return;
  }
  const read = async (f) => (await readFile(path.join(PUBLIC, f), 'utf8')).replace(/\r\n/g, '\n'); // en Windows git deja CRLF y las marcas de sw.js no se encontrarían
  for (const old of (await walk(PUBLIC)).filter((f) => BUILT.test(f))) await rm(path.join(PUBLIC, old));
  for (const f of CON_DOMINIO) await writeFile(path.join(PUBLIC, f), ponDominio(await read(f), process.env.VERCEL_PROJECT_PRODUCTION_URL));
  const { transform } = await import('esbuild');
  const joined = new Set(), made = [];
  for (const page of PAGES) {
    const html = await read(page.html), sheets = {};
    for (const m of html.matchAll(LINK)) { sheets[m[1]] = await read(m[1]); joined.add(m[1]); }
    const { core, views } = splitSheets(Object.keys(sheets));
    // bundleCss arma el texto (con las url() reescritas); se minifica antes de ponerle el hash al nombre.
    const sheetOf = async (list, prefix) => {
      if (!list.length) return null;
      const { css } = bundleCss(list.map((h) => `<link rel="stylesheet" href="${h}" />`).join('\n'), (h) => sheets[h], () => 'x');
      const { code } = await transform(css, { loader: 'css', minify: true });
      const file = `css/${prefix}.${createHash('sha1').update(code).digest('hex').slice(0, 10)}.css`;
      await writeFile(path.join(PUBLIC, file), code);
      made.push(file);
      return file;
    };
    const coreFile = await sheetOf(core, page.core), viewsFile = await sheetOf(views, page.views);
    if (coreFile) await writeFile(path.join(PUBLIC, page.html), linkSheets(html, coreFile, viewsFile));
  }
  // Módulos minificados uno por uno (sin juntar: el router importa cada pantalla cuando hace falta). sw.js no: el build
  // le estampa la versión y las pruebas leen sus marcadores.
  let before = 0, after = 0;
  for (const f of (await walk(PUBLIC)).filter((f) => f.endsWith('.js') && f !== 'sw.js')) {
    const src = await read(f);
    const { code } = await transform(src, { loader: 'js', minify: true, target: 'es2022', legalComments: 'none', charset: 'utf8' });
    before += Buffer.byteLength(src); after += Buffer.byteLength(code);
    await writeFile(path.join(PUBLIC, f), code);
  }
  console.log(`build: JS de ${Math.round(before / 1024)} KB a ${Math.round(after / 1024)} KB.`);
  const files = (await walk(PUBLIC)).filter((f) => !SKIP.test(f) && !joined.has(f));
  const hash = createHash('sha1');
  for (const f of files) hash.update(f).update(await readFile(path.join(PUBLIC, f)));
  const version = hash.digest('hex').slice(0, 12);
  await writeFile(path.join(PUBLIC, 'sw.js'), stampSw(await read('sw.js'), version, files.filter((f) => f !== 'index.html'))); // index.html es '/'
  const enApp = [...files, ...(await walk(PUBLIC)).filter((f) => f.startsWith('v2/video/'))].sort(), archivos = {};
  for (const f of enApp) archivos[f] = createHash('sha256').update(await readFile(path.join(PUBLIC, f))).digest('hex');
  const csp = JSON.parse(await readFile(path.join(RAIZ, 'vercel.json'), 'utf8')).headers.find((h) => h.source === '/(.*)').headers.find((h) => h.key === 'Content-Security-Policy').value;
  await writeFile(path.join(PUBLIC, 'app.json'), JSON.stringify({ v: version, en: Date.now(), nativa: NATIVA, csp, archivos }));
  console.log(`build: versión ${version}, ${joined.size} hojas en ${made.join(', ') || '(ninguna)'}, ${files.length} archivos en el precache.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

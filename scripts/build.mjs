// Build de despliegue (Vercel corre `node scripts/build.mjs && node --test` y publica public/). Solo esbuild (dev):
//   1. Junta las hojas CSS de index.html, en su orden, en dos: css/bundle.<hash>.css con lo del shell (bloquea el
//      primer pintado, como debe) y css/views.<hash>.css con lo de las vistas, que baja sin bloquear (boot.js la
//      activa y app.js la espera antes de pintar una vista). Antes: 12 peticiones que bloqueaban el primer pintado.
//   2. Minifica los módulos JS y las hojas (esbuild, sin juntar módulos: cada vista sigue cargándose aparte).
//   3. Estampa en sw.js la versión (hash de todo public/) y la lista de precache: cada despliegue es un service worker
//      nuevo con su propia caché, y la app pide «Actualizar» en vez de mezclar módulos de dos versiones.
// Reescribe archivos de public/ en su lugar: solo corre en Vercel (VERCEL=1) o con --force, nunca por accidente en local.
import { readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const LINK = /^\s*<link rel="stylesheet" href="([^"]+\.css)" \/>\s*$/gm;
// Lo que no va al precache: el propio sw.js, archivos de verificación y el texto de la licencia.
const SKIP = /^(sw\.js|\.well-known\/|fonts\/OFL\.txt$)/;
// Hojas que solo usan las vistas (y el chat, que carga después): van en la hoja que no bloquea.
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

/** Las hojas de index.html en orden y el HTML con un solo <link> a la hoja junta (pura: la prueba test/build.test.mjs). */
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
 * views después, así que una hoja del shell que en index.html venía DESPUÉS de una de vistas (app.css, que pisa
 * reglas de las vistas) se repite al final de views para seguir ganando.
 */
export function splitSheets(hrefs, isView = (h) => VIEW_SHEETS.has(h)) {
  const first = hrefs.findIndex(isView);
  if (first < 0) return { core: hrefs, views: [] };
  return { core: hrefs.filter((h) => !isView(h)), views: hrefs.filter((h, i) => isView(h) || i > first) };
}

/** index.html con la hoja del shell (bloquea) y la de las vistas (precargada, media=print hasta que boot.js la activa). */
export function linkSheets(html, coreFile, viewsFile) {
  let first = true;
  const tags = `  <link rel="stylesheet" href="${coreFile}" />${viewsFile ? `\n  <link rel="preload" href="${viewsFile}" as="style" />\n  <link rel="stylesheet" href="${viewsFile}" media="print" data-views />` : ''}`;
  return html.replace(LINK, () => (first ? ((first = false), tags) : '')).replace(/\n{3,}/g, '\n\n');
}

/** sw.js con VERSION y PRECACHE estampados. */
export function stampSw(sw, version, files) {
  return sw.replace(/^const VERSION = '[^']*';$/m, `const VERSION = '${version}';`)
    .replace(/^const PRECACHE = \[[^\]]*\];$/m, `const PRECACHE = ${JSON.stringify(['/', ...files.map((f) => `/${f}`)])};`);
}

async function main() {
  if (!process.env.VERCEL && !process.argv.includes('--force')) {
    console.log('build: solo corre en Vercel (o con --force): reescribe public/ en su lugar.');
    return;
  }
  const read = (f) => readFile(path.join(PUBLIC, f), 'utf8');
  for (const old of (await walk(PUBLIC)).filter((f) => /^css\/bundle\.[0-9a-f]+\.css$/.test(f))) await rm(path.join(PUBLIC, old));
  for (const old of (await walk(PUBLIC)).filter((f) => /^css\/views\.[0-9a-f]+\.css$/.test(f))) await rm(path.join(PUBLIC, old));
  const { transform } = await import('esbuild');
  const index = await read('index.html');
  const sheets = {};
  for (const m of index.matchAll(LINK)) sheets[m[1]] = await read(m[1]);
  const hrefs = Object.keys(sheets);
  const { core, views } = splitSheets(hrefs);
  const hashName = (prefix) => (css) => `css/${prefix}.${createHash('sha1').update(css).digest('hex').slice(0, 10)}.css`;
  const minCss = async (css) => (await transform(css, { loader: 'css', minify: true })).code;
  // bundleCss arma el texto (con las url() reescritas); se minifica antes de ponerle el hash al nombre.
  const sheetOf = async (list, prefix) => {
    if (!list.length) return null;
    const { css } = bundleCss(list.map((h) => `<link rel="stylesheet" href="${h}" />`).join('\n'), (h) => sheets[h], () => 'x');
    const min = await minCss(css);
    const file = hashName(prefix)(min);
    await writeFile(path.join(PUBLIC, file), min);
    return file;
  };
  const coreFile = await sheetOf(core, 'bundle'), viewsFile = await sheetOf(views, 'views');
  const html = coreFile ? linkSheets(index, coreFile, viewsFile) : index;
  if (coreFile) await writeFile(path.join(PUBLIC, 'index.html'), html);
  // Módulos minificados uno por uno (sin juntar: el router importa cada vista cuando hace falta). sw.js no: el build
  // le estampa la versión y las pruebas leen sus marcadores.
  let before = 0, after = 0;
  for (const f of (await walk(PUBLIC)).filter((f) => f.endsWith('.js') && f !== 'sw.js')) {
    const src = await read(f);
    const { code } = await transform(src, { loader: 'js', minify: true, target: 'es2022', legalComments: 'none', charset: 'utf8' });
    before += Buffer.byteLength(src); after += Buffer.byteLength(code);
    await writeFile(path.join(PUBLIC, f), code);
  }
  console.log(`build: JS de ${Math.round(before / 1024)} KB a ${Math.round(after / 1024)} KB.`);
  const b = { html, file: coreFile, hrefs };
  const files = (await walk(PUBLIC)).filter((f) => !SKIP.test(f) && !(b.hrefs.includes(f)) && f !== 'index.html');
  const hash = createHash('sha1');
  for (const f of files) hash.update(f).update(await readFile(path.join(PUBLIC, f)));
  hash.update(b.html);
  const version = hash.digest('hex').slice(0, 12);
  await writeFile(path.join(PUBLIC, 'sw.js'), stampSw(await read('sw.js'), version, files));
  console.log(`build: versión ${version}, ${b.hrefs.length} hojas en ${coreFile ?? '(ninguna)'} y ${viewsFile ?? '(ninguna)'}, ${files.length + 1} archivos en el precache.`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();

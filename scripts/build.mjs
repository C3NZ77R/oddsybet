// Build de despliegue (Vercel corre esto y las pruebas, sin la llave de la base, y publica public/). Solo esbuild (dev):
//   1. Hojas CSS. Oddsy 2.0 (index.html): el núcleo, css/v2.<hash>.css, que bloquea el primer pintado, y una por pantalla,
//      css/v2-<nombre>.<hash>.css, que js/estilos.js pone cuando se abre (aquí se le estampa la lista). La clásica
//      (clasica.html): css/bundle.<hash>.css con lo del shell y css/views.<hash>.css con lo de las vistas, que baja sin
//      bloquear (boot.js la activa y app.js la espera).
//   2. Pone en index.html un modulepreload por cada módulo que app.js importa al arrancar (el grafo de verdad, no una lista a
//      mano): bajan todos a la vez en vez de descubrirse de a uno.
//   3. Minifica los módulos JS y las hojas (esbuild, sin juntar módulos: cada pantalla sigue cargándose aparte).
//   4. Estampa en sw.js la versión (hash de public/) y la lista de precache, que es solo lo que la 2.0 usa: cada despliegue es
//      un service worker nuevo con su propia caché, y la app pide «Actualizar» en vez de mezclar módulos de dos versiones.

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
// Lo que no cuenta para la versión ni va al precache: el propio sw.js, archivos de verificación, el texto de la licencia, los
// videos (pesan y el service worker no los toca), lo del anuncio, que sin red no sirve, y lo de la app de Android (app.json, abrir-app).
// Tampoco lo que solo leen los buscadores (robots, llms, la clave de IndexNow) ni las imágenes para compartir o instalar.
export const SKIP = /^(sw\.js$|google[0-9a-f]{16}\.html$|\.well-known\/|fonts\/OFL\.txt$|v2\/video\/|anuncio(-marco)?\.html$|v2\/(js|css)\/anuncio(-marco)?\.(js|css)$|404\.html$|app\.json$|abrir-app\.(html|js)$|icons\/(compartir\.png$|captura-)|[\w-]+\.txt$)/;
// Lo del precache que no sale del grafo de módulos: la página sin conexión, la letra y los íconos de los avisos.
const FIJOS = ['offline.html', 'offline.js', 'fonts/inter-latin.woff2', 'icons/icon-192.png', 'icons/badge-96.png'];
// Las páginas de la app y los nombres de sus hojas juntas. vercel.json las guarda un año (llevan huella).
export const PAGES = [{ html: 'index.html', core: 'v2' }, { html: 'clasica.html', core: 'bundle', views: 'views' }];
const BUILT = /^css\/(v2(-\w+)?|bundle|views)\.[0-9a-f]+\.css$/;
// ── css de la 2.0 ──
// El núcleo: lo que se ve al abrir, y de las demás hojas solo las piezas que salen fuera de su pantalla (la hoja «Avísame», las
// gemas y estrellas de Hoy, las franjas de version.js). La hoja completa de esas pantallas las repite: así, dentro de ella, la
// cascada queda igual que en desarrollo.
export const NUCLEO = new Set(['base', 'voto', 'hoy', 'bienvenida']);
export const PIEZAS = { avisos: /^\.hoja \.p-avisos-/, gemas: /^\.(gema-d|mas-g|vuelo)(?![\w-])/, estrella: /^\.estrella-[dt](?![\w-])/, mas: /^\.franjas(?![\w-])/ };
// Cada pantalla usa la hoja que se llama como ella, y las de los módulos que importa. Aquí, solo lo que no cumple esa regla.
const ESTILA = { 'v2/js/apuestas.js': 'mias', 'v2/js/elegir.js': 'casas', 'v2/js/pantallas/pausa.js': 'mas', 'v2/js/pantallas/video.js': 'gemas' };
const PANTALLAS = 'v2/js/pantallas/';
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

/** Las reglas de una hoja (ya pasada por esbuild, sin minificar) que tienen algún selector que cumple rx, con sus @media y sus
 *  @keyframes. */
export function piezas(css, rx) {
  const bloques = (t) => t.match(/^[^\s}][\s\S]*?^\}\n?/gm) ?? [], suyo = (b) => b.slice(0, b.indexOf('{')).split(',').some((x) => rx.test(x.trim()));
  const saca = (t) => bloques(t).flatMap((b) => {
    if (!/^@(media|container|supports)/.test(b)) return b[0] !== '@' && suyo(b) ? [b] : [];
    const i = b.indexOf('{\n') + 2, dentro = saca(b.slice(i, b.lastIndexOf('}')).replace(/^ {2}/gm, '')); return dentro.length ? [`${b.slice(0, i)}${dentro.join('')}}\n`] : [];
  });
  const van = saca(css).join('');
  return van + bloques(css).filter((b) => { const n = /^@keyframes ([\w-]+)/.exec(b)?.[1]; return n && new RegExp(`animation[^;]*\\b${n}\\b`).test(van); }).join('');
}

const FIJO = /(?:\bfrom|\bimport)\s*['"](\.[^'"]+)['"]/g, AL_USAR = /\bimport\(\s*['"`](\.[^'"`$]+)/g;
/** Los módulos que baja un módulo al importarlo, él primero y sin repetir. todo: también los que importa después, con import(). */
export function grafo(entrada, lee, { todo = false, dir = () => [] } = {}) {
  const van = new Set([entrada]);
  for (const f of van) {
    const src = lee(f), pon = (r) => { const t = path.posix.join(path.posix.dirname(f), r); if (t.endsWith('/')) dir(t).forEach((x) => van.add(x)); else van.add(t); };
    for (const [, r] of src.matchAll(FIJO)) pon(r);
    if (todo) for (const [, r] of src.matchAll(AL_USAR)) pon(r); // import(`./pantallas/${n}.js`): toda la carpeta
  }
  return [...van];
}
/** Pantalla → las hojas de css/ que no van en el núcleo y ella necesita. */
export const hojasDe = (pantalla, lee) => [...new Set(grafo(`${PANTALLAS}${pantalla}.js`, lee).map((f) => ESTILA[f] ?? (f.startsWith(PANTALLAS) ? path.posix.basename(f, '.js') : null)).filter((n) => n && !NUCLEO.has(n)))];
/** index.html con un modulepreload por módulo, en el lugar de los que trae. */
export function precarga(html, modulos) {
  let primera = true;
  const rx = /^[ \t]*<link rel="modulepreload" href="[^"]+" \/>\r?\n/gm;
  if (!html.match(rx)) throw new Error('build: index.html no tiene dónde poner los modulepreload');
  return html.replace(rx, () => (primera ? ((primera = false), modulos.map((f) => `  <link rel="modulepreload" href="/${f}" />\n`).join('')) : ''));
}
/** estilos.js con la lista de hojas: { '/css/v2-partido.<hash>.css': ['partido'], … }, en el orden de la cascada. */
export function ponHojas(js, hojas) {
  const out = js.replace(/^const HOJAS = \{\};$/m, `const HOJAS = ${JSON.stringify(hojas)};`);
  if (out === js) throw new Error('build: estilos.js no tiene la marca HOJAS');
  return out;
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
  const joined = new Set(), made = [], js = Object.fromEntries(await Promise.all((await walk(PUBLIC)).filter((f) => f.endsWith('.js')).map(async (f) => [f, await read(f)])));
  const lee = (f) => js[f] ?? (() => { throw new Error(`build: alguien importa ${f}, que no existe`); })(), pantallas = Object.keys(js).filter((f) => f.startsWith(PANTALLAS));
  for (const page of PAGES) {
    const html = await read(page.html), sheets = {};
    for (const m of html.matchAll(LINK)) { sheets[m[1]] = await read(m[1]); joined.add(m[1]); }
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
    if (page.core === 'v2') { // el núcleo y una hoja por pantalla
      const nombre = (h) => path.posix.basename(h, '.css'), todas = Object.keys(sheets), usan = pantallas.map((f) => path.posix.basename(f, '.js')).map((n) => [n, hojasDe(n, lee)]), hojas = {};
      for (const [n, hs] of usan) for (const x of hs) if (!todas.some((h) => nombre(h) === x)) throw new Error(`build: a la pantalla ${n} le falta la hoja ${x}.css en ${page.html}`);
      for (const h of todas.filter((h) => !NUCLEO.has(nombre(h)))) hojas[`/${await sheetOf([h], `v2-${nombre(h)}`)}`] = usan.filter(([, hs]) => hs.includes(nombre(h))).map(([n]) => n);
      for (const h of todas.filter((h) => PIEZAS[nombre(h)])) sheets[h] = piezas((await transform(sheets[h], { loader: 'css' })).code, PIEZAS[nombre(h)]);
      const core = await sheetOf(todas.filter((h) => NUCLEO.has(nombre(h)) || PIEZAS[nombre(h)]), page.core);
      await writeFile(path.join(PUBLIC, page.html), precarga(linkSheets(html, core, null), grafo('v2/js/app.js', lee)));
      await writeFile(path.join(PUBLIC, 'v2/js/estilos.js'), ponHojas(js['v2/js/estilos.js'], hojas));
      continue;
    }
    const { core, views } = splitSheets(Object.keys(sheets));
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
  // El precache: lo que la 2.0 necesita para abrir sin red. index.html es '/'. La clásica, los legales y lo demás quedan guardados al usarlos.
  const modulos = ['v2/js/entrada.js', 'v2/js/app.js'].flatMap((f) => grafo(f, lee, { todo: true, dir: (d) => Object.keys(js).filter((x) => x.startsWith(d)) }));
  const guarda = [...new Set([...FIJOS, ...made.filter((f) => /^css\/v2/.test(f)), ...modulos])].sort(), hay = new Set(files);
  for (const f of guarda) if (!hay.has(f)) throw new Error(`build: ${f} va en el precache y no existe`);
  await writeFile(path.join(PUBLIC, 'sw.js'), stampSw(await read('sw.js'), version, guarda));
  const enApp = [...files, ...(await walk(PUBLIC)).filter((f) => f.startsWith('v2/video/'))].sort(), archivos = {};
  for (const f of enApp) archivos[f] = createHash('sha256').update(await readFile(path.join(PUBLIC, f))).digest('hex');
  const csp = JSON.parse(await readFile(path.join(RAIZ, 'vercel.json'), 'utf8')).headers.find((h) => h.source === '/(.*)').headers.find((h) => h.key === 'Content-Security-Policy').value;
  await writeFile(path.join(PUBLIC, 'app.json'), JSON.stringify({ v: version, en: Date.now(), nativa: NATIVA, csp, archivos }));
  console.log(`build: versión ${version}, ${joined.size} hojas en ${made.length}, ${guarda.length + 1} archivos en el precache.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

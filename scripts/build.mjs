// Build de despliegue (Vercel corre `node scripts/build.mjs && node --test` y publica public/). Sin dependencias:
//   1. Junta las hojas CSS de index.html, en su orden, en una sola css/bundle.<hash>.css (antes, 12 peticiones que
//      bloqueaban el primer pintado) y deja un solo <link> en index.html.
//   2. Estampa en sw.js la versión (hash de todo public/) y la lista de precache: cada despliegue es un service worker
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
  const index = await read('index.html');
  const sheets = {};
  for (const m of index.matchAll(LINK)) sheets[m[1]] = await read(m[1]);
  const b = bundleCss(index, (href) => sheets[href]);
  if (b.file) {
    await writeFile(path.join(PUBLIC, b.file), b.css);
    await writeFile(path.join(PUBLIC, 'index.html'), b.html);
  }
  const files = (await walk(PUBLIC)).filter((f) => !SKIP.test(f) && !(b.hrefs.includes(f)) && f !== 'index.html');
  const hash = createHash('sha1');
  for (const f of files) hash.update(f).update(await readFile(path.join(PUBLIC, f)));
  hash.update(b.html);
  const version = hash.digest('hex').slice(0, 12);
  await writeFile(path.join(PUBLIC, 'sw.js'), stampSw(await read('sw.js'), version, files));
  console.log(`build: versión ${version}, ${b.hrefs.length} hojas en ${b.file ?? '(ninguna)'}, ${files.length + 1} archivos en el precache.`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();

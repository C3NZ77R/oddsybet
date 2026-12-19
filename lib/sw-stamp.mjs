// Sello del service worker (public/sw.js): le pone la versión del despliegue y la lista del cascarón a precachear.
// La versión es una huella del contenido de public/: cualquier archivo que cambie cambia los bytes de sw.js, el navegador
// lo nota en su siguiente revisión e instala la versión nueva con su propia caché (docs/offline.md).
// Lo usan scripts/sw-stamp.mjs (build de Vercel: sella el archivo) y server.mjs (local: sella al servir, sin tocar el disco).
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const MARK = /^const BUILD = .*\/\/ @@BUILD@@$/m;
const SHELL_EXT = new Set(['.html', '.js', '.css', '.png', '.svg', '.ico', '.webmanifest']);
const SKIP = new Set(['/sw.js']); // el propio service worker no se precachea: el navegador lo revisa aparte

// Rutas (como las pide el navegador) de los archivos del cascarón dentro de dir, ordenadas. index.html es '/'.
export async function shellFiles(dir) {
  const out = [];
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !SHELL_EXT.has(path.extname(e.name))) continue;
    const url = '/' + path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/');
    if (!SKIP.has(url)) out.push(url === '/index.html' ? '/' : url);
  }
  return out.sort();
}

// Huella corta del contenido: cambia si cambia cualquier archivo del cascarón o el propio sw.js.
export function versionOf(entries) {
  const hash = createHash('sha256');
  for (const [url, content] of entries) hash.update(url).update('\0').update(content).update('\0');
  return hash.digest('hex').slice(0, 12);
}

// Devuelve el texto de sw.js con la línea de BUILD rellena. source ya sellado se vuelve a sellar igual (idempotente).
export function stamp(source, { version, files, dev = false }) {
  if (!MARK.test(source)) throw new Error('sw.js no tiene la línea «const BUILD = … // @@BUILD@@»');
  return source.replace(MARK, () => `const BUILD = ${JSON.stringify({ version, dev, files })}; // @@BUILD@@`);
}

// Lee public/ y devuelve sw.js sellado. La huella se calcula sobre el sw.js sin sellar, para que sellar dos veces dé lo mismo.
export async function stampedSw(publicDir, { dev = false } = {}) {
  const files = await shellFiles(publicDir);
  const raw = stamp(await readFile(path.join(publicDir, 'sw.js'), 'utf8'), { version: 'sin-sellar', files: ['/'], dev: true });
  const entries = await Promise.all(files.map(async (u) => [u, await readFile(path.join(publicDir, u === '/' ? 'index.html' : u))]));
  return stamp(raw, { version: versionOf([['/sw.js', raw], ...entries]), files, dev });
}

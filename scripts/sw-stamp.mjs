// Sella public/sw.js con la versión del despliegue y el cascarón a precachear (lib/sw-stamp.mjs). Corre en el build de
// Vercel (vercel.json → buildCommand), después de los tests. En local no hace falta: server.mjs sella al servir.
// No subas a git el sw.js sellado: test/pwa.test.mjs falla si la línea de BUILD no es la de fábrica.
// Uso: node scripts/sw-stamp.mjs
import { writeFile } from 'node:fs/promises';
import { stampedSw } from '../lib/sw-stamp.mjs';

const PUBLIC = new URL('../public/', import.meta.url);
const out = await stampedSw(PUBLIC.pathname);
await writeFile(new URL('sw.js', PUBLIC), out);
console.log(`sw.js sellado: ${out.match(/"version":"([0-9a-f]+)"/)[1]} · ${JSON.parse(out.match(/const BUILD = (.*); \/\/ @@BUILD@@/)[1]).files.length} archivos en el cascarón`);

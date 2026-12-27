// Arma movil/www, lo que viaja dentro del APK: una copia de public/ ya compilada (scripts/build.mjs) con solo los archivos de
// app.json. Uso: node movil/prepara.mjs
import { cp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url)), raiz = path.join(aqui, '..'), www = path.join(aqui, 'www');
const todos = async () => (await readdir(www, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));

await rm(www, { recursive: true, force: true });
await cp(path.join(raiz, 'public'), www, { recursive: true });
// En Windows git deja CRLF: con los finales de línea de la web las huellas coinciden y la app no baja de nuevo lo que ya trae.
for (const f of await todos()) if (/\.(html|js|css|svg|txt|webmanifest|json)$/.test(f)) { const t = await readFile(f, 'utf8'); if (t.includes('\r\n')) await writeFile(f, t.replaceAll('\r\n', '\n')); }
const { status } = spawnSync(process.execPath, [path.join(raiz, 'scripts', 'build.mjs'), `--dir=${www}`], { stdio: 'inherit' });
if (status) process.exit(status);
const { v, archivos } = JSON.parse(await readFile(path.join(www, 'app.json'), 'utf8')), quedan = new Set([...Object.keys(archivos), 'app.json', 'fonts/OFL.txt']);
for (const f of await todos()) if (!quedan.has(path.relative(www, f).split(path.sep).join('/'))) await rm(f);
console.log(`prepara: ${quedan.size} archivos para la app, versión ${v}.`);

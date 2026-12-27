// Compila la app: prepara las pantallas, las copia al proyecto Android y deja en movil/salida/ el .apk (para instalar) y el
// .aab (para Google Play). Uso: node movil/apk.mjs. Necesita Java 21, el kit de Android y la llave (docs/android.md).
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url)), casa = path.join(os.homedir(), '.oddsy-android'), win = process.platform === 'win32';
const env = { ...process.env };
if (!env.JAVA_HOME && existsSync(path.join(casa, 'jdk'))) env.JAVA_HOME = path.join(casa, 'jdk');
if (!env.ANDROID_HOME && existsSync(path.join(casa, 'sdk'))) env.ANDROID_HOME = path.join(casa, 'sdk');
const corre = (cmd, args, cwd = aqui, shell = false) => { const r = spawnSync(cmd, args, { cwd, env, stdio: 'inherit', shell }); if (r.status) process.exit(r.status ?? 1); if (r.error) throw r.error; };

corre(process.execPath, ['prepara.mjs']);
corre(process.execPath, [path.join('node_modules', '@capacitor', 'cli', 'bin', 'capacitor'), 'sync', 'android']);
const android = path.join(aqui, 'android');
corre(win ? `"${path.join(android, 'gradlew.bat')}"` : './gradlew', ['assembleRelease', 'bundleRelease', '--console=plain', '-q'], android, win);

const { version, versionCode } = JSON.parse(await readFile(path.join(aqui, 'package.json'), 'utf8')), salidas = path.join(android, 'app', 'build', 'outputs'), salida = path.join(aqui, 'salida');
const firmado = path.join(salidas, 'apk', 'release', 'app-release.apk');
if (!existsSync(firmado)) { console.error('apk: salió sin firmar. Falta la llave (ODDSY_FIRMA, ver docs/android.md).'); process.exit(1); }
await mkdir(salida, { recursive: true });
await copyFile(firmado, path.join(salida, `oddsy-${version}.apk`));
await copyFile(path.join(salidas, 'bundle', 'release', 'app-release.aab'), path.join(salida, `oddsy-${version}.aab`));
console.log(`apk: movil/salida/oddsy-${version}.apk y .aab (versión ${version}, código ${versionCode}).`);

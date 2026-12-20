// Render local de la composición: Chromium busca cada cuadro de la línea de tiempo y ffmpeg arma el MP4.
// Uso: node render.mjs [salida.mp4] [--at 0,3.6,...]  (con --at solo saca fotos de esos instantes en snapshots/)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const dir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const atIdx = args.indexOf('--at');
const at = atIdx >= 0 ? args[atIdx + 1].split(',').map(Number) : null;
const out = args.find((a) => a.endsWith('.mp4')) || path.join(dir, 'renders', 'video-sin-audio.mp4');
const FPS = 30, W = 1080, H = 1920;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
await page.evaluate(() => document.fonts.ready);
const dur = await page.evaluate(() => +document.getElementById('root').dataset.duration);

if (at) {
  mkdirSync(path.join(dir, 'snapshots'), { recursive: true });
  for (const t of at) {
    await page.evaluate((x) => window.__hfSeek(x), t);
    await page.screenshot({ path: path.join(dir, 'snapshots', `t${t.toFixed(2)}.png`) });
  }
  await browser.close();
  process.exit(0);
}

mkdirSync(path.dirname(out), { recursive: true });
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), out], { stdio: ['pipe', 'inherit', 'inherit'] });
const frames = Math.round(dur * FPS);
for (let i = 0; i < frames; i++) {
  await page.evaluate((x) => window.__hfSeek(x), i / FPS);
  const buf = await page.screenshot({ type: 'jpeg', quality: 95 });
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  if (i % 60 === 0) console.log(`cuadro ${i}/${frames}`);
}
ff.stdin.end();
await new Promise((r) => ff.on('close', r));
await browser.close();
console.log('listo:', out);

// Render de un reel: Chromium busca cada cuadro de la línea de tiempo, ffmpeg arma el video y le mezcla la base
// rítmica (kick + hat + bass) y los efectos de window.__sfx.
// Uso: node render.mjs 01-picks.html            → renders/01-picks.mp4
//      node render.mjs 01-picks.html --at 0.5,3  → fotos en snapshots/
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const dir = path.dirname(fileURLToPath(import.meta.url));
const [file, ...rest] = process.argv.slice(2);
const atIdx = rest.indexOf('--at');
const at = atIdx >= 0 ? rest[atIdx + 1].split(',').map(Number) : null;
const name = path.basename(file, '.html');
const FPS = 30, W = 1080, H = 1920;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(path.join(dir, file)).href);
await page.evaluate(() => document.fonts.ready);
const dur = await page.evaluate(() => +document.getElementById('root').dataset.duration);
const sfx = await page.evaluate(() => window.__sfx);

if (at) {
  mkdirSync(path.join(dir, 'snapshots'), { recursive: true });
  for (const t of at) {
    await page.evaluate((x) => window.__hfSeek(x), t);
    await page.screenshot({ path: path.join(dir, 'snapshots', `${name}-t${t.toFixed(2)}.png`) });
  }
  await browser.close();
  process.exit(0);
}

mkdirSync(path.join(dir, 'renders'), { recursive: true });
const silent = path.join(dir, 'renders', `${name}.video.mp4`);
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(FPS), silent], { stdio: ['pipe', 'inherit', 'inherit'] });
const frames = Math.round(dur * FPS);
for (let i = 0; i < frames; i++) {
  await page.evaluate((x) => window.__hfSeek(x), i / FPS);
  const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
}
ff.stdin.end();
await new Promise((r) => ff.on('close', r));
await browser.close();

// Audio: base rítmica en bucle, recortada al largo del reel con salida suave, más los efectos en su instante.
const A = (f) => path.join(dir, 'assets', 'sfx', f);
const inputs = ['-i', silent];
for (const f of ['kick.wav', 'hat.wav', 'bass.wav']) inputs.push('-stream_loop', '-1', '-i', A(f));
sfx.forEach(([, s]) => inputs.push('-i', A(`${s}.wav`)));
const parts = ['[1:a][2:a][3:a]amix=inputs=3:normalize=0,volume=0.55[bed]'];
const mixIn = ['[bed]'];
sfx.forEach(([t, s], i) => { const ms = Math.round(t * 1000); parts.push(`[${4 + i}:a]adelay=${ms}|${ms},volume=${s === 'whoosh' ? 0.7 : 0.9}[s${i}]`); mixIn.push(`[s${i}]`); });
parts.push(`${mixIn.join('')}amix=inputs=${mixIn.length}:normalize=0:duration=first,atrim=0:${dur},afade=t=out:st=${(dur - 0.6).toFixed(2)}:d=0.6,alimiter=limit=0.9[a]`);
const out = path.join(dir, 'renders', `${name}.mp4`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[a]',
  '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out]);
rmSync(silent);
console.log('listo:', out, `${dur}s`);

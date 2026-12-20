// Renderiza cada <section class="post"> de posts.html a JPG 1080×1350.
// Uso: node render.mjs [n1,n2,...]   (sin argumentos: las 30)
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const dir = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv[2] ? process.argv[2].split(',').map(s => s.padStart(2, '0')) : null;
mkdirSync(path.join(dir, 'jpg'), { recursive: true });
const browser = await pw.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1500 }, deviceScaleFactor: 1 });
await page.goto('file://' + path.join(dir, 'posts.html'));
await page.evaluate(() => document.fonts.ready);
await page.waitForLoadState('networkidle');
const names = await page.evaluate(() => window.POSTS);
const els = await page.$$('section.post');
for (let i = 0; i < els.length; i++) {
  if (only && !only.includes(names[i].slice(0, 2))) continue;
  await els[i].screenshot({ path: path.join(dir, 'jpg', names[i] + '.jpg'), type: 'jpeg', quality: 92 });
}
await browser.close();
console.log('ok', only ? only.length : els.length);

// Renderiza cada carrusel de carruseles.html: una tira ancha cortada en láminas JPG 1080×1350.
// Uso: node render-carruseles.mjs [c1,c4]   (sin argumentos: todos)
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const dir = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv[2] ? process.argv[2].split(',') : null;
const browser = await pw.chromium.launch();
const page = await browser.newPage({ viewport: { width: 9000, height: 1400 }, deviceScaleFactor: 1 });
await page.goto('file://' + path.join(dir, 'carruseles.html'));
await page.evaluate(() => document.fonts.ready);
await page.waitForLoadState('networkidle');
const strips = await page.$$eval('section.strip', els => els.map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.id, n: +e.dataset.n, x: r.left + scrollX, y: r.top + scrollY }; }));
let count = 0;
for (const s of strips) {
  if (only && !only.some(o => s.id.startsWith(o + '-'))) continue;
  const out = path.join(dir, 'carruseles', s.id); mkdirSync(out, { recursive: true });
  for (let i = 0; i < s.n; i++) {
    await page.screenshot({ path: path.join(out, String(i + 1).padStart(2, '0') + '.jpg'), type: 'jpeg', quality: 92, fullPage: true, clip: { x: s.x + i * 1080, y: s.y, width: 1080, height: 1350 } });
    count++;
  }
}
await browser.close();
console.log('ok', count);

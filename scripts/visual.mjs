// Regresión visual en un Android (Pixel 7, Chrome): levanta server.mjs, abre las pantallas que no dependen de datos en
// vivo (+18, Ajustes, Precisión, sin conexión), revisa que nada se desborde de lado y compara cada captura con la de
// test/visual/. Sin dependencias además de Playwright: los PNG se comparan dentro del navegador con canvas.
// Uso: node scripts/visual.mjs            compara (falla si cambia más del 2 % de los píxeles)
//      UPDATE=1 node scripts/visual.mjs   rehace las capturas de referencia
// PW=/ruta/a/playwright si no está instalado donde Node lo encuentra.
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'test', 'visual');
const PORT = 5190 + Math.floor(Math.random() * 50);
const BASE = `http://127.0.0.1:${PORT}`;
const MAX_DIFF = 0.02;
const { chromium, devices } = createRequire(import.meta.url)(process.env.PW ?? 'playwright');
const ADULT = JSON.stringify({ adult: '2026-01-01T00:00:00.000Z' });

const SCREENS = [
  { name: 'mayor-de-edad', url: '/clasica.html#/ajustes', adult: false, wait: 'dialog.age-gate' },
  { name: 'ajustes', url: '/clasica.html#/ajustes', wait: '.aj' },
  { name: 'ajustes-claro', url: '/clasica.html#/ajustes', wait: '.aj', settings: { theme: 'light' } },
  { name: 'precision', url: '/clasica.html#/precision', wait: '.pr-rows' },
  { name: 'sin-conexion', url: '/offline.html', wait: 'main' },
];

// Fracción de píxeles distintos (tolerancia de 24 por canal: el antialias del texto cambia de una máquina a otra).
async function diff(page, a, b) {
  return page.evaluate(async ([a64, b64]) => {
    const load = (b64) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `data:image/png;base64,${b64}`; });
    const [ia, ib] = await Promise.all([load(a64), load(b64)]);
    if (ia.width !== ib.width || ia.height !== ib.height) return 1;
    const px = (img) => { const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height).data; };
    const da = px(ia), db = px(ib);
    let bad = 0;
    for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) > 24 || Math.abs(da[i + 1] - db[i + 1]) > 24 || Math.abs(da[i + 2] - db[i + 2]) > 24) bad++;
    return bad / (da.length / 4);
  }, [a.toString('base64'), b.toString('base64')]);
}

async function main() {
  const server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 50 && !(await fetch(`${BASE}/api/leagues`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
    await mkdir(OUT, { recursive: true });
    const browser = await chromium.launch();
    const failures = [];
    for (const s of SCREENS) {
      const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, reducedMotion: 'reduce', serviceWorkers: 'block', locale: 'es-CO', timezoneId: 'America/Bogota' });
      await ctx.addInitScript(([adult, settings]) => {
        if (adult) localStorage.setItem('oddsy.rg', adult);
        if (settings) localStorage.setItem('oddsy.settings', settings);
      }, [s.adult === false ? null : ADULT, s.settings ? JSON.stringify(s.settings) : null]);
      const page = await ctx.newPage();
      await page.goto(BASE + s.url);
      await page.waitForSelector(s.wait, { state: 'visible', timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 1) failures.push(`${s.name}: se desborda ${overflow} px de lado`);
      const shot = await page.screenshot({ fullPage: true, animations: 'disabled' });
      const file = path.join(OUT, `${s.name}.png`);
      if (process.env.UPDATE || !existsSync(file)) {
        await writeFile(file, shot);
        console.log(`${s.name}: referencia guardada`);
      } else {
        const d = await diff(page, shot, await readFile(file));
        console.log(`${s.name}: ${(d * 100).toFixed(2)} % distinto`);
        if (d > MAX_DIFF) {
          failures.push(`${s.name}: cambió ${(d * 100).toFixed(1)} % (máx. ${MAX_DIFF * 100} %)`);
          await writeFile(path.join(OUT, `${s.name}.actual.png`), shot);
        }
      }
      await ctx.close();
    }
    await browser.close();
    if (failures.length) {
      console.error(`\n${failures.join('\n')}\nSi el cambio es a propósito: UPDATE=1 node scripts/visual.mjs y sube las capturas nuevas.`);
      process.exitCode = 1;
    }
  } finally {
    server.kill();
  }
}

await main();

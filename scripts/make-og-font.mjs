// Letras para las imágenes que se ven al compartir una página de pronóstico (lib/ogimage.mjs): dibuja cada carácter de
// Inter en un canvas de Chromium y guarda su opacidad en data/og-font.json (deflate + base64). Así el servidor escribe
// texto en un PNG sin dependencias. Solo hay que correrlo si cambian la fuente, los tamaños o los caracteres.
// Uso: node scripts/make-og-font.mjs   (PW=/ruta/a/playwright si no está instalado donde Node lo encuentra)
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PW ?? 'playwright');
const SIZES = [[72, 800], [52, 800], [30, 500]]; // [px, peso]
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCharCode(a + i));
const CHARS = [...range(0x20, 0x7e), ...range(0xc0, 0xff), '·', '…', '’', '–'];

const font = readFileSync(new URL('../public/fonts/inter-latin.woff2', import.meta.url)).toString('base64');
const browser = await chromium.launch();
const page = await browser.newPage();
const out = await page.evaluate(async ({ font, SIZES, CHARS }) => {
  const face = new FontFace('Inter', `url(data:font/woff2;base64,${font})`, { weight: '100 900' });
  document.fonts.add(await face.load());
  return SIZES.map(([px, weight]) => {
    const h = Math.ceil(px * 1.3), base = Math.round(px), pad = 2, data = [], glyphs = {};
    for (const ch of CHARS) {
      const c = new OffscreenCanvas(px * 2, h), x = c.getContext('2d');
      x.font = `${weight} ${px}px Inter`; x.fillStyle = '#fff';
      const adv = x.measureText(ch).width, w = Math.ceil(adv) + pad * 2;
      x.fillText(ch, pad, base);
      const d = x.getImageData(0, 0, w, h).data;
      glyphs[ch] = [data.length, w, Math.round(adv * 100) / 100];
      for (let i = 3; i < d.length; i += 4) data.push(d[i]);
    }
    return { px, h, base, pad, glyphs, data };
  });
}, { font, SIZES, CHARS });
await browser.close();
const packed = out.map(({ data, ...f }) => ({ ...f, data: deflateSync(Buffer.from(data), { level: 9 }).toString('base64') }));
writeFileSync(new URL('../data/og-font.json', import.meta.url), `${JSON.stringify(packed)}\n`);

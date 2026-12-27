// Íconos PNG de la PWA con el aro del logo de la app (.logo en public/css/shell.css): un conic-gradient
// teal → mint → peach → rosa → teal con el centro hueco, sobre el negro de fondo de la app (así el ícono no se nota
// como un cuadro en la pantalla de arranque). Sin dependencias: supermuestreo 4×4 y PNG con zlib.
// Uso: node scripts/make-icons.mjs
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const BG = [0, 0, 0];
const STOPS = [[0x2f, 0xe2, 0xc4], [0xa6, 0xe9, 0x8f], [0xf6, 0xa4, 0x7c], [0xd1, 0x4b, 0x8f], [0x2f, 0xe2, 0xc4]];
const HOLE = 6.5 / 12; // radio del hueco sobre el radio del aro, como la máscara de .logo (24 px, hueco de 6 a 7 px)

// Color del punto (x, y), con el centro en 0,0 y el lado del ícono = 1. r: radio exterior del aro.
function colorAt(x, y, r) {
  const d = Math.hypot(x, y);
  if (d > r || d < r * HOLE) return BG;
  const f = ((Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1) * 4; // 0 arriba y en sentido horario, como conic-gradient
  const i = Math.min(3, Math.floor(f)), k = f - i;
  return STOPS[i].map((c, j) => c + (STOPS[i + 1][j] - c) * k);
}

// Silueta blanca sobre transparente (ícono monocromo de Android 13+ y ícono chico del aviso): solo cuenta la forma.
const inRing = (x, y, r) => { const d = Math.hypot(x, y); return d <= r && d >= r * HOLE; };

// r ≤ 0.4 deja el aro dentro de la zona segura de un ícono maskable. mode: 'rgb' (aro de color sobre negro), 'mono'
// (aro blanco con alfa) o un color [r, g, b] (aro de un solo color sobre negro, para los accesos directos).
function png(size, r, mode = 'rgb') {
  const S = 4, rows = [], alpha = mode === 'mono', ch = alpha ? 4 : 3;
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * ch);
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0, 0];
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const x = (px + (sx + 0.5) / S) / size - 0.5, y = (py + (sy + 0.5) / S) / size - 0.5;
        const c = alpha ? (inRing(x, y, r) ? [255, 255, 255, 255] : [0, 0, 0, 0])
          : Array.isArray(mode) ? (inRing(x, y, r) ? mode : BG) : colorAt(x, y, r);
        for (let j = 0; j < ch; j++) sum[j] += c[j];
      }
      if (alpha) { // blanco puro: el alfa lleva el antialias
        row.fill(255, 1 + px * 4, 1 + px * 4 + 3);
        row[1 + px * 4 + 3] = Math.round(sum[3] / (S * S));
      } else for (let j = 0; j < 3; j++) row[1 + px * 3 + j] = Math.round(sum[j] / (S * S));
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, alpha ? 6 : 2, 0, 0, 0], 8); // 8 bits, RGB o RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

const dir = new URL('../public/icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('icon-192.png', dir), png(192, 0.3));
writeFileSync(new URL('icon-512.png', dir), png(512, 0.3));
writeFileSync(new URL('apple-touch-icon.png', dir), png(180, 0.34));
// Maskable aparte (purpose "any maskable" en un solo ícono está desaconsejado): el aro llena el círculo seguro del 80 %.
writeFileSync(new URL('icon-maskable-192.png', dir), png(192, 0.38));
writeFileSync(new URL('icon-maskable-512.png', dir), png(512, 0.38));
// Monocromo para los íconos temáticos de Android 13+ y el ícono de la barra de estado de los avisos (badge).
writeFileSync(new URL('icon-mono-512.png', dir), png(512, 0.3, 'mono'));
writeFileSync(new URL('badge-96.png', dir), png(96, 0.42, 'mono'));
// /favicon.ico: el que piden Google y los navegadores en la raíz. Un ICO de 48 px con el PNG adentro.
const fav = png(48, 0.46), ico = Buffer.alloc(22);
ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico.set([48, 48, 0, 0, 1, 0, 24, 0], 6); ico.writeUInt32LE(fav.length, 14); ico.writeUInt32LE(22, 18);
writeFileSync(new URL('../favicon.ico', dir), Buffer.concat([ico, fav]));
// Accesos directos: un color por atajo para distinguirlos en el menú del ícono.
writeFileSync(new URL('shortcut-picks.png', dir), png(96, 0.36, STOPS[0]));
writeFileSync(new URL('shortcut-bets.png', dir), png(96, 0.36, STOPS[2]));
writeFileSync(new URL('shortcut-live.png', dir), png(96, 0.36, [0xff, 0x6b, 0x6b]));

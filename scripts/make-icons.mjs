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

// r ≤ 0.4 deja el aro dentro de la zona segura de un ícono maskable.
function png(size, r) {
  const S = 4, rows = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const c = colorAt((px + (sx + 0.5) / S) / size - 0.5, (py + (sy + 0.5) / S) / size - 0.5, r);
        for (let j = 0; j < 3; j++) sum[j] += c[j];
      }
      for (let j = 0; j < 3; j++) row[1 + px * 3 + j] = Math.round(sum[j] / (S * S));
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
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

const dir = new URL('../public/icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
// «any»: el aro grande, tal cual se ve en un escritorio o en la pantalla de arranque. «maskable»: el aro dentro de la
// zona segura (el sistema recorta el ícono en círculo o en la forma del tema). Atajos del ícono: 96 px.
writeFileSync(new URL('icon-192.png', dir), png(192, 0.38));
writeFileSync(new URL('icon-512.png', dir), png(512, 0.38));
writeFileSync(new URL('icon-maskable-192.png', dir), png(192, 0.3));
writeFileSync(new URL('icon-maskable-512.png', dir), png(512, 0.3));
writeFileSync(new URL('shortcut-96.png', dir), png(96, 0.36));
writeFileSync(new URL('apple-touch-icon.png', dir), png(180, 0.34));

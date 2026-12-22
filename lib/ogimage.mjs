// Imagen de 1200×630 que muestran WhatsApp, Telegram y X al compartir una página de pronóstico (lib/seo.mjs). PNG hecho a
// mano, sin dependencias: rectángulos, el aro del logo y texto con las letras de data/og-font.json
// (scripts/make-og-font.mjs). Sin escudos ni fotos: no se baja nada de terceros para armarla.
import { readFileSync } from 'node:fs';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

export const W = 1200, H = 630;
const PAD = 72;
const TEXT = [242, 245, 247], MUTED = [138, 148, 158], TRACK = [31, 38, 45];
const TEAL = [47, 226, 196], PEACH = [246, 164, 124], GREY = [98, 109, 120];

let fonts; // px -> { h, base, pad, glyphs, data }
const fontOf = (px) => (fonts ??= new Map(JSON.parse(readFileSync(new URL('../data/og-font.json', import.meta.url), 'utf8'))
  .map((f) => [f.px, { ...f, data: inflateSync(Buffer.from(f.data, 'base64')) }]))).get(px);
// Un carácter sin dibujo (ő, č…) sale sin la tilde; si ni así está, se omite.
const charsOf = (f, text) => [...String(text ?? '')].flatMap((c) => (f.glyphs[c] ? [c] : [...c.normalize('NFD')].filter((x) => f.glyphs[x])));
export const widthOf = (px, text) => { const f = fontOf(px); return charsOf(f, text).reduce((s, c) => s + f.glyphs[c][2], 0); };

/** El tamaño más grande en el que text cabe en max; si no cabe en ninguno, recortado con … en el menor. */
export function fit(text, max, sizes = [72, 52]) {
  const px = sizes.find((s) => widthOf(s, text) <= max);
  if (px) return { px, text };
  const small = sizes.at(-1);
  let t = String(text);
  while (t && widthOf(small, `${t}…`) > max) t = t.slice(0, -1).trimEnd();
  return { px: small, text: `${t}…` };
}

function canvas() {
  const buf = Buffer.alloc(W * H * 3);
  const blend = (x, y, [r, g, b], a) => {
    if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
    const i = (y * W + x) * 3;
    buf[i] += (r - buf[i]) * a; buf[i + 1] += (g - buf[i + 1]) * a; buf[i + 2] += (b - buf[i + 2]) * a;
  };
  const rect = (x0, y0, w, h, color) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) blend(x, y, color, 1); };
  // y = línea base. align: 'left' | 'right' respecto de x.
  const text = (x, y, px, str, color, align = 'left') => {
    const f = fontOf(px);
    let at = align === 'right' ? x - widthOf(px, str) : x;
    for (const c of charsOf(f, str)) {
      const [off, w, adv] = f.glyphs[c], left = Math.round(at) - f.pad, top = y - f.base;
      for (let gy = 0; gy < f.h; gy++) for (let gx = 0; gx < w; gx++) blend(left + gx, top + gy, color, f.data[off + gy * w + gx] / 255);
      at += adv;
    }
  };
  const ring = (cx, cy, r, hole) => {
    for (let y = cy - r - 1; y <= cy + r + 1; y++) for (let x = cx - r - 1; x <= cx + r + 1; x++) {
      const d = Math.hypot(x - cx, y - cy), a = Math.min(1, Math.max(0, r - d + 0.5)) * Math.min(1, Math.max(0, d - hole + 0.5));
      const k = (x - cx + r) / (2 * r);
      blend(x, y, TEAL.map((v, i) => v + (PEACH[i] - v) * k), a);
    }
  };
  return { buf, rect, text, ring };
}

function png(rgb) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * league, home, away, when: textos. score: [local, visitante] si ya terminó.
 * probs: [{ label, p }] en orden local, (empate,) visitante; vacío = sin barra.
 */
export function gameImage({ league, home, away, when, score = null, probs = [] }) {
  const { buf, rect, text, ring } = canvas();
  ring(PAD + 24, 74, 24, 13);
  text(PAD + 64, 85, 30, 'oddsybet', TEXT);
  text(W - PAD, 85, 30, league, MUTED, 'right');
  const room = W - PAD * 2 - (score ? 170 : 0);
  // Los dos nombres del mismo tamaño: el que pida el más largo.
  const [a, b] = [fit(home, room), fit(away, room)], px = Math.min(a.px, b.px);
  text(PAD, 210, px, a.text, TEXT);
  text(PAD, 300, px, b.text, TEXT);
  if (score) { text(W - PAD, 210, 72, score[0], TEXT, 'right'); text(W - PAD, 300, 72, score[1], TEXT, 'right'); }
  text(PAD, 358, 30, when, MUTED);
  if (probs.length) {
    const full = W - PAD * 2, colors = probs.length === 3 ? [TEAL, GREY, PEACH] : [TEAL, PEACH];
    const col = Math.floor(full / probs.length);
    let x = PAD;
    rect(PAD, 410, full, 14, TRACK);
    probs.forEach(({ label, p }, i) => {
      const w = i === probs.length - 1 ? PAD + full - x : Math.round(full * p);
      rect(x, 410, Math.max(0, w - (i < probs.length - 1 ? 4 : 0)), 14, colors[i]);
      x += w;
      const last = i === probs.length - 1, tx = last ? W - PAD : PAD + col * i, align = last ? 'right' : 'left';
      text(tx, 498, 52, `${Math.round(p * 100)} %`, colors[i] === GREY ? TEXT : colors[i], align);
      text(tx, 536, 30, fit(label, col - 24, [30]).text, MUTED, align);
    });
  }
  text(PAD, 594, 30, '+18 · Probabilidad según Oddsy. Ninguna apuesta es segura.', MUTED);
  return png(buf);
}

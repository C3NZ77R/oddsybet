// Compartir un pick como imagen: tarjeta de 1080×1350 dibujada en canvas (sin librerías) y enviada con Web Share; sin
// Web Share de archivos (escritorio), se descarga. El botón lleva los textos en data-share-card (JSON).
import { RG_LINE } from './shell.js';

const W = 1080, H = 1350, PAD = 88;
const STOPS = ['#2fe2c4', '#a6e98f', '#f6a47c'];

/** Parte el texto en líneas que caben en maxW con el font del contexto (como mucho max líneas, con … al final). */
export function wrap(ctx, text, maxW, max = 4) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > max) { lines.length = max; lines[max - 1] = `${lines[max - 1].replace(/\s*\S+$/, '')}…`; }
  return lines;
}

export function drawCard(canvas, c) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(200, 0, 0, 200, 0, 900);
  glow.addColorStop(0, '#0f3b35'); glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  const grad = ctx.createLinearGradient(PAD, 0, W - PAD, 0);
  STOPS.forEach((s, i) => grad.addColorStop(i / (STOPS.length - 1), s));

  // Marca: el aro del logo y «oddsybet».
  ctx.lineWidth = 16; ctx.strokeStyle = grad;
  ctx.beginPath(); ctx.arc(PAD + 30, PAD + 30, 26, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#f2f5f7'; ctx.font = '700 44px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('oddsybet', PAD + 80, PAD + 32);

  ctx.textBaseline = 'alphabetic';
  let y = 330;
  ctx.fillStyle = '#8a949e'; ctx.font = '500 38px Inter, system-ui, sans-serif';
  for (const l of wrap(ctx, c.sub, W - PAD * 2, 2)) { ctx.fillText(l, PAD, y); y += 50; }
  if (c.when) { ctx.fillText(c.when, PAD, y); y += 50; }
  y += 40;
  ctx.fillStyle = '#f2f5f7'; ctx.font = '800 76px Inter, system-ui, sans-serif';
  for (const l of wrap(ctx, c.title, W - PAD * 2, 4)) { ctx.fillText(l, PAD, y + 60); y += 92; }

  // Probabilidad grande y cuota mínima.
  y = Math.max(y + 80, 900);
  ctx.fillStyle = grad; ctx.font = '800 150px Inter, system-ui, sans-serif';
  ctx.fillText(c.pct ?? '', PAD, y);
  ctx.fillStyle = '#8a949e'; ctx.font = '500 36px Inter, system-ui, sans-serif';
  ctx.fillText('probabilidad según Oddsy', PAD, y + 56);
  if (c.odds && c.odds !== '—') {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f2f5f7'; ctx.font = '800 96px Inter, system-ui, sans-serif';
    ctx.fillText(c.odds, W - PAD, y);
    ctx.fillStyle = '#8a949e'; ctx.font = '500 36px Inter, system-ui, sans-serif';
    ctx.fillText('cuota mínima', W - PAD, y + 56);
    ctx.textAlign = 'left';
  }
  ctx.fillStyle = '#5d6670'; ctx.font = '500 30px Inter, system-ui, sans-serif';
  for (const [i, l] of wrap(ctx, RG_LINE, W - PAD * 2, 2).entries()) ctx.fillText(l, PAD, H - PAD - 40 + i * 40);
  return canvas;
}

async function share(c) {
  await document.fonts?.ready;
  const canvas = drawCard(document.createElement('canvas'), c);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('No se pudo crear la imagen');
  const file = new File([blob], 'oddsy-pick.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Pick de Oddsy', text: `${c.title} · ${c.pct}` });
    } catch (err) {
      if (err?.name !== 'AbortError') throw err; // cerrar el menú de compartir no es un error
    }
    return;
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'oddsy-pick.png' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function initShareCards(toast) {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-share-card]');
    if (!btn) return;
    let c;
    try { c = JSON.parse(btn.dataset.shareCard); } catch { return; }
    btn.disabled = true;
    share(c).catch((err) => toast(`No pude compartir la imagen: ${err.message}`)).finally(() => { btn.disabled = false; });
  });
}

// Motor de los videos cortos de Oddsy: canvas 2D con cámara 3D propia, todo función del tiempo (sin estado), para poder
// renderizar cuadro a cuadro y repetir siempre el mismo resultado.
export const W = 720, H = 1280, FPS = 30;
export const C = { negro: '#000', texto: '#f3f6f8', tinta: '#06100c', futbol: '#45d483', futbol2: '#3cc877', basket: '#ff9a3d', basket2: '#f58a2a', tenis: '#d6f04a', tenis2: '#c6e035',
  gris: '#98a3ad', panel: '#161b1f', linea: '#2b343b', teal: '#2fe2c4', mint: '#a6e98f', peach: '#f6a47c', rosa: '#d14b8f', arcilla: '#c4532a', arcilla2: '#b34823', cemento: '#2d62bd', cemento2: '#2554a6', no: '#ff7a7a' };

// ── tiempo ──
const lim = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const bez = (x1, y1, x2, y2) => x => { if (x <= 0) return 0; if (x >= 1) return 1; let a = 0, b = 1, u = x; for (let i = 0; i < 22; i++) { u = (a + b) / 2; const v = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u; if (v < x) a = u; else b = u; } return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u; };
export const E = { lin: x => lim(x), sale: bez(.16, 1, .3, 1), entra: bez(.6, 0, .9, .3), va: bez(.72, 0, .2, 1), suave: bez(.45, 0, .55, 1), cae: x => lim(x) ** 2, frena: x => 1 - (1 - lim(x)) ** 2 };
export const pr = (t, a, b, e = E.va) => e(lim((t - a) / (b - a)));   // avance 0..1 entre dos tiempos
export const mz = (a, b, p) => a + (b - a) * p;
export { lim };
export const azar = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
// valor por tramos: claves(t, [[0, 90], [2, 67, E.va]]) → cada tramo termina en ese tiempo y valor
export const claves = (t, k) => { let v = k[0][1]; for (let i = 1; i < k.length; i++) { const [b, val, e, a] = k[i], de = a ?? k[i - 1][0]; if (t >= de) v = mz(k[i - 1][1], val, pr(t, de, b, e ?? E.va)); } return v; };
export const hex = (h, a = 1) => { const n = parseInt(h.length === 4 ? [...h.slice(1)].map(c => c + c).join('') : h.slice(1), 16); return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`; };
export const mezcla = (a, b, p) => { const r = h => { const n = parseInt(h.length === 4 ? [...h.slice(1)].map(c => c + c).join('') : h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }, x = r(a), y = r(b); return `rgb(${x.map((v, i) => Math.round(mz(v, y[i], lim(p)))).join(',')})`; };

// ── lienzo ──
export let g; export const usar = ctx => { g = ctx; };
export const avisos = new Set();
export const fondo = c => { g.fillStyle = c; g.fillRect(0, 0, W, H); };
export const caja = (x, y, w, h, r, c) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = c; g.fill(); };
export const disco = (x, y, r, c) => { g.beginPath(); g.arc(x, y, Math.max(0, r), 0, 7); g.fillStyle = c; g.fill(); };
export const raya = (x1, y1, x2, y2, w, c, cap = 'butt') => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineWidth = w; g.strokeStyle = c; g.lineCap = cap; g.stroke(); };
export const con = (fn, { x = 0, y = 0, e = 1, ex, ey, rot = 0, alfa = 1 } = {}) => { if (alfa <= 0) return; g.save(); g.translate(x, y); g.rotate(rot); g.scale(ex ?? e, ey ?? e); g.globalAlpha *= alfa; fn(); g.restore(); };
export const recorte = (forma, fn) => { g.save(); g.beginPath(); forma(); g.clip(); fn(); g.restore(); };

// ── texto ──
const pone = (tam, peso, esp) => { g.font = `${peso} ${tam}px Inter`; g.letterSpacing = `${(esp ?? (tam > 150 ? -.055 : tam > 80 ? -.042 : -.026)) * tam}px`; g.textBaseline = 'alphabetic'; };
const trozos = (s, color, acento) => s.split(/(\{[^}]*\})/).filter(Boolean).map(x => x[0] === '{' ? [x.slice(1, -1), acento] : [x, color]);
export const ancho = (s, tam, peso = 800, esp) => { pone(tam, peso, esp); return trozos(s).reduce((n, [x]) => n + g.measureText(x).width, 0); };
export const txt = (s, x, y, { tam = 56, peso = 800, color = C.texto, acento = color, alin = 'left', esp, revisa = true, alfa = 1 } = {}) => {
  if (alfa <= 0) return; const w = ancho(s, tam, peso, esp), z = (esp ?? (tam > 150 ? -.055 : tam > 80 ? -.042 : -.026)) * tam; let x0 = alin === 'center' ? x - (w - z) / 2 : alin === 'right' ? x - w + z : x;
  if (revisa) { const m = g.getTransform(); if (m.b === 0) { const a = m.a * x0 + m.e, b = m.a * (x0 + w) + m.e, base = m.d * y + m.f, f = tam * m.a; if (f < 43.5) avisos.add(`letra chica ${f.toFixed(0)}: ${s}`); if (a < 34 || b > W - 34) avisos.add(`se sale ${a.toFixed(0)}–${b.toFixed(0)}: ${s}`); if (base > H - 118 || base - tam * .74 < 62) avisos.add(`fuera del margen y=${base.toFixed(0)}: ${s}`); } }
  g.save(); g.globalAlpha *= alfa; g.textAlign = 'left'; for (const [q, c] of trozos(s, color, acento)) { g.fillStyle = c; g.fillText(q, x0, y); x0 += g.measureText(q).width; } g.restore();
};
// Líneas que suben desde una máscara y se van hacia arriba. de/a = cuándo entra y cuándo ya no está.
export const lineas = (t, ls, { x = 56, y, tam = 72, alto = 1.04, de = 0, a = 1e9, paso = .075, dur = .75, fuera = .38, ...o }) => {
  if (t < de || t >= a) return; pone(tam, o.peso ?? 800, o.esp);
  ls.forEach((s, i) => { const b = y + i * tam * alto, ent = pr(t, de + i * paso, de + i * paso + dur, E.sale), sal = pr(t, a - fuera - (ls.length - 1 - i) * .03, a - (ls.length - 1 - i) * .03, E.entra), d = (1 - ent) * 1.25 - sal * 1.25;
    if (ent <= 0 || sal >= 1) return; const quieto = Math.abs(d) < .001;
    recorte(() => g.rect(-W, b - tam * .97, W * 3, tam * 1.24), () => txt(s, x, b + d * tam, { tam, ...o, revisa: quieto && o.revisa !== false })); });
};
// Rodillo de números (cuentakilómetros). v es continuo; dec = decimales fijos con separador sep.
export const rodillo = (v, x, y, { tam = 300, peso = 800, color = C.texto, alin = 'left', dec = 0, sep = ',', sufijo = '', celda, alfa = 1, minimo = 1, rueda = 1 } = {}) => {
  if (alfa <= 0) return; pone(tam, peso, -.055); const cd = celda ?? tam * .625, m = Math.max(0, v) * 10 ** dec, n = Math.max(minimo + dec, Math.floor(m + 1e-6).toString().length), ws = dec ? tam * .27 : 0, wsuf = sufijo ? ancho(sufijo, tam, peso, -.055) : 0; const u0 = k => m / 10 ** k, giroDe = k => { const u = u0(k), f = u - Math.floor(u + 1e-9); return E.suave(k === 0 ? (rueda < .06 ? 0 : lim((f - 1 + rueda) / rueda)) : rueda < .5 ? 0 : lim((f - (1 - 10 ** -k)) / 10 ** -k)); }, anc = d => g.measureText(d % 10).width, celdaDe = k => { const d = Math.floor(u0(k) + 1e-9) % 10; return mz(cd, mz(anc(d), anc(d + 1), giroDe(k)), rueda); }, cs = Array.from({ length: n }, (_, k) => celdaDe(k)); let total = cs.reduce((a, b) => a + b, 0) + ws + wsuf;
  let x0 = alin === 'center' ? x - total / 2 : alin === 'right' ? x - total : x; g.save(); g.globalAlpha *= alfa; g.fillStyle = color; g.beginPath(); g.rect(x0 - tam, y - tam * .8, total + tam * 2, tam * .9); g.clip();
  pone(tam, peso, 0); g.textAlign = 'center';
  for (let k = n - 1; k >= 0; k--) { const cd = cs[k], d = Math.floor(u0(k) + 1e-9) % 10, e = giroDe(k);
    g.fillText(d, x0 + cd / 2, y - e * tam * .92); if (e > 0) g.fillText((d + 1) % 10, x0 + cd / 2, y + (1 - e) * tam * .92); x0 += cd; if (dec && k === dec) { g.fillText(sep, x0 + ws / 2 - tam * .01, y); x0 += ws; } }
  if (sufijo) { g.textAlign = 'left'; pone(tam, peso, -.055); g.fillText(sufijo, x0, y); } g.restore();
};

// Conteo: el rodillo solo gira cuando va despacio; a toda velocidad cambia de cifra en seco
export const conteo = (t, fn, x, y, o = {}) => { const v = fn(t), k = 10 ** (o.dec ?? 0), vel = Math.abs(fn(t + .01) - fn(t - .01)) * 50 * k; rodillo(v + 1e-7, x, y, { ...o, rueda: lim((20 - vel) / 14) }); };

// ── aro de colores: medidor de probabilidad ──
const ARO = [[0, 0x2f, 0xe2, 0xc4], [.34, 0xa6, 0xe9, 0x8f], [.67, 0xf6, 0xa4, 0x7c], [1, 0xd1, 0x4b, 0x8f]];
const colorAro = u => { let i = 0; while (i < 2 && u > ARO[i + 1][0]) i++; const a = ARO[i], b = ARO[i + 1], p = lim((u - a[0]) / (b[0] - a[0])); return `rgb(${[1, 2, 3].map(k => Math.round(mz(a[k], b[k], p))).join(',')})`; };
export const aro = (x, y, r, w, p, { pista = C.linea, alfa = 1 } = {}) => { g.save(); g.globalAlpha *= alfa; g.lineWidth = w; g.lineCap = 'butt'; if (pista) { g.beginPath(); g.arc(x, y, r, 0, 7); g.strokeStyle = pista; g.stroke(); }
  if (p > .0005) { const c = g.createConicGradient(-Math.PI / 2, x, y); for (const [u, ...k] of ARO) c.addColorStop(u, `rgb(${k})`); g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(p, .99999)); g.strokeStyle = c; g.stroke();
    if (p < .999) { const a = -Math.PI / 2 + Math.PI * 2 * p; disco(x, y - r, w / 2, colorAro(0)); disco(x + Math.cos(a) * r, y + Math.sin(a) * r, w / 2, colorAro(p)); } } g.restore(); };
// Firma: pastilla negra con el aro y el nombre
export const firma = (t, de, x = W / 2, y = 1096) => { const p = pr(t, de, de + .7, E.sale), q = pr(t, de + .15, de + 1.15, E.va); if (p <= 0) return; con(() => { caja(-126, -46, 252, 92, 46, '#000'); g.save(); g.lineWidth = 11; const c = g.createConicGradient(Math.PI * 2 / 3, -78, 0); for (const [u, h] of [[0, C.teal], [.25, C.mint], [.5, C.peach], [.75, C.rosa], [1, C.teal]]) c.addColorStop(u, h); g.strokeStyle = c; g.beginPath(); g.arc(-78, 0, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * q); g.stroke(); g.restore(); txt('Oddsy', -40, 16, { tam: 47, peso: 800, revisa: false }); }, { x, y: y + (1 - p) * 60, alfa: p }); };

// ── vectores y cámara ──
export const V = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], sum: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], esc: (a, k) => a.map(v => v * k), dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cruz: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], uni: a => { const n = Math.hypot(...a) || 1; return a.map(v => v / n); }, mz: (a, b, p) => a.map((v, i) => mz(v, b[i], p)) };
export const giro = (eje, ang) => { const [x, y, z] = V.uni(eje), c = Math.cos(ang), s = Math.sin(ang), k = 1 - c; const M = [[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]]; return p => M.map(f => V.dot(f, p)); };
export const camara = ({ pos, mira, f = 1100, cx = W / 2, cy = H / 2 }) => {
  const F = V.uni(V.sub(mira, pos)), R = V.uni(V.cruz(F, [0, 1, 0])), U = V.cruz(R, F), CERCA = .12;
  const ve = p => { const d = V.sub(p, pos); return [V.dot(d, R), V.dot(d, U), V.dot(d, F)]; }, pan = v => [cx + v[0] / v[2] * f, cy - v[1] / v[2] * f];
  const cam = { pos, p: q => { const v = ve(q); return v[2] < CERCA ? null : { x: cx + v[0] / v[2] * f, y: cy - v[1] / v[2] * f, e: f / v[2], z: v[2] }; },
    poli(pts, color) { const v = pts.map(ve), s = []; for (let i = 0; i < v.length; i++) { const a = v[i], b = v[(i + 1) % v.length], ia = a[2] >= CERCA, ib = b[2] >= CERCA; if (ia) s.push(a); if (ia !== ib) s.push(V.mz(a, b, (CERCA - a[2]) / (b[2] - a[2]))); } if (s.length < 3) return; g.beginPath(); s.forEach((q, i) => { const [x, y] = pan(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.fillStyle = color; g.fill(); },
    // raya pintada en el piso (y constante) con ancho en metros
    piso([x1, z1], [x2, z2], w, color, y = 0) { const dx = x2 - x1, dz = z2 - z1, n = Math.hypot(dx, dz), a = -dz / n * w / 2, b = dx / n * w / 2; cam.poli([[x1 + a, y, z1 + b], [x2 + a, y, z2 + b], [x2 - a, y, z2 - b], [x1 - a, y, z1 - b]], color); },
    arco([cx0, cz0], r, a0, a1, w, color, y = 0) { const n = Math.max(8, Math.ceil(Math.abs(a1 - a0) * 12)); for (let i = 0; i < n; i++) { const u = mz(a0, a1, i / n), v = mz(a0, a1, (i + 1.03) / n), q = (r0, k) => [cx0 + Math.cos(k) * r0, y, cz0 + Math.sin(k) * r0]; cam.poli([q(r - w / 2, u), q(r + w / 2, u), q(r + w / 2, v), q(r - w / 2, v)], color); } },
    elipse(c, r, color, ry = r) { const pts = []; for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; pts.push([c[0] + Math.cos(a) * r, c[1], c[2] + Math.sin(a) * ry]); } cam.poli(pts, color); },
    tubo(a, b, w, color) { const p = cam.p(a), q = cam.p(b); if (!p || !q) return; const an = Math.atan2(q.y - p.y, q.x - p.x) + Math.PI / 2, r = p.e * w / 2, s = q.e * w / 2; g.beginPath(); g.arc(p.x, p.y, r, an, an + Math.PI); g.arc(q.x, q.y, s, an + Math.PI, an + Math.PI * 2); g.closePath(); g.fillStyle = color; g.fill(); },
    hilo(pts, w, color) { g.beginPath(); let hay = false; for (const q of pts) { const p = cam.p(q); if (!p) { hay = false; continue; } hay ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); hay = true; } g.lineWidth = w; g.strokeStyle = color; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); } };
  return cam;
};

// ── balones con sus costuras reales, girando ──
const FI = (1 + Math.sqrt(5)) / 2, ICO = [];
for (const a of [-1, 1]) for (const b of [-FI, FI]) ICO.push([0, a, b], [a, b, 0], [b, 0, a]);
const VERT = ICO.map(V.uni), PENTA = VERT.map(v => { const vec = VERT.filter(o => o !== v && V.dot(o, v) > .3), u = V.uni(V.sub(vec[0], V.esc(v, V.dot(vec[0], v)))), w = V.cruz(v, u); return vec.map(o => { const d = V.uni(V.sub(o, V.esc(v, V.dot(o, v)))); return { an: Math.atan2(V.dot(d, w), V.dot(d, u)), p: V.uni(V.sum(V.esc(v, Math.cos(.345)), d, Math.sin(.345))), o }; }).sort((a, b) => a.an - b.an); });
const COSTURAS = PENTA.flatMap((ps, i) => ps.filter(q => VERT.indexOf(q.o) > i).map(q => { const j = VERT.indexOf(q.o), z = PENTA[j].find(k => k.o === VERT[i]); return [q.p, z.p]; }));
const vuelta = (fn, n = 90) => Array.from({ length: n + 1 }, (_, i) => V.uni(fn(i / n * Math.PI * 2)));
const S_BASKET = [vuelta(a => [0, Math.cos(a), Math.sin(a)]), vuelta(a => [Math.cos(a), 0, Math.sin(a)]), vuelta(a => [Math.cos(.86), Math.sin(.86) * Math.cos(a), Math.sin(.86) * Math.sin(a)]), vuelta(a => [-Math.cos(.86), Math.sin(.86) * Math.cos(a), Math.sin(.86) * Math.sin(a)])];
const S_TENIS = [vuelta(a => [.72 * Math.cos(a) + .28 * Math.cos(3 * a), .72 * Math.sin(a) - .28 * Math.sin(3 * a), 2 * Math.sqrt(.72 * .28) * Math.sin(2 * a)], 140)];
const curvas = (cs, rot, r, w, color) => { g.beginPath(); for (const c of cs) { let hay = false; for (const p0 of c) { const [x, y, z] = rot(p0); if (z < -.03) { hay = false; continue; } hay ? g.lineTo(x * r, -y * r) : g.moveTo(x * r, -y * r); hay = true; } } g.lineWidth = w; g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); };
// tipo: futbol | basket | tenis. rot = función de giro. pieles alternas para cuando el fondo es del mismo color.
export const balon = (tipo, x, y, r, rot = giro([1, .4, .2], .6), { base, dib, sombra = .16, alfa = 1 } = {}) => {
  if (r < .5 || alfa <= 0) return; g.save(); g.globalAlpha *= alfa; g.translate(x, y); const b = base ?? { futbol: C.texto, basket: C.basket, tenis: C.tenis }[tipo], d = dib ?? { futbol: C.tinta, basket: C.tinta, tenis: C.texto }[tipo]; disco(0, 0, r, b); g.beginPath(); g.arc(0, 0, r, 0, 7); g.clip();
  if (tipo === 'futbol') { g.fillStyle = d; for (const ps of PENTA) { const q = ps.map(k => rot(k.p)); if (q.every(k => k[2] < 0)) continue; g.beginPath(); q.forEach(([a, c, z], i) => { let u = a, v = c; if (z < 0) { const n = Math.hypot(a, c) || 1; u = a / n * 1.02; v = c / n * 1.02; } i ? g.lineTo(u * r, -v * r) : g.moveTo(u * r, -v * r); }); g.closePath(); g.fill(); } curvas(COSTURAS, rot, r, Math.max(.8, r * .035), d); }
  else curvas(tipo === 'basket' ? S_BASKET : S_TENIS, rot, r, Math.max(1, r * (tipo === 'basket' ? .055 : .1)), d);
  if (sombra) { g.beginPath(); g.arc(0, 0, r * 1.02, 0, Math.PI * 2); g.moveTo(r * .83, -r * .22); g.arc(-r * .2, -r * .22, r * 1.03, 0, Math.PI * 2); g.fillStyle = `rgba(6,16,12,${sombra})`; g.fill('evenodd'); } g.restore();
};

// ── piezas ──
export const camiseta = (tipo, x, y, e, color, num, tinta, { alfa = 1, rot = 0, borde } = {}) => con(() => { g.beginPath();
  if (tipo === 'futbol') { g.moveTo(-36, -108); g.quadraticCurveTo(0, -80, 36, -108); g.lineTo(66, -98); g.quadraticCurveTo(84, -91, 94, -74); g.lineTo(126, -22); g.lineTo(84, 6); g.lineTo(66, -20); g.lineTo(66, 104); g.quadraticCurveTo(66, 112, 58, 112); g.lineTo(-58, 112); g.quadraticCurveTo(-66, 112, -66, 104); g.lineTo(-66, -20); g.lineTo(-84, 6); g.lineTo(-126, -22); g.lineTo(-94, -74); g.quadraticCurveTo(-84, -91, -66, -98); g.closePath(); }
  else { g.moveTo(-64, -112); g.lineTo(-34, -112); g.bezierCurveTo(-30, -58, 30, -58, 34, -112); g.lineTo(64, -112); g.bezierCurveTo(60, -58, 66, -34, 84, -22); g.lineTo(84, 104); g.quadraticCurveTo(84, 112, 76, 112); g.lineTo(-76, 112); g.quadraticCurveTo(-84, 112, -84, 104); g.lineTo(-84, -22); g.bezierCurveTo(-66, -34, -60, -58, -64, -112); g.closePath(); }
  if (color) { g.fillStyle = color; g.fill(); } if (borde) { g.lineWidth = 5 / e; g.strokeStyle = borde; g.lineJoin = 'round'; g.setLineDash([14 / e, 11 / e]); g.stroke(); g.setLineDash([]); }
  if (num != null) txt(String(num), 0, 62, { tam: String(num).length > 2 ? 72 : 96, color: tinta, alin: 'center', revisa: false }); }, { x, y, e, alfa, rot });
// Boleto de apuesta: papel con muescas
export const boleto = (x, y, w, h, color = C.texto, r = 26, muesca = .62) => { const m = h * muesca, k = 20; g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + r, r); g.lineTo(x + w, y + m - k); g.arc(x + w, y + m, k, -Math.PI / 2, Math.PI / 2, true); g.lineTo(x + w, y + h - r); g.arcTo(x + w, y + h, x + w - r, y + h, r); g.lineTo(x + r, y + h); g.arcTo(x, y + h, x, y + h - r, r); g.lineTo(x, y + m + k); g.arc(x, y + m, k, Math.PI / 2, -Math.PI / 2, true); g.lineTo(x, y + r); g.arcTo(x, y, x + r, y, r); g.closePath(); g.fillStyle = color; g.fill(); };
export const visto = (x, y, r, p, color, w = r * .2) => { if (p <= 0) return; const a = [-.42 * r, .04 * r], b = [-.1 * r, .36 * r], c = [.46 * r, -.32 * r], q = lim(p * 1), l1 = .35; g.save(); g.translate(x, y); g.beginPath(); g.moveTo(...a); const u = lim(q / l1), v = lim((q - l1) / (1 - l1)); g.lineTo(mz(a[0], b[0], u), mz(a[1], b[1], u)); if (v > 0) g.lineTo(mz(b[0], c[0], v), mz(b[1], c[1], v)); g.lineWidth = w; g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); g.restore(); };
export const equis = (x, y, r, p, color, w = r * .2) => { if (p <= 0) return; const u = lim(p * 2), v = lim(p * 2 - 1); raya(x - r, y - r, mz(x - r, x + r, u), mz(y - r, y + r, u), w, color, 'round'); if (v > 0) raya(x + r, y - r, mz(x + r, x - r, v), mz(y - r, y + r, v), w, color, 'round'); };
export const flechaVuelta = (x, y, r, p, color, w = r * .2) => { if (p <= 0) return; g.save(); g.translate(x, y); g.beginPath(); const a0 = -.3, a1 = a0 - Math.PI * 1.55 * p; g.arc(0, 0, r, a0, a1, true); g.lineWidth = w; g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); const ex = Math.cos(a1) * r, ey = Math.sin(a1) * r, d = a1 - Math.PI / 2; g.beginPath(); for (const s of [2.5, -2.5]) { g.moveTo(ex, ey); g.lineTo(ex + Math.cos(d + s) * r * .55, ey + Math.sin(d + s) * r * .55); } g.stroke(); g.restore(); };

// ── cambios de escena ──
export const sube = (t, de, fn, dur = .6) => { const p = pr(t, de, de + dur, E.va); if (p > 0) p < 1 ? recorte(() => g.rect(0, H * (1 - p), W, H), fn) : fn(); };
export const barre = (t, de, fn, dur = .6, izq = false) => { const p = pr(t, de, de + dur, E.va); if (p > 0) p < 1 ? recorte(() => g.rect(izq ? 0 : W * (1 - p), 0, W * p, H), fn) : fn(); };
export const iris = (t, de, x, y, fn, dur = .7) => { const p = pr(t, de, de + dur, E.va); if (p > 0) p < 1 ? recorte(() => g.arc(x, y, p * 1500, 0, 7), fn) : fn(); };

// ── canchas ──
export const canchaFutbol = (cam, { a = C.futbol, b = C.futbol2, linea = C.texto, largo = 40, medio = 34, punto = false } = {}) => { const paso = 5.5; for (let z = -8; z < largo; z += paso) cam.poli([[-medio, 0, z], [medio, 0, z], [medio, 0, z + paso + .03], [-medio, 0, z + paso + .03]], Math.round((z + 8) / paso) % 2 ? a : b);
  const w = .12; cam.piso([-medio, 0], [medio, 0], w, linea); for (const s of [-1, 1]) { cam.piso([s * 9.16, 0], [s * 9.16, 5.5], w, linea); cam.piso([s * 20.16, 0], [s * 20.16, 16.5], w, linea); } cam.piso([-9.22, 5.5], [9.22, 5.5], w, linea); cam.piso([-20.2, 16.5], [20.2, 16.5], w, linea); if (punto) cam.elipse([0, 0, 11], .16, linea); cam.arco([0, 11], 9.15, .64, Math.PI - .64, w, linea); };
export const portico = (cam, bulto = () => 0, { red = hex(C.texto, .42), palo = C.texto } = {}) => { const X = 3.66, Y = 2.44, Z = -1.9, nx = 22, ny = 9, P = (i, j) => { const x = mz(-X, X, i / nx), y = Y * j / ny; return [x, y, mz(Z, Z * .55, j / ny) - bulto(x, y)]; };
  for (let i = 0; i <= nx; i++) cam.hilo(Array.from({ length: ny + 1 }, (_, j) => P(i, j)), 1.6, red); for (let j = 0; j <= ny; j++) cam.hilo(Array.from({ length: nx + 1 }, (_, i) => P(i, j)), 1.6, red);
  for (const s of [-1, 1]) for (let j = 0; j <= ny; j += 1) cam.hilo([[s * X, Y * j / ny, 0], P(s < 0 ? 0 : nx, j)], 1.6, red); for (let i = 0; i <= nx; i += 2) cam.hilo([[mz(-X, X, i / nx), Y, 0], P(i, ny)], 1.6, red);
  cam.tubo([-X, 0, 0], [-X, Y, 0], .13, palo); cam.tubo([X, 0, 0], [X, Y, 0], .13, palo); cam.tubo([-X, Y, 0], [X, Y, 0], .13, palo); };
// Tribuna: cabezas que saltan cuando fiesta > 0
export const tribuna = (cam, t, fiesta = 0, filas = 6, colores = ['#1d242a', '#252d34', '#181e23', '#2d363e'], vivo = C.futbol, zt = -9) => { for (let f = filas - 1; f >= 0; f--) for (let i = -30; i <= 30; i++) { const s = f * 61 + i + 40, salto = fiesta * Math.abs(Math.sin(t * (5 + azar(s) * 2) + azar(s + 9) * 6)) * .5 * (azar(s + 3) < .3 ? 1 : 0), p = cam.p([i * .82 + azar(s) * .3 + f % 2 * .4, 1.5 + f * .72 + salto, zt - f * .95]); if (!p || p.x < -20 || p.x > W + 20) continue; disco(p.x, p.y, p.e * .3, fiesta > .05 && azar(s + 3) < .16 * fiesta ? vivo : colores[Math.floor(azar(s + 5) * colores.length)]); } };
// Básquet: tablero y cesta en 3D (centro del aro en [0, 3.05, 0]). golpe = segundos desde que la bola tocó la red (<0: quieta)
export const tablero = (cam, { cristal = '#161b1f', marco = C.texto } = {}) => { const z = -.38, q = (x0, x1, y0, y1, c, zz = z) => cam.poli([[x0, y0, zz], [x1, y0, zz], [x1, y1, zz], [x0, y1, zz]], c); cam.tubo([0, 3.2, z - .1], [0, 3.2, z - 1.6], .16, '#262e35'); q(-.915, .915, 2.9, 3.97, marco); q(-.875, .875, 2.94, 3.93, cristal); q(-.305, .305, 3.05, 3.51, marco); q(-.262, .262, 3.093, 3.467, cristal); };
export const cesta = (cam, parte, golpe = -1, { hierro = C.basket, red = C.texto } = {}) => { const R = .2286, Yo = 3.05, n = 12, L = 6, s = golpe, jala = s > 0 ? Math.exp(-3.2 * s) * Math.sin(Math.min(1, s / .1) * Math.PI / 2) * Math.cos(s * 11) : 0, P = (i, j) => { const u = j / L, an = (i + (j % 2) * .5) / n * Math.PI * 2, r = R * mz(1, .55, u ** .8) * (1 + jala * .5 * Math.sin(u * Math.PI)); return [Math.cos(an) * r, Yo - .44 * u * (1 - jala * .22), Math.sin(an) * r]; };
  const frente = i => Math.sin((i + .5) / n * Math.PI * 2) > 0, ver = parte === 'frente'; for (let i = 0; i < n; i++) { if (frente(i) !== ver) continue; for (let j = 0; j < L; j++) { const d = j % 2; cam.hilo([P(i, j), P(i + d, j + 1)], Math.max(1.6, cam.p([0, Yo, 0]).e * .011), hex(red, ver ? .95 : .5)); cam.hilo([P(i, j), P(i + d - 1, j + 1)], Math.max(1.6, cam.p([0, Yo, 0]).e * .011), hex(red, ver ? .95 : .5)); } }
  const a0 = ver ? 0 : Math.PI, pts = Array.from({ length: 25 }, (_, i) => { const a = a0 + i / 24 * Math.PI; return [Math.cos(a) * R, Yo, Math.sin(a) * R]; }); if (!ver) cam.tubo([0, Yo, -R], [0, Yo, -.38], .05, hierro); cam.hilo(pts, cam.p([0, Yo, 0]).e * .036, hierro); };
export const duela = (cam, { piso = C.basket, linea = C.tinta, z0 = -1.575 } = {}) => { cam.poli([[-900, 0, -900], [900, 0, -900], [30, 0, 30], [-30, 0, 30]], piso); const w = .07, l = linea; cam.piso([-7.62, z0], [7.62, z0], w, l); for (const s of [-1, 1]) { cam.piso([s * 7.62, z0], [s * 7.62, 14], w, l); cam.piso([s * 2.44, z0], [s * 2.44, z0 + 5.79], w, l); } cam.piso([-2.44, z0 + 5.79], [2.44, z0 + 5.79], w, l); cam.arco([0, z0 + 5.79], 1.83, 0, Math.PI * 2, w, l); cam.arco([0, 0], 7.24, .39, Math.PI - .39, w, l); };
// Media cancha desde arriba: (x, y) = centro del aro, s = píxeles por metro, la línea de fondo queda abajo
export const mediaCancha = (x, y, s, c, w = 5) => con(() => { g.lineWidth = w / s; g.strokeStyle = c; g.beginPath(); g.moveTo(-9, 1.575); g.lineTo(9, 1.575); g.rect(-2.44, 1.575 - 5.79, 4.88, 5.79); g.moveTo(1.83, 1.575 - 5.79); g.arc(0, 1.575 - 5.79, 1.83, 0, Math.PI, true); g.moveTo(-6.7, 1.575); g.lineTo(-6.7, -2.74); g.arc(0, 0, 7.24, Math.PI + .388, -.388); g.lineTo(6.7, 1.575); g.moveTo(-.91, .38); g.lineTo(.91, .38); g.moveTo(.23, 0); g.arc(0, 0, .23, 0, 7); g.moveTo(1.22, 0); g.arc(0, 0, 1.22, 0, Math.PI, true); g.stroke(); }, { x, y, e: s });
// Tenis: cancha con la malla en z = 0; el fondo de acá es z = 11.885
export const canchaTenis = (cam, { piso = C.arcilla, fuera = C.arcilla2, linea = C.texto } = {}) => { cam.poli([[-40, 0, -40], [40, 0, -40], [40, 0, 24], [-40, 0, 24]], fuera); cam.poli([[-5.485, 0, -11.885], [5.485, 0, -11.885], [5.485, 0, 11.885], [-5.485, 0, 11.885]], piso); const w = .07; for (const x of [-5.485, -4.115, 4.115, 5.485]) cam.piso([x, -11.92], [x, 11.92], w, linea); for (const z of [-11.885, 11.885]) cam.piso([-5.5, z], [5.5, z], .1, linea); for (const z of [-6.4, 6.4]) cam.piso([-4.115, z], [4.115, z], w, linea); cam.piso([0, -6.4], [0, 6.4], w, linea); };
export const malla = (cam, { banda = C.texto, red = hex('#06100c', .42), pasos = 56 } = {}) => { const h = x => mz(.914, 1.07, (Math.abs(x) / 6.4) ** 2), X = 6.4; for (let i = 0; i <= pasos; i++) { const x = mz(-X, X, i / pasos); cam.hilo([[x, 0, 0], [x, h(x), 0]], 1.5, red); } for (let j = 1; j < 8; j++) cam.hilo(Array.from({ length: 13 }, (_, i) => { const x = mz(-X, X, i / 12); return [x, h(x) * j / 8, 0]; }), 1.5, red); for (let i = 0; i < 12; i++) { const a = mz(-X, X, i / 12), b = mz(-X, X, (i + 1) / 12); cam.poli([[a, h(a), 0], [b, h(b), 0], [b, h(b) - .075, 0], [a, h(a) - .075, 0]], banda); } cam.piso([0, 0], [0, .01], .05, banda); for (const s of [-1, 1]) cam.tubo([s * X, 0, 0], [s * X, 1.1, 0], .08, '#0b1114'); };
// Raqueta: centro de la cabeza en (0, 0), mango hacia abajo
export const raqueta = (x, y, e, rot, color, cuerdas, { grip = color, alfa = 1 } = {}) => con(() => { g.save(); g.beginPath(); g.ellipse(0, 0, 92, 120, 0, 0, 7); g.clip(); for (let i = -5; i <= 5; i++) raya(i * 16.5, -130, i * 16.5, 130, 3, cuerdas); for (let i = -7; i <= 7; i++) raya(-100, i * 16.5, 100, i * 16.5, 3, cuerdas); g.restore(); g.lineWidth = 19; g.strokeStyle = color; g.lineCap = 'round'; g.beginPath(); g.ellipse(0, 0, 92, 120, 0, 0, 7); g.stroke(); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 62, 92); g.quadraticCurveTo(s * 34, 150, s * 7, 196); g.stroke(); } raya(0, 200, 0, 250, 26, color); raya(0, 250, 0, 398, 36, grip, 'round'); }, { x, y, e, rot, alfa });

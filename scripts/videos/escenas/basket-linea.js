import { C, E, H, W, balon, barre, caja, camara, cesta, claves, con, conteo, disco, duela, firma, fondo, g, giro, hex, iris, lim, lineas, mezcla, mz, pr, raya, recorte, sube, tablero, txt } from '../motor.js';

const SUELTA = .85, LLEGA = 2.25, R = .121;
const tiro = t => { const de = [-1.08, 1.86, 4.0]; if (t < SUELTA) return [de[0] + Math.sin(t * 2) * .01, de[1] + Math.sin(t * 5) * .015, de[2]]; const p = (t - SUELTA) / (LLEGA - SUELTA); if (p <= 1) return [mz(de[0], 0, p), mz(de[1], 3.05, p) + 4 * .82 * p * (1 - p), mz(de[2], 0, p)]; const s = t - LLEGA; return [0, 3.05 - 1.6 * s - 3.4 * s * s, .02 * s]; };
function hazTiro(t) { fondo('#000'); const z = pr(t, .7, 2.5, E.va), cam = camara({ pos: [mz(-.75, .35, z), mz(1.55, 2.05, z), mz(5.9, 3.7, z)], mira: [mz(-.3, 0, z), mz(2.45, 2.86, z), 0], f: 1080, cy: 672 }), golpe = t - LLEGA, p = tiro(t), b = cam.p(p);
  duela(cam); tablero(cam); cesta(cam, 'atras', golpe); const s = cam.p([p[0], .01, p[2]]); if (s && p[1] < 6) con(() => disco(0, 0, .15 * s.e, hex(C.tinta, .25)), { x: s.x, y: s.y, ey: .25 }); const bola = () => b && b.y < 1500 && balon('basket', b.x, b.y, R * b.e, giro([1, .25, .1], t < SUELTA ? .7 : .7 + Math.min(t - SUELTA, 1.7) * 7), { sombra: .2 });
  const dentro = golpe > -.06 && p[1] > .4; if (dentro) bola(); cesta(cam, 'frente', golpe); if (!dentro) bola();
  lineas(t, ['Lleva 20 puntos.', 'Tira de tres…'], { y: 152, tam: 80, de: -.35, a: 2.35, fuera: .25 }); lineas(t, ['¡Adentro!'], { y: 190, tam: 118, color: C.basket, de: 2.35, a: 9 });
  const n = u => 20 + 3 * pr(u, 2.35, 3.15, E.va); con(() => conteo(t, n, 40, 1130, { tam: 300, celda: 186, color: C.tinta }), { alfa: pr(t, -.3, .05) }); con(() => txt('puntos', 432, 1130, { tam: 72, color: C.tinta }), { alfa: pr(t, -.2, .15) }); }

const L = 640;
function partida(t) { fondo('#000'); const a = pr(t, .35, 1.15, E.va), l = pr(t, 0, .55, E.va), q = pr(t, 2.1, 2.9, E.va), salto = pr(t, 1.55, 2.35, E.va); g.fillStyle = C.basket; g.fillRect(0, L * (1 - a), W, L * a + 1); raya(0, L, W * l, L, 14, C.texto);
  const filas = [[25, L - 480], [24, L - 320], [23, L - 160], [22, L + 160], [21, L + 320], [20, L + 480]]; filas.forEach(([n, y], i) => { const p = pr(t, .6 + Math.abs(i - 2.5) * .07, 1.2 + Math.abs(i - 2.5) * .07, E.sale), v = n === 23 ? 1 : .34 + .66 * 0; con(() => txt(String(n), 84, y + 32, { tam: 92, color: n > 22 ? C.tinta : C.texto, alfa: n === 23 && salto >= 1 ? 1 : n === 20 && salto < .5 ? 1 : .42, revisa: false }), { alfa: p }); });
  const yb = mz(L + 480, L - 160, salto), e = 1; balon('basket', 284, yb - Math.sin(salto * Math.PI) * 60, 62 * pr(t, .8, 1.2, E.sale) * e, giro([1, .3, 0], .6 - salto * 6), yb < L ? { base: C.tinta, dib: C.basket, sombra: 0 } : {});
  con(() => { caja(-150, -62, 300, 124, 62, C.texto); txt('22,5', 0, 33, { tam: 96, color: C.tinta, alin: 'center', revisa: false }); }, { x: 540, y: L, e: pr(t, .45, 1.05, E.sale) });
  lineas(t, ['Su línea:'], { x: 392, y: 536, tam: 66, color: C.tinta, de: .85, a: 99 }); lineas(t, ['Más'], { x: 392, y: 226, tam: 138, color: C.tinta, de: 2.5, a: 99 }); lineas(t, ['23 o más'], { x: 396, y: 302, tam: 58, peso: 700, color: C.tinta, de: 2.65, a: 99 }); lineas(t, ['Menos'], { x: 392, y: 970, tam: 90, de: 3.5, a: 99 }); lineas(t, ['22 o menos'], { x: 392, y: 1040, tam: 50, peso: 700, color: C.gris, de: 3.65, a: 99 }); }

const J = [24, 19, 27, 21, 30, 22, 25, 18, 20, 28];
function mueve(t) { fondo('#000'); const X0 = 56, BA = 1010, k = 21, ln = claves(t, [[1.2, 22.5], [4.0, 18.5, E.va, 3.1], [6.6, 27.5, E.va, 5.7]]), yl = BA - ln * k, l = pr(t, .75, 1.35, E.va);
  J.forEach((v, i) => { const p = pr(t, .1 + i * .05, .85 + i * .05, E.sale), h = v * k * p, s = lim((v - ln) * 2.5 + .5); caja(X0 + i * 61.3, BA - h, 50, h, 10, mezcla('#39434b', C.basket, l > .5 ? s : 0)); });
  raya(30, yl, mz(30, W - 30, l), yl, 9, C.texto); con(() => { caja(-92, -44, 184, 88, 44, C.texto); conteo(t, u => claves(u, [[1.2, 22.5], [4.0, 18.5, E.va, 3.1], [6.6, 27.5, E.va, 5.7]]), 0, 24, { tam: 68, celda: 41, dec: 1, color: C.tinta, alin: 'center' }); }, { x: 590, y: yl, e: pr(t, 1, 1.4, E.sale) });
  const s1 = [3.05, 5.65], pon = (a, b, de, hasta) => { lineas(t, a, { y: 150, tam: 72, de, a: hasta }); lineas(t, [b], { y: 1108, tam: 62, de: de + .35, a: hasta, acento: C.basket }); };
  pon(['La casa la pone', 'donde lo ve parejo'], 'Ejemplo: pasó {5 de 10}', .1, s1[0]); pon(['Si la baja: más', 'fácil, paga menos'], 'Ejemplo: pasó {9 de 10}', s1[0] + .02, s1[1]); pon(['Si la sube: más', 'difícil, paga más'], 'Ejemplo: pasó {2 de 10}', s1[1] + .02, 99); }

function cierre(t) { fondo(C.basket); const p = pr(t, .05, .8, E.va), s = Math.max(0, t - .35), cae = s < .5 ? 1 - (s / .5) ** 2 : 0, u = s - .5, r = 118, pic = u > 0 && u < .5 ? .1 * 4 * (u / .5) * (1 - u / .5) : 0; raya(0, 420, W * p, 420, 16, C.tinta); if (t > .35) balon('basket', 520, 420 - 8 - r - (cae + pic) * 520, r, giro([1, .4, .3], .7 + cae * 4), { base: C.tinta, dib: C.basket, sombra: 0 });
  lineas(t, ['No es si', 'juega bien.'], { y: 566, tam: 104, color: hex(C.tinta, .62), de: .55 }); lineas(t, ['Es si pasa', 'la raya.'], { y: 838, tam: 126, color: C.tinta, de: 1.25 }); firma(t, 1.9); }

export default { id: 'basket-linea', dur: 23.6,
  dibujar(t) { if (t < 5) hazTiro(t); if (t >= 4.2 && t < 11.2) sube(t, 4.2, () => partida(t - 4.45)); if (t >= 10.3) sube(t, 10.3, () => mueve(t - 10.5)); iris(t, 19.3, 590, 430, () => cierre(t - 19.4)); },
  portada() { fondo('#000'); const cam = camara({ pos: [.32, 1.75, 2.7], mira: [.02, 2.75, 0], f: 1010, cy: 830 }); g.fillStyle = C.basket; g.fillRect(0, 1010, W, 270); tablero(cam); cesta(cam, 'atras'); const b = cam.p([.02, 3.36, .05]); cesta(cam, 'frente'); balon('basket', b.x, b.y - 10, R * b.e * 1.15, giro([1, .3, .3], .8)); ['¿Qué es', 'una {línea}', '{de puntos}?'].forEach((s, i) => txt(s, 48, 168 + i * 118, { tam: 120, acento: C.basket })); } };

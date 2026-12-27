import { C, E, H, W, aro, balon, barre, caja, claves, con, conteo, disco, equis, firma, fondo, g, giro, hex, iris, lineas, mediaCancha, mz, pr, raya, sube, txt } from '../motor.js';

const FALLA = 6, CX = 360, CY = 1004, RA = 306;
function racha(t) { fondo(C.basket); mediaCancha(CX, CY, RA / 7.24, '#ec8420', 7); let hechos = 0;
  for (let i = 0; i < 10; i++) { const a = Math.PI * (1.035 + i / 9 * .93), x = CX + Math.cos(a) * RA, y = CY + Math.sin(a) * RA, de = .35 + i * .17, p = pr(t, de, de + .5, E.va), l = pr(t, de + .3, de + .5), alto = Math.sin(p * Math.PI) * 130; g.setLineDash([9, 9]); g.lineWidth = 4; g.strokeStyle = hex(C.tinta, .5); g.beginPath(); g.arc(x, y, 38, 0, 7); g.stroke(); g.setLineDash([]); if (p <= 0) continue;
    if (i !== FALLA) { balon('basket', mz(CX, x, p), mz(CY, y, p) - alto, 42 * mz(.6, 1, p), giro([1, .3, .2], p * 5 + i), { base: C.tinta, dib: C.basket, sombra: 0 }); if (l > .5) hechos++; } else equis(x, y, 17, pr(t, de + .2, de + .5), C.tinta, 9); }
  lineas(t, ['Pasó su línea', 'en 9 de sus', 'últimos 10.'], { y: 176, tam: 104, color: C.tinta, de: -.35, a: 9 });
  con(() => { txt(String(hechos), CX, 1000, { tam: 330, color: C.tinta, alin: 'center', revisa: false }); txt('de 10', CX, 1086, { tam: 76, color: C.tinta, alin: 'center' }); }, { alfa: pr(t, .5, .8) }); }

// Aro grande con el número adentro: 90 → 67 → 54
const P = [[.4, 0], [1.45, .9, E.va, .4], [4.35, .67, E.va, 3.1], [9.1, .54, E.va, 8]];
function mide(t) { fondo('#000'); const y = 640, r = 250, v = u => claves(u, P), p = v(t), g90 = pr(t, 3.2, 3.8), a90 = -Math.PI / 2 + Math.PI * 1.8; aro(CX, y, r, 60, p);
  if (g90 > 0) con(() => { raya(CX + Math.cos(a90) * (r - 40), y + Math.sin(a90) * (r - 40), CX + Math.cos(a90) * (r + 40), y + Math.sin(a90) * (r + 40), 8, C.texto, 'round'); }, { alfa: g90 });
  conteo(t, u => v(u) * 100, CX, y + 58, { tam: 164, celda: 102, alin: 'center', sufijo: ' %' });
  lineas(t, ['¿La próxima sale', '90 de cada 100?'], { y: 172, tam: 82, de: .05, a: 3 }); lineas(t, ['Lo medimos: se', 'cumplió el 67 %'], { y: 172, tam: 86, de: 3.05, a: 7.7 }); lineas(t, ['¿Y si pagaban', '1.70 o más?'], { y: 172, tam: 94, de: 7.75, a: 99 });
  lineas(t, ['708 casos con', '9 de 10 cumplidas'], { x: CX, alin: 'center', y: 1010, tam: 56, peso: 650, color: C.gris, de: 4.2, a: 7.7 }); lineas(t, ['Casi cara o sello'], { x: CX, alin: 'center', y: 996, tam: 68, de: 9, a: 99 }); lineas(t, ['1.126 casos con 8 o', 'más de 10 cumplidas'], { x: CX, alin: 'center', y: 1072, tam: 50, peso: 650, color: C.gris, de: 9.2, a: 99 }); }

// Una temporada tiene 82 partidos: diez son un pedacito
function pocos(t) { fondo('#000'); const col = 12, paso = 52.5, x0 = 71, y0 = 432; for (let i = 0; i < 82; i++) { const f = Math.floor(i / col), c = i % col, p = pr(t, .1 + (f + c) * .03, .6 + (f + c) * .03, E.sale), u = i >= 72 ? 1 : 0, l = u ? pr(t, .25 + (i - 72) * .03, .7 + (i - 72) * .03, E.sale) : pr(t, 1.7 + (71 - i) * .008, 2.0 + (71 - i) * .008); const x = x0 + c * paso, y = y0 + f * paso; if (u) balon('basket', x, y, 23 * l, giro([1, .4, .2], i), { sombra: 0 }); else disco(x, y, 20 * l, '#262e35'); }
  lineas(t, ['Diez partidos son', 'muy poquitos.'], { y: 158, tam: 76, de: .05, a: 99 }); lineas(t, ['En la NBA juegan 82.'], { y: 316, tam: 54, peso: 650, color: C.gris, de: 1.6, a: 99 }); lineas(t, ['Y la casa también', 've esa racha.'], { y: 946, tam: 75, color: C.basket, de: 2.7, a: 99 }); }

function cierre(t) { fondo(C.basket); mediaCancha(CX, 560, 62, '#ec8420', 8); lineas(t, ['Una racha', 'es pista,', 'no promesa.'], { y: 300, tam: 105, color: C.tinta, de: .1, paso: .1 });
  lineas(t, ['Apuesta solo lo que', 'puedes perder.'], { y: 800, tam: 64, peso: 700, color: C.tinta, de: 1.2 }); firma(t, 1.8); }

export default { id: 'basket-racha', dur: 25.2,
  dibujar(t) { if (t < 5) racha(t); if (t >= 4.1 && t < 16.6) iris(t, 4.1, CX, 900, () => mide(t - 4.3)); if (t >= 15.7) barre(t, 15.7, () => pocos(t - 15.9)); sube(t, 20.6, () => cierre(t - 20.7)); },
  portada() { fondo(C.basket); mediaCancha(CX, CY, RA / 7.24, '#ec8420', 7); for (let i = 0; i < 10; i++) { const a = Math.PI * (1.035 + i / 9 * .93), x = CX + Math.cos(a) * RA, y = CY + Math.sin(a) * RA; i !== FALLA ? balon('basket', x, y, 44, giro([1, .3, .2], i + 5), { base: C.tinta, dib: C.basket, sombra: 0 }) : equis(x, y, 20, 1, C.tinta, 11); } disco(CX, 976, 170, C.tinta); aro(CX, 976, 134, 38, .67, { pista: '#2b343b' }); txt('67 %', CX, 1006, { tam: 84, alin: 'center' }); ['9 de 10', 'no es 90 %'].forEach((s, i) => txt(s, 48, 210 + i * 146, { tam: [150, 122][i], color: C.tinta })); } };

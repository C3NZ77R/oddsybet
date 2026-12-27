import { C, E, H, W, balon, barre, caja, camiseta, con, disco, equis, firma, fondo, g, giro, hex, iris, lim, lineas, mz, pr, raya, recorte, sube, txt, visto } from '../motor.js';

const pasto = (alto = 200, dy = 0) => { fondo(C.futbol2); g.fillStyle = C.futbol; for (let i = 0; i < 8; i += 2) g.fillRect(0, i * alto + dy, W, alto); };
const mitad = (s, r) => { g.rect(-r * 2, s < 0 ? -r * 2 : 0, r * 4, r * 2); }; // lado de arriba o de abajo del corte
function medio(t) { pasto(); const r = 196, T = 1.75, p = pr(t, -.25, 1.25, E.sale), x = mz(-r - 60, W / 2, p), giroB = giro([0, 0, 1], -(x - W / 2) / r + .5), s = pr(t, T, T + .55, E.sale), inc = -.42, y = 640;
  disco(x, y + r + 16, 0, C.tinta); con(() => disco(0, 0, r * .8, hex(C.tinta, .22)), { x, y: y + r + 8 + s * 30, ey: .11 });
  if (t < T) balon('futbol', x, y, r, giroB); else for (const q of [-1, 1]) con(() => { recorte(() => mitad(q, r), () => con(() => balon('futbol', 0, 0, r, giroB), { rot: -inc })); g.lineWidth = 9; raya(-r + 4, q * 4, r - 4, q * 4, 10, C.tinta, 'round'); }, { x: x + q * s * 26, y: y + q * s * 44, rot: inc + q * s * .1 });
  const f = pr(t, T - .16, T + .12, E.lin), f2 = pr(t, T - .02, T + .3, E.sale); if (f > 0 && f2 < 1) con(() => raya(mz(-560, 560, f2), 0, mz(-560, 560, f), 0, 12, C.texto, 'round'), { x: W / 2, y, rot: inc });
  lineas(t, ['¿2,5 goles?'], { y: 206, tam: 112, color: C.tinta, de: -.35, a: 9 }); lineas(t, ['Nadie mete', 'medio gol.'], { y: 1022, tam: 106, color: C.tinta, de: 1.9, a: 9 }); }

const R = 100, X = 178, BASE = 1130, alt = n => BASE - n * R * 2;
const cae = (t, de) => { const s = t - de; if (s < 0) return null; const T = .42; if (s < T) return 1 - (s / T) ** 2; const u = s - T, k = .34; if (u < k) return .055 * 4 * (u / k) * (1 - u / k); return 0; }; // altura que le falta, 1 → 0, con un piquecito
const pila = (t, tiempos, tono = C.texto) => tiempos.forEach((de, i) => { const h = cae(t, de); if (h === null) return; const fin = alt(i) - R; recorte(() => g.rect(0, 326, W, H), () => balon('futbol', X, fin - h * (fin + R - 306), R - 1, giro([1, .4, .3], i * 1.3 + h * 5 + .4), { base: tono })); });
const tubo = () => { g.lineWidth = 6; g.strokeStyle = '#2b343b'; g.beginPath(); g.moveTo(X - R - 14, 330); g.lineTo(X - R - 14, BASE + 6); g.lineTo(X + R + 14, BASE + 6); g.lineTo(X + R + 14, 330); g.stroke(); };
function raya25(t) { fondo('#000'); const l = pr(t, .5, 1.2, E.va), gana = pr(t, 4.75, 5.1, E.sale), y = alt(2.5), c = gana > 0 ? C.futbol : C.texto; tubo(); pila(t, [1.25, 2.0, 4.3], C.texto); raya(40, y, mz(40, W - 40, l), y, 12, c); 
  con(() => txt('2,5', 330, y - 46, { tam: 176, color: c }), { alfa: pr(t, .9, 1.3) }); lineas(t, ['Es una raya.'], { y: 180, tam: 104, de: .1, a: 2.4 }); lineas(t, ['Con 2 no pasa:', 'gana el Menos'], { y: 160, tam: 84, de: 2.45, a: 4.55 }); lineas(t, ['Con 3 pasa:', 'gana el Más'], { y: 160, tam: 84, color: C.futbol, de: 4.6, a: 9 });
  const n = t < 1.6 ? 0 : t < 2.35 ? 1 : t < 4.65 ? 2 : 3, de = [0, 1.6, 2.35, 4.65][n], a = [1.6, 2.35, 4.65, 99][n]; lineas(t, [String(n)], { x: 350, y: 980, tam: 380, de: n ? de : 1, a: a + .2, dur: .45, fuera: .2, color: n === 3 ? C.futbol : C.texto }); con(() => txt(n === 1 ? 'gol' : 'goles', 362, 1080, { tam: 76, peso: 700, color: C.gris }), { alfa: pr(t, 1, 1.3) }); }

function suma(t) { pasto(); const p = pr(t, .05, .9, E.sale), q = pr(t, 2, 2.6, E.va); lineas(t, ['Se suman los goles', 'de los dos equipos'], { y: 160, tam: 68, color: C.tinta, de: .1, a: 9 });
  camiseta('futbol', mz(-260, 184, p), 510, 1.17, C.texto, 2, C.tinta); camiseta('futbol', mz(W + 260, W - 184, p), 510, 1.17, C.tinta, 1, C.texto); con(() => { raya(-26, 0, 26, 0, 15, C.tinta, 'round'); raya(0, -26, 0, 26, 15, C.tinta, 'round'); }, { x: W / 2, y: 520, alfa: pr(t, .8, 1.1), rot: (1 - pr(t, .8, 1.3, E.sale)) * -1.5 });
  lineas(t, ['2–1'], { x: W / 2, alin: 'center', y: 860, tam: 170, esp: .02, color: C.tinta, de: 1, a: 2.15 }); lineas(t, ['3'], { x: W / 2, alin: 'center', y: 1036, tam: 400, color: C.tinta, de: 2.15, dur: .6, a: 9 }); lineas(t, ['Pasó la raya'], { x: W / 2, alin: 'center', y: 1130, tam: 66, color: C.tinta, de: 2.45, a: 9 }); }

function paraQue(t) { fondo('#000'); tubo(); const m = pr(t, 2.25, 2.95, E.va), y = alt(mz(2, 2.5, m)) - (1 - m) * 6; pila(t + 9, [0, 1]); raya(40, y, mz(40, W - 40, pr(t, .3, .9)), y, 12, m > .5 ? C.futbol : C.peach);
  lineas(t, ['¿Y por qué', 'no 2 en punto?'], { y: 160, tam: 84, de: .05, a: 2.3 }); lineas(t, ['El medio gol evita', 'el empate'], { y: 160, tam: 74, de: 2.4, a: 9 });
  con(() => txt('2', 330, y - 46, { tam: 176, color: C.peach }), { alfa: pr(t, .6, .9) * (1 - pr(t, 2.25, 2.45)) }); con(() => txt('2,5', 330, y - 46, { tam: 176, color: C.futbol }), { alfa: pr(t, 2.6, 2.9) });
  lineas(t, ['Con 2 goles', 'quedan iguales:', 'te devuelven', 'la plata.'], { x: 330, y: 830, tam: 48, peso: 700, de: .9, a: 2.45, paso: .05 }); lineas(t, ['Siempre', 'gana uno', 'de los dos.'], { x: 330, y: 830, tam: 68, de: 2.85, a: 9 }); }

function cierre(t) { fondo(C.futbol); [0, 1, 2].forEach(i => { const p = pr(t, .1 + i * .13, 1.15 + i * .13, E.sale), fx = 562 - i * 202, x = mz(-140, fx, p); balon('futbol', x, 250, 97, giro([0, 0, 1], -(x - fx) / 97 + i * 1.1 + .3)); }); lineas(t, ['Más de 2,5', 'es 3 goles', 'o más.'], { y: 560, tam: 122, color: C.tinta, de: .5, paso: .1 }); lineas(t, ['Menos de 2,5 es 2 o menos.'], { y: 930, tam: 46, peso: 700, color: C.tinta, de: 1.2 }); firma(t, 1.6); }

export default { id: 'futbol-goles', dur: 24.4,
  dibujar(t) { if (t < 5.1) medio(t); if (t >= 4.3 && t < 11.9) sube(t, 4.3, () => raya25(t - 4.5)); if (t >= 11 && t < 16) barre(t, 11, () => suma(t - 11.2)); if (t >= 15.2) sube(t, 15.2, () => paraQue(t - 15.4)); iris(t, 20.4, X, alt(1.5), () => cierre(t - 20.5)); },
  portada() { pasto(); const r = 250, inc = -.42; for (const q of [-1, 1]) con(() => { recorte(() => mitad(q, r), () => con(() => balon('futbol', 0, 0, r, giro([1, .3, .2], .5)), { rot: -inc })); raya(-r + 4, q * 5, r - 4, q * 5, 12, C.tinta, 'round'); }, { x: 372 + q * 30, y: 860 + q * 46, rot: inc + q * .09 }); ['Más de', '2,5 goles'].forEach((s, i) => txt(s, 48, 186 + i * 140, { tam: 146, color: C.tinta })); txt('Qué significa', 50, 430, { tam: 80, peso: 700, color: C.tinta }); } };

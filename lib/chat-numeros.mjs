// Que el asistente no diga un número que no salió de los datos. Se revisan los números de su respuesta contra lo que devolvieron las
// herramientas, el resumen del día y lo que escribió la persona. Lo que se puede sacar de ahí también vale: el redondeo, el resto hasta
// 100, la cuota justa de un porcentaje (1/p) y, si habla de una combinada o de cuánto pagaría, el producto. Lo usa lib/chat.mjs.
const LIBRES = new Set([18, 192, 24, 48, 90, 100, 1000]); // +18, Línea 192, minutos de juego y ejemplos redondos (la plata de ejemplo, en miles, también)
const CHICO = 12; // hasta aquí suelen ser cuentas de la lista («3 picks», «los últimos 10»): pedirles fuente frenaría respuestas buenas
// Pegado a letras no es un dato (76ers, 1X2, 2Q); las horas y los marcadores se revisan aparte.
const NUM = /(?<![\p{L}\d.,])([+\-−]?)(\d{1,3}(?:\.\d{3})+(?!\d)|\d+(?:[.,]\d+)?)(\s?%| por ciento| de cada 100)?(?![\p{L}\d])/gu;
const HORA = /\b\d{1,2}:\d{2}\b/g, MARCADOR = /(?<![\d.,\p{L}+−-])(\d{1,3})\s?[-–]\s?(\d{1,3})(?![\d\p{L}]|[.,]\d)(?!\s?%)/gu, MES = '(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)', FECHA = new RegExp('\\b(\\d{4})-(\\d{2})-(\\d{2})\\b|(?<![\\d.,:])(\\d{1,2})(?: de)? ' + MES + '\\p{L}*(?: de \\d{4})?', 'giu'), ENLACE = /\]\([^)]*\)/g;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const diaDe = (m) => Math.round(Date.UTC(2001, m[1] ? m[2] - 1 : MESES.indexOf(m[5].toLowerCase()), m[1] ? +m[3] : +m[4]) / 864e5); // día del año: los textos cortos no traen el año
const miles = (s) => (/^\d{1,3}(\.\d{3})+$/.test(s) ? s.replaceAll('.', '') : s.replace(',', '.'));
const leidos = (texto) => [...texto.matchAll(NUM)].map((m) => ({ txt: m[0].trim(), v: Number(miles(m[2])), pct: !!m[3], dec: /[.,]\d{1,2}$/.test(m[2]) && !/^\d{1,3}(\.\d{3})+$/.test(m[2]) ? m[2].split(/[.,]/)[1].length : 0, i: m.index }));
const productos = (xs) => { const out = []; for (const [i, a] of xs.entries()) for (const [j, b] of xs.entries()) if (j > i) { out.push(a * b); for (const [k, c] of xs.entries()) if (k > j) { out.push(a * b * c); for (let l = k + 1; l < xs.length; l++) out.push(a * b * c * xs[l]); } } return out; };

/** Los números de texto (tal como están escritos) que no salen de datos (lo que devolvieron las herramientas y el resumen) ni de lo que
 *  escribió la persona (de ahí también salen la cuota o la plata con la que pide la cuenta). unPartido: los porcentajes son de un mismo
 *  partido, donde multiplicar no vale. */
export function numerosSinFuente(texto, datos, persona = '', { unPartido = false } = {}) {
  const base = datos.replaceAll(',', ' , ') + '\n' + persona, malos = []; // en el JSON la coma separa números: [24,18,22]
  let t = String(texto).replace(ENLACE, ']').replace(/\b20\d\d[-–/]\d\d\b(?!-)/g, ' '); // 2026-27 es la temporada
  const horas = new Set(base.match(HORA)), pares = new Set([...base.matchAll(MARCADOR)].flatMap(([, a, b]) => [a + '-' + b, b + '-' + a]));
  const deN = [...base.matchAll(/(\d+) de (\d+)/g)].map((m) => [+m[1], m[2] - m[1]]); // «24 de 46» también es 24-22
  for (const [a, b] of deN) pares.add(a + '-' + b);
  const dias = [...base.matchAll(FECHA)].map(diaDe), lejos = new Set(dias.flatMap((a) => dias.map((b) => (a - b + 365) % 365)));
  t = t.replace(FECHA, (f, ...m) => { if (!dias.includes(diaDe([f, ...m]))) malos.push(f); return ' '; }).replace(/hace (\d+) días/g, (f, n) => { if (+n > CHICO && !lejos.has(+n)) malos.push(f); return ' '; }).replace(HORA, (h) => { if (!horas.has(h)) malos.push(h); return ' '; });
  t = t.replace(MARCADOR, (m, a, b) => { if (+a + +b === 100) return ' ' + a + ' % '; if (!pares.has(a + '-' + b)) malos.push(m.trim()); return ' '; }); // «está 49-51» son porcentajes
  const de = leidos(base.replace(FECHA, ' ')), sueltos = de.map((x) => x.v), pcts = [...de.flatMap((x) => (x.pct ? [x.v] : x.v > 0 && x.v < 1 ? [x.v * 100] : [])), ...[...base.matchAll(/"pct":(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]))], enteros = new Set(sueltos.map(Math.round));
  const xs = leidos(t), dichos = xs.filter((x) => x.pct).map((x) => x.v), cuotas = [...xs, ...leidos(persona)].filter((x) => !x.pct && x.dec && x.v > 1 && x.v < 50).map((x) => x.v);
  const junta = !unPartido && /combinad|parlay|juntas|los (dos|tres|cuatro)|las (dos|tres|cuatro)|multiplic/i.test(t), cerca = (a, b, e) => Math.abs(a - b) <= e + 1e-9;
  const cuentas = [...xs.filter((x) => !x.pct && sueltos.includes(x.v)), ...leidos(persona)].map((x) => x.v), resta = (v) => cuentas.some((a) => cuentas.some((b) => a !== b && (cerca(a - b, v, 0) || cerca(a + b, v, 0)))); // «promedia 21.7, 1.2 más que la línea»
  const faltan = new Set([...deN.map((x) => x[1]), ...[...pares].map((p) => p.split('-').reduce((a, b) => +a + +b)), ...[...dichos, ...leidos(persona).filter((x) => x.pct).map((x) => x.v)].flatMap((a, _, xs2) => xs2.map((b) => a - b)), ...sueltos.filter((v) => v > 100).map((v) => Math.floor(v / 2))]); // lo que falló, los puntos de los dos, la diferencia entre dos porcentajes, la mitad de un total
  if (/minut/i.test(t)) for (const x of cuentas) for (const fin of [40, 48, 90]) faltan.add(fin - x);
  const suma = (v, xs2) => xs2.some((a, i) => xs2.some((b, j) => j > i && (cerca(a + b, v, 1.01) || xs2.some((c, k) => k > j && cerca(a + b + c, v, 1.51)))));
  for (const x of xs) {
    if (x.pct) {
      const e = x.dec ? 0.06 : 0.51, otros = dichos.filter((v) => v !== x.v);
      if (x.v === 100 || x.v === 0 || pcts.some((v) => cerca(v, x.v, e) || cerca(100 - v, x.v, e)) || cuotas.some((o) => cerca(100 / o, x.v, 0.6)) || (junta && productos(otros.slice(0, 8).map((v) => v / 100)).some((v) => cerca(v * 100, x.v, 1.1))) || suma(x.v, otros.slice(0, 8))) continue;
    } else if (x.dec) {
      const e = 0.51 * 10 ** -x.dec;
      if (sueltos.some((v) => cerca(v, x.v, e)) || dichos.some((v) => cerca(100 / v, x.v, 0.021) || cerca(105 / v, x.v, 0.021)) || (junta && productos(cuotas.filter((v) => v !== x.v).slice(0, 8)).some((v) => cerca(v, x.v, 0.03 * v))) || resta(x.v)) continue;
    } else if (x.v <= CHICO || LIBRES.has(x.v) || (x.v >= 1000 && x.v % 1000 === 0) || (x.v >= 2020 && x.v <= 2035) || enteros.has(x.v) || resta(x.v) || faltan.has(x.v)
      || (x.v >= 1000 && cuotas.some((o) => xs.concat(de).some((y) => y.v >= 100 && !y.pct && (cerca(y.v * o, x.v, 0.01 * x.v) || cerca(y.v * (o - 1), x.v, 0.01 * x.v)))))) continue;
    malos.push(x.txt);
  }
  return [...new Set(malos)];
}

/** La respuesta sin las frases que traen esos números; '' si no queda nada que decir. */
export function sinFrases(texto, malos) {
  const sola = malos.map((m) => new RegExp('(?<![\\d.,])' + m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\d])', 'u')), tiene = (f) => sola.some((re) => re.test(f)); // «5 %» no es «55 %»
  const lineas = String(texto).split('\n').map((l) => (tiene(l) ? l.split(/(?<=[.!?…])\s+(?=\S)/).filter((f) => !tiene(f)).join(' ') : l));
  const queda = lineas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return /\p{L}{3,}/u.test(queda) ? queda : '';
}
export const corrige = (malos) => 'Revisión: en tu respuesta hay números que no salen de las herramientas ni del resumen: ' + malos.slice(0, 8).join(', ') + '. Escríbela otra vez completa, solo con números que estén en los datos; si un dato no está, di que no lo tienes. No menciones esta revisión.';
export const NO_CONFIRMADO = 'No pude confirmar esos números con los datos de Oddsy, así que prefiero no decirlos. Pregúntame por el partido o el jugador y lo busco de nuevo.';

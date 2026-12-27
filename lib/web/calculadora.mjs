// /calculadora-de-apuestas: el ejemplo sale resuelto desde aquí (se entiende sin JavaScript) y public/calculadora.js lo vuelve
// interactivo con las mismas cuentas.
import { cuenta, lee, opciones, pesos } from '../../public/calculadora.js';
import { h, NOMBRE, pagina, pct, preguntas, preguntasLd, sitio, tabla } from './plantilla.mjs';

const RUTA = '/calculadora-de-apuestas', EJEMPLO = { cuotas: ['1.80', '1.50', '2.10'], monto: 10_000 };
const PS = [['¿Cómo se calcula una apuesta combinada?', 'Multiplica las cuotas entre sí y el resultado por lo que apuestas. Con 1.80, 1.50 y 2.10 la cuota total es 5.67: si apuestas $10.000, recibes $56.700 si se cumplen las tres.'],
  ['¿Qué es una apuesta de sistema?', 'Son varias combinadas más pequeñas hechas con las mismas selecciones. En un sistema 2 de 3 se arman las tres parejas posibles, así que puedes fallar una y todavía cobrar algo, aunque a veces menos de lo que apostaste.'],
  ['¿Qué pasa si se anula un partido de la combinada?', 'Por lo general esa selección pasa a valer 1.00 y la combinada sigue con las demás. Para verlo aquí, quita esa cuota. Revisa la regla de tu casa.'],
  ['¿Parlay, parley y combinada son lo mismo?', 'Sí. También le dicen múltiple o acumulada: varias selecciones en una sola apuesta, y solo paga si se cumplen todas.']];
const CSS = `.calc { display: grid; gap: 20px; padding: 22px 18px; border-radius: 28px; background: var(--panel); } .calc label { font-weight: 650; font-size: 15px; } .calc .par { display: grid; gap: 6px; } .calc .fila { display: grid; gap: 14px; }
.calc input, .calc select { width: 100%; min-height: 52px; padding: 0 16px; border: 1px solid var(--muted); border-radius: 14px; background: var(--bg); color: var(--ink); font: inherit; font-size: 18px; font-weight: 650; }
.calc select { font-size: 16px; } .calc [aria-invalid="true"] { border-color: var(--no); outline: 1px solid var(--no); }
.calc ol { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr)); } .calc li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 8px; align-items: end; } .calc li label { grid-column: 1 / -1; }
.calc button { min-width: 48px; min-height: 48px; padding: 0 18px; border: 0; border-radius: 999px; background: var(--panel2); color: var(--ink); font: inherit; font-weight: 700; cursor: pointer; } .calc li button { min-height: 52px; padding: 0; border-radius: 14px; font-size: 22px; } .calc [hidden] { display: none; } .calc > button { justify-self: start; }
.sale { display: grid; gap: 14px; padding-top: 20px; border-top: 1px solid var(--line); } .sale dl { display: grid; gap: 14px 28px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); } .sale dl div { display: grid; gap: 2px; align-content: start; } .sale dt { font-size: 15px; color: var(--muted); } .sale dd { font-size: clamp(24px, 6vw, 34px); line-height: 1.1; font-weight: 800; letter-spacing: -.035em; } .sale p { max-width: 62ch; }
@media (min-width: 760px) { .calc { padding: 32px; } .calc .fila { grid-template-columns: 1fr 1fr; gap: 20px; } }`;

export function paginaCalculadora() {
  const r = lee(cuenta({ cuotas: EJEMPLO.cuotas.map(Number), monto: EJEMPLO.monto })), n = EJEMPLO.cuotas.length;
  const vuelve = [1, 2, 3, 4, 5, 8].map((k) => [k === 1 ? 'Una sola' : `Combinada de ${k}`, 0.5 ** k < 0.01 ? `Menos del ${pct(0.01)}` : pct(0.5 ** k), pesos(10_000 * 0.95 ** k)]);
  return pagina({ ruta: RUTA, css: CSS, modulo: '/calculadora.js', titulo: `Calculadora de apuestas combinadas y de sistema | ${NOMBRE}`, aqui: 'Calculadora', migas: [['/guias', 'Guías']],
    descripcion: 'Escribe las cuotas y lo que apuestas: te dice la cuota total, cuánto recibes y cada cuánto se cumple. Para combinadas (parlay o parley) y sistemas 2 de 3, 3 de 4 y más.',
    ld: [preguntasLd(PS), { '@type': 'WebApplication', name: 'Calculadora de apuestas combinadas', url: sitio() + RUTA, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Cualquiera', isAccessibleForFree: true, inLanguage: 'es-CO', offers: { '@type': 'Offer', price: '0', priceCurrency: 'COP' } }],
    cuerpo: h`<div class="entrada"><h1>Calculadora de apuestas combinadas</h1><p>Escribe tus cuotas y lo que piensas apostar. Te decimos cuánto recibes y, lo que casi nadie te dice, cada cuánto se cumple.</p></div>
<form class="calc" data-calculadora autocomplete="off"><div class="fila"><div class="par"><label for="monto">Cuánto apuestas, en pesos</label><input id="monto" inputmode="numeric" value="${pesos(EJEMPLO.monto).slice(1)}"></div>
<div class="par" data-con-js hidden><label for="tipo">Tipo de apuesta</label><select id="tipo">${opciones(n).map(([k, t]) => h`<option value="${k}">${t}</option>`)}</select></div></div>
<ol data-cuotas>${EJEMPLO.cuotas.map((c, i) => h`<li><label for="cuota-${i + 1}">Cuota ${i + 1}</label><input id="cuota-${i + 1}" inputmode="decimal" value="${c}"><button type="button" data-con-js hidden aria-label="Quitar la cuota ${i + 1}">×</button></li>`)}</ol>
<button type="button" data-agrega data-con-js hidden>Agregar otra cuota</button>
<div class="sale" data-sale role="status"><dl>${r.filas.map(([a, b]) => h`<div><dt>${a}</dt><dd class="num">${b}</dd></div>`)}</dl><p>${r.frase}</p></div>
<noscript><p class="mudo">Para cambiar los números necesitas JavaScript. Sin él, este es el ejemplo de $10.000 con esas tres cuotas.</p></noscript></form>
<article class="guia"><h2>Cómo se calcula una combinada</h2><p>Se multiplican las cuotas: 1.80 × 1.50 × 2.10 = 5.67. Con $10.000 recibes $56.700, que son tus $10.000 y $46.700 de ganancia. Si falla una sola, pierdes todo. No incluye impuestos ni lo que cobre tu casa.</p>
<h2>Por qué una combinada pierde más</h2><p>La casa se queda con una parte de cada cuota, y al combinar esas partes se multiplican. Mira qué pasa con apuestas de cara o sello pagadas a 1.90, cuando lo justo sería 2.00:</p>${tabla(['Apuesta', 'Se cumple', 'De $10.000 vuelven, en promedio'], vuelve)}<p>Por eso una combinada larga paga tanto: casi nunca se cumple, y además te pagan menos de lo que vale.</p>
<h2>Cómo funciona un sistema</h2><p>En un sistema 2 de 3 se arman todas las parejas posibles con tus tres selecciones y tu plata se reparte entre ellas. Si se cumplen dos, cobras una pareja; si se cumplen las tres, cobras las tres.</p>${tabla(['Sistema', 'Combinadas que se arman', 'Puedes fallar'], [['2 de 3', '3', '1'], ['2 de 4', '6', '2'], ['3 de 4', '4', '1'], ['3 de 5', '10', '2'], ['4 de 5', '5', '1']])}<p>Fallar menos tiene su precio: si solo se cumplen las justas, muchas veces recibes menos de lo que apostaste.</p>
<h2>Partidos que dependen uno del otro</h2><p>La cuenta supone que un resultado no cambia al otro. «Gana el local» y «más de 2.5 goles» del mismo partido sí se afectan, y por eso las casas les ponen otra cuota.</p>
<h2>¿Y vale la pena?</h2><p>Solo si cada selección paga más de lo que vale. Mira la cuota justa de <a href="/pronosticos">los partidos de hoy</a> y <a href="/guias/vale-la-pena">cómo hacer la cuenta</a>.</p>${preguntas(PS)}</article>` });
}

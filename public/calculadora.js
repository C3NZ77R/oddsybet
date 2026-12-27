// La calculadora de combinadas (/calculadora-de-apuestas). Las cuentas no tocan la página: lib/web/calculadora.mjs las usa para
// que el ejemplo salga ya resuelto en el HTML, y las pruebas también. Abajo, lo que hace que responda mientras se escribe.
export const MAX = 12;
/** «1,80» y «1.80» son lo mismo. null si no es una cuota (tiene que ser mayor que 1). */
export const leeCuota = (s) => { const n = Number(String(s ?? '').trim().replace(',', '.')); return n > 1 && n <= 1000 ? n : null; };
/** «$10.000» → 10000: en pesos no hay centavos, así que los puntos y las comas son de los miles. */
export const leeMonto = (s) => { const n = Number(String(s ?? '').replace(/\D/g, '')); return n > 0 && n <= 1e10 ? n : null; };

/** Lo que paga cada combinada de k de esas cuotas. */
export function combinadas(cuotas, k) {
  const out = [], sigue = (i, faltan, paga) => { if (!faltan) { out.push(paga); return; } for (let j = i; j <= cuotas.length - faltan; j++) sigue(j + 1, faltan - 1, paga * cuotas[j]); };
  sigue(0, k, 1); return out;
}
/** P(se cumplen al menos k) si cada una se cumple con p = 1 / cuota y no dependen entre sí. */
export function alMenos(cuotas, k) {
  let d = [1]; for (const c of cuotas) { const p = 1 / c; d = [...d, 0].map((v, i) => v * (1 - p) + (d[i - 1] ?? 0) * p); }
  return d.slice(k).reduce((a, b) => a + b, 0);
}
/** k = cuántas tienen que cumplirse: todas (combinada) o menos (sistema: la plata se reparte entre todas las combinadas de k). */
export function cuenta({ cuotas, monto, k = cuotas.length }) {
  const pagan = combinadas(cuotas, k), cada = monto / pagan.length, recibes = cada * pagan.reduce((a, b) => a + b, 0);
  return { n: cuotas.length, k, apuestas: pagan.length, cada, cuota: recibes / monto, recibes, ganancia: recibes - monto, menos: cada * Math.min(...pagan), mas: cada * Math.max(...pagan), p: alMenos(cuotas, k) };
}

// ── palabras ──
export const pesos = (n) => `$${Math.round(n).toLocaleString('es-CO')}`;
export const veces = (p) => (p >= 0.995 ? 'casi siempre' : p >= 0.1 ? `${Math.round(p * 100)} de cada 100 veces` : p >= 0.001 ? `1 de cada ${Math.round(1 / p).toLocaleString('es-CO')} veces` : 'menos de 1 de cada 1.000 veces');
/** Lo que se lee en la página → [[qué, cuánto], …] y la frase de abajo. */
export function lee(r) {
  const todas = r.k === r.n;
  return { filas: todas
    ? [['Cuota total', r.cuota.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })], ['Recibes', pesos(r.recibes)], ['Ganancia', pesos(r.ganancia)]]
    : [['Son', `${r.apuestas} combinadas de ${pesos(r.cada)}`], [`Si se cumplen las ${r.n}`, pesos(r.recibes)], [`Si solo se cumplen ${r.k}`, Math.round(r.menos) === Math.round(r.mas) ? pesos(r.mas) : `Entre ${pesos(r.menos)} y ${pesos(r.mas)}`]],
  frase: `Para la casa, ${r.n < 2 ? 'se cumple' : todas ? `las ${r.n} se cumplen juntas` : `se cumplen al menos ${r.k}`} ${veces(r.p)}, como mucho: la cuota ya trae por dentro su ganancia.` };
}
export const opciones = (n) => [[n, n < 2 ? 'Una sola apuesta' : `Combinada: las ${n}`], ...Array.from({ length: Math.max(0, n - 2) }, (_, i) => n - 1 - i).map((k) => [k, `Sistema: ${k} de ${n}`])];
/** Qué tipo queda al cambiar cuántas cuotas hay. elegido: el sistema que marcó la persona, o 0 si juega la combinada (que sigue siendo de todas). */
export const queda = (elegido, n) => (elegido && elegido < n ? elegido : Math.max(n, 1));

// ── la página ──
function arranca(d) {
  const lista = d.querySelector('[data-cuotas]'), monto = d.querySelector('#monto'), tipo = d.querySelector('#tipo'), sale = d.querySelector('[data-sale]'), mas = d.querySelector('[data-agrega]'); let elegido = 0;
  const campos = () => [...lista.querySelectorAll('input')], pon = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const numera = () => { campos().forEach((c, i) => { const li = c.closest('li'), l = li.querySelector('label'); c.id = `cuota-${i + 1}`; l.htmlFor = c.id; pon(l, `Cuota ${i + 1}`); li.querySelector('button').setAttribute('aria-label', `Quitar la cuota ${i + 1}`); li.querySelector('button').hidden = campos().length < 2; }); mas.hidden = campos().length >= MAX; };
  const pinta = () => {
    const escritas = campos().filter((c) => c.value.trim()), cuotas = escritas.map((c) => leeCuota(c.value)), m = leeMonto(monto.value);
    for (const c of campos()) c.setAttribute('aria-invalid', String(!!c.value.trim() && leeCuota(c.value) == null));
    monto.setAttribute('aria-invalid', String(m == null));
    const n = cuotas.length, ops = opciones(Math.max(n, 1));
    if (tipo.options.length !== ops.length || Number(tipo.options[0].value) !== ops[0][0]) { tipo.replaceChildren(...ops.map(([k, t]) => new Option(t, k))); tipo.value = String(queda(elegido, n)); }
    const falta = !n ? 'Escribe al menos una cuota.' : cuotas.includes(null) ? 'Revisa las cuotas: cada una tiene que ser un número mayor que 1, como 1.80.' : m == null ? 'Escribe cuánto apuestas.' : '';
    const r = falta ? null : lee(cuenta({ cuotas, monto: m, k: Math.min(Number(tipo.value), n) }));
    sale.querySelector('dl').hidden = !r; pon(sale.querySelector('p'), falta || r.frase);
    if (r) [...sale.querySelectorAll('dl div')].forEach((el, i) => { pon(el.querySelector('dt'), r.filas[i][0]); pon(el.querySelector('dd'), r.filas[i][1]); });
  };
  d.addEventListener('submit', (e) => e.preventDefault());
  d.addEventListener('input', pinta); tipo.addEventListener('change', () => { elegido = tipo.selectedIndex > 0 ? Number(tipo.value) : 0; pinta(); });
  monto.addEventListener('blur', () => { const m = leeMonto(monto.value); if (m) monto.value = pesos(m).slice(1); });
  mas.addEventListener('click', () => { const li = lista.lastElementChild.cloneNode(true); li.querySelector('input').value = ''; lista.append(li); numera(); pinta(); li.querySelector('input').focus(); });
  lista.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const i = campos().indexOf(b.closest('li').querySelector('input')); b.closest('li').remove(); numera(); pinta(); campos()[Math.max(0, i - 1)].focus(); });
  for (const el of d.querySelectorAll('[data-con-js]')) el.hidden = false;
  numera(); pinta();
}
const forma = globalThis.document?.querySelector('[data-calculadora]');
if (forma) arranca(forma);

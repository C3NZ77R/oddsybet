// El examen de todo el proyecto: cada variante que se midió (docs/variantes/<área>.jsonl, también las que no sirvieron) pasa por
// la misma puerta, y Holm cuenta TODAS. Con 100 ideas inútiles probadas una por una al 5 %, cinco parecerían buenas.
// Uso: node scripts/examen.mjs [área…]   Los laboratorios escriben ahí con anota().
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { dosColas, holm, puerta } from '../lib/pruebas.mjs';

const DIR = new URL('../docs/variantes/', import.meta.url);
const clave = (v) => `${v.idea ?? ''}|${v.que}|${v.mercado}`;
const lineas = async (area) => (await readFile(new URL(`${area}.jsonl`, DIR), 'utf8').catch(() => '')).split(/\r?\n/).filter(Boolean).map((l) => ({ area, ...JSON.parse(l) }));

/** Guarda variantes { idea, que, mercado, medida, ajuste, prueba } (las dos ventanas, de dosVentanas). Una ya anotada con el mismo
 *  nombre se reemplaza: repetir un laboratorio no la cuenta dos veces. */
export async function anota(area, variantes, dir = DIR) {
  const f = new URL(`${area}.jsonl`, dir), viejas = (await readFile(f, 'utf8').catch(() => '')).split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const m = new Map([...viejas, ...variantes].map((v) => [clave(v), v]));
  await mkdir(dir, { recursive: true });
  await writeFile(f, `${[...m.values()].map((v) => JSON.stringify(v)).join('\n')}\n`);
}

export async function examina(areas = []) {
  const todas = areas.length ? areas : (await readdir(DIR).catch(() => [])).filter((f) => f.endsWith('.jsonl')).map((f) => f.slice(0, -6));
  const vs = (await Promise.all(todas.map(lineas))).flat(), pasa = puerta(vs), h = holm(vs.map((v) => dosColas(v.prueba.z)));
  return vs.map((v, i) => ({ ...v, pasa: pasa[i], holm: h[i], p: dosColas(v.prueba.z) }));
}

if (process.argv[1]?.endsWith('examen.mjs')) {
  const vs = (await examina(process.argv.slice(2))).sort((a, b) => a.prueba.z - b.prueba.z);
  const num = ({ d, se, n }) => `${d >= 0 ? '+' : ''}${d.toFixed(4)} ± ${se.toFixed(4)} (${n})`;
  for (const v of vs) console.log(v.pasa ? 'PASA' : v.holm && v.prueba.z > 0 ? 'PEOR' : ' no ', `${v.area}${v.idea ? ` ${v.idea}` : ''}`.padEnd(11), `${v.que} · ${v.mercado}`.slice(0, 74).padEnd(74), 'ajuste', num(v.ajuste).padEnd(25), 'prueba', num(v.prueba).padEnd(25), 'z', v.prueba.z.toFixed(1));
  console.log(`\n${vs.length} variantes medidas; ${vs.filter((v) => v.pasa).length} pasan la puerta (z ≤ −2.5 en la prueba, mejora en las dos ventanas y Holm entre todas).`);
}

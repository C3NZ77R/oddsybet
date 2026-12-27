// ¿Están al día los archivos guardados del tenis? Sale en rojo si alguno lleva más de DIAS sin renovarse, o si se renueva
// pero su último partido es viejo en plena temporada (la fuente cambió o el guion dejó de sumar). En diciembre de 2026 los de
// la ATP y la WTA pasaron 21 días quietos y nadie lo notó. Sin red: solo lee data/.
// Uso: node scripts/tennis-frescura.mjs (lo corre a diario .github/workflows/challenger.yml)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DAY = 86_400_000;
export const DIAS = 10;
/** Cada archivo: el último partido que trae y de cuándo a cuándo descansa su circuito (mes-día), que ahí no cuenta. */
export const ARCHIVOS = {
  'atp-history.json': { nombre: 'ATP', ultimo: (d) => d.matches.at(-1)?.date, descanso: ['11-22', '01-05'] },
  'wta-history.json': { nombre: 'WTA', ultimo: (d) => d.matches.at(-1)?.date, descanso: ['11-10', '01-05'] },
  'challenger-elo.json': { nombre: 'Challenger', ultimo: (d) => d.rows.at(-1)?.[1], descanso: ['12-01', '01-10'] },
  'wta125-elo.json': { nombre: 'WTA 125', ultimo: (d) => d.rows.at(-1)?.[1], descanso: ['11-10', '01-20'] },
  'rank-seed.json': { nombre: 'ranking semanal', at: (d) => d.semanas?.at(-1)?.at ?? d.at },
  'tenis-edades.json': { nombre: 'edades' },
};
const descansa = ([a, b], t) => { const md = new Date(t).toISOString().slice(5, 10); return md >= a || md <= b; };

/** Lo que está viejo, en frases. leer(archivo) → el JSON; lanza si no está. */
export function viejos(leer, ahora = Date.now(), dias = DIAS) {
  const de = (iso) => Math.floor((ahora - Date.parse(iso)) / DAY);
  return Object.entries(ARCHIVOS).flatMap(([f, a]) => {
    let d;
    try { d = leer(f); } catch (e) { return [`${a.nombre}: no se pudo leer data/${f} (${e.message})`]; }
    const at = a.at ? a.at(d) : d.at, ultimo = a.ultimo?.(d);
    if (!(de(at) <= dias)) return [`${a.nombre}: data/${f} lleva ${de(at)} días sin renovarse (desde ${String(at).slice(0, 10)})`];
    if (a.ultimo && !descansa(a.descanso, ahora) && !(de(ultimo) <= dias)) return [`${a.nombre}: se renueva, pero su último partido es del ${String(ultimo).slice(0, 10)}, hace ${de(ultimo)} días`];
    return [];
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const v = viejos((f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8')));
  console.log(v.length ? v.join('\n') : `Los datos del tenis están al día (menos de ${DIAS} días).`);
  // ::error:: lo muestra GitHub arriba en la página del trabajo, y el correo de «falló» llega al dueño.
  for (const x of v) console.log(`::error title=Datos de tenis viejos::${x}`);
  process.exitCode = v.length ? 1 : 0;
}

// ¿Cada cuánto grita de más lib/entradas.mjs, y ve un dato roto en la primera semana? node scripts/entradas-lab.mjs <resultados.json>
// El archivo: { liga: { seasons: { año: [resultados de getPastSeason] } } }. Medido el 2026-12-27 con 12 ligas de fútbol (2023 a 2026).
import fs from 'node:fs';
import { entradasRaras, esCopa } from '../lib/entradas.mjs';

const datos = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), DIA = 864e5, sport = 'soccer', cuenta = {};
let semanas = 0, falsas = 0;
const danos = { 'goles dobles': (r) => ({ ...r, homeScore: r.homeScore * 2, awayScore: r.awayScore * 2 }), 'liga cambiada': (r) => ({ ...r, homeId: 'x' + r.homeId, awayId: 'x' + r.awayId }), 'sin marcador': (r) => ({ ...r, homeScore: null, awayScore: undefined }) };
for (const [liga, { seasons }] of Object.entries(datos)) {
  const copa = esCopa(liga);
  const rs = Object.values(seasons).flat().sort((a, b) => a.date.localeCompare(b.date)), t0 = Date.parse(rs[0].date) + 365 * DIA, t1 = Date.parse(rs.at(-1).date);
  for (let now = t0; now < t1; now += 7 * DIA) {
    const hasta = rs.filter((r) => Date.parse(r.date) < now), nuevos = hasta.filter((r) => now - Date.parse(r.date) < 7 * DIA);
    if (nuevos.length < 5) continue;
    semanas++;
    const raras = entradasRaras(hasta, { sport, copa, now });
    if (raras.length) { falsas++; console.log('sin daño:', liga, new Date(now).toISOString().slice(0, 10), raras.join(' · ')); }
    for (const [n, f] of Object.entries(danos)) {
      if (copa && n === 'liga cambiada') continue; // en una copa los equipos cambian cada año: ahí no se mira
      const c = (cuenta[n] ??= [0, 0]); c[1]++;
      if (entradasRaras(hasta.map((r) => (now - Date.parse(r.date) < 7 * DIA ? f(r) : r)), { sport, copa, now }).length) c[0]++;
    }
  }
}
console.log('semanas-liga', semanas, 'con falsa alarma', falsas);
for (const [n, [v, t]] of Object.entries(cuenta)) console.log(n + ': visto en la primera semana', v, 'de', t);

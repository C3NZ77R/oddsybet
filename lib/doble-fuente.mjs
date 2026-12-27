// ¿El marcador de ESPN es el mismo de LiveScore? Un resultado mal puesto califica mal el pick y le enseña mal al modelo.
// LiveScore no pide clave y ya se usa para el Challenger; el día entero de un deporte llega en un solo pedido.
// Medido con 984 partidos ya jugados de fútbol y NBA (2025-11 a 2026-12): cero diferencias. Por eso no frena la calificación: la vigía
// (lib/vigia.mjs) revisa cada mañana los de ayer y avisa si algún día no coinciden.
import { fetchJson } from './espn.mjs';
import { normName } from './predict.mjs';

const HORA = 3_600_000, CERCA = 3 * HORA, DEPORTE = { soccer: 'soccer', basketball: 'basketball' };
export const urlDia = (sport, dia) => 'https://prod-public-api.livescore.com/v1/api/app/date/' + DEPORTE[sport] + '/' + dia + '/-5?MD=1'; // dia: YYYYMMDD de Bogotá
// Los juveniles, las reservas y las mujeres llevan el nombre del mismo club y a veces juegan a la misma hora.
const OTROS = /women|frauen|femen|f[ée]minin|\bwsl\b|\bnwsl\b|\bu-?(1\d|2[0-3])\b|youth|reserve|primavera|juvenil|wnba/i;
const RELLENO = new Set(['fc', 'cf', 'sc', 'ac', 'cd', 'ca', 'club', 'de', 'del', 'la', 'el', 'los', 'the', 'fk', 'sv', 'if', 'as', 'ss', 'us', 'united', 'city', 'real', 'deportivo', 'atletico', 'sporting', 'racing', 'st', 'san']);
const palabras = (s) => normName(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
/** Qué tanto se parecen dos nombres: las palabras propias pesan más que «United» o «Real». */
export function parecido(a, b) {
  const xs = palabras(a), ys = new Set(palabras(b)); let s = 0;
  for (const w of xs) if (ys.has(w)) s += RELLENO.has(w) ? 0.2 : 1; else if (w.length > 3 && [...ys].some((y) => y.length > 3 && y.slice(0, 4) === w.slice(0, 4))) s += 0.6; // Rennais y Rennes, Wolverhampton y Wolves
  return s;
}
const numero = (v) => (/^\d+$/.test(String(v ?? '')) ? Number(v) : null);
const hora = (e) => { const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)/.exec(String(e.Esd ?? '')); return m ? Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':00-05:00') : NaN; };
/** Los terminados de un día: [{ t, home, away, final: [a, b], noventa: [a, b] | null }]. noventa: sin la prórroga. */
export function terminados(body, { mujeres = false } = {}) {
  return (body?.Stages ?? []).filter((s) => mujeres === OTROS.test(s.Cnm + ' ' + s.Snm + ' ' + (s.CompN ?? ''))).flatMap((s) => s.Events ?? []).flatMap((e) => {
    const final = [numero(e.Tr1), numero(e.Tr2)], t = hora(e); if (!/^(FT|AET|AP|OT)$/.test(String(e.Eps ?? '')) || final.includes(null) || !(t > 0) || !e.T1?.[0]?.Nm || !e.T2?.[0]?.Nm) return [];
    const noventa = [numero(e.Tr1OR), numero(e.Tr2OR)]; return [{ t, home: e.T1[0].Nm, away: e.T2[0].Nm, final, noventa: noventa.includes(null) ? null : noventa }];
  });
}
/** El mismo partido en la otra lista, o null si no hay uno solo que se parezca de los dos lados. */
export function mismo({ gameStart, home, away }, lista) {
  const t = Date.parse(gameStart), c = lista.filter((x) => Math.abs(x.t - t) < CERCA).map((x) => ({ x, a: parecido(home, x.home), b: parecido(away, x.away) })).filter(({ a, b }) => a + b >= 1 && Math.min(a, b) >= 0.2).sort((p, q) => q.a + q.b - p.a - p.b);
  return c.length && (c.length === 1 || c[0].a + c[0].b > c[1].a + c[1].b) ? c[0].x : null;
}
/** filas: { id, sport, gameStart, home, away, score: '2-1' } → { vistos, chocan: [{ fila, otro }] }. Lo que no se encuentra no cuenta como choque. */
export function compara(filas, lista) {
  const chocan = []; let vistos = 0;
  for (const fila of filas) {
    const s = /^(\d+)-(\d+)$/.exec(fila.score ?? ''), x = s && mismo(fila, lista); if (!x) continue;
    vistos++; const es = (p) => p && p[0] === Number(s[1]) && p[1] === Number(s[2]); // en fútbol se califica con los 90 minutos
    if (!es(fila.sport === 'soccer' ? x.noventa ?? x.final : x.final)) chocan.push({ fila, otro: (fila.sport === 'soccer' ? x.noventa ?? x.final : x.final).join('-') });
  }
  return { vistos, chocan };
}
const bogota = (t) => new Date(t - 5 * HORA).toISOString().slice(0, 10).replaceAll('-', '');
/** Los picks de ayer contra LiveScore: frases con lo que no coincide, [] si todo. rows: de pick_log. Si LiveScore no responde, no dice nada. */
export async function revisaAyer(rows, { now = Date.now(), get = fetchJson } = {}) {
  const ayer = bogota(now - 24 * HORA), out = [];
  const juegos = [...new Map(rows.filter((r) => DEPORTE[r.sport] && r.score && bogota(Date.parse(r.gameStart)) === ayer).map((r) => [r.league + ':' + r.gameId, r])).values()];
  for (const [sport, filas] of Map.groupBy(juegos, (r) => r.sport)) {
    const body = await get(urlDia(sport, ayer), HORA).catch(() => null); if (!body) continue;
    for (const mujeres of [false, true]) for (const { fila, otro } of compara(filas.filter((f) => (f.league === 'wnba') === mujeres), terminados(body, { mujeres })).chocan)
      out.push(fila.home + ' - ' + fila.away + ' (' + ayer.slice(6) + '/' + ayer.slice(4, 6) + '): ESPN dice ' + fila.score + ' y LiveScore ' + otro);
  }
  return out;
}

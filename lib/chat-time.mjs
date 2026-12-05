// Fechas y horas del asistente, siempre en hora de Colombia (UTC−5, sin horario de verano) y ya en palabras: Gemini las
// copia, no las convierte. En producción mostraba la hora UTC de ESPN como si fuera local (un partido de las 7:30 p. m.
// salía «00:30, hora de Colombia»).
import { dayOf } from './picklog.mjs';

const DAY = 86_400_000;
const TZ = 'America/Bogota';
const parts = (opts) => {
  const f = new Intl.DateTimeFormat('es-CO', { timeZone: TZ, ...opts });
  // Intl separa con espacios duros y a veces pone punto en las abreviaturas: fuera, para que el texto sea estable.
  return (ms) => Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value.replace(/[  ]/g, ' ').replace(/\.$/, '')]));
};
const HOUR = parts({ hour: 'numeric', minute: '2-digit', hour12: true });
const LONG = parts({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const SHORT = parts({ weekday: 'short', day: 'numeric', month: 'short' });
const ms = (v) => (typeof v === 'number' ? v : Date.parse(v));

/** '7:30 p. m.' */
export function clock(iso) {
  const t = ms(iso);
  if (!Number.isFinite(t)) return null;
  const p = HOUR(t);
  return `${p.hour}:${p.minute} ${/p/i.test(p.dayPeriod) ? 'p. m.' : 'a. m.'}`;
}
/** '3 dic' */
export const dayMonth = (iso) => { const t = ms(iso); if (!Number.isFinite(t)) return null; const p = SHORT(t); return `${p.day} ${p.month}`; };
/** 'vie 4 dic', de un día 'YYYY-MM-DD' de Colombia */
export const shortDay = (day) => { const p = SHORT(Date.parse(`${day}T12:00:00-05:00`)); return `${p.weekday} ${p.day} ${p.month}`; };
/** 'sábado 5 de diciembre de 2026, 2:20 p. m.' */
export const nowText = (now = Date.now()) => { const p = LONG(now); return `${p.weekday} ${p.day} de ${p.month} de ${p.year}, ${clock(now)}`; };

const REL = { '-1': 'ayer', 0: 'hoy', 1: 'mañana' };
/** 'hoy 7:30 p. m.', 'mañana 3:00 p. m.' o 'mar 8 dic, 8:00 p. m.' */
export function whenOf(iso, now = Date.now()) {
  const t = ms(iso);
  if (!Number.isFinite(t)) return null;
  const day = dayOf(t), diff = Math.round((Date.parse(day) - Date.parse(dayOf(now))) / DAY);
  return REL[diff] ? `${REL[diff]} ${clock(t)}` : `${shortDay(day)}, ${clock(t)}`;
}

export const DAYS = { ayer: -1, hoy: 0, mañana: 1, 'pasado mañana': 2 };
/** Día pedido en palabras → { iso: 'YYYY-MM-DD', ymd: 'YYYYMMDD' } de Colombia; lo que no se entienda es hoy. */
export function dateOf(day, now = Date.now()) {
  const iso = dayOf(now + (DAYS[String(day ?? '').trim().toLowerCase()] ?? 0) * DAY);
  return { iso, ymd: iso.replaceAll('-', '') };
}

// Preferencias de avisos compartidas por la app (Ajustes) y el servidor (el tick las aplica): franja de silencio y qué
// tipos de aviso quiere la persona. Sin dependencias: lo importan public/prefs.js y lib/tick.mjs.

/** ¿La hora h (0–23) cae en la franja de silencio [from, to)? La franja puede cruzar la medianoche (23 → 7). */
export function inQuiet(h, from, to) {
  if (from == null || to == null || from === to) return false;
  return from < to ? h >= from && h < to : h >= from || h < to;
}

const hour = (v) => (v === null || v === '' || v === undefined ? null : Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 23 ? Number(v) : null);
const TZ = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/;

/** Preferencias de avisos válidas a partir de lo que mande el navegador (no confiable). */
export function normNotify(raw) {
  const n = raw && typeof raw === 'object' ? raw : {};
  let tz = typeof n.tz === 'string' && TZ.test(n.tz) ? n.tz : 'America/Bogota';
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { tz = 'America/Bogota'; }
  return { start: n.start !== false, progress: n.progress !== false, final: n.final !== false, quietFrom: hour(n.quietFrom), quietTo: hour(n.quietTo), tz };
}

/**
 * ¿Se manda este aviso? kind: 'start' | 'progress' | 'final'. En silencio solo pasa el final (si la persona lo quiere).
 */
export function shouldNotify(prefs, kind, now = Date.now()) {
  const p = normNotify(prefs);
  if (p[kind] === false) return false;
  if (kind === 'final') return true;
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: p.tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(now)));
  return !inQuiet(h, p.quietFrom, p.quietTo);
}

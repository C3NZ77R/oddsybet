// Ajustes de la persona y juego responsable: valores por defecto, validación (lo guardado puede venir viejo o editado a
// mano) y las cuentas puras que los usan: formato de cuota, pesos colombianos, stake con Kelly fraccional, límite
// diario, pausa voluntaria, horas de silencio y respaldo de lo guardado en el navegador. Sin DOM: se prueba en Node.
import { store } from './store.js';

export const DEFAULT_SETTINGS = Object.freeze({
  oddsFormat: 'decimal', // 'decimal' (1.85) o 'american' (-118)
  theme: 'dark', // 'dark', 'light' o 'system'
  dataSaver: 'auto', // 'auto' (lo que diga el navegador), 'on' u 'off'
  haptics: true,
  bankroll: null, // banco en COP para el stake sugerido; null = sin stake
  kelly: 0.25, // fracción de Kelly
  dailyLimit: null, // tope de lo apostado por día en COP; null = sin tope
  sessionMins: 60, // recordatorio de tiempo de uso; 0 = apagado
  favorites: [], // ids de ligas favoritas: van primero en los chips
  notify: { start: true, progress: true, final: true, quietFrom: null, quietTo: null }, // avisos; horas 0–23 en hora local
});
const ODDS = ['decimal', 'american'], THEMES = ['dark', 'light', 'system'], SAVER = ['auto', 'on', 'off'];
const MAX_STAKE = 0.02; // nunca más del 2 % del banco en un pick, aunque Kelly pida más (como el canal)

const pick = (v, list, d) => (list.includes(v) ? v : d);
const money = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) < 1e12 ? Math.round(Number(v)) : null);
const hour = (v) => (v === null || v === '' || v === undefined ? null : Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 23 ? Number(v) : null);

/** Ajustes completos y válidos a partir de lo guardado (cualquier cosa). */
export function normSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const n = s.notify && typeof s.notify === 'object' ? s.notify : {};
  const kelly = Number(s.kelly);
  const mins = Number(s.sessionMins);
  return {
    oddsFormat: pick(s.oddsFormat, ODDS, DEFAULT_SETTINGS.oddsFormat),
    theme: pick(s.theme, THEMES, DEFAULT_SETTINGS.theme),
    dataSaver: pick(s.dataSaver, SAVER, DEFAULT_SETTINGS.dataSaver),
    haptics: s.haptics !== false,
    bankroll: money(s.bankroll),
    kelly: kelly > 0 && kelly <= 1 ? kelly : DEFAULT_SETTINGS.kelly,
    dailyLimit: money(s.dailyLimit),
    sessionMins: Number.isInteger(mins) && mins >= 0 && mins <= 600 ? mins : DEFAULT_SETTINGS.sessionMins,
    favorites: Array.isArray(s.favorites) ? [...new Set(s.favorites.filter((x) => typeof x === 'string' && /^[\w.-]{1,30}$/.test(x)))].slice(0, 20) : [],
    notify: { start: n.start !== false, progress: n.progress !== false, final: n.final !== false, quietFrom: hour(n.quietFrom), quietTo: hour(n.quietTo) },
  };
}
export const settings = () => normSettings(store.get('settings'));
export const saveSettings = (patch) => store.set('settings', normSettings({ ...settings(), ...patch }));

// ---------- cuotas y dinero ----------
/** Cuota decimal → americana: 2.50 → '+150', 1.80 → '-125'. */
export function american(decimal) {
  const d = Number(decimal);
  if (!(d > 1) || !Number.isFinite(d)) return '—';
  return d >= 2 ? `+${Math.round((d - 1) * 100)}` : `-${Math.round(100 / (d - 1))}`;
}
export function formatOdds(decimal, format = 'decimal') {
  const d = Number(decimal);
  if (!(d > 1) || !Number.isFinite(d)) return '—';
  return format === 'american' ? american(d) : d.toFixed(2);
}
const COP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const cop = (v) => (Number.isFinite(Number(v)) ? COP.format(Number(v)) : '—');

/**
 * Stake sugerido con Kelly fraccional: f = frac · (p·d − 1)/(d − 1), con tope del 2 % del banco y redondeado a 100 COP.
 * Sin ventaja (p·d ≤ 1), sin banco o con datos raros: null (no se sugiere apostar).
 */
export function kellyStake({ p, odds, bankroll, frac = DEFAULT_SETTINGS.kelly }) {
  const d = Number(odds), q = Number(p), bank = Number(bankroll);
  if (!(d > 1) || !(q > 0 && q < 1) || !(bank > 0)) return null;
  const edge = q * d - 1;
  if (edge <= 0) return null;
  const f = Math.min(MAX_STAKE, frac * (edge / (d - 1)));
  const stake = Math.round((bank * f) / 100) * 100;
  return stake > 0 ? { stake, fraction: f, edge } : null;
}

// ---------- juego responsable ----------
const dayKey = (now = Date.now()) => new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
export const rg = () => { const r = store.get('rg'); return r && typeof r === 'object' ? r : {}; };
export const isAdult = () => typeof rg().adult === 'string';
export const confirmAdult = (now = Date.now()) => store.set('rg', { ...rg(), adult: new Date(now).toISOString() });
/** Pausa voluntaria activa: ms que faltan, o 0. */
export function pausedFor(now = Date.now(), r = rg()) {
  const until = Date.parse(r.pausedUntil ?? '');
  return Number.isFinite(until) && until > now ? until - now : 0;
}
export const pause = (days, now = Date.now()) => store.set('rg', { ...rg(), pausedUntil: new Date(now + days * 86_400_000).toISOString() });
/** Lo apostado hoy (registrado con «Lo aposté» en el boleto) y si un monto nuevo pasa el tope diario. */
export function stakedToday(now = Date.now(), r = rg()) {
  return Number(r.staked?.[dayKey(now)]) || 0;
}
export function overLimit(amount, { limit = settings().dailyLimit, now = Date.now(), r = rg() } = {}) {
  return limit != null && stakedToday(now, r) + Number(amount || 0) > limit;
}
export function addStake(amount, now = Date.now()) {
  const r = rg(), day = dayKey(now), v = money(amount);
  if (!v) return r;
  // Solo los últimos 30 días: el registro no crece sin fin.
  const staked = Object.fromEntries(Object.entries({ ...r.staked, [day]: (Number(r.staked?.[day]) || 0) + v }).sort(([a], [b]) => b.localeCompare(a)).slice(0, 30));
  return store.set('rg', { ...r, staked });
}

/** ¿La hora h (0–23) cae en la franja de silencio [from, to)? La franja puede cruzar la medianoche (23 → 7). */
export function inQuiet(h, from, to) {
  if (from == null || to == null || from === to) return false;
  return from < to ? h >= from && h < to : h >= from || h < to;
}

// ---------- ahorro de datos ----------
/** Con ahorro de datos: sin fotos y con refrescos en vivo más espaciados. 'auto' sigue a Save-Data del navegador. */
export function dataSaverOn(s = settings(), nav = globalThis.navigator) {
  if (s.dataSaver === 'on') return true;
  if (s.dataSaver === 'off') return false;
  const c = nav?.connection;
  return !!(c?.saveData || /(^|-)2g$/.test(c?.effectiveType ?? ''));
}

// ---------- respaldo de lo guardado en el navegador ----------
// Claves que viajan en el respaldo. track (el secreto del celular) no: los avisos se activan en cada teléfono.
export const BACKUP_KEYS = ['picks', 'views', 'presets', 'league', 'betano', 'settings', 'rg'];
export function exportBackup(get = store.get, now = Date.now()) {
  return { app: 'oddsy', version: 1, at: new Date(now).toISOString(), data: Object.fromEntries(BACKUP_KEYS.map((k) => [k, get(k)])) };
}
/** Valida un respaldo (no confiable: viene de un archivo) y devuelve las claves a guardar, o lanza en español. */
export function parseBackup(text) {
  let b;
  try {
    b = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    throw new Error('El archivo no es un respaldo de Oddsy.');
  }
  if (b?.app !== 'oddsy' || b.version !== 1 || !b.data || typeof b.data !== 'object') throw new Error('El archivo no es un respaldo de Oddsy.');
  const out = {};
  for (const k of BACKUP_KEYS) {
    const v = b.data[k];
    if (v === undefined || v === null) continue;
    if (k === 'picks' && !Array.isArray(v)) continue;
    if (k === 'league' && typeof v !== 'string') continue;
    if (k !== 'picks' && k !== 'league' && typeof v !== 'object') continue;
    out[k] = k === 'settings' ? normSettings(v) : v;
  }
  return out;
}

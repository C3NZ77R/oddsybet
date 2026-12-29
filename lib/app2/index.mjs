// Datos de Oddsy 2.0: GET /api/app/<nombre>. Cada módulo exporta rutas = { nombre: { cdn, l2, armar } }:
//   cdn: segundos en la CDN (después se sirve la copia vieja mientras se rehace) · l2: segundos en la tabla api_cache
//   (compartida entre instancias; 0 = no se guarda) · tibio: la rehace el cron de precalentado · params: los únicos
//   parámetros que acepta (otro da 400: cada combinación es una copia guardada).
//   Pasado l2, la copia se sigue sirviendo hasta VIEJO_S mientras se rehace por detrás: nadie espera a que se arme.
//   vida(data, now) → { fresca, sirve } en segundos, para las rutas donde eso depende de lo que hay adentro (un partido andando no se guarda).
//   armar({ q, db, now, url, plazo }) → datos en JSON; plazo = ms que puede tardar (corto con alguien esperando). q(nombre, regex, obligatorio) valida un parámetro. Si algo no cargó,
//   { ...datos, parcial: true }: sale igual, pero no se guarda.
import { httpError } from '../espn.mjs';
import { dbFromEnv } from '../db.mjs';
import { rateOk } from '../ratelimit.mjs';
import { rutas as cartelera } from './cartelera.mjs';
import { rutas as jugadores } from './jugadores.mjs';
import { rutas as mesa } from './mesa.mjs';
import { rutas as rachas } from './rachas.mjs';
import { rutas as registro } from './registro.mjs';
import { rutas as tabla } from './tabla.mjs';
import { rutas as tenis } from './tenis.mjs';

export const RUTAS = { ...cartelera, ...jugadores, ...mesa, ...rachas, ...registro, ...tabla, ...tenis };
// RELEVO: con una fuente caída, la copia completa aguanta 10 minutos; de ahí en adelante sale lo que sí cargó, aunque falte algo.
const PARCIAL_S = 10, RELEVO_S = 600, VIEJO_S = 3 * 3600, PLAZO_FONDO = 40_000;

const lector = (url) => (nombre, rx = /^[\w.-]{1,60}$/, obligatorio = false) => {
  const v = url.searchParams.get(nombre)?.trim();
  if (v == null || v === '') { if (obligatorio) throw httpError(400, `Falta el parámetro ${nombre}`); return null; }
  if (!rx.test(v)) throw httpError(400, `Parámetro inválido: ${nombre}`);
  return v;
};
const clave = (nombre, url) => `app2:${nombre}?${[...url.searchParams].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v.trim())}`).join('&')}`;
function revisaParams(ruta, url) {
  const van = [...url.searchParams.keys()];
  for (const k of van) if (!(ruta.params ?? []).includes(k)) throw httpError(400, 'Parámetro desconocido');
  if (new Set(van).size !== van.length) throw httpError(400, 'Parámetro repetido');
  return van.length;
}
// En Vercel la función se congela al responder: waitUntil la mantiene viva hasta que termine lo de atrás.
const alFondo = (p) => { const quieto = p.catch((e) => console.error('app2, por detrás:', e.message)); try { globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(quieto); } catch { /* fuera de Vercel el proceso sigue vivo */ } };
const rehaciendo = new Map(); // clave → promesa: una sola vez a la vez por instancia

const vidaDe = (ruta, data, now) => (ruta.vida ? ruta.vida(data, now) : { fresca: ruta.l2, sirve: Math.max(ruta.l2, VIEJO_S) });

async function arma(ruta, k, { url, db, now, plazo }) {
  const data = await ruta.armar({ q: lector(url), db, now, url, plazo }), cuerpo = { at: new Date(now).toISOString(), data };
  if (!db || !ruta.l2 || data?.vacio || (data?.parcial && ruta.vida)) return cuerpo; // con vida propia (un partido) lo incompleto no se guarda
  const vieja = data?.parcial ? await db.cacheGet(k).catch(() => null) : null, guarda = data?.parcial ? 0 : vidaDe(ruta, data, now).sirve;
  if (guarda > 0) await db.cacheSet(k, cuerpo, Math.ceil(guarda)).catch(() => {});
  else if (vieja && (vieja.data?.parcial || now - Date.parse(vieja.at) > RELEVO_S * 1000)) await db.cacheSet(k, cuerpo, RELEVO_S).catch(() => {});
  return cuerpo;
}
function rehace(ruta, k, { url, db, now = Date.now(), plazo = PLAZO_FONDO }) {
  if (!rehaciendo.has(k)) rehaciendo.set(k, arma(ruta, k, { url, db, now, plazo }).finally(() => rehaciendo.delete(k)));
  return rehaciendo.get(k);
}

/** → { cuerpo: { at, data }, cdn } */
export async function pedir(url, { db = dbFromEnv(), now = Date.now(), rutas = RUTAS, ip = '', limite = rateOk } = {}) {
  const nombre = url.pathname.slice('/api/app/'.length), ruta = Object.hasOwn(rutas, nombre) ? rutas[nombre] : null;
  if (!ruta) throw httpError(404, 'No encontrado');
  const conParams = revisaParams(ruta, url);
  const k = clave(nombre, url), hit = db && ruta.l2 ? await db.cacheGet(k).catch(() => null) : null;
  const edad = hit ? (now - Date.parse(hit.at)) / 1000 : Infinity, vida = hit && vidaDe(ruta, hit.data, now), aMedias = Boolean(hit?.data?.parcial);
  if (hit && (!ruta.vida || edad < vida.sirve)) {
    if (edad < (aMedias ? PARCIAL_S : vida.fresca)) return { cuerpo: hit, cdn: aMedias ? PARCIAL_S : ruta.cdn };
    alFondo(rehace(ruta, k, { url, db, now }));
    return { cuerpo: hit, cdn: Math.min(ruta.cdn, PARCIAL_S) };
  }
  // Lo que hay que armar cuesta varias consultas. 120 por minuto: en Colombia muchos celulares comparten IP.
  if (conParams && ip && !(await limite(`app:${ip}`, { max: 120, db }))) throw httpError(429, 'Vas muy rápido. Espera un minuto.');
  const cuerpo = await arma(ruta, k, { url, db, now });
  if (!cuerpo.data?.parcial) return { cuerpo, cdn: ruta.cdn };
  if (db && ruta.l2) alFondo(rehace(ruta, k, { url, db }));
  return { cuerpo, cdn: Math.min(ruta.cdn, PARCIAL_S) };
}

/** Deja listas las rutas marcadas tibio, empezando por la copia más vieja: si el tiempo no alcanza para todas, la que quedó
 *  por fuera va primero la próxima vez. */
export async function precalentar({ db = dbFromEnv(), left = () => true, now = Date.now(), rutas = RUTAS } = {}) {
  const out = { ok: 0, fallas: [] }, lista = Object.entries(rutas).flatMap(([nombre, r]) => (!r.tibio ? [] : (r.tibio === true ? [''] : r.tibio).map((query) => {
    const url = new URL(`http://localhost/api/app/${nombre}${query}`); return { nombre: nombre + query, r, url, k: clave(nombre, url) };
  })));
  await Promise.all(lista.map(async (x) => { x.at = db ? Date.parse((await db.cacheGet(x.k).catch(() => null))?.at) || 0 : 0; }));
  for (const { nombre, r, url, k } of lista.filter((x) => now - x.at >= x.r.l2 * 1000).sort((x, y) => x.at - y.at)) {
    if (!left()) return { ...out, corto: true };
    try { const c = await rehace(r, k, { url, db, plazo: 20_000 }); if (c.data?.parcial) out.fallas.push(`${nombre}: incompleto`); else out.ok++; } catch (e) { out.fallas.push(`${nombre}: ${e.message}`); }
  }
  return out;
}

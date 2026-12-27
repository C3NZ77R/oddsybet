// Perfil y contacto: /api/cuenta/{usuario-libre, perfil, foto, foto-quitar, contacto, mensajes}. El registro y completar el
// perfil la primera vez van en lib/auth.mjs; aquí se edita. Lo que exige sesión y sirve con el perfil a medias lleva
// incompleta: true.
//   GET usuario-libre?u=  → { libre, motivo:null|'texto', sugerencias:[] }
//   POST perfil, foto, foto-quitar → { ok, perfil: { username, nombre, apodo, avatar, foto, publico } } (listo para sesion.pon)
//     usuario en uso → 409 { error, code:'usuario', campo:'username', sugerencias }; lo inválido → 400 { error, campo }
//   POST contacto → { ok } · GET mensajes?desde=<id> (solo creador) → { filas:[{ id, cuando, contacto, texto, username }], sigue }
import { cleanEmail } from '../auth.mjs';
import { rateOk } from '../ratelimit.mjs';
import { avatarOk, limpiaTexto, limpiaUsername, problemaApodo, problemaNombre, problemaUsername } from './nombres.mjs';

const HORA = 3600, DIA = 86400, PAGINA = 50;
const falla = (status, error, extra) => ({ status, body: { error, ...extra } });
const enUso = async (auth, u) => falla(409, 'Ese usuario ya está en uso.', { code: 'usuario', campo: 'username', sugerencias: await auth.usuarios.sugiere(u) });
const muyRapido = (error = 'Vas muy rápido. Espera un rato e intenta de nuevo.') => falla(429, error, { code: 'ritmo' });
const sinPerfil = () => falla(403, 'Termina de llenar tu perfil.', { code: 'perfil' });
const fila = (yo) => `oddsy_accounts?user_id=eq.${encodeURIComponent(yo.id)}`;
const perfilDe = (auth, c) => ({ username: c.username, nombre: c.nombre, apodo: c.apodo, avatar: c.avatar, foto: auth.fotos.url(c.avatar_path), publico: c.publico });

// ---------- foto ----------
export const FOTO_MAX = 200 * 1024, LADO_MAX = 1024;
// data:image/…;base64 → { tipo, bytes } de una imagen de verdad, o { error }. El tipo sale de los bytes, no de lo que diga el
// texto. Se vuelve a armar solo con lo que hace falta para verla: sin ubicación ni cámara (EXIF), sin animación y sin nada
// pegado al final, porque el archivo queda en una dirección pública.
export function leeFoto(v) {
  const no = (error = 'No pudimos leer esa foto. Prueba con otra.') => ({ error });
  if (typeof v !== 'string' || v.length > FOTO_MAX * 1.4) return no(typeof v === 'string' ? 'La foto pesa mucho: el máximo es 200 KB.' : undefined);
  const m = v.match(/^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m) return no('La foto debe ser JPG, PNG o WebP.');
  const b = Buffer.from(m[2], 'base64');
  if (b.length > FOTO_MAX) return no('La foto pesa mucho: el máximo es 200 KB.');
  let r = null;
  try { r = b.readUInt32BE(0) === 0x89504e47 ? png(b) : b.readUInt16BE(0) === 0xffd8 ? jpeg(b) : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? webp(b) : null; } catch { /* cortada: se sale del búfer */ }
  if (!r || !(r.ancho > 0 && r.alto > 0)) return no();
  if (r.animada) return no('Usa una foto quieta, sin animación.');
  if (r.ancho > LADO_MAX || r.alto > LADO_MAX) return no(`La foto es muy grande: el máximo es ${LADO_MAX} × ${LADO_MAX}.`);
  return { tipo: r.tipo, bytes: Buffer.concat(r.partes), ancho: r.ancho, alto: r.alto };
}
function png(b) {
  if (b.readUInt32BE(4) !== 0x0d0a1a0a || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  const partes = [b.subarray(0, 8)];
  for (let i = 8, datos = false; ;) {
    const n = b.readUInt32BE(i), tipo = b.toString('latin1', i + 4, i + 8), fin = i + 12 + n;
    if (fin > b.length) return null;
    if (/^(IHDR|PLTE|tRNS|IDAT|IEND|sRGB|gAMA|cHRM)$/.test(tipo)) partes.push(b.subarray(i, fin));
    datos ||= tipo === 'IDAT';
    if (tipo === 'IEND') return datos ? { tipo: 'image/png', ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20), partes } : null;
    i = fin;
  }
}
function jpeg(b) {
  const partes = [b.subarray(0, 2)];
  let ancho = 0, alto = 0;
  for (let i = 2; ;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1], fin = i + 2 + b.readUInt16BE(i + 2);
    if (fin > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { alto = b.readUInt16BE(i + 5); ancho = b.readUInt16BE(i + 7); }
    if (m === 0xda) { // desde aquí van los datos, hasta la última marca de fin; lo que venga después sobra
      const eoi = b.lastIndexOf(Buffer.from([0xff, 0xd9]));
      return eoi > fin ? { tipo: 'image/jpeg', ancho, alto, partes: [...partes, b.subarray(i, eoi + 2)] } : null;
    }
    if (!(m > 0xe0 && m <= 0xef && m !== 0xee) && m !== 0xfe) partes.push(b.subarray(i, fin)); // fuera APP1…APP15 (menos Adobe, que dice el color) y comentarios
    i = fin;
  }
}
function webp(b) {
  const partes = [], total = Math.min(b.readUInt32LE(4) + 8, b.length);
  let ancho = 0, alto = 0, animada = false;
  for (let i = 12; i + 8 <= total;) {
    const tipo = b.toString('latin1', i, i + 4), n = b.readUInt32LE(i + 4), d = i + 8, fin = d + n + (n & 1);
    if (d + n > total) return null;
    let trozo = b.subarray(i, Math.min(fin, total));
    if (tipo === 'VP8X') {
      animada = (b[d] & 2) !== 0;
      ancho = b.readUIntLE(d + 4, 3) + 1; alto = b.readUIntLE(d + 7, 3) + 1;
      trozo = Buffer.from(trozo); trozo[8] &= 0x10; // solo queda «tiene transparencia»: se van EXIF, XMP y perfil de color
    } else if (tipo === 'VP8 ') {
      if (b.readUIntBE(d + 3, 3) !== 0x9d012a) return null;
      ancho = Math.max(ancho, b.readUInt16LE(d + 6) & 0x3fff); alto = Math.max(alto, b.readUInt16LE(d + 8) & 0x3fff);
    } else if (tipo === 'VP8L') {
      if (b[d] !== 0x2f) return null;
      const x = b.readUInt32LE(d + 1);
      ancho = Math.max(ancho, (x & 0x3fff) + 1); alto = Math.max(alto, ((x >>> 14) & 0x3fff) + 1);
    }
    if (/^(VP8X|VP8 |VP8L|ALPH)$/.test(tipo)) partes.push(trozo);
    i = fin;
  }
  if (!partes.some((p) => /^VP8[ L]$/.test(p.toString('latin1', 0, 4)))) return animada ? { tipo: 'image/webp', ancho, alto, animada } : null;
  const cabeza = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  cabeza.writeUInt32LE(4 + partes.reduce((n, p) => n + p.length, 0), 4);
  return { tipo: 'image/webp', ancho, alto, animada, partes: [cabeza, ...partes] };
}

// Cambia avatar_path solo si sigue siendo la que se leyó: dos subidas a la vez no dejan una foto huérfana. → la fila o null
async function ponFoto(db, yo, ruta) {
  const previa = yo.cuenta.avatarPath ?? null;
  const [c] = await db.rest(`${fila(yo)}&avatar_path=${previa ? `eq.${encodeURIComponent(previa)}` : 'is.null'}&select=*`, { method: 'PATCH', body: { avatar_path: ruta }, prefer: 'return=representation' }) ?? [];
  return c ?? null;
}

export function crearPerfil({ limite = rateOk } = {}) {
  const pasa = (db, clave, max, windowS) => limite(clave, { max, windowS, db });
  return {
    'GET usuario-libre': { publica: true, async fn({ yo, db, auth, q, ip }) {
      if (!(await pasa(db, `usuario:${auth.huella(ip || 'sin-ip')}`, 60, 60))) return muyRapido();
      const u = limpiaUsername(q('u', /^.{1,60}$/u)), motivo = problemaUsername(u); // lo raro lo explica problemaUsername, no un 400
      if (motivo) return { libre: false, motivo, sugerencias: [] };
      if (await auth.usuarios.libre(u, yo ? { id: yo.id, correo: yo.correo } : {})) return { libre: true, motivo: null, sugerencias: [] };
      return { libre: false, motivo: 'Ese usuario ya está en uso.', sugerencias: await auth.usuarios.sugiere(u) };
    } },

    'POST perfil': { incompleta: true, async fn({ yo, db, auth, body }) {
      const c = yo.cuenta, d = {}, mal = (campo, error) => falla(400, error, { campo });
      if (!c) return sinPerfil();
      if (!(await pasa(db, `perfil:${yo.id}`, 30, HORA))) return muyRapido();
      if (body.username !== undefined) d.username = limpiaUsername(body.username);
      if (body.nombre !== undefined) d.nombre = limpiaTexto(body.nombre);
      if (body.apodo !== undefined) d.apodo = limpiaTexto(body.apodo);
      for (const [campo, problema] of [['username', problemaUsername], ['nombre', problemaNombre], ['apodo', problemaApodo]]) {
        if (d[campo] === c[campo]) delete d[campo]; // igual que antes: nada que revisar ni que gastar
        const p = campo in d && problema(d[campo]);
        if (p) return mal(campo, p);
      }
      if (body.avatar !== undefined) { if (!avatarOk(body.avatar)) return mal('avatar', 'Elige una de las imágenes.'); d.avatar = body.avatar; }
      if (body.publico !== undefined) { if (typeof body.publico !== 'boolean') return mal('publico', 'Valor inválido.'); d.publico = body.publico; }
      if (d.username) {
        const l = await auth.usuarios.libre(d.username, { id: yo.id, correo: yo.correo });
        if (!l) return enUso(auth, d.username);
        // Cada cambio suelta el usuario anterior: sin tope, una sola cuenta se pasearía por los nombres de los demás.
        if (c.username && !(await pasa(db, `usuario-cambio:${yo.id}`, 3, 7 * DIA))) return muyRapido('Ya cambiaste tu usuario 3 veces esta semana. Intenta en unos días.');
        if (l.suelta) await auth.usuarios.suelta(d.username, l.suelta);
      }
      if (!Object.keys(d).length) return { ok: true, perfil: perfilDe(auth, { ...c, avatar_path: c.avatarPath }) };
      let nueva;
      try {
        [nueva] = await db.rest(`${fila(yo)}&select=*`, { method: 'PATCH', body: d, prefer: 'return=representation' });
      } catch (e) { // el índice único decide si dos personas lo piden a la vez
        if (d.username && !(await auth.usuarios.libre(d.username, { id: yo.id, correo: yo.correo }))) return enUso(auth, d.username);
        throw e;
      }
      return nueva ? { ok: true, perfil: perfilDe(auth, nueva) } : sinPerfil();
    } },

    'POST foto': { incompleta: true, async fn({ yo, db, auth, body }) {
      if (!yo.cuenta) return sinPerfil();
      if (!(await pasa(db, `foto:${yo.id}`, 10, HORA)) || !(await pasa(db, `foto-dia:${yo.id}`, 25, DIA))) return muyRapido('Ya cambiaste la foto varias veces. Intenta más tarde.');
      const f = leeFoto(body.imagen);
      if (f.error) return falla(400, f.error, { campo: 'imagen' });
      const ruta = await auth.fotos.sube(f.bytes, f.tipo);
      if (!ruta) return falla(502, 'No pudimos guardar la foto. Intenta de nuevo.');
      let c = null;
      try { c = await ponFoto(db, yo, ruta); } finally { if (!c) await auth.fotos.borra(ruta); }
      if (!c) return falla(409, 'Se estaba subiendo otra foto. Intenta de nuevo.');
      await auth.fotos.borra(yo.cuenta.avatarPath);
      return { ok: true, perfil: perfilDe(auth, c) };
    } },

    'POST foto-quitar': { incompleta: true, async fn({ yo, db, auth }) {
      if (!yo.cuenta) return sinPerfil();
      if (!(await pasa(db, `foto:${yo.id}`, 20, HORA))) return muyRapido();
      const previa = yo.cuenta.avatarPath;
      if (!previa) return { ok: true, perfil: perfilDe(auth, { ...yo.cuenta, avatar_path: null }) };
      if (!(await auth.fotos.borra(previa))) return falla(502, 'No pudimos quitar la foto. Intenta de nuevo.'); // primero el archivo: es lo que se ve
      const c = await ponFoto(db, yo, null);
      return c ? { ok: true, perfil: perfilDe(auth, c) } : falla(409, 'La foto cambió mientras tanto. Intenta de nuevo.');
    } },

    'POST contacto': { publica: true, async fn({ yo, db, auth, body, ip }) {
      const texto = typeof body.texto === 'string' ? body.texto.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim() : '';
      if (texto.length < 5) return falla(400, 'Escribe tu mensaje.', { campo: 'texto' });
      if (texto.length > 2000) return falla(400, 'El mensaje va hasta 2.000 caracteres.', { campo: 'texto' });
      const dado = typeof body.correo === 'string' ? body.correo.trim() : '', correo = dado ? cleanEmail(dado) : yo?.correo ?? null;
      if (dado && !correo) return falla(400, 'Ese correo no está bien escrito.', { campo: 'correo' });
      if (!correo) return falla(400, 'Déjanos un correo para responderte.', { campo: 'correo' });
      if (!(await pasa(db, `contacto:${auth.huella(ip || 'sin-ip')}`, 10, HORA)) || (yo && !(await pasa(db, `contacto:${yo.id}`, 5, HORA)))) return muyRapido('Ya nos escribiste varias veces. Intenta en una hora.');
      await db.rest('oddsy_messages', { method: 'POST', body: { user_id: yo?.cuenta ? yo.id : null, contact: correo, body: texto }, prefer: 'return=minimal' });
      return { ok: true };
    } },

    'GET mensajes': async ({ yo, db, q }) => {
      // Trae correos de otras personas: además del rol guardado se mira la lista en este momento.
      const c = yo.creador && yo.correo ? yo.correo.toLowerCase() : null;
      if (!c || !(await db.rest(`oddsy_creators?email=eq.${encodeURIComponent(c)}&select=email`)).length) return falla(404, 'No encontrado');
      const desde = q('desde', /^\d{1,15}$/);
      const filas = await db.rest(`oddsy_messages?${desde ? `id=lt.${desde}&` : ''}select=id,user_id,contact,body,at&order=id.desc&limit=${PAGINA + 1}`);
      const hoja = filas.slice(0, PAGINA), ids = [...new Set(hoja.map((f) => f.user_id).filter(Boolean))];
      const quien = new Map((ids.length ? await db.rest(`oddsy_accounts?user_id=in.(${ids.join(',')})&select=user_id,username`) : []).map((f) => [f.user_id, f.username]));
      return { filas: hoja.map((f) => ({ id: f.id, cuando: f.at, contacto: f.contact, texto: f.body, username: quien.get(f.user_id) ?? null })), sigue: filas.length > PAGINA ? String(hoja.at(-1).id) : null };
    },
  };
}
export const rutas = crearPerfil();

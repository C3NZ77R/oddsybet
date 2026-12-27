// Oddsy completo en este equipo, sin tocar producción: base local (Docker), Supabase de mentira y la app.
//   node scripts/dev/arranca.mjs [--puerto 5173] [--supa 54321] [--db oddsy] [--host localhost] [--limpia]
// --limpia rehace la base; sin eso se reutiliza. Varios a la vez: cada uno con su puerto, su --supa y su --db; y si comparten
// navegador, también su --host (ana.localhost): las cookies no distinguen puertos y una sesión pisaría la otra.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONTAINER, psql, rehacer } from './db-local.mjs';
import { CLAVES, levantar, opcion } from './supabase-local.mjs';

const puerto = Number(opcion('puerto', 5173)), supa = Number(opcion('supa', 54321)), db = opcion('db', 'oddsy'), host = opcion('host', 'localhost');
const salir = (msg) => { console.error(msg); process.exit(1); };
if (![puerto, supa].every((n) => Number.isInteger(n) && n > 0 && n < 65536) || puerto === supa || !/^[a-z0-9_]+$/.test(db ?? '') || !/^([a-z0-9-]+\.)?localhost$/.test(host ?? '')) salir('Uso: node scripts/dev/arranca.mjs [--puerto 5173] [--supa 54321] [--db oddsy] [--host localhost] [--limpia]');

// Huella de las migraciones, guardada como comentario de la base: avisa si cambiaron desde que se creó.
const MIG = new URL('../../supabase/migrations/', import.meta.url);
const huella = createHash('sha256').update([new URL('base-local.sql', import.meta.url), ...readdirSync(MIG).sort().map((f) => new URL(f, MIG))].map((f) => readFileSync(f, 'utf8')).join('\0')).digest('hex').slice(0, 16);
try { execFileSync('docker', ['start', CONTAINER], { stdio: 'ignore' }); } catch { /* no existe todavía (lo crea rehacer) o Docker está apagado (lo dice rehacer) */ }
let hay = null; // null: no se pudo preguntar; '': no existe
for (let i = 0; i < 20 && hay === null; i++) {
  try { hay = psql(`select coalesce(shobj_description(oid, 'pg_database'), 'sin huella') from pg_database where datname = '${db}'`, 'postgres', ['-At']).trim(); }
  catch (e) { if (!/starting up|recovery|No such file|refused/i.test(e.stderr ?? '')) break; await new Promise((r) => setTimeout(r, 500)); }
}
if (!hay || process.argv.includes('--limpia')) {
  try { rehacer(db); psql(`comment on database ${db} is '${huella}'`, 'postgres'); } catch (e) { salir(`No se pudo crear la base ${db}: ${e.stderr || e.message}`); }
  console.log(`Base ${db} creada con todas las migraciones.`);
} else if (hay !== huella) console.warn(`OJO: la base ${db} ${hay === 'sin huella' ? 'no la creó este script' : 'es de antes de los últimos cambios en las migraciones'}. Con --limpia se rehace.`);

const { url, cerrar } = await levantar({ port: supa, db }).catch((e) => salir(e.message));

// El servidor de Oddsy, solo con direcciones locales: fuera lo que en esta consola pudiera apuntar a producción.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(AUTH_SUPABASE_|SUPABASE_|TELEGRAM_|VERCEL)/.test(k)));
Object.assign(env, { PORT: String(puerto), SITE_URL: `http://${host}:${puerto}`, SUPABASE_URL: url, SUPABASE_ANON_KEY: CLAVES.anon, SUPABASE_SERVICE_ROLE_KEY: CLAVES.servicio, SUPABASE_JWT_SECRET: CLAVES.jwt, TRACK_TICK_SECRET: 'local' });
// Antes de server.mjs, en el hijo: (1) si este proceso muere a la fuerza (en Windows no hay señal que avise) se corta el canal
// ipc y el hijo se cierra solo; (2) la CSP solo deja imágenes https, así que se le suma el Storage local para las fotos.
const RAIZ = new URL('../../', import.meta.url);
const previo = `import { SECURITY_HEADERS as H } from '${new URL('lib/gate.mjs', RAIZ)}'; const k = 'content-security-policy'; H[k] = H[k].replace('img-src ', 'img-src ${url} '); process.on('disconnect', () => process.exit());`;
const hijo = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(previo)}`, fileURLToPath(new URL('server.mjs', RAIZ))],
  { cwd: fileURLToPath(RAIZ), env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
let cerrando = false;
const terminar = async (codigo = 0) => { if (cerrando) return; cerrando = true; hijo.kill(); await cerrar(); process.exit(codigo); };
hijo.on('exit', (c) => { if (!cerrando) { console.error(`El servidor de Oddsy se cerró (código ${c}). ¿El puerto ${puerto} está ocupado? Usa --puerto <otro>.`); terminar(1); } });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, () => terminar());

for (let i = 0; i < 60 && !cerrando; i++) { // listo cuando responde
  if (await fetch(`http://127.0.0.1:${puerto}/api/auth/me`, { signal: AbortSignal.timeout(2000) }).then((r) => r.status === 401, () => false)) break;
  await new Promise((r) => setTimeout(r, 250));
}
if (!cerrando) console.log(`
Oddsy local listo (base ${db}):
  App            http://${host}:${puerto}   (con ese nombre, no 127.0.0.1: las cookies y el origen son de ahí)
  Correos        ${url}/bandeja
  Google falso   ${url}/google-falso (sale solo al entrar con Google)
  Supabase       ${url}   claves: ${CLAVES.anon} / ${CLAVES.servicio}
  Base           docker exec -it ${CONTAINER} psql -U postgres -d ${db}
Ctrl+C cierra todo; la base queda guardada.
`);

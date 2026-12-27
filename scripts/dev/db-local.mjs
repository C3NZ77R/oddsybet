// Base de datos local de prueba: un Postgres en Docker (imagen postgres que ya esté en el equipo) con el esquema mínimo
// de Supabase (base-local.sql) y todas las migraciones. `node scripts/dev/db-local.mjs [base]` la rehace desde cero.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), MIG = path.join(HERE, '..', '..', 'supabase', 'migrations');
export const CONTAINER = 'oddsy-prueba-db';
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
export const psql = (sql, db = 'oddsy', extra = []) => docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-q', '-v', 'ON_ERROR_STOP=1', '-d', db, ...extra], sql);

export function rehacer(db = 'oddsy') {
  if (!/^[a-z0-9_]+$/.test(db)) throw new Error('Nombre de base inválido');
  if (!docker(['ps', '--format', '{{.Names}}']).split('\n').includes(CONTAINER)) {
    const img = docker(['images', '--format', '{{.ID}} {{.Repository}}']).split('\n').find((l) => l.endsWith(' postgres'))?.split(' ')[0];
    if (!img) throw new Error('No hay una imagen de postgres en este equipo');
    docker(['run', '-d', '--name', CONTAINER, '-e', 'POSTGRES_PASSWORD=local', '-m', '512m', img]);
    for (let i = 0; i < 40; i++) { try { psql('select 1', 'postgres'); break; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); } }
  }
  psql(`drop database if exists ${db} with (force);`, 'postgres');
  psql(`create database ${db};`, 'postgres');
  psql(readFileSync(path.join(HERE, 'base-local.sql'), 'utf8'), db);
  for (const f of readdirSync(MIG).sort()) {
    const sql = readFileSync(path.join(MIG, f), 'utf8').replace(/create extension if not exists pg_(cron|net);?/g, '');
    try { psql(sql, db, ['-1']); } catch (e) { throw new Error(`${f}: ${e.stderr}`); }
  }
}
if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) { rehacer(process.argv[2]); console.log('Base local lista:', process.argv[2] ?? 'oddsy'); }

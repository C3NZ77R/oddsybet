-- Plataforma: preferencias de avisos por celular, telemetría del cliente (Web Vitals y errores), límite de peticiones
-- compartido entre instancias, caché compartida de respuestas, flags remotos, retención de lo nuevo y un barrido de RLS.
-- Solo el servidor entra, con la service role key: RLS activado sin políticas en todo.

-- ---------- avisos: preferencias del celular (Ajustes → Avisos; las aplica el tick) ----------
alter table track_devices add column if not exists prefs jsonb not null default '{}';

-- ---------- telemetría del cliente (public/vitals.js → /api/rum y /api/errors) ----------
create table if not exists client_rum (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  route text not null,
  standalone boolean,
  net text,
  width int,
  lcp int,             -- ms
  cls numeric,
  inp int,             -- ms
  ttfb int             -- ms
);
create index if not exists client_rum_at on client_rum (at);
create table if not exists client_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  route text not null,
  standalone boolean,
  message text not null,
  stack text
);
create index if not exists client_errors_at on client_errors (at);

-- ---------- límite de peticiones compartido (lib/ratelimit.mjs; antes solo en la memoria de cada instancia) ----------
create table if not exists rate_hits (
  key text not null,
  bucket timestamptz not null,   -- inicio de la ventana
  n int not null default 0,
  primary key (key, bucket)
);
-- Suma un golpe a la clave en la ventana actual y dice si sigue dentro del máximo. Atómica (insert … on conflict).
create or replace function rate_hit(p_key text, p_window int, p_max int) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  b timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window) * p_window);
  hits int;
begin
  insert into rate_hits (key, bucket, n) values (p_key, b, 1)
  on conflict (key, bucket) do update set n = rate_hits.n + 1
  returning n into hits;
  return hits <= p_max;
end $$;
revoke execute on function rate_hit(text, int, int) from public, anon, authenticated;

-- ---------- caché compartida de respuestas (lib/l2cache.mjs) ----------
-- Lo que tarda en armarse (picks, cuotas, props): una instancia recién arrancada lo lee aquí en vez de recalcularlo, y
-- el precalentado (POST /api/picklog/warm) lo deja listo antes de que alguien lo pida.
create table if not exists api_cache (
  key text primary key,          -- ruta + query normalizada
  body jsonb not null,
  expires_at timestamptz not null
);
create index if not exists api_cache_expires on api_cache (expires_at);

-- ---------- flags remotos (lib/flags.mjs): prender y apagar sin desplegar ----------
create table if not exists app_flags (
  name text primary key,
  value jsonb not null,
  note text,
  updated_at timestamptz not null default now()
);
insert into app_flags (name, value, note) values
  ('live_sse', 'true', 'En vivo por SSE (/api/live/stream); false = la vista vuelve a preguntar cada 15 s'),
  ('rum_sample', '0.2', 'Fracción de visitas que mandan Web Vitals'),
  ('warm_leagues', '["nba","colombia","laliga","epl","ucl","atp"]', 'Ligas que precalienta /api/picklog/warm')
on conflict (name) do nothing;

-- ---------- RLS: lo nuevo y un barrido de las tablas de Oddsy ----------
-- La base es compartida con otra app (profiles, gallery, quotes…, con sus propias políticas para anon y
-- authenticated): el barrido toca solo las tablas de Oddsy, nunca todo public.
alter table client_rum enable row level security;
alter table client_errors enable row level security;
alter table rate_hits enable row level security;
alter table api_cache enable row level security;
alter table app_flags enable row level security;
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename = any (array[
    'track_bets','track_devices','track_lease','track_reads','track_selections','pick_log','pick_model','pick_state',
    'betano_history','betano_read','telegram_post','prop_log',
    'client_rum','client_errors','rate_hits','api_cache','app_flags']) loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on table public.%I from anon, authenticated', t.tablename);
  end loop;
end $$;

-- ---------- retención ----------
create extension if not exists pg_cron;
select cron.schedule('oddsy-platform-purge', '25 9 * * *', $$
  delete from public.client_rum where at < now() - interval '30 days';
  delete from public.client_errors where at < now() - interval '30 days';
  delete from public.rate_hits where bucket < now() - interval '1 day';
  delete from public.api_cache where expires_at < now() - interval '1 day';
  delete from public.track_reads where day < current_date - 30; -- el contador de lecturas crecía sin fin
$$);

-- El precalentado (POST /api/picklog/warm cada 30 min, con el secreto del Vault) va aparte, como el del tick:
--   select cron.schedule('oddsy-warm', '*/30 * * * *', $$ select net.http_post(
--     url := 'https://oddsybet.vercel.app/api/picklog/warm',
--     headers := jsonb_build_object('x-tick-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'track_tick_secret')),
--     timeout_milliseconds := 55000) $$);

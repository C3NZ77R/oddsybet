-- Oddsy 2.0: perfil (usuario, apodo, imagen), predicciones con racha, gemas, videos, jugada estrella, avisos de cuota y
-- mensajes de contacto. Todo es de Oddsy (prefijo oddsy_): el proyecto de Supabase se comparte con otra aplicación.
-- Solo entra el servidor con la service role key: RLS activado sin políticas y sin permisos para anon ni authenticated.
-- Las gemas no son dinero: no se compran, no se cambian por plata y no pasan de una cuenta a otra.

-- ---------- perfil ----------
alter table oddsy_accounts add column if not exists username text;
alter table oddsy_accounts add column if not exists nombre text;
alter table oddsy_accounts add column if not exists apodo text;
alter table oddsy_accounts add column if not exists avatar text not null default 'a1';      -- dibujo propio (a1…a12)
alter table oddsy_accounts add column if not exists avatar_path text;                        -- foto en el bucket oddsy-avatars
alter table oddsy_accounts add column if not exists publico boolean not null default true;   -- sale en la tabla de rachas
alter table oddsy_accounts add column if not exists role text not null default 'usuario';
alter table oddsy_accounts add constraint oddsy_accounts_role_ok check (role in ('usuario', 'creador'));
alter table oddsy_accounts add constraint oddsy_accounts_username_ok check (username is null or username ~ '^[a-z0-9_]{3,20}$');
alter table oddsy_accounts add constraint oddsy_accounts_textos_ok check (char_length(coalesce(nombre, '')) <= 60 and char_length(coalesce(apodo, '')) <= 24);
create unique index if not exists oddsy_accounts_username on oddsy_accounts (username) where username is not null;

-- Correos con acceso de creador (gemas infinitas y todo abierto). Se llena a mano, nunca desde la app ni desde el
-- repositorio. Solo cuenta si el correo está verificado (lib/cuenta.mjs).
create table oddsy_creators (
  email text primary key check (email = lower(email)),
  at timestamptz not null default now()
);

-- ---------- predicciones: quién gana ----------
create table oddsy_predictions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  league text not null,
  sport text not null check (sport in ('soccer', 'basketball', 'tennis')),
  game_id text not null,
  espn_date text not null,                    -- YYYYMMDD con el que se pidió el partido: se cierra con el mismo
  game_start timestamptz not null,
  home jsonb not null,                        -- { nombre, abbr, color }
  away jsonb not null,
  side text not null check (side in ('local', 'empate', 'visitante')),
  p numeric,                                  -- nuestra estimación de ese lado al elegir
  status text not null default 'pendiente' check (status in ('pendiente', 'ganada', 'perdida', 'nula')),
  score text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (user_id, league, game_id)
);
create index oddsy_predictions_pending on oddsy_predictions (game_start) where status = 'pendiente';
create index oddsy_predictions_game on oddsy_predictions (league, game_id);
create index oddsy_predictions_user on oddsy_predictions (user_id, game_start desc);

-- Elegir o cambiar antes de que empiece. Devuelve la fila, null si el partido ya empezó o ya se cerró, o { error: 'tope' }.
-- El tope por día se cuenta aquí, con la cuenta bloqueada: contado afuera, una ráfaga de pedidos a la vez se lo saltaba.
create or replace function oddsy_predict(p_user uuid, p_league text, p_sport text, p_game text, p_date text, p_start timestamptz,
  p_home jsonb, p_away jsonb, p_side text, p_p numeric, p_max int default 20) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r oddsy_predictions;
begin
  if p_start <= now() then return null; end if;
  perform 1 from oddsy_accounts where user_id = p_user for update;
  if not exists (select 1 from oddsy_predictions where user_id = p_user and league = p_league and game_id = p_game)
    and (select count(*) from oddsy_predictions where user_id = p_user
      and created_at >= date_trunc('day', now() at time zone 'America/Bogota') at time zone 'America/Bogota') >= p_max
  then return jsonb_build_object('error', 'tope'); end if;
  insert into oddsy_predictions as t (user_id, league, sport, game_id, espn_date, game_start, home, away, side, p)
  values (p_user, p_league, p_sport, p_game, p_date, p_start, p_home, p_away, p_side, p_p)
  on conflict (user_id, league, game_id) do update
    set side = excluded.side, p = excluded.p, game_start = excluded.game_start, espn_date = excluded.espn_date, updated_at = now()
    where t.status = 'pendiente' and t.game_start > now()
  returning * into r;
  return case when r.id is null then null else to_jsonb(r) end;
end $$;

-- Cuántos eligieron cada lado en un partido.
create or replace function oddsy_votes(p_league text, p_game text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('local', count(*) filter (where side = 'local'), 'empate', count(*) filter (where side = 'empate'),
    'visitante', count(*) filter (where side = 'visitante'), 'total', count(*))
  from oddsy_predictions where league = p_league and game_id = p_game;
$$;

-- Tabla de rachas desde una fecha: racha actual = aciertos desde el último fallo. Solo cuentas públicas con apodo.
create or replace function oddsy_ranking(p_since timestamptz, p_limit int) returns table (
  user_id uuid, username text, apodo text, avatar text, ganadas bigint, perdidas bigint, racha bigint)
language sql stable security definer set search_path = public as $$
  with x as (
    select t.user_id, t.status, row_number() over (partition by t.user_id order by t.game_start desc, t.id desc) as n
    from oddsy_predictions t where t.status in ('ganada', 'perdida') and t.game_start >= p_since
  ), f as (
    select x.user_id, min(x.n) filter (where x.status = 'perdida') as fallo from x group by 1 -- el fallo más reciente
  )
  select a.user_id, a.username, a.apodo, a.avatar,
    count(*) filter (where x.status = 'ganada'), count(*) filter (where x.status = 'perdida'),
    count(*) filter (where x.status = 'ganada' and (f.fallo is null or x.n < f.fallo))
  from x join f on f.user_id = x.user_id join oddsy_accounts a on a.user_id = x.user_id
  where a.publico and a.username is not null
  group by a.user_id, a.username, a.apodo, a.avatar
  order by 7 desc, 5 desc, 6 asc, a.username limit least(greatest(p_limit, 1), 100);
$$;

-- ---------- gemas: libro de movimientos (el saldo es la suma) ----------
create table oddsy_gems (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  delta int not null check (delta <> 0 and abs(delta) <= 1000),
  reason text not null check (reason in ('bienvenida', 'visita', 'video', 'acierto', 'racha', 'estrella', 'devolucion')),
  ref text not null,                          -- lo que lo causó: evita sumar dos veces por lo mismo
  at timestamptz not null default now(),
  unique (user_id, reason, ref)
);
create index oddsy_gems_user on oddsy_gems (user_id, at desc);

create or replace function oddsy_gem_balance(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0)::int from oddsy_gems where user_id = p_user;
$$;
-- Suma una sola vez por (motivo, ref). → { added, balance }
create or replace function oddsy_gem_add(p_user uuid, p_delta int, p_reason text, p_ref text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into oddsy_gems (user_id, delta, reason, ref) values (p_user, p_delta, p_reason, p_ref) on conflict (user_id, reason, ref) do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('added', n > 0, 'balance', oddsy_gem_balance(p_user));
end $$;

-- ---------- videos ----------
-- La bienvenida es una por correo, aunque borre la cuenta y vuelva: queda solo una huella que no se puede devolver al
-- correo (lib/auth.mjs), sin nada más de la persona. Sin esto, borrar y volver daba gemas sin fin.
create table oddsy_welcomed (
  huella text primary key,
  at timestamptz not null default now()
);
create or replace function oddsy_welcome(p_user uuid, p_huella text, p_delta int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  insert into oddsy_welcomed (huella) values (p_huella) on conflict do nothing;
  if not found then return jsonb_build_object('added', false, 'balance', oddsy_gem_balance(p_user)); end if;
  return oddsy_gem_add(p_user, p_delta, 'bienvenida', 'bienvenida');
end $$;

create table oddsy_video_views (
  user_id uuid not null references auth.users on delete cascade,
  video text not null,
  day date not null,                          -- día en Colombia: cada video da gemas una vez al día
  started_at timestamptz not null default now(),
  done_at timestamptz,
  primary key (user_id, video, day)
);
-- Empezar un video cierra los que estaban a medias: no se pueden ver varios a la vez para juntar más.
create or replace function oddsy_video_start(p_user uuid, p_video text, p_day date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare hecho timestamptz;
begin
  perform 1 from oddsy_accounts where user_id = p_user for update;
  delete from oddsy_video_views where user_id = p_user and done_at is null and video <> p_video;
  insert into oddsy_video_views as v (user_id, video, day) values (p_user, p_video, p_day)
  on conflict (user_id, video, day) do update set started_at = case when v.done_at is null then now() else v.started_at end
  returning done_at into hecho;
  return jsonb_build_object('ya', hecho is not null);
end $$;
-- Terminar: exige que haya pasado el tiempo del video desde que empezó y respeta el tope del día.
create or replace function oddsy_video_finish(p_user uuid, p_video text, p_day date, p_min_s int, p_max_day int, p_gems int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v oddsy_video_views; n int; g jsonb;
begin
  perform 1 from oddsy_accounts where user_id = p_user for update;
  select * into v from oddsy_video_views where user_id = p_user and video = p_video and day = p_day;
  if v.user_id is null then return jsonb_build_object('error', 'sin-empezar'); end if;
  if v.done_at is not null then return jsonb_build_object('error', 'ya-visto', 'balance', oddsy_gem_balance(p_user)); end if;
  if now() - v.started_at < make_interval(secs => p_min_s) then return jsonb_build_object('error', 'muy-pronto'); end if;
  select count(*) into n from oddsy_video_views where user_id = p_user and day = p_day and done_at is not null;
  if n >= p_max_day then return jsonb_build_object('error', 'tope', 'balance', oddsy_gem_balance(p_user)); end if;
  update oddsy_video_views set done_at = now() where user_id = p_user and video = p_video and day = p_day;
  g := oddsy_gem_add(p_user, p_gems, 'video', p_day::text || ':' || p_video);
  return g || jsonb_build_object('gems', p_gems, 'hoy', n + 1);
end $$;

-- ---------- jugada estrella: una por deporte y día, congelada antes de empezar ----------
create table oddsy_stars (
  id text primary key,                        -- '2026-12-27-futbol'
  day date not null,
  sport text not null check (sport in ('soccer', 'basketball', 'tennis')),
  league text not null,
  game_id text not null,
  espn_date text not null,
  game_start timestamptz not null,
  pick jsonb not null,                        -- la jugada completa: solo sale del servidor a quien la abrió
  status text not null default 'pendiente' check (status in ('pendiente', 'ganada', 'perdida', 'nula')),
  score text,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index oddsy_stars_day on oddsy_stars (day desc);
create table oddsy_star_opens (
  user_id uuid not null references auth.users on delete cascade,
  star_id text not null references oddsy_stars on delete cascade,
  cost int not null default 0,
  at timestamptz not null default now(),
  primary key (user_id, star_id)
);
create index oddsy_star_opens_star on oddsy_star_opens (star_id);
-- Abrir con gemas, de una sola vez: bloquea la cuenta, mira el saldo, cobra y abre. p_free: el creador no paga.
create or replace function oddsy_star_open(p_user uuid, p_star text, p_cost int, p_free boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s oddsy_stars; saldo int;
begin
  perform 1 from oddsy_accounts where user_id = p_user for update;
  select * into s from oddsy_stars where id = p_star for share; -- espera a quien la esté cerrando: nadie paga una ya cerrada ni se queda sin su devolución
  if s.id is null then return jsonb_build_object('error', 'no-existe'); end if;
  saldo := oddsy_gem_balance(p_user);
  if exists (select 1 from oddsy_star_opens where user_id = p_user and star_id = p_star) then return jsonb_build_object('ok', true, 'balance', saldo); end if;
  if not p_free then
    if s.status <> 'pendiente' or s.game_start <= now() then return jsonb_build_object('error', 'ya-empezo', 'balance', saldo); end if;
    if saldo < p_cost then return jsonb_build_object('error', 'sin-gemas', 'balance', saldo); end if;
    insert into oddsy_gems (user_id, delta, reason, ref) values (p_user, -p_cost, 'estrella', p_star);
  end if;
  insert into oddsy_star_opens (user_id, star_id, cost) values (p_user, p_star, case when p_free then 0 else p_cost end);
  return jsonb_build_object('ok', true, 'balance', oddsy_gem_balance(p_user));
end $$;
-- Cerrar una estrella: si falló o se anuló, devuelve las gemas a quienes la abrieron (una sola vez).
create or replace function oddsy_star_settle(p_star text, p_status text, p_score text) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  update oddsy_stars set status = p_status, score = p_score, settled_at = now() where id = p_star and status = 'pendiente';
  if not found then return 0; end if;
  if p_status in ('perdida', 'nula') then
    insert into oddsy_gems (user_id, delta, reason, ref)
      select user_id, cost, 'devolucion', p_star from oddsy_star_opens where star_id = p_star and cost > 0
      on conflict (user_id, reason, ref) do nothing;
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

-- ---------- avisos: «avísame cuando pague» ----------
create table oddsy_alerts (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references track_devices on delete cascade,
  key text not null,                          -- la jugada: una alerta por jugada y celular
  league text not null,
  game_id text not null,
  game_start timestamptz not null,
  home text not null,
  away text not null,
  market text not null,
  name text not null,                         -- la selección como la nombra Oddsy (Local, Más, el jugador…)
  line numeric,
  stat text,                                  -- solo en líneas de jugador
  text text not null,
  href text not null,
  min_odds numeric not null check (min_odds > 1 and min_odds < 1000),
  status text not null default 'activo' check (status in ('activo', 'avisado', 'vencido')),
  created_at timestamptz not null default now(),
  fired_at timestamptz,
  fired_odds numeric,
  unique (device_id, key)
);
create index oddsy_alerts_active on oddsy_alerts (game_start) where status = 'activo';

-- ---------- mensajes de contacto (también para pedidos de datos personales, Ley 1581) ----------
create table oddsy_messages (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users on delete set null,
  contact text check (char_length(contact) <= 254),
  body text not null check (char_length(body) between 5 and 2000),
  at timestamptz not null default now()
);

-- Borra todo lo de Oddsy de una persona sin tocar su identidad (puede ser también de la otra aplicación).
create or replace function oddsy_forget(p_user uuid) returns void
language sql security definer set search_path = public as $$
  delete from oddsy_star_opens where user_id = p_user;
  delete from oddsy_video_views where user_id = p_user;
  delete from oddsy_gems where user_id = p_user;
  delete from oddsy_predictions where user_id = p_user;
  delete from oddsy_consents where user_id = p_user;
  delete from oddsy_accounts where user_id = p_user;
$$;

-- ---------- fotos de perfil ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('oddsy-avatars', 'oddsy-avatars', true, 204800, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- ---------- candados ----------
do $$
declare t text; f text;
begin
  foreach t in array array['oddsy_creators', 'oddsy_predictions', 'oddsy_gems', 'oddsy_video_views', 'oddsy_stars', 'oddsy_star_opens', 'oddsy_alerts', 'oddsy_messages', 'oddsy_welcomed'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (array['oddsy_predict', 'oddsy_votes', 'oddsy_ranking', 'oddsy_gem_balance', 'oddsy_gem_add', 'oddsy_welcome',
      'oddsy_video_start', 'oddsy_video_finish', 'oddsy_star_open', 'oddsy_star_settle', 'oddsy_forget']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

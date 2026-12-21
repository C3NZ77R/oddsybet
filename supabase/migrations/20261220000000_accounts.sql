-- Cuentas de Oddsy (lib/auth.mjs). Los usuarios viven en auth.users (Supabase Auth); aquí va lo propio de Oddsy:
-- fecha de nacimiento (+18), versión de Términos y Privacidad aceptada y la prueba de cada autorización (Ley 1581 de
-- 2012, Decreto 1377 de 2013 art. 7-8). Solo el servidor entra, con la service role key: RLS activado sin políticas.
-- Prefijo oddsy_: el proyecto de Supabase puede ser compartido con otra aplicación (que ya tiene su tabla profiles).

create table oddsy_accounts (
  user_id uuid primary key references auth.users on delete cascade,
  birthdate date not null,
  terms_version text not null,
  terms_accepted_at timestamptz not null,
  privacy_version text not null,
  privacy_accepted_at timestamptz not null,
  marketing_opt_in boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- +18 a la fecha en que se guarda (Colombia). La app ya lo valida; esto es el último candado.
create or replace function oddsy_accounts_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.birthdate > (now() at time zone 'America/Bogota')::date - interval '18 years' then
    raise exception 'oddsy: menor de edad' using errcode = 'check_violation';
  end if;
  if new.birthdate < date '1900-01-01' then
    raise exception 'oddsy: fecha de nacimiento inválida' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger oddsy_accounts_guard before insert or update on oddsy_accounts
  for each row execute function oddsy_accounts_guard();

-- Prueba de autorización: una fila por aceptación o retiro. Solo se agrega. ip_hash = sha-256 de la IP con sal del
-- servidor (no la IP).
create table oddsy_consents (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('terms', 'privacy', 'marketing')),
  version text not null,
  granted boolean not null,
  at timestamptz not null default now(),
  ip_hash text,
  user_agent text
);
create index oddsy_consents_user on oddsy_consents (user_id);

-- Límite de intentos del inicio de sesión, registro y recuperación, compartido entre instancias del servidor.
create table oddsy_auth_hits (
  key text not null,              -- 'login:ip:<hash>', 'login:email:<hash>', ...
  window_start timestamptz not null,
  n int not null default 0,
  primary key (key, window_start)
);

alter table oddsy_accounts enable row level security;
alter table oddsy_consents enable row level security;
alter table oddsy_auth_hits enable row level security;

-- Suma un intento a cada clave en su ventana y dice si todas siguen bajo su tope. Atómica por fila.
create or replace function oddsy_auth_bump(p_keys text[], p_window_s int, p_limits int[]) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_s) * p_window_s);
  ok boolean := true;
  i int;
  c int;
begin
  for i in 1 .. coalesce(array_length(p_keys, 1), 0) loop
    insert into oddsy_auth_hits (key, window_start, n) values (p_keys[i], w, 1)
      on conflict (key, window_start) do update set n = oddsy_auth_hits.n + 1
      returning n into c;
    if c > p_limits[i] then ok := false; end if;
  end loop;
  return ok;
end $$;

revoke all on function oddsy_auth_bump(text[], int, int[]) from public, anon, authenticated;
revoke all on function oddsy_accounts_guard() from public, anon, authenticated;
revoke all on table oddsy_accounts, oddsy_consents, oddsy_auth_hits from anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('oddsy-auth-purge', '41 8 * * *', $$
  delete from public.oddsy_auth_hits where window_start < now() - interval '2 days';
$$);
-- Cuentas de Oddsy que nunca confirmaron el correo: fuera a los 7 días (lo promete public/legal/privacidad.html).
-- Solo las que tienen fila en oddsy_accounts: el proyecto puede tener usuarios de otra aplicación.
select cron.schedule('oddsy-unconfirmed-purge', '47 8 * * *', $$
  delete from auth.users u
  where u.email_confirmed_at is null and u.created_at < now() - interval '7 days'
    and exists (select 1 from public.oddsy_accounts a where a.user_id = u.id);
$$);

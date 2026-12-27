-- Lecturas de Gemini y señales en vivo, para poder medirlas (lib/shadow.mjs y lib/tick.mjs). Solo el servidor entra, con la
-- service role key: RLS activado sin políticas. Sin estas tablas el código hace lo mismo de antes y no guarda nada.

-- Cada intento con Gemini, también los que fallan: el 2026-12-26 solo respondió 1 de 18 y no quedó nada escrito. El tope del día
-- cuenta intentos (un 503 también gasta cupo) y un modelo con 429 descansa hasta que se cumpla su plazo.
create table if not exists ai_call (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  model text not null,
  status text not null,        -- ok | 429 | 503 | corte | formato | …
  ms int not null,
  wait_s int                   -- segundos que pidió Google en el 429
);
create index if not exists ai_call_at on ai_call (at);
alter table ai_call enable row level security;
revoke all on table ai_call from anon, authenticated;

-- Lo que dijimos al cierre de cada cuarto y si pasó. Vivía dentro de la apuesta, que se borra a los 7 días. Sin usuario, sin
-- dispositivo y sin el id de la apuesta: la clave es la jugada, así dos personas con la misma cuentan una vez.
create table if not exists live_log (
  id text primary key,         -- '<partido>:<mercado>:<estadística>:<jugador>:<lado>:<línea>:<cuarto>'
  league text not null,
  game_id text not null,
  game_start timestamptz not null,
  market text not null,
  stat text,
  side text,
  line numeric,
  q int not null,
  p numeric not null,          -- lo que dijimos
  f numeric not null,          -- cuánto partido había pasado (0 a 1)
  hit boolean not null,
  check (p between 0 and 1)
);
create index if not exists live_log_start on live_log (game_start);
alter table live_log enable row level security;
revoke all on table live_log from anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('oddsy-vivo-purge', '35 9 * * *', $$
  delete from public.ai_call where at < now() - interval '30 days';
  delete from public.live_log where game_start < now() - interval '400 days';
$$);

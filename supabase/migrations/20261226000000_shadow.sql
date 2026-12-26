-- Señales en sombra (lib/shadow.mjs): lo que se sabía ANTES de cada partido, con su hora, para medirlo después. Nada de
-- esto entra a la p publicada. Solo el servidor entra, con la service role key: RLS activado sin políticas. Sin estas
-- tablas el código no hace nada ({ skipped }). El cron va aparte (abajo, comentado), como los demás.

-- Reporte de lesiones de ESPN: la última foto antes del partido y si al final jugó. De aquí sale STATUS_WEIGHT.
create table if not exists injury_log (
  id text primary key,                      -- '<liga>:<partido>:<jugador>'
  league text not null,
  game_id text not null,
  game_start timestamptz not null,
  athlete_id text not null,
  player text,
  team_id text,
  status text not null,                     -- Out | Doubtful | Questionable | Day-To-Day | …
  said text,                                -- lo que dice el texto: out | doubtful | questionable | probable | null
  detail text,
  comment text,
  return_date date,
  reported_at timestamptz,                  -- cuándo lo publicó ESPN
  seen_at timestamptz not null,             -- cuándo lo leímos (siempre antes de game_start)
  p_play numeric,                           -- la IA: probabilidad de que juegue
  limited boolean,                          -- la IA: el texto habla de límite de minutos
  ai_at timestamptz,
  result text not null default 'pendiente', -- pendiente | jugo | no_jugo | nula
  minutes numeric,
  settled_at timestamptz,
  check (seen_at <= game_start)
);
create index if not exists injury_log_pending on injury_log (result, game_start);
alter table injury_log enable row level security;

-- Lectura de la IA de cada pick destacado, una sola vez y antes del partido. Se califica cruzando id con pick_log.
create table if not exists ai_pick (
  id text primary key,                      -- el id del pick en pick_log
  league text not null,
  sport text not null,
  game_id text not null,
  game_start timestamptz not null,
  market text not null,
  name text not null,
  side int not null,
  line numeric,
  p numeric not null,                       -- la p publicada en ese momento (la IA no la ve)
  p_ai numeric,                             -- la de la IA; null = no hay información suficiente
  verdict text not null,                    -- a_favor | dudar | vetar | sin_info
  reason text,
  sources int not null default 0,           -- cuántos datos con hora recibió
  model text not null,
  prompt_v int not null,
  seen_at timestamptz not null,
  check (seen_at <= game_start)
);
create index if not exists ai_pick_start on ai_pick (game_start);
create index if not exists ai_pick_seen on ai_pick (seen_at);
alter table ai_pick enable row level security;

-- Retención: 400 días, como pick_log.
select cron.schedule('oddsy-shadow-purge', '50 9 * * *', $$
  delete from public.injury_log where game_start < now() - interval '400 days';
  delete from public.ai_pick where game_start < now() - interval '400 days';
$$);

-- Después de desplegar (minutos 11, 26, 41 y 56: lejos de los ticks de picks y de props):
--   select cron.schedule('oddsy-shadow-tick', '11,26,41,56 * * * *', $$ select net.http_post(
--     url := 'https://oddsybet.vercel.app/api/picklog/shadow',
--     headers := jsonb_build_object('x-tick-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'track_tick_secret')),
--     timeout_milliseconds := 55000) $$);

-- Registro de props (lib/proplog.mjs): la línea Oddsy de cada jugador congelada antes del partido y cerrada con el
-- boxscore. Tabla aparte de pick_log (ahí un pick es por mercado y partido, y el tick borraría y anularía los props).
-- Solo el servidor entra, con la service role key: RLS activado sin políticas. Sin esta tabla el código no hace nada.
-- El cron (POST /api/picklog/props cada 15 min, con el secreto del Vault) va aparte, como el del tick.
create table if not exists prop_log (
  id text primary key,                      -- '<liga>:<partido>:<jugador>:<estadística>'
  league text not null,
  game_id text not null,
  game_start timestamptz not null,
  athlete_id text not null,
  player text,
  team text,
  opp text,
  market text not null,
  stat text not null,
  kind text not null,                       -- normal | count | binary
  line numeric not null,
  p_over numeric not null,                  -- P(Más) del modelo en su línea
  mean numeric,
  variance numeric,
  n int,                                    -- partidos del game log
  status text not null default 'pendiente', -- pendiente | mas | menos | nula (no jugó o sin boxscore)
  final numeric,
  logged_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists prop_log_pending on prop_log (status, game_start);
create index if not exists prop_log_stat on prop_log (league, stat, game_start);
alter table prop_log enable row level security;

-- Retención: 400 días, como pick_log.
select cron.schedule('oddsy-props-purge', '45 9 * * *', $$
  delete from public.prop_log where game_start < now() - interval '400 days';
$$);

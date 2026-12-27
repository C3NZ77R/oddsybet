-- Un partido aplazado deja la predicción anulada. Si se reprograma con el mismo id, se puede elegir otra vez: vuelve a
-- pendiente, sin marcador ni fecha de cierre. Antes respondía «ya empezó» aunque faltaran días.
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
    set side = excluded.side, p = excluded.p, game_start = excluded.game_start, espn_date = excluded.espn_date, updated_at = now(),
      status = 'pendiente', score = null, settled_at = null
    where (t.status = 'pendiente' and t.game_start > now()) or t.status = 'nula' -- anulada: el partido se movió (p_start ya es futuro)
  returning * into r;
  return case when r.id is null then null else to_jsonb(r) end;
end $$;

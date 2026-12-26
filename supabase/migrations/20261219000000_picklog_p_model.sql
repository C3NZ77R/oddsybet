-- NO APLICAR: reemplazada el 2026-12-26 por pick_log.x.pm (jsonb, sin columna nueva; lib/picklog.mjs → rowOf).
-- Registro de picks: la p del modelo solo (sin la línea de la casa) de cada pick cotizado con línea (x.mkt), para el
-- ajuste de lib/learn.mjs (fitLineSport: logit p' = s·signo + b1·logit p_raw + b2·logit p_model). Null en las filas
-- viejas, en el relleno y en los picks sin línea. SIN APLICAR: el código todavía no la escribe ni la lee (LINE.on =
-- false). Después de aplicarla: rowOf (lib/picklog.mjs) guarda pModel: p.pModel ?? null, y runLearn la pide y pasa las
-- filas con x.mkt a learnModel({ lines }).
alter table pick_log add column if not exists p_model numeric;

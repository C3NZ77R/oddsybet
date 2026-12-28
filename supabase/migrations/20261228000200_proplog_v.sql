-- prop_log: con qué versión de la cuenta se hizo cada fila (PROP_V en lib/props.mjs) y qué ofrecía Betano al congelarla,
-- [línea, cuota del Más, cuota del Menos]. Con eso se mide cuánto pesar nuestro número contra el de la casa
-- (scripts/props-peso.mjs). El código funciona igual sin estas columnas: guarda la fila sin ellas.
alter table prop_log add column if not exists v int;
alter table prop_log add column if not exists casa jsonb;

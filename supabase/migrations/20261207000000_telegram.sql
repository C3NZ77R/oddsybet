-- Canal de Telegram (lib/telegram.mjs): una fila por día de Colombia con los picks que se publicaron, su cuota de
-- Betano y si ya se avisó que bajó. Solo el servidor entra, con la service role key: RLS activado sin políticas.

create table telegram_post (
  day date primary key,
  picks jsonb not null,
  sent_at timestamptz not null default now()
);

alter table telegram_post enable row level security;

-- Settings the owner changes on the Settings screen. One line per setting, and a setting that was never changed
-- has no line. The first is the name of the firm (src/lib/firm.ts): the header and the pages a client takes away
-- show it, and it is written nowhere in the code, so the day the name is final it is changed here alone.

create table public.settings (
  name text primary key check (name in ('firm_name')),
  -- Short enough to stand in the header of a phone.
  value text not null check (btrim(value) <> '' and length(value) <= 60),
  changed_at timestamptz not null default now()
);

alter table public.settings enable row level security;
create policy app_server_all on public.settings for all to app_server using (true) with check (true);

grant select, insert, update, delete on public.settings to app_server;

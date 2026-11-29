-- Refusals: why a saved copy could not be cut into passages (a PDF with almost no text in it, a law in a
-- layout no splitter knows). The library shows the reason, so a copy the splitter refused is never taken
-- for one that is still waiting its turn.

create table public.passage_refusals (
  source_version_id uuid primary key references public.source_versions (id),
  reason text not null check (reason <> ''),
  refused_at timestamptz not null default now()
);

alter table public.passage_refusals enable row level security;
create policy app_server_all on public.passage_refusals for all to app_server using (true) with check (true);

-- A refused copy is tried again on every run of the loader, and the reason changes as the splitters do,
-- so the app may rewrite it.
grant select, insert, update on public.passage_refusals to app_server;

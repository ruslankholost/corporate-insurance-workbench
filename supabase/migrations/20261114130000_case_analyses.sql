-- Analyses of a case (src/lib/analysis.ts): the issues the app saw in a case, each tied to a scenario template,
-- and what the templates of those issues require that the case does not yet say. An analysis is kept as it was
-- made: with everything the case held at that moment and with what its templates said that day. A later change
-- to the case or to the library does not touch it; the app says that the analysis is out of date and makes a
-- new one beside it.

create table public.case_analyses (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  made_at timestamptz not null default now(),
  -- The model that read the case and the version of what it was told.
  model text not null,
  prompt_version text not null,
  -- The state of the case the analysis was made from: a hash of everyone in it, its structure and its facts.
  -- While the case still gives the same hash, the analysis speaks of the case as it is.
  case_state text not null check (case_state ~ '^[0-9a-f]{64}$'),
  -- The same for the scenario library: a hash of the templates it held.
  library_state text not null check (library_state ~ '^[0-9a-f]{64}$'),
  -- The analysis as it is shown: the items of the case as they stood, the issues with what their templates
  -- said, the required facts with what each rests on, and what the check dropped from the model's answer.
  body jsonb not null
);

create index case_analyses_case on public.case_analyses (case_id, id);

alter table public.case_analyses enable row level security;
create policy app_server_all on public.case_analyses for all to app_server using (true) with check (true);

-- An analysis is added and read. The app cannot change or delete one: the analyses of a case go only when the
-- case itself is deleted.
grant select, insert on public.case_analyses to app_server;

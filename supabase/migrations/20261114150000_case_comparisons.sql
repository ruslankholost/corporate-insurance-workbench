-- The comparison of alternatives of a case (src/lib/alternatives.ts). The alternatives themselves are those of
-- the scenario templates behind the issues of the newest analysis, and are kept with that analysis. Two things
-- are the advisor's own and are kept here: which alternatives he took out of a comparison, and the
-- recommendation he wrote once nothing was missing. A case has one comparison for each topic its issues are of.
-- Neither table is a fact of the case: nothing here enters the state of a case.

create table public.case_alternatives_out (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  -- The topic of the comparison: the list of src/lib/sources.ts.
  topic text not null,
  -- The id the templates of that topic give the alternative. "No insurance" is in every comparison and cannot
  -- be taken out, whatever writes the row.
  alternative text not null constraint no_insurance_stays check (alternative <> 'no-insurance'),
  taken_out_at timestamptz not null default now(),
  unique (case_id, topic, alternative)
);

alter table public.case_alternatives_out enable row level security;
create policy app_server_all on public.case_alternatives_out for all to app_server using (true) with check (true);

-- An alternative is taken out and brought back: the row is added and removed.
grant select, insert, delete on public.case_alternatives_out to app_server;

create table public.case_recommendations (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  topic text not null,
  -- The alternative the advisor recommends, by its id, and its title as the comparison showed it that day.
  alternative text not null,
  title text not null,
  -- His reasons, in his own words. They are checked for identifying data before they are stored.
  reasons text not null check (btrim(reasons) <> '' and length(reasons) <= 2000),
  -- The state of the case when the recommendation was written: the hash an analysis carries
  -- (src/lib/analysis.ts). Once the case gives another hash, the recommendation is of an earlier state.
  case_state text not null check (case_state ~ '^[0-9a-f]{64}$'),
  made_at timestamptz not null default now(),
  -- One recommendation for a comparison: a new one takes the place of the last.
  unique (case_id, topic)
);

alter table public.case_recommendations enable row level security;
create policy app_server_all on public.case_recommendations for all to app_server using (true) with check (true);

grant select, insert, delete on public.case_recommendations to app_server;
grant update (alternative, title, reasons, case_state, made_at) on public.case_recommendations to app_server;

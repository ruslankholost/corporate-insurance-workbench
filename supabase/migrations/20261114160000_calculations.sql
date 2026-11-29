-- Calculations: the rules a calculator works from, kept as dated data, and the runs that were made.
-- The fixed lists here mirror src/lib/rules.ts.

-- Lets a constraint compare a text for equality and a range of days for overlap in one index.
create extension if not exists btree_gist with schema extensions;

-- One version of a rule: its figures, the taxation years it applies to, what it is in law, and the claim of the
-- base it rests on. The versions come from the files in rules/ (scripts/load-rules.ts) and from nowhere else.
create table public.rule_versions (
  -- The rule, e.g. federal-business-limit, and the version's own name within it.
  rule text not null check (rule ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  version text not null check (version ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- The figures a calculator takes from it, each a decimal written as text ("500000"), so none passes through a
  -- binary fraction on its way.
  figures jsonb not null check (jsonb_typeof(figures) = 'object'),
  -- The taxation years it applies to: those that begin on or after the first day and before the second.
  -- No second day: it has no end yet.
  effective_from date not null,
  effective_to date check (effective_to > effective_from),
  status text not null check (status in ('ENACTED', 'PROPOSED', 'REPEALED', 'ABANDONED')),
  -- The claim it rests on. When that claim is removed the version stays, and reads as unverified.
  claim_id bigint references public.claims (id) on delete set null,
  loaded_at timestamptz not null default now(),
  primary key (rule, version),
  -- For any day at most one enacted version of a rule: two whose years share a day are refused. A proposed, a
  -- repealed or an abandoned version is never the one in effect, so it may lie over any days. Checked when a
  -- load is complete, so the versions of a rule can change places within one.
  constraint one_enacted_version_for_a_day exclude using gist (rule with =, daterange(effective_from, effective_to) with &&)
    where (status = 'ENACTED') deferrable initially deferred
);

-- A calculation that was run, as it was shown: what was entered, what was assumed, the rule versions it used
-- with the figures they held then, and the result.
create table public.calculation_runs (
  id bigint generated always as identity primary key,
  calculator text not null check (calculator ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  created_at timestamptz not null default now()
);

alter table public.rule_versions enable row level security;
alter table public.calculation_runs enable row level security;
create policy app_server_all on public.rule_versions for all to app_server using (true) with check (true);
create policy app_server_all on public.calculation_runs for all to app_server using (true) with check (true);

-- The loader makes the table of versions equal to the files. A run is kept as it was made: the app adds and reads.
grant select, insert, update, delete on public.rule_versions to app_server;
grant select, insert on public.calculation_runs to app_server;

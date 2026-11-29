-- Claims drafted by a model (src/lib/drafting.ts): what the model wrote a claim, and which stretches of which
-- copies it has been through.

-- A claim a model drafted names the model and the version of the prompt it was given. A claim made by hand
-- names neither.
alter table public.claims
  add column drafted_by text,
  add column prompt_version text,
  add constraint drafted_names_model_and_prompt check ((drafted_by is null) = (prompt_version is null));

-- One row per stretch of a saved copy the model has been through: the passages from_ord to to_ord, read for
-- the topics named. The row is written in the same statement as the claims kept from that stretch, so a stretch
-- is either done, with its claims, or not done at all; a run that stops is taken up again where the rows end.
create table public.claim_drafts (
  id bigint generated always as identity primary key,
  source_version_id uuid not null references public.source_versions (id),
  from_ord integer not null,
  to_ord integer not null check (to_ord >= from_ord),
  topics text[] not null check (cardinality(topics) > 0),
  model text not null,
  prompt_version text not null,
  -- What the model proposed, and what became of it: kept as claims; discarded because a quote does not stand in
  -- the passage it names; discarded because the quotes would not carry the source-backed mark (a legal or tax
  -- statement quoted from industry material); discarded because the statement is there already.
  proposed integer not null,
  kept integer not null,
  unquoted integer not null,
  unbacked integer not null,
  duplicates integer not null,
  at timestamptz not null default now()
);

-- A stretch is stored once for its topics. Two runs over the same document at the same moment cut the same
-- stretches, and the second to arrive stores nothing. The same index answers what is asked before every
-- stretch: which passages of a copy have been through the model.
create unique index claim_drafts_once on public.claim_drafts (source_version_id, from_ord, topics);

alter table public.claim_drafts enable row level security;
create policy app_server_all on public.claim_drafts for all to app_server using (true) with check (true);

-- The app adds rows and reads them. It cannot change or delete one: a stretch once read stays read.
grant select, insert on public.claim_drafts to app_server;

-- Second opinions (src/lib/opinions.ts): what a model of another vendor said when it was shown a claim with the
-- passages it rests on. An opinion is a record beside the claim. It is not one of the claim's marks and is
-- kept out of their history (claim_events): nothing here sets, removes or stands in for a mark.
-- The verdicts mirror src/lib/opinions.ts.

create table public.second_opinions (
  id bigint generated always as identity primary key,
  claim_id bigint not null references public.claims (id) on delete cascade,
  verdict text not null check (verdict in ('AGREE', 'DISAGREE', 'UNSURE')),
  reasoning text not null check (btrim(reasoning) <> ''),
  model text not null,
  prompt_version text not null,
  -- The quotes (claim_evidence) the model was shown. When the claim rests on other quotes now, the opinion was
  -- given on evidence that has changed since.
  quotes bigint[] not null check (cardinality(quotes) > 0),
  at timestamptz not null default now(),
  -- The advisor looked at an opinion that doubts the claim and set it aside: the claim leaves the review queue.
  -- The opinion itself stays as it was given.
  set_aside_at timestamptz,
  set_aside_by text,
  constraint set_aside_names_who_and_when check ((set_aside_at is null) = (set_aside_by is null))
);

-- Every question starts from a claim and asks for its opinions, the newest first.
create index second_opinions_claim on public.second_opinions (claim_id, id);

alter table public.second_opinions enable row level security;
create policy app_server_all on public.second_opinions for all to app_server using (true) with check (true);

-- The app adds opinions and reads them. Of a stored opinion it can change one thing: that the advisor set it
-- aside. What the model said cannot be changed or deleted; an opinion goes only with its claim.
grant select, insert on public.second_opinions to app_server;
grant update (set_aside_at, set_aside_by) on public.second_opinions to app_server;

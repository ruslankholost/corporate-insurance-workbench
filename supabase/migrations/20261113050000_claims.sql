-- Claims: statements about law, tax, regulation or product mechanics, each tied to the exact words it rests on.
-- The fixed lists here mirror src/lib/claims.ts and src/lib/sources.ts.

create table public.claims (
  id bigint generated always as identity primary key,
  statement text not null check (btrim(statement) <> ''),
  type text not null check (type in
    ('LEGAL', 'TAX', 'REGULATORY', 'PRODUCT', 'CALCULATION', 'ASSUMPTION', 'DESIGN_RECOMMENDATION')),
  topics text[] not null check (cardinality(topics) > 0 and topics <@ array
    ['buy-sell', 'key-person', 'corporate-surplus', 'estate-liquidity', 'general-tax', 'insurance-law', 'licensing-conduct', 'privacy-marketing']),
  -- The day the statement is valid as of.
  as_of date not null,
  visibility text not null default 'PRIVATE' check (visibility in ('PRIVATE', 'PUBLIC_ELIGIBLE')),
  created_at timestamptz not null default now()
);

-- An evidence link: words quoted from one passage of one saved copy, and what they do for the claim.
-- Whether the quote really stands in the passage is not stored. It is read off the two texts every time a claim
-- is shown (src/lib/claims.ts), so nothing can hold a "source-backed" mark the texts do not bear out.
create table public.claim_evidence (
  id bigint generated always as identity primary key,
  claim_id bigint not null references public.claims (id) on delete cascade,
  source_version_id uuid not null references public.source_versions (id),
  passage_id uuid not null references public.passages (id),
  relation text not null check (relation in ('SUPPORTS', 'QUALIFIES', 'CONTRADICTS', 'HISTORICAL_CONTEXT')),
  -- The quoted words exactly as they were saved.
  quote text not null check (btrim(quote) <> ''),
  quote_sha256 text not null,
  created_at timestamptz not null default now(),
  -- The same words of the same passage are attached to a claim once.
  unique (claim_id, passage_id, quote_sha256),
  constraint quote_matches_hash check (quote_sha256 = encode(sha256(convert_to(quote, 'UTF8')), 'hex'))
);

-- The reader asks which claims rely on the passages of a page.
create index claim_evidence_passage on public.claim_evidence (passage_id);

alter table public.claims enable row level security;
alter table public.claim_evidence enable row level security;
create policy app_server_all on public.claims for all to app_server using (true) with check (true);
create policy app_server_all on public.claim_evidence for all to app_server using (true) with check (true);

-- The app may add and remove a claim and change who may see it. The wording, type, topics and date of a saved
-- claim it cannot change; the same goes for a saved quote.
grant select, insert, delete on public.claims to app_server;
grant update (visibility) on public.claims to app_server;
grant select, insert, delete on public.claim_evidence to app_server;

-- A claim that rests on material held under an MGA or carrier contract stays private. Three paths lead to
-- such a claim, and the tables close each of them, so no code path can leave one marked for public use.

-- 1. Marking the claim for public use. The sources the claim quotes are held still while it is checked, so
-- that a source being marked as contract-bound at the same moment is seen here or sees this.
create function public.claim_on_contract_material_stays_private() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.visibility <> 'PUBLIC_ELIGIBLE' then
    return new;
  end if;
  perform 1 from public.claim_evidence e
    join public.source_versions v on v.id = e.source_version_id
    join public.sources s on s.id = v.source_id
    where e.claim_id = new.id
    for share of s;
  if exists (
    select 1 from public.claim_evidence e
    join public.source_versions v on v.id = e.source_version_id
    join public.sources s on s.id = v.source_id
    where e.claim_id = new.id and s.contract_bound
  ) then
    raise exception 'claim % rests on material held under an MGA or carrier contract and stays private', new.id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger on_contract_material_stays_private before update of visibility on public.claims
  for each row execute function public.claim_on_contract_material_stays_private();

-- 2. Attaching a quote from contract-bound material to a claim already marked for public use. The claim is
-- held still first, so that a change of its visibility at the same moment waits for this quote and sees it.
create function public.contract_evidence_takes_claim_private() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.claims c where c.id = new.claim_id for update;
  update public.claims c set visibility = 'PRIVATE'
  where c.id = new.claim_id and c.visibility <> 'PRIVATE' and exists (
    select 1 from public.source_versions v join public.sources s on s.id = v.source_id
    where v.id = new.source_version_id and s.contract_bound
  );
  return new;
end $$;

create trigger contract_evidence_takes_claim_private after insert on public.claim_evidence
  for each row execute function public.contract_evidence_takes_claim_private();

-- 3. A source already quoted being marked as contract-bound.
create function public.contract_source_takes_claims_private() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.claims c set visibility = 'PRIVATE'
  where c.visibility <> 'PRIVATE' and exists (
    select 1 from public.claim_evidence e join public.source_versions v on v.id = e.source_version_id
    where e.claim_id = c.id and v.source_id = new.id
  );
  return new;
end $$;

create trigger contract_source_takes_claims_private after update of contract_bound on public.sources
  for each row when (new.contract_bound) execute function public.contract_source_takes_claims_private();

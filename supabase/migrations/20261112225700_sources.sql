-- A source is one official document. The fixed lists here mirror src/lib/sources.ts.
create table public.sources (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  url text not null check (url like 'https://%'),
  title text not null,
  publisher text not null,
  publisher_group text not null,
  authority_level text not null check (authority_level in
    ('A1_STATUTE', 'A2_CASELAW', 'B1_CRA', 'B2_REGULATOR', 'C1_INDUSTRY', 'C2_CARRIER', 'D1_MGA', 'D2_SECONDARY')),
  status text not null check (status in ('CURRENT', 'PROPOSED', 'ARCHIVED', 'REPEALED', 'SUPERSEDED', 'UNKNOWN')),
  jurisdiction text[] not null check (cardinality(jurisdiction) > 0),
  topics text[] not null check (cardinality(topics) > 0 and topics <@ array
    ['buy-sell', 'key-person', 'corporate-surplus', 'estate-liquidity', 'general-tax', 'insurance-law', 'licensing-conduct', 'privacy-marketing']),
  -- Written by whoever collected the source. A lead, not a checked fact.
  collector_note text not null default '',
  -- Held under an MGA or carrier contract.
  contract_bound boolean not null default false,
  visibility text not null default 'PRIVATE' check (visibility in ('PRIVATE', 'PUBLIC_ELIGIBLE')),
  created_at timestamptz not null default now(),
  constraint contract_bound_stays_private check (not contract_bound or visibility = 'PRIVATE')
);

-- One saved copy of a source: the exact bytes as retrieved, with their hash and the retrieval record.
create table public.source_versions (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references public.sources (id),
  sha256 text not null,
  bytes bytea not null,
  byte_size integer generated always as (octet_length(bytes)) stored,
  content_type text not null,
  final_url text not null,
  retrieved_at timestamptz not null,
  retrieved_via text not null,
  -- The document's own words about its date or standing; empty when it gives none.
  currency_note text not null,
  http_last_modified text,
  created_at timestamptz not null default now(),
  unique (source_id, sha256),
  constraint bytes_match_hash check (sha256 = encode(sha256(bytes), 'hex'))
);

alter table public.sources enable row level security;
alter table public.source_versions enable row level security;

create policy app_server_all on public.sources for all to app_server using (true) with check (true);
create policy app_server_all on public.source_versions for all to app_server using (true) with check (true);

grant select, insert, update on public.sources to app_server;
-- A saved copy is never changed or removed: the app has no update or delete right on it.
grant select, insert on public.source_versions to app_server;

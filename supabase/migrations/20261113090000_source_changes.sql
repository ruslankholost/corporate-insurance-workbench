-- A source fetched again (src/lib/versions.ts): what a newer copy does to the claims that quote an older one.

-- The phrases the real document has to contain, recorded on its card when it was collected. A fetch that does
-- not hold them is a block page or another document, and is not saved.
alter table public.sources add column must_contain text[] not null default '{}';

-- A publisher can go back to a text it served before. The file then comes a second time and is saved as a newer
-- copy, so the newest copy is always what the address served last. The same file may therefore be kept twice.
alter table public.source_versions drop constraint source_versions_source_id_sha256_key;
-- The copies of a source are asked for newest first on every page that reads it.
create index source_versions_newest on public.source_versions (source_id, retrieved_at desc);

-- A quote is read in one copy of its source. When a newer copy holds the quoted passage word for word, under
-- the same words, the link is moved to that copy and nothing else about it changes. When it does not, the link
-- stays where it is and says so: which copy left it behind, and which passage of that copy stands in its place,
-- if any does. A claim with such a link needs re-verification (src/lib/claims.ts).
alter table public.claim_evidence
  add column outdated_by uuid references public.source_versions (id),
  add column now_passage_id uuid references public.passages (id),
  add constraint only_an_outdated_link_names_its_successor check (now_passage_id is null or outdated_by is not null);

-- The quoted words, their hash and what they do for the claim stay as they were saved. The app may change only
-- which copy a link stands in, and what a newer copy did to it.
grant update (source_version_id, passage_id, outdated_by, now_passage_id) on public.claim_evidence to app_server;

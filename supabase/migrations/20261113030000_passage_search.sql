-- Search: what the search box needs to know about a passage, worked out once, when the passage is stored.
-- One row per passage. The app fills it (src/lib/search.ts) and never changes it: like the passage itself,
-- an entry belongs to an immutable copy.

create table public.passage_search (
  passage_id uuid primary key references public.passages (id),
  source_version_id uuid not null references public.source_versions (id),
  -- The passage's position in its copy, as on the passage.
  ord integer not null,
  -- Where the passage stands in its document, read off the labels above it and its own:
  -- 89(1) “capital dividend account” (d)(ii). Empty when nothing above it carries a label.
  place text not null,
  -- The source prints the passage but it is not law in force: a provision marked as not yet in force, or
  -- anything on the "Amendments not in force" page at the end of a federal law.
  not_in_force boolean not null,
  -- The words to search. A: the term the passage defines. B: what else names it (a marginal note, a heading,
  -- a table's caption). C: its own text. D: the headings and the passages it sits under.
  words tsvector not null
);

create index passage_search_words on public.passage_search using gin (words);
-- Which copies are searchable is asked on every search.
create index passage_search_copy on public.passage_search (source_version_id);

alter table public.passage_search enable row level security;
create policy app_server_all on public.passage_search for all to app_server using (true) with check (true);

grant select, insert on public.passage_search to app_server;

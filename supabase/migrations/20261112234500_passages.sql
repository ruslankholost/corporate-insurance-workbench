-- Passages: a saved copy of a source cut along the document's own structure.
-- One row is one unit the document itself marks off (a section, a paragraph, a definition, a formula,
-- a table), holding that unit's own words and not the words of the units inside it.

create table public.passages (
  id uuid primary key default gen_random_uuid(),
  source_version_id uuid not null references public.source_versions (id),
  -- Position in the document, from 0. Reading the rows of a copy in this order gives the document back.
  ord integer not null check (ord >= 0),
  -- The page of the reader this passage is shown on: a section, a schedule, or the opening words.
  unit text not null check (unit <> ''),
  -- The passage's address inside its copy, built from the labels above it, e.g. 89-1-capital-dividend-account-a-i.
  anchor text not null check (anchor <> ''),
  kind text not null check (kind in (
    'heading', 'section', 'subsection', 'paragraph', 'subparagraph', 'clause', 'subclause', 'subsubclause',
    'definition', 'continued', 'formula', 'formula-definition', 'formula-paragraph', 'table',
    'provision', 'item', 'footnote', 'note', 'history')),
  -- How many passages this one sits inside; 0 is the top level of the document.
  depth integer not null check (depth >= 0),
  label text,
  -- The short note the document attaches to the unit: a marginal note, or a schedule's "(Section 2)".
  note text,
  -- The term a definition defines, as the document writes it.
  term text,
  text text not null,
  -- The headings this passage sits under, outermost first.
  heading_trail text[] not null,
  -- For a table: its caption, title, header rows and body rows.
  table_data jsonb,
  unique (source_version_id, ord),
  unique (source_version_id, anchor),
  constraint table_has_its_rows check ((kind = 'table') = (table_data is not null))
);

create index passages_unit on public.passages (source_version_id, unit, ord);
-- The table of contents is the top level of a copy.
create index passages_top_level on public.passages (source_version_id, ord) where depth = 0;

alter table public.passages enable row level security;
create policy app_server_all on public.passages for all to app_server using (true) with check (true);

-- Passages belong to an immutable copy, so the app may add and read them and nothing else.
grant select, insert on public.passages to app_server;

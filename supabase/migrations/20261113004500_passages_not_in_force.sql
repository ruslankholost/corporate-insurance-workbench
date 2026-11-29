-- Ontario laws (e-Laws) print provisions that are enacted but not yet in force inside the consolidated text.
-- A passage cut from such a provision says so, so it is never read as the law in force.
alter table public.passages add column not_in_force boolean not null default false;

-- e-Laws names two more layout levels below the ones federal law uses.
alter table public.passages drop constraint passages_kind_check;
alter table public.passages add constraint passages_kind_check check (kind in (
  'heading', 'section', 'subsection', 'paragraph', 'subparagraph', 'subsubparagraph', 'subsubsubparagraph',
  'clause', 'subclause', 'subsubclause',
  'definition', 'continued', 'formula', 'formula-definition', 'formula-paragraph', 'table',
  'provision', 'item', 'footnote', 'note', 'history'));

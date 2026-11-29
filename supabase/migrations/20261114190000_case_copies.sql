-- Copies of a case (src/lib/copies.ts). The advisor copies a case to change a fact in the copy and see what the
-- change does. A copy is a case of its own, with rows of its own: it carries everyone in the original, its
-- structure and its facts, and nothing done to it reaches the original. It says which case it was copied from.

-- The case this one was copied from. When that case is deleted the copy stays, and its history still names it.
alter table public.cases add column copied_from bigint references public.cases (id) on delete set null;
create index cases_copied_from on public.cases (copied_from) where copied_from is not null;
-- The app writes this column when it makes a copy and cannot change it afterwards: it has no right to update it.

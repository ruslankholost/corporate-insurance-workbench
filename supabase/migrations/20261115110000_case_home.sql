-- The home screen (src/lib/home.ts) shows the advisor's own cases as cards and one line for the month. For
-- that a case says what it is about, how it ended, and whether it is an example; and a call to a model says
-- which case it was made for, so that a review has a cost.

alter table public.cases
  -- What the case is about: one of the four situations a case is started from. The list mirrors TOPICS in
  -- src/lib/cases.ts. A case started before the topics existed has none.
  add column topic text check (topic in ('PARTNERS', 'KEY_PERSON', 'SURPLUS', 'ESTATE')),
  -- How the review ended: still in work, went on to a sale, or closed without one. Mirrors OUTCOMES there.
  add column outcome text not null default 'IN_WORK' check (outcome in ('IN_WORK', 'WENT_ON', 'CLOSED')),
  -- When the outcome was last set: the month line counts a case in the month it went on or was closed.
  add column outcome_at timestamptz,
  -- An example or a reference case, not a case of the advisor's own. The home screen keeps these under a filter.
  add column example boolean not null default false;

-- Every case that exists on the day of this change was made to build and to check the app: an example.
update public.cases set example = true;

-- The app sets the outcome. The topic and the example flag are given when a case is started and stay as given:
-- it has no right to change them.
grant update (outcome, outcome_at) on public.cases to app_server;

-- The case a call to a model was made for (src/lib/gateway.ts): the analysis of a case, its law check, the
-- check of its free text, the explanation of a run made in it. The cost of a case is the sum of its calls.
-- Calls logged before this change, and calls made for no case, have none. When a case is deleted its calls
-- stay in the log without it: the money was spent.
alter table public.model_calls add column case_id bigint references public.cases (id) on delete set null;
create index model_calls_case on public.model_calls (case_id) where case_id is not null;

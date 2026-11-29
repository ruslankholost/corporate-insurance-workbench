-- Calculations inside a case (src/lib/case-calculations.ts). A calculator run in a case takes every input from
-- the case: from its structure, and from the facts that say which figure they give.

-- A fact may give the calculators one figure: a day or an amount that stands in its own words, which the app
-- reads from there and stores nowhere else. The list mirrors FIGURES in src/lib/cases.ts.
alter table public.case_facts
  add column gives text check (gives in ('TAXATION_YEAR_END', 'DEATH', 'INVESTMENT_INCOME', 'ASSOCIATED_INVESTMENT_INCOME', 'BUSINESS_LIMIT')),
  -- What is not known gives no figure.
  add constraint unknown_gives_nothing check (gives is null or state <> 'UNKNOWN');
-- One fact of a case gives a figure, so a calculator never picks between two.
create unique index case_facts_one_of_a_figure on public.case_facts (case_id, gives) where gives is not null;
grant update (gives) on public.case_facts to app_server;

-- A run made in a case is saved with the case and goes with it. `from_case` keeps what the run was worked out
-- for (a policy of the case, or the case as a whole) and each input with the fact or the part of the structure
-- it was taken from, as that stood then: { subject, taken }. A run made outside a case has neither column.
alter table public.calculation_runs
  add column case_id bigint references public.cases (id) on delete cascade,
  add column from_case jsonb check (jsonb_typeof(from_case) = 'object'),
  add constraint in_a_case_or_not check ((case_id is null) = (from_case is null));
create index calculation_runs_case on public.calculation_runs (case_id, id) where case_id is not null;

-- The help icon explains a saved run too (src/lib/explanations.ts).
alter table public.explanations drop constraint explanations_kind_check;
alter table public.explanations add constraint explanations_kind_check check (kind in ('ANSWER', 'CLAIM', 'PASSAGE', 'RUN'));

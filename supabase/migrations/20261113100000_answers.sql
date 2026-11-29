-- Questions the advisor asked and what the app answered (src/lib/answers.ts). The outcomes mirror that file.

create table public.answers (
  id bigint generated always as identity primary key,
  asked_at timestamptz not null default now(),
  question text not null check (btrim(question) <> ''),
  -- The day the answer speaks of: each source was read in its newest copy saved on or before it.
  as_of date not null,
  -- ANSWERED: the saved sources establish an answer. ABSTAINED: they do not, and the record says what was
  -- found and what is missing.
  outcome text not null check (outcome in ('ANSWERED', 'ABSTAINED')),
  -- The model that wrote the answer and the version of what it was told. Both are null when no passage was
  -- found for the question: then no model was asked.
  model text,
  prompt_version text,
  -- The answer as it is shown, after the citation check: the direct answer, the sentences with their kinds, the
  -- quotes and whether each stands in the stored text, the claims used, the assumptions, what is missing, who
  -- should confirm it, the confidence, the result of the check, and the passages that were put before the model.
  body jsonb not null,
  constraint a_model_comes_with_its_prompt check ((model is null) = (prompt_version is null))
);

alter table public.answers enable row level security;
create policy app_server_all on public.answers for all to app_server using (true) with check (true);

-- The history is added to and read. What was answered cannot be changed or removed by the app.
grant select, insert on public.answers to app_server;

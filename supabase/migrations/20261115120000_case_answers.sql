-- The answers of the interview a case is entered by (src/lib/case-interview.ts): one question on a screen, the
-- answer a button. An answer is kept as it was given, "not sure" as a value of its own, and each answer writes
-- its own slice of the case through the operations the forms of the structure use. The questions and what an
-- answer turns into are in src/lib/interview.ts.

create table public.case_answers (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  -- The question, by its id in the interview: "owners", "agreement".
  question text not null check (question ~ '^[a-z]{1,40}$'),
  -- The answer as given: the value of a button ("EQUAL", "NOT_SURE"), or the digits of an amount. Never free text.
  answer text not null check (answer ~ '^[A-Z0-9_]{1,40}$'),
  -- A question of a case has one answer; answering it again changes that answer.
  unique (case_id, question)
);

alter table public.case_answers enable row level security;
create policy app_server_all on public.case_answers for all to app_server using (true) with check (true);

-- An answer is given, changed, and dropped when an earlier answer makes its question pointless.
grant select, insert, update, delete on public.case_answers to app_server;

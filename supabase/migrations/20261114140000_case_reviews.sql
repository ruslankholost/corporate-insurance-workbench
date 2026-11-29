-- Recorded reviews of a case (src/lib/escalations.ts). An analysis lists who a case goes to: the CPA, the tax
-- lawyer, the corporate lawyer, the MGA, the carrier. When one of them has looked at the case, the advisor
-- records it here: the role, the day and a note in his own words. There is no specialist login, and no column
-- for a name: the note is checked for identifying data before it is stored (src/lib/identifying.ts).
-- A review is about a case. It is not a mark on a claim of the knowledge base: "specialist-confirmed" lives in
-- claim_events and is set only from the screen of a claim.

create table public.case_reviews (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  -- Who looked at the case: the list of src/lib/marks.ts.
  role text not null check (role in ('CPA', 'TAX_LAWYER', 'CORPORATE_LAWYER', 'MGA_SPECIALIST', 'CARRIER')),
  -- The day the specialist looked at it, which can be earlier than the day it was recorded.
  reviewed_on date not null,
  note text not null check (btrim(note) <> '' and length(note) <= 2000),
  -- The state of the case when the review was recorded: the hash an analysis carries (src/lib/analysis.ts).
  -- While the case still gives the same hash, the review is of the case as it is.
  case_state text not null check (case_state ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz not null default now()
);

create index case_reviews_case on public.case_reviews (case_id, id);

alter table public.case_reviews enable row level security;
create policy app_server_all on public.case_reviews for all to app_server using (true) with check (true);

-- A review is recorded, read and taken back. The app cannot change one: a review that was recorded wrongly is
-- taken back and recorded again, and the history of the case has both lines.
grant select, insert, delete on public.case_reviews to app_server;

-- The history of a claim's marks: one line each time a mark is set or removed, with who did it and when.
-- What stands now is read off these lines (src/lib/claims.ts, src/lib/marks.ts); nothing else stores it.
-- The fixed lists here mirror src/lib/marks.ts.

create table public.claim_events (
  id bigint generated always as identity primary key,
  claim_id bigint not null references public.claims (id) on delete cascade,
  -- The three marks, and the advisor's flag "the passage does not say this", which sends a claim to review.
  mark text not null check (mark in ('SOURCE_BACKED', 'READ_BY_ADVISOR', 'SPECIALIST_CONFIRMED', 'FLAGGED')),
  action text not null check (action in ('SET', 'REMOVED')),
  -- 'system', or the address the advisor signed in with.
  who text not null check (btrim(who) <> ''),
  at timestamptz not null default now(),
  -- A specialist's confirmation says who stood behind the claim, by role, and on what day.
  role text check (role in ('CPA', 'TAX_LAWYER', 'CORPORATE_LAWYER', 'MGA_SPECIALIST', 'CARRIER')),
  confirmed_on date,
  name text,
  note text,
  constraint confirmation_has_role_and_date check
    ((mark = 'SPECIALIST_CONFIRMED' and action = 'SET') = (role is not null and confirmed_on is not null)),
  constraint flag_has_note check (not (mark = 'FLAGGED' and action = 'SET') or btrim(coalesce(note, '')) <> '')
);

-- Every question asked of the history starts from a claim and one of its marks.
create index claim_events_claim on public.claim_events (claim_id, mark, id);

alter table public.claim_events enable row level security;
create policy app_server_all on public.claim_events for all to app_server using (true) with check (true);

-- Where the advisor stopped in the reading queue is kept with the claims: a claim left for later carries the
-- moment it was put off, and the queue hands such claims out last, the one put off longest ago first.
alter table public.claims add column put_off_at timestamptz;
grant update (put_off_at) on public.claims to app_server;

-- The app adds lines and reads them. It cannot change or delete one, so the history is kept; the lines of a
-- claim go only when the claim itself is deleted.
grant select, insert on public.claim_events to app_server;

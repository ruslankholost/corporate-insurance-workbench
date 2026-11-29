-- Cases (src/lib/cases.ts): the advisor's working notes on a business, kept de-identified. Nobody in a case has
-- a name. A person or a corporation is a role and a number, and the label on screen ("Shareholder A", "OpCo") is
-- made from the two by the app: no column here can hold a real name. Nothing here holds a file either: cases have
-- no upload. The free text of a case (its title, its facts) is checked for identifying data before it is stored
-- (src/lib/identifying.ts). The fixed lists here mirror src/lib/cases.ts.

create table public.cases (
  id bigint generated always as identity primary key,
  -- A working title, in the advisor's words.
  title text not null check (btrim(title) <> '' and length(title) <= 120),
  created_at timestamptz not null default now()
);

-- Who is in a case: people and corporations, each known by its role and its number among those of that role.
create table public.case_parties (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  role text not null check (role in
    ('SHAREHOLDER', 'KEY_PERSON', 'SPOUSE', 'CHILD', 'OTHER_PERSON', 'OPCO', 'HOLDCO', 'OTHER_CORPORATION')),
  -- The first of a role in a case is 1. A person's number shows as a letter, so it stops at 26.
  ordinal smallint not null check (ordinal between 1 and 26),
  created_at timestamptz not null default now(),
  -- One label belongs to one party of a case.
  unique (case_id, role, ordinal)
);

-- What the advisor knows, does not know or assumes about a case, in plain words.
create table public.case_facts (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  text text not null check (btrim(text) <> '' and length(text) <= 1000),
  state text not null check (state in ('KNOWN', 'UNKNOWN', 'ASSUMED')),
  -- Where a fact comes from. A fact that is not known yet comes from nowhere.
  origin text check (origin in ('CLIENT_SAID', 'DOCUMENT_SEEN', 'ADVISOR_ASSUMPTION')),
  created_at timestamptz not null default now(),
  constraint unknown_has_no_origin check ((state = 'UNKNOWN') = (origin is null)),
  -- What rests on the advisor's own assumption is assumed, whatever it is called.
  constraint own_assumption_is_not_known check (not (state = 'KNOWN' and origin = 'ADVISOR_ASSUMPTION'))
);

create index case_facts_case on public.case_facts (case_id, id);

-- The history of a case: one line for every change, in words, with its time.
create table public.case_events (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  at timestamptz not null default now(),
  what text not null check (btrim(what) <> '')
);

create index case_events_case on public.case_events (case_id, id);

alter table public.cases enable row level security;
alter table public.case_parties enable row level security;
alter table public.case_facts enable row level security;
alter table public.case_events enable row level security;
create policy app_server_all on public.cases for all to app_server using (true) with check (true);
create policy app_server_all on public.case_parties for all to app_server using (true) with check (true);
create policy app_server_all on public.case_facts for all to app_server using (true) with check (true);
create policy app_server_all on public.case_events for all to app_server using (true) with check (true);

grant select, insert, delete on public.cases to app_server;
grant update (title) on public.cases to app_server;
-- A party is added and removed. Its role and number, and so its label, cannot be changed.
grant select, insert, delete on public.case_parties to app_server;
grant select, insert, delete on public.case_facts to app_server;
grant update (text, state, origin) on public.case_facts to app_server;
-- The app adds lines to a history and reads them. It cannot change or delete one; the lines of a case go only
-- when the case itself is deleted.
grant select, insert on public.case_events to app_server;

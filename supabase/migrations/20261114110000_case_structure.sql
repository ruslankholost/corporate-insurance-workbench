-- The structure of a case (src/lib/structure.ts): who holds which shares of which corporation, the trusts and
-- their beneficiaries, the life insurance policies, the loans and the agreements. Everything refers to the
-- parties of the case, and so to labels the app gives: no table here holds a name. The free text here (the name
-- of a share class, a note, what an agreement says about funding a buy-out) is checked for identifying data
-- before it is stored, as the title and the facts of a case are. The fixed lists mirror src/lib/structure.ts.

-- A trust is in a case as people and corporations are. So is a lender from outside, such as a bank.
alter table public.case_parties drop constraint case_parties_role_check;
alter table public.case_parties add constraint case_parties_role_check check (role in
  ('SHAREHOLDER', 'KEY_PERSON', 'SPOUSE', 'CHILD', 'OTHER_PERSON', 'OPCO', 'HOLDCO', 'OTHER_CORPORATION', 'LENDER', 'TRUST'));
-- Lets the tables below refer to a party of their own case and of no other.
alter table public.case_parties add constraint case_parties_of_case unique (case_id, id);

-- What refers to a party, a share class or a policy holds it in place: none of the three can be removed while
-- something refers to it. Deleting the case removes everything at once. Every table is read by its case, and
-- has an index that opens with the case.

-- A class of shares of a corporation of the case.
create table public.case_share_classes (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  corporation_id bigint not null,
  -- The class in the advisor's words: "Common", "Class A preferred".
  name text not null check (btrim(name) <> '' and length(name) <= 60),
  created_at timestamptz not null default now(),
  constraint case_share_classes_of_case unique (case_id, id),
  constraint corporation_of_the_case foreign key (case_id, corporation_id) references public.case_parties (case_id, id)
);

create unique index case_share_classes_name on public.case_share_classes (corporation_id, lower(name));

-- Who holds how much of a class: a person, a trust or another corporation.
create table public.case_holdings (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  class_id bigint not null,
  holder_id bigint not null,
  percent numeric(5, 2) not null check (percent > 0 and percent <= 100),
  created_at timestamptz not null default now(),
  constraint class_of_the_case foreign key (case_id, class_id) references public.case_share_classes (case_id, id),
  constraint holder_of_the_case foreign key (case_id, holder_id) references public.case_parties (case_id, id),
  -- A holder has one line in a class.
  unique (class_id, holder_id)
);

create index case_holdings_case on public.case_holdings (case_id);

-- The holdings of one class cannot pass 100 percent. The class is held still while its holdings are added up,
-- so that of two holdings saved at the same moment the second waits for the first and then counts it. The
-- lock is the kind that lives beside the one a foreign key takes on the class: a stronger one would make two
-- such saves wait for each other until the database gave one of them up.
create function public.case_holdings_stay_within_the_class() returns trigger
language plpgsql set search_path = '' as $$
declare
  held numeric;
begin
  perform 1 from public.case_share_classes where id = new.class_id for no key update;
  select sum(percent) into held from public.case_holdings where class_id = new.class_id;
  if held > 100 then
    raise exception 'the holdings of one share class cannot pass 100 percent; this would make %', held
      using errcode = 'check_violation';
  end if;
  return null;
end $$;

create trigger stay_within_the_class after insert or update of percent, class_id on public.case_holdings
  for each row execute function public.case_holdings_stay_within_the_class();

-- Who a trust of the case is for.
create table public.case_trust_beneficiaries (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  trust_id bigint not null,
  beneficiary_id bigint not null check (beneficiary_id <> trust_id),
  created_at timestamptz not null default now(),
  constraint trust_of_the_case foreign key (case_id, trust_id) references public.case_parties (case_id, id),
  constraint beneficiary_of_the_case foreign key (case_id, beneficiary_id) references public.case_parties (case_id, id),
  unique (trust_id, beneficiary_id)
);

create index case_trust_beneficiaries_case on public.case_trust_beneficiaries (case_id);

-- A life insurance policy. Its owner, its payor, the life insured and its beneficiary are four separate
-- things, each a party of the case. All but the life insured may be not known yet.
create table public.case_policies (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  -- The policy's number in the case: its label is "Policy 1".
  ordinal smallint not null check (ordinal between 1 and 99),
  type text not null check (type in ('TERM', 'TERM_100', 'WHOLE_LIFE', 'UNIVERSAL_LIFE', 'OTHER')),
  -- Whole dollars.
  face_amount bigint check (face_amount > 0),
  insured_id bigint not null,
  owner_id bigint,
  payor_id bigint,
  beneficiary_id bigint,
  -- The values of a policy are never worked out here. These two are the carrier's own figures, copied from a
  -- statement of the carrier, and they are stored only with the date of that statement.
  cash_value bigint check (cash_value >= 0),
  acb bigint check (acb >= 0),
  statement_date date,
  note text check (btrim(note) <> '' and length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (case_id, ordinal),
  constraint case_policies_of_case unique (case_id, id),
  constraint insured_of_the_case foreign key (case_id, insured_id) references public.case_parties (case_id, id),
  constraint owner_of_the_case foreign key (case_id, owner_id) references public.case_parties (case_id, id),
  constraint payor_of_the_case foreign key (case_id, payor_id) references public.case_parties (case_id, id),
  constraint beneficiary_of_the_case foreign key (case_id, beneficiary_id) references public.case_parties (case_id, id),
  constraint carrier_figures_carry_their_date check ((cash_value is null and acb is null) = (statement_date is null))
);

-- A loan between two parties of the case, with the policy assigned as collateral for it, if one is.
create table public.case_loans (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  lender_id bigint not null,
  borrower_id bigint not null check (borrower_id <> lender_id),
  amount bigint check (amount > 0),
  collateral_policy_id bigint,
  note text check (btrim(note) <> '' and length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint lender_of_the_case foreign key (case_id, lender_id) references public.case_parties (case_id, id),
  constraint borrower_of_the_case foreign key (case_id, borrower_id) references public.case_parties (case_id, id),
  constraint collateral_of_the_case foreign key (case_id, collateral_policy_id) references public.case_policies (case_id, id)
);

create index case_loans_case on public.case_loans (case_id);

-- An agreement: its kind, whether there is one, and what is known of one that is in place.
create table public.case_agreements (
  id bigint generated always as identity primary key,
  case_id bigint not null references public.cases (id) on delete cascade,
  kind text not null check (kind in ('SHAREHOLDERS', 'BUY_SELL', 'EMPLOYMENT', 'TRUST_DEED', 'OTHER')),
  in_place text not null check (in_place in ('YES', 'NO', 'UNKNOWN')),
  updated_year smallint check (updated_year between 1900 and 2100),
  -- How it says a buy-out is funded, in the advisor's words.
  funding text check (btrim(funding) <> '' and length(funding) <= 300),
  note text check (btrim(note) <> '' and length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint case_agreements_of_case unique (case_id, id),
  -- Only an agreement that is in place has a date and says anything.
  constraint only_one_in_place_says_more check (in_place = 'YES' or (updated_year is null and funding is null))
);

-- The parties to an agreement. They go with the agreement. They also go with the case directly: when a case
-- is deleted, these rows are gone before the database asks whether anything still refers to its parties.
create table public.case_agreement_parties (
  case_id bigint not null references public.cases (id) on delete cascade,
  agreement_id bigint not null,
  party_id bigint not null,
  primary key (agreement_id, party_id),
  constraint agreement_of_the_case foreign key (case_id, agreement_id) references public.case_agreements (case_id, id) on delete cascade,
  constraint party_of_the_case foreign key (case_id, party_id) references public.case_parties (case_id, id)
);

create index case_agreement_parties_case on public.case_agreement_parties (case_id);

alter table public.case_share_classes enable row level security;
alter table public.case_holdings enable row level security;
alter table public.case_trust_beneficiaries enable row level security;
alter table public.case_policies enable row level security;
alter table public.case_loans enable row level security;
alter table public.case_agreements enable row level security;
alter table public.case_agreement_parties enable row level security;
create policy app_server_all on public.case_share_classes for all to app_server using (true) with check (true);
create policy app_server_all on public.case_holdings for all to app_server using (true) with check (true);
create policy app_server_all on public.case_trust_beneficiaries for all to app_server using (true) with check (true);
create policy app_server_all on public.case_policies for all to app_server using (true) with check (true);
create policy app_server_all on public.case_loans for all to app_server using (true) with check (true);
create policy app_server_all on public.case_agreements for all to app_server using (true) with check (true);
create policy app_server_all on public.case_agreement_parties for all to app_server using (true) with check (true);

-- A part of the structure is added, changed and removed. Which case it belongs to cannot be changed, and
-- neither can the number of a policy.
grant select, insert, delete on public.case_share_classes to app_server;
grant update (corporation_id, name) on public.case_share_classes to app_server;
grant select, insert, delete on public.case_holdings to app_server;
grant update (class_id, holder_id, percent) on public.case_holdings to app_server;
grant select, insert, delete on public.case_trust_beneficiaries to app_server;
grant update (trust_id, beneficiary_id) on public.case_trust_beneficiaries to app_server;
grant select, insert, delete on public.case_policies to app_server;
grant update (type, face_amount, insured_id, owner_id, payor_id, beneficiary_id, cash_value, acb, statement_date, note) on public.case_policies to app_server;
grant select, insert, delete on public.case_loans to app_server;
grant update (lender_id, borrower_id, amount, collateral_policy_id, note) on public.case_loans to app_server;
grant select, insert, delete on public.case_agreements to app_server;
grant update (kind, in_place, updated_year, funding, note) on public.case_agreements to app_server;
grant select, insert, delete on public.case_agreement_parties to app_server;

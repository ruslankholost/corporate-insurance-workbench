-- Sources asked for from the app (src/lib/ingestion.ts). A request waits in this table until a scheduled job
-- of the app takes it: one request per run. The job fetches the official address, or takes the file the
-- advisor's browser downloaded, holds the document against the rules of the collection, and saves it or says
-- why it did not.

create table public.source_requests (
  id bigint generated always as identity primary key,
  -- The card as the advisor wrote it: the fields of a card in sources/meta. The app checks every one of them
  -- before it keeps a request, and the checks of public.sources stand behind that when the source is created.
  card jsonb not null check (jsonb_typeof(card) = 'object'),
  state text not null check (state in ('AWAITING_FILE', 'WAITING', 'WORKING', 'SAVED', 'REFUSED')),
  -- The file the advisor's browser downloaded, as it arrives part by part. Kept until it is saved as the
  -- source's copy; the copy is then the only place the bytes are held.
  uploaded bytea,
  asked_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  -- What came of it, in words: what was saved, or why nothing was.
  outcome text,
  constraint a_finished_request_says_what_came_of_it check (state not in ('SAVED', 'REFUSED') or outcome is not null)
);

alter table public.source_requests enable row level security;
create policy app_server_all on public.source_requests for all to app_server using (true) with check (true);
-- A request the advisor no longer wants is removed; a saved source is not touched by that.
grant select, insert, update, delete on public.source_requests to app_server;

-- Who may start a scheduled job of the app. The scheduler holds a key; the app holds only its hash, so the key
-- can be read nowhere in the app. The row is written by hand in the project, never in a migration
-- (supabase/schedule.sql).
create table public.job_keys (
  job text primary key,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$')
);

alter table public.job_keys enable row level security;
create policy app_server_reads on public.job_keys for select to app_server using (true);
grant select on public.job_keys to app_server;

-- Backups (docs/restore.md). Every night a job outside the database project (.github/workflows/backup.yml)
-- dumps the public schema, restores the dump into a scratch database, holds the two against each other table
-- by table, puts the file away and only then writes a line here. Settings shows the newest line.

-- The job connects as this one role. It reads everything in the public schema and changes nothing but the list
-- of backups. Row-level security does not hide rows from it: a dump has to hold every row.
-- The role is created without a password. One is set by hand in the project, never in a migration.
do $$
begin
  if not exists (select from pg_roles where rolname = 'backup_taker') then
    create role backup_taker login bypassrls;
  end if;
end $$;

grant usage on schema public to backup_taker;
grant select on all tables in schema public to backup_taker;
grant select on all sequences in schema public to backup_taker;
-- The tables and sequences of later migrations are readable by it from the start.
alter default privileges in schema public grant select on tables to backup_taker;
alter default privileges in schema public grant select on sequences to backup_taker;

create table public.backups (
  id bigint generated always as identity primary key,
  -- When the dump was started: the moment the copy shows the database at.
  taken_at timestamptz not null,
  -- The name of the file where the backups are kept, its size and its hash, to check a download against.
  file text not null check (file <> ''),
  bytes bigint not null check (bytes > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$')
);

alter table public.backups enable row level security;
create policy app_server_reads on public.backups for select to app_server using (true);
-- The app shows the list and cannot write to it: a line means a backup that went through, and only the job
-- that took it can say so.
grant select on public.backups to app_server;
grant insert on public.backups to backup_taker;

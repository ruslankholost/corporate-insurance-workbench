# Backups and how to restore one

## What is backed up

Everything the app keeps lives in one Postgres database: sources, the saved files of the sources (their bytes
sit in the table `source_versions`), passages, embeddings, claims, marks, the history of every claim, answers,
the log of model calls. There is no file storage beside the database, so a copy of the database is a copy of
everything.

Two copies are taken, by two parties that do not depend on each other.

1. **Supabase's own daily backup.** It comes with the Pro plan the project is on, is kept for 7 days and lives
   inside the Supabase project. It is restored from the dashboard: Database, Backups, Scheduled backups. It
   brings back the whole database, sign-in accounts and the scheduler included, but not the passwords of the
   roles `app_server` and `backup_taker`: they are set again after such a restore. Deleting the project deletes
   these backups with it, which is why there is a second copy.
2. **A nightly dump outside Supabase.** The workflow `.github/workflows/backup.yml` runs every night at 08:23
   UTC (3:23 a.m. in Toronto in winter). It dumps the schema `public` with `pg_dump` and keeps the file as a
   file of the release `backups` in the app's private GitHub repository. The 14 newest are kept.

A dump is put away only after it was tried. Each night the workflow:

1. counts the live database: for every table, the number of rows and a fingerprint of all rows
   (`scripts/census.sh`);
2. dumps it (`pg_dump --schema=public --format=custom`) and counts it once more;
3. restores the dump into an empty Postgres 17 started for that run (`scripts/restore.sh`);
4. counts the restored database and holds the result against the live one; any table with a different number
   of rows or a different fingerprint stops the run, and so does a saved copy of a source whose bytes do not
   match its hash;
5. uploads the file, asks GitHub for the hash of what it now holds, and only when that is the hash of the
   file that was restored writes a line into the table `backups`. Settings shows the newest line.

A run that fails writes no line. GitHub sends an email about a failed run, and Settings shows the last date in
red once it is more than 36 hours old.

The workflow reads the database as the role `backup_taker`: it can read the tables of the app and add a line
to `backups`, nothing else. Its connection string is the repository secret `BACKUP_DATABASE_URL`.

A dump is not encrypted. Whoever can read the private repository can download it, and today that is the owner
alone. It holds the knowledge base, the questions asked of it and the log of model calls. It holds no client
data, because the app holds none.

What a dump does not hold, because it is not in the schema `public`:

- the sign-in account (one, the owner's) and the sign-in settings;
- the scheduler's key and its two jobs: `supabase/schedule.sql` makes them again;
- the passwords of the roles `app_server` and `backup_taker`;
- Supabase's list of applied migrations. The restored tables are what the migrations in the repository make.

## What it costs

Nothing beyond what is already paid. The daily backup is part of the Supabase Pro plan. The workflow runs a
few minutes a night on GitHub's standard runner, inside the Actions usage GitHub includes for a private
repository each month. The files of a release are not counted against storage: GitHub limits one file to
2 GiB and sets no limit on their total size.

Not turned on: Supabase's point-in-time recovery, which restores to any second of the last 7 days. It is a
paid add-on: about US$100 a month for 7 days (US$0.137 an hour), and it needs the Small database machine,
US$15 a month, where the project now runs on a smaller one. With it on, Supabase stops taking the daily
backup. The price is shown to the owner before anyone turns it on.

## The restore that was tried

Done on 13 November 2026 at 6:59 p.m. Toronto time, as run 43531032577 of the Backup workflow. The dump
(370,149,834 bytes) was restored into an empty Postgres 17 on a GitHub runner; dump, restore and count took two
minutes. The restored database held what the live one held, row for row, in all 20 tables (one of them, the
list of backups, was still empty):

| | table | live | restored |
|---|---|---|---|
| sources | `sources` | 183 | 183 |
| saved copies of sources | `source_versions` | 183 | 183 |
| saved copies whose bytes do not match their hash | | 0 | 0 |
| passages | `passages` | 122,227 | 122,227 |
| embeddings | `passage_embeddings` | 84,097 | 84,097 |
| claims | `claims` | 2,383 | 2,383 |
| quotes under the claims | `claim_evidence` | 3,873 | 3,873 |
| lines of claim history | `claim_events` | 2,383 | 2,383 |

The fingerprint of the rows was the same for every table; the log of the run lists them. The file was then
downloaded from GitHub to the owner's Mac by hand: same size, same hash as written in the table `backups`.
Since that evening the workflow holds the two hashes against each other itself, every night.

What the trial found, and what was changed for it:

- An empty database already has the schema `public`, and the restore stopped on making it again. The script
  now leaves that one entry of the dump out.
- A database that sorts text the usual Linux way refused the rows of `concept_relations`: the table keeps two
  names in alphabetical order, and the live database sorts by ICU rules (en-US), where a hyphen comes before a
  letter. The scratch database is now made with the live one's order. A new Supabase project has it already.

The check itself was tried the same evening (run 43532205418): one letter was changed in one row of the
restored copy, the run stopped on the table `sources`, and no file and no line in `backups` were kept. It can
be tried again from Actions, Backup, Run workflow, with the box "spoil" ticked.

Every later night's result is in the log of that night's run.

## How to restore

The steps need `psql`, `pg_dump` and `pg_restore` of version 17. The image `pgvector/pgvector:pg17` has them;
with Docker the commands below run as written. `gh` is GitHub's command line, signed in as the owner.

### Into a scratch database, to look inside a backup

    gh release view backups --repo ruslankholost/corporate-insurance-workbench --json assets --jq '.assets[].name'
    gh release download backups --repo ruslankholost/corporate-insurance-workbench --pattern '<a name from the list>' --dir backup
    docker run --detach --name scratch --shm-size=1g --env POSTGRES_PASSWORD=scratch \
      --env POSTGRES_INITDB_ARGS="--locale-provider=icu --icu-locale=en-US" --volume "$PWD:/repo" --workdir /repo pgvector/pgvector:pg17
    docker exec scratch scripts/restore.sh backup/<the file> 'postgresql://postgres:scratch@localhost/postgres?sslmode=disable'

`sha256sum` of the file must equal the hash in the table `backups`. The database has to sort text the way
the live one does (ICU, en-US, which is how Supabase makes its databases): one rule of the tables compares two
names, and a database with another order refuses the rows.
The script prints the count of what it restored. `docker rm --force scratch` removes the scratch database.

Running the workflow by hand (Actions, Backup, Run workflow) does all of it on GitHub and takes a fresh
backup on the way.

### Into a new Supabase project, when the project is lost

Steps 3 and 7 are what the nightly run does, against a plain Postgres. The rest was written from how the
project was set up and has not been tried against a second Supabase project: making one costs money, and the
owner is shown the price first.

1. Make a Supabase project with Postgres 17 in the region `ca-central-1`. Show the owner the monthly price
   before making it.
2. Download the newest dump (the command above) and check its hash.
3. Restore it as the project's owner, through the pooler in session mode (port 5432):

       docker run --rm --shm-size=1g --volume "$PWD:/repo" --workdir /repo pgvector/pgvector:pg17 \
         scripts/restore.sh backup/<the file> 'postgresql://postgres.<project ref>:<password>@<pooler host>:5432/postgres'

   The script makes the roles `app_server` and `backup_taker` when they are missing (and, in a plain
   Postgres, the three roles every Supabase project has: `anon`, `authenticated`, `service_role`), turns on
   the extensions `vector` and `btree_gist` and restores tables, rows, indexes, policies and grants in one
   transaction.
4. Give `app_server` and `backup_taker` passwords (the roles are made without one). Put the new
   `DATABASE_URL` into Vercel and the new `BACKUP_DATABASE_URL` into the repository's secrets and into the keys
   vault. Put the project's URL and publishable key into Vercel as well.
5. Run `supabase/schedule.sql` in the project's SQL editor: it makes the scheduler's key and jobs again.
6. Sign-in: turn sign-ups off, set the two email templates to send a code, add the owner's account.
7. Count the restored database and hold the result against the log of the run that took the dump:

       docker run --rm --volume "$PWD:/repo" --workdir /repo pgvector/pgvector:pg17 scripts/census.sh '<the same address>'

8. Deploy, sign in, and look at the home screen: the numbers must be the ones the lost project showed.

-- The schedule of the app's own jobs. It lives in the app's database: the host's free plan starts a scheduled
-- job once a day at most, and the queue of sources is worked once a minute.
-- This file is not a migration. The project's owner runs it once, by hand: it names the address of the live
-- site and makes a key, and neither belongs in the test database. Safe to run again: it replaces the key and
-- the schedule.

create extension if not exists pg_cron;
-- Its functions live in a schema of their own (net) either way; the extension itself is kept out of public.
create extension if not exists pg_net with schema extensions;

-- The key of the job that works the queue of sources (src/app/jobs/sources/route.ts). It is made here and
-- kept in the vault; the app is given only its hash (public.job_keys), so the key itself is read nowhere.
do $$
declare
  key text := encode(extensions.gen_random_bytes(32), 'hex');
  old uuid := (select id from vault.secrets where name = 'source_queue_key');
begin
  if old is null then
    perform vault.create_secret(key, 'source_queue_key', 'The key the scheduler shows to /jobs/sources');
  else
    perform vault.update_secret(old, key);
  end if;
  insert into public.job_keys (job, sha256) values ('sources', encode(extensions.digest(key, 'sha256'), 'hex'))
  on conflict (job) do update set sha256 = excluded.sha256;
end $$;

-- Once a minute, and only while a request waits or a run looks abandoned, the database calls the app. One call
-- is one run, and one run takes one request. With an empty queue nothing leaves the database.
select cron.schedule('work-source-queue', '* * * * *', $job$
  select net.http_post(
    url := 'https://YOUR-APP.vercel.app/jobs/sources',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'source_queue_key')),
    timeout_milliseconds := 295000
  )
  where exists (select 1 from public.source_requests where state = 'WAITING' or (state = 'WORKING' and started_at < now() - interval '6 minutes'))
$job$);

-- The scheduler keeps a line for every minute it ran. A week of them is enough to see what happened.
select cron.schedule('forget-old-job-runs', '17 8 * * *', $job$delete from cron.job_run_details where end_time < now() - interval '7 days'$job$);

-- The app's server and its scripts connect to the database as this one role.
-- It can do only what later migrations grant it. Row-level security stays on for every table,
-- and the only policies name this role, so the public API keys can read nothing.
-- The role is created without a password. One is set by hand in the project, never in a migration.
do $$
begin
  if not exists (select from pg_roles where rolname = 'app_server') then
    create role app_server login;
  end if;
end $$;

grant usage on schema public to app_server;

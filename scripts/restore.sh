#!/usr/bin/env bash
# Restores a backup into an empty database and prints what the database then holds (scripts/census.sh).
# The steps are explained in docs/restore.md. The nightly backup runs this file against a scratch database,
# so it is tried every night.
# usage: scripts/restore.sh <dump file> <database url>
set -euo pipefail
dump=$1 target=$2

# What the dump takes for granted: the roles its grants and policies name, the type the embeddings are kept in,
# and the index behind the rule that one version of a rule is in force on a day (an exclusion over a text and a
# range of dates, which Postgres can build only with btree_gist). A Supabase project has all of it but the
# app's own two roles. An extension the tables come to need is added here as well as in its migration: without
# it the restore stops, and the nightly backup with it.
psql "$target" --no-psqlrc --quiet --set ON_ERROR_STOP=1 <<'SQL'
create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create extension if not exists btree_gist with schema extensions;
do $$
declare
  named text;
begin
  foreach named in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select from pg_roles where rolname = named) then execute format('create role %I', named); end if;
  end loop;
  if not exists (select from pg_roles where rolname = 'app_server') then create role app_server login; end if;
  if not exists (select from pg_roles where rolname = 'backup_taker') then create role backup_taker login bypassrls; end if;
end $$;
SQL

# Everything in the dump but two things an empty database has already: the schema "public" itself, and the
# default privileges Supabase keeps for its own administrator, which nobody but that administrator may set.
# All of it or nothing: a restore that fails half-way leaves the database empty.
pg_restore --list "$dump" | grep --invert-match --extended-regexp ' SCHEMA - public |DEFAULT ACL .* supabase_admin$' > "$dump.list"
pg_restore --dbname="$target" --no-owner --single-transaction --use-list="$dump.list" "$dump"
rm "$dump.list"

"$(dirname "$0")/census.sh" "$target"

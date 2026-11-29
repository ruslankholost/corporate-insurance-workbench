#!/usr/bin/env bash
# What a database holds, written so that two databases can be held against each other: a line for every table
# of the app with the number of its rows and a fingerprint of all of them, then the number of saved copies of
# sources whose bytes no longer match their hash. Two databases that print the same hold the same rows.
# usage: scripts/census.sh <database url>
set -euo pipefail
psql "$1" --no-psqlrc --quiet --tuples-only --no-align --field-separator=' ' --set ON_ERROR_STOP=1 <<'SQL'
-- Rows are compared as text, so both databases have to write dates, numbers and bytes the same way.
set timezone = 'UTC'; set datestyle = 'ISO'; set intervalstyle = 'postgres'; set extra_float_digits = 1; set bytea_output = 'hex';
select format('select %L, count(*), coalesce(md5(string_agg(row_md5, %L order by row_md5 collate "C")), %L) from (select md5(r::text) as row_md5 from public.%I r) every_row',
              tablename, '', '-', tablename)
from pg_tables where schemaname = 'public' order by tablename \gexec
select 'saved copies whose bytes do not match their hash', count(*) from public.source_versions where encode(sha256(bytes), 'hex') <> sha256;
SQL

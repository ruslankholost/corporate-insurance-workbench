#!/usr/bin/env bash
# The nightly backup (.github/workflows/backup.yml): dumps the app's tables from the live database, restores
# the dump into a scratch database and holds the two against each other. It ends well only when the scratch
# database holds the same rows as the live one, and every saved copy of a source still matches its hash.
# The workflow sets PGSSLMODE and PGSSLROOTCERT, so the live database is reached only over a connection whose
# certificate was checked.
# usage: LIVE=<the live database, as backup_taker> scripts/backup.sh <dump file to write> <scratch database url>
set -euo pipefail
here=$(dirname "$0")
dump=$1 scratch=$2

"$here/census.sh" "$LIVE" > "$dump.before"
# ponytail: one file. GitHub takes a release file of up to 2 GiB, and the dump is 0.37 GB with 84 thousand
# embeddings in it. Near the limit, split the file or leave the embeddings out (they can be made again).
pg_dump "$LIVE" --schema=public --format=custom --file="$dump"
"$here/census.sh" "$LIVE" > "$dump.after"
# The index for search by meaning is built again on restore, and it is built fast only in memory.
PGOPTIONS="-c maintenance_work_mem=1GB" "$here/restore.sh" "$dump" "$scratch" > "$dump.restored"

# The self-test of the check below, started by hand (the workflow's "spoil" box): one letter is changed in one
# row of the restored copy, and the run has to stop here with nothing kept.
if [ "${SPOIL:-false}" = true ]; then
  psql "$scratch" --no-psqlrc --quiet --set ON_ERROR_STOP=1 \
    --command "update public.sources set title = title || '!' where id = (select min(id) from public.sources)"
  "$here/census.sh" "$scratch" > "$dump.restored"
fi

# The dump shows the live database at one moment between the two counts. Had something been written meanwhile,
# the restored rows would equal one count at best; on a quiet night all three are the same.
if ! cmp --silent "$dump.before" "$dump.restored" && ! cmp --silent "$dump.after" "$dump.restored"; then
  echo "The restored database does not hold what the live one holds. Live on the left, restored on the right:"
  diff --side-by-side --suppress-common-lines "$dump.after" "$dump.restored" || true
  exit 1
fi
if ! grep --quiet --line-regexp 'saved copies whose bytes do not match their hash 0' "$dump.restored"; then
  echo "A saved copy of a source does not match its hash in the restored database."
  exit 1
fi
echo "Restored and the same as the live database, table by table (table, rows, fingerprint of the rows):"
cat "$dump.restored"
rm "$dump.before" "$dump.after" "$dump.restored"

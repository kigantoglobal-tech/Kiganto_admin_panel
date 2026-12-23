#!/usr/bin/env bash
# On-demand performance checks against the local Supabase stack (P1-T04p). Run before releases.
# Not part of `supabase test db`: wall-clock bounds depend on the machine.
#
#   bash scripts/perf.sh                  every supabase/perf/*.sql
#   bash scripts/perf.sh <file.sql> ...   only these
#
# Each file runs through psql inside the database container, as postgres, in one transaction that
# it rolls back itself: fixtures are inserted, timed and thrown away. The stack must be running
# (`supabase start`); this script never starts, stops or resets it. A file ends with an error when a
# timing is over its bound, and the script then exits 1.
# The container defaults to supabase_db_<project_id> from supabase/config.jsonc; set PERF_DB_CONTAINER
# to use another.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
project_id="$(sed -n 's/.*"project_id": *"\([^"]*\)".*/\1/p' "$root/supabase/config.jsonc" | head -n 1)"
container="${PERF_DB_CONTAINER:-supabase_db_${project_id}}"

if [ "$#" -gt 0 ]; then files=("$@"); else files=("$root"/supabase/perf/*.sql); fi

status=0
for f in "${files[@]}"; do
  echo "== $(basename "$f") on $container"
  start=$(date +%s)
  if docker exec -i "$container" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 < "$f"; then
    echo "== $(basename "$f"): ok in $(( $(date +%s) - start )) s"
  else
    echo "== $(basename "$f"): FAILED after $(( $(date +%s) - start )) s"
    status=1
  fi
done
exit "$status"

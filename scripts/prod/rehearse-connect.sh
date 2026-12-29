#!/usr/bin/env bash
# connect-database.ps1, tried from start to end on an empty Supabase of its own on this PC (Git Bash on Windows).
#
#   bash scripts/prod/rehearse-connect.sh          everything, then the stack is stopped and removed
#   bash scripts/prod/rehearse-connect.sh keep     the stack stays, for a look with panel-on-this-pc.ps1 -Rehearsal;
#                                                  "stop" as the word removes it
#
# Commit first: like the real run, it installs the last commit. The stack is kiganto-rehearse on ports 48320 to 48329,
# so nothing else on this PC is touched. No .env file is read and nothing outside this PC is asked. What cannot be tried
# here is said at the end.
set -euo pipefail
export PATH="$HOME/.kiganto/bin:$HOME/.kiganto/node:$PATH"
root="$(cd "$(dirname "$0")/../.." && pwd)"
work="${TMPDIR:-/tmp}/kiganto-rehearse"
db=supabase_db_kiganto-rehearse
ref=rehearsalrehearsalaa
page=http://127.0.0.1:3000
fails=0

q() { docker exec -i $db psql -U postgres -X -q -At -v ON_ERROR_STOP=1 "$@"; }
same() { # $1: what, $2: got, $3: want
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got '$2', want '$3'"; fails=$((fails + 1)); fi
}
clean() {
  if [ -d "$work" ]; then (cd "$work" && supabase stop --no-backup < /dev/null > /dev/null 2>&1) || true; fi
  rm -rf "$work"
}
sha() { printf %s "$1" | sha256sum | cut -d' ' -f1; }
connect() { # $1: what is typed at the question; the text goes to $work/out
  printf '%s\n' "$1" | powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$root/scripts/prod/connect-database.ps1")" \
    -Rehearsal -RehearsalDir "$(cygpath -w "$work")" 2>&1 | cat > "$work/out" && code=0 || code=$?
}
says() { if grep -q -- "$2" "$work/out"; then echo "ok   $1"; else echo "FAIL $1: not said: $2"; tail -15 "$work/out"; fails=$((fails + 1)); fi; }
history() { q -c "select version from supabase_migrations.schema_migrations order by version" | tr -d '\r' | md5sum; }
installed() { q -c "select count(*) from pg_tables where schemaname = 'public'"; }
# As a new project looks after part 2 of docs/12: the mark is written, sign-up by email is still open, no hook.
fresh() {
  node "$root/scripts/rehearse.mjs" mark production | q > /dev/null
  # Only the local stack keeps its made-up key there; a real project that does is refused by the last check.
  docker exec -i $db psql -U supabase_admin -d postgres -X -q -c 'alter database postgres reset "app.settings.jwt_secret"'
  node - "$root" "$work/settings.json" "$(sha $page)" "$(sha "$cron")" << 'JS'
const { readFileSync, writeFileSync } = require("node:fs");
const [root, file, app, cron] = process.argv.slice(2);
const fixture = (n) => JSON.parse(readFileSync(`${root}/scripts/fixtures/staging-settings/${n}.json`, "utf8")).body;
writeFileSync(file, JSON.stringify({
  "": { name: "rehearsal", region: "this PC", status: "ACTIVE_HEALTHY" },
  "/config/auth": { ...fixture("auth"), site_url: "http://localhost:3000", uri_allow_list: "", external_email_enabled: true,
    hook_before_user_created_enabled: false, hook_send_email_enabled: false, password_min_length: 6 },
  "/config/realtime": { private_only: false },
  "/postgrest": fixture("postgrest"),
  "/secrets": [{ name: "APP_URL", value: app }, { name: "CRON_SECRET", value: cron }],
  "/database/backups": { pitr_enabled: false, backups: [] },
}, null, 1));
JS
}
vault() {
  q -c "select vault.create_secret('https://$ref.supabase.co/functions/v1', 'kiganto_functions_url'), vault.create_secret('$cron', 'kiganto_cron_secret')" > /dev/null
}
setting() { node -p "JSON.parse(require('fs').readFileSync(process.argv[1]))['/config/auth'][process.argv[2]]" "$work/settings.json" "$1"; }

[ "${1:-}" != stop ] || { clean; echo "removed"; exit 0; }
[ -z "$(git -C "$root" status --porcelain -- supabase scripts)" ] || echo "NOTE: uncommitted changes are not part of this rehearsal"
clean
mkdir -p "$work/supabase"
trap '[ "${keep:-}" = yes ] || clean' EXIT
[ "${1:-}" != keep ] || keep=yes
cron="$(node -p "require('crypto').randomBytes(32).toString('hex')")"
sed -e 's/"project_id": "kiganto-os"/"project_id": "kiganto-rehearse"/' -e 's/: 543\(2[0-9]\)/: 483\1/' -e 's/: 8083/: 48083/' \
  "$root/supabase/config.jsonc" > "$work/supabase/config.jsonc"
echo "== an empty Supabase"
(cd "$work" && supabase start -x studio,imgproxy,logflare,vector,edge-runtime,mailpit,postgres-meta,supavisor,realtime,storage-api) \
  < /dev/null > "$work/log" 2>&1 || { grep -iE 'error|fail' "$work/log" | head -5; exit 1; }
rm "$work/log" # it shows the local keys
same "nothing is in it" "$(installed)" 0

echo "== it refuses"
fresh
q -c "update kiganto_environment.mark set name = 'staging'"
connect yes; same "a database that is not production" "$code $(installed)" "1 0"; says "  and says why" 'marked "staging"'
q -c "update kiganto_environment.mark set name = 'production'"
connect yes; same "missing values" "$code $(installed)" "1 0"; says "  and names them" 'kiganto_cron_secret'
vault
q -c "create table public.somebody_elses (id int)"
connect yes; same "a database with something in it" "$code $(q -c "select count(*) from pg_namespace where nspname = 'private'")" "1 0"
says "  and says why" 'not empty'
q -c "drop table public.somebody_elses"
connect no; same "any answer but yes" "$code $(installed)" "1 0"; says "  after the list" '_people'

echo "== it installs, from empty"
from=$SECONDS; connect yes; grep -vE '•|Applying migration|NOTICE' "$work/out" | tail -70
same "it ends well ($((SECONDS - from)) seconds)" "$code" 0; says "it says so" 'READY. The real database'
[ "$code" = 0 ] || exit 1
files="$(git -C "$root" ls-tree --name-only HEAD supabase/migrations/ | grep -oE '[0-9]{14}' | sort)"
same "the history is the list of files, as GitHub writes it" "$(history)" "$(echo "$files" | md5sum)"
same "background jobs: some there, none on" "$(q -c "select count(*) > 0, count(*) filter (where active) from cron.job")" "t|0"
same "the reference lists are loaded, nobody made up is there" "$(q -c "select (select count(*) > 0 from public.business_units), (select count(*) from public.people)")" "t|0"
same "the sign-in hook is on" "$(setting hook_before_user_created_enabled)" true
same "sign-in by email is off" "$(setting external_email_enabled)" false
same "the panel's address" "$(setting site_url)" "$page"
mkdir "$work/later"; git -C "$root" -c core.autocrlf=false archive HEAD supabase | tar -xf - -C "$work/later"
(cd "$work/later" && supabase db push --dry-run --remote=postgresql://postgres:postgres@127.0.0.1:48322/postgres --skip-vault) < /dev/null 2>&1 | cat > "$work/out" || true # through cat: the two streams overwrite each other in a file
says "deploy-prod.yml would have nothing left to install" 'up to date'

echo "== the first four people (docs/12 part 9)"
node - "$root/docs/12-production-setup.md" << 'JS' > "$work/people.sql"
const sql = [...require("node:fs").readFileSync(process.argv[2], "utf8").matchAll(/```sql\r?\n([\s\S]*?)```/g)]
  .map((m) => m[1]).filter((s) => s.includes("insert into public.people"));
if (sql.length !== 1) throw new Error("docs/12 part 9 must hold exactly one block that enters people");
let n = 0;
console.log(sql[0].replace(/<(founder|business head|hr|it)>/g, (_, w) => `made-up-${w.replace(" ", "-")}`)
  .replace(/<full name>/g, () => `Made Up ${++n}`).replace(/<short name>/g, () => `Made ${n}`));
JS
q < "$work/people.sql"
same "four people, only the Founder without a manager" "$(q -c "select count(*), count(*) filter (where manager_id is null) from public.people")" "4|1"
hook() { docker exec -i $db psql -U supabase_admin -d postgres -X -q -At -v ON_ERROR_STOP=1 -c "set role supabase_auth_admin; select case when auth_hooks.before_user_created('{\"user\": {\"email\": \"$1\", \"app_metadata\": {\"provider\": \"$2\"}, \"user_metadata\": {\"email_verified\": true}}}') = '{}' then 'in' else 'refused' end"; }
same "Google, the Founder" "$(hook made-up-founder@kigantoglobal.com google)" in
same "Google, a company account that is not in the panel" "$(hook nobody@kigantoglobal.com google)" refused
same "Google, a private account" "$(hook made-up-founder@gmail.com google)" refused
same "email and password, the Founder" "$(hook made-up-founder@kigantoglobal.com email)" refused
key="$(cd "$work" && supabase status -o env < /dev/null 2> /dev/null | sed -n 's/^PUBLISHABLE_KEY="\(.*\)"/\1/p')"
for who in nobody made-up-founder; do
  curl -s -o "$work/out" "http://127.0.0.1:48321/auth/v1/signup" -H "apikey: $key" -H 'content-type: application/json' \
    -d "{\"email\":\"$who@kigantoglobal.com\",\"password\":\"$(sha $cron | cut -c1-20)Aa1\"}"
  says "the running sign-in server refuses a sign-up by email ($who)" 'not allowed to sign in to Kiganto OS'
done
same "no account was made" "$(q -c "select count(*) from auth.users")" 0
# What Supabase Auth writes after Google said yes, for the Founder and (as if the hook had been off) for a stranger.
q << 'SQL' > /dev/null
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', e, now(), '{"provider":"google","providers":["google"]}', '{}', now(), now()
from unnest(array['made-up-founder@kigantoglobal.com', 'nobody@kigantoglobal.com']) e;
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select 'made-up-' || u.id, u.id, jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'made-up-' || u.id, 'email', u.email, 'email_verified', true), 'google', now(), now(), now() from auth.users u;
SQL
same "the Founder's account belongs to the Founder" "$(q -c "select string_agg(role::text, ',') from public.people where auth_user_id is not null")" founder
sees() { q -c "begin; select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true) from auth.users where email = '$1'; set local role authenticated; select count(*) from public.people; rollback" | tail -1; }
same "the Founder sees the four" "$(sees made-up-founder@kigantoglobal.com)" 4
same "a stranger with an account sees nobody" "$(sees nobody@kigantoglobal.com)" 0

echo "== a second time, with people in it"
before="$(q -c "select md5(string_agg(p::text, '' order by p.id)) from public.people p")"
connect yes; same "it ends well" "$code" 0; says "it says so" 'READY. The real database'
same "the people are untouched" "$(q -c "select md5(string_agg(p::text, '' order by p.id)) from public.people p")" "$before"
cp "$work/settings.json" "$work/kept.json"
node -e 'const f=require("fs"),p=process.argv[1],s=JSON.parse(f.readFileSync(p));s["/config/auth"].site_url="https://panel.example.test";f.writeFileSync(p,JSON.stringify(s))' "$work/settings.json"
connect yes; same "a panel that is live is left alone" "$code" 1; says "  and says why" 'only GitHub installs'
mv "$work/kept.json" "$work/settings.json"
q -c "insert into supabase_migrations.schema_migrations (version, name) values ('20991231000000', 'from_a_newer_folder')"
connect yes; same "an older folder than the database" "$code" 1; says "  and says why" 'newer version than this folder'
q -c "delete from supabase_migrations.schema_migrations where version = '20991231000000'"

if [ "${keep:-}" != yes ]; then
  echo "== stopped half way, then again"
  (cd "$work" && supabase db reset --no-seed) < /dev/null > "$work/log" 2>&1 || { tail -5 "$work/log"; exit 1; }
  fresh; vault
  half="$(($(echo "$files" | wc -l) / 2))"
  ls "$work"/later/supabase/migrations/*.sql | tail -n "+$((half + 1))" | xargs rm
  (cd "$work/later" && supabase db push --remote=postgresql://postgres:postgres@127.0.0.1:48322/postgres --skip-vault --yes) < /dev/null > "$work/log" 2>&1 || { tail -5 "$work/log"; exit 1; }
  same "half is in" "$(q -c "select count(*) from supabase_migrations.schema_migrations")" "$half"
  connect yes; same "it goes on and ends well" "$code" 0; says "it says so" 'READY. The real database'
  same "the history is whole" "$(history)" "$(echo "$files" | md5sum)"
  same "no background job is on" "$(q -c "select count(*) from cron.job where active")" 0
fi

echo
echo "Not tried here, because it needs the real project: the sign-in to Supabase, link and its password, the pooler,"
echo "the edge functions, that Supabase takes the settings, and Google itself."
[ "$fails" -eq 0 ] && echo "REHEARSAL: PASS" || { echo "REHEARSAL: FAIL ($fails)"; exit 1; }

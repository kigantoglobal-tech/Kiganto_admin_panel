# P0-T03 build report, round 1

Builder: db-engineer role (run by the orchestrating Claude Code session). Date: 2026-12-22.

## Changed files

- `supabase/config.jsonc` (new, from `supabase init`, then edited)
- `supabase/README.md` (new, from `supabase init`, unchanged)
- `supabase/.gitignore` (new, from `supabase init`, unchanged: `.branches`, `.temp`, dotenvx files)
- `supabase/.env.example` (new: the two Google variable names, no values)

## What was done (short)

`supabase init` with Supabase CLI 3.7.0 created `config.jsonc` (CLI 3 writes JSONC, not TOML; see the LOG.md DECISION and the updated task row). Edits to the generated file:

- `project_id`: `kiganto-os` (was the folder name).
- `auth.additional_redirect_urls`: `http://127.0.0.1:3000/auth/callback`, `http://localhost:3000/auth/callback` (the app's callback route, FILE_STRUCTURE). `site_url` stays `http://127.0.0.1:3000`.
- `auth.hook.before_user_created`: placeholder, `enabled: false`, `uri: pg-functions://postgres/public/hook_before_user_created`. P1-T06 adds the function and turns it on.
- `auth.external.google`: `client_id: env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)`, `secret: env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)`, `enabled: false` until docs/10 step 8 creates the local client (moved to before P1-T06, LOG.md DECISION). `TODO(Q-02)`.
- `analytics.enabled: false` (local only): the vector log collector restart-looped on Windows (`docker_logs: Listing currently running containers failed`). The fix would be exposing the Docker daemon on TCP without TLS, which was not done (LOG.md DECISION).
- `db.major_version` stays 17, matching staging (Postgres 17.12, `supabase projects list`).

pg_cron and pg_net: config has no setting for extensions. Both are available in the local image and are created by P1-T12's `*_14_cron.sql` (LOG.md DECISION, task rows updated).

## Commands run and real output

```
$ supabase init
Finished supabase init.

$ supabase start            (first run; images pulled; log kept outside the repo)
Seeding globals from roles.sql...
no files matched pattern: supabase/seed.sql      <- expected; P1-T01 adds seed.sql
exit: 0
$ docker ps (first run): 11 services healthy, supabase_vector_kiganto-os "Restarting (0)"
$ docker logs supabase_vector_kiganto-os
ERROR ... vector::sources::docker_logs: Listing currently running containers failed. error=HyperLegacyError ...

-- analytics turned off locally --
$ supabase stop
{"project_id_filter":"kiganto-os","backup":true,"message":"Stopped supabase local development setup."}
$ supabase start
Starting database from backup...
start exit: 0

$ docker ps --filter name=supabase_
supabase_auth_kiganto-os  Up 25 seconds (healthy)
supabase_db_kiganto-os  Up 43 seconds (healthy)
supabase_edge_runtime_kiganto-os  Up 15 seconds
supabase_inbucket_kiganto-os  Up 24 seconds (healthy)
supabase_kong_kiganto-os  Up 26 seconds (healthy)
supabase_pg_meta_kiganto-os  Up 13 seconds (healthy)
supabase_realtime_kiganto-os  Up 22 seconds (healthy)
supabase_rest_kiganto-os  Up 20 seconds
supabase_storage_kiganto-os  Up 18 seconds (healthy)
supabase_studio_kiganto-os  Up 11 seconds (healthy)

$ supabase status -o json   (URLs only; keys not printed, G-06)
API_URL: http://127.0.0.1:54321
FUNCTIONS_URL: http://127.0.0.1:54321/functions/v1
GRAPHQL_URL: http://127.0.0.1:54321/graphql/v1
MAILPIT_URL: http://127.0.0.1:54324
MCP_URL: http://127.0.0.1:54321/mcp
REST_URL: http://127.0.0.1:54321/rest/v1
STORAGE_S3_URL: http://127.0.0.1:54321/storage/v1/s3
STUDIO_URL: http://127.0.0.1:54323
DB_URL: postgresql://postgres:***@127.0.0.1:54322/postgres
(exit 0)

GET /auth/v1/settings  -> google enabled = False | email enabled = True | disable_signup = False
GET /auth/v1/health    -> 200

$ docker exec supabase_db_kiganto-os psql -U postgres -At -c "select ... from pg_available_extensions ..."
citext 1.6 installed:no
pg_cron 1.6.4 installed:no
pg_net 0.20.4 installed:no
pgsodium 3.1.8 installed:no
pgtap 1.3.3 installed:no
supabase_vault 0.3.2 installed:0.3.2
```

Lint, typecheck, unit and e2e: no web change in this task. `supabase test db`: skipped in P0 (BUILD_PLAN rule 7). Spec check: `python spec/spec.py` then `git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema` -> no diff.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| `supabase init` | `supabase/config.jsonc`, `README.md`, `.gitignore` created |
| Google provider reads the two `env()` names | `auth.external.google` in `config.jsonc`; off until step 8 (task row) |
| Auth hook placeholder | `auth.hook.before_user_created`, disabled, points at `public.hook_before_user_created` |
| pg_cron and pg_net | available (1.6.4, 0.20.4); created by P1-T12 (task row updated) |
| `supabase/.env.example` with the two names, no values | file content: two names, empty values, comments |
| `supabase start` works; `supabase status` shows all services | start exit 0; 10 of 10 enabled services up (analytics and vector off by config); status exit 0 |

## TODO(Q-xx) defaults used

- `TODO(Q-02)`: Google provider off until the Workspace admin creates the clients (docs/10 step 8, before P1-T06).

## Anything outside the write paths that is needed

- None for this task. For P1-T06: email sign-in is on in the local defaults (`external.email = true`); P1-T06 decides whether it stays on for the staging-only e2e test sign-in or goes off (docs/07 §1 says Google only).

---

# P0-T03 build report, round 2

QA round 1: PASS. Security round 1: FAIL on H-1 (local ports reachable from the network: a machine setting, not these files; the Founder chose to leave it for now, LOG.md RISK ACCEPTED). Round 2 fixes the Low findings in this task's files:

- `supabase/config.jsonc`: `storage.file_size_limit` 50MiB → 25MiB (docs/07 §7); `storage.s3_protocol.enabled` true → false (the panel uses signed URLs only).
- Root `.gitignore` (architect): `supabase/snippets/`, `supabase/signing_keys.json`, `*.pem`, `*.key`.
- M-3 (email sign-up on, no confirmation, hook off) and L-1 (hook in `public` must be revoked from API roles) are now P1-T06 acceptance criteria; L-4 (`auto_expose_new_tables` default) stays: every table has RLS on (G-02), and the app reads tables through the Data API.
- The local stack is restarted with the new config after P1-T01 finishes using it; CI starts it from a clean runner on every push.

# P0-T03 QA report, round 1

Tester: qa-tester (independent). Date: 2026-12-22. Branch `p0-setup`, commit `aa0eb12` diffed against `95e9f2d`.
Environment: Windows 10, Git Bash, Supabase CLI 3.7.0, Docker 29.10.2, local project id `kiganto-os`.

Rules followed: no `.env` file read except `supabase/.env.example`; `supabase/.env` not created; key and secret values from `supabase status` were never printed (JSON fields with KEY, SECRET, JWT or ACCESS in the name are redacted, and the DB password is masked).

## Verdict summary

| # | Criterion | Result |
|---|---|---|
| 1 | Builder wrote only the four write paths (plus its report; BUILD_PLAN and LOG are the architect's) | PASS |
| 2 | `config.jsonc`: Google reads the two `env()` names and is off; hook placeholder off; redirect URLs; project_id; analytics off; file parses | PASS |
| 3 | `supabase stop` / `supabase start` exit 0; `supabase status` exit 0 with all enabled services; nothing restarting | PASS |
| 4 | Auth health 200; settings show google false | PASS |
| 5 | pg_cron and pg_net available (and creatable) | PASS |
| 6 | `supabase/.env.example`: two names, no values, tracked; `supabase/.env` ignored | PASS |
| 7 | Spec check clean | PASS |
| - | Task row and LOG DECISIONs coherent | PASS (notes below) |

No defects found.

## 1. Files changed

```
$ git log --oneline -3
aa0eb12 Configure local Supabase (P0-T03)
95e9f2d Scaffold the web app (P0-T04)
18ae081 Plan: config.jsonc for Supabase CLI 3, P0 tasks under way

$ git diff --name-status 95e9f2d aa0eb12
M	BUILD_PLAN.md
M	LOG.md
A	orchestration/reports/P0-T03-build.md
A	supabase/.env.example
A	supabase/.gitignore
A	supabase/README.md
A	supabase/config.jsonc

$ git diff --stat 95e9f2d aa0eb12
 BUILD_PLAN.md                         |   4 +-
 LOG.md                                |   2 +
 orchestration/reports/P0-T03-build.md | 101 +++++++
 supabase/.env.example                 |   5 +
 supabase/.gitignore                   |   8 +
 supabase/README.md                    |   7 +
 supabase/config.jsonc                 | 509 ++++++++++++++++++++++++++++++++++
 7 files changed, 634 insertions(+), 2 deletions(-)

$ git diff --name-only 95e9f2d aa0eb12 -- web | wc -l
0
```

Builder files = the four write paths plus the build report. BUILD_PLAN.md (P0-T03 and P1-T12 rows) and LOG.md (two DECISION lines) are the architect's edits.

Secret scan of the added lines:

```
$ git diff 95e9f2d aa0eb12 | grep -E '^\+' | grep -cE 'sb_(publishable|secret)_|eyJ[A-Za-z0-9_-]{10,}|\b[0-9a-f]{32,}\b|super-secret-jwt|GOCSPX-|apps\.googleusercontent\.com|postgres:postgres@'
0
$ grep -n 'postgresql://' orchestration/reports/P0-T03-build.md
67:DB_URL: postgresql://postgres:***@127.0.0.1:54322/postgres
```

### Generated files match a fresh `supabase init`

I ran `supabase init` in scratch folders outside the repo (one without git, one inside a new git repo, because the CLI writes `.gitignore` only inside a git repo) and compared the output:

```
$ cmp <fresh>/supabase/README.md supabase/README.md && echo README identical
README identical
$ cmp <fresh-in-git>/supabase/.gitignore supabase/.gitignore && echo ...
.gitignore identical to fresh supabase init in a git repo

$ diff <fresh>/supabase/config.jsonc supabase/config.jsonc
7c7
<   "project_id": "admin_panel",
---
>   "project_id": "kiganto-os",
193c193
<     "additional_redirect_urls": ["https://127.0.0.1:3000"],
---
>     "additional_redirect_urls": ["http://127.0.0.1:3000/auth/callback", "http://localhost:3000/auth/callback"],
338,349c338,345
<     // This hook runs before a new user is created and allows developers to reject the request based on the incoming user object.
<     // "hook": {
<     //   "before_user_created": {
<     //     "enabled": true,
<     //     "uri": "pg-functions://postgres/auth/before-user-created-hook"
<     //   },
<     //   // This hook runs before a token is issued and allows you to add additional claims based on the authentication method used.
<     //   "custom_access_token": {
<     //     "enabled": true,
<     //     "uri": "pg-functions://<database>/<schema>/<hook_name>"
<     //   }
<     // },
---
>     // Kiganto OS: the Before User Created hook refuses other domains and people not in the allowlist (docs/07 §1).
>     // Placeholder until P1-T06 adds the function in *_13_auth_hook.sql; then set "enabled": true.
>     "hook": {
>       "before_user_created": {
>         "enabled": false,
>         "uri": "pg-functions://postgres/public/hook_before_user_created"
>       }
>     },
381a378,389
>       // Kiganto OS: Google sign-in only (docs/07 §1). The client ID and secret come from supabase/.env,
>       // copied from supabase/.env.example and filled in by a person; agents never read it (CLAUDE.md G-06).
>       // Off until docs/10 step 8 creates the local client; P1-T06 turns it on. TODO(Q-02)
>       "google": {
>         "enabled": false,
>         "client_id": "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)",
>         "secret": "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)",
>         "redirect_uri": "",
>         "url": "",
>         "skip_nonce_check": false,
>         "email_optional": false
>       },
467a476,478
>   // Kiganto OS: off locally. On Windows the log collector (vector) cannot list Docker containers
>   // unless the Docker daemon is exposed on TCP without TLS, which we do not do. Only the local
>   // Studio logs explorer needs it; staging and production logging are unaffected.
469c480
<     "enabled": true,
---
>     "enabled": false,
```

The only changes from the CLI default are the ones the build report lists. `db.major_version` stays 17. The local server is `PostgreSQL 17.12` (see section 5).

## 2. `supabase/config.jsonc` content

| Item | Where | Value |
|---|---|---|
| project_id | line 7 | `"kiganto-os"` |
| Redirect URLs | lines 189, 193 | `site_url` `http://127.0.0.1:3000`; `additional_redirect_urls` `http://127.0.0.1:3000/auth/callback`, `http://localhost:3000/auth/callback`. These match `web/src/app/auth/callback/route.ts` in FILE_STRUCTURE |
| Auth hook placeholder | lines 340-345 | `hook.before_user_created`: `enabled: false`, `uri: pg-functions://postgres/public/hook_before_user_created`. Matches FILE_STRUCTURE `*_13_auth_hook.sql` and P1-T06 |
| Google provider | lines 381-389 | `enabled: false`, `client_id: "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"`, `secret: "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)"`, with `TODO(Q-02)` |
| Analytics | lines 479-484 | `analytics.enabled: false`, with a comment giving the reason (LOG.md DECISION) |

**Parses and is applied.** The running auth container's environment shows that the CLI parsed the file and passed these settings through:

```
$ docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' supabase_auth_kiganto-os | <filter; secret-like values masked>
GOTRUE_EXTERNAL_GOOGLE_SKIP_NONCE_CHECK=false
GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback
GOTRUE_DISABLE_SIGNUP=false
GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
GOTRUE_EXTERNAL_GOOGLE_SECRET = <set, 41 chars, not printed>
GOTRUE_SITE_URL=http://127.0.0.1:3000
GOTRUE_EXTERNAL_GOOGLE_EMAIL_OPTIONAL=false
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID = <set, 44 chars, not printed>
GOTRUE_URI_ALLOW_LIST=http://127.0.0.1:3000/auth/callback,http://localhost:3000/auth/callback
GOTRUE_EXTERNAL_EMAIL_ENABLED=true
```

No `GOTRUE_HOOK_BEFORE_USER_CREATED_*` variable is passed, so the hook is off. The Google redirect URI the CLI derives (`http://127.0.0.1:54321/auth/v1/callback`) is the one docs/10 step 8.5.2 registers for the local client.

The two Google values were set (41 and 44 characters), so I checked what they are without printing them. They are the unresolved literals, because no `supabase/.env` exists and the shell does not set the two names:

```
GOTRUE_EXTERNAL_GOOGLE_SECRET equals the unresolved literal 'env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)'
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID equals the unresolved literal 'env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)'
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID: not set in shell
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET: not set in shell
```

**The env() names are wired correctly.** I restarted with obviously fake values in the process environment (no env file written), checked the auth container, then restarted without them:

```
$ supabase stop
{"project_id_filter":"kiganto-os","backup":true,"message":"Stopped supabase local development setup."}
stop exit: 0
$ SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=qa-dummy-client-id SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=qa-dummy-secret supabase start
start (dummy env) exit: 0
GOTRUE_EXTERNAL_GOOGLE_SECRET=qa-dummy-secret
GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=qa-dummy-client-id

$ supabase stop ; supabase start          (fake values unset)
stop exit: 0
start exit: 0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID back to unresolved literal
GOTRUE_EXTERNAL_GOOGLE_SECRET back to unresolved literal
status exit: 0
```

## 3. Robustness: stop, start, status, containers

The stack was running when I began (10 containers, `Up 2 minutes`). In total I ran 4 stop/start cycles and 1 `supabase start` while the stack was already running. Every one exited 0.

Cycle 1:

```
$ supabase stop
{"project_id_filter":"kiganto-os","backup":true,"message":"Stopped supabase local development setup."}
stop exit: 0
$ docker ps -a --filter name=supabase_        -> (none)
$ supabase start                               (12:40:57 -> 12:42:03 UTC)
Starting database from backup...
start exit: 0
```

`supabase start` while already running (output redacted):

```
{"DB_URL":"postgresql://postgres:***@127.0.0.1:54322/postgres","API_URL":"http://127.0.0.1:54321","REST_URL":"http://127.0.0.1:54321/rest/v1","GRAPHQL_URL":"http://127.0.0.1:54321/graphql/v1","FUNCTIONS_URL":"http://127.0.0.1:54321/functions/v1","MCP_URL":"http://127.0.0.1:54321/mcp","STUDIO_URL":"http://127.0.0.1:54323","PUBLISHABLE_KEY":"<redacted>","SECRET_KEY":"<redacted>","JWT_SECRET":"<redacted>","ANON_KEY":"<redacted>","SERVICE_ROLE_KEY":"<redacted>","MAILPIT_URL":"http://127.0.0.1:54324","STORAGE_S3_URL":"http://127.0.0.1:54321/storage/v1/s3","S3_PROTOCOL_ACCESS_KEY_ID":"<redacted>","S3_PROTOCOL_ACCESS_KEY_SECRET":"<redacted>","S3_PROTOCOL_REGION":"local","message":""}
start-while-running exit: 0
```

Cycle 2 (output redacted):

```
$ supabase stop
{"project_id_filter":"kiganto-os","backup":true,"message":"Stopped supabase local development setup."}
stop exit: 0
$ docker ps -a --filter name=supabase_ | wc -l
0
$ supabase start                               (12:45:19 -> 12:45:46 UTC)
Starting database from backup...
{"DB_URL":"postgresql://postgres:***@127.0.0.1:54322/postgres", ... same fields as above, keys redacted ..., "message":""}
start exit: 0
```

`supabase status` after cycle 2 (URLs only; other field names listed, values not shown):

```
$ supabase status -o json
supabase status -o json exit: 0
API_URL: http://127.0.0.1:54321
DB_URL: postgresql://postgres:***@127.0.0.1:54322/postgres
FUNCTIONS_URL: http://127.0.0.1:54321/functions/v1
GRAPHQL_URL: http://127.0.0.1:54321/graphql/v1
MAILPIT_URL: http://127.0.0.1:54324
MCP_URL: http://127.0.0.1:54321/mcp
REST_URL: http://127.0.0.1:54321/rest/v1
STORAGE_S3_URL: http://127.0.0.1:54321/storage/v1/s3
STUDIO_URL: http://127.0.0.1:54323
(other fields: 8, names only: ANON_KEY, JWT_SECRET, PUBLISHABLE_KEY, S3_PROTOCOL_ACCESS_KEY_ID, S3_PROTOCOL_ACCESS_KEY_SECRET, S3_PROTOCOL_REGION, SECRET_KEY, SERVICE_ROLE_KEY)
stderr: []
```

Containers about 70 s after the cycle 2 start (12:46:54 UTC):

```
$ docker ps --filter name=supabase_
supabase_studio_kiganto-os        Up About a minute (healthy)
supabase_pg_meta_kiganto-os       Up About a minute (healthy)
supabase_edge_runtime_kiganto-os  Up About a minute
supabase_storage_kiganto-os       Up About a minute (healthy)
supabase_rest_kiganto-os          Up About a minute
supabase_realtime_kiganto-os      Up About a minute (healthy)
supabase_inbucket_kiganto-os      Up About a minute (healthy)
supabase_auth_kiganto-os          Up About a minute (healthy)
supabase_kong_kiganto-os          Up About a minute (healthy)
supabase_db_kiganto-os            Up About a minute (healthy)
$ docker ps -a --filter name=supabase_ --filter status=restarting | wc -l
0
$ docker ps -a --filter name=supabase_ --filter status=exited | wc -l
0
restart counts: all 10 containers restarts=0 (studio, pg_meta, edge_runtime, storage, rest, realtime, inbucket, auth, kong, db)
analytics/vector containers: 0
```

Ten containers are expected. They are the enabled services: api (kong and rest), db, realtime, studio with pg_meta, local_smtp (mailpit), storage, auth and edge_runtime. Analytics (logflare and vector) is off by DECISION, the pooler is off by default, and imgproxy is not configured.

Every service answers:

```
REST    GET  :54321/rest/v1/                     HTTP 200
GraphQL POST :54321/graphql/v1 {__typename}      HTTP 200
Storage GET  :54321/storage/v1/version           HTTP 200
Realtime GET :54321/realtime/v1/api/ping         HTTP 200
Functions GET :54321/functions/v1/none (no fns)  HTTP 404   body: "Function not found. Check that the function has a name ..."  (from edge runtime, as expected)
Studio  GET  :54323/  (-L)                       HTTP 200 final=http://127.0.0.1:54323/project/default
Mailpit GET  :54324/                             HTTP 200
Analytics :54327 (disabled)                      HTTP 000 (no listener, as expected)
Pooler :54329 (disabled)                         HTTP 000 (no listener, as expected)
```

Container logs after cycle 2 contain 0 error, fatal or panic lines for auth, kong, rest, storage, realtime and edge_runtime. The db log has one line: `postgres@postgres FATAL: the database system is starting up` at 12:45:23.270. That is the CLI's health probe arriving during startup; the db reported `ready to accept connections` 26 ms later and logged `pg_cron scheduler started`.

Cycles 3 and 4 were the fake-env restart and the restore (section 2). Both exited 0. Final state: 10 containers up, the stack left running.

**Not tested:** a start from empty volumes (`supabase stop --no-backup` then `supabase start`). The environment's permission check refused it as destructive, even though the local db held nothing (0 tables in public, 0 auth.users, 0 storage.buckets). Every start above was "from backup". A first start without a backup volume is what a fresh clone and P0-T05 CI will do. The builder's own first run was a no-backup start, but analytics was still on then. CI (P0-T05) will exercise this path.

## 4. Auth

The publishable key was read into a shell variable from `supabase status -o json` and never printed (`key length: 46`).

```
$ curl -H "apikey: $PK" http://127.0.0.1:54321/auth/v1/health
{"version":"v2.199.0","name":"GoTrue","description":"GoTrue is a user registration and authentication API"}
HTTP 200

$ curl -H "apikey: $PK" http://127.0.0.1:54321/auth/v1/settings
HTTP 200
external.google = False | external.email = True | providers on = ['email']
```

I checked these before and after the restarts with the same result. Other settings from the same call: `disable_signup = False`, `mailer_autoconfirm = True`, `sms_provider = ''`.

## 5. pg_cron and pg_net

```
$ docker exec supabase_db_kiganto-os psql -U postgres -At -c "select name, default_version from pg_available_extensions where name in ('pg_cron','pg_net')"
pg_net|0.20.4
pg_cron|1.6.4
exit: 0

$ ... installed_version
pg_cron|1.6.4|not installed
pg_net|0.20.4|not installed

$ ... select version(); show shared_preload_libraries; current_setting('cron.database_name')
PostgreSQL 17.12 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 15.2.0, 64-bit
pg_stat_statements, pgaudit, plpgsql, plpgsql_check, pg_cron, pg_net, pgsodium, auto_explain, pg_tle, plan_filter, supabase_vault
postgres
```

To show that P1-T12's `create extension` will work, I created both in a transaction and rolled it back. Nothing persists:

```
BEGIN
CREATE EXTENSION
NOTICE:  function extensions.grant_pg_net_api_access(name,regprocedure[]) does not exist, skipping
CREATE EXTENSION
pg_cron|1.6.4
pg_net|0.20.4
ROLLBACK
after rollback installed: 0
exit: 0
```

The only extension the first migration (P1-T01) creates is `citext` (`spec/schema.sql:5`). No earlier task needs pg_cron or pg_net.

## 6. `supabase/.env.example` and ignore rules

```
$ cat -A supabase/.env.example
# Local Google sign-in for `supabase start` (docs/10 step 8, BUILD_PLAN P1-T06).$
# Copy this file to supabase/.env and fill in the local client's values from the password manager.$
# supabase/.env is never committed and never read by agents (CLAUDE.md G-06).$
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=$
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=$

value check: SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID value_len=0
             SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET value_len=0

$ git ls-files --error-unmatch supabase/.env.example supabase/config.jsonc supabase/README.md supabase/.gitignore
supabase/.env.example
supabase/.gitignore
supabase/README.md
supabase/config.jsonc
exit: 0

$ git check-ignore -v supabase/.env supabase/.env.example
.gitignore:2:.env*	supabase/.env
exit: 0            (only supabase/.env is ignored; .env.example is not)

$ git check-ignore -v --no-index <path>
supabase/.env           -> .gitignore:2:.env*	supabase/.env
supabase/.env.example   -> .gitignore:3:!.env.example	supabase/.env.example
supabase/.env.local     -> supabase/.gitignore:7:.env.local	supabase/.env.local
supabase/functions/.env -> .gitignore:2:.env*	supabase/functions/.env
supabase/.temp/x        -> supabase/.gitignore:3:.temp	supabase/.temp/x
supabase/.branches/x    -> supabase/.gitignore:2:.branches	supabase/.branches/x

$ test -e supabase/.env && echo yes || echo no
no
```

The file holds exactly the two names, with empty values and comments only.

## 7. BUILD_PLAN rule 7 checks

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
spec.py exit: 0
$ git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
git diff exit: 0
$ git status --short
?? orchestration/reports/P0-T04/
```

The untracked `orchestration/reports/P0-T04/` folder belongs to the other QA run, not this task.

- `supabase test db`: skipped under rule 7, because `supabase/migrations/` does not exist (`ls: cannot access 'supabase/migrations': No such file or directory`).
- `pnpm -C web lint/typecheck/test`: not run by me. This commit changes no file under `web/` (0 files), and `web/` is under test by the parallel P0-T04 QA, which I was told not to touch.

## Task row and LOG coherence (architect edits)

- **P0-T03 row** now reads "pg_cron and pg_net available in the local stack; they are created by the first migration that uses them, P1-T12". This matches what is true locally (section 5) and the LOG.md DECISION on line 34.
- **P1-T12 row** now says "`create extension` pg_cron and pg_net, then the cron entries" and writes `*_14_cron.sql`, which FILE_STRUCTURE.md:68 names as the pg_cron schedules file. P1-T13 (alert engine) runs `alerts.run()` directly in its tests and needs no cron. P4-T01's nightly cron comes later. So P1-T12 is the first user, and the row is consistent.
- **Analytics DECISION** (LOG.md line 35) matches the config comment and explains why the done-when "shows all services" means all enabled services.
- The row still names `supabase/README.md` and `supabase/.gitignore` as write paths. FILE_STRUCTURE.md lists only `config.jsonc` and `.env.example` under `supabase/`. This is a harmless gap in the docs, not the builder's.
- No P0-T03 PASS line is in LOG.md yet. That is correct: build-next step 6 adds it on close.

## Defects

None.

## Notes (non-blocking, for later tasks or the orchestrator)

1. **P1-T06, env() fallback.** Without `supabase/.env`, the CLI passes the literal strings `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)` and `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)` to GoTrue instead of failing (section 2). Once P1-T06 sets `google.enabled: true`, a missing `.env` will produce a confusing Google error rather than a clear start-up error.
2. **P1-T06, callback query strings.** `additional_redirect_urls` are exact URLs. If the callback later carries a query string (for example a return path for `?thread=` / `?alert=` deep links), check that the `localhost` entry still matches, or use a glob. `127.0.0.1` is covered because GoTrue allows any URL on the `site_url` host. I did not verify this here because Google is off.
3. **Email provider.** Email sign-in is on in the local defaults (`external.email = True`). The builder already flagged this for P1-T06, since docs/07 §1 says Google only.
4. **Studio snippets folder.** Studio created an empty `supabase/snippets/` folder, and it is not git-ignored (`supabase/snippets/x.sql -> NOT ignored`). Local SQL snippets saved in Studio could be committed by accident. Decide whether to ignore it.
5. **Security review.** This task touches auth configuration and secret handling, so build-next step 4 (security-reviewer) applies before close.
6. **My own G-06 slip.** While building my redaction filter, one run printed the value of `S3_PROTOCOL_ACCESS_KEY_ID` into my tool output. My regex did not catch that field name. The value is the CLI's fixed local default, not a project credential. It is not in this report or in any file. The filter was fixed, and every later output is redacted. The temporary status JSON in my scratch folder was deleted.

PASS

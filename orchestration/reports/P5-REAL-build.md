# P5-REAL: the real database, with the panel still on the user's PC

Built 29 Dec 2026 on `p5-real` (from `p5-design` 88053c76). The real project was not touched: no sign-in, no link, no connection to `*.supabase.co`, no Supabase MCP tool. No `.env` file was read. The project's reference stands nowhere.

## What was built

| File | What |
|---|---|
| `scripts/prod/connect-database.ps1` | The database part of `deploy-prod.yml` from this PC, same order and flags: project and mark, state of the database, link, dry run, typed "yes", migrations, reference data, edge functions, settings and hook, check. Background jobs off after the migrations and looked at again at the end |
| `scripts/prod/connect.mjs` | Its questions and settings, through the functions of `prod-settings.mjs` |
| `scripts/prod/panel-on-this-pc.ps1` | Production build of the panel on `http://127.0.0.1:3000`, this PC only |
| `scripts/prod/rehearse-connect.sh`, `rehearsal-api.mjs` | The rehearsal, repeatable. **Run it again on the final version of this round** |
| `scripts/prod-connect.test.mjs` | 7 tests: order and flags against the deploy, no seed or reset, no secret on a command line, the states |
| `docs/13-real-database-panel-on-this-pc.md` | The user's steps. Small pointers in docs/12, FILE_STRUCTURE.md, scripts/README.md |

`prod-settings.mjs`, `staging-settings.mjs`, `deploy-prod.yml` and all migrations are unchanged.

## Decisions

- **Same history as GitHub:** the Supabase CLI must have the version written in `deploy-prod.yml` (3.7.0), or the script stops. The files come from the last commit (`git archive`, LF), so an unfinished file is never installed. No number of migrations stands anywhere.
- **The address of one PC:** `prod-settings.mjs` takes only an https address, and stays so. `connect.mjs` calls its functions with `http://127.0.0.1:3000`. The first real deploy writes the internet address over it.
- **127.0.0.1 or localhost:** the sign-in button sends people back to whatever address the browser shows, so the code would work with either. But the edge functions accept uploads from exactly one address (`APP_URL`), so one is pinned: `127.0.0.1`. Google's client needs neither name, only `https://<project>.supabase.co/auth/v1/callback`.
- **Test sign-in:** `runsLocally` (web/src/lib/hosting.ts) allows it only when the panel was built for a Supabase on 127.0.0.1 or localhost. A real project is never that, even with `KIGANTO_TEST_SIGN_IN=on` (tried, below). The script also sets it to `off` and stops the panel unless `/login/test` answers 404.
- **Secrets:** the CLI's sign-in is written into a folder of its own in Ubuntu, read once and deleted; password and token are only in the memory of that window and passed on as environment variables, never on a command line. So no other program on this PC can use the sign-in afterwards.
- **It refuses** a panel that is live (`LIVE_CALLS` set, or an https site address), so nobody can send a live panel's sign-in back to one PC.
- **By hand, because a script should not see or cannot do it:** the function secrets `APP_URL` and `CRON_SECRET`, the two Vault secrets, Google on, the first four people. Exact clicks: docs/13 steps 2, 4 and 5. The script looks at the four values before it installs anything.
- **Google off until the database is installed:** it is on now, and the rule that decides who may sign in comes with the install. docs/13 step 1 switches it off; the script stops if an account exists already.
- `psql` is not on this PC: the reference data goes in with the `psql` of the Supabase database image that is in Ubuntu already.

## The rehearsal

`bash scripts/prod/rehearse-connect.sh`, own stack `kiganto-rehearse` on ports 4832x, final code:

```
== an empty Supabase
ok   nothing is in it
== it refuses
ok   a database that is not production
ok     and says why
ok   missing values
ok     and names them
ok   a database with something in it
ok     and says why
ok   any answer but yes
ok     after the list
== it installs, from empty

== Kiganto OS: connect the real database
REHEARSAL: only the empty test database on this PC (127.0.0.1:48322) is used.
Version: a62da318 of 29 Dec 2026 10:38

== Is it the right project, and is it ready
  OK     project "rehearsal", region this PC
  OK     the project is running
  OK     preflight: the target database is marked production
  OK     the panel is not live yet
  OK     the database is empty
  OK     the four values you entered are there

== What would be installed
Target: custom Postgres (127.0.0.1:48322)
DRY RUN: migrations will *not* be pushed to the database.
Would push these migrations:
Finished supabase db push.

Nothing is changed yet. The list above goes into the project named further up. No list: everything is there already.
yes

== Installing (some minutes, do not close this window)
Target: custom Postgres (127.0.0.1:48322)
Confirmed by --yes: Apply 207 migrations on custom Postgres (127.0.0.1:48322)
Finished supabase db push.
  OK     35 background jobs are installed, all switched off

== Units, departments, services, settings, KPIs and alert rules
  OK     loaded

== The small programs that run at Supabase (edge functions)
  not in a rehearsal: attachment-check, daily-client-report, digest, dispatch, email-webhook, import, lead-intake, revoke-sessions, sheets-webhook, sync-calendar, sync-google-ads, sync-meta, sync-seo, sync-sheets, sync-social, whatsapp-webh

== Sign-in settings
  OK     auth pinned (19 settings sent)
  OK     realtime pinned (private_only)

== Last check
  OK     35 background jobs are installed, all switched off
  LATER  db nobody has signed in yet (docs/12-production-setup.md part 9, The first people and the first sign-in)
  LATER  function secret LIVE_CALLS is not set: no email, phone notification or sync leaves the panel; right before go-live, wrong after (docs/12-production-setup.md part 11, Email, phone notifications and connections)
  LATER  email is off, not set: EMAIL_PROVIDER, EMAIL_FROM, BREVO_API_KEY (docs/12-production-setup.md part 11, Email, phone notifications and connections)
  LATER  push is off, not set: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (docs/12-production-setup.md part 11, Email, phone notifications and connections)
  LATER  backups: no daily backup yet (normal on the first day); look at Database, Backups in Supabase (docs/runbook.md, Backups)
  OK     35 settings are right

READY. The real database is installed.
Lines marked LATER are normal today. Nothing is sent to anybody, and the background jobs are off.
Go on with step 4 of docs/13: the first four people.
ok   it ends well (29 seconds)
ok   it says so
ok   the history is the list of files, as GitHub writes it
ok   background jobs: some there, none on
ok   the reference lists are loaded, nobody made up is there
ok   the sign-in hook is on
ok   sign-in by email is off
ok   the panel's address
ok   deploy-prod.yml would have nothing left to install
== the first four people (docs/12 part 9)
made-up-founder@kigantoglobal.com|founder|f
made-up-business-head@kigantoglobal.com|business_head|t
made-up-hr@kigantoglobal.com|hr|t
made-up-it@kigantoglobal.com|portal_admin|t
ok   four people, only the Founder without a manager
ok   Google, the Founder
ok   Google, a company account that is not in the panel
ok   Google, a private account
ok   email and password, the Founder
ok   the running sign-in server refuses a sign-up by email (nobody)
ok   the running sign-in server refuses a sign-up by email (made-up-founder)
ok   no account was made
ok   the Founder's account belongs to the Founder
ok   the Founder sees the four
ok   a stranger with an account sees nobody
== a second time, with people in it
ok   it ends well
ok   it says so
ok   the people are untouched
ok   a panel that is live is left alone
ok     and says why
ok   an older folder than the database
ok     and says why
== stopped half way, then again
ok   half is in
ok   it goes on and ends well
ok   it says so
ok   the history is whole
ok   no background job is on

Not tried here, because it needs the real project: the sign-in to Supabase, link and its password, the pooler,
the edge functions, that Supabase takes the settings, and Google itself.
REHEARSAL: PASS

```

The panel, `panel-on-this-pc.ps1 -Rehearsal`:

```
built for the rehearsal database: /login 200, /login/test 404, listens on 127.0.0.1:48330 only
  signed in as the made-up Founder, empty company: 23 pages, all 200 with their heading; Imports says
  "The import service did not answer" (no edge functions in the rehearsal)
  signed in as a person who is not in the panel: sent to /no-access
built for https://panel.rehearsal.invalid (stands for a real project):
  from the script: /login 200, /login/test 404
  switched ON by hand (KIGANTO_TEST_SIGN_IN=on): /login/test 404
second start: 4 s, no build
port 3000 in use by the trial panel: "STOPPED. Another panel runs on this PC already", exit 1; the trial still answers 200
```

Those sessions came from the local sign-in server, not from Google.

`node --test scripts/*.test.mjs`: 116 tests, 115 pass, 0 fail, 1 skipped. No kdb run and no web tests: no SQL and nothing in `web/` was changed.

Found and corrected on the way: programs started by the script swallowed the typed "yes" (all now get empty input); the local stack keeps a made-up key in `app.settings.jwt_secret`, which the last check rightly refuses, so the rehearsal takes it out first.

## Only the real project can show

1. The sign-in through the browser, and where the CLI keeps it. The file's place was read in the CLI's code and tried with a made-up file; if it is not found, the script stops with a sentence before anything is changed.
2. `link`, the password and the pooler. No hosted project was ever installed with these steps, staging neither.
3. The Management API: that Supabase takes the settings, and that the digests of the secrets can be compared.
4. The 16 edge functions being bundled and installed.
5. `app.settings.jwt_secret`: if an older project has it, the last check says WRONG and the coordinator decides.
6. Google from start to end.

## For the coordinator

- Merge into the final version, run the rehearsal once more there, then tell the user which folder to use.
- What is installed must become part of `main`; no installed migration may be renamed or changed afterwards, or `deploy-prod.yml` stops.
- The trial panel must be stopped before step 6 (same address).
- The panel is prepared only with 2 GB of free memory; the script says so if there is less.
- On the Free plan Supabase has no daily copies and pauses a project after a week without use. Pro before real data (Founder, Q-31).

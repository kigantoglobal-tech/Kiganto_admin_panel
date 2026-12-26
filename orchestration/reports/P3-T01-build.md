# P3-T01 build report: integration framework

Builder: database, edge functions and web. Worktree `admin_panel-p3-t01`, branch p3-t01, from p1-foundation 1271808. Not committed. pgTAP ran on the private `kdb-p3t01` (removed at the end); the shared stack was not used. No `.env*` file was read. No provider was called and no real token exists anywhere: the fixture token is made up. `alerts.run`, `alerts.targets` and `alerts.targets_known` are **not** re-created. `private.call_edge_function`, `private.schedule_kiganto_jobs` and `audit.excluded_tables` are **not** redefined.

## 1. What was built

| Scope | Where |
|---|---|
| Connector interface, runner, token wrapper | `supabase/functions/_shared/connector.ts`, `runner.ts`, `vault.ts` |
| Fixture connector and tests | `_shared/fixtures/fixture_connector.ts`, `_shared/runner.test.ts` (18 tests) |
| Columns: `integration_connections.token_expires_at`; `sync_runs.connection_id`, `lease_until`, `resume`, `rows_failed`, `targets_total`, `targets_failed` | `spec/spec.py`, `20261225110000_28_integrations.sql` |
| Lock, runner RPCs, write guard, job registry | `20261225110000_28_integrations.sql` |
| `integration_stale`, `alerts.source_stale()`, `integration_health()` | `20261225111000_09_alert_rules_platform.sql` |
| Cron for registered jobs | `20261225112000_14e_sync_cron.sql` |
| `/admin/integrations`, `/admin/sync-runs` | `web/src/app/(app)/admin/` |

**Lock.** At most one running `sync_runs` row per connection (unique index), on a 5-minute lease that each page extends. A run that died is closed as `failed`, `lease_expired`, by the next one, which goes on from its last saved page.

**Tokens.** A token is in Supabase Vault under a name `integ_...`. Only `public.sync_secret()` returns one, to the service role, for the run that holds the lock. The prefix stops a connection from naming another Vault secret, such as the cron secret. A token pasted into the account or name box is refused by the form and by the database, and the refusal does not repeat it. Run errors are short codes; anything else is stored as `unspecified_error`. A saved place with a link or a token in it is refused. The page knows only: stored or not, status, expiry.

**Stale rule.** Hourly sources after 3 hours, daily after 30 hours, per connection. The Portal Admin gets it (the Founder when nobody holds that role). The Digital Marketing Head gets their own alert for Meta and Google Ads after 1 working day. A successful sync clears it at once. A provider that was never connected raises nothing.

## 2. Decisions taken

1. **The Portal Admin adds a token in Supabase Vault, not in the panel.** The panel takes the Vault name, the account id and the expiry date.
2. **Disconnect** clears the Vault name. Nothing is deleted (G-02). The token itself has to be removed from Vault by hand; the page says so.
3. **`partial` counts as a sync** for the stale rule when at least one account or page was read. Nothing read is `failed`.
4. **A provider's outage does not change the connection's status**; only a refused token or lost access does.
5. **`last_ok_at` moves at most hourly**, because the table is audited. `sync_runs` has every run.
6. **1 working day** for the Digital Marketing Head is my assumption: the spec gives no time. It is a hit of the rule, not a ladder step, because a step cannot be limited to ads data.
7. **`sync-calendar` is in the job registry** with no cron, so the stale rule covers it once P2-T08 is merged. It keeps its own handler.
8. **Email, push, WhatsApp and the parked Google Drive and Sheets** are not cards on the integrations page.

## 3. Decision needed

**May the Business Head read connections?** docs/04 §3 gives the Business Head "R" for "Integrations, imports, sync runs", but the merged policy on `integration_connections` lets in only the Founder and the Portal Admin. I did not widen it. Today the Business Head reads sync runs and gets the no-access panel on `/admin/integrations`. A yes needs one policy change, `integration_health()` and `integrationsAccess()`.

## 4. How to add a connector

See docs/08, "How to add a connector". The text that stood here was of round 1 and is no longer right (re-check R-4).

## 5. Merging with P2-T08

Nothing has to be added to P2-T08's three redefined functions for this branch: it adds no edge function name, no job to `schedule_kiganto_jobs` and no audit exclusion. Because my migrations do not redefine them, P2-T08's versions stay in force. I checked this by applying P2-T08's three migrations to my test database: its calendar, alert, cron and audit tests (220) and my two files (99) passed together.

These lines clash in both branches and need both sides:

| File | Merged result |
|---|---|
| `supabase/tests/alerts/01_engine_shape.test.sql` | list: `... handoff_not_accepted hourly, integration_stale 15m, joiner_not_signed_in daily, joiner_setup_stale daily, meeting_conflict 15m, ...`; count `17`; empty ladder allowed for `r.code not in ('meeting_conflict', 'integration_stale')` |
| `supabase/tests/alerts/07_rule_values.test.sql` | `45 0 17` |
| `supabase/tests/alerts/qa_p1t13_probes.test.sql` | `45 45 17` |
| `.github/workflows/ci.yml`, `_shared` step | P2-T08's `gcal.ts gcal.test.ts` and my `connector.ts runner.ts vault.ts fixtures/fixture_connector.ts runner.test.ts` |
| `spec/schema.*`, docs/05, docs/06, `00_spec_columns.test.sql` | generated: run `python spec/spec.py` after merging `spec/spec.py` |

**Shared helpers compared.** `gcal.ts` is a Google Calendar client with a service-account login; my files have no Google code, so nothing is doubled. Same names for the same things: `RunStatus`, `budgetMs`, `now`, `LIVE_CALLS`, `refuseUnlessCron`, `withRetry`. A Google connector that needs a service-account login should reuse `gcal.ts`'s token code rather than write a second one.

## 6. Gates

**Database** (fresh `kdb.sh up p3t01`, then `kdb.sh all p3t01`):

```
kdb kdb-p3t01 ready: 74 migrations from C:/Users/ADMIN/Downloads/admin_panel-p3-t01
ok integrations/01_framework.test.sql plan=71 ok=71 not_ok=0 errors=0
ok alerts/10_integration_stale.test.sql plan=28 ok=28 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=108 tests=11658 failed_files=1
```

The one failure is the known stand-in gap. An earlier full run also failed the two pinned guard-trigger lists (`rls/02`, `rls/27`); they are updated.

**Spec:** `python spec/spec.py` run again leaves no further diff (same `git diff` hash before and after).

**Edge functions** (Node shim): `18 passed, 0 failed (18 tests)` for `runner.test.ts`; strict `tsc` clean. Deno itself runs only in CI.

**Web:**

```
typecheck     exit 0
lint          exit 0
format:check  All matched files use Prettier code style!
test          Test Files  93 passed (93)   Tests  1286 passed (1286)
build         exit 0
```

The first web run failed: 2 type errors in the e2e spec, and the contrast guard refused the red button I used for Disconnect. It is now the normal button.

**Mutants** (4, on the private database, each undone; both files green again afterwards):

| Mutant | Caught by |
|---|---|
| `sync_start` closes every running run, not only expired ones | 10 failures in `01_framework` |
| a token is given without a held lock | 2 failures in `01_framework` |
| the guard accepts any `secret_ref` | 3 failures in `01_framework` |
| stale after 4 hours instead of 3 | 7 failures in `10_integration_stale` |

**End to end** (scratch script, not in the repo: the real runner, store and fixture connector against the real functions in Postgres; run 1 was made to run out of time):

```
not set up: [{"state":"not_connected"}]
run 1: partial, time_limit | asked alpha/ alpha/p2
run 2: goes on | asked alpha/p3 beta/ gamma/ | connection: connected unusable_rows
31 h later, alert: open Data out of date: YouTube
run 3, token refused: failed graph.190 | connection: token_expired graph.190 | alert: open
run 4, works: connection: connected | alert: auto_resolved Data out of date: YouTube
sync_runs:
fixture.views.daily | partial | in 3 | written 3 | unusable 0 | targets 3 | failed 0 | time_limit | next page p3
fixture.views.daily | partial | in 4 | written 3 | unusable 1 | targets 3 | failed 0 | unusable_rows | next page -
fixture.views.daily | failed | in 0 | written 0 | unusable 0 | targets 3 | failed 0 | graph.190 | next page -
fixture.views.daily | partial | in 7 | written 6 | unusable 1 | targets 3 | failed 0 | unusable_rows | next page -
rows holding the token (runs, connections, alerts, notifications, audit): 0
```

The run lines are shortened; the `sync_runs` rows are as printed.

## 7. Limits

- **Live providers are untested.** Only the fixture connector has run. CI runs Deno; here the function tests ran under a Node shim, plus a strict `tsc`.
- **The e2e spec was not run** (`web/e2e/f-integrations.spec.ts`; written, typechecked, linted; label `e2e51`). Its fixture SQL was run once and rolled back.
- **A long backfill goes on at the job's next cron time**, about 40 seconds of work a run.
- **A new job on a connection that already works, which is then never called, is not flagged** until 30 hours (daily) or 3 hours (hourly) after the connection's last good sync.
- **The page expects one connection per provider.** More are shown and all are synced, but the form adds only the first.
- **The Portal Admin's home** still has "not available yet" tiles for integration health and sync runs (`AdminHome.tsx`, outside this task). The pages are in the menu.

## 8. Files

Types must be regenerated: new columns on two tables and new RPCs. The web code compiles without it.

**Shared files touched:** `spec/spec.py` and its generated files (`spec/schema.sql`, `spec/schema.json`, docs/05, docs/06, `supabase/tests/schema/00_spec_columns.test.sql`), `.github/workflows/ci.yml`, `docs/08-integrations.md` (connector contract, how to connect a provider), `docs/11-staging-setup.md` (two lines).

**Existing tests changed, and why:**

| File | Change |
|---|---|
| `alerts/01_engine_shape`, `alerts/07_rule_values`, `alerts/qa_p1t13_probes` | rule count 15 to 16; `integration_stale` listed, with its empty ladder |
| `rls/02_policy_shape`, `rls/27_column_guards` | the new guard trigger is on the pinned list |
| `rls/23_platform` | the Portal Admin's update probe writes `account_ref`; `last_error` is now the system's |
| `schema/00_spec_columns` | generated |

Open `TODO(Q-xx)`: none added.

```
 M .github/workflows/ci.yml
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/08-integrations.md
 M docs/11-staging-setup.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/rls/02_policy_shape.test.sql
 M supabase/tests/rls/23_platform.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
?? orchestration/reports/P3-T01-build.md
?? supabase/functions/_shared/connector.ts
?? supabase/functions/_shared/fixtures/
?? supabase/functions/_shared/runner.test.ts
?? supabase/functions/_shared/runner.ts
?? supabase/functions/_shared/vault.ts
?? supabase/migrations/20261225110000_28_integrations.sql
?? supabase/migrations/20261225111000_09_alert_rules_platform.sql
?? supabase/migrations/20261225112000_14e_sync_cron.sql
?? supabase/tests/alerts/10_integration_stale.test.sql
?? supabase/tests/integrations/
?? web/e2e/f-integrations.spec.ts
?? web/src/app/(app)/admin/integrations/
?? web/src/app/(app)/admin/sync-runs/
```

---

# Round 2: fixes for both first reviews

Started again from the clean head b48057e. The interrupted attempt (`wip/p3-t01`) was read as unreviewed code: parts of its SQL and of `connector.ts` were reused after checking, the reading part of its runner was not. Faults found in it: the migration did not apply (a bare `case` inside a plpgsql `if`), one account near its page limit could restart for ever, and one account that only timed out held up all the others. Not committed. Nothing remote, no provider called, no `.env*` read, no local e2e. The database results are from the private `kdb-t01` (removed), not the real stack.

**Shared functions:** `private.can_read_record_content` is changed in place (one line, by text replacement, so that whatever else it holds is kept; the migration stops if the line is not found). `alerts.run`, `alerts.targets`, `alerts.targets_known`, `private.call_edge_function`, `private.schedule_kiganto_jobs` and `audit.excluded_tables` are not touched.

## R2.1 Findings

| Finding | Closed by |
|---|---|
| **M-1** token to any host | `hosts` is required on every connector. `ctx.call` judges and uses the parsed address before each request: listed host only, https, no user name, no other port. A cursor that begins with `//`, holds a link, the token or a control character, or is over 2,000 characters is refused |
| **M-2** another provider's token | The name must be `integ_<provider>` or `integ_<provider>_...`: in the write guard, in the form, and in every read (`token_stored` now takes the provider) |
| **M-3** endless pages, starving | An empty next page is the end; any repeat in a run fails that account; 1,000 pages per account and window over all runs; answers over 5 MB are refused while reading. While others wait, one account takes at most half of the time left |
| **L-1** pasted secrets | `account_ref` has a shape per provider (number, address, or a short small-letter name for Kiganto CRM and Finance Invoice). `scopes` is the system's, not typed |
| **L-2** blind token check | Compared with the token the run started with, also after a change; nested JSON values are searched, in SQL and in `Secret`. With no token left to compare with, a new saved place is not taken |
| **L-3** disconnect during a run | The run keeps the Vault name it started with. At its next page it is closed as `token_changed`, and it cannot mark the newer token |
| **L-4** error codes | A fixed list, `http_<status>`, or a provider name and up to 6 digits. The TypeScript and SQL lists are compared by a test |
| **L-5** `resume` readable | No column grant on `resume` and `secret_ref` for anyone signed in; a generated `has_more` instead |
| **Q-1** old data shown as fresh | The old window is finished first, then today's is read in the same run. A run that read only older days is `catching_up`, `up_to_date = false`: the last good sync and the alert do not move. `window(now, lastComplete)` is told up to when every account was read, so no day is lost (up to 90 days) |
| **Q-2** late and failing hidden | Late comes before waiting, with "Out of date since"; "Last sync failed", "Health not known" and "No accounts to read" are states; a message when health cannot be read |
| **Q-3** home tiles | Both tiles read what the pages read and link to them; "Not loaded" when they cannot |
| **Q-4** "Saved." lost | The card's key is the provider, so the form stays |
| **Q-5** alert on reconnecting | Counted from `connected_at`, also for ad accounts |
| **Q-6** closing words | "Cleared: the data is up to date, or the connection was changed or taken off." |
| **Q-7** one limited account stops all | It is left for the next run and the others go on; refused again, it fails alone. Two in a row stop the run |
| **Q-8** forgotten failure | Kept in the saved place until that window is finished |
| **Q-9** no accounts | Own code `no_accounts`, run `partial` |
| **Q-10** codes | Words for every code of the framework; the card says what to do about a missing or expired token |
| **Q-11** two connections | Unique index on `provider`; the form says the source is set up already |
| **Q-12** focus | Goes to the question, back to the button, or to the result |
| **Q-13** e2e labels | `E2E 51 ...`, `integ_youtube_e2e51` |

Also: a save that gets no answer keeps what was typed (QA Info); docs/11 says `LIVE_CALLS` is one switch for email, push and syncs (I-2). **User decision:** the Business Head reads connections, health and runs like the Founder: policy, `integration_health()`, `can_read_record_content`, `integrationsAccess`, docs/04, tests. Setting up stays with the Portal Admin (P2-T11).

**New columns:** `integration_connections.connected_at`; `sync_runs.has_more` (generated), `up_to_date`, `complete_at`, `secret_ref`.

## R2.2 Gates

Full suite, fresh `up`, final tree:

```
kdb kdb-t01 ready: 76 migrations
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=110 tests=11799 failed_files=1
```

That one is the known stand-in gap. An earlier full run in this round also failed `rls/90_perf` #52: the md5 pin of `can_read_record_content`. Its copies were checked (none has a set form for connections) and the pin was updated.

```
function tests (Node shim)   27 passed, 0 failed (27 tests); strict tsc clean
spec/spec.py                 second run changes nothing
typecheck, lint, format      exit 0, 0, 0
web tests                    Test Files 101 passed (101)   Tests 1502 passed (1502)
build                        exit 0 (run after the database suite)
```

After the last web test run only one SQL test pin changed.

**Mutants** (4, all caught, all undone):

| Mutant | Caught by |
|---|---|
| M-1: the host is not compared with the list | `runner.test.ts`, 1 failure |
| M-2: any `integ_` name is accepted when read | `01_framework`, 3 failures |
| M-3: only the page just read counts as a repeat | `runner.test.ts`, 1 failure |
| Q-1: older days count as a fresh sync | `01_framework`, 2 failures |

**End to end** (scratch script: the real runner and store against the real SQL, fixture answers, one line per run, shortened):

```
names Meta's token: not_connected | asked nothing
run 3, refused at beta: partial graph.190 (more) | connection token_expired
12 days later, no time for today: partial catching_up (more) | days 2026-12-08..2026-12-14 | last good sync 12 days ago | alert open
the run after: partial unusable_rows | days 2026-12-08..2026-12-14, 2026-12-14..2026-12-26 | alert auto_resolved
disconnected in the middle: lock_lost | run: failed token_changed
rows holding the token (runs, connections, alerts, notifications, audit): 0
```

## R2.3 Merging with p1-foundation (56beece)

Rehearsed in a scratch folder, no branch touched: p1-foundation plus this tree, joined as below. `kdb.sh all`: 81 migrations, `files=115 tests=12083 failed_files=1`, the same known gap. Only the database side was rehearsed, not the web side, the function tests or `ci.yml`.

| File | Joined result |
|---|---|
| `supabase/tests/alerts/01_engine_shape.test.sql` | p1-foundation's block, with `integration_stale 15m, ` after `handoff_not_accepted hourly, `; count `21`; `r.code not in ('meeting_conflict', 'integration_stale')` |
| `supabase/tests/alerts/07_rule_values.test.sql` | `45 0 21` |
| `supabase/tests/alerts/qa_p1t13_probes.test.sql` | `45 45 21` |
| `.github/workflows/ci.yml`, `_shared` step | `deno check`: add `connector.ts runner.ts vault.ts fixtures/fixture_connector.ts gcal.ts gcal.test.ts runner.test.ts`; `deno test`: add `gcal.test.ts runner.test.ts` (both sides) |
| `docs/06`, `00_spec_columns.test.sql` | generated: take either side, then `python spec/spec.py` |
| `web/src/types/database.ts` | regenerate |

Everything else joins by itself. P2-T08's versions of `call_edge_function`, `schedule_kiganto_jobs` and `excluded_tables` stay in force: no line has to be added to them. A later branch that changes `can_read_record_content` must update the pin in `rls/90_perf`.

## R2.4 Limits

- Live providers, real Deno and Playwright were not run here (CI runs the last two).
- An account that fails on its own for longer than the window loses those days unless its connector reads them again (docs/08).
- A page cycle longer than one run is ended by the page limit, not recognised as a cycle.
- An encoded token (base64) passes the token checks, as the security review accepts.
- A password in small letters and digits, up to 20 characters, still fits the account box of Kiganto CRM and Finance Invoice until their account format is known (Q-07, Q-08).

## R2.5 Files

Types must be regenerated. **Shared files touched:** `spec/spec.py` and its generated files, docs/04, docs/08, docs/11, `web/src/components/home/AdminHome.tsx` and `homes.test.tsx`. **Other tests changed:** `rls/23_platform` (Business Head reads; account values in the new shape), `rls/03_policy_shape_t04` (two hidden columns; `sync_runs` is checked by role), `rls/90_perf` (the pin). Open `TODO(Q-xx)`: none added.

```
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/08-integrations.md
 M docs/11-staging-setup.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/functions/_shared/connector.ts
 M supabase/functions/_shared/fixtures/fixture_connector.ts
 M supabase/functions/_shared/runner.test.ts
 M supabase/functions/_shared/runner.ts
 M supabase/functions/_shared/vault.ts
 M supabase/migrations/20261225110000_28_integrations.sql
 M supabase/migrations/20261225111000_09_alert_rules_platform.sql
 M supabase/migrations/20261225112000_14e_sync_cron.sql
 M supabase/tests/alerts/10_integration_stale.test.sql
 M supabase/tests/integrations/01_framework.test.sql
 M supabase/tests/rls/03_policy_shape_t04.test.sql
 M supabase/tests/rls/23_platform.test.sql
 M supabase/tests/rls/90_perf.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/e2e/f-integrations.spec.ts
 M web/src/app/(app)/admin/integrations/_components/ConnectionForm.tsx
 M web/src/app/(app)/admin/integrations/_components/SourceCard.tsx
 M web/src/app/(app)/admin/integrations/_lib/integrations.ts
 M web/src/app/(app)/admin/integrations/actions.test.ts
 M web/src/app/(app)/admin/integrations/actions.ts
 M web/src/app/(app)/admin/integrations/page.test.tsx
 M web/src/app/(app)/admin/integrations/page.tsx
 M web/src/app/(app)/admin/sync-runs/_components/RunsTable.tsx
 M web/src/app/(app)/admin/sync-runs/_lib/runs.ts
 M web/src/app/(app)/admin/sync-runs/page.test.tsx
 M web/src/app/(app)/admin/sync-runs/page.tsx
 M web/src/components/home/AdminHome.tsx
 M web/src/components/home/homes.test.tsx
?? web/src/app/(app)/admin/integrations/_lib/load.ts
?? web/src/app/(app)/admin/sync-runs/_lib/load.ts
```

---

# Round 3: the re-check (R-1 to R-5)

From 149d9c1. Not committed, nothing remote, no provider called, no `.env*` read, no local e2e. Database results are from the private `kdb-t01` (removed), not the real stack. Where round 2 describes the saved place, `up_to_date` or `catching_up`, this section replaces it.

**Shared functions:** none of `alerts.run`, `alerts.targets`, `alerts.targets_known`, `call_edge_function`, `schedule_kiganto_jobs`, `audit.excluded_tables` is touched. `can_read_record_content` is as in round 2.

## R3.1 What was fixed

| Point | Closed by |
|---|---|
| **R-1** one slow account keeps the others unread | Every run makes a round over all accounts. One that is not finished stays open with its own window and page, is not begun a second time, and goes on after the others with the time that is left. When one run is too short to ask everyone, the next asks the rest first. At most 10 stay open; the one read last gives up its place, never the longest unread |
| **R-1** and it looks good | Good is now a time: up to when **every** account was read. A slow or failing account holds it back. `last_ok_at`, `integration_stale` and `source_stale` go by it, not by the end of a run. `source_stale` is also true until everyone was read once. The page has a new state, "Not every account is read yet" (`integration_health().all_read`) |
| **R-2** `page_repeats` after a refused cursor | The cursors seen are forgotten when an account starts again |
| **R-3** lost days | Closed by the R-1 change, and checked: each account keeps the time it was last read up to, also after a rate limit, a failure or 20 days without access, and is next read from there. The others keep their short window. Test: a limit of 20 days, no day lost |
| **R-4** guide | docs/08 has the three additions (two jobs on one connection, more than 40 seconds of work, revoke on the registry function) and what changed here. Section 4 above points to docs/08 |
| **R-5** account box | Kiganto CRM and Finance Invoice: the database and the action refuse any value, and there is no box. `TODO(Q-07)`, `TODO(Q-08)` in the migration and in `_lib/integrations.ts` |

Also changed: `targetDone` gets `readTo`, which connectors write into `last_synced_at` instead of now; the code `catching_up` is gone; a saved place may have 40,000 characters; the alert says "No sync has read every account since ..." instead of "No sync has worked since ...".

## R3.2 Runner and SQL in one flow

**In the repository, in two halves that are held together:** `runner.test.ts` runs the 20-page case over 9 runs and compares what the runner reports with the list in `integrations/02_slow_account.test.sql`; that file plays the list against the real functions and checks page, `source_stale` and alert in every hour. CI needs `../../tests/integrations` in the `--allow-read` of the `_shared` step; that is in `ci.yml`.

**Really joined** (scratch script: real runner, store and SQL, a fake provider; times moved back between the runs). It ran before the change of the alert's words. "last good" is in hours or days before the run.

```
hourly, a has 20 pages of 14 s
run 0: partial time_limit | read abcdef, a 3 pages | connected last_good=none late=false all_read=false source_stale=true alert=none
run 3: partial time_limit | read abcdef, a 3 pages | connected last_good=none late=true all_read=false source_stale=true alert=open
run 6: ok - | read abcdef, a 2 pages | connected last_good=6 late=true all_read=true source_stale=true alert=open
run 8: partial time_limit | read abcdef, a 3 pages | connected last_good=8 late=true all_read=false source_stale=true alert=open

hourly, a has 90 pages of 2 s
run 0: partial time_limit | read abcdef, a 19 pages | connected last_good=none late=false all_read=false source_stale=true alert=none
run 4: ok - | read abcdef, a 14 pages | connected last_good=4 late=true all_read=true source_stale=true alert=open
run 8: partial time_limit | read abcdef, a 19 pages | connected last_good=8 late=true all_read=false source_stale=true alert=open

daily, a never ends (4 s a page)
run 4: partial time_limit | read abcdef, a 10 pages | connected last_good=none late=true all_read=false source_stale=true alert=open

hourly, a is no longer slow
run 0: ok - | read abcdef, a 2 pages | connected last_good=0 late=false all_read=true source_stale=false alert=none

rows with the token: 0
```

Runs left out here are like their neighbours: all of a to f in each, `source_stale=true` in each. The endless daily job is also tested over 30 runs in `runner.test.ts`, past the page limit.

## R3.3 Gates

```
kdb kdb-t01 ready: 81 migrations
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=116 tests=12101 failed_files=1
```

The one failure is the known stand-in gap. The suite ran on the final migrations and SQL tests.

```
function tests (Node shim)   33 passed, 0 failed (33 tests); strict tsc clean
spec/spec.py                 second run changes nothing
typecheck, lint, format      exit 0, 0, 0
web tests (admin, home, lib) Test Files 41 passed (41)   Tests 897 passed (897)
```

Not run: the full web suite, the build, real Deno and Playwright (CI), live providers.

**Mutants** (2, both caught):

| Mutant | Caught by |
|---|---|
| R-1: open accounts go before the others | `runner.test.ts`, 8 failures |
| Good up to the end of the run instead of up to when everyone was read | `02_slow_account`, 3 failures; `10_integration_stale`, 1 failure |

## R3.4 To know

- **One account can hold the whole connection back.** If one account keeps failing without an access status, the alert opens and every rule that uses `source_stale` waits, for all accounts of that provider. That is what "never good while accounts are unread" means. An account we lost access to (a `SyncError` with a status, HTTP 403) does not hold it back.
- **A job that needs more than one run for a round** shows "Not every account is read yet" after every run that did not finish one, and can be late by design when it runs too seldom. docs/08 says how often to run it.
- **Types must be regenerated:** `integration_health()` has the new column `all_read`. The web code passes the typecheck without it.
- **Shared files touched:** `spec/spec.py` and generated files (descriptions only, no column), `.github/workflows/ci.yml` (one read permission), docs/08.

```
 M .github/workflows/ci.yml
 M docs/05-data-model.generated.md
 M docs/08-integrations.md
 M orchestration/reports/P3-T01-build.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/functions/_shared/connector.ts
 M supabase/functions/_shared/fixtures/fixture_connector.ts
 M supabase/functions/_shared/runner.test.ts
 M supabase/functions/_shared/runner.ts
 M supabase/migrations/20261225110000_28_integrations.sql
 M supabase/migrations/20261225111000_09_alert_rules_platform.sql
 M supabase/tests/alerts/10_integration_stale.test.sql
 M supabase/tests/integrations/01_framework.test.sql
 M web/src/app/(app)/admin/integrations/_components/ConnectionForm.tsx
 M web/src/app/(app)/admin/integrations/_components/SourceCard.tsx
 M web/src/app/(app)/admin/integrations/_lib/integrations.ts
 M web/src/app/(app)/admin/integrations/actions.test.ts
 M web/src/app/(app)/admin/integrations/page.test.tsx
 M web/src/app/(app)/admin/sync-runs/_components/RunsTable.tsx
 M web/src/app/(app)/admin/sync-runs/page.test.tsx
?? supabase/tests/integrations/02_slow_account.test.sql
```

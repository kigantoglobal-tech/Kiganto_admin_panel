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

1. **Connector.** Copy the shape of `_shared/fixtures/fixture_connector.ts`: `window`, `listTargets`, `fetchPage`, `map`, `upsert`, and `targetDone` when a target has its own `last_synced_at`.
   - Use `ctx.call` for every request: https only, 15 seconds, no redirects. Pass a `classify` function for the provider's own error codes (Meta 190 is `new SyncError("auth", "graph.190")`).
   - Put `ctx.secret.reveal()` in a header, never in the URL. A JSON token (client id and refresh token) can be one Vault secret.
   - Return the cursor value as `next`, never the provider's "next" link: it often has the token in it, and the database refuses it.
   - Set `pauseMs` when the provider says the limit is near.
   - `upsert` is on the natural key: the same page twice must change nothing. After a dead run, a page can be read again.
   - `map` returns integer paise for money (G-08).
2. **Tests.** Record answers as fixtures, without tokens or real names (G-12, G-13), and run them through `runConnector` with a fake store, as `runner.test.ts` does.
3. **Function `sync-<name>`.** `Deno.serve((req) => handleSync(req, "sync-<name>", [connectors], { store: createSyncStore(db), fetch, live: liveFromEnv(env), log, cronSecret }))`. Add it to `supabase/config.jsonc` with `verify_jwt: false`, as `dispatch` has. One function can hold several jobs.
4. **Migration.** `private.sync_registry_<name>()` returns `(job, function_name, provider, cadence, cron, token)`, for example `('meta.insights.hourly', 'sync-meta', 'meta', 'hourly', '5 * * * *', 'vault')`. Cron is in UTC. Revoke execute from everyone. End with `select private.schedule_sync_jobs(true);`. Do not redefine `private.sync_jobs()`, `call_edge_function` or `schedule_kiganto_jobs`.
5. **Alert rules on the data.** Start with `where not alerts.source_stale('meta', p_now)`, and name the rule in the connector's `alertRules`.
6. **CI.** Add a `deno check` and `deno test` step for the function. Regenerate the web types if the migration adds columns or RPCs.

Two jobs on one connection never overlap: the second answers `busy` and runs at its next cron time. Give an hourly and a nightly job different minutes.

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

# P1-T07 security review (first review)

Reviewer: security-reviewer. Worktree `C:\Users\ADMIN\Downloads\admin_panel-p1-t07`, branch p1-t07, head b4fe9e0
(draft PR #21, base p1-foundation 0c18f4e). Read only: no code changed, nothing committed. Database evidence
comes from my own kdb (`kdb-t07s`). CI on b4fe9e0: attempt 1 failed one test (`rls/90_perf` #17, Talent);
attempt 2 passed every job (DB tests and e2e, web, spec and key guard, edge functions with real deno).

Scope: the security parts of P1-T07. These are the three new migrations (`20261224200000_07_hardening`,
`..201000_07_cron_signature`, `..202000_07_attachment_check`), `_shared/auth.ts`, `_shared/sniff.ts`,
`attachment-check/*`, the dispatch, digest and import function changes, `web/.../import-api.ts`,
`web/.../threads/data.ts`, the CI and config.jsonc changes, and the new pins (`config-schemas.test.ts`,
`triggers/t07_attach_and_config`). QA covers whether the 14 role files are correct.

## Verdict

No High findings. There are two Medium findings, both defence-in-depth, and seven Low or informational ones.
The cron signature, the attachment check and the import caps do what the plan row asks, and the gaps that
are left need a database login or a misconfiguration.

## Findings

### M-1 (Medium): 22 more tables keep a table-level INSERT grant, and 11 an UPDATE grant, that their RLS refuses (the notifications class)

The P1-T12 re-check item is done: `revoke insert on public.notifications from authenticated`, pinned in
`01_grants`. The same pattern is still on many other tables. On kdb-t07s, `authenticated` holds table-level
INSERT on these tables, although every INSERT policy on them is `with check (false)` (or there is none):

`access_grants, ad_campaigns, ad_creatives, ad_metrics_daily, ad_spend_intraday, alert_events, alert_rules,
alerts, client_reports, imports, kpi_definitions, kpi_measurements, monthly_deliverables, onboarding_items,
opportunity_stage_history, person_setup_steps, role_profiles, seo_metrics_daily, settings,
social_metrics_daily, sync_runs, work_sheet_rows`

It also holds UPDATE on these tables, although every UPDATE policy on them is `using (false)`:

`access_grants, ad_metrics_daily, ad_spend_intraday, alert_events, attachments, kpi_measurements,
seo_metrics_daily, social_metrics_daily, sync_runs, task_events, work_sheet_rows`

Today RLS refuses every one of these. But a single permissive policy added later, for example a reporting
task's `for all ... using (can_see_x)`, would open the write with no grant change to review. That is the
reason notifications was closed. `attachments` matters most here: column-level INSERT and UPDATE on
`checked_mime` are both granted (see L-1).

Fix (a later task, or P1-T07 round 2 if the architect wants it here): revoke INSERT or UPDATE from
`authenticated` on the tables above whose rows come only from definer RPCs or service jobs. Then extend the
`01_grants` pin to "no table-level write privilege where every policy for that command is false".

### M-2 (Medium): the exposed-schemas pin checks the local config only, not what production exposes

`web/src/lib/supabase/config-schemas.test.ts` parses `supabase/config.jsonc` and pins
`api.schemas = ["public", "graphql_public"]`, with `private` not in `extra_search_path`. That catches a
change made in the repository. It does not catch the hosted project. There, the exposed schemas are a
dashboard setting (Settings, API), which `config.jsonc` does not drive unless someone runs `config push`.
The risk is real because `authenticated` has USAGE on `private` (kdb: `has_schema_privilege('authenticated',
'private', 'USAGE') = t`), and `private` holds functions granted to `authenticated` (for example
`import_cell`, `column_guard_rules`). If someone exposed `private` in the dashboard, those functions would
become RPCs at once.

Fix: add a release-checklist line, or a CI or smoke check against the deployed API, that a request with
`Accept-Profile: private` (and `work`, `audit`, `threads`, `delivery`, `alerts`) gets PGRST106. Also
consider whether `authenticated` needs USAGE on `private` at all: invoker guards that call private helpers
do need it, so the alternative is to keep the helpers that browser-reachable code calls in a schema with no
grants for the Data API.

### L-1 (Low): `checked_mime` is kept out of the API by triggers and policies, not by grants

The design is sound, and I could not set the column as a user. `attachments_update` is `false` for
everyone, and `guard_attachment_insert` sets `new.checked_mime := null` for every `authenticated` insert.
`threads/12_attachment_check` pins both: an insert that forges `checked_mime` and an update of it. But
`authenticated` still holds column INSERT and UPDATE on `checked_mime`. Revoke them
(`revoke insert (checked_mime), update (checked_mime) on public.attachments from authenticated`, together
with M-1). Then a later trigger-order change or a permissive update policy cannot reopen it.

### L-2 (Low): a signed cron request can be replayed against the same function for about 60 seconds

Most of this is right:
- The HMAC is SHA-256, keyed with the Vault secret `kiganto_cron_secret`. The edge functions use the
  function secret `CRON_SECRET` (the same value, 32 characters or more, failing closed when unset or short).
- It signs `"<t>.<function name>"`, so a header made for `digest` fails on `dispatch`.
- The window is 60 s old and 30 s ahead.
- The check parses strictly (`^t=[0-9]{1,12},v1=[0-9a-f]{64}$`) and compares constant-time (both sides
  SHA-256 hashed, then XOR over 32 bytes).
- The old `x-cron-secret` header is refused (dispatch and digest tests).
- `private.cron_signature` and `call_edge_function` are owner-only (kdb: no EXECUTE for anon,
  authenticated or service_role).
- `delivery/01_cron` pins that the queued headers contain the signature and not the secret. It also checks
  a test vector shared with the TS side.

The body is not signed, and nothing stops a replay inside the window. A database role that can read
`net.http_request_queue` (PUBLIC on Supabase, but not reachable through the Data API, because `net` is not
exposed) could re-send the request to the same function within a minute. The impact is nil to low:
dispatch and digest ignore the body, and both claim their work in the database (`dispatch_claim`,
`digest_claim`: once per person per day), so a replay is an extra empty run. The secret is no longer in
the queue, and the cron job text holds only `call_edge_function('<name>')`, so `cron.job_run_details` has
no secret either. This is acceptable as built. If the window is ever widened, or a function starts
reading the body, add a nonce, or `body_sha256` to the signed string.

### L-3 (Low): revoke-sessions still accepts the long-lived secret itself in `x-cron-secret`

`revoke-sessions/handler.ts` keeps its P1-T06 route: `x-cron-secret == CRON_SECRET`. Its comment says
"nothing sets it today". Since P1-T12, CRON_SECRET has to be set as a project function secret for
dispatch and digest, so this route is live in production with the same value. No caller sends the secret
any more, so it is now hard to obtain. But anyone who has it can call revoke-sessions, which only ends the
sessions of exited people, so the action itself is harmless. Fix: move revoke-sessions to
`refuseUnlessCron(req, secret, "revoke-sessions")`, or drop the route (pg_cron never calls it), and
correct the comment.

### L-4 (Low): an attachment-check failure log line can carry the file name

The handler logs only the compared types on a mismatch, which is good. But the catch-all logs
`error.message`, and in `index.ts` `readHead` is a raw `fetch` to
`/storage/v1/object/authenticated/attachments/<path>`. A network failure in Deno throws
`TypeError: error sending request for url (<full url>)`, which contains the remark id and the person's
file name. That breaks the header comment's own rule ("never the path or the file name in the log line").
Fix: log `error.name`, or a fixed label for errors thrown by fetch.

### L-5 (Low): what sniffing covers

- It reads at most 1024 bytes: a `Range: bytes=0-1023` request, and `readAtMost` stops the stream even if
  Storage ignores Range. `redirect: "error"` is set, and so is a 15 s timeout on every outside call.
- A file can pass on its first bytes and differ after them. Examples are a PNG signature followed by HTML,
  any ZIP named `.docx`, or text with a non-text tail. Storage serves it with the checked type
  (`image/png`, the Office types or `text/plain`), never `text/html` or `image/svg+xml`. The bucket
  allowlist excludes both, and the app signs download links. That leaves no XSS path, but a malformed
  Office file could reach a reader's desktop app. This is the accepted L-2 scope; deep content scanning
  would be a separate task.
- When `APP_URL` is unset or invalid (not https), CORS falls back to allowing localhost origins rather
  than none. CORS is not the access control here (the JWT is), so this is informational. Treat the
  `APP_URL` deploy note as required.
- APP_URL is used only to compare the CORS origin and is never fetched. Every outside URL is built from
  the platform's `SUPABASE_URL` and a path that must match the strict `thread/<uuid>/<uuid>/<name>`
  pattern. That leaves no SSRF. A file named `..` would be normalised by the URL parser, but the read is
  done as the caller and finds nothing, so nothing can be removed.

### L-6 (Low): the proconfig pin skips three schemas that hold definer functions

`triggers/t07_attach_and_config` #6 pins that no function in `public, private, audit, work, auth_hooks`
sets `role` or `session_authorization` in `proconfig`. That is exactly what the plan row asks for, and the
check is correct (`~* '^role='`). But kdb lists three more schemas with project functions, and they are not
covered: `alerts` (42 functions), `delivery` (32) and `threads` (22). It also does not look at function
bodies (`SET ROLE`, `set_config('role', ...)`). I scanned both by hand on kdb-t07s: no function in any
project schema sets role in its body, so nothing is wrong today. Fix: make the list "every schema except
the system and extension ones", and add the body pattern.

### L-7 (Low, informational): seo_keywords.current_position can now be typed by the people who also own the KPI that reads it

O-12 widens one write. `seo_keywords.current_position` moves from `system` to the keyword's writers
(`can_edit_seo_site`), because the spec tags it `@integ.gsc/emp`. It feeds KPI SEO-04 (Team Lead). The
Team Lead already sets `target_position` (`@tl`), so they could already move that KPI, and this change adds
no new kind of reach. `last_checked_on` stays `system`, so a typed position can be told apart from a synced
one (no freshness date). The other O-12 change narrows a write: `ad_campaigns.priority` becomes Team Lead
only, so the DMH and the Employee are refused (`16_agency`). Neither change gives anyone rows they could not
already write. The builder notes that `seo_keywords.priority` and `target_position` (`@tl`) are still
unguarded: the DMH and the Employee can set them. That is a spec mismatch to route, not something this task
introduced.

## Items checked with no finding

- **Attachment check access.** The gateway checks the JWT (`verify_jwt: true`), and the handler requires
  `Bearer`. It reads the attachments row and the file's first bytes as the caller, through RLS and Storage
  RLS. It uses the service role for two writes only: `checked_mime` on that row, filtered by path,
  `mime = sniffed` and `checked_mime is null`; and removing the object that failed. The function cannot be
  used to read or delete someone else's file. A reader who is not the uploader cannot read an unchecked
  file (`can_read_thread_file` now needs `checked_mime = mime`), so `readHead` gets 404 and nothing is
  removed. A file already checked returns before any service-role call.
- **Upload-to-check race.** There is none to exploit. `storage.objects` has no update or delete policy for
  anyone, so an uploader cannot replace the bytes after the check (no upsert, move or overwrite). Until the
  check, only the uploader can read the file, and `thread_messages_21_attachment` refuses to attach it. A
  message's attachments cannot change on update. `{name, url}` links into `/storage/v1/` are refused, so an
  unchecked file cannot be shared through a signed URL attached as a link.
- **Failed files.** On a mismatch, the service role removes the object. The row stays, but it is
  unreadable to anyone but the uploader, cannot be attached and has no object behind it. If the check
  service is down, the file stays unchecked (fail closed) and the browser says so. Attachments made before
  this migration have `checked_mime` null and become unreadable for readers. That is fail-closed and there
  is no production data yet, but a go-live with real attachments would need a backfill run through the
  function.
- **Imports.**
  - The 4 MiB cap (`octet_length(p_rows::text) + octet_length(p_headers::text)`) and the 2,000-row cap
    are checked after the cheap lock and ownership steps, and before hashing, header mapping or any
    row work (L4 pins that nothing is recorded).
  - The edge function also caps the request body (`MAX_BODY_BYTES`, 4 MiB, streamed).
  - The 100-item list cap is checked before any item is converted (L1).
  - `query_canceled` is caught only around the row loop, and OTHERS never catches it. The rows written
    are undone, because the subtransaction rolls back, and the run is recorded `failed` (L5, L6).
  - A failed run cannot be abused. It touches only the caller's own import (`created_by = me` in the
    locking update). It frees nothing: the row is `import_not_open`, and a new attempt needs a new,
    rate-limited `import_start`. A deliberate cancel (`pg_cancel_backend` of one's own backend) gains
    nothing either.
  - `settle` adds `.eq("created_by", me)`, and `me` is the person resolved from the JWT. It was already
    compared with `row.created_by` before apply.
  - The VERCEL_ENV override rule: any non-empty `VERCEL_ENV` now ignores `KIGANTO_IMPORT_FUNCTION_URL`,
    whose value is in any case limited to http on localhost or 127.0.0.1.
- **O-1.** Only the docs and the generated README change, plus `IMPORT_LOADERS` in the spec, which is
  documentation only. `private.import_may_load` and every RLS policy are unchanged, so no right is
  added. The Portal Admin's uploads are still written as the Portal Admin through RLS, so the business
  sheets are refused row by row.
- **CI workflow.** The one new step runs `deno check` and `deno test --allow-read=.` for attachment-check.
  It has no secrets, no env, no network permission and no deploy. Nothing reaches production.
- **Keys.** `git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN"` on the diff finds only role
  names in SQL and comments, and the existing references in edge functions. The `web/` changes contain no
  key. The service role is used only in `supabase/functions/attachment-check/index.ts` (G-05).

## The CI one-off: `rls/90_perf` #17 (Talent), asked by the coordinator

- **Is it caused by P1-T07?** No. P1-T07 changes nothing that this test exercises:
  - `search_records`, the select policies of brands, tasks, people and opportunities, the `private.reach_*`
    sets and their indexes are all untouched;
  - none of the new migrations creates an index;
  - none of the new test files runs ANALYZE or VACUUM (ban_check and session_check mention ANALYZE in
    comments only);
  - every role file rolls back.

  On kdb-t07s I ran the file's fixture and printed the full per-function call map, as Talent, the AM and
  the DMH, for `'zzh hidden'` and for `'qqnomatchqq'`. For Talent the two maps are identical: 28
  `current_person_id`, 40 `person_has_access`, 17 `private.me`, one call to each `reach_*` set. The AM and
  the DMH match too. CI attempt 2 passed it on the same code. My `kdb.sh all` run passed it too (19/19), after
  all 14 role files.
- **Does the count depend on the planner?** Yes, in part. `pg_temp.calls` counts every user function in
  `pg_stat_xact_user_functions`, not only the InitPlan-level helpers. Some of them run once per row inside
  the non-inlined helpers' own queries, for example `auth_hooks.person_has_access` (40 calls). That number
  depends on the join order and the filter placement the planner picks inside those helpers, so it depends
  on `reltuples` and the statistics of the tables they read. Autovacuum and auto-analyze can change those
  in the middle of the test: earlier test files' rolled-back inserts leave dead tuples, ANALYZE's
  `reltuples` update is in place and survives a rollback, and a relcache invalidation replans the
  helpers' cached plans. The two searches run one after the other, so a plan change between them gives a
  difference that has nothing to do with the needle. A failure that happens once and then passes on
  unchanged code fits that.
- **Could the flake hide a real oracle?** Not directly. A real oracle, where the calls depend on whether
  hidden rows match, would show on every run, not on one. The structural guarantee is elsewhere: the
  search's `like` and `lower()` are not leakproof (kdb: `textlike` f, `lower` f), so Postgres evaluates the
  RLS quals before them on every scanned row, and no index can serve the `%...%` pattern. The risk is the
  other way round: a test that sometimes fails for no reason teaches people to re-run a real failure. For
  P1-T04q:
  - interleave the measurements (A, B, A, B) and fail only if A and B differ in both pairs;
  - or count only the statement-level helpers (`current_person_id`, `private.reach_*`, `my_role`);
  - or turn autovacuum off for the tables involved inside the transaction
    (`alter table ... set (autovacuum_enabled = false)`, which rolls back);
  - in every case, put the differing call map in the failure message, so that CI shows which function
    moved.

## Mutants (4, on kdb-t07s, each applied, then tested, then restored)

Each mutant replaced one line of text in the live function definition (`pg_get_functiondef`). I then ran
the files listed and re-applied the original. After the four mutants, all three files were green again
(132/132).

| Mutant | Files run | Result |
|---|---|---|
| M1: `guard_attachment_insert` no longer clears `checked_mime` (a signed-in insert could forge "checked") | threads/12, threads/06 | **caught**: 12 #4, #6, #7; 06 #8 |
| M2: `can_read_thread_file` without `checked_mime is not null and checked_mime = mime` (readers read unchecked files) | threads/12, threads/06 | **caught**: 12 #6, #9; 06 #9 |
| M3: `guard_message_attachments_checked` without the checked condition (an unchecked file can be attached) | threads/12, threads/06 | **caught**: 12 #7, #9; 06 #10, #21, #22 |
| M4: `import_rows` byte cap 4 MiB raised to 400 MiB | imports | **caught**: L4 (#93) |

## Gate output

`kdb.sh all` on a fresh `up` of b4fe9e0 (kdb-t07s, timeout 2700 s):
```
kdb kdb-t07s ready: 43 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t07
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
ok rls/90_perf.test.sql plan=19 ok=19 not_ok=0 errors=0
kdb summary: files=90 tests=10414 failed_files=1
```
The one failure is `auth/session_check` #10, the known stand-in gap named in AGENT_RULES. The other 89
files pass, `rls/90_perf` among them. `kdb-t07s` was removed afterwards (`kdb.sh down t07s`).

Probes (kdb-t07s, after the first `up`): the grant scan (M-1), schema USAGE (M-2), the column privileges
on `checked_mime` and the attachments policies and triggers (L-1), the privileges on cron_signature and
call_edge_function (L-2), the function-body scan for `set role` (L-6), and the leakproof flags and the
brands and tasks indexes (the 90_perf analysis). The queries are in
`C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t07s\probe1.sql` and `probe2.sql`.

No local e2e (speed rules). No secrets were printed or written.

PASS

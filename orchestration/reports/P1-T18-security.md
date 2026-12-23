# P1-T18 security review: imports backend

- **Reviewer:** security-reviewer
- **Branch:** `p1-t18`, head `6c3a23d`. Diff reviewed: `git diff 88a45d5...HEAD` (20 files).
- **Scope:** `supabase/functions/import/**`, `supabase/migrations/20261223100000_18_imports.sql`, the spec change on `people_private.person_id`, `web/src/types/database.ts`.
- **Read:** `.claude/agents/security-reviewer.md`, `CLAUDE.md`, BUILD_PLAN P1-T18, docs/04 §3, docs/07 §3 and §7, P1-T04 security R2-L3, and the build report.
- **Result:** no High findings. Two Low and five Info.

## How it was checked

- **Code read in full:**
  - `index.ts`, `handler.ts` and `csv.ts`;
  - the migration: `import_sheets`, `imports_bookkeeping`, `import_nk`, `import_columns`, `import_cell`, `import_ref`, `import_start` and `import_rows`;
  - the imports policies in `03_rls_platform.sql`.
- **Live probes:**
  - **Database:** a private scratch container (`public.ecr.aws/supabase/postgres:17.12.0.009`, `--rm`, no published port, random password never printed). I ran GoTrue v2.199.0's `auth migrate`, every migration in this worktree in order, then `seed/reference.sql` and `seed.sql`.
  - **Sign-in:** the probes used the pgTAP harness's `call_as` (`request.jwt.claims` plus `set local role authenticated`), inside one transaction that was rolled back.
  - **Shared stack:** not used. The lock was held by another session, and the scratch container was enough.
  - **Probe scripts:** `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t18probe.sql` and `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t18probe2.sql`.
- **Secrets scan:** `git diff 88a45d5...HEAD | grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|eyJ…"` found only the `service_role` grants and the `set local role service_role` in the test. Nothing under `web/` names the service role. `database.ts` gains only the three RPC signatures.

### Probe output (abridged, real)

```
P0 anon exec import_rows | f | anon import_start | f | auth usage private | t | auth create public | f
P0 definer/config | import_rows | f | {"search_path=public, pg_temp",statement_timeout=60s}   (all 8 functions: prosecdef = f, search_path pinned)
P1 direct insert x13 | 13
P1 import_start after 13 direct | {"ok": false, "limit": 12, "reason": "rate_limited", ...}
P2 direct apply | {"ok": true, "errors": [], "applied": true, "rows_ok": 1, "rows_error": 0, "rows_total": 1}
P2 people row written | 1
P2 bookkeeping after direct apply | validating |  |
P3c pii headers pp | {"ok": false, "errors": [{"column": "personal_email", "message": "is set by the system"}, {"column": "personal_phone", ...}, {"column": "date_of_birth", ...}, {"column": "emergency_contact", ...}]}
P3d pp minimal | {"ok": true, "applied": false, "rows_ok": 1, ...}        (person_work_email, documents_complete)
P3e people_private columns | person_id,personal_email,personal_phone,date_of_birth,emergency_contact,documents_complete,documents_due_on
P4 fin | sheet_not_allowed   P4 admin | ok   P4 founder | sheet_not_allowed   P4 tl | sheet_not_allowed
P4b admin pp rows | "you may not add this row: it is outside what your role may write"
P5 forge update | 42501 "imports.status validating to ready: the uploader only cancels ..."
P5 forge insert | 42501 "imports: status, rows_total, ... are written by the import function only"
P5 cancel then revive | 1 | 42501 "imports.status cancelled to validating ..."
P6 fin invoices refs | "no brands row with this id that you can see", "no contracts row with this id that you can see"
validate good row | {"ok": true, "applied": false, "rows_ok": 1}
after validate: audit delta | 1 | notif delta | 0 | people delta | 0      (the 1 audit row is the imports insert)
apply mixed | {"ok": false, "errors": [{"row": 3, "column": "role", "message": "people.role founder: needs the Founder or the Business Head (docs/04 §7)"}], "applied": false, "rows_ok": 1, "rows_error": 1}
after mixed apply: people delta | 0
list echo | {"column": "working_days", "message": "list item \"=HYPERLINK(1)\" must be a whole number"}
roles: authenticated {statement_timeout=8s}; anon {statement_timeout=3s}
unique indexes: payments | payments_pkey only
```

## What holds

### Service role (G-05, G-06)

- **Where it is used:** only in `claimForApply` and `record`, both on `.from("imports")` and both limited to the bookkeeping columns. The `bookkeeping()` function writes only the named fields.
- **The `id` it acts on is never one the caller merely chose:**
  - in validate, the id comes from `import_start`;
  - in apply, the import is first read through RLS as the caller, then checked for `created_by === me` and `status === "ready"`. The claim also filters `created_by = me` and `status = 'ready'`, so it is atomic.
- **What reaches a service-role write:** sheet names, column names and cell values never go into a filter or a key. Only `import_rows`' answer goes into the values, through `cleanProblem`.
- **Key handling:**
  - the key is read from the environment and never logged;
  - log lines carry the route, sheet, status and counts only;
  - thrown errors carry only SQLSTATEs or HTTP statuses;
  - no key appears in `web/`.

### Rights

- **No definer code:** all eight functions are `SECURITY INVOKER` (P0). Each sets `search_path` with `pg_temp` last.
- **Grants:**
  - `anon` cannot execute `import_rows` or `import_start`;
  - EXECUTE is revoked from PUBLIC and anon on every function;
  - `private` is not in the API's `schemas`;
  - `authenticated` has no CREATE on `public`.
- **Target rows are written by the uploader:** `current_user` is `authenticated`, so `guard_people` and RLS judge every row. For example, HR setting `role = founder` is refused for its row, and nothing is written (apply mixed).
- **Uploaders per sheet follow P1-T04 round 2:** Finance, the Founder and a Team Lead are refused `people_private`. The Portal Admin may start one, but its rows are refused by `people_private` RLS (P4, P4b).
- **The sheet rule is checked again at run time:** the no-op `update ... set sheet = sheet` re-applies `imports_update`'s rule with the caller's current role.

### Dynamic SQL

- **What gets interpolated:**
  - table names are `regclass` values (`%s`), from `to_regclass('public.' || quote_ident(sheet))`, and the sheet must be one of `import_sheets()`;
  - columns are `quote_ident` or `%I`, and come from the catalog, never from the header text;
  - types come from `regtype` or `format_type`;
  - every cell value is bound with `USING $1`.
- **What headers can do:** a header is only compared with `attname` and the derived names, never spliced in. I found no injection path through headers, cells, sheet names or `import_id`, which is typed uuid.

### Savepoints and rollback

- **Each row:**
  - every cell is converted in its own block;
  - every insert runs in its own block (a savepoint);
  - the outer block is undone by `KG000` unless the call is an apply and no row failed.
- **Uncaught errors:** `statement_timeout`, which is `query_canceled` and not caught by `others`, and deferred or commit errors abort the whole RPC.
- **Live:**
  - a clean validate left no people rows and no notifications;
  - an apply with one bad row wrote nothing.
- **Within one file:** later rows see earlier rows, so duplicates inside a file are caught.
- **Partial apply:** none is possible within one call.

### References

- **How they resolve:** through a plain SELECT under RLS. Hidden, missing and malformed values all give `no <table> row with this <key> that you can see` (P6; pgTAP F1 to F5).
- **Every single-column foreign key goes through `import_ref`,** and there are no composite foreign keys. So the RLS-blind foreign key check is never reached with an id the uploader cannot see.

### R2-L3 bookkeeping

- **A signed-in caller cannot write it:** inserting with a non-default status or counts, or updating to `ready` or `applied`, is refused (42501). An uploader may only cancel, and a cancelled import cannot be revived (P5).
- **Apply trusts nothing stored:** it needs `ready`, which only the service role writes. It then claims the import, re-checks every row, and records only the database's answer.

### Rate limit (endpoint path)

- **Counting:** under a per-person advisory transaction lock. In READ COMMITTED, the count runs in a new statement after the lock, so a parallel upload sees the rows already committed.
- **What counts:** `created_at` is stamped by the database. Cancelled imports still count.
- **Applies:** each apply consumes a `ready` import, so an apply can never be replayed through the endpoint.

### Parsing and limits

- **Limits:**
  - 4 MiB body, checked from the declared length and again while streaming;
  - 2,000,000 CSV characters;
  - 2,000 rows, enforced in TypeScript and again in SQL;
  - 500 stored problems;
  - a file name of at most 200 characters, last path segment only, with control characters removed.
- **CSV reader:** a strict RFC 4180 reader:
  - the BOM literal is the real U+FEFF (bytes `EF BB BF`);
  - CRLF, LF and CR all end a line;
  - a quote inside an unquoted value, text after a closing quote, and an unclosed quote are refused with their row;
  - it runs in linear time.
- **Money:** must match `^[0-9]{1,13}(\.[0-9]{1,2})?$`. It is then converted as `numeric * 100`, cast to `bigint`, so it is exact. The maximum is about 10^15 paise, far below the bigint limit, and no float is used.

### people_private (the `imp` flag)

- **Columns:** `person_id`, `personal_email`, `personal_phone`, `date_of_birth`, `emergency_contact`, `documents_complete` and `documents_due_on` (system). There is no salary, bank, PAN, Aadhaar or ID number column (G-07).
- **Who may import it:** only HR may write rows; others are refused at `import_start` or by RLS.
- **Masking marker:** the `imp` flag changes no column comment. The `[restricted personal data]` marker that audit masking reads is unchanged on the four pii columns.
- **What HR can import today:** HR can import `person_work_email` and `documents_complete` only. See I-1.

## Findings

### L-1 Low: the rate limit and the 60 s budget can be bypassed by calling PostgREST directly

- **Who:** HR, Finance and the Portal Admin. They are the only people `imports_insert` lets create an import.
- **Steps (P1 and P2):**
  1. `POST /rest/v1/imports` with any number of `{sheet, file_name}` rows. RLS allows it, and the trigger allows the default `validating` status. 13 were inserted in one go. The 12-per-10-minutes count lives only in `import_start`.
  2. `POST /rest/v1/rpc/import_rows` on any of the caller's `validating` imports, as often as wanted and in parallel. Each call may run 2,000 rows for up to 60 s, because the function-level `statement_timeout = 60s` overrides the role's 8 s.
- **Impact:** the per-user import limit in docs/07 §7 holds only for the endpoint.
  - One account can tie up PostgREST pool connections for 60 s per request.
  - It can hold row and unique-index locks for that long.
  - It can run up to 2,000 subtransactions per call.
  - That is enough to slow or block the app for everyone while it continues.
- **Bounds:** the data written is still limited by the caller's own rights (the builder's residual 6 is right on that point). This is defence weakened, not data exposure.
- **Fix:**
  - Enforce the budget in the database:
    - give the call budget to `import_rows` itself, for example a per-person count of runs in the same rolling window under the same advisory lock, kept in a private table that a narrow definer helper writes;
    - or make `import_rows` require a state that only the service role sets, such as an `applying` or `checking` status (spec enum), set just before the function calls it.
  - Then refuse direct inserts into `imports` (`with check (false)` for authenticated, with `import_start` writing through a definer helper), or move the count into the `imports_insert` check.

### L-2 Low: an apply can go unrecorded, and an unknown outcome cannot be resolved

- **Steps (P2):**
  - The uploader calls `import_rows(id, ..., true)` directly on an import in `validating`. That is any new import, or one left `validating` by the 502 path.
  - The rows are written. The imports row stays `validating`, with null counts and no `applied_at`.
  - The uploader can then cancel it, so `/admin/imports` shows `cancelled` for a file whose rows are in the database.
- **The 502 path:** the endpoint itself cannot double-apply, because the claim needs `ready` and validate always creates a new import.
  - But neither the function nor the user can tell whether the lost apply committed.
  - The message tells the user to check, then upload again.
  - On sheets without a natural unique key, a second upload duplicates every row. `payments` has only `payments_pkey`, so a lost answer on a payments import can lead to double-entered payments.
- **Not a forgery:** this is not R2-L3. Nothing can be made to look applied, and `audit_log` keeps the row inserts. But the imports log can understate what was applied.
- **Fix:**
  - On a successful apply, have `import_rows` mark the import in the same transaction, through a private definer helper that sets `applied`, `applied_at` and `rows_ok` from its own count. Then:
    - a direct apply is always recorded;
    - after a 502, the function can re-read the row and report `applied`, or `failed` with nothing written, instead of leaving it unknown.
  - With L-1's service-only `applying` state, a direct apply would not be possible at all.

### I-1 Info (functional, fail-closed): pii columns cannot be imported at all

- **Cause:** `import_columns` reads the filler with `'\[filled by: ([^\]]*)\]\s*$'`, which is anchored at the end of the comment. Every pii column's comment ends with `[restricted personal data]` after the filler, for example `'Personal address [filled by: hr] [restricted personal data]'`. So the regex finds no filler, and the column is refused as "is set by the system" (P3c).
- **Scope:** 15 columns. These include `people_private.personal_email`, `personal_phone`, `date_of_birth` and `emergency_contact`, `people_costs.monthly_cost`, `brand_contacts.email` and `phone`, and `opportunities.contact_email` and `contact_phone`.
- **Effect:** `people_private.csv` as generated fails validation on every file. The claim that HR can now import `people_private.csv` holds only for `person_work_email` and `documents_complete`.
- **Not a security finding:** this fails closed. But it blocks the acceptance criterion, and pgTAP has no case for it.
- **Fix:**
  - drop the `$` anchor, for example `'\[filled by: ([^\]]*)\]'`;
  - add a pgTAP case that validates a full `people_private.csv` row as HR;
  - keep the "Portal Admin refused by RLS" case.

### I-2 Info: unique-key "already exists" on rows the uploader cannot see (builder residual 8)

- **Confirmed:** this is Postgres's own unique check, and a direct insert gives the same answer.
- **When it applies:** RLS `WITH CHECK` runs before the index insert, so the oracle exists only where the uploader may insert a row but cannot see the row that conflicts. For HR on `people` and `people_private`, and Finance on `invoices`, those are tables they already read in full. Accepted.
- **Fix:** none needed now. If a future uploader role is given write access without read access, map 23505 to a neutral "cannot be added" message for that sheet.

### I-3 Info: echoed file content and formula injection

- **What is echoed back:**
  - header text, in `column`, for unknown or duplicate headers;
  - list items, up to 60 characters, in messages (`list item "=HYPERLINK(1)" ...`);
  - the uploader's own values, in guard messages (`people.role founder: ...`).
- **Who reads it:** these land in `imports.errors`, which the Founder, the Business Head and the Portal Admin can read.
- **What is not echoed:** no pii cell, because no pii column is a list, and no value from rows the uploader cannot see.
- **Stored values:** cell values starting with `=`, `+`, `-` or `@` are stored as they are. That is correct for storage.
- **Fix (frontend, P1-T18 UI, and any later CSV or XLSX export):**
  - render errors as text, which React does;
  - in any CSV download of errors or records, prefix cells starting with `=`, `+`, `-`, `@`, tab or CR with `'`.

### I-4 Info: the bookkeeping trigger exempts every role but `authenticated`

- **What:** `imports_bookkeeping` returns early for any `current_user` other than `authenticated`.
- **Today:** this is correct. The callers are the service role, postgres, and anon, which has no imports policy.
- **Later:** any future `SECURITY DEFINER` function that a signed-in user can reach and that updates `imports` would bypass it.
- **Fix:** keep a pin in `supabase/tests/imports` listing the functions that write `imports`, or check `auth.role()` or the JWT role claim as well.

### I-5 Info: up to 2,000 subtransactions per call

- **What:** each row's insert takes a subtransaction ID, so a 2,000-row call goes past the 64-entry cache for up to 60 s. Other sessions' snapshot checks are slower during that time (builder residual 9).
- **Risk:** low at this app's scale. It also feeds L-1.
- **Fix:** none needed now. If imports grow, check rows without savepoints first (a pre-validation pass) and use one savepoint per batch.

## Checklist

| Check | Result |
|---|---|
| New tables: RLS, policies, no delete policy | No new tables. A trigger was added to `imports` |
| Definer functions: search_path, no leaks | None. All invoker, with search_path pinned |
| Service role only for bookkeeping; never in `web/` (G-05) | Holds |
| No secrets in code, logs or reports (G-06) | Holds |
| Edge function checks the JWT first, times out outside calls, logs no personal data | Holds: `verify_jwt` on, `current_person_id` checked first, 15 s and 75 s timeouts, retries only on idempotent calls |
| Rows written with the uploader's rights (P1-T03 and P1-T04 guards) | Holds (live) |
| Uploaders per sheet (P1-T04 round 2) | Holds (live) |
| R2-L3: forged status, rows_*, errors or applied_at | Holds (live). Understated record: L-2 |
| Rate limit | Holds on the endpoint. Bypassed directly: L-1 |
| No card, bank, PAN or Aadhaar (G-07); pii masking marker | Holds |
| Money bigint paise, exact (G-08) | Holds |

PASS

## Round 2

- **Reviewer:** security-reviewer.
- **Branch:** `p1-t18`, head `3e00812`. Round 2 diff: `git diff 092c6e0 d9f2a67` (19 files). The merge `3e00812` adds no migration that sorts after `20261223100000_18_imports.sql`.
- **Read:** the migration diff in full (`import_start`, `import_record`, `import_may_load`, `import_file_hash`, `import_rows`, the `imports` and `people_costs` policies, `people_costs_hidden`); `handler.ts` and `index.ts` (`record` and `settle`); `spec/spec.py`; and the docs/04 diff.
- **Live probes:**
  - **Shared stack, lock period 12:01:30Z to 12:03:00Z.** I ran `supabase db reset` from this worktree (exit 0), then `t18r2probe.sql` as `postgres`, in one transaction that was rolled back. The probes signed in with `request.jwt.claims` and `set local role authenticated`.
  - **Private scratch container `t18sec-r2`.** It was built with the P1-T18 rebuild stubs, all 28 migrations and the seeds, and used for the follow-up probe `t18sec/p2b.sql`. It was removed with `docker rm -f`, and its password file was deleted.
  - **Scripts:** `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t18r2probe.sql` and `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t18sec\p2b.sql`.
- **Result:** no High or Medium findings. L-1 and L-2 are closed. There is one new Low, and five Info.

### Probe output (abridged, real)

```
A  import_start   prosecdef t {"search_path=public, pg_temp"} owner postgres  anon_x f auth_x t
   import_record  prosecdef t {"search_path=public, pg_temp"} owner postgres  anon_x f auth_x t svc_x f
   import_rows    prosecdef f {"search_path=public, pg_temp",statement_timeout=60s}
   import_may_load / import_file_hash: invoker, anon_x f;  public CREATE for authenticated: f
   imports_insert INSERT with_check false;  imports_update using created_by = me, check created_by = me and import_may_load(sheet)
   people_costs_select founder, business_head, finance, hr;  insert/update finance, hr
   people_costs.monthly_cost column SELECT f (INSERT t, UPDATE t);  people_costs_public security_invoker=true
   publications with people_costs/imports: 0 rows;  pg_graphql: not installed;  config.jsonc api schemas: public, graphql_public
C  import_start matrix (people_costs invoices payments people people_private brands):
   founder..talent (12 roles): sheet_not_allowed on all six
   hr:  people_costs=ok people=ok people_private=ok, others sheet_not_allowed
   fin: people_costs=ok invoices=ok payments=ok, others sheet_not_allowed
   admin: all ok (its people_costs rows are refused by RLS: pgTAP H6)
   signed out / unknown person: ERR 42501 import: sign in first;  'imports', 'audit_log': unknown_sheet
   direct insert (defaults, or created_by = Finance): ERR 42501 new row violates row-level security policy
   rows (scratch): people created_by ...011 role hr; invoices created_by ...013 role finance
D  HR PATCH file_sha256 / status ready / rows_total: ERR 42501;  created_by := Finance: stays ...011 (stamp_actor keeps the creator)
   Founder cancels HR's import: 0 rows
E  import_record as HR: Finance's import -> 42501; failed->ready -> 42501; validating->applied -> 42501
   own import validating->ready then ready->applied with forged counts: accepted (status applied, rows_total 9, sha 'forged')
F  import_rows on Finance's import / a random uuid / (Founder) on HR's: import_not_found (all three the same)
   check -> ready;  check again -> import_not_open;  apply with an edited row -> file_changed;  extra JSON key -> file_changed
   same file, keys reordered -> applied;  replay -> import_not_open (applied);  stored sha length 64
   cancel after applied -> ERR 42501
G  people_costs by role: rows / monthly_cost via view / base column / insert / update
   founder 2 2/2 42501 refused 0 | bh 2 2/2 42501 refused 0 | hr 2 2/2 42501 1 1 | fin 3 3/3 42501 1 1
   dmh, oh, hos, exec, ops, am, tl, emp, talent, admin: 0 0/0 42501 refused 0;  signed out: 0
   audit_log people_costs inserts (finance, hr, postgres): after.monthly_cost = "[masked]"
   audit_log people_costs rows readable: founder 4, bh 0, hr 0, fin 0, admin 0
H  one people.csv row, working_days list of N items, check only (HR):
   1000: 0.09 s   4000: 0.63 s   8000: 2.61 s   16000: 10.77 s
   session statement_timeout 3s, 64000 items: "canceling statement due to statement timeout", after 3.00 s
```

### What holds

**`import_start` (definer)**
- **Search path:** `search_path` is pinned to `public, pg_temp`. `pg_catalog` comes first implicitly, every table and helper is schema-qualified, and `authenticated` has no CREATE on `public`. No temp function can be picked up.
- **Grants:** EXECUTE is revoked from PUBLIC and anon. The service role may execute it, but it has no person, so it gets "sign in first".
- **Order of checks:** it refuses a caller with no person, then an unknown sheet, then a bad file name, then `private.import_may_load`, and only then takes the per-person advisory lock and counts against the rate limit. The 12-per-10-minutes count is read as the owner, so RLS cannot hide any of the caller's rows from it.
- **What it writes:** only `sheet`, `file_name` and `created_by` = `current_person_id()`, which comes from the verified JWT. The rest are defaults (`validating`, null counts, null `file_sha256`). No argument names a person.
- **Matrix:** the live matrix matches docs/04 §3 for all 14 roles.
- **Target tables:** they are never touched here.

**Target rows are still written with the uploader's rights.** `import_rows` stays invoker. Its only definer step is the bookkeeping call at the end. The Portal Admin's `people_costs` rows are refused by RLS (pgTAP H6), and so is an HR `people` row outside what HR may write (H, "you may not add this row").

**`private.import_record` (definer)**
- **Steps:** it allows only two steps, `validating` (never checked) to `ready` or `failed`, and `ready` to `applied` or `failed`.
- **Rows:** only the caller's own import, in the status the run found.
- **Columns:** only the bookkeeping columns.
- **Live:** other people's imports and every other step are refused.
- **Reach:** it is not reachable through the API (see I-8). Every value `import_rows` passes to it is computed by `import_rows`.

**Bookkeeping by a signed-in caller:**
- **Inserts:** no direct insert is possible.
- **Updates:** a PATCH may only cancel an import that is not applied, and `created_by` cannot be moved. An applied import cannot be cancelled (L-2).

**Run budget:**
- **Checks:** one per upload (`validating` with `rows_total` null).
- **Applies:** one per passing check (`ready`).
- **Concurrency:** one run at a time per person. A tried lock refuses a second run with `busy` and records nothing.
- **Same import twice:** a second run of the same import is serialised by the row lock, and then finds it no longer open.
- **What is left:** a run that is cancelled, see L-3.

**`file_sha256`**
- **Computed:** server-side in `import_rows`, as the SHA-256 of `jsonb [headers, rows]`. It is never taken from the client, and neither the trigger nor PostgREST lets a client write it.
- **Comparison:** jsonb text is canonical, so a reordered object is the same file and any edit or extra key is `file_changed`. SHA-256 collisions are not a practical concern.
- **Replay:** after an apply the import is `applied`, so a replay is `import_not_open`.
- **What it adds:** it binds the apply to what was checked. Every row is still checked again on apply.

**people_costs (user decision 2026-12-23)**
- **Reads:** rows are read by exactly the Founder, the Business Head, Finance and HR. `monthly_cost` is shown through `people_costs_public` to the same four.
- **Base table:** the base column is denied to everyone (no column SELECT).
- **Writes:** only Finance and HR insert and update. No other role gains anything.
- **Audit:** `audit_log` masks `monthly_cost` for HR's inserts too, and only the Founder reads those rows.
- **Elsewhere:** `people_costs` is in no publication.
- **Docs and spec:** docs/04 §3 (HR `RW¹`, the imports cells) and §6 match the policies. The spec `rls` text and `@finance/hr` match too.

**Spec column.** `imports.file_sha256` is declared as `text @sys`. The migration comment is `[filled by: sys]`, so it can never be an import column, and `00_spec_columns` is regenerated.

**Oracles:**
- **Other people's imports:** an import that belongs to someone else, a missing one, and one the caller cannot see all answer `import_not_found`. `import_not_open` and `file_changed` are given only for the caller's own import.
- **`import_start`:** its reasons say nothing about other people.
- **`import_record`:** its messages are fixed text.

### Round 1 findings

| Finding | Status |
|---|---|
| L-1 rate limit and budget bypass | Closed. There are no direct inserts, each run is tied to one upload's state, and there is one run per person at a time. Residual: L-3. |
| L-2 unrecorded apply | Closed. The outcome is recorded in the run's own transaction, an applied import cannot be cancelled, and `settle` reads the outcome back after a lost answer. |
| I-1 pii columns | Closed (anchor dropped; H1 to H5). |
| I-2, I-3, I-5 | Unchanged, and still accepted. I-5's cost is now bounded per person, but see L-3. |
| I-4 trigger exempts non-`authenticated` | Pinned: H13 lists exactly two definer writers. My catalog scan for definer functions that write `public.imports` found none other. |

### Findings

#### L-3 Low: a cancelled run records nothing and can be repeated, and list cells cost quadratic time

- **Steps:**
  1. A direct `rpc/import_rows` check is cancelled by the statement timeout. It rolls back whole and records nothing, so the import stays `validating`, never checked, and it can be run again at once, without end, one at a time per person.
  2. `private.import_cell` builds a list with `v_out := v_out || jsonb_build_array(...)` inside a per-item exception block (a subtransaction), which is O(n²).
  3. So one `working_days` cell of 16,000 items, about 32 KB, takes 10.8 s (8,000 items: 2.6 s).
- **Impact:** an HR, Finance or Portal Admin account can keep one database backend at full CPU, back to back, with a tiny body. Through the endpoint each attempt uses up an upload, recorded `failed`, so the rate limit bounds it there. Directly it is not bounded.
- **Bounds:** defence weakened. There is no data exposure.
- **Fix:** build lists in one pass, with no per-item exception block (for example `jsonb_agg` over `string_to_array`). Cap the items per list cell (for example 100) and the total `octet_length(p_rows::text)` (4 MiB) inside `import_rows`.

#### I-6 Info: `import_rows`' `statement_timeout = 60s` has no effect

- **Why:** the timer is armed when the statement starts, so the caller's 8 s (`authenticated` and `authenticator`) applies through PostgREST. Live: under a 3 s session timeout, the run was cancelled at 3.00 s.
- **Effects:**
  - Round 1 L-1's "60 s per call" was overstated.
  - A heavy 2,000-row file can fail its check at 8 s. That is a QA question.
- **Fix:** drop the setting and document 8 s as the per-run budget, or measure the 2,000-row worst case.

#### I-7 Info: `settle` writes with the service role, filtered by id only

- **Today:** this is safe, because `apply` first reads the import through RLS and checks `created_by === me`.
- **Fix:** add `.eq("created_by", me)` to `settle`, as `record` effectively has through `apply`'s checks.

#### I-8 Info: `private.import_record` can be executed by `authenticated`

- **Why it must be:** `import_rows` is invoker, so the grant is needed.
- **Risk:** with raw SQL, a caller could forge their own import from ready to applied with any counts (probe E).
- **Why that is not reachable:**
  - `private` is not in `api.schemas`;
  - pg_graphql is not installed;
  - no exposed function runs caller SQL.
- **Fix:** keep H14, and add a pin (test or CI check) that `private` stays out of `supabase/config.jsonc` `api.schemas`.

#### I-9 Info: docs and comments lag the HR decision

- **Where:**
  - the HR row in docs/04 §1 does not mention `people_costs`;
  - the header comments of the merged `02_rls_helpers` and `04_views` still name three roles (the builder noted this).
- **Fix:** add "`people_costs` (read and write, user decision 2026-12-23)" to the §1 HR line. Leave the merged files as they are.

### Checklist

| Check | Result |
|---|---|
| Definer functions: `search_path` pinned, owner, grants, no leaks | Holds (`import_start`, `import_record`, `people_costs_hidden`) |
| `import_start` applies the sheet rule and the rate limit itself, and creates rows only for the caller | Holds (live, 14 roles) |
| Target rows written with the uploader's rights | Holds |
| `import_record` cannot be reached to forge status, counts or `applied_at` | Holds through the API (I-8) |
| One check per upload; one run at a time | Holds. Cancelled runs: L-3 |
| `file_sha256` computed server-side, binds apply, no replay | Holds |
| people_costs: Founder, BH, Finance and HR only; `monthly_cost` hidden column and masked in audit | Holds (live) |
| docs/04 matches the policies; spec `imports.file_sha256` | Holds (I-9 is wording) |
| L-1, L-2 | Closed |
| New oracles in error messages | None |
| Secrets in the diff | None (`service_role` appears only in grants and comments) |

PASS

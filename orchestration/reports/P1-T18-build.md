# P1-T18 build report: imports (backend half)

Task: BUILD_PLAN P1-T18, backend half (`supabase/functions/import/**`, a new migration, pgTAP tests in
`supabase/tests/imports/`, the CI step). The frontend half (`/admin/imports`) is built next, against the
contract at the end of this report.

Worktree `admin_panel-p1-t18`, branch `p1-t18`, from `p1-foundation` at 88a45d5. No commits.

## Files

| Path | What |
|---|---|
| `supabase/migrations/20261223100000_18_imports.sql` | New migration: `public.import_start`, `public.import_rows`, `public.import_sheets`, the private helpers `import_columns`, `import_cell`, `import_ref`, `import_nk`, and the `imports_bookkeeping` trigger |
| `supabase/functions/import/index.ts` | Entry point: wires the handler to two Supabase clients (the caller's JWT; the service role for bookkeeping only) |
| `supabase/functions/import/handler.ts` | Routes, caller check, body limits, flows for validate and apply, outcomes |
| `supabase/functions/import/csv.ts` | RFC 4180 CSV reader, strict about damage, spreadsheet row numbers |
| `supabase/functions/import/templates.ts` | Generated: the 41 templates and their columns, from `templates/import` |
| `supabase/functions/import/templates.gen.ts` | Generator for `templates.ts` |
| `supabase/functions/import/{handler,csv,templates}.test.ts` | Deno tests, mocked, no network |
| `supabase/functions/import/deno.json` | Same imports as revoke-sessions |
| `supabase/tests/imports/imports.test.sql` | pgTAP |
| `.github/workflows/ci.yml` | `functions` job: a step for `import`, as for revoke-sessions |
| `web/src/types/database.ts` | Regenerated (`supabase gen types typescript --local`): adds `import_rows`, `import_sheets`, `import_start` |
| `orchestration/reports/P1-T18-build.md` | This report |

## Design

### The flow

1. **Validate** (`POST …/import/validate`, with the CSV text). The function:
   - checks the caller (`public.current_person_id()` with the caller's JWT);
   - calls `public.import_start(sheet, file_name)` **as the caller**. It applies the per-person rate limit and inserts the `imports` row. RLS `imports_insert` decides who may load which sheet (P1-T04 round 2);
   - parses the CSV and checks the header against the template;
   - calls `public.import_rows(id, headers, rows, apply => false)` **as the caller**. Every row is converted and inserted with the uploader's rights, each in its own savepoint, so RLS, the P1-T03/P1-T04 guards, constraints and triggers judge every row. At the end everything is rolled back;
   - records the result in the `imports` row with the **service role** (bookkeeping columns only): `ready`, or `failed` with `[{row, column, message}]`.
2. **Apply** (`POST …/import/apply`, with the import id and the same CSV again). The function:
   - reads the import as the caller (RLS);
   - requires the uploader, and status `ready`;
   - claims it with the service role (`ready -> validating`, conditional, so a second apply loses);
   - parses the file again and calls `import_rows(..., apply => true)` as the caller. Every row is checked again. If any row fails, nothing is written. If all pass, the RPC's single transaction commits them all;
   - records `applied` (with `applied_at`) or `failed`.

### Why the target rows can only be written with the uploader's rights

- `import_start` and `import_rows` are `SECURITY INVOKER`, and the function calls them with a client built from the anon key plus the caller's `Authorization` header. Inside, `current_user` is `authenticated` and `current_person_id()` is the uploader, so `guard_people` (`current_user = 'authenticated'`) and every policy apply.
- The service-role client appears twice in `index.ts`, both times on `.from("imports")`, writing status, counts, errors, `applied_at` and `updated_at` only. `templates.test.ts` reads `index.ts` and fails if the service client is used for anything else, or if `import_rows` is called through any client but the caller's.

### One transaction

- `import_rows` is one PostgREST RPC, so one transaction.
- Inside, the rows run in an outer `BEGIN … EXCEPTION` block, with each row's insert in an inner block (a savepoint).
- A row that fails is recorded with its row number, column and reason, and the loop goes on, so the file shows every problem at once.
- At the end, unless `p_apply` is true and no row failed, the function raises a private SQLSTATE (`KG000`) that the outer block catches. That undoes every trial insert, along with their audit rows, notifications and anything else the triggers wrote.
- Errors the blocks do not catch (a statement timeout, or the transaction failing at commit) fail the whole RPC, and PostgREST rolls it back.
- Rows may refer to earlier rows of the same file: they are inserted in file order, inside the same transaction.

### Bookkeeping (P1-T04 security R2-L3)

- The trigger `imports_bookkeeping` (BEFORE INSERT OR UPDATE on `imports`, for `authenticated` only) enforces two rules:
  - a signed-in caller cannot insert an import with any status but `validating`, or with counts, errors or `applied_at`;
  - an update may only move `status` to `cancelled` from `validating`, `ready` or `failed`. Every other column must stay as it is (`created_*` and `updated_*` are stamped by P1-T05b's `_stamp_actor` first).
- The service role (the function) and `postgres` are not bound.
- The apply job trusts nothing stored:
  - it needs status `ready`, which only the function writes;
  - it claims the import;
  - it checks every row of the file it is sent, with the uploader's rights;
  - the counts it records come from `import_rows`' answer, never from the stored row.
- `import_rows` itself never reads or writes the bookkeeping. It only requires status `validating`: the open state the function sets on upload and on claim.
- The trigger is not named `guard_*`, because `02_policy_shape` pins the exact P1-T03/P1-T04 guard list. It is pinned in `supabase/tests/imports/` instead (A4).

### Conversions

- **Header names** follow `spec/spec.py csv_header()`, read backwards from the catalog:
  - a column by its own name;
  - `<column>_inr` for a `bigint` money column;
  - `<base>_<natural key>` for a foreign key `<base>_id`, for example `manager_work_email` gives `manager_id` through `people.work_email`.
- **Natural keys** are the spec's `nk` values, in `private.import_nk`:
  - `people.work_email`; `brands.slug`;
  - `business_units`, `departments`, `opportunities`, `projects`, `sectors`, `services` and `studio_categories` by `code`;
  - every other target by `id` (`contract_id`, `invoice_id` and so on).
  - A foreign key column named in full that points to a table with a natural key (`growth_plans.prepared_by`) takes either the natural key or an id.
- **References** resolve with a plain `SELECT` as the caller, so only visible rows match.
  - Not visible, missing, an unreadable column, or a malformed value all give one message: `no <table> row with this <key> that you can see`. So the importer is no oracle (F1 to F5).
  - Foreign keys are only ever set to ids found this way, so the foreign key check (which ignores RLS) cannot be used as an oracle either.
- **Money:**
  - rupees match `^[0-9]{1,13}(\.[0-9]{1,2})?$`, then `(text::numeric * 100)::bigint`. This is exact, with no float;
  - sub-paise, signs, commas, symbols, exponents and 14+ digits are refused, never rounded (E1, E2).
  - Negative amounts are refused. Every money column in the templates is a fee, amount, budget or target.
- **Other types:**
  - dates `YYYY-MM-DD`, checked as real dates;
  - times `YYYY-MM-DD HH:MM` in IST, stored as UTC;
  - `true` or `false`;
  - lists split on `;`;
  - enums against their labels (the message lists them);
  - whole numbers and numerics, with the column's scale enforced (no silent rounding);
  - uuid; JSON.
- **Columns refused even in a direct RPC call:**
  - `id`, `created_*` and `updated_*`;
  - columns whose spec filler is only the system or an integration (`[filled by: sys]` in the column comment, for example `people.auth_user_id`);
  - columns the caller has no INSERT grant on.
- **The edge function** additionally refuses any header that is not in the sheet's template file (`templates.ts`, generated from `templates/import`, drift-tested).

### Limits and the rate limit (docs/07 §7)

- **Uploads:** at most 12 per person per rolling 10 minutes.
  - `import_start` counts the caller's `imports` rows created in the window, under a per-person advisory lock, so two requests at once cannot both pass.
  - `created_at` is stamped by the database (P1-T05b), and cancelled uploads count, so the limit cannot be dodged (C10, C11).
  - Refused: `429` with `Retry-After`.
- **Applies** need a `ready` import and consume it, so there are never more applies than uploads.
- **File size:** 2,000 data rows per file; 2,000,000 CSV characters; 4 MiB request body.
- **Errors:** 500 problems are stored, then a final "N more problems are not listed".
- **Time:** `import_rows` runs with `statement_timeout = 60s` (PostgREST applies function settings). The function waits 75 s for it.

## Contract for the frontend

### Calling the function

- **Base:** `${SUPABASE_URL}/functions/v1/import`.
- **Who calls it:** server code only (a Server Action or route handler in `web/`).
  - Send the signed-in user's own access token as `Authorization: Bearer <session.access_token>`, from `createServerClient`'s `auth.getSession()`, after `requireMe()`.
  - Also send `apikey: <publishable or anon key>`; the Supabase gateway wants it.
  - Never the service role key (G-05).
  - The function sends no CORS headers, so the browser does not call it directly.
- **Body:** JSON, UTF-8, at most 4 MiB. The CSV goes in as text, so the Server Action reads the uploaded `File` with `await file.text()`.
- **Every response** is JSON with `Cache-Control: no-store`.

| Route | Method | Request body | 200 response |
|---|---|---|---|
| `/import/templates` | GET | none | `{ sheets: [{ sheet, order, columns: string[], may_upload: boolean }], max_rows: 2000, max_csv_chars: 2000000 }`. 41 sheets in load order. `may_upload` mirrors RLS for display only (Portal Admin all; Finance `invoices`, `payments`; HR `people`, `people_private`) |
| `/import/validate` | POST | `{ sheet: string, file_name: string, csv: string }` | `{ import: Import }`, with status `ready` or `failed` |
| `/import/apply` | POST | `{ import_id: uuid, csv: string }`: the same file again | `{ import: Import }`, with status `applied` or `failed` |

```ts
type Import = {
  id: string;
  sheet: string;               // template name, e.g. "people"
  file_name: string;           // last path segment of what was sent
  status: "validating" | "ready" | "applied" | "failed" | "cancelled";
  rows_total: number | null;   // data rows in the file (blank rows not counted)
  rows_ok: number | null;      // rows that passed
  rows_error: number | null;   // rows with at least one problem
  errors: Problem[];           // [] when none
  applied_at: string | null;   // ISO UTC; show in Asia/Kolkata
  created_at: string;
};
type Problem = {
  row: number | null;          // spreadsheet row: 1 = header, 2 = first data row; null = the whole file
  column: string | null;       // CSV header name as in the template (e.g. "manager_work_email"); null = the whole row
  message: string;             // plain text, show as is
};
```

- **Problems:**
  - at most 500 are listed. Then one more entry, `{row: null, column: null, message: "N more problems are not listed"}`;
  - they are sorted by row, then by column order;
  - header problems use row 1.
- **`may_upload`** is a convenience: RLS decides, and a refused upload answers 403.

### Error responses (nothing was recorded unless it says so)

Shape: `{ error: string, message: string, ...extra }`. Show `message` as is.

| HTTP | `error` | When | Extra |
|---|---|---|---|
| 400 | `bad_request` | Body is not a JSON object, or a field is missing or not text, or `import_id` is not a uuid | |
| 400 | `unknown_sheet` | `sheet` is not one of the 41 templates | |
| 401 | `unauthorized` | No token, a bad or expired one, an ended session, or a person who has exited or is not linked. The gateway may answer 401 first, with its own body | |
| 403 | `sheet_not_allowed` | The caller's role may not load this sheet (validate) | |
| 403 | `not_uploader` | Apply by someone other than the uploader (the Founder, Business Head and Portal Admin can read others' imports) | |
| 404 | `import_not_found` | Apply: no such import that the caller can see | |
| 404 | `not_found` | Unknown route | |
| 405 | `method_not_allowed` | Wrong method (`Allow` header) | |
| 409 | `import_not_ready` | Apply on an import whose status is not `ready`, or that changed meanwhile | `status` |
| 413 | `file_too_large` | Body over 4 MiB or CSV over 2,000,000 characters | |
| 429 | `rate_limited` | More than 12 uploads by this person in 10 minutes | `retry_after_seconds`, plus a `Retry-After` header |
| 502 | `outcome_unknown` | Apply: the database did not answer, so it is not known whether the rows were written. The import stays `validating`, with one whole-file problem saying so | `import` |
| 503 | `try_again` | The session check could not run | |
| 500 | `internal` | Anything else | |

- File-level problems come back as a recorded `failed` import (HTTP 200), not as an HTTP error. These are a damaged CSV, an empty file, a missing header, unknown or duplicate columns, no data rows, and more than 2,000 rows.

### States and what the page offers

| Status | Meaning | Actions |
|---|---|---|
| `validating` | Just uploaded and being checked, or claimed for an apply. Also stays here after `outcome_unknown` | Cancel. If it is older than a few minutes, show it as "stalled" with its problem, if any |
| `ready` | Every row passed. `rows_ok` rows will be written | Apply (send the same file again); Cancel |
| `failed` | At least one problem; nothing was written | Show the problems table (row, column, message). Fix the file and upload it again: a failed import is never applied |
| `applied` | All rows were written in one transaction at `applied_at` | None |
| `cancelled` | Cancelled by its uploader | None |

- **Apply needs the file again.** The function does not keep files: keep the `File` in the page's state between validate and apply. If the page reloads, ask for the file again.
  - On apply every row is checked again against the data as it is then. A changed file, or data that changed meanwhile, ends in `failed` with nothing written.
- **Cancel** goes straight to PostgREST, as the user: `supabase.from("imports").update({ status: "cancelled" }).eq("id", id)`.
  - It is allowed for the uploader from `validating`, `ready` or `failed`.
  - Anything else is refused with 42501, as is any other change to an import row.
- **Listing:** `supabase.from("imports").select("id, sheet, file_name, status, rows_total, rows_ok, rows_error, errors, applied_at, created_at, created_by").order("created_at", { ascending: false })`.
  - RLS shows the caller's own imports, and every import to the Founder, the Business Head and the Portal Admin.
  - `created_by` is a person id. Show the name through `people`.
- **Templates:** offer each template's header as a download, built from `GET /import/templates` `columns`, or linked from `templates/import/<sheet>.csv` if the page ships them. Also show `templates/import/README.md`'s format notes: dates `YYYY-MM-DD`, times `YYYY-MM-DD HH:MM` in IST, money in rupees in `_inr` columns, `true`/`false`, lists separated by `;`, and references by email, slug or code.
- **Who sees the page** (docs/04 §3): Founder R, Business Head R, HR "import people", Finance "import billing", Portal Admin RW. Everyone else gets the no-access state.

## Results

### Acceptance (BUILD_PLAN P1-T18 and the brief), with where each is shown

| Check | Result | Evidence |
|---|---|---|
| people.csv with 1 bad row: row and column error, 0 rows written | PASS | Live §1 (`row 3, joined_on`, 0 written); pgTAP D1 to D5 |
| The fixed file applies, in one transaction | PASS | Live §2 (2 written, by HR, manager resolved); pgTAP D13 to D15 |
| HR: a role beyond employee, sales_exec and talent, or a manager outside H-1, is refused for that row and nothing is written | PASS | Live §3, also on apply after a clean validate; pgTAP D6 to D12 |
| Finance on people_costs is refused | PASS | Live §4 (403, no import row); pgTAP C4, C5 |
| Forged bookkeeping is ignored (R2-L3) | PASS | Live §5 (REST insert or patch refused with 42501; apply of a forged import gives 409; direct RPC writes no bookkeeping); pgTAP B1 to B9 |
| Per-user rate limit | PASS | Live §6 (12 × 200, the 13th 429 with `Retry-After`; another user is not limited); pgTAP C7 to C12 |
| References resolve among visible rows only, with no oracle | PASS | Live §6 errors (`brand_slug`); pgTAP F1 to F5 |
| Rupees to paise exactly | PASS | pgTAP E1, E2, E5, E6 (`35000.50` → `3500050`; sub-paise, signs and commas refused) |
| Target rows are written only with the uploader's rights | PASS | Design and the `templates.test.ts` source guard (mutation-checked); pgTAP A1, A3, G1 to G10 |
| Full `supabase test db` on a clean reset | PASS | 34 files, 4157 tests |
| `deno check` and Deno tests | PASS (Node shim and tsc; real Deno in CI) | 32/32; tsc exit 0 |
| Spec check: no diff | PASS | `python spec/spec.py`, then `git status` |
| Types regenerated; web typecheck, lint, format, unit tests | PASS | +9 lines; 525/525 |
| No dependency added (G-18) | Yes | `deno.json` has the same two imports as revoke-sessions |


### Deno tests and type check (no Deno here: Node shim and tsc)

Deno is not installed on this machine and cannot be fetched offline. "Nothing remote" rules out downloading it. As in P1-T06, the three test files ran under Node 26 through a small shim: `Deno.test`, `Deno.readTextFile` and `Deno.readDir`, with `@std/assert` mapped to an equivalent. `tsc` type-checked every file against Deno-style stubs and the real `@supabase/supabase-js` types (strict, `noEmit`). CI runs the real `deno check` and `deno test` (new step in the `functions` job).

```
$ node deno-shim/run.mjs . csv.test.ts handler.test.ts templates.test.ts
32 passed, 0 failed (32 tests)
$ node …/typescript/bin/tsc -p tsconfig.json
(no output) exit=0
```

The guards in `templates.test.ts` were checked by breaking a copy of the files on purpose:

```
# index.ts changed to call import_rows through asService()
FAIL templates.test.ts: index.ts: the service-role client touches the imports table only, and never import_rows
2 passed, 1 failed (3 tests)
# the migration's import_sheets() list changed
FAIL templates.test.ts: public.import_sheets() lists the same sheets in the same order
2 passed, 1 failed (3 tests)
```

### Spec check

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests
$ git status --porcelain --untracked-files=all
 M .github/workflows/ci.yml
?? orchestration/reports/P1-T18-build.md
?? supabase/functions/import/{csv.test.ts,csv.ts,deno.json,handler.test.ts,handler.ts,index.ts,templates.gen.ts,templates.test.ts,templates.ts}
?? supabase/migrations/20261223100000_18_imports.sql
?? supabase/tests/imports/imports.test.sql
```

There is no change under spec, docs/*.generated.md, templates, the seeds or supabase/tests/schema.

### Found while drafting, in a private scratch Postgres

While the shared stack was locked by another task, I built a throwaway container, `p1t18-scratch`. It is not the shared stack: it uses the same Postgres image and every migration and seed, with stand-ins for the storage, realtime and auth service tables. The final gates below ran on the shared stack.

- **Case-insensitive email references.**
  - `manager_work_email` given as `ISHA.test@…` was not found.
  - The cause: `import_ref`'s `search_path` did not include `extensions`, so `=` on `people.work_email` (citext) resolved to text equality.
  - Fixed by adding `extensions` to that function's path. Test F4 covers it.
- **2,000-row timing.** A people.csv of 2,000 rows as HR:
  - before: 20.2 s to validate and 22.0 s to apply. Each reference lookup costs about 3 ms under HR's RLS on `people`;
  - fix: `import_rows` now keeps the ids it has already found for each column and value in the call, capped at 1,000. Only found ids are kept, so a later row can still refer to an earlier row of the same file;
  - after: 9.1 s to validate and 8.6 s to apply.
  - The floor is the people triggers: a plain 2,000-row `INSERT … SELECT` into `people` as HR takes 6.2 s.
- **Does PostgREST apply the function's `statement_timeout`?** `authenticated` has `statement_timeout=8s`. I tested this with a private PostgREST (the stack's image, `postgrest:v16.8`) pointed at the scratch DB, using a JWT signed with a throwaway secret for HR. Both test functions are scratch-only and were never in the repo:
  ```
  p1t18_sleep_plain 500 8.010903s {"code":"57014",…,"message":"canceling statement due to statement timeout"}
  p1t18_sleep_set 200 10.012566s "1min"          <- same function with `set statement_timeout = '60s'`
  import_rows 2000 200 14.558778s                 <- the 2,000-row people.csv, validate, through PostgREST
  ```
  So the role's 8 s applies to ordinary calls, and `import_rows`' own 60 s replaces it.
- **Full suite in the scratch DB.** 4157 tests in 34 files: 4156 passed. The one failure is `auth/session_check` test 10 ("the session's refresh tokens went with it"). It comes from the scratch stand-in for `auth.refresh_tokens`, which has no cascade; the real auth schema has one. The real run is below.

### Shared stack, lock period 1 (04:57:04Z to 04:59:17Z): reset, imports pgTAP, types, live proof

I polled for the lock every 30 s from 02:46Z. It was held by `qa-tester P1-T04m` from 02:36Z to about 04:43Z, then by P1-T09 and P1-T04p, and I got it at 04:57Z.

```
$ dblock run <t> supabase db reset          (from admin_panel-p1-t18, branch p1-t18)
reset exit=0
$ dblock run <t> supabase test db supabase/tests/imports
/Users/ADMIN/Downloads/admin_panel-p1-t18/supabase/tests/imports/imports.test.sql .. ok
All tests successful.
Files=1, Tests=69,  1 wallclock secs
Result: PASS
$ dblock run <t> supabase gen types typescript --local > database.ts
gen exit=0 lines=5372
```

#### Live proof

**How it ran.**
- The edge function ran in its own edge-runtime container, `p1t18-edge`, on 127.0.0.1:54398. It used the stack's image (`edge-runtime:v1.82.0`), the stack's main service (copied from `supabase_edge_runtime_kiganto-os`) and the stack's env, on the stack's network, so `verify_jwt` was enforced exactly as `supabase functions serve` does. It served only `import`, from this worktree. The stack's own containers were not touched.
- Sign-in used real Auth users made through the admin API for the seeded HR, Finance and Portal Admin people, with `people.auth_user_id` linked, and real access tokens from `grant_type=password`.
- The CSVs are in `scratchpad/p1t18/live/`. They are fictional, with `p1t18.*@kigantoglobal.test` addresses.

Output, as printed by `proof.sh`. Its helper prints the HTTP code, the status, the counts and the first three problems:

```
signed in: HR, Finance, Portal Admin (password grant, people linked)
p1t18-edge up: rc=0
function ready: GET templates 200 after 2 tries

== 1. people.csv with 1 bad row (HR)
HTTP 200 failed total=2 ok=1 error=1 errors=[{"row": 3, "column": "joined_on", "message": "must be a date as YYYY-MM-DD"}]
people p1t18.* written: 0
apply the failed import: HTTP 409 {"error": "import_not_ready", "status": "failed", "message": "Only an import whose check passed, and that is not applied or cancelled, can be applied."}

== 2. the fixed file applies (HR)
HTTP 200 ready total=2 ok=2 error=0
people p1t18.* written after validate: 0
HTTP 200 applied total=2 ok=2 error=0 applied_at=set
people p1t18.* written after apply: 2
p1t18.one@kigantoglobal.test|employee|isha.test@kigantoglobal.test|{1,2,3,4,5,6}|t
p1t18.two@kigantoglobal.test|employee|isha.test@kigantoglobal.test|{1,2,3,4,5,6}|t
apply it again: HTTP 409 {"error": "import_not_ready", "status": "applied", ...}

== 3. HR beyond its rights: refused for that row, nothing written
role team_lead (row 2) + a good row: HTTP 200 failed total=2 ok=1 error=1 errors=[{"row": 2, "column": "role", "message": "people.role team_lead: needs the Founder or the Business Head (docs/04 §7)"}]
manager below HR (Talent): HTTP 200 failed total=1 ok=0 error=1 errors=[{"row": 2, "column": "manager_work_email", "message": "people.manager_id: the new manager must hold a managing post and must not be the caller or below the caller (docs/04 §4, §7)"}]
a good file: HTTP 200 ready total=1 ok=1 error=0
apply it with the row changed to team_lead (apply re-checks every row): HTTP 200 failed total=1 ok=0 error=1 errors=[{"row": 2, "column": "role", "message": "people.role team_lead: needs the Founder or the Business Head (docs/04 §7)"}]
people p1t18.* written: 2

== 3b. a 2,000-row people.csv validates within the limits (HR; nothing written)
validate: HTTP 200 ready total=2000 ok=2000 error=0
  took 13763 ms
people p1t18.big* written: 0

== 4. Finance on people_costs
HTTP 403 {"error": "sheet_not_allowed", "message": "Your role may not load this sheet."}
imports rows for people_costs: 0

== 5. forged bookkeeping is ignored
Finance inserts an import as applied (REST): HTTP 403 {"code":"42501",...,"message":"imports: status, rows_total, rows_ok, rows_error, errors and applied_at are written by the import function
Finance inserts an upload (REST, defaults): HTTP 201 [{"id":"4c27f399-…","sheet":"payments","file_name":"p.csv","status":"validating","rows_total":null,...
Finance marks it ready with counts (REST): HTTP 403 {"code":"42501",...,"message":"imports: only the import function changes an import; its uploader may only cancel it (P1-T18)"}
HR marks its failed import ready (REST): HTTP 403 {"code":"42501",...(same)}
HR marks its ready import applied (REST): HTTP 403 {"code":"42501",...(same)}
Finance applies its unchecked upload: HTTP 409 {"error": "import_not_ready", "status": "validating", ...}
HR applies its failed import with the fixed file: HTTP 409 {"error": "import_not_ready", "status": "failed", ...}
the import rows as stored: people:failed:1 people:applied:2 people:failed:1 people:failed:0 people:failed:0 people:ready:2000 payments:validating:-
direct RPC import_rows on Finance's upload, apply with a forged row count: HTTP 200 {"ok": false, "errors": [{"row": null, "column": null, "message": "the file has no rows"}], "applied": false, "rows_ok": 0, "rows_error": 0, "rows_total": 0}
  and its bookkeeping after that: validating - -

== 6. rate limit (Portal Admin, brand_links.csv: 12 per 10 minutes)
200 200 200 200 200 200 200 200 200 200 200 200
13th: HTTP 429 {"error": "rate_limited", "retry_after_seconds": 598, "message": "Too many uploads. Try again in 598 seconds."}
  retry-after: 598
HR is not limited by it: HTTP 200 failed total=1 ok=0 error=1 errors=[{"row": 2, "column": "manager_work_email", ...}]

== 7. callers
no token: 401
bad token: 401
anon key as the token: 401 {"error":"unauthorized","message":"Sign in again."}
GET templates as Finance, may_upload: 41 ['invoices', 'payments']

== function log (last lines)
[Info] [import] validate people: failed (2 rows, 1 with problems)
[Info] [import] validate people: ready (2 rows, 0 with problems)
[Info] [import] apply people: applied (2 rows, 0 with problems)
… (one line per call; no tokens, emails or cell values)
p1t18-edge removed
```

- **The proof script printed the wrong "first brand_links error".** That line read the HR reply instead. Here are the 12 Portal Admin uploads as stored:
  ```
  $ dblock run <t> psql: select count(*), distinct errors from imports where sheet = 'brand_links'
  12 brand_links imports, errors: [{"row": 2, "column": "brand_slug", "message": "no brands row with this slug that you can see"}]
  ```
- **The 2,000-row file through the whole path** (edge function, then PostgREST, then `import_rows`) took 13.8 s to validate. That is more than the role's 8 s, so the function's own `statement_timeout = 60s` was in force.

#### Types and web

`web/src/types/database.ts` was regenerated from the local stack after the reset. The only change is the three new functions:

```
$ diff web/src/types/database.ts <regenerated>
5206a5207,5215
> "import_rows":
> { Args: { "p_apply"?: boolean,"p_headers": (string)[],"p_import_id": string,"p_rows": Json }; Returns: Json
> "import_sheets":
> { Args: Record<PropertyKey, never>; Returns: (string)[]
> "import_start":
> { Args: { "p_file_name": string,"p_sheet": string }; Returns: Json
$ git diff --stat -- web/src/types/database.ts
 web/src/types/database.ts | 9 +++++++++
$ pnpm typecheck      -> next typegen && tsc --noEmit ... typecheck exit=0
$ pnpm lint           -> eslint (no findings)
$ pnpm format:check   -> All matched files use Prettier code style!
$ pnpm test           -> Test Files  34 passed (34)   Tests  525 passed (525)
```

`pnpm install --offline --frozen-lockfile` was run in the worktree's `web/`, which had no `node_modules`. It added no dependency and changed no lockfile.

### Shared stack, lock period 2 (05:15:53Z to 05:27:32Z): full suite on a clean reset

```
$ dblock run <t> supabase db reset
reset exit=0                                   (05:16:02Z)
$ dblock run <t> supabase test db              (05:16:43Z)
…/supabase/tests/imports/imports.test.sql ........... ok
…
All tests successful.
Files=34, Tests=4157, 644 wallclock secs ( 0.73 usr  0.14 sys +  0.66 cusr  0.77 csys =  2.30 CPU)
Result: PASS
test exit=0
```

That is p1-foundation's 4088 tests in 33 files, plus this task's 69 in one new file. All 34 files report `ok`, including `rls/02_policy_shape` (the guard pin is untouched), `rls/23_platform` (IM1), `rls/24_security_r2` and `rls/26_security_r3`, which exercise `imports`.

After the run, the scratch container `p1t18-scratch` and the edge container `p1t18-edge` were removed, along with the throwaway secret files. The lock was released.

## Decisions needed and residuals

1. **`people_private.csv` cannot be applied as generated.**
   - The spec's `people_private.person_id` has no `imp` flag, so the template has no person column (`personal_email, personal_phone, date_of_birth, emergency_contact, documents_complete`).
   - Every row is refused: `person_id` is NOT NULL and the file cannot fill it. By the error mapping, the problem reads `person_work_email: is required`. I did not run this live.
   - The fix is in the spec, which is not this task's path (G-01, G-03): add `imp` to `people_private.person_id`, then run `python spec/spec.py` (the header becomes `person_work_email,…`), then regenerate `templates.ts` with `templates.gen.ts`.
   - Nothing else changes: the database side reads the mapping from the catalog. The importer already accepts `person_work_email` in a direct call.
2. **Rate limit numbers.** docs/07 §7 names a per-user limit but no number. I chose 12 uploads per rolling 10 minutes per person (constants in `import_start`).
3. **Insert only.** An import adds rows. A row whose natural key already exists fails with `already exists: another row has the same <column>`. Updating existing records by CSV is not built.
4. **Negative money is refused.** No template money column is a signed amount. Credit notes are their own `kind` with a positive amount.
5. **Trigger name.** `imports_bookkeeping`, not `guard_*`, so that `02_policy_shape`'s exact guard list (P1-T03/P1-T04's test) stays untouched. It is pinned in the new test file instead. If the architect prefers `guard_imports`, that pin needs the new name added, which is another task's file.
6. **Residual: the endpoint rate limit is not the RPC's.**
   - `import_rows` can be called directly through PostgREST, again and again, on one's own open import.
   - Each call is bounded: 2,000 rows, 60 s, the caller's own rights, and an outcome that is always rolled back unless it is a clean apply.
   - It never writes the bookkeeping, so it cannot make an import look applied or ready.
   - A direct apply is the same as inserting those rows through PostgREST directly.
7. **Residual: an apply whose answer is lost.** If the database's answer to the apply never reaches the function (network failure or gateway timeout), the import stays `validating`, with a whole-file problem saying the outcome is unknown, and the function answers 502. It is never re-applied automatically.
8. **Residual: unique keys.** A row whose unique key (for example `work_email`) matches a row the uploader cannot see fails with "already exists". This is Postgres's own unique check, and a direct insert says the same. References and foreign keys do not leak this way (F1 to F5).
9. **Savepoints.** Each row that reaches its insert uses one subtransaction (at most 2,000 per call). This is fine for an occasional import. P1-T04p may want to know about it.
10. **`may_upload` in `GET /templates`** repeats the RLS rule for display only. RLS stays the authority.

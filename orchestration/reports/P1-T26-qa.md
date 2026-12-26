# P1-T26 QA (first review): the Account Manager sees the work on their brands

Reviewer: QA. Worktree `admin_panel-p1-t26`, branch p1-t26, head ffa3678 (PR #28). I diffed it against the P1-T25 merge parent c5f8f11 (15 files). Nothing remote was run, no `.env*` file was read, and the shared stack and its lock were not touched. I used my own database `kdb-t26q`, removed at the end. Local e2e was not run (speed rule 1). The verdict assumes CI on PR #28 is green; I did not read CI (nothing remote).

## Verdict

PASS. Every acceptance criterion holds, with evidence, and the function behaves correctly on a realistic week of data (section 2). No test was weakened, and no P1-T07 pin was touched.

Three things to fix in a small follow-up. None of them is a wrong behaviour today:

- **Q-1. The rpc call is not typed.** This answers the coordinator's question about the regenerated types: the call is now untyped, not properly typed.
- **Q-2. Two privacy rules have no pgTAP pin.** Two of my four mutants survived.
- **Q-3. Leave status is read from today for every day.** A person on leave now shows "No update due" on earlier days they actually missed.

## 1. Acceptance criteria

| Criterion | Evidence | Result |
|---|---|---|
| The AM sees the brand lines (person, day, task, hours) of every person on their own brands | pgTAP `rls/44` tests 7 to 11; probe section 2 (both brands, 3 people, a past member, a non-member who logged a line) | met |
| ... and nothing for other brands | pgTAP tests 23 to 28 (14-role matrix, another AM, Harish on Mira's brand, Head of Sales, Team Lead, nobody signed in); probe: Harish on the QA brands gets 42501, and Asha (an employee member) gets 42501 | met |
| Task status and history on the brand | already readable through `tasks_select` and `task_events_select`, pinned by tests 36 to 38; shown in `Tasks` with a ThreadBadge per task | met |
| The full daily update stays hidden (pgTAP per column) | tests 3 and 4 (output columns pinned; the body names no text column), 12 (no output value holds the fixture text), 30 to 35 (`daily_updates`, `_public`, `_status`, `daily_update_items`, policies); probe: `QASECRET` hits = 0 across 31 days of both brands | met |
| Employees, other AMs and Team Leads gain nothing new | matrix test 23; no policy changed (test 35) | met |
| P1-T07 generic pins unchanged | `git diff c5f8f11 HEAD -- supabase/tests` lists only `A rls/44_brand_work_lines.test.sql`; `01_grants`, `02_policy_shape`, `03_policy_shape_t04`, `00_search_path` and `00_spec_columns` pass unchanged in `all` | met |
| Brand page section with empty, error and no-access states | `BrandWork.tsx`: `EmptyState` for lines, members and tasks; `ErrorState` for a load error; `NoAccess` on 42501, without the form; component tests for each | met |
| e2e test | `web/e2e/f-brand-work.spec.ts`: typechecked (included by `tsconfig` `**/*.ts`), linted and format-checked; not run (speed rule 1, CI only) | written |

## 2. Probe on kdb (realistic data, rolled back)

Script: `scratchpad/t26q-probe.sql`.

**Setup.**
- People: a new AM (QA AM) who manages two new brands, and three employees:
  - Asha, current member of both brands;
  - Bilal, current member of brand one only;
  - Chitra, member of brand one until today−3 (a past member).
- The week is today−7 to today−1, with working days #1 (Dec 23) to #6 (Dec 17); Dec 20 is a Sunday.
- A holiday on Dec 22 (#2), for everyone.
- Approved leave for Chitra on Dec 18 (#5).
- Missing days: Asha #5 and #6; Bilal #4, #5 and #6; Chitra #3 and #4.
- Lines:
  - with hours, and one line without hours;
  - three lines of 0.33, 0.33 and 0.34 on one day (summing check);
  - one line with no brand (4 h);
  - a task on brand one ("QA shared task", KG-1042), logged to brand one (2.5 h) and to brand two (1.25 h);
  - Bilal, who is not on brand two, logs 2 h to it.

**Result for brand one, today−6 to today (QA AM).** Pasted, trimmed:

```
 Asha Q.   | 2026-12-18 | 5 | t | missing      |         |      
 Asha Q.   | 2026-12-19 | 4 | t | submitted    |         |              (submitted, no brand-one line)
 Asha Q.   | 2026-12-20 |   | t | not_due      |         |              (Sunday)
 Asha Q.   | 2026-12-21 | 3 | t | submitted    |         | 0.34 / 0.33 / 0.33
 Asha Q.   | 2026-12-22 | 2 | t | not_due      |         |              (holiday)
 Asha Q.   | 2026-12-23 | 1 | t | submitted    |         |              (the line without hours: line_id set, hours null)
 Asha Q.   | 2026-12-23 | 1 | t | submitted    | KG-1042 | 2.50
 Asha Q.   | 2026-12-24 |   | t | due          |         |              (today, before the cut-off)
 Chitra Q. | 2026-12-18 | 5 | t | not_due      |         |              (approved leave, reason not shown)
 Chitra Q. | 2026-12-19 | 4 | t | missing      |         |
 Chitra Q. | 2026-12-21 | 3 | t | missing      |         |              (last member day)
 Chitra Q. | 2026-12-22 | 2 | f | not_on_brand |         |              (after the membership ended; the UI hides it)
```

**Totals per person (today−7 to today).** These are sums of hours, never averages (G-11):

```
 Asha Q.   | 3.50 | 5 lines | 1 without hours | 2 missing days
 Bilal Q.  | 1.00 | 1 line  | 0               | 3 missing days
 Chitra Q. | 1.50 | 1 line  | 0               | 2 missing days   (her old day as a past member: Dec 17)
```

- 2.5 + 0.33 + 0.33 + 0.34 = 3.50. The line without hours counts as a line but is not added as 0.
- In the web model, `groupWork` sums integer hundredths (`toHundredths`), so totals never drift. "4.5 h in 3 lines · 1 line without hours" is pinned in `work.test.ts`.

**Brand two.**
- The shared task shows with its key and title ("KG-1042 QA shared task 1.25").
- Brand one's total does not include the 1.25 h, and brand two's does not include the 2.5 h.
- Bilal's Dec 21 line shows with `on_brand = f`. His other days on brand two are `not_on_brand` and carry no line, so his submissions there are not revealed.

**Other checks.**

| Check | Result |
|---|---|
| Range 31 days | 31 days returned |
| Range 32 days | 22023 |
| A future range | 0 rows |
| The last day returned is the IST today | `max_day = ist_today = 2026-12-24` |
| Session timezone UTC, America/Los_Angeles and Pacific/Kiritimati | identical md5 of the output, so days do not move with the session (G-09) |
| Founder | the same md5 as the AM |
| Default of the last 7 days, and a longer range cut to 31 | `pickRange`, pinned in `work.test.ts` ("defaults to the last 7 days, today included", "shortens a range over 31 days, keeping its end") |
| Days come from the IST clock | `istToday()`; SQL uses `work.local_date(now())` |

## 3. Mutants (4, one line each, on the riskiest rules; the original was restored and re-passed)

```
== A  "not on brand" checked after "sent"  (a non-member's submission would show)   ok=41 not_ok=0  SURVIVED
== B  membership end date ignored          (a past member's later days = member)    ok=41 not_ok=0  SURVIVED
== C  lines with no brand let in           (i.brand_id = b or i.brand_id is null)   ok=37 not_ok=4  killed
== D  cap 32 days                          (> 30 changed to > 31)                     ok=40 not_ok=1  killed
== restore: ok rls/44_brand_work_lines.test.sql plan=41 ok=41 not_ok=0
```

Mutants A and B were not killed by any test. My probe shows the shipped code behaves correctly on both: Chitra after her end date, and Bilal on brand two. This is finding Q-2.

## 4. UI review ("Work on this brand")

| Item | Finding |
|---|---|
| States | Empty: "No one on this brand in these dates", "No one is assigned yet", "No tasks on this brand yet". Error: `ErrorState`. No access: `NoAccess` and no form. Each is in the component tests. |
| G-10 | A missing day says "Update not submitted" (`MISSING_LABEL.update`), never 0. A line without hours says "Not given". The total says "lines, hours not given" when no hours are given. |
| Keyboard and names | DOM order is From, To, Show dates, then task links, `ThreadBadge` and `History` (`details`/`summary` with a focus ring). The inputs are wrapped in `<label>`. The form has `aria-label`. Each table has a `caption` (sr-only). The task history `ol` has an `aria-label`. Headings run h2, h3, h4. |
| G-14 | Sentence case throughout. No emoji. lucide icons with `aria-hidden`. |
| G-15 | A `ThreadBadge` (record type `task`, Go to the task) on every task row. None on the daily-update lines: the AM may not read `daily_update` remarks, which is correct. |
| 375 px | Read from the classes; not rendered (no local stack). The per-person tables have 3 columns, so they fit and task titles wrap. The members table has 5 columns inside `overflow-x-auto`, so it scrolls sideways. docs/09 says "tables become cards" on mobile, but most existing tables (TaskList, TeamBoard) do the same as this one. It is readable. Info only (Q-4). |
| Regression | `page.tsx` adds only `searchParams` and `<BrandWork>`. `BrandWork` returns `null` for every role except founder, business_head and account_manager, before any query, so the page is unchanged for other roles. The e2e test asserts that the employee sees no section. |
| e2e spec | It covers the AM path: one 2.5 h line, the missing day, the total text, no update text, no 3 h no-brand line, members with role, the tasks empty state, keyboard order and axe. It also covers no-access for the observer AM (with axe) and no section for the employee. Fixtures are fictional (`@kigantoglobal.test`). |

## 5. Findings

**Q-1 (Medium, easy fix): `brand_work_lines` is not typed at the call site.**
- The project's Supabase clients are created without the `Database` generic (`createServerClient(url, key, …)` in `web/src/lib/supabase/server.ts`). So `supabase.rpc(...)` returns `any`, and the regenerated `database.ts` entry is never applied.
- I proved it with a throw-away file, removed afterwards: `pnpm exec tsc --noEmit` exits 0 on both of these:
  - `const wrongA: { nope: boolean }[] = (await supabase.rpc("brand_work_lines", …)).data;`
  - `supabase.rpc("no_such_function_qa", { anything: 1 })`
- Removing the hand-typed cast therefore dropped the only typing. `lines: lines.data ?? []` is now `any` flowing into `WorkLineRow[]`.
- Fix in this task: give the rpc a typed result, for example `supabase.rpc(...).returns<WorkLineRow[]>()` or a typed local.
- Project-wide fix: `createServerClient<Database>` would make every query typed, but it belongs in a separate task because it will surface many errors elsewhere.

**Q-2 (Low, test gap): two rules of the decision are not pinned in `rls/44`.** Mutants A and B survived. Add two tests:
1. A non-member who submitted that day, with no line for the brand, stays `not_on_brand`, so their submission is not shown (build report decision 4).
2. A membership that ends inside the range: days after `to_date` are `not_on_brand`, and days up to it are `missing` or `submitted`. Today the only past member in the fixtures ended 60 days before the range, so the `spans` CTE never sees that membership.

**Q-3 (Low): `employment_status = 'on_leave'` turns every day in the range into `not_due`.**
- The status is the person's status today. Someone on leave now therefore shows "No update due" on earlier days they really missed.
- The same check exists for today's team status in `07_updates`. For past days, the approved `leave_requests` already decide through `daily_update_owed`.
- Suggestion: apply the `on_leave` test only when `c.d = v_today`, or drop it.

**Q-4 (Info): mobile tables.** See section 4. This needs no change for this task.

**Q-5 (Info): P1-T24 is a listed dependency but is not merged into p1-foundation yet.**
- The only overlap is docs/04: T24 adds footnotes ³ and ⁴, and this task adds ⁵, so they fit together.
- `brands/[slug]/page.tsx` is not changed by T24 at present.

## 6. Gates run (real output)

**pgTAP: `kdb.sh all` on a fresh `up` of ffa3678 (kdb results, not the shared stack).**

```
kdb kdb-t26q ready: 68 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t26
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=105 tests=11502 failed_files=1
```

The one failure is the known stand-in gap `auth/session_check` #10. The pins pass unchanged:

```
ok helpers/00_search_path.test.sql plan=9 ok=9
ok rls/01_grants.test.sql plan=35 ok=35
ok rls/02_policy_shape.test.sql plan=16 ok=16
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42
ok rls/15_work.test.sql plan=78 ok=78
ok rls/37_role_account_manager.test.sql plan=316 ok=316
ok rls/44_brand_work_lines.test.sql plan=41 ok=41
ok schema/00_spec_columns.test.sql plan=2507 ok=2507
```

`kdb-t26q` was removed afterwards (`removed kdb-t26q`).

**Web (`web/`).**

```
pnpm typecheck     EXIT 0
pnpm lint          EXIT 0
pnpm format:check  EXIT 0
pnpm test          Test Files 89 passed (89); Tests 1245 passed (1245)
pnpm build         EXIT 0; route ◐ /brands/[slug]
```

**Spec.**

```
$ python spec/spec.py
ok: 113 tables, 1587 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2507 schema tests
$ git status --short     (empty: no diff)
```

Not committed. The only file I wrote in the worktree is this report.

PASS

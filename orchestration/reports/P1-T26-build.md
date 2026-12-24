# P1-T26 build report: the Account Manager sees the work on their brands

Builder: backend + frontend. Worktree `admin_panel-p1-t26`, branch p1-t26, from p1-foundation 300e67c. Not committed. The shared Supabase stack was not touched (no lock taken, no e2e run locally, no `gen types`). pgTAP ran on the private `kdb-t26`, which has been removed. No `.env*` file was read. No secret appears in any file, log or this report. Fixtures are fictional (`@kigantoglobal.test`).

## Result

| Acceptance item | Where | Status |
|---|---|---|
| AM sees the brand lines (person, day, task, hours) of every person on their own brands | `public.brand_work_lines(p_brand_id, p_from, p_to)`, migration `20261224640000_26_brand_work_lines.sql` | built; pgTAP `rls/44_brand_work_lines` (41 tests) |
| ... and nothing for other brands | the function returns 42501 unless `is_top()` or `manages_brand(brand)` | pgTAP: another AM, Harish on Mira's brand, every other role → 42501 |
| Who is assigned (current and past, role, dates) | already readable: `brand_members_select` | confirmed by pgTAP (the ended membership is included); shown in the UI |
| Every task's status and history on the brand (matrix "S W") | already readable: `tasks_select` (delivery_brand → manages_brand), `task_events_select` | confirmed by pgTAP (all b1 tasks and events); shown in the UI. Nothing was missing, so no SQL was added for it |
| The full daily update stays hidden (per column) | `daily_updates*` / `daily_update_items` policies, grants and accessors **unchanged** | pgTAP: direct `completed` select 42501; 0 rows in `daily_updates`, `daily_updates_public` (any text column), `daily_update_status`, `daily_update_items`; the function's out columns pinned; its body names no text column; no value it returns holds the fixture text; no policy on the two tables mentions `manages_brand` or the function |
| Missing shows as missing (G-10) | status `missing` → "Update not submitted" | pgTAP: no update, and a draft only, both give `missing`, never 0 hours |
| Employees, other AMs, Team Leads, Sales gain nothing | 14-role matrix plus Mira | pgTAP |
| P1-T07 generic pins unchanged | no pin edited | `01_grants`, `02_policy_shape`, `03_policy_shape_t04`, `00_search_path`, `00_spec_columns`, `15_work`, `37_role_account_manager` all pass unchanged. A function (not a view) was chosen so the "sixteen `*_public` views" pin in `01_grants` stays as it is |
| Brand page section "Work on this brand" with empty, error, no-access states, keyboard, accessible names | `web/src/app/(app)/brands/_components/BrandWork.tsx` | built; 20 component tests + 16 model tests |
| e2e test | `web/e2e/f-brand-work.spec.ts` | written; typechecked, linted, formatted; **not run** (speed rule 1: CI only) |
| docs/04 | matrix "Daily updates" AM cell: `O W, brand lines⁵`; footnote ⁵ with the decision; §6 "Daily update content" row | done |

## 1. Changed files

New:
- `supabase/migrations/20261224640000_26_brand_work_lines.sql` (version from the range reserved for P1-T26).
- `supabase/tests/rls/44_brand_work_lines.test.sql` (41 tests).
- `web/src/app/(app)/brands/_components/BrandWork.tsx`, `BrandWork.test.tsx`.
- `web/src/app/(app)/brands/_lib/work.ts` (pure grouping, totals, range), `work.test.ts`, `work-data.ts` (reads as the signed-in user).
- `web/e2e/f-brand-work.spec.ts`.

Changed:
- `web/src/app/(app)/brands/[slug]/page.tsx`: +14 lines (searchParams, one `<BrandWork>` after the header, a `first()` helper). Kept small because P1-T24 (PR #26) also edits this page; a merge should be a trivial conflict at most.
- `docs/04-roles-permissions.md`: matrix cell, footnote ⁵, §6 row. I used ⁵ as suggested; this branch only has ¹ and ², so ³ and ⁴ are presumably coming from T24/T25. If they don't, renumbering is a one-character change.
- `spec/spec.py`: the `daily_update_items` rls note only (no table or column change). `python spec/spec.py` then regenerated `spec/schema.json` and `docs/05-data-model.generated.md`, which are outside the Writes column but are generated output of the spec edit. A re-run leaves no diff.

Not touched: LOG.md, BUILD_PLAN.md, QUESTIONS.md, `web/src/types/database.ts`.

## 2. Decisions

1. **The path is a definer function, not a view.** `brand_work_lines` reads `daily_updates` only for `person_id`, `work_date` and whether `submitted_at` is set. It reads `daily_update_items` only for id, task, brand and hours. Its output columns are `person_id, person_name, on_brand, day, status, line_id, task_id, task_key, task_title, task_hidden, hours`. It returns no update id, so the AM can't use it to reach the update's remarks.
2. **Who:** the brand's AM (`manages_brand`: role account_manager **and** `brands.account_manager_id`), the Founder and the Business Head. Everyone else gets 42501, which the UI shows as the no-access panel. Someone who is not signed in or has exited also gets 42501.
3. **Head of Sales: NO** (the default). The decision names the AM as the bridge to the brand. The Head of Sales follows brands commercially (docs/04 §1) and already reads their own line's updates. pgTAP pins this: the Head of Sales, though a member of b5, gets 42501.
4. **Statuses:** `submitted`, `missing`, `due` (today, before the cut-off), `not_due`, `not_on_brand`.
   - There is no "late" and no submitted time (decision: not `submitted_at`; `is_late` is derived from it).
   - Day off, holiday, approved leave, before joining or after exit, and `daily_update_required` off all collapse into `not_due` ("No update due"). The AM learns no update was owed, but not why. Leave is "O" for the AM in the matrix.
   - Only lines from **submitted** updates show. A draft's lines are hidden and that day reads "Update not submitted".
   - A day when someone was not a member and logged nothing to the brand is `not_on_brand`, even if they submitted that day, so a non-member's submission status is not revealed. The UI hides those days.
5. **People listed:** every `brand_members` row on the brand that overlaps the range (any role, past included), plus anyone who logged a line to the brand in the range.
6. **Task on a line:** the key and title show only if `can_see_task` passes for the caller. Otherwise `task_hidden = true` with no id, key or title, and the UI says "A task not shared with you". Can a line on brand X name a task on brand Y? Yes, `can_log_daily_item` allows it, so without this check a task off the AM's brands would leak.
7. **Range:** at most 31 days (22023 beyond that), days after today dropped. The UI defaults to the last 7 days, and a longer range is shortened to 31 with a status line.
8. **UI gate:** the section renders only for founder, business_head and account_manager (convenience; the database decides). Other roles see the brand page as before, and the database is not asked.
9. **ThreadBadge (G-15):** on every task row, as record type `task`. None on daily-update lines (the AM can't read `daily_update` remarks, by design) and none on member rows (members are not a thread record type). The brand header badge is unchanged.
10. **Hours** are summed in hundredths (numeric(4,2)) so totals never drift. Lines without hours are counted and named ("1 line without hours"), never added as 0.

## 3. Types (action for the coordinator)

`brand_work_lines` is a new RPC, so `web/src/types/database.ts` needs a regeneration (`supabase gen types typescript --local`). Until then, `work-data.ts` calls it through one hand-typed cast (`BrandWorkLinesRpc`), commented to drop after the regeneration. Typecheck passes either way.

## 4. Gates (real output)

pgTAP, new file on kdb (first run):
```
ok rls/44_brand_work_lines.test.sql plan=41 ok=41 not_ok=0 errors=0
kdb summary: files=1 tests=41 failed_files=0
```

Mutants (4, one line each, on the riskiest rules; all killed; the original was restored and re-passed):
```
== M1 no access check            (if false then)                      FAIL ok=34 not_ok=7  (matrix, HoS, TL, other AM ...)
== M2 draft lines shown          (drop "submitted_at is not null")    FAIL ok=38 not_ok=3
== M3 hidden task title          (t.title without the can_see_task)   FAIL ok=40 not_ok=1
== M4 widened to can_see_brand   (access = can_see_brand)             FAIL ok=37 not_ok=4
kdb summary: files=1 tests=41 failed_files=0   (after restore)
```

Full suite, `kdb.sh all` on a fresh `up` of the final tree (results from kdb, not the shared stack):
```
kdb kdb-t26 ready: 67 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t26
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=104 tests=11485 failed_files=1
```
The one failure is the known stand-in gap `auth/session_check.test.sql` #10. Every other file passes, including:
```
ok helpers/00_search_path.test.sql plan=9
ok rls/01_grants.test.sql plan=35
ok rls/02_policy_shape.test.sql plan=16
ok rls/03_policy_shape_t04.test.sql plan=42
ok rls/15_work.test.sql plan=78
ok rls/37_role_account_manager.test.sql plan=316
ok rls/44_brand_work_lines.test.sql plan=41
ok schema/00_spec_columns.test.sql plan=2507
ok triggers/work_updates.test.sql plan=87
```

Spec:
```
$ python spec/spec.py
ok: 113 tables, 1587 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2507 schema tests
```
A second run gives no further diff.

Web (`pnpm install --frozen-lockfile` done in `web/`):
```
$ pnpm typecheck   -> next typegen && tsc --noEmit ; Types generated successfully (exit 0, no errors)
$ pnpm lint        -> eslint (exit 0)
$ pnpm format:check -> All matched files use Prettier code style!
$ pnpm test        -> Test Files 89 passed (89); Tests 1244 passed (1244)
$ pnpm build       -> exit 0; route ◐ /brands/[slug]
```

e2e: `web/e2e/f-brand-work.spec.ts` was not run locally (speed rule 1). Its fixtures are its own (ids `e2e26000-...`): one brand, two AMs, one employee. It covers:
- the AM sees one 2.5 h line, "Update not submitted" on the missing day, and the total;
- the fixture's update text and the no-brand 3 h line are absent;
- members with role and dates; tasks in their empty state;
- keyboard order From → To → Show dates; axe;
- the observer AM gets the no-access panel (axe);
- the employee gets no section.

## 5. Open points

- Types regeneration (section 3).
- Minor merge with P1-T24 on `brands/[slug]/page.tsx` and on docs/04 footnote numbering.
- No TODO(Q-xx) added. No new dependency.

## 6. git status --short

```
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M spec/schema.json
 M spec/spec.py
 M web/src/app/(app)/brands/[slug]/page.tsx
?? supabase/migrations/20261224640000_26_brand_work_lines.sql
?? supabase/tests/rls/44_brand_work_lines.test.sql
?? web/e2e/f-brand-work.spec.ts
?? web/src/app/(app)/brands/_components/BrandWork.test.tsx
?? web/src/app/(app)/brands/_components/BrandWork.tsx
?? web/src/app/(app)/brands/_lib/
```
(plus this report, `orchestration/reports/P1-T26-build.md`)

## 7. CI fix round (run 51539773247 on ffa3678)

Started from ffa3678: types regenerated, the hand-typed cast removed.

1. **`f-brand-work.spec.ts` fixture SQL.**
   - The cause was `:'brand'` in a `union all` select, which resolved to text.
   - Every psql variable in the fixture inserts now has an explicit cast (`::uuid`, `::date`, `::text`, `::public.member_role`), and so do the hours (`::numeric`). This covers `addBrand`, `addUpdate` and `removeData`.
   - `removeData` now deletes the fixture's `daily_update_items` before their `daily_updates`.
2. **axe `scrollable-region-focusable` at 375 px (`n-threads.spec.ts:1035`).**
   - The only overflow container added in P1-T26 is the members table wrapper (`overflow-x-auto`).
   - It is now `role="region"`, `aria-label="People assigned to the brand, scrolls sideways"`, `tabIndex={0}`, with a focus-visible ring.
   - The per-person line tables and the task list have no overflow container.
   - A unit assertion pins the region.

Gates: typecheck exit 0; lint exit 0; format check "All matched files use Prettier code style!"; `pnpm test`: 89 files, 1245 tests passed; `pnpm build`: exit 0. e2e not run locally.

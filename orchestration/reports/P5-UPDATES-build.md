# P5 daily update lines build report

Branch p5-updates, 2026-12-27. Findings M-3 = S-4 and S-20 (audit-flows.md, audit-screens.md). Not committed.

## Findings, checked first

- **M-3 = S-4: true.** Nothing in web, functions or migrations wrote `daily_update_items`; the only reader was `public.brand_work_lines` (the brand's Work tab).
- **S-20: true for both.** The daily update and the weekly summary updated by id and said "Changes saved" without looking at the rows. The summary has several possible writers and no version; the daily update had none either (two tabs).

## Built

**Database** (`20261227110000_07g_daily_update_lines.sql`)
- `daily_update_items.removed_at` (spec first): a line taken off is kept (G-02). Two partial unique indexes: a task or a client once per update.
- Triggers: more than 0 and at most 24 hours a line (every writer), at most 24 hours a day (added up after the statement, with the update locked). Signed-in and service_role: a line names a task or a client; a line on a task goes to that task's client; only its hours change; one that was taken off stays off.
- Policy `daily_update_items_update`: with check is now "my own update". The task and client cannot change, so asking `can_log_daily_item` again only stopped the author from correcting or taking off a line of a client they have left. Insert and select policies are unchanged.
- `public.my_daily_update(day)` (invoker): update, lines, one version for both, and what may be chosen: tasks moved that day, open tasks, clients (`private.reach_delivery_brands`).
- `public.save_daily_update(day, content, submit, lines, seen)` (invoker): all or nothing; refuses an older form (detail `stale`), nothing written (42501), and names the task or client that is not allowed.
- `brand_work_lines`: patched in place, one line, leaves out the lines taken off.

**Web**
- Form: "Time per task or client (optional)". Tasks moved that day are one tap; the cursor goes to the hours. Errors stand at the line. Nothing is shown to somebody with no task and no client.
- The lines show where an update is read (the board's update panel); the Work tab shows them without a change.
- Both forms keep the version they were filled from (`useFilled`, "Load the new values"). They are sent from `onSubmit`, so React does not reset them.
- Weekly summary: writes only over the version it was filled from; no row written is a refusal (changed since, or no longer the Team Lead).

## Decisions

1. Hours stay optional (spec: "Hours on it (optional)"); not given is shown as "hours not given" (G-10). No note: the table has none.
2. There is no rule that closes a day for corrections. An update can be corrected at any time (the page opens 60 days back), so its lines can too. A day after today cannot be submitted, with lines or without.
3. The form offers the person's own tasks. The database rule is the one that was there: a task they can read.
4. The audit names "the person's page": `/people/[id]` shows no update text today, so there is nothing to add there.
5. No KPI, alert or view reads the lines (searched `pg_proc` and `pg_views` in the built database), so no number changes. BH-02, FND-07, TL-04 and EMP-04 read submission times only, which this does not touch.

## Outside my own files

- `web/src/lib/connection.ts`, `keep-typed.ts`, `once.ts`: byte copies from p5-round2 (rule 10), so the branch works alone and merges as the same files.
- `web/src/components/forms/refused-saves.test.tsx` (new props), `supabase/tests/rls/15_work.test.sql` (one insert named a task already in that update; now the client only).
- **Merge with p5-round2:** `DailyUpdateForm.tsx` and `WeeklySummaryForm.tsx` conflict where p5-offline wrapped `useActionState`. Take this branch's version: `_components/form-state.ts` calls `keepTyped(action, "harmless")`.
- `web/src/types/database.ts` is not changed; regenerate it (one column, two functions). Typecheck passes without.
- Reminder and cut-off times: not touched.

## Gates

pgTAP, all 190 files on a fresh `up` of the final migration, 3 parts at the same time:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
kdb summary: files=63 tests=5205 failed_files=1
FAIL rls/12_catalogue.test.sql plan=54 ok=33 not_ok=0 errors=35
kdb summary: files=64 tests=7806 failed_files=1
kdb summary: files=63 tests=5388 failed_files=0
```

`rls/12_catalogue` stopped on "deadlock detected" between the parts; alone:

```
ok rls/12_catalogue.test.sql plan=54 ok=54 not_ok=0 errors=0
ok triggers/daily_update_lines.test.sql plan=48 ok=48 not_ok=0 errors=0
```

`auth/session_check` #10 is the known gap of the stand-in.

Mutants (4), each inside the test's own transaction: version without the lines: 7 tests fail; removed lines in `brand_work_lines`: 2; hours of a task to another client: 1; no limit per day: 2.

Two real sessions, the second one saving while the first is not committed:

```
first save of the day in both tabs   A: saved   B: ERROR daily_updates: changed after the form was opened, DETAIL stale
both filled from the stored version  A: saved   B: ERROR daily_updates: changed after the form was opened, DETAIL stale
```

Web: typecheck exit 0, eslint exit 0, `prettier --check` "All matched files use Prettier code style!".

`pnpm test --maxWorkers=2`:

```
Test Files  232 passed (232)
Tests  3667 passed (3667)
exit 0
```

An earlier full run, before the last web changes and while databases were being built, had 8 failed tests of 3666 in files this branch does not touch; run again, 6 passed at once and the 2 that read the whole source tree passed with a longer time limit.

## Not verified

- No browser here: the new e2e step (`f-brand-work.spec.ts`, step 4: phone width, refusal, second tab, the Account Manager's view, axe) is linted and typechecked, not run.
- Speed of `my_daily_update` on the volume data (`supabase/perf`) was not measured.

## Files

```
 M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/09-ui-ux-spec.md
 M docs/training/employee.md
 M docs/training/everyone.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/rls/15_work.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/e2e/f-brand-work.spec.ts
 M web/src/app/(app)/updates/_components/DailyUpdateForm.tsx
 M web/src/app/(app)/updates/_components/UpdateView.tsx
 M web/src/app/(app)/updates/_components/WeeklySummaryForm.tsx
 M web/src/app/(app)/updates/_lib/data.ts
 M web/src/app/(app)/updates/_lib/errors.ts
 M web/src/app/(app)/updates/actions.ts
 M web/src/app/(app)/updates/page.tsx
 M web/src/app/(app)/updates/weekly/page.tsx
 M web/src/components/forms/refused-saves.test.tsx
?? orchestration/reports/P5-UPDATES-build.md
?? supabase/migrations/20261227110000_07g_daily_update_lines.sql
?? supabase/tests/triggers/daily_update_lines.test.sql
?? web/src/app/(app)/updates/_components/TimeLines.tsx
?? web/src/app/(app)/updates/_components/form-state.ts
?? web/src/app/(app)/updates/_components/forms.test.tsx
?? web/src/app/(app)/updates/_lib/lines.test.ts
?? web/src/app/(app)/updates/_lib/lines.ts
?? web/src/app/(app)/updates/actions.test.ts
?? web/src/lib/connection.ts
?? web/src/lib/keep-typed.ts
?? web/src/lib/once.ts
```

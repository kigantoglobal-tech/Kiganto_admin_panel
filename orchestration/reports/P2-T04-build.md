# P2-T04 build report, round 1: SOW lines and monthly deliverables (F6)

Branch p2-t04, from p2-t07 at 063f807. Not committed. **The browser test was written, typechecked and linted, but not
run** (CI runs it); its fixture SQL was tried on the private database. Nobody has looked at the pages in a browser.

## What was built

- `20261226110000_06_triggers_catalogue.sql`: columns, the version in force, opening a month and its job, counting,
  linking, the correction, what the pages read.
- `20261226111000_09_alert_rules_catalogue.sql`: the alert rule `deliverables_behind`.
- Web: the "This month" strip with the five months before (`brands/[slug]/_components/Deliverables*`), a "SOW line it
  delivers" field on New task, and a small form for it on the task page (`tasks/_components/TaskSowLine.tsx`).
- `docs/02` F6 and the job table.

**New columns** (spec first): `tasks.sow_item_id`, `content_items.sow_item_id` (only `studio_items` had one);
`monthly_deliverables.correction_qty`, `correction_note`, `corrected_by`, `corrected_at`.

## How it behaves

| Subject | Rule |
|---|---|
| Which lines a month has | Lines of a SOW version that is signed and in force on a day of that month, for an active or onboarding brand. A line taken off counts nowhere. |
| In force | From the later of its start and its signing, to its end or the day before the next signed version of the same deal takes over. |
| Mid-month start, end or replacement | `planned_qty` stays the full month's quantity. Only what is *due by now* is pro-rated: planned x working days in force so far / working days of the month. The old and new versions each keep their own row that month. |
| Signed or activated mid-month | The rows open at once, by trigger. The job (00:30 IST, every night, idempotent) catches what was missed and recounts this and last month. |
| Counting | Content `published`, studio items `delivered`, tasks `closed`, in the India month it happened. Two people finishing at once take turns. |
| Counted once | A post made from a studio item of the same line is one piece of work: the studio item counts. A *task* about the same piece cannot be recognised, because nothing connects them: link only one. |
| Moved to another brand | The link is taken off and the old brand's count drops. |
| Work on a line not planned that month | Shown as delivered, "not planned this month". |
| Correction | Only the Team Lead of the line's department, with a reason; it never brings the total below zero when saved; it stays when the count changes. |
| Alert | From the 16th at 10:00. Owner: the department's Team Lead if they can open the brand, else the Account Manager, then the Head of Sales, Business Head or Founder. After 1 working day the Account Manager; after 3 the Digital Marketing Head or Operations Head. |

## Output

```
kdb up t204 (fresh), then: kdb.sh all t204
  FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1     (#10, the known stand-in gap)
  kdb summary: files=120 tests=12664 failed_files=1

new files: triggers/deliverables 68 of 68, alerts/09_deliverables_rule 24 of 24
python spec/spec.py twice: ok: 114 tables, 1629 columns, 74 enums, 117 KPIs, 45 alert rules, ... no diff the second time
pnpm typecheck: passes      pnpm lint: exit 0      pnpm format:check: all files match
pnpm test:  Test Files 127 passed (127)   Tests 1820 passed (1820)
pnpm build: exit 0, compiled successfully
```

An earlier `all` failed in three more files that pinned the old rule (`rls/38`, `rls/qa_p1t04b_probes`,
`triggers/work_tasks`); they were updated and the run above is after that.

| Mutant | Result |
|---|---|
| A post counts beside its studio item | killed (1) |
| A line of another brand is accepted | killed (3) |
| The month is UTC's | killed (1) |
| A replaced version is still chased | killed (3) |

Two sessions closing two tasks of one line at once: delivered 2 with no row yet, 4 with the row there.
My first try at this probe showed no row at all: tasks closed by a job had no closing time. The database now fills it in.

## Acceptance

- "Counting from 3 kinds of linked work verified": pgTAP section 3, as signed-in people and as jobs.
- "F6 e2e": `web/e2e/f06-deliverables.spec.ts` (label e2e34, axe, 375 px) is **not verified until CI runs it**. The alert is
  not in it, because it depends on the day of the month; pgTAP covers it.

## Merge notes

1. **Studio (p3-t08).** Tried together in a scratch copy, in migration order, with Studio's seed: `studio_items` 163,
   `deliverables` 68, both alert rules (18, 24) and `rls/17_studio` 13, all pass. No change needed in the database.
   Its `loadSowLines` lists every line of the brand, also of drafts and lines taken off (the database refuses the last).
   Better: `rpc("sow_lines_to_link", { p_brand_id })`, as `tasks/_lib/data.ts` does.
2. **P2-T05 (onboarding)** fills `sows.brand_id`, which opens the month. So the clean-up in `f03-sales.spec.ts` and
   `f05-onboarding.spec.ts` must delete `monthly_deliverables` **before** `sow_items`, or the foreign key stops it.
3. **Alert rule count** is 30 here (`alerts/01`, `07`, `qa_p1t13_probes`). P2-T05, Studio and others add their own: add them up.
4. `private.column_guard_rules()` is re-created here (P1-T20's text, two rows changed). A later redefinition starts from this one.
   `alerts.run`, `alerts.targets*`, `private.schedule_kiganto_jobs` are not touched.
5. The job has its own function, `private.schedule_deliverables_job()`. It is scheduled by the migration only where
   `app.environment` is staging or production; otherwise run it once by hand there.
6. **Types must be regenerated**: 6 columns, `brand_deliverables`, `sow_lines_to_link`, `can_link_sow_item`.
7. The content calendar (not built) should offer `content_items.sow_item_id` the same way.

## Shared files touched

`brands/_components/BrandOverview.tsx` (+ test), `brands/[slug]/page.tsx` (`?line=`), `tasks/actions.ts`, `tasks/_lib/data.ts`,
`errors.ts`, `schema.ts`, `tasks/_shared/alert-badges.ts` (one record type; p4-t06 edits it too), `tasks/new/page.tsx`,
`tasks/[key]/page.tsx`, `tasks/_components/NewTaskForm.tsx`, `docs/02`, `spec/spec.py`. Tests of other tasks: `alerts/01`, `07`,
`qa_p1t13_probes`, `rls/12`, `27`, `29`, `30` to `43` (the correction instead of typing the count), `qa_p1t04b_probes`,
`triggers/work_tasks`. All of these are outside the paths the BUILD_PLAN row lists.

## For the user to decide or know

1. **A brand on notice gets no new month**, as the task says ("active or onboarding"). Its work is usually still owed until
   the last day, so you may want notice included. One word in `deliverables.lines_of` and one in `deliverables.standing`.
2. **Escalation.** The spec named the Operations Head. An Operations Head who cannot open an Agency brand would get an alert
   they cannot use, so it goes to whichever head runs that department (as for client issues). The spec text says so now. The 1 and
   3 working days are mine.
3. **Who corrects:** only the Team Lead. The Business Head and Founder follow with P2-T11.
4. Someone with an unlinked task sees "Not linked"; nothing reminds people to link work, so an unlinked piece makes a line look behind.

## Not done

- `/brands` list column "this month's delivery" and the Account Manager's home tile (docs/09, docs/04 §2): not in this task's row.
- A SOW without a deal: versions are numbered across all brands, because the existing unique key treats "no deal" as one deal. It
  works, and the page shows no version number. Left as it was.
- LOG.md and BUILD_PLAN.md are the coordinator's.
- TODO(Q-xx): none.

## git status --short

```
 M docs/02-system-design-flows.md
 M docs/03a-alert-rules.generated.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M spec/alert_rules.json
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/rls/12_catalogue.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/rls/29_column_guards.test.sql
 M supabase/tests/rls/30_role_founder.test.sql
 M supabase/tests/rls/31_role_business_head.test.sql
 M supabase/tests/rls/32_role_digital_marketing_head.test.sql
 M supabase/tests/rls/33_role_operations_head.test.sql
 M supabase/tests/rls/34_role_sales_head.test.sql
 M supabase/tests/rls/35_role_sales_exec.test.sql
 M supabase/tests/rls/36_role_sales_ops.test.sql
 M supabase/tests/rls/37_role_account_manager.test.sql
 M supabase/tests/rls/38_role_team_lead.test.sql
 M supabase/tests/rls/39_role_employee.test.sql
 M supabase/tests/rls/40_role_hr.test.sql
 M supabase/tests/rls/41_role_talent.test.sql
 M supabase/tests/rls/42_role_finance.test.sql
 M supabase/tests/rls/43_role_portal_admin.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/triggers/work_tasks.test.sql
 M web/src/app/(app)/brands/[slug]/page.tsx
 M web/src/app/(app)/brands/_components/BrandOverview.test.tsx
 M web/src/app/(app)/brands/_components/BrandOverview.tsx
 M web/src/app/(app)/tasks/[key]/page.tsx
 M web/src/app/(app)/tasks/_components/NewTaskForm.tsx
 M web/src/app/(app)/tasks/_lib/data.ts
 M web/src/app/(app)/tasks/_lib/errors.ts
 M web/src/app/(app)/tasks/_lib/schema.ts
 M web/src/app/(app)/tasks/_shared/alert-badges.ts
 M web/src/app/(app)/tasks/actions.ts
 M web/src/app/(app)/tasks/new/page.tsx
?? orchestration/reports/P2-T04-build.md
?? supabase/migrations/20261226110000_06_triggers_catalogue.sql
?? supabase/migrations/20261226111000_09_alert_rules_catalogue.sql
?? supabase/tests/alerts/09_deliverables_rule.test.sql
?? supabase/tests/triggers/deliverables.test.sql
?? web/e2e/f06-deliverables.spec.ts
?? web/src/app/(app)/brands/[slug]/_components/Deliverables.test.tsx
?? web/src/app/(app)/brands/[slug]/_components/Deliverables.tsx
?? web/src/app/(app)/brands/[slug]/_components/DeliverablesActions.test.ts
?? web/src/app/(app)/brands/[slug]/_components/DeliverablesActions.ts
?? web/src/app/(app)/brands/[slug]/_components/DeliverablesData.ts
?? web/src/app/(app)/brands/[slug]/_components/DeliverablesForms.test.tsx
?? web/src/app/(app)/brands/[slug]/_components/DeliverablesForms.tsx
?? web/src/app/(app)/brands/[slug]/_components/DeliverablesModel.test.ts
?? web/src/app/(app)/brands/[slug]/_components/DeliverablesModel.ts
?? web/src/app/(app)/tasks/_components/TaskSowLine.test.tsx
?? web/src/app/(app)/tasks/_components/TaskSowLine.tsx
?? web/src/app/(app)/tasks/actions.test.ts
```

# Round 2 (after the combined review)

Started from b40c32c. The two migrations were changed in place. Where round 1 above says otherwise, this section wins:
several posts from one studio item, brands on notice, who can correct, and the note on `column_guard_rules()`.

| Point | What was done | Test that covers it |
|---|---|---|
| S-1 | New `can_correct_deliverable(line, brand, month)`: the lead of the line's own department, else of its service's. Used by the update policy and by `can_correct`. The Account Manager now gets 0 rows instead of 42501. | `deliverables` "S-1": two leads, three lines |
| S-2 | `can_link_sow_item` needs a signed (or replaced) SOW; the brand page compares the row's brand with the SOW's. | "S-2", twice |
| Q-1 | `service_role` may execute `can_link_sow_item`. | "Q-1": 4 plain writes, and another brand's line refused |
| Q-2 | A version that is not in force on any day of this month loses its plan; the page leaves out a line with no plan and nothing done. | section 7, both cases |
| Q-3 | As decided: per studio item the greater of 1 and its posts, earliest dates first. Saving locks the line, not the month, because a post can change in which month its item counts. | section 3, six checks |
| S-4 | A correction only for this month and the one before; the page offers no other. | "S-4" |
| Q-4 | Work taken back loses its time; finished again it counts in the month it was finished again. P3-T05 does the same for posts. | "taken back and finished again" |
| Q-5 | The line says how many finished pieces have no date and are not counted. | "finished work without a date", 2 web tests |
| Q-6 | Paused days are not due. A small private table `deliverables.brand_stops` keeps them from the day a brand is marked; the page says so. Pauses from before this migration are not known. | section 7, "Q-6" |
| Q-7 | "runs from ... to" and "runs until" while a period is not over. | `DeliverablesModel.test` |
| Q-8 | Both task forms say when the lines could not be loaded. | `TaskSowLine.test` (New task); the sentence on the task page has no test |
| Q-9 | This month's lines are `h3`, earlier ones `h4`; a missing count reads "Not counted yet". | `Deliverables.test`, `DeliverablesModel.test` |
| Q-10 | Saved through `correct_deliverable()`, so the long texts are in the body, not in the address. | `deliverables` (Hindi text), `DeliverablesActions.test` |
| Notice | Months and alerts go on until the last day, which also caps what is due. | sections 1 and 7, and 3 checks in the alert file |
| Guard list | `private.column_guard_rules()` is changed in place (P3-T02's do-block); it stops if a line is not found. No other shared function is replaced. | `rls/27`, and the trial merge below |
| S-3, `AdminHome.tsx` | left, as told | |

F6 in `docs/02` says all of this.

**My reading of "last day", please confirm.** Running means `active` or `paused`. If one running contract has no end, there is no last
day. If none runs any more, the latest end of the *ended* contracts counts: otherwise marking the contract as ended would open
the months again. A term in months without an end date does not count as an end.

## Output

```
kdb (fresh, final migrations), 72 files: rls/, alerts/, schema/, triggers of deliverables, sales, tasks, brands,
client issues and audit, and delivery/01_cron:
  kdb summary: files=72 tests=10335 failed_files=0
  triggers/deliverables 100 of 100 (was 68), alerts/09_deliverables_rule 27 of 27 (was 24)
python spec/spec.py: no diff
pnpm typecheck, lint, format:check: pass
vitest, brands and tasks and client-values: Test Files 27 passed (27)   Tests 297 passed (297)
linkscan.py: 1, src/components/home/AdminHome.tsx (not mine)
```

| Mutant | Result |
|---|---|
| The latest dates of a studio item's group count, not the earliest | killed (3) |
| The correction uses `can_edit_sow_item` again | killed (1) |

Two sessions, one delivering a studio item with last month's date, the other publishing its post: 1 last month, none this month.

**Trial merge** in a scratch copy: P3-T05's tree (influencer, Studio, content) plus every migration of mine, in order, 96
migrations. `column_guard_rules()` keeps the lines of the others. `studio_items` 163, `content_items` 140, `influencers` 95 and my alert
file 27 all pass; `deliverables` had 1 of 100 wrong: with P3-T05 the Account Manager no longer edits posts. That check now
holds in both cases (run again on my tree, not on the trial merge).
The newest sales round, onboarding, competitors and P3-T02 were not in this trial.

## Tests of others that changed

`rls/12`, `rls/29`, `rls/37`: the Account Manager's 42501 became 0 rows (11 results), and the fixtures' month is now the running one,
because a fixed December would have failed from February on. `rls/17_studio`: its SOW is signed. The post fixtures
of `deliverables` and of the browser test carry a passed QC, which P3-T05's gate will ask for.

## Not done

- The browser test was changed (one insert) but still never run. Nobody has looked at the pages in a browser.
- `kdb.sh all` and the build were not run this round, as told.
- **Types must be regenerated**: `brand_deliverables` has two more columns; `can_correct_deliverable` and `correct_deliverable` are new.

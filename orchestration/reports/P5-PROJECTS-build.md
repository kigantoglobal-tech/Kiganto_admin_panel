# P5 Projects build report: projects of every department, the five steps, closed records, two brand tabs

Findings S-6 = A-6 = L-3, S-18, S-12 = L-2, S-13 = L-1; Q-33. Built on `6a2dfbdb`, branch `p5-projects`. Nothing committed, nothing remote, no `.env*`, no browser tests here. Each finding was read again in the code first; all four were as the audits say.

## What was done

**Database**, `supabase/migrations/20261227130000_46_projects_for_all.sql`. No policy changes, nobody's rights are wider.

| Part | What |
|---|---|
| `private.tech_projects_flow` (patched in place, stops if a text is not found once) | What P4-T08 checked on AI and Tech projects holds for every project a signed-in person writes: a name, no secrets in the text, a reason for amber and red, an end on or after the start, an owner who delivers projects. The proposal, its steps and `docs_complete` stay AI and Tech's |
| `public.new_project_departments()`, `public.new_project_brands()` | What the form offers. Security invoker; they ask `can_write_project` and `manages_brand`, so the list follows the policy |
| `public.create_project(jsonb, jsonb)` | The project and its first milestones in one call, or neither. Security invoker: the policies and triggers of both tables decide. Returns the code |
| `private.setting_rule` | Limits of `project_steps`: at most 10 names of at most 80 characters |

**The five steps** are one setting, `settings.project_steps` (spec.py, seed). The form and the database hold no names. The Founder, the Business Head and nobody else change it in Admin, Settings.

**Web**
- `/projects`: **New project** for whoever the database lets add one, the Account Manager too (S-18). `/projects/new` (new page).
- `/projects/[code]`: step buttons, Change the details (name, owner, dates, health, scope), Add a member, for every project but AI and Tech's, which keep their page under `/tech`.
- The forms are shared, not copied: `tech/_components/ProjectForms.tsx` now holds what stood in the two tech pages, and all four pages use it. `TechForm` has one more field type, `steps` (`StepDates.tsx`).
- S-12: a closed project shows `RequestAccessPanel`. The remark window offers **Request access** only when the address of the page names a brand or project that is closed to the reader (`closedRecord` asks `access_target`, as the panel does). Everywhere else the dead link is gone. The "not found" text of `/tech/projects/[code]` leads to `/projects/[code]`, where one can ask.
- S-13: tabs Influencers and Studio (`BrandInfluencers.tsx`, `BrandStudio.tsx`), read only, for the roles that read these records. `/agency/influencers?tab=campaigns` takes `&brand=` for the link.

## Decisions

1. **Due days.** `milestones.due_on` is required, so a step cannot be left without a day. With a start and a target end the form fills the days, spread evenly, the last on the target end; the person sees and can change each. Without them it asks for each day. They are calendar days, so one can fall on a day off (G-09: no working-day maths in the browser); the form says to check them.
2. **Under `/tech` the tick is out at first.** The brief says "on by default" and also "AI and Tech pages go on working as they are". A project there starts with a proposal, whose days nobody knows yet. `/projects/new` has it on for every department, AI and Tech included.
3. **Steps of other projects** are planning, active, done, with hold and cancel. The database fixes no order for them, as before; the page sends where the project stood, so an old page cannot move it over somebody's newer step.
4. The New project form offers the departments of the four units that work for clients. Whoever may write an internal project of Sales or HR in the database is not offered that here.

## Files outside the project pages

`components/threads/{data.ts,PopoverProvider.tsx,RemarkWindow.tsx}` (S-12; p5-threads works there too), `agency/influencers/{page.tsx,_lib/data.ts}` (the brand filter), `brands/[slug]/page.tsx`, `brands/_lib/brand.ts`, `admin/settings/_lib/settings.ts` (words for the new key), `QUESTIONS.md` Q-33. Docs 02 (F8, F17), 03, 09, 12, training of the Team Lead, Account Manager, Operations Head and Digital Marketing Head. Not touched: components/layout, tasks.

## Tests

New: `triggers/projects_for_all.test.sql` (41: who is offered what for all 14 roles, that the offer equals the policy, who may not, project and steps or neither, the checks outside AI and Tech); unit tests for the form, the days, the actions, both project pages, the two tabs, the closed record and the window; `web/e2e/f08-projects.spec.ts` (label e2e73, written and linted, **not run**). Changed because they pinned the old state: `rls/23_platform` (27 settings), `admin/settings/page.test.tsx`, `brand.test.ts`, `tasks/page.test.tsx` (it also tests `/projects`), e2e `qa-p1t14-pages`, `q-threads-review` (no link where the page names no record), `n-threads` (the link now names the brand), `helpers/routes.ts` (`/projects/new` for the axe run).

The full suite found a fault my own test had missed: `private.setting_problem` refused **every** value of a list without a `unique` part ("Two entries have the same ."), so the steps could never have been changed in Admin. Fixed in this migration, with a test.

### Commands and real output

All 193 files, on one fresh database, three parts at once (SQL before the `setting_problem` fix):

```
kdb summary: files=64 tests=5500 failed_files=4
kdb summary: files=65 tests=7433 failed_files=4
kdb summary: files=64 tests=4780 failed_files=2
```

The failures: `auth/session_check` #10 (known gap); `rls/45` #2 (the fault above); `rls/23` (26 settings, now 27); and `alerts/qa_p1t13_probes`, `alerts/14_rules_apart`, `alerts/qa_r3_recheck`, `kpis/30`, `kpis/06`, `kpis/04`. These six stopped on "deadlock detected" (40P01) between the parts running side by side, and pass alone, below.

Fresh database, final SQL, one file after the other. The other 175 files were **not** run again after the fix, which changes one branch of a check on settings:

```
ok triggers/projects_for_all 41 · rls/45_admin_pages 92 · rls/23_platform 50 · triggers/tech 118 · triggers/tech_approval 70
ok triggers/milestone_acceptance 37 · schema/00_spec_columns 2813 · helpers/00_search_path 9 · rls/01_grants 35 · rls/02_policy_shape 16
ok rls/27_column_guards 99 · alerts/qa_p1t13_probes 199 · kpis/30 340 · alerts/14_rules_apart 13 · alerts/qa_r3_recheck 66 · kpis/06 59 · kpis/04 72
FAIL auth/session_check plan=41 ok=40 not_ok=1   (#10, known gap)
kdb summary: files=18 tests=4170 failed_files=1
```

Mutants, 4 of 4 caught: `create_project` as definer (11 tests fail); the checks for AI and Tech only (6); typed days overwritten by the proposed ones (1 unit test); the link offered for a record the reader can open (1).

Web:

```
pnpm test --maxWorkers=2      Test Files 2 failed | 230 passed (232)   Tests 5 failed | 3706 passed (3711)
   the 5: tasks/page.test.tsx (/projects needs the new mock) and a11y-routes (route /projects/new missing); both corrected, then
vitest run (the 8 files touched after that)   Test Files 8 passed (8)   Tests 296 passed (296)
pnpm typecheck, lint, format:check             clean
python spec/spec.py            ok: 122 tables, 1808 columns, 74 enums, 117 KPIs, ... 2813 schema tests
```

## For the merge

- p5-shell changes `projects/page.tsx`, `projects/[code]/page.tsx` and `projects/_lib/data.ts` too. The `owner_id` lines in `data.ts` are written the same way in both.
- A branch that adds a settings key moves the same two counts (`rls/23_platform`, `admin/settings/page.test.tsx`).
- Types: `create_project`, `new_project_departments`, `new_project_brands` are called through `techRpc` until `database.ts` is regenerated.

## Left

- (Done in the fix round below: a milestone's name and due day can be changed.)
- A project's value has no field in any form, as before.
- The browser tests and the pages at 375 px were not seen in a browser here.

## Fix round (28 Dec 2026, on the joined state `c78e5d2e`)

**A milestone's name and due day can be changed**, on `/projects/[code]` and `/tech/projects/[code]`: **Change** at each milestone, one shared form (`EditMilestone` in `ProjectForms.tsx`, action `saveMilestone`).

- **Who:** whoever may change the project (`tech_project_rights.can_edit`), which is who adds milestones today. The database decides again.
- **Not over a newer change:** the forms of these pages keep the version they were filled from (`TechForm` with `version`, the same rule as `useFilled`), and go through `keepTyped`. A refused save keeps what was typed.
- **Accepted:** only the name; the due day is left out of the form, and the database refuses it (as before). Missed, cancelled and all other states keep both, as the database has it.
- **No migration.** Rules, audit trigger and KPIs were there. No order column: milestones stand by due day, those of one day in the order they were added, so the five steps stay in order.
- **History:** every move is in the audit log (who, old day, new day). The brand's History tab shows no date changes of a project, so none was added there.
- **KPIs:** the milestone facts go through `kpi.due_records`, as tasks do. Tested as signed-in people with the triggers on: a late milestone moved to next week stays the miss of its old day, also when it is then accepted, and also when it is accepted, sent back, moved and accepted again; one moved to a day that has passed is due in its own week. The form says so in a line.
- **Alerts:** no alert rule reads a milestone's due day. The Home list of what went wrong in the last 7 days does (`milestone_missed`), by the day it has now: a late one that is moved on leaves that list, not the KPI. I left that as it is.

**`setting_rule` and `setting_problem` in the joined state** hold every patch: all stored values pass, no key is without a rule, and leave time, reply times (10 hours yes, 9 no), project steps and "two entries have the same code" answer as each branch meant. The same again with p5-answers' uncommitted `20261227165000_46_opening_day.sql` run on top in a transaction that was rolled back: it applies after `20261227130000`, and its day rule works too.

```
$ kdb.sh test prj  (fresh database of the joined state)
ok triggers/milestone_moved 20 (new) · triggers/milestone_acceptance 37 · triggers/projects_for_all 41 · kpis/32_due_moved_back 15
ok rls/45_admin_pages 92 · rls/23_platform 50 · triggers/tech 118
mutant: kpi.due_that_counts answers the stored day    FAIL triggers/milestone_moved plan=20 ok=16 not_ok=4
$ vitest run  projects, tech, keep-typed     Test Files 6 passed (6)   Tests 128 passed (128)
$ typecheck, format:check                    clean; eslint on the changed folders clean
```

`milestone_moved` failed once at first (17 of 18): the test read the KPI in the same statement as the move; it is now two statements. The full suites were not run in this round. `e2e/f08-projects.spec.ts` has a step that moves a day (linted, not run). Docs: 02 F8, training of the Team Lead.

## Fix round 2 (28 Dec 2026, on `6077baa8`): F-7, and the browser test of the Account Manager

**F-7 is right, and wider than its case.** `private.tech_projects_flow` looked only at the unit a project is saved in. Before the fix the new test ends as the review says: `tech active true not approved`. The same gap let a project skip steps (planning, out, active there, back as active or live) and bring a documentation tick with it that the Team Lead of Tech never gave.

`supabase/migrations/20261227190000_30c_tech_detour.sql` patches that one function in place (it stops if the text is not found once). For signed-in callers, whoever they are:

- **Leaving AI and Tech** is still a move of an AI and Tech project: the status stays or is a next step, a proposal step does not exist elsewhere, and one that was never approved does not start work with the move.
- **Entering** is as filing a new project: at proposal drafting or planning, or on hold or cancelled. Planning not for one whose proposal was never approved (`needs_approval`, which the detour does not change). At drafting an old approval is cleared. The documentation is confirmed again.
- Existing rows are not touched; imports, seeds and jobs are not bound, as before. Between Tech and AI Studio nothing changes.

**Consequence:** a project moved out by mistake while it was at build comes back at planning and takes its steps again. No page offers a change of department, so this is the API only. To let it come back where it stood, the step at leaving would have to be stored; I did not add a column for that.

**The same detour for the other rules, tested, nothing to fix:** brand and kind there and back clear an approval that waits to be sent; whoever handed in a milestone does not accept it after the project changed department and brand.

**Browser test, `f08-projects.spec.ts:353`: the test was wrong, the page is right.** The trace of run 52159107628 holds the answer the Account Manager's browser got for `/projects/new`: Brand, required, "Choose a brand" and "E2E73 Brand". `allTextContents()` does not wait and read the page before the form was there. Now `toHaveText`, which waits. In the lines that have never run, two checks of the same kind ("is not there", true on an empty page) now wait for the page first. The request at the end was tried in the database: somebody in Tech without a Team Lead asks for a project of SEO, and it is accepted. No other use of `.resolves` in `web/e2e`. The spec is linted and still **not run** past line 353.

```
$ kdb.sh up prj     (fresh, joined state, before the new migration)
FAIL triggers/tech_detour plan=38 ok=22 not_ok=16
     test 5  have: tech active true not approved   want: tech awaiting_approval true not approved
$ the new migration applied to that database as the last one (it is the last by name), then
ok triggers/tech_detour 38 · tech 118 · tech_approval 70 · milestone_acceptance 37 · milestone_moved 20 · projects_for_all 41 · qa_p1t14_probes 77
ok rls/15_work 78 · 18_tech 24 · 24_security_r2 115 · 27_column_guards 99 · 92_operations_head_units 22 · alerts/09_tech_rule 21
ok access/03_full_rights_matrix 459 · 04_full_rights 256 · handover/02_handover 79 · helpers/00_search_path 9
kdb summary: files=17 tests=1563 failed_files=0
```

The state without the fix served as the mutant. Web typecheck, eslint and prettier on the spec: clean; no web code changed. Docs: 02 F26.

## Fix round 3 (28 Dec 2026, on `84ac5a6f`): L-1 of the second look

Right as written: after a first approval `needs_approval` was false for good, so a changed proposal went drafting, on hold, build, or cancelled, planning, without a new one. Fixed in `20261227190000_30c_tech_detour.sql` itself, in `private.tech_projects_track` (patched in place):

- At drafting and while it waits, `needs_approval` is true exactly when the proposal has no approval. It goes along through a hold or a cancellation. So it is needed again after a change before the sending, a return to drafting, a second proposal that was sent back, and a cancellation before the sending (which already ended the approval).
- Approved and sent, then held, cancelled or planned again: the approval stands and is not asked for twice.
- The page needed no new rule: `projectSteps` already asks this column, so it now offers only drafting and cancel there. A unit test pins it. The refusal reads "This proposal has no approval" instead of "was never approved".
- **Existing rows** are not rewritten. One that was approved once and is at work without a current approval does nothing new: it stays and takes its next steps (tested). One still at drafting or waiting needs its approval from its next change on (tested). One that had already gone round, and is on hold or cancelled now with the old mark, is not caught.
- The pinned line in `tech_detour` changed as the reviewer said, and two more of the same kind.

**Not changed, to know:** a change of the scope after the proposal was *sent* asks for no new approval. That is P4-T08's rule ("before it is sent"); docs/02 F26 now says so in words.

```
ok triggers/tech_detour 58 (20 new) · tech 118 · tech_approval 70 · milestone_acceptance 37 · milestone_moved 20 · projects_for_all 41
ok rls/15_work 78 · 18_tech 24 · 27_column_guards 99 · 92_operations_head_units 22 · alerts/09_tech_rule 21 · access/03 459 · access/04 256
ok handover/02 79 · helpers/00_search_path 9 · schema/00_spec_columns 2817
without the fix (the old line put back)   FAIL triggers/tech_detour plan=58 ok=41 not_ok=17
vitest, tech folder   Test Files 3 passed (3)   Tests 100 passed (100);  typecheck, eslint and prettier on the folder: clean
```

One fresh database, all 179 migrations, 16 files. After the run only a comment in the migration was reworded. Spec: the description of `projects.needs_approval` (docs/05 regenerated, no column changed). Docs: 02 F26.

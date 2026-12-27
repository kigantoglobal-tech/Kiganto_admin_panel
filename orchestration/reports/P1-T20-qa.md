# P1-T20 QA report: person setup automation (F27), first review

QA: qa-tester. Worktree `admin_panel-p1-t20`, branch `p1-t20`, PR #22.
- I reviewed ddd9fad. Two web/e2e-only commits landed during the review: 658a5f2 (Get started button names, axe) and 77826f7 (e2e checks the own task in My tasks). Neither touches SQL, so every database result below holds for the current head 77826f7.
- I changed nothing in the worktree except this report, and committed nothing.

Read first: AGENT_RULES.md, CLAUDE.md, the BUILD_PLAN row P1-T20, docs/02 F27, docs/04 §1, §2 and §7, docs/09 §8, spec rows (role_profiles, person_setup_steps, employee_onboarding_items, the two alert rules, the notification kinds), and the build report.

## Verdict summary

Most of the task holds against real behaviour:
- the 14-role setup;
- the guard on steps;
- the link-path check;
- the O-11 refusal;
- the auth pin;
- both alerts;
- SEC-I1;
- the routed web items.

The verdict is FAIL for two reasons:
1. **CI was red on every head I could check.**
   - Run 51468091049 on ddd9fad failed f27 test 2 at the axe check (label-content-name-mismatch on the "Mark done" buttons).
   - Run 51470115722 on 658a5f2 failed the same test at `/tasks?view=team`, which lists only other people's tasks.
   - In both runs, pgTAP passed in CI: 85 files, 6637 tests. The other 108 e2e tests passed.
   - On 77826f7 (run 51472018553), all three f27 tests pass. A P1-T17 test, `f17-access`, failed instead; it looks flaky (see the CI section at the end).
2. **D-1 (Medium):** a role change and back (A→B→A) does not restore role A's own steps. The steps of the role the person holds now stay skipped as "Not part of your new role", and old role items stay open.

## Results

| Check | Result |
|---|---|
| `bash kdb.sh up t20q` (fresh), then `timeout 2700 bash kdb.sh all t20q` | `kdb summary: files=85 tests=6637 failed_files=1`. The only failure is `auth/session_check.test.sql` #10, the known stand-in gap. |
| `python spec/spec.py` | `ok: 113 tables, 1581 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2501 schema tests`; `git status` clean afterwards. |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check` | Clean: tsc no errors; eslint no output; "All matched files use Prettier code style!" |
| `pnpm test` (full) | `Test Files 77 passed (77)`, `Tests 1107 passed (1107)`. |
| Affected web tests re-run on 658a5f2 (home, role-profiles, notifications, layout, Conversation.goto) | `Test Files 28 passed (28)`, `Tests 287 passed (287)`. |
| CI on ddd9fad (51468091049) | pgTAP `Files=85, Tests=6637 ... Result: PASS`; e2e `1 failed, 108 passed`: f27 "their first sign-in", axe `label-content-name-mismatch` on 5 "Mark done" buttons. |
| CI on 658a5f2 (51470115722) | pgTAP PASS; e2e `1 failed, 108 passed`: the same test, `locator('[data-task-key="KG-1303"]')` not found on `/tasks?view=team`. The Team tasks view is `neq("assignee_id", me)` (tasks/_lib/data.ts:115), so this is a spec bug, not a product bug. 77826f7 changes the spec to check My tasks. |
| Mutants (4, on kdb, test file `triggers/person_setup.test.sql`; originals restored, then that file and `rls/10_org` re-run green: `files=2 tests=209 failed_files=0`) | 1 killed, 3 survived. See "Test gaps". |

All pgTAP, probe and mutant results came from my private kdb (`kdb-t20q`), which has been removed (`removed kdb-t20q`). I ran no e2e locally (speed rule 1).

## Acceptance criteria, checked against behaviour

| Criterion | Result | Evidence |
|---|---|---|
| A people row for each of the 14 roles creates the right steps, checklist, KPI scorecard and notifications | Holds | pgTAP tests 5 to 25 pass. They compare every role's steps and items to its role profile: labels, links, required, categories, owners and due dates. They also check the scorecard (13 for a Team Lead: 7 role and 6 department), the defaults, and new_joiner ×13 with its text. The welcome is held for joiners 10 days out and sent once from 1 working day before. |
| A new employee signs in and sees only their own work plus the get-started list (e2e) | Holds on 77826f7 | The f27 "their first sign-in" test passed in CI run 51472018553, after two spec fixes (658a5f2, 77826f7). The database side is covered too: steps are made at the first sign-in, and RLS limits steps to the person and their line. |
| Employee to team_lead moves access at once and lists the old work on Handover | Holds | The colleague's task is visible right after set_person_role. `handover_items` lists the own task for the manager and nothing for an outsider. role_changed goes to the person and to the manager, with "Open work: 1 task." and a link to `/handover?person=`. The Handover page itself is P4-T09. |
| Staff auth accounts only from Google sign-in on a real domain | Holds (pinned) | An email-provider account and a password account on `kigantoglobal.com` are both refused with 42501; a Google account is made. |
| O-11 (department leads) | Holds | A probe confirmed both rules: a role change of a lead or unit head is refused with 42501, and so is moving a lead out of the department they lead. HR, Head of Sales and Talent demotions are refused until the lead is handed on. |
| Alerts `joiner_not_signed_in`, `setup_incomplete` | Hold, with L-3 | Each is raised from 10:00 IST on its working day, and not at 09:59. Owners: HR, and the person. Each clears on sign-in or when every required step is done. Both are registered as daily. |
| link_path check on setup steps | Holds | `person_setup_steps_link_path_check` is validated and is the same rule as T19's. `setup.add_steps` also skips a bad step instead of failing the people write. |
| Bell onGoTo | Holds | All three Go to paths in Conversation now call `onGoTo`, and the bell passes `close`. Unit test passes. |
| For-X chip | Holds | `on_behalf_of` is selected, and the names are loaded with the actors' names. Without a name it says "For someone you cover", never an id. |
| Mobile unread count | Holds | Accessible name "Inbox N unread", "100+" from 100. Nothing shows for 0 or unknown (G-10). |
| SEC-I1 | Holds | `send_update_reminders` adds `p.auth_user_id is not null`; pgTAP shows no reminder for a never-signed-in person. The positive control (`... > 0 or not owed`) is weak but acceptable. |

## Defects

### D-1 (Medium): a role change and back (A→B→A) leaves the current role's steps skipped, and stale role items open

- **Where:** `setup.apply_role`, change branch (06_triggers_people lines 476-487).
  - Old-role steps the new role lacks get `required = false, skipped_reason = 'Not part of your new role'`.
  - `setup.add_steps` uses `on conflict (person_id, step_code) do nothing`, so when the person returns to a role, its steps are never restored.
- **Probe** (kdb, rolled back). A signed-in Employee changed to team_lead, then back to employee:
  ```
  after A-B-A | tasks         | f | f | Not part of your new role     <- an Employee's own required step
  after A-B-A | dept_targets  | f | f | Not part of your new role
  after A-B-A | team          | f | f | Not part of your new role
  role | Add to brands or projects | open
  role | Set as department lead    | open      <- left for the Business Head on an Employee
  ```
- **The same happens when HR fixes a joiner's role before day 1** (team_lead → employee, probe P3):
  - "Set as department lead" stays open for the Business Head.
  - The non-role checklist of the corrected role is not refreshed.
  - A joiner who has not started gets "Your role is now Employee", and the manager gets "hand over their open work".
- **Effect:**
  - Get started under-counts the role's required steps.
  - `setup_incomplete` ignores them.
  - The checklist asks the Business Head to make an Employee a department lead.
- **Fix:**
  - In the change branch, first restore the new role's steps that were auto-skipped. Where `skipped_reason = 'Not part of your new role'` and the step code is in the new role's profile, set `required` from the profile and clear `skipped_reason`.
  - Close or annotate open `role` items whose text is not in the new role's profile. There is no "not applicable" column, so for example leave them done_at null but out of the joiner count, or note this in the item text. The architect chooses.
  - Optional: while the person is still onboarding and before `joined_on`, skip the person and manager role_changed messages.
- **Tests to add:** pgTAP A→B→A, and an onboarding role fix.

### L-1 (Low): a real joiner entered as `active` gets defaults only (decision 1)

- **Probe P2.** A person inserted with `employment_status = 'active'` and `joined_on` = tomorrow got no steps, no checklist, no manager message and no welcome, and no `joiner_not_signed_in` even 20 days on.
- **Where it can happen:** HR's direct insert, or a `people.csv` that says active for a new hire. P1-T21's panel always creates onboarding, so the main path is safe.
- **Two related points:**
  - docs/09 §8 says imported staff who are already working get their checklist "marked not applicable: existing employee". There is no column for that, so the build makes no checklist. I accept that as the nearest safe reading.
  - Whether a person is a joiner is later decided by "has non-role checklist items". With the role profile's `joiner_items` empty (probe P7: the Business Head could set `[]`), a real onboarding joiner gets no welcome and never raises `joiner_not_signed_in`.
- **Suggested:**
  - Treat as a joiner anyone inserted as onboarding, or with `joined_on` today or later, or within N days back.
  - Or refuse `active` with a future `joined_on`.
  - Do not let "is a joiner" depend on the editable profile: for example, record it when apply_role runs.
- **Decision for the coordinator.**

### L-2 (Low): HR can edit `default_kpi_codes` (spec @founder/bh); Founder and Business Head can edit `joiner_items` (spec @hr) (decision 5)

- **Probe P7:** HR set `role_profiles.default_kpi_codes = {EMP-01}` and it saved. The Business Head set `joiner_items = []` and it saved.
- **KPI codes: a small defect.**
  - The spec's column tag says only the Founder and Business Head choose which KPIs a role is measured on.
  - docs/02 F27 gives HR "the steps and checklists" only, so nothing in the docs gives HR the KPIs.
  - The gap is P1-T04b's guard_columns, but this task adds the UI that exposes it.
  - Fix: add a guard_columns row (role_profiles, roles founder/business_head, `default_kpi_codes`), and disable the KPI checkboxes for HR.
- **joiner_items: not a defect in behaviour.** docs/02 F27 says the Founder, Business Head or HR edit the checklists. The spec tag (@hr) and docs/02 disagree, so the architect should align the spec tag to @founder/bh/hr.

### L-3 (Low): `joiner_not_signed_in` escalation can land on the joiner themself (decision 4)

- **Probe P6.** A Team Lead joiner who was already set as their department's lead, never signed in. The escalation target was the joiner (`{f3000000-...0006}`), not their manager (the Business Head).
- **Why:** the engine's `team_lead` target is "the lead of the alert's department". For an Employee that is usually their manager, so decision 4 is a fair approximation for most joiners. For a Team Lead, head or top-role joiner, it misses the manager the spec names.
- **Suggested:** an engine target for the record person's manager. It could be a small `alerts.targets` addition, or route it to P1-T07 hardening.

### L-4 (Low, performance): bulk people imports cost about 38 ms per joiner

- **Measured on a quiet kdb.** One statement inserting 300 onboarding joiners took 11.3 s, with 2100 steps and 2100 items. A bulk department move of 300 took 3.1 s, and a bulk role change of 300 took 4.0 s.
- **No recursion.** The stamps that apply_role writes back to people (`role_changed_at`, `setup_completed_at`, `welcome_sent_at`) are not in the trigger column lists. The 300-row run finished with no recursion and no lock error. (A first run, concurrent with the suite, hit a deadlock with the suite's own writes to seeded people; that is ordinary row locking, not this code.)
- **The risk:** if P1-T18's import apply runs as `authenticated` through PostgREST, the hosted 8 s statement timeout caps a joiner import at about 200 rows. Existing staff imported as active are cheap (defaults only).
- **Suggested:** note it for P1-T23 staging, or batch the import.

### Info

- **I-1:** a unit head may move to another unit (probe P5: the DMH moved; `head_person_id` stays). O-11 covers the role, not the unit.
- **I-2:** `setup.tell` does not copy to P1-T17 delegates, unlike `threads.notify`. A manager on leave with a delegate gets `new_joiner` and `role_changed`, but the delegate does not.
- **I-3:** the O-11 message is "people: hand the department or unit this person leads to someone else first (docs/04 §7)". No People page calls set_person_role or changes roles yet. When P1-T21 or the people UI does, map 42501 to plain words, for example "<Name> leads <department>. Ask the Business Head to hand the lead to someone else first."
- **I-4:** a lead who exits is not covered by O-11 (status is not a role change), so `lead_person_id` stays on an exited person. This belongs to F24 (P4-T09).
- **I-5:** decision 3. HR can still do normal exits and transfers of anyone who leads nothing. For a lead, only the Founder or Business Head can hand the post on (`guard_lead_person_id`), which matches docs/04 §7.
- **I-6:** the manager's role_changed link `/handover?person=` opens nothing until P4-T09, as the build report says.

## The builder's decisions

1. **Joiner versus existing staff by the inserted status.** Acceptable for the seed, fixtures and current staff CSVs. There is a path where a real joiner gets defaults only (L-1). An imported row with status onboarding, or no status column (the default is onboarding), gets the full setup.
2. **Scorecard read live; `setup.tell` owner-only.** Both accepted.
   - `person_scorecard` is definer, gated by `can_see_kpi_scope`. Probe: 13 rows for the Team Lead, 0 for the seeded Employee.
   - `setup.tell` is revoked from every API role, and the `qa_p1t12_r3` pin lists it as the fourth writer.
   - Tell skips the actor and recipients without access. It does not reach delegates (I-2).
3. **O-11 refuses instead of clearing.** Accepted. Exits and transfers of non-leads are unaffected. A lead must be handed on by the Founder or Business Head first. The message needs mapping in the future People UI (I-3).
4. **Escalation to team_lead.** Acceptable for most joiners; wrong for Team Lead and head joiners (L-3).
5. **The spec's @ tags are not enforced.** A defect for `default_kpi_codes` (L-2). For `joiner_items` it is a spec and doc mismatch for the architect.

## Changed pgTAP pins and the f-imports cleanup: nothing weakened

- The alerts, delivery and cron counts (11→13 rules, 8→9 jobs, plus the `tell` writer) are exact counts. They were raised, not loosened, and each names the added items.
- In `rls/10_org`, `rls/27_column_guards`, `rls/qa_p1t04b_probes`, `rls/qa_p1t04b_r3_probes` and `imports/imports`, the change is the same each time. Talent's or Finance's department lead is handed on just before a role change, so the existing assertion still checks the role rule. Every expected value is unchanged, and the O-11 refusal itself is asserted in person_setup.
- The `f-imports.spec.ts` change only adds deletes of the e2e18 joiners' steps, items and notifications to the cleanup. It changes no assertion.

## Idempotency and recursion

- **A→B→A:** D-1.
- **Re-running apply_role 'insert':** steps (`on conflict`) and checklist items (`not exists` by text) do not duplicate. The "Fix before joining" items and the manager and welcome messages would duplicate (welcome is guarded by `welcome_sent_at`). Only the insert trigger calls it today, so this is Info. P1-T21's `setup.apply_request` should not call it with 'insert' again.
- **Recursion:** none. The people triggers fire only on `role, unit_id, department_id` (and `first_sign_in_at` for the AFTER trigger). The writes back to people touch other columns. Step triggers update people only when `setup_completed_at` actually changes.

## Test gaps (mutants)

| Mutant (one line) | Result |
|---|---|
| m1 O-11: drop the "lead moved out of their department" clause | **survived**: no test moves a lead's department. The behaviour is correct (probe), but untested. |
| m2 `handover_items`: drop `where public.can_see_person(p_person_id)` | **survived**: the outsider test (Sales exec) is already empty through RLS alone. Add a caller who can read some of the person's rows (for example a brand member) but is outside their line. |
| m3 `joiner_not_signed_in`: drop the joiner-checklist condition | killed (#99, "never for existing staff") |
| m4 O-11: drop the unit-head clause | **survived**: no test changes a unit head's role through a direct update. set_person_role has its own unit-head check. |

Add the three tests in the fix round, with the D-1 tests.

## CI on the current head

Run 51472018553 on 77826f7 failed.
- Web, spec and edge jobs passed. pgTAP passed.
- **All three f27 tests now pass:** "adding the person sets them up", "their first sign-in: their own work and the Get started list", and "made a Team Lead: access moves at once and their old work is listed for handover".
- **e2e:** `1 failed, 108 passed`. The failure is in P1-T17's `f17-access.spec.ts`:
  - Test 470 failed on its first try with a strict-mode violation: `getByRole('article', { name: 'Uday T. covers for you' }).getByText('Ended') resolved to 2 elements`.
  - The serial group's retries then re-ran test 305. It failed at line 360, because the first attempt's notifications naming the brand were still there.
- **Probably flaky, not T20.** f17 passed in both earlier runs on this branch (51468091049, 51470115722), and 77826f7 changes only `f27-new-person.spec.ts`. I did not debug it locally (speed rule 1).
- **To do:** re-run the job. If f17 fails again, look at the delegation card's "Ended" text and at the f17 retry cleanup, outside this task.
- The D-1 fix round needs a new CI run in any case.

Round 1 verdict: FAIL (superseded by the round 2 re-check below).

## Round 2 re-check

This is one combined QA and security re-check (speed rule 2) of head **8e1c152**: p1-foundation (with P1-T07) merged, plus P1-T20 round 2. I read "## Round 2" in the build report, `P1-T20-security.md`, and the new migration `20261224300200_06_triggers_people_r2.sql`. I changed nothing except this report and committed nothing.

### Results

| Check | Result |
|---|---|
| CI run 51480506752 on 8e1c152 | **success**: pgTAP `Files=101, Tests=11195 ... Result: PASS`; e2e `110 passed`; web, spec and edge jobs passed. |
| `kdb.sh up t20q` (fresh, 58 migrations), then `kdb.sh all` | `kdb summary: files=101 tests=11195 failed_files=1`. The one failure is the known `auth/session_check` #10. |
| The files that pin what this round touched (same run) | `triggers/person_setup` 139/139. `rls/01_grants` 35/35. `rls/27_column_guards` 103/103. `rls/30` to `rls/43` (the 14 role files): all ok, including `40_role_hr` 322/322 and `43_role_portal_admin` 323/323. |
| `python spec/spec.py` | `ok: 113 tables, 1582 columns, ... 2502 schema tests`; no git diff. |
| Web | typecheck clean, lint clean, format clean; `pnpm test`: `Test Files 80 passed (80)`, `Tests 1125 passed (1125)`. |
| Mutants (4, kdb; restored, then `person_setup`, `40_role_hr` and `43_role_portal_admin` re-run: `files=3 tests=784 failed_files=0`) | 3 killed, 1 survived (below). |

kdb-t20q is removed.

### QA section

**1. D-1: fixed.** Probe on kdb: a signed-in Employee went Employee → Team Lead → Employee → Team Lead → Employee, with a snapshot after each change.

- **Steps.** Each role's own steps are restored, with the required flag from the profile:
  - as Employee, `tasks:req`;
  - as Team Lead, `team:req dept_targets:req`.

  The other role's steps are set aside each time. No step is duplicated and none is lost.
- **Role items.** "Set as department lead" and "Add to brands or projects" are closed and reopened in turn: always one row each, never duplicated. "Fix before joining" items are never touched.
- **Pre-start correction** (an onboarding Team Lead joiner 10 days out, made an Employee):
  - the only message is the original new_joiner: no role_changed and no handover;
  - the checklist follows the corrected role: "Add to brands or projects" added, "Set as department lead" closed.
- **Closing an item as done with the "Not needed after the role change:" prefix: acceptable for now**, since the spec has no not-applicable column. It does pollute counts:
  - **HR-02** ("items done by due_on / items due") counts a closed item as done on time.
  - **P1-T21's Joiners tab** "Checklist 4/9" would count it the same way.
  - A future `joining_documents_due` alert could too. Today it only matters for role items, and for a pre-start correction.

  **R2-1 (Low, routed):** whoever computes HR-02 (the KPI compute task) and P1-T21's checklist counts should leave out items whose text starts with `setup.closed_prefix()`. Better, add a spec "not applicable" column later. Not blocking.

**2. L-1: fixed.**
- An `active` person joining on the next working day gets 7 steps, 7 items, `new_joiner` and `welcome`, and raises `joiner_not_signed_in` later.
- An onboarding joiner of a role whose `joiner_items` is `[]` gets the welcome and the alert.
- `send_welcome`, `send_due_welcomes` and `rule_joiner_not_signed_in` no longer read `employee_onboarding_items`.

**3. L-2: fixed.**
- `private.column_guard_rules()` is exactly P1-T07's body plus one row (checked by diffing the two function bodies): `('role_profiles', 'roles', 'founder,business_head', {default_kpi_codes})`.
- HR changing the KPIs is refused with `42501 role_profiles.default_kpi_codes: the KPIs on a role's scorecard are chosen by the Founder or the Business Head`. Saving them unchanged, and the steps, works.
- The column comment and spec tag for `joiner_items` read `[filled by: founder, bh, hr]`.
- The web side matches:
  - HR gets the `"steps"` access;
  - the KPI fieldset is disabled, with the explanation line;
  - `updateFor` leaves `default_kpi_codes` out for HR;
  - unit tests pass.

**4. The three test gaps are closed.** Each mutant is now killed:
- O-11 lead moving out of their department: not ok 114;
- O-11 unit head on a direct update: not ok 113;
- the `handover_items` gate: not ok 94, the Sales Ops brand-member case.

The fourth mutant, the correction ignoring the first sign-in, survived. That is **R2-2 (Low, test gap):** no test changes the role of a joiner who signed in before their first day. Add one: role_changed and handover are still sent. Not blocking.

**5. P1-T07 composition: holds.**
- **`40_role_hr` B31/B32 (#279, #282 by id):** only the Talent rows moved from `1` to `G42501`, each with cause O in the label. That matches O-11 on the seed (Talent leads talent), and the other B31 rows are unchanged.
- **`43_role_portal_admin` #316:** the regex now also sets aside `notifications` and `person_setup_steps` counts. I checked the rows behind it on kdb. As the Portal Admin, after an owner-written home-department move and a department grant, with another joiner added to that department:
  - `notifications` 1 row, 0 of them someone else's;
  - `person_setup_steps` 7 rows, 0 of them someone else's.

  So the rows set aside are their own. The other person's 2 `employee_onboarding_items` the Portal Admin reads are that joiner's IT items, which the spec allows ("Portal Admin for access items"). That table is not masked, and the fixture adds no joiner.
- Info: the mask hides the whole count for those two tables, so a future leak of other people's rows there would not show. Masking only the Portal Admin's own rows would be tighter. Not blocking.
- All 14 role files and `01_grants` pass, on kdb and in CI.

**6. L-4: noted, not blocking.**
- A 300-joiner `import_rows` at 9.8 to 11.3 s exceeds a hosted 8 s statement timeout. It fails as a whole: one transaction, recorded failed with "split the file", nothing half-applied. So it fails safe, not silently.
- A people file of about 150 joiners or fewer is safe today. Routed (by you) to P1-T23 and P5-T02 for a chunked apply or a row cap.
- I did not re-measure. The builder's figures are from their own kdb.

### Security section

**New migration `20261224300200_06_triggers_people_r2.sql`**
- **Definer functions:** `setup.is_joiner`, `send_welcome`, `send_due_welcomes`, `add_joiner_items`, `sync_role_items`, `apply_role`, `before_person_write`, `after_steps_statement`, and `alerts.rule_joiner_not_signed_in`.
  - Every one pins `search_path = public, pg_temp` and has no dynamic SQL. The only `format()` builds the error message.
  - The file ends with `revoke all on all functions in schema setup from public, anon, authenticated, service_role`.
  - `private.column_guard_rules()` keeps P1-T07's grants (revoke from public, anon, authenticated; execute to authenticated, as before).
  - The statement-level completion triggers use transition tables. They change only `people.setup_completed_at` through `refresh_completion`.
- **Guards:** a probe as HR on a signed-in person:
  - `first_sign_in_at` and `welcome_sent_at` cannot be written: `42501 ... are set by the system (spec @sys)`;
  - `employment_status = 'onboarding'` can be written, but the role change after it still sent both role_changed messages, because `first_sign_in_at` is set.

**The correction path**
- **Back-dating `joined_on` cannot skip the handover:** a past date makes `joined_on > today` false.
- **The first-sign-in tricks are closed:** HR cannot clear `first_sign_in_at`.
- **R2-S1 (Low): forward-dating `joined_on` does skip it**, for someone who has never signed in. Probes C1 and C2:
  - Jai is an existing Employee who joined 2026-02-27 and never signed in.
  - HR set `joined_on` 5 days ahead and changed the role to sales_exec, both in one update and in two separate updates.
  - Result: no role_changed to Jai, no handover prompt to the manager, and 7 joiner checklist items added for an existing employee.
  - **Bounded:**
    - HR can only do this for the roles it may set (employee, sales_exec, talent);
    - HR can already edit `joined_on`;
    - the handover list itself (`handover_items`) is still there;
    - no access changes;
    - at go-live, every existing employee has never signed in, so any of them is exposed until their first sign-in.
  - **Suggested fix (small, in the same function):**
    - treat it as a correction only when there is also nothing to hand over (`setup.handover_counts(p.id)` empty);
    - and/or judge "joiner" from the old row, not the new one, for example `old.joined_on > today`, or require `created_at` after `joined_on` minus N days.

  Not blocking. Route it to P1-T21, which reworks the joiner setup.

**The O-11 message**
- It reads: "Lokesh T. leads the Talent management department. Hand that over to someone else first (the Founder or the Business Head sets the lead), then change their role or department."
- It carries the person's display name and the department or unit name. Both are readable by every signed-in person (people directory, departments).
- It is raised only in a BEFORE UPDATE trigger, on a row the caller's RLS already lets them update, so only an authorised writer sees it. Nothing private leaks: no ids, no private fields.

### Open items (all Low or Info; none blocks the merge)

- R2-1: closed items count as done (HR-02, P1-T21 counts).
- R2-2: test gap, a signed-in joiner's role change.
- R2-S1: forward-dated `joined_on` skips role_changed and the handover prompt.
- L-3: escalation for a Team Lead or head joiner (`TODO(P5-T02)`).
- L-4: row cap or chunked apply (P1-T23 / P5-T02).
- Round 1 Info I-1, I-2, I-4, I-6 as before. I-3 is fixed (plain O-11 message).

### Verdict

Round 1's D-1 and L-1 to L-3 (L-3 by a TODO) are resolved, and security's L-1 to L-3 are folded in. CI is green on 8e1c152, and the kdb suite matches it.

PASS

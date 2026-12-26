# P4-T08 build report, round 1: AI and Tech

Branch `p4-t08`, from p1-foundation 56beece. Not committed, nothing remote. All database results are from a private kdb (`t408`), not the real stack. The browser spec `web/e2e/f26-tech.spec.ts` is written, typechecked and linted, **not run**: CI runs it.

## At the merge

1. **Join with P2-T02 (`proposal_approval_waiting`).** Both branches build the tech side of this rule. In P2-T02's `20261225020200_09_alert_rules_sales.sql`:
   - remove the `proposal_approval_waiting` row from `alerts.registry_sales()`. Otherwise the rule is listed twice and runs twice; `alerts/01_engine_shape` then fails.
   - remove `alerts.rule_proposal_approval_waiting` and its name in the `revoke`. This is tidiness: mine sorts later and replaces it with the same signature.
   - in its `alerts/09_sales_rules.test.sql`, take the code out of the expected `registry_sales()` list. Its other checks of this rule were read against my version and should pass; **they were not run together**.
   - `spec/spec.py`: I did not touch the rule's line, so P2-T02's wording ("Project waiting for approval") goes in without a conflict.
   - If P2-T02 is already merged when this branch comes in, its migration may not be edited: re-create `alerts.registry_sales()` without the row in a new migration.
2. **Alert rule count, 20 to 21**, in `alerts/01_engine_shape` (list and number), `alerts/07_rule_values` and `alerts/qa_p1t13_probes`. Sibling branches change the same lines: add the numbers up.
3. **Settings count, 22 to 23**, in `rls/23_platform` (new key `defect_sla_hours`).
4. **Types must be regenerated** (3 new columns, 4 new functions). The code compiles before that: `techRpc` in `tech/_lib/data.ts` casts, with a TODO.
5. `alerts.run`, `alerts.targets`, `alerts.targets_known`, `alerts.param_spec`, the notification kinds and the `guard_*` trigger pins are not touched.

## What was built

- `/tech`: five lists (projects, defects, releases, incidents, evaluations) with filters in the URL.
- `/tech/projects/new`, `/tech/projects/[code]`: facts, steps, internal approval, documentation, milestones, members, the four record lists, details.
- `/tech/[defects|releases|incidents|evaluations]/new` and `/[id]`: form, detail, changes by role.
- Remarks: every row has its `ThreadBadge`. Defects, releases, incidents, evaluations and milestones are not a remark record type in the spec, so their remarks sit on the project, anchored to the row (the way of blockers and handoffs).

## Database

`20261226080000_30_tech.sql`, `20261226081000_09_alert_rules_tech.sql`. No policy changed, nothing widened, no delete.

- **New columns (spec first):** `projects.approval_requested_by`, `approved_by`, `approved_at`, all set by the database.
- **Approval:** `proposal_drafting`, `awaiting_approval`, approved, then `proposal_sent` as its own step. `decide_project_proposal` approves, or returns with a reason that becomes a remark to the owner. The owner and whoever asked cannot approve, also not while covering the approver; the Business Head may. A change after the approval clears it. The approver is told at once (`decision_needed`).
- **Alert:** after 3 days to the approver, or the Business Head if the approver cannot open the project; the Business Head after 1 more working day; clears on approve or return. The text holds the code, never the project's name.
- **Defects:** `due_on` from `work.add_working_hours` only (company calendar); a typed value is ignored. Open, fixed, closed.
- **`docs_complete`:** the spec gives it to the Team Lead and the panel holds none of the four documents, so it is a confirmation, not computed.
- **`releases.caused_incident`:** now computed, true while an incident names the release (spec changed from Team Lead to system).
- **Text:** passwords with a value, keys, tokens, logins in addresses, card, account and PAN numbers are refused (G-06, G-07).
- Project codes (`PRJ-0001`) now come from the database; before, no one could add a project without typing one.

## Commands and real output

Database: `kdb.sh up t408` (80 migrations), then `all` on the final tree, excerpt:

```
ok alerts/09_tech_rule.test.sql plan=21 ok=21 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
ok rls/15_work.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/18_tech.test.sql plan=24 ok=24 not_ok=0 errors=0
ok rls/23_platform.test.sql plan=50 ok=50 not_ok=0 errors=0
ok threads/01_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok triggers/tech.test.sql plan=118 ok=118 not_ok=0 errors=0
kdb summary: files=115 tests=12068 failed_files=1
```

The one failure is the known gap of the stand-in database. After that run only the web part changed; container removed.

Web, one after the other:

```
typecheck exit 0
lint exit 0
format exit 0
 Test Files  110 passed (110)
      Tests  1641 passed (1641)
test exit 0
build exit 0
```

`python spec/spec.py`: no diff on a second run.

Mutants, 4 of 4 caught. One (`due_on` typed on an existing defect) **survived the first run**: no test covered it. I added the test and it is caught now. The others: whoever asked may approve while covering; sent without approval; alert to an approver who cannot open the project.

The first full run also failed `threads/01_shape` #24: I had called `threads.person_sees` from new functions, which a coordinator rule forbids. Fixed in the code with `threads.record_readers`; the pin is unchanged.

## Existing tests changed

- `rls/18_tech`: a defect no longer moves to another project (was: BH and OH); the release and cause of an incident, and corrections of an evaluation, are the lead side's (was: everyone on the project). 2 tests added.
- `rls/15_work`: a member employee no longer renames a milestone of a Tech project.
- `rls/23_platform`, and the three alert files: counts, as above.

These are narrower rights than before, following the spec's "filled by".

## Shared files touched

`spec/spec.py` and what it generates; `docs/02` F26; `web/src/components/threads/model.ts` (Go to opens the defect, release, incident or evaluation) and its test; `web/src/app/(app)/projects/[code]/page.tsx` and `projects/_lib/data.ts` (a link to the /tech page).

## Decisions needed

1. **Fix times.** No document gives them (Q-13 is about client issues). Built: critical 9, high 18, medium 45, low 90 working hours (1, 2, 5, 10 days). Marked TODO(P4-T08); the Founder or Business Head can change `settings.defect_sla_hours`.
2. Due days are whole days, as the spec's `due_on` is a date. A critical defect is not overdue by the hour.
3. No alert for an overdue defect: the spec has none. The lists show "Overdue".

## Limits

- **P2-T11:** the Founder reads only (docs/04 §3) and cannot be named approver. To add: `private.leads_tech_project`, `can_approve_project`, `can_decide_proposal`, `tech_project_people`; web `offersNewProject` and `adds` in `/tech`.
- Employees of AI or Tech see a project only as its owner, a member, or through its brand (existing policy). So a member form was added. A member cannot be removed: the table has no end date.
- Only people who have signed in once can be named as fixer or approver (the Business Head excepted as approver).
- The Account Manager opens /tech by link but has no menu entry (docs/09 names AI and Tech only).
- `projects.next_milestone_id` (spec: set by the system) is still set by nobody.

## `git status --short`

```
 M docs/02-system-design-flows.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/seed/reference.sql
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/rls/15_work.test.sql
 M supabase/tests/rls/18_tech.test.sql
 M supabase/tests/rls/23_platform.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/src/app/(app)/projects/[code]/page.tsx
 M web/src/app/(app)/projects/_lib/data.ts
 M web/src/components/threads/model.test.ts
 M web/src/components/threads/model.ts
?? orchestration/reports/P4-T08-build.md
?? supabase/migrations/20261226080000_30_tech.sql
?? supabase/migrations/20261226081000_09_alert_rules_tech.sql
?? supabase/tests/alerts/09_tech_rule.test.sql
?? supabase/tests/triggers/tech.test.sql
?? web/e2e/f26-tech.spec.ts
?? web/src/app/(app)/tech/
```

# Round 2 (after P4-T08-review.md)

Started from 72abd7c. Not committed. Database results are from a private kdb (`t408`). The browser spec was not run locally.

## Each point

| Point | What changed | Test that fails without it |
|---|---|---|
| S-1 | New columns `projects.approval_owner_ids` (every owner since the first request, never emptied) and `approval_asker_ids` (who asked, or changed the owner or approver while it waits). Nobody in them approves, is named approver, or decides as a cover. They replace `approval_requested_by`. Written by a trigger for every caller, so a handover function counts too. A change of owner or approver starts the wait again. The Business Head is exempt in one function, `private.approves_own`; P2-T11 adds the Founder there | `triggers/tech_approval` |
| Q-5 | The same for milestones: `milestones.accept_barred_ids` | same file |
| S-2 | `decide_project_proposal` takes what the page showed (name, kind, brand, scope) and `proposal_version`, which also moves with the value; compared under the row lock. Refused with "The proposal changed after you opened this page", never with the value. The approver is told of a change while it waits; `threads.notify` copies that to their cover | same file, `pages.test.tsx`, two sessions below |
| Q-1 | All five details forms save only while the columns they write still hold what the fields were filled from. The version stays in the form and changes only after the person's own save, or with "Load the new values" | `pages.test.tsx` re-renders each open form with a newer record; `actions.test.ts` |
| S-3 | The decision form says that there may be a value the approver cannot see | `pages.test.tsx` |
| S-4 | A plain list of shapes. Every form in the review is caught; the three harmless ones pass | `triggers/tech_approval` |
| S-5 | `project_members.role` goes through the same check | same file |
| Q-3 | Whoever asks cannot name themself, and is not in the list | same file |
| Q-4 | `projects.needs_approval`: from a hold or a cancellation, a proposal that was never approved goes back to drafting only | same file, `tech-lib.test.ts` |
| Q-6 | "Showing 10, the newest. The link above shows the rest."; `tech_latest_evaluations` finds the newest run of each metric however old; rights or people that cannot be loaded are said | `pages.test.tsx`, `triggers/tech_approval` |
| Q-7 | Tests for both surviving mutants: an owner who covers the approver; a change of the value after the approval | `triggers/tech_approval` |
| 375 px (CI) | `relative` on the one table frame of these pages (`tech/_components/parts.tsx`, not shared). Long words now break on the project, record and new-record pages | `pages.test.tsx` (frame), measurement below |

**Q-1, one choice to know:** the brief said a version check, and the later note in AGENT_RULES says not to use a row-wide `updated_at` when several forms edit one row. So the version is the stored values of the form's own columns; `updated_at` only closes the gap between reading and saving. Ticking the documentation box no longer makes the person's own open form refuse.

**Stricter than asked:** whoever hands a milestone in does not accept it either (as whoever asks does not approve). Otherwise an owner gives the project away first, hands the milestone in, and accepts it.

## 375 px, measured

The pages rendered with 90-letter words, laid out by headless Chrome with the built stylesheet. Not the browser test, no server.

| Page | Before | Now |
|---|---|---|
| Lists: projects / defects | 1,353 / 2,330 px too wide | 0 |
| Project page | 2,037 | 0 |
| Record pages (4) | 847 to 1,801 | 0 |
| New-record pages (4) | 830 | 0 |
| Other three lists, choose a project, new project | not measured before | 0 |

The same frame with hidden text and without `relative` is on 16 files that are not mine: imports (2), billing (3), brands (2), decisions, joiners, projects list, tasks (3), updates (2), notification settings. Not changed; not measured.

## Two sessions at once

```
== 1. The Team Lead's change is under way when the Operations Head approves the old page
ERROR:  proposal: it changed after this page was opened; read it again, then decide
(waited 3 s)
state: awaiting_approval | not approved | version 2 | scope v2 | value 100
== 2. The approval is under way when the Account Manager changes the value
approved
(waited 4 s)
state: awaiting_approval | not approved | version 2 | scope v1 | value 999
== 3. The Team Lead cannot send it now
ERROR:  projects.status: the proposal needs its internal approval before it is sent
```

## Commands and real output

Fresh kdb, first my files, projects, alerts, `rls/` and `schema/`, then `all`:

```
kdb summary: files=67 tests=9872 failed_files=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=116 tests=12140 failed_files=1

after two more changes to one test file (fresh database, final tree):
ok triggers/tech_approval.test.sql plan=70 ok=70 not_ok=0 errors=0
ok triggers/tech.test.sql plan=118 ok=118 not_ok=0 errors=0
ok alerts/09_tech_rule.test.sql plan=21 ok=21 not_ok=0 errors=0
kdb summary: files=3 tests=209 failed_files=0
```

Web:

```
typecheck exit 0
lint exit 0
format exit 0
Test Files  110 passed (110)
Tests  1665 passed (1665)
test exit 0
```

`python spec/spec.py`: no diff on a second run. A build was not asked for in this round and was not run.

Mutants: 3 of 3 caught in the end:

- **The former owner is forgotten when the owner changes: survived at first.** It matters when one save gives the project away and asks for the approval. The code was right, no test covered it; three tests added, and it is caught (1 of 70).
- The version is left out of the comparison: caught (4 tests).
- The form takes its version from the refreshed page: caught (6 web tests).

One of my new web tests was unstable: it clicked "Load the new values" while the save was still running, when the button is disabled on purpose. It now waits for the answer; 8 repeats under load passed.

`all` ran before the last change of one test file (three tests added, no migration changed), so its total does not hold them.

## Merge notes, changed since round 1

- **Types must be regenerated:** `projects` gains `approval_owner_ids`, `approval_asker_ids`, `proposal_version`, `needs_approval` and loses `approval_requested_by`; `milestones.accept_barred_ids`; `decide_project_proposal` takes `p_seen`; new `tech_latest_evaluations`. The code compiles before that.
- P2-T02's rule as decided by the coordinator: nothing done here.
- P2-T11: `private.approves_own`, and the places in round 1's Limits.

## Limits

- The list of secrets catches common shapes only. A bare 12-digit number is not refused (it is also a payment reference); with the word Aadhaar it is.
- Whoever covers an approver but may not decide still gets the copied notice, as with every approval notice, and is refused if they try.
- `approval_owner_ids` is never emptied: a former owner cannot approve a later proposal of the same project either. The Business Head can.

## `git status --short`, round 2

```
 M docs/02-system-design-flows.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/migrations/20261226080000_30_tech.sql
 M supabase/tests/alerts/09_tech_rule.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/triggers/tech.test.sql
 M web/src/app/(app)/tech/[kind]/[id]/page.tsx
 M web/src/app/(app)/tech/[kind]/new/page.tsx
 M web/src/app/(app)/tech/_components/TechForm.tsx
 M web/src/app/(app)/tech/_components/parts.tsx
 M web/src/app/(app)/tech/_lib/data.ts
 M web/src/app/(app)/tech/_lib/errors.ts
 M web/src/app/(app)/tech/_lib/model.ts
 M web/src/app/(app)/tech/_lib/schema.ts
 M web/src/app/(app)/tech/_lib/tech-lib.test.ts
 M web/src/app/(app)/tech/actions.test.ts
 M web/src/app/(app)/tech/actions.ts
 M web/src/app/(app)/tech/pages.test.tsx
 M web/src/app/(app)/tech/projects/[code]/page.tsx
?? supabase/tests/triggers/tech_approval.test.sql
 M orchestration/reports/P4-T08-build.md
```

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

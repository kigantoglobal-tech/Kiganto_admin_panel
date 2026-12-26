# P4-T06 build report, round 1

People: directory, profile, private details (HR), joiner checklist, leave, HR requests, policies, `joining_documents_due`. Branch p4-t06 from 56beece. Nothing committed. The browser spec has not been run: CI runs it.

## What was done

**Database** (`20261226060000_28_people.sql`, `20261226061000_09_alert_rules_documents.sql`). No policy was changed, so nobody reads a row they did not read before.

- **Leave.** Checked in a trigger: days in order, at least one of the person's own working days (SQL helpers: holidays, personal week), no overlap with another pending or approved request, a known kind, at most a year. Only the person or HR changes the days, only while pending, so a manager cannot stretch them while approving. Who decides is unchanged: the line or HR, never one's own, the Founder only where P1-T04 allows it.
- **HR requests.** The due time is the database's; the text is the person's and is fixed once HR starts.
- **Policies.** Only the person acknowledges, once, at the database's time. `assign_policy` (HR) goes to a person, a department or everyone and skips whoever has it.
- **Joiner checklist.** An item's owner and the Portal Admin could rewrite the item itself (left open by P1-T04). Now they only tick it.
- **Private details.** `person_private` and `save_person_private` answer HR only. A save on an older copy is refused. The due day for documents follows the joining date.
- **Away.** `team_away` gives names and days of approved leave to the person's team; everyone to HR, the Founder and the Business Head. Never the kind or the reason.
- **Free text** (leave reason, HR request, the two private text fields) refuses card, account, PAN and Aadhaar numbers (G-07).
- **Bell.** The manager is told of a leave request, HR of an HR request, the person of the outcome. No reason, kind of leave or request text.
- **`joining_documents_due`.** Daily, from 10:00 two days after joining, for joiners only. HR owns it; the Business Head after one more working day. One open alert per person. Clears when the documents are ticked, the person leaves or the joining date moves. Names no document.

**Web**

- `/people`: Directory (search and filters in the address), Joiners, Leave, HR requests, Policies. The New joiner panel is unchanged; it opens over the Joiners tab and closes to it.
- `/people/[id]`: About, Work, Joining, Leave, Private details (HR only).
- `/calendar`: an "Away" line on each day.
- Edit forms keep the values they were filled with, write only the changed fields, and only while each still holds its old value.

## Commands run and real output

Full pgTAP on a fresh private database (`kdb.sh up`, then `all`):

```
kdb summary: files=115 tests=12018 failed_files=3
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1      <- the known stand-in gap, #10
FAIL delivery/qa_p1t12_r3_probes.test.sql plan=68 ok=67 not_ok=1
FAIL rls/23_platform.test.sql plan=50 ok=47 not_ok=3
```

The last two pinned "five functions insert notifications" and "22 settings". Both pins were updated (six, 24) and rerun on the same database. `all` was not run a second time; only those two test files changed after it.

```
ok delivery/qa_p1t12_r3_probes.test.sql plan=68 ok=68 not_ok=0 errors=0
ok rls/23_platform.test.sql plan=50 ok=50 not_ok=0 errors=0
ok triggers/people.test.sql plan=74 ok=74 not_ok=0 errors=0
ok alerts/09_document_rules.test.sql plan=20 ok=20 not_ok=0 errors=0
kdb summary: files=4 tests=212 failed_files=0
```

Four mutants, all caught:

| Mutant | Failing tests |
|---|---|
| Overlap ignores a shared day | people 11, 12 |
| HR may acknowledge for someone | people 61 |
| Private save ignores the version | people 74 |
| A joiner without a private row counts as complete | documents: 7 tests |

Web:

```
typecheck      ok
lint           ok, no warnings
format:check   All matched files use Prettier code style!
test           Test Files 111 passed (111), Tests 1676 passed (1676)
build          passed; /people and /people/[id] listed
spec/spec.py   ok: 114 tables, 1607 columns, 74 enums, 117 KPIs, 45 alert rules (no further diff on a rerun)
playwright --list e2e/f21-people.spec.ts   2 tests in 1 file (listed, not run)
```

The unit tests found one real bug before review: after a refused save, "Load the new values" still showed the typed text. Fixed in `Filled.tsx`.

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| Non-HR cannot read private fields (RLS and UI) | `triggers/people` (person_private and save per role, 14 roles), `rls/10_org`, `people-pages.test.tsx` (14 roles, value not in the page, database not asked) |
| F21 e2e | `web/e2e/f21-people.spec.ts` (label e2e66, axe and 375 px). **Not run yet**: CI |

## Tests of other tasks that were changed

- Alert rule count 20 to 21: `alerts/01_engine_shape`, `alerts/07_rule_values`, `alerts/qa_p1t13_probes`.
- Guard lists: `rls/02_policy_shape`, `rls/27_column_guards` (five new guards).
- `rls/21_people`: HR could acknowledge a policy for someone and move an HR request's due time. Both are now refused.
- `rls/23_platform`: 24 settings. `delivery/qa_p1t12_r3_probes`: six functions insert notifications.

## TODO(Q-xx) defaults used

- **Q-09**: light version in the panel. `settings.people_requests_in_panel` turns leave or HR requests off separately; what was asked before stays and can still be decided. The joiner checklist has no switch, because F27 is built on it.
- **Q-09**: no document gives the HR response time, so `hr_request_sla_working_hours` is 18 (2 working days) until it is answered.

## Outside the write paths

`spec/spec.py` and `supabase/seed/reference.sql` (two settings), `docs/02` F21, `docs/04` §6 (one row), `calendar/` (page, data, WeekAgenda, test), `tasks/_shared/alert-badges.ts` (one type).

## Merge notes

- **Types must be regenerated** (new functions `assign_policy`, `person_private`, `save_person_private`, `leave_facts`, `team_away`). The web builds without it.
- The alert count, the guard lists, the settings count and the notifications list are pins other branches also move.
- `alerts.run`, `targets`, `param_spec` and the notification kinds were not re-created.
- `people/_components/Filled.tsx` follows P2-T10's `brands/_components/Filled.tsx`. One shared component can replace both later.
- `/people` now opens on the Directory for HR too, not on Joiners.

## Not done, or worth knowing

- **Role change and leaving have no page yet.** The brief says they are built elsewhere, but only the database side is. `/handover` (P4-T09) and `/admin/people-roles` do not exist on any branch. The profile links to them, as the menu already does, so those links lead nowhere today. Until then no screen sets someone as left.
- **The Founder can still read one yes/no value, "documents complete"**, straight from the database (docs/04 §5, P1-T03). No page shows it to them. Closing it means changing docs/04 and a policy.
- The Founder and the Business Head see the alert about joining documents, because they read every alert.
- An HR request has no reply field in the spec, so the answer itself is given outside the panel.
- No half days: the spec has no column for them.
- An assigned policy cannot be withdrawn: the spec has no status for it.

---

# Round 2 (after the combined review and the first CI run)

From 913b43a (p1-foundation with Studio merged in, types regenerated). Both migrations were changed in place. Nothing committed. The browser spec has still not been run here: CI runs it. This round replaces what round 1 says about links to `/handover` and `/admin/people-roles`.

## Each point

| Point | What changed | Test |
|---|---|---|
| Q-1 | One `aria-label` per button (Approve, Decline, Cancel, Start, Mark answered, "I have read it") | `PeopleForms.test`: the attribute itself, because jsdom cannot show the fault |
| CI: `INPUT` | It came from a "use client" file, so the /people search fields got an error text as their class. It now comes from `fieldStyle.ts`, and `client-values.test.ts` scans for it; both files are the coordinator's, copied unchanged. The scan names nothing under people/ or calendar/ | `client-values.test` |
| CI: `getByLabel("Search")` | `getByRole("searchbox", { name: "Search" })`. The other `getByLabel` calls use labels tied by id, whose text does not include options | the spec itself |
| S-1 | Unchanged. `TODO(user question, 2026-12-26)` in `28_people` section G, with the statement to run if the answer is "HR only". The policy itself is in a merged migration, so the mark cannot sit there | none |
| S-2 | A request HR has started does not go back to open, for the person or HR | people, 3 |
| S-3 | Aadhaar with any one to three separators is refused. `0091` before an Indian mobile number counts as `+91`. Not every leading `00`: bank account numbers start with 00 too | people, 3 |
| S-4 | "Notice" and "On leave" only for HR, the Founder and the Business Head. Everyone else gets "Active", in the table, the filter, the address and the profile, and no "Last working day". The loaders do it, so the real status never reaches the page | pages, 14 roles; model |
| S-5 | `team_away` reaches back to the Monday of the week a month ago. Older weeks on the calendar say so. docs/04 now names the team as built (direct manager only) | people, 3; calendar page, 3 |
| S-6 | Nobody ticks or unticks their own documents: not by the function, the table or the checklist. HR's own page says another HR person does it, or that there is none yet and it stays open | people, 7; pages; forms |
| Q-2 | The alert stays open on leave and on notice | documents, 3 |
| Q-3 | A new manager is asked about waiting leave and the old message is marked done | people, 3 |
| Q-4 | Plain text without a link. The menu still has both links | pages, 3 roles |
| Q-5 | No leave before joining, after the last working day or for someone who left. Leave that has started is cancelled by HR only, and not their own. HR has a Cancel button for it | people, 5; model; pages |
| Q-6 | Unticking the documents opens the checklist item again | people, 2 |
| Q-7 | "Personal phone: this looks like..." instead of a table name | people, 2 |
| Q-8 | Joining tab for an item's owner; own requests named by their first words; no form when no HR person could answer; HR is asked when the manager covers for the person, and the page says who decides; a missing employment type stays "Not recorded" | people, 2; pages; forms; actions |
| Q-9 | The three rules now have tests: emergency contact, people who left, an acknowledged policy | people |

## Real output

```
kdb, affected files (triggers, calendar, delivery, alerts, rls, schema):
kdb summary: files=77 tests=10318 failed_files=0

kdb, all, on a fresh database:
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1      <- the known stand-in gap, #10
kdb summary: files=118 tests=12547 failed_files=1

Mutant 1, the own-documents rule removed:   triggers/people 4 tests fail
Mutant 2, "Away" without a limit back:      triggers/people 2 tests fail

typecheck      ok
lint           ok
format:check   All matched files use Prettier code style!
test           Test Files 1 failed | 120 passed (121), Tests 1 failed | 1832 passed (1833)
               the failure: client-values.test.ts names app/(app)/studio/page.tsx: INPUT
spec/spec.py   no diff
```

The one web failure is expected on this branch: the merge with p1-foundation (9c90c29) fixes `studio/page.tsx`. `pnpm build` was not run in this round.

`triggers/people` has 109 tests (was 74), `alerts/09_document_rules` 23 (was 20). The leave tests moved from 2027 to 2055, which has the same weekdays, so that none of them starts to fail when the date passes.

## Merge notes

- Types need no new run: the public functions kept their names, inputs and outputs. The new ones are in `private`.
- New shared files: `tasks/_components/fieldStyle.ts` and `src/client-values.test.ts`, byte for byte those of 9c90c29. `BlockerForms.tsx` is untouched here.

## Worth knowing

- **S-4 is on the pages only.** Any signed-in person can still read `employment_status`, `exit_on` and `probation_ends_on` by a direct call, as since P1-T03. Closing that means hiding the columns, which other pages and functions read. That is more than a small change.
- When a manager leaves, their waiting leave requests are not passed on by a message; HR sees them on the Leave tab. This belongs to Handover (P4-T09).

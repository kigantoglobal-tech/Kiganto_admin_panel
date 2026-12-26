# P4-T09 build report, round 1

Handover (`/handover`) and People and roles (`/admin/people-roles`). Branch p4-t09 from 635a89e. Nothing committed. The browser spec has not been run: GitHub runs it. `kdb.sh all` and `pnpm build` were not run either, as the brief asks.

**Types must be regenerated**: one new table (`handovers`) and eight new public functions. The web typechecks without it, because the client is untyped.

## Changed files

- Database: `20261226090000_32_people_changes.sql`, `20261226090500_32_handover.sql`.
- pgTAP: `handover/01_people_changes` (67), `handover/02_handover` (58).
- Web: `handover/**`, `admin/people-roles/**` (new), `people/[id]/page.tsx`, `people/_components/PeopleParts.tsx` (the search form can be used by another page), `lib/nav.ts`, `e2e/f24-handover.spec.ts` (label e2e79).
- Spec and docs: `spec/spec.py` (table `handovers`) with its generated files, `docs/02` F24 and F27, `docs/04` §7, `docs/09` §4.

## What was done

**Handover.**

- One definition, `private.handover_kinds()`, lists 37 kinds: where each lives, when it is open, who moves it, who may receive it. The list, the counts and the moves all read it.
- `hand_over()` runs as the signed-in person: one ordinary update per record, so every policy and guard of a single change applies. For 29 kinds a test compares it with the single change, for each of the five seeded roles that may open the page: the same answer everywhere. The other nine roles move nothing.
- The check runs the same moves and undoes them. Each kind moves as a whole or not at all, with the reason beside each record that stands in the way.
- Each receiver gets one message. `handovers` keeps who took over what; every record keeps its own history too.
- A record the reader cannot open is counted, never named.
- `/handover` without a person lists first who can no longer sign in and still holds something, then who is leaving.

**People and roles.**

- `change_person_place`: role, unit, department and manager in one save. `set_person_exit`: last day, "has left", and either taken back. `grant_remit`: units and departments for an Operations Head. `person_changes`: who changed what and when, from the audit log.
- Until now the Founder and the Business Head could change a role but could not write anyone's department, manager or last day: no policy let them.
- Nobody changes themselves. The last Founder and the last Portal Admin who can sign in are kept, on every way in, by a trigger.
- An exit ends sessions and closes the account through P1-T06's own trigger. Taking it back lifts that ban only, and first ends whatever is left of old sessions.
- An old form never overwrites: only changed fields are written, and only while they hold what the form showed.

## Commands run and real output

Private database (`t409`). Affected files on a fresh `up`: handover, all of rls, alerts, schema, access, notifications, helpers and seed, and people, joiner, audit, tech and task files. Three files failed there, only on counts and lists that the new table and the new auth function move (`rls/03_policy_shape_t04`, `triggers/audit`, `triggers/audit_hardening`):

```
kdb summary: files=92 tests=11318 failed_files=3
```

After updating those pins, with every other file of triggers, calendar and auth:

```
kdb summary: files=27 tests=4675 failed_files=1
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1      <- the known stand-in gap, #10
```

On another fresh `up`, from the final migrations: handover, schema, alerts, access, people, joiner, audit, the shared rls files, and delivery, threads, integrations and search:

```
kdb summary: files=71 tests=6218 failed_files=0
```

So every pgTAP file ran at least once except `imports/brand_uploads`. The per-role files (`rls/30` to `44`) ran before one last rename of a private function, not after it.

Two people at the same moment (two connections, by hand):

```
same two tasks, two receivers   first: moved 2
                                second waits, then: "It is not with them any more: someone moved it since you opened the page"
                                one row in handovers, one message
two Founders demote each other  first: done
                                second waits, then: "Asha T. is the only Founder who can sign in. Give someone else that role first, and let them sign in once"
```

Four mutants, all caught:

| Mutant | Failing tests |
|---|---|
| The person may open their own handover | 02: 7, 36 |
| Any reviewer is accepted for a task | 02: 23 |
| A Portal Admin who never signed in counts as another one | 01: 30, 31, 32 |
| Single messages are not held back | 02: 46, 56 |

Web:

```
typecheck      ok
lint           ok, no warnings
format:check   All matched files use Prettier code style!
test           Test Files 154 passed (154), Tests 2342 passed (2342)
spec/spec.py   ok: 115 tables, 1663 columns, no further diff on a rerun
playwright     1 test in 1 file (listed, not run); its fixture SQL was tried on the private database
```

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| F24 e2e | `web/e2e/f24-handover.spec.ts`, axe and 375 px with a 120-letter word. **Not run yet**: GitHub |

## Tests of other tasks that were changed

- `rls/03_policy_shape_t04`: 115 tables, 345 policies. `triggers/audit`: 104 of 115 audited. `triggers/audit_hardening`: 101 stamped tables, 15 auth functions.
- `lib/nav.test.ts`: the Founder now has Handover too. `people-pages.test.tsx`: the plain text of Q-4 became links.

## Choices to confirm (`TODO(user question, 2026-12-26)`)

1. **The Portal Admin reads People and roles and changes nothing.** docs/09 lists the role for the page; docs/04 gives it no right over people.
2. **HR opens it too**, within docs/04 §7: roles between employee, sales executive and talent, no Team Lead's department, no last day for the Founder or the Business Head.
3. **Open work never blocks an exit.** The page says what is left and wants a tick; the manager is asked to hand over. Access must be able to end at once.
4. **The manager is told what to hand over and by when, not that the person is on notice** (docs/04 §6 keeps that for HR and the top).
5. **Units and departments an Operations Head oversees end when the role does.** Brand and project access stays.
6. **Handover is in the menu of everyone who manages people**, not only Team Leads and HR, because the messages link there.
7. **Nobody hands over their own work.** Before long leave, their manager does it.

## Worth knowing

- **HR cannot move tasks, brands, projects or deals** (docs/04 §3 gives it none of them). It sees how many there are and who moves them.
- **The Business Head cannot move Studio items, campaigns, content, ad accounts or SEO work**: docs/04 gives it read access there, and a bulk move may not do more than a single one. The page names the Team Lead.
- When both department and manager change, the new manager often cannot open tasks of the old department. So the earlier manager is asked too and may open the handover, for what they can open and without counts.
- A joiner approval stays with the person it was sent to: HR cancels it and asks again, as before.
- HR and others can still set a last day by a direct call to the table, as since P1-T03. The last-Founder and last-admin rule holds there; the confirmation and the message to the manager do not.
- An alert about a record moves with the record at the next check. Alerts can be handed over by hand as well, only within the reader's line.

## Not done

- After the full web test, one label of the exit form changed; its own tests and the typecheck were run again, not the full run.
- **`people_costs` and brand profitability are not built** (Q-28 is unanswered).
- **No alert for remaining work after the last day**: docs/03 names none. Handover lists those people first.
- Releases, incidents and task templates name no person in the data, so there is nothing to reassign. Templates are listed with the department.
- Future meetings somebody organised stay with them: the organiser is fixed by design (P1-T04b).
- No remark badges on the two new pages.
- `handovers` lines from the browser test stay in the test database: nothing is deleted from a business table (G-17).

## Merge notes

- Shared files: `spec/spec.py` and its generated files, `docs/02`, `docs/04`, `docs/09`, `lib/nav.ts`, `PeopleParts.tsx`.
- `alerts.run`, `alerts.targets`, notification kinds, `audit.excluded_tables` and the cron functions were not re-created; no function of another task was replaced (`tools/dupfn.py` names none of mine).
- The pins for the table, policy, audited and stamped counts are ones other branches also move.
- A later table or column that names a responsible person needs a line in `private.handover_kinds()`.

## git status --short

```
M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/09-ui-ux-spec.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/rls/03_policy_shape_t04.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/triggers/audit.test.sql
 M supabase/tests/triggers/audit_hardening.test.sql
 M web/src/app/(app)/people/[id]/page.tsx
 M web/src/app/(app)/people/_components/PeopleParts.tsx
 M web/src/app/(app)/people/people-pages.test.tsx
 M web/src/lib/nav.test.ts
 M web/src/lib/nav.ts
?? orchestration/reports/P4-T09-build.md
?? supabase/migrations/20261226090000_32_people_changes.sql
?? supabase/migrations/20261226090500_32_handover.sql
?? supabase/tests/handover/
?? web/e2e/f24-handover.spec.ts
?? web/src/app/(app)/admin/people-roles/
?? web/src/app/(app)/handover/
```

---

# Round 2 (after the combined review and the first CI run)

From 597e13a. Both migrations were changed in place. Nothing committed. The browser spec has not been run here. This round replaces what round 1 says about 300 things at a time, about HR taking any exit back, and about future interviews.

**Types must be regenerated**: `hand_over` has a fourth argument, `p_before`. The web typechecks without it.

## Each point

| Point | What changed | Test that fails without it |
|---|---|---|
| M-1 | The receiver's membership ends on the same last day. The list says from when and until when. A membership that has not started passes over whole, so nobody keeps a day of it | 02: 4 tests |
| M-2 | Someone who has lost access comes back as anything but employee, sales executive or talent only through the Business Head or the Founder, also by a direct write (trigger `people_51_return`). Units and departments to oversee end with an exit, at the latest on the way back. The page tells HR who does it. A last day still ahead HR takes back for anyone it may change | 01: 9 tests; web: 2 |
| M-3 | At most 100 in one call. The page sends parts: the first of 25, the next ones aimed at 2 seconds. It says "Handed over 50 of 320". A part stopped by the clock is sent again, half as large; if that fails too, it says how many of what were handed over, and the rest stays in the plan. A receiver still gets one message: the next parts bring the unread one up to date | `parts.test`: 8; `HandoverBoard.test`; `actions.test`; 02: 3 |
| M-4 | What an earlier kind of the same hand-over took along counts as moved, or goes on to the person chosen for it | 02: 4 (one deal in onboarding, one item of another deal) |
| L-1 | A closed account does not count as somebody who can sign in. A ban left behind by an exit is lifted although the status is already right | 01: 4 |
| L-2 | One lock for every change of a manager, and a check all the way up (trigger `people_52_no_circle`), so a direct write is covered too | 01: 2; two connections below |
| L-3 | Receivers and records are locked before anything is read | 02: 3; two connections below |
| L-4 | `finish_handover` refuses unless a hand-over has just run | 02: 1 |
| L-5 | Both rules have tests | 02: 3; 01: 1 |
| L-6 | "The first 300 are shown. Hand these over and the next ones appear." | web |
| L-7 | Blocked tasks and blockers that wait for the person are kinds of their own and move. Decisions and requisitions they raised are listed. Joiner sheets in draft and other meetings are named in F24 | 02: counts and rights |
| L-8 | The list says who is on approved leave and until when, through `team_away`, so only to those who may see it and never why | `data.test`, `HandoverBoard.test` |
| L-9 | One full stop | `model.test`, `actions.test`, `HandoverBoard.test` |
| CI, line 339 | "Take back" and "End" begin their name with the words on them; a test checks every button and link of the board | `HandoverBoard.test` |

**Browser spec**, read to the end again. Changed: "Take back"; the page is loaded again before axe after a save; axe waits until the buttons have stopped fading; HR is no longer the one who brings the Team Lead back (M-2), the Business Head does.

## Hiring (P4-T07)

Built now. A kind whose table does not exist is left out, so nothing has to be added after the merge.

- **Interviews they booked** can be ticked: they are called off through `cancel_interview` and wait to be booked again. The plan says "Called off, to be booked again".
- **Interviews to take part in** and **requisitions they raised** are listed only.
- **Candidates** go to Talent or the Business Head, as P4-T07's guard has it. Until the merge HR can still move them too.
- `handover/03_hiring` tests this. Without the tables it holds one test. I ran it and the other two files on a database with P4-T07's migration from p1-foundation applied on top: all pass.

## Time (M-3), check of tasks on this PC, seconds

| Who | 25 | 100 |
|---|---|---|
| Business Head | 0.35 | 1.5 |
| Team Lead | 0.5 | 2.2 |
| Digital Marketing Head | 0.5 | 2.1 |
| Operations Head | 1.0 to 1.3 | 3.7 to 3.9 |

For the Operations Head the first part of 25 makes the next one about 40, so no part reaches 3 seconds. Ten other databases were running.

## Commands run and real output

```
kdb, fresh `up`: handover, people, person and joiner setup, onboarding, brands, lead intake, audit, auth, access, schema, alerts, rls
kdb summary: files=88 tests=11338 failed_files=1
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1      <- the known stand-in gap, #10

the same database with P4-T07's migration on top:
ok handover/01_people_changes.test.sql plan=83 ok=83
ok handover/02_handover.test.sql plan=79 ok=79
ok handover/03_hiring.test.sql plan=11 ok=11

Mutant 1, what an earlier kind took along is forgotten:   02: 69, 70, 71 fail
Mutant 2, a report moves without the rules:               02: 77, 78 fail

two connections: a circle of managers      second refused: "Race 1 reports to Race 2, so it cannot be the other way round"
                 the receiver leaves       second refused: "Race 2 no longer works here"
                 the same task twice       second refused: "It is not with them any more: ..."

typecheck      ok
eslint         ok (the changed files)
vitest         Test Files 23 passed (23), Tests 355 passed (355)   (handover, people-roles, people, nav, auth, client values)
clientserver.py found 0 | clientconst.py found 0 | linkscan.py 1, the false alarm of round 1
format:check   All matched files use Prettier code style!
```

## Worth knowing

- **"Each kind as a whole" over several parts.** The check covers all parts first, and a kind with a problem in any part is not sent at all. If something changes between the check and the hand-over, a kind can move in part; the page then names what stayed.
- A check of a later part first repeats up to 100 moves of the kinds later ones build on (leads, managers, Account Managers, teams). With more than 100 of those in one plan, a check may refuse something that would work after they have gone.
- The email or push about a large hand-over may carry the count of the first part; the bell shows the full one.

## Not done

- The full web test, `kdb.sh all`, `pnpm build` and the browser spec were not run.
- Screen and keyboard were not tried in a running app.

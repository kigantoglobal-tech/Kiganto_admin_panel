# P4-T07 build report, round 1

Hiring: requisitions (pre-filled from `capacity_overload`), candidates, interviews. Branch p4-t07, built on 9ef6853. Nothing committed. The browser spec has not been run: CI runs it.

## What was built

**Database** (`20261226070000_31_hiring.sql`). No policy of `requisitions` or `candidates` was changed, so nobody reads a row they did not read before.

- **Requisitions.** Filed as a draft only. `decide_requisition`: the Founder or the Business Head, never whoever raised it, and only the version they saw. The Business Head's own goes to the Founder. After approval the department, role and reason stay; `move_requisition` opens, holds, fills or cancels (Talent, Business Head).
- **Candidates.** Added to an approved or open requisition. `move_candidate` is the only way to change the stage, the offer and the joining: one step forward or back, out with a reason, back in to where they were. New table `candidate_stages` keeps every step with who and why.
- **Interviews.** New table `interviews`: asked for by a day, then booked through the calendar's own `save_meeting` (clashes, India time). The meeting is named for the role. Its title, agenda, outcome and guests are guarded, because the managers of everyone on it can read a meeting.
- **Feedback.** New table `interview_feedback`: each interviewer's own, sent once, after the start. An interviewer reads the others' only after sending their own.
- **Free text** refuses card, account, PAN and Aadhaar numbers (P4-T06's check) and salaries ("CTC 6", "6 LPA", "salary of 40,000").
- **Capacity.** `capacity_gaps` gives the department, the number of overloaded people and their usual role, never who.
- **Bell.** The role only, never a candidate's name.
- **Retention** (`TODO(Q-30)`). 12 months after closing, a nightly job clears the name, email, source, reasons and interview notes of whoever was not hired. The stages stay. The audit log masks names and texts from the start.

**Web**

- `/hiring`: Requisitions (with "From capacity alerts"), Candidates (board, list, rejected or withdrawn), Interviews (mine and all). The menu entry already existed.
- `/hiring/new`, `/hiring/[id]`, `/hiring/candidates/[id]`.
- Open forms never overwrite newer data. Details save only changed fields over the value the person saw; decisions, moves and bookings name the version they were filled from.
- `/calendar/[id]`: a link from an interview to the candidate, for those who may see them.

## Commands run and real output

```
kdb, fresh database: hiring, people, joiner, alerts/, rls/, schema/, calendar/, delivery/, threads/, seven more groups
kdb summary: files=105 tests=11567 failed_files=1
FAIL threads/08_claims.test.sql plan=15 ok=14 not_ok=1
     only threads.person_sees switches claims    (have: private.reads_hiring)

after the fix, the changed functions replaced in that same database:
ok triggers/hiring.test.sql plan=147 ok=147
ok threads/08_claims.test.sql plan=15 ok=15
kdb summary: files=8 tests=470 failed_files=0
```

That failure was a real fault: a helper of mine answered as another person, which a security rule allows in one place only. The helper now works it out from the person's own row, and a test checks that it never says yes for someone the database would refuse. The final migration file was not applied once more to an empty database; CI does that.

An earlier build of the same database ran the remaining files (`rls/90`, `rls/qa*`, `schema/`, `search/`, `triggers/`, `access/`, `seed/`): 31 files, 4,926 tests, one failure, a count of tables in `triggers/audit_hardening`, now updated. `kdb.sh all` and `pnpm build` were not run, as the brief says.

Four mutants, all caught:

| Mutant | Failing tests in `triggers/hiring` |
|---|---|
| Whoever raised a requisition may decide it | 5 |
| An interviewer reads the others' feedback at once | 1 |
| Anyone may be an interviewer | 16 |
| A move ignores the stage the person saw | 50 |

Two live sessions at the same time, on committed rows of the private database:

```
two people move one candidate            second: move_candidate: moved since you opened it   (one step, one interview)
an edit while it is being approved       second: the department, role and reason stay as approved
an approval while it is being edited     second: decide_requisition: changed since you opened it
two people book one request              second: only the organiser changes a meeting        (one meeting)
adding to a requisition being cancelled  second: candidates: the requisition is not open
```

Web:

```
typecheck      ok
lint           ok, no warnings
format:check   All matched files use Prettier code style!
test           Test Files 133 passed (133), Tests 2045 passed (2045)
spec/spec.py   ok: 117 tables, 1666 columns, 74 enums, 117 KPIs, 45 alert rules; no further diff on a rerun
playwright --list e2e/f21-hiring.spec.ts   1 test in 1 file (listed, not run)
```

The mutants and the live sessions ran before the last two changes (the booking version and that helper). The tests found two more faults. The duplicate-email check refused every later edit of a candidate. An old "Book it" form in a second tab could move an interview the same person had already booked. Both are fixed and tested.

## Acceptance criterion

| Criterion | Evidence |
|---|---|
| F21 (hiring) e2e | `web/e2e/f21-hiring.spec.ts` (label e2e67): alert to joining, five roles, axe and 375 px with a 60-letter word. **Not run yet**: CI |

## Defaults used, to be confirmed by the user

- **Interviewers** are only people docs/04 lets see the candidate: Founder, Business Head, HR, Talent, the department's Team Lead. An employee cannot interview in the panel. `TODO(user question, 2026-12-26)`
- **Feedback**: who reads whose, as above. docs/04 did not say. `TODO(user question, 2026-12-26)`
- **Consent**: a candidate is not submitted to the hiring manager until the day they agreed that we keep their details is recorded. `TODO(Q-30)`
- **Retention**: 12 months after they were rejected or withdrew, or after the requisition closed. The clearing cannot be undone. The job starts on staging and production with this migration; the first row it could touch is a year old. `TODO(Q-30)`
- **HR** only reads candidates (docs/04 "R"), and records the answer to an offer and the joining. Before, HR could write every field by a direct call.
- **"Joined"** is said by HR or the Business Head, not by Talent (spec).

## Tests of other tasks that were changed

- `rls/21_people`, `rls/28_column_guards`, `rls/29_column_guards`, `rls/qa_p1t04b_probes`: a stage was written directly, and HR could change a candidate's details. Both are refused now.
- Counts and lists: `rls/02_policy_shape`, `rls/03_policy_shape_t04` (117 tables, 351 policies, 40 hidden columns), `rls/27_column_guards`, `triggers/audit`, `triggers/audit_hardening`, `triggers/qa_p1t05_probes`, `delivery/qa_p1t12_r3_probes` (seven functions insert notifications).

## Shared files

- `spec/spec.py`: three tables, four columns, the inputs of TAL-03 and TAL-04. `docs/02` F21, `docs/04` §3 note 9 and §6.
- `web/src/lib/enums.ts`: the word for a draft requisition is "Waiting for approval".
- `web/src/app/(app)/calendar/[id]/page.tsx` and `calendar/_lib/schema.ts`: the link and two messages.
- `/hiring` uses `people/_components/Filled.tsx` and `PeopleParts.tsx` (`Card`, `TabLinks`) as they are.

## Merge notes

- **Types must be regenerated** (three tables, four columns, 15 public functions). The web builds without it.
- `audit.secret_columns()` is replaced (one line added). No other branch replaces it. `alerts.run`, the notification kinds and `column_guard_rules` were not touched, and there is no new alert rule: docs/03 names none.
- p4-t06 has moved on to 635a89e since I branched. The table, policy, hidden-column, guard and notification counts above will meet the ones changed there.
- For P4-T02: TAL-03 needs `candidate_stages`, since `candidates.stage` holds only the last step. TAL-04 needs `interviews.wanted_by` with `meetings.starts_at`.

## Not done, or worth knowing

- **No CV or file on a candidate.** The spec has no field for it, and a file would also need clearing after 12 months.
- **The panel does not write to the candidate.** Whoever books tells them. Putting their address on the meeting would show it to the hiring Team Lead, who may not read it.
- **The joiner sheet is started by hand.** HR gets a link; the name is not carried over, because it would end up in an address.
- **Page remarks on Hiring** are read by every Team Lead. The page asks people not to name candidates there; the database cannot check that.
- **The salary check** knows the usual words only. "They want 45 thousand" would pass.
- The Calendar's "Interviews" view still shows Talent only meetings they may read. Every interview is on `/hiring`.
- A Team Lead who only stands in for the department (cover, or extra access) can see its candidates, but is not offered as an interviewer and gets no bell message.
- A requisition has no owner field, which TAL-01 mentions; its inputs in the spec do not use one.

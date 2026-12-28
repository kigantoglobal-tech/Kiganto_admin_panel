# P5 design round: third look

Branch `p5-rev` at `7d751ee8`, 28 December 2026. Three parts: the findings of `P5-DESIGN-review-2.md`, who checks whose tasks (`20261229031000`), and `20261228097000`. Sheets, the scorecard and TL-02 to TL-04 are left out as told. Nothing was fixed or committed.

**Verdict: FAIL**, for one new major with a small fix: a task that waits can end up on nobody's list. Nobody reads, approves, changes or cancels more than decided, but for one word on notes (minor 3). The findings of the second look are gone.

"Tried" = run in a private database (`rv2`, removed afterwards), every probe rolled back. "Read" = seen in the code only.

## 1. Findings of the second look

| # | Gone? | Probe |
|---|---|---|
| N2 list without a department | **yes**, tried | A list for one person, as all 14 roles. For HR: Founder, Business Head, HR. For Finance: Founder, Business Head, Finance. For an employee: also their Team Lead and the two heads. For the role Finance: Founder, Business Head, Finance. `recurring_people()` gives the same. The hint in the form is corrected |
| 3 request for an ad | **yes**, tried | Section 3 |
| 5 weekly summary on the home | **yes**, tried | My seven cases again: home, page and alert agree in all. Nobody led, Team Lead appointed 1 minute later: none, "not due", nothing. One related point is left: a head who led at the due time is still named as owing it, on all three |
| 6 "100%" of the caps | **yes**, read | The same function as the ads board |
| 7 0% for 0.6 | **yes**, read | At least 1 |
| 8 no working days | **yes** | `delivery/10` |
| 9 who checks without a manager | **yes**, tried | Employee: the Team Lead of the department. Business Head: the Founder. Sales executive: Head of Sales. Talent: HR. Head of Sales, HR, Finance: Business Head |
| to know: file loaded twice | said on the page now | read |

## 2. Who checks whose tasks

### What holds (tried)

- **Reading.** Every table, view and argument-free function read as 20 people, with the rule and with an empty one. Only `tasks`, `task_events` and `threads` differ, and only for the Heads of Sales and HR, by the tasks of Sales and Talent.
- **Deciding.** With and without the rule, each of 19 people as cover of the Head of Sales, of HR, and with a cover of remarks only: 14,820 tries of 13 actions. Nobody lost anything. New are only read, start, approve and send back, on Sales, Sales Operations or Talent, plus the note of minor 3. No cancel, title, day, person, reviewer, department, link, and no approval together with another change. A cover of remarks gives nothing.
- **Own tasks.** Never one's own, never those of the person one covers for. The own tasks of the Head of Sales and of HR: Founder and Business Head only.
- **Two with the role.** Both may decide on the people of Sales; neither on the other's tasks.
- **Task moved to another brand or department while it waits:** the Head of Sales still decides, beside the Account Manager of the brand or the heads of the department, and it stays on their list. Giving it to somebody of SEO while the Head of Sales stays the reviewer is refused (42501).
- **Head of Sales left and no other there:** the nightly job names the Business Head.

### Major

**1. A waiting task is on nobody's list when its person leaves Sales or Talent.**
The job names the Head of Sales as checker. They may decide only as long as the person is in Sales. A named Team Lead keeps deciding; the Head of Sales and HR do not. Tried through the panel's own right: HR moves the sales executive to SEO while a task waits.

```
before    approves: founder bh hos hos2    on the list of: hos    alert to: hos
after     approves: founder bh             on the list of: -      alert to: hos
          the Head of Sales reads it, cannot decide, and is told "moved: hand over their open work"
the same with a Team Lead as checker: they still approve it, and it stays on their list
```

The task keeps its reviewer, so neither "Waiting for my decision" of the Business Head nor of anybody else has it, and the alert "Review waiting" has no escalation. It also counts as not closed in time for the person. The same happens:

- when the Head of Sales or HR gets another role;
- when the person moves from Sales into Talent: HR may decide, but has it on no list;
- when the Head of Sales has left and another one is there: the new one may decide, but it is not on their list. Handover shows it to the Business Head, as for every checker who leaves.

**Fix:** when the department or role of a person changes, give their open tasks a new checker by `private.task_checker` where the named one may not decide any more. Smaller: in `home_task_reviews` and `home_waiting`, treat a reviewer who may not decide as no reviewer; then the Business Head has it.

### Minor

2. **HR can open somebody's tasks by moving them into Talent.** HR changes departments (docs/04). Tried: HR moves an employee, a sales executive, an Account Manager or the Portal Admin into Talent without anybody else; the waiting task of the moved sales executive is then read and approved by HR. Leads and heads are refused. It is in the audit log and the person is told, so it is no quiet way. **Fix, if wanted:** a move into Talent needs the Business Head or the Founder.
3. **A cover can write notes on these tasks.** Whoever covers approvals and is an Account Manager, a head, a Team Lead or an employee can add a `task_events` note. The Head of Sales and HR cannot, and docs/04 says they and their covers change nothing else. **Fix:** ask `only_checks_task` in `task_events_insert`, or say it in docs/04.

**To know:** a Head of Sales on leave without a cover is still named by the job, and the task waits for them alone on the lists. The other Head of Sales and the Business Head may decide. It is the same for every checker on leave.

## 3. `20261228097000`

**Who may close a request for an ad** (tried, 22 people): Founder, Business Head, the two heads, the Account Manager who asked, whoever covers their approvals, and Studio's Team Lead. Not a Studio employee, not the Head of Sales, not a cover of remarks, not an account without a person.

**Effect on BH-03, DMH-03 and OPS-02** (tried, six handoffs, none accepted):

```
closed after the agreed day:             0 of 6 stays 0 of 6
four closed on the agreed day by Studio: 0 of 6 becomes 0 of 2
an ordinary decline with the words "No longer needed: busy" typed by hand: 0 of 2 becomes 0 of 1
```

**Minor 4. Studio can take its own late answers out of the KPI.** Up to the end of the agreed day the receiving side can close what it never accepted, and it counts nowhere. An ordinary decline does the same when its reason starts with these words. **Fix:** leave out only what the asking side closed or what had been accepted, and go by a mark, not by the text of the reason.

**Reads for lists** (tried):

- `handoffs_to_move`: 22 people, doubled, unknown and null ids: 0 differences from the single question.
- `meetings_busy`: 22 people, 7 days: 0 differences, 21 different answers, so titles stay hidden as before. An empty question, a wrong order of times, no list, a list of numbers and 41 questions are 22023, as the single function has it. A null person: nothing. Visitors 42501.

## 4. Tests

```
ok delivery/10_who_checks 34    ok look/04_second_look 20    ok delivery/09 47    ok triggers/work_tasks 147
ok rls/34_role_sales_head 317   ok kpis/40_performance 50    ok handover/02 81
kdb summary: files=7 tests=696 failed_files=0
```

`delivery/10` has no case for a person who changes department while a task waits.

## 5. Not checked

- No web tests this time and no browser: the pages of part 2 and 3 (Team tasks, the buttons, "No longer needed") were only read in part.
- No e2e, no real Supabase stack, no full test run, no mutants.
- Two people deciding at the same moment.
- The new handover kind "recurring work" beyond its own tests.
- Sheets, the scorecard and TL-02 to TL-04, as told.

FAIL

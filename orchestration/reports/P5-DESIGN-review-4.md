# P5 design round: fourth look

Branch `p5-rev` at `4a3aec27`, 29 December 2026: `20261229032000_06_checker_stays_right.sql`. Nothing was fixed or committed.

**Verdict: FAIL**, for one new major: finding who checks a task is far too slow. The major and the two minors of the third look are gone, and I found no way to leave a waiting task on nobody's list.

"Tried" = run in a private database (`rv2`, removed afterwards). "Read" = seen in the code only. The PC was busy, so take the times as sizes: the same call took 70 to 240 ms.

## 1. Major: finding the checker takes about 100 ms for each person

`private.task_checkers` asks the costly `can_be_task_reviewer` about people who are no candidates. Tried with 200 people:

```
private.task_checker, a call:   20261229030000: 2.8 ms    20261229031000: 144 ms    20261229032000: 243 ms (70 to 95 ms at other times)
```

It came with `20261229031000`. I should have found it in the third look, but measured no load there. What it does, with the 50 templates of the starter list:

| | Measured | Limit |
|---|---|---|
| **Recurring work** (`recurring_people`), 35 people | Business Head 5.2 s, Team Lead 7.4 s | 8 s for a signed-in request |
| the same, 70 people | 18.8 s, 14.2 s | |
| the same, 120 people | 41 s, 22 s | |
| Nightly job, 200 people | 62 s, and 70 s when there is nothing to make (1.4 s and 1.0 s in the second look) | 15 minutes |
| The Business Head leaves, with 251 open tasks to check, 200 people | 17.8 s | 8 s |

- **The page Recurring work stops working** once the starter list is loaded: with 35 people a Team Lead is just under the limit, with 70 everybody who leads is over it.
- **A change of people can fail because of it.** With the 8 seconds of a signed-in person, the last row of the table ends in "canceling statement due to statement timeout", and the person's change is undone. The trigger catches errors, but Postgres does not hand a timeout to `when others`. So "Never stops the change" does not hold when somebody checks many tasks.

**Fix** (tried): first take the candidates in a materialized step (managers, the two at the top, the roles of the rule, the lead of the department), then ask `can_be_task_reviewer` about those only. 70 ms became 5.5 ms, with the same answer for 60 of 60 people. A Business Head with 57 tasks to check leaves in 0.3 s. The page still took 10.7 s for the Business Head at 200 people, because it asks twice for each person of each list: ask once for each person, department and client. Add a test with a time or a count of calls, as `rls/90_perf` has.

## 2. The third look: gone?

| | Gone? | Probe |
|---|---|---|
| Major: a waiting task on nobody's list | **yes**, tried | HR moves the sales executive to SEO: the Business Head has the task, is told once, and may approve it |
| Minor 3: notes by covers | **yes**, tried | Six people covering the Head of Sales: no note, and all still approve |
| Minor 4: Studio takes its late answers out of the KPI | **yes**, tried | Six requests due today. Studio closes one never accepted: 0 of 6 stays. Accepted in time, then closed: 1 of 6. Closed by who asked or their cover: 0 of 5. The typed words: 0 of 6. The mark by hand: refused for all three tried |

**New ways to lose a task.** Every person had one waiting and one open task. After each change I asked for each waiting task whether somebody has it on their list and may approve it. "Lost" was none in all of these:

- four people moved in one statement; swaps of Head of Sales and sales executive, and of Head of Sales and HR; the checker leaves and the person moves in one statement
- Sales to Talent to SEO, and there and back
- a person without a department; all Heads of Sales and all of HR leave
- a last day that passes by its date alone, before and after the night
- the checker on leave; a department without a lead; a Team Lead who becomes an employee
- the only Business Head leaves, also with the Founder on leave, or becomes a Head of Sales; their own task goes to the Founder
- the checker covers for the person: the others have it meanwhile, and when the cover ends it is the checker's again

## 3. Does the new step do harm?

| Question | Answer |
|---|---|
| Import of 200 people | **No** (tried): check 2.5 s, load 2.8 s |
| Many people changed at once | 158 people get another manager in one statement: 0.4 s. It is slow only when checkers have to be replaced, see the major |
| A write by HR that fails because of a task HR may not see | **No** (tried). HR's move stands. When a task refuses the new checker, there is a warning, the move stands, and no switch is left on. The exception is the timeout above |
| A hand-named checker replaced without need | **No** (tried). 456 pairs of checker and task, with and without a project or a client, against what the named one can really do: 454 agree. The other two are somebody who may decide only through a cover, which is meant. The Digital Marketing Head and an Account Manager named by hand stay when managers or departments change |
| Messages twice | One message for each new checker and change, for several tasks together. None in the quiet first take-over of a sheet. Two moves in a row tell both checkers, so somebody can be told of a task that has moved on |
| History in whose name | In the name of who changed the person, in the history of the task, the audit log and the message. HR's name so stands on a task HR cannot read; HR still reads neither the task nor its history |

## 4. The migration on a filled database

207 migrations, then 16 old tasks of every kind and 300 with a checker from Finance, then the file: 4 seconds.

- Replaced: checkers who may not decide (Finance, Talent, somebody who left, a Head of Sales for somebody of social media, the person themself). The Founder's own task has none now.
- Kept: right ones, a Business Head named by hand, no checker, and everything approved, closed or cancelled.
- No other column of a task changed, no person changed, and **no message was written**. New are only 309 lines of history without a name, and the audit log.

## 5. To know

- **A mistake that is put right does not bring the checker back.** Sales to SEO and back to Sales: the open tasks stay with the Business Head, because they may decide too.
- **The Operations Head can take a request out of their own KPI.** "A head" counts as the side that nobody needs it, and OPS-02 is the Operations Head's own number; DMH-03 is the same for the Digital Marketing Head. It is written down as decided.

## 6. Tests

`delivery/11_checker_stays_right`: 21 of 21. One of my own probes used too much memory and the private database started again by itself; I checked it before going on and repeated the probe in parts.

## 7. Not checked

- Web, browser, e2e, the real Supabase stack, a full test run, mutants. The 8 seconds were set by hand here.
- A live sheet that changes people: only the quiet switch and single changes, not `sheet_rows_take` itself.
- Two changes of people at the same moment, and a task that is open in somebody else's transaction.

FAIL

---

# Confirmation after the fix (29 December 2026, `2b6438b3`)

**Verdict: PASS.** The major is gone. One point about closed ad requests is not what the fix meant (below); it is a decision, not a fault that stops anything. Private database, removed afterwards; nothing was fixed or committed.

**Times**, with my own company of 200 people, 59 clients and the starter list, under the 8 seconds of a signed-in request:

| | Fourth look | Now |
|---|---|---|
| `private.task_checker`, a call | 70 to 243 ms | 0.8 ms |
| Page Recurring work | over 60 s for the Business Head, 46 s for a Team Lead | 0.28 s and 0.37 s; employee 0.25 s |
| Nightly job, first and again | 62 s, 70 s | 0.76 s, 0.13 s |
| Somebody who checks 250 open tasks leaves | 17.8 s | 0.23 s |

**The same answers.** Compared with the functions of `4a3aec27`, word for word:

- Who checks: every one of 206 people with four mixes of department and client, 824 questions, twice: as it is, and with odd people (random managers, some their own, no department, people who left, changed roles, other leads). 0 different.
- May the named checker decide: 1,002 tasks, twice, the second time with random checkers and people who had worked on the task. 0 different.
- The page, line by line for all 14 roles, with 50 people: the same.
- The tasks the night makes: 468, each with the checker the rule names, never the person.

**More than 200 tasks** (1,500 with one checker who leaves, 750 of them waiting):

- The change takes 0.18 s. 200 waiting tasks get the new checker, who has one message.
- The other 550 that wait stand at once on the lists of the Founder, the Business Head and the Operations Head, and of the Digital Marketing Head and the Team Lead for theirs. The alert goes to the right new checker, and the Business Head can approve one.
- The night finishes it, in 1.6 s: no open task is left whose checker may not decide.
- To know: until that night "Waiting for my decision" takes about 2.5 s for people who have none of these tasks (Head of Sales, employee). With 50 left over it is fast.

**Who takes a request for an ad out of the counting** (tried with requests from Performance ads, SEO and Tech): who asked, their cover, the lead of the asking department, the Founder, the Business Head, the Digital Marketing Head for requests of the Agency, **and the Operations Head for all three**. Studio's Team Lead does not: it counts as a decline. The mark cannot be written by hand.

**Not as meant:** the Operations Head heads every unit, so they are always on the asking side too. The new rule for "a head of the receiving side" therefore changes nothing for them, and they can still take a request out of OPS-02, their own number. **Fix, if wanted:** for the Operations Head set the mark only when they asked themself or cover for who asked. Otherwise write it down as decided.

**Tests:** `delivery/09`, `delivery/10`, `delivery/11`, `look/04`: 130 of 130. `supabase/perf/95_who_checks.sql` ends without a difference and within its bounds.

**Not checked:** web, browser, e2e, the real Supabase stack, a full test run.

PASS

# P5 design round: second look

Branch `p5-rev` at `1fd986d7`, 28 December 2026. It repeats the probes of `P5-DESIGN-review-db.md` and `P5-DESIGN-review-web.md`, looks at what the fixes touched, and is the first look at P5-ROUTINE without its second part (who may check whose tasks). Nothing was fixed or committed.

**Verdict: FAIL.** The blocker and all five old majors are gone. Two new majors, both about P5-ROUTINE and both small to fix, and seven new minors.

"Tried" = run in a private database (`rv2`, 204 migrations, removed afterwards; everything rolled back but one test template) or as a throw-away test in `wt/p5-fix/web` (removed). "Read" = seen in the code only.

## 1. The old findings

### Database

| # | Gone? | Probe |
|---|---|---|
| B1 blocker | **yes**, tried | See below |
| M1 HR reads task counts | **yes**, tried | Open tasks told / tasks the caller can open: HR 1 / 1 (was 27 / 1), second HR person none / 0; Founder 28 / 28, Business Head 27 / 27, heads and Team Lead equal |
| m1 emails that came back | **yes**, tried | `delivery/10_brevo` repeats the first probe (limit 10, 20 emails, 8 come back): the second claim gives none, `email_used` stays 8. 60 of 60 |
| m2 weights that are not 100 | **yes**, read | Notice in `TargetsTab.tsx`, with its test |
| m3 pitches | **yes**, tried | Own brand, 1900-01-01, tomorrow, and moving a pitch to 1900: all 22023. Today: accepted |

**B1.** 16 callers (14 roles, a second Business Head, a second HR person), every person with different sums, the formula put on whatever `performance_people()` gives:

```
who | rows | score worked out | of these closed to the caller | any sum given though closed
founder 14 14 0 0     bh 13 12 0 0     bh2 13 12 0 0     hr 13 10 0 0     hr2 13 10 0 0
dmh 2 0 0 0           hos 3 0 0 0      tl 1 0 0 0        the others: no rows
```

Then everybody's sums were changed, and all 143 tables and views and all 57 functions that need no argument were read before and after as each of the 16. Only `performance_people` and `performance_scores` differ, and only for the Founder, the Business Heads and HR. So home, departments, alerts, exports, order and counts tell nobody else anything. On the page the rates, their columns, their sorting and the figure on top hang on the same switch (read). One estimate is left: new finding 4.

### Web

| # | Gone? | Probe |
|---|---|---|
| M1 brand card | yes, tried | "ROAS last 7 days: Meta 3.00×, Google 13.00×"; "Google not read"; "(1 of 2 accounts)" |
| M2 fees | yes, tried | The first reviewer's cases: page and matrix agree. Contract only ₹50,000; line 30,000 and contract 50,000: ₹50,000; draft, paused, starts later: words, no fee |
| M3 unread accounts | yes, tried | Row, tile and strip say "1 of 2 accounts not read today", the strip names it |
| M4 which ad | yes, tried | Name given to exactly the callers who read the handoff. A Studio employee, who reads no ad account, gets the name and no figure; roles that do not read the handoff get nothing |
| 1, 2, 3, 4, 7 | yes, tried | "Could not be loaded", "Not known", "Objectives differ", "Not read in the last 3 hours: Acc b", "Value: Not loaded" without an Approve button |
| 8 to 14, 16 to 20, 22, 23, 5, 6 | yes, read | And their tests, below |
| 15 | not changed, as decided | |
| 21 HeldForm | yes, tried | Section 2 |

Tests of the touched areas in `wt/p5-fix`: 120 files, 1909 passed. pgTAP on `p5-rev`: look/01, look/03, kpis/06_home_blocks, kpis/40, delivery/08_job_time_limit, delivery/09, delivery/10, alerts/04, alerts/15, sheets/01, sheets/02, imports/golive: all pass.

## 2. What the fixes touched

| Part | Result |
|---|---|
| Lists of ids (`20261228095000`) | **Holds.** 14 roles, 16 department codes (a wrong one and null too), 126 projects, 14 deals: 0 differences from the single functions. Null, empty, only nulls: nothing. Doubled: once. Foreign or unknown: no row. 200 ids pass, 201 are 22023 (201 nulls too). `anon` refused; an account without a person gets nothing |
| Weekly summary (`20261228096000`) | **Alert and page agree** for a lead changed 1 minute before, at, and 1 minute after the due time, and for nobody before. The home does not: finding 5 |
| `HeldForm` with the real plan form | **Holds.** Typed text stays when a plan appears and after a refused save; it goes with the person's own save; a removed channel counts as typed |
| `/ai` and `/tech` | **Holds** (read). The answer depends on the project, then the remark, never on the page, so there is no loop. An unknown project stays where it is |
| Percents | 99.6 is 99, 99.99 is 99, 100 is 100, 0.4 is 1, 0 is 0. Two exceptions: findings 6 and 7 |
| Home numbers, 20 a call | 200 people, 59 clients: the slowest call 210 ms |
| Touched e2e specs | Read against the pages: no step that must fail. Not run |

## 3. P5-ROUTINE

**Who may give whom a task: nobody more than today** (tried). 23 people (14 roles and a second Team Lead, Business Head, Account Manager, head and others), each with every department and none, every person, every role, the lead and "every Account Manager":

- Only Founder, Business Head and Team Lead get a template in. The Team Lead only for departments they lead or cover, never for a foreign person, the whole company or every Account Manager.
- Every receiver of every accepted template is somebody the writer can also give a task to directly: 0 exceptions.
- The reviewer is the person: 0. A reviewer the rules refuse: 0.
- **Import:** only Founder, Business Head and Portal Admin may start one. All rows of the Portal Admin are refused, and a foreign person is refused for the Business Head too.
- **A lead who loses the department** can no longer change its template. It goes on for the people of the department, and gives the former lead nothing once they have moved.
- **Edited by somebody else:** a Team Lead can change the words of a Business Head's template of their department (as before), not move it to another department or to the whole company, and not touch a company one.
- **Made twice:** a second run 0; two runs at the same moment, one task a person; another person within the week gets no second one.

**Load** (200 people, 59 clients, the 50 templates of the starter list): first night 454 tasks in 1.4 s, a second run 1.0 s, the next night 108 in 1.1 s; `recurring_people()` 1.6 s for the Business Head. No doubles, no message sent, at most 16 new tasks for one person.

## 4. New findings

### Major

**N1. A live Google Sheet of recurring work drops who gets it, and says "Saved".**
The merge of p5-routine brought `spec/sheet_kinds.sql` and `templates/sheets/task_templates.csv` up to date, but not the block in `20261229000000_52_sheets.sql:290`. P5-ROUTINE-build.md, "For p5-sheets", names this line. Tried, with the headings of our own template file:

```
unused: gives_to, person_work_email, for_role, brand_slug, instructions, due_time, starts_on
row "one person" (Jai), social media  -> Saved -> gives_to lead -> the task goes to the Team Lead
row "role finance", no department     -> Saved -> gives_to lead -> nobody gets anything
```

The tab's card lists the unused columns, the row itself says only "Saved". No test sees it: `sheets/02` uses the old five columns.
**Fix:** copy the generated block into the migration (or a new one), and add a test that the block and `spec/sheet_kinds.sql` are the same.

**N2. Work that a template gives to one person is readable by the whole company.**
`task_templates_select` lets everybody read a template without a department. That was harmless while such a template made no tasks. Now the Business Head can write one for a single person. Tried, with instructions "Private words for HR":

```
template with its instructions, and who gets it: read by all 14 roles, the Portal Admin and employees too
the task made from it:                           read by 3 (Founder, Business Head, HR)
```

The form says "Everybody in the department can read them here", which is not true for these.
**Fix:** without a department, let the Founder, the Business Head and those who get it read it (person, role, Account Managers), the same in `recurring_people()`; correct the hint. If the whole company may read them, the user should say so, and the hint has to say it.

### Minor

3. **An accepted request for a new ad cannot be ended without a new ad.** "Mark done" is gone (fix 20), and the database allows accepted to done only. If the ad is stopped or the client leaves, the request stays open and becomes overdue, and the same ad cannot be asked for again. Tried: decline after accept 42501, a second request 23505. **Fix:** "No longer needed" with a reason.
4. **HR can estimate the score of a Business Head or another HR person from department KPIs.** TL-02, TL-03 and TL-04 are measured for every department, Management and HR too, and HR reads all scopes. Tried: HR reads Management's closure 12/12 and first reviews 15/20, all of them the Business Head's. That is 50 of the 80 points; on-time delivery is missing and the periods differ, so it is an estimate, not the score. P5-FIX-build.md names this way for employees only. It starts to matter now that these people get tasks. It belongs to the question that is with the user. **Fix, if wanted:** these three only for departments led by a Team Lead.
5. **The home still asks who leads today.** Tile `weekly-summaries` in `private.home_facts`: nobody led when the summary was due, a Team Lead appointed 1 minute later: alert none, page "Not due", home "missing". **Fix:** `work.lead_on` there too. Related: when a head led the department at the due time, alert and page say that the head's summary is missing, while the KPI (`kpi.summaries_due`) asks Team Leads only.
6. **"100% of the daily caps" at 99.6%** on the brand page (`brands/_lib/ads-today.ts:158`, `Math.round`); the ads board says 99%. **Fix:** cut as `capPct` does there.
7. **`wholePercent` gives 0% for 0.6 and 0.7 when the target is 1**, against its own comment ("0.4 is 1 and not 0"). **Fix:** never 0 for a value above 0.
8. **One person without working days stops a role's work for everybody.** `working_days = '{}'` makes the job fail for the whole template: 0 tasks instead of 4, and only a line in the database log. The form refuses an empty choice, but HR can store it through the API. **Fix:** a check on the column, or leave out that one person.
9. **Who checks, in two cases** (tried). An employee without a manager in a department with a Team Lead is checked by the Business Head, though the starter list says "Their Team Lead". A Business Head without a manager is checked by the other Business Head, though the rule says the Founder. **Fix:** ask the department's lead before the Business Head; for a Business Head the Founder only.

**To know:** a starter list that is corrected and loaded again brings each changed row in as a second template, so everybody with that role gets the task twice (tried: 2 templates, 2 tasks on one day). The import README says so in general. One sentence on the page, "change a loaded row here, not in the file", would help.

## 5. Not checked

- No browser, no local Supabase stack, no e2e, no build, no full test run. 375 px, keyboard and contrast were not looked at.
- Web probes ran in `wt/p5-fix`, without the last merges. The recurring work pages were only read.
- Who may check whose tasks (p5-routine, second part), and the scorecard of an employee that their manager may open: left out as told.
- A Business Head can read the other one's tasks as before and could count for themself; not counted as a finding.
- Google and Brevo themselves, and sheets other than recurring work.
- The old findings marked "read" were not repeated in a running page.

FAIL

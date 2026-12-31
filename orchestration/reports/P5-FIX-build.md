# P5-FIX build report: the findings of the two independent checks

Branch `p5-fix`, from p5-design `fb0983dc`, 28 December 2026; p5-design `3472bf39` (with p5-eyes, both rounds) is merged in. Committed on p5-fix as asked, not pushed. No dependency added, nothing remote. The findings: `P5-DESIGN-review-web.md` (M1-M4, 1-23) and `P5-DESIGN-review-db.md` (B1, M1, m1-m3; it stands on p5-design).

I read the code behind every finding before changing it. **All were right, but for one half-sentence:** database m2 says nobody is told, and the form did already show "The weights add up to 80 of 100." It did not say why. Three are done differently from the smallest fix named there: 5, 16 and database m1 (the reason stands with each).

## 1. The check of the pages

| # | State | What it does now |
|---|---|---|
| M1 | fixed | `home_brands_cards` (in its own file, same signature) gives `sales` and `leads` as a list, one entry for each platform. The card: "₹71,000 of ₹90,000 daily cap · ROAS last 7 days: Meta 3.23×, Google 2.40×". Only the spend is added up. One platform without a number says "not read" or "no spend" beside the other |
| M2 | fixed | The brand page asks `brandFacts()`, the rule of the matrix. A fee on the contract counts, a draft or paused contract says so and has no fee, and a rest that belongs to no branch is said ("Its share of the fee is not recorded", "₹90,000 a month in all") |
| M3 | fixed | "1 of 2 accounts not read today" under spend and cap, "1 of 2 not read" in the platform's column, the same on the tile. The strip on top names the accounts (three, then "and 2 more") |
| M4 | fixed | "Replace the ad Soup reel" in the list of handoffs, on the handoff, in the title its task starts with, and on the page of that task. The name comes from `ad_replacements()`, for whoever reads the handoff. Without a name: "Replace an ad" |
| 1 | fixed | Results and ROAS that could not be read say "Could not be loaded"; "None yet" only when it is known |
| 2 | fixed | A failed read is kept apart from "Not read today". Without the 7 days a sales account is "Not known", not "On track" |
| 3 | fixed | No cost per result over accounts with different objectives: "Objectives differ", "Mixed" in the table |
| 4 | fixed | Not read, not loaded, not known and "Nothing spent yet today" are four answers; the accounts that were not read are named. "2.40××" (the sign twice) is gone too |
| 5 | fixed | Posts a week are not known when the brand has no social account and no post in the 28 days. Not "no post ever": that would be one more read for the same answer |
| 6 | fixed | "No data for this day" |
| 7 | fixed | "Value: Not loaded", and no Approve button until the page was loaded again |
| 8 | fixed | With M1: "1 account in another currency", not "not read"; "not in rupees" when there is no other |
| 9 | fixed | Connections and Roles stay when the other numbers fail |
| 10 | fixed | "The other scorecards could not be loaded." |
| 11 | fixed | Only the late posts say that they failed; the ten days stay |
| 12 | fixed | The read of all archived links is gone; brands that have left leave them out in their own query |
| 13 | fixed | Alerts of a sub-page with a menu entry are left out in the query. Kiganto AI and Kiganto Tech share their addresses, so there up to 1,000 are read and then divided |
| 14 | fixed | Badge, anchor, website and both library links are back |
| 15 | **not changed**, as told | An old saved sales view without a layout opens as a table; `layout=board` still works. Nobody uses the panel yet |
| 16 | fixed | A project of the other branch, or a remark on the other branch's page (`?thread=`), goes on to that page with the same query. The remark is more than the finding's fix: its text names the case, its fix did not cover it |
| 17 | fixed | "Your daily update is in since 10:30 am. Open today's update", one quiet line |
| 18 | fixed | Somebody of Studio gets no button, and the action refuses. The two at the top and the two heads ask in the name of Performance ads, as before |
| 19 | fixed | A day in the past is refused |
| 20 | fixed | No "Mark done" for an accepted request with an ad: a link to `/studio`. The action refuses it too |
| 21 | fixed | See section 3 |
| 22 | fixed | The page no longer waits for the number of joiners |
| 23 | fixed | Today's update is read for "My update" only. The home asks one question of people who write no update, not three |

**Speed**

| Page | Before | Now |
|---|---|---|
| `/sales` | 1 `onboarding_checklist` a deal | 1 `onboarding_progress` for 100 deals |
| `/tech`, `/ai` | 1 `tech_project_rights` a waiting proposal and a place | 1 `tech_projects_rights` |
| `/agency/content` | 1 `can_edit_brand_work` a brand | 1 `can_edit_brands_work` |
| Home, "More for you" | 9 to 15 `home_section` | 1 for each 20 numbers: 2 for the Digital Marketing Head. The function cuts a list at 20, so not one call for all |

`20261228095000_53_lists_of_rights`: the three functions run as the caller and ask the function for one record, so they can say nothing else. At most 200 ids; more is an error, never a shorter answer.

Not done, as nobody asked for it: the invoice list of a brand (read whole to show 3), `can_write_handoff` for each open request on `/studio`, `meeting_conflicts` on `/calendar`.

## 2. The check of the database

| # | State | What it does now |
|---|---|---|
| B1 | fixed | `performance_people()` gives the nine sums only where `private.reads_score_of()` is true, else null. The order stays by name. The page of everybody else has open and overdue tasks, today's update and the review, no rate column, figure or sort by one, and the line "How somebody does in their KPIs stands on their own scorecard: open a person to see it." For the three, a person whose score is closed to them has "Not shown to you" for the rates too |
| M1 | fixed | Open and overdue are null unless `can_see_person_work()`: "— not visible to you", never 0 |
| m1 | fixed | An email that came back still counts for 24 hours from when it went out. Its line on Sync runs keeps that time (start: sent, end: came back), so no new column |
| m2 | fixed | "Targets and weights" says "These weights add up to 80, not 100 …" above the form. They are not spread by themselves: how much a KPI matters is the Founder's to say |
| m3 | fixed | No pitch to one of our own brands, none before the first contract or the day the brand was added (the earlier one), none after today |

**One way round that is left, for the user to know.** The KPIs EMP-01 to EMP-04 of an **employee** stand on that employee's scorecard, EMP-01 and EMP-04 by week, EMP-02 and EMP-03 by month, and their manager may open it. They are the same facts by the same rules, over other days than the 30 of the score. So a manager who knows the formula can estimate a score of an employee from them, not read it. I left this as you described it ("where the KPIs of a person stand: their scorecard"). Closing it means taking these four from managers, which is a decision.

Corrected: docs/02 F3, F9, F19; docs/04 §3 note 25 and the table of functions; docs/09 `/kpis`; training of HR and Team Lead.

**Two more things you asked for on the way**

- **Percents on Performance:** 99.6 is 99%, not 100% (`wholePercent`, as the KPI tiles).
- **"Weekly summary missing"** (`20261228096000_53_summary_of_who_led_then`) asks who led the department when the summary was due, as the page does. A Team Lead appointed later gets no alert when nobody owed it. When their predecessor did, the alert stays, goes to today's lead, who can still write it, and names the predecessor.

## 3. Forms with typed text (21)

- **Covered before:** a live refresh waits while a form holds something (`components/live/busy.ts`). I found no gap there.
- **Not covered:** the person's own save of another form reads the page again at once, and a form whose place then belongs to another one is gone. `components/forms/HeldForm.tsx` keeps such a form until it is sent or let go, says what is new, and uses the same watcher.
- **Used** in the budget plan ("Add a plan", then "Change the plan"), the one the check found. I did not search every page for a second place like it.

## 4. Tests

**Database** (kdb, private, fresh from the final migrations but for the one line named below; removed afterwards). 111 files: all that name what I touched, and those that pin functions, grants and shapes. Not the whole suite.

```
kdb summary: files=111 tests=10223 failed_files=5
FAIL alerts/15_live #2            two causes, see below
FAIL auth/session_check #10       known gap of the stand-in
FAIL imports/golive #60 #61 #63   mine, corrected: the test set the Team Lead after the day it asks about
FAIL notifications/04 #23         a time limit, other databases ran beside it
FAIL triggers/onboarding #75      passed in my run before the merge and again now; I did not look for the cause
again, on a new database:
ok alerts/04_update_rules 36/36, imports/golive 108/108, triggers/onboarding 139/139, notifications/04 47/47, look/03 11/11
FAIL alerts/15_live 54/55
```

- `alerts/15_live` #2 fails on this branch without my work: the rules read `client_report_deliveries` and `notifications`, which are in neither list. **p5-ci has the correction** (`a0a49732`). My summary rule reads `audit_log` through `work.lead_on`; I added that one line to the same list in `20261229010000_52_live.sql`, so expect both sides there when p5-ci is merged.
- New or changed: `look/03_lists_of_rights` (each list against the single question, 14 roles), `kpis/40_performance` (16 callers, every person: no sum and no score worked out without the right), `kpis/06_home_blocks`, `look/01_additions`, `delivery/10_brevo`, `alerts/04_update_rules`, `imports/golive` (its fixture).

**Web**, after the merge:

```
pnpm test --maxWorkers=2   Test Files  1 failed | 298 passed (299)   Tests  2 failed | 4630 passed (4632)
```

The two were my expectations of the old role text ("HR · HR"), which p5-eyes had changed. Corrected; `kpis` again: 106 of 106. I did not run the whole a second time. Typecheck clean, lint 0 errors (6 warnings, none from here), format clean.

**Mutants, 4 of 4 found:** the sums of `performance_people()` for everybody; accounts in another currency counted on the brand card; "accounts not read" taken off the ads board; `HeldForm` that always gives way.

**e2e**, written and linted, not run: `f13-studio` (the handoff names the ad, has no "Mark done" and leads to Studio), `f19-kpis` (the Team Lead sees neither the score nor its rates).

## 5. For the coordinator

- **Types:** make `database.ts` again. Then the casts for `can_edit_brands_work`, `tech_projects_rights` and `onboarding_progress` can go.
- **Shared files:** `components/live/busy.ts` has one more answer (`holds`); `PeopleParts.tsx` (`TabLinks` takes more than text as a label).
- **Not seen in a browser:** the width of the brand card's longer ads line, 375 px, and the new states.

## 6. Second round: after the second look (`P5-DESIGN-review-2.md`)

`20261228097000_53_second_look`. Not touched, as told: the scorecard, TL-02 to TL-04, and what belongs to p5-routine and p5-sheets.

| Finding | What it does now |
|---|---|
| 3, a request for an ad had no way out | "No longer needed?" with a reason on the handoff, requested or accepted, for either side (`end_ad_request`: who asked, their cover, the leads and heads of both departments, the two at the top). It ends as declined, "No longer needed: …", and the ad can be asked for again. Its task, if there is one, stays, and the form says so |
| 5, home and weekly summaries | The tile asks who led when the summary was due, as alert and page do |
| 6, 100% of the caps at 99.6% | 99%, by the same function as the ads board |
| 7, 0% for 0.6 with a target of 1 | 1%. So it reads like the target; the colour goes by the exact value |
| Invoices of a brand | Reads the 3 it shows |
| `/studio` | One call for all open requests (`handoffs_to_move`) |
| `/calendar` | One call for the week (`meetings_busy`, at most 40 questions); each day is still asked by `meeting_conflicts`, so nobody learns more |

**One decision of mine:** a request that nobody needed any more counts neither for nor against accepting in time (BH-03, DMH-03, OPS-02). Else Studio would look late for an ad that was stopped. An ordinary decline counts as before.

**Nobody gets a message** when such a request is closed: as with a decline today.

**Tests.** `look/04_second_look` is new, 20 checks: who may and may not end a request (14 roles), the KPI, page and home side by side, both lists against the single questions.

```
kdb summary: files=25 tests=4642 failed_files=0
```

On a fresh database, all files that name handoffs' rights, these KPIs, the home or meeting clashes, and grants, policy shapes and speed. Two mutants, both found: the home asking today's lead; `end_ad_request` without its check of the side.

Web, affected folders: 53 files, 815 tests, all passed. Typecheck, lint and format clean. `f13-studio` has a step for "No longer needed", linted, not run. No full web run, no browser. `database.ts` needs the three new functions too.

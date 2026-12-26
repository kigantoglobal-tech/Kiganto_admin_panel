# P4-T05 review: security and QA, round 1

Reviewed: `4b3469d` on branch `p4-t05`. Private database `t405r` (112 migrations, seeds), removed afterwards. No code was changed.

**Result: FAIL.** Who reads a review is right in every state, and no signed-in person can change a shared one. But the period and the due day of a draft are open to a direct write, and that gives a former manager KPI numbers they may not see (M-1). The KPI table cannot be scrolled with the keyboard, which will also stop the browser test in GitHub (M-2).

| # | Severity | Where | What |
|---|---|---|---|
| M-1 | Medium (security) | `20261226051000_33_performance_reviews.sql:138` and `:195` | Period, due day and an empty review: rules only in the pages' functions |
| M-2 | Medium (QA) | `people/[id]/_components/ReviewKpis.tsx:39`, `ReviewParts.tsx:53` | A wide table without a keyboard stop; axe refuses it at 375 px |
| L-1 | Low (security) | same migration `:123` | The service role can rewrite or delete a shared review |
| L-2 | Low (QA) | `ReviewKpis.tsx:81` | "Latest in the period" does not say of which week or month |
| L-3 | Low (QA) | `ReviewTabs.tsx:238` | "It corrects version 1" can open a cancelled draft |
| L-4 | Low (QA) | `ReviewTabs.tsx:357` | "Not final" is not said in the month after the quarter, when it is still true |
| L-5 | Low (QA) | `reviews-data.ts:137` | The list stops at 300, and the oldest overdue drafts drop out first |
| L-6 | Low (QA) | `performance_reviews.test.sql` | Three wrong changes to the code pass all 100 tests |

## Security

### M-1 The period and the due day of a draft can be changed by a direct write

`performance_reviews_flow` keeps the person, the version and the link to the older version of a draft, but not `cycle` and not `due_on`. "Needs a score and a text", "whole goals", "a reason" and "a quarter" are only in `share_performance_review` and `start_performance_reviews`. The table itself is open to an update by the reviewer, by HR and by every Team Lead above the person. G-04 says the database enforces access, and docs/04 note 16 says HR changes the due day.

All of this was done as the signed-in person, on the private database:

1. **A former manager reads new KPI numbers, money included.** Lead 2 shared a review. The person then moved to Sales, under another manager. `can_see_person` and `can_see_kpi('SAL-06')` are false for Lead 2. Lead 2 opens a correction, sets its `cycle` to the running quarter, and `performance_review_kpis` answers `SAL-06 7654300 until 2026-12-26`. Then they drop the correction. This works for every quarter, for as long as they keep a reviewer role.
2. **The due day.** The reviewer moves an overdue draft 300 days on, and it is no longer overdue on any page. Moved before the day has passed, it is not late for HR-04 either (by reading: HR-04 is not on this branch). A Team Lead above who is not the reviewer can do it too.
3. **Another period.** A correction moved to `2025-Q1` and shared gives that person a version 2 with no version 1. HR can never start 2025-Q1 for them again (`exists`), and nobody can cancel a shared review.
4. **An empty review.** Shared with `cycle = 'anything'`, no score and no text: the person gets it, with no KPI numbers.
5. HR can file `'nonsense'`, or the same quarter a second time with a space at the end.

**Judgement on "it is theirs to correct":** not enough. Points 3 and 4 stay for good, and point 1 is wrong access.

**Smallest fix**, all in `private.performance_reviews_flow()`:

- Line 138: add `new.cycle` / `old.cycle` to the columns that do not change. For a wrong quarter HR cancels and starts again.
- In the same branch: refuse a changed `due_on` unless `private.runs_reviews()`.
- On insert: refuse a `cycle` for which `private.review_period` has no days.
- At line 195 (`submitted`): move the four checks of `share_performance_review` here. The function can keep its own, for its order of messages.
- Tests for each. `rls/27_column_guards` line 550 shares a review without a score and needs one in its fixture. The other files change no period and no due day as a reviewer.

After this a former reviewer still sees live numbers of the draft's own quarter, also those made after the move. docs/04 says so openly, and they need them to finish the draft. Tell the user.

### L-1 The service role

As `service_role`: change the score and text of a shared review, empty its KPI numbers, take it back to draft, delete it: each `1` row. The flow trigger returns at once when nobody is signed in, and the table grants are the usual ones.

Low, because nothing uses it: no edge function and no web code names this table with that key, and docs/04 allows it for every table. But the audit log masks the texts, so what was overwritten could not be found again. Smallest fix, one line: `revoke insert, update, delete on public.performance_reviews from service_role;`, with a test. Seeds, migrations and the e2e cleanup run as `postgres` and keep working. I recommend taking it along with M-1.

### Checked and right

- **14 roles, 5 states** (draft, shared, acknowledged, correction in draft, cancelled), on all text columns, `performance_review_kpis` and `performance_review_facts`. A draft, a correction and a cancelled one: Founder, Business Head, the Digital Marketing Head above, the reviewer, HR. A shared or acknowledged one: these and the person. The three ways agree everywhere.
- **Money:** HR got no figure of ADS-03 in any state. `kpi_snapshot` is refused to all 14 roles.
- **Oneself:** nobody reads, writes, starts, shares or corrects a draft about themselves. HR cannot file one for itself, nor make itself somebody's manager.
- **For someone else:** HR cannot share, cannot name itself or somebody not above the person, and cannot change the reviewer and share in one write. If HR changes the text, the reviewer's share on the older text is refused.
- **Reviewer:** demoted or left, they read nothing and correct nothing; the manager of today corrects. On leave there is no stand-in: a delegation opens no review, and HR hands it over.
- **Shared:** no role changes any column by a direct write. The time of acknowledgement and who created or changed a row cannot be forged.
- **Beside it:** no remark can be started, no Realtime, no notification, no view, no search result, no export. The audit log is read by the Founder only (24 rows, texts masked); the Portal Admin gets 0.
- **Changed in place:** compared with their sources, `can_be_performance_reviewer`, `can_write_performance_review`, `guard_performance_reviews`, `audit.secret_columns` and `kpi.record_card` differ only in the lines named, and each patch stops if its line is missing. `record_card` is called only for records the reader may open.
- All new functions have a fixed `search_path`; `anon` runs none. Every action and every read calls `requireMe()`.

## QA

### M-2 The KPI table cannot be reached with the keyboard

The frame scrolls sideways and has no `role="region"`, name or `tabIndex={0}` (AGENT_RULES, last line). `ReviewTable` always holds links. `ReviewKpis` holds something to focus only when a KPI has two or more periods.

The browser test measures each KPI once, so at 375 px nothing in it can be focused. I drew a page with the same table and measured it in Chrome with the axe rules of the e2e helper: 307 px wide, 474 px of content, `scrollable-region-focusable`, serious. With the three attributes: none. It is a copy of the table, not the real page. So `e2e/f19-reviews.spec.ts:378` ("writing a review at 375 px") should fail in GitHub, and line 404 after it.

Fix: `role="region" aria-label="KPI numbers of the period" tabIndex={0}` on the frame, and the same on `ReviewTable`.

### Low

- **L-2.** A KPI measured only in July shows in a review of July to September as `90%`, "Latest in the period". With one period there is no list either, so nothing says that it is the number of July. The day is in the snapshot (`end`); show "until 31 Jul 2026" under the value.
- **L-3.** After HR cancels a draft and starts it again there are two rows of version 1. `before` takes whichever comes first, so for HR and the managers the link may open the cancelled one. Once a version 2 is shared, the cancelled row also gets the label "Replaced". Use `replaces_id`, and look at `cancelled` before "Replaced".
- **L-4.** The nightly run works out the period before the running one again. A monthly number of December can change until the end of January, which is when reviews are written. The page says "as they stand now" and, once shared, that the KPI pages may say something else. It does not say that they are not final. One sentence is enough.
- **L-5.** Sorted by due day, newest first, cut at 300. With 60 people that is a bit more than a year. "To write" and "overdue" are counted from the same rows, and the note about the cut stands only under the other list. Load open drafts on their own.
- **L-6.** Mutants, one line each, in a rolled-back transaction, all 100 tests run:

| Change | Caught |
|---|---|
| The KPI numbers of a draft for the person | yes, test 20 |
| The manager of today opens a correction, but the old reviewer stays named (nobody could share it) | **no** |
| A running period goes before the last finished one | **no** |
| Weight of today, not of the end of the quarter | **no** |

### Left out when starting

Right, and not silent: HR reads how many were not started and, on opening that line, who and why. Running it again shows it again. But whoever is only under the Operations Head has no possible reviewer, and HR's choice is empty (shown with an Account Manager moved there: `none`, `0`). Q-43 does not cover them. **Question for the user:** who reviews them, for example the Business Head?

### Checked and right

- **Numbers:** after a real KPI run for the quarter (26 KPIs, 45 rows about people) value, target, completeness, breakdown and end were the same as on the scorecard in all 6 rows that both had, and no KPI of a scorecard was missing. An earlier role is marked. Missing is said, never 0. The frozen numbers stayed when measurements, targets and weights changed; a correction has its own.
- **India time:** 31 December 18:29 UTC is still Q4, 18:30 is 1 January; `today` comes from `work.local_date` and `istToday`.
- **Starting twice** starts 0 the second time.
- **Hindi, an emoji and line breaks** come back unchanged; 5,000 characters pass, 5,001 are refused.
- **Two windows or people:** the older text is refused, stays on the page, and the other one is loaded on request. A refused save and a refused comment keep what was typed. Buttons are off while a form is sent, and sharing saves first.
- **Pages** (read, and by the web tests): empty, error and no-access states are there; labels on all fields; the texts are plain and not unkind.
- **e2e65** line by line against the pages and fixtures: names, roles and headings match, except M-2.
- **Changed pins** (`rls/03, 20, 24-27`, `audit`, `qa_p1t05_probes`, `00_spec_columns`) are intended: a shared review is refused for the reviewer too, and one more hidden and seven more masked columns are listed. None is weaker.

## Commands and real output

```
kdb kdb-t405r ready: 112 migrations
kdb summary: files=23 tests=4097 failed_files=0      (kpis, schema, search, rls/01-03 20 24-27, triggers: audit, audit_hardening, people, performance_reviews, qa_p1t05_probes)
vitest people, client-values, theme-contrast: Test Files 14 passed (14), Tests 227 passed (227)
typecheck ok   eslint (people, the e2e spec) ok   clientserver.py: found 0   clientconst.py: found 0   linkscan.py: 0
```

## Not checked

- The browser test, `kdb.sh all`, `pnpm build`, the full web run and the format check: GitHub.
- The real pages in a browser, and the real Auth, API and Realtime.
- The two failing enum tests the build report names: they need the new types.
- The code together with P2-T11 and P4-T02. The builder's request to P4-T02 (HR-04, first versions that are not cancelled) is right by reading.
- Two people saving at the same moment, with two connections: read, not run.

FAIL

# P2-T07 re-check, round 2: security and QA together

Head b2249fd (the commit "P2-T07 round 2", the merge with p1-foundation and the regenerated types). Private database
`kdb-t07r` (80 migrations), removed. Nothing was changed except this report.

**Result: FAIL, for one Medium (R-1): D5 is only half fixed. The edit form can still undo another person's change.**
No High. Every other finding of the first reviews is closed. Four new Lows.

M07 = `supabase/migrations/20261225070000_06_triggers_client_issues.sql`,
M71 = `supabase/migrations/20261225071000_09_alert_rules_client_issues.sql`,
Forms, Model, Actions = `web/src/app/(app)/brands/[slug]/_components/Issues*.ts(x)`.

# Security

## The findings of the first review

| Finding | Result |
|---|---|
| M-1 late answer turned into one in time | Closed after the due time. One accepted way round is left: cancel and reopen (R-2) |
| L-1 people who cannot open the brand | Closed |
| L-2 owner without a login | Closed: `has_login`, shown as "has not signed in yet" |
| L-3 changed id | Closed: refused |
| L-4 severity with the answer | Closed: refused |
| L-5 nobody left to alert | Closed: Head of Sales, Business Head, Founder |

**M-1, tried as the Account Manager on late issues.** Refused: a lower severity, no severity (it becomes medium), a
later `raised_on` in one step or in small ones, both together with a new owner and department, an upsert, a change
together with the status, and typed `due_at`, `reopened_at`, `earlier_rounds` and `id`. `raised_on = -infinity` gives an
error and changes nothing. Moving `raised_on` back first, or lowering the severity while moving it back, only makes the
issue later; it cannot be moved forward again. A new owner or department keeps the alert and its level. A delegate of
the Account Manager changes 0 rows and gets no owner list. Of the 14 roles only Founder, Business Head, Head of Sales
and the brand's Account Manager can write.

## Low

**R-2. Cancel and reopen still gives a late issue new time, and the page does not say it was late.** M07 (the reopening
branch) and `IssuesModel.ts:135`.
Steps: on a late critical issue: Cancel issue, Reopen, Mark answered. The answer shows "in time". The alert restarts:
it was at level 2, and the new one starts at level 0. After reopening the severity can also be lowered.
The missed due time is kept in `earlier_rounds`, but the page shows that round as "Cancelled before an answer".
docs/02 F14 and a test accept the new time, so this is a decision and not a bug.
Fix, at least: for a cancelled round whose due time had passed, add "it was due <time>". Stronger: reopening a cancelled
issue that was never answered keeps its old due time.

**R-4. Before the due time, `raised_on` can be moved to now again and again** (M07:129, 243). By direct write only; the
page has no such field. Done before each due time, the issue is never late. Only the audit log shows it.
Fix: refuse a `raised_on` later than `old.created_at`. The client raised it before it was logged.

**R-5. The alert can go to an Account Manager who can no longer open the brand** (M71:327). The fallback checks only
that the person still works here.
Steps: change the role of person 08 to employee while `brands.account_manager_id` still names them; run the rule on an
issue they own. They get the alert (names and times, no client name) and the link leads to "no access". The first
person who can act hears after one working day.
I changed the role directly in the database and did not check whether the panel prevents it for a named Account Manager.
Fix: ask `threads.person_sees` for the Account Manager too, else go on to the Head of Sales. This also covers an Account
Manager who has not signed in: today nobody is told until one working day has passed.

## What the changed lists and alerts reveal
- `client_issue_owners`: rows only for the four who may write, on 6 brands and 14 roles; none for the others or a
  delegate. Anon cannot run it.
- `has_login` says nothing new: signed-in people may already read `people.first_sign_in_at`.
- The alert fallback reaches only Head of Sales, Business Head and Founder, who open every brand.
- The delivery head's step reached nobody who cannot open the brand. A delegate who cannot open it gets only
  "Something new for <name>, whom you cover", without the record.
- `alerts.targets_on_brand` and the rule cannot be called by signed-in people.

# QA

## R-1 (Medium, wrong data): the edit form still saves over someone else's change
`IssuesForms.tsx:471`. The hidden version is `v.updated_at ?? issue.updated_at`, so it becomes the new one each time the
page refreshes. The summary field keeps the old text. This is the fault found in the brand edit form (P2-T10, M-1).

Steps:
1. The Account Manager opens "Assign or edit" on an issue.
2. The Head of Sales changes the text of the same issue.
3. The Account Manager saves something else on the page with the form still open: another issue, a contact, health.
   The page refreshes.
4. They pick a new owner in the open form and save.

The save is accepted and the old text replaces the new one without a word, although the text was never touched.
Re-render test (version A to B, the other person's text is "Theirs"):

~~~
only the owner picked  {"updated_at":"B","owner_id":"p3","summary":"Wrong price"}     old text goes back
own text typed         {"updated_at":"B","owner_id":"p2","summary":"Mine"}            "Theirs" is lost
owner p3 picked, the
other person chose p2  {"updated_at":"B","owner_id":"p2","summary":"Wrong price"}     my choice is lost, "Saved." shows
~~~

Without a refresh in between the save is refused, as intended. After a refused save a refresh does not let it through.
After the person's own save the form follows the page correctly. The existing test covers only the refused case.

Fix: keep the version from when the form was opened, `useState(issue.updated_at)`, and change it only after the person's
own save: let `editIssue` select and return `updated_at` (`IssuesActions.ts:131`). Test the three cases above by
re-rendering with a newer issue; each must send version A.

## Low
**R-3. A severity set too high by mistake cannot be taken back** (M07:243). A low issue raised yesterday is set to
critical: its due time was yesterday, so going back to low is refused. The only way out is cancel and reopen.
Fix: say so in the form's hint (`IssuesForms.tsx:505`), for example "Once the time has passed, it cannot be set lower".

## The findings of the first review

| Finding | Result |
|---|---|
| D1 delivery head skipped | Closed, see below |
| D2 answer in the minute of the reopening | Closed; a moment or a minute earlier is refused |
| D3 no alert when two people left | Closed |
| D4 the head owns the issue | Closed: the other head if they can open the brand, else the Business Head |
| D5 edit from an old page | **Open: R-1** |
| D6 "Saved." never shown, focus lost | Closed by reading and unit tests |
| D7 closing drops the text | Closed; a refresh also keeps what was typed |
| D8 wrong message | Closed |
| D9 own dropdown | Closed |
| D10 badge names | Closed |

**D1.** I compared the function with my own version of the rule: 9 choices of owner (none included), 15 of department
(none included), 5 brands (no lines, Studio, AI Studio, Agency, Agency and Tech), in 7 situations: as seeded, the head
on leave, exited, past the last day, without a login, both heads and the Business Head gone, both heads on every brand.
4,725 cases, 0 different. Through the engine, critical, raised Monday 10:00, due 12:00:

| Issue | 12:00 | 16:30, half a working day | Tuesday 12:00, one working day |
|---|---|---|---|
| Form defaults, Agency brand | Account Manager | owns it already | Digital Marketing Head |
| Form defaults, Studio brand | Account Manager | owns it already | Operations Head |
| Owner the Digital Marketing Head, Agency and Tech | that head | Account Manager | Operations Head |
| Owner Head of Sales, Agency brand | Head of Sales | Account Manager | Digital Marketing Head |
| Form defaults, no contract lines | Account Manager | owns it already | Business Head (no head can open it) |

A head on leave is told and their delegate too. For an AI Studio-only brand the Business Head is told, because the
seed gives the Operations Head no access to AI Studio (Q-35).

## The merge
- `page.tsx` has the Billing tab and the issues section; `?issue=` reaches the section and survives the redirect from
  the id. `requireMe()` is in the page, the section, the loader and all three actions, and in billing and calendar.
- Both page tests test something real: each caught its mutant below. In `page-by-id.test.tsx:33` the stand-in for
  `showsBrandBilling` is async while the real one is not; harmless.
- 21 rules, 29 kinds and 2,538 column checks: additions only, nothing weakened. The alert tests of billing and calendar
  came with the merge. No later migration re-creates `alerts.run`, `alerts.targets_known` or the kinds.

## The F14 e2e spec, line by line
I found nothing that should fail. The worker now signs in before the assignment, and the owner option has no "has not
signed in yet" suffix by then. Heading levels: h1 brand, h2 "Client issues", h3 for each issue and the empty state; the
no-access panel is h2 and the spec asks for no level. The new badge name does not collide with "Resolve", "Reopen" or
"Mark answered". It does not cover R-1. The sideways-scroll check at 375 px can only be judged in the browser.

## Numbers

~~~
kdb summary: files=9 tests=3014 failed_files=0
(triggers/client_issues 89, alerts/01, 07, 09_client_issue_rule 52, qa_p1t13_probes, schema/00, 01, threads/01, rls/01)
web tests of brands, billing, calendar, notifications, forms:  Test Files 32 passed (32)   Tests 361 passed (361)
tsc --noEmit: 0
own re-render probe: 7 tests, 4 passed, 3 failed (R-1)
~~~

Mutants, 3 of 3, none in the worktree, all caught: the redirect loses the query (`page-by-id.test.tsx`); the Billing tab
ignores hidden contracts (`page.test.tsx`); heads are picked without asking if they can open the brand (alerts/09, tests
29, 34, 40, 52).

**A side effect, cleaned up.** Vitest keeps a cache in `web/node_modules/.vitest-cache`. My first mutant run left its
altered copy of `page.tsx` there. I removed that one file and ran the page tests again with the project's own settings:
94 of 94 pass. No tracked file changed.

## Not checked
The full pgTAP and web suites, lint, format, `pnpm build`, the spec regeneration and the Deno tests (left to CI); the
result of the GitHub run; any real browser, screen reader or 375 px view; sent emails and pushes; two sessions at once.
R-1 was shown with the real form and a stand-in for the save, not in a browser.

FAIL

# P2-T07 QA review: client issues with response times (first review)

Branch p2-t07, head e8cd6ec, diff against p1-foundation (merge base bc00c95). Database results come from the private
kdb `t07qa` (removed). No file changed except this report.

**Verdict: FAIL**, for D1: with the log form's own defaults, a late issue never reaches the delivery head.

## Defects

### Medium

**D1. The Digital Marketing Head is skipped when the issue has no department and the Account Manager owns it.**
`supabase/migrations/20261225071000_09_alert_rules_client_issues.sql:41-44`. The user decided: after one working day,
the Digital Marketing Head or Operations Head. The head is chosen from the alert's department, else the owner's. The
form starts with the Account Manager as owner and no department, and that person's unit is `shared`. The rule then
picks the Operations Head, who cannot open an Agency-only brand, so the Business Head is told instead.
Steps: a brand with one live contract line in Social media (the Digital Marketing Head can open it, the Operations Head
cannot); critical issues raised Mon 22 Feb 2027 10:00; run the rule Tue 23 Feb 12:00.

| Issue | Told at one working day | Expected |
|---|---|---|
| Owner Account Manager, no department (form default) | Business Head | Digital Marketing Head |
| No owner, no department | Business Head | Digital Marketing Head |
| Owner Head of Sales, no department | Business Head | Digital Marketing Head |
| Owner Team Lead (Social media), no department | Digital Marketing Head | same |
| Owner Account Manager, department Social media | Digital Marketing Head | same |

Suggested: when department and owner do not point to a delivery unit, take the head who can open the brand; the
Business Head only when neither can. No existing test has a brand with a contract line.

**D2. An answer cannot be recorded in the same minute as the reopening.**
`20261225070000_06_triggers_client_issues.sql:180` with `IssuesForms.tsx:362`. The form sends whole minutes and
`reopened_at` has seconds. Steps: Reopen, Confirm, Mark answered, Confirm, without touching the suggested time. The
save is refused: "The answer is after the issue was reopened and not in the future". The refused time stays in the
field, so trying again a minute later fails too until it is changed by hand. Reproduced in SQL with the form's value
(reopened 07:13:49, sent 07:13:00).

### Low

- **D3.** `20261225071000:304`: if the Account Manager has left and nobody holds Head of Sales, the rule's owner is
  null and the engine skips the hit: no alert at all. The Business Head would be a safe last step.
- **D4.** `20261225071000` `targets_on_brand`: when the delivery head owns the issue, the one-day step tells nobody.
- **D5.** `IssuesActions.ts:124`: `editIssue` sends every field with no check that the issue is unchanged. An edit from
  a stale page puts back the old owner, department or severity. By reading.
- **D6.** `Issues.tsx:276`: `key={issue.status}` unmounts the form after every move, so "Saved." never shows and focus
  is lost; a resolved issue just disappears into the closed list. By reading.
- **D7.** `IssuesForms.tsx:161`: "Close the form" drops typed text that was not yet sent. Reproduced.
- **D8.** `20261225070000:162`: a cancelled, reopened, never answered issue refuses a new raised time with "The client was
  already answered". API only; the page does not offer it.
- **D9.** `IssuesForms.tsx:48` repeats `web/src/components/forms/FormSelect.tsx`, which AGENT_RULES asks for. Same behaviour.
- **D10.** `Issues.tsx:212`: every remark badge on a brand has the same accessible name, "<brand> · client issue".

## For the user or coordinator to know

- A severity lowered after the due time moves the due time and clears the alert. The answer time may be typed as
  earlier than it was, which shows a late answer as in time. Both stay in the audit log.
- An owner with no login yet is not told of the assignment, and the overdue alert goes to the Account Manager. The e2e
  spec counts that notification before its worker is linked (lines 293-299), so this is a likely lead for the CI
  failure; I did not look further.
- Nobody is told when an issue is reopened; the owner hears when it is late.

## What passed

- **Response times:** 2, 4, 9, 18 working hours. 19 cases: exactly at opening and closing, one second and one minute
  either side, midnight, Saturday evening, Sunday, one holiday and two in a row, 2 days over a Sunday and holidays.
- **Severity change before the answer:** counts again from the raised time, or from the reopening. Frozen after it.
- **Alert:** nothing at 11:59:59, raised at 12:00:00, one per issue on repeated runs. Account Manager at 16:30:00, not
  16:29:59; second step at 12:00:00 next day, not a second earlier. Clears on answer, cancel or more time. After a
  reopening: clear, silent until the new due time, then a new episode at level 0. Earlier rounds kept.
- **Roles:** the Account Manager (with Head of Sales, Business Head, Founder) marks answered; others read.
- **Web:** empty, error, no-access and refused states; values kept after a refusal; one write on a double click; India
  time both ways; missing times and people in words; a link past the limits; a failed badge call does not hide issues.
- **requireMe():** page, section, loader and all three actions, before any read or write.
- **ThreadBadge:** on each issue; a remark on the issue's anchor saves and is counted. 375 px by reading only.
- **Existing tests:** only counts and the two new list entries changed (16 to 17 rules, 28 to 29 kinds, 2 columns).
  Nothing weakened.
- **e2e spec:** reads correctly for log, due text, one alert, link by id, reader view, answer, clear, resolve, reopen,
  axe and 1280/375 px. It would not catch D1 or D2: no escalation, no answer after reopening, no ThreadBadge.

## Numbers

~~~
kdb summary: files=62 tests=9279 failed_files=0     (triggers/client_issues, alerts/, schema/, rls/, threads/01_shape)
typecheck 0, lint 0, format:check 0
 Test Files  33 passed (33)    Tests  280 passed (280)   (brands, notifications, forms, threads)
own web probes: 5 passed, 1 failed (D7)
~~~

Mutants, 4 of 4 allowed:

| Mutant | Result |
|---|---|
| Rule `due_at <= now` to `<` | caught, 12 tests |
| Severity change after reopening counts from the raised time | caught, test 50 |
| Buttons not disabled while saving | **survived** |
| Linked issue read without the brand filter | **survived** |

The builder's tests have none for `IssuesData.ts`. My probes covered both surviving points on the real code.

## An incident during this review

For the web probes I linked the worktree's `web/node_modules` into my copy outside the worktree. `pnpm exec` then ran an
install through that link and rewrote the worktree's `node_modules` from about 12:45:05 to its repair a few minutes
later: its pnpm state and 20 top-level links pointed to my copy. No node process was running there when I checked. I
removed the link and ran `pnpm install --frozen-lockfile` in the worktree; all 1008 links point inside it again, and
typecheck and the 280 tests pass. No tracked file changed. If the security reviewer saw a web command fail in that
window, it should be run again. My copy then had its own install.

## Not checked

The full pgTAP suite (security reviewer), full web suite, `pnpm build`, any browser, screen reader or real 375 px view,
e2e runs, the CI failure's cause, the Deno `kinds.test.ts`, real email and push, `python spec/spec.py`, and the merge
with P2-T02's notification kinds.

FAIL

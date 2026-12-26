# P2-T07 build: client issues with response times by severity (F14, Q-13)

Branch p2-t07, from p1-foundation e33f5a5. Not committed. The e2e spec was not run, and nobody has seen the
section in a browser: it is not mounted yet.

## What was built

- `20261225070000_06_triggers_client_issues.sql`: due times (`private.client_issue_sla_hours`, `private.client_issue_due`
  over `work.add_working_hours`, `TODO(Q-13)`), the moves (`work_client_issues_flow`), and
  `public.client_issue_owners(p_brand_id)`, the people who may be named on an issue.
- `20261225071000_09_alert_rules_client_issues.sql`: rule `client_issue_sla` (every 15 minutes), escalation targets
  `account_manager` and `delivery_head`, `alerts.targets_on_brand`. Re-creates `alerts.run`, `alerts.targets` and
  `alerts.targets_known`.
- `web/src/app/(app)/brands/[slug]/_components/Issues*`: the section, one export `IssuesSection`.
- Tests: `triggers/client_issues` (53), `alerts/09_client_issue_rule` (32), web `Issues*.test` (25), and
  `web/e2e/f14-client-issues.spec.ts` (typechecked and linted only).
- Rule count 15 -> 16 in `alerts/01_engine_shape`, `alerts/07_rule_values`, `alerts/qa_p1t13_probes`.

No RLS policy changed. No spec.py change.

## Mounting

    import { IssuesSection } from "./_components/Issues";
    <IssuesSection brand={{ id, slug, name }} issueParam={query.issue} />   // a string, not an array

The alert links `/brands/<brand id>?issue=<issue id>`, because a slug would give the client's name to alert
readers who cannot open the brand. The page today looks up by slug only, so **that link shows "no access" until
the page also accepts the brand id** (and keeps `?issue=`).

Types must be regenerated: new function `client_issue_owners`.

## Behaviour to know

- Due times use the company calendar, not the owner's leave. A later change of the setting or a holiday does not
  move issues already logged.
- The first answer is recorded once, with the time it happened. A mistaken "Mark answered" cannot be undone.
- Reopening keeps the first answer and the due time, so an answered issue that is reopened raises no new alert.
- Escalation: Account Manager after 0.5 working day, then the Digital Marketing Head (Agency) or the Operations
  Head after 1 working day. The spec names the people, not the timings; the timings are mine.
- The Operations Head and Digital Marketing Head can get the alert without being able to open the issue.
- Nobody is notified when an issue is assigned: no such notification kind exists. The owner hears at the due time.

## Decisions needed

1. The spec lets the Team Lead answer and resolve; docs/04 gives them read only. Built as docs/04. So an owner who
   is a Team Lead or Employee cannot mark their own issue answered; the Account Manager does.
2. Q-13 hours (2, 4, 9, 18 working hours) and the two escalation timings above.
3. Should a reopened issue get a new response time?

## Checks

Full database suite, fresh container. Three failures: two pins of the old rule count (fixed, rechecked below)
and `session_check` #10, the known gap of the stand-in. The full suite was not run again after the two pin edits,
which are in test files only.

~~~
== DB ALL
kdb kdb-p2t07 ready: 73 migrations from /c/Users/ADMIN/Downloads/admin_panel-p2-t07
FAIL alerts/07_rule_values.test.sql plan=44 ok=43 not_ok=1 errors=0
not ok 41 - overview: every rule; an employee edits none; 15 run so far (P1-T20 and P1-T21 added 2 each)
# Failed test 41: "overview: every rule; an employee edits none; 15 run so far (P1-T20 and P1-T21 added 2 each)"
#         have: 45 0 16
#         want: 45 0 15
# Looks like you failed 1 test of 44
FAIL alerts/qa_p1t13_probes.test.sql plan=199 ok=198 not_ok=1 errors=0
not ok 149 - overview: the Founder sees 45 rules, may edit all, 15 run today (P1-T20 and P1-T21 added 2 each)
# Failed test 149: "overview: the Founder sees 45 rules, may edit all, 15 run today (P1-T20 and P1-T21 added 2 each)"
#         have: 45 45 16
#         want: 45 45 15
# Looks like you failed 1 test of 199
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
# Failed test 10: "sign-out: the session's refresh tokens went with it"
#         have: 1
#         want: 0
# Looks like you failed 1 test of 41
kdb summary: files=108 tests=11637 failed_files=3
~~~

Recheck in a second fresh container:

~~~
kdb kdb-p2t07 ready: 73 migrations from /c/Users/ADMIN/Downloads/admin_panel-p2-t07
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199 not_ok=0 errors=0
ok alerts/07_rule_values.test.sql plan=44 ok=44 not_ok=0 errors=0
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok triggers/client_issues.test.sql plan=53 ok=53 not_ok=0 errors=0
ok alerts/09_client_issue_rule.test.sql plan=32 ok=32 not_ok=0 errors=0
kdb summary: files=5 tests=355 failed_files=0
removed kdb-p2t07
== Q2 END
~~~

Mutants (4, all caught, originals restored):

~~~
== MUTANTS
severity not frozen after the answer -> CAUGHT ['not ok 37 - a late answer is not made on time by lowering the severity', 'not ok 53 - every kept change is in the audit log']
anyone may be named owner -> CAUGHT ['not ok 25 - not someone who cannot open the brand', 'not ok 53 - every kept change is in the audit log']
reopen drops the first answer -> CAUGHT ['not ok 44 - reopening clears the resolve time and keeps the first answer and the due time', 'not ok 45 - a reopened issue is not cancelled either']
rule ignores the answer -> CAUGHT ['not ok 22 - a reopened issue keeps its first answer: no new alert']
~~~

Web: `pnpm typecheck`, `pnpm lint` and `pnpm format:check` clean; `python spec/spec.py` no diff; `pnpm build` exit 0
(the section is not mounted, so the build does not bundle it into a page yet). `pnpm test`, exit 0:

~~~
 Test Files  93 passed (93)
      Tests  1282 passed (1282)
~~~

An earlier `pnpm test` ran beside the database suite and was killed by my own 590 s limit; the run above is a
later, complete one.

~~~
$ git status --short
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
?? orchestration/reports/P2-T07-build.md
?? supabase/migrations/20261225070000_06_triggers_client_issues.sql
?? supabase/migrations/20261225071000_09_alert_rules_client_issues.sql
?? supabase/tests/alerts/09_client_issue_rule.test.sql
?? supabase/tests/triggers/client_issues.test.sql
?? web/e2e/f14-client-issues.spec.ts
?? web/src/app/(app)/brands/[slug]/_components/
~~~

# Round 2: client issues on the brand page

On top of the merge of p2-t01 (622d8c7). Not committed. Where this section and the text above differ, this
section holds. The two P2-T07 migrations were edited in place: they are on no other branch.

## What changed

1. **Mounted** on the Overview tab, where P2-T01 left the marked place, between health and "About the brand".
   docs/09 and the prototype give client issues no tab or place of their own.
2. **Brand id in the address.** `/brands/<id>` goes on to `/brands/<slug>` with the whole query kept. An id the
   person may not open gives the same no-access panel as an unknown slug, with no name.
3. **Reopening starts a new response time** from that moment, by severity, and the issue can alert again. New
   columns `client_issues.reopened_at` and `earlier_rounds` (jsonb: opened, due, answered, resolved and status of
   each earlier round), written by the trigger only. The issue shows them under "Before it was reopened".
4. **The new owner is told**: new notification kind `issue_assigned` (high, push, email if unread, cannot be
   muted), through spec.py. Not when they assign themself, and not for an import. It names neither the client nor
   the summary, and links the brand by id.
5. **Who closes it**: everyone who only reads sees "Only the Account Manager (name), the Head of Sales, the
   Business Head or the Founder can mark an issue answered, resolve it or reopen it." An owner who only reads is
   also told whom to tell. No access was widened.
6. **No alert to someone who cannot open the issue.** The delivery head is told only when they can open the
   brand; otherwise the Business Head is. An owner who has left the brand is replaced by the Account Manager.
   `alerts.targets` is no longer re-created: only `alerts.run` and `alerts.targets_known` are.
7. **Dropdowns** keep their value after a refused save; the tests check what the second save sends. The section
   has no tick boxes.
8. The e2e spec runs through the real page, with axe and a sideways-scroll check at 1280 and 375 px. **Written,
   typechecked and linted, not run**: no local Playwright. Nobody has looked at the section in a browser yet.

## For the coordinator

- **Types must be regenerated**: two columns and `client_issue_owners`.
- `threads.notification_kinds()` and `delivery.kind_channels()` are re-created in 20261225070000 (29 kinds). Another
  branch that adds a kind must regenerate from the merged spec.py, and the later migration must carry all kinds.
- AM-07 (answers in time) must also count `earlier_rounds`; the current row holds only the latest round, so
  without that a late first answer would disappear from the KPI when an issue is reopened.
- Shared files touched: `spec/spec.py` and its generated files, docs/02 F14, `web/src/components/notifications/kinds.ts`,
  `supabase/functions/_shared/kinds.test.ts`, `threads/01_shape.test.sql`, and under `brands/**` `[slug]/page.tsx`,
  `_components/BrandOverview.tsx` and `_lib/brand-data.ts`.
- `kinds.test.ts` (Deno) was updated; see below for whether it ran.

## Checks

Fresh container, final tree. The one failure is the known stand-in gap, `session_check` #10. All 4 mutants caught.

~~~
kdb kdb-p2t07 ready: 75 migrations from /c/Users/ADMIN/Downloads/admin_panel-p2-t07
== DB ALL
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
# Failed test 10: "sign-out: the session's refresh tokens went with it"
#         have: 1
#         want: 0
# Looks like you failed 1 test of 41
kdb summary: files=110 tests=11749 failed_files=1
== MUTANTS
reopening keeps the old due time -> CAUGHT ['not ok 44 - reopening starts a new response time from now, by the severity']
earlier rounds can be rewritten -> CAUGHT ['not ok 46 - nobody rewrites the earlier rounds', 'not ok 47 - nor the time it was reopened']
a head who cannot open the brand is told -> CAUGHT ['not ok 16 - the Operations Head cannot open the brand: the Business Head instead', "not ok 28 - delivery_head: Studio is the Operations Head's, who cannot open this brand: the Business Head"]
people are told of their own assignment -> CAUGHT ['not ok 58 - the person named at logging and the next one are told once each; edits, answers and reopening tell nobody', 'not ok 63 - nobody is told about their own assignment']
ok triggers/client_issues.test.sql plan=71 ok=71 not_ok=0 errors=0
kdb summary: files=1 tests=71 failed_files=0
 ok alerts/09_client_issue_rule.test.sql plan=36 ok=36 not_ok=0 errors=0
kdb summary: files=1 tests=36 failed_files=0

== DOWN
removed kdb-p2t07
== SPEC
ok: 113 tables, 1590 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2510 schema tests
~~~

Web, one after the other: typecheck, lint, format:check, test and build all exit 0.

~~~
 Test Files  102 passed (102)
      Tests  1476 passed (1476)
~~~

`kinds.test.ts` was not run (no Deno on this PC). Its two checks were repeated in Python and hold: 29 kinds, and the
newest migration contains `spec/notification_kinds.sql` word for word.

~~~
$ git status --short
 M docs/02-system-design-flows.md
 M docs/03a-alert-rules.generated.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M spec/notification_kinds.json
 M spec/notification_kinds.sql
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/functions/_shared/kinds.test.ts
 M supabase/migrations/20261225070000_06_triggers_client_issues.sql
 M supabase/migrations/20261225071000_09_alert_rules_client_issues.sql
 M supabase/tests/alerts/09_client_issue_rule.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/schema/01_notification_kinds.test.sql
 M supabase/tests/threads/01_shape.test.sql
 M supabase/tests/triggers/client_issues.test.sql
 M web/e2e/f14-client-issues.spec.ts
 M web/src/app/(app)/brands/[slug]/_components/Issues.test.tsx
 M web/src/app/(app)/brands/[slug]/_components/Issues.tsx
 M web/src/app/(app)/brands/[slug]/_components/IssuesActions.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesData.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesForms.tsx
 M web/src/app/(app)/brands/[slug]/_components/IssuesModel.test.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesModel.ts
 M web/src/app/(app)/brands/[slug]/page.tsx
 M web/src/app/(app)/brands/_components/BrandOverview.tsx
 M web/src/app/(app)/brands/_lib/brand-data.ts
 M web/src/components/notifications/kinds.ts
?? web/src/app/(app)/brands/[slug]/_components/IssuesForms.test.tsx
?? web/src/app/(app)/brands/[slug]/page.test.tsx
~~~


# Round 2: fixes after the first reviews

(The section above was also called round 2; this one answers `P2-T07-security.md` and `P2-T07-qa.md`.) On top of
d9f74b1, not committed. Migrations 20261225070000 and 20261225071000 changed in place. The notification kinds block is
untouched. No local e2e; nobody has looked at the page in a browser.

## Findings

| Finding | How it was closed | Test |
|---|---|---|
| QA D1 | `alerts.targets_on_brand`: the issue's department, then the owner's delivery department, then the brand's live contract lines; a department of a shared function decides nothing. Only heads who can open the brand; one who cannot gives way to the other, then the Business Head | alerts/09: the form's defaults on an Agency brand through the engine, and each branch of the function |
| QA D2 | A whole minute equal to the minute of the reopening (or raising) is stored as that moment. Any earlier time is refused, also one microsecond | triggers/client_issues, answering and closing; e2e |
| Sec M-1, L-4 | As the report proposes, both parts; both messages reach the page | triggers, IssuesModel |
| Sec L-1 | Portal Admins and leads whose role opens no brand are not listed | triggers |
| Sec L-2 | `client_issue_owners` returns `has_login`; the list and the issue say "has not signed in yet" | triggers, IssuesData, Issues |
| Sec L-3 | A changed id is refused | triggers |
| Sec L-5, QA D3 | Head of Sales, then Business Head, then Founder | alerts/09 |
| QA D4 | The owner is passed over and the next in line is told: the other head if they can open the brand, else the Business Head | alerts/09 |
| QA D5 | The edit form sends the `updated_at` it was opened on and saves only on that version | IssuesActions, IssuesForms |
| QA D6 | A notice above the lists says what was saved and takes the focus | Issues; e2e |
| QA D7 | Closing the log form hides it and keeps the text; a save empties it | IssuesForms |
| QA D8 | Its own message: "The issue was reopened, so the time it was raised stays as it was" | triggers |
| QA D9 | `FormSelect` used, the copy removed | the existing dropdown tests |
| QA D10 | The badge's name carries the first 60 characters of the issue | Issues |
| QA's surviving mutants | One save at a time for all three forms; new `IssuesData.test.ts` with the brand filter | IssuesForms, IssuesData |
| CI, f14 spec :299 | The worker signs in before the assignment | see below |

Nothing was left out.

## The e2e spec after line 299

Read against the pages, and its SQL steps were run on the private database with the spec's own fixtures: one
notification for the worker, the worker reads the issue and the Account Manager's name, late answer, alert cleared,
resolve, reopen, answer in the same minute, and no access after the membership ends. No step besides the sign-in order
needed correcting. Two steps added: the notice with the focus after resolving (D6), and an answer right after reopening
(D2). D1 is not in the spec: it needs a third account and a contract, and the database test runs the same case through
the engine. Whether the page scrolls sideways at 375 px could only be read, not seen.

## Decisions to confirm

- When the head who runs delivery owns the late issue, the other head is told if they can open the brand, else the
  Business Head. When there is no Business Head who can sign in, the Founder is told.
- When the preferred head cannot open the brand and the other can, the other is told, also when the issue's
  department points to the first (an earlier test expected the Business Head there; changed).

## For the coordinator

- **Types must be regenerated**: `client_issue_owners` has a third column, `has_login`.
- Shared file touched: `docs/02` F14, one line (a passed due time is not moved later).

## Checks

Files affected (triggers/client_issues, alerts/, schema/, rls/):

~~~
kdb summary: files=61 tests=9286 failed_files=0
~~~

Full suite, once, fresh database, final tree:

~~~
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
# Failed test 10: "sign-out: the session's refresh tokens went with it"
#         have: 1
#         want: 0
# Looks like you failed 1 test of 41
kdb summary: files=110 tests=11783 failed_files=1
(session_check #10 is the known gap of the stand-in database)
~~~

Mutants: three in the database, and QA's two surviving ones together in one web run; originals restored. The third
survived at first; a case was added (Studio lines on a brand the Digital Marketing Head can also open), and it is caught.

~~~
== late gets more time
not ok 40 - late: a lower severity gives no more time
not ok 41 - nor does a later time it was raised
not ok 42 - its due time stays
== minute accepts a time before the reopening
not ok 67 - also when it is a moment before
not ok 68 - or the minute before
not ok 69 - answered again in the minute it was reopened, as the page sends it: without seconds
== lines of the brand ignored
not ok 32 - also when the Digital Marketing Head can open the brand too
not ok 36 - a department of a shared function decides nothing: the lines do
== buttons not disabled while saving; linked issue without the brand filter
 FAIL  IssuesForms.test.tsx > logging: one save at a time
 FAIL  IssuesForms.test.tsx > editing > Mark answered: one save at a time
 FAIL  IssuesForms.test.tsx > editing > Assign or edit: one save at a time
 FAIL  IssuesData.test.ts > loadIssues > never shows an issue of another brand through a link
~~~

(Four more tests of IssuesForms failed in that last run, as they wait for the button to come back.)

Web: typecheck, lint, format:check and test exit 0; `python spec/spec.py` leaves no diff. `pnpm build` was not run.

~~~
 Test Files  104 passed (104)
      Tests  1506 passed (1506)
~~~

~~~
$ git status --short
 M docs/02-system-design-flows.md
 M orchestration/reports/P2-T07-build.md
 M supabase/migrations/20261225070000_06_triggers_client_issues.sql
 M supabase/migrations/20261225071000_09_alert_rules_client_issues.sql
 M supabase/tests/alerts/09_client_issue_rule.test.sql
 M supabase/tests/triggers/client_issues.test.sql
 M web/e2e/f14-client-issues.spec.ts
 M web/src/app/(app)/brands/[slug]/_components/Issues.test.tsx
 M web/src/app/(app)/brands/[slug]/_components/Issues.tsx
 M web/src/app/(app)/brands/[slug]/_components/IssuesActions.test.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesActions.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesData.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesForms.test.tsx
 M web/src/app/(app)/brands/[slug]/_components/IssuesForms.tsx
 M web/src/app/(app)/brands/[slug]/_components/IssuesModel.test.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesModel.ts
?? web/src/app/(app)/brands/[slug]/_components/IssuesData.test.ts
~~~

# Round 3: after the re-check

On top of 4c7672b, not committed. Both migrations changed in place; the notification kinds block is untouched. No
browser was used.

| Point | What was done | Test |
|---|---|---|
| R-1 | The edit form keeps its fields and their version from when it was opened. Only the person's own save moves them on: `editIssue` returns the new `updated_at`. The move form had the same fault with the status and now keeps it too. The log form has no version | IssuesForms: the open form re-rendered with a newer issue (one other field, own text, both picked an owner), own save followed by someone else's; IssuesActions |
| R-2 | Reopening a cancelled issue that was never answered undoes the cancelling: same due time, no new round. Its cleared alert opens again, with the level and the first time it had; the owner is told once "Still open". An answered or closed issue restarts as before | triggers, alerts/09 (one alert, level 2, no second escalation) |
| R-2, page | A cancelled issue that was already late says "Cancelled before an answer, late: it was due ...". The reopen form says which of the two happens to the time | IssuesModel, IssuesForms |
| R-3 | Hint: "Once that time has passed, it cannot be set lower." | IssuesForms |
| R-4 | A `raised_on` later than `created_at` is refused | triggers |
| R-5 | New `alerts.brand_lead`: the Account Manager only if they can open the brand and have a login, else at once the Head of Sales, the Business Head, the Founder. Used for the alert's owner and for the first escalation step | alerts/09: no login, changed role, Head of Sales without a login too |

## To know

- An issue cancelled before its due time and reopened after it is late at once; its alert is then a new one, because
  there was none before.
- After undoing a cancelling, the page shows no "Reopened" line, since the time did not start again. The audit log has
  both changes.
- `alerts.run` has one more step, for this rule only: a cleared alert goes on when the issue is late by the same due
  time. This also holds when the rule was switched off and on again.
- Tests changed because they expected the old behaviour: "a reopened late issue still gets a new response time" and
  "2 raised, answered before or not".
- **Types need no regeneration**: no public function, table or column changed.
- Shared file: `docs/02` F14, the lines on reopening and on the time raised.

## Checks

~~~
ok: 114 tables, 1609 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2538 schema tests
typecheck exit 0
lint exit 0
format:check exit 0
test exit 0
$ eslint
 Test Files  113 passed (113)
      Tests  1643 passed (1643)
kdb kdb-t07 ready: 80 migrations from /c/Users/vasum/Downloads/Kigant0_admin_panel/Kiganto_OS_handover/Kiganto_OS_handover/wt/p2-t07
kdb summary: files=63 tests=9391 failed_files=0
kdb kdb-t07 ready: 80 migrations from /c/Users/vasum/Downloads/Kigant0_admin_panel/Kiganto_OS_handover/Kiganto_OS_handover/wt/p2-t07
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
# Failed test 10: "sign-out: the session's refresh tokens went with it"
#         have: 1
#         want: 0
# Looks like you failed 1 test of 41
kdb summary: files=115 tests=12084 failed_files=1
removed kdb-t07
(session_check #10 is the known gap of the stand-in database)
~~~

Order above: web checks; then triggers/client_issues, alerts/, schema/ and rls/ on a fresh database; then every file on
another fresh one. `python spec/spec.py` leaves no diff. `pnpm build` was not run. The e2e spec is unchanged.

Mutants, 2, both caught, originals restored:

~~~
== an answered round's alert goes on too
not ok 24 - and then alerts again
not ok 31 - a new episode, from the time it was reopened
== version from the page
 FAIL  IssuesForms.test.tsx > after someone else's change and a refresh, the open form still saves only on the version it was filled from
 FAIL  IssuesForms.test.tsx > sends the version it shows; refused values keep the version they were typed on
 FAIL  IssuesForms.test.tsx > shows and sends what is stored after a save
~~~

~~~
$ git status --short
 M docs/02-system-design-flows.md
 M orchestration/reports/P2-T07-build.md
 M supabase/migrations/20261225070000_06_triggers_client_issues.sql
 M supabase/migrations/20261225071000_09_alert_rules_client_issues.sql
 M supabase/tests/alerts/09_client_issue_rule.test.sql
 M supabase/tests/triggers/client_issues.test.sql
 M web/src/app/(app)/brands/[slug]/_components/IssuesActions.test.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesActions.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesForms.test.tsx
 M web/src/app/(app)/brands/[slug]/_components/IssuesForms.tsx
 M web/src/app/(app)/brands/[slug]/_components/IssuesModel.test.ts
 M web/src/app/(app)/brands/[slug]/_components/IssuesModel.ts
~~~

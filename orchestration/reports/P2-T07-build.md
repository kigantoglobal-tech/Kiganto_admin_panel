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


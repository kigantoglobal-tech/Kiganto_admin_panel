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

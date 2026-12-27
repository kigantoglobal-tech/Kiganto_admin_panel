# P2-T07 security review: client issues

Head e8cd6ec, `git diff p1-foundation...HEAD`. Private database `kdb-t07sec` (75 migrations), removed afterwards.
No code changed, nothing committed. Result: no High, 1 Medium, 5 Low.

M07 = `supabase/migrations/20261225070000_06_triggers_client_issues.sql`,
M71 = `supabase/migrations/20261225071000_09_alert_rules_client_issues.sql`.

## The CI failure in f14-client-issues.spec.ts:299: the test, not the product

The test assigns the issue to the worker (lines 284-291) before the worker has a login (`signInAndLink`, line 301).
`threads.notify` skips anyone for whom `threads.person_sees` is false, and that is false while
`people.auth_user_id` is null. The probe used the spec's own fixtures, linked through the real trigger on
`auth.identities`, and wrote as the signed-in Account Manager:

~~~
--- order in the spec today: assign, then sign in
assign|ok 1
owner saved|t|told|0
worker|linked by trigger: true|told after linking|0
--- fixed order: sign in, then assign
worker|linked by trigger: true
assign|ok 1
owner saved|t|told|1
~~~

It is not a read before the save finished: the owner is stored and the count is still 0. The text the test waits for
is not on the page before the save either (the owner shown until then is the Account Manager).

**Fix (test only):** in `web/e2e/f14-client-issues.spec.ts` move lines 300-301 to just above line 284:

~~~ts
    // The member has signed in: only someone with a login is told.
    const worker = await newPage(browser);
    await signInAndLink(worker, request, WORKER);

    // 3. Assign it to the member of the brand.
~~~

The steps after line 299 have never been reached in CI, so a later one may still fail. The product side is L-2.

## Medium

**M-1. An Account Manager can turn a late answer into one in time (M07:214-218).**
While an issue is unanswered, its writer may lower the severity or move `raised_on` forward, even after the due time.
The due time is worked out again, the alert clears as "given more time", and the escalation stops. The severity is
frozen after the answer for exactly this reason, but the same change one step earlier works. AM-07 measures the
person who can do it. The severity can be lowered in the page (Assign or edit); `raised_on` only by a direct write.
Only the audit log keeps the old value, and of the 14 roles only the Founder read those rows.

~~~
raised_on   open | critical | due 19 Dec, late  ->  raised_on=now()  ok 1  ->  answered, in time: true
severity    open | critical | due 25 Dec, late  ->  severity='low'   ok 1  ->  answered, in time: true
~~~

Medium, not High: only the brand's writers can do it, nothing leaks, and the change is audited.

Fix, in `private.work_client_issues_flow`. After M07:218:

~~~sql
      if v_api and old.due_at <= v_now and new.due_at > old.due_at then
        raise exception using errcode = '22023',
          message = 'The time to answer has passed, so this change cannot give the issue more time';
      end if;
~~~

Before M07:167 (this also closes L-4):

~~~sql
      if new.status is distinct from old.status
         and (new.raised_on, new.severity) is distinct from (old.raised_on, old.severity) then
        raise exception using errcode = '22023', message = 'Change the severity or the time it was raised first, then the status';
      end if;
~~~

Add both messages to `KNOWN` in `IssuesModel.ts:163`, and a test for each. I tried this text in the database: both
late changes are refused, changing the owner of a late issue and lowering one that is not late still work, and the
task's own tests pass unchanged (71 of 71 and 36 of 36).

## Low

- **L-1. People who cannot open the brand can be named (M07:81-97).** Two cases were accepted by the list: a Portal
  Admin who is a member of the brand, and a department lead whose role is not Team Lead (seen with a Talent lead).
  The comment at M07:74 says this cannot happen. They get no access and no notification; the alert goes to the
  Account Manager. Fix: add `and p.role <> 'portal_admin'` after line 81, and
  `and p.role in ('team_lead', 'digital_marketing_head', 'operations_head')` to the lead branch at line 94.
- **L-2. Someone without a login is offered as owner and never told (M07:258).** The page says "Saved", and signing in
  later brings no notification. The alert at the due time goes to the Account Manager, so the issue is not lost. Fix:
  return whether the person has a login from `client_issue_owners` and show "has not signed in yet" beside the name.
- **L-3. The issue's id can be rewritten by its writer (M07:150).** The live alert then clears and a new one starts at
  level 0, which restarts the escalation. `id` is updatable by signed-in people on 84 of 101 tables, so this is an
  older, general gap. Fix here: refuse a changed `new.id` beside the `brand_id` check.
- **L-4. Severity changed in the same write as the answer (M07:214-218).** Severity `low` is stored with the `critical`
  due time. It hides nothing by itself, but the record contradicts itself. Fixed by the second part of M-1.
- **L-5. No alert when the brand's Account Manager and every Head of Sales have left (M71:304).** The rule then has no
  owner and the engine skips it. Fix:
  `coalesce(setup.holder('sales_head'), setup.holder('business_head'), setup.holder('founder'))`.

## Notes

- An answer time may be given when marking an issue answered, as far back as when it was raised. This is by design;
  the audit log is the only sign that it was entered late.
- Cancelling a late issue clears its alert, and the page then says "Cancelled before an answer" without "late".
- The owner's managers can read the alert row without the brand. It holds names, times and the brand's id only.
- The database sets no length limit on the summary (3 MB was accepted by a direct write; the page allows 2,000).

## What holds

- **Roles, six brands, direct table access, 14 roles.** Read follows the brand: Founder, Business Head, Head of Sales,
  Sales Ops, Finance, the Account Manager, members. Insert and update: Founder, Business Head, Head of Sales and the
  brand's Account Manager only. Delete: nobody. A member who left reads 0 rows. The internal brand follows the same rule.
- **Times.** `due_at`, `responded_at`, `resolved_at`, `reopened_at` and `earlier_rounds` are refused when typed, also
  together with a reopen. A closed issue is frozen. Each reopening keeps the round before.
- **Author.** A forged `created_by`, `updated_by` or `created_at` is overwritten with the real one.
- **`client_issue_owners`.** Rows only for the brand's writers; an unknown brand and a hidden one both give 0. Not for anon.
- **Spam.** 20 reassignments made 20 notifications in one group. By reading, dispatch sends one per group per hour and
  caps what one person can send.
- **`/brands/<id>`.** A hidden id and an unknown id give the same answer, with no name or slug. The redirect always starts
  with `/brands/` and the encoded slug, so the kept query cannot lead elsewhere.
- **Text.** Notifications and alerts name neither the client nor the summary, channel or severity. The issue text is
  in the audit log, where only the Founder read it.
- **Escalation.** Everyone told can open the brand (task test, and seen in the probe).
- **Internal functions.** `alerts.*`, `threads.notify` and the trigger function cannot be called by signed-in people.

**Re-created functions, compared with the versions they replace:**
- `alerts.run` (from 20261223140200): two changes only. Both calls of `alerts.targets` became `alerts.targets_on_brand`
  with the alert's brand added.
- `alerts.targets_known` (from 20261223140000): `account_manager` and `delivery_head` added, nothing removed.

**Changed pins:** rule count 16 to 17, kinds 28 to 29, spec columns plan 2508 to 2510, the rule list and the kind
lists. Each is an intended addition; no check was weakened.

**Two sessions:** no deadlock and no lost state. An alert can escalate while an answer is still being saved; the next
run clears it. The page's reopen changes 0 rows if the status moved. Two reopens record one round. A resolve that
waited behind a reopen answers and resolves the new round, by direct write only (the page checks the status it saw).

## For the merge

- **P2-T02 adds the kind `deal_amount`; M07 replaces the whole kind list without it.** If the block is not regenerated,
  `threads.notify` raises "unknown notification kind" and the deal write that called it fails.
- A trial merge with p1-foundation conflicts in docs/06, `alerts/01_engine_shape`, `alerts/07_rule_values`,
  `alerts/qa_p1t13_probes`, `schema/00_spec_columns` and `brands/[slug]/page.test.tsx`. Keep both sets of page tests.
- p1-foundation's newer migrations do not touch `alerts.run`, `alerts.targets_known` or the kind list.

## Checks run

Full suite, once:

~~~
kdb summary: files=110 tests=11749 failed_files=1
~~~

Another agent wrote to the same scratch file, so the lines of 90 files were lost. I ran those 90 again, on the same
database, into a folder of my own; the 20 surviving files (1,132 tests) all passed:

~~~
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=90 tests=10617 failed_files=1
~~~

That one failure is the known gap of the stand-in database. 10,617 and 1,132 make 11,749.

Mutants (4, in the database only, all caught): owners listed to anyone (test 16), a closed issue not frozen (42),
the notification names the summary (59, 60), an owner who left keeps the alert (alert test 34).

## Not checked

- No browser test, and no step of the e2e spec after line 299.
- No web unit tests, typecheck, lint or build were run here; the web code was read only.
- The real Supabase stack (sessions, Realtime), sent emails and pushes, the CSV import path, and the Deno `kinds.test.ts`.
- The branch merged with p1-foundation or P2-T02.
- The CI log itself was not opened; the cause comes from the probe.

PASS

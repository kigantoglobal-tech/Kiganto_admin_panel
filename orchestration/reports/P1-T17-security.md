# P1-T17 security review (round 1): access requests, grants and delegations

Reviewer: security-reviewer. This is a first review, covering security only (QA reviews separately).
- Worktree `C:\Users\ADMIN\Downloads\admin_panel-p1-t17`, branch `p1-t17`, head `1df92d6` (draft PR #17).
- Reviewed: `20261223175900_15_access_status.sql`, `20261223180000_15_access_requests.sql`, `supabase/tests/access/*`, `web/src/components/access/**`, `/access-requests`, `/settings/delegation`, `/no-access`, the brand page, and the build report.
- Database results come from my own kdb database, `kdb-t17s`, which was freshly brought `up` on head `1df92d6`. Nothing was run on the shared stack. I ran no e2e (speed rules).
- I changed no code. Probe files are in the scratchpad only (`...\scratchpad\t17sec\probe1.sql`, `probe2.sql`, `probe3.sql`). I added no test file to the repository.

## Verdict

**FAIL: one High (H-1).** HR-written delegations still pass approval power and reach. The coordinator decided they must never do so.

| # | Grade | Finding |
|---|---|---|
| H-1 | **High** | An HR-written delegation carries `approvals`. It passes a Team Lead's or unit head's reach, and the routed approver's power to decide access requests, to anyone HR picks. HR can also pick its own approver's delegate, and widen or re-target delegations other people wrote. |
| M-1 | Medium | The Portal Admin can be named as a delegate (UI-only check). With `approvals`, the Portal Admin gets a Team Lead's department. |
| M-2 | Medium | HR-written `alerts` delegations let any colleague HR names acknowledge, snooze or resolve another person's alerts, the Founder's included. |
| L-1 | Low | D-5 is confirmed: `delegations_select` still follows `in_line_of`, so a delegate's manager line reads delegations they are not party to. |
| L-2 | Low | A decider can rewrite the requester's reason while the request waits. The grant copies the rewritten reason. |
| L-3 | Low | `access_target` and the brand page tell any signed-in person whether a brand slug or project code exists. P1-T10 had one panel for both cases. |
| L-4 | Low | `access_requests_overview` gives the Portal Admin the names of brands and projects it cannot see, for every request. |
| L-5 | Low | The `/settings/delegation` copy says a delegate "never sees more than they already can". That is false for an `approvals` delegation from a Team Lead or unit head. |

## Findings

### H-1 (High): HR-written delegations pass approval reach and approval power

**Rule.** The coordinator decided that an HR-written delegation must never pass approval reach: only the delegator, or their manager line, may delegate approvals. docs/04 §7 says the same: "HR … cannot by itself grant reach that belongs to others". This partly re-opens M-R2-1 from P1-T04.

**Code.** Section F's policies let HR write a delegation for any `from_person_id`, provided `to_person_id` is not HR's own person. The insert and update branches are both `my_role() = 'hr' and to_person_id <> current_person_id()`.

`guard_delegation_write` checks dates, covers, people and the delegate's access. It never checks who wrote the row against what it covers. Delegated reach reads any running delegation that includes `approvals`. That reach comes from three places:
- `private.department_ids` (02c, P1-T03);
- `private.unit_ids`;
- the new branch in `can_decide_access_request`, `delegated_to_me(access.approver_of(p), 'approvals')`.

Nothing in that chain asks who wrote the delegation.

**Evidence** (kdb-t17s, `probe1.sql` and `probe3.sql`, each one transaction, rolled back):

| Probe step | Result |
|---|---|
| HR inserts Team Lead Isha (09) → Talent Lokesh (12), covers `{approvals}` | `ok` |
| Talent reaches `social_media` (`my_department_ids`) | before `false`, after `true` |
| Talent's visible `tasks` | before 2, after 15 |
| Talent may decide Jai's access requests (`can_decide_access_request` and `can_decide_request_of`) | `true` |
| HR inserts Business Head Bharat (02) → Talent (12), covers `{approvals}`. `access.approver_of(HR)` is the BH. | `ok` |
| HR requests brand `sample-skincare`. Talent's overview row shows routed_to_me, can_decide and on_behalf_of: `Kavya T. true true Bharat T.` | — |
| Talent approves HR's request for 90 days (`decide_access_request`) | `ok` |
| HR sees `sample-skincare` | before 0, after 1 |
| Team Lead writes TL → Jai, covers `{remarks}`, 3 days. HR then sets covers `{approvals,remarks}`, `to_person_id` Finance and `ends_on` +60. | `ok`. The row becomes `13 {approvals,remarks} 60`. |
| HR inserts TL → Portal Admin, covers `{approvals}` (probe3) | `ok`. The admin's tasks go from 1 to 14. |

So HR can do three things on its own initiative:
- **Give reach.** HR hands any Team Lead's department, or any DMH or OH unit, to any colleague. The colleague can be Talent (HR's own report), the Portal Admin or anyone else. The reach then lasts for up to 90 days at a time.
- **Pick its own approver.** HR makes a colleague the delegate of HR's own approver (the BH), and that colleague approves HR's access request. A grant to HR follows. This breaks "can a requester pick their approver?" with one cooperating colleague.
- **Rewrite others' delegations.** HR widens or re-targets a delegation that someone else wrote, for example a Team Lead's remarks-only cover. HR can add approvals, swap the delegate and extend the dates. The guard keeps only `from_person_id` fixed.

The test suite pins this behaviour as intended:
- `access/02_delegations.test.sql`: "HR adds approvals to it" and "with approvals, the Team Lead's department passes to Talent while it runs".
- `rls/10_org.test.sql`: the delegations insert and update matrices.

**Fix (smallest).** Change `private.guard_delegation_write`. These rules apply when the writer is neither `new.from_person_id` (and, on update, `old.from_person_id`) nor `is_top()`. Today that means HR, and later perhaps the delegator's manager line, which the coordinator allows.
- On INSERT, refuse `'approvals' = any(new.covers)`.
- On UPDATE, refuse when `'approvals'` is in `old.covers` or `new.covers`. HR may not touch an approvals delegation at all, so it cannot retarget, widen, extend or end one.

When the manager line comes back as a writer, do not trust `in_line_of`, because HR writes `manager_id` (M-R2-1). Use the docs/04 approvers, or a check that is independent of `manager_id`.

Tests to change:
- Flip the two `02_delegations` assertions above to `42501`.
- Add these cases: HR inserting `{approvals}`, HR adding approvals by update, HR re-targeting an approvals row, and HR's own request approved by an HR-made delegate.
- Update the HR rows of the `10_org` matrices.
- Defence in depth (optional): make `department_ids`, `unit_ids` and the delegate branch of `can_decide_access_request` read only delegations whose `created_by` and `updated_by` are the delegator or the top.

### M-1 (Medium): the Portal Admin can take on cover, so delegation is not blocked in the database

The BUILD_PLAN row says "the Portal Admin never". The UI drops the Portal Admin from the person lists. `/settings/delegation` tells the admin that it "cannot set up or take on cover".

In the database, the guard and policies refuse the Portal Admin only as a writer. The admin can still be the delegate, named by the delegator, the top or HR. With approvals, the admin gets a Team Lead's department (probe3: tasks 1 → 14). That is business data the Portal Admin's role does not include (docs/04 §1). It is a UI-only check (G-04).

**Fix:** in `guard_delegation_write`, refuse when `to_person_id` (and, for consistency, `from_person_id`) has role `portal_admin` (42501).

### M-2 (Medium): HR-written `alerts` delegations hand out the right to act on other people's alerts

The Section H delegate branch of `alerts_update` lets the delegate do three things to the delegator's alerts:
- acknowledge them;
- snooze them, if not escalated;
- resolve them.

The delegate must be able to see the record, and the P1-T13 guard allows these transitions. HR can write such a delegation from anyone, the Founder or the BH included, to any colleague who can see the records (probe1: HR TL → Talent `{alerts}` `ok`).

This passes no reach. It does let HR choose who may quiet someone else's alerts, which weakens the docs/03 §5 owner rule.

**Fix:** apply the H-1 writer rule to `alerts` too. Only the delegator or the top may give alert ownership away. HR keeps `remarks`, which passes copies only: a full copy only when the delegate can see the record, else the generic line.

### L-1 (Low): D-5 confirmed, `delegations_select` follows `in_line_of`

The policy is unchanged from P1-T03: `in_line_of(from_person_id) or in_line_of(to_person_id) or my_role() in ('hr','founder','business_head')`.

Probe1 inserts Founder → Jai (`{remarks}`). Jai's Team Lead (09) and the DMH (03) each read the row (1 and 1). Neither is a party; they are only in Jai's manager line. They learn that the Founder is away, the dates, and what moved to Jai.

HR writes `manager_id`, so HR can make anyone such a reader. HR already reads every row itself, so this adds no new reader for HR. Delegations now carry routing and reach, which makes the rows more telling. I grade it Low, as P1-T04b QA did.

**Fix (BUILD_PLAN D-5):** reads go to the two parties, the Founder, the BH, HR, and the docs/04 approvers of the delegator. Keep the delegator's own line if docs/04 asks for it, but not the delegate's line.

### L-2 (Low): a decider can rewrite a waiting request's reason

`guard_access_request_update` normalises `new.reason` while the status stays `pending`, but keeps whatever the updater wrote. Only deciders pass `access_requests_update`.

Probe1: the Team Lead runs `update ... set reason='edited by TL'` on Jai's waiting request. The result is `ok`, and the reason now reads `edited by TL`. The approval then copies that reason into `access_grants.reason`.

The audit row records the change. Still, the requester's own words should not be editable by the approver.

**Fix:** set `new.reason := old.reason` in the pending branch too. Nobody edits a filed reason. The requester can withdraw the request and ask again.

### L-3 (Low): existence oracle for brand slugs and project codes

`access_target` returns one row for an existing slug or code and none for an unknown one. Probe1, run as the Sales exec: `sample-skincare` gives 1 row, `sample-skincarex` gives 0.

The brand page shows different panels for the two cases. Before this task it showed one panel, "not shared with you, or it does not exist".

Slugs come from brand names, so a guessed slug confirms that a client exists. The insert guard's "That brand or project does not exist" works only on ids, which cannot be guessed, so it is fine.

**Fix:** accept and record this as a decision alongside TODO(F17-name). Otherwise, return a neutral row for unknown references and let the request fail later with a generic sentence.

### L-4 (Low): the Portal Admin's queue names brands it cannot see

`access_requests_overview` lists every request for the Portal Admin, using the `my_role() = 'portal_admin'` branch. For rows that are not the caller's own, the label is `access.scope_label`, the brand or project name.

`access_requests_select` already gave the admin the rows and reasons (P1-T04), but not the names. `can_see_brand_row` does not include the Portal Admin.

**Fix:** use `access.label_for_me` for every caller who is not a decider of that request.

### L-5 (Low): the delegation page promises "never more than they already can"

The page header says "They never see more than they already can", and the component comment says the same. An `approvals` delegation from a Team Lead, DMH or OH passes that post's department or unit reach, by P1-T03 design (confirmed above). The person setting up cover is told the opposite.

**Fix:** say that cover for approvals lets the delegate see and decide what the person away can see in their team, for the dates chosen.

## Checks that passed

### Grants (focus 1)

**Only through the flow.** `access_grants_insert` and `access_grants_update` are `false`:
- the BH's direct insert gives `42501`;
- the BH's update of `expires_at` updates 0 rows.

The only writer is `access.after_request_update`, on a pending → approved change made by an API caller.

**No change after approval.**
- The scope never changes (`42501`, in the builder's test and by code).
- A decided request is frozen: `grant_until` +80 days after approval gives `22023 This request was already decided`.
- The end is bounded: at least 1 hour, at most 90 days.
- No grant can be extended. A live grant blocks a new request ("You already have access to this").

**No self-approval.** The guard checks `old.person_id = v_me`. The policy adds `can_decide_request_of`, so a delegator's delegate is refused too.

**Approver routing** (`access.approver_of`) is read from people and departments rows that the requester does not write. The only way round it is H-1, through HR.

**Read-time expiry.** In probe2, a brand grant to Jai widens his view from 3 brands and 15 tasks to 4 and 17. Those are the brand's own tasks; he sees 0 projects and 0 contracts, so no fees. Expiring the grant by one second returns 3 and 15. This is the same reach as `brand_members` (docs/04 §1 and §4). A brand grant does not widen into sibling brands, or into contracts and fees.

**Scope.** The flow makes only brand and project grants. Department and unit grants are made only by the owner or migrations, and only the top may revoke them. No grant from the flow is task-scoped.

**HR-private data.** The builder's `01_requests` test shows that grants to the hr, finance and talent departments and the shared unit leave every holder's view of these tables unchanged:
- `people_private`
- `people_costs`
- `hr_requests`
- `leave_requests`
- `performance_reviews`

`people_private` and `people_costs` read no grants at all.

**Revoke.** A Sales exec revoking Jai's grant gets `42501 You cannot revoke this access`. These people may revoke:
- the holder;
- the top;
- the granter;
- a decider of the holder's requests (who can be an HR-made delegate: see H-1).

### Delegations (focus 2)

- **A delegate cannot re-delegate.**
  - Talent writing TL → Finance gives `42501`, from the RLS policy.
  - Talent → Sales exec with `{approvals}` is allowed, but the exec gets no `social_media` reach (`false`). Reach needs a delegator who holds the post.
  - Notification copies go only to the delegates of direct recipients, so they never chain.
- **Delegations end.**
  - `end_delegation` makes the reach go at once (`true` → `false`).
  - All readers date delegations in IST: `private.today()`, and `work.local_date()` in `delegates_of`.
  - A delegate cannot end a delegation (builder's test).

### Routing and text (focus 3)

- **Delegate copies.** A copy is full only when `threads.person_sees` passes for the delegate. Otherwise it is the generic line, with no record, thread, alert, body or link (builder's test and code).
- **No brand name to the requester.** The requester is never sent the brand name before having access:
  - `access_target`'s label is the slug;
  - `label_for_me` is used on their own row;
  - the decline notice uses the slug.
- **The approver gets the name.** The `access_requested` notification carries the brand name to the approver, who may not see the brand. This is the builder's recorded decision (the approver must know what they decide). It goes only to deciders, by the `access_request` content check. Accepted (Info), pending TODO(F17-name).
- **Alert text.** The `access_request_pending` alert says only "a brand" or "a project".

### Definer functions (focus 4)

I listed the 29 functions this migration creates or replaces, from `pg_proc`. All have `search_path=public, pg_temp`, all are owned by `postgres`, and none can be executed by `anon`.

| Granted to `authenticated` | Not granted to `authenticated` |
|---|---|
| `access_requests_overview`, `access_scope_exists`, `access_target`, `can_decide_access_request`, `decide_access_request` (invoker), `delegated_to_me`, `end_delegation` (invoker), `request_access` (invoker), `revoke_access_grant`, `withdraw_access_request` | the `access.*` helpers, the guards, `threads.notify`, `alerts.rule_access_request_pending` |

- Schema `access`: no USAGE for `authenticated` or `anon`.
- The invoker guards use `current_user`; the definer guard and the after triggers use the `role` setting. Neither can be reached by a caller who changes their own settings in a way that matters: an API caller cannot set the role to anything other than `authenticated`.
- `withdraw_access_request` and `revoke_access_grant` check the caller before they write.
- `access_scope_exists` answers only for signed-in callers, about uuids.

### Reach functions (focus 5)

This task did not change the reach functions. Grants feed them unchanged, and the probe2 numbers above show it. The new branch in `can_decide_access_request` widens who may **decide** (and read) requests, not who sees records; its abuse is H-1.

### Web (focus 6)

- Every Server Function in `components/access/actions.ts` calls `requireMe()` first and validates its input with zod: guid ids, the enum scope, trimmed text of at most 500 characters, ISO days and at most 90 days. It then calls the database through the user's server client. `service_role` does not appear in `web/` (G-05).
- Error text is reduced to the database's own 22023 and 42501 sentences, or a fixed sentence (`messages.ts`).
- **No open redirect.** `requestedScope` accepts only `^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$`. Every link is a fixed internal path:
  - `/brands/` plus an encoded reference;
  - `/projects/` plus an encoded reference;
  - `scope_path`, which the database builds as `/brands/` or `/projects/` plus the slug or code;
  - `/access-requests` and `/settings/delegation`.
  - No `redirect()` takes a value from the query.
- No dependency was added. A grep of the diff for `service_role|sk_live|EAAG|ya29.|AIza|-----BEGIN` finds only role names in SQL grants and in reports, and no secrets.

## Mutants (4, kdb-t17s)

Each mutant is one line in a `create or replace`, applied on kdb-t17s. I ran the named test file, then put the original function back. All 4 were caught.

| # | Mutant | File | Result |
|---|---|---|---|
| m1 | `threads.notify` step 6: `if threads.person_sees(d, ...)` becomes `if true` (every delegate gets the full copy) | access/02_delegations | **caught**: #27, #36 (HR's generic line) |
| m2 | `guard_access_request_update`: `if old.status <> 'pending'` becomes `if false` (a decided request can be changed) | access/01_requests | **caught**: #41 "nor edited" |
| m3 | `guard_alert_delegate`: the owner-change check becomes `if false` (a delegate hands the alert over) | access/02_delegations | **caught**: #40, #43 |
| m4 | `guard_access_request_update`: the 90-day cap becomes 900 days | access/01_requests | **caught**: #26 and the 7 tests after it |

Control after restoring the functions: `ok access/01_requests plan=73 ok=73`, `ok access/02_delegations plan=43 ok=43`, `kdb summary: files=2 tests=116 failed_files=0`.

These mutants test the rules the code has. H-1 is a rule the code lacks, and the suite currently pins the insecure behaviour as passing (see H-1).

## Full suite (kdb-t17s, fresh up of 1df92d6)

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=61 tests=5290 failed_files=1
```
The only failure is the known stand-in gap, `auth/session_check` #10. Every other file passes, `access/01_requests` (73) and `access/02_delegations` (43) included. The totals (61 files, 5290 tests) match CI.

## Commands run

- `bash kdb.sh up t17s C:/Users/ADMIN/Downloads/admin_panel-p1-t17` gave `kdb kdb-t17s ready: 36 migrations`.
- `bash kdb.sh all t17s <worktree>`, with a 2700 s timeout (results above).
- `bash kdb.sh psql t17s < probe1.sql`, then `probe2.sql`, then `probe3.sql` (scratchpad `t17sec\`; each is one transaction and is rolled back).
- The mutants, as listed above, each followed by its original function, which was put back.
- `bash kdb.sh down t17s`.

FAIL

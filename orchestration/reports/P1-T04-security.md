# P1-T04 security review

Reviewer: security-reviewer (read-only). Change reviewed: branch `p1-t04` at `a0347f5` (worktree `admin_panel-p1-t04`,
clean). In scope: the ten `supabase/migrations/20261222172907_*` to `20261222172926_*` files. They hold 246 policies, the
public helpers and private building blocks, 15 more hidden columns behind `*_public` views and accessors, the audit_log
read rules, and column UPDATE grants on the request tables.

## Method

1. **Static review.** I read all ten migrations against docs/04 §1, §3, §5 to §7, docs/03, QUESTIONS Q-19 and Q-35, the
   P1-T04 DECISION and RECONCILED lines in LOG.md, the P1-T04 and P1-T04b rows of BUILD_PLAN.md and the build report.
2. **Live probes.** I ran them under the shared lock. It was taken at 19:04:11Z and released at about 19:06:20Z.
   - **First reset.** `supabase db reset` from this worktree at 19:04:12Z (exit 0).
   - **Catalogue.** `grants_t04.sql` (new) and P1-T03's `grants.sql` (re-run), as postgres. Both are read-only.
   - **psql probes.** These ran as postgres in one transaction that was rolled back. Inside it:
     - the 14 seeded people are linked (`auth_user_id = id`);
     - each probe runs with `set local role authenticated` and `request.jwt.claims` for that person;
     - the fixtures are fictional: 7 daily updates with content, 2 meetings with external guests, a creator, a
       candidate, leave, HR, access and setup requests, a joiner setup with a draft, a work sheet, 3 performance
       reviews, 2 projects, a handoff, a blocker, a decision, 3 alerts, a review, 4 attachments, a people_private row,
       and a second Team Lead (`tl2`, performance_ads) for the delegation probes.
     - After the rollback: `after rollback: linked=0 people=14`.
   - **REST probes.** For these, the links and the same fixtures were committed, and PostgREST on 127.0.0.1:54321 was
     called 80 times. Tokens were HS256, minted locally with the JWT secret. The secret and the anon key were loaded into
     shell variables with `jget.cjs`, a node stand-in for `jq -er` because jq is not installed, and never printed.
   - **Second reset.** `supabase db reset` at 19:05:25Z (exit 0) removed the committed writes. Final state:
     `final: linked=0 people=14 audit=544 leave=0`.
   - **No destructive statements.** DELETE probes use `where false` in psql and a non-existent id over REST: the
     privilege check fails before any row is touched. I read TRUNCATE and sequence rights from the catalogue and did
     not execute them.
3. **Scripts and outputs.** All are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\sec-p1t04\`:
   - scripts: `harness.sql`, `fixtures.sql`, `probes.sql`, `grants_t04.sql`, `rest_t04.sh`, `run.sh`;
   - outputs: `probes.out`, `grants_t04.out`, `grants_p1t03.out`, `rest.out`, `rest_post.out`, `run.log`.

Users in the outputs: founder, bh (Business Head), dmh (Digital Marketing Head), oh (Operations Head), hos (Head of
Sales), exec (Sales executive), ops (Sales Ops), am (Account Manager), tl (Team Lead, social media), emp (Employee Jai),
hr, talent (reports to HR), fin (Finance), admin (Portal Admin), and tl2 (fixture Team Lead).

## Findings

### H-1 High: HR gains line reach over anyone by re-pointing manager_id under its own report

**Account:** hr.

**Rule broken.**
- `private.guard_people` refuses only `new.manager_id = me` and `new.id = me`.
- HR writes `people.manager_id` for every non-top person. Talent already reports to HR in the seed, and any HR team
  member would serve the same way.
- So HR can place anyone under its own report, and `in_line_of()` then puts HR above them.

**What P1-T04 hands to `in_line_of`.** It is now the gate for:
- daily update content (`can_see_person_work`);
- tasks (`can_see_task_row`, managers of the assignee);
- meetings;
- performance reviews;
- alerts (`can_see_alert_for`);
- access-request and leave decisions (`can_manage_person`).

**docs/04 says otherwise.**
- §6: "Daily update content: Author, line managers, Founder, BH. HR gets submitted_at and is_late only".
- §3: HR has no access to tasks and projects.
- §7: "HR … cannot by itself grant reach that belongs to others".

**Steps (REST, as hr).**
1. `GET /rest/v1/daily_updates_public?select=completed,next_step&person_id=eq.<emp>` returns
   `200 [{"completed":null,"next_step":null}]`.
2. Tasks visible: `0-0/4`.
3. `PATCH /rest/v1/people?id=eq.<emp>` with `{"manager_id":"<talent>"}` returns 204. The same on the DMH returns 204.
4. The same daily update GET now returns `200 [{"completed":"DU-SECRET-10","next_step":"next"}]`.
5. `completed=not.is.null` lists the content of the DMH, the TL, emp and Talent.
6. Tasks visible: `0-0/20`.
7. `GET /rest/v1/meetings` returns `[{"title":"Social sync","agenda":"AGENDA-2","outcome":"OUTCOME-2"}]`.
8. `PATCH /rest/v1/access_requests?id=eq.<TL's request>` with `{"status":"approved"}` returns 200 and the row.
   `rest_post.out` shows the request `approved`.
9. The direct form, `manager_id = hr`, is refused: `403 people.manager_id: nobody sets their own manager or makes
   themselves a manager (docs/04 §7)`.

**psql confirmation (`probes.out` F1).**
- Before: `in_line_of(emp)=false du=DU-SECRET-12 items=0 tasks=4 meetings=0`.
- After moving emp: `in_line_of(emp)=true du=DU-SECRET-10,DU-SECRET-12 items=1 tasks=12 meetings=1`.
- After also moving the DMH and the HoS: all 7 updates' content, `tasks=34`, both meetings with outcomes, and
  `hr decides tl access request | hr: 1`.
- The new manager also gains everything: `talent (new manager) du | talent: DU-SECRET-10,...,DU-SECRET-9` and
  `talent pr rows | talent: 2`.
- HR can therefore hand this reach to any colleague, not only to itself.

**Fix.**
- In `guard_people`, when the caller is not top, refuse a `manager_id` change if `public.in_line_of(new.manager_id)`
  holds for the caller (the new manager is the caller or below the caller).
- Require the new manager to be a person who manages people: the person's department lead, a unit head, the HoS, the
  BH or the Founder. Alternatively, route a manager change for anyone who is not a new joiner through a
  `setup_request` approved per §7.
- Add pgTAP cases: HR sets `emp.manager_id = talent` and gets 42501; HR sets `dmh.manager_id = talent` and gets
  42501.
- This is the root of P1-T03 M-R2-1. P1-T04 now makes it reach content and decisions.

### H-2 High: can_see_record answers row visibility, so reviews and attachments reach people the hidden columns exclude

**Accounts:** hr; founder and bh; tl; admin.

**The flaw.** `reviews_select` and `attachments_select` call `can_see_record`, and threads will too in P1-T09. That
function only asks whether the caller can read the record's row. For seven record types the row audience is wider than
the content audience that P1-T04 itself hides:

| Record type | Row readers who may not read the content |
|---|---|
| daily_update | HR |
| hr_request | Founder, BH |
| joiner_setup | Founder, BH, the planned manager |
| work_sheet | Portal Admin |
| candidate | the hiring TL (email) |
| proposal, opportunity | Sales exec and Sales Ops (proposal values), Finance (opportunity contacts); from P1-T03's measured counts, not re-probed here |

**Live today, as hr over REST.**
- `GET /rest/v1/reviews?select=record_type,note` returns `200 [{"record_type":"daily_update","note":"REVIEW-NOTE-ON-DU"}]`.
- That is the TL's review note on Jai's daily update, whose content HR may not read (§6).
- `POST /rest/v1/rpc/can_see_record` with `daily_update` returns `true`.
- The TL can create such a review through the policies: `reviews_insert` needs a reviewer role and
  `can_see_record`.

**In place for uploads.** `attachments_insert` is false until P1-T09, but the select rule is already set. Fixture
attachments, as an upload path would create them, show (`probes.out` C2, `rest.out` X4):
- founder and bh: `ATT-medical-certificate.pdf` on an HR request whose summary they cannot read;
- tl, as planned manager: `ATT-passport-scan.pdf` on a joiner setup whose draft is HR-only;
- admin: `ATT-sheet-export.csv` on a work sheet whose link it cannot read.

**Fix.**
- Give the dispatcher a content audience per record type, for example `can_see_record_content(type, id)`. It would
  call the same predicates as the `*_hidden` accessors, or check the hidden-column audience itself.
- Use it in `reviews_select`, `attachments_select`, `alerts_select` and the P1-T09 thread policies.
- Add pgTAP cases:
  - HR reads no review or attachment on a daily update;
  - Founder and BH read no attachment on an HR request;
  - the planned manager reads none on a joiner setup;
  - the Portal Admin reads none on a work sheet.
- Fix this before P1-T09 builds on the dispatcher.

### M-1 Medium: a Team Lead can choose who approves their own access request (peer delegation)

**Accounts:** tl, tl2.

**The flaw.**
- `can_decide_access_request` lets any Team Lead decide for people in `private.department_ids(true)`.
- That list includes departments delegated to them with `approvals`.
- The only exclusion is `p.id <> me.id`, which compares with the delegate, not the delegator.

**Steps (`probes.out` R1, peer delegation).**
1. tl2 updates the TL's access request: 0 rows.
2. The TL inserts a delegation to tl2 covering `{approvals}`: kept 1.
3. tl2 updates the TL's own request to `approved`: 1 row.

Delegated leave decisions stay closed (`tl2 approves TL own leave | 0`). An employee delegate gets nothing.

**Fix.** In the Team Lead branch, exclude requesters who lead the department being decided, or exclude
`public.delegated_to_me(p.id, 'approvals')`. A Team Lead's own requests then go to their line (Q-19: DMH or OH, then
BH).

### M-2 Medium: work outcomes can be self-approved (tasks, reviews, handoffs, daily update lateness)

Decision 10 closed self-approval only on the four request tables. These routes stay open and feed KPIs and alerts
(`probes.out` W1 and F2, `rest.out` X6):

**Tasks (emp).**
- `PATCH /rest/v1/tasks?id=eq.<own task 1>` with `{"status":"approved","first_pass":true}` returns 200.
- `rest_post.out` shows `KG-1001 | approved | t`.
- `emp moves own due date | emp: 1`.
- `can_write_task` lets the assignee change every column except the seven scope columns.
- The P1-T04b note, "assignee and reviewer edit only status and progress fields", still leaves `status = approved` to
  the assignee.

**Reviews (tl).**
- `tl reviews own task 9 (approved) | tl: 1`, on a task assigned to the TL by the DMH.
- `can_review` is role-only for any record type: `tl review on a leave request | tl: 1`.

**Handoffs (tl).** `tl (requester) accepts own handoff | tl: 1` sets `status='accepted'` and `accepted_by=` the
requester.

**Daily updates (emp).** `emp self-certifies on time | emp: 1` sets `is_late=false` and backdates `submitted_at`.
Nothing derives these columns.

**Already routed to P1-T04b and confirmed live:**
- `am decides own decision | am: 1`;
- `tl approves own requisition | tl: 1`.

**Fix (P1-T04b or this task).**
- Only the reviewer, the assigner or a lead above may set `approved`, `first_pass`, `approved_at` and `due_at`, by
  trigger or RPC.
- `reviews` must refuse a reviewer who is the task's assignee, and accept only record types that have a review flow.
- Only the receiving department may accept a handoff.
- Derive `daily_updates.submitted_at` and `is_late` in a trigger, never from client input.

### M-3 Medium: performance reviews can be edited by their own subject

**Accounts:** emp, hr.

**The flaw.** `can_write_performance_review`:
- allows anything when `me.role = 'hr'`, including HR's own review;
- lets the employee change every column while the review is `submitted` or `acknowledged`.

**Steps (`probes.out` W1).**
- `emp edits own submitted review score | emp: 1`: score 5.0, improvements cleared.
- `hr reads own draft review | hr: PR-DRAFT-11`. §6 shows a review to the employee only after submit.
- `hr rewrites own review | hr: 1`: score 5.0, `status='acknowledged'`, `reviewer_id` set to HR.
- `hr inserts own review | hr: 1`.

**Fix.**
- The HR branch excludes `p_person_id = me.id`, on read too, so HR's own review follows the employee rule.
- The employee branch allows only the acknowledgement: `status` from submitted to acknowledged, plus an employee
  comment if the spec has one. Enforce this by trigger or RPC.

### Low

**L-1. Oracles in definer helpers.**
- Steps: as talent, which cannot see task 1:
  - `can_raise_blocker_for(<blocker id>, task 1, null, brand 1)` returns `true`, with the same answer over REST
    (`200 true`);
  - with task 2 it returns `false`.
- Any caller who knows a blocker's uuid learns its task and brand.
- `can_write_task` (the stored brand), `can_write_handoff` (the stored scope) and `can_write_performance_review` (the
  stored person and reviewer) compare arguments with a stored row the same way. I read these statically; my
  `can_write_task` probe used a brand the TL delivers for, so it proved nothing.
- The ids are random uuids, hence Low.
- Fix: in each write helper, answer false unless the caller can see the stored row (`old.id is null or can_see_…`).

**L-2. Trusted author and owner columns.**
- Steps: emp sets `tasks.assigned_by` to the Portal Admin (`emp: 1`). Then `admin: 1 Draft the January content
  calendar for Demo Foods`.
- An assignee can thus give any person read access to a task.
- The same pattern holds for other owner columns that writers set: `projects.owner_id`, `blockers.owner_id`, content
  and studio owners, `decisions.owner_id`.
- Fix: freeze `assigned_by` after insert, and limit owner columns to people of the right role (P1-T04b, "owner
  fields" and "immutable parent and author columns").

**L-3. The OH writes handoffs in anyone's name.**
- Steps: `oh inserts handoff with forged requester | oh: 1` and `oh re-points handoff (depts, requester) | oh: 1`.
- Q-35 lets the OH coordinate handoffs everywhere, but `requested_by` should be the real requester.
- Fix: pin `requested_by = me` on insert for every role, and freeze it on update.

**L-4. Decided requests can be re-opened by their requester.**
- Steps: after the TL approved emp's leave, `emp re-opens with new dates | emp: 1` and
  `emp re-opens keeping decided_by | emp: 1`. The row is pending again with the TL's `decided_by` and `decided_at`
  still set.
- Also `emp re-opens resolved` on an HR request: 1.
- There is no self-approval: `emp extends approved` is refused.
- Fix: the requester updates only while the request is `pending` (cancel included), or the re-open clears the decision
  columns. Better still, a definer RPC.

**L-5. Alert owners can resolve and re-target alerts.**
- Steps: `emp resolves own alert | emp: 1` and `emp re-targets own alert record | emp: 1`. The record becomes a task emp
  cannot see.
- The alert then reaches that record's readers through `alerts_select`. G-16 says only SQL rules raise and resolve
  alerts.
- Fix: freeze `rule_code`, `record_type`, `record_id`, `owner_id` and `dedupe_key`, and limit state changes to
  acknowledge or snooze (P1-T04b "alert state only").

**L-6. Blind write of a hidden column.**
- Steps: the hiring TL cannot read `candidates.email`, but `update … set email = 'attacker@evil.test'` returns 1 row.
- Reading it in `SET`, `WHERE` or `excluded` is refused.
- Fix: limit the candidate writers of `email` to Talent and HR (P1-T04b candidates).

**L-7. `setup_requests.approver_id` is chosen by HR.**
- HR inserts the row with any `approver_id`. authenticated has UPDATE on every column, `person_id` and `approver_id`
  included.
- No approval runs yet (`hr approves` refused; `approver tl approves | 0`).
- Fix: the P1-T04b approval RPC must derive the approver from `kind` and `scope` (§7), not trust the column.
- Also revoke UPDATE on `id`, `person_id` and `created_*`, as on the other request tables.

**L-8. `ad_metrics_daily_id_seq` grants authenticated USAGE and UPDATE.**
- This allows `setval`, from Supabase default privileges.
- It cannot be reached through PostgREST: pg_catalog is not exposed.
- Fix: revoke it, since sync functions write these rows.

**Informational.**
- Audit masking keeps null versus set and the "changed" marker, so the Founder sees `<null> -> [masked, changed]`
  for `people.auth_user_id` (a link happened) and `[masked] -> [masked, changed]` for `documents_due_on`. The values
  never appear, and filtering on a real value returns 0.
- P1-T03 G17 (re-run): authenticated may write `created_by` and `updated_by` on 99 and 95 tables. The audit log's
  `actor_id` is independent of them. P1-T04b's "immutable author columns" should include them.

## Checks that held

**Definer helpers.**
- Every security definer function in public, private, work, audit and auth_hooks pins a search_path ending in
  `pg_temp` (T7: 0 rows).
- A static grep found no unqualified table names in the new migrations.
- `can_see_record` is invoker, and no definer function calls it (T14).

**EXECUTE.**
- The 9 private building blocks and audit functions are refused to authenticated (O1: `42501 permission denied`).
- Only the 15 `*_hidden` accessors are executable, plus P1-T02's `work.*`.
- 101 public `can_*` helpers: authenticated 101, anon 0.
- Forged arguments return false:
  - NULLs;
  - unknown types, case variants, `'task; select 1'`;
  - `thread`, `attachment`, `review`, `people_private`, `audit_log`;
  - no `sub`, or an unknown `sub`.
- Accessors called directly return 0 rows to non-readers: exec on leave, bh on HR summary, tl on candidate, tl on
  joiner, admin on sheet.

**Hidden columns.**
- authenticated holds no SELECT on the 17 hidden columns of P1-T04 plus `people.auth_user_id` (T1).
- The base tables have no table-level SELECT (T2), and no pii-marked column is readable (T3).
- Every route below was refused with 42501 for the non-reader, on all eight new hidden-column tables:
  - select of the column, `*`, whole row, `to_jsonb`, `row_to_json`;
  - `WHERE`, `ORDER BY`, `GROUP BY`, `du is not null`;
  - `RETURNING *` and `RETURNING col`;
  - `ON CONFLICT … DO UPDATE` reading `excluded.col`;
  - `UPDATE … WHERE col`;
  - `SET col = col`.
- Over REST: select, filter, order, `or=`, `->>`, embed and `return=representation` gave 403 (`rest.out` X1). The
  `people→daily_updates` embed is ambiguous (300 PGRST201) and leaks nothing.
- The `*_public` views are owned by postgres, `security_invoker=true`, and not updatable (T6).
  `daily_update_status` is auto-updatable but holds no write grant.
- No function returns a table row type (T9). pg_graphql is off. `private` is not exposed (406 PGRST106).
- Per-role counts match docs/04 §6:
  - daily updates: HR `1/7`, content only for Talent, its report;
  - meeting guests: DMH `2/0`;
  - creators: TL, HoS and AM `1/0`;
  - candidates: TL `1/0`;
  - HR summary: Founder and BH `2/0`;
  - joiner draft: Founder, BH and TL `1/0`;
  - sheet link: admin `1/0`.

**audit_log.**
- Rows visible: founder `611/41 tables`, admin `135/8`. All others see 0, over psql and REST.
- The Portal Admin sees only tables in its list. `imports` and `integration_connections` had no rows. Filters on
  `people`, `people_private`, `attachments` and `table_name is null` return 0.
- `people.auth_user_id`, `documents_due_on` and every pii column the Founder may not read show `[masked]`. Daily
  update content and sheet links stay readable by the Founder, who may read them (LOG decision).
- INSERT, UPDATE and DELETE are refused for founder, admin and emp, over psql and REST (403).
- No TRUNCATE right, and no right on `audit_log_id_seq`.

**Requests (decision 10).**
- Leave, HR, access and setup requests cannot be self-approved by update, insert in another status, upsert (psql and
  PostgREST `merge-duplicates`: 403), or moving `person_id` (no column grant).
- Founder, BH, DMH, HR and TL are refused on their own rows. Q-19 cover works: the DMH and the BH approve the TL's
  leave and access.
- An employee delegate gains no decision power. Self-delegation and delegation in another's name are refused.

**can_see_record.** `'alert'` is refused for all 14 roles. Alerts per role match the owner, the line and the record
readers; admin sees only the integration alert.

**Escalation by writes.** All refused:
- TL on projects outside scope or on brand 5;
- TL, AM and OH joining the tech project (the OH's join is within its granted unit, as intended);
- tasks with a forged assigner or out of scope;
- assignee moves of brand or assignee;
- blockers out of scope or re-scoped;
- KPI targets for self or for the DMH;
- meetings in another's name, or self-join;
- templates and summaries for tech.

**Grants.**
- anon: no privilege on any relation, column or app function.
- authenticated: no DELETE, TRUNCATE, REFERENCES or TRIGGER anywhere (T4, P1-T03 G3).
- 113 tables with exactly one SELECT, one INSERT and one UPDATE policy each. No DELETE or ALL policy. Every UPDATE
  policy has WITH CHECK. RLS is on, not FORCE, everywhere.
- DELETE over REST: 403.
- Settings: the Portal Admin writes only its 4 keys (`joiner_tools: 1`, timezone and working_hours: 0). No
  secret-looking setting exists.

## Verdict

Two High findings: H-1, HR reach through manager_id, and H-2, content audiences in can_see_record. Three Medium and
eight Low findings, as listed above.

FAIL

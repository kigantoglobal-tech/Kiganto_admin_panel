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

## Round 2

Reviewer: security-reviewer (read-only). Change reviewed: branch `p1-t04` at `663f306` (worktree `admin_panel-p1-t04`,
clean: `HEAD 663f306 p1-t04 dirty=0`). The round 2 diff is `git diff 9cc7cbe 663f306 -- supabase` (`9cc7cbe` is the
p1-foundation merge with P1-T05b's `_stamp_actor` and tighter grants). I worked as an attacker against the brief's list:
H-1, H-2, M-1 to M-3, the QA fixes D-2 to D-6, the new definer helpers and a regression of round 1's "Checks that held".

### Method

1. **Static review** of the round 2 changes in `02b_rls_helpers_more`, `03_rls_work`, `03_rls_management`,
   `03_rls_people`, `03_rls_collab` and `03_rls_platform`. I read them against docs/02 F8, F9, docs/04 §3, §6 and §7,
   LOG.md lines 96, 103 and 109, the P1-T04b row of BUILD_PLAN.md, and the round 2 sections of the build and QA reports.
   I compared every non-hidden branch of `private.can_read_record_content` with its table's select policy, for all
   53 mapped types.
2. **Live probes**, in two lock periods, both through the lock helper (`dblock.sh run <token>`). I never stopped or
   started the stack.
   - **Period 1, 22:19:05Z to 22:22:39Z.**
     - `supabase db reset` from this worktree (exit 0).
     - Catalogue, as postgres, read-only: `catalog_r2.sql` (new, K1 to K15), plus round 1's `grants_t04.sql` and
       P1-T03's `grants.sql`, both re-run.
     - Round 1's psql probes re-run unchanged (harness, fixtures, `probes.sql`), then rolled back:
       `after rollback 1: linked=0 people=14`.
     - Round 2's psql probes (harness, round 1 fixtures, `fixtures_r2.sql`, `probes_r2.sql`), in one transaction that
       was rolled back. That is 219 labelled statements. Many are matrices run as all 15 users, plus a parity sweep.
     - The links and fixtures were committed for REST. I re-ran round 1's `rest_t04.sh` (80 calls), then ran
       `rest_r2.sh` (148 calls), then dumped the state (`rest_post_r2.out`).
     - A second `supabase db reset` (exit 0). Final state: `final: linked=0 people=14 audit=544 leave=0 imports=0`.
   - **Period 2, 22:43:04Z to 22:45:04Z.** Reset, the committed fixtures, `rest_r2b.sh` (28 calls), a state dump,
     and a reset. Final state: `final: linked=0 people=14 audit=544 leave=0 imports=0 perf_reviews=0`. Pass 1's people PATCH probes asked for `return=representation` without a column list, which needs
     SELECT on every people column. They therefore failed with a privilege error before the guard ran (see I-4), so I
     re-ran them with `select=id,manager_id` or `return=minimal`. I also confirmed three findings over REST.
   - **Probe identity.** The harness raises `PROBE NOT AS AUTHENTICATED` if `current_user` is not `authenticated`
     after `set local role`. No probe raised it. S0 shows `authenticated/<person id>/<role>` for all 15 users, and
     outside the probes `current_user=postgres`.
   - **Data and secrets.** All fixtures are fictional. The JWT secret and anon key stayed in shell variables
     (`secret loaded: length 55; anon key length 153`) and were never printed. No `.env*` file was read.
   - **Destructive statements.** The only DELETEs ran as postgres on my own fixture delegations, inside the
     rolled-back transaction. The REST DELETE probes target a non-existent id.
3. **Scripts and outputs** are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\sec-p1t04r2\`:
   - scripts: `harness.sql` (round 1's, plus the `current_user` assertion and `pg_temp.cu`), `fixtures_r2.sql`,
     `probes_r2.sql`, `catalog_r2.sql`, `rest_r2.sh`, `rest_r2b.sh`, `run_r2.sh`, `run_r2b.sh`;
   - outputs: `run.log`, `run_b.log`, `catalog_r2.out`, `grants_t04.out`, `grants_p1t03.out`, `probes_r1rerun.out`,
     `probes_r2.out`, `rest_r1rerun.out`, `rest_r2.out`, `rest_r2b.out`, `rest_post_r2.out`, `rest_post_r2b.out`.

Users are as in round 1, plus `tl2` (the fixture performance_ads Team Lead, `…0015`).

The round 2 fixtures add:
- 8 attachments, on a person (emp and hr), a leave request, a candidate, a creator, an alert, a draft performance
  review and a task;
- 6 alerts, on a daily update, an HR request, a joiner setup, a work sheet, a person and a candidate;
- 4 reviews, on an HR request, a joiner setup, a work sheet and a person;
- tasks SEC-1 to SEC-4:
  - SEC-1: the TL's own task, reviewer DMH, submitted;
  - SEC-2: the DMH's own task, submitted;
  - SEC-3: the employee's, overdue and in progress;
  - SEC-4: the employee's, submitted;
- reviewable items whose subject is the TL: a content item (designer AM), a studio item, a milestone, an influencer
  campaign and an ad creative;
- 11 SAL-01 KPI targets in every scope;
- a draft performance review of the TL.

### Status of the round 1 findings

| Round 1 | Status | Evidence |
|---|---|---|
| H-1 High, HR line reach through manager_id | **Fixed** | See "H-1" below: 33 psql routes and 12 REST routes are refused. HR's reach is unchanged. |
| H-2 High, can_see_record is row-level | **Fixed** | See "H-2" below: the parity sweep shows 0 mismatches, and the leak matrices are clean. |
| M-1 Medium, peer delegation | **Fixed**, Low residual R2-L5 | D04a, b, e and f give 0, and D04h is refused. REST 56 to 58. |
| M-2 Medium, self-approval | **Partly fixed**: R2-M1, R2-L1, R2-L2 | Approve, close, first_pass and approved_at are refused for the assignee. Self-review is refused on all six types. The requester cannot accept or decline. |
| M-3 Medium, the subject edits their review | **Fixed**, new Medium R2-M2 | H01, H04 to H08 and H09 to H16 are refused. |
| L-1 oracles | Open, routed to P1-T04b | The new arguments add two more instances (R2-L6). |
| L-2 owner columns | Open, routed to P1-T04b | The rerun is unchanged. |
| L-3 OH writes handoffs in anyone's name | **Fixed** | Rerun: `oh inserts handoff with forged requester` and `oh re-points handoff (depts, requester)` give 42501. G14 gives 42501. |
| L-4 to L-7 | Open, routed to P1-T04b | The rerun is unchanged. |
| L-8 sequence UPDATE | **Fixed** | `grants_t04.out`: `ad_metrics_daily_id_seq` now has `t \| f` (usage, no update). |

### H-1: closed

All probes ran as HR unless another user is named. Each line gives the probe and its result, with the probe label
from `probes_r2.out` or the REST call number.

**Routes HR might use to gain line reach.** All are refused with 42501 from `guard_people`:
- emp under talent: A01, and REST b1 and b2;
- emp under HR: A02, and REST b3;
- a post holder moved: dmh, tl and hos (A03 to A06, REST b4 and b5);
- a post holder set to null: tl (A05, REST b6);
- someone placed under a non-post holder: exec and am (A07, A08, REST b7);
- a bulk move of every base-role person under talent: A10, REST b12;
- an upsert using `excluded`: A12;
- MERGE: A13;
- a writable CTE: A14;
- new joiners under talent or under HR: A15, A16, REST 12;
- a team_lead joiner, or emp made team_lead: A18, A20, REST b11;
- HR's own manager: A21, 0 rows;
- a delegation in emp's name to HR: A22, refused by RLS.

**Chains and re-sets.**
- **Through two people.** HR may move talent under the TL, which is a post outside HR's line (A30a, REST b8:
  allowed). After that, emp under talent is refused (A30b, REST b9), because talent is not a managing post.
- **Null, then re-set.** Null is allowed (A31a, REST 8). Talent and HR are then refused (A31c, A31d). Restoring
  the TL is allowed (A31e, REST 10).
- **A managing post in HR's own line.** With tl2 made to report to HR, or to talent under HR (set as postgres), emp
  under tl2 and a joiner under tl2 are refused (A32a to A32c). `in_line_of` includes HR's own line.

**Other callers.**
- The DMH, OH, TL, HoS, Talent and Portal Admin update 0 people rows (A23 to A28, REST 15 to 18).
- The DMH's insert is refused (A29).

**Reach after the attempts** equals the baseline, for both HR and Talent:
- HR: `in_line_of(emp)=false in_line_of(dmh)=false du=DU-SECRET-12 items=0 tasks=4 meetings=0 meeting_outcomes=0
  pr=3 ar=0 leave=5 alerts=5`;
- HR decides neither the TL's nor the employee's access request (0, REST 23);
- over REST, daily update content stays `[{"completed":null}]` and HR's task count stays `0-0/4`;
- the chain dumped as postgres is unchanged.

The legitimate case still works: emp under tl2, a managing post outside HR's line (A09: 1).

### H-2: closed

**The content check cannot be called directly.**
- `private.can_read_record_content` as authenticated gives `42501 permission denied for function
  can_read_record_content` (B01, B02).
- Over REST, with `Content-Profile: private`, it gives `406 PGRST106`. In the public schema it gives `404 PGRST202`
  (REST 39, 40).
- K2: EXECUTE is false for PUBLIC, anon, authenticated and service_role.
- K14: only `public.can_see_record` calls it.
- K1: `can_see_record` is definer, stable, `search_path=public, pg_temp`, owned by postgres.

**Parity sweep (B13).** For every row of the 26 mapped types that had rows, and for every one of the 15 users, I
compared `can_see_record` with RLS row visibility, and for the 10 hidden types also with the accessor. That is 100
rows × 15 users, and the result was `mismatching_user_types = 0`. The other 27 mapped types had no rows, and the
static comparison covers them.

**The leak matrices** (B05 to B08, REST 41 to 54):
- **Daily update content to HR: none.** HR has `can_see_record(daily_update DU10) = false` (also REST 25). HR's
  attachments contain no `du-notes.pdf` (REST 49 `[]`). HR's reviews contain no DU note. HR's alerts contain no
  `DU alert`. Talent's own daily update stays readable to HR, its manager.
- **HR requests to the Founder and BH: none.** `can_see_record(hr_request 10)` is false for both (REST 26, 27). Neither
  sees `medical-certificate.pdf` or the HRREQ review note.
- **Joiner passports to the TL: none.** `can_see_record(joiner_setup 1)` is false for the TL (REST 28), and the TL
  does not see `passport-scan.pdf`. Only HR reads it.
- **Work sheets to the Portal Admin: none.** `can_see_record(work_sheet 10)` is false for the admin (REST 29). Admin
  attachments are `[]` (REST 47) and its alerts are `Stale` only (REST 52).
- **Person attachments: only HR** (B14: `hr: 15`, everyone else 0; REST 30 to 32). That matches the people_private
  readers, as decided.
- **'alert' is refused for all 15 users** (B05 `alert 1`, REST 35). Unknown and odd types are false: `Alert`,
  `alerts`, `TASK`, `'task; select 1'`, `' task'`, `review`, `attachment`, `thread`, `page`, `kpi` and
  `people_private`. So is a null type or id (B09). No `sub`, or an unknown `sub`, gives false (B10, B11).
- **No existence oracle.** For an existing task the employee cannot read, and for a random id, the answer is
  `false/false` (C01, REST 33, 34). A bad uuid gives `22P02`, echoing only the caller's own input (REST 37). Anon
  gets 401 (REST 38).

### Findings (round 2)

#### R2-M1 Medium: the assignee cancels their own task (M-2 fix incomplete)

- **Account:** Employee (emp, `…0010`).
- **Steps:** SEC-3 is the employee's task. It is assigned by the TL, due two days ago, and in progress.
  ```sql
  update public.tasks set status = 'cancelled', cancelled_reason = 'not needed'
  where id = 'd5000000-0000-4000-8000-000000000003';
  ```
  Over REST: `PATCH /rest/v1/tasks?id=eq.d5000000-…-0003` with `{"status":"cancelled","cancelled_reason":"not needed"}`.
- **Result:**
  - psql E03 gives `emp: 1`. REST 70 gives `200 [{"key":"SEC-3","status":"cancelled"}]`. `rest_post_r2.out` shows
    `SEC-3 | cancelled`.
  - In the same run the employee's `approved` (E01, REST 65), `closed` (E02, REST 66), `first_pass` (E04, REST 67)
    and `approved_at` (E05) are refused.
- **Impact:**
  - `task_overdue` counts only tasks whose status is not approved, closed or cancelled. Cancelling an overdue task
    therefore clears the alert and takes the task out of the on-time KPIs (EMP-01, the TL's department scorecard)
    without anyone above deciding.
  - docs/02 F8 makes cancellation a decision that needs a reason, and the spec has `cancelled_reason` filled by the TL.
  - This is the same class as round 1's M-2: the assignee ends their own work in a terminal state.
- **Fix:** add the same rule as for approval in the first conjunct of `can_write_task`:
  `and not (p_status = 'cancelled' and old.status is distinct from 'cancelled')`. That applies when the caller is the
  stored or new assignee. An employee's own draft can still be cancelled by the task's assigner if that is wanted. If
  the coordinator prefers P1-T04b's transition RPC, the direct table write stays open until then.

#### R2-M2 Medium: the performance review record can be completed without its subject or reviewer

- **Account:** HR (`…0011`). The stored reviewer (the TL) can do one of the steps.
- **Steps and results:**
  - **Insert a review already acknowledged.** HR inserts a review of emp that is already acknowledged, attributed to
    the TL:
    ```sql
    insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on, score, status)
    values ('…0010', 'Y', '…0009', current_date, 4.0, 'acknowledged');
    ```
    H25 gives `hr: 1`. REST b22 gives `201`, and the row shows `b1 | 2026-H2b | acknowledged | 1.0 | FORGED |
    created_by 11`. The employee sees it as acknowledged (REST b24) and cannot contest it: `emp PATCH … back to
    submitted` gives 403 (REST b25).
  - **Draft straight to acknowledged.** HR moves a draft straight to `acknowledged` (H26 `hr: 1`, REST b23
    `[{"status":"acknowledged"}]`). The stored reviewer can do the same (H27 `tl: 1`).
  - **HR takes the reviewer's place.** HR names itself reviewer of emp's draft and submits it (H28a `kept 1`). It then
    edits the score after submission (H28b `hr: 1`), and from then on the "only the stored reviewer" rule protects
    HR. The insert policy lets any reviewer_id other than the person be named.
  - **Rewrite after submission.** HR changes `kpi_snapshot`, `due_on` and `completed_at` on a submitted review:
    - H17 and H18 give `hr: 1`;
    - REST 93 gives `200 [{"status":"submitted","kpi_snapshot":{"EMP-01": 5}}]`;
    - REST b26 gives `due_on 2026-01-01`.
    The employee then acknowledged the rewritten review (REST 97). `rest_post_r2.out` shows `1a | acknowledged | 2.0 |
    {"EMP-01": 5}`.
  - The score, comments and status stay protected (H15, H16 and REST 92: 42501).
- **Impact:**
  - docs/04 §6 makes acknowledgement the employee's act after submission.
  - HR, or the reviewer, can record it without the employee.
  - HR can fabricate a complete, acknowledged review in a manager's name.
  - HR can change the KPI evidence a submitted score rests on.
  - The audit log and `created_by`/`updated_by` show HR as the writer, so this is traceable, hence Medium.
- **Fix:**
  - **Insert.** `performance_reviews_insert` requires `status = 'draft'`, with `completed_at` null.
  - **Acknowledgement.** In `guard_performance_reviews`, refuse `new.status = 'acknowledged'` unless
    `old.status = 'acknowledged'` or the caller is the subject moving from `submitted`.
  - **Frozen after submission.** Add `kpi_snapshot`, `due_on` and `completed_at` to the second branch's list.
  - **Reviewer.** `reviewer_id` may name only a reviewer role in the person's line (DMH, OH, HoS, TL), and never the
    caller when the caller is HR.

#### R2-L1 Low: approval by a proxy reviewer the assignee chose

- **Account:** Employee, then the Sales executive (`…0006`).
- **Steps:** emp files a task for itself in social_media, with `reviewer_id` set to the Sales executive and status
  `submitted`. The exec then sets `approved`, `first_pass` and `approved_at`, and records an approved review.
- **Result:**
  - psql: E17a `kept 1`, E17b `exec: 1`, E17c `exec: 1`.
  - REST: b16 `201`, b17 `200 [{"key":"S-B1","status":"approved","first_pass":true}]`, b18 `201`.
  - On an existing task the assignee cannot change the reviewer (E08: 42501). The gap is only on the own-task insert.
- **Fix:**
  - In `can_write_task`'s own-task branch (`p_id is null and p_assignee_id = me.id`), require `p_reviewer_id` to be
    null or a person who manages the assignee or leads the department.
  - Or route it with P1-T04b's "task assignee and reviewer" column rules.

#### R2-L2 Low: handoff states that skip the receiving side

- **Done straight from requested.** The requester marks a `requested` handoff `done`:
  - psql: G05 `tl: 1`;
  - REST: b21 `200 [{"status":"done","accepted_by":null}]`.
  - `handoff_not_accepted` clears on accepted, declined or done, and docs/02 F9 has the receiving TL accept before
    done is recorded.
- **Re-point and accept in one write.** The OH changes `to_department_id` to a studio department and accepts in the
  same statement (G11 `oh: 1`). The accept check reads the new `to_department_id`. On the original receiving
  department the OH is refused (G10: 42501).
- **The requester's delegate accepts.** On a handoff the TL filed inside its own department, the TL's delegate tl2
  accepts (G16a `tl2: 1`), while the requester itself is refused.
- **Fix:**
  - `done` only from `accepted`, and only by the receiving side or `accepted_by`.
  - The accept and decline check uses `old.to_department_id`, and the receiving side cannot be changed in the same
    write.
  - As in M-1, never accept a handoff for someone who has a running delegation to me.

#### R2-L3 Low: the uploader writes an import's system columns

- **Account:** Finance (`…0013`).
- **Steps:** on its own import, Finance writes the system columns:
  ```sql
  update public.imports set status = 'applied', applied_at = now(), rows_ok = 999, rows_error = 0, errors = null
  where id = …;
  ```
  It can also insert an import as `applied`.
- **Result:**
  - psql: I02c `fin: 1`, I02d `fin: 1`;
  - REST: 118 `200 [{"sheet":"payments","status":"applied","rows_ok":999}]`, b27 `201 [{"sheet":"invoices",
    "status":"applied"}]`.
  - The spec marks these columns `@sys`.
  - The sheet rule holds:
    - Finance cannot change `invoices` to `people` (I02a, REST 117: 42501);
    - Finance cannot change HR's import (I02h);
    - `created_by` cannot be moved (I02e keeps `…0013`, REST 116).
- **Fix:**
  - For authenticated, freeze status (except to `cancelled`), `rows_*`, `errors` and `applied_at`, by column grants or
    a guard.
  - P1-T18's apply job must not trust `status` or the counts.

#### R2-L4 Low: alert rule `params` takes any keys

- **Account:** Portal Admin (`…0014`).
- **Steps:** `update public.alert_rules set params = '{"runs": 3, "to": "founder", "severity": "critical"}' where code
  = 'work_sheet_sync_failed'`.
- **Result:**
  - psql: K13 `admin: 1`;
  - REST: b28 `200 [{"params":{"runs": 3, "notify": "founder", "severity": "critical"}}]`.
  - The column guard itself holds:
    - severity, escalation, manual_resolve, name, schedule and code are refused (K03 to K08, K14, REST 127, 128);
    - business rules and inserts are refused (K09 `0`, K11, K12, REST 129, 131);
    - `enabled = false` on every rule touches only the 3 integration rules (K10 `admin: 3`).
- **Fix:**
  - In `guard_alert_rules`, below the top, require `new.params` to have the same key set as `old.params`, with numeric
    values.
  - The P1-T13 engine must read only its known threshold keys.

#### R2-L5 Low: a requester can remove approvers by delegating to them (M-1 residual)

- **Account:** Employee; Talent.
- **Steps:**
  - emp delegates to its TL (D05a), and then also to the DMH (D05c).
  - Talent delegates to HR (D06c `talent: 1`).
- **Result:**
  - emp's leave was decided by `bh 1 | dmh 1 | tl 1 | hr 1`. After the delegations it is decided by `bh 1 | hr 1`
    only, with TL and DMH at 42501.
  - HR can no longer resolve Talent's HR request or approve Talent's leave (D06d, D06e: 42501). HR is the only
    resolver of HR requests (D03), so Talent's HR request becomes undecidable.
  - Nobody gains a decision: every remaining decider is legitimate. The requester can only narrow the set, hence Low.
- **Fix:**
  - Refuse delegations to someone above the delegator in its line or to HR (`delegations_insert`).
  - Or ignore delegations created after the request.

#### R2-L6 Low: oracles in the changed helpers (L-1 class)

- **can_review.** As the DMH, `can_review('task', <existing task it cannot read>)` returns `false`, and
  `can_review('task', <random id>)` returns `true` (C02 `dmh: false/true`). A record with no subject is treated as
  reviewable by role.
- **can_write_task.** As the TL, on a task it cannot read, `can_write_task(<id>, social_media, …, p_assignee_id = me,
  p_status = 'approved' | 'in_progress')` returns `false/true` (C04). The stored status was `under_review` (C05). This
  reveals that the stored status is not approved, and whether `first_pass` and `approved_at` are null.
- The ids are random uuids, hence Low.
- **Fix:** the L-1 fix already planned in P1-T04b: answer false unless the caller can see the stored record. In
  `can_review`, also answer false when the record does not exist.

#### Known residuals, confirmed (routed to P1-T04b by LOG 96 and 103)

- **Reassign, then approve.** The TL moves its own SEC-1 to emp (E16a `kept 1`, REST b19), then approves it (E16b
  `tl: 1`, REST b20 `[{"key":"SEC-1","status":"approved"}]`). Doing both in one statement is refused (E15).
- **Reassign, then review.** The TL moves its content item's owner to emp, then reviews it (F14b `tl: 1`).
- **Timestamps the assignee writes.** `submitted_at` backdated with `submitted` (E06), and `reviewed_at` and
  `closed_at` (E07), all `emp: 1`.

#### Informational

- **I-1. Alerts on hidden records.** The Founder and the BH see every alert through the owner path. That includes
  alerts on HR requests, joiner setups and people whose content they cannot read (B08: `HR alert`, `Joiner alert`,
  `Person alert`). An alert's owner sees it whatever the record (fin, in the fixture). P1-T13's rules must never copy
  hidden content into `title` or `detail`.
- **I-2. HR's own reports.** After HR moves Talent away (allowed, REST b8), HR cannot move Talent back under itself
  (REST b10: 42501). Only the Founder or the BH can make someone report to HR. That follows from the rule, but it is a
  workflow the coordinator may want to know about.
- **I-3. A TL reviews its manager's task.** A TL reviews the DMH's own task (F02 `tl: 1`). That is not self-review,
  but the reviewer is below the subject.
- **I-4. A REST probe artifact.** PostgREST `PATCH … Prefer: return=representation` without `select=` needs SELECT on
  every column. Pass 1's people PATCH calls 4 to 7, 9, 11 and 14 therefore got `permission denied for table people`
  before any trigger ran. Pass 2 repeated them with a column list or `return=minimal` and reached the guard (b1 to
  b12).
- **I-5. Guard error messages.** They carry only role names from the caller's own write (`people.role team_lead: …`)
  and fixed text (HL). They carry no stored or hidden values.

### QA fixes, checked

- **D-2, imports** (HI, REST 99 to 115):
  - Inserts are allowed for: Finance on `invoices` and `payments`; HR on `people` and `people_private`; the Portal
    Admin on every sheet.
  - Everyone else gets 42501, including Finance on `Invoices` and `invoices ` and Finance and HR on each other's
    sheets.
  - Imports are visible to the uploader, the Founder, the BH and the Portal Admin (I03, REST 120, 121). The Portal
    Admin cannot update another person's import (I02f: 0).
- **D-3, handoffs** (G17, REST 81 to 88):
  - The BH, DMH, OH, AM, TL, employee and tl2 may file one.
  - The Founder, HoS, Sales executive, Sales Ops, HR, Talent, Finance and Portal Admin get 42501.
- **D-4, the Founder** (D01, D02, D07, REST 59 to 62):
  - Decides the BH's leave and access (direct manager).
  - With tl2 reporting to the Founder and emp to tl2, decides emp's leave and access (Q-19 cover) and tl2's leave.
  - Is refused on the DMH's, TL's and employee's leave elsewhere (42501), and gets 0 on access requests.
- **D-5, the Head of Sales** (J01, REST 122): reads targets 1 (the sales department), 9 (its report, the exec) and
  11 (its own). It does not read sales_ops, account_management, social media, finance, unit, role or company targets,
  and writes none (J02 `0`, J03 42501, REST 125 `[]`).
- **D-6, alert rules:** see R2-L4. Only `enabled` and `params` of the 3 integration rules. HR, the DMH, the TL and
  Finance change 0 rows (K15, REST 132).

### New definer helpers

- **K1.** `can_decide_request_of`, `can_write_task`, `can_write_handoff`, `can_review`, `can_edit_alert_rule`,
  `can_see_kpi_scope`, `can_write_performance_review`, `can_see_performance_review_row`, `can_decide_access_request`
  and `private.can_read_record_content` are all definer and stable, with `search_path=public, pg_temp`, owned by
  postgres.
- **K1 and K2.** The three guards (`guard_people`, `guard_performance_reviews`, `guard_alert_rules`) are invoker and
  executable by nobody. Calling one directly gives 42501 (B04).
- **K3.** One signature each: the old 8-argument `can_write_task` is gone, and round 1's call to it now gives 42883.
- **K4.** No definer function in the app schemas lacks a `search_path` ending in `pg_temp`.
- **K7.** No definer function that authenticated can execute writes a table. So the guards' "current_user is not
  authenticated" bypass is not reachable through a public RPC.
- **K6.** authenticated and anon are members of no role, so `set role` cannot escape the guards.
- **Anon.** It gets 401 on the new RPCs (REST 38, 147), and has 0 table, column or public function privileges (K11).
- **C07.** `can_decide_request_of(random)` returns `true` for the employee. It answers only "not me and no running
  delegation to me", and the delegations to me are mine to read anyway.

### Regression: round 1's "Checks that held" still hold

- **Round 1 psql probes re-run.** The only differences from round 1 are the fixes (H-1, H-2, M-1 to M-3, L-3, D-2,
  D-6) and the 42883 from the old `can_write_task` signature. One more line changed: `hr import forged created_by` is
  now 1. HR may import people (D-2), and `_stamp_actor` replaces the forged `created_by` with the caller: REST 116
  returns `…0013` for Finance's forged `…0011`. Every other probe answers as in round 1 (`diff`
  of `probes.out` with `probes_r1rerun.out`).
- **Round 1 REST re-run.** The differences are the fixes only: X4 (H-2), X5 (H-1) and the employee's approval
  (M-2).
- **Hidden columns.**
  - K12: authenticated holds no SELECT on any hidden column, and no table-level SELECT on the 16 tables.
  - REST 133 to 139: daily update content, HR summary, sheet URL, joiner draft, candidate email, guest email and
    `auth_user_id` all give 403.
- **audit_log.**
  - The employee and HR read `[]` (REST 140, 141). The admin reads 143 rows (REST 142). The rerun's A1 section, which
    lists the admin's tables, is unchanged from round 1.
  - The Founder's `documents_due_on` is `[masked]` (REST 143).
  - DELETE gives 403 (REST 144).
- **Requests.** Own leave and own HR requests are refused (REST 63, 64). The upsert decision gives 403 (REST 58).
- **Grants.**
  - K10: 113 tables, each with exactly one SELECT, one INSERT and one UPDATE policy. No DELETE or ALL policy. Every
    UPDATE policy has WITH CHECK. RLS is on, and not FORCE, everywhere.
  - K11: no DELETE, TRUNCATE, REFERENCES or TRIGGER for authenticated or anon.
  - Anon GET gives 401 (REST 146). pg_graphql is off (REST 148). DELETE on tasks gives 403 (REST 145).
- **'alert' refusal:** see H-2.

### Verdict

Round 1's two High findings are fixed, and I found no new High or Critical. The round 1 Mediums are fixed or narrowed.
Round 2 has two Medium findings, R2-M1 (the assignee cancels its own task) and R2-M2 (the performance review lifecycle
can be completed without the subject or the reviewer), and six Low findings (R2-L1 to R2-L6). P1-T04b already holds
the known residuals.

PASS

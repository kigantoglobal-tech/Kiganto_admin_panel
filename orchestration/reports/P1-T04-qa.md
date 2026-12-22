# P1-T04 QA report, round 1

**Scope:**
- Branch `p1-t04` at commit `a0347f5` (`git rev-parse HEAD` = `a0347f5a94c69299235b1d462e23ad0f02bd55db`).
- Base: p1-foundation `3b4723f`.
- Criteria: the P1-T04 row in BUILD_PLAN.md, including the text appended at its end.
- Rules:
  - docs/04 §3 (the matrix), §6 and §7;
  - docs/02 F10, docs/03 §1 and docs/09 §8;
  - the spec's RLS notes and filled-by columns (docs/05);
  - LOG lines 78 (DECISION), 82 (RECONCILED) and 89 (BUILT).

**Method:**
- I wrote my expected matrix from the docs before reading the migrations or the build report (`expectations.md`).
- I read the build report last.
- Every probe runs as each of the 14 seeded users with `set local role authenticated` and `request.jwt.claims = {"sub": <id>, "role": "authenticated"}`, as the module tests do.
- Each probe runs in a sub-transaction that always rolls back. The fixtures are fictional rows inserted as postgres, and every run ends with `rollback`.

**Constraints kept:**
- Nothing was committed and no `.env` file was read.
- No code, test, migration, doc or spec was edited. This file is my only write in the worktree.
- Every database command went through `dblock.sh run`, and every lock period started with `supabase db reset` from this worktree.

**Scratch files**, all in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qa-p1t04\`:
- inputs: `expectations.md`, `gen.py`, `gen_t03.py`, `preamble.sql`, `fixtures.sql`, `probes.sql`, `probes_t03.sql`, `checks.sql`, `extra.sql`;
- tools: `compare.py`, `make_mut.py`, `run_mut.sh`, `batch.sh`;
- outputs: `matrix.out`, `t03.out`, `extra.out`, `compare.out`, `compare_t03.out`, `mutations.out`, `mutations_detail.out`, `testdb.log`, `reset*.log`, and the web logs in `webgate\`.

## Verdict

FAIL. Two Medium defects and five Low defects. The suite caught all 12 of my mutations, but D-1 is a rule the suite does not test at all: no test has a record attached to a daily update.

| ID | Severity | Summary |
|---|---|---|
| D-1 | Medium | HR reads records attached to an employee's daily update (attachments; see D-1 for alerts and reviews), because `can_see_record('daily_update')` follows the row policy that HR passes for the status only |
| D-2 | Medium | Finance cannot create an import. docs/04 §3 grants "import billing", and `payments.csv` has Finance as its only filler. The imports policies follow the spec's list instead of §3 |
| D-3 | Low | Handoffs can be created by roles without write on Tasks and projects (Founder R; HR, Talent and Finance —) |
| D-4 | Low | The Founder decides anyone's leave; §3 gives the Founder R, and the Q-19 cover is the TL's manager, then the BH |
| D-5 | Low | The Head of Sales cannot read the Sales department's KPI targets (§3 KPIs: Sales head S) |
| D-6 | Low | The Portal Admin cannot change the integration alert rules (§3: Admin RW on non-business thresholds) |
| D-7 | Low (process) | `02b_rls_helpers_more.sql` is outside the task's listed write paths and was not flagged under G-01 |

## Gates (real output)

**`supabase db reset`** (this worktree, lock period 1, 18:29:53Z):

```
Finished supabase db reset on branch p1-t04.
reset exit 0
```

**`supabase test db`** (18:31:17Z):

```
/Users/ADMIN/Downloads/admin_panel-p1-t04/supabase/tests/triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=27, Tests=3702, 71 wallclock secs ( 0.97 usr  0.20 sys +  0.64 cusr  0.84 csys =  2.65 CPU)
Result: PASS
```

This matches the builder's Files=27, Tests=3702.

**Types:** `supabase gen types typescript --local` is byte-identical to the committed `web/src/types/database.ts` (`cmp`: "gen types identical to committed").

**Spec check:**
- Run in a scratch copy of `a0347f5` (`git archive a0347f5 | tar -x`, then `git init` and a base commit).
- `python spec/spec.py` printed: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests` (exit 0).
- `git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema` exited 0, and `git status --porcelain` listed 0 files.

**Web**, run in a scratch copy made with `git archive a0347f5 web spec/schema.json | tar -x`:

| Step | Result |
|---|---|
| `pnpm install --offline` | exit 0 ("Done in 1m 17.9s") |
| `pnpm typecheck` | exit 0 |
| `pnpm test`, first run | 1 failed, 410 passed. `src/lib/supabase/callback.test.ts` reads `../supabase/migrations`, which the prescribed archive leaves out (`ENOENT ... webgate\supabase\migrations`). This is a test-layout artefact of the scratch copy, not a P1-T04 defect |
| `pnpm test`, after adding `supabase/migrations` from `a0347f5` | `Test Files 20 passed (20)`, `Tests 411 passed (411)`, exit 0 |
| `pnpm lint` | exit 0 |

**Write paths** (`git diff --name-only 3b4723f a0347f5`):
- Changed: the 10 migrations, `tests/rls/01_grants`, `03_policy_shape_t04`, `15_work` to `23_platform`, `tests/triggers/audit`, `tests/triggers/qa_p1t05_probes`, `web/src/types/database.ts` and the build report.
- `01_grants` and `audit.test` were pre-approved (LOG 78). The `qa_p1t05_probes` edit was accepted in LOG 89.
- `20261222172907_02b_rls_helpers_more.sql` does not match the listed pattern `*_03_rls_{work,...,platform}.sql`. See D-7.

## 1. 14-user matrix against my expectations

- **Coverage:**
  - 207 probes in `probes.sql`, each run as all 14 users (2,898 cells).
  - 61 hidden-column probes in `probes_t03.sql` (854 cells).
  - 15 follow-up probes in `extra.sql`.
  - Every module is covered: work, agency, studio, tech, insight, management, people and hiring, collab, platform and `can_see_record`.
- **Result** (`compare.py`): `probes=207 matched_output=207 differences=7 open_cells_probes=9`.
- **RETURNING:** all 40 insert probes were also run with `returning id`. No pair differs between the plain and the RETURNING form for any user.
- **Cross-check:** my read counts for the seeded tables equal the builder's matrices wherever they overlap, for example tasks `40 40 16 1 14 4 3 18 20 15 4 2 2 1`.

Each difference, and what explains it:

| Probe | Cells | Docs reference | Outcome |
|---|---|---|---|
| w02 task on B1 (social) for emp | DMH 42501, expected 1 | §3 Tasks: DMH S W | Explained by LOG 78 (1): DMH brand writes only on delivery brands, and B1 is not one for the DMH (`can_see_brand` = f). Note: the same DMH may insert and update B1 content items (a06, a07) and update B1 tasks (w03) |
| w05 self-task in own department | DMH 42501, Admin 42501; OH 1 | LOG 78 (2) | Explained: DMH and Admin have no home department (P1-T14) |
| w19 guest email on M1 | TL `<null>` | §6 | Explained: the TL is neither organiser nor participant |
| w24 handoff from own department | F, R, L, N (and H, X, S) 1 | §3 Tasks and projects | **D-3** |
| m07 KPI target, department sales | HoS 0 | §3 KPIs: Sales head S | **D-5** |
| x09 imports insert | Finance 42501; AM, TL, Ops 1 | §3 Integrations, imports | **D-2** |
| x13 attachment on a daily update | HR 1 | §3 Daily updates; docs/02 F10 | **D-1** |
| x17 alert_rules update, integration rule | Admin 0 | §3 Settings, alert thresholds | **D-6** |
| h07 candidates update | HR 1 | §3 Hiring: HR R | Explained: the spec's filled-by gives HR `offer_*`, `joining_on` and `joined`, and the column limits are P1-T04b |
| p07, p09, p10 leave approve | Founder 1 | §3 Leave: Founder R | **D-4** |

`t03` (P1-T03 hidden columns) differs only on `opportunities.contact_phone`: the seed value is null, so my `?` placeholder could not match. This is not a defect.

## 2. Hidden columns (34)

Catalogue check (`checks.sql` S2, from `has_column_privilege`, as postgres):
- **Hidden column total: 34.** The tables, all with `table_select=false`:
  - `brand_contacts` (email, phone), `candidates` (email);
  - `contract_services` (2), `contracts` (3), `creators` (2);
  - `daily_updates` (7), `hr_requests` (summary), `joiner_setups` (draft), `leave_requests` (reason);
  - `meeting_participants` (external_email), `opportunities` (2), `people` (auth_user_id);
  - `people_costs` (monthly_cost), `people_private` (5), `proposals` (2), `work_sheets` (2).
- **Tables with table-level SELECT and a `[restricted personal data]` column: none.**
- `people.auth_user_id` for authenticated: UPDATE false, INSERT false, SELECT false.

As the 14 users:
- **Base table:** for each of the 34 columns, `select <col> from public.<table>` returns 42501 for all 14 users. `select *` returns 42501 for all 14 on each of the 16 tables.
- **View and accessor:**
  - 27 columns were probed one by one through `*_public` and `private.*_hidden`, and the readers match §6 and the LOG.
  - `extra.sql` e10 to e17 cover the 6 remaining `daily_updates` columns, `work_sheets.google_file_id` and `url`, and spot checks.

The readers per column:
- `people_private`: HR only. The Founder gets the row with null values ("flag only").
- `people_costs`: Founder, BH, Finance.
- Brand contacts:
  - non-billing contacts: Founder, BH, HoS, AM, TL, Employee;
  - billing contacts also Finance;
  - Sales Ops sees the row with null values.
- Contracts and contract services: Founder, BH, HoS, Finance.
- Opportunity contacts: Founder, BH, HoS, Exec, Ops, AM. Finance sees the row with null values.
- Proposal values:
  - readers: Founder, BH, HoS, Finance, AM, and the TL who prepared the proposal;
  - Ops and Exec see the row with null values.
- Daily update content:
  - readers: Founder, BH, DMH, TL, the author;
  - HR sees the row with null values in the view, and no row through the accessor.
- Meeting guest email: Founder, BH, HoS, the organiser AM, and the participant Employee.
- Creator contacts: Founder, BH, DMH. HoS, AM, TL and Employee see the row with null values.
- Candidate email: Founder, BH, HR, Talent. The hiring TL sees the row with null values.
- Leave reason: Founder, BH, DMH, TL, Employee, HR.
- HR request summary: the person and HR. Founder and BH see the row with null values.
- Joiner draft: HR only.
- Work sheet links:
  - readers: the person, the line, HR, Founder, BH;
  - the Portal Admin sees the row with null values (docs/04 §7 status only).

## 3. Requests

| Check | Result |
|---|---|
| Insert only in the initial status (p05, p05b, p13b, p13c, c11b, p20b) | 42501 for all 14, plain and RETURNING |
| Own request in the initial status (p04, p13, c11) | 1 for all 14 |
| Nobody approves their own request | Employee LR1 42501, TL LR2 42501, HR LR3 42501, HR HQ2 42501, Founder AR3 42501, HR SR1 42501 |
| Upsert of the Employee's LR1 to approved (p10c) | Employee 42501. Founder, BH, DMH, TL and HR get 1, as deciders of someone else's request |
| person_id change (p08, p10b, p15b, c15) | 42501 for all 14 |

Column privilege on `person_id`: UPDATE is false on leave, HR and access requests. It is true on `setup_requests`, where HR is the only writer and the status must stay pending (p20: everyone 0 or 42501), so this is Info only.

## 4. `can_see_record`

- r01 and r01b: `can_see_record('alert', …)` returns false for all 14 users, both on an alert whose owner's line reads it and on AL3.
- r02: `kpi`, `page` and `thread` return false for all 14.
- S3: for each of the 28 mapped record types, I compared `can_see_record(type, id)` with `exists(select 1 from <table> where id = …)` as each user, over 89 seed and fixture records. Result: **0 mismatches for every one of the 14 users**.
- Every mapped table grants SELECT on `id` to authenticated.

`can_see_record` faithfully mirrors each row policy. For the daily update this is the problem: HR passes the row policy for the status only (D-1).

## 5. audit_log

Run in the matrix transaction. Fixtures: `people.auth_user_id` for the Employee changed twice to distinctive values, `people_private` inserted and then updated with `documents_due_on`, and the joiner draft updated.

```
postgres sees: total=622 admin_tables=136
count(*) per user: F=622 B=0 D=0 O=0 H=0 X=0 S=0 A=0 T=0 E=0 R=0 L=0 N=0 M=136
admin tables seen: M=alert_rules,allowed_email_domains,business_units,departments,imports,integration_connections,role_profiles,sectors,services,settings
insert per user: all 14 42501
update per user: all 14 42501
raw feedface in images (postgres): 0
raw due dates in images (postgres): 0
founder view, people emp: update before=[masked] after=[masked, changed] (each change)
founder view, people_private emp: insert after=[masked]/[masked]/complete=false ; update before=[masked]/[masked] after=[masked, changed]/[masked]/complete=false
founder view, joiner draft: update before=[masked] after=[masked, changed]
founder view, hr_requests summary: [masked],[masked]
admin: secret_ref in integration_connections audit: [masked]
founder: total visible = postgres total? true 622
admin: visible = admin_rows? true 136
```

- `attachments` (4 rows) and `saved_views` (2 rows) are in the trail, and the Admin reads neither.
- Values the Founder cannot read on their tables are masked in both images: `auth_user_id`, `documents_due_on`, the joiner draft and the HR request summary.

## 6. Structure

| Check | Result |
|---|---|
| `pg_policies` on the 82 tables | `tables=82 rls_on=82 sel1=82 ins1=82 upd1=82 del=0 other_roles=0 restrictive=0 total_policies=246` |
| DELETE or ALL policies in public | 0 |
| DELETE privilege for authenticated on any public table | 0 |
| anon privileges on public tables and views | 0 |
| anon EXECUTE on public and private functions | 0 |
| Definer functions without `pg_temp` last in `search_path` | 0 |
| `can_see_record` security definer | false (invoker, as designed) |

- **Exit check:** with the Employee's `exit_on` set to yesterday, every read is 0 (tasks, daily_updates, notifications, leave, settings, kpi_definitions, role_profiles, push) and the Employee's own leave insert is 42501.
- **Settings:**
  - `working_hours` and `timezone` updates: Founder and BH only (x02, x03);
  - `joiner_tools`: Founder, BH and Admin (x04).

## 7. Mutation check

**Method:**
- 12 loosened rules of my own, none of them one of the builder's M1 to M12.
- Each mutation is injected right after `begin;` into a copy of every one of the 27 test files, so it rolls back with the test.
- Every copy ran through psql under the lock, against a database reset from this worktree.
- Baseline M00 (no mutation): `ok=3702 not_ok=0 errors=0`.

| # | Rule loosened | Result | Caught by |
|---|---|---|---|
| Q01 | `private.daily_updates_hidden` also returns content to HR | caught (1) | 15_work #48 |
| Q02 | `grant update (person_id) on leave_requests` | caught (2) | shape #25; 21_people #29 |
| Q03 | `hr_requests_update` check lets the requester set any status | caught (2) | 21_people #37, #38 |
| Q04 | `can_see_audit_row` lets the Portal Admin read every row | caught (4) | 23_platform #31 to #34 |
| Q05 | the Portal Admin's audit list gains `saved_views` | caught (5) | shape #29, #30; 23_platform #31 to #33 |
| Q06 | `can_see_creator_contacts` adds the Head of Sales | caught (1) | 16_agency #66 |
| Q07 | `private.joiner_setups_hidden` without the HR-only check | caught (1) | 21_people #51 |
| Q08 | `setup_requests_update` lets HR set any status | caught (1) | 21_people #58 |
| Q09 | `threads_select` using (true) | caught (4) | shape #21; 22_collab #7, #49, #51 |
| Q10 | `can_see_brand_work` no longer excludes Sales Ops and Finance | caught (20) | 15_work #34; 16_agency 18 tests; 17_studio #3 |
| Q11 | `can_see_record('person', …)` returns true | caught (1) | 23_platform #13 |
| Q12 | `notifications_select` using (true) | caught (3) | 22_collab #13, #49, #51 |

The totals are in `mutations.out` (each run: ok + not_ok = 3702, 0 SQL errors), and the failing assertions are in `mutations_detail.out`.

**What the suite misses:**
- None of my 12 mutations survived.
- No test has a record attached to a daily update: the fixtures attach only to a task, a person and an unknown type (23_platform AT1 to AT3).
- So D-1 passes the suite unseen. Round 2 should pin HR = 0 on an attachment, an alert and a review of a daily update.

## Defects

### D-1 (Medium): HR reads records attached to an employee's daily update

**User:** HR (`a0000000-0000-4000-8000-000000000011`).

**SQL:**

```sql
-- AT2: attachments row, record_type 'daily_update', record_id = DU1 (the Employee's daily update)
select 1 from public.attachments where id = '9a000000-0000-4000-8000-000000000d42';
```

**Expected:** 0 rows for HR. HR sees daily updates as "submitted or missing" only.

**Actual:** 1 row, so HR reads the file's name and storage path. The other readers are as expected: F, B, D, T, E.

`extra.sql` confirms the same for the other record kinds that use the dispatcher:

```
e01 alerts on DU1 (owner tl)|F=1 B=1 D=1 O=0 H=0 X=0 S=0 A=0 T=1 E=1 R=1 L=0 N=0 M=0
e02 alert detail on DU1|... R=QA-DU-DETAIL ...
e03 reviews on DU1 (reviewer tl)|F=1 B=1 D=1 O=0 H=0 X=0 S=0 A=0 T=1 E=1 R=1 L=0 N=0 M=0
e04 review note on DU1|... R=QA-DU-REVIEW-NOTE ...
e05 attachment name on DU1|... R=qa2.png qa/a2 ...
e06 can_see_record daily_update DU1|F=true B=true D=true ... T=true E=true R=true ...
e10 daily_updates_public all 7|... R= (all null) ...
```

So HR reads the review note, the alert detail and the attachment's name and path, but not the update's own columns.

**Cause:**
- `attachments_select`, `alerts_select` and `reviews_select` decide through `can_see_record(record_type, record_id)`, which runs `exists(select 1 from public.daily_updates where id = $1)` as the caller.
- HR passes `daily_updates_select`, because HR needs the row for the status (`daily_update_status`). So the dispatcher answers true.
- P1-T09 threads will use the same dispatcher.

**Docs:**
- docs/04 §3 Daily updates, HR: "submitted or missing";
- docs/02 F10: HR never sees daily update content;
- docs/03 §1: restricted records never widen thread visibility;
- LOG 78: HR reads the row and the status view only.

**Suggestion:** map `'daily_update'` in `can_see_record` to the content rule (`can_see_person_work(person_id)`), not the row policy. Then pin HR = false.

### D-2 (Medium): the imports policies follow the spec's filler list, not docs/04 §3; Finance cannot import

**User:** Finance (`a0000000-0000-4000-8000-000000000013`).

**SQL:**

```sql
insert into public.imports (sheet, file_name, created_by) values ('qa', 'qa.csv', (select public.current_person_id()));
```

The `... returning id` form gives the same result.

**Expected:** 1 for Finance.

**Actual:** 42501 for Finance.

**Docs:**
- docs/04 §3 "Integrations, imports, sync runs", Finance: "import billing";
- `templates/import/README.md`: row 24 `invoices.csv` (Account Manager, Finance) and row 25 `payments.csv` (Finance / accounts only). So nobody but the Portal Admin could load payments.

**Related differences from §3** in the same two policies. They are supported by the spec, so the coordinator should decide which source rules:
- AM, TL and Sales Ops get 1 on the same insert, where §3 says "—". The spec's `imports.sheet` filled-by names them.
- The Business Head reads 0 imports (x08), where §3 says R. The spec note says "Uploader, Portal Admin, Founder".

### D-3 (Low): handoffs can be created by roles without write on Tasks and projects

**Users:** Founder, HR, Talent, Finance. The Head of Sales, the Sales exec and Sales Ops also get 1.

**SQL:**

```sql
insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on)
select p.department_id, (select id from public.departments where code = 'studio'), p.id, current_date + 2
from public.people p where p.id = (select public.current_person_id()) and p.department_id is not null;
```

**Expected:** 42501 for the Founder (§3 Tasks and projects: R) and for HR, Talent and Finance (§3: —).

**Actual:** 1 for each. `can_write_handoff` accepts any role when the request comes from a department in `department_ids(true)` or `work_department_ids()`.

**Docs:**
- docs/04 §3 Tasks and projects;
- spec `handoffs`: filled by "Team Lead (department head), Employee".

### D-4 (Low): the Founder decides leave

**User:** Founder (`…0001`).

**SQL:**

```sql
update public.leave_requests set status = 'approved' where id = '9a000000-0000-4000-8000-000000000b01';
```

LR1 is the Employee's request. The same happens on LR2 (TL) and LR3 (HR).

**Expected:** 0. §3 "Leave, HR requests": Founder R.

**Actual:** 1, through `can_manage_person`: the Founder is at the top of every line.

**Docs:**
- docs/04 §3;
- docs/02 "Leave: request, then the manager decides";
- Q-19 default (accepted in LOG 89): the TL's manager, then the BH, cover approvals.

BH and DMH approvals are explained by Q-19. The Founder's are not.

### D-5 (Low): the Head of Sales cannot read the Sales department's KPI targets

**User:** Head of Sales (`…0005`). In the seed her home department is `sales`, and she is that department's `lead_person_id`.

**SQL:**

```sql
-- KT2: kpi_targets, scope_type 'department', scope_id = sales
select 1 from public.kpi_targets where id = '9a000000-0000-4000-8000-000000000912';
```

**Expected:** 1 (§3 KPIs and targets: Sales head S).

**Actual:** 0. `can_see_kpi_scope` reads department scopes from `work_department_ids()`, and that counts a led department only for the team_lead role (P1-T03 H2).

**Docs:**
- docs/04 §3. LOG 78 (6) limits only the role and company scopes to top roles and HR.

### D-6 (Low): the Portal Admin cannot change the integration alert rules

**User:** Portal Admin (`…0014`).

**SQL:**

```sql
update public.alert_rules set enabled = enabled where code = 'integration_stale';
```

**Expected:** 1. The builder's own `private.integration_alert_rules()` lists `ad_account_disconnected`, `integration_stale` and `work_sheet_sync_failed` as the non-business rules.

**Actual:** 0. `alert_rules_update` is `is_top()` only.

**Docs:**
- docs/04 §3 "Settings, alert thresholds": Admin "RW (no business thresholds)".
- The spec note on `alert_rules` says "Founder and Business Head write", so the coordinator may accept the narrower reading.

### D-7 (Low, process): a migration outside the listed write paths

The file is `supabase/migrations/20261222172907_02b_rls_helpers_more.sql`: 77 public helpers, 9 private building blocks and 8 accessors.
- BUILD_PLAN P1-T04 lists only `*_03_rls_{work,agency,studio,tech,insight,management,people,collab,platform}.sql`.
- G-01 says: "If you need another path, stop and say so in your report."
- The build report's "Anything outside the write paths" section does not name this file.
- LOG 89 records "10 migrations", so the coordinator may accept it after the fact.

## Info (not defects)

- DMH writes on B1 are uneven. The DMH can write content items on B1 and edit B1 tasks, but cannot create a B1 task: `can_edit_brand_work` follows the department, while `can_write_task` needs a delivery brand. LOG 78 (1) says "intended". Worth one line in the LOG.
- **docs/04 §7** names a view `work_sheet_status` for the Portal Admin. It does not exist. The Admin reads the `work_sheets` row and gets null links through the column grants, which meets the intent.
- **Setup requests:** Sales Operations is not an approver reader of `setup_requests`. docs/04 §7 lists Sales Ops for lead routing, but the enum has no such kind. This is a spec gap.
- **"Who is away"** for colleagues is not drafted. The builder lists it as an open question; it is more restrictive than the docs.
- **Lock discipline:**
  - Lock period 1 ran 18:29:48 to 18:45:46Z (16 min, over the ~10 min guideline). A side probe of mine waited on a row lock held by my own mutation run.
  - In lock period 2 (from 18:47:29Z), my first Q02 run met a database another agent had reset from its own branch. I stopped it, discarded the result, reset from this worktree and re-ran Q02.
  - Every reported mutation result comes from a database reset from this worktree in the same lock period.
  - Lock periods 3 and 4: 18:55:58 to 19:04:09Z, and 19:54:49 to 20:08:39Z.
  - Period 4 ran over (Q12 took 366 s while others waited). The coordinator asked me to finish, reset and release.
  - My batch script released the lock right after Q12 and the extra probes, so the final reset I then tried was refused (`REFUSED: lock not held`). I did not take the lock again.
  - The database is in the state of the 19:54Z reset from this worktree. Every probe and mutation of mine ran in a transaction that rolled back.

**Worktree moved during the review:**
- The round 2 finisher merged p1-foundation into `p1-t04` at 19:57:48Z (`9cc7cbe`) and edited migrations and tests in this worktree from 20:00:41Z.
- My last reset (19:54:50Z) and all earlier ones predate both.
- The mutation copies were generated from the `a0347f5` test and migration files before the first lock period.
- So every result above is for `a0347f5`.
- `git status` now shows the round 2 edits. They are not mine: my only file is this report.

## Builder's claims, checked

| Claim | Checked |
|---|---|
| 246 policies on 82 tables, one select, insert and update each, no delete | Yes |
| 34 hidden columns | Yes |
| 15 views, 15 accessors | Yes (01_grants passes, and views and accessors were probed) |
| 3702 tests pass | Yes |
| Types regenerated raw | Yes (byte-identical) |
| Spec check, lint, typecheck, 411 web tests | Yes |
| Audit masking of `auth_user_id` and `documents_due_on` | Yes, plus the joiner draft and the HR summary, in both images |
| The Admin reads exactly the 10 tables | Yes |
| Self-approval closed | Yes |
| `person_id` not updatable on leave, HR and access requests | Yes |
| `can_see_record` refuses 'alert' | Yes |

The builder's mutation list (M1 to M12) was not re-run; I ran my own 12.

FAIL

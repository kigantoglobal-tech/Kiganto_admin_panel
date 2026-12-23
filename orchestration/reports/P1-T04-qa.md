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

# Round 2

**Scope:**
- Branch `p1-t04` at commit `663f306` (`git rev-parse HEAD` = `663f306daced0dddd23352f8eecf80a225f03924`, `git status --porcelain` empty when I started).
- Round 2 diff, `git diff 9cc7cbe 663f306` (9cc7cbe merged p1-foundation, P1-T05b). 18 files:
  - the 6 changed migrations: 02b, work, management, people, collab, platform;
  - 9 test files: 02, 03, 10, 12, 20, 21, 22, 23 and the new 24_security_r2;
  - `web/src/types/database.ts` and the two reports.
  - 02b is outside the listed paths but was accepted after the fact (D-7, LOG 103). No other file is outside the task's paths.
- Decisions applied: LOG.md lines 103 and 109.
- **The worktree moved during my review.** At 22:47:38Z commit `6ba1189` (P1-T04 security round 2) landed on `p1-t04`. `git diff --stat 663f306 6ba1189` lists one file, `orchestration/reports/P1-T04-security.md`. Lock periods 6 to 8 reset from `6ba1189`, whose migrations, tests and web code are byte-identical to `663f306`. I did not read that report, so my findings are independent of it.

**Method:**
- I re-ran my round 1 SQL unchanged: the preamble, the fixtures, the 207 probes, the 61 hidden-column probes, checks S1 to S5 and extra e01 to e17. I compared every output line with round 1 (`diff_r1r2.py`).
- New for round 2:
  - fictional fixtures `fixtures_r2.sql` (32 inserts, all ok): tl2, tl3, e3, and tl4, a Team Lead reporting to HR; requests for D-4; one row in each of the 22 mapped tables that round 1 left empty;
  - 107 probe lines (`r2probes.sql`);
  - a content parity check over every row of all 53 mapped tables and every person (`checks_r2.sql`).
- Mutations:
  - Q01 to Q12, regenerated against the round 2 migrations;
  - 31 new ones, N01 to N32 (there is no N16), aimed at the round 2 rules;
  - each mutation is injected after `begin;` of copies of the targeted test files; test 24 is trimmed to its setup plus the sections that hold the rule (`plan` changed to `no_plan`), as the builder did;
  - the survivors were then applied together to all 29 suite files.
- Constraints as in round 1:
  - every database command went through `dblock.sh run`, and every lock period started with `supabase db reset` from this worktree;
  - every probe and mutation rolled back;
  - nothing was committed, no `.env` file was read, and no code, test, migration, doc or spec was edited. This section is my only write.

**Scratch files**, in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\qa-p1t04r2\`:
- inputs: the round 1 files (copied), `fixtures_r2.sql`, `r2probes.sql`, `checks_r2.sql`, `r2extra.sql`, `r2extra2.sql`;
- tools: `make_mut_r2.py`, `make_combined.py`, `make_extra.py`, `diff_r1r2.py`, `run_mut_r2.sh`, `locked.sh`, `gate.sh`, `matrix.sh`, `base.sh`, `mutb.sh`, `b3.sh`, `b4.sh`, `b5.sh`, `web.sh`;
- outputs: `testdb.log`, `gen.ts`, `matrix.out`, `t03.out`, `extra.out`, `r2.out`, `r2extra.out`, `r2extra2.out`, `mutations.out`, `mutations_files.out`, `mutations_detail.out`, `web_*.log` and `reset*.log`. The round 1 outputs are kept as `r1_matrix.out`, `r1_t03.out` and `r1_extra.out`.

## R2 Verdict

**FAIL, on test coverage only.** The code itself checks out:
- Every round 1 defect, D-1 to D-6, is fixed as decided.
- The round 1 matrix changes only where a round 2 rule or a security fix says it should.
- My content parity check agrees for all 53 mapped types and 'person', for all 14 users, on both paths.
- All gates are green.

But 10 of my 43 mutations survive the whole suite, even when all 10 are applied at once (3877 ok, 0 not ok). Each of the 10 changes behaviour that my probes see:
- 6 are round 2 rules that no test exercises;
- 4 are content branches for record types that test 24 has no rows for.

| ID | Severity | Summary |
|---|---|---|
| D-8 | Low | Six round 2 rules have no test: H-1 rule (c), the new manager not below the caller (N01); M-1 for a Team Lead delegate (N17); M-2 close-unless-approved (N20); M-2 `accepted_by` = the accepter (N22); M-3 after submission only the stored reviewer (N23); D-2 Finance only for the billing sheets (N27) |
| D-9 | Low | The H-2 content check for proposal, creator, contract and invoice is untested. 24's parity has rows for 14 of the 53 types, and 03 #23 checks only helper names, so a widened branch passes (N09, N10, N12, N14) |

## R2 Gates (real output)

**`supabase db reset`** (lock period 1, 22:04:03Z):

```
Finished supabase db reset on branch p1-t04.
reset exit 0
```

**`supabase test db`** (22:04:53Z):

```
/Users/ADMIN/Downloads/admin_panel-p1-t04/supabase/tests/triggers/qa_p1t05_probes.test.sql .. ok
All tests successful.
Files=29, Tests=3877, 262 wallclock secs ( 0.70 usr  0.14 sys +  0.56 cusr  0.68 csys =  2.08 CPU)
Result: PASS
test db exit 0
```

This matches the expected Files=29, Tests=3877.

**Types:** `supabase gen types typescript --local` is byte-identical to `git show 663f306:web/src/types/database.ts` (`cmp`: "gen types identical to committed 663f306").

**Spec check:**
- Run in a scratch copy of `663f306` (`git archive 663f306 | tar -x`, then `git init` and a base commit).
- `python spec/spec.py` printed: `ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2476 schema tests` (exit 0).
- `git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema` exited 0, and `git status --porcelain` listed 0 files.

**Web**, run in a scratch copy made with `git archive 663f306 web spec/schema.json supabase | tar -x`:

| Step | Result |
|---|---|
| `pnpm install --offline --frozen-lockfile` | exit 0 ("Done in 1m 36.9s using pnpm v12.30.1") |
| `pnpm typecheck` | exit 0 (`next typegen && tsc --noEmit`) |
| `pnpm test` | `Test Files 20 passed (20)`, `Tests 411 passed (411)`, exit 0. The callback test passes first time, because `supabase/` is now in the archive |
| `pnpm lint` | exit 0 |

## R2-1. Round 1 defects, re-checked with my own SQL

| Defect | Decision | My probes on 663f306 | Result |
|---|---|---|---|
| D-1 | H-2: content = row plus hidden columns | x13: the attachment on DU1, HR 1→0. e01 to e06: alerts, reviews, review note, attachment name and `can_see_record` on DU1, all now 0, `<norow>` or false for HR. r2d1a: the DU1 attachment reaches F, B, DMH, TL and Emp only (docs/04 §6) | Fixed |
| D-2 | Portal Admin any sheet; Finance invoices and payments; HR people and people_private; BH reads | r2d2a: read by F, B, Admin and the uploader. r2d2b–i: invoices and payments by N and M; people and people_private by R and M; people_costs, brands, contracts and `qa` by M only. r2d2j: a row "in Finance's name" is stamped with the caller. r2d2k–m: Finance cannot move its upload to brands, but can move it to payments; HR cannot move people to invoices, but can move it to people_private | Fixed as decided |
| D-3 | Handoffs need Tasks write (§3) | w24 and r2d3a: F, HoS, Exec, Sales Ops, HR, Talent and Finance get 42501; BH, OH, AM, TL and Emp get 1; DMH and Admin get 0 (no home department). r2d3b: seo→studio by BH, DMH and OH only. r2d3c: tl3 and e3 file from their own department | Fixed |
| D-4 | Founder only as direct manager or Q-19 cover | p07, p09, p10 and p10c: F 1→42501. c12 and c13: F 1→0. r2d4: the Founder decides LB (BH), LT3 (tl3) and LE3 (e3, whose TL reports to the Founder), and the access request AE3; not LR1, LR2, LR3, AR1 or AR2; still reads LR1 | Fixed |
| D-5 | A head reads its led department's targets | m07: HoS 0→1. r2d5: the sales target and measurement reach HoS. The sales_ops target (no lead) does not; nor does the finance target reach Finance (no head role). Only F and B insert or update | Fixed |
| D-6 | Admin edits the 3 integration rules only | x17: Admin 0→1. r2d6: task_overdue for F and B only; the Admin reaches exactly 3 rules; on integration_stale `params` is 1 while severity, name, schedule, escalation, manual_resolve and code are 42501; the BH changes severity | Fixed |
| D-7 | Accepted | — | Closed |

## R2-2. The round 1 matrix on the new code

**207 probes:** 13 changed (15 output lines, counting the two `+RET` variants). Every change follows from a round 2 rule:

| Probe | Change (round 1 → round 2) | Cause |
|---|---|---|
| w24 handoffs insert from own dept (+RET) | F, HoS, Exec, Sales Ops, HR, Talent, Finance: 1 → 42501 | D-3 |
| m07 kpi_targets KT2 (sales) | HoS 0 → 1 | D-5 |
| p07 leave LR1 approve | F 1 → 42501 | D-4 |
| p09 leave LR2 (TL) approve | F 1 → 42501 | D-4 (the TL reports to the DMH) |
| p10 leave LR3 (HR) approve | F 1 → 42501 | D-4 (HR reports to the BH) |
| p10c leave upsert onto LR1, approve | F 1 → 42501 | D-4 (the upsert updates LR1) |
| c12 access AR1 approve | F 1 → 0 | D-4 (`can_decide_request_of` in the USING clause) |
| c13 access AR2 (TL) approve | F 1 → 0 | D-4 |
| x08 imports IM1 read | B 0 → 1 | D-2 |
| x09 imports insert own, sheet `qa` (+RET) | Sales Ops, AM, TL, HR: 1 → 42501 (Admin stays 1) | D-2 |
| x13 attachment AT2 on DU1 | HR 1 → 0 | D-1 / H-2 |
| x15 attachment AT4 on the Employee's person record | F, B, DMH, TL, Emp: 1 → 0 (HR stays 1) | H-2, 'person' follows people_private |
| x17 alert_rules update, integration rule | Admin 0 → 1 | D-6 |

**61 hidden-column probes:** 0 changed.

**extra e01 to e17:** e01 to e06 changed for HR only (alerts, reviews and the attachment on DU1, and `can_see_record('daily_update')`, now 0, `<norow>` or false). Cause: D-1 / H-2.

**Checks S1 to S5:**
- "can_see_record security definer?" changed from false to true: H-2, since it is now the definer alias of the content function.
- S3 (can_see_record against the row) now reports the row-but-not-content cases. Each is a hidden-column rule:
  - F and B: the two HR requests and the two joiner setups;
  - HoS: 2 creators; AM, TL and Emp: 1 creator each;
  - TL: the candidate and the joiner setup;
  - HR: DU1;
  - Finance: 8 opportunities;
  - Admin: the work sheet.
- S3 is a round 1 rule that H-2 replaced. The new content check (R2-3) has 0 mismatches.

No difference is left unexplained.

## R2-3. Round 2 probes and content parity (`r2.out`)

**Content parity** (`checks_r2.sql`):
- Coverage: 53 of 53 mapped types have rows, 141 records including the 18 people.
- Pass A: for each of the 14 users, as `authenticated`, `public.can_see_record` equals (row visible under RLS) and (the `private.<table>_hidden` accessor returns the row, where one exists). For 'person' the expected answer is: the caller is HR. Result: 141 checked and 0 mismatches for every user.
- Pass B: `private.can_read_record_content` as postgres with only the claims switched (the P1-T09 path) gives the same answers: 0 mismatches for every user.
- Row but not content, by type:
  - candidate: TL;
  - creator: HoS, AM, TL, Emp;
  - daily_update: HR;
  - hr_request: F, B;
  - joiner_setup: F, B, TL;
  - opportunity: Finance;
  - proposal: Exec, Sales Ops;
  - work_sheet: Admin.

**H-2 by type (r2d1):**
- 'person' (the Founder and the Employee): HR only. A non-existent id is false for everyone.
- hr_request: Emp and HR. joiner: HR. work_sheet: not the Admin. candidate: F, B, HR, Talent. creator: F, B, DMH. proposal: not Exec or Sales Ops. opportunity: not Finance.
- alert, page, kpi, thread, a null type and a null id: false for everyone.
- Direct call to `private.can_read_record_content`: 42501 for all 14 users.

**H-1 (r2h1), as HR:**
- Refused:
  - Employee → Talent, AM, Finance or HR: 42501;
  - TL → HoS (a post holder): 42501;
  - Employee → tl4, a Team Lead below HR (rule c): 42501;
  - inserting a person under Talent or tl4: 42501;
  - tl4 → null: 42501;
  - HR changing its own manager: 0.
- Allowed:
  - Employee → DMH: 1;
  - Talent → HoS: 1;
  - inserting a person under the TL: 1;
  - role → sales_exec together with manager → HoS: 1.
- The BH and the Founder update no people row through RLS (0). §3 gives them R.

**M-1 (r2m1)**, during the delegations TL→tl2, TL→DMH and Emp→HR:
- tl2 decides neither the TL's access request nor the TL's leave, but still decides the Employee's access request.
- The DMH, the TL's delegate, decides neither the TL's leave (42501) nor the TL's access request (0).
- HR, the Employee's delegate, neither resolves the Employee's HR request nor approves the Employee's leave (42501).
- The TL does not decide tl2's access request (tl2 holds a post).
- After the delegations end, the DMH approves LR2 again.

**M-2 (r2m2):**
- KG-1001 approved by BH, DMH, AM and TL; the Employee is refused 42501.
- As assignee, the Employee is refused closed, first_pass and approved_at (42501); submitted and other fields still pass.
- Task 9 is not approved by its assignee (the TL) but is by the DMH.
- The TL cannot review task 9 (its own); the DMH can; the Employee cannot review its own work.
- Nobody reviews a leave request or a daily update.
- A content item is reviewed by BH, DMH, AM and TL, not by its owner.
- H1 is accepted by the BH and by the OH (studio is the OH's department) but not by the DMH, nor by the requesting TL.
- The OH cannot accept naming another person.
- The requester cannot decline.
- Nobody files a handoff already accepted.

**L-3:** the OH cannot file in the Employee's name or re-point the requester, but can re-point the target department.

**M-3 (r2m3):**
- On the submitted PR2, the Employee only acknowledges (a score change, an acknowledge-plus-score and a move to draft all give 42501).
- HR does not read or rewrite its own draft, cannot create a review of itself or with reviewer = person, and can create one for the Employee.
- After submission HR cannot change the score, nor take over as reviewer together with a score change. The TL (reviewer) can; the BH updates nothing.
- Before submission HR and the TL can set a score.

**Grants (r2g1 to r2g4):**
- Executable by authenticated and not by anon: `can_decide_request_of`, `can_edit_alert_rule` and `can_see_record`.
- Not executable by either: `private.can_read_record_content` and the three guards.
- All are definer with `search_path=public, pg_temp`. No definer function lacks `pg_temp` last.
- 339 policies on 113 tables, none for delete or all.

**Info (not defects):**
- HR may set a base-role person's manager to null (r2h1f = 1). The H-1 decision names "a managing post". Null grants HR nothing and removes the line's reach, so I only note it.
- A delegate does not decide the delegator's team's leave (tl2 on LR1 = 0): leave follows `can_manage_person`, not delegations. This is unchanged since round 1.
- `imports_update` keeps `using (created_by = me)`, so the Portal Admin updates only its own uploads (r2d2n). Unchanged since round 1, and imports are applied in P1-T18.

## R2-4. Changed expectations in existing tests

None is weakened: each is stricter or follows from a decision.

| File | Change | Follows from |
|---|---|---|
| 02_policy_shape #14 | Guard list adds `alert_rules.guard_alert_rules` and `performance_reviews.guard_performance_reviews` | D-6, M-3 (LOG 109). Stricter |
| 03 plan, helper count | 36 → 42 tests; 77 → 79 helpers (`can_decide_request_of`, `can_edit_alert_rule`) | M-1, D-6 |
| 03 #3 | Every helper is definer, `can_see_record` included | H-2 (definer alias). Stricter |
| 03 #4 | "can_see_record is INVOKER" is replaced by: `private.can_read_record_content` is definer, stable, has search_path set, and is not executable by anon, public or authenticated | H-2, the opposite design by decision. My r2d1q and r2g1 confirm it |
| 03 #20 | The no-recursion check now matches `from public.<t> x` or `private.<t>_hidden(` in the new function | H-2 rewrite. Same intent; r2d1p and 24 #45 also pin alert → false |
| 03 #21 to #26 (new) | No hidden-column table is checked by row alone; the 10 accessors; every select-policy helper appears in the content function; the two new guard triggers; the guards are invoker and not executable | H-2, M-3, D-6, H-1. Added |
| 10_org (2 cases), 12_catalogue (1) | M-R2-1 `1 42501 0` → `42501 42501 0` | H-1 (LOG 103). Stricter |
| 20_management | PR2 acknowledge and PR2 to draft: HR 1 → 42501 | M-3 (after submission only the reviewer; docs/02 F19). Stricter |
| 21_people #26, #27, #28 | LR1 approve, LR1 cancel, LR3 approve: Founder 1 → 42501 | D-4 |
| 22_collab AR1 | Founder 1 → 0 | D-4 |
| 23_platform #13 | Attachments `2 2 1 0 1 …` → `1 1 1 0 0 …`: the person attachment is HR's only | H-2 'person' |
| 23_platform #22 | Imports read: BH 0 → 2 | D-2 |
| 23_platform #23 | tasks.csv in one's own name: the Portal Admin only | D-2 |
| 23_platform #24 | "In HR's name: only HR" becomes a stored-`created_by` check: 42501 for 13 users, 1 for the Admin, in its own name | D-2 with P1-T05b stamping (LOG decision). Stricter: it checks the stored value |

**24 #47** (39 of the 53 mapped tables empty) is correct:
- The value is counted from the data, not hard-coded.
- The seed fills 3 mapped tables: brands, opportunities and tasks (`grep` of `seed.sql`).
- 24's setup fills 11 more: access_requests, candidates, daily_updates, handoffs, hr_requests, joiner_setups, leave_requests, meetings, performance_reviews, requisitions and work_sheets.
- 53 − 14 = 39. See D-9 for what this leaves uncovered.

## R2-5. Spot-check of 24_security_r2 (16 of 114, numbered in file order)

| # | Assertion | My reasoning from docs/04 (and my probe) | Agree |
|---|---|---|---|
| 4 | HR cannot put the Employee under Talent: 42501 | H-1: Talent is a base role and is HR's own report (r2h1a) | Yes |
| 11 | HR cannot name Finance as a manager | H-1 (b): Finance holds no managing post (r2h1e) | Yes |
| 13 | HR cannot change a post holder's (the TL's) manager | H-1 (a); §7: a post holder's manager is the top's (r2h1c) | Yes |
| 16 | The review note on DU1: `1 1 1 0 0 0 0 0 1 1 0 0 0 0` | §6: the author, line managers, Founder and BH; HR gets the status only. The line is Emp→TL→DMH→BH→F (e03, e04) | Yes |
| 17 | The HR-request attachment: Emp and HR only | The summary is a hidden column (person and HR); H-2 content (r2d1h) | Yes |
| 28 | can_see_record(candidate): F, B, HR, Talent | §3 Hiring R/RW for those; the email is hidden from the hiring TL (r2d1k) | Yes |
| 44 | can_read_record_content(person): HR only | §3 People private: HR RW, Founder "flag only"; H-2 decision (r2d1e, r2d1f) | Yes |
| 45 | alert, unknown types and null: false | Decision 9 and H-2 (r2d1p) | Yes |
| 58 | Task 1 approved: `0 1 1 0 0 0 0 1 1 42501 0 0 0 0` | §3 Tasks: F R; BH RW; DMH S W; OH's scope is not social media; HoS S; AM and TL S W; the assignee never approves (M-2) (r2m2a) | Yes |
| 67 | HO1 accepted: BH, DMH 1; OH and TL 42501 | Receiving side for performance ads; the OH edits (Q-35) but does not receive there; the requester never accepts (r2m2i, analogous) | Yes |
| 82 | After submission only the reviewer changes the status: `… T=1 E=42501 R=42501 …` | F and B have R only (0 rows); docs/02 F19: the manager scores and the employee acknowledges (r2m3d) | Yes |
| 86 | invoices.csv: Finance and the Admin | §3 "import billing"; D-2 (r2d2b) | Yes |
| 93 | D-3: `42501 1 0 1 42501 42501 42501 1 1 1 42501 42501 42501 0` | §3 Tasks writers: BH, DMH, OH, AM, TL, Emp. DMH and Admin have no home department, hence 0 (r2d3a) | Yes |
| 94 | D-4, the Employee's leave: F 42501; B, DMH, TL 1; Emp, HR 42501 | The Founder is neither the direct manager nor the TL's manager; HR is the Employee's delegate in 24's setup (M-1) (r2d4a, r2m1e) | Yes |
| 102 | D-5, the sales target: F, B, HoS, HR | §3 KPIs: F and B RW, HR R, HoS S as the lead of sales (r2d5a) | Yes |
| 108 | The Admin reaches exactly 3 rules | D-6, `private.integration_alert_rules()` (r2d6c) | Yes |

## R2-6. Mutations (43)

All 43 compiled (`mut_validate.out`: 0 errors). Baselines of every trimmed copy and targeted file passed with 0 not ok. "First catch" means STOP_FIRST was on and the run stopped at the first file that failed. Test 24 numbers are full-file numbers.

| Mutation | Rule | Result | Caught by |
|---|---|---|---|
| Q01 | daily_updates_hidden also for HR | caught | 15_work #48 (first catch) |
| Q02 | grant update(person_id) on leave_requests | caught | 03 #31; 21 #29 |
| Q03 | Own HR request resolvable | caught | 21 #37, #38; 24 #56 |
| Q04 | Admin reads every audit row | caught | 23 #31–#33 |
| Q05 | Admin audit list adds saved_views | caught | 03 #35, #36; 23 #31–#33 |
| Q06 | Creator contacts to HoS | caught | 16 #66 |
| Q07 | Joiner draft to every row reader | caught | 21 #51 (first catch) |
| Q08 | HR approves a setup request | caught | 21 #58 |
| Q09 | threads readable | caught | 03 #27; 22 #7, #49, #51 |
| Q10 | can_see_brand_work for Sales Ops and Finance | caught | 15 #34; 16 (18 assertions); 17 #3 |
| Q11 | 'person' content open (`v := true`) | caught | 23 #13 (first catch) |
| Q12 | notifications readable | caught | 22 #13, #49, #51 |
| N01 | guard_people without `in_line_of(new.manager_id)` (H-1 c) | **missed** | — |
| N02 | guard_people without the base-role condition (H-1 a) | caught | 24 #13 |
| N03 | account_manager counted as a managing post (H-1 b) | caught | 24 #12 |
| N04 | H-2 daily_update content also for HR | caught | 24 #16, #18, #22 and 4 more (15, 22, 23 miss it) |
| N05 | H-2 hr_request content for F and B | caught | 24 #17, #25, #29 and 1 more |
| N06 | H-2 joiner content for the planned manager | caught | 24 #19, #26, #29 and 1 more |
| N07 | H-2 work_sheet content for the Admin | caught | 24 #20, #27, #29 and 1 more |
| N08 | H-2 candidate content for the hiring TL | caught | 24 #28, #29, #36 |
| N09 | H-2 proposal content for Exec and Sales Ops | **missed** | — |
| N10 | H-2 creator content for HoS, AM, TL, Emp | **missed** | — |
| N11 | H-2 opportunity content for Finance | caught | 24 #29 (opportunities are seeded) |
| N12 | H-2 contract content for every AM | **missed** | — |
| N13 | H-2 'person' also for the person themself | caught | 23 #13 (first catch) |
| N14 | H-2 invoice uses can_see_brand, not can_see_brand_fees | **missed** | — |
| N15 | H-2 review content includes the subject's own draft | caught | 24 #39, #40 |
| N17 | can_decide_request_of exempts team_lead from the delegation rule (M-1) | **missed** | — |
| N18 | hr_requests_update without can_decide_request_of | caught | 24 #56 |
| N19 | Access-request TL branch without the post-holder exclusion | caught | 24 #57 |
| N20 | can_write_task without the closed-unless-approved clause (M-2) | **missed** | — |
| N21 | can_review without the record-type list | caught | 24 #65, #66 |
| N22 | can_write_handoff without `accepted_by = me` (M-2) | **missed** | — |
| N23 | guard_performance_reviews checks `new.reviewer_id` (M-3) | **missed** | — |
| N24 | Review insert lets reviewer = person | caught | 24 #79 |
| N25 | HR uploads any sheet | caught | 23 #23, #24; 24 #86, #87, #89 |
| N26 | imports_select without the BH | caught | 23 #22; 24 #92 |
| N27 | Finance may also upload people_costs (D-2) | **missed** | — |
| N28 | The Founder files handoffs | caught | 24 #93 |
| N29 | Founder cover via any manager (`m.manager_id = me`) | caught | 21 #28 |
| N30 | Head branch without the lead check (D-5) | caught | 20 #13; 24 #102–#104 |
| N31 | guard_alert_rules also lets severity change | caught | 24 #110 |
| N32 | The Admin may also edit task_overdue | caught | 22 #6; 24 #107, #108 |

**Result:** 33 of 43 caught; all 12 of the round 1 mutations caught again.

**The 10 survivors:**
- They were merged (one copy per function, each mutation's single changed line block applied; `make_combined.py`) and injected into all 29 suite files. Run in lock period 7: `C_survivors: ok=3877 not_ok=0 errors=0`, with test 24 at `1..114` and 0 not ok.
- None is an equivalent mutant. Each was applied in a savepoint over my fixtures (`r2extra.out`, `r2extra2.out`):

| Mutation | Probe | Real code | Mutated |
|---|---|---|---|
| N01 | HR: Employee → tl4 (a TL who reports to HR) | 42501 | 1 |
| N17 | Delegation Employee→TL; the TL approves LR1 / decides AR1 | 42501 / 0 | 1 / 1 |
| N20 | The Employee closes KG-1001 (in progress, never approved) | 42501 | 1 |
| N22 | The OH accepts H1 naming the Employee | 42501 | 1 |
| N23 | HR sets reviewer_id = HR and score on submitted PR2 | 42501 | 1 |
| N27 | Finance uploads people_costs | 42501 | 1 |
| N09 | can_see_record(proposal PP1) | X, S false | X, S true |
| N10 | can_see_record(creator CR1) | H, A, T, E false | true |
| N12 | can_see_record(contract on b5, the HoS's brand) | A false | A true |
| N14 | can_see_record(invoice, fees hidden) | S, T, E false | true |

## R2 Defects

### D-8 (Low): six round 2 rules have no test

**Steps:** apply any of N01, N17, N20, N22, N23 or N27 (`mut/<name>__*.sql`, or all of them together in `mut/C_survivors__*.sql`) and run the suite.

**Expected:** at least one assertion fails for each. **Actual:** none fails (3877 ok). My probes show that the real code enforces each rule today (table above), so this is a regression risk, not a hole.

**Tests that would catch them**, all in 24_security_r2:
- N01: add a managing post below HR (for example a Team Lead whose manager is HR), then HR moves the Employee under it → 42501. Neither the seed nor 24 has a managing post inside HR's line, so rule (b) refuses every case that 24 tests before rule (c) is reached.
- N17: a delegation Employee→TL; the TL approves the Employee's leave → 42501 and the access request → 0 (M-1 literal, LOG 103).
- N20: the assignee closes task 1, which is in progress and was never approved → 42501 (M-2 close-unless-approved, accepted in LOG 103).
- N22: a receiver accepts HO1 with `accepted_by` set to someone else → 42501.
- N23: HR sets `reviewer_id` = HR and a new score on a submitted review in one statement → 42501. #80 changes only the score, so the stored reviewer and the new one are the same.
- N27: add people_costs (and any other non-billing sheet) to the Finance cases of the D-2 matrix → 42501.

### D-9 (Low): the content check is untested for 39 of the 53 mapped types, including proposal, creator, contract and invoice

**Steps:** widen one branch of `private.can_read_record_content` for proposal (N09), creator (N10), contract (N12) or invoice (N14), and run the suite.

**Expected:** a failure. **Actual:** none:
- 24's parity passes (#48 to #50) compare only records that exist in 24, which covers 14 types (#47).
- 03 #23 checks only that each select-policy helper name appears somewhere in the function, so an added `or ...` passes.
- 13_sales, 14_billing and 16_agency do not call `can_see_record`.

Three of the four are hidden-column types (proposals, contracts and creators); the invoice branch carries the fees rule. My parity check, with a row in all 53 types, shows the code is right today (0 mismatches).

**Fix:** add one fictional row to every mapped table in 24's setup, or at least to proposals, contracts, creators and invoices, so that the existing parity passes cover them, and change #47's count to match.

## R2 Builder's claims, checked

| Claim | Checked |
|---|---|
| Full suite Files=29, Tests=3877, PASS | Yes (lock period 1) |
| 24_security_r2 has 114 assertions | Yes (114 `select is`/`ok` statements, `1..114` in the combined run) |
| 24 #47: 39 of 53 mapped tables empty | Yes (3 seeded + 11 fixture tables) |
| Types regenerated | Yes (byte-identical) |
| Spec check, web lint, typecheck, 411 unit tests | Yes |
| 21 mutations caught (R1–R20, R2a, R2b) | Not re-run. Of my own 43, 33 were caught and 10 missed (D-8, D-9) |
| Full test 24 takes about 250 s through psql, mostly H-2 | Yes: 239 s in the combined run (the H-2 parity passes). The trimmed H2a and H2b sections take 1 to 3 s |

## R2 Lock periods

Each period started with `supabase db reset` from this worktree, and all were under 12 minutes:

| # | Held (Z) | Work |
|---|---|---|
| 1 | 22:03:52–22:09:35 | Reset, `supabase test db`, gen types |
| 2 | 22:09:42–22:12:04 | Reset, round 1 matrix, t03, extra, round 2 probes and parity |
| 3 | 22:12:15–22:14:23 | Reset, compile check of the 43 mutations, 18 baselines |
| 4 | 22:22:52–22:31:35 | Reset, 28 mutations |
| 5 | 22:45:09–22:47:36 | Reset, 4 H-2 baselines, 10 mutations |
| 6 | 22:47:53–22:49:49 | Reset, 5 mutations (the extra probes failed on a missing helper and were re-run in 7) |
| 7 | 22:57:22–23:05:10 | Reset, survivor demonstrations, the 10 survivors combined over all 29 files |
| 8 | 23:05:20–23:06:04 | Reset, N12 on a brand the AM does not manage |

After my last period, the database is in the state of the 23:05:20Z reset (from `6ba1189`, code identical to `663f306`). Every probe and mutation rolled back.

FAIL

# P1-T20 security review (first review): person setup automation (F27)

Reviewer: security. Worktree `admin_panel-p1-t20`, branch p1-t20, head ddd9fad (PR #22). Not committed.
All database results are from my private kdb (`kdb-t20s`). e2e was not run (speed rule 1).

## Verdict

No High or Medium findings. Three Low and four Info items, listed below. PASS.

## What was checked and how

### 1. SECURITY DEFINER functions and triggers (catalog probe on kdb)

Every function in schema `setup` was checked, plus the new or changed ones in `public`, `private` and `alerts`. Each one has a pinned `search_path` (`public, pg_temp`; `schedule_kiganto_jobs`: `pg_catalog, public, pg_temp`).

EXECUTE rights:
- `anon`, `authenticated` and `service_role` cannot execute any of them, except as below.
- `public.person_scorecard` (definer) and `public.handover_items` (invoker) are executable by `authenticated` and `service_role` only, not by `anon`.
- `has_schema_privilege(..., 'setup', 'usage')` is false for anon, authenticated and service_role.

Other checks:
- No dynamic SQL. The only `format()` builds an error message, and no `EXECUTE` builds a statement.
- No caller-controlled identity. The actor is always `current_person_id()`, and recipients come from people rows.
- `apply_role`, `tell`, `send_welcome` and `send_due_welcomes` take ids, but nobody outside the owner can call them.

### 2. setup.tell is owner-only (probes as authenticated)

| Probe | Result |
|---|---|
| Employee calls `setup.tell(...)` | `42501 permission denied for schema setup` |
| HR calls `setup.tell(...)` | `42501 permission denied for schema setup` |
| HR calls `setup.apply_role(..., 'insert')` | `42501` |
| Founder calls `setup.send_due_welcomes()` | `42501` |

The indirect paths only put trigger-built text into `tell`:
- names (`display_name`/`full_name`; a person cannot edit their own, guard_people_self refused it in probe O2);
- role labels, department or unit names (top-set), dates and counts.

No caller-supplied free text reaches a notification. The link is fixed (`/`, `/tasks`, `/handover?person=<id>`).

### 3. apply_role and escalation

- **Access is never granted.** apply_role writes only:
  - person_setup_steps;
  - employee_onboarding_items;
  - notifications;
  - `people.role_changed_at`, `setup_completed_at` and `welcome_sent_at`;
  - in the BEFORE trigger, `daily_update_required` and `capacity_points_per_week`.

  None of these is read by any access helper (`private.department_ids`, `unit_ids`, `can_see_*`).
- **Trigger order.** BEFORE: `_stamp_actor`, `guard_people`, `guard_people_self`, `people_65_setup_rules`, so the guards see the caller's values first. AFTER: `people_60_portal_admin_grants_end`, then `people_70_apply_role`.

  The BEFORE trigger changes only the two default columns, and only to role-profile values.
- **Probes:**
  - HR changing an employee to team_lead directly: `42501` (guard_people, top only).
  - An employee changing their own department, or the `first_sign_in_at`, `welcome_sent_at`, `setup_completed_at` or `role_changed_at` columns: `42501` (also for HR).
- **Onboarding-item owners.** An owner (via `joiner_items.owner`) can read that item (`can_see_onboarding_item`) and tick it. That is the intended F27 design, not reach to the person's records.

### 4. O-11 (stale lead)

Probes:
- HR demoting Talent, who leads talent: `42501` (new trigger).
- Founder `set_person_role` on the Head of Sales, who leads sales: `42501`.
- BH `set_person_role` on the DMH, who heads Agency: `42501`.
- HR moving Talent (a lead) to another department: `42501` (new department-move branch).
- HR moving an employee: allowed.

Can it be bypassed?
- The check is a BEFORE trigger on `update of role, unit_id, department_id`. Every role change names `role` in the SET list (direct update, `set_person_role`, `ON CONFLICT DO UPDATE` imports), so every writer hits it, the owner included.
- `lead_person_id` and `head_person_id` can be set only by the Founder or BH (guard_lead_person_id: HR got `42501`).
- Reach from a led department needs `role = 'team_lead'` (department_ids), or a head role for KPI scope. Nobody can move the role away from a lead, or into a role that turns an existing lead pointer into reach.

I found no path that leaves a stale lead with reach. See I-1 for the unit-move note.

### 5. Role-profile editing (`/admin/role-profiles`)

- **Server action.** `saveRoleProfile`:
  - calls `requireMe()`;
  - parses with zod (`profileEditSchema`);
  - limits columns by role (`updateFor`);
  - updates as the signed-in user, with no service key;
  - maps errors to plain messages.

  The database decides.
- **Probes:**

  | Probe | Result |
  |---|---|
  | Team Lead | 0 rows (policy) |
  | Portal Admin, `joiner_items` | `42501` |
  | Portal Admin, `home_page` | allowed |
  | HR, `home_page` | `42501` |
  | HR, `default_kpi_codes` | allowed (L-1) |
  | BH, `joiner_items` | allowed (L-1) |
  | HR, a step `link_path` of `//evil.com` or `/\evil.com` | `22023` |
- **Access impact of the unenforced @ tags.** No migration other than the seed and T20 reads `default_kpi_codes`, `joiner_items` or `get_started_steps`.
  - `person_scorecard` is gated by the viewer's `can_see_kpi_scope`, not by the codes.
  - `home_page` only picks a layout.
  - Changing these values changes no one's access. See L-1.

### 6. person_setup_steps guard and the new RPCs

- **Steps guard** (as the person on their own steps):
  - `link_path`, `required`, `due_on`, `step_code`, `person_id`: `42501`.
  - Ticking `policies` by hand: `42501`.
  - Skipping a required step: `42501`.
  - A past `done_at` is restamped to `now()`.
  - Another person's steps: 0 rows.
  - Insert (HR): RLS refuses.
- **Link check.** The `person_setup_steps_link_path_check` constraint holds for the owner too: `javascript:`, `//host` and full URLs get `23514` (pgTAP).
- **`handover_items`** is security invoker, so rows come through the caller's RLS, behind a `can_see_person` gate. An employee asking about someone outside their line gets 0.
- **`person_scorecard`** is a definer gated by `can_see_kpi_scope('person', id)`. An employee asking about another person gets 0.
- **No new tables.** No `create table`, `create policy` or `alter policy` in either migration, so there is nothing new to check for RLS, grants or delete policies. No delete policy was added anywhere.

### 7. Notifications, alerts and the cron job

- **Bodies.** Every text written by `setup.tell` and the two alert rules holds only:
  - names, role labels, department or unit names;
  - `joined_on` (a `people` column) and counts;
  - for the welcome, the recipient's own `work_email`.

  Nothing reads `people_private`. Probe P4 shows the real texts, for example "Jai T. moved: hand over their open work / Open work: 7 tasks, 3 brands."
- **Cron.** `kiganto-setup-welcome` (`30 3 * * *`, `select setup.send_due_welcomes()`) is scheduled from `private.schedule_kiganto_jobs()`, which is owner-only and refuses outside staging or production.
  - `delivery/01_cron` pins every kiganto job's `username = 'postgres'`, so the job runs as the owner.
  - The job's command holds no secret or URL; 01_cron pins that too.
- **Alert rules** and `registry_people` are revoked from everyone. A person record is in `alerts.restricted_types`.

### 8. Auth accounts

- Neither migration touches `auth.users` or `auth.identities`.
- No `web/` code calls `auth.admin`, `inviteUserByEmail`, `createUser` or `signUp`.
- The P1-T06 guard is pinned again in `person_setup.test.sql` (email-provider account and password on the company domain: `42501`; Google: allowed). It passed in the full run.

### 9. Web

- **G-05.** No `service_role` in `web/src`. The only mention is in an existing test that checks for its absence. The f27 e2e uses only the publishable key and the test DB URL, as the other specs do.
- **Get-started actions.** `setStepDone` and `skipStep`:
  - call `requireMe()`;
  - parse the step id with `z.guid()` and the reason with 1–300 characters;
  - filter on `person_id = me` and update as the user.

  The guard decides. A sent `done_at` is ignored by the database.
- **GetStarted links.** The component re-checks the database rule (`^/[A-Za-z0-9._~&+,;=:@%?#/-]*$`, no `//`, no `javascript:`) before rendering a `<Link>`.
  - A leading single `/` with `//` and backslash refused cannot form a scheme or protocol-relative URL.
  - `%` escapes stay in the path, so a link cannot become an open redirect.

## Findings

| # | Severity | Finding |
|---|---|---|
| L-1 | Low | **Spec column rights not enforced.** spec.py tags `role_profiles.default_kpi_codes @founder/bh` and `joiner_items @hr`, but guard_columns has no per-column rule. HR can change `default_kpi_codes` (probe E1), and the Founder or BH can change `joiner_items` (probe E8). Neither column feeds any access helper, so no one's access widens. The effect is: a scorecard's listed KPIs (HR); and checklist items, with their owners, for later joiners (Founder or BH, who already see all people data). This is a docs/04 column-rights deviation. The builder disclosed it (decision 7). Fix later: add two `guard_columns` rows (`'roles'` for these columns) and match `updateFor` in the UI. Alternatively, record in QUESTIONS.md that F27 ("Founder, Business Head or HR edit the steps and checklists") overrides the tags. |
| L-2 | Low | **Test gap: O-11's department-move branch.** Mutant m2 (`or (false and new.department_id is distinct ...)`) survived `triggers/person_setup.test.sql`. The rule itself works (probe P3: HR moving the Talent lead got `42501`), but nothing pins it. Add one assertion: moving a department lead out of the department they lead gets 42501, and is allowed after the hand-on. |
| L-3 | Low | **Test gap: the `handover_items` `can_see_person` gate.** Mutant m4 (the gate removed) survived. RLS on tasks, threads, alerts and brands still hides the rows from the outsider the test uses. The gate matters for a caller who can see some of a person's work without `can_see_person`, for example through a brand. Add a case for a brand member outside the person's line. |
| I-1 | Info | **Unit heads can change unit.** O-11 refuses a unit head's role change but not their `unit_id` change. Unit reach comes from `business_units.head_person_id` with a head role, not from `people.unit_id`, so no stale reach results. A DMH moved to another unit keeps heading Agency until the Founder hands it on. That is consistent, but worth a line in docs/04 §7. |
| I-2 | Info | **The steps guard skips non-`authenticated` callers.** `guard_person_setup_step` and `check_role_profile_values` return early when `current_user <> 'authenticated'`, which is right for the triggers and the owner. A future definer RPC that writes these tables on a user's behalf would bypass the guard and must re-check itself. |
| I-3 | Info | **Rehiring a lead.** An exited lead keeps `departments.lead_person_id`, and their reach ends through `person_has_access`. If they are set back to active, their lead reach returns. That is existing behaviour (exit is F24 and P1-T06), not new here. |
| I-4 | Info | **Mutant procedure note (my own error, corrected).** My first mutant pass committed the mutants: psql ran in autocommit before the test file's own `begin`. That also invalidated a concurrent `all` run, which I stopped. I re-created kdb, re-ran each mutant inside one transaction (`begin; <mutant>; <test body>; rollback`), and checked that nothing leaked: the baseline passed before and after, and `pg_get_functiondef` showed the original bodies. I then ran `all` on a fresh `up`. All results below come from that clean state. |

## Mutants (4, kdb, each inside one rolled-back transaction, against `triggers/person_setup.test.sql`)

```
m0 baseline (before)                                     -> 111/111 ok
m1 guard_person_setup_step column lock off ("if false")  -> not ok 42, 43, 45   KILLED
m2 before_person_write dept-move branch off              -> 111/111 ok          SURVIVED (L-2)
m3 person_scorecard can_see_kpi_scope gate removed       -> not ok 18           KILLED
m4 handover_items can_see_person gate removed            -> 111/111 ok          SURVIVED (L-3; RLS still hides the rows)
m0 baseline (after)                                      -> 111/111 ok; function bodies verified original
```

## Commands run and real output

- `bash kdb.sh up t20s <worktree>`: `kdb kdb-t20s ready: 52 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t20`. This was a fresh up after the mutant work.
- `timeout 2700 bash kdb.sh all t20s <worktree>`:
  ```
  FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
  not ok 10 - sign-out: the session's refresh tokens went with it
  kdb summary: files=85 tests=6637 failed_files=1
  ```
  The only failure is the known stand-in gap `auth/session_check` #10.
- `python spec/spec.py`: `ok: 113 tables, 1581 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2501 schema tests`. `git status --short` was empty afterwards.
- Probes: catalog and grants (p1), roles (p2), 35 authenticated probes (p3) and O-11 and notification texts (p4). Each ran in a rolled-back transaction; their results are quoted above.
- `bash kdb.sh down t20s` at the end.

## Files

- Written: `orchestration/reports/P1-T20-security.md` (this file).
- No code changed. Scratch probe files are in the session scratchpad only.

PASS

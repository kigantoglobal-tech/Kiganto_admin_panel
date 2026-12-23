# P1-T20 build report: person setup automation (F27)

Builder: db-engineer + frontend-engineer. Worktree `admin_panel-p1-t20`, branch p1-t20 (on p1-t19). Not committed.

## Changed files

New (inside the row's write paths):
- `supabase/migrations/20261224300000_06_triggers_people.sql`: schema `setup`, `setup.apply_role()` and its helpers, the people triggers, the person_setup_steps guard, check and self-ticking, the role_profiles value check, the welcome and its cron job, `public.handover_items`, `public.person_scorecard`, the SEC-I1 reminder fix.
- `supabase/migrations/20261224300100_09_alert_rules_people.sql`: `alerts.registry_people()`, `alerts.rule_joiner_not_signed_in`, `alerts.rule_setup_incomplete`.
- `supabase/tests/triggers/person_setup.test.sql`: 111 assertions.
- `web/src/components/home/GetStarted.tsx`
- `web/src/app/(app)/admin/role-profiles/**`: `page.tsx`, `actions.ts`, `_lib/profile.ts`, `_components/RoleProfileEditor.tsx`, and tests (`page.test.tsx`, `actions.test.ts`, `_lib/profile.test.ts`).
- `web/e2e/f27-new-person.spec.ts`: typechecked and linted only. It was not run locally (speed rule 1).

Outside the listed write paths (needed; each is small):
- `web/src/components/home/GetStartedStep.tsx`: the client tick and skip controls. `web/src/components/home/get-started-actions.ts`: the server actions. Both have tests (`GetStarted.test.tsx`, `get-started-actions.test.ts`). A server component cannot hold client state or `"use server"`, so these could not live in GetStarted.tsx.
- `web/src/app/(app)/page.tsx` (P1-T19): one line, `<GetStarted today={ctx.today} />` above the role home. Its test `page.test.tsx` mocks GetStarted and checks that it comes first.
- Routed items:
  - `web/src/components/threads/Conversation.tsx`: the `onGoTo` prop (P1-T11 N-3). Test: `Conversation.goto.test.tsx`.
  - `web/src/components/notifications/NotificationBell.tsx`: `onGoTo={close}` and the "For X" chip.
  - `web/src/components/notifications/model.ts`: `on_behalf_of` in the select and `onBehalfChip`. Test: `model.test.ts`.
  - `web/src/components/notifications/NotificationsProvider.tsx`: the names of `on_behalf_of` people are loaded with the actors' names.
  - `web/src/components/layout/MobileNav.tsx`: the Inbox unread count (P1-T19 I-6). Test: `MobileNav.test.tsx`.
- `web/e2e/f-imports.spec.ts` (P1-T18): its cleanup now also deletes the e2e18 joiners' steps, checklist and notifications. Imported onboarding people are now set up as joiners, and without this the cleanup's `delete from people` would hit those foreign keys.
- `web/src/types/database.ts`: regenerated (one lock period). The only change is the two new RPCs.
- pgTAP files that pinned behaviour this task changes, updated in the same round:
  - `alerts/01_engine_shape`, `alerts/07_rule_values`, `alerts/qa_p1t13_probes`: 11 rules become 13.
  - `delivery/01_cron`, `delivery/qa_p1t12_probes`: 8 cron jobs become 9 (`kiganto-setup-welcome`).
  - `delivery/qa_p1t12_r3_probes`: the list of functions that insert notifications gains `setup.tell`.
  - O-11 now refuses a role change for a department lead. Five files changed the role of seeded Talent or Finance, who lead their departments: `rls/10_org`, `rls/27_column_guards`, `rls/qa_p1t04b_probes`, `rls/qa_p1t04b_r3_probes`, `imports/imports`. Each now hands the department's lead on (`departments.lead_person_id = null`) just before the change and restores it where the file goes on. Each place has a comment. The role-rule assertion in each is unchanged.

## What was done

**`setup.apply_role(person, event, old_role, old_unit, old_department)`**. It is called from the AFTER trigger `people_70_apply_role` on insert, on an update of role, unit or department, and on the first sign-in.

**On insert, for everyone.** The role profile's defaults are applied in the BEFORE trigger `people_65_setup_rules`: `daily_update_required` and `capacity_points_per_week` take the role profile's value when the writer left the column default (true, 20). The Founder and Business Head get no daily update and capacity 10, the head roles get 10, and everyone else gets 20, as in spec.py.

**On insert of a joiner** (`employment_status = 'onboarding'`, the column default):
- **Get-started steps** from `role_profiles.get_started_steps`. They have no due date until the first sign-in. Steps whose link is not an app path are skipped.
- **Joiner checklist** from `role_profiles.joiner_items`:
  - Owners come from `setup.owner_for`:
    - `manager` → the manager;
    - `team_lead` → the lead of the person's department, else the manager;
    - a role code → the holder of that role, preferring a department lead, then active, then longest serving.
  - Due dates are the item's working days after the joining date.
- **Access check.** Each problem found becomes an HR checklist item due today: "Fix before joining: …". The checks are: the email domain is not allowed (outside the test domain), no manager (except Founder and Business Head), and no department (Team Lead and Employee). Access itself is never granted: policies read people live (docs/04 §7).
- **The manager is told.** `new_joiner`: "<Name> joins on <Dy DD Mon>: set their first tasks", linking to /tasks.
- **The welcome.** `welcome` is in-app, and the email follows the kind's channels through dispatch. It goes out at once if the joining date is at most 1 of the person's working days away. Otherwise `setup.send_due_welcomes()` sends it from the new pg_cron job `kiganto-setup-welcome` (09:00 IST). `welcome_sent_at` is stamped.

**On insert of an existing employee** (active, on leave or on notice: the seed, e2e fixtures, a people.csv of current staff):
- Defaults only. They get no checklist, which matches docs/09 §8 "not applicable: existing employee", and no messages.
- Their steps are created at their first sign-in.

**On the first sign-in.** `auth_hooks.record_sign_in` sets `first_sign_in_at`. The person's steps are created if missing, and every due date is set in their working days from that day (G-09 helpers).

**On a change of role, unit or department:**
- **O-11 rule** (BEFORE trigger, for every writer).
- **Defaults** move to the new role's only where the old role's default was still in place.
- **Steps.** The new role's steps are added, due from the change if the person has signed in. Old-role steps the new role lacks become optional with "Not part of your new role"; nothing is deleted.
- **Checklist.** The new role's `role`-category items are added, for example "Set as department lead", owned by the Business Head.
- **`role_changed_at`** is stamped.
- **`role_changed` to the person**: "Your role is now Team Lead", linking to /.
- **`role_changed` to the manager**: "<Name> is now Team Lead: hand over their open work". The body gives counts only ("Open work: 1 task."), and the link is `/handover?person=<id>`. The Handover page is P4-T09, so that link opens nothing yet.
- **`setup_completed_at`** is recomputed.

**KPI scorecard.**
- Nothing is copied. `setup.scorecard_codes(role, department)` gives the role's `default_kpi_codes`, plus for a Team Lead their department's scorecard (`kpi_definitions.department_code`).
- `public.person_scorecard(person)` (definer) returns code, name and source for a viewer who passes `can_see_kpi_scope('person', id)`.
- KPI history stays per person and period in kpi_measurements.

**Handover list.**
- `public.handover_items(person)` is security invoker, so every row comes through the caller's RLS.
- It returns nothing unless the caller passes `can_see_person`: the person, their line, HR and the top.
- It lists open tasks (key), open remarks the person owns, open alerts they own, and active brand memberships.

**person_setup_steps:**
- **Link path check.** `person_setup_steps_link_path_check` is the same app-path rule as `role_profiles_get_started_steps_check`, inline (P1-T19 I-5 / R2-L3).
- **Guard** for API callers (`person_setup_steps_20_guard`):
  - Only `done_at` and `skipped_reason` may change.
  - `done_at` is the database's `now()`. A sent value is replaced; once set it does not move.
  - `first_update` and `policies` tick only themselves.
  - A skip is allowed only on an optional step, with 1 to 300 characters.
- **Self-ticking:**
  - a submitted daily update ticks `first_update`;
  - a live push subscription ticks `notifications` (this one can also be ticked by hand);
  - `policies` ticks when at least one policy is assigned and all are acknowledged.
- **`setup_completed_at`** is set when no required step is open and cleared when one opens again.

**role_profiles value check** (`role_profiles_30_check_values`, API writers):
- **Steps:** at most 20. Each has a code `^[a-z][a-z0-9_]{0,39}$` used once, a label of 1–200 characters, an app path, required true or false, and due days a whole number 0–60.
- **Checklist items:** at most 30. Each has text of 1–200 characters, a category (hr, it, manager or role), an owner (manager, team_lead or a role) and due days 0–60.
- **KPI codes** must exist, each once.
- **Capacity** is 0–200.

**O-11.**
- A role change for anyone who is `departments.lead_person_id` or `business_units.head_person_id` is refused with 42501, whoever writes it (set_person_role, HR's direct update, an import, the owner).
- So is a department move of a lead away from the department they lead.
- The message is the one set_person_role already used: "hand the department or unit this person leads to someone else first (docs/04 §7)". set_person_role covered only Team Leads and unit heads. HR, Head of Sales, Talent, Finance and the Founder were left behind.

**Auth pin (P1-T06).** pgTAP now asserts, in person_setup.test.sql:
- an email-provider account on the company domain (invite or admin-create) is refused with 42501;
- a password on a company-domain account is refused with 42501;
- a Google account on the company domain is made.

**SEC-I1 (P1-T15).** `private.send_update_reminders` is P1-T15's body with one added condition, `p.auth_user_id is not null`. joiner_not_signed_in covers the people it now skips.

**Alerts** (P1-T13 engine pattern, `alerts.registry_people()`, both daily):
- **joiner_not_signed_in**
  - Raised for a joiner (has checklist items other than `role` items) who is onboarding or active, has access, and has never signed in, from 10:00 IST on their `working_days` (2) working day after `joined_on`.
  - Owner: HR (`setup.holder('hr')`). The record is the person; the link is /people.
  - Escalation: to `team_lead` after 1 working day. The spec says "the person's manager", but engine targets are relative to the owner (HR) and the alert's department. The alert carries the joiner's department, so this reaches their department's Team Lead, else HR's manager.
  - Clears on sign-in.
- **setup_incomplete**
  - Raised when required steps are open (not done, not skipped) `working_days` (3) working days after the later of the first sign-in and the last role change, from 10:00 IST.
  - Owner: the person. Escalation: their manager after 2 working days (spec).
  - Clears when every required step is done.

**Web:**
- **GetStarted** (home page):
  - The person's own steps (RLS), with "N of M required steps done" and due or overdue dates.
  - Each open step is a `<Link>` to its app path, checked again in the component (I-5).
  - Self-ticking steps say "Ticks itself when done". Optional steps have Skip with a reason.
  - It is hidden when there are no steps or all are closed. When the steps cannot be read it shows "Your get-started steps could not be loaded" (G-10).
- **/admin/role-profiles:**
  - A role picker and an editor for home layout, daily update, capacity, KPI checkboxes (role KPIs; department scorecards are not offered), steps and checklist, with add and remove.
  - Founder, Business Head and HR edit everything except the home layout. The Portal Admin edits the home layout only, which matches the database's guard_columns. Everyone else gets NoAccess.
  - The form checks the same rules as the database before saving. Database refusals are mapped to plain words (G-06).
- **Bell** (N-3): Go to from a chat inside the bell (header, system link, promoted record) calls `onGoTo`, and the bell passes `close`.
- **Bell** (T17 Info): a "For <name>" chip when `on_behalf_of` is set. It never shows an id: without the name it says "For someone you cover".
- **Mobile bottom bar** (T19 I-6): the Inbox unread count. Its accessible name is "Inbox 3 unread", 100 or more reads "100+", and 0 or unknown shows nothing (G-10).

## Decisions

1. **Joiner versus existing employee** is decided by the inserted `employment_status`. Onboarding is a joiner. Active, on leave or on notice is existing staff: no checklist and no messages (docs/09 §8 bulk import), with steps at first sign-in. This keeps the seed, every e2e fixture (all insert active) and their delete-on-cleanup paths working. Later, for alerts and the welcome, a joiner is someone with checklist items other than `role` items. A role change adds only `role` items, so an existing person never becomes a "new joiner".
2. **No new tables or columns.** spec.py is unchanged:
   - The scorecard is derived live, not copied.
   - The handover list is an invoker RPC.
   - Quiet hours and notification preferences need no rows: no row means the company default.
   - The joiner checklist (`employee_onboarding_items`) and steps (`person_setup_steps`) already exist.
3. **Setup notifications** are inserted directly by `setup.tell` (owner only), as `send_update_reminders` does. `threads.notify` keeps only recipients who can read the record, a person record is HR's content, and joiners have no login yet. The text holds only names, roles, dates and counts. `setup.tell` skips the actor and anyone without access.
4. **The manager's handover message** carries counts and links to `/handover?person=<id>` (P4-T09 builds that page).
5. **O-11 refuses, it does not auto-clear.** Clearing `lead_person_id` silently would leave a department with no lead, and approvals and alert escalation read it. Refusal also matches set_person_role's existing message.
6. **joiner_not_signed_in escalates to `team_lead`**, the closest engine target to "the person's manager" (above).
7. **role_profiles column rights in the UI follow the database's guard_columns** (Portal Admin: home page only; home page: Portal Admin only). guard_columns does not split `default_kpi_codes` (@founder/bh in spec) from `joiner_items` (@hr). docs/02 F27 says Founder, Business Head or HR edit "the steps and checklists", so the UI lets all three edit everything except the home page. I did not add a stricter guard. A reviewer may want the spec's @ tags enforced column by column.
8. **The home layout select** keeps the seeded `home/<role>` value as "The role's own layout" and offers the four layouts.

No TODO(Q-xx) defaults were needed.

## Commands run and real output

All pgTAP results below came from my private kdb (`kdb-t20`), not the shared stack. The shared stack was used once, under the lock, for `supabase db reset` and `supabase gen types`. e2e was not run locally (speed rule 1); CI runs it.

**Spec check.** `python spec/spec.py`:
```
ok: 113 tables, 1581 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2501 schema tests
```
`git diff --stat -- spec docs`: empty (no diff).

**Full pgTAP suite, kdb.** Fresh `bash kdb.sh up t20 <worktree>`, then `timeout 2700 bash kdb.sh all t20 <worktree>`:
```
kdb kdb-t20 ready: 52 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t20
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
kdb summary: files=85 tests=6637 failed_files=1
not ok 10 - sign-out: the session's refresh tokens went with it
```
- The one failure is the known stand-in gap, `auth/session_check` #10.
- The files I wrote or that pin shapes I touched:
```
ok triggers/person_setup.test.sql plan=111 ok=111 not_ok=0 errors=0
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok delivery/01_cron.test.sql plan=33 ok=33 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=31 ok=31 not_ok=0 errors=0
ok helpers/00_search_path.test.sql plan=9 ok=9 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2501 ok=2501 not_ok=0 errors=0
```
- The first full run, before I updated the pinning files, failed 12 files: the rule, job and function counts and the Talent/Finance role changes, all listed under "Changed files". After the updates, all 12 files except session_check passed.

**Mutants (4).** Each was applied to kdb, `triggers/person_setup.test.sql` was run, and the original was restored. All 4 were killed:
```
m1 O-11 lead check disabled          -> not ok 90, 91, 92 (HR Manager, Head of Sales, Talent demotions)
m2 guard: fact steps hand-tickable   -> not ok 44 (the first daily update step ticks itself only)
m3 joiner rule ignores first sign-in -> not ok 104 (it clears when they sign in)
m4 welcome threshold > 20 days       -> not ok 23, 24, 31 (welcome timing)
restored: kdb summary: files=1 tests=111 failed_files=0
```

**Types.** One lock period (TOKEN taken, then released): `supabase db reset` from this worktree ("Finished supabase db reset on branch p1-t20."), then `supabase gen types typescript --local`. The diff against the old `database.ts` was 10 added lines: `handover_items` and `person_scorecard`.

**Web** (`web/`):
```
pnpm typecheck    -> next typegen && tsc --noEmit: no errors
pnpm lint         -> eslint: no output (clean)
pnpm format:check -> All matched files use Prettier code style!
pnpm test         -> Test Files 77 passed (77); Tests 1107 passed (1107)
pnpm build        -> exit 0; Compiled successfully; /admin/role-profiles listed
```

**Cleanup.** `bash kdb.sh down t20` -> "removed kdb-t20". The scratch logs were deleted.

## Acceptance criteria

- [x] **One people row per role (14) creates the right steps, checklist, KPI scorecard and notifications.** pgTAP `person_setup` checks steps, labels, links, checklist, owners, due dates, defaults, scorecard, new_joiner and the welcome timing.
- [~] **A new employee signs in and sees only their own work plus the get-started list.** Written in `web/e2e/f27-new-person.spec.ts`, not run locally (CI). The database side is covered in pgTAP: steps at first sign-in, RLS on steps, and handover_items limited to the person's line.
- [x] **Employee to team_lead moves access at once and lists their old work for handover.** pgTAP: the department's task becomes visible right after set_person_role; `handover_items` lists the own task for the manager and nothing for an outsider; role_changed goes to the person and to the manager. The Handover page itself is P4-T09; the e2e asserts the RPC.
- [x] **Staff auth accounts come only from Google sign-in on a real domain** (P1-T06 guard pinned). pgTAP: email-provider and password accounts on the company domain get 42501; Google is allowed.
- [x] **O-11.** pgTAP: HR Manager, Head of Sales and Talent demotions are refused while they lead a department, and allowed once the post is handed on.
- [x] **Alerts joiner_not_signed_in and setup_incomplete** (engine pattern). pgTAP: raised, owned, timed at 10:00 IST, cleared; registered as daily.
- [x] **Routed items.**
  - 19_home_page_check-style link_path check (pgTAP).
  - N-3 bell closes on Go to (unit test).
  - on_behalf_of chip (unit test).
  - Mobile unread count (unit test).
  - SEC-I1 reminder skip (pgTAP).

## TODO(Q-xx) defaults used

None.

## Left for review or later

- `/handover?person=` is linked from the manager's role_changed message, but the page is P4-T09.
- guard_columns does not enforce the spec's per-column @ tags for `default_kpi_codes` (@founder/bh) and `joiner_items` (@hr). See decision 7.
- The f27 e2e has not been run. The first CI run on the draft PR is its first real run.

## git status --short

```
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/delivery/01_cron.test.sql
 M supabase/tests/delivery/qa_p1t12_probes.test.sql
 M supabase/tests/delivery/qa_p1t12_r3_probes.test.sql
 M supabase/tests/imports/imports.test.sql
 M supabase/tests/rls/10_org.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/rls/qa_p1t04b_r3_probes.test.sql
 M web/e2e/f-imports.spec.ts
 M web/src/app/(app)/page.test.tsx
 M web/src/app/(app)/page.tsx
 M web/src/components/layout/MobileNav.test.tsx
 M web/src/components/layout/MobileNav.tsx
 M web/src/components/notifications/NotificationBell.tsx
 M web/src/components/notifications/NotificationsProvider.tsx
 M web/src/components/notifications/model.test.ts
 M web/src/components/notifications/model.ts
 M web/src/components/threads/Conversation.tsx
 M web/src/types/database.ts
?? orchestration/reports/P1-T20-build.md
?? supabase/migrations/20261224300000_06_triggers_people.sql
?? supabase/migrations/20261224300100_09_alert_rules_people.sql
?? supabase/tests/triggers/person_setup.test.sql
?? web/e2e/f27-new-person.spec.ts
?? web/src/app/(app)/admin/role-profiles/
?? web/src/components/home/GetStarted.test.tsx
?? web/src/components/home/GetStarted.tsx
?? web/src/components/home/GetStartedStep.tsx
?? web/src/components/home/get-started-actions.test.ts
?? web/src/components/home/get-started-actions.ts
?? web/src/components/threads/Conversation.goto.test.tsx
```

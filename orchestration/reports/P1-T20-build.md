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

## Round 2

Inputs: QA `P1-T20-qa.md` (FAIL: D-1 Medium, L-1..L-4, I-3), security `P1-T20-security.md` (PASS, 3 Low), and the coordinator's round 2 decisions. Head before the round: ee9efef.

### Merge

`git merge --no-commit p1-foundation` (P1-T07, the RLS suite and hardening). No conflicts; `web/src/types/database.ts` merged on its own (union). **The merge is staged, not committed** (MERGE_HEAD = p1-foundation). My round 2 work is unstaged on top.

Baseline on the merged tree, before any round 2 code (fresh `kdb up`, `kdb all`): `kdb summary: files=101 tests=11192 failed_files=4`:
- `auth/session_check` #10 (the known stand-in gap);
- `rls/40_role_hr` #286, #289: HR changing Talent's role (B31, B32) now refused, because Talent leads talent (O-11, my round 1 rule);
- `rls/43_role_portal_admin` #316: the home-department move now gives the Portal Admin their own get-started steps and a role_changed message;
- `triggers/person_setup` (the new round 2 tests, run before the round 2 migration existed).

### What changed

New migration `supabase/migrations/20261224300200_06_triggers_people_r2.sql` (create or replace only; one trigger replaced). `setup.apply_role(uuid, text, app_role, uuid, uuid) returns jsonb` keeps its signature and its result keys (`event, joiner, steps_added, items_added, notified, problems`); one key is added: `correction` (boolean). **No signature change for P1-T21.**

1. **D-1, a role change and back undoes itself.** In the change branch of `setup.apply_role`:
   - the new role's steps that an earlier change set aside (`skipped_reason = 'Not part of your new role'`, not done) come back, with the profile's `required`;
   - then the old role's steps the new role lacks are set aside, as before;
   - `setup.sync_role_items`: an open `role` item that the new role's profile does not have is closed: `done_at = now()` and the text prefixed "Not needed after the role change: " (the checklist has no not-applicable column; architect's choice left open by QA). A closed item that the new role has again is reopened (prefix removed), never added twice. "Fix before joining" items are never touched.
   - **Correction:** a joiner (see L-1) with no first sign-in and joined_on null or after today (IST). Then the whole checklist follows the corrected role (all categories are synced, the missing items added), and **no role_changed message and no handover prompt** are sent.
   - Tests: Employee→Team Lead→Employee→Team Lead→Employee on a signed-in person (f..22), and a Team Lead joiner corrected to Employee before day one (f..26). Note: HR cannot change a Team Lead's role (P1-T04b column guards), so in the test the Founder corrects through `set_person_role`; the correction rule does not depend on who writes.
2. **L-1, who is a joiner.** `employment_status = 'onboarding'` or `joined_on > today` (IST), at insert (`setup.is_joiner` also counts someone already welcomed). The welcome (`send_welcome`, `send_due_welcomes`) and `joiner_not_signed_in` no longer look at `employee_onboarding_items`:
   - `send_welcome`: onboarding, or active and joining after today;
   - `joiner_not_signed_in`: onboarding, or active and welcomed (an active future joiner is welcomed before day one, so the alert still finds them after day one).
   - Tests: an active person joining on the next working day gets steps, checklist, new_joiner, the welcome, and later the alert; an onboarding joiner of a role whose profile checklist is `[]` gets the welcome and the alert.
3. **L-2.**
   - `private.column_guard_rules()`: P1-T07's body with one row added, `('role_profiles', 'roles', 'founder,business_head', {default_kpi_codes})`. `rls/27_column_guards` pins the list: the row added there.
   - spec.py: `joiner_items` tag `@hr` → `@founder/bh/hr` (docs/02 F27 wins); `python spec/spec.py` regenerated `spec/schema.sql`, `spec/schema.json`, `docs/05`, `docs/06`; the migration sets the matching column comment.
   - `/admin/role-profiles`: new access value `"steps"` for HR (`roleProfilesAccess`), helpers `editsSetup` / `editsKpis`; HR's KPI fieldset is disabled with the line "The Founder or the Business Head chooses the KPIs on a role's scorecard.", and `updateFor("steps", …)` does not send `default_kpi_codes`. Tests in `_lib/profile.test.ts`, `actions.test.ts`, `page.test.tsx`.
   - pgTAP: HR saving the KPIs unchanged passes; HR changing them gets 42501; the Business Head may edit `joiner_items`.
4. **L-3: not done; `TODO(P5-T02)`** on `alerts.rule_joiner_not_signed_in`. The engine's ladder targets are static per rule (`alerts.targets`: `team_lead` is the lead of the alert's department, falling back to the owner's manager only when the lead is the owner, here HR). There is no per-alert target such as "the record person's manager" or "the unit head unless the joiner is it", so a Team Lead or head joiner who already leads their department is still their own escalation target. Changing that is an engine change (alerts.targets or the hit type), not cheap here.
5. **L-4, bulk people imports.**
   - **How P1-T18 batches:** it does not. `public.import_rows` is one RPC call: one statement, one transaction, every row in its own savepoint, for the check and again for the apply (up to MAX_ROWS = 2000). The hosted 8 s statement timeout covers the whole file. On a timeout the run is recorded failed with "split the file into smaller files" (P1-T07), so nothing is half-applied.
   - **Per-row cost cut (this round):** the completion refresh on `person_setup_steps` is a statement-level trigger (insert, update; transition tables) instead of one per step row, `apply_role` no longer refreshes a second time, and the checklist owners and due dates are found once per owner code and day count (materialized CTEs), not per item.
   - **Measured on kdb (quiet):**
     - one statement inserting 300 onboarding joiners (owner): 4.73 s, 3.29 s (QA round 1: 11.3 s; my instrumented run on the round 1 shape: 11.5 s);
     - through `public.import_rows` as HR (check run, 300 joiners, people.csv columns): 11.33 s, 9.79 s; the same 300 rows as existing staff (active, joined 400 days ago, so no setup): 3.12 s, 2.23 s.
   - **Where the rest goes** (track_functions profile of the 300-joiner import): about 15 rows per joiner, each with the platform's per-row work as the signed-in caller: `audit.log_row_change` + `audit.mask` + `audit.check_insert` ≈ 3.6 s, `public.current_person_id` (18 021 calls) → `auth_hooks.person_has_access` (19 221 calls) ≈ 3.1 s, from `audit.stamp_actor` and the audit triggers. My setup functions' own time is now about 1.5 s. Those platform functions are not P1-T20's.
   - **Not chunked.** Splitting a people file across several `import_rows` calls would break P1-T18's one-transaction apply and its check→ready→apply state machine (one recorded outcome per upload, same file hash). That is a P1-T18 redesign, outside my paths. Even without joiners, 2000 existing-staff rows (about 7–10 ms each) would pass 8 s, so the real limit is P1-T18's MAX_ROWS for the people sheet. **For the coordinator:** a people-sheet cap of about 150 rows per file (or a chunked apply in P1-T18 / P1-T23 staging). Today a bigger file fails safely with the split message.
6. **Test gaps** (each was a surviving mutant; all now killed, see Mutants):
   - O-11 lead moving out of their department: HR moving the Talent lead to HR → 42501, and allowed after the lead is handed on;
   - O-11 for a unit head on a direct update: as the owner (no other guard applies), changing the DMH's role is refused with the O-11 message (HR's direct update is already refused earlier by the P1-T04b guards, which is why a HR-based test let the mutant live);
   - `handover_items`' `can_see_person` gate: f..22 is a brand member; Sales Ops reads that membership (1 row) but `handover_items(f..22)` gives 0; the Founder gets the brand.
7. **I-3, the O-11 message in plain words:** "<Name> leads the <Department> department. Hand that over to someone else first (the Founder or the Business Head sets the lead), then change their role or department." (or "the <Unit> unit"). Still 42501. pgTAP pins the text pattern.

### Pins changed because behaviour changed

- `rls/40_role_hr`, `rls/43_role_portal_admin`: **regenerated through P1-T07's generator** (a copy of `scratchpad/t07/gen` in `scratchpad/t20gen`, pointed at this worktree; probe run of all 14 files on kdb, `parse.py`, then `final`). Generator changes:
  - cause **O**: "P1-T20 (QA P1-T04b O-11): a department lead keeps the role until the Founder or the Business Head hands the lead on (docs/04 §7); Talent leads talent", for HR's B31 and B32 Talent rows only (a per-user, per-label cause);
  - the Portal Admin's "no rows in any other table or view" check also sets aside their own `notifications` and `person_setup_steps` rows (the department move's role_changed message and steps), with the header comment and label saying so.
  - The final run left no unexplained difference; 12 of the 14 files came out byte-identical.
- `rls/27_column_guards`: the new guard row in the pinned list.
- `triggers/person_setup`: plan 111 → 139; header updated; one label reworded ("never for existing staff").
- The spec tag change regenerated `spec/schema.sql`, `spec/schema.json`, `docs/05-…generated.md`, `docs/06-…generated.md` (outside my write paths; generated by `python spec/spec.py`).


### The P1-T07 composition failures (coordinator's note on PR #23)

- **B31 / B32 (Talent's role changed by HR).** On this tree they are `rls/40_role_hr` #286 and #289. The test numbers match the coordinator's, and the file is the HR one: HR is the only role that the people policy lets through. In `41_role_talent` these rows are Talent changing their own row, already refused, and that file did not move. **Decision: change the expectation, not the fixture.** docs/04 §7 says a department lead keeps the post until the Founder or the Business Head hands it on, and the seed has Talent leading talent. A role file pins what each role can do on the seed as it is, so the refusal is the right answer there. In round 1 I handed the lead on in five files because their tests were about something else (a role change's effects), not about who may change a lead's role. Regenerated with cause O (above).
- **Portal Admin #316.** I checked it on kdb (rolled back): after the owner gives the Portal Admin a home department, as the Portal Admin, `notifications` is 1 row ("role_changed: Your department is now Social media") and `person_setup_steps` is 7 rows, 0 of them someone else's. `employee_onboarding_items` is 0. **These are their own rows, so there is no reach bug.** Regenerated so the check sets their own notifications and steps aside, like their own grant and delegation rows ("P1-T20: own setup rows"; cause text in the comment and label).

### Mutants (4, kdb, `triggers/person_setup.test.sql`; each restored, then the file re-run 139/139)

| Mutant | Result |
|---|---|
| m1 O-11 department-move clause off (`if false and …`) | killed: not ok 114 (moving the Talent lead) |
| m2 O-11 unit-head clause off (`where false`) | killed: not ok 113 (the DMH direct update). The first version of this test (HR's update) let it live; rewritten as above |
| m3 `handover_items` gate removed (`where true`) | killed: not ok 94 (Sales Ops, brand member case) |
| m4 D-1 restore of set-aside steps off | killed: not ok 102 (the Team Lead's required steps count again) |

### Commands and output (round 2)

- `python spec/spec.py`: `ok: 113 tables, 1582 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2502 schema tests`; a second run left no new diff.
- Web (in `web/`): `pnpm typecheck` exit 0 ("✓ Types generated successfully"); `pnpm lint` exit 0; `pnpm format:check` exit 0; `pnpm test`: `Test Files 80 passed (80)`, `Tests 1125 passed (1125)`; `pnpm build`: "✓ Compiled successfully in 19.6s", exit 0.
- kdb (fresh `kdb up t20`, then `kdb all`, timeout 2700 s): `kdb summary: files=101 tests=11195 failed_files=1`. The one failure is `auth/session_check` #10 (the known stand-in gap: "sign-out: the session's refresh tokens went with it", have 1, want 0). `triggers/person_setup` 139/139. Every role file and the grants pin, run in that same pass:
  ```
  ok rls/01_grants.test.sql plan=35 ok=35
  ok rls/30_role_founder.test.sql plan=316 ok=316
  ok rls/31_role_business_head.test.sql plan=315 ok=315
  ok rls/32_role_digital_marketing_head.test.sql plan=321 ok=321
  ok rls/33_role_operations_head.test.sql plan=319 ok=319
  ok rls/34_role_sales_head.test.sql plan=317 ok=317
  ok rls/35_role_sales_exec.test.sql plan=318 ok=318
  ok rls/36_role_sales_ops.test.sql plan=319 ok=319
  ok rls/37_role_account_manager.test.sql plan=316 ok=316
  ok rls/38_role_team_lead.test.sql plan=329 ok=329
  ok rls/39_role_employee.test.sql plan=316 ok=316
  ok rls/40_role_hr.test.sql plan=322 ok=322
  ok rls/41_role_talent.test.sql plan=339 ok=339
  ok rls/42_role_finance.test.sql plan=315 ok=315
  ok rls/43_role_portal_admin.test.sql plan=323 ok=323
  ```
- `web/src/types/database.ts`: merged by git (union). The round 2 migration adds nothing to schema public (setup, private and alerts only, and one column comment), so I did not take the shared lock to regenerate it.
- No local e2e (CI runs it).

### Left

- L-3: `TODO(P5-T02)` (engine targets).
- L-4: a people-sheet row cap or a chunked apply is P1-T18's / the coordinator's call (above).
- QA I-2 (delegate copies of `setup.tell`), I-4 (a lead who exits), I-6 (`/handover` page) unchanged, as in round 1.
- Merge staged, not committed.

### git status --short (round 2)

```
M  .github/workflows/ci.yml
M  BUILD_PLAN.md
M  LOG.md
M  docs/04-roles-permissions.md
MM docs/05-data-model.generated.md
MM docs/06-role-data-sheets-and-kpis.generated.md
A  orchestration/reports/P1-T07-build.md
A  orchestration/reports/P1-T07-qa.md
A  orchestration/reports/P1-T07-security.md
 M orchestration/reports/P1-T20-build.md
A  scripts/README.md
A  scripts/smoke-exposed-schemas.mjs
A  scripts/smoke-exposed-schemas.test.mjs
MM spec/schema.json
MM spec/schema.sql
MM spec/spec.py
M  supabase/config.jsonc
M  supabase/functions/_shared/auth.ts
M  supabase/functions/_shared/render.test.ts
A  supabase/functions/_shared/sniff.ts
A  supabase/functions/attachment-check/deno.json
A  supabase/functions/attachment-check/handler.test.ts
A  supabase/functions/attachment-check/handler.ts
A  supabase/functions/attachment-check/index.ts
M  supabase/functions/digest/handler.test.ts
M  supabase/functions/digest/handler.ts
M  supabase/functions/digest/index.ts
M  supabase/functions/dispatch/handler.test.ts
M  supabase/functions/dispatch/handler.ts
M  supabase/functions/dispatch/index.ts
M  supabase/functions/import/handler.test.ts
M  supabase/functions/import/handler.ts
M  supabase/functions/import/index.ts
M  supabase/functions/revoke-sessions/handler.test.ts
M  supabase/functions/revoke-sessions/handler.ts
M  supabase/functions/revoke-sessions/index.ts
A  supabase/migrations/20261224200000_07_hardening.sql
A  supabase/migrations/20261224201000_07_cron_signature.sql
A  supabase/migrations/20261224202000_07_attachment_check.sql
A  supabase/migrations/20261224203000_07_write_grants.sql
A  supabase/migrations/20261224204000_07_delegation_split.sql
A  supabase/perf/92_reach_growth.sql
M  supabase/tests/access/01_requests.test.sql
M  supabase/tests/alerts/01_engine_shape.test.sql
M  supabase/tests/auth/ban_check.test.sql
M  supabase/tests/auth/session_check.test.sql
M  supabase/tests/delivery/01_cron.test.sql
M  supabase/tests/imports/imports.test.sql
M  supabase/tests/rls/01_grants.test.sql
M  supabase/tests/rls/10_org.test.sql
M  supabase/tests/rls/15_work.test.sql
M  supabase/tests/rls/16_agency.test.sql
M  supabase/tests/rls/20_management.test.sql
M  supabase/tests/rls/21_people.test.sql
M  supabase/tests/rls/22_collab.test.sql
M  supabase/tests/rls/23_platform.test.sql
MM supabase/tests/rls/27_column_guards.test.sql
A  supabase/tests/rls/30_role_founder.test.sql
A  supabase/tests/rls/31_role_business_head.test.sql
A  supabase/tests/rls/32_role_digital_marketing_head.test.sql
A  supabase/tests/rls/33_role_operations_head.test.sql
A  supabase/tests/rls/34_role_sales_head.test.sql
A  supabase/tests/rls/35_role_sales_exec.test.sql
A  supabase/tests/rls/36_role_sales_ops.test.sql
A  supabase/tests/rls/37_role_account_manager.test.sql
A  supabase/tests/rls/38_role_team_lead.test.sql
A  supabase/tests/rls/39_role_employee.test.sql
AM supabase/tests/rls/40_role_hr.test.sql
A  supabase/tests/rls/41_role_talent.test.sql
A  supabase/tests/rls/42_role_finance.test.sql
AM supabase/tests/rls/43_role_portal_admin.test.sql
M  supabase/tests/schema/00_spec_columns.test.sql
M  supabase/tests/threads/01_shape.test.sql
M  supabase/tests/threads/06_attachments_realtime.test.sql
M  supabase/tests/threads/09_sessions.test.sql
A  supabase/tests/threads/12_attachment_check.test.sql
 M supabase/tests/triggers/person_setup.test.sql
M  supabase/tests/triggers/qa_p1t14_probes.test.sql
A  supabase/tests/triggers/t07_attach_and_config.test.sql
M  templates/import/README.md
M  web/src/app/(app)/admin/imports/_lib/import-api.test.ts
M  web/src/app/(app)/admin/imports/_lib/import-api.ts
 M web/src/app/(app)/admin/role-profiles/_components/RoleProfileEditor.tsx
 M web/src/app/(app)/admin/role-profiles/_lib/profile.test.ts
 M web/src/app/(app)/admin/role-profiles/_lib/profile.ts
 M web/src/app/(app)/admin/role-profiles/actions.test.ts
 M web/src/app/(app)/admin/role-profiles/page.test.tsx
M  web/src/components/threads/data.ts
A  web/src/components/threads/sniff-parity.test.ts
A  web/src/components/threads/upload-check.test.ts
M  web/src/lib/auth/require-me.test.ts
A  web/src/lib/supabase/config-schemas.test.ts
M  web/src/types/database.ts
?? supabase/migrations/20261224300200_06_triggers_people_r2.sql
```
(`M ` / `A ` in the first column: the staged p1-foundation merge; second column: round 1 and round 2 work.)

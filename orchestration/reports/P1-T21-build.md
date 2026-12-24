# P1-T21 build report: the New joiner side panel (docs/09 §8, F27)

Builder: db-engineer + frontend-engineer. Worktree `admin_panel-p1-t21`, branch p1-t21 (on p1-t20 head ddd9fad). Not committed.

## Changed files

New (inside the row's write paths):
- `supabase/migrations/20261224400000_06_triggers_joiners.sql`: the joiner_setups triggers (guard, private-step strip, live checks), the panel RPCs (`joiner_email_check`, `joiner_setup_checks`, `joiner_scope_options`, `create_joiner`, `decide_setup_request`), `setup.apply_request()`, `setup.tell_request()` and helpers in the owner-only `setup` schema.
- `supabase/migrations/20261224400100_09_alert_rules_joiners.sql`: `alerts.registry_joiners()`, `alerts.rule_setup_request_pending`, `alerts.rule_joiner_setup_stale` (P1-T13 engine pattern).
- `supabase/tests/triggers/joiner_setup.test.sql`: 80 assertions.
- `web/src/app/(app)/people/_components/`:
  - `JoinerSetupPanel.tsx` (client panel, 8 steps), `JoinerSetupPanel.Progress.tsx` (after Create), `JoinerSetupPanel.schema.ts`, `JoinerSetupPanel.actions.ts`, `JoinerSetupPanel.data.ts`, `JoinerSetupPanel.messages.ts`;
  - `JoinersTable.tsx`, `JoinersTable.data.ts`;
  - `SetupRequestCard.tsx` (card + `SetupRequestWindow`, the centred window), `SetupRequestCard.actions.ts`;
  - tests: `JoinerSetupPanel.test.tsx`, `JoinerSetupPanel.actions.test.ts`, `JoinersTable.test.tsx`, `SetupRequestCard.test.tsx` (29 tests).
- `web/e2e/f27-joiner-panel.spec.ts`: typechecked, linted and formatted only. Not run locally (speed rule 1); CI runs it.

Outside the listed write paths (needed; please confirm):
- `web/src/app/(app)/people/page.tsx` (new). There was no /people page yet (P4-T06 owns the directory). This minimal page holds the Joiners tab, "+ New joiner" (HR), the panel (`?joiner=<id>|new`) and the centred window (`?setup_request=<id>`), with empty, error and no-access states. P4-T06 can fold it into its page.
- `web/src/components/notifications/UpdateWindow.tsx`: 4 lines. An update whose `record_type` is `setup_request` shows the `SetupRequestCard`, so the approver decides from the bell, in the centred window.
- `web/src/types/database.ts`: regenerated in one lock period; the only change is the five new RPCs (+17 lines).
- pgTAP files that pinned behaviour this task changes, updated in the same round:
  - `alerts/01_engine_shape`, `alerts/07_rule_values`, `alerts/qa_p1t13_probes`: 13 running rules become 15.
  - `delivery/qa_p1t12_r3_probes`: the list of functions that insert notifications gains `setup.tell_request` (plan 67 -> 68; one new assertion that it is owner-only).
  - `triggers/audit.test.sql`: its draft update added only `emergency_contact`, which the strip now removes, so the update became a no-op with no audit row. It now also changes `designation`; the masking assertions are unchanged.

## What was done

**Security M1 (the hard requirement).** `setup.strip_private()` removes `personal_email`, `personal_phone`, `date_of_birth`, `emergency_contact` (and a `private` object) from `joiner_setups.draft` at any depth, in the BEFORE trigger `joiner_setups_20_rules`, for every writer (owner included), before the row is stored. So the table and the audit log never hold them (the audit log also masks draft). The panel keeps the private step in browser state only. The save schema has no such fields and is strict, so a save that carries one is refused. The private step is sent once, with Create; `setup.private_row()` accepts only those four keys (anything else, such as salary, is refused, 22023), validates them, and `create_joiner` writes them straight to `people_private` (pii, masked in audit). pgTAP pins it: after two HR saves, an owner save and Create, the draft has none of the keys or values, and no audit row anywhere holds any of the fictional values.

**joiner_setups guard** (`joiner_setups_10_guard`, API callers only): a sheet is filed as a draft with no person; `person_id` and `created_person_at` are Create's; status moves only draft -> cancelled here, with a reason of 1-300 characters; draft -> created only through `create_joiner`; a created or cancelled sheet changes only its Google Sheet columns (for P1-T22). The draft must be an object of at most 64 kB.

**Live checks** (`setup.joiner_checks`, stored in `checks` on every write of a draft, whatever the writer sent): domain allowed, email new (no person, no other draft, any case), Google account (warning, TODO(Q-41)), name, role (not Founder or Business Head), unit, department (Team Lead and Employee), manager (managing post, has access, not HR's own line), joining date (not past without a reason), employee code unique, code format KG-#### (warning, TODO(Q-41)), tools from settings, buddy has access, intro meeting not past (warning), requests (fit the role, the scope is the right kind, an approver exists). `{items, approvers, blocking}`. The panel also runs `joiner_email_check` as HR types the email.

**Create** (`public.create_joiner`, HR only, one transaction, re-checks first and refuses while any blocking check fails): the people row (onboarding; P1-T20's `setup.apply_role` then makes the steps, checklist, access check, new_joiner and welcome); `people_private`; one setup request per step-④ item, each to its approver (re-verified with `is_setup_approver`), who gets a `setup_request` notification whose record is the request; one checklist item per tool, owned as the tool says, due 1 working day before joining; a Google Workspace item only if the checklist has none (the seeded role profiles already have one); policy acknowledgements; the intro meeting (30 minutes, joiner, manager, buddy); then the sheet is marked created with the stripped draft.

**Setup requests.** `public.decide_setup_request(id, approve, note)`: only the request's approver, and only while `setup.approver_ok` still holds (worked out from the kind and scope, not from `approver_id` alone); pending only; a decline needs a note; at most 500 characters. Approval runs `setup.apply_request`, which applies exactly that change: department lead, unit head, oversight grant, brand Account Manager, brand membership or project membership. The approver's notification is marked done.

**Alerts** (P1-T13 engine): `setup_request_pending` (hourly; owner the approver; due after 1 working day of the approver; links `/people?setup_request=<id>`; escalates to the Business Head after 1 more working day; clears when decided). `joiner_setup_stale` (daily; owner the HR person who started the sheet while they have access, else HR; due from 10:00 IST on the day 2 working days before joining; links `/people?joiner=<id>`; clears on Create or cancel). The parameters already existed in `alerts.param_spec`.

**Web.**
- `JoinerSetupPanel`: a 560 px right-side panel (full screen on a phone), not modal; the Joiners list stays in view. It has an 8-step stepper (`aria-current="step"`) and autosaves 1.2 s after a change. One save runs at a time, so a new sheet is inserted once, and a save that raced a newer change saves again. After the first save the URL becomes `?joiner=<id>`, so a reload brings the draft back.
  - Step ①: the live email check and the display name filled in from the full name.
  - Step ②: the private step, with the banner "HR only. Never enter salary, bank, PAN or Aadhaar here." and a beforeunload warning while anything is typed.
  - Step ③: the role card, the suggested manager (department lead or unit head) and working days.
  - Step ④ (role-based): Team Lead "Make them the lead of <dept>" with today's lead shown; employee brands and projects with their role; AM brands with a handover note; DMH unit; Ops Head units or departments to oversee. Each item shows its approver.
  - Step ⑤: who makes the Google Sheet.
  - Step ⑥: daily update and capacity; "KPI targets: set later by the manager".
  - Step ⑦: intro meeting (IST), buddy, tools, policies, welcome note.
  - Step ⑧: a review of everything Create will do and all the checks. Create stays off while a save is pending or a blocking check is red, and says why. There is also a cancel with a reason.
- Progress view after Create: Google account item, signed in, the checklist (HR ticks), get-started n/m, approvals with the approver, the Google Sheet status, and a ThreadBadge on the person.
- `JoinersTable`: Name, role and department; Joining (red "Still a draft" within 2 days); Status (Draft, Created, Signed in, Set up); Checklist x/y with the next item and owner; Get started; Approvals waiting with the approver; Google Sheet; a thread badge.
- `SetupRequestCard` in the centred window (`/people?setup_request=`, and in the bell's update window): the ask, today's holder, HR's note, then Approve, or Decline with a note required; the database's refusal is shown as plain text.

## Decisions

1. **Create may make any role except Founder and Business Head** (docs/09 §8 step ③, the people_insert policy), while HR's direct people writes keep P1-T04b's guard_people rule (employee, sales executive, talent). The manager rule of guard_people is repeated in the `manager` check. Reach beyond the role is never given by Create; it becomes setup requests. **Needs security sign-off.**
2. The strip applies to **every writer**, not only API callers, so no path (an import or a later edge function) can put the private step in the draft.
3. `checks` are the database's: recomputed on every write of a draft; frozen from the move out of draft (after Create the email belongs to the new person, so a fresh check would read red).
4. A department-lead request applies only to a Team Lead, and a brand Account Manager request only to an Account Manager. The approval fails (22023) otherwise.
5. Sales executives have no setup_request kind for lead routing (spec), so step ④ says Sales Operations adds them after Create; nothing is stored.
6. The WhatsApp opt-in of step ① is not stored. The person turns it on in their own settings (consent is theirs). The panel says so.
7. Step ⑤ only records `sheet_setup_by`. The columns, the preview and the sheet itself are P1-T22's.
8. The welcome note is stored on the sheet; showing it at the first sign-in is not wired yet.
9. The intro meeting has no meet_url until the Calendar sync (P2).
10. `setup_request` notifications are written by `setup.tell_request`, not P1-T20's `setup.tell`, because they carry `record_type`/`record_id` (the bell opens the card). It is owner-only, pinned in `qa_p1t12_r3_probes`.
11. The destructive Button variant is not used (theme-contrast guard): Decline and Cancel are outline buttons.

## Commands run and real output

All pgTAP results below come from my private kdb (`kdb-t21`, stand-ins for auth, storage and realtime), not the shared stack. CI on the draft PR remains the gate.

`python spec/spec.py` (no spec change; `git status --short spec docs` is empty):
```
ok: 113 tables, 1581 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2501 schema tests
```

Affected files on kdb, after the pinned-test updates:
```
ok triggers/joiner_setup.test.sql plan=80 ok=80 not_ok=0 errors=0
ok alerts/01_engine_shape.test.sql plan=27 ok=27 not_ok=0 errors=0
ok alerts/07_rule_values.test.sql plan=44 ok=44 not_ok=0 errors=0
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199 not_ok=0 errors=0
ok triggers/audit.test.sql plan=90 ok=90 not_ok=0 errors=0
ok triggers/person_setup.test.sql plan=111 ok=111 not_ok=0 errors=0
kdb summary: files=6 tests=551 failed_files=0
```

The first `kdb all` found `delivery/qa_p1t12_r3_probes` #17 (the list of functions that insert notifications). It was fixed as listed above:
```
ok delivery/qa_p1t12_r3_probes.test.sql plan=68 ok=68 not_ok=0 errors=0
```

`kdb.sh up t21` (fresh) then `timeout 2700 kdb.sh all t21` on the final tree:
```
kdb kdb-t21 ready: 54 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t21
kdb summary: files=86 tests=6718 failed_files=1
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
```
The only failure is the known stand-in gap `auth/session_check.test.sql` #10.

Mutants (4, one line each, each run with `triggers/joiner_setup.test.sql` in the same transaction on kdb; all killed):
```
M1 strip off (new.draft := new.draft)                 -> not ok 6, 7, 11, 12, 15 (failed 5 of 80)
M2 blocking bypass (blocking > 99)                    -> not ok 34 "Create is blocked by red checks"
M3 approver check removed in decide_setup_request     -> not ok 65, 66, 68, 71 (failed 4 of 80)
M4 guard status rule off (if false)                   -> not ok 18 "only Create moves a draft to created"
```
Under M1 the audit assertions still pass, because audit masks draft on its own (P1-T05). The draft assertions catch the strip.

Smoke probe before the tests: as HR, a TL draft with the private step pushed in, Create, and the BH approval. Draft kept only `requests` and `designation`. The person, 9 steps, tool items, the meeting, the pending department_lead request and the notification were all made. 0 audit rows held a private value. After approval the social_media lead was the new person.

Shared stack: one lock period (`dblock take` -> `supabase db reset` from this worktree, which ended "Finished supabase db reset on branch p1-t21." -> `supabase gen types typescript --local` -> `release`, status `free`). The `database.ts` diff is +17 lines: the five new RPCs.

Web (`pnpm <gate>` in web/, final tree):
```
typecheck exit 0
lint exit 0
format:check exit 0   (All matched files use Prettier code style!)
test exit 0           (Test Files 81 passed (81); Tests 1136 passed (1136))
build exit 0          (Compiled successfully; route /people listed)
```
An earlier `pnpm test` failed `theme-contrast.test.ts` "keep the destructive Button variant unused". Decline and Cancel now use the outline variant, and the test passes.

e2e: `web/e2e/f27-joiner-panel.spec.ts` typechecked, linted and formatted. Not run (speed rule 1).

`kdb.sh down t21`: `removed kdb-t21`.

## Acceptance criteria

- HR creates a Team Lead joiner in the panel: the panel, the 8 steps and Create were built. Covered by e2e (CI), unit tests and pgTAP (`create`).
- The draft survives a reload: autosave plus `?joiner=<id>`, and `loadJoinerSheet` reloads the form. Covered by e2e (CI).
- Create is blocked until the checks pass: in the UI (button off, with the reason; unit test) and in the database (22023; pgTAP; M2 killed).
- After Create, everything listed exists: the person, private row, checklist (with tool items), get-started steps, intro meeting and a department-lead request to the BH. Covered by pgTAP and e2e.
- The BH approves from the centred window and the lead changes: pgTAP (`decide`) and e2e step 2 (CI).
- The private step is never in `joiner_setups.draft` and never in the audit log: pgTAP M1 assertions after the saves and after Create; M1 mutant killed; also asserted in e2e.

## git status --short

```
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/delivery/qa_p1t12_r3_probes.test.sql
 M supabase/tests/triggers/audit.test.sql
 M web/src/components/notifications/UpdateWindow.tsx
 M web/src/types/database.ts
?? orchestration/reports/P1-T21-build.md
?? supabase/migrations/20261224400000_06_triggers_joiners.sql
?? supabase/migrations/20261224400100_09_alert_rules_joiners.sql
?? supabase/tests/triggers/joiner_setup.test.sql
?? web/e2e/f27-joiner-panel.spec.ts
?? web/src/app/(app)/people/
```

## TODO(Q-xx) defaults used

- TODO(Q-41): no Google directory check. The `google_account` check is a warning, and Create adds "Confirm the Google Workspace account exists (IT asked)" for the Portal Admin, unless the role profile's checklist already has a Google Workspace item.
- TODO(Q-41): employee code format `KG-####` is a warning only.
- Q-42 (sheet defaults): step ⑤ records who makes the sheet; the rest is P1-T22's.

## Left for review or later

- The e2e spec was not run locally (speed rule 1). CI runs it.
- ⌘K "New joiner" is not added (the command palette is outside the write paths).
- The capacity field in step ⑥ starts at 20, not the role profile's value. The people trigger (P1-T20) applies the role default when 20 and true are sent.
- The /people page is a stand-in until P4-T06.

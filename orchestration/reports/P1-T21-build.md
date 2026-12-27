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

## Round 2

Inputs: `orchestration/reports/P1-T21-security.md` (H-1, M-1, L-1..L-4) and `P1-T21-qa.md` (D-1, D-2, L-1..L-8, R2-1, R2-2, R2-S1), and the user decision on H-1, "approval first". Head 3aad4ae (p1-foundation with P1-T07, P1-T04q and P1-T20 merged). Nothing is committed.

### What changed

**Schema (G-03).** `spec/spec.py`: `joiner_setup_status` gains `submitted`; `joiner_setups` gains `approver_id`, `submitted_at`, `decided_at` (@sys) and `decision_note` (@bh/founder). `python spec/spec.py` regenerated docs/05, docs/06, spec/schema.json, spec/schema.sql and 00_spec_columns. There are two new migrations, sorted after P1-T20's. Each `create or replace` was diffed against the latest body first.
- `20261224400200_06_joiner_approval_columns.sql`: the enum value, the 4 columns, FK and index, comments, `grant select` on the 4 columns, and `joiner_setups_public` with the 4 columns appended. `draft` stays the only hidden column, so 03_policy_shape_t04's list of 35 is unchanged.
- `20261224400300_06_triggers_joiners_r2.sql`: everything else.

**H-1, approval first (user decision).**
- `create_joiner` stays HR only, and HR can never pick Founder or Business Head. For `employee`, `sales_exec` and `talent` (`setup.direct_roles()`) it creates the person at once, as in round 1.
- For any other role it creates nothing. It refuses a non-empty private step (22023), sets the sheet to `submitted` with `approver_id`, and returns null. The approver is the Business Head; the Founder approves when there is no Business Head, or when the joiner is a unit-level post (DMH, OH, or a `unit_head` request). The approver and their approvals delegates are told: kind `setup_request`, record `joiner_setup`, link `/people?joiner_approval=<id>`.
- A submitted sheet is frozen for the API. HR can only cancel it, with a reason; that also closes the approver's notifications.
- `joiner_sheet_review(id)` gives the approver the whole sheet, the open checks and `can_decide`. The private step is never stored, so it is never in the review. HR, the Founder, the Business Head and the approver's delegate can read it; the Portal Admin and anyone else get null.
- `decide_joiner_setup(id, approve, note)`:
  - Who can decide: the approver, or their `approvals` delegate. Never the Portal Admin, and never the HR person who sent the sheet. The Founder cannot decide a sheet the Business Head owns.
  - A decline needs a note. The sheet goes back to HR as a draft with the note, and HR gets an `access_decided` notification.
  - An approval re-runs the checks, then calls `setup.make_person` in one transaction. That creates: the person, an empty people_private row, the checklist, the steps, the tool and policy items, the intro meeting, and the setup requests. Every request whose approver is the sheet's approver is inserted as `approved` ("Approved with the joiner sheet") and applied. HR is told "Approved: <name> is in Kiganto OS. Add their private details".
- `make_person` raises 22023 if a `department_lead` or `unit_head` request would stay pending. So a TL or DMH person never exists with a pending post. That is how "TL and DMH get lead or unit reach only once approved" holds; a pending request gives no reach because no TL or DMH person exists until the approval.
  - Pinned in joiner_setup.test.sql: no person and no request while the sheet is submitted; `can_lead_department` is true only after approval; a `make_person` without the approver raises.
  - `private.department_ids` and `unit_ids` are not changed (md5-pinned in 90_perf, with mirrored inverses).
- `save_joiner_private(id, private)`, HR only, works on a created sheet. It upserts people_private, never the sheet: empty fields keep what is there, and a fifth key such as salary, bank, PAN or Aadhaar gives 22023. `joiner_private_status(id)` returns booleans only.

**M-1.** `setup.strip_private` is now an allowlist at every depth:
- Top level: only the 13 panel keys (`setup.draft_keys()`, the same as the web's DRAFT_KEYS), with plain values.
- `requests[]`: objects only, each keeping only `kind`, `scope_id`, `role_on_brand` and `note`.
- `working_days[]`: numbers or strings only.
- Tested with the probe variants: Personal_Email, personalEmail, dob, PERSONAL_PHONE, `" personal_email "`, `notes{"date_of_birth "}`, `designation{personal_phone}`, `working_days[{dob}]`, `requests[].Emergency_Contact`, `requests[].extra`, and a request that is a bare string. None are kept, and no audit row holds them.

**Security L-1.** A draft insert, or a change of `work_email`, on a domain that is not allowed gives 22023 ("…saved once the domain check is green"). The address is never stored or audited. The panel keeps it in the browser: the save waits with "Not saved: the work email needs an allowed domain" and goes once the live check is green.

**Security L-2, L-3, L-4, QA L-2.** HR's direct setup-request insert is checked by `private.check_setup_request`, a definer function called from the invoker trigger `setup_requests_30_rules` (API writers only, like the other guards):
- the person is here;
- the person is not the requester or the caller (42501);
- the kind fits the person's role, for every kind (22023);
- a `department_lead` request names the person's own department (22023);
- `setup.approver_ok` accepts the approver (42501). The approver is never the Portal Admin, never the requester and never the person; for `project_member` the owner counts only when not the Portal Admin and not the requester, else the department's Team Lead.

`setup.apply_request` checks the role fit again for every writer before any request takes effect. `decide_setup_request` refuses the Portal Admin, the person and the requester.

**QA D-1.** `setup.tell_decider` notifies the approver and copies their `access.delegates_of(approver, 'approvals')` with `on_behalf_of`. That list never includes the Portal Admin.
- Not `threads.notify`: its `person_sees` check drops the Business Head for `joiner_setup` records, which only HR may read as content.
- A delegate with `delegated_to_me(approver, 'approvals')` may decide a setup request or a sheet. The Portal Admin, the requester and the subject never can. A delegate's decision note says "(Decided by X for Y)", and every copy is marked done.
- `setup_request_card(id)` is the window's read. It shows names only of brands and projects the viewer can see, and `can_decide` as the decision RPC computes it.
- The Portal Admin exclusion is in the callers (P1-T07 r3 made `delegated_to_me` the raw predicate again).

**QA L-1.** `make_person` takes capacity and the daily update from `role_profiles` when the draft has none. The panel sets both from the profile when the role is picked (`loadPanelOptions` reads `role_profiles`).

**QA L-6.** A role change withdraws the pending requests that no longer fit: status `withdrawn`, decided_at set, a note, and their notifications closed (`setup.withdraw_unfit_requests`, called from `apply_role`'s change branch). Approving a withdrawn request or one that does not fit gives 22023. The role check covers `unit_head` and `scope_grant` too.

**QA L-7.** "Set as department lead" and "Set as head of the … unit" are ticked when the request is applied. "Policies assigned" is ticked when the policy rows are made.

**R2-S1.** `apply_role` treats a change as a correction only if the person is still a joiner (not signed in, before day one) *and* has nothing to hand over (`setup.nothing_to_hand_over`: no open work, no post, nobody reporting to them). The body is P1-T20 r2's, copied verbatim, with two lines marked "P1-T21 r2". Test: Jai, who is on brands, with joined_on moved 30 days ahead, still gets role_changed and the manager's handover prompt.

**R2-2.** Test: a joiner who signed in before day one gets role_changed, and the manager gets the handover prompt.

**R2-1.** The Joiners tab and the progress view leave out checklist items with the prefix "Not needed after the role change: " (`countedItems`).

**Alerts.** `joiner_setup_stale` covers submitted sheets too. They are owned by the approver (else the Business Head, else the Founder), with the title "Joiner sheet waiting for approval: …" and the link `joiner_approval=`.

**Web.**
- Panel:
  - For an approval role, Create reads "Send for approval", with the approver's name.
  - The private step shows a note instead of inputs for an approval role, and Create is blocked while private text is typed.
  - A submitted sheet shows "Sent to X for approval", frozen, with Cancel.
  - A declined draft shows the approver's note.
  - The progress view has a Private details form (`save_joiner_private`; it shows only which fields are filled).
- QA D-2: "Save and close" and ✕ wait for a running save, save what is pending, and use `window.confirm` before losing typed private details or an unsavable draft.
- QA L-2: changing the department in step ③ replaces the lead request.
- QA L-3: the review and the Google Sheet step now say the sheet choice is only noted (making the sheet is P1-T22), and that the welcome note is kept but not shown yet.
- New `JoinerApprovalCard.tsx`, `JoinerApproval.actions.ts`, `JoinerApprovalWindow`:
  - `?joiner_approval=<id>` on /people, for any signed-in person; the RPC decides who sees it;
  - inside the UpdateWindow when the record_type is `joiner_setup`;
  - "Approve and create" is off while a check is red;
  - a decline needs a note.
- `SetupRequestCard` reads `setup_request_card`, shows "For X, whom you cover." and a withdrawn status.
- The Joiners tab shows "Waiting for approval".
- `lib/enums.ts` gives `joiner_setup_status.submitted` the tone `info`. This is a type error otherwise.
- QA L-4: a ⌘K "Actions" group with "New joiner" (`/people?joiner=new`) for HR only (`paletteActions`).

**e2e (`web/e2e/f27-joiner-panel.spec.ts`, rewritten; written, typechecked, linted and formatted, not run locally per speed rule 1):**
- HR fills every step for a Team Lead. A home-domain email is held and never stored (L-1).
- After a reload every saved field is back (L-8): person, job, working days, lead request, sheet choice, daily update and capacity, tool, intro meeting, added policy, welcome note.
- Create is off without a manager. Then "Send for approval": submitted, BH approver, no person, and a notification linking `joiner_approval=`.
- The BH approves in the centred window "Approve a new joiner". Then the person (code, capacity 15), the people_private row, the Laptop item, the steps, the meeting, the department_lead request approved by the BH, and the desk's lead all exist.
- HR adds the private step in the progress view. people_private holds it; no draft or audit row does.

### Files other tasks pin, changed (and why)
- `supabase/tests/delivery/qa_p1t12_r3_probes.test.sql` (#17): setup's owner-only notifier list is now `digest_claim,notify,send_update_reminders,tell,tell_decider` (`tell_request` is dropped), and the owner-only assertion names `setup.tell_decider(uuid, text, text, text, text, text, uuid, uuid[])`. Plan unchanged (68).
- `supabase/tests/triggers/audit.test.sql`: the joiner fixture email is now `test.joiner@kigantoglobal.test` (L-1 refuses a domain that is not allowed).
- `supabase/tests/rls/27_column_guards.test.sql` #88 (P1-T04b): each probe request now fits its person's role (department_lead: TL 09 on social_media; unit_head: DMH 03 on studio; brand_account_manager: AM 08 on b..02; brand_member: employee 10). The expected string is unchanged.
- `supabase/tests/triggers/joiner_setup.test.sql` (mine): rewritten. Plan 164.

### Outside the write paths (stated per G-01)
- `web/src/components/layout/CommandPalette.tsx`, `AppShell.tsx` and `CommandPalette.test.tsx`: QA L-4, the ⌘K "New joiner" entry for HR.
- `web/src/lib/enums.ts`: one tone line for the new enum value.
- `web/src/components/notifications/UpdateWindow.tsx`: the joiner approval card (it was already edited in round 1 for the setup request card).
- `web/src/types/database.ts`: regenerated.

### Left to P5-T02 (as the coordinator said)
QA L-5 (a thread badge on drafts), security I-2, and showing the welcome note at first sign-in.

### Commands and results

```
python spec/spec.py
ok: 113 tables, 1586 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2506 schema tests
(a second run leaves the same diff: no further change)

kdb test (kdb-t21, fresh up: "kdb kdb-t21 ready: 64 migrations")
ok rls/21_people.test.sql        plan=83  ok=83
ok rls/24_security_r2.test.sql   plan=115 ok=115
ok triggers/joiner_setup.test.sql plan=164 ok=164
ok rls/27_column_guards.test.sql plan=103 ok=103
ok rls/01_grants.test.sql        plan=35  ok=35
ok rls/90_perf.test.sql          plan=53  ok=53
rls/30..43 (P1-T07 role files), run explicitly:
ok 30_role_founder 316/316, 31_role_business_head 315/315, 32_role_digital_marketing_head 321/321,
   33_role_operations_head 319/319, 34_role_sales_head 317/317, 35_role_sales_exec 318/318,
   36_role_sales_ops 319/319, 37_role_account_manager 316/316, 38_role_team_lead 329/329,
   39_role_employee 316/316, 40_role_hr 322/322, 41_role_talent 339/339, 42_role_finance 315/315,
   43_role_portal_admin 323/323
kdb summary: files=14 tests=4485 failed_files=0
```

The role files did not move, so they were not regenerated (t20gen not needed).

An earlier `kdb all` in this round failed rls/21_people and rls/24_security_r2. Their owner-written fixtures (a sales_exec with scope_grant or brand_member) were refused by the first version of the request rules, which ran for every writer. The rules now run for API writers only, like every other guard; `apply_request` still checks the role fit for every writer.

Mutants (4; each applied to kdb-t21, joiner_setup.test.sql run, then the original restored, and the file passed 164/164 again):
```
M1 every role direct (setup.direct_roles = all)      -> FAIL 43 not ok (38, 39, 54 "a unit head post goes to the Founder", ...)
M2 strip_private passes the draft through             -> FAIL 14 not ok (7 "M1: the private keys are removed", 8, 12, 13, 16, ...)
M3 no role fit on HR's direct request                 -> FAIL not ok 124 "L-2: oversight for an employee is refused (role fit)"
M4 no domain refusal on save                          -> FAIL not ok 34, 35, 36 (L-1)
```

Shared stack: one lock period. `dblock take`, then `supabase db reset` from this worktree ("Finished supabase db reset on branch p1-t21."), then `supabase gen types typescript --local`, then `release` (status `free`). The `database.ts` diff covers the 4 joiner_setups and view columns, the 2 new FKs, the 5 new RPCs (decide_joiner_setup, joiner_private_status, joiner_sheet_review, save_joiner_private, setup_request_card) and the enum value. The gen ran before `private.check_setup_request` was added; `private` is not in the types, so nothing changes.

Web (`pnpm <gate>` in web/, final tree):
```
typecheck exit 0
lint exit 0
format:check exit 0
test exit 0      Test Files 85 passed (85), Tests 1178 passed (1178)
build exit 0     ✓ Compiled successfully in 30.3s; ✓ Generating static pages (39/39)
```

Full run, fresh up, final tree (`kdb up t21` then `kdb all`, timeout 2700 s):
```
kdb kdb-t21 ready: 64 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t21
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=102 tests=11398 failed_files=1
```
auth/session_check #10 is the known kdb stand-in gap (no GoTrue sign-out in the private container). It failed the same way at this round's baseline on the merged head, before any round-2 change. Everything else passes, including rls/30–43, 01_grants, 90_perf, 03_policy_shape_t04 and 00_spec_columns.

`kdb.sh down t21` was run at the end. Nothing was committed or pushed.

### Open
- The e2e spec was not run locally (speed rule 1). CI runs it.
- TODO(Q-41) items from round 1 still stand (the Google directory check, the employee code format warning).
- The /people page is still a stand-in until P4-T06.

## Round 3

Input: "## Round 2 re-check" in `P1-T21-security.md` (R2-H1 High; the test gaps MD, MS, MPA; Info R2-S1). Probe: `scratchpad\t21s_r2d.sql`. The coordinator's decision was to fix both parts (a) and (b). The shared stack was not touched in this round; all database work ran on the private `kdb-t21`.

### R2-H1 fix
New migration `supabase/migrations/20261224400400_06_joiner_sender.sql`. Each function in it is round 2's latest body with only the lines marked "P1-T21 r3" changed.

**(a) No HR caller ever decides, in any capacity.**
- `decide_joiner_setup` and `decide_setup_request` refuse `my_role() in ('portal_admin', 'hr')` with 42501. That covers HR as the approver, as an approvals delegate, and as the project owner.
- `joiner_sheet_review.can_decide` and `setup_request_card.can_decide` are false for HR.
- `setup.approver_ok` never accepts an HR approver. A project owned by HR now goes to the department's Team Lead, whoever asked.
- `setup.sheet_approver_ok` never accepts an HR or Portal Admin approver.
- `setup.tell_decider` sends no decision copy to an HR delegate.

**(b) The sender is recorded and excluded.**
- `spec/spec.py` adds `joiner_setups.submitted_by: uuid fk:people @sys`, and `python spec/spec.py` was rerun.
- The migration adds the column, its FK and index, a comment and `grant select`, and appends the column to `joiner_setups_public`.
- `create_joiner` sets `submitted_by = me` when it sends a sheet. The guard keeps the column null on insert and frozen for API writers.
- The sender is excluded together with `created_by` in:
  - `decide_joiner_setup`;
  - `setup.sheet_approver_ok`;
  - `joiner_sheet_review.can_decide`;
  - `setup.requester_of`, which is now `coalesce(submitted_by, created_by, r.created_by)`;
  - the new `setup.senders_of(request)` (the starter, the sender and the inserter). `decide_setup_request` and `setup_request_card.can_decide` refuse anyone on that list.
- The approve and decline notices now go to the sender.

### Tests (`supabase/tests/triggers/joiner_setup.test.sql`, section "round 3", plan 164 to 187)
- **The probe's exact scenario.** A second HR person (…099) is the Business Head's approvals delegate, through an owner-written cover. HR1 (…011) starts a Portal Admin draft and HR2 sends it. Results:
  - the row records `created_by` 011 and `submitted_by` 099, and the API cannot clear `submitted_by` (42501);
  - the Business Head and their Ops Head delegate are told, but not HR2 and not the Portal Admin;
  - HR2's decision is refused (42501) and the window gives HR2 `can_decide` false;
  - no Portal Admin exists until the Business Head approves; then the sender is told.
- **MPA.** The Portal Admin, as the Business Head's approvals delegate, gets 42501 on `decide_joiner_setup`.
- **MS.** With an owner-written non-HR sender (the Ops Head delegate), that delegate's decision is refused and the window gives them `can_decide` false. With the Business Head as sender, `sheet_approver_ok` is false. Restoring HR2 as sender makes the Ops Head delegate `can_decide` true (control).
- **Part (a) for setup requests.** HR2, as the Account Manager's approvals delegate, gets no copy, is refused (42501), and the card gives `can_decide` false. An HR project owner is not the approver.
- **MD.** On a project owned by employee 10, `approver_ok(10, project_member, …, person 10)` is false and `approver_ok(10, …, person J1)` is true. So the owner approves other people joining, never their own request.

### Mutants (4, on kdb-t21; each applied, the file run, then the original restored. The file passed 187/187 afterwards.)
```
M1 R2-H1 revert (decide_joiner_setup: no HR exclusion, no submitted_by)  -> FAIL 6: 170 "R2-H1: HR2 ... cannot approve what HR2 sent", 172 "no Portal Admin was made", 174, ...
M2 MD  approver_ok: drop "a.id is distinct from p_person"                -> FAIL 1: 186 "MD: the project's owner approves others joining it, never their own request"
M3 MS  decide_joiner_setup: drop "or me is not distinct from js.submitted_by" -> FAIL 5: 174 "MS: whoever sent a sheet never decides it, as a delegate either", ...
M4 MPA decide_joiner_setup: Portal Admin not excluded                     -> FAIL 3: 173 "MPA: the Portal Admin, as the Business Head's approvals delegate, cannot decide a sheet", ...
```

### Info R2-S1 (noted, nothing to do)
An existing employee who has never signed in and has nothing to hand over is still treated as a correction when `joined_on` is moved forward. The effect is limited to which messages go out, and HR may only set base roles. As the reviewer judged, nothing changes here.

### Types
`web/src/types/database.ts` was **not** regenerated: the shared stack is held for the preview. The only change is the new `submitted_by` column on `joiner_setups` and `joiner_setups_public`. RPC signatures are unchanged, and the web does not read `submitted_by`, so typecheck passes without it. The coordinator regenerates the types after the preview.

### Round 3 commands and results

- `python spec/spec.py`: ok: 113 tables, 1587 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2507 schema tests.
- Web gates (`pnpm typecheck`, `lint`, `format:check`, `test`, `build` in `web/`): all exit 0. Vitest: 85 files and 1178 tests passed. The build compiled and generated 39/39 pages.
- `kdb.sh up t21` (fresh): ready, 65 migrations. `kdb.sh all t21` (timeout 2700 s): files=102 tests=11422 failed_files=1. The only failure is the known kdb gap `auth/session_check` #10 (refresh tokens on sign-out; the private container has no GoTrue). It is unrelated to this task and passes on the full stack and in CI.
- `supabase/tests/triggers/joiner_setup.test.sql`: 187/187.
- Shared stack untouched: no db reset, no gen types. Types need regenerating after the preview for `joiner_setups.submitted_by` and `joiner_setups_public.submitted_by`. No RPC signature changed, and the web does not read the new column.
- Not committed. `kdb.sh down t21` was run at the end.

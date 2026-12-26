# P1-T21 QA report: the New joiner side panel (docs/09 §8, F27), first review

QA: qa-tester. Worktree `admin_panel-p1-t21`, branch `p1-t21`, head fcad147 (PR #23). I changed nothing in the worktree except this report, and committed nothing. Scratch files (probe, mutants, a detached merge copy) stayed in the session scratchpad.

Read first: AGENT_RULES.md (speed rules), CLAUDE.md, the BUILD_PLAN row P1-T21, docs/09 §8, docs/02 F17 and F27, docs/04 §7, the spec rows (joiner_setups, setup_requests, the two alert rules), P1-T21-build.md, and the P1-T20 build, QA and security reports. I judged T21's own changes. P1-T20's open D-1 is not counted here.

## Verdict summary

T21's database work holds up against real behaviour:
- the private-step strip (security M1);
- the joiner_setups guard;
- the live checks;
- Create in one transaction;
- the decision RPC and `setup.apply_request`;
- both alerts.

All four of my mutants were killed. The full pgTAP suite on my kdb matches the builder's: only the known stand-in gap fails. Web gates and the spec check are clean.

The verdict is **FAIL** for three reasons:
1. **CI is red on fcad147** (run 51478432920). `supabase test db` fails `rls/40_role_hr` #286 and #289, and `rls/43_role_portal_admin` #316. CI runs the branch merged with p1-foundation, which now has P1-T07. The coordinator traced these failures to P1-T20, which is in its own fix round. The e2e step did not run, so the new f27-joiner-panel spec has no CI result yet.
2. **D-1 (Medium), a clash with P1-T17.** A setup request goes only to its approver. It never reaches the approver's delegate, and a delegate cannot decide it.
3. **D-2 (Medium).** "Save and close" and the ✕ throw away the last change if the 1.2 s autosave has not fired yet.

## Results

| Check | Result |
|---|---|
| `kdb.sh up t21q <worktree>` (fresh), then `timeout 2700 kdb.sh all t21q` | `kdb kdb-t21q ready: 54 migrations`; `kdb summary: files=86 tests=6718 failed_files=1`. The only failure is `FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1`, `not ok 10 - sign-out: the session's refresh tokens went with it` (the known stand-in gap). |
| The same tree merged with p1-foundation (P1-T07 included), on a fresh kdb, `all` | `kdb kdb-t21q ready: 59 migrations from .../t21q-merge`; `kdb summary: files=102 tests=11248 failed_files=3`. The failures are the same as CI: `rls/40_role_hr` 286 and 289 (`have: G42501 want: 1`), `rls/43_role_portal_admin` 316, and the session_check stand-in gap. Every T21 file and every other P1-T07 role file passes. |
| `python spec/spec.py` | `ok: 113 tables, 1581 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2501 schema tests`. `git status --short spec docs supabase/migrations web/src/types` is empty. |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (web/) | All exit 0. "All matched files use Prettier code style!" |
| `pnpm test` (web/, full) | `Test Files 81 passed (81)`, `Tests 1136 passed (1136)`, exit 0. |
| CI 51478432920 on fcad147 | Edge functions ✓; Web (lint, format, typecheck, unit tests, build) ✓; Spec check ✓. Database tests and e2e ✗: `Files=102, Tests=11248 ... Result: FAIL`. Failures: `rls/40_role_hr.test.sql Failed tests: 286, 289` ("QA B31 people: talent role -> employee", "QA B32 ... -> sales_exec") and `rls/43_role_portal_admin.test.sql Failed test: 316`. The e2e steps were skipped. |
| Mutants (4, on kdb; each mutant was run with `triggers/joiner_setup.test.sql` in one transaction, then rolled back) | All 4 killed (table below). After the mutants, `joiner_setup` and `audit` were re-run clean: `files=2 tests=170 failed_files=0`. |
| Behaviour probe (one rolled-back transaction on kdb) | See D-1, L-1, L-2 and Decision 1. |

All pgTAP, probe and mutant results come from my private kdb (`kdb-t21q`, with stand-ins for auth, storage and realtime). I ran no e2e locally (speed rule 1).

### Mutants (one line each; none overlaps the builder's four)

| Mutant | Result |
|---|---|
| M1 `setup.private_row` accepts any key (`if k not in (...)` → `if false`) | Killed: `not ok 37 - the private step takes only its four fields (never salary, bank, PAN or Aadhaar)`, plus 39 and 43 |
| M2 `decide_setup_request` skips the pending check | Killed: `not ok 72 - a decided request is not decided again` |
| M3 `setup.email_checks` ignores other drafts | Killed: `not ok 27 - live check: another draft has the email (any case)` |
| M4 `guard_joiner_setups`: a created or cancelled sheet is not frozen | Killed: `not ok 56 - a created sheet is not edited` |

## Acceptance criteria, checked against behaviour

| Criterion | Result | Evidence |
|---|---|---|
| HR creates a Team Lead joiner in the panel | Holds in the database; e2e pending in CI | pgTAP `create` (J1, a Team Lead) passes. The e2e spec covers the panel, but CI has not reached it (it stopped at pgTAP). |
| The draft survives a reload | Holds by code; e2e pending | The first save inserts the sheet and runs `history.replaceState(?joiner=<id>)`. `loadJoinerSheet` and `formFromRow` rebuild the form field by field. The e2e checks only the email and the name after the reload (L-8). |
| Create is blocked until the checks pass | Holds | The database re-checks inside `create_joiner` and refuses with 22023 (pgTAP J2; the builder's M2 was killed). In the UI, `createBlockedBy` keeps Create off while a save is pending or has failed, before the checks have run, while a blocking check is red, or while the private step is not valid, and it says why. |
| After Create: the person, the private row, the checklist with tool items, the get-started steps, the intro meeting, and a department-lead request to the BH | Holds | pgTAP 224-264 cover all of these. My probe P1 made a Team Lead, and Create returned the person; the pending department_lead request went to the BH (`...0002`) with a `setup_request` notification. |
| The BH approves from the centred window and the lead changes | Holds in the database; e2e pending | pgTAP `decide` covers the approver-only rule, the decline note, approval making the lead, and once only (my M2 was killed). `SetupRequestWindow` is a base-ui Dialog at 540 px with a light backdrop. The bell's UpdateWindow shows the same card. |
| Private fields are gone from the draft, and the private step is never kept in `joiner_setups.draft` | Holds | `setup.strip_private` runs in a BEFORE trigger for every writer, at any depth (pgTAP 105-136: nested keys and the owner too). The save schema is strict and has no private keys. `create_joiner` writes `people_private` from its argument only, and `private_row` accepts only the 4 keys (my M1 was killed). No audit row holds a private value (pgTAP 127, 130, 274). The private step stays in React state only: no localStorage or sessionStorage (grep). |

## Defects

### D-1 (Medium): setup requests skip delegation (P1-T17 composition)

`setup.tell_request` inserts the notification straight into `public.notifications`. It does not go through `threads.notify()`, which since P1-T17 sends a copy to each active delegate whose cover matches the kind. P1-T17's `access.cover_of` puts `setup_request` under **approvals** on purpose, and docs/02 F17 says "Approvals ... route to the delegate for the dates covered". On top of that, `decide_setup_request` requires `r.approver_id = me`.

My probe: the BH (02) delegates approvals to the DMH (03) for today. HR creates a Team Lead with a department_lead request. Results:
- Notifications for the request: only `a0000000-...0002`, with no `on_behalf_of` copy.
- The delegate deciding: `42501 You cannot decide this request`.

`setup_request_pending` escalates to the Business Head, who is the approver here, so while the BH is away the request just waits.

Fix:
- Send through `threads.notify('setup_request', 'access', array[approver], ..., 'setup_request', r.id, ...)`. `can_see_thread_record` already answers 'setup_request' through `can_see_setup_request_row`. This also drops `tell_request` from the "functions that insert notifications" pin.
- Let `decide_setup_request` accept a caller for whom `public.delegated_to_me(r.approver_id, 'approvals')` holds, besides the approver.
- If the coordinator decides setup approvals are not delegable, say so in LOG.md, and this drops to Low.

### D-2 (Medium): "Save and close" loses the last change

Autosave fires 1.2 s after the last change (`AUTOSAVE_MS`). "Save and close" and the ✕ are plain `<Link href="/people">`. The page then unmounts the panel, the effect cleanup clears the pending timer, and the change is never sent. Nothing flushes the save and nothing warns.

The usual path is to type the last field and click "Save and close" at once, so this loses data while the button says it saves. The typed private step is also lost without a warning on these in-app closes, because the `beforeunload` guard only covers a reload or closing the tab.

Fix: make "Save and close" and ✕ buttons that await a flush of `runSave` (and confirm when the private step has text), or flush on unmount.

### Lows

- **L-1: capacity starts at 20, not the role profile's value.** This is a defect against docs/09 §8 step ⑥ ("From the role profile"), and the field's hint says the same. The seeded profiles give the DMH, the Operations Head and the Head of Sales 10.
  - Probe P3: an Operations Head saved with 20 was created with `capacity_points_per_week = 10`, while the review said "On, 20 capacity points a week".
  - HR also cannot deliberately keep 20 for those roles, because P1-T20's trigger reads 20 as "not set".
  - Fix: load `role_profiles` (daily_update_required, capacity) into the panel options and prefill them when the role changes.
- **L-2: a department-lead request is not tied to the joiner's own department.**
  - `joiner_checks` only asks `scope_fits` (any department), and `apply_request` only checks the role. Probe P2: a Team Lead of Social media asked to lead `management`; the checks were green and Create filed it.
  - In the UI, a request made for department A stays in `form.requests` when HR then changes the department in step ③. It shows only in the review's Approvals line.
  - Fix: require `scope_id = js.department_id` for department_lead in the checks and in `apply_request`, and drop or replace the request when the department changes.
- **L-3: the review preview does not quite match what Create does.**
  - "Google Sheet: Made by HR on Create", but Create makes no sheet (P1-T22's job). It should say the sheet comes later.
  - The welcome note hint reads "Shown on their first sign-in", which is not wired (decision 8).
  - docs/09 §8 asks for the checklist with owners and due dates and the policies. The review gives a summary line and leaves policies out.
- **L-4: no ⌘K "New joiner".** docs/09 §8 names it as one of the three ways to open the panel. The command palette is outside T21's write paths, so this is a follow-up (Decision 2).
- **L-5: draft rows have no ThreadBadge.** In the Joiners table only rows that have a person show a badge. `joiner_setup` is a thread record type, and `joiner_setup_stale` raises on drafts (G-15: every record that can have threads shows a ThreadBadge).
- **L-6: pending setup requests survive a role change (P1-T20).** If the role changes before the decision:
  - approving department_lead or brand_account_manager fails with 22023;
  - `unit_head` and `scope_grant` have no role check in `apply_request`, so an approval would make a non-DMH a unit head.
  - Fix: withdraw pending requests that no longer fit the role (`request_kinds_for`) on a role change, or check the role in `apply_request` for every kind.
- **L-7: some checklist items stay open after the work is done.** The Team Lead's "Set as department lead" (owner BH) stays open after the approval applies it, and "Policies assigned" stays open after Create assigns them. Optional: tick them in `apply_request` and `create_joiner`.
- **L-8: e2e reload check.** After the reload the spec asserts only the work email and the full name. Adding the role, the department, the work-setup checkbox, the tool and the meeting time would pin the draft round trip.

## The builder's decisions 2 to 8, and what is left

| Item | View |
|---|---|
| 2 Strip for every writer | Agree. It is the safer rule, and pgTAP pins it for the owner too. |
| 3 Checks are the database's and frozen when the sheet leaves draft | Agree. Create re-checks inside its transaction anyway. |
| 4 Department lead only for a Team Lead, AM brand only for an AM | Agree. Extend it to every kind (L-6) and to the joiner's own department (L-2). |
| 5 Sales executive lead routing: nothing stored | Acceptable. The spec has no kind for it, and the panel says Sales Operations adds them. |
| 6 WhatsApp opt-in not stored | Agree (consent is the person's). docs/09 §8 step ① lists it, so record it as a deviation in LOG.md. |
| 7 Step ⑤ records only `sheet_setup_by` | Fine for T21 (P1-T22 owns the sheet), but the review text must not promise the sheet (L-3). |
| 8 Welcome note stored, not shown | Not a §8 defect: §8 step ⑦ only asks HR to enter it. The spec column says "shown on the person's first sign-in", so it needs a follow-up for the first-sign-in work (Decision 3). The panel hint should not say it is shown yet. |
| ⌘K missing | A small deviation against §8 (L-4): follow-up. |
| Capacity starts at 20 | A defect against §8 step ⑥ (L-1). |

Decision 1 (Create may make any role except the Founder and the Business Head) is for security. Probe P4: HR's direct `people` insert of a `portal_admin` is refused with `42501 people.role portal_admin: needs the Founder or the Business Head (docs/04 §7)`, but `create_joiner` makes one. That message cites docs/04 §7 for P1-T04b's rule, yet docs/04 §7 itself says "HR can create people and joiner sheets", and the `people_insert` policy allows every role except those two. Create therefore follows docs/09 §8 and the policy, but it widens HR's direct-write rule to HR peers, Finance, the Portal Admin and the heads.

## UI review

- **Panel.** It is an `aside` (complementary, labelled by its title), `sm:w-[560px]` on the right, and full screen on a phone. It is not modal, and the Joiners table stays in view. There are 8 steps with `aria-current="step"`, and the private step carries a lock icon.
- **Autosave.**
  - Saves fire 1.2 s after the last change, one at a time. A save that ran while something changed saves again, so a new sheet is inserted once.
  - The live email check runs 500 ms after typing.
  - The save states (waiting, saving, saved at a time, error, idle) sit in an `aria-live` span.
  - A save error keeps the typing and blocks Create. There is no retry button; the next change saves again.
  - A second draft with the same email hits the unique index (probe P5: 23505), which is shown as "Another joiner sheet already uses this email".
  - See D-2 for closing the panel.
- **States.**
  - Empty: "No joiners yet".
  - Error states for the list, the panel and the sheet.
  - "Not shared with you" when a sheet is missing.
  - A no-access body for a non-HR viewer.
  - Created sheets show the progress view.
  - Cancelled sheets show the reason.
  - The request card has loading, error and decided states.
- **Keyboard.** Every control is a native input, button or link, and the steps are buttons. Focus does not move into the panel when it opens, and Escape does not close it. That is acceptable for a non-modal panel; I note it but do not count it as a defect.
- **axe.** The e2e runs `expectNoAxeViolations` on the panel and on the request window. It has no CI result yet.

## Changed pinned tests and the audit change

None is weakened:
- `alerts/01_engine_shape`, `07_rule_values` and `qa_p1t13_probes`: the counts go from 13 to 15, and the exact registry string now lists both new rules with their buckets.
- `delivery/qa_p1t12_r3_probes`: the list of functions that insert notifications gains `tell_request`, with a new owner-only assertion (plan 67 → 68). If D-1 is fixed through `threads.notify`, this goes back to four names.
- `triggers/audit`: the draft update now also changes `designation`, so it is still a real change. Both masking assertions are unchanged (`[masked]`, `[masked, changed]`). The emergency contact it adds is now stripped, which T21's own M1 assertions pin.

## e2e isolation (f27-joiner-panel)

- **Own fixtures.** It uses its own HR (`e2e21000-...01`, unit shared) and its own department, "E2E21 desk" in Agency. The joiner email changes per run (`Date.now()` at module load; a retry gets a new worker, so a new email).
- **What stays after a run** (no delete on business tables, G-17):
  - the HR fixture, active and unlinked;
  - the desk, led by the last approved joiner;
  - one onboarding Team Lead per run under Chitra (DMH), plus a `new_joiner` notification to her;
  - the created sheet and the approved request;
  - on a failed attempt, a stray draft 10 days out (no stale alert).
- **Effect on other specs.** None of the specs I read asserts on these. f19's tiles compare against live SQL. `setup.holder('hr')` still picks the seeded HR, because the fixture has no `joined_on` and sorts last. The joiner joins in 10 days, so no joiner or setup alert fires during CI.
- **Parallel runs and retries.** `fullyParallel: true` runs this file beside the others, but it writes only its own department and people. On a retry the desk's lead is simply replaced at the next approval, so a retry is safe.

## Composition

- **P1-T20 `setup.apply_role`.**
  - Create's people insert runs apply_role. pgTAP shows the steps, the checklist and `new_joiner`.
  - Tool items come on top. The Google Workspace item is skipped because every role profile already has one.
  - The T20 people trigger turns capacity 20 into the role default (L-1).
  - A role change does not withdraw pending requests (L-6).
- **P1-T17.** The delegation clash is D-1.
- **P1-T07, checked on p1-foundation (detached copy, `git merge --no-commit p1-foundation`, clean auto-merge).**
  - The 59 migrations apply in order: T21's 2024400000 files come after T07's 20261224200000-204000.
  - T07's hardening lists `setup_requests` frozen and system columns. T21 writes `setup_requests` only through definer functions, so those rules do not touch it.
  - All 14 role files, `01_grants` (the generic pin on write grants and refusing policies) and `02/03_policy_shape` pass on the merged tree, apart from the three tests below.
  - The 43_role_portal_admin #316 diff is `notifications=1 person_setup_steps=7` beyond what the test expects. These are P1-T20's tables and rows (`setup.tell` and `add_steps`). `joiner_setups` and `setup_requests` do not appear. 40_role_hr #286 and #289 are P1-T20's O-11.
  - None of the failures comes from T21.

## Decisions needed

1. **Security: decision 1.** May Create make any role except the Founder and the Business Head (HR peers, Finance, the Portal Admin, the heads), when HR's direct writes keep employee, sales executive and talent?
2. **⌘K "New joiner".** A follow-up for whoever owns the command palette.
3. **Welcome note at first sign-in.** A follow-up (the spec column promises it).
4. **D-1.** Should setup approvals follow delegation (F17)? My recommendation is yes, and to fix it in this round.

FAIL

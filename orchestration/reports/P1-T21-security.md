# P1-T21 security review (first review): the New joiner side panel

Reviewer: security. Worktree `admin_panel-p1-t21`, branch p1-t21, head fcad147 (PR #23). Not committed.
Scope: T21's own changes. These are `20261224400000_06_triggers_joiners.sql`, `20261224400100_09_alert_rules_joiners.sql`, `web/src/app/(app)/people/**`, the 4 lines in `UpdateWindow.tsx`, and the pinned-test edits. P1-T20 is in its own fix round and is not judged here.
All database evidence comes from my private kdb `kdb-t21s` (stand-ins for auth, storage and realtime), not the shared stack. CI on the draft PR remains the merge gate.

## Verdict

One High: **H-1**, the builder's decision 1. I do not sign it off. There are also 1 Medium, 4 Lows and 3 Infos.

## Findings

### H-1 Create lets HR alone give post-holding roles; for TL and DMH the reach comes before the approval (decision 1 refused)

`public.create_joiner` is a definer function. It inserts into `people` as the owner, so `private.guard_people` is skipped (`current_user <> 'authenticated'`). The only role rule left is the `role` check: not Founder, not Business Head. Two existing controls reserve every role beyond employee, sales executive and talent to the Founder or the Business Head:
- P1-T04b's `guard_people`: "people.role %s: needs the Founder or the Business Head (docs/04 §7)";
- `set_person_role`: HR may set only employee, sales_exec or talent.

Create bypasses both. guard_people's manager rule for post holders ("the manager of a post holder is set by the Founder or the Business Head") is bypassed too.

Probe on kdb, as HR (`a…011`), in one rolled-back transaction:

```
create_joiner portal_admin | fda9528a-...     (person made, onboarding, has access)
create_joiner finance      | a2572493-...
create_joiner hr           | 8da892a2-...
create_joiner sales_head   | ec191bf2-...
direct HR people insert role finance | 42501 people.role finance: needs the Founder or the Business Head (docs/04 §7)
new PA audit rows          | 133
new HR people_private rows | 6
```

The decision says "reach beyond the role is never given by Create; it becomes setup requests". That does not hold for the Team Lead and the Digital Marketing Head:
- `private.department_ids` counts a Team Lead's home department, so `can_lead_department` holds.
- `private.unit_ids` / `work_unit_ids` count a DMH's home unit.

So a TL joiner placed in a department that already has a lead holds department-lead reach as soon as they can sign in. That reach covers the department's people, daily update content, reviews and leave decisions. It is there before the Business Head decides the `department_lead` request, and it stays if the BH declines it. A DMH placed in the Agency unit reaches the unit before the Founder decides `unit_head`.

```
team_lead joiner in social_media (lead is a…009), department_lead pending to the BH
new TL can_lead_department(social_media) | true          (before any decision)
new DMH (Agency, unit_head pending to the Founder) tasks visible | 16
```

(`person_has_access` is true for `onboarding`; the joiner is reachable once their Google account signs in.)

This contradicts docs/04 §7: "HR can create people and joiner sheets, but cannot by itself grant reach that belongs to others", with department lead approved by the BH and unit head by the Founder. It also reverses P1-T04b's explicit security decision. docs/09 §8 step ③/④ does let HR pick the role, and it lists Finance and Portal Admin as "reach comes from the role". That conflict between the docs is for the architect or the user, not something a builder decides silently.

Fix (one of these, then record it):
1. **Align with set_person_role.** Create makes only employee, sales_exec or talent. For any other role, Create needs a Founder or Business Head sign-off on the sheet, for example a role approval recorded on the sheet before Create, or Create run by the top. This needs a spec or QUESTIONS.md entry.
2. **Record an architect or user decision** that HR may create post-holding roles. Even then, the TL and DMH home reach must not count until the `department_lead` or `unit_head` request is approved, and Create must keep guard_people's post-holder manager rule.

Add pgTAP for whichever rule is chosen: a TL joiner has no `can_lead_department` before approval, and a Portal Admin, Finance or HR joiner cannot be made by HR alone.

### M-1 The private-step strip is a denylist of exact key names

`setup.strip_private` drops only the keys `personal_email`, `personal_phone`, `date_of_birth`, `emergency_contact` and `private`, compared case-sensitively. Probe, an HR insert via the API:

```
draft in : {"Personal_Email":"x1@…","personalEmail":"x2@…","dob":"1999-01-01","PERSONAL_PHONE":"+91 …",
            "requests":[{"kind":"brand_member",…,"Emergency_Contact":"Fict 22222"}],"notes":{"date_of_birth ":"1999-02-02"}}
draft out: every one of these keys and values kept
```

Exposure is limited, which is why this is Medium and not High:
- `draft` is readable only by HR (column grant plus `joiner_setups_hidden`);
- `draft` is masked in the audit log;
- the panel's save schema is strict, so the panel itself cannot send these keys.

But security M1 is a hard requirement. A key denylist fails open for any other writer: the API, a later import or an edge function. Fix: make the trigger an **allowlist**.
- Top level: the 13 `DRAFT_KEYS` the panel uses.
- Each element of `requests`: `kind`, `scope_id`, `role_on_brand`, `note`.
- Anything else is dropped, or refused with 22023.

Pin it with a case-variant or renamed key.

### L-1 A personal email typed as the work email is saved, audited unmasked and readable by the Founder and the BH

The autosave starts once `work_email` and `full_name` are filled, before the domain check. If HR types the joiner's personal address in the work-email field, it is stored in `joiner_setups.work_email`, which is granted to the Founder and the BH. It also goes into the audit log unmasked: the probe found 1 audit row holding `someone.home@gmail.test`. docs/04 §1 keeps personal contact from the Founder and the BH. Fix: refuse to store a draft whose work-email domain is not in `allowed_email_domains` (22023 in the trigger), and do not autosave until the live domain check is green.

### L-2 Setup requests can be filed directly for anyone, the requester included, and approval does not re-check the role

The `setup_requests_insert` policy (HR, pending) and `guard_setup_approver` let HR file a request for any existing person. The probe accepted a `scope_grant` for employee `a…010` and one for HR herself (`a…011`), both to the BH. `setup.apply_request` checks the role only for `department_lead` and `brand_account_manager`. `scope_grant` and `unit_head` apply to any role. An approver still has to say yes, so this is Low, but "exactly that one change" is looser than docs/09 §8 step ④. Fix: in `decide_setup_request` or `apply_request`, require that:
- the kind is in `setup.request_kinds_for(person.role)`;
- the person is not the request's `created_by`;
- if requests are meant only for joiners, `joiner_setup_id` is not null.

### L-3 The requester, or a Portal Admin, can be the approver through project ownership

For `project_member`, `approver_for` and `approver_ok` accept `projects.owner_id` whatever the owner's role. Probes, with fixture projects inserted as the owner:

```
approver_for(project_member, project owned by Portal Admin) = Portal Admin; approver_ok = true
HR-owned project: HR files a joiner's project_member request, then decide_setup_request as HR -> approved, member added
```

P1-T07 r2/r3 says the Portal Admin gets no project or brand reach, and never decides through delegated or granted reach. Ownership is a third path into that decision. Fix: in `approver_for`, `approver_ok` and `public.is_setup_approver`, exclude `role = 'portal_admin'` and the request's `created_by`. Then add one pgTAP for each.

### L-4 Test gap: the joiner's own-request exclusion is not pinned

Mutant MD (below) removed `a.id is distinct from p_person` from `setup.approver_ok`, and all 80 assertions still passed. The path is reachable: `is_setup_approver` does not exclude the person, so a request filed directly with the person as approver passes the insert guard. Add an assertion that the person named on a request cannot decide it.

### I-1 Delegations are not honoured (the safe side)

`decide_setup_request` requires `approver_id = me`. Probes:
- the BH's approvals delegate (Ops Head) gets `42501`;
- a Portal Admin delegate gets `42501`;
- the joiner gets `42501`;
- HR gets `42501`.

docs/02 F17 says approvals route to the delegate. That is a product gap, not a hole. If it is added later, it must use `access.delegates_of` / `delegated_to_me`, which exclude the Portal Admin (P1-T07 r3).

### I-2 `joiner_scope_options` gives HR every live brand and project name with its holder

docs/04 §3 gives HR no brand access. This is names only, which is in line with the "names" exposure docs/04 allows elsewhere. Accept it, or limit it to brands and projects of the joiner's planned department or unit.

### I-3 Server logs

- The web logs only `[joiners] <action>: <sqlstate>`.
- `private_row` errors carry fixed text, not the value.
- `people_private` has no check or not-null constraint that could emit "Failing row contains (…)".
- Postgres' default `log_parameter_max_length_on_error = 0` keeps RPC parameters out of the error log.

No finding. Keep that setting at 0 on the hosted project.

## What was checked and holds

- **M1 on the main path.**
  - The panel's private step lives only in React state (`useState`), with no localStorage, sessionStorage, URL or cookie, and a beforeunload warning.
  - Saves use a strict zod schema with no private fields.
  - `createJoiner` sends it once to `create_joiner`, where `setup.private_row` accepts only the 4 keys (salary is refused, 22023; pgTAP #37), validates them, and writes `people_private` (pii, masked in the audit log).
  - After Create, `draft` is the stripped one.
  - Reload reads `joiner_setups_public`, where the draft is HR only and stripped. The progress view never reads `people_private`.
  - The setup_request notification, the alert titles and bodies, and `checks` carry names, labels, dates and the email domain only.
- **Setup request decisions.**
  - Only `approver_id = me` and `approver_ok` recomputed from kind and scope can decide.
  - HR cannot change kind, scope, approver or status of a pending request; the probe got 42501 from the 05c guards and RLS.
  - A decided request is not reopened.
  - A decline needs a note.
  - Delegates, the Portal Admin, the joiner and HR are refused (I-1).
- **Definer functions** (catalog query on kdb, 25 functions):
  - every one has `search_path=public, pg_temp`;
  - there is no dynamic SQL; the only `execute` is `execute function` in trigger DDL;
  - identity always comes from `current_person_id()` / `my_role()`, never from a parameter;
  - the `setup.*`, `alerts.*` and guard functions are not executable by anon, authenticated or service_role;
  - `setup` schema usage is not granted to authenticated;
  - the 5 public RPCs are executable by authenticated and service_role, not anon. Each refuses unless the caller is HR, or the approver for `decide_setup_request`. service_role has no person, so it is refused too.
- **Tables.** T21 adds no table, column or policy. joiner_setups keeps its column-level SELECT (no `draft`), and HR-only INSERT and UPDATE policies. There is no delete policy. The status, person and freeze rules are in `joiner_setups_10_guard` (mutant ME was killed).
- **P1-T07, as the coordinator asked.**
  - The generic grants pin is unaffected: no table gains an INSERT or UPDATE grant, and no all-false policy is added. This branch predates P1-T07's `07_write_grants`, so CI on the merge is the check.
  - The Portal Admin cannot decide a setup request through a delegation or a grant (probe d2: 42501), but can through project ownership (L-3).
- **Web.**
  - No `service_role` anywhere in `web/src`; the only hit is an existing import test's denylist string.
  - Server actions validate with strict zod, run as the user, and leave decisions to the database.
  - Close links are the fixed `/people`; `?joiner=` and `?setup_request=` are UUID-checked; `router.replace` uses only an id from the database. No open redirect.
  - Errors pass only fixed or 22023/42501 database texts.
- **Duplicate-email and domain checks.**
  - `joiner_email_check` and `joiner_setup_checks` are HR only, and HR reads all people and sheets anyway.
  - `checks` holds only the result for that row's own email, readable by the Founder, the BH, and the manager after Create, who already read people.
  - No path tells any other role whether an email exists.

## Mutants (4, one line each; each ran in one transaction with `triggers/joiner_setup.test.sql`, which ends in `rollback`)

```
MA strip_private: arrays not recursed         ok=79 not_ok=1 | not ok 7 - M1: none of the private values is in the saved draft (nested included)   KILLED
MC private_row: key allowlist off             ok=77 not_ok=3 | not ok 37 (only its four fields), 39, 43                                         KILLED
MD approver_ok: joiner may decide own request ok=80 not_ok=0                                                                                     SURVIVED (L-4)
ME guard: created sheet not frozen            ok=79 not_ok=1 | not ok 56 - a created sheet is not edited                                         KILLED
```

After the mutants, a catalog check on `kdb-t21s` showed both function bodies intact (`strip_intact t, ok_intact t`). The full suite then ran on a fresh `up`.

## Commands and results

- `kdb.sh up t21s <worktree>`: `kdb kdb-t21s ready: 54 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t21`
- Probes `t21s_probe1..5.sql` (scratchpad): `kdb.sh psql t21s`, each one transaction ending in `rollback`. Their outputs are quoted above.
- Mutants: `t21s_mut.py` (scratchpad) on `kdb-t21s`, output above.
- Full suite on a fresh `up`: `timeout 2700 kdb.sh all t21s <worktree>`:

```
kdb kdb-t21s ready: 54 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t21
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=86 tests=6718 failed_files=1
```
The only failure is the known stand-in gap `auth/session_check` #10. Every other file passes, `triggers/joiner_setup` (80/80) included. This branch does not yet contain P1-T07, so the merged suite (rls/01_grants generic pin, rls/30..43) is CI's check.

- `kdb.sh down t21s`: `removed kdb-t21s`. No scratch container is left.

FAIL

---

## Round 2 re-check (combined security and QA) on b9bdb9f

Reviewer: security, combined re-check (speed rule 2). The head is **b9bdb9f**, which is eb1f9fa plus a 3-line e2e locator fix (`#create-blocked`). It changes no SQL and no app code, so the probes below, run on eb1f9fa's migrations, hold for b9bdb9f. Not committed.

Inputs:
- `P1-T21-build.md` "## Round 2";
- the user decision "approval first";
- migrations `20261224400200_06_joiner_approval_columns.sql` and `20261224400300_06_triggers_joiners_r2.sql`;
- the web changes;
- the three pinned test files.

All database evidence is from my private `kdb-t21s` (64 migrations). Probe scripts are in the scratchpad: `t21s_r2a.sql`, `t21s_r2b.sql`, `t21s_r2c.sql`, `t21s_r2d.sql` and `t21s_mut2.py`. Each one runs in one transaction that ends in `rollback`.

**CI on b9bdb9f:** run 51510122574, headSha b9bdb9f2709f19b3cab9fceea21c3415de2211f2, conclusion **success**. All four jobs passed: database tests and e2e 8m21s, web 2m33s, edge functions 24s, spec check 7s.

**kdb on a fresh up** (`kdb.sh up t21s` then `timeout 2700 kdb.sh all t21s`):
```
kdb kdb-t21s ready: 64 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t21
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=102 tests=11398 failed_files=1
```
The only failure is the known stand-in gap `auth/session_check` #10. `kdb.sh down t21s`: `removed kdb-t21s`.

### Security section

#### R2-H1 (High): "never the HR sender" checks the HR person who started the draft, not the one who sent it

`decide_joiner_setup`, `joiner_sheet_review.can_decide` and `setup.sheet_approver_ok` exclude `js.created_by`, the person whose insert first filed the draft. `setup.requester_of` uses the same column for setup requests. `create_joiner` does not record who sent the sheet. Any HR person may edit and send any draft. So an HR person who is the Business Head's approvals delegate can send a draft another HR person started, and then approve it.

Probe `t21s_r2d.sql`:
- a second HR (`…099`) becomes the Business Head's approvals delegate, through an owner-written cover, as the Business Head would set it before leave;
- HR1 (`…011`) starts a Portal Admin draft;
- HR2 sends it.

```
HR2 sends the HR1 draft                  | <null>                 (submitted)
submitted row                            | created_by Kavya T. | updated_by Second HR | submitted
HR2 (BH delegate) approves what HR2 sent | created
pa2 person                               | portal_admin
```

The result: one HR person creates a Portal Admin, or any other non-HR role, with no other person's approval. That is the H-1 outcome the user's decision ("never the HR sender") is meant to stop. The precondition is that the Business Head names an HR person as their approvals delegate; delegating approvals to HR during leave is a natural setup. HR cannot write that cover itself: P1-T17 allows HR only remarks-only covers.

Fix:
- Exclude the person who sent the sheet as well as `created_by`, in `decide_joiner_setup`, `sheet_approver_ok`, `joiner_sheet_review.can_decide` and `setup.requester_of`. `updated_by` at submission is the sender, because the guard freezes a submitted sheet to API writes, but a spec `submitted_by` (@sys) column is cleaner.
- Simpler still: refuse any HR caller as the decider of a joiner sheet, which also matches "never HR".
- Pin it with this scenario.

#### Test gaps: three of my four round-2 mutants survived

Each mutant ran in one transaction with `triggers/joiner_setup.test.sql` (164 assertions). A control run of the unchanged file gave 164/164.

```
MD  approver_ok: the person may approve (drop "a.id is distinct from p_person")      ok=164 not_ok=0  SURVIVED
MS  decide_joiner_setup: the sender may decide (drop "or me is not distinct from js.created_by")  ok=164  SURVIVED
MPA decide_joiner_setup: Portal Admin not excluded                                     ok=164 not_ok=0  SURVIVED
MM  make_person: a pending lead/unit post allowed                                      not ok 105  KILLED
```

- **MD, Low.** The coordinator asked whether the joiner-decides-own test kills MD. It does not.
  - #529 passes through `decide_setup_request`'s own `me = r.person_id` check.
  - #581 names employee 10 as approver of a `brand_member` request, which `approver_ok` refuses anyway, because 10 is neither the brand's AM nor a TL.
  - Isolate it: the person must hold the approver post themself, for example a `project_member` request for an employee who owns the project.
- **MS and MPA, Low.**
  - "HR, who sent it, cannot approve it" (#342) and "the Portal Admin cannot" (#348) pass because neither is the approver or a delegate.
  - No assertion makes the Portal Admin, or the sender, the Business Head's approvals delegate for a sheet.
  - The code does refuse the Portal Admin today: probe `PA delegate decides | 42501`. But nothing pins that, and MS hides R2-H1.

#### H-1 (round 1): fixed on every path tried, apart from R2-H1

Probe `t21s_r2a.sql`, as HR, for every role (people rows: 0 for every role until approval):

| Role | Create result | Status, approver |
|---|---|---|
| Account Manager, Sales Head, Sales Ops, Team Lead, HR, Finance, Portal Admin | null | submitted, the Business Head |
| DMH, Operations Head | null | submitted, the Founder |
| Founder, Business Head | 22023 "HR cannot add a Founder or a Business Head" | stays a draft |

Other paths:

| Path | Result |
|---|---|
| Direct `people` insert, role finance | 42501 "needs the Founder or the Business Head" |
| `set_person_role` employee to finance | 42501 |
| `joiner_setups` status submitted to created | 42501 |
| Status draft to submitted | 42501 |
| Set `approver_id` | 42501 |
| Edit a submitted sheet | 42501 |
| Private step sent with an approval role | 22023 |
| HR decides own submission | 42501 |
| Founder decides a Business Head sheet | 42501 |
| Department lead decides | 42501 |
| Portal Admin as the Business Head's approvals delegate decides | 42501 |
| Portal Admin as delegate: `joiner_sheet_review` | null |

- **No reach before approval.**
  - No TL or DMH person exists while the sheet waits: TL2 has 0 people and 0 requests before the decision.
  - `make_person` refuses to leave a department-lead or unit-head post pending (mutant MM killed by #105).
  - After approval, `can_lead_department` is true. The builder's pin of this is in `joiner_setup.test.sql`. `private.department_ids` and `unit_ids` are unchanged and md5-pinned in `90_perf`.
- **One transaction.**
  - Approval by the Business Head's Ops Head delegate created everything at once:
    - the person, `team_lead/onboarding`;
    - 1 `people_private` row (empty);
    - 8 checklist items and 9 steps;
    - the meeting;
    - `department_lead:approved:Approved with the joiner sheet`, applied (`is_lead t`);
    - the sheet `created`, with "(decided by Dev T. for Bharat T.)".
  - An approval whose checks turned red (a duplicated employee code) raised 22023. The sheet stayed `submitted` and no person was made.
  - Everything runs inside one plpgsql call, so any raise rolls all of it back.

#### M-1 and security L-1: fixed

Probe `t21s_r2c.sql`. The draft sent was every round-1 variant plus more:
- `Personal_Email`, `personalEmail`, `dob`, `PERSONAL_PHONE`, `" personal_email "`, `private{}`;
- `designation{personal_phone}`, `display_name[...]`;
- `working_days[1,{dob},[..]]`;
- `requests[{…Emergency_Contact, note{dob}}, "bare string", [{personal_email}]]`;
- `notes{"date_of_birth "}`.

The stored draft was `{"location": "Pune", "requests": [{"kind": "brand_member", "scope_id": "…"}], "working_days": [1]}`. Audit rows holding any of the values: 0.

The work email at `@gmail.test` was refused with 22023 on insert, and on update of an existing row. Audit rows holding it: 0.

#### Security L-2, L-3 and L-4 in behaviour; the builder's "API inserts only" decision

Probe `t21s_r2b.sql`, HR inserting setup requests directly:

| Request | Result |
|---|---|
| For herself | 42501 "Nobody files a setup request for themself" |
| `scope_grant` for an employee | 22023 role fit |
| Department lead on another department | 22023 |
| Founder named while a Business Head exists | 42501 |
| A TL's insert | 42501 |

Project owners and deciders:
- For a project owned by the Portal Admin, and for one owned by HR (the requester), `approver_of` gives the department's TL. `approver_ok` is false for the Portal Admin and false for HR.
- HR naming herself, or the Portal Admin, as approver: 42501.
- The person (emp 10) deciding: 42501. HR, the requester, deciding: 42501.
- The Portal Admin as the TL's delegate: card null, decide 42501.
- The DMH delegate: `can_decide true`, approved, with the note "fine (Decided by Chitra T. for Isha T.)".

**The decision is sound.** The rules check only API inserts, but `setup.apply_request` re-checks role fit, and the TL's own department, for every writer, before anything takes effect. An owner-written `unit_head` request for an employee, approved by the Founder, gave 22023 "no longer fits", and the employee did not become unit head.

The writers that skip the insert guard are owner code: `make_person`, which runs `joiner_checks` first, migrations and edge functions. The worst they can leave is a pending request that notifies its approver but can never be applied.

`private.check_setup_request` is executable by authenticated, but `private` is not an API schema: `config.jsonc` lists `public` and `graphql_public` only. It also returns nothing for anyone but HR.

#### QA D-1 notifier `setup.tell_decider`: owner-only, and it leaks nothing

- **Not executable** by authenticated, anon or service_role (catalog check; pinned in `qa_p1t12_r3_probes` #17).
- Every one of the 59 `setup.*` functions is non-executable by authenticated. All new functions pin `search_path=public, pg_temp`, with no dynamic SQL. Identity always comes from `current_person_id()`.
- **Recipients:**
  - the approver;
  - their `access.delegates_of(approver, cover_of(kind))`, which never names the Portal Admin (P1-T07);
  - never the caller, the person or the requester (`p_not`).
- **Probe:** after an owner-written Business Head to Portal Admin approvals cover, the notifications for a new sheet went only to the Business Head, plus a copy to the Ops Head delegate with `on_behalf_of` set to the Business Head. The Portal Admin got none.
- **Content:** the joiner's name, the role label, the joining date and the sender's name. No private value, no work email, no note.
- **Why not `threads.notify`:** its read check would drop the Business Head for HR-only `joiner_setup` records. That is a fair reason. The delegate reads the sheet only through `joiner_sheet_review`, which returns null for the Portal Admin and for anyone who is not HR, the Founder, the Business Head, the approver or their delegate.

#### Grants pin and other checks

- No new table. The 4 new `joiner_setups` columns are SELECT-granted only; the guard refuses API writes to them, and they are set by definer functions.
- INSERT and UPDATE grants are unchanged, so P1-T07's generic pin is unaffected; `rls/01_grants` is green in kdb and CI.
- `save_joiner_private` is HR only and for created sheets only; a fifth key gives 22023. `joiner_private_status` returns booleans only.
- `joiner_sheet_review` now shows draft fields to the Founder, the Business Head and the delegate. That is acceptable, because the allowlist means the draft can no longer hold the private step.

#### The three pinned files: none is weakened

- **`qa_p1t12_r3_probes` #17.** It still pins the exact list of functions that insert notifications, now with `tell_decider` instead of `tell_request`, and asserts the new function is owner-only. The plan is unchanged.
- **`triggers/audit`.** Only the fixture's email domain changed, which L-1 requires. It still asserts that `draft` is `[masked]` and that the other columns are kept.
- **`rls/27` #88.**
  - The expected string is unchanged.
  - Each probe request now fits its person's role, which L-2 requires.
  - The 42501 refusals still test the approver rule (HR as department-lead approver, the Business Head as unit-head approver, the Portal Admin as brand-member approver), not a role-fit side effect, which would give 22023.

### QA section

| Item | Result |
|---|---|
| D-1 delegation | Fixed (probes above): delegates get copies with `on_behalf_of`, may decide requests and sheets, and the note records "decided by X for Y". Never the Portal Admin. |
| D-2 Save and close | Fixed in code. `close()` waits for a running save, then saves pending changes. It confirms before losing typed private details, or a draft that cannot be saved. The e2e passed in CI. |
| L-1 capacity | Fixed. `make_person` falls back to `role_profiles`, and the panel prefills it; pgTAP #407 and #514. |
| L-2 department-lead scope | Fixed (probe, and #300 and #577). |
| L-3 review wording | The text now says the sheet choice is only noted and the welcome note is not shown yet. Checked in code only. |
| L-4 ⌘K "New joiner" | Added for HR (`paletteActions`). |
| L-5 thread badge on drafts | Left to P5-T02, as the coordinator said. |
| L-6 role change | Fixed. Pending requests that no longer fit are withdrawn and their notifications closed; #635 to #639. |
| L-7 checklist ticks | Fixed (#435; probe: TL2's items). |
| L-8 e2e reload | The rewritten spec checks every saved field after a reload; it passed in CI. |
| P1-T20 R2-S1 | Fixed with `setup.nothing_to_hand_over` (#647). Info: an existing employee who never signed in and has nothing to hand over is still treated as a correction when `joined_on` is moved forward. This is bounded: it affects only messages, and HR may only set base roles. |
| P1-T20 R2-2 | Test added (#666). |
| P1-T20 R2-1 | `countedItems` uses "Not needed after the role change: ", the same string as `setup.closed_prefix()`. |

### Verdict

One High (R2-H1): a sender who is also the Business Head's approvals delegate approves their own sheet. Three Low test gaps (MD, MS, MPA). Everything else from round 1 and the QA report is fixed. CI is green on b9bdb9f, but R2-H1 is a hole the tests do not cover.

FAIL

---

## Round 3 re-check (combined)

Reviewer: security, combined re-check on head **4633da8**. That head is round 3 (9f711cf) plus a merge of p1-foundation, which brings in P1-T23 (staging guards). P1-T23 was reviewed under its own task and passed; here I checked only that it does not touch the joiner or setup code (it does not) and that the suite stays green.

Inputs:
- "## Round 3" in `P1-T21-build.md`;
- `20261224400400_06_joiner_sender.sql`;
- the diff of `joiner_setup.test.sql` (only additions, plus the plan raised from 164 to 187; no earlier assertion was changed);
- the `00_spec_columns` diff (one generated line for the new column).

The shared stack was not touched. All database work ran on my private `kdb-t21s`, on a fresh up with 66 migrations. Probe scripts are `t21s_r3.sql` and `t21s_mut3.py` in the scratchpad; each runs in one transaction that ends in rollback. Not committed.

**CI on 4633da8:** run 51516391165, headSha 4633da8f6ca8e29dc031d22ffb51106707eef629, conclusion **success**. Jobs:

| Job | Result | Time |
|---|---|---|
| Database tests and e2e | pass | 8m10s |
| Web | pass | 2m29s |
| Edge functions | pass | 30s |
| Spec check | pass | 16s |

**kdb on a fresh up** (`kdb.sh up t21s <wt>`, then `timeout 2700 kdb.sh all t21s <wt>`):
```
kdb kdb-t21s ready: 66 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t21
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=103 tests=11444 failed_files=1
```
The only failure is the known stand-in gap. Then `kdb.sh down t21s` printed `removed kdb-t21s`.

### Security section

#### R2-H1 is closed

Probe `t21s_r3.sql`. In the fixtures:
- HR2 (…099) and HR3 (…098) are both the Business Head's approvals delegates, through owner-written covers;
- the Ops Head and the Portal Admin are also the Business Head's delegates;
- HR2 is also the Account Manager's delegate.

| # | Scenario | Result |
|---|---|---|
| 1 | Round 2 probe: HR1 starts sheet A, HR2 sends it | row: starter Kavya T., sender Second HR, status submitted |
| 1 | HR2 (the sender, a BH delegate) decides A | **42501**; `can_decide` false |
| 2 | Variation: HR3 (neither starter nor sender, a BH delegate) approves A | **42501** |
| 2 | HR3 declines A | **42501**; `can_decide` false |
| 2 | Who was told about A | Bharat T. (the BH), and Dev T. for Bharat T. (the Ops Head delegate); no HR delegate, no Portal Admin |
| 3 | HR1 starts and sends sheet B; HR2, HR3, HR1 and the PA delegate decide it | all **42501**; 0 Portal Admin people made |
| 5 | HR2 (sender of A) is moved out of HR to Ops Head, stays a BH delegate, decides A | **42501**; `can_decide` false (the sender rule holds without the HR rule) |
| 5 | The same ex-HR2 declines B (sent by HR1; control) | `declined` (a non-HR delegate who neither started nor sent it may decide) |
| 5 | HR3 starts D, HR2 sends it; HR3 moves out of HR and decides D as a BH delegate | **42501** (the starter rule holds) |
| 6 | After B is declined, HR3 re-sends B | `submitted_by` becomes Third HR, `created_by` stays Kavya T.; HR3 then deciding B gets **42501** |

HR is excluded on every decide path:
- There is one public decide function per object, `decide_joiner_setup` and `decide_setup_request`. Their windows are `joiner_sheet_review` and `setup_request_card`. I checked the catalogue for overloads: none.
- Owner code applies requests and makes people only from those two decide functions and from `create_joiner` (direct roles).
- `create_joiner` is HR only, and for an approval role it only submits.

Setup requests (section 7):

| Scenario | Result |
|---|---|
| HR1 asks for a brand for an onboarding employee; who is told | the AM only (no copy to the HR delegate) |
| HR2, the AM's delegate, decides | **42501**; card `can_decide` false |
| HR1 decides her own request | **42501** |
| `senders_of` | Kavya T. |
| HR3 files a request, moves out of HR, becomes the AM's delegate, decides it | **42501**; card false |
| The same person declines HR1's request (control) | `declined` |
| HR names HR2 as approver | **42501** at insert (`approver_ok` refuses HR) |
| The AM approves (control) | `approved` |

#### The new column and guard open no new hole (section 4)

`authenticated` holds INSERT and UPDATE on `joiner_setups.submitted_by` through the table's existing grant, so the guard is the barrier. Every attempt was refused:

| API attempt | Result |
|---|---|
| Insert with `submitted_by` set | 42501 "starts as a draft" |
| Set it on a draft | 42501 |
| Clear it on a submitted sheet, as the sender | 42501 |
| Change it on a submitted sheet | 42501 |
| Update through `joiner_setups_public` | 55000 |

The view is not insertable or updatable, and authenticated holds SELECT on it only.

The guard skips writers that are not `authenticated` (owner code), as for the other @sys columns. Only `create_joiner` sets the column, to `current_person_id()`.

Decline leaves `submitted_by` as it was; the next send overwrites it. That is harmless, because nobody can decide a draft.

#### Privileges

All 60 `setup.*` functions are non-executable by authenticated, including the new `senders_of` and the changed `requester_of`. The five changed public RPCs are SECURITY DEFINER with `search_path=public, pg_temp`, executable by authenticated and not by anon.

#### Mutants: 4, each with `joiner_setup.test.sql`; the control passed 187/187

These differ from the builder's four (M1 to M4, which I did not repeat).

| Mutant | Result |
|---|---|
| R1 `decide_joiner_setup`: HR not excluded, sender and starter checks kept | **SURVIVED** (187/187) |
| R2 `decide_setup_request`: HR not excluded | KILLED: not ok 184 "an HR person never decides a setup request, even as the approver's delegate" |
| R3 guard: `submitted_by` not frozen on update | KILLED: not ok 168 "the sender is the database's" |
| R4 `decide_setup_request`: no `senders_of` check | **SURVIVED** (187/187) |

**L-R3-1 (Low, test gap; fix in the next touch, or as a follow-up).** Rule (a) for sheets is not pinned on the decide function. My probe shows the code refuses an HR delegate who neither started nor sent the sheet (scenario 2, HR3). But the only sheet assertion uses HR2, who is also the sender, so the `submitted_by` check kills it on its own. Under R1, HR3 could approve HR2's sheet. That is not the user's literal rule ("never the HR sender"): two people are still involved. It is the coordinator's stricter rule (a), so I rate it Low, not High. Add one assertion: HR3 as the BH delegate on a sheet HR1 started and HR2 sent gets 42501.

**Info.** R4 survives because `senders_of` is defence in depth today. For a request filed directly, the inserter is the requester. For a sheet's requests, the starter and the sender are HR, and HR is refused. It only matters once a starter has left HR, which my probe covers (scenario 5 for sheets). No action is needed.

### QA section

| Item | Result |
|---|---|
| Spec, G-03 | `submitted_by: uuid fk:people @sys` was added through spec.py, with the generated `00_spec_columns` line; CI's spec job passed. The column has an FK, an index, a comment, SELECT only, and is in the view. |
| Notices | Approve and decline go to `coalesce(submitted_by, created_by)`, the sender (test "the HR person who sent it is told"). The review shows `submitted_by` as the sender's name. |
| `tell_decider` | It skips HR delegates: probes 2 and 7, and the builder's test. It is still owner-only. |
| `approver_ok` and `sheet_approver_ok` | Never HR. A project owned by HR goes to the department's TL (builder's test "an HR person who owns a project is not its approver"). |
| Regressions | None. All earlier 164 assertions in `joiner_setup.test.sql` are unchanged and pass. The full kdb suite passed (11444 tests, the one known stand-in gap). CI is green, including e2e. Web code is not touched by round 3, apart from the regenerated `database.ts`. |
| Pinned files from round 2 (`qa_p1t12_r3_probes`, `triggers/audit`, `rls/27`) | Not changed in round 3; green. |
| Info R2-S1 | Unchanged, as accepted. |

### Verdict

R2-H1 is closed by both (a) and (b), on every decide path and in every variation tried. The new column cannot be set or cleared by the API. No High or Medium remains. One Low test gap (L-R3-1: pin HR3 as a delegate who neither started nor sent the sheet) and one Info. CI is green on 4633da8.

PASS

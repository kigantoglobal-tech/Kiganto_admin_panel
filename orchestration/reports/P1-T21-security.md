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

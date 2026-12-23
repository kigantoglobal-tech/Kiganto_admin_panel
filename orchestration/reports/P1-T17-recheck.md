# P1-T17 combined re-check: security (round 2 fixes) and QA (round 3 fixes)

Reviewer: the combined re-checker, under speed rule 2.
- Worktree `C:\Users\ADMIN\Downloads\admin_panel-p1-t17`, branch `p1-t17`, head **1626d97** (PR #17). That head is c317607 (round 3) merged with p1-foundation.
- Database results come from my own kdb, `kdb-t17r`, freshly brought `up` on 1626d97 (`kdb kdb-t17r ready: 42 migrations`). I ran no e2e locally; the e2e results come from CI.
- I changed no code and wrote only this report. The probes and mutants are in the scratchpad, under `...\scratchpad\t17r\` (`p1`–`p5.run.sql`, `fix.run.sql`, `mut.py`, `runmut.sh`). Every probe ran in one transaction that was rolled back.

## Verdict

**FAIL: one Medium (N-1).** A running delegation survives a move to the Portal Admin role.

Round 3 ends a person's grants when they become the Portal Admin. It does not end their delegations. So a delegate who is made the Portal Admin keeps the delegator's team reach and routing for up to 90 days. That is the D-1 harm (business records for the Portal Admin, against docs/04 §1) by a path next to the one round 3 closed. It also breaks the acceptance criterion "the Portal Admin never". The fix is one statement, and I checked it on kdb (see N-1).

Everything else holds:
- H-1, M-1 (except N-1), M-2, L-1, L-2, L-4 and L-5 are fixed.
- D-1, L-a, L-b, L-c, L-d and L-e are fixed.
- L-3 is fixed, with a small timing residual (N-2, Low).
- The composition with P1-T13 is correct.
- The other files' pins are justified.
- All gates are green: kdb `all`, web, spec, and CI on 1626d97. All 4 mutants were killed.

| # | Grade | Finding |
|---|---|---|
| N-1 | **Medium (blocks)** | A delegation to someone who then becomes the Portal Admin keeps running. The Portal Admin keeps the delegator's approvals reach (tasks 15 → 18) and still gets the routed copies (`delegates_of` returns them). Grants are ended by `people_60_portal_admin_grants_end`; delegations are not. |
| N-2 | Low | `access_target` takes about 2.5× longer for a real but unseen slug than for a missing one, about 5–8 ms per call on kdb. This is a statistical existence oracle over many calls. |
| N-3 | Info | A person moved to the Portal Admin keeps their home `department_id`, and P1-T03's reach still reads it (15 tasks, 3 brands in the probe). This predates P1-T17 (P1-T03/P1-T04b), so it is a follow-up for the coordinator. |

## 1. Gates (my runs, head 1626d97)

| Gate | Result |
|---|---|
| `kdb.sh up t17r` | `kdb kdb-t17r ready: 42 migrations` |
| `kdb.sh all t17r` (timeout 2700 s) | `FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1` (`not ok 10 - sign-out: the session's refresh tokens went with it`, the known stand-in gap), then `kdb summary: files=76 tests=6053 failed_files=1`. Every other file passes. |
| control after the mutants (`kdb.sh test`) | `ok access/01_requests plan=90`, `ok access/02_delegations plan=63`, `ok rls/10_org plan=98`: `files=3 tests=251 failed_files=0` |
| `pnpm typecheck` / `lint` / `format:check` | each exit 0; `All matched files use Prettier code style!` |
| `pnpm test` | `Test Files 51 passed (51)`, `Tests 784 passed (784)` |
| `python spec/spec.py` | `ok: 113 tables, 1580 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2500 schema tests`. `git status` is clean. |
| CI run 51443520278 on 1626d97 | **success**. `supabase test db`: `Files=76, Tests=6053`, `Result: PASS`. e2e: `77 passed`, including `f17-access.spec.ts:305` (request, approval, expiry; with the new `?request=` outline check) and `:470` (cover). Web: 784 unit tests passed. Edge functions: 37 passed. |

## 2. Security section (round 2: H-1, M-1, M-2, L-1 to L-5)

### H-1 and M-2: only the delegator, the Founder or the BH hand over approvals or alerts

Probe p1. HR is Kavya (11), the TL is Isha (9), Talent is Lokesh (12), the DMH is Chitra (3).

| Path tried | Result |
|---|---|
| HR inserts TL→Talent `{approvals}`, `{alerts}`, covers null (which defaults to all), or `{remarks,approvals}` (S01–S04) | 42501 "Only the person away, the Founder or the Business Head can hand over approvals or alerts…" |
| HR inserts `{Approvals}` with a capital, to get past the guard (S05) | 22023 (the values check) |
| HR inserts Founder→Talent `{alerts}` (S06), or BH→Talent `{approvals}`, BH being HR's own approver (S07) | 42501 |
| HR inserts TL→Talent `{remarks}` (S08); HR's own approvals HR→Talent (S09, HR as the delegator) | ok, as decided |
| The line manager (DMH) inserts TL→Jai with approvals or with remarks (S10, S11) | 42501 (RLS) |
| **Widen.** HR changes a remarks row to `{approvals,remarks}`, `{alerts,remarks}`, or covers null (S12–S14) | 42501 |
| **Retarget.** HR moves an approvals row to Talent (S15) | 42501 |
| **Extend.** HR moves `ends_on` +30 (S16) | 42501 |
| HR narrows an approvals row to `{remarks}` (S17) | 42501. It is stricter than needed and harmless. |
| HR shortens and retargets together (S18) | 42501. "End-only" needs every other column unchanged. |
| HR moves a future cover's start earlier (S19), its start later (S20), or into the past with an earlier start (S21) | 42501 |
| HR shortens a future approvals cover (S22); HR retargets a remarks row (S23) | ok, as decided (ending removes power only) |
| HR changes `from_person_id` (S24) | 42501 "The person away never changes" |
| HR makes an end-only change and also sets `created_by` to itself (S25, X01) | ok. `_stamp_actor` restores `created_by`, so it still reads Isha. No spoof. |
| The DMH, or the delegate Jai, updates the row (S26, S27) | 0 rows (RLS) |
| HR ends an approvals cover through `end_delegation` (S28) | ok; both days become yesterday |
| **Re-open.** HR re-opens the ended approvals cover (S29) | 42501. The delegator re-opening their own (S30) is ok. |
| The TL adds approvals to an HR-written remarks row (S31) | ok (the delegator) |
| **Mid-role-change.** HR sets the role of Talent to portal_admin, its own role to founder, or the role of the sales exec to team_lead (R10–R12) | 42501 (P1-T04b `guard_people` and `set_person_role`). HR cannot make itself, or anyone, a writer with power. |

The guard judges the writer by identity. `v_owner` is `is_top()`, or the writer being `new.from_person_id` (and `old.from_person_id`). It never uses `in_line_of` or `manager_id`.

The guard's early "step aside" for rows that RLS refuses mirrors the insert and update with-check exactly. No security-definer function writes `delegations` (`end_delegation` is invoker), so RLS always runs after the step-aside.

**H-1 is fixed. M-2 is fixed.**

### M-1: the Portal Admin on either side

These are refused with 42501 "The Portal Admin never gives or takes on cover":
- the TL→PA `{remarks}` cover (M01);
- the Founder writing TL→PA `{approvals}` (M02) or PA→Jai (M03);
- the TL retargeting its own cover to the PA (M04).

The PA's own insert is refused by RLS (M05). Fixed at write time, except for N-1 below.

### N-1 (Medium, blocks): a delegation survives a move to the Portal Admin role

The Business Head is Bharat (2); the probes are p4 and p5.
1. The TL writes TL→Jai `{approvals,remarks,alerts}` for 30 days (owner fixture). Jai also gets a brand grant.
2. `set_person_role(Jai, 'portal_admin')`, as the BH: ok.
3. Jai's live grants: 0. The round 3 trigger works.
4. As the Portal Admin, Jai still has 18 tasks. Ending the delegation drops this to 15 (Y03, Y07).
5. The delegation is still running (Y06 = 1).
6. `access.delegates_of(Isha,'approvals')` still returns Jai (X06). So Isha's approvals notifications, and her `alerts` cover, keep going to the Portal Admin.

The guard checks `people.role` only when the row is written, and P1-T03's `department_ids`/`unit_ids` do not filter the Portal Admin. The Founder and the BH are the only people who can make this role change; that path is the same kind as D-1, where the BH's approval was needed too.

**Fix.** In `access.end_grants_of_portal_admin()` (it already runs on `after update of role … when new.role = 'portal_admin'`), add:

```sql
update public.delegations
   set ends_on = least(ends_on, work.local_date(now()) - 1), starts_on = least(starts_on, work.local_date(now()) - 1)
 where (from_person_id = new.id or to_person_id = new.id) and ends_on >= work.local_date(now());
```

I tried this on kdb, rolled back (`fix.run.sql`). With `set_person_role`, the delegation ends (Y06 = 0) and the Portal Admin's tasks go from 18 to 15. That is the home-department reach (N-3), which is not P1-T17's. The guard lets the update through, because it is an end-only change.

Add a test in `access/02_delegations` or `01_requests`: a running approvals cover to a person whose role becomes portal_admin ends, and their reach goes. Renaming the function or trigger is optional.

### L-1 (D-5): reads

The TL→AM cover is read by founder 1, bh 1, am 1 (the delegate), tl 1 (the delegator) and hr 1. Everyone else reads 0, including the DMH (the TL's manager) and the Portal Admin (L101). `rls/10_org` #15 pins it. **Fixed.**

### L-2: the reason is the requester's own

The guard refuses a non-requester's change to the reason (42501 "Only the person who asked can change the reason"). Evidence:
- `access/01_requests` #23, #24 and #44;
- `rls/22_collab` #46 (the Founder gets 42501 on the BH's request; the BH edits its own);
- the QA round 1 mutant M4 killed these.

My probe L201 picked a request Isha does not decide, so it returned 0 rows, which proves nothing. I rely on the pinned tests, which pass in kdb and CI. **Fixed.**

### L-3: existence of a slug or code

| Channel | Result |
|---|---|
| Rows | `access_target` gives the same row for an unseen real slug, a missing slug, and the real brand's uuid: `(brand,,<ref>,f,,,,"Esha T.",0)` (L301–L303). No id, no name. |
| Error codes and texts | The empty reason (L304), the 501-character reason (L305) and the bad scope (L306) give the same 22023 text for real and missing. The Portal Admin gets the same 42501 for real and missing (D01–D03). |
| Rate limit | The 10-waiting check runs before the reference is resolved, so the same 22023 comes for both (QA round 1, probes 32–34). |
| Side effects | A missing slug, asked twice, gives `ok | ok` and stores and tells nothing (L308, L309: requests 2 → 2, notifications 3 → 3). A real slug, asked twice, gives `ok`, then 22023 "already asked", with +1 request and +1 notification (L310, L311). |
| Timing | `access_target`, 200 calls each, as Gauri: real-unseen 9 955 / 13 589 µs per call against missing 4 664 / 5 332 µs per call, in two runs (L313). See N-2. |

The only exact oracle left needs a real, audited request that is routed to the asker's approver and counts against the asker's 10. The builder named that residual, and I accept it.

**N-2 (Low).** The extra `can_see_brand` and `scope_label` work for real slugs makes a mean timing difference of about 5–8 ms on a loaded kdb. Over many calls, a caller could tell "exists" from "missing" this way, though network jitter blurs it.

Suggested fix, if the owner wants it closed: do the same work on the missing path, or cap the call rate. Otherwise record it with TODO(F17-name) as accepted. It does not block.

### L-4 and L-5

- **L-4.** The Portal Admin's overview shows "a brand", with no path and `can_decide` false, for others' requests (L401). Its own stale request shows by slug only, as for any requester. **Fixed.**
- **L-5.** The `/settings/delegation` text now says that cover for approvals lets the delegate "see and decide what" the person away can see. HR's form disables approvals and alerts for others. **Fixed.**

### Definer and guard notes

- `guard_grant_holder` and the role-change trigger are `security definer`, with `search_path = public, pg_temp`.
- `request_access_to` refuses the Portal Admin before it resolves the reference.
- The grant guard fires inside `after_request_update` for API callers, so a stale Portal Admin request cannot be approved (D07: 42501; the request stays pending; it can still be declined, D08).
- An API caller cannot get round the role-setting test: PostgREST always sets `authenticated`.

## 3. QA section (round 3: D-1, L-a to L-e)

### D-1: the Portal Admin gets no brand or project access

| Check | Result |
|---|---|
| `request_access_to` with a real slug, a missing slug, an empty reason, or a project code (D01–D03, D06) | 42501 "The Portal Admin role does not get access to brands or projects" (the same for each) |
| `request_access` by id (D04); direct insert (D05) | 42501, the same text |
| The BH approves a stale, owner-written Portal Admin request (D07) | 42501. No live grant; the request stays pending. Declining it is ok (D08). |
| Role change through `set_person_role` as the BH, holder with a brand grant (Y02, Y03) | All live grants are ended (0) |
| UI: the brand page and `/no-access` pass `canRequest={me.role !== "portal_admin"}` | The plain panel, with no form and no RPC call (`RequestAccessPanel.tsx`) |
| An owner-written live grant to the Portal Admin (D16), the builder's residual | `can_see_brand` is true and 2 tasks come back. A BH revoke through the guard is ok (D17). |

**My judgement on the residual.** Only migrations and the service role can still write such a grant. The service role is held only by edge functions and CI (G-05), and no edge function writes `access_grants` (grep). So this is defence in depth, not an open path.

I do recommend that the coordinator schedule the P1-T03 follow-up: make the reach helpers ignore grants **and delegations** whose holder is the Portal Admin. The helpers are `department_ids`, `unit_ids`, `can_see_brand_row`, `in_project_team`, `reach_project_teams` and the auth hook. That one change would also cover N-1 and the home-department case (N-3). It is a follow-up and does not block P1-T17, provided N-1 is fixed here.

**D-1 is fixed**, apart from N-1, which is the same rule applied to delegations.

### L-a: nav

`lib/nav.ts` adds "Access requests" (`/access-requests`, KeyRound) and "Delegation" (`/settings/delegation`, UserCheck), for `NOT_ADMIN`. `nav.test.ts` pins both routes.

The change to `nav-icons.tsx` adds only the two lucide imports and the two map entries. `NAV_ICONS` is a `Record<NavIcon, …>`, so the type would fail without them. That is the minimum, and it is justified, though it is outside the write paths without leave; the builder says so.

The sent state now links to Access requests. **Fixed.**

### L-b: `?request=`

`focusedRequest` accepts only a uuid (or the first value of an array) and lowercases it. The page passes it to every section. The card gets `id="request-<id>"`, `data-outlined`, a `2px solid var(--acc)` outline and `tabIndex -1`; it scrolls to centre and takes focus. CI e2e `:305` asserts `data-outlined="true"` on Tara's link. A non-uuid value is ignored, so nothing is injected. **Fixed.**

### L-c: the revoke notice

The notice is "Your access to a project ended" (or "a brand"); department and unit grants keep their name. `01_requests` pins it, and `threads/01_shape` #24 still passes. **Fixed.**

### L-d and L-e

- **L-d.** The Alerts hint now reads: "Alerts the person away owns. Their cover can acknowledge and resolve them, but cannot act on an alert once it has escalated". This matches the behaviour in §4. **Fixed.**
- **L-e.** Approve and Decline each carry an aria-label: "Approve {who}'s request for {label}" and "Decline …". `who` falls back to "this person", and the label is the overview's (it says "a brand" when the reader cannot see it, so it adds no leak). The stale brand-page comment is rewritten. **Fixed.**
- **L-f.** Kept strict by decision; see §4.

## 4. Composition with P1-T13 (probe p3)

The alert is task_overdue on KG-1001, owned by Jai. Harish covers Jai's alerts and can read the task.
- **Level 0.** Harish:
  - is refused the hand-over (42501);
  - may add a note, snooze and wake: ok.
- **Level 1 (escalated), as Jai's delegate.** These are refused by P1-T13's `alerts_20_guard` ("This alert was escalated, so the person it was escalated to … says who is on it" / "… decides on a snooze"):
  - acknowledge through `alert_act` (57);
  - snooze (58);
  - acknowledge through a plain UPDATE (57–59);
  - a plain-UPDATE snooze (61d).
- **Level 1, other attempts.**
  - Resolving gives 42501, because the rule is auto-resolving (61c).
  - Jai, the owner, cannot acknowledge either (60).
- **Level 1, as the reached TL's delegate.** Acknowledge (61) and resolve (61b) both give 42501 "You cannot act on this alert". Isha, the reached person, acknowledges: ok (62).

**A delegate cannot act on escalated alerts.** This is correct.

## 5. Other files' pins the builder changed

| Pin | Change | Justified? |
|---|---|---|
| `rls/10_org` #15 (select matrix) | dmh 1→0, hos 1→0 | Yes. D-5 and L-1: there are no manager-line readers. |
| `rls/10_org` TL insert matrix | hr stays 42501; only the description changed | Yes (H-1) |
| `rls/10_org` #47 (extend a cover of everything) | hr 0→42501 | Yes. HR now passes RLS but is refused by the guard (H-1). My mutant R1 is killed here. |
| `rls/10_org` H3c (TL→PA) | everyone → 42501 | Yes (M-1). Mutant R2 is killed here. |
| `rls/10_org` own delegation to the Employee | hr 42501→1 | Yes. HR may write its own cover again (BUILD_PLAN: "HR may write delegations again"). |
| `rls/10_org` re-point to oneself | hr 0→42501 | Yes. HR now passes the USING clause, and the with-check refuses naming itself. |
| `rls/10_org` M-R2-1 control | `0 1 1` → `0 42501 0` | Yes (M-1) |
| `rls/22_collab` #41 (insert for oneself) | admin 1→42501 | Yes (D-1, docs/04 §1) |
| `rls/22_collab` #46 (AR3 pending edit) | founder 1→42501; the BH still edits its own | Yes (L-2) |
| `rls/27_column_guards` #87 (coordinator) | `42501 1` → `22023 22023` | Yes. A decided request is frozen, note included. The status flip is still refused, now by the P1-T17 guard first. QA round 1 §6 agreed. |

No pin was loosened in a way that lets a write through that was refused before. Each change is either stricter or follows a decided rule.

## 6. Mutants (4, all killed; each one is one line in a `create or replace` inside the test's transaction, rolled back)

| # | Mutant | Killed by |
|---|---|---|
| R1 | `guard_delegation_write`: drop `and new.ends_on <= old.ends_on`, so HR could extend through "end-only" | `access/02_delegations` #37 ("nor extend it"); `rls/10_org` #47 |
| R2 | `guard_delegation_write`: the Portal Admin check `pp.role = 'portal_admin'` becomes `false` | `02_delegations` #10, #11, #12; `10_org` #71, #88 |
| R3 | `guard_grant_holder`: `if <role is authenticated> …` becomes `if false` (no D-1 backstop) | `01_requests` #87, #88, #89 |
| R4 | `end_grants_of_portal_admin`: `where false and …` (grants survive the role change) | `01_requests` #90 |

Afterwards, the source in `pg_proc` was unchanged, and the control run gave `files=3 tests=251 failed_files=0`.

## 7. What to do

1. **N-1 (blocks).** End every running or future delegation from or to a person who becomes the Portal Admin, in the existing role-change trigger (the SQL is in §2), and add one test. This is the only change needed for PASS.
2. N-2: optionally equalise the work in `access_target`, or record it as accepted with TODO(F17-name).
3. Follow-up for the coordinator (P1-T03): make the reach helpers ignore the Portal Admin's grants, delegations and home department (D-1 residual and N-3).

## 8. Commands

- `bash kdb.sh up t17r C:/Users/ADMIN/Downloads/admin_panel-p1-t17`, then `bash kdb.sh all t17r …` (timeout 2700 s).
- Probes: `docker exec -i kdb-t17r psql … < p1.run.sql`, then `p2.run.sql`, `p2b.run.sql`, `p3.run.sql`, `p4.run.sql`, `p5.run.sql` and `fix.run.sql`. All of them are rolled back.
- Mutants: `python mut.py`, then `bash runmut.sh`. Control: `kdb.sh test t17r … access/01_requests access/02_delegations rls/10_org`.
- `pnpm typecheck`, `lint`, `format:check` and `test` in `web/`; `python spec/spec.py`.
- `gh run list --branch p1-t17` and `gh run view 51443520278 --log`.
- `bash kdb.sh down t17r` (`removed kdb-t17r`).
- `git status --short` before this report: clean.

FAIL

## N-1 re-check

This checks head **37cbe1f**: the coordinator's fix 60a0b25, plus the merge of p1-foundation, which now contains P1-T11.

**The fix (60a0b25).**
- `access.end_grants_of_portal_admin()` now also runs the statement proposed in §2: `ends_on` and `starts_on` become `least(…, today - 1)`, for every delegation from or to that person whose `ends_on >= today`.
- It is the same SQL I tried on kdb before (`fix.run.sql`), through `set_person_role` as the Business Head. With that SQL the cover ended and the Portal Admin's extra reach went (tasks 18 → 15).
- Through the API path, the trigger's update passes `guard_delegation_write`:
  - the caller is the Founder or the Business Head (`is_top`);
  - the change is end-only, branch 2 (`ends_on < today`, `starts_on = least(old.starts_on, ends_on)`).
- A future cover also ends: its `starts_on` is pulled back to yesterday, so `ends_on >= starts_on` holds.
- The new assertion in `access/01_requests` (plan 91) checks both a running cover *to* the new Portal Admin and a future cover *from* them. The cover to them carries `{approvals}`, which is the case that matters.

**N-1 is closed.**

**The P1-T11 merge does not disturb P1-T17.**
- No P1-T17 file changed in the merge apart from the fix: none of `web/src/lib`, `components/access`, `/access-requests`, `/settings/delegation`, `/no-access` or the f17 e2e spec (`git diff 1626d97 37cbe1f --stat`).
- **Migrations.**
  - `11b_realtime_person` (20261223170200) adds realtime hint triggers on `notifications`, `thread_messages` and `threads`, plus `can_join_person_topic`. It redefines nothing that P1-T17 defines (`threads.notify`, guards, policies), and P1-T17's later migration does not override it.
  - `11c_push_endpoint` (20261224003000) only alters `push_subscriptions`.
- **Test edits from P1-T11.** In `rls/22_collab`, `triggers/audit` and `qa_p1t05_probes`, only the push endpoint URLs changed. The P1-T17 pins #41 and #46 in `22_collab` are untouched.
- **The Inbox and bell (P1-T11 `kinds.ts`).** They list `access_requested` and `access_decided`, and Go to follows `link_path`/`link_query`, so `/access-requests?request=<id>` reaches the L-b outline.
- **Info, not blocking.** P1-T11's notification model does not select `on_behalf_of`, so the bell shows no "for X, whom you cover" chip. The delegate copy's own title already says whom it is for, and `/access-requests` shows the chip.

**CI run 51452270478 on 37cbe1f: success.**
- `supabase test db`: `Files=78, Tests=6117`, `Result: PASS`.
- e2e: `83 passed (3.8m)`, including `f17-access.spec.ts:305` (request, approval, expiry) and `:470` (cover).
- Web: `Test Files 59 passed (59)`.
- Edge functions: all ok.
- The coordinator's kdb `all` on a fresh `up` gave `files=76 tests=6054 failed_files=1` (only `session_check` #10).

I ran no local `all`. The delta is one statement I had already run on kdb, and CI is green.

**Decisions recorded.**
- N-2 is accepted as Low, with TODO(F17-name), and goes to P5-T02.
- The reach helpers ignoring the Portal Admin's grants, delegations and home department (the D-1 residual and N-3) go to P1-T07 round 2 or a P1-T03 follow-up.

PASS

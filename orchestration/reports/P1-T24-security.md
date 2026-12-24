# P1-T24 security review (first review): brand uploads and scoped brand-member assignment

Reviewer: security. Worktree `admin_panel-p1-t24`, branch p1-t24, head 45510b7 (PR #26), diff `3eec3f1..HEAD`. Not committed. Nothing remote was run, the shared stack was not touched, no `.env*` file was read, and no local e2e was run. Every database result below comes from my private kdb `kdb-t24s`, built fresh from this worktree. Probes ran as the seeded people through `set local role authenticated` plus the JWT claims, each in a rolled-back transaction. Fixtures were fictional and copied from `imports/brand_uploads.test.sql` §D: three brands of a second AM, each with a live draft contract line (Agency social media, Studio content creation, Agency SEO), plus one hidden brand and three `brand_contacts` rows.

## Verdict

**FAIL.** There is one High: the three scoped roles can assign themselves.

| ID | Severity | Title |
|---|---|---|
| H-1 | High | The DMH, Ops Head and TL can assign **themselves**. They gain client contact email and phone, plus brand reach that outlives the temporary grant or delegation that allowed the assignment. Once that reach has gone, they cannot end the row themselves. |
| M-1 | Medium | The Team Lead's scope includes **read grants and delegations**. A TL with a read grant on another department can staff that department's people. This is wider than docs/04 note ⁴ ("a person of its department"). |
| M-2 | Medium | Test gap: the Ops Head and DMH **brand** clause is unpinned. A mutant that drops it survives `brand_uploads`. |
| L-1 | Low | The Ops Head's home unit (`management`) counts, so the Ops Head can assign the Founder or the BH, and use the `management` department, on Studio or Tech brands. |
| L-2 | Low | The DMH and the Ops Head may write `department_id` null. The unique index treats NULLs as distinct, so there can be duplicate open rows. This predates T24 and is about data quality only. |
| L-3 | Low/info | `public.can_edit_brand_members` can be called by RPC, like the other `can_*` helpers. It answers only true or false inside the caller's reach, so I found no oracle. |

## H-1 (High): self-assignment by the scoped roles

`can_edit_brand_members` never compares `p_person_id` with the caller. The caller's own unit or department is always in `unit_ids(true)` / `department_ids(true)`, so every DMH, Ops Head and TL can insert a row naming themselves on any brand in scope. Measured on kdb:

| Probe | Before | Self-insert | After |
|---|---|---|---|
| DMH, p1t24-agency (Agency service), `executor` | `can_see_brand_contacts` false | rows=1 | **true**; `brand_contacts_public.email` = the contact's email |
| TL, p1t24-agency, `team_lead`, social_media | false | rows=1 | **true** |
| Ops Head, p1t24-studio (Studio by grant), `executor` | n/a | rows=1 | n/a |
| any of them, `can_see_brand_fees` | false | n/a | false (fees follow `manages_brand` only; not reachable) |

**Persistence beyond the reach that allowed it** (probes P3 and T2):

- The TL is given a **department grant on `seo` expiring tomorrow**. It self-assigns onto p1t24-seo (and assigns jai there too). The grant is then expired.
  - The TL still sees p1t24-seo (count 1) and its contacts (true).
  - `update ... set to_date` on its own row now updates **0 rows**: the stored row is no longer in its scope, so it cannot even undo the assignment. Only the Founder, BH, HoS or AM can.
- An SEO Team Lead **delegates approvals** to TL Isha for 3 days. Isha self-assigns onto p1t24-seo as `reviewer`. After the delegation ends she still sees the brand (count 1).
- The same holds when a contract line ends. Unit or department reach to the brand stops, but the head's own membership keeps it.

Why High:
- It turns `access_grants.expires_at` and delegation end dates, existing access controls, into lasting brand reach.
- It hands client contact PII (docs/04 §6: "Brand members except observer, AM, Head of Sales") to the DMH, Ops Head and TL on their own say-so. Before T24 only the Founder, BH, HoS or the brand's AM could create a membership.
- The user decision was that these roles "only ASSIGN people to brands in their own area". Nothing in it suggests they should be able to enlarge their own reach.

Fix (smallest):
- In the scoped branch of `can_edit_brand_members`, add `and p_person_id <> me.id`. Do this for the insert and, through the same helper, for the update `using` and `with check`. Self-assignment then stays with `can_edit_brand` (the Founder, BH, HoS, AM).
- Add pgTAP:
  - each of the three roles refused a self row (panel and upload);
  - a self row written by the Founder can still be ended only by `can_edit_brand` writers (or decide whether the head may end its own row).
- If the user wants heads to be able to self-assign, the alternative is to allow only `observer` for self (no contacts). The lasting reach past a grant or delegation would remain, so the user should decide that explicitly.

## M-1 (Medium): the Team Lead's scope includes read grants and delegations

The TL branch uses `private.department_ids(true)`: home department, departments led, **department access_grants** and **approvals delegations** from a Team Lead. Docs/04 note ⁴ says only the Ops Head and DMH use "home, headed, granted or delegated units". For the TL it says "a person of its department, on a brand with a service of its department, for that department". Measured (T1):

- Without a grant, the TL is refused an SEO person on the SEO brand (42501).
- With a **read** grant on `seo` (expiring), the TL assigns an **SEO-department person** onto the SEO brand (rows=1). It can also assign that person onto its own social_media brand with `department_id = social_media` (rows=1).

So a read grant becomes the right to staff another Team Lead's people, and those rows outlive the grant. The builder flagged this as an open decision. My recommendation is to narrow the TL to the home department plus departments led (role `team_lead`), with no grants and no delegations, unless the user decides otherwise. Ask the user the same for the Ops Head and DMH with **expiring** unit grants. The seed's permanent Studio and Tech grants are how the Ops Head oversees units, so those fit "own area".

## M-2 (Medium): test gap on the Ops Head and DMH brand clause (mutant survived)

Mutant m4 replaces `and s.unit_id = any (scope.units)` with `and true` in the Ops Head and DMH branch, so any brand with any live contract line would pass. **`imports/brand_uploads` stays 35/35.** The reason is that D2 (DMH, Studio brand) and D4 (Ops Head, Agency brand) use brands the writer cannot see, and `private.import_ref` refuses those before RLS is reached. The clause itself is correct today: my panel-path probe, a DMH moving its row onto p1t24-studio, is refused with 42501. But nothing pins it.

Add a direct-SQL insert by brand id for:
- the DMH onto p1t24-studio;
- the DMH onto a brand it can see only as a member, with no Agency service (p1t24-visible);
- the Ops Head onto p1t24-agency.

## L-1, L-2, L-3

- **L-1:** the Ops Head's home unit is `management`, and `unit_ids(true)` includes it.
  - The Ops Head assigned the Founder (observer) onto p1t24-studio: rows=1.
  - The Ops Head assigned a Studio person with `department_id = management`: rows=1.
  - Harmless today (the Founder sees everything), but "home unit" for the Ops Head means Management, which is not a delivery unit. Consider `unit_ids(false)` plus headed units for the Ops Head.
- **L-2:** the unique index `(brand_id, person_id, department_id) where to_date is null` lets two open rows with a null department exist. This predates T24 and is about data only.
- **L-3:** `can_edit_brand_members` is in `public`, so authenticated users can call it by RPC.
  - Called by the TL on the hidden brand, it answers false.
  - For the scoped roles it can answer true only for brands the caller already sees through its unit or department.
  - The `can_edit_brand` branch follows that helper, which already exists.

## What holds (checked)

**`can_edit_brand_members` and the policies**
- Shape:
  - `prosecdef` true, stable, `search_path=public, pg_temp`, owner postgres;
  - EXECUTE: anon no, PUBLIC no, authenticated yes;
  - table privileges: anon has no select, insert or update on `brand_members`, and authenticated has no DELETE;
  - policies: insert `with check` and update `using` and `with check` all `(SELECT can_edit_brand_members(brand_id, person_id, department_id, role_on_brand))`; select unchanged (`visible_brands()`); no delete policy.
- Outside the area is refused, by the builder's D2/D4/D6/D9 and my probes. That covers a person outside the area (Sales exec, Studio person for the DMH), a brand outside it, a department outside it, and the role `account_manager`.
- **Moves by update** are refused, each with 42501 (WITH CHECK):
  - DMH row moved to the hidden brand;
  - moved to a Studio brand;
  - person swapped to the Sales exec;
  - role changed to `account_manager`.
- **AM-role rows** written by the Founder: the DMH can neither end them nor demote them to executor (0 rows, `using` false).
- **DELETE:** 42501 permission denied.
- **Dates:** reach reads only `to_date` (null or today and later); `from_date` is ignored everywhere.
  - Setting `to_date = 2099-01-01` and `from_date = 2000-01-01` in the area is allowed, but it gives nothing beyond an open row.
  - Dates cannot widen reach. The grant and delegation persistence is H-1 and M-1, not a date problem.
- **Stamps:** an insert by the DMH with `created_by` and `updated_by` set to the Founder stores the DMH's id (`created_by` cannot be forged).
- The Portal Admin, Employee and Sales Ops are refused inserts (42501).

**Upload (`private.import_may_load`, `import_rows`)**
- **No oracle on `brands.csv`.** Each of the DMH, Ops Head, AM and TL uploaded the hidden existing slug, a new slug and a slug they can see. All three rows got the **same** message, "you may not add this row: it is outside what your role may write".
  - `import_rows` does a plain INSERT (no upsert), and Postgres checks the RLS insert WITH CHECK before constraints and before the unique index, so a 23505 can never reach a role that cannot insert brands.
  - The Founder, BH and HoS can insert brands, but they see every brand, so a 23505 tells them nothing new.
  - With `account_manager_work_email` filled in, every one of those roles gets the same `guard_account_manager` message for hidden and new slugs alike.
- **No oracle on `brand_members.csv`.** A hidden slug, a missing slug, a hidden brand **id** and a non-existent id all answer "no brands row with this slug that you can see" (DMH, TL and AM).
  - A 23505 on members can only follow a passing RLS check, which means a brand in the writer's area that it already sees.
- **One transaction.** A DMH file with a good row and an out-of-area row ends `failed ok=1`, and nothing is written (count unchanged). The check-then-apply flow and the `KG000` rollback are unchanged.
- **Column guards on upload.** `guard_account_manager` fires (above), and the `id` column is refused at the header ("id is set by the system"). `brands` has no fee column; fees live in the contract tables, which these sheets do not touch.
- The sheet rule itself: an invoker SQL function with a fixed search_path; anon cannot execute it. Every other role still gets `sheet_not_allowed` (A1/A2).

**Web**
- `nav.ts` shows Imports to the ADMIN_PAGES roles (Founder, BH, Portal Admin) plus the DMH, Ops Head, HoS, AM, TL, HR and Finance (pinned in `nav.test.ts`).
- `page.tsx` renders `NoAccess` server-side whenever `importsAccess(role)` is `none`, which covers every other role. The database refuses those roles at `import_start` and `import_rows` in any case.
- **G-05:** `git grep` for service-role and secret patterns in `web/` finds only the negative check in `import-api.test.ts`. No service key.

## Mutants (4, on `can_edit_brand_members`)

| # | Mutation | Result |
|---|---|---|
| m1 | drop the `account_manager` refusal (`when false then false`) | killed (D2, D6) |
| m2 | Ops Head/DMH: drop the person-in-unit check | killed (D2, D4) |
| m3 | TL: drop `p_department_id is not null and = any(scope.departments)` | killed (D6) |
| m4 | Ops Head/DMH: drop the brand-service-unit check (`s.unit_id = any(scope.units)` → true) | **survived**: 35/35 (M-2) |

After each mutant the original function was restored, and `brand_uploads` passed 35/35 again.

## kdb full suite (fresh up of head 45510b7)

```
kdb kdb-t24s ready: 68 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t24
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=104 tests=11479 failed_files=1
```
The only failure is the known stand-in gap `auth/session_check.test.sql` #10. All 103 other files pass, `imports/brand_uploads` among them (35/35). These results come from kdb. CI on PR #26 remains the merge gate. `kdb.sh down t24s` was run afterwards.

## Files

I wrote only this report. `git status --short` before writing it was clean.

FAIL

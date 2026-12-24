# P1-T24 build report: brand uploads at go-live, and scoped brand member assignment

Builder: backend-engineer. Worktree `admin_panel-p1-t24`, branch p1-t24, from p1-foundation 3eec3f1. Not committed. Nothing remote was run, the shared Supabase stack was not touched, and no `.env*` file was read. All pgTAP results below come from my private database `kdb-t24` (kdb.sh), not from the shared stack. No e2e was run locally (speed rule 1). CI on the draft PR stays the merge gate.

**This is now an access change.** The second user decision (below) widens `brand_members` writes, so this task needs separate first reviews by QA and by security (AGENT_RULES: access work is not combined).

## Result

Two user decisions, both of 2026-12-24, were built in two migrations.

1. **Brand uploads (upload only).** The Founder, the Business Head, the Digital Marketing Head, the Operations Head, the Head of Sales, the Account Manager and the Team Lead may upload `brands.csv` and `brand_members.csv` from `/admin/imports`. Migration `20261224620000_24_brand_uploads.sql` changes only the sheet rule `private.import_may_load`. Every row is still written by `public.import_rows` as the uploader (security invoker), through RLS, the column guards, the constraints and the audit triggers, exactly as in the panel. So each role loads only the rows it may write, and every other row is refused with its row number and reason. One refused row writes nothing.
2. **Scoped member assignment (an access change, `brand_members` only).** The Operations Head, the Digital Marketing Head and the Team Lead now assign people to brands in their own area, in the panel and by upload. They never create or edit brands. Migration `20261224621000_24_brand_member_assign.sql` adds the policy helper `public.can_edit_brand_members(brand_id, person_id, department_id, role_on_brand)` and re-writes `brand_members_insert` and `brand_members_update` with it. The helper is: `can_edit_brand` (unchanged writers), or the scoped rule below.
   - **Operations Head and DMH:** the brand has a live contract line (contract draft, active or paused; line not ended) whose service's unit is one of `private.unit_ids(true)`. That set is the home unit, plus units headed, granted or delegated: the same unit reach as `can_see_brand_row`. The person's unit must be in that set, and the membership's department, if any, must belong to one of those units.
   - **Team Lead:** the membership names one of `private.department_ids(true)`: the home department, plus departments led, granted or delegated, the same department reach as brand visibility. The brand has a live contract line whose service's department is in that set, and the person's department is in it too.
   - **All three:** `role_on_brand` is not `account_manager`. This is my safe default: the brand's AM is set on `brands.account_manager_id` by the Head of Sales or the Business Head.
   - An update must find the stored row in scope and leave it in scope. A scoped writer can end an assignment (`to_date`) but cannot move one into or out of its area.
   - No delete policy, and no delete grant (G-02).
   - The Founder and the Business Head keep full rights, and this is confirmed by tests. The Head of Sales and the Account Manager are unchanged. No `brands` write is widened for anyone.

Grants, guards, `brand_members_select` and every other policy are unchanged.

### P1-T07 generic pins

`rls/01_grants`, `rls/02_policy_shape` and `rls/03_policy_shape_t04` are **unchanged files**, and they pass with both migrations. No pin edit was needed for the intended `brand_members` policy change:
- `02_policy_shape` checks the brand_members policies only generically: one select, insert and update policy each, permissive, for authenticated, every helper call wrapped as `(select fn(...))` (its pattern `can_edit_[a-z_]+\(` matches the new helper, and the call is wrapped), and no user_metadata. Its count of 28 helpers is by name list, so a new name does not change it.
- `01_grants` and `03_policy_shape_t04` do not pin these two policies.

The exact new policy text is pinned instead in `imports/brand_uploads.test.sql` D13. Two other files pinned the old *sheet rule* and were updated: `rls/24_security_r2` (D-2 brands.csv) and `rls/26_security_r3` (D-2 every template per user).

### What each role can load and assign (measured on kdb, pinned in `imports/brand_uploads.test.sql`)

| Role | May upload both files? | `brands.csv` rows that load | `brand_members.csv` rows that load (= what it may assign in the panel) |
|---|---|---|---|
| Founder | yes (new) | every row | every row (any brand, any person) |
| Business Head | yes (new) | every row | every row |
| Head of Sales | yes (new) | every row | every row (unchanged) |
| Account Manager | yes (new) | **none**: "brands.account_manager_id: set only by the Founder, the Business Head or the Head of Sales (docs/04 §3)" when an owner is named, itself included; otherwise "you may not add this row: it is outside what your role may write" | the brands it manages (unchanged). A brand it is only a member of: "you may not add this row..."; a brand it cannot see: "no brands row with this slug that you can see" (same words as a missing slug) |
| Digital Marketing Head | yes (new) | **none** (same reasons) | **new:** people of its units (Agency) on brands with a live Agency service. Refused: a Studio brand, a Studio person, a Sales person, the `account_manager` role, a Studio department |
| Operations Head | yes (new) | **none** | **new:** people of the units it heads or oversees (seed: Studio and Tech by grant, plus its home unit) on brands with a live service of those units. Refused: an Agency person, an Agency brand |
| Team Lead | yes (new) | **none** | **new:** its department's people, for its department, on brands with a live service of its department. Refused: a brand without such a service (even one it is on), another department's person, another department or none, the `account_manager` role |
| Portal Admin | yes (any sheet, unchanged) | none | none |
| Sales executive, Sales Ops, Employee, HR, Talent, Finance | **no**: `sheet_not_allowed` at upload and at run time | | |

Three things to keep in mind:
- **Go-live order.** The Business Head (or the Head of Sales or the Founder) loads `brands.csv` first. Contracts and contract lines give the leads and heads their area, so the DMH, the Ops Head and the TL can assign members only to brands that have a live contract line of their unit or department. Before contracts are entered, their rows are refused. The BH can load all of `brand_members.csv` at any time.
- **No panel page for brand members exists yet.** The new rights hold for any panel write, because RLS decides, but there is no form to use them except the import.
- **The AM still cannot load `brands.csv`**, which the decision keeps ("unchanged from today").

### Column guards checked (the AM and `account_manager_id`)

- `brands` has no fee column. Fees live in `contracts`, `contract_services` and `proposals`, which these two sheets do not touch.
- An AM cannot create a brand (`brands_insert`), and `guard_account_manager` refuses any `account_manager_id` set by a role other than the Founder, the BH or the Head of Sales. So an AM can neither create a brand owned by another AM nor name its own. The panel has the same rule.
- System and integration columns are refused at the header (`private.import_columns`), as before.
- `brand_members`: an AM may add any person in any `role_on_brand` to a brand it manages, as before. A `role_on_brand = 'account_manager'` member gets read reach only, because `manages_brand` reads `brands.account_manager_id`. The three scoped roles may not use that role.

### Decisions recorded / open

- The `account_manager` member role is refused to the scoped roles. This is my safe default, so say if it should be allowed.
- The Team Lead's "own department" uses the same department reach as brand visibility, which includes granted and delegated departments. The Ops Head's and the DMH's units include the home unit, as in brand visibility. Say if either should be narrower (home or led only).
- Q-38 in QUESTIONS.md ("Who will fill brands.csv ...") is partly answered by these decisions. I did not edit QUESTIONS.md, which is outside my write paths.

## 1. Changed files

New:
- `supabase/migrations/20261224620000_24_brand_uploads.sql`: `private.import_may_load` gains `brands` and `brand_members` for the seven roles. It is still a stable SQL invoker function with a fixed search_path, and the grants are as before.
- `supabase/migrations/20261224621000_24_brand_member_assign.sql`: `public.can_edit_brand_members` (definer, stable, `search_path = public, pg_temp`, anon cannot execute it, authenticated can), plus `alter policy` on `brand_members_insert` and `brand_members_update`. Both versions are from the P1-T24 range.
- `supabase/tests/imports/brand_uploads.test.sql`, 35 assertions:
  - A: the sheet rule per user, and refusal at run time;
  - B: brands.csv per role;
  - C: brand_members.csv per role, no oracle, reach after upload;
  - D: the scoped writes per role (in area, each out-of-area clause, the panel paths of update, move, insert and delete), brands not widened, Founder and BH full rights, the helper's shape, the policy text.

Changed:
- `spec/spec.py`:
  - `IMPORT_LOADERS` lists the real loaders: brands for the Founder, BH and Head of Sales; brand_members for those three plus the AM (own brands), the DMH (own units), the Ops Head (units overseen) and the TL (own department);
  - `loader_name()` renders the note;
  - the README paragraph;
  - the `brand_members` rls text.

  `python spec/spec.py` was run. It regenerated `templates/import/README.md`, `spec/schema.json` and `docs/05-data-model.generated.md`.
- `docs/04-roles-permissions.md` §3:
  - imports row: "import brands, brand members³" for the seven roles;
  - Brands row: "S, assign⁴" for the DMH, Ops and TL;
  - footnotes ³ and ⁴, user decisions in the style of ¹.
- `supabase/functions/import/handler.ts`: `SHEETS_BY_ROLE` (what GET /templates marks `may_upload`; shown, not enforced) mirrors the new rule. `handler.test.ts`: templates for an AM and an employee, a pin of `SHEETS_BY_ROLE`, and an AM validate that uses the AM's own token (people.csv answers 403).
- `supabase/tests/rls/24_security_r2.test.sql` and `26_security_r3.test.sql`: the sheet-rule matrices now show the new rule.
- `web/src/app/(app)/admin/imports/`:
  - `_lib/access.ts`: the seven roles are uploaders. The Founder and the BH were "read", and nobody gets "read" now; the workspace keeps its read-only mode, unused. New `readsEveryImport()`.
  - `page.tsx`: comment and no-access text.
  - `_components/ImportsWorkspace.tsx`: optional `everyImport` prop, so the history line is right for the Founder, the BH and the Portal Admin.
  - `page.test.tsx` and `_lib/messages.test.ts`: updated.
- **Outside the Writes column:** `web/src/lib/nav.ts` and `nav.test.ts`. The Imports link now shows for the DMH, Ops Head, Head of Sales, AM and TL. `messages.test.ts` pins that the link matches `importsAccess`, and the new uploaders could not find the page without it.

Types: no table, column or exposed signature changed that `database.ts` reads, except one new public function, `public.can_edit_brand_members`. **Types should be regenerated** (`supabase gen types`) so `database.ts` lists it. I did not regenerate them, because that needs the shared stack. The web code does not call the function.

## 2. Gates (real output)

| Gate | Result |
|---|---|
| `python spec/spec.py` | `ok: 113 tables, 1587 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2507 schema tests`; a second run changes nothing (same md5 for README and schema.json) |
| Import function under the Node shim (`scratchpad/p1t18/deno-shim/run.mjs`) | handler.test.ts `32 passed, 0 failed (32 tests)`; csv.test.ts `5 passed`; templates.test.ts `3 passed` |
| Import function `tsc` (strict, Deno stubs, real supabase-js types) | exit 0 |
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0 |
| `pnpm format:check` | "All matched files use Prettier code style!" |
| `pnpm test` | "Test Files 87 passed (87)", "Tests 1215 passed (1215)" |
| `pnpm build` | exit 0, "Compiled successfully in 18.3s", `/admin/imports` ◐ |
| kdb, after migration 2, chosen files | brand_uploads 35/35, 01_grants 35/35, 02_policy_shape 16/16, 03_policy_shape_t04 42/42, 11_clients 31/31, 32_role_dmh 321/321, 33_role_ops_head 319/319, 38_role_team_lead 329/329, 90_perf 53/53, helpers/00_search_path 9/9, schema/00_spec_columns 2507/2507 |
| kdb `all` on a fresh `up` of the final tree | "kdb kdb-t24 ready: 68 migrations"; **"kdb summary: files=104 tests=11479 failed_files=1"**. The one failure is `auth/session_check.test.sql` #10 (40 of 41), the known stand-in gap. `imports/brand_uploads` 35/35. `kdb.sh down t24` was run afterwards |

An earlier full run, after migration 1 only, on a fresh up: `kdb summary: files=104 tests=11466 failed_files=1`; the one failure was `auth/session_check.test.sql` #10, the known stand-in gap.

### Mutants (4, all killed; run on migration 1's rules, the budget of speed rule 3)

| # | Mutation | Killed by |
|---|---|---|
| 1 | `import_may_load` also lets the employee load the two brand sheets | A1, A2, A5 |
| 2 | the AM may load `p_sheet like 'brand%'` (brand_contacts, brand_links too) | A3 |
| 3 | `brands_insert` widened to the Account Manager | B5 |
| 4 | `brand_members_insert` widened to every Team Lead | C7, C9 |

Each was restored, and the test then passed 22/22. The four-mutant budget was spent before the second decision arrived. Its rules are covered by explicit out-of-area refusal tests, one per clause (D2, D4, D6, D8, D9), and mutants on `can_edit_brand_members` are left for the security review.

## 3. git status --short

```
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M spec/schema.json
 M spec/spec.py
 M supabase/functions/import/handler.test.ts
 M supabase/functions/import/handler.ts
 M supabase/tests/rls/24_security_r2.test.sql
 M supabase/tests/rls/26_security_r3.test.sql
 M templates/import/README.md
 M web/src/app/(app)/admin/imports/_components/ImportsWorkspace.tsx
 M web/src/app/(app)/admin/imports/_lib/access.ts
 M web/src/app/(app)/admin/imports/_lib/messages.test.ts
 M web/src/app/(app)/admin/imports/page.test.tsx
 M web/src/app/(app)/admin/imports/page.tsx
 M web/src/lib/nav.test.ts
 M web/src/lib/nav.ts
?? orchestration/reports/P1-T24-build.md
?? supabase/migrations/20261224620000_24_brand_uploads.sql
?? supabase/migrations/20261224621000_24_brand_member_assign.sql
?? supabase/tests/imports/brand_uploads.test.sql
```

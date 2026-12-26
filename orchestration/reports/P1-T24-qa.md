# P1-T24 QA (first review): brand uploads at go-live, and scoped brand member assignment

Reviewer: QA. Worktree `admin_panel-p1-t24`, branch p1-t24, head 45510b7 (draft PR #26). I committed nothing. Nothing remote was changed: I only read the PR's CI status and logs with `gh`. I read no `.env*` file and did not touch the shared stack. All pgTAP results and probes below come from my private database `kdb-t24q`. I ran no e2e locally (speed rule 1). I ran 4 mutants (speed rule 3).

## Verdict in one paragraph

The core works. The Business Head loads 10 brands and 50 members in one go. Each role loads only the rows its rules allow. Roles outside the list are refused at upload. The pins changed only where the decision says. The generic P1-T07 pins are untouched. The web, function and spec gates pass, and so does the full kdb suite. Four things keep this from passing:

- **D1 (test gap, access rule):** a mutant that drops the Team Lead's "brand has a live service of its department" clause survives all 35 tests. The builder's table says it is pinned, but it is not.
- **D2 (regression in a refused-row message):** a blank `person_work_email` cell from the Business Head now says "you may not add this row: it is outside what your role may write". Before this change it said "is required".
- **D3 (go-live order is neither explained nor possible):** the DMH, Operations Head and Team Lead rows need contract lines first. The README, the page and the refusal text never say so. No panel page or upload exists yet for contracts or contract lines, so those three roles cannot use their new right at go-live.
- **CI is red.** `supabase test db` passed in CI, but e2e failed: 1 failed and 6 flaky in `shell.spec` sign-in setup. The same kind of flake is red on p1-foundation and p1-t25 right now, so it is most likely not caused by this branch, but CI is the gate.

Verdict FAIL. D1 and D2 are small fixes. D3 needs a few sentences in the README and on the page, plus a coordinator or user decision (section 6).

## 1. Acceptance criteria (BUILD_PLAN P1-T24), with evidence

| Criterion | Result | Evidence |
|---|---|---|
| Each listed role can upload both files | PASS | Probe §0: `public.import_start` for `brands` and `brand_members` returns ok for the Founder, BH, DMH, Ops Head, Head of Sales, AM, TL (and Portal Admin, unchanged). It returns false for the Sales executive, Sales Ops, Employee, HR, Talent and Finance. Pinned in `brand_uploads` A1-A5, `26_security_r3` D-2 and `24_security_r2` D-2 |
| An AM loads rows for its own brands only, and every other row is refused with the row and reason, writing nothing | PASS | Probe §6: own brand `golive-3` gives `apply applied ok=1`. A brand it is a member of but does not manage gives `2 [-] you may not add this row: it is outside what your role may write`. A brand it cannot see gives `no brands row with this slug that you can see` (same as missing, so no oracle; C10). One refused row means the whole file is not applied (`v_applied := p_apply and v_bad = 0`; C8, B-section "one refused row writes nothing") |
| A role outside the list is refused | PASS | Probe §8: Sales executive `{"ok": false, "reason": "sheet_not_allowed"}`, Finance the same for brands. Also refused at run time (A5) |
| The README "Loaded by" column lists the roles | PASS (cosmetic note) | `templates/import/README.md` rows 12 and 14. `python spec/spec.py` re-run gives `ok: 113 tables, 1587 columns, ... 41 import templates, 2507 schema tests` and `git status` stays clean, so spec.py and README are in sync. The column lists the real loaders: brands = Founder, BH, Head of Sales. The paragraph explains that the AM, DMH, Ops and TL may upload `brands.csv` but every row is refused. This matches `import_may_load`, `brands_insert` and `guard_account_manager`. Cosmetic: "Digital Marketing Head (Agency) (own units)" and "Team Lead (department head) (own department)" have double brackets |
| pgTAP per role | PASS, except D1 | `imports/brand_uploads.test.sql` 35/35, with every one of the 14 users in A and the 7 listed roles in B, C and D. Gap: D1 |
| No grant or policy widened (P1-T07 pins unchanged) | **Superseded by the second user decision; the plan row is stale** | Migration 1 widens nothing. Migration 2 re-writes `brand_members_insert` and `brand_members_update` with the new `can_edit_brand_members`, a deliberate widening per the builder's "user decision 2026-12-24, second message" (docs/04 note ⁴). I cannot find that second decision in LOG.md or the BUILD_PLAN row, which still says "no write right is widened". **Coordinator: please confirm the decision and update the plan row.** The P1-T07 generic pins `rls/01_grants`, `02_policy_shape` and `03_policy_shape_t04` are byte-unchanged (`git diff 1a86cbe..HEAD` lists only `brand_uploads`, `24_security_r2` and `26_security_r3` under `supabase/tests/`) and pass |

## 2. The per-role table: do the claims hold?

Probed with realistic files through `import_start` and then `import_rows` (check, then apply), as each person (`request.jwt.claims` + `set local role authenticated`), in one rolled-back transaction. The probe script is `scratchpad/t24q/probe.sql`.

| Role | Claim | Measured |
|---|---|---|
| Business Head | every brand row, every member row | §1: 10 brands in one file (slug, name, legal_name, kind, status, industry, city, website, account_manager_work_email, client_since, review_cadence_months, notes): `apply applied ok=10`. §2: 50 members in one file (AM, TL, executor, DMH reviewer, Ops reviewer on each of the 10): `apply applied ok=50`. **Holds** |
| Founder, Head of Sales | every row | pinned in B and C (I did not re-probe) |
| AM | brands none; own brands' members | §6: brands `2 [account_manager_work_email] brands.account_manager_id: set only by the Founder, the Business Head or the Head of Sales (docs/04 §3)`; row with no AM `3 [-] you may not add this row...`; members as in §1. **Holds** |
| DMH | members of Agency people on brands with a live Agency service; never `account_manager` | §3: before any contract `you may not add this row...`; §4: after a contract with a `social_media` line `apply applied ok=1`; as `account_manager` refused. **Holds** |
| Team Lead | its department's people on brands with a live service of its department | §3: refused before the contract line (also on a brand it is a member of); §4 `apply applied ok=1` after it. **The code holds; the test does not pin the brand clause (D1)** |
| Operations Head | people of its units on brands with a live service of those units | §4: Agency brand refused; §5: Agency person on a Studio brand refused. **Holds.** Note N1: its home unit is `management`, so it may assign the Founder or BH to any Studio or Tech brand (§5 `apply applied ok=1`) |
| Out-of-list roles | `sheet_not_allowed` | §0, §8. **Holds** |

## 3. Usability for the real go-live flow

- **The BH loads everything in one go: yes.** 10 brands, then 50 members, two files, no errors. It works without contracts, because the BH writes through `can_edit_brand`.
- **Refused-row messages for a non-expert (probe §7, as the BH):**

  | Mistake | Message | Tells them what to fix? |
  |---|---|---|
  | slug typo `golive-11` | `[brand_slug] no brands row with this slug that you can see` | yes |
  | email typo | `[person_work_email] no people row with this work_email that you can see` | yes |
  | `Executor` (capital) | `[role_on_brand] must be one of: account_manager, team_lead, executor, reviewer, observer` | yes |
  | `24/12/2026` | `[from_date] must be a date as YYYY-MM-DD` | yes |
  | same person, brand and department twice | `[brand_slug] already exists: another row has the same brand_slug, person_work_email, department_code` | yes |
  | **blank person_work_email** | **`[-] you may not add this row: it is outside what your role may write`** | **no: D2** |
  | brands: duplicate slug | `[slug] already exists: another row has the same slug` | yes |
  | brands: AM email is not an AM | `[account_manager_work_email] brands.account_manager_id: names only an Account Manager (docs/04 §1)` | mostly (the table.column prefix and docs reference are technical) |
  | brands: `live` status | `[status] must be one of: onboarding, active, paused, notice, churned` | yes |
  | DMH, TL, Ops: brand without a contract line of their area | `[-] you may not add this row: it is outside what your role may write` | **no: D3** |

- **The go-live order: D3.**

## 4. Defects

**D1 (Medium, test gap on a new access rule).** I mutated the TL branch so that `and s.department_id = any (scope.departments))` became `and true)`: the brand no longer needs a live service of the TL's department. All 35 tests still pass. The reason:
- C9 uses `farhan` (a Sales person), so it is refused by the person clause;
- D6 row 2 uses `p1t24-seo`, which the TL cannot see, so it is refused at `import_ref` before RLS.

Nothing exercises the brand clause. The builder's table says "Refused: a brand without such a service (even one it is on)", but no test pins that. **Fix:** in C9 (or a new D-row), use the TL's own department's person (`jai`, `social_media`) on `demo-foods`, which the TL is on and which has no contract line. Expect `you may not add this row...`. I checked this case by probe (§3): the real code refuses it, and the mutant would let it in.

Also surviving: dropping the "line not ended" clause (`cs.end_on is null or cs.end_on >= today`) in the DMH/Ops branch. No test has an ended line or a cancelled or churned contract. Add one row for each (Low).

**D2 (Low-Medium, message regression).** `can_edit_brand_members` returns false for a null `person_id` *before* it asks `can_edit_brand`. Postgres checks RLS `WITH CHECK` before NOT NULL, so a BH, Founder, Head of Sales or AM who leaves `person_work_email` blank now gets "you may not add this row: it is outside what your role may write". I measured the same row with the pre-T24 policy `can_edit_brand(brand_id)` in the same transaction: `[person_work_email] is required`. The panel is affected the same way. **Fix:** test `can_edit_brand(p_brand_id)` first, or let null fall through to true for the writer branch so the NOT NULL constraint names the column. A blank `brand_slug` gave the RLS message before T24 too, so it is not a regression, but it is the same kind of unclear message.

**D3 (Medium, usability; a decision is needed).** The DMH, Ops Head and TL can assign only to brands that have a live contract line of their area.
- `templates/import/README.md` lists `brand_members.csv` at order 14, *before* `contracts.csv` (16) and `contract_services.csv` (17), both "in the panel (no uploader may write these rows)".
- The web app has no page that writes `contracts` or `contract_services` yet (they arrive with P2-T03).
- The seed has no contracts at all.

So at go-live these three roles cannot load or assign any member: every row gets "you may not add this row: it is outside what your role may write". Nothing in the README, on the page ("How to fill the file") or in the message says why. The build report's "Go-live order" note says it, but the user will not read that. **Minimum fix:**
- one README sentence (in spec.py) and one bullet on the page for the brand sheets, in plain words: "The Digital Marketing Head, Operations Head and Team Lead can add people only to brands that already have a contract with a service of their unit or department. Until contracts are entered, the Business Head loads `brand_members.csv`.";
- the matching words in the refusal, or at least in the page help.

**Decision for the coordinator/user:** keep this (the BH loads all members at go-live, which works today), or base the scoped rule on something that exists at go-live.

**D4 (Low, stale text).** `web/.../imports/_lib/messages.ts` `sheet_not_allowed` detail still says "HR loads people ..., Finance loads invoices ..., and the Portal Admin loads every sheet". It does not mention the brand sheets for the seven roles. Add them.

**Notes (no change required unless decided):**
- **N1.** The Operations Head's unit set includes its home unit `management`. So it may assign the Founder, the BH or itself as reviewer or observer on any Studio or Tech brand (probe §5). The same holds for the person/brand pairing in general: the person's unit and the brand's service unit must each be in scope, but need not be the *same* unit. Both are harmless with the seed (management people already see all brands), but the builder flagged "home or led only" as open. Worth an explicit yes from the user.
- **N2.** The AM, DMH, Ops Head and TL are offered `brands.csv` in the sheet list even though every row will be refused. The decision asks for exactly this, but a one-line hint on the page ("only the Founder, the Business Head and the Head of Sales can add brands") would save a confused upload.
- **N3.** p1-foundation has moved ahead (3654263, P1-T22 dropped, P1-T25). The branch needs a merge before it can be merged.
- **N4.** Types: `database.ts` lists `can_edit_brand_members` (+3 lines in the commit), so the "types should be regenerated" note in the build report is resolved.

## 5. Nav and the page's sheet filter

- `web/src/lib/nav.ts`: Imports is shown for `ADMIN_PAGES` (Founder, BH, Portal Admin) plus the DMH, Ops Head, Head of Sales, AM, TL, HR and Finance. That is exactly the set `importsAccess` answers "upload" for, and exactly the roles `import_may_load` lets upload something. `nav.test.ts` pins `whoSees("/admin/imports")`, and `messages.test.ts` pins that the link matches `importsAccess` for every role. The Sales executive, Sales Ops, Employee and Talent get no link and the no-access panel (`page.test.tsx`).
- The sheet filter is `templates.filter((item) => item.may_upload)` (`page.tsx`:61). `may_upload` comes from the function's `SHEETS_BY_ROLE`, which mirrors `import_may_load` role by role:

  | Role | `SHEETS_BY_ROLE` |
  |---|---|
  | the 7 roles | `brands`, `brand_members` |
  | Finance | its 3 sheets |
  | HR | its 3 sheets |
  | Portal Admin | all |

  `handler.test.ts` pins it, and `page.test.tsx` checks that each of the 7 roles is offered exactly `brands` and `brand_members`. The database enforces the rule regardless (G-04).
- The history text is right per role: "Every import" for the Founder, the BH and the Portal Admin, "Your imports" for the others.

## 6. Pins changed: is anything weakened?

- `rls/24_security_r2` D-2 `brands.csv`: the expected matrix went from Portal Admin only to `1 1 1 1 1 0 0 1 1 0 0 0 0 1`. That is exactly the 7 roles plus the Portal Admin. Finance, Sales executive, Sales Ops, Employee, HR and Talent are still 0. The other D-2 assertions are unchanged (invoices, payments, people, and "Finance cannot move its upload to brands").
- `rls/26_security_r3` D-2: every one of the 41 templates as each of the 14 users. The 7 roles get `ok={brand_members,brands} refused=39 other=0`, and every other role keeps its old line. No row went from refused to allowed beyond the two brand sheets for those 7.
- Nothing is weakened beyond the decision. The P1-T07 generic pins (`01_grants`, `02_policy_shape`, `03_policy_shape_t04`) are unchanged and pass. `02_policy_shape` still sees one permissive insert, update and select policy per table, every helper wrapped in `(select ...)`. No delete policy or grant was added.

## 7. Gates run (my runs)

| Gate | Result |
|---|---|
| `kdb.sh all` on a fresh `up` of 45510b7 (kdb-t24q) | "kdb kdb-t24q ready: 68 migrations"; **"kdb summary: files=104 tests=11479 failed_files=1"**. The one failure is `auth/session_check.test.sql` #10 ("sign-out: the session's refresh tokens went with it", have 1 want 0), the known stand-in gap. Every other file passes, `imports/brand_uploads` 35/35 included |
| `imports/brand_uploads.test.sql` alone | 35/35 |
| Import function tests, Node shim (`scratchpad/p1t18/deno-shim/run.mjs`; Deno not installed) | `40 passed, 0 failed (40 tests)` (handler, csv, templates) |
| `pnpm typecheck`, `lint`, `format:check` | exit 0, 0, 0 ("All matched files use Prettier code style!") |
| `pnpm test` | "Test Files 87 passed (87)", "Tests 1215 passed (1215)" |
| `pnpm build` | exit 0, "Compiled successfully in 21.5s" |
| `python spec/spec.py` | `ok: 113 tables, 1587 columns, 74 enums, 117 KPIs, 45 alert rules, 29 notification kinds, 41 import templates, 2507 schema tests`; no file changed |
| CI on PR #26, run 51532562610 (read only) | Web, Edge functions, Spec: pass. Database job: `supabase test db` step **success**; "End-to-end tests (production build)" **failure**: `1 failed` (`shell.spec.ts:244 a founder sees only their modules`, all 3 attempts failed in sign-in setup: stuck on `/login/test`, then `link()` got an empty user id, then no no-access heading), `6 flaky`, `106 passed`. The same `shell`/`q-threads-review` sign-in and axe flakes fail p1-foundation run 51528795286 and p1-t25 run 51532579551 now. The founder's expected nav is computed from `navForRole`, and the founder's links did not change in this branch, so the failure is very likely not caused by T24. It still needs a green re-run |

### Mutants (4, on `can_edit_brand_members`, run against `imports/brand_uploads.test.sql`)

| # | Mutation | Result |
|---|---|---|
| m1 | drop the "never `account_manager` for the scoped roles" clause | killed (D2, D6, D9) |
| m2 | DMH/Ops: drop "the person's unit is in scope" | killed (D2, D4, D9) |
| m3 | TL: drop "the brand has a live service of the TL's department" | **survived** (D1) |
| m4 | DMH/Ops: drop "the contract line has not ended" | **survived** (D1, second part) |

The original was restored after each mutant (35/35), and the database was then rebuilt fresh for the full run.

## 8. What the builder should change (round 2)

1. D1: a test that reaches the TL's brand clause (TL's own person and department, on a brand the TL is on with no contract line of its department), plus an ended line and a churned contract for the DMH/Ops branch.
2. D2: in `can_edit_brand_members`, ask `can_edit_brand` before the null check, so a blank cell says "is required" again; add a test.
3. D3: plain words in spec.py's README paragraph and on the page about contracts coming first, and that the BH loads members at go-live. The coordinator gets the user's decision on whether the scoped roles should be usable at go-live.
4. D4: the `sheet_not_allowed` text.
5. Merge p1-foundation, then get a green CI run.

FAIL

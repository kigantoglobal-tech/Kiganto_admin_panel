# P5 assign build report: the Operations Head puts people on brands in all four units

User decision, 28 Dec 2026, to "Should the Operations Head choose which people work on which client, in all four branches?": yes, for all of them; a Team Lead does it for their own branch. Built on `20104268`, branch `p5-assign`. Nothing committed, nothing remote, no `.env*`, no browser tests.

## What was done

**Database**, `supabase/migrations/20261228020000_49_operations_head_assigns.sql`:

| Changed | How |
|---|---|
| `private.brand_member_scope()` | One line, patched in place: for the role `operations_head` also `private.operations_unit_ids()` (every active unit but Management and Shared functions). Units they head stay |
| `public.brand_team_choices(brand)` (new, security invoker) | For the page: whom the caller may add, and whose time they may end. It asks `can_edit_brand_members` for each, the rule of the policies. It gives no right |
| Two comments | `brand_member_scope`, `can_edit_brand_members` |

No policy, table or column changed. Both policies of `brand_members`, the plain-words trigger, the upload of `brand_members.csv` and Handover ask that one scope, so all four follow.

**The limits are the ones that were there:** the person and a live contract line of the brand are in the same unit; a department, if named, is of that unit; never themselves, the Founder or the Business Head; never as Account Manager; no brand added or changed. The scope asks for the caller's own role, so a person who covers for an Operations Head gets nothing from it, and a grant gives no scope.

**Page** (`BrandOverview.tsx`): for the Operations Head the list under **Add a person** holds only people the database would take, **End** stands only beside places they may change, and one sentence says so when there is nobody to add. If the answer cannot be loaded, nothing is offered. For everybody else the page is as it was.

**Texts:** docs/02 (F17), docs/04 (notes 3, 4, 23), QUESTIONS.md Q-35 (second answer), training pages of the Operations Head and the Team Lead, `spec/spec.py` with what it generates (docs/05, schema.json, templates/import/README.md).

## Before and after: what all 14 roles may write

`rls/92_operations_head_units.test.sql` has a fourth world: the same rows, and the scope without the new line. In both, all 14 roles try an update of rows and new rows in every table (the Operations Head every row, the others the first three of each table and every row of `brand_members`), and put everybody of the company on a brand of each of the six units, as reviewer and as Account Manager. Each try is undone.

- The answers differ for **one role, `operations_head`, in one table, `brand_members`**.
- What differs is exactly: a place on a brand of each of the four units can be changed, and people of a unit can be put on the brand with a service of that same unit. Nobody of another unit, not themselves, not the top, nobody as Account Manager, nothing in Management or Shared functions.
- What the page offers equals what the policies take, for all 14 roles.
- A unit no longer in use drops out, a granted one does not count, a headed one does.

`access/03_full_rights_matrix.test.sql` (one real statement for each table and act, 14 roles and two covers): one old line changed, `brand_members add`, by `OH`. Three new lines: change the role on the brand, change the last day, add somebody whose unit has no service there (refused to the Operations Head).

## What a Team Lead can write in their own department that the Operations Head cannot write in the four units

Not changed; for the user to decide. Measured by running the statements of `access/03`, and twelve more, as the Team Lead of each of the seven departments and as the Operations Head, on the same rows, rolled back.

| Area | Tables | What the Team Lead does and the Operations Head cannot |
|---|---|---|
| Content | `content_items`, `social_accounts`, `reviews`, `qc_templates` | Add and change posts, name the owner and designer, pass QC or send a post back; add and change social accounts; write QC checklists and take them into use |
| Ads | `ad_accounts`, `ad_campaigns`, `ad_creatives`, `ad_change_log`, `tracking_checks` | Add, change and archive ad accounts, set caps and budgets, planned launch and priority, link a creative to its Studio item, log changes, record tracking checks |
| SEO | `seo_sites`, `seo_keywords`, `seo_issues` | Add and change |
| Influencers | `influencer_campaigns`, `campaign_creators`; Influencer Team Lead only: `creators`, `creator_outreach`, adding a creator to a campaign | Add and change campaigns, agree a creator's fee; the pool of creators and the contacts with them |
| Studio | `studio_items`, `reviews`; Studio Team Lead only: `studio_categories` | Add and change items, name the owner, do the internal review; the list of categories |
| Brand plans | `competitors`, `competitor_snapshots`, `budget_plans`, `recommendations` | Add and change |
| Client reports | `client_reports` | Write the summary |
| Scope and month | `sow_items`, `monthly_deliverables` | Write the lines of their department in a SOW draft; correct the count and explain a shortfall |
| Blockers | `blockers` | Add and change one that hangs on a brand only. Those on a task or project the Operations Head does write |
| Recurring work | `task_templates` | Add and change |
| Weekly summary | `department_summaries` | Write and submit it |
| Department | `departments` | The fields of the daily update |
| KPIs | `kpi_targets` | Targets of the department and its people |
| Hiring | `requisitions`, `candidates`, `interviews` | Raise and change a requisition, add a candidate, move them a stage, ask for an interview |
| Alerts | `alerts` | Act on an alert of the department (note, make a task) that is not their own |
| By reporting line, not by department | `leave_requests`, `access_requests`, `performance_reviews`, `handovers` | Leave, access requests, performance reviews, handing over somebody's reporting line. The Operations Head has these only for people below them in the line, as the manager; performance reviews are not part of the role (docs/04 §3) |

**Tech and AI projects:** no difference. Projects, members, milestones, releases, incidents, evaluations and defects, tasks (approving and cancelling too) and handoffs are open to the Operations Head in all four units, some of them wider than to a Team Lead.

## Tests

```
$ kdb.sh up asg; kdb.sh all asg          (fresh database, final migration)
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1      <- the known gap of the stand-in (#10)
FAIL rls/33_role_operations_head.test.sql plan=319 ok=316 not_ok=3
FAIL triggers/onboarding.test.sql plan=139 ok=138 not_ok=1
kdb summary: files=208 tests=19238 failed_files=3

$ kdb.sh test asg rls/33                  (after its three lines were corrected; same database)
ok rls/33_role_operations_head.test.sql plan=319 ok=319 not_ok=0 errors=0

$ kdb.sh test asg triggers/onboarding     (alone, three times, nothing changed)
ok triggers/onboarding.test.sql plan=139 ok=139 not_ok=0 errors=0     (3 of 3)

$ pnpm typecheck / lint / format:check
typecheck ok; lint 0 errors, 6 warnings; all matched files use Prettier code style

$ pnpm exec vitest run --maxWorkers=2
 Test Files  254 passed (254)
      Tests  4006 passed (4006)
```

- `rls/33`: the same three inserts are still refused, now by the policy and not by the "No live contract line" words: that brand has an Agency line, and the person is of Shared functions.
- **`triggers/onboarding` #75** ("a client who was active comes back without a new checklist") failed once in the full run with `P0001 stage_order` and passed three times alone. It is about the stages of a deal and touches nothing changed here. I did not look for the cause; it may fail in CI now and then.
- Changed expectations: `imports/brand_uploads` D3 to D6, D11, D17; `access/03`; `rls/33`; `rls/92`. New in `handover/02`: the Operations Head, heading no unit, hands a place on a brand to somebody of the same unit and not to one of another.

**Mutants**, each caught: the line taken out (brand_uploads 9 tests, handover 2 fail; this is the state before the change); the line given to every head (D4); `brand_team_choices` offering every place (rls/92 #15); the page ignoring whose place may be ended (3 unit tests).

## Decisions taken

1. **"All four branches" is `operations_unit_ids()`**, as for Q-35: a unit added later is included, one no longer in use is not.
2. **A brand without a live contract line** of a person's unit is refused to the Operations Head as to a Team Lead ("Contracts come first", docs/04 note 4). At go-live the Business Head still loads the members.
3. **The page was made exact for the Operations Head only**, because the brief keeps everybody else as today. The Digital Marketing Head and the Team Lead still see everybody in the list and get the refusal in words. `assignsByChoice` in `brands/_lib/brand.ts` is the one line to widen; `brand_team_choices` already answers right for all 14 roles.

## Left or uncertain

- **Types:** `brand_team_choices` is not in `web/src/types/database.ts` until the coordinator regenerates it; the call is cast (`as never`) and passes the type check with and without it.
- **Not run here:** the e2e step (`f07-brands.spec.ts`: the Operations Head ends and adds a place, and is not offered somebody of Tech, themselves or the Account Manager). GitHub runs it.
- **Speed of the page's question:** 0.4 to 0.5 s with 314 people, because the rule is asked once per person. In step with the number of people, so about 0.1 s for 50 people (worked out, not measured). It is asked only when an Operations Head opens a brand.
- LOG.md is not edited (rule for builders); the coordinator adds the line.
- `rls/92` takes longer than before: 2 min 24 s here, 37 s before.

## Files

```
 M QUESTIONS.md
 M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/training/operations_head.md
 M docs/training/team_lead.md
 M spec/schema.json
 M spec/spec.py
 M supabase/tests/access/03_full_rights_matrix.test.sql
 M supabase/tests/handover/02_handover.test.sql
 M supabase/tests/imports/brand_uploads.test.sql
 M supabase/tests/rls/33_role_operations_head.test.sql
 M supabase/tests/rls/92_operations_head_units.test.sql
 M templates/import/README.md
 M web/e2e/f07-brands.spec.ts
 M web/src/app/(app)/brands/_components/BrandOverview.test.tsx
 M web/src/app/(app)/brands/_components/BrandOverview.tsx
 M web/src/app/(app)/brands/_lib/brand-data.test.ts
 M web/src/app/(app)/brands/_lib/brand-data.ts
 M web/src/app/(app)/brands/_lib/brand.ts
?? orchestration/reports/P5-ASSIGN-build.md
?? supabase/migrations/20261228020000_49_operations_head_assigns.sql
```

# P5-L4 build report: the homes and /departments

Branch p5-l4, 2026-12-28. Package L4 of look-home-kpis.md (§3, 3a to 3c, 5b). Not committed. No database, no migration, no new dependency. The branch was moved forward to p5-design `3e89ac69` (fast-forward, L2 in it) before the first change of a shared file.

## What changed

- **One home in the prototype's order for all roles** (`components/home/WorkHome.tsx`), the Portal Admin's beside it (`AdminHome.tsx`). The four old layouts, the unit grid with its KPIs and the many boxes are gone.
  1. Title ("Company today", "Team Lead · SEO", "Access administration") and one sentence on what the person sees, with the real number of brands.
  2. Get started: one line with a bar, "Show the steps" opens it. Gone when done.
  3. The line "Your daily update is not submitted today", only while it is due or missing.
  4. The figures strip, each number a link. A sum says what is not in it ("2 accounts not counted"); nothing read is "Not known".
  5. Founder and Business Head: four branch cards; monthly fees by branch of six months beside the alerts; Pitch next; sales calls today and tomorrow. Everybody else: brand cards, alerts, calls (sales roles).
  6. Needs attention first / My work, soonest first, beside Coming up; decision cards; department gaps; scorecard (role, then department).
  7. **More for you**, below the scorecard: one card, one line for each matter, only the parts that are not 0.
- **`BrandCard`** also serves `/brands` (props: a row of `loadBrandCards`, `headingLevel`). `DepartmentTable` serves the home and `/departments`.
- **`/departments`**: the table for the Founder, the Business Head and the two heads; the people of up to four departments; a Team Lead gets the own department with its people. Other roles: no access, and nothing is asked. The menu entry is switched on (its line is out of `STILL_TO_COME`).
- **Calls table**: columns and button of the prototype ("I'll take this C1"), also on `/sales`.
- Every block loads on its own; one that is not the role's is left out; one that could not be read says so.

## Different from the prototype on purpose

- "Branch", not "unit"; the menu's coloured square instead of the dot on a branch card.
- "Monthly fees", not "Billing": the numbers are contract fees, not invoices. A line under the chart says how they are made. A month in which nothing of a branch ran counts ₹0; fees without an amount are "not known".
- ROAS and cost per lead are of the last 7 whole days, and say so.
- "Waiting for my decision" stands high, after the decisions: it is often the only way to one.
- Alerts say the severity in words. "36 more" leads to the list of all open alerts I may read, not to the Inbox, which has fewer.
- "Mark decided" opens the decision (it asks for what was decided), and stands only on those that wait for this person.
- Team Lead: no "Department gaps" (one department; the strip has its numbers). Roles that approve no task have no "Waiting for my review".
- Portal Admin: "Never signed in" instead of pending sign-ins, and Connections instead of brand links (neither is recorded for them or readable).
- "All brands" instead of "Cross-sell matrix": there is no matrix on `/brands` yet. The package that builds it changes the word in `CrossSell.tsx`.
- No Google Sheet card (parked), no "Last never": "None so far".

## Decisions

1. `role_profiles.home_page` still chooses the layout. leadership: the company blocks; manager: brands and departments; personal: no departments. It never widens anything.
2. The three KPIs on each branch card are gone, as in the prototype. The way to each branch's scorecard is in the table under More for you, not on the card.
3. The Kiganto Agency card opens `/departments`: the Agency has no page of its own.
4. The Sales executive also has the calls block: they take calls, and the prototype does not have the role.

## Files outside the package's list (small)

| File | Why |
|---|---|
| `components/home/data.ts` | loaders nobody uses any more are out (`loadMyTasks`, `loadTeamTasks`, `loadMyAlerts`, `loadKpis`); `records` on a figure; `loadDecisionBrands` |
| `sales/_lib/data.ts` | the window "soon" (today and tomorrow), lead owner and names of services |
| `decisions/_lib/data.ts` | the type of one parameter |
| `components/ui/button.tsx` | **a fault of all pages**: a link that looks like an outlined button had no border, because `border-transparent` won over `border-input`. Now the border colour stands in each variant |
| `components/data/BarChart.tsx` | wider columns in a stacked chart of up to 7 |
| `globals.css` | numbers to the left in a table that is stacked on a phone |
| `lib/units.ts` (`shortName`), `lib/nav.ts`, `lib/nav.test.ts` | the new entry; the test no longer breaks when the other three pages come |

Docs: 04 §2, 09 §4, FILE_STRUCTURE.md, the "Your Overview" line of all 14 roles in docs/training.

## Checks

```
pnpm test --maxWorkers=2 (all, once)    Test Files  2 failed | 261 passed (263)
                                        Tests  2 failed | 4126 passed (4128)
```
The two: `lib/enums.test.ts` misses `pitch_outcome` in `database.ts` (p5-a1; **the types have to be regenerated**), and a list of this package's own `tiles.test.ts`, corrected since. After that, and after the last small changes:

```
components/home                         Tests  163 passed (163)
home, departments, sales page, components/data,
menu and link guards (22 files)         Tests  510 passed (510)
typecheck       ✓ Types generated successfully
lint            ✖ 6 problems (0 errors, 6 warnings)   (none in a file of this package)
format:check    All matched files use Prettier code style!
```

New: `homes.test.tsx` renders the whole home of each of the 14 roles over a made-up company (`testing.ts`) and pins which blocks stand on it, in which order, and what each says when it cannot be read; `cards.test.tsx`, `departments/page.test.tsx`, `source.test.ts` (the old guards).

Mutants, 4 of 4 found: a sum with nothing read as ₹0; "Mark decided" for everybody who may decide; ads not read as ₹0; fees without an amount as ₹0.

**Looked at**: the test pages with the compiled CSS in the headless browser of this PC, beside the prototype's pictures: Founder 1440, 1100, 375; Digital Marketing Head, Employee, Portal Admin 1440; Account Manager by night; Employee 375; `/departments` 1200 and 375. No sideways scrolling in any. This found the button fault. It is not the running panel: no menu, no real data, another typeface.

e2e, written, linted and type-checked, **not run here**: `f01-homes`, `f19-homes` (with `/departments` for a Team Lead, a head and HR), `f27-new-person`, `shell`, `helpers/routes.ts` (axe on `/departments`).

## Open

- **Types**: `database.ts` to be regenerated (above).
- **Remarks on the page**: the Founder and the Business Head have the bar (`reviews`). The other homes and `/departments` have none until somebody makes the page keys `home` and `depts` (a migration; P5-L2-build.md).
- **L5**: the home calls the present `ScorecardTiles` once for the role and once for the department, each with its heading. Do not add `groups` at the merge: the headings would stand twice. The "Targets agreed" tile then comes once in each group. A Portal Admin's scorecard shows by itself once they have KPIs.
- `public.home_kpis` has no caller in the panel now. Left in the database.
- The speed of the whole home was not measured; it asks about as many functions as before, each block apart.

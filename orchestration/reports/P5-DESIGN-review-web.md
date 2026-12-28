# P5 design round: independent review, web side

Head `f363fbfa` (branch `p5-rev`) against `p1-foundation`, `web/` only, 28 December 2026. No code changed. Database rules and pictures were reviewed by others.

**Verdict: FAIL.** No blocker, 4 major, 23 minor. Three of the four majors show a wrong or incomplete number without saying so (point 4 of the brief); the fourth hides which ad Studio has to replace.

How: every changed page read beside its old version, in four parts (homes, KPIs and shell; brands and sales; agency and Studio; Tech, tasks, people and admin), and the e2e specs, links and calls by me. I looked at the code of all four majors again myself. "Probe" = a small test run against the real components; "read" = seen in the code only. Paths below start at `web/src/app/(app)/` unless they start with `components/` or `supabase/`.

## Major

### M1. The brand card adds the results of Meta and Google together
- **Where:** `components/home/BrandCard.tsx:24-34` (`adsWords`); the number comes from `home_brands_cards`, `supabase/migrations/20261228031000_50_home_blocks.sql:306-325`, which groups the accounts by brand only.
- **See it:** a brand with a Meta and a Google sales account. Its card on the homes and on `/brands` has one "ROAS 4.00×, last 7 days"; the cost per lead has the same fault. The brand's own page has one for each platform, so the two disagree. docs/02 F12: "Platforms and currencies are never added together." (Read in SQL and code; probe of the words.)
- **Smallest fix:** a new migration that gives `sales` and `leads` by platform, and "Meta 3.10× · Google 2.40×" on the card. Until then: no ratio when both platforms are in it. The sum of the spend may stay.

### M2. "Services by unit" on a brand contradicts the matrix on what the client pays
- **Where:** `brands/_lib/brand-data.ts` (`serviceLines`), shown by `brands/_components/OverviewBlocks.tsx` (`Fee`). It adds the lines only, and ignores the fee on the contract itself, its status and its start.
- **See it** (probe, the same data for both):

| Case | Brand page | Matrix on /brands |
|---|---|---|
| ₹50,000 on the contract, none on the line | "No monthly fee recorded" | ₹50,000 |
| Line ₹30,000, contract ₹50,000 | "₹30,000 a month, Under ₹35,000" | ₹50,000, not under |
| Contract in draft or paused | "₹50,000 a month" | nothing runs today |

- **Smallest fix:** use `brandFacts()` of `brands/_lib/list-model.ts` on the brand page too; the header then also reads `monthly_fee`, `one_time_fee`, `start_on` of the contracts.

### M3. On the ads board a brand's spend looks whole when one of its accounts was not read
- **Where:** `agency/ads/_components/board.tsx` (`SpendOfCap`, `PlatformTiles`, the Meta and Google columns); `agency/ads/_lib/today.ts:157-196` (`verdict` returns Over cap, Near cap or Low ROAS before it looks at unread accounts).
- **See it** (probe): two accounts, one near its cap, one not read. The row says "₹900 / ₹1,000" and "Near cap, Meta", nothing about the second account. Only a row that would be "On track" says "1 of 2 accounts". The strip on top counts the unread ones, but does not say which.
- **Smallest fix:** in `SpendOfCap` and the tile, add "1 of 2 accounts not read today" when `0 < read < accounts`.

### M4. A request to replace an ad does not say which ad
- **Where:** `tasks/_components/HandoffData.ts:52` (`COLUMNS` has no `ad_creative_id`) and `:170` (title of the task: "Handoff from X for Brand"); `handoffs/[id]/page.tsx`.
- **See it:** Performance ads presses "Ask Studio to replace". The handoff page and list, and the task made from it, say neither that it is a replacement nor for which ad. Only the overview on `/studio` does. The old page told people to name the ad in the remarks; that hint is gone. (Read.)
- **Smallest fix:** the ad's name from `ad_replacements()` as a fact on the handoff page and in the title the task starts with.

## Minor

**Numbers and missing data**

1. `agency/ads/_components/board.tsx:64` (`shown`): when today's results could not be read, it says "None yet" for Results and ROAS (probe). Fix: `sums === null` is "Not known".
2. `agency/ads/_lib/data.ts` (`loadToday`, `loadAccounts`): a failed read of the 7 days gives "On track", a failed `ads_accounts` gives "Not read today" for every account (probe). Fix: carry the failure and say "Could not be loaded".
3. `agency/ads/_components/board.tsx` (`costOf`, `PlatformTiles`): cost per result divides the spend of sales and lead accounts by leads and purchases together. The Totals table below keeps them apart. Fix: only when all accounts have one objective, or say "all objectives".
4. `brands/_components/OverviewBlocks.tsx` (`AdsFigures`), `brands/_lib/ads-today.ts`: ROAS says "Nothing to work it out from" when an account was not read; a failed read says "Not read yet today"; accounts not read are counted, not named (first two: probe). Fix: pass "not read" and "failed" on separately, with the names.
5. `brands/[slug]/_components/ChannelsData.ts` (`loadOwnRow`): 0 posts a week for a brand whose posts the panel does not track (G-10). Fix: not known when it has no social account and no post.
6. `agency/seo/sites/[id]/page.tsx`: the chart says "Not read" for a day; the sync says the sources send no row for a day with nothing in it. Fix: "No data for this day".
7. `tech/_components/tables.tsx:209-217`: when the values could not be loaded, the window "Approve proposal" of the Founder or Business Head has no value and says it is one they cannot see (probe). Fix: "Value: Not loaded", reload before approving.
8. The brand card counts an account in another currency as "not read"; the brand page says "in another currency". Fix together with M1.

**States**

9. `components/home/HomeFigures.tsx:51-56`: one failed read also takes the Connections and Roles figures from the Portal Admin's home. Fix: render `children` there too.
10. `kpis/page.tsx:50-69`: when `kpi_scorecards` fails, the Founder, HR or a Team Lead lands on "Your scorecard" without tabs and without a word. Fix: one line "The other scorecards could not be loaded".
11. `agency/content/page.tsx` (`failed = posts === null || late === null`): if only the late posts fail, the ten days go too. Fix: an error line for that block alone.
12. `brands/_lib/list-data.ts:40-52`: a failed read of all archived links takes every card away. Fix: the card function leaves archived links out already; drop this read and put `archived_at is null` on the links of the second query (brands that have left), which still needs it.
13. `components/alerts/PageAlerts.tsx`: reads 101 alerts under an address and drops those of sub-pages afterwards, so with more than 100 the page's own can be missing. Fix: leave the sub-pages out in the query.

**Lost, or different**

14. `brands/[slug]/_components/Competitors.tsx:436` (`ArchivedItem`): an archived competitor lost its remark badge and anchor, website and library links; Go to from an old remark outlines nothing. Fix: put `data-remark-anchor` and `ThreadBadge` back.
15. `sales/page.tsx:91`: a saved view or old address without `layout` was a board and is a table now (`layout=table` still works). Fix: tell people, or add `layout=board` to stored sales views without a layout.
16. `tech/_components/BranchLists.tsx`: an old `/tech?tab=defects&project=<Kiganto AI project>` finds nothing, and `/tech` in old notifications opens Kiganto Tech for a remark on the AI page. Fix: when the project is of the other branch, redirect to it with the same query.
17. `components/home/UpdateLine.tsx`: once the update is in, the home no longer shows its time, its remark badge or "Open today's update"; all stand on `/updates`. As in the prototype: a decision to confirm.

**Saves**

18. `agency/ads/actions.ts` (`askStudio`): somebody in Studio can ask Studio; the normal handoff form refuses equal departments. I found no database rule for it (read, not run). Fix: the same refusal, no button for them.
19. `studio/_lib/schema.ts:145-153` (`deliverReplacementSchema`): takes a day in the past; `askStudio` checks. Fix: the same check.
20. `handoffs/[id]/page.tsx:167`: "done" is offered for a replacement too, so it can be closed without the new ad, against the B6 report. Fix: for a handoff with an ad, a link to `/studio`.
21. `brands/[slug]/_components/Budget.tsx:74`: a half-typed "Add a plan" is lost when a plan for this month appears at a refresh (read). It matters more now that pages refresh live. Fix: keep the form while it has text.

**Speed** (the five worst follow below)

22. `people/page.tsx:86-92`: every tab waits for the joiner count first, three rounds one after the other, for HR, the Founder and the Business Head. Fix: count in a Suspense slot of its own.
23. `updates/page.tsx:75-80` reads today's update in the team and status views too, and `UpdateLine` makes three calls on the home of people who write none. Fix: ask `daily_update_required` first.

## The seven points

| Point | Result |
|---|---|
| 1. Nothing lost | Holds but for 14 to 17. Menu: no role lost an entry; the Portal Admin gained Performance, the leads Departments. Every old `?tab=` of a brand, `?line=`, `?issue=`, `?view=review`, `?finished=1`, `?tab=templates`, `?person=`, `?update=`, `?day=` still opens the right place. All paths in the source, the migrations and the seed lead to a page (`internal-links.test.ts` run) |
| 2. Nobody sees more | Nothing found. The score is only in `performance_scores()`, which gives null to all but the three; no column, order, note or word of it for others. No fee, deal amount or invoice in the props for Sales Ops, sales executives, unit heads, Team Leads or employees |
| 3. Saves | All go through `keepTyped` or `answerOr` (`keep-typed.test.ts` run), check the person and the input, and say it when nothing was changed. Exceptions: 18 to 21 |
| 4. Numbers | **Fails**: M1, M2, M3 and 1 to 8. Elsewhere sums over sums, India days and Indian grouping hold |
| 5. States, keyboard, 375 px | 9 to 13. Keyboard and 375 px only read; `narrow-screens`, `scroll-region` and `a11y-routes` pass |
| 6. Speed | Below |
| 7. e2e | Below |

## The five slowest pages, by calls

Counted by hand from the loaders, without the shell, the page bar and the badges.

| Page | Calls | Grows with | Smallest fix |
|---|---|---|---|
| Home | about 34 for the Founder and the Business Head (about 17 before), about 35 for the Digital Marketing Head (about 30) | no | "More for you" asks `home_section` 9 to 15 times; it takes a list, so one call can do most |
| `/sales` | about 25, and about 20 more with an open row | **1 `onboarding_checklist` per deal in onboarding** (`sales/_lib/overview.ts:243`) | one function for a list of deals |
| `/brands/[slug]`, Overview | about 30, in 4 to 5 rounds | no; reads the whole invoice list to show 3 | limit that read |
| `/tech`, `/ai` | about 4, **and 1 `tech_project_rights` per waiting proposal and per department, unit and brand** (`tech/_lib/data.ts:235-262`); about 15 for a Team Lead with 15 brands, up to the 200 rows shown | rows | one function for a list of ids |
| `/agency/content`, ten days | about 9, **and 1 `can_edit_brand_work` per brand shown** (`_lib/data.ts:171`) | brands | the same |

Next: `/studio` (about 10 and 1 `can_write_handoff` per open request) and `/calendar` (1 `meeting_conflicts` per remaining day and 50 people; at most 28 for 200 people all week).

## e2e

**I can name no spec that must fail.** I compared all 50 specs with the new pages by script: names and texts, `data-` attributes and ids, links that now have the same name as a menu entry, heading levels, and single `status`, `alert` and `form` finds; and read the steps of the changed pages where something had moved. Every mismatch had been adapted. That is reading, not running: a wrong wait, a duplicate that only shows with data, or an axe finding cannot be seen this way.

The ones I would look at first when GitHub is red, because they depend on exact counts or places:

- `q-threads-review.spec.ts:705-722`: the tiles on `/` and `/kpis?person=` must be exactly the KPIs of the role. It breaks when the Account Manager's department gets KPIs of its own, or an earlier role's KPI shows.
- `f19-kpis.spec.ts`, Performance: no "84" anywhere on two pages; any other number with 84 in it fails it.
- `f12-ads.spec.ts`: exactly one form on the account page, exactly 14 bars.
- `f27-joiner-panel.spec.ts`: compares pixels of the panel and the table at 1440 and 375 px.
- `f01-homes.spec.ts`: every number on 14 homes against the database, inside 180 seconds each; the homes now ask about twice as much.
- `look.spec.ts` does nothing without `LOOK=1`.

## What was run

- `keep-typed`, `internal-links`, `client-server`, `client-values`, `a11y-routes`, `scroll-region`, `narrow-screens`, `lib/nav`: 8 files, 266 tests passed. In `wt/p5-design/web`, as `p5-rev` has no node_modules; that worktree had moved on to `05d46124` by then, with 5 changed files under `web/src/app`, `components/home`, `components/data` and `lib`.
- Probes in `tools/review_probes/p5-design-web` (laneB, laneC, laneD, `brandcard.test.tsx`; the scripts for the specs are `e2e_*.py`). All copies were taken out of `p5-design` again.

## Not checked

- No browser, no local Supabase, no database call: 375 px, keyboard, contrast and new queries were only read. The builders of B1 to B3 say the same of their queries.
- The full unit tests, typecheck, lint and build.
- Not read closely: the parts Ads, SEO, Content, Influencers, Studio and Billing inside a brand; the day table of an ad account; `/reports` but for its changed files; loading pages; the quality of the new unit tests.
- Whether `performance_people()` gives HR more than docs/04 allows (open and overdue tasks of everybody): for the database review.
- Everything merged into `p5-design` after `f363fbfa` (live pages, latest changes).

FAIL

# P5-B4 build report: Performance ads, Meta Ads, Google Ads, one account

Branch p5-b4, from p5-design 7bd3a9fd, 2026-12-28. Package B4 of look-pages.md (section 4). Not committed. **No database change**, no migration, no new dependency.

## What changed

**/agency/ads, "Performance ads"** (P:1328-1344)
- Six figures of today: spend, share of the daily caps, results of Meta, results of Google Ads, ROAS of each.
- Two tiles that lead to Meta Ads and Google Ads: brands, spend today, "n to fix", cost per result and per click.
- "All brands, today": one line a brand with spend against the cap and its bar, Meta, Google, results, cost per result, CTR, ROAS, a status word, buttons to the platforms, remarks on the brand.
- A brand's name opens it below (`?open=<brand>`; without it, the first): its links, its accounts with cap and month, and its spend of the last 14 days as bars.
- "Accounts and results": the totals and the table of all accounts as they were, with period, platform, brand, show and saved views.

**/agency/ads/meta and /agency/ads/google**, new (P:1355-1366), one component (`_components/PlatformPage.tsx`): six figures, tabs All, Needs fixing, Sales, Leads with counts, search by brand or number, one line an account with its connection, what to do about it, and the way into the platform. The two lines in `STILL_TO_COME` are out.

**/agency/ads/[id]**: two cards on top, Limits (cap, budget and floor open for who may set them; objective, owner and targets one press away; the daily report line) and Spend of the last 14 days with the cap as a dashed line; the place of "When it converts" and "Where it converts"; ads with format, cost per result and **Ask Studio to replace** in the row; then results by period, campaigns (now with a ROAS bar), change log, tracking checks, about this account, settings.

## Where today's functions went

| Before | Now |
|---|---|
| Filter form with Apply | "Filters (n)" above the accounts; takes effect at once |
| "Change the cap, budget and targets", folded | open in the card Limits |
| "Spend day by day", 30 days | stays, under Results; the chart has its own table of 14 days |
| Link "Ask Studio for a replacement" to a new handoff | a button per tired ad. `/handoffs/new?brand=&to=` still works |
| Facts under the title | brand, platform and number in the line under the title; the rest in "About this account" |

Everything else is where it was. Old addresses and saved views work.

## Different from the prototype on purpose

1. **Results, cost per result, CTR and ROAS stand per platform**, two values in a cell. Meta and Google count differently and are never one number (docs/02 F12). Only spend is added up.
2. **No pause, no resume, no report switch, no "Reconnect"** (Q-25, docs/08). Instead: Open in Ads Manager, "Daily report at 10:30 to n contacts", and a sentence per connection state. A payment problem leads to the brand's client issues.
3. **"Low ROAS" is judged on the last 7 whole days**, for sales accounts under their floor. Sales of today are counted late, so by today every brand would look bad each morning.
4. **An account counts today only if it is connected and was read in the last 3 hours**, as on the brand cards of the home. Others are counted out in words; status "Not read today".
5. **Ask Studio asks for one thing, the day it is needed by.** A handoff must have an agreed date, and no document names a usual time, so the panel does not invent one.
6. **"Winning" and "Steady" are left out**: nothing defines them. The platform's own status and the signs of fatigue stand there. The rule stays 3.5 and 30%. ROAS per ad is not stored: cost per result instead.
7. The remark button of a brand's line is the brand's own chat. Each account has its own below.
8. Hours and places: a sentence that the panel has no such numbers yet, no empty chart. **For C1:** replace `NotByHour` (`_components/not-by-hour.tsx`, used once in `[id]/page.tsx`) with `when-where.tsx`.

ROAS is written "3.36×" on all these pages and the brand's Ads tab.

## Files outside the package (small)

- `src/lib/nav.test.ts`, `components/layout/{MobileNav,Sidebar}.test.tsx`: they pin the menu, which has the two entries now. B9 and L4 will touch the first one too.
- `e2e/f12-ads.spec.ts`, `e2e/helpers/routes.ts`, `e2e/look.spec.ts` (pictures of the new addresses).
- docs/02 F12, docs/09 §4, `docs/training/{digital_marketing_head,employee}.md`.

## Chart

`BarChart` of A0, not a new one: one series, today in blue and the other days grey, one axis from 0, the cap dashed, a table behind it. A day is a gap when it was not read, and in a brand's chart when one of its accounts was not read; the reason is written under the chart. A day that was read and on which nothing ran is a real 0. No new colours, so the palette check of P5-A0 still holds.

## Checks

`pnpm test --maxWorkers=2`, every file, once:

```
 FAIL  src/lib/enums.test.ts > enum values > match spec/schema.json exactly, enum by enum and in order
 FAIL  src/lib/auth/require-me.test.ts > pages and Server Functions under (app) > every page and its generateMetadata start with requireMe()
 Test Files  2 failed | 264 passed (266)
      Tests  2 failed | 4176 passed (4178)
```

- `enums.test.ts` was red before this package: `pitch_outcome` is missing in the generated types (P5-A1: the coordinator regenerates `database.ts`).
- `require-me.test.ts` was mine: the two new pages left `requireMe()` to the shared component. Corrected in the pages. Then that guard, the ads folder, internal links and the menu again (the full run was not repeated):

```
 Test Files  8 passed (8)
      Tests  220 passed (220)
✓ Types generated successfully
✖ 6 problems (0 errors, 6 warnings)     (none in a file of this package)
All matched files use Prettier code style!
```

Mutants, 4 of 4 found: an account that was not read lately counted as today (4 tests fail); a day nobody read drawn as 0 (2); a second request while Studio still works on the first (1); a handoff that does not name the ad (1).

axe on the rendered markup in jsdom (list, Meta page, one account, new account), without contrast: one finding, two regions with one name on the account page; corrected, and nothing found in a second run.

## Not checked

- **Nobody has seen these pages in a browser** (round2-common rule 7). Look first at: the brands table at 1440 px (ten columns) and as blocks at 375 px, the Ask Studio form in the last column of the ads table, the Limits card beside the chart.
- **No request was run against a real database.** New ones: today's rows of `ad_metrics_daily`, the Account Manager's name through the brand, `handoffs` by ad, the insert of a handoff with `ad_creative_id`. The new steps of `f12-ads.spec.ts` run them on GitHub, also that a second request is refused.
- Speed: `/agency/ads` makes about four reads more than before. Not measured.
- Somebody who reads the ad but not the handoff sees the button and is told "Studio has already been asked" when they press it (as P5-A1 section 3 says).

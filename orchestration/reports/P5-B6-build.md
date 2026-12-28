# P5-B6 build report: Kiganto Studio and Influencers

Branch p5-b6, from p5-design f6a7b940, 28 December 2026. Package B6 of look-pages.md (sections 7 and 8). Not committed. No database change, no new dependency.

## Kiganto Studio (`/studio`)

The page opens on an **Overview**; the board has its own tab.

- **Output this month by service:** a bar for each Studio service, "13/23", for all brands the reader opens. Behind plan, no plan and not counted yet are said in words, never as 0.
- **Creative replacement requests** beside it: the open handoffs that name an ad, soonest due first, with the ad, the brand, who asked and the day it is needed by (red when late). Above them: "A tired ad is replaced within 5 working days of its alert." The number is read from the setting `creative_replacement_working_days`; without one the sentence is left out.
  - **Accept**, for whoever the database lets accept. The person who does it, and declining with a reason, stay on the handoff's page (the row links there).
  - **Replacement delivered** needs the finished item: delivered, files checked, same brand. The item goes to the team that asked, as an ordinary handoff that carries it, and only then the request is done. A second press after a broken first one goes on where it stopped.
- **Packages by brand:** a card a brand with a bar for each SOW line, its alerts and remarks, and "Not taken: ...". Brands behind plan first.
- **Production board** (`?tab=board`): the board as it was, filters behind **Filters (n)**, saved views, Categories, New item. Any filter in the address opens it, so the brand page's link and saved views work as before.

Item, new item (`?brand=` chooses the brand) and categories have the new look; every form is still there.

## Influencers (`/agency/influencers`)

- **The best first**, by the prototype's rule: views per follower × 40 + engagement × 4 + review × 6 + 1 for each campaign. The rule stands under the table.
- "Not rated" when a number is missing: these come after the others. Do not use comes last.
- **Top in sector** for the first of a sector with at least three rated creators.
- **Sector** stands alone, shows its counts and takes effect at once; platform and reach are behind **Filters (n)**.
- **Log outreach** in the row opens the existing form in a window.
- Outreach, Campaigns, Usage rights, and the creator, campaign and entry pages have the new look. On a phone each row is a block.

## Different from the prototype on purpose

| Prototype | Panel | Why |
|---|---|---|
| "Creators" | "Influencers" | the menu's word |
| +1 on a package | left out | finished items count by themselves; a Team Lead corrects the count on the brand's page |
| "Replacement delivered" in one press | asks for the finished item and the day the new ad is to be live | a request is never closed without its ad |
| Bars of all services on one scale | each bar is delivered of its own plan | photos and videos are not one measure; a service sold in two units has two bars |
| "29K" | 29,000 | exact numbers, as everywhere |
| A creator without a review counts as 0 | "Not rated" | missing is said |

## Decisions

1. The order uses one sum of unlike numbers, as the prototype does and look-pages.md question 2 sets as the default. It is never shown as a mark (G-11).
2. "Top in sector" is shown only to who reads the whole creator database. Others do not know who is best.
3. Campaigns that were cancelled for a creator, or for which they were turned down, no longer count in the list's Campaigns and Brands columns; the creator's page still lists them.
4. The list reads no rate card and no fee. Fees are where they were, for the same people.
5. "Late only" is a choice under Filters now (**Delivery**), because `FilterBar` has no tick boxes.
6. The platform moved into the second line of a creator, the last contact beside Log outreach.
7. Whoever cannot read the brand's contracts (Team Lead, employee) gets no contract status: a service of a contract that ended may still count as taken for them. It is never wrongly listed as "Not taken".

## Checks

`pnpm test --maxWorkers=2`, all files (after it only a variable in an e2e spec was renamed):

```
 Test Files  276 passed (276)
      Tests  4316 passed (4316)
```

```
typecheck      ✓ Types generated successfully
lint           ✖ 6 problems (0 errors, 6 warnings)   (none in a file of this package)
format:check   [warn] src/lib/nav.ts   (fails; see Left 3)
```

Mutants, 4 of 4 found:

```
replaced scope planned twice               1 failed | 75 passed
closing right not asked before handing over 1 failed | 75 passed
a missing review counted as 0              1 failed | 115 passed
top in sector for everybody                1 failed | 115 passed
```

## Not checked

- **Nobody has seen these pages in a browser**, and 375 px was not measured. Look first at the two filter groups beside each other and the outreach window on a phone, and the creator table at 1280 px.
- **No request ran against a real database or API.** New ones: `department_deliverables` and `ad_replacements` through the API, `can_write_handoff` asked per open request, and the two writes of Replacement delivered. The unit tests replace the database. The new steps of `f13-studio.spec.ts` and `f13-influencers.spec.ts` go through them on GitHub; they are type-checked and linted, not run.
- The creator list reads every creator the person sees, for the order and the counts. Not timed.

## Left

1. **The 5 working days are shown, not enforced.** In "Ask Studio to replace" (package B4) the asker still types any date. To fill in the right day, or to show it on each request, the web must not count working days itself (G-09). Smallest database addition: one column `replace_by` in `ad_replacements`, and a function that gives the day for a tired ad.
2. Which item replaced which ad is recorded only as two handoffs of the same day and brand. A direct link would need a column on the handoff. `ad_creatives.studio_item_id` exists for it, on the Ads side.
3. `src/lib/nav.ts` fails `format:check` on this branch. It came with the collecting branch and is not of this package, so it was not touched.

## Files outside the package

`web/e2e/{f13-studio,f13-influencers}.spec.ts`, `web/e2e/helpers/routes.ts` (one address), docs/02 F9 and F13, docs/09 (two rows), `docs/training/{employee,team_lead,operations_head}.md` (one line each).

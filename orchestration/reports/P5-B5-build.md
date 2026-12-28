# P5-B5 build report: Social media (content calendar) and SEO

Branch p5-b5, from p5-design d6236cbe, 28 December 2026. Package B5 of look-pages.md (sections 5 and 6). Not committed. No database change, no new dependency.

**The coordinator first:** make the database types again. `department_deliverables` is not in `web/src/types/database.ts` yet, so `loadMonthPlans` (`agency/content/_lib/data.ts`) calls it with a cast. The cast can go when the types are made again.

## Social media (`/agency/content`)

- **This month, planned against published:** a bar for each brand, "8/12", and below it "2 scheduled · 1 in work · 1 still to plan". Brands behind plan first, ten open, the rest folded.
  - The plan is that of the SOW lines counted in posts, with what was delivered on them. Without such lines it is the monthly plan of the brand's social accounts, against the posts of the month that went out. The row says which.
  - "No plan recorded" and "Not counted yet" are said, never 0.
- **Add a post** beside it: brand, date, time, account (of the chosen brand only), format, title; then the post opens. The long form stays behind **New post**.
- **Next 10 days**, the new first view: a card a day, late posts above them, the next step as a button. Month, week and list are the other views.
- Filters are behind **Filters (n)**, saved views beside it.
- Post, new post, social accounts and QC checklists have the new look; nothing on them went away.

## SEO (`/agency/seo`)

- **One table of seven columns:** brand and website; clicks with their change in percent; keywords at target; priority issues open; next action (the oldest open priority issue, whose it is and when it is due); Search Console and Google Analytics; remarks. On a phone each row is a block, on the keyword and issue lists too.
- **A website's page** has all numbers as a figure strip, and new: a bar chart of the clicks of each of the 28 days. A day that was not read is a gap.
- The SEO tab of a brand (`BrandSeo.tsx`, not changed) shows the same new table.

## Different from the prototype on purpose

| Prototype | Panel | Why |
|---|---|---|
| Title "Content calendar" | "Social media" | the menu's word |
| "scheduled through the Meta, LinkedIn and YouTube APIs", button Schedule | "Mark as scheduled" | the panel does not post anywhere |
| Approve on the card | opens the post | QC, approval and the client's answer need a form |
| Yellow bar below half | yellow when the database says the SOW line is behind | half is no measure on the 5th of a month |
| "Keywords in top 10" | "Keywords at target" | KPI SEO-04 |
| A sentence for who may not add a post | the plan takes the whole width | nothing to do there |

## Decisions

1. An address with a day and no view opens the month: the alert "Posts behind plan" links that way.
2. Which brands get step buttons, the database answers (`can_edit_brand_work`, once per brand shown).
3. A SOW line counts as posts by its unit (posts, reels, stories, carousels, shorts, videos, blogs, newsletters); when the unit is empty or vague ("nos", "pieces"), by the name of the deliverable. A brand whose line is worded otherwise falls back to its accounts.
4. Search Console and Google Analytics open from the property entered on the website; only without one from the brand's saved links, because a brand can have several websites. The two addresses are built from Google's usual form and were not opened.
5. "To internal review" is called **Send for review** now, on the post's page too, so both places use one word. From client review it is "Back to internal review".
6. Impressions, sessions, key events and the owner left the SEO list; the website's page has them. The average position stays in the list, because one can sort by it.

## Checks

`pnpm test --maxWorkers=2`, all files:

```
 FAIL  src/lib/enums.test.ts > enum values > match spec/schema.json exactly, enum by enum and in order
-   "pitch_outcome",
 Test Files  1 failed | 265 passed (266)
      Tests  1 failed | 4201 passed (4202)
```

The one failure is not of this package: `pitch_outcome` (A1) is in the spec and not in the generated types. It goes when the types are made again.

```
typecheck      ✓ Types generated successfully
lint           ✖ 6 problems (0 errors, 6 warnings)   (none in a file of this package)
format:check   All matched files use Prettier code style!
```

Mutants, 4 of 4 found: the plan counted twice when a new scope takes over; step buttons on brands one does not work on; "not counted yet" as 0; the newest priority issue as next action.

## Not checked

- **Nobody has seen these pages in a browser** (rule 7), and 375 px was not measured. Look first at the short form beside a long list of brands, the day cards at 375 px, and the SEO table at 1280 px.
- **The new reads were not run against a real API.** `loadSites` filters and sorts inside embedded lists (`tools.links`, `priorities`), and `loadMonthPlans` calls a function the types do not know. The unit tests replace these reads. The e2e steps go through both; GitHub runs them.
- The e2e specs are written, linted and type-checked, not run.

## Files outside the package

`e2e/f11-content.spec.ts`, `e2e/f13-seo.spec.ts`, `e2e/helpers/routes.ts` (three addresses more), `e2e/shell.spec.ts` (one word: the page's title), docs/02 F11 and F13, docs/09 (two rows), docs/training/employee.md (one row).

## Left

- Rows as blocks on a phone have no explicit table roles, which look-pages.md section 0 asks for: that belongs in `components/data/Table.tsx` (L1), for all pages at once.
- The remark window and the settings page still say "Content calendar" for this page (`components/threads/model.ts`, `admin/settings/_lib/settings.ts`, `threads.pages()`).

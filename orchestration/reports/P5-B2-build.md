# P5-B2 build report: one brand

Branch p5-b2, from p5-design, 28 December 2026. Package B2 of look-pages.md (section 2) and the open point on the team choices at the end of look-common.md. Not committed. No database, no migration, no new dependency. Nothing was opened in a browser and no query was run against a database (see "Not checked").

## Where everything is now

Five tabs as in the prototype. The parts of a tab stand in a second row under it. **Every part keeps its old `?tab=` address**, so nothing is redirected.

| Tab | Parts (`?tab=`) |
|---|---|
| Overview | `overview` |
| Services and scope | `scope` (new), `work`, `content`, `ads`, `seo`, `influencers`, `studio`, `billing` |
| Competitors and channels | `competitors` |
| Budget plan | `budget` |
| History | `history`, `reports` |

- `?tab=links` opens Overview with the form of Quick access open.
- `?line=` (alerts and remarks on a SOW line) opens Services and scope, also with `tab=overview`. `?issue=`, `?from=&to=`, `#brand-about` and `#brand-reviews` work as before.
- Parts a role may not open are left out, by link too, by the same rules as before. The parts of a team the brand buys nothing from stand apart ("Not in the contract: Content, SEO") and still open. With no contract line recorded, or services that did not load, nothing is set apart.

## What changed

- **Head:** alerts, name, one line (sector, city, client since, Account Manager, health), status and remark badge to the right. Services and contract line moved to "Services by unit".
- **Overview:** Quick access (platform buttons, "+ name" for missing ones, account numbers) beside Health; Services by unit with fee a month and "Under ₹35,000" (from `settings.billing_rules`) beside the team; Ads today; delivered this month as bars; last 3 invoices with Mark sent and Preview; 8 open tasks; then client issues, contacts, account reviews, about the brand.
- **Edit links:** one form for the ten usual platforms (new action `saveLinks`). Only changed addresses are written, never over a newer change; new ones are added last, in one go, and a second press after no answer adds nothing twice. Own names, other platforms and Archive are in the list below it, as before.
- **Services and scope:** table of the signed SOW lines, "Not recorded" in red for a service of the contract without a line, "Record scope" for who writes SOWs in a deal (Founder, Business Head, Account Manager). Then This month as bars that open to the details of before, Correct the count included, and the earlier months.
- **Competitors and channels:** six channel cards; competitors in one table with the brand itself first; the actions of a competitor in a row below it; recommendations beside their form.
- **Budget plan:** this month's plan beside its form, bars for the shares, other months below. No suggested shares.
- **History:** monthly reports and newest remarks left, the timeline right.
- **Team choices exact** for Team Lead and Digital Marketing Head too: `assignsByChoice` is gone, all three area roles ask `brand_team_choices`.
- `Disclosure` looks like a small button everywhere it is used (ads account page too). `Panel` can have a card, a line under the title and a button beside it.

## Different from the prototype on purpose

1. A second row under two tabs. The prototype has no Work, Content, Billing and so on; they had to stay.
2. No "+1" on the bars, no invented shares, no pause.
3. Results and ROAS of Meta and Google stand apart, never added up. No CPC: the brief does not list it.
4. Channel cards have no "Needs attention": nobody has set a limit. The chip says how the panel is connected; a fall is red. Reach is the reach of each day added up, and the card says so (28 days of single people are not stored). WhatsApp: "The panel does not count WhatsApp conversations".
5. The panel's own blocks (issues, contacts, reviews, about) stand below the prototype's blocks. The brief says "under Team"; I kept the prototype's order whole and put them after the open tasks.
6. The table of people with End and Add a person is folded in under the team ("Change the team").
7. "Not taken", without the word pitch: the pitch log is on the brands list (B1).
8. In the brand's own row, "What they do differently" is not filled; a platform with an account that was never read is "not known", not 0.

## Outside the list, small

`web/e2e/helpers/routes.ts` (two addresses), `web/e2e/look.spec.ts` (finds the parts under the tabs), `web/e2e/f1-sign-in.spec.ts` (heading "Timeline"), `web/src/narrow-screens.test.ts` (one line less, see Checks), docs/02 (F6, F7, F23), docs/04 note 4, docs/09 §3, four training pages. `billing/_components/BrandBilling.tsx`, `reports/_components/BrandReports.tsx` and `BrandSeo.tsx` are not changed: they get their look from L1.

## Checks

```
pnpm test --maxWorkers=2 (all, once)
 FAIL  src/narrow-screens.test.ts > brands/[slug]/_components/Deliverables.tsx > names the columns of every grid for a phone
 FAIL  src/lib/enums.test.ts > enum values > match spec/schema.json exactly, enum by enum and in order
 Test Files  2 failed | 266 passed (268)
      Tests  2 failed | 4193 passed (4195)
typecheck      ✓ Types generated successfully
lint           ✖ 6 problems (0 errors, 6 warnings)   (none in a file of this package)
format:check   All matched files use Prettier code style!
```

- `enums.test.ts` is **still red**, and not from this package: A1 added `pitch_outcome` to the spec and `web/src/types/database.ts` is not regenerated yet (P5-A1-build.md). The coordinator regenerates it.
- `narrow-screens.test.ts` checks the grids of a list of files. `Deliverables.tsx` has no grid any more (its cards are one list), so I took its line out of the list; the file passes now. The full run was not repeated after that; that file, `enums`, and the tests of `brands/_lib` and `brands/actions` were.
- New classes were run through the project's Tailwind compiler: all are generated.

Mutants, 4 of 4 found: `?line=` opens Overview (1 test fails); only the Operations Head asks `brand_team_choices` (2); fees shown without the right to see them (1); a link saved without comparing its version (1).

e2e, written, linted and type-checked, not run: f06 (scope tab, bars on Overview), f07-brands (form with every platform, Change the team, internal brand, axe and no sideways scrolling on eight parts), f07-brand-edit, f23, f29.

## Not checked

- **Nobody has seen this in a browser.** Look first at: the competitors table at 375 px and at 768 px with a form open, Quick access with its form open on a phone, the two rows of tabs at 375 px.
- **The new reads have not run against PostgREST.** Tables, columns and foreign keys were checked in the generated types and the spec. The joins to look at: `ScopeData.ts` (`sow_items` with `sows`, `services`, `departments`), `ChannelsData.ts` (`social_accounts` with `social_metrics_daily`, `ad_creatives` with `ad_accounts`), `loadBrandHeader` (`services` with its team and branch). f06 and f07 pass through the first and the last.
- Speed: Overview reads more than before (ad accounts, month, invoices, tasks). Not measured. `brand_team_choices` (0.4 to 0.5 s with 314 people, P5-ASSIGN) is now asked for Team Leads and the Digital Marketing Head too.

## Left

- A Team Lead may write SOW lines of their department (docs/04), but the panel has no page for them to do it: they get no "Record scope". It was so before.
- Texts in other packages still say "on the brand's Billing tab", "the Overview tab" and "under This month". They are still true; Imports could name Services and scope.

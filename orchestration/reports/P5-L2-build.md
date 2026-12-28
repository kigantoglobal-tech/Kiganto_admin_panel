# P5-L2 build report: the shell

Branch p5-l2, from p5-design (four branches, A0 and L1 in it), 2026-12-28. Package L2 of look-home-kpis.md (§1e, 1f, 2). Not committed. No database, no migration, no new dependency.

## To do at the merge

1. **Switch on the new entries.** `STILL_TO_COME` in `web/src/lib/nav.ts` lists four addresses. Take a line out when its page is merged; the entry then shows in the menu, on the phone and in the search window.

   | Line | Page of | Entry | Who gets it |
   |---|---|---|---|
   | `/departments` | L4 | Departments | Founder, Business Head, Digital Marketing Head, Operations Head, Team Lead |
   | `/agency/ads/meta`, `/agency/ads/google` | B4 | Meta Ads, Google Ads, under Performance ads | whoever has Performance ads |
   | `/admin/roles` | B9 | Roles and visibility | Founder, Business Head |

   Nobody has to remember it: `internal-links.test.ts` reads the same list and fails while a page is there and its line is too.
2. **`PageBar` stands on no page yet.** L2 may not change page files. The page packages put it in: `<PageHead above={<PageBar pageKey="brands" />} ...>` instead of `PageRemarksBar`. Until then the remarks button stands where it was, now at the right end of its row, and there is no alerts box. A page test that mocks `PageRemarksBar` mocks `@/components/layout/PageBar` instead (it reads the database).
3. **Page keys `home` and `depts` are not made**: they need rows in `threads.pages()` and `settings.page_owners`, and this package has no migration. The home of the Founder and the Business Head can use `reviews`. The other homes and `/departments` have no remarks bar until a package with a migration adds the keys (and `PAGES` in `components/threads/model.ts`).

## What changed

- **Frame:** the top bar goes over the whole width with the product at its left; the menu (232 px, folds to 56) stands below it. The offline line stands under the top bar, over the page only.
- **Top bar, right:** search, name and role, account menu, theme, remarks (blue number), bell (red number); 34 px with a border, 40 on touch.
- **Menu:** Workspace, Clients, the branches, Management, Admin, with the prototype's names, order and colours. Every entry has a coloured square (`NavMark.tsx`), filled on the current page. The number is plain and red. Projects, Handoffs, Blockers and Handover, Access requests, Delegation are behind "More" at the end of their group; it opens by itself on one of its pages and shows the sum of its numbers. The phone's list shows everything openly.
- **New names:** Overview (Home), Daily update (Updates), Sales pipeline (Sales), Reviews and decisions (Decisions), Performance (KPIs), Access mapping (People and roles). The search window finds each by its old name too. **Titles of the pages are the page packages' work**: some still have the old word.
- **Breadcrumbs:** only on records, above the page, no longer in the bar.
- **Page bar:** `components/layout/PageBar.tsx` = `PageRemarksBar` (right-aligned) and `components/alerts/PageAlerts.tsx`: the open alerts of the page and of the records under it, by the matching of the menu, projects of Kiganto AI and Kiganto Tech apart. RLS decides what is read. At most 100; more is said as "More than".
- **AlertStrip** has the same look: red-tinted box, "3 alerts on this task", four lines, the rest one press away, the severity in words, the whole line one link.
- **Remark button of a KPI tile:** 32 px square with the number on its corner.
- **Log-in and an account without a person:** two halves with numbered steps (`SplitPage.tsx`). The log-in asks for no address and says nothing about who works here.
- **Docs:** 09 §1, §2, §3, §4, §5; 03 §4 and §5; FILE_STRUCTURE.md; the menu words in docs/training, docs/12 and the runbook.

Nobody gained or lost an entry: `nav.test.ts` compares all 14 roles, with every department, with what they had.

## Different from the prototype on purpose

- The four branches as the user drew them, without a heading, in place of "Agency" and "Units"; Content calendar is Social media, Creators is Influencers.
- "Kiganto OS", not "Company OS"; a search in the bar; no "Switch user"; no footer about sample data; the menu can fold.
- Pages the prototype does not have stay, at the end of their group or under More. The Digital Marketing Head gets no Sales pipeline (docs/04).
- Numbers on every entry (docs/03 §4), not on Ads and Inbox only. **Meta Ads and Google Ads show none of their own**: an alert opens `/agency/ads/<id>`, which does not say the platform, so it counts under Performance ads.
- Icons are 60 % of their colour by day (72 % in the prototype) and dark, not white, on a filled square by night: 3:1. Overview and Meta Ads are lighter by night for the same reason.
- "n more alerts" opens in the box. The prototype sends people to their Inbox, but a Founder or head reads alerts here that are not in theirs.
- Alerts say the severity in words; the remark button of each alert stays.
- "What happens next" says that nothing is logged or sent by itself, because that is so (default of Q-C).
- The phone keeps its bottom bar.

## Files outside the package's list (small)

`components/threads/RemarksList.tsx` and `components/notifications/NotificationBell.tsx` (look of the two bar buttons), `components/data/LinkChips.tsx` (its two drawings moved to `platform-drawings.tsx`, which the menu uses too), `src/internal-links.test.ts`, `e2e/shell.spec.ts`, `e2e/smoke.spec.ts`. `globals.css` and `theme-contrast.test.ts` are not touched.

## Checks

```
pnpm test --maxWorkers=2 (all, once)   Test Files  1 failed | 261 passed (262)
                                       Tests  1 failed | 4106 passed (4107)
typecheck       ✓ Types generated successfully
lint            ✖ 6 problems (0 errors, 6 warnings)
format:check    All matched files use Prettier code style!
```

The one failure was a line of a test of this package ("more than two entries" in the top level of the menu; Talent has two groups now). Corrected, then again: src/lib, layout, alerts and internal links: `Test Files 42 passed (42), Tests 753 passed (753)`

Mutants, 4 of 4 found: entries of unbuilt pages shown (20 tests fail); projects of Kiganto AI not told apart in the alerts box (1); one icon too light (1); More closed on its own page (1).

New tests: `NavMark.test.ts` (contrast of every square, day and night), `PageAlerts.test.tsx`, `login/page.test.tsx`; more in `nav`, `Sidebar`, `AppShell`, `AlertStrip`. The new classes were run through the project's Tailwind compiler: all are generated.

e2e, written, linted and type-checked, not run here: `shell` (opens More, the new name of the home entry, the page of an account without a person with axe and 375 px), `smoke` (title of the log-in).

## Not checked

- **Nobody has seen this in a browser.** Pictures from GitHub should come before the merge: menu open, folded and on a phone, a record page, log-in at 1440 and 390, day and night.
- The breadcrumb of a brand or person still says "Details": the name is only known to the page.
- 375 px was worked out, not measured. At 320 px the product's name in the top bar may be cut short.

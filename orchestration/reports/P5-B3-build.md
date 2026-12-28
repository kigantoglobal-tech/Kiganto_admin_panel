# P5-B3 build report: Sales pipeline and a deal

Branch p5-b3, from p5-design 3e89ac69, 2026-12-28. Package B3 of look-pages.md (section 3). Not committed. **No database change**, no migration, no new dependency.

## What changed

**/sales** (P:1405-1418), from top to bottom
- Page bar with the alerts of the page, title, one line with the whole way of a deal, Saved views, New lead.
- Calls board (L4's file, not touched). Leads to assign: first for Sales Operations, after the calls for the others.
- **Proposals waiting for a reply**: days since it was sent, follow-up date (red when late), Account Manager, **Log follow-up** in the card.
- **Invoices for this month**: sent, not sent, **Mark sent**.
- **Growth plans**: every open deal at that stage or later, "Not recorded" in red, plan file, Record, remarks.
- **Where clients drop**: `sales_funnel`, a bar per step, the weakest step in red with a sentence.
- **Billing rules check**: open deals under a minimum, by the database's own mark.
- **Every opportunity**: table by stage: client (services, lead owner, AM), stage and days, C1 / C2, next action, follow-up, deed. A click on a row opens it in place (`?open=<code>`): what is left to do, the move, calls, growth plan, SOW, follow-up, remarks, "Open the deal". The code leads to the deal's page.
- **Onboarding**: "7 of 10 done" per running deal, with a link to its checklist.

**/sales/[code]**: title with code, stage, days and remarks; the line of the 13 steps; two columns. Left the work: stage, calls and growth plan side by side, proposals, pro forma and payment, SOW, contract, onboarding. Right the facts: amount, details, lead, history.

**/sales/new**: the new look only.

## Where today's functions went

| Before | Now |
|---|---|
| Board first, table on request | Table first, "Show as board" (`?layout=board`) |
| Open, Active clients, Lost, Nurture, All, only my deals | the same pills above the table; the page does not jump |
| Lost: stage and reason; Nurture: date | the same columns in those two lists |
| Expected a month | second line under the deed; its own column for who sees no prices |
| "Back to sales" on a deal | the line "Sales pipeline / OPP-…" above the page (L2) |
| Lead section (first contact, duplicate, disqualify) | left under Stage while the deal is a lead, right afterwards |
| Everything else on a deal: call forms with their meetings and drafts, clash questions, proposal versions, SOW lines, approval, signature and withdrawal, contract and terms, onboarding | same components, same anchors (`#calls`, `#sow`, …), same actions |

The stale-form checks are untouched. The move in an open row is the same `StageMover` with the same "somebody moved this deal" check; "Go to calls" and the like lead to the deal's page from there. A deal that leaves the list by a move is named above it, with its new stage.

## Different from the prototype on purpose

1. **The Head of Sales does not mark invoices sent** (docs/04: reads them). They get "Open the invoice". Mark sent: the brand's Account Manager, Finance, the Founder, the Business Head. Without an invoice there is nothing to mark: "Not added by Finance yet", or "Add the invoice" for who may.
2. **"9 sent. 3 not sent yet"**, not "9 of 12": the database gives no number of all monthly invoices that are due, and adding the two is not the same (an invoice without a contract counts as sent).
3. **Mark sent means today.** Another day, or taking it back, is on the invoice.
4. **Finance sees the invoices card too**: they read and write invoices already, and they open /sales.
5. **Follow-up and growth plan open in the page, not in a small window.** Record leads to the deal's own form, which has more fields.
6. **The weakest step** is the share lost of the deals decided there. Deals still going or parked are not counted as lost. It is named from 10 deals on. Deals loaded at a later step are left out, and the page says how many.
7. **Days in stage are not red after 7 days**: the panel has an alert for a stuck deal, and its badge stands in the row.
8. **No "7 days" in the note about reminders**: that number is a setting.
9. **Lost deals are not in the first list**; they have their own, with the reasons.
10. **Onboarding is not ticked on the list.** A box needs its record or a reason, which the deal has.
11. **Sales and Sales Operations** see neither deed, invoices nor rules (docs/04 §6), and the page does not ask for them.
12. The steps are the panel's 13 (docs/02 F3): Negotiation instead of "Proposal sent". It says "not recorded" when the history does not have it.

## For the merge

- **L4** changes `CallsBoard.tsx`, and with it `loadPlannedCalls` in `sales/_lib/data.ts` and one test in `sales/page.test.tsx`. This package changes other lines of those two files; the props of `CallsBoard` are the same. Not merged here.
- **`OpenRow.tsx`** is a copy of B8's file of that name (tasks). When both are in, one of them can move to `components/data`.
- **`RecordForm` and `StageMover`** choose one or two columns by their own width now, not by the window's. The billing and brand pages use `RecordForm` too.
- **Types**: `sales_funnel` is not in `database.ts` yet. Nothing here needs it, the client is not typed.

Outside `sales/**`: `e2e/f03-sales.spec.ts`, `e2e/helpers/routes.ts` (board and an open row instead of `layout=table`), docs/09 §4, docs/training (Account Manager, Head of Sales, Sales executive, Sales Operations).

## Checks

```
pnpm test --maxWorkers=2 (all, once)   Test Files  2 failed | 262 passed (264)
                                       Tests  2 failed | 4150 passed (4152)
typecheck       ✓ Types generated successfully
lint            ✖ 6 problems (0 errors, 6 warnings)   (none in a file of this package)
format:check    All matched files use Prettier code style!
```

The two failures:
- `src/lib/enums.test.ts`: `pitch_outcome` is in the spec and not in `database.ts`. Known from P5-A1; it goes when the coordinator regenerates the types.
- `src/lib/auth/require-me.test.ts`: `namesOf`, exported here, did not start with `requireMe()`. Corrected. Then again, with sales, billing, brands, lib/auth and the source guards: `Test Files 57 passed (57), Tests 961 passed (961)`. The full run was not repeated.

Mutants, 4 of 4 found: a deal without a price gets a deed of 0; Mark sent offered to the Head of Sales; the reasons in an open row lead to the list and not to the deal; a brand that is not theirs shown as "no checklist".

axe on the rendered markup of /sales with an open row and of a deal: nothing found (contrast and page regions switched off, jsdom has no layout). Every class name of the changed files is known to the project's Tailwind compiler.

## Not checked

- **Nobody has seen these pages in a browser** (round2-common rule 7). Look first at: the open row at 375 px, calls and growth plan side by side at 1440, a form open inside the narrow right column, the steps line on a phone, all by night too.
- **The new reads were not run against a real database**: `proposals_public`, `growth_plans`, `calls`, `invoices` (count), `sales_funnel`, `onboarding_checklist` are tested with a stand-in.
- **Speed**: /sales makes about 12 reads more, side by side in two rounds, one more per deal in onboarding, and an open row reads the whole deal. Not measured.
- The e2e steps (follow-up from the list, the open row at 1280 and 375 px with axe, no price on the list for a Sales executive) are written and type-checked, not run.

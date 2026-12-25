# P2-T03 build report: the sales pages

Worktree `C:\Users\ADMIN\Downloads\admin_panel-p2-t03`, branch `p2-t03`, from `b71ab76`. Nothing is committed.
No migration was added and `web/src/types/database.ts` was not touched.

## Result

Built, with all web gates passing. **It must be merged together with P2-T02's rework (Q-15).** The deal page reads SOW
columns that only the rework has (`file_url`, `start_on`, `end_on`, `review_requested_at`, `approved_by`,
`approved_at`). On the database at `b71ab76` the deal page shows "could not be loaded" for every role that may see SOWs.

The rework was not merged yet, so I built against the uncommitted draft in the P2-T02 worktree as it was on
2026-12-25 around 12:50 IST. If its names change, see "After the merge".

The e2e spec is written, typechecked and linted. It has **not been run**.

## What was built (`web/src/app/(app)/sales/`)

| Page | What |
|---|---|
| `/sales` | Planned calls (today, tomorrow, next 7 days) with "Take this call"; deals as a board or a table with days in stage; views for open, active, lost (stage and reason) and nurture. Filters are in the URL. |
| `/sales/new` | A lead added by hand. |
| `/sales/[code]` | Amount, stage picker, details, calls with the C1 and C2 forms, growth plan, proposals and follow-ups, invoices (read only), contract, SOW, stage history. |

- **Amounts (Q-15).** No approve button, waiting state or approval filter on proposals or contracts. An amount below the
  minimum gets a plain note and blocks nothing. The remarks button is always visible, and the notification's
  `?tab=remarks` link opens the remarks.
- **SOW.** Draft, waiting for approval, approved, sent, signed. Only the Business Head and the Founder get the approval
  panel. It is drawn from the object that is sent back as `seen`, and shows keys it does not know too. After a
  `stale_approval` it shows the new values, marks what changed, and needs a new click.
- **Refusals.** The database's own sentence, plus a link to the section that fixes it. What was typed stays.
- **The `select` trap.** All forms keep their values in state and do not use React form actions. Tested after a refused
  and after a successful save.
- **Two people at once.** A save is refused if the record changed since it was opened. A call can be taken once.
- **Drafts.** Call forms save a draft of the answers 5 seconds after a change.

Places left for later tasks, marked in the code: P2-T04 (`Sow.tsx`), P2-T05 (`#onboarding` in `[code]/page.tsx`),
P2-T09 (`page.tsx`, below the calls).

## Checks

| Check | Result |
|---|---|
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0, no warnings |
| `pnpm format:check` | exit 0 |
| `pnpm test` | exit 0: 94 files, 1,325 tests passed (68 of them new, in 4 files) |
| `pnpm build` | exit 0; ran before the last edit, which changed one test file only |
| e2e | not run (no local e2e) |
| 4 mutants | all caught (approve with other values, overwrite a hidden price, claim a taken call, clear the form on refusal) |

**Database probe.** On a private database built from the P2-T02 draft (container removed afterwards) I ran the spec's
flow in SQL as the real roles, with the columns and functions the pages use:

- Onboarding was refused without a SOW, and again when the SOW was approved but not signed. It went through after signing.
- An approval with old values was refused with `stale_approval`.
- `sow_approval_values` was null for the Account Manager.
- The Sales executive got null prices and no SOW rows.
- The Business Head got one `deal_amount` notification, linking to `/sales/<code>?tab=remarks`.
- The spec's cleanup SQL left no deal behind.

This does not replace the e2e run: the pages have not been opened in a browser.

One of the new tests failed once in a late run: it clicked Save again while the button still read "Saving". The fault was
in the test, not the form. It now waits for the button, and that file then passed 5 times in a row.

## Shared files touched

- `web/src/app/(app)/tasks/_shared/alert-badges.ts`: `"opportunity"` added to the `recordType` type.

## After the merge

1. Regenerate the database types. `web/src/lib/enums.ts` will then fail typecheck until `sow_status` has a tone for
   `in_review` (suggest `attention`) and `approved` (suggest `info`).
2. The SOW approval names are in `sales/_lib/sow-approval.ts`. The other SOW columns are in `_lib/data.ts` and `_lib/schema.ts`.
3. Run `web/e2e/f03-sales.spec.ts` in CI.

## Limits to know

- **Contracts and invoices** need a brand, which exists only from onboarding (P2-T05). Before that the page says so and
  asks for pro forma and payment details in the stage note.
- **An unassigned Account Manager** cannot see a deal's calls (docs/04), so cannot take them. The prototype lets any
  Account Manager do it.
- **Sales Ops** can add a proposal version but gets no price field, so that version starts without a price, and it
  becomes the deal's latest.
- **Contract forms** leave out performance fees, GST rate and payment terms.
- The spec adds a second active Business Head while it runs, as `f09-f22-registers.spec.ts` does.

## Decisions needed

1. Should any Account Manager be able to see and take unclaimed calls? Default: no, as docs/04 says.
2. Should Sales Ops be able to add proposal versions, given they cannot enter a price? Default: yes, as docs/04 says.

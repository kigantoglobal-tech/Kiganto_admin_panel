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

# Round 2

On top of `1e62d11` (P2-T02 round 3, billing and calendar merged in, types regenerated). Nothing is committed. The sales migration
`20261225020100` is changed in place; no new migration, and no table or column that the pages read is new.

## Pages (P2-T02 "What P2-T03 must change")

| Point | What | Test |
|---|---|---|
| 1 | The deal page reads SOW lines without the ones taken off | `_lib/data.test.ts` (new) |
| 2 | "New SOW version" does not copy lines taken off | `actions.test.ts` |
| 3 | "Take off" on each line until the SOW is signed, for those who edit it. The page says it clears the approval. | `actions.test.ts`, `page.test.tsx` |
| 4 | Wording for the contract's values; "No contract fee yet"; a difference is bold and red. The approved value and the contract's stand next to each other. | `_lib/sales.test.ts`, `forms.test.tsx` |
| 5 | The contract section says what another fee or term does, and to enter the fee first | `page.test.tsx` |
| 7 | The spec's cleanup also empties `private.sow_contract_prices`. That is now always needed: each approval writes a row there. | the spec's SQL was run on kdb |

Also added: "Committed months" on the contract (it now matters and was not shown), and a refusal about the contract links to the contract, not to the SOW.

**`web/e2e/f03-sales.spec.ts`**: a second line is added and taken off, the approver does not see it, nothing can be taken off after signing, and SOW version 2 starts
without it. The spec is typechecked and linted. **It has not been run**, so F3 in a browser is still unproven.

## Database: the contract's term counts like its fee

- **What is compared:** each contract of the deal with the SOW's dates and the proposal's months, or with the term the approver saw on the contract. Start, end and
  months, each where both sides have it. An end and a number of months are compared with each other too: 1 February plus 12 months is 31 January or 1 February.
- **No length yet:** a contract with neither an end nor months differs from nothing. Filled in later, it is compared then.
- **Before signing:** a difference clears the approval. **After signing:** the SOW stays; the move to onboarding, and from there to active, is refused. Saving the contract always works.
- **`sow_approval_values`:** `contract_terms` (one entry for each contract: `start_on`, `end_on`, `term_months`) and `contract_term_differs`. They replace `contract_term_months`, which
  showed only the longest.
- **Told:** `deal_amount`, titled "Contract term is not the agreed one" or "Contract term changed", once for each real change, not to whoever made it.
- **After active:** nothing of this applies. Renewals and new dates are not told, do not clear the approval of the next SOW version, and do not block the way back from nurture.
  The fee keeps its rules from round 3.

> The dates or the length of the contract are not what was approved with SOW version 1. Set them back, or write a new SOW version, get it approved and have the client sign it.

## "Nothing left to compare"

It was a real gap: someone could take the contract off, finish onboarding, and attach it again with any fee or term. **Closed.** Each approval remembers whether the deal had a contract, a
fee and a length, at the approval or since. If one of them is gone at the gate, the move is refused until a contract at the approved fee and term is there, or a new SOW version is approved and
signed. Taking off, cancelling, and emptying the fee or the length are all covered. A deal that never had a contract is not held up.

## The billing test (CI on `1e62d11`)

`triggers/billing.test.sql` #2 and #3 typed `renewal_on`, which `guard_contracts` refuses. The test now shows: a renewal by the end date works and `renewal_on` follows; a typed one is refused,
alone or with a new end date; a renewal by months alone works; a contract with no end and no months has no renewal date, also after another change. `renewal_on_derive` does fire after the guard, so no
ordinary renewal is refused. No migration was changed for this.

## Tests

All database results come from kdb. Fresh `kdb.sh up`, then `kdb.sh all`, on the final tree:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=115 tests=12106 failed_files=1
```

`auth/session_check` #10 is the known kdb gap.

**This was the second full run.** The first, on the same tree, had 12,106 tests and also failed `triggers/joiner_setup` #15, #22 and #103 ("no audit row holds a private value": 10 rows instead of 0). That file passed
alone on a fresh database (187 of 187) and in the second full run. The likely cause is chance: its check looks for bare digits such as `99901` anywhere in the audit log, and the seed makes random ids. I counted
264 of them, eight in exactly 10 rows, which gives about 1.5% for each new database. I did not prove it for that run, because its database was already gone. The file is P1-T21's and I
did not change it; CI can fail on it once in a while.

`triggers/sales.test.sql` has 144 tests (was 125), `triggers/billing.test.sql` 78 (was 75). `python spec/spec.py` gives no further diff.

| Web | Result |
|---|---|
| `pnpm typecheck`, `lint`, `format:check` | exit 0 each |
| `pnpm test` | exit 0, 1,670 tests passed (85 in the sales folder) |
| `pnpm build` | exit 0 |

**Two real sessions**, the first holding its transaction open for 4 seconds (a manual probe, not in the suite; the second waited each time):

| First | Second | Result |
|---|---|---|
| Head of Sales changes the months | BH approves the old values | refused as stale |
| BH approves | the months change | the approval is cleared, back to `draft` |
| the months change | AM signs | refused, not approved |
| SOW signed; the months change | the move to onboarding | refused |
| SOW signed; the move to onboarding | the months change | both succeed; the gate to active is then shut |
| SOW signed; the contract is taken off | the move to onboarding | refused |

The first runs of this probe were void (wrong shell, then broken output settings). The table is the last run.

**Mutants** (4; the control and restored runs were clean):

| Mutant | Result |
|---|---|
| The gate ignores the term | killed (3) |
| A contract taken off opens the gate | killed (2) |
| The term still counts after the deal is active | killed (2) |
| The next SOW version copies lines taken off | killed (1) |

One mistake the new tests caught while I worked: an unknown length was read as 1,200 months, so a contract with a length differed from an approval without one.

## Files outside this task's own

- P2-T02's: `20261225020100_06_triggers_sales.sql`, `triggers/sales.test.sql`. P2-T06's: `triggers/billing.test.sql`.
- `docs/02` F3 to F5, `docs/03` §6, `docs/04` note 7. `spec/spec.py` is unchanged.
- **`web/src/types/database.ts` does not need to be regenerated.**

## Limits to know

- **A deal can still become active without ever having had a contract**, and one added afterwards can have any fee or term. The Business Head and the Founder are told of the fee, not of the term. See the decision below.
- If neither the SOW nor the proposal has an end or months, and the approver saw no contract, any length later passes: there is nothing to compare it with. The start is compared.
- A contract attached to the wrong deal after the approval, and taken off again, also shuts the gate until the right one is there.
- With two or more contracts on one deal, two that swap their terms are not noticed as long as the fees add up the same.
- A line taken off cannot be put back from the page (the database allows it); add it again.
- `renewal_on`, the service lines' own dates and the notice terms are not part of the comparison.

## Decision needed

Must a deal have a contract at the approved fee and term before it becomes active? Default: no, as now. A yes closes the first limit; it belongs with the onboarding checklist (P2-T05).

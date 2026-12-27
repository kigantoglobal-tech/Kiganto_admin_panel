# P2-T02 build report: the sales database

Worktree `C:\Users\ADMIN\Downloads\admin_panel-p2-t02`, branch `p2-t02`, from p1-foundation `e33f5a5`. Nothing is
committed. No web page or file under `web/` was changed.

> Round 2 (at the end) replaces what this report says about approvals: proposals and contracts are no longer approved,
> the SOW is. Round 3 makes the contract fee follow the approved price. The section "For P2-T03, P2-T04 and P2-T05" is
> already the round 3 version.

## Result

Done. The full database suite passes on a fresh database, except the one known kdb gap (`auth/session_check` #10).

## What was built

| Migration | What |
|---|---|
| `20261225020000_02_sales_columns.sql` | `proposals.services`, `proposals.below_billing_rule`, `proposals.review_requested_at` (from `spec/spec.py`). People may update only `note` on `opportunity_stage_history`. |
| `20261225020100_06_triggers_sales.sql` | Stage gates and history, call forms, the billing rule, SOW and growth plan guards, approvals, RPCs, backfill of existing rows. |
| `20261225020200_09_alert_rules_sales.sql` | The 7 sales rules of docs/02 F3, and `below_billing_rule` of F4 as an 8th. |

**Stage gates** hold for every writer, including the database owner. They add up by target stage, so skipping a stage or
going through nurture does not avoid one.

| To move to | The deal needs |
|---|---|
| C2 or later | a completed C1 call with its form complete |
| Growth plan or later | the same for C2 |
| Proposal or later | a growth plan that was presented |
| Pro forma | a proposal that was approved and sent |
| Payment or later | the latest proposal version sent or accepted; from here, one stage at a time |
| Onboarding or later | a signed SOW |
| Lost | a reason |

**Billing rule.** 35,000 rupees a month per service category and 1,00,000 a deed, from `settings.billing_rules`. The result is
true, false, or empty while there is no price. Empty needs an approval, like true.

**Approvals.**
- The approver passes back the values the page showed. If any of them changed, the approval is refused.
- A proposal's approval clears when its file, price, term or services change (R2-L1).
- A contract's approval clears when its brand, price, term, dates or service lines change (R2-L2).
- A contract needs an approval only below the rule or without a price (O-10). Without one it is neither signed nor active.
- A signed or active contract cannot be re-priced below the rule.

## Tests

- New: `supabase/tests/triggers/sales.test.sql` (66) and `supabase/tests/alerts/09_sales_rules.test.sql` (36).
- Database results come from kdb, not the shared stack.

Fresh `kdb.sh up`, then `kdb.sh all`, on the final tree:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=108 tests=11657 failed_files=1
```

Two earlier `all` runs were stopped before the end. They showed the pinned tests listed below, and one deadlock that I caused by
running other test files against the same database at the same time. `python spec/spec.py` run again gives no new diff.

**Approve-after-change race**, two real sessions at once, the first holding its transaction open for 4 seconds. This is a manual
probe, not part of the suite; the suite covers the same orders in one session.

| First | Second | Result |
|---|---|---|
| AM changes the price | BH approves the old values | refused as stale; not approved |
| BH approves | AM changes the price | the change waits, then clears the approval; status `revised` |
| Head of Sales changes a service fee | BH approves the contract as it was | refused as stale; not approved |
| BH approves the contract | Head of Sales changes a service fee | the change waits, then clears `approved_by` |

**Mutants** (4, each restored afterwards):

| Mutant | Result |
|---|---|
| Onboarding ignores the SOW | killed (3 tests) |
| `approve_proposal` ignores what the approver saw | killed (2) |
| A service line change keeps `approved_by` | killed (1) |
| Any SOW, signed or not, ends `sow_not_signed` | killed (1) |

`pnpm typecheck` was not run: no file under `web/` changed.

## For P2-T03, P2-T04 and P2-T05

**Functions**

| Function | Use |
|---|---|
| `opportunity_stage_checks(p_opportunity_id)` | Each other stage with `blocked_reason` (null means the deal can move). For the board and the stage picker. |
| `move_opportunity(id, stage, note, lost_reason, nurture_until)` | Moves a deal as the caller, with the history note. A plain update of `stage` meets the same gates. |
| `sales_call_form(kind)` | `place, key, label` of each required field. Save the answers in `calls.notes` as `{"key": value}`. |
| `sow_approval_values(p_sow_id)` | What the approver approves. **Null for anyone but the Business Head and the Founder**, because it holds the price. |
| `approve_sow(p_sow_id, p_seen)` | `p_seen` is that object, unchanged. Only the Business Head and the Founder, their own SOWs included. |

`approve_proposal`, `approve_contract`, `proposal_approval_values` and `contract_approval_values` are gone, in every form.

`sow_approval_values` returns `version`, `file_url`, `start_on`, `end_on`, `reporting_cadence`, `items` (a list of `service`, `deliverable`,
`quantity_per_month`, `unit`, `department`, `timeline`, `exclusions`, `acceptance_criteria`, `goal_metric`; services and departments as codes)
and, for a deal: `proposal_version`, `value`, `monthly_value`, `term_months`, `services`, `below_billing_rule`, and from its contract
`contract_monthly_fee`, `contract_one_time_fee`, `contract_term_months`, `contract_fee_differs` (all four null while no contract has a fee). `items` leaves out lines taken off. For a SOW without a deal, the contract's
`monthly_fee`, `one_time_fee`, `term_months`, `contract_services` and `below_billing_rule`.

**SOW steps** (plain updates of `sows.status`, except the approval)

| From | To | Who, and what it needs |
|---|---|---|
| new | `draft` | The SOW's writers. Any other status is refused on insert. |
| `draft` | `in_review` | Writers. File link, start date, one line and a price (`sow_incomplete` names what is missing). |
| `in_review` | `approved` | `approve_sow` only. |
| `approved` | `sent`, `signed` | Writers. Signing needs `signed_on` (from the approval date to today), `client_signatory`, and `signed_file_url` as an https link. `sent_on` is filled in if empty. |
| any unsigned | `draft` | Writers. Clears the approval. |

- Before signing, a change of the file, dates, cadence, a line, or the proposal's price, term, services or file clears the approval and puts the SOW back to
  `draft`. A new proposal version does too. `sow_items.owner_person_id` is not part of the approval and stays editable, also after signing.
- A fee on the deal's contract that is not the approved price also clears the approval before signing. After signing, the move to onboarding or active is refused (`stage_gate`) until the two match or a new version is approved and signed.
- `sow_items.archived_at`: set it to take a line off, set it to null to put it back. Read lines with `archived_at is null`.
- After signing, all of that is refused (`sow_signed`). A change is a new SOW version. Signing it supersedes the older ones; nobody sets a signed SOW to `superseded` by hand.
- `approved_by` and `approved_at` are readable by everyone who reads the SOW.

**Proposals** need no approval: `drafting`, then `sent`, then `accepted`. `in_review` and `approved` are refused. A change of price, term, services or file after sending
makes it `revised`; send it again.

**Notification `deal_amount`** opens `/sales/<code>?tab=remarks`, which the P2-T03 page already handles.

**Errors.** Show `message` as it is. `details` is a stable code: `stage_gate`, `stage_order`, `lost_reason`, `call_closed`, `moved_parent`, `needs_approval`,
`not_approver`, `not_waiting`, `stale_approval` (reload the values and ask again), `sow_incomplete`, `sow_unsigned_fields`, `sow_signed`, `sow_dates`, `bad_link`,
`unknown_service`.

**Columns the system fills; do not send them**
- `opportunities`: `code`, `stage_entered_at`, `owner_assigned_at`, `won_at`, `lost_at_stage`, `brand_id`, `crm_lead_id`. A new deal always starts as `lead`.
- `calls`: `notes_complete`, `notes_submitted_at`.
- `proposals`: `version`, `below_billing_rule`, `sent_at`, `last_follow_up_at`, `approver_id`, `approved_at` (the last two are no longer used). `services` defaults to the deal's.
- `contracts`: `below_billing_rule`, `renewal_on`, `approved_by` (no longer used).
- `sows`: `version`, `written_by`, `proposal_id`, `review_requested_at`, `approved_by`, `approved_at`. `growth_plans`: `version` and the author.

**`below_billing_rule` is now hidden like the price.** Read it from `proposals_public`, not from `proposals`.

**P2-T04.** Count only lines with `archived_at is null`, also when a deliverable or studio item is linked to one. The lines of a signed SOW are frozen in the database now, so that part of your task is done.

**P2-T05.** Add the onboarding checklist gate for `active` in `private.sales_stage_blocker`. The `onboarding_incomplete` alert rule is not built, and no
BUILD_PLAN row names it.

## Files touched outside this task's own

- `spec/spec.py`: 3 `proposals` columns, and the inputs of `proposal_approval_waiting` and `below_billing_rule`. Regenerated from it: `docs/05`, `docs/06`,
  `spec/alert_rules.json`, `spec/schema.json`, `spec/schema.sql`, `supabase/tests/schema/00_spec_columns.test.sql`.
- **`web/src/types/database.ts` must be regenerated** by the coordinator (new columns, new RPCs, changed approval signatures).
- Tests of other tasks whose pinned behaviour changed:
  - `alerts/01_engine_shape`, `alerts/07_rule_values`, `alerts/qa_p1t13_probes`: 15 rules became 23.
  - `rls/02_policy_shape`, `rls/27_column_guards`: the new guard triggers and approval signatures.
  - `rls/27`, `rls/29`, `rls/qa_p1t04b_probes`: approvals pass the values; the fixture proposal is priced above the rule, because the Head of Sales may no
    longer approve one below it. The column matrices of `contracts` and `proposals` show the system columns as refused.
  - `rls/12_catalogue`: its fixture SOW is `sent`, not `signed`, because a signed SOW is frozen.
  - `triggers/qa_p1t05_probes`: its rolled-back delete of a deal first removes the deal's history row.
  - `rls/13_sales` and the role files `rls/30` to `rls/43`: history counts include each deal's first row; moving a proposal to another deal is refused (P0001);
    fixture contract K1 costs 6,00,000 a month, and its photography line 35,000, because adding a
    service to an active contract below the rule is refused.

## Decisions needed

1. Q-15 is answered (round 2).
2. **Pro forma and payment are not tied to an invoice or a payment.** Invoices and contracts need a brand, but F5 creates the brand only at onboarding. Until
   that is settled, someone can move a deal to Payment without a recorded payment.
3. **Who builds `onboarding_incomplete`?** Suggested: P2-T05.

## Known limits

- The limits of round 1 were about approvals; see round 2.

# Round 2

Q-15 as answered on 2026-12-25, and the first security review (`P2-T02-security.md`). The three migrations are changed in place.

## Built

| Point | What |
|---|---|
| Approvals removed | No approval of proposals or contracts: functions, blocks and states are gone. `proposal_approval_waiting` now covers only tech projects (docs/02 F21). The `below_billing_rule` alert is gone, and is switched off where it was already seeded. |
| SOW approval (H-1) | `sows` has `proposal_id`, `start_on`, `end_on`, `file_url`, `review_requested_at`, `approved_by`, `approved_at`, and the statuses `in_review` and `approved`. The price is not on `sows`: it is read through the linked proposal. |
| Gate (M-1) | The latest SOW version must be approved, signed, and carry the latest proposal. Checked on every entry to onboarding or later, also from nurture and lost. |
| Informing (M-2) | `deal_amount`: one notification each to the Business Head and the Founder, per real change. Whoever made the change is not told. |
| Alerts | `sow_approval_waiting` (3 days; Business Head, then Founder). `sow_not_signed` uses the same check as the gate. |
| M-3 | Only the Business Head changes `services.min_monthly_fee` (the Founder has no write access to `services`). |
| L-1 | A call keeps its deal and kind once it was held or written up, so cancelling it first no longer helps. |
| L-2 | `below_billing_rule` is hidden with the price; unknown service codes are refused. |
| L-3 | The reason of a lost deal is corrected only by the Head of Sales, the Business Head or the Founder. |
| Amounts | Fees and values cannot be negative; a term is at least 1 month. |

There is no rule about who wrote the SOW, as the user decided.

## Tests

`triggers/sales.test.sql` (96) and `alerts/09_sales_rules.test.sql` (36) are rewritten for the new rules. Per role: all 14 roles try to approve a SOW written
by the Founder, the Business Head, the Account Manager, the Head of Sales and the Portal Admin; only the first two approve, their own included. All database results come from kdb.

Fresh `kdb.sh up`, then `kdb.sh all`, on the final tree:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=108 tests=11682 failed_files=1
```

That one is the known kdb gap. The full run before it also failed 4 pins in `rls/01_grants` and `rls/03_policy_shape_t04`: the lists of hidden columns, which now
include `proposals.below_billing_rule`. I updated them and ran everything again on a fresh database. `python spec/spec.py` run again gives no new diff.

**Two real sessions at once**, the first holding its transaction open for 4 seconds (a manual probe, not part of the suite; the second session waited each time):

| First | Second | Result |
|---|---|---|
| AM changes a SOW line | BH approves the old values | refused as stale |
| BH approves | AM changes a line | the approval is cleared, back to `draft` |
| AM changes the price | BH approves the old values | refused as stale |
| BH approves | AM changes the price | the approval is cleared, back to `draft` |
| AM signs | AM changes a line | refused, signed |
| AM adds a new SOW version | Head of Sales moves the deal to onboarding | refused: version 2 is not approved |
| Head of Sales moves the deal to onboarding | AM adds a new SOW version | both succeed; the deal was already in onboarding |
| AM adds a new proposal | Head of Sales moves the deal to onboarding | refused: newer proposal than the signed SOW |

**Mutants** (4, each restored):

| Mutant | Result |
|---|---|
| The gate takes a signed SOW that nobody approved | survived at first: the alert test signed with a future date, so it proved nothing. Test corrected; now killed (4) |
| `approve_sow` ignores what the approver saw | killed (4) |
| The lines of a signed SOW change | killed (1) |
| Coming back from nurture is not checked | killed (2) |

**Web** (in a scratch copy with the main checkout's packages, because this worktree has none, and with the two new statuses added to the types by hand): `kinds.test.ts` and
`enums.test.ts` pass (15). `tsc` showed no error in the changed files. It did show errors in `e2e/helpers/axe.ts` (that checkout lacks `axe-core`) and in two pages that need Next's
generated types. The Deno tests were not run.

## Files touched outside this task's own (round 2)

- `spec/spec.py`, and everything it generates: docs/03a, 05 and 06, `spec/*.json`, `spec/*.sql`, `supabase/seed/reference.sql`, `supabase/tests/schema/00` and `01`, `templates/import/README.md` and `sows.csv`.
- `supabase/functions/import/templates.ts`: regenerated. Deno is not installed here, so I ran its own `renderTemplates` with node.
- `docs/02` F3 to F5, `docs/03` §6 (new part "Deal amounts and SOWs"), `docs/04` §3 (note 6) and §6.
- `web/src/components/notifications/kinds.ts` (the new kind) and `web/src/lib/enums.ts` (two SOW statuses). **P2-T03 also edits `enums.ts`.**
- **`web/src/types/database.ts` must be regenerated.** Until then `enums.ts` does not match it. The uncommitted change to that file is not mine.
- Other tasks' tests: `alerts/01`, `threads/01`, `rls/01`, `rls/02`, `rls/03`, `rls/27`, `rls/29`, `rls/30`, `rls/31`, `rls/37`, `rls/qa_p1t04b_probes`, `rls/qa_p1t04b_r3_probes`. The prices raised in round 1 are back to the old values in `rls/27`, `rls/29`, `rls/qa_p1t04b_probes` and role files 30 to 43.

## Known limits (round 2)

- **The deal's amount is the price of its latest proposal.** `opportunities.expected_monthly_value` is an estimate and tells nobody. Contract fees that differ from the proposal tell nobody either.
- **Approvers are not notified when a SOW is sent for approval.** They see it in the panel, and by alert after 3 days.
- **No "return" action** for a SOW the approver does not accept: they write a remark, and the writer changes it.
- A file behind a link can be changed without the panel knowing. The approval covers the link, not the content.
- Team Leads and employees can open the SOW file, so prices should not be in it.
- SOWs signed before this change have no approval. Deals already in onboarding stay there; a deal still before it needs a new SOW version.
- A SOW does not move between a deal and no deal; write a new one (`rls/37` D15 is pinned to that).
- W06 (moving a proposal to another deal) still stops at the trigger, so the update policy is not proved there.
- Two people changing two versions of the same deal's SOW at the same moment can meet a Postgres deadlock: one gets an error and tries again.

# Round 3

The five points of 2026-12-25 09:43. Started again from `fb913e0`; the migrations are changed in place. I reused most of the interrupted attempt (`wip/p2-t02`)
as a patch, after reading it line by line. The changes I made to it are listed under "Changed from the attempt".

## Built

| Point | What |
|---|---|
| M-1, informing | A fee on a deal's contract that is not the proposal's price sends `deal_amount`, and so does every later change of it. One per real change; whoever made it is not told. |
| M-1, before signing | Such a fee clears the SOW's approval. `sow_approval_values` shows the contract's fees next to the proposal's, so a fee changed since then is refused as stale. If the approver approves a different fee they saw, that fee is the approved price. |
| M-1, after signing | The SOW stays signed. The move to onboarding, and from onboarding to active, is refused with a plain message until the fee matches or a new SOW version is approved and signed. |
| M-1, the comparison | Monthly and one-time are compared separately; an empty part counts as zero. No fee at all on the contract: nothing to compare. A contract is never refused because of its amount. |
| L-1 | A price taken out is told, with the price before. So is a change of services alone that puts the price below the minimum. |
| L-2 | Sending a SOW for approval notifies the Business Head and the Founder at once, not the sender. It reuses `decision_needed` ("A decision is waiting for you"), so the list stays at 29 kinds. No amount in the text. |
| L-3 | `sow_items.archived_at` takes a line off before signing, or puts it back. It clears the approval. The line is not in the approval values, does not count as a deliverable, and no longer lets its Team Lead or owner see the SOW. |
| L-4 | The leftovers in `spec/spec.py`, the generated files, BUILD_PLAN rows P2-T02 and P2-T03, and `seed.sql:261`. |

**Which contracts count for a deal:** those that name it, and the one named by its latest SOW version that names one. Ended and cancelled contracts do not count. Several add up. The
contract's own fee counts first, else the sum of its service lines.

**Changed from the attempt**
- It added up the contracts named by every open SOW version, so signing a new version could change the total and block the deal. Now only the latest version's contract counts.
- A SOW version withdrawn before signing loses its signing date, so it cannot stand in for the signed version's contract.
- The new price helpers in `private` can no longer be executed by signed-in people.
- A fee on a deal with no proposal price has its own title.
- The three failing tests were test errors, as reported: two read old data inside one statement, one compared times inside one transaction.

## Tests

`triggers/sales.test.sql` has 125 tests (was 96). All database results come from kdb. Fresh `kdb.sh up`, then `kdb.sh all`, on the final tree:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=110 tests=11800 failed_files=1
```

That one is the known kdb gap. `python spec/spec.py` run again gives no new diff.

Earlier runs, for the record:
- The full run before this one (11,799 tests) also failed `rls/30` #308 and `rls/31` #307. Both count the approver's notifications: 5 instead of 4. The fifth is right: fixture contract QA-K7 has a fee and its deal
  OPP-0004 has no proposal price. I updated both pins.
- One full run before that is not evidence: another agent wrote to the same scratch file, and I stopped the run.
- Two mutant runs were void, because the script did not reach the database (0 tests ran). The run below starts with a control.

**Two real sessions**, the first holding its transaction open for 4 seconds (a manual probe, not in the suite; the second waited each time):

| First | Second | Result |
|---|---|---|
| Head of Sales changes the fee | BH approves the old values | refused as stale |
| BH approves | Head of Sales changes the fee | the approval is cleared, back to `draft` |
| Head of Sales adds a second contract | BH approves the old values | refused as stale |
| BH approves | Head of Sales adds a second contract | the approval is cleared |
| SOW signed; the fee changes | the move to onboarding | refused, with the message below |
| SOW signed; the move to onboarding | the fee changes | both succeed; the move to active is then refused |
| SOW signed; the fee is set back | the move to onboarding | moves |
| Head of Sales changes the fee | AM signs | refused, not approved |

> The fee on the contract is not the price approved with SOW version 1. Set the fee back to the approved price, or write a new SOW version, get it approved and have the client sign it.

**Mutants** (3; control and restored: 125 of 125):

| Mutant | Result |
|---|---|
| The onboarding gate ignores the contract fee | killed (4) |
| A differing fee keeps the approval | killed (5) |
| A line taken off still counts as a deliverable | killed (1) |

Not run: anything under `web/` (no file there changed), Deno, e2e, and the real Supabase stack.

## What P2-T03 must change

1. **`_lib/data.ts`, the `sow_items` query:** add `.is("archived_at", null)`. Without it, lines taken off still show.
2. **`actions.ts`, `createSow`:** add the same filter where it copies the lines of the old version. Without it, **lines taken off come back in the new version**.
3. **`Sow.tsx`:** a "Take off" button on each line while the SOW is not signed. It updates `sow_items.archived_at` to the current time. Say that it clears the approval. The people who can edit the line can do it.
4. **`_lib/approval-values.ts`:** wording for four new keys: `contract_monthly_fee`, `contract_one_time_fee`, `contract_term_months` (in months) and `contract_fee_differs`. All four are null while no contract has a fee, so show
   "No contract fee yet", not "No price yet". Make `contract_fee_differs = true` stand out. Until then the page shows them under generated labels, and approving works.
5. **`Contracts.tsx`:** a line saying that a fee other than the approved price clears the SOW's approval, or stops the move to onboarding or active once the SOW is signed, and that the Business Head and the Founder are told. Ask for
   the fee on the contract first: with only service lines, each line saved is a new total, and is told.
6. **Nothing to do** for the refusal (`stage_gate`; `salesErrorMessage` lets the text through) or for `decision_needed` (already in `kinds.ts`; it opens `/sales/<code>`).
7. **`web/e2e/f03-sales.spec.ts`, `removeDealData`:** if a test approves a SOW while the deal's contract has a fee, delete its row in `private.sow_contract_prices` before the `sows`. Today's test has no contract, so it needs no change.

## Files

- `supabase/migrations/20261225020000_02_sales_columns.sql`, `20261225020100_06_triggers_sales.sql`; `supabase/seed.sql`
- `supabase/tests/triggers/sales.test.sql`; other tasks' `rls/30` and `rls/31` (one count each)
- `spec/spec.py`, and generated from it: `spec/schema.json`, `spec/schema.sql`, `docs/05`, `docs/06`, `supabase/tests/schema/00_spec_columns.test.sql`
- `docs/02` F3 to F5, `docs/03` §6, `docs/04` note 6, `BUILD_PLAN.md`
- **`web/src/types/database.ts` must be regenerated** (`sow_items.archived_at`). No function signature changed.

## Known limits (round 3)

These replace the round 2 limits about contract fees and about approvers not being notified.

- **Only fees are compared, not the contract's term.** The approver sees the term, but a later change of it alone (12 months to 1) tells nobody and keeps the approval. The request spoke of fees; say so if the term should count too.
- A contract taken off the deal, or cancelled, leaves nothing to compare, so the gate opens. The Business Head and the Founder are told if the fee had differed.
- A renewal contract that names the same deal adds to the old one until the old one is ended.
- If neither the proposal nor the contract has a term, the part of the total above one month counts as one-time. Filling in the term settles it.
- A service line that ends by date changes the total without a save, so nobody is told then. The gate does see it.
- Three refusal texts in merged migrations (`20261223120000`, `20261224200000`, `20261224300200`) still name `approve_contract` and `approve_proposal`. They are outside point 5; changing them needs a new migration.

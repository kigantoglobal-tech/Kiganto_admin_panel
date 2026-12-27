# P2-T02 security review (first review)

Reviewed: branch `p2-t02`, `git diff e33f5a5...HEAD` at `b71ab76`.

**Scope was narrowed during the review.** The coordinator relayed a user decision of 2026-12-25 (Q-15): deal amounts are not approved in
the panel; the Business Head and Founder are informed and can write remarks; the SOW is approved, then signed, before onboarding. So the
price approvals and `below_billing_rule` got only the probes already run. The stage and SOW gates are judged against the new decision.

## Verdict

FAIL, on one High (H-1): nothing approves an SOW, and a signed SOW does not fix its own content. The builder was not asked for SOW approval;
that part is new. The unfrozen lines of a signed SOW are disclosed in the build report as P2-T04's work.

## Findings

### H-1 (High): one Account Manager can open onboarding alone, with an empty SOW, and the scope can change afterwards

Where: `private.guard_sows()` and the SOW check in `private.sales_stage_blocker()` (`20261225020100`). `sow_items` has no guard.

| Probe, as signed-in people through the tables | Result |
|---|---|
| AM inserts an SOW straight as `signed`, signatory `x`, file `not a link`, no lines; then moves the deal to onboarding | both succeed |
| After signing, the AM adds a line and changes its quantity from 8 to 80 and its text | both succeed |
| After signing, a Team Lead changes the quantity again | succeeds |
| A signed v2 exists and a newer v3 is a draft; move to onboarding | succeeds: any signed version counts, not the latest |

`sows.status` is `draft, sent, signed, superseded`. There is no approved state and no approver or approval time.
Fix: see "What an SOW approval must bind to".

### M-1 (Medium): replacing the signed SOW after onboarding is not noticed

With the deal in onboarding, the AM set its only signed SOW to `superseded`. The deal stayed in onboarding, and went to nurture and back to
onboarding without a check, because a return to the last stage is never re-checked. `active` is refused, so the damage stops there.
Fix: re-check the SOW whenever a deal enters onboarding or later, including from nurture or lost. Refuse to supersede a signed SOW
until the next version is approved and signed.

### M-2 (Medium): the contract alert tells delivery staff and Sales Ops about a fee they may not see

`below_billing_rule` for a contract with no deal is recorded on the brand, so everyone who sees the brand reads "Below the billing minimum. The
contract needs a higher price". docs/04 §6 limits contract fees to the Founder, BH, Head of Sales, Finance and the brand's AM.

| | Who sees it (seed users) |
|---|---|
| The contract row | founder, bh, hos, am, fin |
| The alert about it | the same, plus **ops, tl, emp** |

A contract alert with a deal is recorded on the deal, so by the same rule the deal's Sales executive and Sales Ops would see it (read from code, not probed).
Fix: drop this alert or its contract half. The new "a deal is being made for this amount" message must be a notification to
the Business Head and Founder only. It must not be an alert on the deal or brand, and the amount must not go in a thread that others on the deal can read.

### M-3 (Medium, only if the minimums stay in use): the Portal Admin can lower the billing floors

The Portal Admin updated `services.min_monthly_fee` on all 23 services. With the floors at 0, a three-service proposal at 35,000 a month went from below the
rule to not below. The spec gives this column to the BH, and docs/04 §3 gives Admin no business thresholds. The policy is older than this task, but
this task is what makes the column count. `settings.billing_rules` itself is safe: only the Founder and BH could change it.
Fix: add `min_monthly_fee` to the `guard_service_reach` trigger.

### L-1 (Low): a completed call can still be moved to another deal in two steps

`guard_calls` blocks the move only while the stored status is `completed`. The Head of Sales set the C1 call to `cancelled`, then in one write set it
back to `completed` on another deal, and that deal moved to C2. The writer must be able to edit both deals and could also type a new call, so the gain is small.
Fix: freeze `kind`, `opportunity_id` and `brand_id` once `held_at` or `notes_submitted_at` is set.

### L-2 (Low): a Sales executive can work out a hidden price

A Sales executive cannot read `monthly_value`, but can edit `services` and read `below_billing_rule`. Adding made-up service codes raises the minimum by 35,000 each,
so the point where the flag flips gives the price to within 35,000. With a price of 47,000 it flipped at two services.
Fix: drop the column, or hide it like the price. Refuse unknown service codes in either case.

### L-3 (Low): a lost reason can be rewritten later

A reason is required and cannot be blanked, but the deal's owner can replace it afterwards. The builder may keep this if the audit log is enough.

## Price approval: already found, one line each

- A proposal with only a total (1,00,000 for 12 months, 5 services) counts as not below the rule, and the Head of Sales approved it alone.
- An active contract at 35,000 a month took 4 more services with `one_time_fee = 0` and stayed not below the rule. Lines that ended yesterday also do not count.
- An active contract also accepted `one_time_fee = -1`. No check refuses a negative fee; **worth a constraint whatever happens to approvals**.
- `services = '{}'` counts as one service.
- Held: forged `approved_at`, `approver_id` and `approved_by` were refused for every writing role tried; a partial or padded `seen` was refused; an exited Business Head could approve nothing.
- `file_url` is a link. A file replaced behind the same link does not clear an approval.
- Nothing stops an approver approving a deal they own or wrote (read from code).

## What an SOW approval must bind to, with the tables as they are

Today a `sows` row holds only `version`, `status`, `sent_on`, `signed_on`, `signed_file_url`, `client_signatory`, `reporting_cadence` and its links. The services are in
`sow_items`. **The SOW has no price, no start or end date and no unsigned file**, so an approval cannot cover those from the SOW alone.

| Must be bound | Where it is today | Needed |
|---|---|---|
| Version | `sows.version` | The approval belongs to one SOW row. A new version starts unapproved. |
| Services | `sow_items`: service, deliverable, quantity, unit, timeline, exclusions, acceptance criteria, goal metric, owner department | Any insert or change clears the approval before signing and is refused after it. Lock the SOW row, as `contract_lines_changed` does for contracts. |
| File | only `signed_file_url` | A column for the file that was approved. The signed file is a different file, so record it at signing. Prefer a stored file with its hash; a Drive link can change behind the same address. |
| Price | `proposals.value`, `monthly_value`, `term_months` (contract fees usually come later) | Store the proposal's id on the SOW and include its values. A change, or a newer proposal version, clears the approval. |
| Dates | `contracts.start_on`, `end_on` only, and the contract may not exist yet | Start and end dates on the SOW itself. |

Rules for it:

1. Approve only through a definer RPC that locks the SOW, compares everything the approver saw, and stores approver and time. The `approve_proposal` pattern (lock, then compare) is sound and can be reused.
2. Approver and time are system columns, refused on direct insert and update.
3. `signed` needs a current approval, so an SOW can no longer be inserted as signed. It also needs at least one line.
4. The onboarding gate uses the **latest** version, which must be approved and signed, and is checked on every entry (M-1).
5. Decide what happens when the proposal changes after signing. Suggested: a new SOW version. Today a re-price resets the proposal and blocks `active`, but leaves the signed SOW as it is.
6. SOW readers include Team Leads and employees (docs/04 §3), who may not see fees. Keep price out of `sows` columns they can read, or hide it as `proposals.value` is hidden.

**Decision needed:** who approves the SOW, and whether its author may approve it. The decision as relayed to me does not say.

## What held

- Stage gates: a deal cannot be added past lead (BH, Head of Sales, Sales Ops, Sales executive). Changing the stage and system columns in one write is refused.
- An unsigned SOW, or one superseded before the move, blocks onboarding. A superseded SOW cannot go back to signed.
- Nurture, lost and nurture again did not open a later stage.
- Only the AM can sign an SOW; the 8 other roles tried were refused.
- History: nobody can insert rows or change `from_stage`; people update only `note`.
- Definer functions: every one in `public`, `private` and `alerts` sets `search_path`; `anon` can run none of the new sales functions; an exited person gets nothing.
- Alert text held codes, dates and fixed wording, with no company name, amount or reason. No notification held the company name.
- G-02: no delete policy. G-04: gates are in Postgres, and the role comes from `people.role`. G-07: the diff stores no secrets or bank details. G-08: `bigint` paise, no floats.

## Changed tests

I read the changes to the existing test files. Counts, pins and approval signatures follow the new behaviour. Three things to put right:

- Role files 30 to 43 raise contract K1 from 60,000 to 6,00,000 a month and its photography line from 25,000 to 35,000, only to get past the billing block. **Restore the old values when the block goes.** The same applies to the proposal prices in `rls/27`, `rls/29` and `qa_p1t04b_probes`.
- W06 (moving a proposal to a deal that is not yours) now stops at the trigger with P0001 for everyone. For the Sales executive it used to prove the policy with 42501. The move is still refused, but the policy is no longer proved there.
- `rls/12_catalogue` uses a `sent` SOW instead of a signed one. That is fine, but no test covers changing the lines of a signed SOW (H-1).

## Not done

- The full suite (`kdb.sh all`) was not run by me, and no mutants were made: the scope was cut and the code will be reworked. The builder reports 108 files with only the known stand-in gap failing.
- Two sessions racing was not tested by me. The builder tested approvals that way; SOW changes against a stage move are untested and matter once SOW approval exists.
- Results come from a private kdb container, now removed. All probes were rolled back. Nothing was committed and the shared stack was not started.

FAIL

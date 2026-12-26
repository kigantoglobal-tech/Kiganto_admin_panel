# P2-T02 security re-check (round 2)

Reviewed: branch `p2-t02`, `git diff dce7f29...cabe98d`, without what the merge brought in from p1-foundation. `afe66b5` (regenerated
`database.ts`) was committed during the review; I only looked at its diff.

## Verdict

PASS. The High (H-1) and all other round 1 findings are closed. I found no way round the SOW gate. One new Medium needs a decision: the fee on a
deal's **contract** can differ from the approved price, and nobody is told.

## Findings

### M-1 (Medium): a contract fee can undo the approved price without anyone being told

Where: `private.contract_price_changed` and `private.guard_sows` (`supabase/migrations/20261225020100_06_triggers_sales.sql`). The contract's price counts only
for a SOW without a deal, and `private.tell_deal_amount` reads proposals only.

Probe, on a deal whose SOW was approved at ₹79,526.75 a month:

| Step | Result |
|---|---|
| Head of Sales adds a contract for that deal at ₹1 a month | accepted; the SOW stays approved |
| AM links that contract to the SOW | accepted; stays approved |
| Head of Sales changes the fee to 50 paise | accepted; stays approved; 0 notifications |
| AM signs, then the deal moves to onboarding | both accepted |

The builder lists part of this as a known limit. It matters because the user decided that the Business Head and the Founder hear of each change of a deal's
amount, and that a price change means a new approval. Only the Business Head, the Head of Sales and Finance can write contracts, so the Account Manager cannot do it alone.
Suggested fix: for a contract with `opportunity_id`, send `deal_amount` when its fee is set or changed, and show its fee in `sow_approval_values`, so a change
clears the approval. **Decision needed:** is the deal's amount the proposal's price, the contract's fee, or both?

### L-1 (Low): two amount changes tell nobody

- Emptying the price of the latest proposal sends nothing (`tell_deal_amount` returns early).
- Changing only its services can turn on the below-minimum flag with no message (probed: false to true, 0 notifications). The approver still sees the flag.

### L-2 (Low): nobody is notified when a SOW is sent for approval

Confirmed: 0 notifications on `in_review`; the alert comes after 3 days. This is not a security hole, because the gate stays shut and nothing is approved by
waiting. It is a real workflow gap: up to 3 days lost per SOW, and P2-T03 users will expect a message. Suggested: a notification without the amount to
the Business Head and the Founder, in P2-T03 or before.

### L-3 (Low): a SOW line cannot be removed

No role can delete a line (42501 for all 14, as G-02 wants), and there is no archive column. A line added by mistake can only be edited, moved to another
SOW, or left behind by withdrawing the SOW and writing a new version. P2-T03 or P2-T04 needs an answer for this.

### L-4 (Low): leftovers of amount approval in text

No code path is left. These still say it:
- `spec/spec.py:363` and `:499` keep the tags `@founder/bh` and `@founder/bh/sales_head` on `contracts.approved_by` and `proposals.approved_at`, so
  `docs/06-role-data-sheets-and-kpis.generated.md:39`, `:40` and `:81` still list them as fields those roles fill in. Use `@sys`.
- `BUILD_PLAN.md`: the P2-T02 row says "billing rule check and approval"; the P2-T03 row asks for `approve_proposal`, `approve_contract` and `approved_by` rules.
- `supabase/seed.sql:261`: demo task "Approve pricing for the Sandbox Organics proposal".

`proposal_approval_waiting` is not a leftover: it now covers AI and Tech projects only (docs/02 F21).

## Round 1 findings

| Finding | Now | How I know |
|---|---|---|
| H-1 SOW without approval, content open after signing | closed | own probes, below |
| M-1 replaced SOW not noticed | closed | a signed SOW cannot be superseded by hand; the gate is checked again from nurture, lost and sow |
| M-2 alert about a hidden fee | closed | rule removed; no alert named an amount or company in my run |
| M-3 Portal Admin lowers the minimums | closed | trigger read; suite test passes |
| L-1 call moved in two steps | closed | guard read; suite test passes |
| L-2 price worked out from the flag | closed | flag readable by the same roles as the price; unknown codes refused (suite) |
| L-3 lost reason rewritten | closed | guard read; suite test passes |
| Negative fees | closed | check constraints; suite test passes |

## What I tried against the gate

As each of the 14 roles, through the tables:
- **Refused or no row for all 14:** insert a SOW as signed or superseded, or with an approval time; set status approved; set the approval columns; sign
  unapproved, also by upsert; delete a SOW or line; write stage history; type `lost_at_stage`; move to onboarding with an unapproved SOW.
- **`approve_sow`:** only the Founder and the Business Head. An exited Business Head: refused, and the values are null.
- **After signing:** file, dates, status, lines and the proposal's price are all refused.

On an approved or sent SOW:
- A change of file, start, end, cadence, any scope field of a line, a line moved in or out, or the proposal's price, term, services or file, or a new
  proposal version, clears the approval. Changing the file and signing in one write is refused.
- Naming who does a line does not clear it, as intended. Setting `brand_id` on a deal's SOW does not either; it opens no gate.

Other routes:
- A draft version 2 withdrawn by hand makes the signed version 1 count again. That is correct: version 1 is approved, signed and carries the latest price.
- Moving a SOW from no deal into a deal is refused. For a SOW without a deal, pointing it at another brand or another brand's contract is refused (42501), and a fee change clears the approval.
- Reopening from lost, nurture or sow with an unapproved newer version: onboarding, active and review all refused.
- Import runs as the caller, so the same guards apply (code read).
- Definer functions: seven functions write these tables; none lets a caller set an approval or skip a gate. All definer functions in `public`, `private` and `alerts` set `search_path`; `anon` runs none of the seven.
- There are no archived rows here: `sows` and `sow_items` have no archive column.

**`p_seen`:** null, `{}`, JSON null, another SOW's values, an extra key, a changed price, a missing price and emptied lines are all refused as stale. A draft,
approved, sent, signed or superseded SOW is refused as not waiting.

## Two real sessions

The first held its transaction open for 3 seconds. The second waited each time.

| First | Second | Result |
|---|---|---|
| line changed, line added, file changed, price changed, or new proposal | BH approves the old values | refused as stale (5 of 5) |
| BH approves | line or price changed | approval cleared, back to draft |
| line or price changed | AM signs | refused, not approved |
| AM signs | Team Lead changes a line | refused, signed |
| AM signs | Head of Sales moves to onboarding | moves |
| new SOW version, new proposal, or approval withdrawn | Head of Sales moves to onboarding | refused (3 of 3) |
| Head of Sales moves to onboarding | new SOW version | both succeed; a valid order |
| BH approves | Founder approves | second refused, not waiting |

## Who can read an amount

| Place | Readers |
|---|---|
| `sow_approval_values` | Founder, BH |
| `deal_amount` notification | Founder, BH; not passed to delegates |
| `proposals_public` value and flag | Founder, BH, Head of Sales, the AM, Finance; a Team Lead only for a proposal they prepared (code read) |
| `proposals.value` and the flag directly | nobody |
| Audit log of `proposals` | Founder only; no other audited table held the amounts |
| `private.deal_amounts` | nobody |
| Alerts, other notifications, error messages | no amount found |

## The merge

Correct. I compared the merge commit with git's own merge: 5 files had conflicts, all counts or generated text. The rule list has all 24 rules (23 and `brand_health_red`). No
migration, policy or function was changed by hand. Running `spec/spec.py` again gives no diff.

## Tests

- `kdb.sh all` on a fresh database, tree `cabe98d`: `files=110 tests=11770 failed_files=1`. The one failure is the known stand-in gap, `auth/session_check` #10.
- Mutants, 4 of 4 killed, control run clean: a new proposal keeps the approval (1 test); the gate ignores a newer proposal (1); anyone reads the approval values (1);
  the approval time is writable (7).
- I read the changed tests. Dropped assertions belong to the removed price approvals.

## Not checked

- CI, e2e, the Deno import tests, and web typecheck and unit tests. The verdict assumes CI is green.
- The real Supabase stack: all results come from a private kdb container, now removed. Someone else's shared stack was running; I did not touch it.
- The deadlock the builder describes, for two people changing two versions of one deal's SOW.
- The content behind a file link. The approval covers the address only, as the builder says.
- The Brands and forms work that came in with the merge.

PASS

# P2-T02 build report: the sales database

Worktree `C:\Users\ADMIN\Downloads\admin_panel-p2-t02`, branch `p2-t02`, from p1-foundation `e33f5a5`. Nothing is
committed. No web page or file under `web/` was changed.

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
| `opportunity_stage_checks(id)` | Each other stage with `blocked_reason` (null means the deal can move). For the board and the stage picker. |
| `move_opportunity(id, stage, note, lost_reason, nurture_until)` | Moves a deal as the caller, with the history note. A plain update of `stage` meets the same gates. |
| `sales_call_form(kind)` | `place, key, label` of each required field. Save the answers in `calls.notes` as `{"key": value}`. |
| `proposal_approval_values(id)`, `contract_approval_values(id)` | What the approver approves. Null for people who do not approve. |
| `approve_proposal(id, seen)`, `approve_contract(id, seen)` | `seen` is the object from the function above, unchanged. **The one-argument versions are gone.** |

**Errors.** Show `message` as it is. `details` is a stable code: `stage_gate`, `stage_order`, `lost_reason`, `sow_unsigned_fields`,
`sow_signed`, `call_closed`, `moved_parent`, `needs_approval`, `stale_approval` (reload the values and ask again). SQLSTATE 42501 means the
caller may not write it or an approval is missing; P0001 means the record is not ready; P0002 means not found.

**Columns the system fills; do not send them**
- `opportunities`: `code`, `stage_entered_at`, `owner_assigned_at`, `won_at`, `lost_at_stage`, `brand_id`, `crm_lead_id`. A new deal always starts as `lead`.
- `calls`: `notes_complete`, `notes_submitted_at`.
- `proposals`: `version`, `below_billing_rule`, `review_requested_at`, `approver_id`, `approved_at`, `sent_at`, `last_follow_up_at`. `services` defaults to the deal's services. Set `status = 'in_review'` to ask for approval and `'sent'` to send.
- `contracts`: `below_billing_rule`, `renewal_on`, `approved_by`.
- `sows`, `growth_plans`: `version` and the author.

**P2-T04.** Marking a SOW signed needs `signed_on`, `client_signatory` and `signed_file_url`. After that the SOW row is frozen, except that
it can become `superseded` and an empty `brand_id` or `contract_id` can be filled. **The items of a signed SOW are not frozen yet**: that is P2-T04's.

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

1. **Q-15 (default used, `TODO(Q-15)`).** The minimums above, and either the Business Head or the Founder approves an exception.
2. **Pro forma and payment are not tied to an invoice or a payment.** Invoices and contracts need a brand, but F5 creates the brand only at onboarding. Until
   that is settled, someone can move a deal to Payment without a recorded payment.
3. **Who builds `onboarding_incomplete`?** Suggested: P2-T05.

## Known limits

- Changing the minimums in settings does not re-check contracts already signed or active until they are re-priced.
- The per-category check trusts the services listed on the proposal. Leaving one out lowers the minimum; the approver sees the list.
- The deed link (`signed_deed_url`) does not clear a contract's approval, because the deed is uploaded after it.

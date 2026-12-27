# P2-T06 Billing: build report

Branch `p2-t06`, from `p1-foundation` e33f5a5. Nothing is committed. All database results are from the private stand-in database (kdb); CI is the merge gate. The e2e spec is written, typechecked and linted, **not run**.

## Built

**Database** (two new migrations, no spec change, no policy changed)

| File | What it does |
|---|---|
| `20261225060000_06_triggers_billing.sql` | `renewal_on` worked out from the contract's end date or term. Constraint: a paid invoice has `paid_on`. Guards for signed-in callers, Finance too: `source` and `sent_by` are system-set; "sent" stamps the date, the person and an empty due date (payment terms, default 7 days); no sent or paid date in the future; an internal brand is not invoiced; an Account Manager cannot set or undo a payment status. A payment is above zero, its reference is not a bare 13 to 19 digit number (G-07), and a void invoice or credit note takes none. Payments set the invoice's status: part paid, or paid on the last payment's date. Correcting an amount settles it again. |
| `20261225061000_09_alert_rules_billing.sql` | `public.invoices_to_send(month)` (security invoker, so RLS applies) and the rules `invoice_not_sent`, `invoice_unpaid`, `renewal_due`. The page and the alert use the same function. |

`TODO(Q-08)`: default B. `sync-finance` is not built; the first migration and `_lib/data.ts` say where it plugs in.

**Web** (`web/src/app/(app)/billing/`)

- `/billing`: To send (by month), Unpaid, Payments received (by month), Renewals, All invoices. Totals are sums; an invoice with no total is counted as missing, not as zero.
- `/billing/new` (Finance): starts from the contract's monthly fee and GST rate. CSV goes through the existing `/admin/imports`, which `/billing` links to.
- `/billing/[id]`: details, payments, and only the forms that role may use.
- Brand tab: `_components/BrandBilling.tsx`.

## Mounting the brand tab

```tsx
import { BrandBilling, showsBrandBilling } from "@/app/(app)/billing/_components/BrandBilling";

// show the tab only when:
showsBrandBilling(me.role, brand.kind)
// content:
<BrandBilling brand={{ id: brand.id, name: brand.name, kind: brand.kind }} />
```

It is an async server component. It renders nothing for an internal brand or a role that does not read billing.

## Existing tests changed

- `alerts/01_engine_shape`, `alerts/07_rule_values`, `alerts/qa_p1t13_probes`: 18 rules run, was 15.
- `rls/02_policy_shape`, `rls/27_column_guards`: the two new guard triggers.
- `rls/14_billing`: one case uses another paid date, because the fixture's payment now settles the invoice.
- `rls/29_column_guards`: the fixture payment is added after the "mark sent" case, because a payment now settles the invoice.
- `rls/37_role_account_manager`, `rls/42_role_finance` (W13): an invoice for the internal brand is now refused (was 1). This is a tightening.
- `rls/30`, `31`, `32`, `34`, `36`, `38`, `39` (W13): still refused, but the new guard answers before RLS does, so the expected value is `G42501`, not `42501`.

Other tasks that add alert rules or guards touch the same pins, so expect merge conflicts there.

## Decisions needed

1. **Void by the Account Manager.** The database lets an Account Manager void an invoice of their own brand (docs/04 lets them change its status). The page offers it to Finance only. Should the database refuse it too?
2. **Invoices added by the Account Manager.** The database still lets them insert one with amounts. The page offers this to Finance only. Same question.
3. **Q-39.** Its default has the Business Head act as Finance until one is named, but docs/04 gives the Business Head read-only billing. I followed docs/04, so without a Finance person nobody can enter invoices.

## Choices to check

- `invoice_not_sent` is per contract. It leaves out one-off project contracts, brands that are onboarding or paused, and contracts that start after the due day.
- The spec gives no escalation times for two rules. Used: not sent, Head of Sales after 1 working day and Business Head after 2; renewal, Head of Sales after 1 working day. Unpaid follows the spec (Business Head after 7 days, Founder after 30).
- If the Account Manager has no access, the alert goes to the Head of Sales.
- `renewal_on` is set here; P2-T02 should not add a second trigger for it.
- A list stops at 500 rows and says so; its total is then labelled as covering only the rows shown.
- Regenerate `web/src/types/database.ts` for `invoices_to_send`. Nothing fails to typecheck without it.

## Gates

| Gate | Result |
|---|---|
| kdb fresh `up`, then `all` | 108 files, 11637 tests, 1 failed: `auth/session_check` #10 ("sign-out: the session's refresh tokens went with it"), the known stand-in gap |
| `python spec/spec.py` | ok: 113 tables, 1587 columns, 45 alert rules; no generated file changed |
| `pnpm typecheck`, `lint`, `format:check`, `build` | exit 0 each |
| `pnpm test` | 93 files, 1307 tests passed. A small change to how a failed fee read is shown came after it; the 50 billing tests, typecheck, lint, format and build were re-run and passed |
| `e2e/f20-billing.spec.ts` | not run. Its fixture and cleanup SQL ran on kdb inside a rolled-back transaction |

Mutants, 4 of 4 caught:

1. An invoice paid in full needs more than its total: `triggers/billing` 34.
2. The Account Manager may set payment statuses: `triggers/billing` 25, 27.
3. `invoices_to_send` includes internal brands: `triggers/billing` 42, 43.
4. The brand tab shows on an internal brand: 2 unit tests.

An earlier full run (stopped before its last files) failed in `auth/session_check` #10 (the known stand-in gap), `rls/29` and W13 in nine role files; the last ten are the changes listed above. It also shows `triggers/billing` and `triggers/qa_p1t05_probes` as failed: the first overlapped with mutant 2 on the same database, the second with its rebuild.

## `git status --short`

```
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/rls/02_policy_shape.test.sql
 M supabase/tests/rls/14_billing.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/rls/29_column_guards.test.sql
 M supabase/tests/rls/30_role_founder.test.sql
 M supabase/tests/rls/31_role_business_head.test.sql
 M supabase/tests/rls/32_role_digital_marketing_head.test.sql
 M supabase/tests/rls/34_role_sales_head.test.sql
 M supabase/tests/rls/36_role_sales_ops.test.sql
 M supabase/tests/rls/37_role_account_manager.test.sql
 M supabase/tests/rls/38_role_team_lead.test.sql
 M supabase/tests/rls/39_role_employee.test.sql
 M supabase/tests/rls/42_role_finance.test.sql
?? orchestration/reports/P2-T06-build.md
?? supabase/migrations/20261225060000_06_triggers_billing.sql
?? supabase/migrations/20261225061000_09_alert_rules_billing.sql
?? supabase/tests/alerts/09_billing_rules.test.sql
?? supabase/tests/triggers/billing.test.sql
?? web/e2e/f20-billing.spec.ts
?? web/src/app/(app)/billing/
```

# Round 2 (2026-12-25)

Fixes for the first security and QA reviews, plus TDS. The two P2-T06 migrations were changed in place (not merged yet). Not committed.

| Item | What changed | Proof |
|---|---|---|
| QA D1 | Every select in these forms is mounted again when the value it should show changes | `InvoiceForms.test.tsx`: refused twice, and saved |
| QA D2 | A part paid invoice always gets a due date, from the guard and from `settle_invoice` | `triggers/billing` D2 (2) |
| QA D3, Sec M-3 | Finance corrects a payment, or cancels it with a reason. A cancelled payment stays listed, is closed and counts nowhere. The same invoice, amount, date and reference asks for a confirmation first | `triggers/billing` D3 and M-3 (4), `actions.test.ts` |
| QA D4 | A past month also lists every contract whose alert is still open, including one that has ended | `triggers/billing` D4 (3) |
| Sec M-1 | `private.writes_billing()` (Finance today) is the one role test for adding, voiding, bringing back and credit notes. The `invoices_insert` policy is narrowed with it. docs/04 row and note 6 updated | `triggers/billing` M-1 (7), `rls/14`, `rls/37` |
| Sec M-2 | `for no key update` in `settle_invoice` | pgbench as Finance, 8 clients x 25 on one invoice: 200 saved, 0 failed, status paid |
| Sec M-4, QA L2 | A payment after today (IST) is refused for every writer, CSV and service role included | `triggers/billing` M-4 (2), `imports` E9 |
| Sec L-1 | Check constraints: total = amount + GST when all are recorded; nothing negative. The spec defines no negative credit note | `triggers/billing` L-1 |
| Sec L-2 | A typed status no longer overrides the payments | `triggers/billing` L-2 |
| Sec L-3 | `private.has_account_number`: card, account and PAN shapes with separators or text around them, in the reference and the cancel reason. Same rule in the form | `triggers/billing` L-3 (2), `actions.test.ts` |
| QA L1 | An invoice marked paid with no payment recorded shows a zero balance | `model.test.ts` |
| QA L3 | Go to from an invoice remark opens `/billing/[id]` (`components/threads/model.ts`) | `model.test.ts` of threads |
| QA L4 | A contract that starts after the 5th is listed for its first month as "Started after the due day"; no alert | `triggers/billing` L4 |

**TDS**, `TODO(Q-08)`: `payments.tds`, optional, in paise, through the spec. Received plus TDS settles the invoice. Received totals never include it; it has its own line on the invoice, the lists and the month's payments. No rate, section, PAN or TAN.

**Import:** the payments sheet still loads. The importer reads the spec's columns, so `tds_inr` works with no importer change (`imports` E8). The import does not warn about a repeated payment.

**New spec columns on `payments`:** `tds`, `cancelled_at`, `cancelled_by`, `cancel_reason`.

## For the coordinator

- **P2-T11:** to add the Business Head and the Founder, change `private.writes_billing()`, and also `can_edit_invoice_for` and `can_edit_invoice`, the update policy on `invoices`, the `payments` writer in `private.column_guard_rules()`, and `billingAccess()` in the web. The helper alone does not give them access.
- **docs/02 disagrees now:** its pipeline table says the Account Manager or Finance issues the pro forma. An Account Manager can no longer add one. I did not change docs/02.
- **Finance Invoice (Q-08 option A):** if it rounds totals to the rupee, `invoices_total_adds_up` will refuse those rows. A round-off column would be needed then.
- Regenerate `web/src/types/database.ts`.
- Not changed, as not asked: security L-5 (an invoice already filed for an internal brand), L-6 (billing tab of a brand someone is only a member of) and L-7 (wording).
- `alerts/09`: two fixture payments were dated in 2027; they now use today, since a future date is refused.
- `rls/37`: eight pins changed. Four inserts by the Account Manager are now refused. W12, D43, D44 and D45 concern an invoice with a payment: two were refused before, two were allowed; the guard now refuses all four.
- `rls/29`: one case also sets the total, so that it adds up.

## Gates, round 2

- Fresh `kdb.sh up t06b` (73 migrations), then `all`: 108 files, 11668 tests, 1 failed: `auth/session_check` #10, the known gap of the local stand-in. CI has not run on this.
- `python spec/spec.py`: ok, no diff on a second run.
- Web, one after the other: typecheck, lint, format:check, test (96 files, 1444 tests) and build all exit 0.
- Mutants, 4 of 4 caught: cancelled payments counted again; TDS left out of the settlement; the Account Manager added to `writes_billing()`; the `key` taken off the selects.
- The e2e spec was not run or extended (Playwright runs only in CI). It passes typecheck and lint.
- Nothing committed or pushed. The container `t06b` is removed.

# Round 3 (2026-12-25)

From the re-check (`P2-T06-recheck.md`), started at `8b966bd`. The P2-T06 trigger migration was changed in place. Not committed.

| Item | What changed | Proof |
|---|---|---|
| R-1 | The brand page loads the header first and hides the Billing tab, also for `?tab=billing`, when `header.contracts` is "hidden". `BrandBilling` asks `can_see_brand_fees` itself (the select policy of invoices and contracts): no access renders nothing, a failed check is an error | `brands/[slug]/page.test.tsx` (4), `billing/page.test.tsx` (1) |
| R-2 | `guard_invoices`: once the due date has passed (India time), only `private.writes_billing()` takes "sent" back, to not sent or draft. The invoice page shows the Account Manager a line instead of the button. docs/04 note 6 updated | `triggers/billing` R-2 (3), under two session time zones; `billing/page.test.tsx` at 11:59 pm and midnight IST |
| R-4 | `payments_settle` checks for a void invoice again, after `settle_invoice` has locked the row. No new lock. It now binds the import and the system too | `triggers/billing` R-4; two real sessions on kdb: the payment waited for the void, then was refused, 0 rows saved |
| e2e | `f20-billing.spec.ts` steps 5 and 6: correct with TDS, then cancel | Typecheck and lint only; CI runs it |

**R-3 is left as it is** (the same payment saved in two sessions at the same moment). A row lock is not enough: the database would also have to be told that the person confirmed the repeat, which needs a new column or function. Finance can cancel one of the two.

One earlier test changed: in `triggers/billing`, "undoing sent clears who and when" is now done by Finance, because that invoice is overdue. The M-1 control invoice got a due date in the future.

## Gates, round 3

- Fresh `kdb.sh up t06b` (75 migrations): `triggers/billing`, `alerts/09`, `imports` and all of `rls/`: 46 files, 6142 tests, 0 failed.
- Mutant, 1 of 1 caught (test 55): the due date compared with `current_date` instead of the India day.
- Web: typecheck, lint and format:check clean; billing and brands tests: 13 files, 180 passed.
- Not run here (CI does): the other pgTAP files, the other web tests, the build and e2e.
- Nothing committed or pushed. The container `t06b` is removed.

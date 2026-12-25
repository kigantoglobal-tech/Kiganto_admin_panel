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

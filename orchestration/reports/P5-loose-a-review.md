# P5 loose ends A: combined security and QA review

Independent review, 2026-12-27, of b8ee8ba, bd56f7e and ce3fe5d (with 367a111, types) on p5-loose-a at ce3fe5d. Nothing was fixed. Private database `loosear` (kdb, 140 migrations), fictional data, removed. `kdb.sh all`, the browser tests and Deno were not run: GitHub runs them.

**Result: FAIL**, for one Medium that gives wrong data (M-1). No High. Access is right everywhere it was tried.

| # | Severity | What | Where |
|---|---|---|---|
| M-1 | Medium, wrong data | Contracts loaded on the 1st to the 5th count against the Account Manager in AM-09 for an invoice the panel says it does not ask for | `20261226150000_10_kpi_commercial_people.sql:796-806`, `20261226234000_18b…sql:62` |
| M-2 | Medium | Nobody can correct a loaded contract in the panel, and other payment terms or GST cannot be loaded | `18b…sql:96-110`, `20261225020100_06_triggers_sales.sql:1328`, `web/src/app/(app)/sales/actions.ts:700-790` |
| M-3 | Medium, older than this work | A header `monthly_fee` in place of `monthly_fee_inr` is taken as paise: 45000 becomes ₹450, without a word | `20261223100000_18_imports.sql:208` |
| L-1 | Low | The retention job can stop for good on a digest and the item it lists | `20261226232000_14k_retention.sql:10,24` |
| L-2 | Low | Contract numbers that differ only in case or dash load twice; other odd rows pass too | `18b…sql:96-110` |
| L-3 | Low | A past day HR adds by mistake can never be taken back | `20261226230000_37_holidays.sql:62,117` |
| L-4 | Low | Two of four mutants survive | `imports/contracts_holidays.test.sql` |
| L-5 | Low | G-17 asks for the delete job to be in LOG.md; it is not | `LOG.md` |

## Security

### M-1. AM-09 blames the Account Manager for the month of the load

`invoices_to_send` gives a loaded contract no due day in the month it was loaded, and `invoice_not_sent` stays quiet. `kpi.am_09` does not look at `imported_on`: it counts every contract that was active and in the panel by the end of the 5th.

Steps: three active contracts, created and `imported_on` set to the 2nd of the month, no invoice in the panel.

```
invoices_to_send: K1, K4, K6, due_by empty     invoice_not_sent today: 0
am_09 before the load:  numerator null, denominator null
am_09 after:            numerator 0, denominator 3, actual_value 0.00, data_complete true  (company and Account Manager)
```

The load is planned around go-live, so the first days of a month are likely. A load on the 6th or later is not affected.

Fix: in `kpi.am_09` a contract is owed only when `imported_on` is null or earlier than `p_from`, the same condition as `invoices_to_send`; one test for a load on the 2nd.

### M-2. A loaded contract cannot be corrected in the panel

Contracts are edited only on a deal's page (`/sales/[code]`), and a loaded contract has no deal. Billing only reads contracts. So a wrong fee, end date or status that passed the check stays: no page changes it, and the file cannot be loaded again because the number exists. The database would allow the Business Head, the Head of Sales and Finance (tried: 1 row each), but only by a direct call.

Also, the template has `gst_rate` and `payment_terms_days`, but the two roles that may load the file are refused anything other than 18 and 7 ("Finance sets the GST rate and the payment terms"). A client with 30 days has to be loaded with 7, and Finance has no page to change it. `templates/import/README.md` does not say so.

Fix: a small edit form for contracts without a deal (fee, end, status; terms and GST for Finance), for example in Billing. At the least, allow the two columns while the contracts sheet is loaded, and write down before the load how a mistake is corrected.

### M-3. `monthly_fee` instead of `monthly_fee_inr`

The importer accepts a column by its own name before it looks for `_inr`, so a bigint money column is read as paise. `pg_temp.load(5, 'contracts', … 'monthly_fee' …, '45000')` answers `ready 1`. This is the framework of P1-T18 and touches invoices too, but this work opens it to a hand-made file of real contracts, and the README says unknown columns are refused.

Fix: in `private.import_columns`, refuse a money column named without `_inr` ("use monthly_fee_inr, in rupees").

### Retention

Right: exactly 12 months and exactly 90 days stay, one minute older goes; read and unread alike; `ad_metrics_daily` and the audit log are untouched. The only foreign key to either table is `notifications.held_back_digest_id`; no key in the schema deletes rows of these tables along. Nobody signed in, nor `service_role`, may call the function; it is the only function that deletes from the two tables. It is one statement, so a run that stops half way leaves nothing half done. 130,000 old rows in each: 100,000 of each went in 3.0 s. Nothing that reads notifications decides wrongly without the old ones: the reminders and send limits look at the same day, the morning digest loses only items it had held back unread for a year; the ads page reads only today's hourly rows, and no KPI or report reads either table. As the builder says, unread remark notices older than a year leave the top bar's count while the remark stays open.

**L-1.** The comment "A digest is newer than what it lists" is not always true. When a digest's email is tried again, `delivery.digest_claim` marks items that came after the digest was written. Through the real functions: digest 09:01, item 09:03, retry 09:30, item 2 minutes newer than its digest. When a batch ends between the two:

```
ERROR: update or delete on table "notifications" violates foreign key constraint "notifications_held_back_digest_id_fkey"
```

The whole night is undone, ad spend too, and the next night meets the same rows at the same place. It needs more than 5,000 old notifications in one night, so it is unlikely; nothing wrong is deleted. Fix: clear `held_back_digest_id` on rows that point at the batch first, or `on delete set null`; test with an item newer than its digest and a batch of 1.

The periods are the defaults of Q-30, which is still unanswered. After the first deployment to production, hourly spend starts to go after 90 days.

### Contract load

- **Who:** checked for all 14 roles. Business Head and Head of Sales load; the Portal Admin's rows are refused; the rest get `sheet_not_allowed`. After the load the Founder, Business Head, Head of Sales, the brand's Account Manager and Finance read the contract, nobody else.
- **Refused:** `imported_on`, `opportunity_id`, `opportunity_code`, `approved_by`, `id`, `renewal_on`, `below_billing_rule`, `created_by` as headers; amounts with commas, ₹, Rs, a minus, `=1+1`, `1e5`, `NaN`, three decimals, foreign digits, 14 digits and more; `01-04-2024` and 30 February; an unknown slug, also in capitals; the same number twice; both files a second time; a file changed between check and apply; another person's import; an apply without a check; an apply repeated.
- **Half failed:** one bad row of two, nothing written.
- **After it:** no notification. Every alert rule was compared before and after for today and 1, 5, 10, 31 and 40 days later: only `renewal_due` for the one contract that renews in 25 days, and `invoice_not_sent` from the next month. SAL-06 counts a loaded contract only in the month it was signed; one signed this month without a term shows as "no contract value".
- The setting `kiganto.import_sheet` is empty again after a load, and no function lets a caller set it.
- An invoice on another client's contract is refused. The old header `contract_id` still works, with an id or a number; in the repository only a test uses it.

**L-2.** These pass without a warning: `KG-1`, `kg-1` and `KG–1` as three contracts of one client (the invoice is then asked for each); `ended` with an end before its start, a service line that ends before it starts; a start in the year 1024, or an active contract that starts in 2099; an active contract for a churned client; services that add up to another amount than the contract (99,999 against 45,000). Fix: compare numbers without case and dashes, refuse an end before the start, and warn about the rest or list it for the loader to compare.

### Holidays

All 14 roles by direct call: everyone reads 3 of 4 (the removed one is hidden), only HR adds, changes and removes, and delete is refused to all. HR after the last day and a caller without a person row read 0 and change nothing. A passed holiday is neither renamed nor removed; `removed_at` cannot be written by hand, by insert, or by an update without a filter; a day that was removed comes back with its new name; an upsert goes through the same checks. HR may still change or remove today's holiday. Due times that are set do not move.

**L-3.** HR may add a forgotten day of this year, but then it counts as passed: a wrong one cannot be undone, and it changes the working days the KPIs of yesterday's period and the one before it are counted with. Fix: allow removing a past day on the day it was added, or ask before adding one.

### Settings, alerts, functions

- `threads.auto_resolve_days()`: 0 and -5 give 1; 0.2 gives 1; 2.9 gives 2; 31 and 1e300 give 30; null, `"5"`, `[5]`, `{}`, `true` and no row give 3.
- `alerts.source_stale` is asked by `creative_fatigue` only. Both job names exist, and those are the jobs that write the ads it reads. The provider form answers as before.
- `remove_holiday`, `holiday_back`, `auto_resolve_days` and the two retention functions are security definer, all with a fixed `search_path`. Only `remove_holiday` can be called by signed-in people, and it checks for HR itself. `anon` can call nothing new.

## QA

- `/people/holidays`: `requireMe()` comes first on the page, in the read and in all three actions; the read failure and the empty year are different; refused saves keep the values; an open form keeps its version; buttons are disabled while saving; the accessible names contain the visible text; the text is sentence case. The page has no wide table; nothing there would scroll sideways at 375 px, by reading. The database's sentences and the web's list of them are the same seven.
- `f21-holidays.spec.ts` (e2e72), read line by line: every label, heading, form name and message exists as the page writes it, exact where a longer name could match, hidden copies are filtered, only its own label is cleaned up, and its days are two years ahead. The new first option in `f-imports.spec.ts` matches the sheet order. Not run.
- Templates: `contracts`, `contract_services`, `invoices` and `sows` are the same in the CSV files and `templates.ts`; `spec.py` leaves no difference. The help on the Imports page is right, except what M-2 says about the terms.
- Changed pins: all intended (one more threads function, two sheets, one more HR sheet, the new column refused to everyone, 26 settings with words, the unit in the setting's message). None is weaker.

**L-4. Mutants**, on the private database:

| Mutant | Result |
|---|---|
| `remove_holiday` without the check for a passed day | caught |
| one KPI reader without `removed_at is null` | caught |
| `invoices_to_send`: `imported_on <= month` (a load on the 1st) | **survives** |
| the deal check only for active contracts, not draft or paused | **survives** |

Commands and output:

```
kdb test (18 files of this work and the pins near it)
kdb summary: files=18 tests=3466 failed_files=0

vitest: people, admin/imports, admin/settings, client-values, client-server
Test Files  26 passed (26)
     Tests  516 passed (516)

tsc: 0 errors; eslint and prettier on the changed pages and specs: clean
clientserver.py src: found 0; clientconst.py src: found 0
linkscan.py: 9 lines, none in the changed pages
```

## Not checked

- The browser tests, the page in a real browser, and the `import` edge function in Deno.
- The full pgTAP suite.
- pg_cron itself, and the time limit of the hosted database for the nightly job.
- M-1 was shown with the day of the load set back to the 2nd, because the clock of the database cannot be set.
- Two loads at the same moment, and a holiday changed while an SLA is being computed.

FAIL

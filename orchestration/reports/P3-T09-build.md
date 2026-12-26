# P3-T09 build report, round 1: client reports

Builder: database, edge functions and web together. Worktree `wt/p3-t09`, branch `p3-t09`, from p1-foundation 5ba5115. Not committed. Fixtures only: nothing was sent, no provider was called, no account or token exists, no `.env*` file was read. pgTAP ran on the private database `t309` (removed at the end). The browser spec was written, typechecked and linted, **not run** (GitHub does that).

`alerts.run`, `alerts.targets`, `alerts.targets_known`, `private.call_edge_function`, `private.schedule_kiganto_jobs`, `private.column_guard_rules` and `audit.excluded_tables` are **not** re-created. **`audit.ignored_columns()` and the view `brand_contacts_public` are** (see "Merging").

## What was done

| Part | Where |
|---|---|
| Columns on `client_reports` (`status`, `status_note`, `data`, `data_at`, `approved_by`, `approved_at`, `revision`) and `brand_contacts` (`whatsapp_opted_out_at`); table `client_report_deliveries` | `spec/spec.py`, `20261226200000_34_client_reports.sql` |
| What a report says, who may get it, consent, frozen numbers | same migration |
| The two jobs, sending once, approve / send / correct, webhook functions | `20261226201000_34b_client_report_sending.sql` |
| `client_report_not_sent` | `20261226202000_09_alert_rules_reports.sql` (`alerts.registry_reports`) |
| Cron: every 5 minutes from :03, and 00:41 UTC (06:11 IST) | `20261226203000_14i_client_report_cron.sql` |
| `daily-client-report`, `whatsapp-webhook`, WhatsApp Cloud API sender | `supabase/functions/` |
| `/reports`, `/reports/[id]`, the brand's Reports tab | `web/src/app/(app)/reports/` |

**Daily report.** The database opens one report per client brand at the time in settings, about the day before. While the main source (the platform with the most spend in 28 days) was not read to the end of the day it waits, and the Account Manager's alert says for what. When the numbers are there they are written once, as the client will read them, into `client_reports.data`, and one message per contact and channel is put in line. The edge function only lays them out and hands them over. Another late platform is "Not available yet", a missing number "Not available", never 0. An account not in rupees has no amounts.

**Once only.** Unique keys on report and message, one lock around everything that sends, and a claim that is answered once. When nobody knows whether a message went out (the run died, a timeout) it is **not** repeated by itself, because neither Gmail nor WhatsApp can tell a repeat; it shows as "No answer came" and a person decides. Only Resend is retried after a timeout (idempotency key). Whether a contact may still get it is asked again when a message is handed out.

**LIVE_CALLS off.** Nothing leaves. The messages become `provider_off`, the report is "Not sent, sending is switched off", and the page shows the report and the contacts it would have gone to.

**WhatsApp.** Template `daily_report` only, only with a tick **and** the date of consent **and** no STOP since. The token comes from Vault (`integ_whatsapp`) through P3-T01's connection lock, so each run is in `sync_runs` and a refused token shows on the Integrations page. The webhook checks the signature over the raw bytes before it parses anything, keeps a hash of the message id (the id holds the number), records STOP per number on every brand, and drops every other message without storing or logging its text.

**Monthly report.** Draft on the 1st to the 5th, due on the 5th 18:30. The summary saves within 4 seconds of the first unsaved key, on leaving the field and when the page is put away. Each save names the text the page last had; if someone changed it, nothing is written and both texts are shown. Approving takes the numbers and the text that were on the page and fixes both, for every writer, in the database. Correcting a sent report makes it a draft again and it goes out marked "Corrected"; `sent_at` keeps the first time, for the KPIs.

**No PDF and no link.** The docs ask for neither. The email holds the whole report. That is the simplest safe form: no public page, no file to leak. `file_url` stays unused.

## Decisions that need the user

| Mark | Default built |
|---|---|
| TODO(Q-10) | 07:30, the day before, email plus WhatsApp for those who agreed: spend, impressions, clicks, leads and cost per lead, purchases, sales value and ROAS per platform, and the top 3 ads of the last 28 days. An evening time still sends the day before. |
| TODO(Q-27) | Email only until the number, the template and the webhook are set up. WhatsApp alerts to **staff** stay off (not built). |
| TODO(Q-26) | The report says how Meta counts (7-day click, 1-day view). |
| TODO(user question, 2026-12-26) | **Who gets the monthly report?** By email: the day-to-day contact, whoever signs off scope and spend, and the daily report's contacts. |
| TODO(user question, 2026-12-26) | **Which sender address do clients see?** Today the same as for staff emails (`EMAIL_FROM`). |

Chosen by me, easy to change: a daily report that still waits at 21:00 is not sent; a brand on pause gets no daily report; the Digital Marketing Head is told 2 hours after the Account Manager (the spec gives no time); the monthly report needs no second person, so the Account Manager may approve and send their own; the monthly report goes by email only; monthly messages sent at night wait until 08:00.

## Tests

**Database** (`kdb.sh`, private database). Not the full suite: GitHub runs that. First run on all of `alerts/ rls/ schema/ delivery/ integrations/ seed/ threads/ imports/ helpers/` and the audit, client and brand trigger files:

```
kdb summary: files=102 tests=11294 failed_files=1
FAIL triggers/client_reports.test.sql plan=97 ok=95 not_ok=2 errors=0
not ok 50 - a report that cannot be made      (died: 22003: bigint out of range)
```

That failure was the new test for a fault I had just found: one brand's impossible number stopped every brand's report. The jobs now skip such a brand and say so. After the fix, on a fresh database of the final tree:

```
kdb kdb-t309 ready: 97 migrations
ok triggers/client_reports.test.sql plan=103 ok=103 not_ok=0 errors=0
ok alerts/11_client_report_rule.test.sql plan=20 ok=20 not_ok=0 errors=0
kdb summary: files=13 tests=3346 failed_files=0
```

The 13 files: the two above, `alerts/01`, `alerts/03`, `schema/00`, `triggers/audit`, `audit_hardening`, `competitors_budget`, `rls/11`, `rls/19`, `helpers/00`, `delivery/01`, `search/search_rpc`. An earlier run of 104 files (every trigger file included) had 9 files failing: the pinned counts, and one real fault: my `audit.ignored_columns()` had dropped `thread_participants.last_read_at`. Both are fixed.

**Mutants** (4, private database only, each undone), all caught by `client_reports.test.sql`:

| Mutant | Failures |
|---|---|
| WhatsApp without a date of consent | 5 |
| a message with an unknown outcome is sent again | 5 |
| late numbers count as up to date | 6 |
| an old page writes over newer text | 8 |

(Two more failed in every mutant run, because the fix above was not in that database yet; they are not counted.)

**Edge functions** (Node shim; Deno runs in GitHub): `daily-client-report` 10 passed, `whatsapp-webhook` 6 passed, `_shared`, `dispatch`, `digest` and `sync-calendar` unchanged, 0 failed. Strict `tsc` clean.

**Web:**

```
typecheck      exit 0
lint           exit 0
format:check   All matched files use Prettier code style!
test (whole)   Test Files  143 passed (143)   Tests  2187 passed (2187)
```

`pnpm build` and the browser tests: GitHub only. **Spec:** `python spec/spec.py` twice gives the same files.

## Acceptance

| Criterion | Evidence |
|---|---|
| F15 e2e with fixtures | `web/e2e/f15-client-reports.spec.ts` (label e2e58, 7 tests). Its SQL was run on the private database; the browser part runs in GitHub only |
| Only opted-in contacts get WhatsApp | `client_reports.test.sql`: a tick without a date, a STOP, an archived contact and a contact off the list get nothing; the claim asks again |

## Shared files touched

`spec/spec.py` and its generated files; `.github/workflows/ci.yml` (two steps), `supabase/config.jsonc` (two functions), `_shared/whatsapp.ts`, `_shared/config.ts` (comment), docs/02, 04, 08, 11; `web/`: `brands/[slug]/page.tsx`, `brands/_lib/brand.ts` (tab on, client brands only), `brand-data.ts`, `BrandOverview.tsx`, `tasks/_shared/alert-badges.ts`, `admin/integrations/_lib/integrations.ts` (a WhatsApp card), `components/threads/model.ts`.

Pinned tests changed: rule count 31 to 32 (`alerts/01`, `07`, `qa_p1t13_probes`); ignored columns (`alerts/03`, `rls/90`); 114 to 115 tables, 342 to 345 policies (`rls/03`); two guard triggers (`rls/02`, `rls/27`); 103 to 104 audited and 100 to 101 stamped tables (`triggers/audit`, `audit_hardening`); child tables 21 to 22 (`rls/90`); `brands/_lib/brand.test.ts` (the tab).

**Types must be regenerated**: one table, 8 columns, 12 functions. The web code compiles without it.

## Merging, and what to test again after which merge

- **`audit.ignored_columns()`**: a later migration that redefines it must keep `alerts.last_seen_at`, `thread_participants.last_read_at` and the five `client_reports` lines.
- **P3-T02, P3-T03 (ads syncs):** the reports read `ad_accounts.last_synced_at` as "read up to" and rows without a campaign as the account's total, as `ads_sync_done` and `ads_sync_write` write them. After the merge: one daily report from rows written by `ads_sync_write`, and an account whose nightly run failed.
- **P3-T05 (social):** a month counts as read when there is a number for its last day or later. After the merge check that the sync writes that day before the 5th for each platform; if not, the section says "Not available".
- **P3-T06 (SEO):** Google sends no row for a day without visits, so the report says "numbers for 27 of 28 days". That branch adds `gsc_synced_at` and `ga4_synced_at`; `private.monthly_report` could then use them instead of "a later day has a number".
- **P2-T04 (deliverables):** "What we delivered" shows `delivered_qty of planned_qty`; its `note` never goes to a client.
- **P2-T11:** it may let the Founder write insight; `can_write_client_report` already includes the Founder.
- **P4-T01, P4-T02 (KPIs):** a daily report has `service_code` `ads`, a monthly one `all`. SOC-05 and SEO-06 must therefore count the `all` reports of brands with that service, as DMH-04 does.

## What only real accounts can prove

Everything about WhatsApp's answers (written by hand from the reference): the accepted message id, error codes, the webhook's payload and signature, that the template is approved with this body. Whether the clients' mail servers accept the sender address. Meta's and Google's real lateness at 07:30. Steps to check are in docs/08.

## Not done

- WhatsApp alerts to staff (`dispatch`), and an email bounce webhook: a bounced address still counts as sent.
- No page for `client_daily_report_time`: there is no settings page yet, so it is changed in the database.
- The home pages have no "reports due" tile (docs/04 §2); the alert and `/reports` cover it.
- Weekly and quarterly reports (in the enum, not in F15).
- A contact marked for the daily report within 2 hours after its time gets the first one the same morning, and it counts as late in the KPI.
- LOG.md and BUILD_PLAN.md are the coordinator's.

# P3-T09 review: client reports (security and QA together), round 1

Reviewed: commit 90f2937, on the merged head 00a619e (with P2-T04, P2-T05, P2-T09, P3-T02, P4-T01). Independent: I did not build it and changed nothing but this file. Private database `t309r`, removed at the end; function tests in the Node shim; fixtures only, nothing was sent, no account, no `.env*` read.

SQL files are named short: **34** = `20261226200000_34_client_reports.sql`, **34b** = `20261226201000_34b_client_report_sending.sql`, **09r** = `20261226202000_09_alert_rules_reports.sql`.

**Verdict: FAIL.** 0 High, 7 Medium, 10 Low. S-1 is wrong access; Q-1 and Q-2 are wrong numbers to a client. All have small fixes.

## Security

### Medium

**S-1. A contact moved to another brand gets the old brand's report.** 34b:395 and 34b:404, 34:204-213.
The claim asks `private.report_address(contact, ...)`, which looks at the contact's brand of now. Nobody compares it with the brand of the report.
Steps: the report of brand 1 is queued for Ben. The Account Manager of both brands sets Ben's `brand_id` to brand 2 (allowed by policy and guards: `done 1`). The claim hands out `ben@client.test, Ben, "Demo Foods"`: brand 1's report to a contact who is now brand 2's. The same gap skips the checks "internal" and "left" of the report's own brand.
How likely: the panel has no "move" button, so it needs a direct call by someone who edits both brands. The gap is minutes for a daily report, and up to 11 hours for a monthly one sent at night.
Fix: in the claim's "no longer receives" update and in its `return query`, also need `contact.brand_id = d.brand_id`. Add a test.

**S-2. A Team Lead's own text goes to the client, without approval.** 34:132-142, `render.ts:62-71`.
The guard lets a signed-in person write `summary` on any report that is not approved yet, also a **daily** one that waits. The email prints the summary of every kind.
Steps: Meta is late, the report waits. The Team Lead updates `client_reports.summary` directly (`done 1`). The numbers come, the job queues, and both emails carry "Free text of a Team Lead". docs/04 says a Team Lead neither approves nor sends, and "W" is the summary of a monthly draft.
Fix: in `guard_client_reports`, for a signed-in caller refuse a changed `summary` unless `kind <> 'daily'` and `status = 'draft'`. In the claim, give no summary for a daily report.

**S-3. A STOP is forgotten where the number was not ticked at that moment.** 34b:518-525, 34:176-181.
`whatsapp_stop` writes `whatsapp_opted_out_at` only `where c.whatsapp_opt_in`. The same person on a second brand (not ticked), or typed in again later, keeps no trace of the STOP.
Steps: number 98765 43210 is on brand 1 (agreed) and brand 2 (not ticked). STOP: brand 1 is closed, brand 2 records nothing. Then consent dated **30 days before the STOP** is accepted on brand 2 (`done 1`), and also on a new contact row on brand 1; `report_address` gives the number both times. In the panel the tick always writes today's date, so there the Account Manager is simply not told that this person said STOP: the row says "WhatsApp not agreed".
docs/02 F15 promises: "switches it off for that number on every brand; only newer agreement switches it on again".
Fix: record the time on every contact with that number, ticked or not. In the consent guard compare with the latest STOP of any contact with the same number (an owner-only helper), also on insert and when the phone changes.

**S-4. The same address can get the report twice.** 34b:79-92, `reports/[id]/page.tsx:238-241`.
One message per address holds only inside one queueing. The unique key is the contact, not the address.
Steps: Asha has the email; her WhatsApp message failed. The contact is typed in again, or a colleague with the same address becomes the day-to-day contact. "Send to those who do not have it" queues the other contact: `asha@client.test` gets the same report a second time. The page promises "Contacts who have it do not get it twice". Only by a person's press, never by itself.
Fix: in `queue_client_report`, leave out an address that a `sent` (or `sending`) message of this revision already has on that channel.

**S-5. After a gateway timeout the message is sent again by itself.** `daily-client-report/handler.ts:187`, `_shared/whatsapp.ts:110-111`, `_shared/http.ts:20`.
Only a lost connection counts as "nobody knows". For Gmail and WhatsApp, 502 and 504 are tried again up to 4 times (tested: retry `true` for 500, 502, 503 and 504 on both). A 502 or 504 is exactly the case where the service may have taken the message, and neither can tell a repeat. docs/02: "it is not repeated by itself". Rare, but automatic, and the client sees it.
Fix: for every provider except Resend, treat 502 and 504 (and WhatsApp's 5xx without a known "later" code) as `no_answer`. 429, 403-rate and WhatsApp's "later" codes stay as they are.

### Low

- **S-6. A clear "stop" in other words is dropped and nobody hears of it** (`whatsapp-webhook/handler.ts:75-84`). Not taken: "Stop sending me messages", "stop now", "STOP STOP", "unsubscribe me", "do not send", "band kar do", "नहीं चाहिए". Fix: take a message of at most 6 words that begins with stop or unsubscribe, add those phrases, or give the Account Manager a notice without the text.
- **S-7. Consent stays when the phone number changes** (34:176). The new number was never asked. Fix: a changed number needs a new date of consent.
- **S-8. A corrected report after an unknown outcome is not marked "Corrected"** (34b, `reopen_client_report`): `sent_at` is empty when every message ended in `no_answer`, so the revision stays 1, though the client may have the first one. Fix: raise the revision also when a message is `no_answer`.

### What held

| Tried | Result |
|---|---|
| 14 roles, direct access: read reports, deliveries, contacts, recipients | the same 8 roles as the brand itself (founder, bh, hos, ops, am, tl, emp, fin); dmh, oh, exec, hr, talent, admin get nothing on brand 1 |
| 14 roles: contacts' email and phone | the column itself 42501 for all; through the view only founder, bh, hos, am, tl, emp |
| 14 roles: approve, send, reopen | only founder, bh, am (dmh cannot open this brand); Team Lead 42501 |
| 14 roles: write status, data or a delivery, delete, claim, `whatsapp_stop`, `audit.ignored_columns()` | refused for all; anon refused everywhere |
| Brand paused, made internal, or the contact emptied or archived after queueing | 0 messages handed out |
| STOP in the middle of a run | only the two emails go |
| Two runs in two real sessions at once | 3 and 0 messages |
| Run died after sending | `no_answer`, not repeated; an answer that comes late changes nothing |
| `LIVE_CALLS` off | no adapter exists; the claim records `provider_off`; an answer of the mock never counts as sent |
| Webhook: changed body, no, upper-case or SHA-1 signature, short or missing secret | 401; more than 3 MB 413; wrong token or a script as challenge 403 |
| Webhook: another person's message with text | dropped, not logged; the log holds counts only |
| Line breaks, `Bcc:`, `<script>`, `<img>` in brand, contact, manager, ad name, handle and summary | one header line, everything escaped, no link, no tag; two addresses in one field are refused |
| Audit log | phone and email masked, STOP recorded; deliveries hold no address or number |
| `audit.ignored_columns()` | the 2 lines it replaces plus 5 for `client_reports`; approving still records the whole row |
| `brand_contacts_public` | the same columns, order, `security_invoker` and hidden email and phone as `06b`, one column added at the end |

For the user to know, no fault: Sales Ops may not see deliverables and SOW lines on the brand page (P2-T04), but reads both in the monthly report. docs/04 gives them the report.

## QA

### Medium

**Q-1. "What we delivered" leaves out the Team Lead's correction, and shows lines that were not planned.** 34:530-534.
P2-T04 (now merged) made the count and the correction two numbers; the delivered number is `greatest(0, delivered_qty + correction_qty)`. The report still reads `delivered_qty` alone.
Steps: planned 12, counted 8, correction +4. The brand page counts 12 delivered; the client reads **"8 of 12 reels"**. A line with nothing planned and nothing done, which the brand page hides, is in the client's report as **"0 of 0 reels"**.
Fix: use the total of `deliverables.standing`, or the same expression, and leave out lines with plan 0, count 0 and no correction. Never show the correction's note. Add a test with a correction.

**Q-2. An ad account in a time zone west of ours: an unfinished day goes out as "yesterday".** 34:293 (`ads_period`), P3-T02 `sync-meta/meta.ts:464-480`.
Meta's days are days of the account. "Up to date" is tested against the end of the day **in India**.
Steps: an account in Los Angeles or New York. At 07:10 India time its day is still 9 March; the hourly sync reads 9 March so far, and `last_synced_at` is 07:10. The report of 07:33 says "Tuesday, 9 March 2027: Spend ₹5,000, Leads 5" as final. In Los Angeles that day ends at 13:30 India time. It happens every morning for such an account, in rupees or (counts only) in dollars, and on the 1st also for the last day of a month approved that day. The time zone is not stored, so the database cannot know. London and Dubai are over by 07:30.
Fix: store the account's time zone (spec, `ads_sync_write` has it in the account row), and call a day read only when `last_synced_at` is after its end **in that zone**. Then the report waits, as it does for late numbers. An account without a known zone: until the first sync fills it, as today.

### Low

- **Q-3. Goals disappear when a new SOW version is signed** (34:452). Only `signed` counts; the version that was in force in the report's month is `superseded` by then (P2-T04 `deliverables.period` treats it as in force). By reading. Fix: take the lines whose `deliverables.period(sow)` touches the month.
- **Q-4. "The numbers start on 5 February" can be false** (34:296, 372). With two accounts it names the latest first day, while the sum has numbers from the 1st. Use the earliest, or say that one account starts later.
- **Q-5. The WhatsApp message drops the notes** (`render.ts:124-126`): "Another ad account is not connected yet, so it is not counted here" and "Amounts are not shown" are left out as soon as there is a number.
- **Q-6. One lost ad account stops the daily report for good** (34:293). An account of the main platform whose access was taken away keeps its old `last_synced_at`; the report waits every day until 21:00 and the alert comes every day. Nobody can end an account in the panel. Needs a way to end one (P3-T04), or a note after some days.
- **Q-7. The alert's words after 21:00** (09r:37-43): "It waits for the numbers from Meta" when it was given up. And "It could not be delivered to anyone" when nobody knows (`no_answer`).
- **Q-8. Approving after someone else changed the text** (`SummaryEditor.tsx:63-66`): refused, rightly, with "Read the report again", but the box keeps the old text, says "Saved" and shows no newer text until the page is loaded again or a key is pressed. Nothing is lost or approved wrongly.
- **Q-9. docs/08, WhatsApp steps:** two are missing for someone who is not a developer: a payment method on the WhatsApp account (templates cost money), and connecting the app to the WhatsApp Business Account so that its webhook is called for this number. From Meta's product, not tested. The step to try STOP from our own phone would find the second.

### What held

| Checked | Result |
|---|---|
| Monthly, two platforms, February (28 days) against January (31), my own SQL | Meta ₹34,902, 29,218, 280, 56 leads, ₹623 a lead; Google ₹17,654, 19,600, 252, 56, ₹54,866, 3.11x: all equal to my sums; cost per lead and ROAS are sum over sum; all 11 changes right |
| Daily, two platforms, my own SQL | equal; Google 1899 / 581 = 3.27x |
| A day without a number, a day without a row, an account in dollars | "Not available", never 0; no amount and no change shown |
| The job at 00:10 India time on 1 March | February, 1 to 28 |
| Waiting, 07:30 to 21:00, giving up, two hours to open | as docs/02 |
| Alert | raised after 15 minutes, one episode, the Digital Marketing Head after 2 hours, cleared when sent or after a day; no client, contact or number in it |
| Approved numbers and text after later corrections | fixed for every writer; my mutant of it was caught |
| Two people typing | the old page is refused and both texts are shown |
| Monthly sent at 21:10 or 02:00 | waits until 08:00 |
| Pages, by reading | `requireMe()` in both pages, the brand's tab, every loader and action; empty, error, no-access and "hidden looks like not there"; every button off while it runs; labels and names on every control; the table frame is `relative`; plain words. The page shows the same data as the email; only the greeting and "To stop this report" are not on it |
| `clientconst.py`, `clientserver.py`, `linkscan.py` | 0, 0, 0 |
| `web/e2e/f15-client-reports.spec.ts`, line by line | texts, labels, roles, lists, fixtures and SQL fit the pages and the functions; label e2e58 only; it opens no report of another brand. No fault found |
| Changed pins | intended, none weakened (counts, two guard triggers, the ignored columns by name) |

## Output

```
kdb test, 14 files: tests=3437 failed_files=1  (triggers/audit_hardening: "deadlock detected", from my own probes running beside it)
the same file alone: plan=55 ok=55; with rls/19, rls/11, rls/24, triggers/deliverables: 323 tests, all ok
  client_reports 103 of 103, alerts/11 20 of 20
Node shim: daily-client-report 10, whatsapp-webhook 6, _shared email 4, gmail 8, render 7, runner 35; 0 failed
python spec/spec.py in a scratch copy: no diff
vitest, reports, brands, integrations, threads model, nav, client-values: Test Files 32 passed (32), Tests 432 passed (432)
```

| Mutant | Result |
|---|---|
| The claim does not ask again whether the contact may get it | killed (3) |
| An internal brand gets reports | killed (7 and 1) |
| The text may be changed after approving | killed (1) |
| A Team Lead may approve and send | killed (1) |

## Not checked

- The browser test was not run and no page was opened in a browser: 375 px and accessible names are by reading and by the web tests.
- `kdb.sh all`, `pnpm build`, typecheck and lint (the builder ran the last two; GitHub runs all).
- Real answers of WhatsApp, Gmail or Resend, and the real edge runtime.
- The reports against real rows of the Meta sync; Q-2 joins the sync's code (run in Node) and the report's SQL.

FAIL

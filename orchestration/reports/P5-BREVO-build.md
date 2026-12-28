# P5-BREVO build report: email through Brevo

Branch p5-brevo, from p5-design (fc2a83f7), 28 Dec 2026. Q-03 as the user changed it. Not committed. No dependency added. No Brevo account was used, no email was sent, nothing remote was changed. Outside calls: Brevo's public documentation only.

## What changed

**Provider** (`_shared/brevo.ts`, `config.ts`, `email.ts`): `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `EMAIL_FROM`, optional `EMAIL_DAILY_LIMIT`. Gmail and Resend work as before. Only with `LIVE_CALLS=1`, so staging never calls Brevo.
- One POST for one email. Brevo's idempotency key (a UUID made from our id and the address, kept 30 minutes) goes with it, and our own reference in `X-Mailin-custom`.
- No answer (timeout, lost connection, 502, 504): asked once more at once with the same key. "This key is known" counts as sent. A client's report without an answer after that is "no answer", for a person to decide.
- Passing: 429, 5xx, no answer, no credits. Final: `key_refused`, `ip_refused`, `sender_refused`, `account_refused`, `bad_address`, other 4xx. Codes only; Brevo's text is not kept.
- `{{ }}` and `{% %}` in what people typed are defused, because Brevo reads them as a template.
- Every recipient carries "do not track"; see Limits below.

**Daily limit** (`20261229021000_52b_email_brevo.sql`): the function says what the plan allows (300 with Brevo when nothing is set), the database counts the last 24 hours. Notifications and digests stop at 80%, client reports at 90%, critical messages at 100%. The rest waits (15 minutes a look, no try used), a notification up to 48 hours, then it is in the next digest. "No credits" from Brevo itself: held for an hour, no try used.

**Emails that came back** (`email-webhook`, new function): hard bounce, blocked, invalid address. The token is checked (`BREVO_WEBHOOK_SECRET`, 32 characters or more). The email becomes "failed" and is no longer called sent. Opens and clicks are dropped. Brevo throws an event away after any 4xx or 5xx but 429, so "try again" is a 429 here.

**Who is told**
- `integration_stale`, to the Portal Admin: "Email is not going out" (refused, with what to do), "The daily email limit is used up", "Emails do not reach <colleague>". No new alert rule, so the rule count stays 46.
- `client_report_not_sent`, to the Account Manager: also when one contact of several did not get it. The report page says why beside the name.
- `sync_runs` rows under `brevo`; also for a refused client report, which had none before.

**The rest**: `brevo` in the enum `provider`, in the lists of live services and as the name for failures without one (was `resend`, TODO(Q-03)); `prod-settings.mjs` checks the keys of the service that `EMAIL_PROVIDER` names; CI has the new tests; docs 03, 07, 08, 11, 12 and the runbook. The user's steps are docs/12 part 11, line 1; Gmail and Resend are under "Other ways".

**Not needed:** attachments (no email has one) and unsubscribe or list headers (none are sent today, and Brevo does not take standard headers).

## Changed outside its own files
- `dispatch_claim`, `digest_claim` and `client_report_claim` have a third argument, `p_email_daily` (default null: no limit). The old signatures are dropped, also those of `delivery.claim`, `delivery.digest_claim` and `private.claim_client_reports`. A later migration that patches one of these by signature needs the new one.
- Changed in place: `delivery.plan`, `delivery.report`, `delivery.log_failure`, `delivery.note_provider_off`, `private.record_client_reports`, `alerts.rule_integration_stale`, `alerts.registry_platform`, `alerts.rule_client_report_not_sent`.
- Pins updated: delivery/01, 02, qa_p1t12, qa_p1t12_r3; alerts/10; triggers/client_reports.

## For the coordinator
- **Regenerate `web/src/types/database.ts`.** `enums.test.ts` fails until then. It stops today at `pitch_outcome`, an enum the base branch already has and the types do not (not from this package); `brevo` in `provider` would be next. Until then the Sync runs page does not know the provider `brevo` either (its zod list comes from that file).

## Sources
Listed with links in docs/08, Email. The pages of developers.brevo.com were read in full. **help.brevo.com refuses automatic reading (403)**: what the docs say about the free plan, the blocking of IP addresses, anonymous tracking, DNS names and the menus comes from a search engine's extracts of those pages, not from the pages. Prices could not be read.

## Not certain, to check on the first real email
- Brevo documents the idempotency key on a page about batches; its example is a single email. Not documented: whether a request that Brevo refused with a 5xx also uses the key up. Then our repeat would be called sent although nothing went out.
- Not documented: the status and code for a wrong key, a blocked address and an unknown sender. The code and the words are read; the fixtures mark which words are assumed.
- Which header carries the token when the webhook is made by hand at Brevo. The API page says `Authorization: Bearer`; the token alone is taken too.
- A report sent again by hand within 30 minutes to the **same** address that bounced would be called sent, until the next event.

## Limits
- Tracking cannot be switched off for one email below Brevo's Enterprise plan. The user switches on "Anonymous email tracking" in the account. Links always go through an address of Brevo.
- The free plan writes "Sent with Brevo" under every email, also under clients' reports.
- With Gmail and Resend an email to a dead address still counts as sent.

## Gates
```
kdb up (fresh)        kdb kdb-brv ready: 191 migrations
all 214 pgTAP files, two parts at the same time on one database:
  FAIL kpis/30_delivery_kpis.test.sql plan=341 ok=174 not_ok=0 errors=60      ERROR: deadlock detected
  kdb summary: files=107 tests=10814 failed_files=1
  FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0            not ok 10 (known gap)
  FAIL rls/qa_p1t04b_probes.test.sql plan=36 ok=0 not_ok=0 errors=95          ERROR: deadlock detected
  FAIL triggers/qa_p1t05_probes.test.sql plan=32 ok=3 not_ok=0 errors=108     ERROR: deadlock detected
  kdb summary: files=107 tests=8478 failed_files=3
the three with a deadlock (between the two parts), each again alone, same database:
  ok kpis/30_delivery_kpis.test.sql plan=341 ok=341
  ok rls/qa_p1t04b_probes.test.sql plan=36 ok=36
  ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32
new: ok delivery/10_brevo.test.sql plan=57 ok=57 not_ok=0 errors=0

functions, Node with the shim: brevo 7, email 6, gmail 8, render 7, kinds 2, webpush 7, email-webhook 5, dispatch 13, digest 6,
  daily-client-report 12: pass, fail 0. Type-checked with tsc and stand-ins for Deno's types: 0 errors. deno check runs in CI only.
scripts/*.test.mjs    pass 103, fail 0
web                   typecheck ok, format:check ok, lint 0 errors (6 warnings)
pnpm test             Test Files 1 failed | 265 passed; Tests 1 failed | 4180 passed (4181)
  FAIL src/lib/enums.test.ts > match spec/schema.json exactly      database.ts is older than the spec: pitch_outcome (base branch) is missing, and brevo
```
Mutants (4, all caught): no reserve in the daily limit (15 tests fail); a held email costs a try (2); a bounce counts for any address (1); "this key is known" is an error (2).

Not run: e2e (f15-client-reports has a new step: one report comes back; GitHub runs it), deno, `pnpm build`.

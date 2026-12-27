# P2-T09 review: security and QA together (lead intake and routing)

Reviewed: `git diff 063f807...HEAD` at `2f40ee7`. Nothing was fixed.

**Result: FAIL.** The access rules hold: no role, and nobody outside, reads or writes a lead they should not. What fails is the browser test the task is accepted by (H-1), and three ways in which a stranger's text or a flood makes leads or duplicate flags go missing (M-1 to M-3).

| Finding | Severity |
|---|---|
| H-1 The F2 browser test cannot pass: its two phone numbers do not match | High (acceptance) |
| M-1 One Meta lead with a cut emoji stops every later Meta lead | Medium, leads missing |
| M-2 A website lead with half an emoji can never be delivered | Medium, lead lost |
| M-3 About 33 similar leads: duplicate flags go missing without a word; about 100: the lookup times out | Medium, wrong data |
| L-1 The "possible duplicate" line can be used to test many numbers at once | Low |
| L-2 Some invisible characters stay; a company name can be invisible | Low |
| L-3 A lead can be added as "disqualified" without a reason | Low |
| L-4 False and missed company matches | Low |
| L-5 Meta: any page of the app is accepted; an announced lead can stay "waiting" for ever | Low |
| L-6 Two rules have no test any more, or never had one | Low |
| L-7 Small text errors | Low |

# Security

## The endpoint
39 requests to a scratch copy of the function under Node, plus single-field probes.

| Tried | Result |
|---|---|
| Wrong, missing, moved, old (301 s) or early (61 s) signature; two signatures; two headers; upper-case hex; website signature on the Meta route | 401, one and the same answer; the database is not called |
| Secret empty or 31 characters | Route off (401) |
| Compare | Both sides hashed, then compared in constant time |
| Replay inside the five minutes | 202, one lead; the id with another body gives 409 |
| 16,384 bytes / 16,385 bytes; a body without a length | 202 / 413; reading stops at the limit, before the signature check |
| Unknown field, `__proto__`, nested value, number, bad UTF-8, deep nesting, `null` | 400; the answer and the log name fields, never values |
| GET, HEAD, OPTIONS, DELETE; other paths | 405 or 404; no CORS header |
| Database error that contains the lead | 503 `unavailable`; the log has a fixed text |
| Meta handshake: wrong token, no mode, markup as challenge | 403 |
| Meta ids that are not digits, or another field than `leadgen` | Left out |
| Extra keys to the database (`owner_id`, `stage`, `code`, `created_at`, `brand_id`) | Ignored: an unowned lead with a new code |

- The function calls four RPCs with fixed names. `anon` and all 14 roles get 42501 on them, and so does `service_role` on the people's functions and on both private tables.
- A new lead, a repeat and a duplicate get the same 202. Nothing tells whether a lead exists.
- **Flood:** the limit of 30 in 10 minutes is for the website as a whole. Only a holder of the secret can use it up, but bots that fill in the real form can too, and then real leads wait. docs/08 says so.

## Who reads a lead's text
Direct table, view, functions, private tables and audit log, as all 14 roles, for an unowned website lead.

| What | Who |
|---|---|
| Company, contact name, city | Founder, Business Head, Head of Sales, Sales Ops, Finance (as before) |
| Email, phone, the prospect's words | The same without Finance; the owner and the deal's Account Manager for their own deals |
| Audit log | Founder only; email and phone masked; the prospect's words are not in it |

Search finds by company and code only. No page exports leads. The text is shown without links or markup, and email templates escape it.

## Who changes a lead
| Action | Result |
|---|---|
| Set the owner, mark a duplicate | Sales Ops, Head of Sales, Business Head. Owner and Account Manager 42501, everyone else 0 rows |
| Disqualify | The same three, the owner, the deal's Account Manager |
| Mark a deal one cannot see | Refused before the deal is looked up |

Two real database sessions: the same delivery at once gave `created` and `repeat`, one lead. Two leads marked as duplicates of each other: the second is refused. Two people assigning one lead: the first wins, the second writes 0 rows.

# QA

## H-1 The F2 browser test cannot pass
`web/e2e/f02-leads.spec.ts:208-209, 236`

- **Seen:** the test expects "same company name, same phone number". The keys of its two numbers are `+91 00000 39039` = `0000039039` and `0-0000039039` = none, because the leading zeros are taken off and five digits are left. I ran the spec's own two inserts and the lookup: the reason is `company_name` only.
- **Effect:** step 2 fails every time in CI, and steps 3 to 7 never run. The spec was never run (the build report says so).
- **Fix:** numbers that do not start with 0 after the country code, for example `+91 90000 39039` and `0-9000039039`. The other steps match the pages and the database by reading.

## M-1 One Meta lead can stop all others
`supabase/functions/lead-intake/meta.ts:18, 26, 43-51`, `handler.ts:240-245`, migration `:308`

- **Steps:** a prospect answers a form question with 999 letters and an emoji. `slice(0, 1000)` cuts the emoji in half. Postgres refuses such text (`invalid input syntax for type json`), `storeMeta` throws, and the run ends with 503.
- **Effect:** the try is not counted, so this lead stays first in the queue. The next delivery meets it first and ends the same way. In the probe, two good leads behind it were never stored. Only a change in the database ends it. It matters from the day `LIVE_CALLS=1` is set.
- **Fix:** cut by whole characters and call `toWellFormed()`; catch an error for one lead, count the try and go on.

## M-2 Half an emoji in a website form
`text.ts:16-24`, `handler.ts` (`websiteLead`)

- **Steps:** a signed form with the company `Demo \ud83d`, which is what a website gets when it cuts text by length. The function accepts it, and the database refuses it.
- **Effect:** 503. docs/08 tells the website to send the form again later, which fails for ever. Nobody learns that the lead exists.
- **Fix:** `toWellFormed()` in `paragraphs()`, or 400 with the field's name.

## M-3 Many similar leads
Migration `:133-168`, `web/src/app/(app)/sales/_lib/leads.ts:43-59`

- `lead_duplicates` gives one row per pair. The Data API gives at most 1,000 rows (`config.jsonc`, `max_rows`) and stops a request after 8 seconds.
- **Steps:** 35 unassigned leads with the company "Test" give 1,190 rows. The first 1,000 cover 30 leads. The other 5 show no "Possible duplicate", and the page does not say that something is missing (G-10).
- **Time** in my database, on a busy PC, for leads with the same company and phone: 30 took 4.4 s, 60 took 4.9 s, 100 took 17.7 s. Past 8 seconds every lead shows "could not be looked up", and the page waits for it.
- A bot reaches 33 leads in under 20 minutes at the allowed rate. The row limit is read from the settings, not tried through the Data API.
- **Fix:** one row per lead, with the first few deals and a count, and check the access once per deal instead of once per pair.

## Low
- **L-1** (migration `:154`) A Sales executive may edit their own lead or add new ones. One insert of 61 leads with 61 phone numbers told which numbers belong to hidden deals; email and company work the same way. They never learn which deal or whose. The task allows the single answer. Decide whether testing in bulk is acceptable. The attempts stay in the pipeline and the audit log.
- **L-2** (`text.ts:16`) U+061C (a direction mark), U+180E, U+3164, U+2800, U+FFF9 and tag characters stay. A company of only U+3164 is accepted, and its link in the queue is invisible (the code beside it is not). Names like `evil.test` and `=cmd|...` are accepted. Nothing exports them today; a later export needs `csvCell`.
- **L-3** (migration `:91`) The reason is asked only when a lead is changed. An insert with `qualification = 'disqualified'` is taken and gives an open lead that is in no queue. The page does not offer it; the API does.
- **L-4** (migration `:37`, `:255`) Nameless Meta leads are all "Company not given" and match each other. "S P Limited" matches "S Ltd", and "Test" matches every "Test". "Dr Rao & Co." does not match "Dr Rao". It is only a hint, so nothing is lost.
- **L-5** (`handler.ts`, `metaLeadIds`; migration `:308`) The page id is not checked. If Kiganto's Meta app is also connected to client pages, their leads would come into Kiganto's sales. After ten refusals, or if someone took the lead over by hand, "could not be read yet" stays for ever, because there is no way to close it.
- **L-6** The pins for "a Portal Admin named as owner reads nothing" (`rls/13`, `rls/36`, `rls/43`) now stop at the refused write. The rule itself still holds: I set such an owner directly, and Portal Admin and Employee read 0 deals. Set the owner as the database owner in the test. The 10-second limit of the Meta loop has no test.
- **L-7** `index.ts:9` says five RPCs; there are four. The build report says the owner rule also applies to `opportunities.csv`, but no uploader may write those rows at all (`templates/import/README.md`).

## Checked and right
- **Clocks,** 9 cases: Mon 17:30 is due Tue 10:30 and 12:30; Sat 18:00 is due Mon 11:00; Sunday and a holiday count from the next opening; Mon 16:30 is due 18:30 the same day. A negative setting falls back to 2 hours.
- **Phones:** Indian numbers in all usual spellings match, with and without area code. Foreign numbers match only with their country code.
- **Queue:** leads and contacted deals without an owner, marked duplicates and disqualified ones left out. The open table leaves out marked duplicates.
- **Narrower rights** match the spec (`owner_id @sales_ops/sales_head`). The page never offered the owner to an Account Manager. Seeds load, imports are not affected, and old deals with another owner can still be edited.
- **Changed pins** are intended. Except for L-6 none is weaker.
- **docs/08 example,** followed as written: 202, and the same arguments gave one lead in the database.
- **F3 spec:** still fits the changed pages by reading. No new name collides with its locators.
- **Pages, by reading:** `requireMe()` in every page, loader and action; refused saves keep the text; old forms are refused and can load the new values; buttons are off while saving; empty, error and not-known states; IST; accessible names; frames that fit 375 px.

## Commands

| Check | Result |
|---|---|
| `kdb.sh all`, fresh database, once | 119 files, 12,641 tests, 1 file failed: `auth/session_check` #10, the known gap |
| Function tests, Node shim | 15 of 15 |
| `pnpm typecheck`, `lint`, `format:check` | exit 0 each |
| `vitest` on the sales folder | 8 files, 128 tests passed |
| `python spec/spec.py` | no diff |

Mutants, 4, in scratch copies and my own database:

| Mutant | Result |
|---|---|
| A refused Meta lead is not counted | killed (1) |
| The Meta loop has no time limit | **survived** (L-6) |
| A lead opened again stays disqualified | killed (1) |
| The Account Manager may set the owner | killed (3) |

## Not checked
- The function in Deno or behind the real gateway, the Data API, and anything in a browser: the e2e specs, axe and 375 px were only read.
- `pnpm build` and the full web test suite (the builder ran both).
- Meta's live API, field names and Graph version.

FAIL

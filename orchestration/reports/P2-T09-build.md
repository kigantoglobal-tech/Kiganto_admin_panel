# P2-T09 build report: lead intake and routing (docs/02 F2)

Worktree `wt/p2-t09`, branch `p2-t09`, from `063f807`. Nothing is committed. No live call was made, and nobody has opened the
pages in a browser: the e2e spec is written, typechecked and linted, **not run**.

## Built

| Part | What |
|---|---|
| `supabase/functions/lead-intake` | `POST .../website`: HMAC over time and body, 5 minutes, one lead per `delivery_id`, 16 KB, strict fields, 30 new forms in 10 minutes. `GET` and `POST .../meta`: handshake, `X-Hub-Signature-256`, keeps the lead ids; reads the leads only with `LIVE_CALLS=1` and a token. |
| `20261226130000_06_lead_intake.sql` | Keys for email, phone and company; `lead_duplicates`, `lead_intake_facts`, `meta_leads_waiting` for people; four RPCs for the function (service_role only); `private.lead_deliveries`, `private.lead_rate`; the guard `guard_leads`. |
| `/sales` | "Leads to assign": oldest first, working time left of the 2 hours, assign, mark as duplicate, disqualify. First on the page for Sales Ops. |
| `/sales/[code]` | Section "Lead": time left, "Record first contact now", what the prospect wrote, possible duplicates, disqualify. |
| Docs | docs/08 "Lead intake" (fields, signing example with a check value, answers), docs/11 step 6 "Lead intake (optional)", docs/02 F2, one row in docs/04 §6. |

- **Nothing about existing leads leaves the endpoint.** A new lead, a repeat and a duplicate all get the same 202. Every refused website signature gets the same 401.
- **Duplicates** are shown with the reason, never merged. Someone who may not see the other deal gets one line saying that there is one.
- **The prospect's text** is in `private.lead_deliveries`, so it is not in the audit log, and only people who see the lead's email and phone read it. It is shown as plain text.
- **No new alert rule or notification kind.** `deal_stuck` already covers leads and skips marked duplicates.
- **TODO(Q-07):** default A. `crm_lead_id` stays for the link; there is no CRM sync.

## Rules added in the database

- Only Sales Ops, the Head of Sales and the Business Head set the lead owner or mark a duplicate. Before, the deal's Account Manager could change the owner. The spec names Sales Ops and the Head of Sales.
- A lead owner is a Sales executive or the Head of Sales who has access. Before, anyone could be named, and a lead given to someone else would be seen by nobody who works it.
- No duplicate of a duplicate, and not of itself.
- Disqualifying needs a reason and closes the deal as lost. There is no other column for the reason. Opened again, the lead is "unqualified".

## Tests

`triggers/lead_intake.test.sql` is new (75). Fresh `kdb.sh up`, then `kdb.sh all`:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
FAIL rls/36_role_sales_ops.test.sql plan=319 ok=318 not_ok=1 errors=0
not ok 296 - QA H06 ops makes the Portal Admin owner of OPP-0003; admin reads opportunities
FAIL rls/43_role_portal_admin.test.sql plan=323 ok=322 not_ok=1 errors=0
not ok 295 - QA H06 ops makes the Portal Admin owner of OPP-0003; admin reads opportunities
kdb summary: files=119 tests=12641 failed_files=3
```

The first is the known kdb gap. The other two pinned that a Portal Admin can be named lead owner; now the write is refused (`P0001`). I
changed only those two expected values and ran them again on a fresh database. **`all` was not repeated after that.**

```
ok rls/36_role_sales_ops.test.sql plan=319 ok=319 not_ok=0 errors=0
ok rls/43_role_portal_admin.test.sql plan=323 ok=323 not_ok=0 errors=0
ok triggers/lead_intake.test.sql plan=75 ok=75 not_ok=0 errors=0
ok rls/37_role_account_manager.test.sql plan=316 ok=316 not_ok=0 errors=0
kdb summary: files=4 tests=1033 failed_files=0
```

| Check | Result |
|---|---|
| Function tests (Node shim; Deno runs in CI) | 15 of 15 |
| `tsc` on the function files, with stand-in types for Deno | exit 0 |
| `pnpm typecheck`, `lint`, `format:check` | exit 0 each |
| `pnpm test` | exit 0: 124 files, 1,828 tests (128 in the sales folder) |
| `pnpm build` | exit 0 |
| `python spec/spec.py` | no diff |

**Mutants** (4, each restored):

| Mutant | Result |
|---|---|
| A hidden deal is named in `lead_duplicates` | killed (2) |
| The limit of 30 is not checked | killed (4) |
| The function ignores the time of the signature | killed (1) |
| Assigning ignores that the lead has an owner by now | killed (1) |

**Two sessions at once** (a manual probe, not in the suite): the same delivery sent twice gave `created` and `repeat`, one lead. Two leads marked as
duplicates of each other: the second is refused.

## Files outside this task's own

- Sales (P2-T03): `page.tsx`, `[code]/page.tsx`, `new/page.tsx` (one comment), `page.test.tsx`, `_lib/access.ts` (`seesRouting`), `_lib/data.ts` (open deals leave out marked
  duplicates), `_components/fields.ts` ("Disqualified" is no longer a plain choice), `Pipeline.tsx` and `CallsBoard.tsx` (`relative` on the frames, long names wrap).
- `supabase/config.jsonc`, `.github/workflows/ci.yml` (one step).
- Pins: `rls/02` and `rls/27` (the trigger `guard_leads`), `rls/13`, `rls/35`, `rls/36`, `rls/37`, `rls/43` (the owner rules).
- `spec/spec.py` is unchanged.

## For the merge

- Regenerate `web/src/types/database.ts` (seven new RPCs). The web code compiles without it.
- P2-T04 and P2-T05 may touch the same lines: the trigger lists in `rls/02` and `rls/27`, `[code]/page.tsx`, and the lists in `page.test.tsx`.
- Nothing shared is redefined: no alert function, notification kind, cron job or audit list.
- A test that deletes a deal made by the function must delete its row in `private.lead_deliveries` first.

## Decisions to confirm

1. A disqualified lead becomes a lost deal, so it counts among the losses in FND-04.
2. A marked duplicate leaves "Open deals" and is only under "All", without a mark in that list.
3. Both clocks count from the lead's arrival, as SOP-01 and SAL-02 do, not from the assignment.

## Limits

- **The company name can still be in a remark's notification.** It is the record's name there (docs/03). Names with a web address or a tag are refused at the form.
- "Possible duplicate" stays on a lead after Sales Ops decided that it is not one. There is no column to keep that decision.
- A Sales executive can change the company or phone of their own lead and see whether a similar deal exists. That is what the brief allows them to learn.
- First contact can still be typed with an earlier time in "Edit the details", as before.
- Two phone numbers in one field are not compared.
- Meta leads that wait are fetched with Meta's next delivery; no scheduled job does it. The Graph version and field names are not verified against the live API.
- The limit is for the website as a whole, so a flood of false forms would hold up real ones. The website needs its own protection against bots.
- The home page of Sales Ops does not show the queue (docs/04 §2).

# Round 2

After the combined review (FAIL: 1 High, 3 Medium, 7 Low), on `b417d7d`. Nothing is committed. The migration is changed in place.

| Point | What changed | Test |
|---|---|---|
| H-1 | The F2 spec uses numbers that match (`+91 90000 39039`, `0-9000039039`). Read from step 2 to the end against pages and seeds: one more error found, step 7 expected a trailing space that `localSql` trims. | The spec's main SQL steps were run on kdb as Sales Ops and the owner: the reason is "company name, phone", the owner sees only that there is one. **The spec itself has not run.** |
| M-1 | Text is cut at whole characters. A lead the database refuses uses up a try, and the run goes on. The lead tried longest ago comes first, so none blocks the others. | function, pgTAP |
| M-2 | Half an emoji becomes U+FFFD instead of a 503 for ever. | function |
| M-3 | `lead_duplicates` gives one row per lead: the three most alike, how many the caller may see, "or more" from 50, and `hidden`. Each key is looked up once, access is checked once per deal. The page says "and 33 more". A missing row reads "could not be looked up". | pgTAP with 100 alike leads, component |
| L-1 | Accepted. One sentence in docs/04 §6. | |
| L-2 | All format, private-use and ignorable characters go, also U+3164 and U+2800. The joiners stay where Indian scripts and emoji need them. A company needs a letter or a digit. | function |
| L-3 | A new lead cannot be added as disqualified, by any writer. | pgTAP |
| L-4 | A Meta lead without a company is "Company not given (name)" and has no company key. "S P Limited" is no longer "S Ltd"; "Dr Rao & Co." is "Dr Rao". Two companies both called "Test" still match. | pgTAP |
| L-5 | `META_LEADS_PAGE_IDS`: only Kiganto's own pages; without it the route is off. A lead is final after ten refusals or 90 days. `/sales` shows how many wait and how many will not come; "They are all added" closes exactly the ones shown (`close_meta_leads`). | function, pgTAP, action, component |
| L-6 | `rls/13`, `36` and `43` set the owner as the database owner, so the read rule itself is tested, in `rls/13` also for an Employee. The 10-second limit has a test. | |
| L-7 | "four RPCs" in `index.ts`. The sentence about `opportunities.csv` above is taken out: no uploader may write those rows. | |

Also: an expired token, a missing permission or a rate limit at Meta is told apart from a refused lead by the Graph error code, so it does not use up tries.

**Time of `lead_duplicates` for 100 leads with the same company, email and phone** (kdb, PC in use): 263 ms and 203 ms; with 3,000 more such deals 362 ms.

## Tests

Fresh `kdb.sh up`: `triggers/lead_intake` (87, was 75), `triggers/sales`, `alerts/09_sales_rules`, `helpers/00_search_path`, all of `rls/` and `schema/`:

```
kdb summary: files=51 tests=8819 failed_files=0
```

`all` was not run, as agreed. The first attempt was stopped halfway from outside and is not counted; this is a complete new run on a new database.

| Check | Result |
|---|---|
| Function tests (Node shim) | 20 of 20 (was 15); `tsc` on the function files exit 0 |
| `pnpm typecheck`, `lint`, `format:check` | exit 0 each |
| `vitest` on the sales folder | 8 files, 132 tests passed |
| `python spec/spec.py` | no diff |
| `pnpm build`, full web suite, e2e, Deno | not run |

Mutants (2, both restored): one refused lead ends the Meta run, killed (1); "50 or more" is told to someone who may not see those deals, killed (1). For the other points I did not run
the new tests against the old code.

## For the merge

- **Regenerate `web/src/types/database.ts`:** `lead_duplicates` and `meta_leads_waiting` have other columns, `store_meta_lead` has a fourth argument, `close_meta_leads` is new.
- `H/tools/SALES_CHANGES.md` was read. This branch replaces none of the functions it names. `LeadForms` gives `RecordForm` no `base`, so the new clash handling there stays quiet and `Filled` does the work.
- `linkscan.py` reports one link, `components/home/AdminHome.tsx:39`. It is not from this task and was not changed.
- docs/11 has one more setting, `META_LEADS_PAGE_IDS`.

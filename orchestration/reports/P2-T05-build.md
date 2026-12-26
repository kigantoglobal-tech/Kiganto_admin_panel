# P2-T05 build report, round 1 (client onboarding)

Worktree `wt/p2-t05`, branch `p2-t05`, from `063f807`. Nothing is committed.

## Result

Built. All local gates pass, except the known kdb gap (`auth/session_check` #10).
**Not run: any e2e, and no page was opened in a browser.** `f05-onboarding.spec.ts` is typechecked and linted; its fixture and
cleanup SQL ran on kdb.

## What was done

### Database

| Migration | What |
|---|---|
| `20261226120000_02_onboarding_columns` | `onboarding_items.opportunity_id`; new table `platform_access`; its three policies |
| `20261226120100_06_triggers_onboarding` | The brand, the checklist, the gate, the guards, two RPCs |
| `20261226120200_09_alert_rules_onboarding` | `onboarding_incomplete` |

**A deal moves to onboarding** (trigger on `opportunities`, so every route and every role does the same)
- The brand is made from the deal: name, Account Manager, sector, city. No health and no "client since" are guessed.
- A deal whose contract or SOW is on a brand uses that brand. Another existing brand is linked before the move (`link_deal_brand`).
- Members: the Account Manager and the lead of each department in the signed SOW. A department without a lead gets nobody and shows as missing.
- The deal's SOWs get the brand, the contract gets the deal, a churned brand goes back to onboarding.
- Ten items per deal, and the platforms its departments work in.
- The move is refused, in words, without an Account Manager, with one who left, or when a brand with the company's name exists.

**The checklist**

| Item | Closed by |
|---|---|
| Signed scope, Contacts, Assets and access, Owners assigned | The panel, from the records. Nobody ticks them |
| Commercials | A person. Refused while the contract's fee or term is not the approved one |
| Kickoff | A person. Refused while its day is still to come |
| Final review | A person, once all others are closed. It opens again when another item does |
| Goals, Timeline, Reporting cadence | A person |

- Not applicable needs a reason, for every writer. Who and when are stamped.
- The gate to active reads the records at that moment, not the stored ticks.
- When the deal becomes active, the brand does too and the checklist is frozen.

**No contract:** shown as "No contract recorded"; it stops nothing. To turn it into a gate, make `private.onboarding_needs_contract()` return true.

**`onboarding_incomplete`:** daily; more than 7 days in onboarding, or the kickoff within 2 days with items open other than the kickoff and the final
review. Owner: the Account Manager. After one more working day: the Head of Sales and the Team Lead of the department with the most SOW lines.
Cleared when the checklist is done or the deal leaves onboarding.

### Web

The Onboarding section of `/sales/[code]`: brand, Team Leads, checklist, platform access, and before onboarding "Link a brand". It is a list, not a table, so
there is no table frame to scroll at 375 px. Each form uses `Filled.tsx`. Each item has a remark badge.

## Commands and real output

```
kdb.sh up t205          -> kdb kdb-t205 ready: 87 migrations
kdb.sh all t205         -> kdb summary: files=120 tests=12708 failed_files=5
kdb.sh test (the 4 corrected files and onboarding) -> files=5 tests=354 failed_files=0
python spec/spec.py     -> no further diff
pnpm typecheck          -> no errors
pnpm lint               -> lint=0
pnpm format:check       -> format=0
pnpm test               -> Test Files 124 passed (124), Tests 1822 passed (1822)
pnpm build              -> build=0
```

The five failed files of the full run: `auth/session_check` #10 (known kdb gap), and four pinned lists that did not name the new table or triggers yet
(`imports/brand_uploads` D21, `rls/27` #2, `rls/90_perf` #21, `triggers/audit_hardening` #24). I updated those four and ran them again; they pass. **The full suite was not repeated after that.**
No migration changed after it.

New pgTAP: `triggers/onboarding.test.sql` (103) and `alerts/09_onboarding_rule.test.sql` (17). All 14 roles try to read the checklist, edit an item, add one, delete one, link a brand, and read, write, add and delete platform access.

**Two real sessions**, the first holding its transaction open for 4 seconds (manual probe, not in the suite):

| First | Second | Result |
|---|---|---|
| moves the deal to onboarding | moves the same deal | refused; 1 brand, 10 items, 2 members |
| moves a deal | moves another deal of the same company | refused: the brand exists |
| links a brand | moves the deal | the linked brand is used, none is made |
| opens an item | moves the deal to active | refused: the item is open |
| moves the deal to active | opens an item | refused: the checklist is closed |

This probe ran before three small changes (`p_seen` on `link_deal_brand`, the kickoff day and tick in one save, a panel item not opened by hand). The pgTAP tests cover those.

**Mutants**, 4 of 4 killed (control and restored: 103 of 103):

| Mutant | Tests failed |
|---|---|
| Active without the checklist | 13 |
| The gate trusts the stored ticks | 2 |
| A person ticks an item the panel checks | 1 |
| A deal is linked to a brand one does not write | 2 |

## Acceptance criteria (F5 e2e)

| Criterion | Evidence |
|---|---|
| Brand created from the deal, 10 items | pgTAP, unit tests; e2e written, **not run** |
| Not applicable needs a reason | the same |
| Platform access request status | the same |

## Decisions, for the user

1. **Must a deal have a contract before it becomes active?** Default: no.
2. **Contacts** count as complete with a day-to-day contact, someone who approves creatives and someone who receives the daily report. One person can be all three. A client without a daily report needs "not applicable" with a reason.
3. **Platforms** are chosen by department: Meta and Google Ads for performance ads, Meta for social media, Analytics and Search Console for SEO. Others are added by hand; "not needed" needs a reason.
4. **"Connected" is confirmed by a person** until the Meta and Google syncs exist (P3).
5. **A company with the name of an existing brand** stops the move until the deal is linked. The message tells a Sales executive that such a brand exists.
6. **A client who was active** and comes back from nurture straight to active needs no new checklist.

## TODO

- `TODO(user question, 2026-12-26)`: contract before active, in `private.onboarding_needs_contract()` and docs/02 F5. No new `TODO(Q-xx)`.

## Merge notes

- **Regenerate `web/src/types/database.ts`**: one table, one column, `onboarding_checklist`, `link_deal_brand`. Typecheck passes without it. No enum was added.
- **`private.sales_stage_blocker` is redefined** here from `20261225020100`, with every line kept. A later redefinition must start from this one.
- `alerts.run`, `alerts.targets_known`, the notification kinds and `private.column_guard_rules` are not redefined.
- **Counts that P2-T04 also changes:** the number of rules that run (29 to 30 here) in `alerts/01`, `alerts/07` and `alerts/qa_p1t13_probes`. After both merges, add them up. P2-T04 and P2-T09 also edit `rls/27`; P2-T09 also edits `rls/02`.
- **P2-T09** edits `sales/[code]/page.tsx` and `sales/page.test.tsx` too. Mine: one import pair, `loadOnboarding` beside the alert badges, the Onboarding section replaced by one line, two mocks.
- **P2-T04** opens deliverables when a brand becomes active or a SOW gets its brand; this task does both. The two were not tested together.
- One constraint is replaced, no data is removed: `onboarding_items` is now unique per brand, deal and item.

## Files outside the row's write paths

- `spec/spec.py` and what it generates (docs/05, docs/06, `spec/schema.*`, `schema/00`); `docs/02` F3 and F5
- `sales/_lib/stages.ts` (where a refusal links to), `sales/_lib/sales.test.ts`, `sales/page.test.tsx`
- `web/e2e/f03-sales.spec.ts`: its cleanup now removes the brand the move makes
- Other tasks' tests: `alerts/01`, `alerts/07`, `alerts/qa_p1t13_probes`, `imports/brand_uploads`, `rls/02`, `rls/03`, `rls/27`, `rls/90_perf`, `triggers/audit`, `triggers/audit_hardening`, `triggers/sales` (a deal finishes its checklist before active; one contract is on the deal's brand)

## Limits to know

- **Team Leads cannot open deals (docs/04), so they do not see the checklist on a page.** They may read it in the database. The alert reaches them in the inbox.
- **The Digital Marketing Head and the Operations Head** see a new brand only once a contract names their unit, as docs/04 says.
- With leads in several departments, the alert reaches only one of them.
- If a linked brand has another Account Manager than the deal, the brand's one runs the onboarding. The page says so.
- Invoices still need a brand, so pro forma and payment before onboarding stay in the stage note.
- A SOW line whose service has no department cannot be fixed after signing; the item needs "not applicable" or a new SOW version.
- `ad_account_disconnected` is not built: it needs the ads sync (P3).
- Deals already in onboarding get a brand and checklist from the migration when they can; the others must go back to SOW and on again.

# Round 2 (combined review: M-1 to M-3, L-1 to L-10)

On top of `1c5ba63`. Nothing is committed. The migrations are changed in place.

**This replaces in round 1:** the Team Lead now has an alert of their own, one for each Team Lead of the SOW's departments, so the limit "reaches only one of them" is gone. The message about
an existing brand now says to ask the Head of Sales to correct the name.

## Each point

| Point | What | Test |
|---|---|---|
| **M-1** | A deal that becomes active makes a churned brand active again. A deal lost before it was ever active leaves its brand churned, unless another deal of the brand is not lost. Paused, in notice and active brands keep their status | 12 in section 10 |
| M-1, history | The brand's History shows every change of status, with who (`brand_changes`, `history.ts`) | pgTAP; `brand.test.ts` |
| **M-2** | The deal's Account Manager is told to ask the Head of Sales to name one person on both. While the two differ, the alert is the Head of Sales's. A new Account Manager on the brand takes over the open items | pgTAP, `alerts/09`, unit |
| **M-3** | One assertion for each of the four rules | section 11 |
| **L-1** | From the signed SOW on, only the Business Head and the Head of Sales change `company_name` | 4 |
| L-2 | Without contract access: "The contract is not as agreed yet." | Sales Ops, Team Lead, Head of Sales |
| L-3 | The records are read unless the deal is active or in review now | 3 |
| L-4 | A changed record locks the deal's row first. SOWs already have their own lock, so they do not take this one | 1, and two sessions |
| L-5 | Both reason fields say who reads them and "Never a password". Nothing new is refused | unit |
| L-6 | Team Leads on the page: the same dates as the check | unit |
| L-7 | A new reason is stamped with who wrote it | 1 |
| L-8 | On coming back, open items whose day has passed are due in 7 days; a passed kickoff day is emptied | 2 |
| L-9 | A deal does not start on one of our own brands | 1 |
| L-10 | `handoffs.requested_by` reads "Who asked" again | `spec.py`, no diff left there |
| Team Lead's alert | On the brand, link `/brands/<id>`, raised when the Head of Sales would be told | 3 in `alerts/09` |
| Links in sentences | Always underlined. `linkscan.py` finds none of mine; the one left, `AdminHome.tsx`, is from the base and fixed on p1-foundation | unit |
| `sales_stage_blocker` | Starts from the text on p1-foundation, the same file as p2-t03. Compared: only my two places differ | compared by script |

"Not lost" includes nurture: a brand is not churned while another of its deals is put aside.

Also changed, so the merge with sales keeps its tests: the text before onboarding comes from `opportunity_stage_checks`, with the sentences p2-t03 uses.

## Commands and real output

```
kdb.sh up t205     -> kdb kdb-t205 ready: 87 migrations
kdb.sh test t205 (onboarding, sales, brands, client issues, audit, brand uploads, all of alerts/, rls/ and schema/)
                   -> kdb summary: files=73 tests=10310 failed_files=0
python spec/spec.py -> no further diff
pnpm typecheck     -> no errors
pnpm lint          -> lint=0
pnpm format:check  -> format=0
vitest, sales and brands -> Test Files 26 passed (26), Tests 334 passed (334)
```

`triggers/onboarding` has 139 tests (was 103), `alerts/09_onboarding_rule` 22 (was 17).

**Not run:** `kdb.sh all`, `pnpm build`, the whole web suite, any e2e, any page in a browser, and this branch merged with sales.

**Mutants**, 2 of 2 killed: a record does not hold the deal (L-4); a brand is churned while another deal runs (M-1). In that run one setup line of my own test failed in every round, control included; it is
corrected, and the 73 files above ran with the correction.

**Two real sessions** (the first holds its transaction for 4 seconds):

| First | Second | Result |
|---|---|---|
| withdraws a platform | moves to active | refused: "Still open: Assets and access" (L-4) |
| moves to active | withdraws a platform | deal active, no item open |
| loses one deal of a brand | loses the other | brand churned |

## The F3 e2e on the sales branch: what ticks the checklist

In `f03-sales.spec.ts`, step 12, between the move to Onboarding and the move to Active. The deal is for social media only, whose Team Lead is in the seed, so signed scope and owners assigned are
done by themselves. The same records and ticks were run in SQL as the Account Manager on kdb and ended in `active`; **the browser steps were not run.**

```ts
    // The onboarding checklist (P2-T05): the records close four items, the Account Manager ticks the other six.
    localSql(
      `insert into public.brand_contacts (brand_id, name, is_primary, is_approver, receives_daily_report)
       select brand_id, 'E2E203 Contact', true, true, true from public.opportunities where code = :'code';
       insert into public.brand_links (brand_id, kind, url)
       select brand_id, 'drive_folder', 'https://drive.example/e2e203' from public.opportunities where code = :'code';
       update public.platform_access set status = 'connected'
       where brand_id = (select brand_id from public.opportunities where code = :'code');`,
      { code },
    );
    await am.reload();
    for (const name of ["Commercials", "Goals", "Timeline", "Reporting cadence", "Kickoff", "Final review"]) {
      await am.getByRole("button", { name: `Mark as done: ${name}` }).click();
      await expect(am.getByRole("button", { name: `Mark as done: ${name}` })).toHaveCount(0);
    }
```

The cleanup in this branch's `f03-sales.spec.ts` already removes the brand, its contacts, links, people, platforms and items. Keep those lines when merging.

## Merge notes

- **`web/src/types/database.ts` does not need to be regenerated for round 2**: no column or signature changed.
- `public.brand_changes` (P2-T10) is redefined here, with one source more. A later redefinition must start from this one.
- Files new to this task in round 2: `brands/_lib/history.ts`, `brands/_lib/brand.test.ts`, `brands/_components/BrandHistory.tsx`, `docs/02` F5.
- P2-T11: if the Founder gets full rights on deals, add `founder` to `private.keep_company_name`.
- In `sales/[code]/page.tsx`, drop p2-t03's `onboardingText`: `Onboarding.tsx` says the same.

## Not done

- The review's small remark: closing a form with its own button still throws away what was typed, and there is no 5-second draft. It was not in the list for this round.

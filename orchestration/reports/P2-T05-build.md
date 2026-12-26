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

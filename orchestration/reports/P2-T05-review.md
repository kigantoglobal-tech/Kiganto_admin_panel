# P2-T05 review: security and QA (client onboarding)

Head `be14530`, `git diff 063f807...HEAD`. Independent review; nothing in the code was changed.
`mig` = `supabase/migrations/20261226120100_06_triggers_onboarding.sql`. `web` = `web/src/app/(app)/sales/[code]/_components`.

**Verdict: FAIL**, because of one Medium that leaves wrong data (M-1). No High. No way was found to read or write a brand, contract or
checklist that docs/04 forbids, apart from the two small disclosures L-1 and L-2.

## What was run

| Check | Result |
|---|---|
| `kdb.sh up` + `kdb.sh all t205r` on this head | files=120 tests=12708 failed_files=1: only `auth/session_check` #10, the known kdb gap |
| Own SQL probes, 9 scripts, rolled back | results below |
| Two real sessions, really overlapping (time stamps checked) | 5 pairs, below |
| Mutants on the private database (`triggers/onboarding`, `alerts/09`) | 4 made, **4 survived** (M-3); control and restored: 120 of 120 |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check` | clean |
| vitest, `sales` and `brands` folders only | 331 of 331 |
| `python spec/spec.py` | no diff |

My first run of the two-session pairs did not overlap: the second session waited in my own preparation step. Those results were thrown away
and the pairs repeated. My first mutant run did not apply the mutants (script error) and was repeated too.

## Findings

### M-1 (Medium, wrong data): the brand's status does not follow the deal in two ordinary flows
`mig:383`, `mig:414-417`

1. **A client who comes back stays "churned".** Deal active; brand set to churned; deal lost; deal moved from lost to active (allowed without a new
   checklist, build decision 6). Result: deal `active`, brand `churned`. Only the road through onboarding resets it.
2. **A deal lost during onboarding leaves its brand in "onboarding"** for good. Nothing changes it or says so.

docs/02 F5 (this diff) says "When the deal becomes active the brand does too". P2-T04 plans monthly deliverables for brands that are
`active` or `onboarding` (`20261226110000`, `deliverables.lines_of`, read only, not run together): flow 1 would plan nothing for a live client, flow 2
would keep planning for a lost one.
**Fix:** in `onboarding_stage`, set the brand active from `churned` too. For flow 2, decide what a brand becomes when its only deal is lost before
it was ever active (for example churned), or show it on the deal page as something to do.

### M-2 (Medium, dead end, no wrong access): a new Account Manager on the deal during onboarding
`20261226120200:29`, `web/Onboarding.tsx:294` and `:384`

Steps: deal in onboarding; the Head of Sales names another Account Manager on the deal (a normal handover).

| Person | Opens the deal | Reads the checklist | Ticks | Moves the deal |
|---|---|---|---|---|
| New one (deal) | yes | no, 0 rows | no | yes, refused by the gate |
| Old one (brand) | no | only through the API | only through the API | no |

`onboarding_incomplete` goes to the new one, who can do nothing about it. They read "People who work on the brand see its onboarding", with no next step.
The Head of Sales can solve it by naming one person on both. The page says so only to people who see the brand, so not to the new one. The same happens when a brand of another Account Manager is linked.
**Fix:** tell the deal's Account Manager the same ("Ask the Head of Sales to name one person on both"); send the alert to the Head of Sales while
the two differ, or let the brand follow the deal when the deal made that brand.
Also: after both are changed, the open items still name the old Account Manager as owner.

### M-3 (Medium, tests): four rules can be removed and every test passes
All four rules work in the code (seen in my probes, except the last, which I did not probe).

| Rule taken out | Line |
|---|---|
| A department lead who has left is not added to the brand | `mig:327` |
| A deal is not taken off a brand one does not write | `mig:650` |
| A Team Lead who has left no longer counts as an owner | `mig:148` |
| A SOW gets the deal's brand only from onboarding on | `mig:569` |

**Fix:** one assertion each in `triggers/onboarding.test.sql`.

### Low

| # | Finding | Steps and result | Fix |
|---|---|---|---|
| L-1 | **The brand name message is an oracle.** `mig:207` | A Sales executive (docs/04: no brands) with one deal whose SOW is signed changes its company name and asks `opportunity_stage_checks`. 6 of 6 seeded names answered, the internal and the paused brand included; an unknown name is "free". No limit. It needs an own signed deal, the exact name, and each try is in the audit log. An Account Manager has the same oracle already by renaming a brand. `brand_name_and_slug` closed this for people who cannot add brands | Smallest: from the signed SOW on, only the Business Head and the Head of Sales change `company_name`. A softer sentence alone does not help: blocked or free is the answer |
| L-2 | **The state of the contract's fee is told to people without contracts.** `mig:615` | Contract at another fee: Employee, Team Lead and Sales Ops, who read 0 contract rows, get "The fee on the contract is not the price approved with SOW version 1..." from `onboarding_checklist`. No amount or date. `note` on the next line is held back from them, this is not | For `commercials`, without `can_see_brand_fees`: "The contract is not as agreed yet." |
| L-3 | **The gate trusts old ticks for a client who was active before.** `mig:172` | Active, back to onboarding, all closed, nurture, contact archived and platform withdrawn, active: allowed. A deal that was never active is refused correctly | In the gate, read the records unless the deal is active or in review now |
| L-4 | **A record taken away at the same moment.** `mig:571-578` | Session 1 withdraws a platform and has not committed; session 2 moves to active: allowed. Result: deal active, item `pending` for good | Lock the deals in that loop (`for share of d`) |
| L-5 | Free text takes a login and password | `na_reason` and `not_needed_reason` accepted "login ... password ...". 8 of 14 roles read it for that brand (an Employee on the brand included), and it is kept in the audit log. The warning is on the Access field, not on the two reason fields (`web/OnboardingForms.tsx:136`, `:232`) | Put "Never a password" on both reason fields, as the brand notes have |
| L-6 | Team Leads on the page and in the check differ | A Team Lead with a last day in the future counts in the database; the page says "No Team Lead on this brand yet" (`web/Onboarding.data.ts:146`). One who starts later is listed although not counted | Use the same dates as `private.on_brand_now` |
| L-7 | A changed reason keeps the first name | The Account Manager sets "not applicable"; the Head of Sales changes the reason; the page still says "Set by" the Account Manager beside the new text (`mig`, `guard_onboarding_items`) | Stamp again when the reason changes |
| L-8 | Coming back after a long pause, open items are late at once | Due days are not renewed: probe showed due 93 days ago on re-entry (`mig:397`) | Renew the day of pending items on re-entry |
| L-9 | A client deal can get an internal brand | Through a contract that is on an internal brand (`mig:195`); `link_deal_brand` refuses it | The same check in `onboarding_brand_blocker` |
| L-10 | An unrelated text changed | `handoffs.requested_by`: "Who asked" became "Who sent it" (`spec/spec.py:697`, docs/05) | Put it back |

## Security

- **Roads to onboarding and active.** Tried: insert in onboarding, jump, direct update of the brand, a history row "active" by hand, nurture and lost,
  items without their deal, items by the wrong role, items deleted (pgTAP, 14 roles). All refused. Only L-3 and L-4 get past an item.
- **Items.** Only the Founder, the Business Head, the Head of Sales and the brand's Account Manager write them. That Account Manager can set all ten to
  "not applicable" with any reason, the final review included. This is the documented rule; it is stamped and audited.
- **The brand by hand.** The same four can set the brand to active during onboarding (`brands.status` was theirs before). The deal stays behind its gate.
- **Linking and reach.** An Account Manager cannot link a foreign brand, put it on the SOW, or take a link off; a brand that does not exist gives the same
  answer. After the Head of Sales links a deal to someone else's brand, the deal's Account Manager reads 0 rows of the brand, its contacts and its checklist.
  Moving a deal adds only the brand's Account Manager and the leads of the signed departments. An exited lead was not added.
- **After a handover** the old Account Manager keeps reading the brand through the member row the move adds (no writing, no fees) until someone ends it.
  That is F24's Handover page; seeded brands behave the same.
- **platform_access.** Read by 7 roles that see the brand, written by 4, deleted by none; stamps cannot be typed; unknown states and platforms are refused.
- **Functions.** Every new function has a fixed `search_path`; none can be run by `anon`; only `onboarding_checklist` and `link_deal_brand` are open in the
  Data API, and both check the caller.
- **Alert.** Text: deal code, dates and item names. No company, reason or amount. The Team Lead can read the alert but not open the deal: the link ends
  at "Deal not found". docs/03 names the Team Lead as recipient and docs/04 closes the deal, so this is a documented conflict for the user.
- **Audit log.** Holds the company name and the reasons; read by the Founder and the Portal Admin, as for every table.

## QA

| Point | Result |
|---|---|
| Brand made from the deal, once | Pass. Two overlapping sessions: one brand, ten items; the second is refused in words |
| Ten items | Pass |
| Not applicable needs a reason; and back | Pass, but L-7 |
| Platform request status | Pass |
| Panel items follow undone records | Pass during onboarding; L-3 and L-4 outside it |
| No lead, several departments under one lead, exited lead, line without department | Pass; each is named as missing |
| Second deal, second win after a loss | Pass once linked; own ten items. M-1 for the brand's status |
| Due days | 7 calendar days in IST, the same as the alert. docs/02 and docs/03 do not say working days. L-8 |
| Alert: raise, dedupe, escalate, clear | Pass (pgTAP, and an own raise and escalation). M-2 for who gets it |
| `sales_stage_blocker` against `20261225020100` | Compared by `diff`: two places changed, nothing lost |
| Changed pins | Intended: 29 to 30 rules, 114 to 115 tables, 342 to 345 policies, 103 to 104 audited, 100 to 101 stamped. `sales.test` is stricter: active is refused first |
| `f05-onboarding.spec.ts` | Read against pages and seed: names, labels, the missing lead of performance ads and the cleanup order fit. Not run |
| `f03-sales.spec.ts` cleanup | Right order, only its own deal |
| Pages | `requireMe()` in the loader and all five actions; refused saves keep values; versions kept with `Filled.tsx`; buttons off while saving; error, hidden and empty states differ; plain text; `ThreadBadge` on each item |

Small: closing a form with its own button throws away what was typed (`web/OnboardingForms.tsx:59`). docs/09 asks for a draft every 5 seconds on onboarding forms; there is none.

**Two sessions**

| First, not committed yet | Second | Result |
|---|---|---|
| Moves a deal | Moves another deal of that company | Refused; one brand |
| Moves a deal | Moves the same deal | Refused; one brand, ten items |
| Links a brand | Moves the deal | The linked brand is used |
| Opens an item | Moves to active | Refused |
| Withdraws a platform | Moves to active | **Allowed (L-4)** |

## Not checked

- No e2e, no browser, no 375 px measurement, no screen reader: pages by reading and unit tests only.
- `pnpm build` and the full web test suite were not run (only the sales and brands folders).
- Realtime, email and push delivery of the alert; the real Supabase stack.
- P2-T04 and P2-T09 together with this branch. The effect on deliverables in M-1 is read from P2-T04's code.
- The migration step for deals that are in onboarding already (section I) with real rows.
- The sales gate before onboarding, reviewed separately.

FAIL

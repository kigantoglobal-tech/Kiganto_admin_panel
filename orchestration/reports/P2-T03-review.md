# P2-T02 and P2-T03 review: security and QA of all of sales

Reviewed: `git diff p1-foundation...HEAD` at `726486a`, by someone who did not build it. Nothing was changed except this file.
Database results come from a private kdb container (removed). `$SQL` below is `supabase/migrations/20261225020100_06_triggers_sales.sql`; page paths are under `web/src/app/(app)/sales/`.

**Result: FAIL, for two Mediums.** No High. I found no way round the onboarding gate for the fee, the term, the SOW or the stages.

| Finding | Severity |
|---|---|
| M-1 Sales Ops can set and change a deal's price by direct write | Medium, wrong access |
| M-2 An old sales form can overwrite a newer change, and a call form can get stuck | Medium, wrong data |
| L-1 A contract's performance terms and pricing model are not part of the approval (decision needed) | Low |
| L-2 The page asks for payment details in a note that roles without prices can read | Low |
| L-3 Notifications can be repeated without limit | Low |
| L-4 Four gate rules have no test | Low |
| L-5 The F3 browser test stops at onboarding; the plan asks for "active" | Low |
| L-6 Two table frames lack `relative` (375 px) | Low |
| L-7 A new SOW version made by mistake cannot be withdrawn on the page | Low |
| L-8 A Team Lead can be named as the one who took a call, and then gets an alert they cannot act on | Low |
| L-9 A contract moved off the deal locks the Account Manager out of the SOW that names it | Low |
| L-10 SOWs without a deal share one version count across all brands | Low |
| L-11 Service line fees are not compared when the contract has its own fee | Low |
| L-12 Small texts and limits | Low |

# Security

## M-1 Sales Ops can set and change a deal's price
`$SQL:915` (`private.guard_proposals`).

The user decided that Sales Ops can add a proposal version but no price. Only the page keeps to this (`_lib/access.ts`, `actions.ts` leave the price out). The database accepts it, and G-04 says the database decides.

Steps, as the seeded Sales Ops person, on a deal with a sent proposal at 50,000 rupees a month:
```
update proposals set monthly_value = 1 where id = ...                           -> ok 1, the proposal is now "revised"
insert into proposals (opportunity_id, monthly_value, value) values (..., 123, 456) -> ok 1
```
Sales Ops cannot read the price they replace. Limits on the harm: an approval is cleared, the Business Head and the Founder are told, and a price under a signed SOW stays frozen.
Fix: in `guard_proposals`, refuse for `sales_ops` a price on insert and a change of `value` or `monthly_value` on update (42501, plain sentence). Add a test. `rls/13_sales.test.sql:181` inserts a proposal with a value as every role and expects Sales Ops to succeed, so its pin changes too.

## The gate: what I tried
All refused, unless the table says otherwise. Writes went to the tables as signed-in people.

| Route | Result |
|---|---|
| Contract with another fee, first added after signing | refused at onboarding; told |
| Contract ended or cancelled after signing | refused at onboarding |
| Contract without a length at the approval, given 1 month later | approval cleared; told |
| Two contracts at the approval, one leaves the deal | approval cleared; told |
| Contract swapped to another deal with a new fee | approval cleared; told |
| Active deal, back to SOW, new SOW version signed, contract cut to 1 month | refused; the old "active" does not count |
| Nurture or lost, then onboarding, active or review, SOW not approved | refused |
| Proposal file or services changed by Sales Ops after the approval | approval cleared |
| A line inserted already taken off | approval cleared |
| Lines or price changed after signing | refused |
| SOW version typed as 0 to stay behind the signed one | the database gives it version 2; the gate then waits for version 2 |
| Signing date typed on an approved, unsigned SOW | the gate stays shut |
| `approve_sow` with null, `{}`, JSON null, a changed price, an extra key or a missing key | stale, 6 of 6 |
| `approve_sow` by the other 12 roles, an exited Business Head, a delegate of the Business Head | refused; the values are null |
| `brand_id`, `won_at`, stage history written by hand | refused for all 14 roles |

As documented (docs/02 F5) and not counted as findings: a deal that never had a contract passes, and so does one that was active with the same SOW and whose contract was emptied since (the emptied fee is told).

**Two real sessions.** The first held its transaction open for 4 seconds; the second waited each time.

| First | Second | Result |
|---|---|---|
| Head of Sales puts a contract with another fee on the deal | AM moves to onboarding | refused |
| Head of Sales cancels the contract | AM moves to onboarding | refused |
| Team Lead takes a line off | Business Head approves the old values | stale |
| Sales Ops changes the services | AM signs | refused, not approved |
| Head of Sales changes a service line's fee | Founder approves the old values | stale |
| Business Head approves | Head of Sales changes that fee | approval cleared |
| AM takes a call | Sales executive takes the same call | the second gets nothing |
| AM moves to onboarding | Head of Sales puts the wrong contract on | both succeed; the move to active is refused |

## Who reads and writes what (14 roles, direct access)
- **Prices and the below-minimum flag:** Founder, Business Head, Head of Sales, the deal's AM and Finance. Everyone else gets null or no row. `proposals.value`, `proposals.below_billing_rule` and `contracts.monthly_fee` cannot be selected directly by anyone.
- **`sow_approval_values`, `deal_amount` notifications:** Founder and Business Head only. A delegate of the Business Head got neither an amount nor the deal code.
- **Audit log of proposals, contracts and SOWs:** Founder only. **Search** returns code, name and stage, no amount.
- **`private.deal_amounts`, `private.sow_contract_prices`:** nobody.
- **Another Account Manager:** 0 calls, 0 deals; taking a call changes 0 rows. A delegate of an AM gets nothing.
- **Delete:** refused for all 14 roles on all 10 sales tables.
- **Alerts and refusal texts:** no amount found.
- **`requireMe()`** is called in every page, `generateMetadata`, exported action and exported loader of sales (read one by one).
- **Links:** `javascript:` is refused for a SOW by the database. For growth plans, proposals and sales deeds only the form refuses it; a direct write stores it. `FileLink` then shows it as text, so nothing runs today. Adding the SOW's check to those three would close it for later pages.

## Low
**L-1 Performance terms are outside the approval. Decision needed.** `$SQL:1255-1257` and `:1311`. After the approval, the Head of Sales set `pricing_model = 'performance'` and `performance_terms = {"pct_of_spend": 40}` by direct write. The approval stayed, nobody was told, and the deal went to onboarding. docs/02 F4 lists performance as a way to price, but its rule names only fees and term, and `sow_approval_values` shows neither field. Only the Business Head and the Head of Sales can do this. The page offers the pricing model, not the terms.
Suggested: include both, like the fee.

**L-2 Payment details in the stage note.** `[code]/_components/Contracts.tsx:76` tells people to "write the pro forma and payment details in the note when you move the deal". The Sales executive and Sales Ops read those notes (probed: both read "Pro forma 2,36,000 paid") but may not see prices.
Fix: add "without amounts" and say who reads the note.

**L-3 Repeated notifications.** 30 rounds of "send for approval, take back" and 30 price changes gave the Business Head and the Founder 30 more `decision_needed` (high priority, email at once) and 30 more `deal_amount` each. The email limit per person (docs/03) softens it. `threads.notify` has a grouping argument that these two calls do not use.

# QA

## M-2 Old forms against newer changes
The rule is in AGENT_RULES ("Stale forms"). All sales forms use `_components/RecordForm.tsx`; the stage picker has its own form.

**a) Silent overwrite.** `RecordForm.tsx:84` and `:90`. The version comes from the page's props, the typed text from the form. When the page refreshes, the version becomes the new one while the typed field keeps the old text.
1. The Account Manager opens "Edit file, dates and reporting", or the deal's details, and types in one field.
2. The Head of Sales saves another value in the same field.
3. The Account Manager uses anything else on the page that saves, for example "Take this call". The page refreshes. The form shows no notice.
4. They save. It is accepted, and the other person's value is gone.

My component probe typed over "old scope" and re-rendered with version `u2` and "THEIR new scope". The save sent `{"scope":"old scope, my word"}` with version `u2`. The same happens to text left behind with "Not now". Fields nobody typed in do follow the new row, so only typed fields are lost; that is why this is not a High.
No test re-renders an open form with a newer record.

**b) A call form gets stuck.** `actions.ts:318`. If someone else changed the call, the save is refused with "Check the other values, then save again". Unlike the other forms, this path does not refresh the page, so the form keeps sending the old version: three saves sent `u1, u1, u1`. The person has to reload and loses the C1 or C2 answers they typed. The page also does not show the other person's answers to someone who can edit.

**c) A stage move has no version at all.** `actions.ts:217`, `$SQL:1433`. Someone with an old page at "Negotiation" can press "Move deal" after a colleague marked the deal as lost. It opens again at "Pro forma", its lost reason is emptied, and the page says "Deal moved." Only the stage history and the audit log show it.

Fix: keep the version from the moment the fields were filled and offer "Load the new values", as `brands/_components/Filled.tsx` does. Refresh after a refused call save. Give `move_opportunity` the stage the person saw and refuse when it differs. Test each by re-rendering the open form with a newer record.

## Acceptance
| Point | State |
|---|---|
| T02: no onboarding with an unsigned SOW | Met |
| T02: `below_billing_rule` computed, flags, blocks nothing | Met |
| T02: 7 sales rules tested, and the SOW rule | Met: each is raised, kept to one, resolved and sent to the right person. Escalation is run for 3 of the 8; for the others I read the ladder only |
| T02: stage history, lost reason | Met |
| T03: board and table, days in stage | Met. Both draw the same rows and counts. There are five views but no filter for a single stage (docs/09 says "stage filters") |
| T03: `/sales/[code]` with all sections, `#sow` | Met |
| T03: F3 browser test from lead to active, with the blocked move | Partly: it stops at onboarding (L-5), and this version has not run yet |
| T03: approval with the values that were seen | Met |
| Q-15: amounts informed, never approved | Met |

## What holds in the pages
- Money is paise in the database, rupees with Indian grouping on the page, and an empty price reads "No price yet". Times are IST; days in stage are India's calendar days.
- A refused save keeps all values and links to the section that fixes it. Two quick submits send one save.
- `SowApproval` sends exactly the object it shows, and a refresh behind the approver does not swap the values.
- Hidden, missing, empty, error and no-access states are told apart. "No such deal" and "not yours" look the same.
- Text is plain sentence case, every control I read has a label, and thread badges are on deals and SOW lines.
- **e2e spec read line by line** against pages, labels, heading levels, messages and seeds: I found nothing that should fail. One check cannot fail: `f03-sales.spec.ts:558` looks for "Signed", which is also a label that is always there. Later steps cover it.
- **Changed pins in other tasks' tests** (alerts, rls, threads, billing, P1-T05): all intended by Q-15 or new rows. Not weakened.

## Low
**L-4 Four gate rules have no test.** I changed one line at a time and ran `triggers/sales.test.sql` (144 tests). Control and restored runs passed, and so did all four mutants.

| Mutant | What it opens |
|---|---|
| `private.deal_onboarded` ignores the approval date (`$SQL:397`) | after a new SOW version, any term passes for a deal that was active once |
| `private.after_contracts` skips the deal a contract leaves (`:1251`) | the approval stays, and nobody is told |
| `approve_sow` keeps an unknown length unknown (`:1399`) | the length can be filled in later as anything |
| `private.sow_blocker` accepts a typed signing date on a SOW that is not signed | onboarding without a signature |

The code is right today: my probes confirmed the first three as working with the mutation and refused without it, and the fourth as refused without it. Add one test for each.

**L-5** `web/e2e/f03-sales.spec.ts` ends at onboarding (step 12). One more `moveTo(am, code, "Active", "active")` before step 13 would meet the plan, or change the plan if P2-T05 takes it over.

**L-6** `_components/Pipeline.tsx:96` holds screen-reader-only text (line 109), so the page scrolls sideways at 375 px (by reading and the known case in AGENT_RULES, not seen in a browser). `CallsBoard.tsx:62` follows the same pattern. Add `relative`; also check the board at `Pipeline.tsx:195`.

**L-7** `[code]/_components/Sow.tsx:410`. "New SOW version" is one click, with no question. If version 1 is signed, the deal then waits for version 2 to be approved and signed. The database lets the AM withdraw version 2 (`superseded`), which opens the gate again, but no button does it. Add "Withdraw this version" for unsigned ones.

**L-8** `_components/fields.ts:42` offers Team Leads and the Founder under "Taken by". Probed: a held call with a Team Lead and empty notes sends the alert `call_notes_missing` to the Team Lead, with a link to a deal they cannot open. The AM, who can fill in the form, is not told until the Head of Sales is. Let the rule pick the first person who can edit the deal, or leave Team Leads out of the list.

**L-9** `can_edit_sow_for` asks that the SOW's contract is on the same deal. When the Head of Sales moves that contract off, every change of the SOW by its AM touches 0 rows, also taking the contract out. The pages never set `sows.contract_id`, so only a direct write or an import leads here.

**L-10** `$SQL:77`. The first SOW of a brand without a deal got version 5, because another brand had version 4. Count per brand when there is no deal.

**L-11** With 50,000 a month on the contract, a service line of 9,00,000 a month and 7,00,000 once was saved with no message to anyone. The contract's own fee counts first, as documented. A note on the page when the lines do not add up to the fee would help.

**L-12 Small ones**
- `$SQL:500`: a rejected proposal answers "The latest proposal version is not sent to the client yet." Say that the client rejected it.
- `[code]/page.tsx:299` says "The SOW is signed, so this deal can go to onboarding" while a newer version is open or the contract differs.
- `[code]/_components/Contracts.tsx:221`: a line with only a one-time fee reads "No price yet a month · ₹70,000 once".
- `_lib/data.ts:128`: planned calls stop at 100 without saying so, oldest first, so many old unrecorded calls would hide today's.
- "Not now" on a call form still saves the draft 5 seconds later (probed: 1 draft sent).
- docs/09 §6 asks for a draft every 5 seconds for the SOW too; only call forms have it.

# Numbers
| Check | Result |
|---|---|
| Affected pgTAP files (sales, billing, P1-T05 probes, all of alerts, rls, schema and imports, threads/01) on a fresh kdb | files=68, tests=9,692, failed_files=0 |
| Mutants | 4, all survived (L-4); control and restored 144 of 144 |
| Web tests: sales, `src/lib`, notifications | 680 passed |
| `tsc --noEmit`; eslint on sales and the F3 spec | exit 0 each |
| My web probes (files outside the worktree) | 9 run |

# Not checked
- The browser: no e2e run, no page opened, nothing measured at 375 px, no screen reader. The F3 spec at this commit has not run in CI as far as I know.
- `kdb.sh all`, Deno and import function tests, `pnpm build`, the full web suite.
- The real Supabase stack: auth, Realtime, email and push delivery.
- Loading a sales sheet myself; the two import test files passed and I read the templates.
- The deadlock the builder describes for two people changing two versions of one SOW.

FAIL

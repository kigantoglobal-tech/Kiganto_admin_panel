# P3-T08 security review, round 1: Studio

Reviewed: `git diff p1-foundation...HEAD` at f16061a (merged tree). 146e1b9 came in during the review and changes only `web/src/types/database.ts`; I read that diff. All database results are from a private kdb, not the real stack.

Verdict: **FAIL**, 2 High. Reading is sound: no role reads an item, review, handoff or alert outside its brands by itself. The problems are in what a permitted writer can do to an item after someone has checked or approved it.

"Studio employee" below is a fictional employee who is a member of brand b1. "DB" is `supabase/migrations/20261225180000_29_studio.sql`.

## High

### H-1. An employee can put the client's approval on work the client never saw
`DB:79` (`guard_studio_items`) does not protect `id`. Reviews point to items by `record_id` with no foreign key. By direct table access an employee changes the id of an approved item, then files a new item with the old id. The new item carries the Account Manager's approval; the old one shows no reviews.

```
[92 moves id] done 1
[92 files new item on the old id] done 1
Fictional shoot stage=brief review=approved by account_manager: b1 client words
moved item reviews: 0
```

The same move wipes a "changes requested" and restarts the rounds (KPI STU-04).

**Fix:** refuse any change of `id` on update, and set `new.id := gen_random_uuid()` for signed-in inserts, as `tasks` does (`20261223170000_06_triggers_work.sql:270`).

### H-2. The files can be swapped after the Team Lead's check, the client's approval and the handover
`DB:164-183` only asks that `asset_url` is not empty. Any employee on the brand can replace it afterwards, and `handover_ok` stays true. This needs no direct access: the page shows the files form on a delivered item (`web/src/app/(app)/studio/[id]/page.tsx:319`) and still says "The Team Lead checked that the files are named, organised and shared" (`:315`).

```
[TL ok] done 1
[emp swaps file after check] done 1
https://evil.example/B ok=true delivered
[handoff after swap by emp] done 1
[emp swaps after handoff] done 1
```

At client review, after the Account Manager recorded "approved", the employee also swapped the link and delivered.

**Fix:** in the guard, an employee does not change `asset_url` once the item is at client review or delivered (reopen it through Changes). When a lead changes it on a delivered item, clear `handover_ok`, unless a handoff carries the item, in which case refuse. Hide the form to match.

## Medium

### M-1. An item is delivered with no internal review, by its own owner
`DB:62-68` and `DB:150-161` check the order of stages, not the decision. All of these passed:
- the owner moves edit, internal review, delivered with 0 reviews;
- the owner moves internal review to client review with no review;
- after "changes requested", the owner goes back to internal review and delivers with no new review;
- a Team Lead who owns the item delivers it and ticks `handover_ok` in the same write;
- a Team Lead who owns the item is refused a review, sets another owner, approves, and takes the item back.

This is not the disclosed limit, which is about the client's approval only.

**Fix:** leaving internal review for client review or delivered needs the latest internal review since the item last entered that stage to be an approval. The owner does not tick `handover_ok` on their own item. For the owner swap, refuse a reviewer who owned the item in this round, or refuse owner changes at internal review. If the lead of a one-person team must be able to deliver alone, that is a decision for the user, and the page should then say "No internal review".

### M-2. Moving an item to another brand takes its reviews along and breaks its handoff
`brand_id` is not in the guarded columns (`DB:106-116`). An employee on two brands moved a b1 item to b3; a person on b3 only then read the b1 client's answer (0 rows before, 1 after). An item on a filed handoff can be moved too, so the "same brand" rule at `DB:281` no longer holds (item b2, handoff b1). Direct access only; the mover already reads both brands.

**Fix:** freeze `brand_id` after insert. An item filed on the wrong brand is cancelled and filed again.

### M-3. Two sessions at once leave contradictory records
`DB:221` and `DB:281` read the item without a lock.
- Delivery and the client's "changes requested" at the same moment: both succeed; the item is delivered and the refusal has no effect.
- Reopening and a handoff at the same moment: both succeed; the handoff carries an item that is at Changes and unchecked.

Two reviews at once (rounds 1 and 2) and two stage moves at once (the second is refused) are correct.

**Fix:** lock the item row before checking the stage. The Account Manager has no update right on it, so this needs a small security definer helper that locks and returns the stage, called after `can_review`.

## Low

- **L-1.** An employee can deliver with any past date by direct access (`delivered_on = '2020-01-01'` passed, `DB:168-173`). It hides lateness and distorts STU-03. Fix: for employees the day is always today.
- **L-2.** An Account Manager who is only a member of the brand can record the client's answer (`DB:222` checks the role, not `brands.account_manager_id`). Fix, or confirm it is wanted for cover: use `manages_brand`.
- **L-3.** The page labels a review "Client answer" from the reviewer's **current** role (`_lib/data.ts:177`), so a change of role relabels history. An approval from before a reopen still counts as the client's approval (`[id]/page.tsx:137`). Fix: store the kind of review on the row (spec first), and count only the current round.
- **L-4.** `reviews.score` accepts 999 by direct access; the form allows 1 to 5. Fix: a check constraint.

## Checked and sound

- **14 roles, direct access.** Items: the read, insert, update and delete matrix in `rls/17_studio` passes unchanged. Reviews: on a b1 item at internal review only the Business Head and Team Lead succeeded; at client review only the Account Manager. Categories: all 14 read, only the Studio Team Lead writes. Deletes refused.
- **Left the brand:** no write, no read, no reviews. The item's owner still reads the item (existing rule R1). An exited person reads nothing. Studio tables have no archive column; cancelled items follow the same policies.
- **Reviewer:** a forged `reviewer_id`, `created_by` or `decided_at` is refused or overwritten. Recorded reviews cannot be edited or retargeted. `updated_by_name` cannot be forged.
- **Handoffs:** linking an unseen item, another brand's item or an id that does not exist gives the same 42501 message, so nothing can be probed. A reader without the item sees "Linked, but its brand is not shared with you", with no title.
- **Links:** http, `javascript:`, `data:`, protocol-relative, user names, backslash-`@`, spaces and line breaks are refused by the database. The page checks again before rendering and uses `noopener noreferrer`. The column is a plain link: the panel never signs or fetches it, so a storage address opens nothing the reader could not already open.
- **Security definer:** `studio_review_moves` and `rule_studio_item_late` have a fixed search path and are not callable by users.
- **Alerts:** no item title in the text. For items on b1 and b5, the 17 people tried read the alert exactly when they read the item. **Audit log:** of the 14 roles only the Founder reads Studio, review and handoff entries. **Errors:** fixed messages only.
- **Pins:** the 16 `rls` files only gain entries: 3 new guard triggers in `02` and `27`, and `studio_categories=all` in `30` to `43`. None was weakened. The merge moved the rule count to 17 in the three alert files and kept both new rules.

## The builder's two limits

1. **Studio employees write only on assigned brands:** not a security problem; it is the narrower choice. The reverse is worth knowing: any employee or Team Lead on the brand, from any department, edits its Studio items (a Social Media Team Lead ticked `handover_ok`). That is the existing policy and docs/04, not new here.
2. **Client approval not required before delivery:** not a security problem while the page says it is not recorded. H-1, H-2 and L-3 are what make that statement unreliable.

## Runs

Fresh `kdb.sh up` (75 migrations), then `all` once on the merged tree:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
kdb summary: files=110 tests=11729 failed_files=1
```

The one failure is #10, the known gap of the stand-in database.

Mutants, 4 of 4 caught by `triggers/studio_items`: recorded review editable; Team Lead answers for the client; handoff without the lead's check; handoff on another brand.

Container removed. No fixes, no commits, nothing remote.

## Not checked

- The e2e spec was not run, and I did not run the web gates (typecheck, lint, test, build).
- The real stack: PostgREST, real sign-in, `auth/session_check` #10.
- Pages were read in code, not opened in a browser.
- Remarks on an item after a brand or id change, and Studio rows through the import function.
- Alert delivery by email or push.

FAIL

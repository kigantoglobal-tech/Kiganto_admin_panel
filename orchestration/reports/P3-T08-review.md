# P3-T08 combined review: Studio (first QA review, security re-check of round 2)

Reviewed: `git diff p1-foundation...HEAD` at 2a4f402. That commit (types, a footnote number) arrived during the review; I read it, and it changes no migration and no page. Database results are from a private kdb, not the real stack. Nothing was fixed or committed.

Verdict: **PASS**. No High, no Medium. All 9 findings of round 1 are closed. 11 Low (4 security, 7 QA).

"DB" is `supabase/migrations/20261225180000_29_studio.sql`. 91 is a fictional Studio Team Lead, 92 their employee, 09 another Team Lead on the brand, 08 the brand's Account Manager.

# Security

## The 9 findings

| # | Result | Evidence |
|---|---|---|
| H-1 | Closed | Employee and lead: `42501 the id of an item does not change`. An insert with a chosen id, and an upsert on an approved item's id, both get a new id; the approved item and its review are untouched. A review of an id that does not exist is refused. |
| H-2 | Closed | Employee refused at client review and delivered, also together with a stage move. At internal review a swap clears the approval. A lead's swap clears both approvals and the check. Refused for everyone while a handoff carries the item. |
| M-1 | Closed, as decided | All five old routes refused, plus: owner swapped with the stage in one write, item cancelled and re-opened under another owner, item given away and taken back. See S-1 for what the rule does not cover. |
| M-2 | Closed | Brand frozen on the item. On its handoff the brand, from-department and item are frozen for the Team Lead, Business Head, Operations Head and Digital Marketing Head. An item cannot be attached to a handoff later. |
| M-3 | Closed | 12 races with two real sessions, below. |
| L-1 | Closed | An employee's delivery is dated today whatever is sent, and they cannot change the day later. |
| L-2 | Closed | Refused: an Account Manager who is only a member, one of another brand, covers for remarks only, expired or future covers, a cover of the cover. |
| L-3 | Closed | A forged `kind` is ignored. Kind and record type of a recorded review cannot be edited. Re-opening clears the client's approval. |
| L-4 | Closed | Scores 0, 6, -1 refused by the constraint. |

## New attacks, all refused or harmless

- **14 roles plus 91 and 92, 9 direct writes each** (forged approval columns, forced delivery, files, title, reviews at three stages, deletes). Only 02, 09 and 91 recorded an internal review, only 02 and 08 a client's answer, only the two leads changed files. No delete passed.
- **Two sessions** (the second starts 2 s later and waits for the first):

| First, then second | Second session | End state |
|---|---|---|
| deliver, client refuses | refused | delivered, 0 reviews |
| client refuses, deliver | refused | changes |
| re-open, hand over | refused | changes, 0 handoffs |
| hand over, lead swaps files | refused | old files, 1 handoff |
| lead swaps files, hand over | refused | unchecked, 0 handoffs |
| lead approves, employee swaps files | wrote | approval cleared |
| employee swaps files, lead approves | wrote | **new files approved (S-3)** |
| item given to 09, 09 approves | refused | not approved |
| 09 approves, item given to 09 and delivered | refused | internal review |
| approve, reject | wrote | changes, rounds 1 and 2 |
| reject, approve | refused | changes |
| two handovers | wrote | 2 handoffs (Q-4) |

- **What the two functions reveal.** For the 6 roles that do not read Studio, a Digital Marketing Head and a Team Lead who do not read the brand, `studio_item_reviewers` gives nothing and `can_record_client_answer` gives false. A hidden item and an id that does not exist answer the same. Readers get ids and names only, which the people directory already shows. Neither function is open to `anon`; the lock helper returns nothing to a non-reader.

## Low

**S-1. The person who put the files in can approve them** (DB:172). `worker_ids` records owners, not who set `asset_url`. Two routes through the page:
1. 91 is not the owner, replaces the files at internal review, then approves them.
2. 91 files an item for themselves with the files, gives it to 92 before production, moves it, approves, delivers, ticks the check and hands it over alone.

This meets the decision as worded ("someone other than its owner"), so it is not a defect against it, but the page and messages say "someone who did not work on the item". Fix: add whoever changes `asset_url` to `worker_ids` (not on the Business Head's or Founder's own approval), or have the user confirm that owner is enough.

**S-2. An old handoff silently carries changed files** (`web/src/app/(app)/handoffs/[id]/page.tsx:119`). Hand over, receiver accepts, 91 re-opens, 92 changes the files, 91 approves, 92 delivers. The accepted handoff now points at files nobody checked (`handover_ok` empty). The note "opened again" shows only while the item is not delivered, so it is gone. A receiver can also accept while the item is re-opened. Fix: on the handoff page, also say so when the item is delivered but `handover_ok` is not true.

**S-3. The out-of-date page check** (`studio/actions.ts:177-188`). The known limit is real: a swap that commits between the read and the insert is approved unseen. The window is milliseconds and needs an exact moment, and a reviewer who skips it by direct access only fools themselves, so Low. Two gaps beside it: if that read fails, the check is skipped (`if (now && ...)`); and "Files are named, organised and shared" has no such check (`actions.ts:138`). Fix: refuse when the read fails; send the seen link with the review and compare it in `guard_studio_reviews` under the lock, which also records what was approved; do the same for the handover check.

**S-4. A later owner change erases a true approval** (DB:181). 09 approves, the item is delivered, 91 makes 09 the owner: `approved_by_id` is emptied, and the page says "Internal approval of these files is not recorded" under a list that shows it. Fix: clear it only while the item is at internal or client review.

# QA

## Acceptance

| Point | Result |
|---|---|
| Board by stage, filters in the URL | Met. Bad values are ignored; the choice stays in the form; late, stage and 30-day rules read correctly. |
| 28 categories, draft | Met: 28 seeded, `TODO(Q-17)`, note shown only to the person who edits. |
| Brief readiness | Met: same list in the database and on the page; production refused without it. |
| Handover | Met: delivered, checked, own brand, from Studio only. |
| `studio_item_late` | Met, below. |
| Menu link for the Account Manager and Digital Marketing Head | Met. Page remarks stay hidden for them, as the database says. |
| Missing client approval is stated | Met at client review and delivered. |
| F13 Studio e2e | Written, not run here. |

**Late rule, own probes.** Nothing at 08:59:59 IST, raised at 09:00 the day after. No second alert on later runs. A new owner is told and takes it over. After 1 day the Studio Team Lead, also when the owner is from Social media; the Business Head when that lead owns it. After 3 days the Operations Head. The owner cannot close it by hand. Cancelling clears it; re-opening after the due date raises a new one. Owner gone and no Studio lead: the owner's manager gets it. For 15 people, whoever reads the item reads the alert, and nobody else.

**Pages, by reading and own web probes.** A refused new item keeps all 8 values and ties the message to the field. Double clicks on stage, review, new item and files send once. Empty, error and no-access states exist on all four pages. Dates go through the IST helpers. Controls have accessible names. ThreadBadge is on every card and on the item. Every loader, page and action calls `requireMe()`. The board scrolls inside itself, so it should fit 375 px (not seen in a browser).

**e2e spec, line by line** against pages, labels, seeds and foreign key names: I found nothing that would fail in CI. Fixture people have no manager, so the Business Head is not named, and the pattern used allows that. The third and fourth review counts match. Cleanup touches only `e2e58` rows.

**Changed existing tests** only gain entries (3 guard triggers, `studio_categories=all`, rule counts 20 to 21, 8 generated column tests). The one removed line, "Digital Marketing Head has no Studio link", follows the user's decision. None is weakened.

## Low

**Q-1. The handover tick stays on after new files** (`studio/[id]/page.tsx:381`, `ItemForms.tsx:475`). On a delivered item tick the check and save, then save a new files link. The database clears the check and the page says "The Team Lead has not checked the files yet", but the box is still ticked, and the next "Save checks", even for a date, sends `handover_ok=on`. Reproduced with the real component. Low because the tick is visible and the lead presses Save. Fix: put `item.asset_url` in the form's `key`.

**Q-2. The Plan form can undo another lead's change** (`ItemForms.tsx:266`). A select does not follow a refresh: after the owner changed from A to B elsewhere, the form still shows A, and saving a due date sends A back. Reproduced. Fix: a `key` from the saved plan values, or send only what changed.

**Q-3. An owner who cannot work on the item** (`studio/new/page.tsx:39`). The list offers every delivery person. An owner not on the brand reads the item but gets no buttons and no reason (`done 0` on update). Fix: say in the form or on the item that the owner must be on the brand.

**Q-4. The same item can be handed over twice** (`studio/[id]/page.tsx:421`). The form stays after a handover; two open handoffs to the same team are accepted. Fix: hide it, or say "already handed over", while one is open.

**Q-5. A cover who is not on the brand cannot record the client's answer** (DB:334). Another Account Manager covering approvals does not read the item, so nothing opens for them. No read right was widened, which is right, but docs/04 note 8(b) promises it without that condition. Fix: add "if they read the brand", or decide otherwise.

**Q-6. A failed rights check looks like read-only** (`_lib/data.ts:155`). If the call fails, all forms vanish with no message. Fix: show the error state.

**Q-7. The board limit cuts open work first** (`_lib/data.ts`, `loadBoard`). It takes the first 300 by due date, so older delivered items push out later open ones. The page does say it is cut. Fix: load delivered items separately.

# Runs

Fresh `kdb.sh up`, 80 migrations. `triggers/studio_items`, `triggers/handoffs_blockers_decisions`, `triggers/qa_p1t14_probes`, `triggers/qa_p1t16_r2_probes`, `triggers/work_tasks`, `threads/01_shape`, and all of `rls/`, `schema/`, `alerts/`:

```
kdb summary: files=68 tests=9697 failed_files=0
```

An earlier try of two files ran before the database was ready and is not counted.

Mutants, 4 of 4 caught by `triggers/studio_items` (126 tests, all pass before and after): a worker ticks the handover check; an approver who becomes owner keeps the approval; a cover who worked on the item answers for the client; a handoff with an item changes brand.

Web: affected tests `9 files, 160 passed`, and 5 own probes. After 2a4f402: `tsc` exit 0, Studio and menu tests `5 files, 91 passed`. ESLint on the changed files and Prettier on `src` and `e2e`: clean. `spec.py` again: no diff.

Container removed. Only this file was written.

# Not checked

- Full pgTAP suite, `pnpm build`, all web tests, and the e2e spec: left to CI. I have not seen a CI result for this head.
- The real stack: PostgREST, real sign-in.
- Pages in a browser, 375 px and contrast included.
- Studio rows through the import function.
- Alert delivery by email or push.

PASS

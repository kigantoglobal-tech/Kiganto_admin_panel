# P3-T08 build report: Studio

Branch `p3-t08`, from p1-foundation 5a2251e. Not committed. The e2e spec is written, typechecked and linted, **not run**.

## What was built

- `/studio`: the board by stage. Filters (brand, category, type, owner, stage, late only) live in the URL. Default view: open work, and items delivered in the last 30 days.
- `/studio/new`, `/studio/[id]`: facts, what the brief still needs, the stage moves allowed now, files, the Team Lead's checks, reviews, handover, plan.
- `/studio/categories`: 28 draft categories (`TODO(Q-17)`). Everyone reads; the Studio Team Lead renames, adds and switches off. Only that person sees the "draft list" note.
- `/handoffs/[id]` shows the Studio item a handoff carries.
- Forms keep the chosen select and checkbox values after a save or a refusal (`ActionForm.tsx`).

## Database

Migrations `20261225180000_29_studio.sql` and `20261225181000_09_alert_rules_studio.sql`. No policy was changed.

- New columns (spec first): `studio_categories.active`, `handoffs.studio_item_id`. `shot_list_url` and `asset_url` take https links only, with no user name or password in them.
- `guard_studio_items`: starts at Brief; production needs a complete, confirmed brief; stages move only along docs/02 F13; delivery needs the files link and is dated today (IST) or earlier; employees do not change the lead's columns; `brief_ready_at` and `updated_by_name` are the database's.
- `guard_studio_reviews`: the Account Manager records the client's answer at client review; other reviewers decide at internal review. Anything but approved moves the item to Changes. Recorded reviews are not edited.
- `guard_handoff_studio_item`: from Studio, same brand, delivered and checked; frozen once filed.
- `alerts.rule_studio_item_late`: daily from 09:00 IST on the day after the due date; escalates to the Team Lead after 1 day and the Operations Head after 3. `alerts.run`, `alerts.targets` and `alerts.targets_known` are not touched.

## Gates (pasted output)

Database, fresh `kdb.sh up` (73 migrations), then `all`:

```
kdb summary: files=108 tests=11641 failed_files=17
```

The 17: `auth/session_check` #10 (known gap of the stand-in database), and 16 files that pin lists this task extends (`rls/02`, `rls/27`, `rls/30` to `rls/43`, one test each). I updated those pins and ran the 16 again. `all` was not repeated after that; the migrations did not change in between.

```
kdb summary: files=16 tests=4604 failed_files=0
```

New: `triggers/studio_items` 68 tests, `alerts/09_studio_rule` 18 tests (raise, dedupe, resolve, escalate), both pass.

Web, one after the other: typecheck, lint, format:check, test, build all exit 0.

```
 Test Files  95 passed (95)
      Tests  1399 passed (1399)
```

`python spec/spec.py`: no diff on a second run.

Mutants, 4 of 4 caught: React's form reset let through; production offered before the brief (web); the brief gate off (database); the late rule one day early.

## Shared files touched

- `spec/spec.py` and what it generates (docs/05, docs/06, `spec/schema.*`, `supabase/seed/reference.sql`, `schema/00_spec_columns`).
- Pinned tests: `alerts/01`, `alerts/07`, `alerts/qa_p1t13_probes` (15 rules to 16); `rls/02`, `rls/27` (3 new guard triggers); `rls/30` to `rls/43` (`studio_categories` is now a seeded reference table). Sibling branches that add rules or guards change the same lines.
- Web: `handoffs/[id]/page.tsx`, `tasks/_components/HandoffData.ts`, `tasks/_shared/alert-badges.ts`, `components/threads/model.ts` (Go to opens the item).

**Types must be regenerated** (two new columns). The code compiles before that through casts marked in comments.

## Limits found (policies not widened)

1. A Studio **employee** can add or change items only on brands they are assigned to; being in Studio is not enough (`can_edit_brand_work`).
2. A Studio **Team Lead** can hand over only on brands they can see as a member. Otherwise the page says to ask the Account Manager.
3. The Account Manager and the DMH have no Studio link in the menu (docs/09, pinned in `nav.test`). They open items by link, so the Account Manager needs one to record a client answer.
4. P2-T11 (Business Head and Founder write): `guard_studio_items` treats every writer except an employee as a lead, so it needs no change. The web list `filesStudioItems` (`studio/_lib/model.ts`) needs both roles added. `guard_studio_reviews` lets only the Account Manager answer for the client; decide there if the Business Head may too.

## Decisions needed

1. Q-17: the real 28 categories.
2. Must client approval be recorded before an item is delivered? Built: no; the page says "Client approval is not recorded".
3. Should Studio employees work on every brand's Studio items? Built: no, see limit 1.
4. Should the Account Manager get a Studio link in the menu?

---

# Round 2 (2026-12-26): the security review

From head dee597e. The interrupted attempt (`wip/p3-t08`) was read hunk by hunk; its sound parts were reused and tested here, and the gaps marked "new" below were added. Both changes are in `20261225180000_29_studio.sql`, which is still unmerged; `20261225181000` did not need a change. Not committed. The e2e spec is updated, typechecked and linted, **not run**.

## Each finding

| # | Closed by |
|---|---|
| H-1 | `guard_studio_items` refuses a change of `id`, and gives every signed-in insert a new id. |
| H-2 | An employee does not change `asset_url` from client review on. New files void both approvals and the handover check. Nobody changes them while a handoff that was not declined carries the item. The form is hidden to match. New: an approval sent from a page that shows older files is refused (`actions.ts`; see Limits). |
| M-1 | Client review and delivery need `approved_by_id`: an internal approval of the files as they are now, by someone who has not owned the item since production started (`worker_ids`). Going back, or new files, clears it. The same people do not tick the handover check. The Business Head and the Founder are exempt. The page names who can approve (`studio_item_reviewers`). |
| M-2 | `brand_id` does not change. New: a handoff that carries an item keeps its brand and its from-department (the Business Head and the Operations Head could change them). |
| M-3 | `private.lock_studio_item` locks the row before a review or a handoff reads the stage. |
| L-1 | An employee's delivery is always dated today. |
| L-2 | `can_record_client_answer`: the brand's Account Manager, whoever covers their approvals (F17), the Business Head, the Founder; always inside `can_review`. New: a cover who worked on the item does not. |
| L-3 | `reviews.kind` (internal or client) is stored by the database, and `client_approved_at` counts only the current files. New: on any other record's review, `kind` stays internal whatever is sent. |
| L-4 | Check constraint: `reviews.score` is 1 to 5. |

Also: Studio is in the menu for the Account Manager and the Digital Marketing Head. "New item" shows for the Business Head and the Founder when `can_edit_brand_work` says yes (today it says no, so nothing changes until P2-T11). docs/02 F13, docs/04 note 6 and docs/09 updated.

## Two real sessions (M-3)

B starts 1.5 s after A and waits for A's commit.

```
deliver first, then the client answer
  A: wrote
  B (3.4s): ERROR:  reviews: the client's answer is recorded while the item is at client review
  end: delivered files=https://drive.example/a ok=- reviews=0 handoffs=0
client answer first, then deliver
  A: wrote
  B (3.5s): ERROR:  studio_items: this is not the next stage (docs/02 F13)
  end: changes files=https://drive.example/a ok=- reviews=1 handoffs=0
re-open first, then hand over
  A: wrote
  B (3.5s): ERROR:  handoffs: hand over a studio item once it is delivered and its files are checked
  end: changes files=https://drive.example/a ok=- reviews=0 handoffs=0
hand over first, then swap the files
  A: wrote
  B (3.5s): ERROR:  studio_items: these files are handed over; open the item again before changing them
  end: delivered files=https://drive.example/a ok=true reviews=0 handoffs=1
```

(The "current transaction is aborted" lines after each error are left out.) With the lock taken out (mutant 1), races 1, 3 and 4 both write:

```
deliver first, then the client answer
  end: delivered files=https://drive.example/a ok=- reviews=1 handoffs=0
re-open first, then hand over
  end: changes files=https://drive.example/a ok=- reviews=0 handoffs=1
hand over first, then swap the files
  end: delivered files=https://drive.example/swapped ok=- reviews=0 handoffs=1
```

pgTAP has one session, so there it only pins that the lock is taken.

## Mutants, 4 of 4 caught

1. No row lock: the races above.
2. New files keep the approval: `ok=117 not_ok=9` in `triggers/studio_items`.
3. A former owner may review: `ok=125 not_ok=1`.
4. The id may change: `ok=122 not_ok=4`.

M-2, L-1, L-2, L-3 and L-4 each have a test on the refused write or the stored value; no mutant was run for them (limit of 4).

## Gates

`triggers/studio_items` grew from 68 to 126 tests. One of them tries an approval as every person with a login and compares the result with the names the page shows. Private database, `rls/`, `alerts/`, `schema/`:

```
kdb summary: files=60 tests=9169 failed_files=0
```

Fresh `kdb.sh up` (75 migrations) of the final tree, then `all`:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=110 tests=11792 failed_files=1
```

That one is the known gap of the stand-in database. A first `all` also failed `threads/01_shape` #24: my own lookup of who can approve called `threads.person_sees` directly, and only four functions may switch to another person's login. I did not widen that list; the lookup uses `threads.record_readers` again (read once: 115 ms for 14 people, 301 ms before that). The numbers above are from the run after that fix. The `rls/`, `alerts/`, `schema/` run, the mutants and the two-session runs are from before it; the fix touches only `studio_item_reviewers`.

Web: typecheck, lint and format:check exit 0; all tests, then the build:

```
 Test Files  102 passed (102)
      Tests  1502 passed (1502)
✓ Compiled successfully in 11.8s
build exit 0
```

`python spec/spec.py` again: no further diff.

## Shared files touched

- `spec/spec.py` and what it generates (docs/05, docs/06, `spec/schema.*`, `schema/00_spec_columns`, now 2516 tests): `studio_items.worker_ids`, `approved_by_id`, `client_approved_at`, `reviews.kind`.
- `reviews` gets a column and two check constraints. A review with a score outside 1 to 5 would stop the migration.
- `web/src/lib/nav.ts` and its test, `handoffs/[id]/page.tsx`, `tasks/_components/HandoffData.ts`, docs/02, docs/04, docs/09.

**Types must be regenerated**: four new columns and two new functions (`can_record_client_answer`, `studio_item_reviewers`). The code compiles before that through marked casts.

## Limits

1. The Business Head and the Founder exception is in the guards, but `can_review` still refuses an owner and always refuses the Founder, and neither can own an item. P2-T11 has to open those; I widened nothing. Until then the Business Head answers for the client only on items whose owner is in their line, and the Founder not at all.
2. The Team Lead can still open a delivered item again after it was handed over. The handoff page then says "opened again, so its files may change".
3. A lead's new files on a delivered item need the handover check again, not a new internal approval. The page says the approval is not recorded.
4. The check for an out-of-date page runs in the server action just before the approval is written. Files swapped in the milliseconds between are not caught, and direct table access skips it.
5. An item already delivered or at client review when this migration runs shows its approvals as not recorded.

6. The names of who can approve cost about 8 ms per person with a login (busy PC), on the page of an item at internal review without an approval. A set form for Studio in `private.readers_of` would remove that; it is shared code, so I left it.

## Git status

```
 M docs/02-system-design-flows.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/09-ui-ux-spec.md
 M orchestration/reports/P3-T08-build.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/migrations/20261225180000_29_studio.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/triggers/studio_items.test.sql
 M web/e2e/f13-studio.spec.ts
 M web/src/app/(app)/handoffs/[id]/page.tsx
 M web/src/app/(app)/studio/[id]/page.tsx
 M web/src/app/(app)/studio/_components/ItemForms.test.tsx
 M web/src/app/(app)/studio/_components/ItemForms.tsx
 M web/src/app/(app)/studio/_lib/data.ts
 M web/src/app/(app)/studio/_lib/errors.ts
 M web/src/app/(app)/studio/_lib/model.ts
 M web/src/app/(app)/studio/_lib/schema.ts
 M web/src/app/(app)/studio/_lib/studio-lib.test.ts
 M web/src/app/(app)/studio/actions.ts
 M web/src/app/(app)/studio/new/page.tsx
 M web/src/app/(app)/studio/page.test.tsx
 M web/src/app/(app)/studio/page.tsx
 M web/src/app/(app)/tasks/_components/HandoffData.ts
 M web/src/lib/nav.test.ts
 M web/src/lib/nav.ts
?? web/src/app/(app)/studio/actions.test.ts
```

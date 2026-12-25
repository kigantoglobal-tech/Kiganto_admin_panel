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

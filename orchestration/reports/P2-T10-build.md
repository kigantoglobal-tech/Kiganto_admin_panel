# P2-T10 build report, round 1 (create and edit a brand, archive, fuller History)

## What was done
- **Add a brand** (on `/brands`): name, Account Manager, kind, client since, notes. Offered to the Founder, the Business Head and the Head of Sales; `brands_insert` decides, unchanged.
- **Edit a brand** (Overview, "About the brand"): name, notes, client since, and for those three roles the Account Manager. A save applies only if nobody changed the brand while the form was open.
- **Archive, never delete**, for contacts and links. Archived ones leave the lists, show in History, and are brought back from their line there.
- **History** now also has health changes (with the reason), changes of Account Manager, and contacts and links archived or brought back.
- **N-1, N-2, N-3** of the P2-T01 re-check (below).

### Database (`20261225100000_06b_brand_edit.sql`)
No policy was added, changed or dropped. `audit.excluded_tables`, `private.column_guard_rules` and the alert functions are not redefined.

| Part | Rule |
|---|---|
| Columns | `archived_at`, `archived_by` on `brand_contacts` and `brand_links`; both added to `brand_contacts_public` |
| New brand, every writer | A visible name of at most 200 characters. A blank slug is made from the name, numbered when taken. When the slug is made here, a second brand with the same name is refused |
| Account Manager, every writer | Must still work here (`auth_hooks.person_has_access`), on top of the existing role check |
| Slug | A signed-in person never changes it |
| Archive | Only through `set_brand_contact_archived` and `set_brand_link_archived` (`can_edit_brand`). An archived row is not edited |
| Day-to-day contact, every writer | A brand with contacts never loses its last one. The only day-to-day contact is archived with a successor; the last contact only when confirmed |
| `brand_changes(brand, limit)` | For whoever can open the brand (`can_see_brand`), otherwise 42501. Reads `audit_log` and returns only the events above |
| N-1 | A last day that has passed moves only to today or earlier, for signed-in people |
| N-2 | Joiners, soft hyphen, fillers, blank braille and similar are not a reason |

N-3: docs/11, step 9, has one read-only query with all four checks. It was run here once and gives 0, 0, 0, 0.

**For P2-T05:** insert into `brands` with `slug = ''` and `health = null`; the rules above run by themselves. `health = null` matters: the column's default is green.

## Decisions
1. **The slug never changes.** After a rename, old links, remarks, alerts and imports keep working, and the address shows the old name. The other way, a table of old slugs, would touch every place that reads a slug.
2. **The brand's own Account Manager can edit name, notes and client since**, without the Account Manager field. docs/04 §3 gives them "S W" and the database already allowed it; the task row names only the three roles. To take it away, show the form only when `setsAccountManager(role)`.
3. **"Next account review" cannot be edited.** The spec says the system computes it, and KPI AM-08 is counted from it. The only date in the forms is "client since".
4. **History shows the reason given with a health change**, to everyone who can open the brand. They could already read it while it was current; the form now says it stays in History.
5. A brand added in the panel has no colour until its first review. It would otherwise show green, reviewed today.
6. Changing the Account Manager does not touch `brand_members`. Someone who is also listed there keeps access; the form says so.
7. Several day-to-day contacts are still allowed. A brand with contacts but no day-to-day contact says so on the page.
8. Archiving takes the day-to-day mark away, except from the last contact, so that bringing it back restores it.

## Commands and real output
```
kdb.sh up t10      -> kdb kdb-t10 ready: 79 migrations
kdb.sh all t10     -> FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
                      kdb summary: files=114 tests=12134 failed_files=1
python spec/spec.py -> ok: 114 tables, 1611 columns, ...; a second run changes nothing
pnpm typecheck     -> typecheck=0
pnpm lint          -> lint=0 (no warnings)
pnpm format:check  -> format:check=0
pnpm test          -> Test Files 109 passed (109), Tests 1621 passed (1621)
pnpm build         -> build=0
```
The one failure is #10 of `session_check`, the known gap of the stand-in database.

New pgTAP: `triggers/brand_edit.test.sql`, 206 tests. All 14 roles try: create, edit, set the Account Manager, archive a contact, archive a link, read `brand_changes`.

An earlier run of rls/, schema/, triggers/ and imports/ failed two pins, both from rules of this task, now updated:
- `rls/qa_p1t04b_probes`: the slug column is refused for its four writers;
- `imports/brand_uploads` D21: the trigger list of `brand_members` has one more.

Mutants, 4 of 4 killed: `brand_changes` without its access check (14 failed), slug changeable (4), last day-to-day contact unprotected (4), contacts of another brand in `brand_changes` (2).

Two sessions at once, by hand: each took the mark from one of a brand's two day-to-day contacts; the second waited and was refused. A brand added at the same time with a name giving the same slug got `-2`.

**Not run:** every e2e (CI only). `f07-brand-edit.spec.ts` (label e2e40, 6 tests, axe and 375 px) is typechecked and listed by Playwright; its fixture and cleanup SQL ran in a rolled-back transaction. No page was opened in a browser. The database results are from the private stand-in database, not real Supabase.

## Acceptance criteria
| Criterion | Evidence |
|---|---|
| A brand is created and edited in the panel | pgTAP and unit tests; e2e written, not run |
| An archived contact leaves the lists and stays in History | the same |
| No access widened beyond docs/04 | No policy changed. `brand_changes` equals `can_see_brand` for all 14 roles; `audit_log` itself stays closed to the six roles tried |

## TODO(Q-xx)
None new.

## Shared files touched
- **Brand pages** (P2-T07 edits them too): `[slug]/page.tsx` (one prop), `BrandOverview.tsx`, `BrandForms.tsx` (its own `Select` replaced by `FormSelect`, the day-to-day tick, a hint, `max`), `BrandHistory.tsx`, `BrandLinks.tsx`, `_lib/brand.ts`, `_lib/brand-data.ts`, `_lib/history.ts`, `actions.ts`, `page.tsx`. The new forms are in a file of their own, `BrandEditForms.tsx`.
- `spec/spec.py` and its generated files; the two pgTAP files above.
- **Outside the row's write paths:** `docs/11-staging-setup.md` (N-3 asks for it) and `docs/02-system-design-flows.md` (F7).

## Needed
- **Regenerate `web/src/types/database.ts`**: four new columns, two in the view, three functions. Typecheck passes without it.
- Later readers of `brand_contacts` (the daily report, WhatsApp) must leave out rows with `archived_at`. Nothing reads them today except the brand pages.

## Known limits
- History has health and Account Manager changes from the start of the audit log, not the first values a brand was added with, and not changes of its name or notes.
- The duplicate check compares whole names, without case: "Demo Foods" and "Demo Foods Pvt Ltd" are two brands.
- If a brand changes while its edit form is open, what was typed stays in the form but has to be copied before the reload.

## git status --short
```
 M docs/02-system-design-flows.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/11-staging-setup.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/imports/brand_uploads.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/src/app/(app)/brands/[slug]/page.tsx
 M web/src/app/(app)/brands/_components/BrandForms.tsx
 M web/src/app/(app)/brands/_components/BrandHistory.tsx
 M web/src/app/(app)/brands/_components/BrandLinks.tsx
 M web/src/app/(app)/brands/_components/BrandOverview.tsx
 M web/src/app/(app)/brands/_components/BrandPages.test.tsx
 M web/src/app/(app)/brands/_lib/brand-data.test.ts
 M web/src/app/(app)/brands/_lib/brand-data.ts
 M web/src/app/(app)/brands/_lib/brand.test.ts
 M web/src/app/(app)/brands/_lib/brand.ts
 M web/src/app/(app)/brands/_lib/history.ts
 M web/src/app/(app)/brands/actions.test.ts
 M web/src/app/(app)/brands/actions.ts
 M web/src/app/(app)/brands/page.tsx
?? orchestration/reports/P2-T10-build.md
?? supabase/migrations/20261225100000_06b_brand_edit.sql
?? supabase/tests/triggers/brand_edit.test.sql
?? web/e2e/f07-brand-edit.spec.ts
?? web/src/app/(app)/brands/_components/BrandEditForms.test.tsx
?? web/src/app/(app)/brands/_components/BrandEditForms.tsx
?? web/src/app/(app)/brands/page.test.tsx
```

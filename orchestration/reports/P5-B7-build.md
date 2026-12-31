# P5-B7 build report: Kiganto AI, Kiganto Tech and projects

Branch p5-b7, from p5-design b7b7cda7, 28 December 2026. Package B7 of look-pages.md (section 9). Not committed. No database change, no migration, no new dependency.

## Kiganto AI (`/ai`) and Kiganto Tech (`/tech`)

- **Numbers on top:** waiting for approval (red), in build or UAT, live, value of the live projects. They count the whole branch, whatever is filtered, and three of them lead to their list.
- **The list as in the design:** ID, brand, project, step, waiting, health, target end, value, then the buttons. What waits for approval is on top, the longest wait first: "6 days · Arjun K.", red from five days. Kind, team, owner and documentation stand in the second line of the project. A click anywhere on the row opens it. On a phone every row is a block.
- **Approve proposal** in the row, for whoever may decide. It opens a window with the scope, kind, brand, owner and value, and the approval is given there.
- **The next step** in the row, for whoever may change the project: Mark the proposal sent, Move to planning, build, UAT, live.
- Search over ID, name and brand. Step, health and documentation are behind **Filters (n)**. The other four lists have the same bar and look.

## Projects

- `/projects`: same columns, values and order; new look, a search, rows that open with a click, blocks on a phone.
- A project (both pages), a record, and the three "new" pages: head with one line of facts, sections with their heading above the card, forms in columns on a white card, small buttons where a text link opened a form.
- New on `/tech/projects/[code]`: the open alerts of the project in full, as `/projects/[code]` has them.

## Different from the prototype on purpose

| Prototype | Panel | Why |
|---|---|---|
| One page "AI & Tech" | two pages | user decision, 28 Dec 2026 |
| Approve is one press | the button opens the proposal first | an approval is for what its page showed (F26); a row does not show the scope |
| Approving marks it sent | sending is a second button in the same row | F26: two steps, each recorded |
| From "Proposal sent" straight to Build | Planning is between them | F26 |
| "Value / mo", "Live monthly value" | "Value", "Value of live projects" | the database holds one value per project, not a monthly one |
| Everybody sees the value | Founder, Business Head, Head of Sales; an Account Manager for their brands | docs/04 §6. For the others there is no column, no number, and nothing is asked |
| Employees of AI and Tech move a project | whoever may change it: Team Lead, heads, the brand's Account Manager | docs/04 §3 |
| "have already cost a client" | "can cost a client" | nothing in the panel shows that it did |

## Decisions

1. **Which buttons show, the database says** (`tech_project_rights`). There is no function for many projects at once, so it is asked for each waiting project, and otherwise once per department, unit and brand, which is all `can_edit_project` looks at. The Founder and the Business Head may do both everywhere, so nothing is asked for them. A Team Lead with projects of 15 brands causes about 15 small calls at the same time. If that is too slow, the smallest change is one function that takes a list of ids; not built.
2. **The value is read after the proposal.** If it changes in between, the version is an old one and the database refuses the approval. If the name, kind or brand differ between the two reads, the row leads to the project's page instead.
3. Five days for red is in the code (`LATE_AFTER_DAYS`), from the brief. The alert keeps its own setting (3 days).
4. "Live" counts the step Live only, not Active.
5. Returning a proposal stays on the project's page: it needs words.
6. The metric of evaluations is a search now: it finds a part of the name, before it had to be exact.
7. All projects of a branch are read, in parts, before they are filtered (as `/projects` does); 200 are shown at most, and the page says so.

## Checks

`pnpm test --maxWorkers=2`, all files, once:

```
 Test Files  274 passed (274)
      Tests  4354 passed (4354)
```

While it ran, one more guard was added (decision 2, second sentence; `sameProposal`), so the package's folders were run again after it:

```
 Test Files  6 passed (6)
      Tests  137 passed (137)
typecheck      ✓ Types generated successfully
lint           ✖ 6 problems (0 errors, 6 warnings)   (none in a file of this package)
format:check   All matched files use Prettier code style!
```

Mutants, 4 of 4 found: an approved proposal still counted as waiting (4 tests fail); the right to decide taken from another project of the same brand (1); values asked for and shown to every role (1); an approval that sends a newer version than the one that was read (1).

New tests: `tech/_lib/overview.test.ts` (steps, rights, days, value) and "the projects of a branch" in `tech/pages.test.tsx` (order, numbers, buttons, the approval window, axe).

## Not checked

- **Nobody has seen these pages in a browser** (rule 7), and 375 px was not measured. Look first at the project list at 1280 px for the Business Head (nine columns with two buttons), the approval window on a phone, and the form of a new project.
- **The changed reads were not run against a real API**: `loadTechProjects` with the approver and the ids, `loadProposals`. The columns are granted to signed-in people (checked in the migrations). The e2e goes through both.
- `e2e/f26-tech.spec.ts` now approves and sends from the list. Written, linted and type-checked, not run; GitHub runs it.

## Files outside the package

`e2e/f26-tech.spec.ts`; docs/02 F26 (one line), docs/09 (two rows), docs/training/operations_head.md (one line).

## Left

- **`/projects` has no page bar** (remarks and alerts of the page): there is no page key `projects`. It needs a row in `threads.pages()` and `settings.page_owners`, and a line in `PAGES`, so a migration.
- `components/data/FilterSelect.tsx` is used by no page any more and can go (shared folder, so not deleted here).
- `Disclosure` in `tech/_components/parts.tsx` has the look of B2's in `BrandForms.tsx`. That one brings all brand forms into the page. A shared one in `components/data` could replace both.

## Files

```
 M docs/02-system-design-flows.md
 M docs/09-ui-ux-spec.md
 M docs/training/operations_head.md
 M web/e2e/f26-tech.spec.ts
 M web/src/app/(app)/projects/[code]/page.tsx
 M web/src/app/(app)/projects/_lib/data.ts
 M web/src/app/(app)/projects/new/page.tsx
 M web/src/app/(app)/projects/page.tsx
 M web/src/app/(app)/tech/[kind]/[id]/page.tsx
 M web/src/app/(app)/tech/[kind]/new/page.tsx
 M web/src/app/(app)/tech/_components/AddMilestone.tsx
 M web/src/app/(app)/tech/_components/BranchLists.tsx
 M web/src/app/(app)/tech/_components/ProjectForms.tsx
 M web/src/app/(app)/tech/_components/TechForm.tsx
 M web/src/app/(app)/tech/_components/parts.tsx
 M web/src/app/(app)/tech/_components/tables.tsx
 M web/src/app/(app)/tech/_lib/data.ts
 M web/src/app/(app)/tech/_lib/model.ts
 M web/src/app/(app)/tech/pages.test.tsx
 M web/src/app/(app)/tech/projects/[code]/page.tsx
 M web/src/app/(app)/tech/projects/new/page.tsx
?? orchestration/reports/P5-B7-build.md
?? web/src/app/(app)/tech/_components/ApproveProposal.tsx
?? web/src/app/(app)/tech/_lib/overview.test.ts
?? web/src/app/(app)/tech/_lib/overview.ts
```

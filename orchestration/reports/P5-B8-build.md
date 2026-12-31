# P5-B8 build report: Tasks, Reviews and decisions

Branch p5-b8, from p5-design f4b065ba, 2026-12-28. Package B8 of look-pages.md (sections 10, 14, 21). Not committed. **No database change**, no migration, no new dependency.

## What changed

**/tasks** (P:1434-1451)
- One row on top: My tasks or Team tasks, then the tabs Open, Overdue, Blocked, In review, Done, All, each with its count.
- Search "task, brand or person" on the server; it also finds the ID and the department.
- Table: ID, task (department, brand and priority under it), owner, due in words, status. On a phone every row is a block.
- A click on a row opens it in its place (`?open=KG-1`): facts, blocker, expected outcome, how it will be checked, evidence, links of the brand, status buttons with their note, "Remarks on this task", "Open the task", the last 5 changes. The ID still leads to the task's page.
- If a step moves the task out of the tab, it stays in view above the list.
- New task is a card above the list (`?new=1`). After saving, the list opens the new task.

**/tasks/[key]**: two columns. Left what to do and the details, right reviews, history and steps.

**/decisions** is now "Reviews and decisions" (P:1466-1470): Waiting for review (n) with the same table and opened row; the register with the context and "If delayed" under each title and **Mark decided** in the row; the form for who raises decisions.

**Handoffs, Blockers, Recurring work, and the pages of one decision, handoff or blocker**: the new look only.

## Where today's functions went

| Before | Now |
|---|---|
| Review queue | tab In review of Team tasks, and `/decisions` |
| Show closed and cancelled | tabs Done and All |
| Sort by priority (column gone) | "Order" in the filters, with every order; also for a phone, which has no column heads |
| Brand and person filter, board, saved views | beside the search |
| Recurring work, Handoffs, Blockers | the line above the title, on all four pages |
| Brand, priority, age columns | second lines in the row |
| Project, SOW line, process improvement of a new task | "More fields" in the card, and `/tasks/new` (also `N`) |
| Decider asked is somebody else, defer, cancel, re-open, follow-up task | the decision's page, as before; the short form has defer and cancel too |

Old addresses work: `?view=review`, `?finished=1`, `?tab=templates`, `?view=blockers`, saved views.

## Different from the prototype on purpose

1. **"Assigned to me" is the switch My tasks**, not a tab (the brief says so). Team tasks are other people's, as the home counts them.
2. **The page opens on Team tasks**, for employees and for roles that file no task on My tasks. This is the prototype's start, but new for the panel: `/tasks` opened on My tasks for everybody.
3. **Open means not approved, closed or cancelled**, as in the prototype and on the home. The panel's list kept approved tasks; they are under Done now, still with their Close button.
4. **Overdue counts tasks in review too**, as the home does. The prototype leaves them out.
5. **"More fields" opens in the card** and does not go to the page: what is typed would be lost.
6. **No Google Meet link and no first remark** in the form: `tasks` has no column for a Meet link, and a remark is written in the task's chat.
7. **"Decider", not "Owner"** in the register: in the database the owner of a decision is who raised it.
8. **Mark decided opens a short form**, because what was decided is required. It stands only on decisions asked of the reader.
9. The Head of Sales sees no review queue on `/decisions` (docs/04: files and reviews no tasks).

## Files outside the package

- `components/views/model.ts`: saved views keep `show` and `q` (one line).
- `narrow-screens.test.ts`: NewTaskForm is out of the list, its grid is `FormGrid` now. `long-lists.test.ts`: the new call of `loadTaskList`.
- `e2e/shell.spec.ts` (column "Due"), `e2e/helpers/routes.ts` (5 more visits), `docs/09` §4, `docs/training/{team_lead,employee}.md`.

## For other packages

- **L2**: `WorkBar` in `tasks/_components/BlockerHandoffNav.tsx` holds the remarks bar of Tasks; `decisions/page.tsx` has its own. Put `PageBar` there. The red box "alerts on this page" comes with it and is not there yet.
- **L2, menu**: the entry is still called "Decisions"; the page is "Reviews and decisions".
- **Page key `reviews`**: only the Founder and the Business Head see its remarks, and its address in `threads.pages()` and `PAGES` is `/`. So Team Leads see no remarks button on `/decisions`, and "Go to page" of such a remark leads Home. The smallest fix is one small migration (address `/decisions`, readers of the page) and one line in `threads/model.ts`. **Not done: it changes the database and who reads.**

## Checks

`pnpm test --maxWorkers=2`, every file, once:

```
 FAIL  src/lib/auth/require-me.test.ts > pages and Server Functions under (app) > data loaders start with requireMe() or take a Me
 Test Files  1 failed | 261 passed (262)
      Tests  1 failed | 4117 passed (4118)
```

The failure was mine: `new Date()` stood as a default value in the parameters of `loadTaskList` and `loadTaskCounts`, so it ran before `requireMe()`. Corrected in the code, not in the guard. Then that guard and the folders tasks, decisions and handoffs with long-lists again (the full run was not repeated after this small change):

```
 Test Files  20 passed (20)
      Tests  280 passed (280)
✓ Types generated successfully
✖ 6 problems (0 errors, 6 warnings)     (none in a file of this package)
All matched files use Prettier code style!
```

Mutants, 4 of 4 found: Overdue without its time limit; a failed search that shows the whole list; the decision form for who only raises; hidden fields left out of the new task.

axe on the rendered markup of `/tasks` with an open row and of `/decisions`: nothing found.

## Not checked

- **Nobody has seen these pages in a browser** (round2-common rule 7). Look first at: the open row at 375 px, the row of switch and tabs at 375 px, the New task card by night.
- **The search was not run against a real PostgREST.** The filter text is tested as text only; the new step 0 of `f08-tasks.spec.ts` runs it on GitHub.
- **Speed**: `/tasks` makes 5 count queries more, a search 3 more, an open row about 6. All at the same time where they can be. Not measured.
- The e2e steps are written, linted and type-checked, not run.

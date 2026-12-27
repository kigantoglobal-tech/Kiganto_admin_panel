# P1 forms: choices lost after a save

Branch p1-forms, from p1-foundation 5a2251e. Web files only. Nothing committed.

## The bug
React resets a form with an action after every save. Text fields then show their current `defaultValue`; a plain `<select>` goes back to the option it was first shown with. The next save sent that option without a word. New tests, run against the old code first, failed 9 of 10: for example a refused new task sent Priority "normal" the second time instead of "urgent".

## Changed
| File | Fix |
|---|---|
| `components/forms/FormSelect.tsx` (new) | A select that is made anew when its `defaultValue` changes |
| `NewTaskForm.tsx` (6), `BlockerForms.tsx` (6), `HandoffForms.tsx` (3), `DecisionForms.tsx` (2) | Use `FormSelect` |
| `HandoffForms.tsx`, close a handoff | "Handed over with notes" was cleared by a refused save; it now stays |
| `DailyUpdateForm.tsx`, "No blocker" | Found in the search. The box was cleared after a save while the form still counted it as ticked, so the Blocker text stayed locked and the next save left the tick out. The box now starts from what was sent |

## Searched and left alone
- `updates/page.tsx`, `updates/weekly/page.tsx`: filter forms that load a new page (`method="get"`).
- Every other dropdown and tick box in `web/src` is outside a form with an action (the form saves in `onSubmit`, or there is none), so React does not reset it.
- `brands/**` was not touched. On p2-t01 it has its own copy of the same idea (`Select` in `BrandForms.tsx`), which could use `FormSelect` later.
- No calendar form is on this branch, so the one QA found is not fixed here.

## How new forms should do it
In a form with `action={...}`:
- **Dropdown:** `FormSelect` with `defaultValue={state.values?.x ?? stored ?? start}`.
- **Tick box or radio:** plain input with `defaultChecked={state.values ? state.values.x === "on" : stored}` (for a radio, compare with its own value). Radios are not covered by a test: this branch has none in such a form.
- **Not** `value` or `checked` with state: the reset does not tell React.
- The action returns `values` whenever it refuses.

## e2e
Read, not run. No spec relied on the old behaviour: f08, f09-f22 and f10 fill these forms once and save, and the one refusal (declining a handoff) uses a text field.

## Commands and real output
```
pnpm install --frozen-lockfile -> install=0
pnpm typecheck    -> typecheck=0
pnpm lint         -> lint=0
pnpm format:check -> format=0
pnpm test         -> Test Files 93 passed (93), Tests 1372 passed (1372)
pnpm build        -> build=0
```
No separate mutants: the failing run against the old code shows the tests catch the bug in every form. The test for the daily update after a successful save was added after the fix, so it was not run against the old code.

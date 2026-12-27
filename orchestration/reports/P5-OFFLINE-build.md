# P5-OFFLINE build report (finding S-1)

Branch p5-offline, from 921d9e98. Nothing committed. No migration, no spec change, no new dependency, no database used. **Not run:** the build, any browser test, anything against a real database.

## What was wrong

Checked first, and true: a Server Action whose call is rejected throws inside `useActionState`, the page falls to `app/(app)/error.tsx`, and the form is made anew, empty. The same hole was outside `useActionState`: a rejected call inside `startTransition(async ...)` also goes to the error page (role profiles, delegation, task steps, access requests, template form); in plain click handlers it left the button "busy" for good (joiner panel, joiner approval, setup request, imports, sharing a review).

## What was built

| Part | Where |
|---|---|
| The helper | `web/src/lib/keep-typed.ts`: `keepTyped(action, again)` for `useActionState`, `answerOr(call, asMessage or asError, again)` for every other call |
| One record per press | `web/src/lib/once.ts` |
| Connection and session | `web/src/lib/connection.ts`, `web/src/app/api/session/route.ts` (an empty 204; reads nothing) |
| Banner | `web/src/components/layout/ConnectionBanner.tsx`, in `AppShell.tsx` |
| The guard | `web/src/keep-typed.test.ts` reads the syntax tree of every source file |
| Words | `ErrorState.tsx` and 11 pages: "Your work is safe" is gone |

- **What is passed on:** `unstable_rethrow` of Next.js (redirect, not found and the like).
- **What the person reads:** "The server did not answer, so this may or may not have been saved. Nothing you typed is lost." and then the next step. An error the server itself answered says "Something went wrong on the server, so this may or may not have been saved."
- **New version of the app meanwhile:** "Kiganto OS was updated while this page was open, so this was not saved. Copy what you typed, load the page again and save it there."
- **Session ended:** the proxy sends the save to /login. From reading Next.js, that comes back to the browser as an ordinary error, not a redirect. So after a failed call the helper asks `/api/session`; a redirect there means signed out. The form keeps its text and says so, and the banner has "Sign in in a new tab". Back in the first tab the banner goes and the same form saves. Left as it was: if the action itself finds no session (the proxy still saw one), Next.js moves to /login and the text is lost. That needs the session to end between the two checks of one request.
- **Banner:** under the top bar, in the page flow, in a live region that is always there. The two are now one sticky block.
- **ErrorState** now says: "What was saved before is not lost, but text on this page that was not saved may be."
- **Not used:** Next.js has an experimental `useOffline` that sends a failed Server Action again by itself. It takes every failed request for one that never arrived, so a lost answer would save twice.

## Pressing again: which is which

**Cannot make a second record: the form makes the id** (sent as `once_id`, the same until the save is answered; the second insert meets the primary key and the person reads that it was saved the first time, without later changes): invoice, payment, deal, sales call, follow-up, growth plan, proposal, SOW line, contract, contract service, leave request, HR request, decision, blocker, handoff, client issue, requisition, candidate, brand contact, brand link, and a chat message sent again with Retry. A payment also still asks about one with the same amount and date.

**Task:** the database overwrites a sent id on purpose (06_triggers_work, N-1). After a press without an answer the action looks for a task of the same person with the same title from the last hour: the same values open it, changed values say its key and keep the text. With another title it makes a second task; the message has said to look first.

**Refused or without effect by what exists** (unique key or state check in the database): ad account, platform access, holiday, studio category, budget plan, competitor, competitor counts, brand member, KPI target, access request, remit, start and correct a review, another interview, booking an interview (the organiser's own clash is shown), create a joiner, a task or decision made from a remark, daily update, weekly summary, client report, and every edit and status step.

**Could make a second one, so the form says to look first:** new brand, new remark, SOW version, meeting (the clash with the first one is shown as well), post, post template, post review, social account, creator, outreach, influencer campaign, creator on a campaign, SEO site and issue, studio item, studio review and handover, AI and Tech project, milestone, defect, release, incident and evaluation, ad change and ad check, recommendation, recurring task, cover. Some of these have a unique key too; "look first" is the default and is never wrong there.

**What a true guard needs (not built, a database change):**
1. A nullable, unique `client_ref uuid` on tasks, studio_items, content_items, projects, milestones, defects, releases, incidents, evaluations, creators, creator_outreach, influencer_campaigns, seo_sites, seo_keywords, seo_issues and social_accounts, set only at insert. Their triggers can go on giving the id. The action sends `once_id` as `client_ref`.
2. `start_thread` and `save_meeting` take the same reference and return the row they already made.

## Exceptions the guard test allows

Three autosaves that say themselves that nothing is saved and try again (SummaryEditor `saveSummary`, ReviewEditor `saveReview`, RecordForm `draft`), HandoverBoard `handOver` (caught in parts.ts, which says how far it came) and the search in CommandPalette.

## Left or uncertain

- A request that hangs without failing still shows "Saving" until the browser gives up. The text stays.
- New joiner panel: if the answer to the very first draft save is lost, later saves are refused because a draft with that email exists. HR has to reopen it from the list.
- The id sent with an insert is backed by reading the grants and triggers (table-wide insert; no trigger of these tables touches `id`) and by unit tests with a mocked database, not by a database run. CI's e2e creates most of these records through the forms.
- For builders of other branches: a new form must use the helper or `src/keep-typed.test.ts` fails after the merge. A test that mocks `next/navigation` and rejects an action must spread the original module, as `sales/_components/forms.test.tsx` does.

## Tests

- `web/src/lib/keep-typed.test.tsx`, `web/src/keep-typed.test.ts`, additions in tasks, billing and sales tests.
- e2e, written and linted, not run: `f10-updates.spec.ts` (375 px, connection cut on the daily update, text and tick still there, banner between top bar and page, axe, then the same form saves) and `f08-tasks.spec.ts` (the same on New task; then a save whose answer is dropped, and one task in the database after pressing again).

## Gates (final tree)

```
pnpm typecheck      exit 0
pnpm lint           exit 0
pnpm format:check   All matched files use Prettier code style!  exit 0
pnpm test           Test Files  4 failed | 227 passed (231)
                    Tests  4 failed | 3673 passed (3677)
  client-server.test.ts > reach no server-only code                          timed out in 5000ms
  client-values.test.ts > no server file imports a plain value ...           timed out in 5000ms
  tasks/_lib/recurrence.test.ts > the job is still the one ...               timed out in 5000ms
  Conversation.older.test.tsx > the chat says how many, outside of ...       text not found within 1 second
```

Four failures, with other builders working on this PC. The same four files alone, twice, right after: `Tests  50 passed (50)` both times. The first three read hundreds of files and hit the 5-second limit; the fourth took 92 seconds for a file that waits one second per step. I read them as load, but no full run here was green. GitHub has to show it.

Four mutants, each caught:

| Mutant | Fails |
|---|---|
| Next.js redirects are not thrown on | keep-typed.test.tsx, 1 |
| `useActionState(createTask` without the helper | src/keep-typed.test.ts, 1 |
| A new id at every press | keep-typed.test.tsx, 1 |
| The task action does not look for the first press | tasks/actions.test.ts, 3 |

## Files

106 tracked files changed (+856, -287) and 8 new ones with this report. Most are a line or two in a form. More than that, in files other builders may have open: `sales/_components/RecordForm.tsx` (new prop `adds`), `ActionButton.tsx`, `StageMover.tsx`, `SowApproval.tsx`, `sales/actions.ts`, `tasks/actions.ts` (createTask), `components/threads/data.ts` (sendReply, startRemark), `AppShell.tsx`. Docs: 09 §3 and §6, training/everyone.md.

# Fix round (after P5-round2-functions-review.md, on 'p5-round2' a791db3f)

No migration. Nothing committed. Parts of the text above are out of date where this section says otherwise (task, joiner draft, "already saved").

## F-1 (High) A request for the Founder alone went to HR

- **The form:** a hidden field sends what the form says (its state). The radios send what they show, under another name, and are made anew after each answer. A choice of the Founder also stays when no Founder can sign in any more; the server refuses it then.
- **The server** (`askHr`) takes the request only when both are there, once each, and the same. Anything else: "Nothing was sent. Choose who reads it.", now also shown under the radios. Before, that message had no place in the form.
- **The same class elsewhere:** every form sent through an action was gone through for radios, tick boxes, dropdowns, dates and hidden values. No second case of "says one thing, sends another" was found. Choices that were lost, but shown as lost, are F-10. No other form was found where a choice decides who may read something and an unclear answer is taken; "Give it to HR" already demands its tick.
- **The shared test** `components/forms/kept-choices.test.tsx` renders 45 forms, chooses something else in every control, answers three times (refused, and never answered) and compares chosen, sent, shown and the words of the form. It also reads the source: a `checked` input or a plain `<select>` in a form with an action fails without a `key`.

## F-2 The third press

The browser now compares a press with what it sent itself, not with what the server gives back (`sentText`). Line ends, blanks at the end of a line, several values of one name, and files (name, size, date) are covered. The text of the last press stays in the browser. The sales forms use the same comparison.

## F-3 New task

An earlier task of the last hour is opened only when all is the same: title, text, client, department, project, SOW line, reviewer, assignee, priority, effort, due time and source. Otherwise nothing is saved, and the form says "Not saved yet. In the last hour you filed another task with this title: KG-1. Look in a new tab whether it is the task you mean here. If not, press Create task again and this one is saved too." The next press saves.

## F-4, F-5, F-9, F-10

- **F-4:** `OFFICE_CLOSES` (19:30) in `tasks/_lib/schema.ts`, used by New task and the task of a handoff. The e2e test expects 19:30. Remarks (Composer.tsx, a chat form) still have their own 19:30.
- **F-5:** /reports and the brand's Reports tab say that a contact ticked less than two hours after the reports go out can get one the same day; the tab works the time out from the setting. docs/02 and the guide of the Account Manager too.
- **F-9:** what is stored as typed counts as saved. Only what is left is written, so a SOW line somebody linked meanwhile is not taken off again.
- **F-10:** the three ticks stay. The question on a payment stays with its tick. As before this round, a payment whose amount is changed after the tick is not asked about again.

## The "harmless" labels the review could not confirm

| Call | What a second press does | Label |
|---|---|---|
| Create a joiner | Sheet locked, must be a draft; it is "created" or "submitted" after the first | right |
| Approve or decline a joiner | Must be "submitted" | right |
| Cancel a joiner | The same reason again changes nothing; another one is refused | right |
| Private details | Writes the same values over themselves | right |
| Tick a joiner item | The first time stays | right |
| Decide a setup request | Must be "pending" | right |
| Save a connection | New: one per source, refused. Change: status and dates move only with another token name | right |
| Disconnect | Already without a token | right |
| **First save of a joiner sheet** | Refused only while the email stays the same; **with another email it made a second draft** | **was wrong, fixed** |

The panel now sends the id of a new sheet, and a repeated first save goes on in that sheet. HR no longer has to reopen it from the list.

## The lost "Saved as done." (f23-competitors-budget.spec.ts:279)

**The cause of that one run is not proven.** The shard passed on its retry, so no report was uploaded; the log has only "element not found". From reading:

- `keepTyped` and `answerOr` do not swallow it. The confirmation is said in the code after the answer, also when the form is gone, and an error would show in the form.
- The text lived only in one region of the page. It is lost when that region is made anew: Next.js loads the whole page again after two refreshes in a row that do not fit, or after a refresh that fails; and on brand pages the region itself depended on a rights check that can fail. A person misses it in the same way.

**Fixed on the page:** the text is kept for 8 seconds under the name of its place (`lib/kept-notice.ts`), and any region of that place shows it. The regions of brand pages no longer depend on the rights check. If the test fails again, the save itself was slow or refused, and the page will show which. To see it next time, CI would have to upload the report of a flaky shard too (ci.yml, not changed).

**Other forms whose row leaves the list:**
- Already said above the list, now kept as well: archive and bring back (contacts, links, competitors, ad account), approve a budget plan, client issues, leads, holidays.
- **Said only in the row, so gone with it, now above the lists** (`SaidArea`): deciding, withdrawing and ending access; deciding or withdrawing leave; HR requests; giving a request to HR; taking back the HR role; ending an extra access.
- Left: "Take this call", interviews dropped or called off. Their row stays and shows the new state.

## Gates of the fix round

```
pnpm typecheck      exit 0
pnpm lint           exit 0
pnpm format:check   exit 0
pnpm test --maxWorkers=2
                    Test Files  1 failed | 239 passed (240)
                    Tests  1 failed | 3851 passed (3852)
  tasks/_lib/recurrence.test.ts > the job is still the one this was written from   timed out in 5000ms
```

That file reads the migrations, was not touched here, and passes alone. **Not run:** the build, the browser tests, any database.

Four mutants, each caught: the radios of Ask HR not made anew (4 tests fail); every press after "already saved" is a new record (1); any task with the title is the same task (13); a region made anew does not show what was said (2).

e2e, written and linted only: `f30-founder-only.spec.ts` presses "Send to the Founder" without a connection and then again; `f09-f22-registers.spec.ts` expects 19:30.

## For the merge

- Small edits in files others have open: `brands/_components/Filled.tsx` and `BrandParts.tsx`, five brand pages (`announces` without a condition), `IssuesForms.tsx`, `LeadForms.tsx` (one hook each), `RecordForm.tsx`.
- A new plain `<select>` or `checked` input in a form with an action fails `kept-choices.test.tsx` until it has a key.
- A test that looks for "nothing said yet" in a brand panel must clear `sessionStorage` after each test.

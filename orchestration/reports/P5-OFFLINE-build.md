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

# P1-T16 build report, round 1

Handoffs, blockers and decisions pages, and promoting a remark to a task or a decision. Worktree
`admin_panel-p1-t16`, branch p1-t16 (from p1-t14 6cfbb85). Nothing is committed.

## Merge state (staged, not committed)

`git merge --no-commit p1-foundation` merged cleanly. The staged files include P1-T10's real
`ThreadBadge` and `RemarkWindow`, which these pages use.

## Changed files

Inside the Writes column (`web/src/app/(app)/decisions/**`, `web/src/app/(app)/tasks/_components/{Handoff,Blocker}*`):
- `decisions/page.tsx`, `decisions/new/page.tsx`, `decisions/[id]/page.tsx`, `decisions/actions.ts`
  (Server Functions `raiseDecision` and `decideDecision`).
- `decisions/_components/DecisionTable.tsx` and `DecisionForms.tsx`.
- `decisions/_lib/data.ts`, `registers.ts` (helpers the three registers share), `schema.ts`, and
  the unit tests in `registers.test.ts`.
- `tasks/_components/BlockerData.ts`, `BlockerList.tsx`, `BlockerForms.tsx`, `BlockerHandoffNav.tsx`,
  `HandoffData.ts`, `HandoffList.tsx` and `HandoffForms.tsx`.

Outside the Writes column (G-01; each was needed for the brief):
- `web/src/app/(app)/blockers/**` and `web/src/app/(app)/handoffs/**`: the routes `/blockers`,
  `/blockers/new`, `/blockers/[id]`, `/handoffs`, `/handoffs/new` and `/handoffs/[id]`, and their
  `actions.ts`. The brief asks for these URLs. The Writes column only lists the components.
- `supabase/migrations/20261223176000_08_handoffs_blockers_decisions.sql` and
  `supabase/tests/triggers/handoffs_blockers_decisions.test.sql`: the promote RPC the brief asks for.
- `web/src/components/threads/Conversation.tsx` and `model.ts` are P1-T10's files; I edited them.
  They now show the "Make a task" and "Raise a decision" buttons on a message, and an "Open KG-x"
  link on a promoted system line. `systemLinkOf` only accepts `/tasks/<key>` and `/decisions/<id>`.
- New `web/src/components/threads/PromotePanel.tsx` and `PromotePanel.test.tsx`.
- `web/e2e/f09-f22-registers.spec.ts` (the e2e spec).
- `web/src/types/database.ts` (generated; it adds `promote_thread`).

No new dependency (G-18). No spec change: no table or column was added. No delete policy, and no
destructive SQL.

## Database (migration 20261223176000)

- **`public.promote_thread(p_message_id, p_kind, p_title, p_assignee_id, p_due_at, p_department_id, p_priority, p_decider_id, p_required_by)`.**
  Runs as invoker and returns `(record_type, record_id, record_key, created)`. The record is
  inserted as the caller, so P1-T14's task rules and P1-T04b's decision rules apply as they do for
  a record filed by hand. The RPC duplicates neither. A task is filed with status `assigned` and no
  key, so the database generates the key. A decision is filed with status `open`, owned by the
  caller, and goes to a Founder or BH decider; `decided_at` is never sent.
- **`private.promote_open`** (definer, explicit checks):
  - The caller must be signed in, and `can_see_message` must hold.
  - The message must be a live message (not removed), on a thread that is not cancelled.
  - A decision comes only from a decision remark. A named decider must be the Founder or the BH;
    with none named, it defaults to the active BH, else the Founder.
  - It takes an advisory lock per message and kind.
  - If a record was already made, it returns that record; that is the idempotency.
  - It fills the defaults: department, project, owner (the remark's assignee, else its author) and
    the due date (the remark's due date, else two working days).
- **`private.promote_close`** (definer):
  - The record must have been filed in this transaction by this caller.
  - Leak check: every reader of the new record must be a reader of the remark. Both sides are
    computed with `threads.record_readers`. If not, it refuses with 42501 "people who cannot read
    this remark would see the new record".
  - It sets `source='remark', source_ref=<thread>` on the task (the definer step, as P1-T04b's
    guard asks).
  - It writes one system line, `promoted_task` or `promoted_decision`, with a link attachment. That
    line is both the link back to the remark and the idempotency record. Decisions have no
    `source` column, so for a decision the link back is that line plus the context text.
- **`private.work_blockers_stamp`** (trigger): `blockers.resolved_at` is the database's. It is set
  when a blocker moves to resolved and cleared when it moves away.

## Pages

- **`/blockers`** (filters: status, state, only mine):
  - The state follows P1-T13's blocker_unowned rule: the owner, next action or review date is
    missing, or the blocker is overdue or due for review. It is shown in words.
  - Each row shows the owner ("No owner" in red), the age, the needed-by date, a ThreadBadge on the
    task (anchored `blocker:<id>`) and an AlertBadge.
  - `/blockers/[id]` has the facts and the Team Lead's form (owner, next action, review date,
    severity, status).
- **`/handoffs`** (filters: status, default "Waiting"; direction):
  - Each row shows the agreed date with "overdue", who acts next (the receiving Team Lead until
    accepted), a ThreadBadge and an AlertBadge.
  - `/handoffs/[id]` has Accept and Decline, and "Mark done" with "notes handed over".
- **`/decisions`** (filters: status, default "Waiting"; everyone's, waiting on me, raised by me):
  - Each row shows the decider, the raiser, the needed-by date with "overdue", the age, a
    ThreadBadge and an AlertBadge.
  - The ThreadBadge goes to the remark the decision came from (found through the promoted line,
    under RLS), else the decision's brand, else the `reviews` page (Founder and BH only).
  - `/decisions/[id]`: the Founder or BH answers with "Decide" (needs the decision text), "Defer",
    "Cancel decision" or "Re-open". Everyone else sees "The Founder or the Business Head decides this".
- Every page and Server Function calls `requireMe()`.
- Empty, error and no-access states:
  - The Portal Admin gets no access on handoffs and blockers.
  - Roles below TL get no access on decisions.
  - A hidden or missing record shows a "not available" panel.
- Every page uses lucide icons, sentence case, labelled controls, and native links, buttons and forms.
- In the chat, the promote form stays inside the RemarkWindow and opens with its title focused.
  Escape cancels it. Nothing navigates until the person clicks "Open KG-x" (G-15).

## Gates

### pgTAP on my kdb (`kdb-t16`, fresh `up` of the final tree, then `all`)

```
kdb kdb-t16 ready: 36 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t16
up exit=0
...
ok schema/00_spec_columns.test.sql plan=2477 ok=2477 not_ok=0 errors=0
ok triggers/handoffs_blockers_decisions.test.sql plan=42 ok=42 not_ok=0 errors=0
...
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=59 tests=5022 failed_files=1
all exit=1
```

The only failure is the known stand-in gap, `auth/session_check` #10. All 58 other files pass,
including rls/01_grants, 02_policy_shape, 03_policy_shape_t04, threads/*, alerts/* and
schema/00_spec_columns. An earlier `all` run was cut off by my own `timeout 900` (exit 124) on a
busy machine; the run above had no tight limit. The kdb was taken down afterwards
(`removed kdb-t16`).

What my file covers (42 tests):
- **Promote to a task:**
  - The task has the remark's department, assignee, due date and description.
  - The title is the remark's first line, status `assigned`, a generated key, `source='remark'`
    and `source_ref` set.
  - One system line with the link is written, and message_count does not change.
- **Idempotent:** three calls give one task and one line.
- **Refusals (42501 or 22023):**
  - HR on a remark it cannot read.
  - A missing message.
  - A bad kind.
  - A decision from a question.
- **Leak refusal:** the BH's message on a remark for Sales is refused, and nothing is written.
- `promote_close` refuses on a task that was not filed in this transaction.
- **Decisions:**
  - A decider who is not the Founder or BH is refused.
  - An AM raises one, and it is idempotent.
  - The AM reads its line.
- Grants and definer shape.
- **Blocker resolved_at:** 8 tests.

Composition with P1-T04b's round-3 working tree (its uncommitted 05c and 05d applied in a
transaction, then my file) gave 42/42 in the earlier round on the same kdb.

### Types (shared stack, lock period 17:08:28Z to 17:18:53Z, after `supabase db reset` from this worktree)

```
== reset 17:08:29Z
reset exit=0 {"version":"","message":"Reset local database.","target":{"kind":"local","host":"127.0.0.1","port":54322}}
auth health: 200
== types 17:14:14Z
gen types exit=0 lines=5501
types copied
```
`git diff --stat web/src/types/database.ts` reports `5 +++++`, the `promote_thread` entry only.
No SQL has changed since.

### e2e

The spec is `web/e2e/f09-f22-registers.spec.ts`, with four fixture people (e2e16000-…):
- **Raise a blocker, then promote its remark to a task:** the employee raises the blocker; the TL
  opens the remark from the badge, uses "Make a task", checks idempotency and opens KG-x; the TL
  then sets the owner and next step.
- **A decision:** the AM raises it, and the BH decides it.
- Both tests run axe checks on every page.

It ran once, in the same lock period, before the coordinator's new rule (no local e2e; CI runs the
browser tests):
```
CI=1 pnpm e2e e2e/f09-f22-registers.spec.ts e2e/f08-tasks.spec.ts --retries=0 --workers=1
  ✓  1 [chromium] › e2e\f08-tasks.spec.ts:247:3 › F8 tasks › ... (50.8s)
[WebServer] ⨯ Error: A "use server" file can only export async functions, found object.
  ✘  2 [chromium] › e2e\f09-f22-registers.spec.ts:261:3 › ... raise a blocker, then promote its remark to a task (27.2s)
  ✘  3 [chromium] › e2e\f09-f22-registers.spec.ts:422:3 › ... a decision opened by the AM, then decided by the BH (22.3s)
  2 failed
  1 passed (4.3m)
== cleanup check: e2e16 tasks 0, blockers 0, decisions 0, messages 0, identities 0, auth users 0, linked people 0; e2e14 tasks 0
```
Both failures had one cause: the three `actions.ts` files exported zod schemas, and the forms never
submitted. Fixed as follows:
- The decision schemas moved to `decisions/_lib/schema.ts`.
- The blocker and handoff schemas are no longer exported.
- A unit test now checks that these three files export only async functions and types.

f08-tasks passed in that run. Under the new rule I did not run the e2e again, so **the steps after
"Raise blocker" and "Raise decision" have not been run yet**. CI is the first run of the full spec.

### Web gates (final tree)

These ran after the "use server" fix. typecheck ran with the regenerated types.
```
$ pnpm typecheck     -> next typegen && tsc --noEmit ... ✓ Types generated successfully (exit 0)
$ pnpm lint          -> eslint (no output; exit 0)
$ pnpm format:check  -> All matched files use Prettier code style!
$ pnpm test          -> Test Files  53 passed (53)   Tests  798 passed (798)   test exit=0
$ pnpm build         -> ✓ Compiled successfully in 86s
  ├ ◐ /blockers   ├ /blockers/[id]   ├ ◐ /blockers/new
  ├ ◐ /decisions  ├ /decisions/[id]  ├ ◐ /decisions/new
  ├ ◐ /handoffs   ├ /handoffs/[id]   ├ ◐ /handoffs/new
  build exit=0
```
`.next` was removed after the build. New unit tests:
- `decisions/_lib/registers.test.ts` (15 tests): daysBetween and ageText in IST, blockerState,
  handoffState, decisionsAccess, decisionOverdue, the decide and raise schemas (decided_at is
  dropped), remarkKey, registerErrorMessage (database text is never shown), and the "use server"
  export check.
- `components/threads/PromotePanel.test.tsx`: promoteKinds, defaultTitle, recordHref,
  promoteErrorMessage, and systemLinkOf (refuses outside, `..` and `//` URLs).
- The existing threads, model and require-me tests still pass.

## Decisions and residuals

- **Where the remarks live.** `threads.record_types()` has no blocker, handoff or decision. Their
  remarks therefore live on the parent task, project or brand, anchored `blocker:<id>`,
  `handoff:<id>` or `decision:<id>`.
  - A decision with no brand and no source remark uses the `reviews` page, which only the Founder
    and the BH read. Its raiser cannot join that remark. Marked TODO(Q-xx) in `decisions/_lib/data.ts`:
    a decisions page key in `threads.pages()` would fix it.
- **Leak check.** It uses `threads.record_readers`, so it evaluates people who have signed in at
  least once. People who never signed in are not counted (the same limit as P1-T09).
- **Not done:**
  - Accepting a handoff does not create a task; the page links to `/tasks/new`.
  - Handoffs have no brief column, so the brief goes in the remark.
  - The nav has no entries for /handoffs, /blockers or /decisions; my pages only link to each other.
  - Raising a decision does not notify the decider (`decision_needed`).
- P1-T13's frontend AlertBadge (`@/components/alerts`) is not on this branch. I reused P1-T14's
  stand-in `tasks/_shared/AlertBadge`, which is marked TODO(P1-T13 frontend). It shows the alert
  engine's open alerts through `alert_badges_for` and computes nothing in the browser (G-16).
- All results above came from my kdb (pgTAP) or from the shared stack (types, the one e2e run).
  CI on the draft PR is the merge gate.

## git status --short

```
M  BUILD_PLAN.md
M  LOG.md
M  QUESTIONS.md
A  orchestration/reports/P1-T06g-build.md
A  orchestration/reports/P1-T06g-qa.md
A  orchestration/reports/P1-T06g-security.md
A  orchestration/reports/P1-T10-build.md
A  orchestration/reports/P1-T10-review.md
A  orchestration/reports/P1-T10/kpis-375.png
A  orchestration/reports/P1-T10/n1-window.png
A  orchestration/reports/P1-T10/n15-dock.png
A  orchestration/reports/P1-T10/n18-one-chat.png
A  orchestration/reports/P1-T10/n20-go-to-kpi.png
A  orchestration/reports/P1-T10/n21-new-remark.png
A  orchestration/reports/P1-T10/n21-remarks-list.png
A  orchestration/reports/P1-T10/n3-no-access.png
M  supabase/.env.example
M  supabase/config.jsonc
A  supabase/tests/auth/google_identity_shape.test.sql
A  web/e2e/n-threads.spec.ts
A  web/e2e/q-threads-review.spec.ts
A  web/src/app/(app)/brands/[slug]/page.tsx
A  web/src/app/(app)/brands/_components/BrandList.tsx
A  web/src/app/(app)/brands/page.tsx
A  web/src/app/(app)/kpis/[code]/page.tsx
A  web/src/app/(app)/kpis/_components/ScorecardTiles.tsx
A  web/src/app/(app)/kpis/_components/scorecard-data.ts
A  web/src/app/(app)/kpis/page.tsx
M  web/src/app/(app)/layout.tsx
M  web/src/app/(app)/page.test.tsx
M  web/src/app/(app)/page.tsx
M  web/src/app/(auth)/login/google-sign-in-button.test.tsx
M  web/src/app/(auth)/login/google-sign-in-button.tsx
M  web/src/components/layout/AppShell.tsx
M  web/src/components/layout/TopBar.tsx
M  web/src/components/layout/app-layout.test.tsx
A  web/src/components/threads/BadgeProvider.test.tsx
A  web/src/components/threads/BadgeProvider.tsx
A  web/src/components/threads/Composer.tsx
AM web/src/components/threads/Conversation.tsx
A  web/src/components/threads/DeepLinkOpener.tsx
A  web/src/components/threads/KpiRemarkButton.tsx
A  web/src/components/threads/MiniWindowDock.tsx
A  web/src/components/threads/PageRemarksBar.tsx
A  web/src/components/threads/PopoverProvider.test.tsx
A  web/src/components/threads/PopoverProvider.tsx
A  web/src/components/threads/RemarkWindow.tsx
A  web/src/components/threads/RemarksList.tsx
A  web/src/components/threads/ThreadBadge.tsx
A  web/src/components/threads/attachment-action.test.ts
A  web/src/components/threads/attachment-action.ts
A  web/src/components/threads/composer-dates.test.ts
A  web/src/components/threads/data.ts
A  web/src/components/threads/drafts.test.ts
A  web/src/components/threads/drafts.ts
A  web/src/components/threads/index.ts
A  web/src/components/threads/mime.test.ts
A  web/src/components/threads/mime.ts
A  web/src/components/threads/model.test.ts
AM web/src/components/threads/model.ts
A  web/src/components/threads/realtime.ts
A  web/src/components/threads/signing.ts
M  web/src/lib/nav.test.ts
M  web/src/lib/nav.ts
 M web/src/types/database.ts
?? orchestration/reports/P1-T16-build.md
?? supabase/migrations/20261223176000_08_handoffs_blockers_decisions.sql
?? supabase/tests/triggers/handoffs_blockers_decisions.test.sql
?? web/e2e/f09-f22-registers.spec.ts
?? web/src/app/(app)/blockers/
?? web/src/app/(app)/decisions/
?? web/src/app/(app)/handoffs/
?? web/src/app/(app)/tasks/_components/BlockerData.ts
?? web/src/app/(app)/tasks/_components/BlockerForms.tsx
?? web/src/app/(app)/tasks/_components/BlockerHandoffNav.tsx
?? web/src/app/(app)/tasks/_components/BlockerList.tsx
?? web/src/app/(app)/tasks/_components/HandoffData.ts
?? web/src/app/(app)/tasks/_components/HandoffForms.tsx
?? web/src/app/(app)/tasks/_components/HandoffList.tsx
?? web/src/components/threads/PromotePanel.test.tsx
?? web/src/components/threads/PromotePanel.tsx
```
The lines marked `A ` / `M ` are the staged p1-foundation merge. My files are the `??` lines,
plus `AM` Conversation.tsx and model.ts, and `M` database.ts.

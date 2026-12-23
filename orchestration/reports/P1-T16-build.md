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

## Round 2

Covers QA D1a-D1d (the CI e2e failures of run 51400805396, folded in from round 1b), D2-D7 and
security M-1. L-1 to L-3: no change, as asked. Nothing committed.

### Changes

- **D1a** (`getByLabel("Owner")` matched twice): the step-4 blocker edit is scoped to
  `getByRole("form", { name: "Manage the blocker" })` and uses `exact: true`.
- **D1b** (the "made task KG-x" line waited for Realtime): `PromotePanel` takes `onDone`, and
  `Conversation` passes `onPromoted={() => void reload()}`, so the chat reloads after a promotion.
- **D1c** (the second Business Head broke N20/N21): `unlink()` in cleanup now also sets the fixture
  `employment_status = 'exited', exit_on = current_date - 1`, so `page_owner('brands')` sees one BH.
  `addFixture` re-activates it on the next run (`on conflict ... set employment_status = 'active'`).
- **D1d** (WCAG 2.5.8 on Reply): "Make a task" is `min-h-6`, and it sits with Reply in a
  `flex-wrap gap-x-1 gap-y-1.5` span, so each target is 24 px tall or has its 24 px circle clear.
- **D2**: a new e2e test, "F9: a handoff is requested, then declined with a reason by the receiving
  Team Lead":
  - The social media TL requests a handoff to Studio at /handoffs/new.
  - A new fixture Studio TL (`e2e16000-…-000000000005`) finds it under "Coming to my department".
  - Declining without a reason shows the field error, sets `aria-invalid`, and the row stays
    `requested` in the database.
  - The TL then declines with a reason. The database row and both sides' detail pages show it.
  - axe runs on /handoffs/new, /handoffs, and /handoffs/[id] (requested, and with the decline form
    filled).
  - Cleanup deletes the fixtures' handoffs. `signInAndLink` now handles a fixture that an earlier
    test already linked.
- **D3**: `promoteKinds` offers no task to `founder`, `hr`, `talent`, `finance` (or `portal_admin`).
  This is the same set the database refuses (P1-T14 F6, docs/04 §1). The Founder still sees
  "Record a decision" on decision remarks.
- **D4** (docs/02 F9 step 2: the receiving TL "declines with a reason"):
  - `spec.py` gets `handoffs.decline_reason text @tl`. `python spec/spec.py`: "ok: 113 tables,
    1562 columns … 2478 schema tests".
  - Migration Section D adds the column and the CHECK `handoffs_decline_reason_given`. A declined
    handoff needs a reason that is not blank after trimming spaces, tabs, CR and LF.
  - The invoker trigger `work_handoffs_decline` (signed-in callers only) sets the timing. A reason
    can be written only together with the move requested→declined. It is frozen after that, and an
    insert cannot carry one.
  - Web: the move form has a "Reason for declining" textarea. `moveHandoff` requires the reason
    when `to=declined` (field error) and sends it. The detail page shows "Declined because".
    `HandoffData` selects the column. `explainDbError` maps the check and the trigger to plain words.
- **D5**: `Field` (BlockerForms.tsx, also used by the handoff and decision forms) gives its hint
  `id="<id>-hint"`. It sets `aria-describedby` (hint, then error) and `aria-invalid` on its control.
  The hand-wired attributes in BlockerForms and DecisionForms are removed. New test:
  `BlockerForms.test.tsx`.
- **D6**: SQL titles use `btrim(…, E' \t\r\n')`. The fallback first line drops `\r` before the
  split. `defaultTitle` does the same. `blockerState` checks a missing next action with
  spaces-only trimming, which matches `alerts.rule_blocker_unowned`'s `btrim`.
- **D7**: `loadBlockers` applies the incomplete and overdue state filters in the query, before
  `.limit(200)`. The blockers, handoffs and decisions pages show "Showing the first 200 …. Narrow
  the filters to see the rest." when the cap is hit. `loadDecisionRemarkKeys` is ordered newest
  first before its cap.
- **Security M-1**:
  - What it does: the leak check now evaluates everyone with access, signed in or not.
  - How: inside a block that always rolls back, each person with access and no login gets a
    stand-in `people.auth_user_id` (random, no auth user). Both reader lists are taken there, and
    the rollback removes the stand-ins.
  - The decision branch no longer filters on `auth_user_id`.
  - The function still calls only `threads.record_readers`, so threads/01_shape and 08_claims
    still hold.

### Files outside the Writes column

- `spec/spec.py` and its generated files: docs/05, docs/06, spec/schema.json, spec/schema.sql,
  `supabase/tests/schema/00_spec_columns.test.sql`.
- `supabase/tests/rls/25_workflow_integrity.test.sql`: a pinned behaviour. The "tl2 may decline HB"
  control now sends a `decline_reason`.
- `web/src/components/threads/{Conversation,PromotePanel}.tsx` and `PromotePanel.test.tsx`
  (P1-T10's files).
- `web/src/types/database.ts`: `decline_reason` added by hand to the handoffs Row, Insert and
  Update. See the note on the lock below.
- `decisions/_lib/registers.ts` (error words) and the e2e spec.

### Tests and gates

- pgTAP `triggers/handoffs_blockers_decisions.test.sql`, plan 42 → 53. New tests:
  - M-1: refused (42501) when every reader without access to the remark has never signed in. The
    stand-ins are undone, and nothing is filed.
  - The CRLF title.
  - D4: no reason gives 23514, a blank reason gives 23514, a reason is ok, a later rewrite gives
    42501, an insert with a reason gives 42501.
- Mutants (2 of the 4 allowed), run on kdb-t16:
  - Remove the stand-in UPDATE: 3 failures. The M-1 refusal, "nothing was filed", and the next
    test, which sees the leaked task.
  - Drop the CHECK: 3 failures (tests 49-51).
  - Both are killed. The first M-1 test version passed against the mutant because seeded readers
    with logins already caused the refusal. I narrowed it to never-signed-in readers only, and it
    then failed against the mutant as intended.
- `kdb.sh all` on a fresh `up` (36 migrations): `kdb summary: files=59 tests=5034 failed_files=1`.
  Only the known gap `auth/session_check` #10 fails. `kdb.sh down t16`: "removed kdb-t16".
- Web, on the final tree:
  - `pnpm typecheck`: ok. `pnpm lint`: ok. `pnpm format:check`: "All matched files use Prettier
    code style!"
  - `pnpm test`: 54 files, 804 passed.
  - `pnpm build`: exit 0. `.next` removed.
- **Not done: the lock period.** Frontend P1-T11 held the shared lock from 18:03Z through the whole
  window (still held at 19:3xZ). My waiting job never got it, and I stopped it. So:
  - `supabase gen types` was not run. `database.ts` has the three hand-added `decline_reason`
    fields, which is what gen types would add for one nullable text column.
  - The failing specs (f09-f22, n-threads) were not run locally. CI is the first browser run of
    D1a-D1d and D2.

### git status --short
```
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M orchestration/reports/P1-T16-build.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/migrations/20261223176000_08_handoffs_blockers_decisions.sql
 M supabase/tests/rls/25_workflow_integrity.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/triggers/handoffs_blockers_decisions.test.sql
 M web/e2e/f09-f22-registers.spec.ts
 M web/src/app/(app)/blockers/page.tsx
 M web/src/app/(app)/decisions/_components/DecisionForms.tsx
 M web/src/app/(app)/decisions/_lib/data.ts
 M web/src/app/(app)/decisions/_lib/registers.test.ts
 M web/src/app/(app)/decisions/_lib/registers.ts
 M web/src/app/(app)/decisions/page.tsx
 M web/src/app/(app)/handoffs/[id]/page.tsx
 M web/src/app/(app)/handoffs/actions.ts
 M web/src/app/(app)/handoffs/page.tsx
 M web/src/app/(app)/tasks/_components/BlockerData.ts
 M web/src/app/(app)/tasks/_components/BlockerForms.tsx
 M web/src/app/(app)/tasks/_components/HandoffData.ts
 M web/src/app/(app)/tasks/_components/HandoffForms.tsx
 M web/src/components/threads/Conversation.tsx
 M web/src/components/threads/PromotePanel.test.tsx
 M web/src/components/threads/PromotePanel.tsx
 M web/src/types/database.ts
?? web/src/app/(app)/tasks/_components/BlockerForms.test.tsx
```
